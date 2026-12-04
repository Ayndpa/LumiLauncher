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

#[cfg(test)]
mod tests {
    use super::*;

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
