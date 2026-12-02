//! 只读读取本机 Modrinth App 的 `app.db` 实例清单（不持有写锁，不影响运行中的 Modrinth App）。

use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};

/// 从 Modrinth App SQLite 表读出的原始实例行。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModrinthAppRow {
    pub rel_path: String,
    pub name: String,
    pub game_version: Option<String>,
    pub loader: Option<String>,
    pub loader_version: Option<String>,
}

/// 解析后的 Modrinth App 实例清单快照（`profiles/` 根路径 + 全部原始行）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModrinthAppSnapshot {
    pub profiles_base: PathBuf,
    pub rows: Vec<ModrinthAppRow>,
}

/// 只读打开 Modrinth App `app.db` 并返回全部实例行；支持 2026 新表与旧 `profiles` 表。
pub fn read_modrinth_app_db(db: &Path, data_dir: &Path) -> rusqlite::Result<ModrinthAppSnapshot> {
    let conn = Connection::open_with_flags(
        db,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_secs(2))?;

    let has_table = |name: &str| -> bool {
        conn.query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [name],
            |_| Ok(()),
        )
        .is_ok()
    };

    let custom_dir: Option<String> = if has_table("settings") {
        conn.query_row("SELECT custom_dir FROM settings LIMIT 1", [], |r| r.get(0))
            .unwrap_or(None)
    } else {
        None
    };

    let profiles_base = custom_dir
        .filter(|d| !d.trim().is_empty())
        .map_or_else(|| data_dir.to_path_buf(), PathBuf::from)
        .join("profiles");

    let sql = if has_table("instances") && has_table("instance_content_sets") {
        "SELECT i.path, i.name, s.game_version, s.loader, s.loader_version
         FROM instances i LEFT JOIN instance_content_sets s ON s.id = i.applied_content_set_id"
    } else if has_table("profiles") {
        "SELECT path, name, game_version, mod_loader, mod_loader_version FROM profiles"
    } else {
        return Ok(ModrinthAppSnapshot {
            profiles_base,
            rows: Vec::new(),
        });
    };

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(ModrinthAppRow {
                rel_path: r.get(0)?,
                name: r.get(1)?,
                game_version: r.get(2)?,
                loader: r.get(3)?,
                loader_version: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    Ok(ModrinthAppSnapshot {
        profiles_base,
        rows,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn reads_both_2026_and_legacy_modrinth_app_schemas() -> Result<(), Box<dyn std::error::Error>> {
        let temp = TempDir::new()?;
        let db = temp.path().join("app.db");
        let conn = Connection::open(&db)?;
        conn.execute_batch(
            "CREATE TABLE settings (custom_dir TEXT);
             INSERT INTO settings VALUES (NULL);
             CREATE TABLE instances (id TEXT, path TEXT, name TEXT, applied_content_set_id TEXT);
             CREATE TABLE instance_content_sets (id TEXT, game_version TEXT, loader TEXT, loader_version TEXT);
             INSERT INTO instances VALUES ('1', '生存', '我的生存', 'a');
             INSERT INTO instance_content_sets VALUES ('a', '1.21.1', 'neoforge', '21.1.77');",
        )?;
        drop(conn);

        let snap = read_modrinth_app_db(&db, temp.path())?;
        assert_eq!(snap.rows.len(), 1);
        assert_eq!(snap.rows[0].name, "我的生存");
        assert_eq!(snap.rows[0].loader.as_deref(), Some("neoforge"));

        let old = temp.path().join("old.db");
        let conn = Connection::open(&old)?;
        conn.execute_batch(
            "CREATE TABLE profiles (path TEXT, name TEXT, game_version TEXT, mod_loader TEXT, mod_loader_version TEXT);
             INSERT INTO profiles VALUES ('生存', '老的', '1.20.1', 'vanilla', NULL);",
        )?;
        drop(conn);

        let old_snap = read_modrinth_app_db(&old, temp.path())?;
        assert_eq!(old_snap.rows.len(), 1);
        assert_eq!(old_snap.rows[0].name, "老的");
        Ok(())
    }
}
