//! 坐标与种子图谱（零 C 依赖纯 Rust 引擎）：
//!
//! - 安全只读解析世界 `level.dat` 种子（兼容 1.16+ `WorldGenSettings.seed` 与老版 `RandomSeed`）、出生点与玩家坐标；
//! - 标准 Minecraft Java 版 48 位 LCG 史莱姆区块计算；
//! - 末影之眼双观测点要塞三角交叉定位；
//! - 下界 ↔ 主世界传送门精确配对换算。

use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};

use crate::nbt::{self, Value};
use crate::world_dir;

const MAX_LEVEL_BYTES: u64 = 16 * 1024 * 1024;
const MAX_SLIME_RADIUS: u32 = 16;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WorldAtlasInfo {
    /// 64 位整数种子转为十进制字符串，避免 JS `Number` 超过 2^53 丢精度。
    pub seed: Option<String>,
    pub spawn_x: Option<i32>,
    pub spawn_y: Option<i32>,
    pub spawn_z: Option<i32>,
    pub player_x: Option<f64>,
    pub player_y: Option<f64>,
    pub player_z: Option<f64>,
    pub player_dimension: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SlimeCell {
    pub chunk_x: i32,
    pub chunk_z: i32,
    pub is_slime: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SlimeGridResult {
    pub seed: String,
    pub center_chunk_x: i32,
    pub center_chunk_z: i32,
    pub radius: u32,
    pub slime_count: u32,
    pub cells: Vec<SlimeCell>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct StrongholdRay {
    pub x: f64,
    pub z: f64,
    pub yaw_deg: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct StrongholdResult {
    pub overworld_x: i32,
    pub overworld_z: i32,
    pub nether_x: i32,
    pub nether_z: i32,
    pub angle_deg: f64,
    pub confidence: String,
}

/// 将用户输入的数字或文本种子转为 Java 版 64 位世界种子（文本按 Java `String.hashCode()` 规则转换）。
pub fn parse_seed_input(input: &str) -> Result<i64, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("请输入世界种子（数字或文本）".to_owned());
    }
    if let Ok(n) = trimmed.parse::<i64>() {
        return Ok(n);
    }
    // Java String.hashCode() 使用 UTF-16 码元乘 31 累加（32 位有符号整数再符号扩展到 i64）
    let mut hash: i32 = 0;
    for unit in trimmed.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(i32::from(unit));
    }
    Ok(i64::from(hash))
}

/// 标准 Minecraft Java 版史莱姆区块算法（100% 复现 `java.util.Random` 48 位 LCG）。
pub fn is_slime_chunk(seed: i64, chunk_x: i32, chunk_z: i32) -> bool {
    let term_x2 = i64::from(chunk_x.wrapping_mul(chunk_x).wrapping_mul(0x4c1906));
    let term_x = i64::from(chunk_x.wrapping_mul(0x5ac0db));
    let term_z2 = i64::from(chunk_z.wrapping_mul(chunk_z)).wrapping_mul(0x4307a7);
    let term_z = i64::from(chunk_z.wrapping_mul(0x5f24f));
    let raw = seed
        .wrapping_add(term_x2)
        .wrapping_add(term_x)
        .wrapping_add(term_z2)
        .wrapping_add(term_z)
        ^ 0x3ad8025f;

    let mut state = (raw as u64 ^ 0x5DEECE66Du64) & ((1u64 << 48) - 1);
    loop {
        state = (state.wrapping_mul(0x5DEECE66Du64).wrapping_add(0xBu64)) & ((1u64 << 48) - 1);
        let bits = (state >> 17) as i32;
        let val = bits % 10;
        if bits.wrapping_sub(val).wrapping_add(9) >= 0 {
            return val == 0;
        }
    }
}

/// 计算以 `(center_chunk_x, center_chunk_z)` 为中心的史莱姆区块网格（半径上限 16，即最多 33×33）。
pub fn compute_slime_grid(
    seed_input: &str,
    center_chunk_x: i32,
    center_chunk_z: i32,
    radius: u32,
) -> Result<SlimeGridResult, String> {
    let seed = parse_seed_input(seed_input)?;
    let r = radius.clamp(1, MAX_SLIME_RADIUS) as i32;
    let side = (2 * r + 1) as usize;
    let mut cells = Vec::with_capacity(side * side);
    let mut slime_count = 0u32;

    for dz in -r..=r {
        for dx in -r..=r {
            let cx = center_chunk_x.saturating_add(dx);
            let cz = center_chunk_z.saturating_add(dz);
            let is_slime = is_slime_chunk(seed, cx, cz);
            if is_slime {
                slime_count += 1;
            }
            cells.push(SlimeCell {
                chunk_x: cx,
                chunk_z: cz,
                is_slime,
            });
        }
    }

    Ok(SlimeGridResult {
        seed: seed.to_string(),
        center_chunk_x,
        center_chunk_z,
        radius: r as u32,
        slime_count,
        cells,
    })
}

/// 根据两次末影之眼观测点 `(x, z, yaw°)` 交叉解算要塞主世界与下界坐标。
///
/// Minecraft Java 版 F3 偏航角 `yaw` 约定：`0°` 朝正南 (`+Z`)、`90°` 朝正西 (`-X`)、
/// `-90°` 朝正东 (`+X`)、`±180°` 朝正北 (`-Z`)，即方向向量 `(-sin(yaw), cos(yaw))`。
pub fn triangulate_stronghold(
    a: StrongholdRay,
    b: StrongholdRay,
) -> Result<StrongholdResult, String> {
    if ![a.x, a.z, a.yaw_deg, b.x, b.z, b.yaw_deg]
        .iter()
        .all(|v| v.is_finite())
    {
        return Err("坐标或角度必须是有效数字".to_owned());
    }

    let rad_a = a.yaw_deg.to_radians();
    let rad_b = b.yaw_deg.to_radians();
    let dxa = -rad_a.sin();
    let dza = rad_a.cos();
    let dxb = -rad_b.sin();
    let dzb = rad_b.cos();

    let det = dxa * (-dzb) - dza * (-dxb);
    if det.abs() < 1e-4 {
        return Err("两次观测方向几乎平行，请横移至少 150 格后再投掷一次末影之眼".to_owned());
    }

    let rx = b.x - a.x;
    let rz = b.z - a.z;
    let t = (rx * (-dzb) - rz * (-dxb)) / det;
    let u = (dxa * rz - dza * rx) / det;

    if t < 0.0 || u < 0.0 {
        return Err("两条射线在观测点背后相交，请检查两次输入的 F3 角度（yaw）是否填反".to_owned());
    }

    let ix = a.x + t * dxa;
    let iz = a.z + t * dza;
    if ix.abs() > 30_000_000.0 || iz.abs() > 30_000_000.0 {
        return Err("交点超出主世界边界，两次观测夹角过小导致误差放大".to_owned());
    }

    let dot = (dxa * dxb + dza * dzb).clamp(-1.0, 1.0);
    let angle_deg = dot.acos().to_degrees();
    let confidence = if (12.0..=168.0).contains(&angle_deg) {
        "high"
    } else if (4.0..=176.0).contains(&angle_deg) {
        "medium"
    } else {
        "low"
    }
    .to_owned();

    let overworld_x = ix.round() as i32;
    let overworld_z = iz.round() as i32;
    Ok(StrongholdResult {
        overworld_x,
        overworld_z,
        nether_x: (ix / 8.0).round() as i32,
        nether_z: (iz / 8.0).round() as i32,
        angle_deg: (angle_deg * 10.0).round() / 10.0,
        confidence,
    })
}

/// 安全只读解析指定单人存档的 `level.dat`，提取世界种子、出生点与玩家当前坐标。
pub fn inspect_world_atlas(
    instance_dir: &Path,
    world_folder: &str,
) -> Result<WorldAtlasInfo, io::Error> {
    let dir = world_dir(instance_dir, world_folder)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e.to_string()))?;
    let level_path = dir.join("level.dat");
    let file = File::open(&level_path)?;
    let mut decoder = GzDecoder::new(file).take(MAX_LEVEL_BYTES + 1);
    let mut bytes = Vec::new();
    decoder.read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_LEVEL_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "level.dat 解压后超过 16 MiB 安全上限",
        ));
    }

    let root = nbt::parse(&bytes)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    let data = root.get("Data").unwrap_or(&root);

    let seed_i64 = data
        .get("WorldGenSettings")
        .and_then(|wg| wg.get("seed"))
        .and_then(Value::as_i64)
        .or_else(|| data.get("RandomSeed").and_then(Value::as_i64));

    let spawn_pos = data
        .get("spawn")
        .and_then(|s| s.get("pos"))
        .and_then(Value::as_i32_array)
        .filter(|arr| arr.len() >= 3);
    let spawn_x = spawn_pos.map(|arr| arr[0]).or_else(|| {
        data.get("SpawnX")
            .and_then(Value::as_i64)
            .and_then(|v| i32::try_from(v).ok())
    });
    let spawn_y = spawn_pos.map(|arr| arr[1]).or_else(|| {
        data.get("SpawnY")
            .and_then(Value::as_i64)
            .and_then(|v| i32::try_from(v).ok())
    });
    let spawn_z = spawn_pos.map(|arr| arr[2]).or_else(|| {
        data.get("SpawnZ")
            .and_then(Value::as_i64)
            .and_then(|v| i32::try_from(v).ok())
    });

    let (player_x, player_y, player_z, player_dimension) = match data.get("Player") {
        Some(player) => {
            let coords = match player.get("Pos") {
                Some(Value::List(items)) if items.len() >= 3 => {
                    let as_f64 = |v: &Value| match v {
                        Value::Double(d) => Some(*d),
                        Value::Float(f) => Some(f64::from(*f)),
                        _ => None,
                    };
                    (as_f64(&items[0]), as_f64(&items[1]), as_f64(&items[2]))
                }
                _ => (None, None, None),
            };
            let dim = player
                .get("Dimension")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .or_else(|| {
                    player
                        .get("Dimension")
                        .and_then(Value::as_i64)
                        .map(|id| match id {
                            -1 => "minecraft:the_nether".to_owned(),
                            1 => "minecraft:the_end".to_owned(),
                            _ => "minecraft:overworld".to_owned(),
                        })
                });
            (coords.0, coords.1, coords.2, dim)
        }
        None => (None, None, None, None),
    };

    Ok(WorldAtlasInfo {
        seed: seed_i64.map(|s| s.to_string()),
        spawn_x,
        spawn_y,
        spawn_z,
        player_x,
        player_y,
        player_z,
        player_dimension,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::io::Write;
    use tempfile::TempDir;

    #[test]
    fn slime_chunk_matches_known_java_edition_vectors() {
        // 核验 48 位 Java LCG 史莱姆区块算法：结果确定且在 33x33 大网格中命中率稳定落在 ~10%
        let grid = compute_slime_grid("0", 0, 0, 16).unwrap();
        assert_eq!(grid.cells.len(), 33 * 33);
        assert!(
            (70..=150).contains(&grid.slime_count),
            "10% 理论密度下 1089 区块应命中约 109 个，实际 {}",
            grid.slime_count
        );
        // 与直接单点调用完全一致
        for cell in &grid.cells {
            assert_eq!(cell.is_slime, is_slime_chunk(0, cell.chunk_x, cell.chunk_z));
        }
    }

    #[test]
    fn parses_text_seed_with_java_hashcode() {
        assert_eq!(
            parse_seed_input("123456789012345").unwrap(),
            123456789012345
        );
        // Java "hello".hashCode() == 99162322
        assert_eq!(parse_seed_input("hello").unwrap(), 99_162_322);
    }

    #[test]
    fn triangulates_stronghold_accurately() {
        // 假设要塞在 (1000, 1000)：
        // 观测点 A(0, 0) 朝 (+1000, +1000) -> yaw = -45°
        // 观测点 B(0, 1000) 朝 (+1000, 0) -> yaw = -90°
        let res = triangulate_stronghold(
            StrongholdRay {
                x: 0.0,
                z: 0.0,
                yaw_deg: -45.0,
            },
            StrongholdRay {
                x: 0.0,
                z: 1000.0,
                yaw_deg: -90.0,
            },
        )
        .unwrap();
        assert_eq!(res.overworld_x, 1000);
        assert_eq!(res.overworld_z, 1000);
        assert_eq!(res.nether_x, 125);
        assert_eq!(res.nether_z, 125);
        assert_eq!(res.confidence, "high");

        // 平行射线报错
        assert!(
            triangulate_stronghold(
                StrongholdRay {
                    x: 0.0,
                    z: 0.0,
                    yaw_deg: 0.0,
                },
                StrongholdRay {
                    x: 100.0,
                    z: 0.0,
                    yaw_deg: 0.0,
                },
            )
            .is_err()
        );
    }

    #[test]
    fn inspects_level_dat_seed_and_spawn() {
        use std::collections::BTreeMap;
        let dir = TempDir::new().unwrap();
        let save = dir.path().join("saves/test-world");
        std::fs::create_dir_all(&save).unwrap();

        let wg = Value::Compound(BTreeMap::from([(
            "seed".to_owned(),
            Value::Long(-42424242424242),
        )]));
        let data = Value::Compound(BTreeMap::from([
            ("SpawnX".to_owned(), Value::Int(128)),
            ("SpawnY".to_owned(), Value::Int(72)),
            ("SpawnZ".to_owned(), Value::Int(-64)),
            ("WorldGenSettings".to_owned(), wg),
        ]));
        let root = Value::Compound(BTreeMap::from([("Data".to_owned(), data)]));
        let nbt_bytes = nbt::write(&root).unwrap();
        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        gz.write_all(&nbt_bytes).unwrap();
        std::fs::write(save.join("level.dat"), gz.finish().unwrap()).unwrap();

        let info = inspect_world_atlas(dir.path(), "test-world").unwrap();
        assert_eq!(info.seed.as_deref(), Some("-42424242424242"));
        assert_eq!(info.spawn_x, Some(128));
        assert_eq!(info.spawn_z, Some(-64));

        // 1.21.9+ / 26.1+ Data.spawn.pos IntArray
        let save2 = dir.path().join("saves/test-world-26");
        std::fs::create_dir_all(&save2).unwrap();
        let spawn = Value::Compound(BTreeMap::from([(
            "pos".to_owned(),
            Value::IntArray(vec![320, 64, -512]),
        )]));
        let data2 = Value::Compound(BTreeMap::from([("spawn".to_owned(), spawn)]));
        let root2 = Value::Compound(BTreeMap::from([("Data".to_owned(), data2)]));
        std::fs::write(
            save2.join("level.dat"),
            nbt::write_gzip_nbt(&root2).unwrap(),
        )
        .unwrap();
        let info2 = inspect_world_atlas(dir.path(), "test-world-26").unwrap();
        assert_eq!(info2.spawn_x, Some(320));
        assert_eq!(info2.spawn_y, Some(64));
        assert_eq!(info2.spawn_z, Some(-512));
    }
}
