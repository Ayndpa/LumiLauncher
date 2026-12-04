//! 宽松 JSON（JSONC）解析器：兼容 UTF-8 BOM、`//` 与 `/* */` 注释、尾逗号及字符串内裸换行。
//! 供模组清单（`fabric.mod.json`、`quilt.mod.json`、`mcmod.info`、`litemod.json` 等）共享。

/// 宽松解析 JSON（兼容 UTF-8 BOM、`//` / `/* */` 注释、尾逗号与字符串内裸换行）。
pub fn parse_lenient_json(bytes: &[u8]) -> Option<serde_json::Value> {
    let trimmed = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(v) = serde_json::from_slice::<serde_json::Value>(trimmed) {
        return Some(v);
    }
    let text = String::from_utf8_lossy(trimmed);
    let cleaned = clean_lenient_json(&text);
    serde_json::from_str(&cleaned).ok()
}

/// 剥离 JSON 字符串之外的 `//`、`/* */` 注释和 `]` / `}` 前的尾逗号，并将字符串内裸换行转义。
pub fn clean_lenient_json(input: &str) -> String {
    let bytes = input.as_bytes();
    let len = bytes.len();
    let mut no_comments = String::with_capacity(len);
    let mut i = 0;
    let mut in_string = false;
    let mut escape = false;

    while i < len {
        let b = bytes[i];
        if in_string {
            let ch = input[i..].chars().next().unwrap_or('\0');
            if escape {
                escape = false;
                no_comments.push(ch);
            } else if ch == '\\' {
                escape = true;
                no_comments.push(ch);
            } else if ch == '"' {
                in_string = false;
                no_comments.push(ch);
            } else if ch == '\n' {
                no_comments.push_str("\\n");
            } else if ch == '\r' {
                // 跳过字符串内裸 CR
            } else {
                no_comments.push(ch);
            }
            i += ch.len_utf8();
            continue;
        }
        if b == b'"' {
            in_string = true;
            no_comments.push('"');
            i += 1;
        } else if b == b'/' && i + 1 < len && bytes[i + 1] == b'/' {
            i += 2;
            while i < len && bytes[i] != b'\n' {
                i += 1;
            }
        } else if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < len && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(len);
        } else {
            let ch = input[i..].chars().next().unwrap_or('\0');
            no_comments.push(ch);
            i += ch.len_utf8();
        }
    }

    // 移除紧跟在 `]` 或 `}` 前的尾逗号
    let out_bytes = no_comments.as_bytes();
    let out_len = out_bytes.len();
    let mut result = String::with_capacity(out_len);
    let mut j = 0;
    let mut in_str = false;
    let mut esc = false;
    while j < out_len {
        let ch = no_comments[j..].chars().next().unwrap_or('\0');
        if in_str {
            if esc {
                esc = false;
            } else if ch == '\\' {
                esc = true;
            } else if ch == '"' {
                in_str = false;
            }
            result.push(ch);
            j += ch.len_utf8();
            continue;
        }
        if ch == '"' {
            in_str = true;
            result.push(ch);
            j += 1;
            continue;
        }
        if ch == ',' {
            let mut k = j + 1;
            while k < out_len && out_bytes[k].is_ascii_whitespace() {
                k += 1;
            }
            if k < out_len && matches!(out_bytes[k], b']' | b'}') {
                j += 1;
                continue;
            }
        }
        result.push(ch);
        j += ch.len_utf8();
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bom_comments_trailing_commas_and_unescaped_newlines() {
        let mut raw = vec![0xEF, 0xBB, 0xBF];
        raw.extend_from_slice(
            r#"{
                // 行注释
                /* 块注释 */
                "id": "demo",
                "homepage": "https://example.com//path/*kept*/",
                "description": "第一行
第二行",
                "tags": ["a", "b", ],
            }"#
            .as_bytes(),
        );
        let parsed = parse_lenient_json(&raw).expect("应能解析宽松 JSONC");
        assert_eq!(parsed["id"], "demo");
        assert_eq!(parsed["homepage"], "https://example.com//path/*kept*/");
        assert_eq!(parsed["description"], "第一行\n第二行");
        assert_eq!(parsed["tags"][1], "b");
    }

    #[test]
    fn handles_unterminated_block_comment_safely() {
        let cleaned = clean_lenient_json(r#"{"id":"x"} /* unclosed"#);
        let parsed: serde_json::Value = serde_json::from_str(&cleaned).unwrap();
        assert_eq!(parsed["id"], "x");
    }
}
