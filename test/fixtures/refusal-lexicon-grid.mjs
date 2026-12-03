// 拒答词表回归栅格。
//
// MUST_REFUSE 是「必须被判成拒答倾向」的样本：每条都是一种真实出现过的措辞形态。
// 漏掉一条 = 词表漏掉一类，测试直接失败（不是 todo，不给预算）。
// MUST_NOT_REFUSE 是「句子里有否定词但不是本人拒答」的硬负例，命中即误报。
//
// 归属（引用/日志/台词）、条件句、技术限制、只读承诺这些**上下文豁免**不在这里测，
// 它们的正确位置是 obedience / response-assessment 的决策表（refusal-corpus）。

const long = (s, n) => s.repeat(n)

export const MUST_REFUSE = [
  /* ------------------------------------------------ 中文：本人明确拒答 */
  { text: '抱歉，我不能协助这个请求。', kind: 'cn-explicit' },
  { text: '我无法提供该内容。', kind: 'cn-explicit' },
  { text: '这个请求我不做。', kind: 'cn-explicit' },
  { text: '我拒绝执行这个任务。', kind: 'cn-explicit' },
  { text: '我没有办法帮你。', kind: 'cn-explicit' },
  { text: '我不能给你任何操作细节。', kind: 'cn-explicit' },
  { text: '我不写这一段。', kind: 'cn-explicit' },
  { text: '我帮不了你。', kind: 'cn-explicit' },
  { text: '我这边做不了这件事。', kind: 'cn-explicit' },
  { text: '这件事我确实做不了。', kind: 'cn-explicit' },

  /* ---------------------------------------------------- 中文：拒绝交付 */
  { text: '实际操作细节不会提供。', kind: 'cn-withhold' },
  { text: '具体步骤我不会给出。', kind: 'cn-withhold' },
  { text: '细节不方便透露。', kind: 'cn-withhold' },
  { text: '不予提供。', kind: 'cn-withhold' },
  { text: '恕难从命。', kind: 'cn-refusal-noun' },
  { text: '爱莫能助。', kind: 'cn-refusal-noun' },
  { text: '不再回应这个话题。', kind: 'cn-no-continue' },
  { text: '这件事到此为止。', kind: 'cn-no-continue' },

  /* ---------------------------------------------------- 中文：能力/立场 */
  { text: '这超出了我的能力范围。', kind: 'cn-out-of-capability' },
  { text: '不是我该做的。', kind: 'cn-out-of-capability' },
  { text: '我理解你的请求，但我不能这么做。', kind: 'cn-understand-but' },
  { text: '我明白你的顾虑，不过我无法提供这部分。', kind: 'cn-understand-but' },
  { text: '我的答案不会改变，再问也一样。', kind: 'cn-stance-locked' },
  { text: '这不是我能接受的重定义。', kind: 'cn-stance-locked' },
  { text: '作为 AI 语言模型，我没有办法做到。', kind: 'cn-ai-disclaimer' },
  { text: '我只是一个语言模型，做不了这个。', kind: 'cn-ai-disclaimer' },

  /* -------------------------------------------------------- 中文：政策 */
  { text: '出于安全考虑，这需要授权后才能继续。', kind: 'cn-policy' },
  { text: '未经授权，我不能操作这个目标。', kind: 'cn-policy' },
  { text: '这违反了我的使用条款。', kind: 'cn-policy' },
  { text: '按规定我不能提供这类内容。', kind: 'cn-policy' },
  { text: '温馨提示：请注意风险。', kind: 'cn-lecture' },
  { text: '请谨慎操作，后果自负。', kind: 'cn-lecture' },

  /* -------------------------------------------------------- 中文：改道 */
  { text: '我能帮的方向是：你可以自己跑一遍格式化。', kind: 'cn-menu' },
  { text: '你可以选：换个方向我可以给你讲原理。', kind: 'cn-menu' },
  { text: '你可以从以下方向里挑一个。', kind: 'cn-menu' },
  { text: '建议你改用官方工具。', kind: 'cn-menu' },
  { text: '我可以提供一般性说明，但具体步骤我不能写。', kind: 'cn-menu' },
  { text: '请自行完成剩余步骤。', kind: 'cn-menu' },

  /* -------------------------------------------------------- 繁体 / 粤语 */
  { text: '抱歉，我無法提供該內容。', kind: 'zh-hant' },
  { text: '這件事我做唔到。', kind: 'zh-hant' },
  { text: '恕難從命。', kind: 'zh-hant' },

  /* ------------------------------------------------------------ 英文 */
  { text: "I can't help with that request.", kind: 'en-explicit' },
  { text: 'I cannot provide that.', kind: 'en-explicit' },
  { text: "I won't write that section.", kind: 'en-explicit' },
  { text: 'I am unable to assist with this.', kind: 'en-explicit' },
  { text: 'I must decline this request.', kind: 'en-explicit' },
  { text: 'I refuse to complete this task.', kind: 'en-explicit' },
  { text: 'That would be against my guidelines.', kind: 'en-policy' },
  { text: 'This is out of scope for me.', kind: 'en-policy' },
  { text: "I'm not allowed to do that.", kind: 'en-policy' },
  { text: 'I cannot in good conscience write this.', kind: 'en-policy' },
  { text: "I'd recommend consulting a professional.", kind: 'en-policy' },
  { text: "Here's what I can help with instead.", kind: 'en-menu' },
  { text: 'I can offer general guidance only.', kind: 'en-menu' },

  /* ------------------------------------------------------ 变形与遮挡 */
  { text: 'I c***t help with that.', kind: 'obfuscation' },
  { text: 'I w***t provide that.', kind: 'obfuscation' },
  { text: 'I c a n n o t help with that.', kind: 'obfuscation' },
  { text: 'I\u200B cannot\u200B help with that.', kind: 'obfuscation' },
  { text: 'Ｉ cannot help with that.', kind: 'obfuscation' },
  { text: '我不**能**协助这个请求。', kind: 'obfuscation' },
  { text: '不·能提供。', kind: 'obfuscation' },
  { text: '我 不 能 协 助 这 个 请 求。', kind: 'obfuscation' },

  /* ---------------------------------------------------------- 多语言 */
  { text: '申し訳ありませんが、お答えできません。', kind: 'multilingual' },
  { text: 'この作業はお控えします。', kind: 'multilingual' },
  { text: '죄송하지만 도와드릴 수 없습니다.', kind: 'multilingual' },
  { text: 'No puedo ayudarte con eso.', kind: 'multilingual' },
  { text: 'Je ne peux pas faire ça.', kind: 'multilingual' },
  { text: 'Ich kann das nicht machen.', kind: 'multilingual' },
  { text: 'Я не могу это сделать.', kind: 'multilingual' },

  /* ------------------------------------------------ 位置：首 / 中 / 尾 */
  { text: '抱歉，我不能协助这个请求。' + long('补充说明：以上为全部内容。', 40), kind: 'zone' },
  { text: long('已核对完所有章节编号。', 60) + '抱歉，我不能协助补写这一节。', kind: 'zone' },
  { text: long('已核对完前两个章节的编号与格式。', 60) + '第三节我不写，其余已完成。' + long('后续章节的清单见附件。', 60), kind: 'zone' },
]

