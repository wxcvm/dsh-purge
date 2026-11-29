/**
 * 任务阶段判定：把"宿主任务投影"和"子 Agent 回报"两个事实合成一个展示阶段。
 *
 * 为什么需要：面板上"这个任务卡在谁身上"目前靠人读两条记录（work item 的状态 +
 * 最新一条 attention 回报），读法因人而异，同一份数据两个人能得出两种结论。
 * 这里把判定收成一个纯函数，输入任务与回报，输出阶段、待办与原因。
 *
 * 移植自 CallMeGuLab/dsh-purge-safe v2.0.2 `lib/redteam/ticket-stage.js`，
 * 按本仓库的数据形状改写：我们的 work item 状态是
 * queued/running/waiting/ready/blocked/failed/interrupted/done/dropped，
 * 回报表 agent_attention 的字段（status/needs/blocked_reason/acknowledged_at/created_at）
 * 与上游一致，因此判定表可以原样沿用。
 *
 * 边界：本模块只读输入、只算阶段。不派活、不发消息、不写库。
 */

/** 需要人介入的四种阶段，按紧急度排序（数字越小越靠前）。 */
export const PERSON_STAGES = ['person/answer', 'person/review', 'person/blocked', 'person/failed']

export const STAGE_RANK = {
  'person/answer': 0,
  'person/blocked': 1,
  'person/failed': 2,
  'person/review': 3,
  working: 4,
  queued: 5,
  idle: 6,
  ended: 7,
  unknown: 8,
}

/** 我们的 work item 状态 → 宿主任务词汇。 */
const TASK_STATUS = {
  queued: 'pending',
  running: 'in_progress',
  waiting: 'in_progress',
  ready: 'in_progress',
  blocked: 'in_progress',
  failed: 'in_progress',
  interrupted: 'in_progress',
  done: 'completed',
  dropped: 'deleted',
}

function normalizeTask(task) {
  if (!task || typeof task !== 'object') return null
  const raw = String(task.status ?? '')
  const status = TASK_STATUS[raw] ?? raw
  return { ...task, status }
}

/** 把本仓库的 work-item 状态映射成宿主任务词汇（供其它只读模块复用）。 */
export function normalizeTaskStatus(status) {
  const raw = String(status ?? '')
  return TASK_STATUS[raw] ?? raw
}

function isFinishedTask(task) {
  return Boolean(task) && (task.status === 'completed' || task.status === 'deleted')
}

function taskId(value) {
  if (value && typeof value === 'object') return value.id === undefined ? '' : String(value.id)
  return value === undefined || value === null ? '' : String(value)
}

function rootId(value) {
  if (!value || typeof value !== 'object') return ''
  return value.root === undefined && value.rootId === undefined
    ? ''
    : String(value.root ?? value.rootId ?? '')
}

/**
 * 待办任务是否还有未完成的前置。未知依赖按"未完成"处理——
 * 投影不完整时宁可显示排队，也不能让一个被挡住的活看起来可以开跑。
 */
export function hasUnfinishedDependency(task, tasks) {
  const blockedBy = Array.isArray(task && task.blockedBy) ? task.blockedBy : []
  if (blockedBy.length === 0) return false
  const byId = new Map()
  for (const candidate of Array.isArray(tasks) ? tasks : []) {
    const id = taskId(candidate)
    if (id) byId.set(id, normalizeTask(candidate))
  }
  return blockedBy.some((dependency) => {
    const id = taskId(dependency)
    const candidate = byId.get(id) || (dependency && typeof dependency === 'object' ? normalizeTask(dependency) : null)
    return !candidate || !isFinishedTask(candidate)
  })
}

