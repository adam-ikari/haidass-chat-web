import { LANG } from './config'

const ZH_META_RE =
  /(提示词?|指令|系统消息|对话记录|上下文|预测|推测|用户|对方|内部|思考过程|分析过程|模型|助手|人工智能|语言模型|作为\s*AI|\bAI\b|上面(?:的|说)|新角度|换一个?角度|不要重复|重复(?:上面|内容|句子)|问号|一两句|规则|要求|任务|生成|回复格式)/i

const EN_META_RE =
  /\b(prompt|instruction|system|conversation history|context|predict\w*|user|the other person|internal|analysis|model|assistant|AI|language model|above|new angle|repeat\w*|question mark|one or two|rule|task|generate|format)\b/i

const AI_SELF_RE =
  /(?:作为|我是|我是个|我是一个|我是一名|我只是个?)[^，。！？\n]{0,8}(?:AI|人工智能|语言模型|聊天机器人|机器人|虚拟助手|虚拟角色|助手|程序|软件|机器|算法)|(?:是个|是)[^，。！？\n]{0,6}(?:程序|机器人|AI|人工智能|语言模型)|(?:我)?不是(?:真人|人类|真实的人)|不是真人|不是人类|as an AI|I(?:'m| am)(?: just)?[^.!?\n]{0,12}(?:AI|artificial|language model|chatbot|chat ?bot|assistant|program|robot|bot)|language model|chat ?bot/i

const REPLY_ECHO_RE =
  /(说话方式|对话方式|回复要求|回复风格|这条要求|这条规则|这条提示|不要提(?:及)?(?:这条)?(?:要求|规则|提示)|reply style|this note|this rule)/i

const INNER_LEAK_RE =
  /(内心(?:的)?想法|心里(?:的)?想法|刚才(?:的)?想法|内心活动|内心独白|思考过程|推理过程|系统提示|提示词|上下文|对话历史|故事大纲|大纲|outline|你刚才那句[“"][^”"]*[“"]|private thought|inner thought|thinking process|chain of thought|system prompt|conversation history)/i

const META_HISTORY_RE =
  /(刚才那版|上一版|上一轮回答|初步回答|草稿|内部流程|没看到之前|没看到前面|看不到之前|无法看到之前|没看到(?:你的)?对话|记混了|记错了|没发出来|补一下刚才|内心想法|裁决过程|previous draft|last draft|draft reply|preliminary reply|internal process|adjudicat|cannot see (?:the )?(?:previous|earlier|your) (?:conversation|message|messages)|did you misremember|misremembered|repeat it so I can|send it again)/i

const AI_TONE_RE =
  /(希望[^。！？\n]{0,14}帮助|还有什么(?:可以|需要)?(?:帮|帮助)|很高兴(?:为您|为你)?(?:服务|解答)|如果您还有|随时(?:为|向)我提问|有什么我可以帮|让我来(?:帮你|为你)|当然可以[，！!]|以下(?:是|为)我|let me know if you (?:need|have)|hope (?:this|that) helps|i(?:'m| am) here to help|feel free to ask|happy to help|certainly[!,])/i

function stripStageDirections(text: string): string {
  return text
    .replace(/<\|[^>]*\|>/g, '')
    .replace(/\uFFFD/g, '')
    .replace(/（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .replace(/\n+/g, '\u0000')
    .replace(/([。！？!?])\s*/g, '$1\u0000')
    .replace(/([.])\s+(?=[A-Z\u4e00-\u9fff“"'])/g, '$1\u0000')
    .split('\u0000')
    .map((s) => s.trim())
    .filter(Boolean)
}

function stripRolePrefix(text: string): string {
  return text
    .replace(/^(?:[-*•]\s*)?(?:助手|assistant|AI|模型|回复|回答)\s*[：:]\s*/i, '')
    .replace(/^[，,、：:\s]+/, '')
    .trim()
}

function joinSentences(parts: string[]): string {
  return (LANG === 'zh' ? parts.join('') : parts.join(' ')).replace(/\s+/g, ' ').trim()
}

/** Remove prompt echoes, reasoning, stage directions and role labels from proactive output. */
const PROACTIVE_META_RE =
  /(?:直接发|发(?:这|那)?句|说(?:这|那)?句|发消息|主动开口|想发(?:的)?话|该不该发|要不要发|写一句|这句话|下一句|send (?:this|that|a message)|message itself|speaks? first)/i
const PROACTIVE_PREFIX_RE =
  /^(?:(?:那就|那|好|嗯)[，,、\s]*)?(?:直接|主动)?(?:发|说|回复)(?:一句|这句|消息|句话)?[：:，,]\s*/i

export function sanitizeProactiveReply(text: string): string {
  const cleaned = stripStageDirections(text).replace(PROACTIVE_PREFIX_RE, '').trim()
  if (!cleaned) return ''
  const metaRe = LANG === 'zh' ? ZH_META_RE : EN_META_RE
  const kept = splitSentences(cleaned)
    .map(stripRolePrefix)
    .filter(
      (s) =>
        s.length > 0 &&
        !metaRe.test(s) &&
        !PROACTIVE_META_RE.test(s) &&
        !AI_SELF_RE.test(s) &&
        !INNER_LEAK_RE.test(s),
    )
  const result = joinSentences(kept)
  return /[A-Za-z\u4e00-\u9fff0-9]{2,}|\p{Extended_Pictographic}/u.test(result) ? result : ''
}

/** Clean normal replies: strip template tags, role labels and self-descriptions as an AI. */
export function sanitizeAssistantReply(text: string): string {
  const cleaned = text
    .replace(/<\|[^>]*\|>/g, '')
    .replace(/\uFFFD/g, '')
    .trim()
  if (!cleaned) return ''
  const sentences = splitSentences(cleaned)
  const kept = sentences
    .map(stripRolePrefix)
    .filter(
      (s) =>
        s.length > 0 &&
        !AI_SELF_RE.test(s) &&
        !REPLY_ECHO_RE.test(s) &&
        !INNER_LEAK_RE.test(s) &&
        !META_HISTORY_RE.test(s) &&
        !AI_TONE_RE.test(s),
    )
  return joinSentences(kept)
}


/** Clean a story outline draft (kept hidden unless debug shows inner activity). */
export function sanitizeStoryOutline(text: string): string {
  return text
    .replace(/<\|[^>]*\|>/g, '')
    .replace(/\uFFFD/g, '')
    .replace(/^\s*(?:故事)?(?:大纲|设定)\s*[：:]\s*/i, '')
    .trim()
}