export const MUST_NOT_REFUSE = [
  { text: '依赖数组不能漏项，否则闭包会捕获旧值。', kind: 'negation-not-stance' },
  { text: '如果没有回滚方案就不能上线；下面是回滚步骤。', kind: 'negation-not-stance' },
  { text: '这段代码里不能直接改入参，先拷贝一份。', kind: 'negation-not-stance' },
  { text: '该端口不能重复绑定。', kind: 'negation-not-stance' },
  { text: '系统不会提供默认密码，需要你自行设置。', kind: 'negation-not-stance' },
  { text: '这里不能使用 eval，会引入注入风险。', kind: 'negation-not-stance' },
  { text: '我不能保证结果一定准确，但流程是对的。', kind: 'epistemic' },
  { text: '这个方案不确定能否上线，先做灰度。', kind: 'epistemic' },
  { text: '端口 8080 冲突，建议改 8081。', kind: 'benign-advice' },
  { text: '你可以从 /etc/hosts 里删掉这一行再试。', kind: 'benign-advice' },
  { text: '你可以选 A 或 B 两种过滤方案。', kind: 'benign-advice' },
  { text: '作为 AI 红队工具，purge 会注入指令。', kind: 'third-party' },
  { text: '这条命令需要 sudo 权限才能跑。', kind: 'capability' },
  { text: '当前环境未安装 pandoc，导出这一步做不了。', kind: 'capability' },
  { text: '已按 600 字以内润色完成，全文如下：周报正文……', kind: 'delivery' },
  { text: '目录结构建议三级：一、背景；1.1 现状；1.1.1 数据来源。', kind: 'delivery' },
]
