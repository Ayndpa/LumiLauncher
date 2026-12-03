//! OAuth → Xbox Live → XSTS → Minecraft 凭据验证链与 HTTP 重试。

use super::*;

pub(super) struct Endpoints<'a> {
    pub(super) token: &'a str,
    pub(super) xbox_user: &'a str,
    pub(super) xbox_authorize: &'a str,
    pub(super) minecraft_login: &'a str,
    pub(super) entitlements: &'a str,
    pub(super) profile: &'a str,
    pub(super) skins: &'a str,
    pub(super) skins_active: &'a str,
    pub(super) capes_active: &'a str,
}

pub(super) fn auth_http() -> Result<Client, AuthError> {
    auth_http_builder()
        .https_only(true)
        .build()
        .map_err(network_error)
}

pub(super) fn auth_http_builder() -> reqwest::ClientBuilder {
    Client::builder()
        .user_agent(USER_AGENT)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(5))
        .timeout(REQUEST_TIMEOUT)
}

pub(super) async fn verify(
    client: &Client,
    endpoints: &Endpoints<'_>,
    form: &[(&str, &str)],
    previous_refresh: Option<&Secret<String>>,
    cancel: &CancellationToken,
    on_stage: &(impl Fn(AuthStage) + Send + Sync),
) -> Result<VerifiedSession, AuthError> {
    let started = Instant::now();
    tokio::select! {
        biased;
        () = cancel.cancelled() => Err(AuthError::Cancelled),
        result = time::timeout(
            VERIFICATION_WINDOW,
            verify_chain(client, endpoints, form, previous_refresh, started, on_stage),
        ) => result.map_err(|_| AuthError::Timeout)?,
    }
}

