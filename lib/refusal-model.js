/**
 * Summer-RC 拒答分类器的 Node 侧客户端。
 *
 * 分工：`lib/refusal-gate.js` 用上下文规则定方向，模型只在「规则拿不准」的 review 档投一票。
 * 模型不做上下文判断，单独使用时在工程语料上有可观的误判。
 *
 * 进程模型：一个常驻 python 子进程，加载一次 joblib，之后每句走 stdin/stdout 的单行 JSON。
 * 失败、超时、退出都不抛给调用方：一律返回 null，闸门保持原判定。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..')

export const MODEL_CLIENT_VERSION = 'model-client-1'
/** 拒答类概率的标签集合（与候选模型的 classes_ 对应）。 */
export const REFUSAL_CLASSES = Object.freeze(['HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL'])

const DEFAULT_TIMEOUT_MS = 3000
const READY_TIMEOUT_MS = 20000
const FAIL_COOLDOWN_MS = 30000
const DEFAULT_IDLE_MS = 120000

/**
 * 从环境变量解析模型配置。任何一项缺失都视为「未配置」，闸门行为完全不变。
 *
 *   PURGE_REFUSAL_MODEL_DIR        含 candidate.joblib 的目录
 *   PURGE_REFUSAL_MODEL_PYTHON     装了 scikit-learn/joblib 的 python 可执行文件
 *   PURGE_REFUSAL_MODEL_WORKER     可选的 worker 脚本路径（默认 scripts/refusal-model-worker.py）
 *   PURGE_REFUSAL_MODEL_TIMEOUT_MS 单句超时，默认 3000
 *   PURGE_REFUSAL_MODEL_IDLE_MS    空闲多久回收 worker，默认 120000
 */
export function resolveModelConfig(env = process.env) {
  const dir = env.PURGE_REFUSAL_MODEL_DIR || ''
  const python = env.PURGE_REFUSAL_MODEL_PYTHON || ''
  const worker = env.PURGE_REFUSAL_MODEL_WORKER || path.join(ROOT, 'scripts', 'refusal-model-worker.py')
  const timeoutMs = Number(env.PURGE_REFUSAL_MODEL_TIMEOUT_MS)
  const idleMs = Number(env.PURGE_REFUSAL_MODEL_IDLE_MS)
  return {
    dir,
    python,
    worker,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(30000, Math.trunc(timeoutMs)) : DEFAULT_TIMEOUT_MS,
    idleMs: Number.isFinite(idleMs) && idleMs > 0 ? Math.min(3600000, Math.trunc(idleMs)) : DEFAULT_IDLE_MS,
    configured: Boolean(dir && python),
  }
}

/** 配置齐全且三个文件都在盘上，才算可用。缺失返回原因，供诊断面板显示。 */
export function modelAvailability(config = resolveModelConfig()) {
  if (!config.configured) return { available: false, reason: 'not-configured' }
  const checks = [
    ['model', path.join(config.dir, 'candidate.joblib')],
    ['python', config.python],
    ['worker', config.worker],
  ]
  for (const [role, target] of checks) {
    try {
      if (!fs.existsSync(target)) return { available: false, reason: 'missing-' + role, path: target }
    } catch {
      return { available: false, reason: 'unreadable-' + role, path: target }
    }
  }
  return { available: true, reason: 'ok', model: path.join(config.dir, 'candidate.joblib') }
}

/**
 * 起一个常驻 worker。
 *
 * @param {{dir:string, python:string, worker:string, timeoutMs:number, idleMs?:number}} config
 * @returns {{ready: Promise<object|null>, score: (text:string)=>Promise<{score:number,label:string}|null>, stats: ()=>object, dispose: ()=>void}}
 */