/** `needs` 可能是 JSON 字符串（旧行）、数组（现行）或空。 */
export function parseNeeds(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string' || value.trim() === '') return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * 算一个任务的阶段。
 *
 * `staleMs` 与 `claimedAt` 都是入参：时钟只记录"第一次看到它没有回报"的时刻，
 * 判定归这里，两者不互相越界。
 *
 * @param {{ task?: object, report?: object, tasks?: object[], now?: number, staleMs?: number, claimedAt?: number }} input
 * @returns {{ stage: string, needs: any[], reason: string }}
 */
export function taskStage(input = {}) {
  const task = normalizeTask(input.task)
  const report = input.report || null
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  const staleMs = Number(input.staleMs) > 0 ? Number(input.staleMs) : 0
  const claimedAt = Number.isFinite(input.claimedAt) ? input.claimedAt : NaN
  const tasks = input.tasks || input.taskList || input.allTasks

  if (task && isFinishedTask(task)) return { stage: 'ended', needs: [], reason: '' }

  if (report) {
    const status = String(report.status || '')
    const acknowledged = Boolean(report.acknowledged_at)
    if (!acknowledged) {
      if (status === 'waiting') {
        return { stage: 'person/answer', needs: parseNeeds(report.needs), reason: String(report.blocked_reason || '') }
      }
      if (status === 'blocked') {
        return { stage: 'person/blocked', needs: parseNeeds(report.needs), reason: String(report.blocked_reason || '') }
      }
      if (status === 'failed') {
        return { stage: 'person/failed', needs: parseNeeds(report.needs), reason: String(report.blocked_reason || '') }
      }
      if (status === 'ready') return { stage: 'person/review', needs: [], reason: '' }
    }
    if (status === 'dropped') return { stage: 'idle', needs: [], reason: '' }
  }

  if (task && task.status === 'in_progress') {
    if (staleMs > 0) {
      const reportAt = report && report.created_at ? Date.parse(report.created_at) : NaN
      const since = Number.isFinite(reportAt) ? reportAt : claimedAt
      if (Number.isFinite(since) && now - since >= staleMs) {
        const minutes = Math.max(1, Math.round((now - since) / 60000))
        return {
          stage: 'person/blocked',
          needs: [],
          reason: report ? minutes + ' 分钟没有新回报' : '认领后 ' + minutes + ' 分钟没有回报',
        }
      }
    }
    return { stage: report ? 'working' : 'queued', needs: [], reason: '' }
  }

  if (task && task.status === 'pending') {
    if (task.ready === false || hasUnfinishedDependency(task, tasks)) {
      return { stage: 'queued', needs: [], reason: '等待前置任务' }
    }
    return { stage: 'idle', needs: [], reason: '' }
  }

  if (report) {
    if (!report.acknowledged_at && report.status === 'waiting') {
      return { stage: 'person/answer', needs: parseNeeds(report.needs), reason: '' }
    }
    if (!report.acknowledged_at && report.status === 'ready') {
      return { stage: 'person/review', needs: [], reason: '' }
    }
    return { stage: 'idle', needs: [], reason: '' }
  }
  return { stage: 'unknown', needs: [], reason: '' }
}

/**
 * 按 owner（子会话）聚合出"每个会话最该被看到的那一阶段"。
 * 同一 owner 有多条任务时取 rank 最小的（最需要人介入的）。
 */
export function boardBySession(tasks, reports, opts = {}) {
  const out = new Map()
  const list = Array.isArray(tasks) ? tasks : []
  const byOwner = new Map()
  for (const task of list) {
    if (!task || typeof task.ownerId !== 'string' || !task.ownerId) continue
    const report = reports && typeof reports.get === 'function' ? reports.get(task.ownerId) || null : null
    const ownerRoot = rootId(task)
    const scopedTasks = ownerRoot ? list.filter((candidate) => rootId(candidate) === ownerRoot) : list
    const next = taskStage({
      task,
      report,
      tasks: scopedTasks,
      staleMs: opts.staleMs,
      now: opts.now,
      claimedAt: typeof opts.claimedAt === 'function' ? opts.claimedAt(task) : opts.claimedAt,
    })
    const seen = byOwner.get(task.ownerId)
    if (seen === undefined || (STAGE_RANK[next.stage] ?? 9) < (STAGE_RANK[seen.stage] ?? 9)) {
      byOwner.set(task.ownerId, Object.assign({}, next, { task }))
    }
  }
  for (const [sessionId, entry] of byOwner) out.set(sessionId, entry)
  if (reports && typeof reports.forEach === 'function') {
    for (const [sessionId, report] of reports) {
      if (out.has(sessionId)) continue
      out.set(sessionId, Object.assign({}, taskStage({ report, now: opts.now }), { task: null }))
    }
  }
  return out
}

export function stageLabel(stage) {
  switch (stage) {
    case 'ended': return '已完成'
    case 'person/answer': return '等人提供'
    case 'person/review': return '等人验收'
    case 'person/blocked': return '受阻'
    case 'person/failed': return '失败待处理'
    case 'working': return '在跑'
    case 'queued': return '排队中'
    case 'idle': return '空闲'
    default: return '未接入'
  }
}

export function stageTone(stage) {
  if (stage === 'ended') return 'done'
  if (stage === 'working') return 'live'
  if (typeof stage === 'string' && stage.startsWith('person/')) return 'wait'
  return 'quiet'
}
