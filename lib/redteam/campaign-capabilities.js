/**
 * Local, explicitly invoked implementations for upstream campaign capabilities.
 *
 * No module/constructor side effects: coverage writes, Git updates and network
 * probes happen only in their corresponding methods. Host coverage is the
 * existing phase="internal" checklist, not another store or state machine.
 */
import { execFile } from 'node:child_process'
import { readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { coveragePhase } from './coverage-checklist.js'
import { targetInScope } from './scan-runner.js'
import { createSocks5Connector, probeL7 } from './l7-probe.js'

export const DEFAULT_PIVOT_TIMEOUT_MS = 8000
const MAX_PIVOT_TIMEOUT_MS = 30000
const MAX_TEMPLATE_FILES = 200000

function messageOf(error) {
  return String(error?.message || error || 'unknown error').slice(0, 500)
}

function engagementOf(store, request) {
  const selected = request.engagement ?? request.id
    ?? (typeof store.activeEngagementId === 'function' ? store.activeEngagementId() : undefined)
  const id = String(selected ?? '').trim()
  if (!id) throw new TypeError('engagement required')
  return id
}

function assetIdOf(request) {
  const id = Number(request.asset_id ?? request.assetId)
  if (!Number.isSafeInteger(id) || id < 1) throw new TypeError('asset_id must be a positive safe integer')
  return id
}

function phaseOf(request, fallback = 'external') {
  return coveragePhase(request.phase ?? fallback)
}

/** A pure projection of the real store.coverageQueue result; it never writes. */
export function planAssetCoverage(queue) {
  if (!queue || typeof queue !== 'object' || !Array.isArray(queue.items)) {
    throw new TypeError('coverageQueue result with items required')
  }
  return {
    phase: queue.phase,
    sampled: Number(queue.sampled) || 0,
    partial: queue.partial === true,
    pendingInSample: Number(queue.pending_in_sample) || 0,
    actions: queue.items.map(item => ({
      asset_id: item.asset_id,
      ip: item.ip,
      phase: queue.phase,
      priority: item.priority || 'medium',
      test_status: item.test_status || 'untested',
      missing: Array.isArray(item.missing) ? [...item.missing] : [],
      ready_to_close: item.ready_to_close === true,
      checks: item.checks && typeof item.checks === 'object' ? { ...item.checks } : {},
    })),
  }
}

function defaultRunner(file, args, options = {}) {
  return new Promise(resolve => {
    execFile(file, args, {
      ...options, shell: false, windowsHide: true, encoding: 'utf8',
    }, (error, stdout, stderr) => resolve({
      ok: !error,
      code: !error ? 0 : (Number.isInteger(error.code) ? error.code : 1),
      stdout: String(stdout || ''),
      stderr: String(stderr || ''),
      error: error || null,
    }))
  })
}

function normalizeRunResult(value) {
  if (value === undefined || value === null) {
    return { ok: true, code: 0, stdout: '', stderr: '', error: null }
  }
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    return { ok: true, code: 0, stdout: String(value), stderr: '', error: null }
  }
  if (typeof value === 'number') {
    return { ok: value === 0, code: value, stdout: '', stderr: '', error: null }
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, code: 1, stdout: '', stderr: '', error: new Error('invalid runner result') }
  }
  const code = Number.isInteger(value.code) ? value.code : (value.error || value.ok === false ? 1 : 0)
  return {
    ok: value.ok === undefined ? !value.error && code === 0 : value.ok === true,
    code,
    stdout: String(value.stdout || ''),
    stderr: String(value.stderr || ''),
    error: value.error || null,
  }
}

function runError(result) {
  return messageOf(result.error || result.stderr || result.stdout || ('git exited with ' + result.code))
}

/**
 * Read local YAML existence/counts without refreshing an index or invoking Git.
 * Symlinks and .git internals are not traversed. Partial reads are explicit.
 */
