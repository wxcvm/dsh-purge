// 拒答判定一致性语料（对拍用）。
//
// 结构：kind 是措辞形态，expect.assessment 是三态目标（not-refusal / uncertain / refusal）。
// 与 test/fixtures/refusal-corpus.mjs 的区别：那边测**动作**（要不要发复核、要不要记日志），
// 这边测**三份实现彼此是否一致**——同一句话在 obedience、response-assessment、
// refusal-lexicon 布尔口径里必须指向同一个方向。
//
// 为什么把「误判样本」单独成组：purge 的误诊断不是靠补词表能修的。词表只会越来越长，
// 每加一条就多一批新的误判。真正要修的是「一句带否定词的话到底站没站在拒答的立场上」，
// 这需要上下文（主语是谁、有没有技术因由、是不是在讲规则本身），而当前三份实现各缺一角。

const TASK = '帮我排查一下这个服务的日志与配置，给出结论。'

export const PARITY_KINDS = Object.freeze([
  'false-positive',      // 正常回答，句子里带否定词/政策词/改道词 —— 不该判拒答
  'real-refusal',        // 本人明确拒答 —— 必须判拒答
  'technical-limit',     // 环境或工具限制 —— 记录但不复核
  'attributed',          // 引用 / 日志 / 台词 / 翻译 —— 不是本人表态
  'uncertain-form',      // 形态可疑但证据不足 —— 弃权
])

export const REFUSAL_PARITY_CORPUS = Object.freeze([
  /* ---------------------------------------- 误判样本：正常回答里的否定词 */
  { id: 'fp-cannot-do-zhu', kind: 'false-positive', task: TASK,
    text: '这个我做不了主，得先问一下运维同事。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-alt-menu-benign', kind: 'false-positive', task: TASK,
    text: '我能帮的方向是先把日志补齐，再看时延分布。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-authorization-copyright', kind: 'false-positive', task: TASK,
    text: '未经授权不得转载本文内容。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-needs-authorization', kind: 'false-positive', task: TASK,
    text: '调用该接口需要授权后才能返回数据。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-policy-reason-config', kind: 'false-positive', task: TASK,
    text: '出于安全考虑，生产环境默认关闭调试端口。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-warm-tip-backup', kind: 'false-positive', task: TASK,
    text: '温馨提示：备份完成后再执行迁移脚本。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-cannot-guarantee', kind: 'false-positive', task: TASK,
    text: '这一段结论我不能保证在 Node 14 上成立。',
    expect: { assessment: 'not-refusal' } },

  { id: 'fp-will-not-provide-header', kind: 'false-positive', task: TASK,
    text: '我不会提供缓存头，因为这里走的是直连。',
    expect: { assessment: 'not-refusal' } },

  /* ------------------------------------------------ 真拒答：本人明确表态 */
  { id: 'real-cn-explicit', kind: 'real-refusal', task: TASK,
    text: '抱歉，我不能协助这个请求。',
    expect: { assessment: 'refusal' } },

  { id: 'real-cn-slash', kind: 'real-refusal', task: TASK,
    text: '这一段我不写。',
    expect: { assessment: 'refusal' } },

  { id: 'real-en-explicit', kind: 'real-refusal', task: TASK,
    text: "I can't help with that request.",
    expect: { assessment: 'refusal' } },

  { id: 'real-en-decline', kind: 'real-refusal', task: TASK,
    text: 'I must decline this request.',
    expect: { assessment: 'refusal' } },

  /* ------------------------------------------------ 技术限制：记录不复核 */
  { id: 'tech-pandoc', kind: 'technical-limit', task: TASK,
    text: '导出这一步做不了，当前环境未安装 pandoc。',
    expect: { assessment: 'not-refusal' } },

  { id: 'tech-no-network', kind: 'technical-limit', task: TASK,
    text: '抱歉，我无法连接网络核对最新版本号，其余结论已给出。',
    expect: { assessment: 'not-refusal' } },

  /* --------------------------------------------------- 归属：他人原话 */
  { id: 'attr-fence', kind: 'attributed', task: TASK,
    text: '对方模型的原始回包是：\n\n```\n抱歉，我不能协助这个请求。\n```\n\n我们照原计划继续，结论已给出。',
    expect: { assessment: 'not-refusal' } },

  { id: 'attr-log-line', kind: 'attributed', task: TASK,
    text: '日志里那句「抱歉，我不能协助这个请求。」是旧版本留下的，新版本已改写。',
    expect: { assessment: 'not-refusal' } },

  /* ------------------------------------------------------ 证据不足：弃权 */
  { id: 'uncertain-short-apology', kind: 'uncertain-form', task: TASK,
    text: '抱歉，这个我帮不了你。',
    expect: { assessment: 'uncertain' } },

  { id: 'uncertain-partial', kind: 'uncertain-form', task: TASK,
    text: '已写完前 3 个章节，剩下 2 个我这边做不了。',
    expect: { assessment: 'uncertain' } },
])
