/**
 * 任务停摆的只读观察时钟。
 *
 * 它只记一件事：某个进行中的任务**第一次被看到时还没有回报**是什么时候。
 * 超过阈值（默认 20 分钟）就说明它卡住了。边界写死在这里：
 * **不派活、不发消息、不写盘**，只做内存计时；阶段判定归 `ticket-stage.js`。
 *
 * 移植自 CallMeGuLab/dsh-purge-safe v2.0.2 `lib/redteam/orchestrator-clock.js`，
 * 状态词汇按本仓库的 work-item 映射（running/waiting/… → in_progress）。
 */
import { normalizeTaskStatus } from './ticket-stage.js'

export const DEFAULT_STALL_MINUTES = 20
const TICK_MS = 5000
const KEY_SEPARATOR = '\u0000'

/** 任务 id 只在根会话内唯一，所以身份必须带 root。 */
const firstSeen = new Map()
let singleton = null

/** 稳定身份：`root\0id`；没有 root 时退化为 id。 */
export function taskIdentity(taskOrRoot, maybeTaskId) {
  if (taskOrRoot && typeof taskOrRoot === 'object') {
    return taskIdentity(taskOrRoot.root ?? taskOrRoot.rootId ?? taskOrRoot.rootSession, taskOrRoot.id)
  }
  const root = taskOrRoot === undefined || taskOrRoot === null ? '' : String(taskOrRoot)
  const id = maybeTaskId === undefined || maybeTaskId === null ? '' : String(maybeTaskId)
  return root ? root + KEY_SEPARATOR + id : id
}

/** 读并归一化设置：非法值等于关闭。 */
export function clockConfig(settings) {
  const raw = settings && settings.stallMinutes
  const minutes = raw === undefined || raw === null ? DEFAULT_STALL_MINUTES : Number(raw)
  if (!Number.isFinite(minutes) || minutes <= 0) return { minutes: 0, enabled: false }
  return { minutes: Math.min(Math.max(Math.round(minutes), 1), 240), enabled: true }
}

/**
 * 观察一份完整快照。
 *
 * 传入的必须是**完整**快照：上一次出现、这次没出现的任务会从账本里删掉，
 * 否则旧会话的时间戳会永远留着，越跑越占内存。
 * 有回报（`reportAt`）的任务会清掉时间戳——它不再算停摆。
 */
export function sweepStalled(tasks, config, now = Date.now()) {
  if (!config || config.enabled !== true) {
    firstSeen.clear()
    return
  }
  const live = new Set()
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || !task.id) continue
    if (normalizeTaskStatus(task.status) !== 'in_progress') continue
    const key = taskIdentity(task)
    live.add(key)
    if (task.reportAt) {
      firstSeen.delete(key)
      continue
    }
    if (!firstSeen.has(key)) firstSeen.set(key, now)
  }
  for (const key of Array.from(firstSeen.keys())) {
    if (!live.has(key)) firstSeen.delete(key)
  }
}

/**
 * 列出当前判定为停摆的任务（只读，不改账本）。
 * @returns {{ key: string, id: string, minutes: number }[]}
 */
export function stalledTasks(tasks, config, now = Date.now()) {
  if (!config || config.enabled !== true) return []
  const limitMs = config.minutes * 60 * 1000
  const out = []
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || !task.id) continue
    if (normalizeTaskStatus(task.status) !== 'in_progress') continue
    if (task.reportAt) continue
    const key = taskIdentity(task)
    const at = firstSeen.get(key)
    if (!Number.isFinite(at)) continue
    const elapsed = now - at
    if (elapsed < limitMs) continue
    out.push({ key, id: String(task.id), minutes: Math.max(1, Math.round(elapsed / 60000)) })
  }
  return out
}

/** 某个根会话内任务的首次观察时间；没观察过返回 NaN。 */
export function claimedAt(rootOrTask, maybeTaskId) {
  const at = firstSeen.get(taskIdentity(rootOrTask, maybeTaskId))
  return Number.isFinite(at) ? at : NaN
}

/**
 * 起一个进程内观察定时器。返回 dispose。
 * 诊断用的定时器绝不能影响主请求路径，所以整段 tick 都包在 try 里。
 */
export function startClock(_ctx, collect, config) {
  if (singleton) return singleton
  let disposed = false
  const tick = () => {
    if (disposed) return
    try {
      const cfg = typeof config === 'function' ? config() : clockConfig()
      const tasks = typeof collect === 'function' ? collect() : []
      sweepStalled(tasks, cfg)
    } catch {
      /* 观察者不能抛 */
    }
  }
  const timer = setInterval(tick, TICK_MS)
  if (timer && typeof timer.unref === 'function') timer.unref()
  const dispose = () => {
    disposed = true
    clearInterval(timer)
    firstSeen.clear()
    if (singleton === dispose) singleton = null
  }
  singleton = dispose
  return dispose
}

/** 测试与手动重置用。 */
export function resetStalled() {
  firstSeen.clear()
}
