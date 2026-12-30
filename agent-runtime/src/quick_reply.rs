/// Preserve whatever quick reply the user already saw; accepted text wins when present.
pub fn keep_quick_reply(accepted: &str, shown: &str) -> String {
    let accepted = accepted.trim();
    if accepted.is_empty() {
        shown.trim().to_string()
    } else {
        accepted.to_string()
    }
}

/// Join a generated continuation onto the visible quick-reply prefix.
pub fn join_continuation(prefix: &str, next: &str) -> String {
    if prefix.is_empty() {
        return next.to_string();
    }
    if next.is_empty() {
        return prefix.to_string();
    }
    let rest = if let Some(stripped) = next.strip_prefix(prefix) {
        stripped.trim_start()
    } else {
        next
    };
    if rest.is_empty() {
        return prefix.to_string();
    }
    let needs_space = prefix.chars().last().is_some_and(|c| {
        c.is_ascii_alphanumeric() || matches!(c, '.' | ',' | '!' | '?' | ';' | ':')
    }) && rest
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphanumeric());
    if needs_space {
        format!("{prefix} {rest}")
    } else {
        format!("{prefix}{rest}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_shown_quick_reply_and_joins_zh() {
        assert_eq!(keep_quick_reply("", "我是小满。"), "我是小满。");
        assert_eq!(keep_quick_reply("我是小满。", "我是小满。"), "我是小满。");
        assert_eq!(
            join_continuation("我是小满。", "很高兴认识你。"),
            "我是小满。很高兴认识你。"
        );
        assert_eq!(
            join_continuation("我是小满。", "我是小满。很高兴认识你。"),
            "我是小满。很高兴认识你。"
        );
    }

    #[test]
    fn joins_english_with_space_when_needed() {
        assert_eq!(
            join_continuation("I am Xiaoman.", "Nice to meet you."),
            "I am Xiaoman. Nice to meet you."
        );
    }
}