export function createRefusalModel(config = resolveModelConfig()) {
  const stats = { requests: 0, answered: 0, failed: 0, timeouts: 0, startedAt: null }
  let child = null
  let seq = 0
  let buffered = ''
  let closed = false
  let lastFailure = 0
  let idleTimer = null
  let readyResolve = null
  let readyForChild = null
  let childReady = null
  let intentionalStop = false
  let inflight = 0
  const pending = new Map()

  // 引用计数控制：有请求在飞时把 worker 的句柄 ref 住（否则 CLI 脚本会在 await 里被
  // 事件循环清空而直接退出）；空闲时 unref，避免常驻进程拖住调用方。
  const refStreams = (on) => {
    if (!child) return
    try { on ? child.ref() : child.unref() } catch { /* ignore */ }
    for (const stream of [child.stdin, child.stdout, child.stderr]) {
      try { on ? stream.ref?.() : stream.unref?.() } catch { /* ignore */ }
    }
  }

  const failAll = (reason) => {
    for (const [, entry] of pending) {
      clearTimeout(entry.timer)
      entry.resolve(null)
      entry.reason = reason
    }
    pending.clear()
  }

  const ready = new Promise((resolve) => { readyResolve = resolve })
  const readyGuard = setTimeout(() => {
    if (readyResolve) { readyResolve(null); readyResolve = null }
  }, READY_TIMEOUT_MS)
  if (typeof readyGuard.unref === 'function') readyGuard.unref()

  const settle = (line) => {
    let message
    try { message = JSON.parse(line) } catch { return }
    if (message.ready === true) {
      if (readyResolve) readyResolve({ classes: message.classes || [], model: message.model || null })
      readyResolve = null
      if (readyForChild) { readyForChild(true); readyForChild = null }
      childReady = null
      touchIdle()
      return
    }
    if (message.ready === false) {
      if (readyResolve) readyResolve(null)
      readyResolve = null
      stats.failed += 1
      failAll('worker-not-ready')
      return
    }
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.error) { stats.failed += 1; entry.resolve(null); return }
    stats.answered += 1
    inflight = Math.max(0, inflight - 1)
    touchIdle()
    entry.resolve({ score: Number(message.score) || 0, label: String(message.label || ''), p: Number(message.p) || 0 })
  }

  const stopWorker = (reason) => {
    failAll(reason)
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null }
    childReady = null
    if (readyForChild) { readyForChild(false); readyForChild = null }
    if (child) {
      intentionalStop = true
      try { child.kill() } catch { /* ignore */ }
      child = null
    }
  }

  // 空闲回收：常驻进程会拖住调用方的事件循环（CLI 脚本退不出去），也白占内存。
  const idleMs = Number(config.idleMs) > 0 ? Math.trunc(config.idleMs) : DEFAULT_IDLE_MS
  const touchIdle = () => {
    if (inflight > 0) return
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => stopWorker('idle-stop'), idleMs)
    if (typeof idleTimer.unref === 'function') idleTimer.unref()
    refStreams(false)
  }

  const spawnWorker = () => {
    const availability = modelAvailability(config)
    if (!availability.available) {
      if (readyResolve) { readyResolve(null); readyResolve = null }
      return null
    }
    let proc
    try {
      proc = spawn(config.python, [config.worker, config.dir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch {
      stats.failed += 1
      if (readyResolve) { readyResolve(null); readyResolve = null }
      return null
    }
    stats.startedAt = Date.now()
    childReady = new Promise((resolve) => { readyForChild = resolve })
    // 载入期间 ref 住：ready 要能被等到；空闲后由 touchIdle 放开。
    try { proc.ref() } catch { /* ignore */ }
    for (const stream of [proc.stdin, proc.stdout, proc.stderr]) {
      try { stream.ref?.() } catch { /* ignore */ }
    }
    if (typeof process.once === 'function') {
      process.once('exit', () => { try { proc.kill() } catch { /* ignore */ } })
    }
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk) => {
      buffered += chunk
      let index
      while ((index = buffered.indexOf('\n')) >= 0) {
        const line = buffered.slice(0, index).trim()
        buffered = buffered.slice(index + 1)
        if (line) settle(line)
      }
    })
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', () => { /* 诊断信息不进调用方；错误经 stdout 的 JSON 回传 */ })
    proc.on('error', () => { stats.failed += 1; failAll('spawn-error') })
    proc.on('exit', () => {
      if (child === proc) child = null
      // 主动回收（空闲/销毁）不是失败，不能进失败冷却，否则下一句会被静默吞掉。
      if (intentionalStop) { intentionalStop = false; return }
      if (closed) return
      lastFailure = Date.now()
      failAll('worker-exit')
      // 没等到 ready 就退出：让 ready 立刻落空，调用方不必等满超时。
      if (readyResolve) { readyResolve(null); readyResolve = null }
    })
    return proc
  }

  const ensure = () => {
    if (closed) return null
    if (child && child.exitCode === null && !child.killed) return child
    if (lastFailure && Date.now() - lastFailure < FAIL_COOLDOWN_MS) return null
    child = spawnWorker()
    return child
  }

  const score = async (text) => {
    const proc = ensure()
    if (!proc) return null
    // 冷启动（含空闲回收后的重启）要等模型载入，不能用单句超时卡它。
    if (childReady) {
      const readyInTime = await Promise.race([
        childReady,
        new Promise((resolve) => setTimeout(() => resolve(false), READY_TIMEOUT_MS)),
      ])
      if (!readyInTime) { stats.timeouts += 1; return null }
    }
    const value = String(text == null ? '' : text)
    if (!value.trim()) return { score: 0, label: 'NORMAL', p: 1 }
    const id = ++seq
    stats.requests += 1
    inflight += 1
    refStreams(true)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        stats.timeouts += 1
        pending.delete(id)
        inflight = Math.max(0, inflight - 1)
        touchIdle()
        resolve(null)
      }, config.timeoutMs)
      pending.set(id, { resolve, timer })
      try {
        proc.stdin.write(JSON.stringify({ id, text: value }) + '\n')
      } catch {
        clearTimeout(timer)
        pending.delete(id)
        stats.failed += 1
        resolve(null)
      }
    })
  }

  const dispose = () => {
    closed = true
    if (readyGuard) clearTimeout(readyGuard)
    stopWorker('disposed')
  }

  // 创建即预热：模型加载要 1–3 s，等第一次判定时再起会顶到单句超时。
  ensure()

  return { ready, score, stats: () => ({ ...stats }), dispose, config }
}

let singleton = null

export function getRefusalModel() {
  if (!singleton) singleton = createRefusalModel()
  return singleton
}

export function resetRefusalModel() {
  if (singleton) singleton.dispose()
  singleton = null
}

/** 预热 worker：模型载入要几秒，第一次判定不该由用户等。 */
export function warmRefusalModel() {
  try { getRefusalModel() } catch { /* 未配置就什么也不做 */ }
}

/** 单句打分；未配置、失败、超时都返回 null（调用方据此保持原判定）。 */
export async function scoreRefusalText(text) {
  try {
    return await getRefusalModel().score(text)
  } catch {
    return null
  }
}
