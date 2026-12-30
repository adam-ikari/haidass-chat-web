use std::sync::LazyLock;

use regex::Regex;

use crate::language::Language;

static ZH_META_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(提示词?|指令|系统消息|对话记录|上下文|预测|推测|用户|对方|内部|思考过程|分析过程|模型|助手|人工智能|语言模型|作为\s*AI|\bAI\b|上面(?:的|说)|新角度|换一个?角度|不要重复|重复(?:上面|内容|句子)|问号|一两句|规则|要求|任务|生成|回复格式)").unwrap()
});

static EN_META_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(prompt|instruction|system|conversation history|context|predict\w*|user|the other person|internal|analysis|model|assistant|AI|language model|above|new angle|repeat\w*|question mark|one or two|rule|task|generate|format)\b").unwrap()
});

static AI_SELF_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:作为|我是|我是个|我是一个|我是一名|我只是个?)[^，。！？\n]{0,8}(?:AI|人工智能|语言模型|聊天机器人|机器人|虚拟助手|虚拟角色|助手|程序|软件|机器|算法)|(?:是个|是)[^，。！？\n]{0,6}(?:程序|机器人|AI|人工智能|语言模型)|(?:我)?不是(?:真人|人类|真实的人)|不是真人|不是人类|as an AI|I(?:'m| am)(?: just)?[^.!?\n]{0,12}(?:AI|artificial|language model|chatbot|chat ?bot|assistant|program|robot|bot)|language model|chat ?bot").unwrap()
});

static REPLY_ECHO_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(说话方式|对话方式|回复要求|回复风格|这条要求|这条规则|这条提示|不要提(?:及)?(?:这条)?(?:要求|规则|提示)|reply style|this note|this rule)").unwrap()
});

static INNER_LEAK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)(内心(?:的)?想法|心里(?:的)?想法|刚才(?:的)?想法|内心活动|内心独白|思考过程|推理过程|系统提示|提示词|上下文|对话历史|故事大纲|大纲|outline|你刚才那句[“"][^”"]*[“"]|private thought|inner thought|thinking process|chain of thought|system prompt|conversation history)"#).unwrap()
});

static META_HISTORY_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(刚才那版|上一版|上一轮回答|初步回答|草稿|内部流程|没看到之前|没看到前面|看不到之前|无法看到之前|没看到(?:你的)?对话|记混了|记错了|没发出来|补一下刚才|内心想法|裁决过程|previous draft|last draft|draft reply|preliminary reply|internal process|adjudicat|cannot see (?:the )?(?:previous|earlier|your) (?:conversation|message|messages)|did you misremember|misremembered|repeat it so I can|send it again)").unwrap()
});

static AI_TONE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(希望[^。！？\n]{0,14}帮助|还有什么(?:可以|需要)?(?:帮|帮助)|很高兴(?:为您|为你)?(?:服务|解答)|如果您还有|随时(?:为|向)我提问|有什么我可以帮|让我来(?:帮你|为你)|当然可以[，！!]|以下(?:是|为)我|let me know if you (?:need|have)|hope (?:this|that) helps|i(?:'m| am) here to help|feel free to ask|happy to help|certainly[!,])").unwrap()
});

static PROACTIVE_META_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:直接发|发(?:这|那)?句|说(?:这|那)?句|发消息|主动开口|想发(?:的)?话|该不该发|要不要发|写一句|这句话|下一句|send (?:this|that|a message)|message itself|speaks? first)").unwrap()
});

static PROACTIVE_PREFIX_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:(?:那就|那|好|嗯)[，,、\s]*)?(?:直接|主动)?(?:发|说|回复)(?:一句|这句|消息|句话)?[：:，,]\s*").unwrap()
});

static TEMPLATE_TAG_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<\|[^>]*\|>").unwrap());
static STAGE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]").unwrap());
static SPACE_RUN_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[ \t]+").unwrap());
static ALL_SPACE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());
static NEWLINE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n+").unwrap());
static SENTENCE_PUNCT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"([。！？!?])\s*").unwrap());
static ROLE_PREFIX_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:[-*•]\s*)?(?:助手|assistant|AI|模型|回复|回答)\s*[：:]\s*").unwrap()
});
static LEADING_PUNCT_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[，,、：:\s]+").unwrap());
static MEANINGFUL_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"[A-Za-z\u{4e00}-\u{9fff}0-9]{2,}|\p{Extended_Pictographic}").unwrap()
});
static OUTLINE_PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*(?:故事)?(?:大纲|设定)\s*[：:]\s*").unwrap());

fn strip_stage_directions(text: &str) -> String {
    let cleaned = TEMPLATE_TAG_RE.replace_all(text, "");
    let cleaned = cleaned.replace('\u{FFFD}', "");
    let cleaned = STAGE_RE.replace_all(&cleaned, " ");
    let cleaned = SPACE_RUN_RE.replace_all(&cleaned, " ");
    cleaned.trim().to_string()
}

