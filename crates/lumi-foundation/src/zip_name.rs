//! ZIP 归档条目名双编码无损解码：兼容未置 Bit-11 语言标志的裸 UTF-8 与 GBK 中文文件名。

/// 解码 ZIP 归档中的原始条目标题字节，并将 `\` 统一归一为 `/`。
///
/// - 若 `is_utf8_flagged` 为真，按 UTF-8（lossy）解码；
/// - 否则优先尝试严格 UTF-8（兼容未置 Bit-11 但内部写 UTF-8 的打包工具），
///   失败后再回退至 `encoding_rs::GBK`（覆盖中文 Windows / 7-Zip / WinRAR 旧版归档）。
pub fn decode_zip_entry_name(raw: &[u8], is_utf8_flagged: bool) -> String {
    let decoded = if is_utf8_flagged {
        String::from_utf8_lossy(raw).into_owned()
    } else if let Ok(utf8) = std::str::from_utf8(raw) {
        utf8.to_owned()
    } else {
        let (gbk, _, _) = encoding_rs::GBK.decode(raw);
        gbk.into_owned()
    };
    if decoded.contains('\\') {
        decoded.replace('\\', "/")
    } else {
        decoded
    }
}

/// 针对 `zip::ZipFile::name_raw()` 的便捷入口（未知 Bit-11 时自动在 UTF-8 与 GBK 间无损判别）。
pub fn decode_entry_name(raw: &[u8]) -> String {
    decode_zip_entry_name(raw, false)
}

/// Windows-1252 在 0x80–0x9F 区间与 Latin-1 不同的字符 → 原始字节。
const CP1252_SPECIALS: &[(char, u8)] = &[
    ('€', 0x80),
    ('‚', 0x82),
    ('ƒ', 0x83),
    ('„', 0x84),
    ('…', 0x85),
    ('†', 0x86),
    ('‡', 0x87),
    ('ˆ', 0x88),
    ('‰', 0x89),
    ('Š', 0x8A),
    ('‹', 0x8B),
    ('Œ', 0x8C),
    ('Ž', 0x8E),
    ('‘', 0x91),
    ('’', 0x92),
    ('“', 0x93),
    ('”', 0x94),
    ('•', 0x95),
    ('–', 0x96),
    ('—', 0x97),
    ('˜', 0x98),
    ('™', 0x99),
    ('š', 0x9A),
    ('›', 0x9B),
    ('œ', 0x9C),
    ('ž', 0x9E),
    ('Ÿ', 0x9F),
];

/// 识别并还原「UTF-8 字节被按 Latin-1 / Windows-1252 逐字节解码」的乱码文件名。
///
/// 例如 `猫薄荷-1.0.2.jar` 的 UTF-8 字节 `E7 8C AB …` 被逐字节解出来就是 `ç<U+008C>«…`。
/// 只有在「每个字符都能映射回单字节」且「映射回的字节是合法 UTF-8 并且含非 ASCII 字符」时
/// 才返回还原结果；普通的西欧文件名（如 `café.jar`）映射回去不是合法 UTF-8，原样不动。
pub fn repair_utf8_mojibake(name: &str) -> Option<String> {
    if name.is_ascii() {
        return None;
    }
    let mut bytes = Vec::with_capacity(name.len());
    for c in name.chars() {
        match u8::try_from(u32::from(c)) {
            Ok(b) => bytes.push(b),
            Err(_) => bytes.push(CP1252_SPECIALS.iter().find(|(ch, _)| *ch == c)?.1),
        }
    }
    let repaired = String::from_utf8(bytes).ok()?;
    (repaired != name && !repaired.is_ascii()).then_some(repaired)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repairs_latin1_decoded_utf8_file_names_only() {
        // 诊断包 record.json 里看到的 `ç\x8c«è\x96\x84è\x8d·-1.0.2.jar`
        let garbled: String = "猫薄荷-1.0.2.jar".bytes().map(char::from).collect();
        assert_eq!(
            repair_utf8_mojibake(&garbled).as_deref(),
            Some("猫薄荷-1.0.2.jar")
        );
        // Windows-1252 版本的乱码（0x8C 被解成 Œ）
        let (cp1252, _, _) = encoding_rs::WINDOWS_1252.decode("猫薄荷.jar".as_bytes());
        assert_eq!(repair_utf8_mojibake(&cp1252).as_deref(), Some("猫薄荷.jar"));

        assert_eq!(repair_utf8_mojibake("猫薄荷-1.0.2.jar"), None);
        assert_eq!(repair_utf8_mojibake("sodium-0.5.jar"), None);
        assert_eq!(repair_utf8_mojibake("café-1.0.jar"), None);
    }

    #[test]
    fn decodes_utf8_unflagged_utf8_and_gbk_chinese_names() {
        let utf8 = "mods/猫薄荷-1.0.2.jar".as_bytes();
        assert_eq!(decode_zip_entry_name(utf8, true), "mods/猫薄荷-1.0.2.jar");
        assert_eq!(decode_entry_name(utf8), "mods/猫薄荷-1.0.2.jar");

        let (gbk_bytes, _, had_err) = encoding_rs::GBK.encode(r"mods\猫薄荷-1.0.2.jar");
        assert!(!had_err);
        assert_eq!(decode_entry_name(&gbk_bytes), "mods/猫薄荷-1.0.2.jar");
    }
}