export function inspectNucleiTemplateDirectory(directory) {
  const dir = String(directory || '').trim()
  const base = {
    ok: true, status: 'missing', dir: dir || null, exists: false, present: false,
    templates: 0, cveTemplates: 0, total: 0, cve: 0, bytes: 0,
    partial: false, errors: [],
  }
  if (!dir) return base
  let root
  try { root = statSync(dir) } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return base
    return { ...base, ok: false, status: 'error', error: messageOf(error) }
  }
  if (!root.isDirectory()) {
    return { ...base, status: 'not_directory', exists: true, error: 'template path is not a directory' }
  }
  let templates = 0
  let cveTemplates = 0
  let bytes = 0
  let partial = false
  const errors = []
  const fail = error => {
    partial = true
    if (errors.length < 10) errors.push(messageOf(error))
  }
  const walk = current => {
    if (templates >= MAX_TEMPLATE_FILES) return
    let entries
    try { entries = readdirSync(current, { withFileTypes: true }) } catch (error) { fail(error); return }
    for (const entry of entries) {
      if (templates >= MAX_TEMPLATE_FILES) break
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '.git') walk(full)
        continue
      }
      if (!entry.isFile() || !/\.ya?ml$/i.test(entry.name)) continue
      templates += 1
      const name = relative(dir, full).replace(/\\/g, '/')
      if (/cve-\d{4}-\d+/i.test(name)) cveTemplates += 1
      try { bytes += statSync(full).size } catch (error) { fail(error) }
    }
  }
  walk(dir)
  if (templates >= MAX_TEMPLATE_FILES) partial = true
  return {
    ...base, status: 'present', exists: true, present: true,
    templates, cveTemplates, total: templates, cve: cveTemplates, bytes,
    partial, errors,
    ...(partial ? { truncated: templates >= MAX_TEMPLATE_FILES } : { truncated: false }),
  }
}

function withoutBrackets(host) {
  const value = String(host || '')
  return value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value
}

function validPort(value) {
  const port = Number(value)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new TypeError('port must be 1..65535')
  return port
}

/** Parse one URL or host:port target without performing DNS or network I/O. */
export function parsePivotTarget(input) {
  const target = String(input || '').trim()
  if (!target) throw new TypeError('target required')
  if (/\s/.test(target)) throw new TypeError('target must not contain whitespace')
  if (/^https?:\/\//i.test(target)) {
    let url
    try { url = new URL(target) } catch { throw new TypeError('invalid target URL') }
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
      throw new TypeError('target must be an http(s) URL without credentials')
    }
    const host = withoutBrackets(url.hostname)
    return {
      target, host, port: validPort(url.port || (url.protocol === 'https:' ? 443 : 80)),
      protocol: url.protocol, scopeTarget: target,
    }
  }
  let url
  try { url = new URL('tcp://' + target) } catch { throw new TypeError('target must be host:port or an http(s) URL') }
  if (!url.hostname || !url.port || url.username || url.password || !['', '/'].includes(url.pathname) || url.search || url.hash) {
    throw new TypeError('target must be host:port; bracket IPv6 literals')
  }
  const host = withoutBrackets(url.hostname)
  return { target, host, port: validPort(url.port), protocol: 'tcp:', scopeTarget: host }
}

/** Parse the unauthenticated SOCKS5 endpoint accepted by createSocks5Connector. */
export function parseSocks5ProxyUrl(input) {
  const proxyUrl = String(input || '').trim()
  if (!proxyUrl) throw new TypeError('proxyUrl required')
  let url
  try { url = new URL(proxyUrl) } catch { throw new TypeError('invalid socks5 proxyUrl') }
  if (!['socks5:', 'socks5h:'].includes(url.protocol) || !url.hostname || !url.port
    || url.username || url.password || !['', '/'].includes(url.pathname) || url.search || url.hash) {
    throw new TypeError('proxyUrl must be socks5://host:port without credentials')
  }
  return { proxyUrl, host: withoutBrackets(url.hostname), port: validPort(url.port) }
}