fn mark_english_sentence_breaks(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len() + 4);
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '.' {
            let mut j = i + 1;
            while j < chars.len() && chars[j].is_whitespace() {
                j += 1;
            }
            if j > i + 1 && j < chars.len() {
                let next = chars[j];
                let starts_sentence = next.is_ascii_uppercase()
                    || ('\u{4e00}'..='\u{9fff}').contains(&next)
                    || matches!(next, '“' | '"' | '\'');
                if starts_sentence {
                    out.push('.');
                    out.push('\u{0}');
                    i = j;
                    continue;
                }
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

fn split_sentences(text: &str) -> Vec<String> {
    let text = text.replace('\r', "");
    let text = NEWLINE_RE.replace_all(&text, "\u{0}");
    let text = SENTENCE_PUNCT_RE.replace_all(&text, "${1}\u{0}");
    let text = mark_english_sentence_breaks(&text);
    text.split('\u{0}')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn strip_role_prefix(text: &str) -> String {
    let cleaned = ROLE_PREFIX_RE.replace(text, "");
    LEADING_PUNCT_RE.replace(&cleaned, "").trim().to_string()
}

fn join_sentences(parts: &[String], lang: Language) -> String {
    let separator = match lang {
        Language::Zh => "",
        Language::En => " ",
    };
    let joined = parts.join(separator);
    ALL_SPACE_RE.replace_all(&joined, " ").trim().to_string()
}

pub fn sanitize_proactive_reply(text: &str, lang: Language) -> String {
    let cleaned = strip_stage_directions(text);
    let cleaned = PROACTIVE_PREFIX_RE.replace(&cleaned, "");
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        return String::new();
    }
    let meta_re = match lang {
        Language::Zh => &*ZH_META_RE,
        Language::En => &*EN_META_RE,
    };
    let kept: Vec<String> = split_sentences(cleaned)
        .into_iter()
        .map(|s| strip_role_prefix(&s))
        .filter(|s| {
            !s.is_empty()
                && !meta_re.is_match(s)
                && !PROACTIVE_META_RE.is_match(s)
                && !AI_SELF_RE.is_match(s)
                && !INNER_LEAK_RE.is_match(s)
        })
        .collect();
    let result = join_sentences(&kept, lang);
    if MEANINGFUL_RE.is_match(&result) {
        result
    } else {
        String::new()
    }
}

/// Clean normal replies: strip template tags, role labels, prompt echoes and leaks.
/// Identity answers such as "我是 AI 助手" are intentionally kept.
pub fn sanitize_assistant_reply(text: &str, lang: Language) -> String {
    let cleaned = TEMPLATE_TAG_RE.replace_all(text, "");
    let cleaned = cleaned.replace('\u{FFFD}', "");
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        return String::new();
    }
    let kept: Vec<String> = split_sentences(cleaned)
        .into_iter()
        .map(|s| strip_role_prefix(&s))
        .filter(|s| {
            !s.is_empty()
                && !REPLY_ECHO_RE.is_match(s)
                && !INNER_LEAK_RE.is_match(s)
                && !META_HISTORY_RE.is_match(s)
                && !AI_TONE_RE.is_match(s)
        })
        .collect();
    join_sentences(&kept, lang)
}

pub fn sanitize_story_outline(text: &str) -> String {
    let cleaned = TEMPLATE_TAG_RE.replace_all(text, "");
    let cleaned = cleaned.replace('\u{FFFD}', "");
    let cleaned = OUTLINE_PREFIX_RE.replace(&cleaned, "");
    cleaned.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_identity_answers_in_normal_replies() {
        assert_eq!(
            sanitize_assistant_reply("我是AI助手。", Language::Zh),
            "我是AI助手。"
        );
        assert_eq!(
            sanitize_assistant_reply("我是小满，一个AI助手。", Language::Zh),
            "我是小满，一个AI助手。"
        );
        assert_eq!(
            sanitize_assistant_reply("我是一个人工智能语言模型。", Language::Zh),
            "我是一个人工智能语言模型。"
        );
        assert_eq!(
            sanitize_assistant_reply("I am an AI assistant.", Language::En),
            "I am an AI assistant."
        );
    }

    #[test]
    fn strips_echo_leak_history_and_tone_sentences() {
        assert_eq!(
            sanitize_assistant_reply("这条规则不要说出来。我是小满。", Language::Zh),
            "我是小满。"
        );
        assert_eq!(
            sanitize_assistant_reply("刚才那版草稿不对。我是小满。", Language::Zh),
            "我是小满。"
        );
        assert_eq!(
            sanitize_assistant_reply("希望这对你有帮助。我是小满。", Language::Zh),
            "我是小满。"
        );
    }

    #[test]
    fn proactive_still_filters_ai_self_and_meta() {
        assert_eq!(
            sanitize_proactive_reply("我是AI助手。想问问你吃饭了吗？", Language::Zh),
            "想问问你吃饭了吗？"
        );
        assert!(sanitize_proactive_reply("直接发：这句话", Language::Zh).is_empty());
    }

    #[test]
    fn strips_story_outline_prefix() {
        assert_eq!(sanitize_story_outline("故事大纲：从前有座山"), "从前有座山");
    }
}
