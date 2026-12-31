import type { Lang } from './config'

export type LegalDocId = 'privacy' | 'terms' | 'license'

export interface LegalSection {
  heading: string
  paragraphs?: string[]
  bullets?: string[]
}

export interface LegalDoc {
  id: LegalDocId
  title: string
  updated: string
  intro: string
  sections: LegalSection[]
}

const zh: Record<LegalDocId, LegalDoc> = {
  privacy: {
    id: 'privacy',
    title: '隐私政策',
    updated: '最后更新：2026 年 12 月 30 日',
    intro:
      '这份隐私政策说明 Small Talk（闲聊）如何处理你的信息：对话保存在你的浏览器里，本应用不把它们上传到自己的服务器。以下说明欧盟《通用数据保护条例》（GDPR）、英国 GDPR、瑞士 FADP、美国加州 CCPA/CPRA、巴西 LGPD 及中国《个人信息保护法》等法律关注的透明度与权利事项。',
    sections: [
      {
        heading: '1. 控制者与联系渠道',
        paragraphs: [
          '本应用是开源项目，由 Small Talk 项目维护者在项目代码仓库中维护，没有独立公司实体，也不设立服务器端账户系统。如对本政策、你的权利或数据处理有疑问，请通过项目仓库提供的联系或议题渠道联系维护者。我们不会虚构数据保护官（DPO）或欧盟代表；如你所在地法律要求指定代表且项目达到适用门槛，将由维护者按法律要求补充公布。',
        ],
      },
      {
        heading: '2. 处理哪些信息、为什么处理、法律依据',
        bullets: [
          '对话与主动消息：你发送的内容、本地生成的回复和主动消息，只在当前浏览器中处理。目的：提供你主动请求的聊天和主动对话功能。依据：履行你的请求/使用功能所必需（GDPR 第 6(1)(b) 条）及本机处理。',
          '对话记忆与设置：较早对话的本地记忆、对话状态（话题、意图、轮次、内心想法、待说想法）、调试开启时的内心活动时间线映射、身份设定、称呼、设置和开关状态保存在浏览器本地存储中。目的：让长对话记得较早内容并保持你的偏好。依据同上；这些数据不离开设备。',
          '下载与静态托管日志：对话模型、记忆模型、可选的小型计算模型和视觉模型只在你点击确认后从静态托管平台或 hf-mirror.com / Hugging Face 下载，下载会使用网络流量，移动网络下可能产生费用；确认页显示大小与流量提示，不自动下载。托管服务会收到 IP 地址、浏览器标识、请求时间与路径等常规网络日志。目的：提供文件、防止滥用与排查访问问题。依据：履行你的请求所必需及维护者的正当利益（GDPR 第 6(1)(f) 条）。该日志由托管平台按其政策保存。',
          '本地知识包、图片与计算：安装的知识包正文和向量保存在 IndexedDB（haidass-knowledge-v1）；添加的图片保存在 IndexedDB（haidass-attachments-v1），聊天记录只保存最近 100 条消息的附件元数据。计算结果、知识包参考片段和图片观察文字只作为当前回复的隐藏上下文，不写入对话记忆、内心活动或聊天记录；故事大纲作为私密内心活动保存（默认不显示），故事正文按普通消息保存并写入记忆。模型推理全部在设备本地完成，不调用云端推理服务。',
          '模型生成代码的本地沙箱：使用小型计算模型时，模型生成的 Lua 代码只在本机 WebAssembly Lua 沙箱中运行一次，沙箱不提供文件、网络或系统接口，并限制指令数、输出长度和运行时间；不执行你输入的文字为代码。运行结果作为隐藏计算参考，不单独上传。',
          '浏览器通知：只有你在浏览器中授予通知权限后，页面在后台时才会显示本地通知，内容由本机生成。依据：你的同意（GDPR 第 6(1)(a) 条）；可在浏览器站点设置中撤回。',
          '语音输入与朗读：语音输入强制使用浏览器内置的离线识别（本地模式）；不支持离线识别的设备会关闭语音输入，不回退到云端识别。若浏览器需要下载离线语音包，首次会提示会消耗流量并经你确认后由浏览器安装。朗读使用系统语音合成。本应用不保存音频。依据：你的操作及浏览器权限。',
          '本应用不使用 Cookie、广告、分析统计、跨站追踪或用户画像；使用浏览器本地存储、IndexedDB（如适用）与服务工作线程缓存，仅用于提供你请求的聊天、记忆与离线功能，属于严格必要的存储。因为页面不上传用户数据，本地功能不需要额外的隐私授权弹窗；只有会消耗流量的下载会提示大小与流量，浏览器通知权限由浏览器询问。',
        ],
      },
      {
        heading: '3. 存储位置、期限与删除',
        bullets: [
          '对话、记忆、身份、设置和缓存只存在你的设备浏览器中，直到你在设置中清空记忆、清除缓存、删除知识包或可选模型、开始新对话，或在浏览器中清除该站点数据。清除模型缓存会删除主模型、记忆模型及已缓存的可选模型文件，但不会自动删除知识包和图片附件；知识包可在设置中删除，图片附件随新对话清空。没有云端副本，本应用无法帮你恢复已清除的本地数据。',
          '主动消息和通知只在页面打开时存在/触发；关闭页面后不会在后台生成或推送。',
          '托管平台保存的访问日志由平台按其保留政策处理，本应用不额外复制或保存这些日志。',
        ],
      },
      {
        heading: '4. 接收方、共享与跨境传输',
        paragraphs: [
          '我们不会出售、出租或向广告商共享你的个人信息，也没有第三方分析工具。对话、记忆和身份设定不会发送给维护者、模型作者或任何第三方。',
          '仅有的外部接收方是：提供静态文件下载的托管服务商、hf-mirror.com 与 Hugging Face（仅在下载模型或知识包时接收常规网络请求信息），以及你选择的浏览器语音服务提供方（如浏览器语音识别需要联网）。如果托管平台在你所在地区以外处理请求（例如欧盟境外的服务器），由其按适用法律及合同（如标准合同条款）提供保障；具体以其隐私政策为准。本应用自身不进行额外的跨境传输，也不向任何云端推理接口发送对话、图片或知识包内容。',
        ],
      },
      {
        heading: '5. 你的权利（欧盟、英国、瑞士、加州及其他地区）',
        bullets: [
          '欧盟/英国/瑞士：你有权访问、更正、删除、限制处理、数据可携带、反对处理，以及撤回基于同意的处理（不影响撤回前的合法性）。由于数据只在本机，你可直接在设置或浏览器站点数据中访问、导出（如浏览器支持）和删除；我们服务器端不持有副本。你也可以向当地数据保护监管机构投诉（欧盟成员国数据保护机构、英国 ICO、瑞士 FDPIC 等）。',
          '美国加州（CCPA/CPRA）：你有权了解、删除、更正、获取副本，以及选择退出个人信息的“出售”或“共享”；我们不出售、也不为跨上下文行为广告而共享个人信息，因此无需选择退出，且不会因你行使权利而歧视你。敏感个人信息不用于推断特征；你可通过设置和浏览器删除本地数据，或通过项目仓库联系维护者。',
          '巴西（LGPD）：你可依 LGPD 查询、更正、删除、匿名化、携带及撤回同意；数据只在本机处理，可通过设置和浏览器操作行使权利，或联系维护者。',
          '中国大陆（PIPL）：本应用不在服务器收集或传输个人信息；你可依法查阅、复制、更正、补充、删除本地个人信息或撤回同意（通过设置与浏览器操作）。不满 14 周岁的未成年人请在监护人同意和指导下使用；其他地区未成年人按当地法定年龄要求由监护人同意。',
          '其他地区：若当地法律赋予你访问、更正、删除、限制、反对或投诉等权利，你可以通过设置、清除浏览器站点数据或项目仓库联系渠道行使；本政策不排除你依法享有的强制性权利。',
        ],
      },
      {
        heading: '6. 自动化决策与模型输出',
        paragraphs: [
          '本应用不进行用户画像，也不进行会对你的权利产生法律或重大影响的自动化决策。主动对话仅由本地计时器在你开启后触发；本地规则与语义决策只用于选择聊天、计算、故事或按需模型，以及是否参考知识包或观察图片，不用于对个人作出法律或重大影响决定。本地求值器、对话模型、小型计算模型和可选的视觉模型都可能不准确或不完整，不代表事实判断。',
        ],
      },
      {
        heading: '7. 未成年人',
        paragraphs: [
          '本应用并非专门面向儿童设计。若你未达到所在地区的数字同意年龄（例如欧盟部分国家为 16 岁、英国为 13 岁、中国不满 14 周岁需监护人同意等），请在监护人同意和指导下使用。由于本应用不在服务器收集个人信息，我们不会在服务器端明知而收集儿童数据。',
        ],
      },
      {
        heading: '8. 通知与主动对话的限制',
        bullets: [
          '主动对话和浏览器通知只在页面打开时运行，包括后台标签页。',
          '通知权限由你在浏览器中决定，通知内容在本地生成，不经过外部推送服务。',
          '关闭页面后，本应用无法主动发起对话或发送通知。',
        ],
      },
      {
        heading: '9. 政策更新与联系',
        paragraphs: [
          '如功能或法律要求变化，我们会更新本政策并修改“最后更新”日期；重大变化会在应用内或项目仓库中提示。更新后继续使用即表示你了解更新内容；如你不同意，可停止使用并清除站点数据。',
          '如需行使权利、提出问题或投诉，请通过项目仓库的联系/议题渠道联系维护者；我们会在适用法律要求的期限内回复。',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    title: '使用声明',
    updated: '最后更新：2026 年 12 月 29 日',
    intro:
      '使用 Small Talk（闲聊）即表示你了解并接受以下使用声明。若你所在地的消费者法律赋予你不可放弃的权利，这些权利不受本声明限制。',
    sections: [
      {
        heading: '1. 按现状提供与消费者权利',
        paragraphs: [
          '本应用按“现状”和“可用”状态提供，不保证不中断、无错误或适合特定用途。下载、加载速度与生成效果取决于你的设备、浏览器和网络。',
          '在法律允许的最大范围内，维护者不对间接损失或数据丢失承担责任；但本声明不排除或限制因故意、重大过失、欺诈、人身伤害或死亡而产生的责任，也不排除或限制你所在地（包括欧盟、英国、瑞士及其他地区）消费者法赋予的不可放弃的法定权利与救济。',
        ],
      },
      {
        heading: '2. 生成内容仅供参考',
        bullets: [
          '回复由本地模型根据上下文和你的设定生成，可能不准确、不完整、重复、冒犯、过时或不符合你的预期。本地计算结果、知识包参考和图片识别也可能出错；小型计算模型生成并交给本地沙箱运行的代码可能给出错误结果。',
          '请自行核实重要信息；不要把生成内容作为医疗、法律、财务、安全等专业决定的唯一依据。',
          '主动对话、表情和 emoji 由本地模型或界面生成，不代表真实情感或事实判断。',
        ],
      },
      {
        heading: '3. 你的使用责任',
        bullets: [
          '你对自己输入、使用和传播的内容负责，并应遵守适用法律法规，不得利用本应用制作或传播违法、侵权、骚扰、仇恨、欺诈或危害他人的内容。',
          '下载的文件会占用设备存储空间；可选的小型计算模型和视觉模型只在点击确认后下载，具体大小以页面提示为准。清除缓存后需要重新下载；知识包和图片附件保存在本机，可分别删除或随新对话清空。',
          '如果你是未成年人，请在监护人同意和指导下使用。',
        ],
      },
      {
        heading: '4. 第三方组件与模型许可',
        paragraphs: [
          '本应用包含的本地模型与开源组件分别受其许可证约束，详见“许可证说明”和项目仓库中的 LICENSES.md。模型输出不代表维护者、模型作者或原模型仓库的观点。',
        ],
      },
      {
        heading: '5. 变更、停止使用与争议',
        paragraphs: [
          '本应用可能随更新调整或删除功能，也可能暂停提供。由于数据保存在你的浏览器中，请自行通过设置或浏览器管理本地数据；停止使用时清除站点数据即可。',
          '本声明未指定单一管辖法律；适用你惯常居住地的强制性法律。若你位于欧盟、英国、瑞士等地，可向当地消费者保护机构或监管机构投诉；争议管辖按当地强制性法律确定。如本声明的任何条款被认定为无效或不可执行，其余条款仍继续有效。',
        ],
      },
    ],
  },
  license: {
    id: 'license',
    title: '许可证说明',
    updated: '最后更新：2026 年 12 月 29 日',
    intro:
      '本应用包含自有代码、模型和第三方开源组件，它们分别受以下许可约束。',
    sections: [
      {
        heading: '应用代码',
        paragraphs: [
          '应用代码采用 MIT 许可证，版权归 2026 Small Talk contributors 所有。完整许可文本见项目根目录的 LICENSE 文件。',
        ],
      },
      {
        heading: '本地模型',
        bullets: [
          'Haidass Chat 2.0 146M 中文/英文对话模型（DALabCommunity/Haidass-Chat-2.0-146M、Haidass-Chat-2.0-146M-zh）：Apache License 2.0。',
          'BAAI bge-base-zh-v1.5、bge-base-en-v1.5 记忆与语义路由模型：MIT License。',
          'SmolLM2-135M-Instruct（HuggingFaceTB/SmolLM2-135M-Instruct，int8 ONNX，小型计算模型）：Apache License 2.0。',
          'SmolVLM-256M-Instruct（HuggingFaceTB/SmolVLM-256M-Instruct，可选视觉模型）：Apache License 2.0。',
          'Whisper-Base（onnx-community/whisper-base，本地语音识别模型）：MIT License。',
          'Kokoro-82M v1.1-zh（onnx-community/Kokoro-82M-v1.1-zh-ONNX，本地中英朗读模型）：Apache License 2.0。',
          '模型文件由对应公开仓库转换为浏览器格式后提供；模型输出不代表开发者或原模型作者的观点。',
        ],
      },
      {
        heading: '开源组件与字体',
        bullets: [
          'Transformers.js (@huggingface/transformers)：Apache License 2.0。',
          '@uzen/kokoro-js 与 phonemizer（Kokoro 朗读运行时与音素化）：Apache License 2.0；pinyin-pro：MIT License。',
          'wasmoon（Lua 5.4 WebAssembly 运行时）与 Lua 5.4：MIT License。',
          'ONNX Runtime Web：MIT License。',
          'React、React DOM：MIT License。',
          'LangChain、LangChain Classic：MIT License。',
          'Radix UI、Tailwind CSS、Zustand、Zod：MIT License。',
          'lucide-react：ISC License。',
          'Geist 字体（@fontsource-variable/geist）：SIL Open Font License 1.1。',
          'Vite、oxlint、TypeScript（仅构建开发使用）：MIT / Apache-2.0 等各自许可。',
          '示例知识包（guide-zh / guide-en）：由本项目编写，MIT License。',
          '唐诗宋词知识包：整理自 chinese-poetry（含“水墨唐诗”与“宋词”数据），MIT License。',
        ],
        paragraphs: ['各组件的完整许可文本随其软件包提供，也可在对应项目的源代码仓库中查看。'],
      },
    ],
  },
}

const en: Record<LegalDocId, LegalDoc> = {
  privacy: {
    id: 'privacy',
    title: 'Privacy Policy',
    updated: 'Last updated: December 30, 2026',
    intro:
      'This Privacy Policy explains how Small Talk handles your information: conversations are stored in your browser, and the app does not upload them to its own servers. It addresses transparency and rights requirements under laws such as the EU GDPR, UK GDPR, Swiss FADP, California CCPA/CPRA, Brazil LGPD and China\'s PIPL.',
    sections: [
      {
        heading: '1. Controller and contact',
        paragraphs: [
          'This is an open-source project maintained by the Small Talk maintainers through the project repository. There is no separate company and no server-side account system. For questions about this policy, your rights or data handling, contact the maintainers through the repository contact or issue channels. We do not invent a Data Protection Officer or EU representative; if local law requires an appointed representative and the project meets the applicable threshold, the maintainers will publish it as required.',
        ],
      },
      {
        heading: '2. What we process, why, and legal bases',
        bullets: [
          'Conversations and proactive messages: messages you send, locally generated replies and proactive messages are processed only in this browser. Purpose: provide the chat and proactive features you requested. Basis: steps necessary to provide the requested service / local processing (GDPR Art. 6(1)(b)).',
          'Conversation memory and settings: local memory of earlier turns, conversation state (topic, intent, turn count, inner thoughts, pending thoughts), the debug timeline mapping of inner activity, identity settings, preferred name, preferences and toggles are saved in browser local storage. Purpose: remember earlier conversation and keep your preferences. Same basis; this data does not leave the device.',
          'Downloads and static-host logs: chat models, memory models, the optional small calculation model and optional vision model are downloaded from a static hosting platform or hf-mirror.com / Hugging Face only after you click to confirm. Downloading uses network data and may cost money on mobile data; the confirmation page shows the size and data warning, and downloads never start automatically. The host receives ordinary network logs such as IP address, browser identity, request time and path. Purpose: deliver files, prevent abuse and troubleshoot access. Basis: necessary for the requested service and legitimate interests of the maintainers (GDPR Art. 6(1)(f)). The host retains these logs under its own policy.',
          'Local knowledge packs, images and calculation: installed pack text and vectors live in IndexedDB (haidass-knowledge-v1); added images live in IndexedDB (haidass-attachments-v1), while chat history stores only attachment metadata for the latest 100 messages. Calculation results, knowledge references and image observations are used only as hidden context for the current reply and are not written to conversation memory, inner activity or chat history. Story outlines are kept as private inner activity (hidden by default); story replies are saved and added to memory like normal messages. All model inference runs on your device; no cloud inference service is called.',
          'Local sandbox for model-generated code: when you use the small calculation model, the Lua code it generates runs once in a local WebAssembly Lua sandbox with no file, network or system APIs, capped instructions, output length and runtime. Text you type is never executed as code. The result is used only as hidden calculation context and is not uploaded separately.',
          'Browser notifications: only after you grant notification permission in your browser, local notifications are shown while the page is in the background. Content is generated locally. Basis: your consent (GDPR Art. 6(1)(a)), withdrawable in browser site settings.',
          'Voice input and spoken replies: voice input forces the browser\'s built-in on-device recognition (local mode); devices without local recognition have voice input disabled and never fall back to cloud recognition. If the browser needs to download an offline speech pack, the app first warns that this uses network data and asks for confirmation before the browser installs it. Spoken replies use system speech synthesis. The app does not store audio. Basis: your action and browser permission.',
          'The app uses no cookies, ads, analytics, cross-site tracking or profiling. Browser local storage, IndexedDB (where used) and service-worker caches are used only for the chat, memory and offline features you request and are strictly necessary storage. Because the page does not upload user data, local features need no separate privacy consent prompt; only traffic-consuming downloads show size and data warnings, and browser notifications ask for the browser permission.',
        ],
      },
      {
        heading: '3. Where data is stored, retention and deletion',
        bullets: [
          'Conversations, memory, identity, settings and cache remain in your browser on your device until you clear memory, clear the cache, delete knowledge packs or optional models, start a new chat, or clear this site\'s data in your browser. Clearing the model cache removes the main model, memory model and cached optional models, but does not automatically remove knowledge packs or image attachments; delete packs in Settings and start a new chat to clear images. There is no cloud copy, and the app cannot restore locally deleted data.',
          'Proactive messages and notifications exist or trigger only while the page is open. Nothing is generated or pushed in the background after the page is closed.',
          'Access logs kept by the hosting platform are retained under that platform\'s policy. The app does not separately copy or store those logs.',
        ],
      },
      {
        heading: '4. Recipients, sharing and international transfers',
        paragraphs: [
          'We do not sell, rent or share your personal information with advertisers, and there are no third-party analytics tools. Conversations, memory and identity settings are not sent to the maintainers, model authors or any third party.',
          'The only external recipients are the static hosting provider that delivers files, hf-mirror.com and Hugging Face (which receive ordinary network request information only when you download models or knowledge packs), and the browser speech provider you choose to use, where speech recognition requires a network connection. If the hosting platform processes requests outside your region (for example, EU requests handled on servers elsewhere), it provides safeguards under applicable law and its contracts, such as standard contractual clauses; see its privacy policy. The app itself makes no additional international transfers and sends no conversations, images or knowledge content to any cloud inference API.',
        ],
      },
      {
        heading: '5. Your rights (EEA, UK, Switzerland, California and elsewhere)',
        bullets: [
          'EEA / UK / Switzerland: you have rights to access, rectification, erasure, restriction, data portability, objection and withdrawal of consent (without affecting prior lawful processing). Because data is local, you can access, export (where your browser supports it) and delete it directly in Settings or browser site data; we hold no server-side copy. You may also lodge a complaint with your supervisory authority (EU/EEA data protection authority, UK ICO, Swiss FDPIC or similar).',
          'California (CCPA/CPRA): you have rights to know, delete, correct and obtain a copy, and to opt out of the "sale" or "sharing" of personal information. We do not sell or share personal information for cross-context behavioral advertising, so there is nothing to opt out of, and we will not discriminate against you for exercising your rights. Sensitive personal information is not used to infer characteristics. You can delete local data in Settings and browser site data or contact the maintainers through the repository.',
          'Brazil (LGPD): you may request access, correction, deletion, anonymization, portability and withdrawal of consent under the LGPD. Data is processed locally on your device and can be managed in Settings and your browser, or by contacting the maintainers.',
          'Mainland China (PIPL): the app does not collect or transmit personal information to its own servers. You may exercise rights to access, copy, correct or supplement, delete local personal information, or withdraw consent through Settings and your browser. Where required by local law, minors under 14 should use the app with guardian consent and guidance; in other regions, the local statutory age applies.',
          'Other regions: where local law grants rights of access, correction, deletion, restriction, objection or complaint, you can exercise them through Settings, clearing browser site data or the repository contact channel. Nothing in this policy excludes mandatory rights you have under applicable law.',
        ],
      },
      {
        heading: '6. Automated decision-making and model output',
        paragraphs: [
          'The app does not profile users or make automated decisions that produce legal or similarly significant effects. Proactive chat is triggered only by a local timer when you enable it; local rules and semantic decisions are used only to choose chat, calculation, story or an on-demand model, and whether to use knowledge packs or read an image, not to make legal or similarly significant decisions about you. Local evaluation, the chat model, the small calculation model and the optional vision model may all be inaccurate or incomplete and are not factual judgments.',
        ],
      },
      {
        heading: '7. Children',
        paragraphs: [
          'The app is not specifically directed to children. If you are below your region\'s digital age of consent (for example, 16 in some EU countries, 13 in the UK, or under 14 in mainland China requiring guardian consent), please use the app with guardian consent and guidance. Because the app does not collect personal information on its servers, we do not knowingly collect children\'s data server-side.',
        ],
      },
      {
        heading: '8. Notifications and proactive chat limits',
        bullets: [
          'Proactive chat and browser notifications run only while the page is open, including in a background tab.',
          'Notification permission is controlled in your browser; notification content is generated locally and does not pass through an external push service.',
          'When the page is closed, the app cannot start a conversation or send a notification.',
        ],
      },
      {
        heading: '9. Updates and contact',
        paragraphs: [
          'If features or legal requirements change, we will update this policy and its "Last updated" date; material changes will be indicated in the app or repository. Continuing to use the app after an update means you have reviewed it; if you disagree, stop using the app and clear site data.',
          'To exercise rights, ask questions or raise a concern, contact the maintainers through the project repository contact or issue channels. We will respond within the period required by applicable law.',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    title: 'Terms of Use',
    updated: 'Last updated: December 29, 2026',
    intro:
      'By using Small Talk, you acknowledge and accept these terms. If consumer law where you live gives you rights that cannot be waived, those rights are not limited by these terms.',
    sections: [
      {
        heading: '1. Provided as is and consumer rights',
        paragraphs: [
          'The app is provided "as is" and "as available", without warranties of uninterrupted availability, freedom from errors or fitness for a particular purpose. Download and generation speed depend on your device, browser and network.',
          'To the maximum extent permitted by law, the maintainers are not liable for indirect loss or data loss. However, these terms do not exclude or limit liability for intentional misconduct, gross negligence, fraud, personal injury or death, nor any mandatory consumer rights and remedies under the laws of your location (including the EU, UK, Switzerland and elsewhere).',
        ],
      },
      {
        heading: '2. Generated content is for reference only',
        bullets: [
          'Replies are generated locally from context and your settings. They may be inaccurate, incomplete, repetitive, offensive, outdated or not what you expected. Local calculation results, knowledge-pack references and image observations may be wrong, and code generated by the small calculation model and run in the local sandbox may produce an incorrect result.',
          'Verify important information yourself. Do not rely on generated content as the sole basis for medical, legal, financial or safety decisions.',
          'Proactive messages, stickers and emoji are generated by the local model or interface and do not represent real feelings or factual judgment.',
        ],
      },
      {
        heading: '3. Your responsibilities',
        bullets: [
          'You are responsible for the content you enter, use and share, and must follow applicable laws. Do not use the app to create or spread unlawful, infringing, harassing, hateful, fraudulent or harmful content.',
          'Downloaded files use device storage. The optional small calculation model and vision model download only after you confirm, and sizes are shown on the page. Clearing the cache means downloading them again; knowledge packs and image attachments stay on this device until you delete them or start a new chat.',
          'If you are a minor, use the app with the consent and guidance of a parent or guardian.',
        ],
      },
      {
        heading: '4. Third-party components and model licenses',
        paragraphs: [
          'Local models and open-source components included in the app are governed by their respective licenses; see the License Notice and LICENSES.md in the repository. Model outputs do not represent the views of the maintainers, model authors or original model repositories.',
        ],
      },
      {
        heading: '5. Changes, stopping use and disputes',
        paragraphs: [
          'Features may change or be removed in updates, and the app may become unavailable. Because data lives in your browser, manage it through Settings or your browser; to stop using the app, clear its site data.',
          'These terms do not designate a single governing law; mandatory law in your habitual residence applies. If you are in the EU, UK, Switzerland or similar regions, you may complain to local consumer protection or regulatory authorities; jurisdiction is determined by mandatory local law. If any provision is held invalid or unenforceable, the remaining provisions remain in effect.',
        ],
      },
    ],
  },
  license: {
    id: 'license',
    title: 'License Notice',
    updated: 'Last updated: December 29, 2026',
    intro:
      'This app includes its own code, local models and third-party open-source components under the following licenses.',
    sections: [
      {
        heading: 'Application code',
        paragraphs: [
          'Application code is licensed under the MIT License, copyright 2026 Small Talk contributors. The full text is in the LICENSE file at the project root.',
        ],
      },
      {
        heading: 'Local models',
        bullets: [
          'Haidass Chat 2.0 146M Chinese/English chat models (DALabCommunity/Haidass-Chat-2.0-146M and Haidass-Chat-2.0-146M-zh): Apache License 2.0.',
          'BAAI bge-base-zh-v1.5 and bge-base-en-v1.5 memory and semantic routing models: MIT License.',
          'SmolLM2-135M-Instruct (HuggingFaceTB/SmolLM2-135M-Instruct, int8 ONNX, small calculation model): Apache License 2.0.',
          'SmolVLM-256M-Instruct (HuggingFaceTB/SmolVLM-256M-Instruct, optional vision model): Apache License 2.0.',
          'Whisper-Base (onnx-community/whisper-base, local speech recognition model): MIT License.',
          'Kokoro-82M v1.1-zh (onnx-community/Kokoro-82M-v1.1-zh-ONNX, local Chinese/English read-aloud model): Apache License 2.0.',
          'Model files are converted for browser use from their public repositories. Model outputs do not represent the views of the developers or model authors.',
        ],
      },
      {
        heading: 'Open-source components and fonts',
        bullets: [
          'Transformers.js (@huggingface/transformers): Apache License 2.0.',
          '@uzen/kokoro-js and phonemizer (Kokoro read-aloud runtime and phonemization): Apache License 2.0; pinyin-pro: MIT License.',
          'wasmoon (Lua 5.4 WebAssembly runtime) and Lua 5.4: MIT License.',
          'ONNX Runtime Web: MIT License.',
          'React and React DOM: MIT License.',
          'LangChain and LangChain Classic: MIT License.',
          'Radix UI, Tailwind CSS, Zustand and Zod: MIT License.',
          'lucide-react: ISC License.',
          'Geist font (@fontsource-variable/geist): SIL Open Font License 1.1.',
          'Vite, oxlint and TypeScript (build and development only): their respective MIT / Apache-2.0 terms.',
          'Example knowledge packs (guide-zh / guide-en): written for this project under the MIT License.',
          'Tang and Song poetry pack: adapted from chinese-poetry (including the Shuimotangshi and Song ci datasets), MIT License.',
        ],
        paragraphs: ['Full license texts ship with each package and are available in their source repositories.'],
      },
    ],
  },
}

export const LEGAL_DOCS: Record<Lang, Record<LegalDocId, LegalDoc>> = { zh, en }
