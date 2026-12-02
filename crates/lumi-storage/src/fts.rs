//! 零依赖纯 Rust CJK 2-gram 分词与 FTS5 安全查询转义。
//!
//! 严禁把用户输入直接拼入 `MATCH` 表达式：所有查询必须经过 [`build_fts5_query`]
//! 逐词转义双引号并拼装前缀匹配，彻底杜绝 FTS5 语法报错与操作符注入。

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xF900..=0xFAFF
            | 0x20000..=0x2A6DF
            | 0x2A700..=0x2B73F
            | 0x2B740..=0x2B81F
            | 0x2B820..=0x2CEAF
    )
}

/// 将任意中英文文本转为适合 FTS5 索引的分词串：
/// - 英文/数字词转小写原样保留；
/// - 连续中文字符拆成单字 + 2-gram，保证单字与任意两字片段都能亚毫秒命中。
pub fn tokenize_for_index(input: &str) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut ascii_buf = String::new();
    let mut cjk_run: Vec<char> = Vec::new();

    let flush_ascii = |buf: &mut String, out: &mut Vec<String>| {
        if !buf.is_empty() {
            out.push(std::mem::take(buf));
        }
    };
    let flush_cjk = |run: &mut Vec<char>, out: &mut Vec<String>| {
        if run.is_empty() {
            return;
        }
        for &ch in run.iter() {
            out.push(ch.to_string());
        }
        for pair in run.windows(2) {
            let mut s = String::with_capacity(8);
            s.push(pair[0]);
            s.push(pair[1]);
            out.push(s);
        }
        run.clear();
    };

    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            flush_cjk(&mut cjk_run, &mut tokens);
            ascii_buf.push(ch.to_ascii_lowercase());
        } else if is_cjk(ch) {
            flush_ascii(&mut ascii_buf, &mut tokens);
            cjk_run.push(ch);
        } else {
            flush_ascii(&mut ascii_buf, &mut tokens);
            flush_cjk(&mut cjk_run, &mut tokens);
        }
    }
    flush_ascii(&mut ascii_buf, &mut tokens);
    flush_cjk(&mut cjk_run, &mut tokens);

    tokens.join(" ")
}

/// 将原始搜索词转义为安全的 FTS5 `MATCH` 表达式；空查询返回 `None`。
pub fn build_fts5_query(raw: &str) -> Option<String> {
    let mut terms: Vec<String> = Vec::new();
    let mut ascii_buf = String::new();
    let mut cjk_run: Vec<char> = Vec::new();

    let push_escaped = |term: &str, prefix: bool, out: &mut Vec<String>| {
        let escaped = term.replace('"', "\"\"");
        if escaped.is_empty() {
            return;
        }
        if prefix {
            out.push(format!("\"{escaped}\"*"));
        } else {
            out.push(format!("\"{escaped}\""));
        }
    };

    let flush_ascii = |buf: &mut String, out: &mut Vec<String>| {
        if !buf.is_empty() {
            let token = std::mem::take(buf);
            push_escaped(&token, true, out);
        }
    };
    let flush_cjk = |run: &mut Vec<char>, out: &mut Vec<String>| {
        if run.is_empty() {
            return;
        }
        if run.len() == 1 {
            push_escaped(&run[0].to_string(), false, out);
        } else {
            for pair in run.windows(2) {
                let mut s = String::with_capacity(8);
                s.push(pair[0]);
                s.push(pair[1]);
                push_escaped(&s, false, out);
            }
        }
        run.clear();
    };

    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            flush_cjk(&mut cjk_run, &mut terms);
            ascii_buf.push(ch.to_ascii_lowercase());
        } else if is_cjk(ch) {
            flush_ascii(&mut ascii_buf, &mut terms);
            cjk_run.push(ch);
        } else {
            flush_ascii(&mut ascii_buf, &mut terms);
            flush_cjk(&mut cjk_run, &mut terms);
        }
    }
    flush_ascii(&mut ascii_buf, &mut terms);
    flush_cjk(&mut cjk_run, &mut terms);

    (!terms.is_empty()).then(|| terms.join(" AND "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokenizes_cjk_bigrams_and_ascii() {
        let idx = tokenize_for_index("机械动力 Create-1.21");
        assert!(idx.contains("机械"));
        assert!(idx.contains("械动"));
        assert!(idx.contains("动力"));
        assert!(idx.contains("create-1"));
        assert!(idx.contains("21"));
    }

    #[test]
    fn escapes_hostile_fts5_operators() {
        let q = build_fts5_query(r#"sodium OR "bad"* NEAR/3 )("#);
        assert!(q.is_some());
        let text = q.unwrap_or_default();
        assert!(!text.contains("NEAR/3"));
        assert!(text.contains("\"sodium\"*"));
    }
}