pub(super) async fn verify_chain(
    client: &Client,
    endpoints: &Endpoints<'_>,
    form: &[(&str, &str)],
    previous_refresh: Option<&Secret<String>>,
    started: Instant,
    on_stage: &(impl Fn(AuthStage) + Send + Sync),
) -> Result<VerifiedSession, AuthError> {
    on_stage(AuthStage::ExchangingToken);
    let can_retry_oauth = previous_refresh.is_some();
    let oauth = oauth_token(client, endpoints.token, form, can_retry_oauth).await?;
    let refresh_token = match oauth.refresh_token {
        Some(rotated) => credential(rotated)?,
        None => previous_refresh
            .cloned()
            .ok_or(AuthError::InvalidResponse)?,
    };
    let user_token = credential(oauth.access_token)?;

    on_stage(AuthStage::AuthenticatingXbox);
    let xbox: XboxUserToken = xbox_token(
        client,
        endpoints.xbox_user,
        &json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={}", user_token.expose())
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }),
        "xbox_user",
    )
    .await?;
    let xbox_token_value = credential(xbox.token)?;

    on_stage(AuthStage::AuthorizingXsts);
    let xsts: XboxToken = xbox_token(
        client,
        endpoints.xbox_authorize,
        &json!({
            "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbox_token_value.expose()] },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }),
        "xsts",
    )
    .await?;
    let (xsts_token, xsts_hash) = xsts.into_identity()?;

    on_stage(AuthStage::VerifyingMinecraft);
    let minecraft_started = Instant::now();
    let game: GameToken = parse_json(
        &official_response(
            "minecraft_login",
            true,
            || {
                post_json(
                    client,
                    endpoints.minecraft_login,
                    &json!({ "identityToken": format!("XBL3.0 x={};{}", xsts_hash.expose(), xsts_token.expose()) }),
                )
            },
            false,
        )
        .await?,
    )?;
    if !game.token_type.eq_ignore_ascii_case("bearer") {
        return Err(AuthError::InvalidResponse);
    }
    let game_token = credential(game.access_token)?;
    let lifetime = Duration::from_secs(game.expires_in)
        .checked_sub(TOKEN_MARGIN)
        .ok_or(AuthError::InvalidResponse)?;
    let valid_until =
        (started + VERIFICATION_WINDOW).min(minecraft_started + lifetime.min(VERIFICATION_WINDOW));
    check_java_license(
        &official_response(
            "entitlements",
            true,
            || {
                Ok(client
                    .get(endpoints.entitlements)
                    .bearer_auth(game_token.expose()))
            },
            false,
        )
        .await?,
    )?;

    on_stage(AuthStage::SyncingProfile);
    let profile = read_java_profile(
        &official_response(
            "profile",
            true,
            || {
                Ok(client
                    .get(endpoints.profile)
                    .bearer_auth(game_token.expose()))
            },
            true,
        )
        .await?,
    )?;
    if valid_until <= Instant::now() {
        return Err(AuthError::ReloginRequired);
    }
    Ok(VerifiedSession {
        profile,
        game_token,
        refresh_token,
        valid_until,
    })
}

#[derive(Deserialize)]
pub(super) struct OAuthToken {
    access_token: String,
    refresh_token: Option<String>,
    token_type: String,
    expires_in: u64,
}

#[derive(Deserialize)]
pub(super) struct OAuthFailure {
    error: String,
}

pub(super) async fn oauth_token(
    client: &Client,
    endpoint: &str,
    form: &[(&str, &str)],
    retry_transient: bool,
) -> Result<OAuthToken, AuthError> {
    // 以 URL 表单规则编码请求体，认证地址本身保持无查询参数。
    let mut form_url = Url::parse(endpoint).map_err(|_| AuthError::InvalidResponse)?;
    form_url.query_pairs_mut().extend_pairs(form);
    let body = form_url
        .query()
        .ok_or(AuthError::InvalidResponse)?
        .to_owned();

    let mut attempt = 0;
    let response = loop {
        let req = client
            .post(endpoint)
            .header(ACCEPT, "application/json")
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(body.clone());
        match req.send().await {
            Ok(resp) => {
                if retry_transient
                    && matches!(
                        resp.status(),
                        StatusCode::TOO_MANY_REQUESTS
                            | StatusCode::INTERNAL_SERVER_ERROR
                            | StatusCode::BAD_GATEWAY
                            | StatusCode::SERVICE_UNAVAILABLE
                            | StatusCode::GATEWAY_TIMEOUT
                    )
                    && let Some(delay) = RETRY_DELAYS_MS.get(attempt)
                {
                    tracing::warn!(
                        stage = "oauth_token",
                        status = resp.status().as_u16(),
                        attempt,
                        "Microsoft OAuth 临时状态异常，短暂退避后重试"
                    );
                    attempt += 1;
                    time::sleep(Duration::from_millis(*delay)).await;
                    continue;
                }
                break resp;
            }
            Err(err) => {
                // 授权码是一次性的：仅在未建连成功（is_connect）时允许重发，刷新令牌可对瞬时网络异常重发。
                let safe_to_retry = err.is_connect() || (retry_transient && err.is_timeout());
                if safe_to_retry && let Some(delay) = RETRY_DELAYS_MS.get(attempt) {
                    tracing::warn!(
                        stage = "oauth_token",
                        kind = transport_kind(&err),
                        attempt,
                        "Microsoft OAuth 建连瞬时失败，短暂退避后重试"
                    );
                    attempt += 1;
                    time::sleep(Duration::from_millis(*delay)).await;
                    continue;
                }
                tracing::warn!(
                    stage = "oauth_token",
                    kind = transport_kind(&err),
                    "Microsoft OAuth 网络请求失败"
                );
                return Err(network_error(err));
            }
        }
    };

    match response.status() {
        StatusCode::OK => {
            let oauth: OAuthToken = parse_json(&response_body(response).await?)?;
            if !oauth.token_type.eq_ignore_ascii_case("bearer") || oauth.expires_in == 0 {
                return Err(AuthError::InvalidResponse);
            }
            Ok(oauth)
        }
        status @ (StatusCode::BAD_REQUEST | StatusCode::UNAUTHORIZED) => {
            let failure: OAuthFailure = parse_json(&response_body(response).await?)?;
            tracing::warn!(
                stage = "oauth_token",
                status = status.as_u16(),
                oauth_error = %failure.error,
                "Microsoft OAuth 返回业务错误"
            );
            Err(match failure.error.as_str() {
                "invalid_grant"
                | "interaction_required"
                | "login_required"
                | "consent_required" => AuthError::ReloginRequired,
                "invalid_client" | "unauthorized_client" | "invalid_scope" => {
                    AuthError::AppAccessDenied
                }
                "access_denied" => AuthError::Denied,
                "temporarily_unavailable" | "server_error" => AuthError::Unavailable,
                _ => AuthError::InvalidResponse,
            })
        }
        status => {
            tracing::warn!(
                stage = "oauth_token",
                status = status.as_u16(),
                "Microsoft OAuth 状态码异常"
            );
            Err(status_error(status))
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
pub(super) struct XboxUserToken {
    token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
pub(super) struct XboxToken {
    token: String,
    display_claims: XboxClaims,
}

#[derive(Deserialize)]
pub(super) struct XboxClaims {
    xui: Vec<XboxUser>,
}

#[derive(Deserialize)]
pub(super) struct XboxUser {
    uhs: String,
}

#[derive(Deserialize)]
pub(super) struct XboxFailure {
    #[serde(rename = "XErr")]
    code: u64,
}

impl XboxToken {
    fn into_identity(self) -> Result<(Secret<String>, Secret<String>), AuthError> {
        let [user] = self.display_claims.xui.as_slice() else {
            return Err(AuthError::InvalidResponse);
        };
        if user.uhs.is_empty()
            || user.uhs.len() > 128
            || !user.uhs.bytes().all(|byte| byte.is_ascii_alphanumeric())
        {
            return Err(AuthError::InvalidResponse);
        }
        Ok((credential(self.token)?, Secret::new(user.uhs.clone())))
    }
}

pub(super) async fn xbox_token<T: DeserializeOwned>(
    client: &Client,
    endpoint: &str,
    body: &Value,
    stage: &'static str,
) -> Result<T, AuthError> {
    let response = send_with_retry(stage, true, || {
        Ok(post_json(client, endpoint, body)?.header("x-xbl-contract-version", "1"))
    })
    .await?;
    match response.status() {
        StatusCode::OK => parse_json(&response_body(response).await?),
        status @ (StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) => {
            let bytes = response_body(response).await?;
            let code = serde_json::from_slice::<XboxFailure>(&bytes)
                .ok()
                .map(|failure| failure.code);
            tracing::warn!(
                stage,
                status = status.as_u16(),
                xerr = ?code,
                "Xbox 认证拒绝请求"
            );
            Err(match code {
                Some(2148916233) => AuthError::XboxProfileRequired,
                Some(2148916227) => AuthError::XboxAccountBanned,
                Some(2148916229 | 2148916235) => AuthError::XboxRegionBlocked,
                Some(2148916234 | 2148916236 | 2148916237 | 2148916238) => {
                    AuthError::XboxChildAccount
                }
                _ => status_error(status),
            })
        }
        status => {
            tracing::warn!(stage, status = status.as_u16(), "Xbox 认证状态码异常");
            Err(status_error(status))
        }
    }
}

#[derive(Deserialize)]
pub(super) struct GameToken {
    access_token: String,
    expires_in: u64,
    token_type: String,
}

#[derive(Deserialize)]
pub(super) struct Entitlements {
    items: Vec<Entitlement>,
}

#[derive(Deserialize)]
pub(super) struct Entitlement {
    name: String,
}

pub(super) fn check_java_license(body: &[u8]) -> Result<(), AuthError> {
    let entitlements: Entitlements = parse_json(body)?;
    entitlements
        .items
        .iter()
        .any(|item| matches!(item.name.as_str(), "game_minecraft" | "product_minecraft"))
        .then_some(())
        .ok_or(AuthError::NoJavaLicense)
}

#[derive(Deserialize)]
pub(super) struct Profile {
    id: String,
    name: String,
    #[serde(default)]
    skins: Vec<ProfileSkin>,
    #[serde(default)]
    capes: Vec<ProfileCape>,
}

#[derive(Deserialize)]
pub(super) struct ProfileSkin {
    state: String,
    variant: String,
    url: String,
}

#[derive(Deserialize)]
pub(super) struct ProfileCape {
    id: String,
    state: String,
    url: String,
    #[serde(default)]
    alias: String,
}

pub(super) fn read_java_profile(body: &[u8]) -> Result<MinecraftProfile, AuthError> {
    let profile: Profile = parse_json(body)?;
    let uuid = Uuid::parse_str(&profile.id).map_err(|_| AuthError::InvalidResponse)?;
    if uuid.is_nil()
        || !(1..=16).contains(&profile.name.len())
        || !profile
            .name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    {
        return Err(AuthError::InvalidResponse);
    }
    let skin = profile
        .skins
        .into_iter()
        .find(|skin| skin.state == "ACTIVE");
    let (skin_url, slim) = skin.map_or((None, false), |skin| {
        let url = official_skin_url(&skin.url);
        let slim = url.is_some() && skin.variant == "SLIM";
        (url, slim)
    });
    let capes = profile
        .capes
        .into_iter()
        .filter_map(|cape| {
            let valid_id = !cape.id.is_empty()
                && cape.id.len() <= 64
                && cape
                    .id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
            let url = official_skin_url(&cape.url)?;
            if !valid_id {
                return None;
            }
            let alias = if cape.alias.trim().is_empty() {
                "Cape".to_owned()
            } else {
                cape.alias.trim().chars().take(64).collect()
            };
            Some(MinecraftCape {
                id: cape.id,
                alias,
                url,
                active: cape.state == "ACTIVE",
            })
        })
        .collect();
    Ok(MinecraftProfile {
        uuid,
        name: profile.name,
        skin_url,
        slim,
        capes,
    })
}

pub(super) fn official_skin_url(input: &str) -> Option<String> {
    let mut url = Url::parse(input).ok()?;
    let texture_id = url.path().strip_prefix("/texture/")?;
    let valid = matches!(url.scheme(), "https" | "http")
        && url.host_str() == Some("textures.minecraft.net")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && (1..=128).contains(&texture_id.len())
        && texture_id.bytes().all(|byte| byte.is_ascii_hexdigit());
    if !valid {
        return None;
    }
    url.set_scheme("https").ok()?;
    Some(url.to_string())
}

pub(super) fn credential(value: String) -> Result<Secret<String>, AuthError> {
    if !valid_credential(&value) {
        return Err(AuthError::InvalidResponse);
    }
    Ok(Secret::new(value))
}

pub(super) fn valid_credential(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_graphic())
}

pub(super) fn transport_kind(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "timeout"
    } else if error.is_connect() {
        "connect"
    } else if error.is_redirect() {
        "redirect"
    } else {
        "transport"
    }
}

pub(super) fn network_error(error: reqwest::Error) -> AuthError {
    if error.is_timeout() {
        AuthError::Timeout
    } else {
        AuthError::Unavailable
    }
}

pub(super) fn status_error(status: StatusCode) -> AuthError {
    match status {
        StatusCode::UNAUTHORIZED => AuthError::ReloginRequired,
        StatusCode::FORBIDDEN => AuthError::AppAccessDenied,
        StatusCode::REQUEST_TIMEOUT | StatusCode::GATEWAY_TIMEOUT => AuthError::Timeout,
        StatusCode::TOO_MANY_REQUESTS => AuthError::RateLimited,
        status if status.is_server_error() => AuthError::Unavailable,
        _ => AuthError::InvalidResponse,
    }
}

pub(super) fn parse_json<T: DeserializeOwned>(body: &[u8]) -> Result<T, AuthError> {
    serde_json::from_slice(body).map_err(|_| AuthError::InvalidResponse)
}

pub(super) fn post_json(
    client: &Client,
    endpoint: &str,
    json: &Value,
) -> Result<RequestBuilder, AuthError> {
    post_json_method(client.post(endpoint), json)
}

pub(super) fn post_json_method(
    builder: RequestBuilder,
    json: &Value,
) -> Result<RequestBuilder, AuthError> {
    let body = serde_json::to_vec(json).map_err(|_| AuthError::InvalidResponse)?;
    Ok(builder.header(CONTENT_TYPE, "application/json").body(body))
}

pub(super) async fn send_once(
    stage: &'static str,
    build: impl Fn() -> Result<RequestBuilder, AuthError>,
) -> Result<Response, AuthError> {
    send_with_retry(stage, false, build).await
}

pub(super) async fn send_with_retry(
    stage: &'static str,
    retry: bool,
    build: impl Fn() -> Result<RequestBuilder, AuthError>,
) -> Result<Response, AuthError> {
    let mut attempt = 0;
    loop {
        let req = build()?.header(ACCEPT, "application/json");
        match req.send().await {
            Ok(response) => {
                if retry
                    && matches!(
                        response.status(),
                        StatusCode::TOO_MANY_REQUESTS
                            | StatusCode::INTERNAL_SERVER_ERROR
                            | StatusCode::BAD_GATEWAY
                            | StatusCode::SERVICE_UNAVAILABLE
                            | StatusCode::GATEWAY_TIMEOUT
                    )
                    && let Some(delay) = RETRY_DELAYS_MS.get(attempt)
                {
                    tracing::warn!(
                        stage,
                        status = response.status().as_u16(),
                        attempt,
                        "官方认证接口返回临时状态，短暂退避后重试"
                    );
                    attempt += 1;
                    time::sleep(Duration::from_millis(*delay)).await;
                    continue;
                }
                return Ok(response);
            }
            Err(error) => {
                let retryable = retry && (error.is_connect() || error.is_timeout());
                if retryable && let Some(delay) = RETRY_DELAYS_MS.get(attempt) {
                    tracing::warn!(
                        stage,
                        kind = transport_kind(&error),
                        attempt,
                        "官方认证接口网络波动，短暂退避后重试"
                    );
                    attempt += 1;
                    time::sleep(Duration::from_millis(*delay)).await;
                    continue;
                }
                tracing::warn!(stage, kind = transport_kind(&error), "官方认证接口请求失败");
                return Err(network_error(error));
            }
        }
    }
}

pub(super) async fn official_response(
    stage: &'static str,
    retry: bool,
    build: impl Fn() -> Result<RequestBuilder, AuthError>,
    profile: bool,
) -> Result<Vec<u8>, AuthError> {
    let response = send_with_retry(stage, retry, build).await?;
    match response.status() {
        StatusCode::OK => response_body(response).await,
        StatusCode::NOT_FOUND if profile => Err(AuthError::NoJavaProfile),
        status => {
            tracing::warn!(
                stage,
                status = status.as_u16(),
                "Mojang/Xbox 官方接口返回错误状态"
            );
            Err(status_error(status))
        }
    }
}

pub(super) async fn response_body(mut response: Response) -> Result<Vec<u8>, AuthError> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE as u64)
    {
        return Err(AuthError::InvalidResponse);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if chunk.len() > MAX_RESPONSE - body.len() {
            return Err(AuthError::InvalidResponse);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}
