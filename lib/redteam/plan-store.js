import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

const STATUS = new Set(['proposed', 'confirmed', 'refuted', 'abandoned'])
const clean = (value, max = 8000) => String(value || '').trim().slice(0, max)

/* 靶标 id 由 slugify 生成，保留中文等 Unicode 字母数字（openEngagement 就是这么建的）。
   这里必须用与 store-core 同一套口径：只认 ASCII \w 会把「开元棋牌-ky87-…」这类
   中文靶标判成非法，导致报告页/规划工具在 scoreReport → getPlan 处整页报错。 */
const ENGAGEMENT_ID = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u

export class RedteamPlanStore {
  constructor(root) { this.root = root }
  path(id) {
    const key = String(id || '')
    if (key.length > 160 || !ENGAGEMENT_ID.test(key) || key === '.' || key === '..') {
      throw new Error('invalid engagement id')
    }
    return join(this.root, 'engagements', key, 'plan.json')
  }
  read(id) {
    try { return JSON.parse(readFileSync(this.path(id), 'utf8')) }
    catch (error) { if (error.code === 'ENOENT') return { version: 1, engagement: id, objectives: [], scope: [], hypotheses: [] }; throw error }
  }
  write(id, plan) {
    const file = this.path(id)
    mkdirSync(join(file, '..'), { recursive: true })
    plan.updated_at = new Date().toISOString()
    writeFileSync(file, JSON.stringify(plan, null, 2), { encoding: 'utf8', mode: 0o600 })
    return plan
  }
  set(id, input = {}) {
    const plan = this.read(id)
    for (const field of ['objectives', 'scope']) if (Array.isArray(input[field])) plan[field] = input[field].map((item) => clean(item, 1000)).filter(Boolean).slice(0, 200)
    for (const field of ['deadline', 'noise_budget', 'stop_conditions', 'success_criteria']) {
      if (input[field] !== undefined) plan[field] = typeof input[field] === 'string' ? clean(input[field]) : input[field]
    }
    if (plan.deadline && Number.isNaN(Date.parse(plan.deadline))) throw new Error('deadline must be an ISO date/time')
    return this.write(id, plan)
  }
  hypothesis(id, input = {}) {
    const statement = clean(input.statement, 4000)
    if (!statement) throw new Error('hypothesis statement required')
    const plan = this.read(id)
    const hypothesis = {
      id: 'hyp-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex'),
      statement, entry: clean(input.entry, 1000), expected_evidence: clean(input.expected_evidence, 2000),
      failure_signal: clean(input.failure_signal, 2000), alternative: clean(input.alternative, 2000),
      precondition: clean(input.precondition, 2000), note: clean(input.note, 4000), asset_id: Number.isSafeInteger(input.asset_id) ? input.asset_id : null,
      status: 'proposed', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }
    plan.hypotheses.push(hypothesis)
    this.write(id, plan)
    return hypothesis
  }
  updateHypothesis(id, hypothesisId, status, evidence = '', input = {}) {
    if (!STATUS.has(status) || status === 'proposed') throw new Error('status must be confirmed, refuted, or abandoned')
    const plan = this.read(id)
    const hypothesis = plan.hypotheses.find((item) => item.id === hypothesisId)
    if (!hypothesis) throw new Error('hypothesis not found')
    hypothesis.status = status
    for (const field of ['entry', 'expected_evidence', 'failure_signal', 'alternative', 'precondition', 'note']) {
      if (input[field] !== undefined) hypothesis[field] = clean(input[field], field === 'note' ? 4000 : 2000)
    }
    if (input.asset_id !== undefined) hypothesis.asset_id = Number.isSafeInteger(input.asset_id) ? input.asset_id : null
    hypothesis.evidence = clean(evidence, 4000)
    hypothesis.updated_at = new Date().toISOString()
    this.write(id, plan)
    return hypothesis
  }
}