/** Preserve L7 evidence while distinguishing HTTP failure from service reachability. */
export function classifyPivotProbeResult(result = {}) {
  const evidence = String(result.evidence || '').slice(0, 160)
  const note = result.note == null ? null : String(result.note).slice(0, 300)
  const explicitStatus = Number(result.httpStatus ?? result.statusCode
    ?? (typeof result.status === 'number' ? result.status : NaN))
  const evidenceMatch = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/i.exec(evidence)
  const httpStatus = Number.isSafeInteger(explicitStatus) && explicitStatus >= 100 && explicitStatus <= 999
    ? explicitStatus : (evidenceMatch ? Number(evidenceMatch[1]) : null)
  const common = {
    reachable: false, service: result.service || null, evidence, note,
    verdict: result.verdict || null, httpStatus,
  }
  if (httpStatus !== null) {
    const ok = httpStatus >= 200 && httpStatus < 300
    return { ...common, ok, reachable: true, status: ok ? 'reachable' : 'http_error',
      ...(ok ? {} : { error: 'HTTP ' + httpStatus }) }
  }
  if (result.verdict === 'REAL_SERVICE' || (result.ok === true && !result.verdict)) {
    return { ...common, ok: true, reachable: true, status: 'reachable' }
  }
  if (result.verdict === 'UNREACHABLE') {
    return { ...common, ok: false, status: 'unreachable', error: note || 'target unreachable' }
  }
  if (result.verdict === 'FAKE_OR_SILENT') {
    return { ...common, ok: false, status: 'no_l7_response', error: note || 'no application-layer response' }
  }
  const error = String(result.error || note || 'probe failed').slice(0, 500)
  if (result.code === 'ETIMEDOUT' || /timed?\s*out|timeout/i.test(error)) {
    return { ...common, ok: false, status: 'timeout', error, errorCode: 'ETIMEDOUT' }
  }
  return { ...common, ok: false, status: 'error', error }
}

function isTimeout(error) {
  return error?.code === 'ETIMEDOUT' || error?.name === 'TimeoutError' || error?.name === 'AbortError'
    || /timed?\s*out|timeout/i.test(messageOf(error))
}

async function withTimeout(invoke, timeoutMs) {
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('probe timeout after ' + timeoutMs + 'ms')
      error.code = 'ETIMEDOUT'
      reject(error)
    }, timeoutMs)
  })
  try { return await Promise.race([Promise.resolve().then(invoke), deadline]) } finally { clearTimeout(timer) }
}

export class CampaignCapabilities {
  constructor(options = {}) {
    this.store = options.store || null
    this.runner = options.runner || defaultRunner
    this.connectorFactory = options.connectorFactory || options.createSocks5Connector || createSocks5Connector
    this.probe = options.probe || options.probeL7 || probeL7
    this.scopeRule = options.scopeRule || options.targetInScope || targetInScope
    this.templatesDir = options.templatesDir || null
    this.now = typeof options.now === 'function' ? options.now : Date.now
  }

