//! Microsoft 刷新令牌只存玩家自己的系统凭据库，按 Lumi 账户隔离。
use std::collections::HashMap;
use std::sync::Mutex;

use lumi_foundation::redact::Secret;

const SERVICE: &str = "Lumi Launcher";

#[derive(Debug, thiserror::Error)]
pub enum VaultError {
    #[error("读写系统凭据库失败")]
    Store(#[source] keyring_core::Error),
    #[error("当前系统的凭据管理器不可用")]
    Unsupported,
}

pub trait TokenVault: Send + Sync {
    fn load(&self, account_id: &str) -> Result<Option<Secret<String>>, VaultError>;
    fn save(&self, account_id: &str, token: &Secret<String>) -> Result<(), VaultError>;
    fn remove(&self, account_id: &str) -> Result<(), VaultError>;
}

pub struct SystemVault {
    store: std::sync::Arc<keyring_core::CredentialStore>,
}

impl SystemVault {
    #[cfg(windows)]
    pub fn open() -> Result<Self, VaultError> {
        let store = windows_native_keyring_store::Store::new().map_err(VaultError::Store)?;
        Ok(Self { store })
    }

    #[cfg(target_os = "macos")]
    pub fn open() -> Result<Self, VaultError> {
        let store =
            apple_native_keyring_store::keychain::Store::new().map_err(VaultError::Store)?;
        Ok(Self { store })
    }

    #[cfg(target_os = "linux")]
    pub fn open() -> Result<Self, VaultError> {
        let store = zbus_secret_service_keyring_store::Store::new().map_err(VaultError::Store)?;
        Ok(Self { store })
    }

    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    pub fn open() -> Result<Self, VaultError> {
        Err(VaultError::Unsupported)
    }

    fn entry(&self, namespace: &str, account_id: &str) -> Result<keyring_core::Entry, VaultError> {
        self.store
            .build(SERVICE, &format!("{namespace}:{account_id}"), None)
            .map_err(VaultError::Store)
    }

    fn remove_entry(&self, namespace: &str, account_id: &str) -> Result<(), VaultError> {
        match self.entry(namespace, account_id)?.delete_credential() {
            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(error) => Err(VaultError::Store(error)),
        }
    }
}

impl TokenVault for SystemVault {
    fn load(&self, account_id: &str) -> Result<Option<Secret<String>>, VaultError> {
        match self.entry("microsoft", account_id)?.get_password() {
            Ok(token) => Ok(Some(Secret::new(token))),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(error) => Err(VaultError::Store(error)),
        }
    }

    fn save(&self, account_id: &str, token: &Secret<String>) -> Result<(), VaultError> {
        self.entry("microsoft", account_id)?
            .set_password(token.expose())
            .map_err(VaultError::Store)
    }

    fn remove(&self, account_id: &str) -> Result<(), VaultError> {
        self.remove_entry("microsoft", account_id)
    }
}

/// 系统凭据库不可用时，令牌仅在这一进程的内存里存放。
#[derive(Default)]
pub struct MemoryVault {
    tokens: Mutex<HashMap<String, Secret<String>>>,
}

impl TokenVault for MemoryVault {
    fn load(&self, account_id: &str) -> Result<Option<Secret<String>>, VaultError> {
        let tokens = self
            .tokens
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        Ok(tokens.get(account_id).cloned())
    }

    fn save(&self, account_id: &str, token: &Secret<String>) -> Result<(), VaultError> {
        let mut tokens = self
            .tokens
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        tokens.insert(account_id.to_owned(), token.clone());
        Ok(())
    }

    fn remove(&self, account_id: &str) -> Result<(), VaultError> {
        let mut tokens = self
            .tokens
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        tokens.remove(account_id);
        Ok(())
    }
}

const CF_NAMESPACE: &str = "curseforge";
const CF_ACCOUNT_KEY: &str = "user-api-key";

static CF_MEM_KEY: Mutex<Option<Secret<String>>> = Mutex::new(None);

/// 从系统原生凭据管理器（或当前进程内存兜底）读取用户自填 CurseForge API Key；绝不落明文 JSON。
pub fn load_curseforge_key() -> Result<Option<Secret<String>>, VaultError> {
    if let Ok(vault) = SystemVault::open() {
        match vault.entry(CF_NAMESPACE, CF_ACCOUNT_KEY)?.get_password() {
            Ok(val) => {
                let clean = val.trim().to_owned();
                if !clean.is_empty() {
                    return Ok(Some(Secret::new(clean)));
                }
            }
            Err(keyring_core::Error::NoEntry) => {}
            Err(error) => return Err(VaultError::Store(error)),
        }
    }
    let guard = CF_MEM_KEY.lock().unwrap_or_else(|e| e.into_inner());
    Ok(guard.clone())
}

/// 将用户自填 CurseForge API Key 加密写入系统原生凭据管理器（不可用时仅存内存）。
pub fn save_curseforge_key(key: &Secret<String>) -> Result<bool, VaultError> {
    let trimmed = key.expose().trim().to_owned();
    if trimmed.is_empty() {
        remove_curseforge_key()?;
        return Ok(false);
    }
    let clean = Secret::new(trimmed);
    {
        let mut guard = CF_MEM_KEY.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(clean.clone());
    }
    if let Ok(vault) = SystemVault::open() {
        vault
            .entry(CF_NAMESPACE, CF_ACCOUNT_KEY)?
            .set_password(clean.expose())
            .map_err(VaultError::Store)?;
        return Ok(true);
    }
    Ok(false)
}

/// 清除系统原生凭据管理器及内存中的 CurseForge API Key。
pub fn remove_curseforge_key() -> Result<(), VaultError> {
    {
        let mut guard = CF_MEM_KEY.lock().unwrap_or_else(|e| e.into_inner());
        *guard = None;
    }
    if let Ok(vault) = SystemVault::open() {
        vault.remove_entry(CF_NAMESPACE, CF_ACCOUNT_KEY)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deleting_one_account_keeps_the_other_accounts_token() {
        let vault = MemoryVault::default();
        vault
            .save("one", &Secret::new("synthetic-a".to_owned()))
            .unwrap();
        vault
            .save("two", &Secret::new("synthetic-b".to_owned()))
            .unwrap();
        vault.remove("one").unwrap();
        assert!(vault.load("one").unwrap().is_none());
        assert_eq!(vault.load("two").unwrap().unwrap().expose(), "synthetic-b");
    }
}
