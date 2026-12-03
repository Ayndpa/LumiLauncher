//! Maven 坐标 → 库文件相对路径。
//!
//! 格式：`group:artifact:version[:classifier][@extension]`
//! 例：`net.fabricmc:fabric-loader:0.16.9` → `net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar`

use std::cmp::Ordering;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MavenCoord {
    pub group: String,
    pub artifact: String,
    pub version: String,
    pub classifier: Option<String>,
    pub extension: String,
}

impl MavenCoord {
    pub fn parse(coordinate: &str) -> Option<Self> {
        let (main, extension) = match coordinate.split_once('@') {
            Some((main, ext)) if !ext.is_empty() => (main, ext.to_owned()),
            Some(_) => return None,
            None => (coordinate, "jar".to_owned()),
        };
        let parts: Vec<&str> = main.split(':').collect();
        let (group, artifact, version, classifier) = match parts.as_slice() {
            [g, a, v] => (*g, *a, *v, None),
            [g, a, v, c] => (*g, *a, *v, Some((*c).to_owned())),
            _ => return None,
        };
        if group.is_empty() || artifact.is_empty() || version.is_empty() {
            return None;
        }
        Some(Self {
            group: group.to_owned(),
            artifact: artifact.to_owned(),
            version: version.to_owned(),
            classifier: classifier.filter(|c| !c.is_empty()),
            extension,
        })
    }

    /// 库文件本身的文件名（不含目录前缀，供 MultiMC/Prism `MMC-hint: "local"` 缺省文件名推导）。
    pub fn file_name(&self) -> String {
        let classifier = self
            .classifier
            .as_ref()
            .map(|c| format!("-{c}"))
            .unwrap_or_default();
        format!(
            "{}-{}{}.{}",
            self.artifact, self.version, classifier, self.extension
        )
    }

    /// 库文件在 `libraries/` 下的相对路径（用 `/` 分隔）。
    /// 注意：坐标来自外部 json，拼到磁盘路径前必须经过 `fs::safe_join`。
    pub fn path(&self) -> String {
        format!(
            "{}/{}/{}/{}",
            self.group.replace('.', "/"),
            self.artifact,
            self.version,
            self.file_name()
        )
    }

    /// 合并继承链时判断「是不是同一个库」用的键：不含版本号，含 classifier。
    pub fn identity(&self) -> String {
        format!(
            "{}:{}:{}",
            self.group,
            self.artifact,
            self.classifier.as_deref().unwrap_or("")
        )
    }
}

#[derive(Debug, PartialEq, Eq)]
enum VersionToken {
    Num(u128),
    Text(String),
}

fn tokenize_version(version: &str) -> Vec<VersionToken> {
    let mut tokens = Vec::new();
    let bytes = version.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if matches!(b, b'.' | b'-' | b'_' | b'+') {
            i += 1;
            continue;
        }
        if b.is_ascii_digit() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            let slice = &version[start..i];
            match slice.parse::<u128>() {
                Ok(n) => tokens.push(VersionToken::Num(n)),
                Err(_) => tokens.push(VersionToken::Text(slice.to_ascii_lowercase())),
            }
        } else {
            let start = i;
            while i < bytes.len()
                && !bytes[i].is_ascii_digit()
                && !matches!(bytes[i], b'.' | b'-' | b'_' | b'+')
            {
                i += 1;
            }
            tokens.push(VersionToken::Text(version[start..i].to_ascii_lowercase()));
        }
    }
    tokens
}

fn qualifier_rank(text: &str) -> i8 {
    match text {
        "snapshot" => -6,
        "alpha" | "a" => -5,
        "beta" | "b" => -4,
        "milestone" | "m" => -3,
        "rc" | "cr" | "pre" | "ea" => -2,
        "sp" => 1,
        _ => 0,
    }
}

