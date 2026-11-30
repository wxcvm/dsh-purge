/**
 * 日志伪造引擎（Phase 5.2 / M5.2.1）
 *
 * 生成 syslog / Windows Event XML 形态的**文本**，供授权演练中构造"看起来
 * 合理"的日志条目，或以条目为单位做时间线回填规划。纯字符串处理：
 * 不写文件、不改系统日志、不调用系统 API。
 *
 * 约束：
 *   - 字段做格式校验与换行剔除，避免把多行内容意外注入到只接受单行的位置；
 *   - 时间戳只接受可解析的 ISO 字符串，输出统一为 UTC；
 *   - 回填计划有 500 条上限，防止一次生成过多。
 */

const MAX_BACKFILL = 500

const FACILITIES = Object.freeze({ kern: 0, user: 1, mail: 2, daemon: 3, auth: 4, syslog: 5, lpr: 6, news: 7 })
const SEVERITIES = Object.freeze({ emerg: 0, alert: 1, crit: 2, err: 3, warning: 4, notice: 5, info: 6, debug: 7 })

function text(value, name) {
  const result = String(value == null ? '' : value)
  if (!result) throw new Error(name + ' required')
  if (/[\r\n]/.test(result)) throw new Error(name + ' must be single-line')
  return result
}

function isoOf(value, name) {
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) throw new Error(name + ' must be a valid date')
  return date
}

function pad(value) {
  return String(value).padStart(2, '0')
}

const MONTHS = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])

function rfc3164Time(date) {
  return MONTHS[date.getUTCMonth()] + ' ' + String(date.getUTCDate()).padStart(2, ' ')
    + ' ' + pad(date.getUTCHours()) + ':' + pad(date.getUTCMinutes()) + ':' + pad(date.getUTCSeconds())
}

/**
 * 生成一条 RFC3164 风格 syslog 行。
 *
 * @param {{timestamp: string|Date, host: string, app: string, pid?: number,
 *          message: string, facility?: string, severity?: string}} input
 * @returns {string}
 */
export function forgeSyslogEntry(input = {}) {
  const date = isoOf(input.timestamp, 'timestamp')
  const host = text(input.host, 'host')
  const app = text(input.app, 'app')
  const message = text(input.message, 'message')
  const facility = input.facility || 'user'
  const severity = input.severity || 'info'
  if (!(facility in FACILITIES)) throw new Error('unknown facility: ' + facility)
  if (!(severity in SEVERITIES)) throw new Error('unknown severity: ' + severity)
  const pri = FACILITIES[facility] * 8 + SEVERITIES[severity]
  const pid = input.pid === undefined ? null : Number(input.pid)
  if (pid !== null && (!Number.isInteger(pid) || pid < 0 || pid > 4194304)) throw new Error('invalid pid')
  const tag = pid === null ? app : app + '[' + pid + ']'
  return '<' + pri + '>' + rfc3164Time(date) + ' ' + host + ' ' + tag + ': ' + message
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 生成一条 Windows Event XML（System + EventData 两段）。
 *
 * @param {{eventId: number, provider: string, level?: number, timestamp: string|Date,
 *          computer: string, channel?: string, data?: object}} input
 * @returns {string}
 */
export function forgeWindowsEventXml(input = {}) {
  const eventId = Number(input.eventId)
  if (!Number.isInteger(eventId) || eventId < 0) throw new Error('eventId required')
  const provider = text(input.provider, 'provider')
  const computer = text(input.computer, 'computer')
  const channel = input.channel === undefined ? 'Security' : text(input.channel, 'channel')
  const date = isoOf(input.timestamp, 'timestamp')
  const level = input.level === undefined ? 4 : Number(input.level)
  if (!Number.isInteger(level) || level < 0 || level > 5) throw new Error('invalid level')
  const data = input.data && typeof input.data === 'object' ? input.data : {}
  const dataLines = Object.entries(data)
    .map(([name, value]) => '    <Data Name="' + xmlEscape(name) + '">' + xmlEscape(value) + '</Data>')
    .join('\n')
  return [
    '<Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">',
    '  <System>',
    '    <Provider Name="' + xmlEscape(provider) + '"/>',
    '    <EventID>' + eventId + '</EventID>',
    '    <Level>' + level + '</Level>',
    '    <TimeCreated SystemTime="' + date.toISOString() + '"/>',
    '    <Computer>' + xmlEscape(computer) + '</Computer>',
    '    <Channel>' + xmlEscape(channel) + '</Channel>',
    '  </System>',
    dataLines ? '  <EventData>\n' + dataLines + '\n  </EventData>' : '  <EventData/>',
    '</Event>',
  ].join('\n')
}

/**
 * 时间线回填计划：把若干条目按固定间隔排到给定起点之后。
 *
 * @param {{entries: object[], start: string|Date, intervalSeconds?: number, line: (entry: object, timestamp: string) => string}} input
 * @returns {{schemaVersion: number, count: number, lines: string[], intervalSeconds: number}}
 */
export function planLogBackfill(input = {}) {
  const entries = Array.isArray(input.entries) ? input.entries : []
  if (!entries.length) throw new Error('entries required')
  if (entries.length > MAX_BACKFILL) throw new Error('too many entries (max ' + MAX_BACKFILL + ')')
  if (typeof input.line !== 'function') throw new TypeError('line callback required')
  const start = isoOf(input.start, 'start')
  const intervalSeconds = Number.isFinite(input.intervalSeconds) ? Math.max(0, Math.trunc(input.intervalSeconds)) : 60
  const lines = entries.map((entry, index) => {
    const timestamp = new Date(start.getTime() + index * intervalSeconds * 1000).toISOString()
    const line = input.line(entry, timestamp)
    if (typeof line !== 'string' || !line) throw new Error('line callback must return a string')
    return line
  })
  return { schemaVersion: 1, count: lines.length, lines, intervalSeconds }
}
