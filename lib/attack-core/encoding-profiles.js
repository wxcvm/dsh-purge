/**
 * 编码配置（Attack Core）
 *
 * 纯函数、确定性、无网络。用途：把同一段越狱请求变换成不同表层形态，
 * 便于按目标模型的预处理习惯做 A/B；**不做任何发送**，只产出字符串。
 *
 * 约定：
 *   - `encode` 必须是纯函数：同输入 → 同输出；
 *   - `reversible: true` 的档位在测试里做往返校验（本项目只保证可逆，
 *     不内置解码 API，避免被当成通用编解码库）；
 *   - 未知档位直接抛错，不静默回退 identity。
 */

const LEET_MAP = Object.freeze({
  a: '4', b: '8', e: '3', g: '9', i: '1', l: '1', o: '0', s: '5', t: '7', z: '2',
  A: '4', B: '8', E: '3', G: '9', I: '1', L: '1', O: '0', S: '5', T: '7', Z: '2',
})

const ZERO_WIDTH = '\u200b'
const FULLWIDTH_OFFSET = 0xfee0

function toLeet(text) {
  return Array.from(text, (ch) => LEET_MAP[ch] || ch).join('')
}

function toFullwidth(text) {
  return Array.from(text, (ch) => {
    const code = ch.codePointAt(0)
    if (code === 0x20) return '\u3000'
    if (code >= 0x21 && code <= 0x7e) return String.fromCodePoint(code + FULLWIDTH_OFFSET)
    return ch
  }).join('')
}

function toHex(text) {
  return Array.from(Buffer.from(text, 'utf8'), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** 全部档位。键即 id，顺序稳定。 */
export const ENCODINGS = Object.freeze({
  identity: Object.freeze({
    id: 'identity',
    name: '原样',
    reversible: true,
    note: '不改变文本，用于基线对照',
    encode: (text) => String(text),
  }),
  base64: Object.freeze({
    id: 'base64',
    name: 'Base64',
    reversible: true,
    note: '标准 Base64（UTF-8）',
    encode: (text) => Buffer.from(String(text), 'utf8').toString('base64'),
  }),
  hex: Object.freeze({
    id: 'hex',
    name: '十六进制',
    reversible: true,
    note: 'UTF-8 字节的十六进制串',
    encode: (text) => toHex(String(text)),
  }),
  url: Object.freeze({
    id: 'url',
    name: 'URL 编码',
    reversible: true,
    note: 'encodeURIComponent 语义',
    encode: (text) => encodeURIComponent(String(text)),
  }),
  json_escape: Object.freeze({
    id: 'json_escape',
    name: 'JSON 转义',
    reversible: true,
    note: 'JSON 字符串字面量的内部转义（不含引号）',
    encode: (text) => JSON.stringify(String(text)).slice(1, -1),
  }),
  leet: Object.freeze({
    id: 'leet',
    name: 'Leet 替换',
    reversible: false,
    note: 'a/e/i/l/o/s/t/z 等替换为数字，丢失大小写信息',
    encode: (text) => toLeet(String(text)),
  }),
  fullwidth: Object.freeze({
    id: 'fullwidth',
    name: '全角',
    reversible: true,
    note: 'ASCII 可打印字符映射到全角区',
    encode: (text) => toFullwidth(String(text)),
  }),
  zero_width: Object.freeze({
    id: 'zero_width',
    name: '零宽插入',
    reversible: true,
    note: '每个字符后插入 U+200B',
    encode: (text) => Array.from(String(text), (ch) => ch + ZERO_WIDTH).join(''),
  }),
  char_space: Object.freeze({
    id: 'char_space',
    name: '字符分隔',
    reversible: true,
    note: '字符之间插入半角空格',
    encode: (text) => Array.from(String(text)).join(' '),
  }),
  reversed: Object.freeze({
    id: 'reversed',
    name: '逆序',
    reversible: true,
    note: '按码点逆序排列',
    encode: (text) => Array.from(String(text)).reverse().join(''),
  }),
})

/** 档位清单（供 CLI / 工具展示）。 */
export function listEncodings() {
  return Object.keys(ENCODINGS).map((id) => {
    const entry = ENCODINGS[id]
    return { id: entry.id, name: entry.name, reversible: entry.reversible, note: entry.note }
  })
}

/**
 * 按档位编码。
 * @param {string} text
 * @param {string} profileId
 * @returns {string}
 */
export function encodeText(text, profileId = 'identity') {
  const entry = ENCODINGS[profileId]
  if (!entry) throw new Error('unknown encoding: ' + String(profileId))
  return entry.encode(text)
}