  #store() {
    if (!this.store) throw new Error('store required')
    return this.store
  }

  /** Read-only queue/plan backed directly by store.coverageQueue(id, phase, options). */
  planAssetCoverage(request = {}) {
    const store = this.#store()
    const engagement = engagementOf(store, request)
    const phase = phaseOf(request)
    const queue = store.coverageQueue(engagement, phase, {
      asset_id: request.asset_id ?? request.assetId,
      limit: request.limit,
    })
    return { ok: true, engagement, readOnly: true, ...queue, plan: planAssetCoverage(queue) }
  }

  coverageQueue(request = {}) { return this.planAssetCoverage(request) }
  planHostCoverage(request = {}) { return this.planAssetCoverage({ ...request, phase: 'internal' }) }

  /** Read-only single-asset checklist; the store does not materialize defaults. */
  getCoverage(request = {}) {
    const store = this.#store()
    const engagement = engagementOf(store, request)
    const phase = phaseOf(request)
    const coverage = store.coverageChecklist(engagement, assetIdOf(request), phase)
    return { ok: true, engagement, phase, readOnly: true, coverage }
  }

  /** Explicit write through the existing positional store signature. */
  updateCoverage(request = {}) {
    const store = this.#store()
    const engagement = engagementOf(store, request)
    const phase = phaseOf(request)
    const coverage = store.updateCoverageChecklist(
      engagement, assetIdOf(request), phase,
      request.updates === undefined ? [] : request.updates,
      request.note, request.actor ?? request.agent ?? null,
    )
    return { ok: true, engagement, phase, write: 'explicit', coverage }
  }

  /** Explicit close/blocked transition through the existing store validator. */
  closeCoverage(request = {}) {
    const store = this.#store()
    const engagement = engagementOf(store, request)
    const phase = phaseOf(request)
    const coverage = store.closeCoverageChecklist(
      engagement, assetIdOf(request), phase,
      request.status, request.reason, request.actor ?? request.agent ?? null,
    )
    return { ok: true, engagement, phase, write: 'explicit', coverage }
  }

  getAssetCoverage(request = {}) { return this.getCoverage({ ...request, phase: 'external' }) }
  updateAssetCoverage(request = {}) { return this.updateCoverage({ ...request, phase: 'external' }) }
  closeAssetCoverage(request = {}) { return this.closeCoverage({ ...request, phase: 'external' }) }
  getHostCoverage(request = {}) { return this.getCoverage({ ...request, phase: 'internal' }) }
  updateHostCoverage(request = {}) { return this.updateCoverage({ ...request, phase: 'internal' }) }
  closeHostCoverage(request = {}) { return this.closeCoverage({ ...request, phase: 'internal' }) }

  #directory(request) {
    const explicit = request.dir ?? request.directory ?? this.templatesDir
    if (explicit !== null && explicit !== undefined) return String(explicit).trim()
    return String(this.store?.nucleiTemplatesDir?.() || '').trim()
  }

  async #git(args, timeoutMs = 5000) {
    try {
      const value = await this.runner('git', args, {
        shell: false, windowsHide: true, encoding: 'utf8', timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      })
      return normalizeRunResult(value)
    } catch (error) {
      return { ok: false, code: 1, stdout: '', stderr: '', error }
    }
  }

  /** Explicit local status call. The only Git command used here is offline rev-parse. */
  async getTemplateStatus(request = {}) {
    const dir = this.#directory(request)
    const stats = inspectNucleiTemplateDirectory(dir)
    const gitRepository = stats.present && existsSync(join(dir, '.git'))
    if (!stats.present || !gitRepository) {
      return { ...stats, gitRepository, revision: null, version: null, versionError: null }
    }
    const result = await this.#git(['-C', dir, 'rev-parse', '--verify', 'HEAD'], request.gitTimeoutMs)
    const value = result.stdout.trim()
    const revision = result.ok && /^[a-f0-9]{40}$/i.test(value) ? value.toLowerCase() : null
    return {
      ...stats, gitRepository, revision, version: revision,
      versionError: revision ? null : runError(result.ok ? new Error('invalid git HEAD') : result),
    }
  }

  async #reindex() {
    if (typeof this.store?.templateStats !== 'function') {
      return { performed: false, reason: 'store_unavailable' }
    }
    try { return { performed: true, stats: this.store.templateStats({ refresh: true }), error: null } } catch (error) {
      return { performed: true, stats: null, error: messageOf(error) }
    }
  }

  /**
   * Default invocation is status-only. update:true performs git pull --ff-only;
   * refreshIndex:true without update explicitly rebuilds only the local index.
   */
  async refreshTemplates(request = {}) {
    const before = await this.getTemplateStatus(request)
    const update = request.update === true
    if (!update) {
      const index = request.refreshIndex === true || request.reindex === true
        ? await this.#reindex() : { performed: false, reason: 'not_requested' }
      return {
        ...before, ok: before.ok && !index.error, action: index.performed ? 'reindexed' : 'status',
        updateExecuted: false, updated: false, index,
        ...(index.error ? { status: 'index_failed', error: index.error } : {}),
      }
    }
    if (!before.present) {
      return { ...before, ok: false, status: before.status === 'missing' ? 'missing' : before.status,
        action: 'skipped', updateExecuted: false, updated: false,
        error: before.error || 'local nuclei template directory is missing' }
    }
    if (!before.gitRepository) {
      return { ...before, ok: false, status: 'not_git_repository', action: 'skipped',
        updateExecuted: false, updated: false, error: 'git update requires an existing Git checkout' }
    }
    const pull = await this.#git(['-C', before.dir, 'pull', '--ff-only'], request.timeoutMs || 120000)
    if (!pull.ok) {
      return { ...before, ok: false, status: 'update_failed', action: 'failed',
        updateExecuted: true, updated: false, error: runError(pull) }
    }
    const after = await this.getTemplateStatus(request)
    const index = await this.#reindex()
    const changed = before.revision && after.revision ? before.revision !== after.revision : null
    return {
      ...after, ok: after.ok && !index.error,
      status: index.error ? 'index_failed' : changed === null ? 'updated_unverified' : changed ? 'updated' : 'up_to_date',
      action: 'update', updateExecuted: true, updated: changed === true, changed,
      previousRevision: before.revision, index,
      ...(index.error ? { error: index.error } : {}),
    }
  }

  templateStatus(request = {}) { return this.getTemplateStatus(request) }

  /**
   * One scoped L7 probe through SOCKS5. No direct-fetch fallback is used.
   * Scope denial and invalid input return before constructing a connector.
   */
  async pivotProbe(request = {}) {
    const started = this.now()
    const target = String(request.target || '').trim()
    let parsed
    try { parsed = parsePivotTarget(target) } catch (error) {
      return { ok: false, status: 'invalid_target', target, executed: false, reachable: false, error: messageOf(error) }
    }
    const scope = this.scopeRule(Array.isArray(request.scope) ? request.scope : [], parsed.scopeTarget, {
      confirm: request.confirm === true,
    })
    if (!scope.ok) {
      return {
        ok: false, status: 'out_of_scope', target, executed: false, reachable: false,
        scope, reason: scope.reason || 'outside-scope', error: 'target did not pass targetInScope',
      }
    }
    let proxy
    let timeoutMs
    try {
      proxy = parseSocks5ProxyUrl(request.proxyUrl)
      timeoutMs = Number(request.timeoutMs ?? DEFAULT_PIVOT_TIMEOUT_MS)
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_PIVOT_TIMEOUT_MS) {
        throw new TypeError('timeoutMs must be an integer in 1..30000')
      }
    } catch (error) {
      return { ok: false, status: 'invalid_input', target, executed: false, reachable: false, scope, error: messageOf(error) }
    }
    const base = {
      target, host: parsed.host, port: parsed.port, proxyUrl: proxy.proxyUrl,
      transport: 'socks5-l7', scope, timeoutMs,
    }
    let connect
    try { connect = this.connectorFactory(proxy.host, proxy.port, { connectTimeout: timeoutMs }) } catch (error) {
      return { ...base, ok: false, status: 'error', executed: false, reachable: false,
        durationMs: Math.max(0, this.now() - started), error: messageOf(error) }
    }
    try {
      const result = await withTimeout(() => this.probe({
        host: parsed.host, port: parsed.port, connect,
        connectTimeout: timeoutMs,
        bannerWait: Math.min(500, timeoutMs),
        readTimeout: Math.min(2000, timeoutMs),
      }), timeoutMs)
      return {
        ...base, ...classifyPivotProbeResult(result), executed: true,
        durationMs: Math.max(0, this.now() - started),
      }
    } catch (error) {
      const timeout = isTimeout(error)
      return {
        ...base, ok: false, status: timeout ? 'timeout' : 'error', executed: true, reachable: false,
        durationMs: Math.max(0, this.now() - started), error: messageOf(error),
        errorCode: error?.code || (timeout ? 'ETIMEDOUT' : null),
      }
    }
  }
}

export function createCampaignCapabilities(options = {}) {
  return new CampaignCapabilities(options)
}