/// 比较两个 Maven / 依赖库版本号（支持按数值段比较与常见预发布限定符）。
///
/// 例如：`9.10.1 > 9.6`、`4.1.118.Final > 4.1.97.Final`、`1.0.0 > 1.0.0-beta.1`。
pub fn compare_version(a: &str, b: &str) -> Ordering {
    let ta = tokenize_version(a);
    let tb = tokenize_version(b);
    let len = ta.len().max(tb.len());
    for i in 0..len {
        let ord = match (ta.get(i), tb.get(i)) {
            (Some(VersionToken::Num(x)), Some(VersionToken::Num(y))) => x.cmp(y),
            (Some(VersionToken::Num(_)), Some(VersionToken::Text(_))) => Ordering::Greater,
            (Some(VersionToken::Text(_)), Some(VersionToken::Num(_))) => Ordering::Less,
            (Some(VersionToken::Text(x)), Some(VersionToken::Text(y))) => qualifier_rank(x)
                .cmp(&qualifier_rank(y))
                .then_with(|| x.cmp(y)),
            (Some(VersionToken::Num(x)), None) => {
                if *x == 0 {
                    Ordering::Equal
                } else {
                    Ordering::Greater
                }
            }
            (None, Some(VersionToken::Num(y))) => {
                if *y == 0 {
                    Ordering::Equal
                } else {
                    Ordering::Less
                }
            }
            (Some(VersionToken::Text(x)), None) => qualifier_rank(x).cmp(&0),
            (None, Some(VersionToken::Text(y))) => 0.cmp(&qualifier_rank(y)),
            (None, None) => Ordering::Equal,
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    Ordering::Equal
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_coordinate() {
        let c = MavenCoord::parse("net.fabricmc:fabric-loader:0.16.9").unwrap();
        assert_eq!(
            c.path(),
            "net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar"
        );
        assert_eq!(c.identity(), "net.fabricmc:fabric-loader:");
    }

    #[test]
    fn classifier_and_extension() {
        let c = MavenCoord::parse("org.lwjgl:lwjgl:3.3.3:natives-windows").unwrap();
        assert_eq!(
            c.path(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar"
        );

        let c = MavenCoord::parse("net.neoforged:neoforge:21.1.77:installer@zip").unwrap();
        assert_eq!(
            c.path(),
            "net/neoforged/neoforge/21.1.77/neoforge-21.1.77-installer.zip"
        );

        let c = MavenCoord::parse("de.oceanlabs.mcp:mcp_config:1.21.1@zip").unwrap();
        assert_eq!(
            c.path(),
            "de/oceanlabs/mcp/mcp_config/1.21.1/mcp_config-1.21.1.zip"
        );

        let gtnh =
            MavenCoord::parse("com.github.GTNewHorizons:lwjgl3ify:3.1.0:forgePatches").unwrap();
        assert_eq!(gtnh.file_name(), "lwjgl3ify-3.1.0-forgePatches.jar");
    }

    #[test]
    fn rejects_malformed() {
        for bad in ["", "a:b", "a:b:c:d:e", ":b:c", "a::c", "a:b:c@"] {
            assert!(MavenCoord::parse(bad).is_none(), "应该拒绝：{bad:?}");
        }
    }

    #[test]
    fn compares_maven_versions_numerically_and_handles_qualifiers() {
        assert_eq!(compare_version("9.10.1", "9.6"), Ordering::Greater);
        assert_eq!(compare_version("9.6", "9.10.1"), Ordering::Less);
        assert_eq!(compare_version("9.9", "9.6"), Ordering::Greater);
        assert_eq!(
            compare_version("4.1.118.Final", "4.1.97.Final"),
            Ordering::Greater
        );
        assert_eq!(
            compare_version("33.3.1-jre", "32.1.2-jre"),
            Ordering::Greater
        );
        assert_eq!(compare_version("1.0.0", "1.0.0-beta.1"), Ordering::Greater);
        assert_eq!(
            compare_version("1.0.0-rc.1", "1.0.0-beta.9"),
            Ordering::Greater
        );
        assert_eq!(compare_version("9.6", "9.6"), Ordering::Equal);
    }

    #[test]
    fn identity_ignores_version_but_keeps_classifier() {
        let a = MavenCoord::parse("org.ow2.asm:asm:9.6").unwrap();
        let b = MavenCoord::parse("org.ow2.asm:asm:9.7.1").unwrap();
        let natives = MavenCoord::parse("org.lwjgl:lwjgl:3.3.3:natives-windows").unwrap();
        let main = MavenCoord::parse("org.lwjgl:lwjgl:3.3.3").unwrap();
        assert_eq!(a.identity(), b.identity());
        assert_ne!(natives.identity(), main.identity());
    }
}
