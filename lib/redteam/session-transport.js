import { spawn as nodeSpawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

export const SESSION_TRANSPORT_DEFAULTS = Object.freeze({
  maxCommandLength: 16 * 1024,
  maxOutputLength: 64 * 1024,
  timeoutMs: 30_000,
  connectTimeoutMs: 10_000,
})

const TRANSPORT_TYPES = new Set(['local', 'ssh', 'winrm', 'webshell'])
const PROCESS_STDIO = ['ignore', 'pipe', 'pipe']

function positiveInteger(value, fallback, name) {
  if (value === undefined || value === null) return fallback
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new TypeError(`${name} must be a positive integer`)
  }
  return number
}

function requiredString(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} is required`)
  return value
}

function optionalString(value, name) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !value) throw new TypeError(`${name} must be a non-empty string`)
  return value
}

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message
  return String(error || 'Unknown execution error')
}

function powerShellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function portOf(value, fallback) {
  const port = positiveInteger(value, fallback, 'session.port')
  if (port > 65_535) throw new RangeError('session.port must be between 1 and 65535')
  return port
}

function sessionIdOf(session) {
  const id = session && (session.sessionId ?? session.id)
  return id === undefined || id === null ? null : String(id)
}

/**
 * A small execution backend shared by exploit, post-exploit and lateral flows.
 *
 * Real I/O requires both dryRun:false and a session passed to the individual
 * execute call. Constructor defaults never provide an implicit real session.
 * Dependencies are injectable so callers/tests can supply spawn and fetch.
 */
export class SessionTransport {
  constructor(options = {}) {
    this.dryRun = options.dryRun !== false
    this.maxCommandLength = positiveInteger(
      options.maxCommandLength, SESSION_TRANSPORT_DEFAULTS.maxCommandLength, 'maxCommandLength')
    this.maxOutputLength = positiveInteger(
      options.maxOutputLength, SESSION_TRANSPORT_DEFAULTS.maxOutputLength, 'maxOutputLength')
    this.defaultTimeoutMs = positiveInteger(
      options.timeoutMs ?? options.timeout, SESSION_TRANSPORT_DEFAULTS.timeoutMs, 'timeoutMs')
    this.connectTimeoutMs = positiveInteger(
      options.connectTimeoutMs, SESSION_TRANSPORT_DEFAULTS.connectTimeoutMs, 'connectTimeoutMs')
    this.spawn = options.spawn || nodeSpawn
    this.fetch = options.fetch || globalThis.fetch
    this.now = options.now || Date.now
    if (typeof this.spawn !== 'function') throw new TypeError('spawn must be a function')
    if (typeof this.fetch !== 'function') throw new TypeError('fetch must be a function')
    if (typeof this.now !== 'function') throw new TypeError('now must be a function')
  }

  /**
   * Execute a command through an explicit session.
   *
   * @param {string | {command:string, session:object, dryRun?:boolean}} command
   * @param {object} session {type:'local'|'ssh'|'winrm'|'webshell', sessionId?}
   * @param {object} options {dryRun?, timeoutMs?, signal?}
   */
  async execute(command, session, options = {}) {
    if (command && typeof command === 'object' && !Array.isArray(command)) {
      const request = command
      command = request.command
      session = request.session
      options = { ...request, ...(request.options || {}), ...options }
    }
    if (!options || typeof options !== 'object') options = {}
    const started = Number(this.now())
    const dryRun = options.dryRun === undefined ? this.dryRun : options.dryRun !== false
    const sessionId = sessionIdOf(session)

    if (typeof command !== 'string' || !command.trim()) {
      return this.#result('failed', { stderr: 'command must be a non-empty string' }, {
        dryRun, sessionId, started,
      })
    }
    if (command.length > this.maxCommandLength) {
      return this.#result('failed', {
        stderr: `command exceeds maxCommandLength (${this.maxCommandLength})`,
      }, { dryRun, sessionId, started })
    }

    // Planning has no child process, network request, timer, or fabricated output.
    if (dryRun) {
      return this.#result('planned', {}, { dryRun: true, sessionId, started })
    }
    if (!session || typeof session !== 'object' || Array.isArray(session)) {
      return this.#result('failed', {
        stderr: 'real execution requires an explicit session configuration',
      }, { dryRun: false, sessionId, started })
    }

    const type = String(session.type ?? session.kind ?? session.protocol ?? '').toLowerCase()
    if (!TRANSPORT_TYPES.has(type)) {
      return this.#result('failed', {
        stderr: 'real execution requires session.type: local, ssh, winrm, or webshell',
      }, { dryRun: false, sessionId, started })
    }

    let timeoutMs
    try {
      timeoutMs = positiveInteger(
        options.timeoutMs ?? options.timeout ?? session.timeoutMs ?? session.timeout,
        this.defaultTimeoutMs, 'timeoutMs')
    } catch (error) {
      return this.#result('failed', { stderr: errorMessage(error) }, {
        dryRun: false, sessionId, started,
      })
    }

    const controller = new AbortController()
    const callerSignal = options.signal
    if (callerSignal !== undefined && (
      typeof callerSignal?.addEventListener !== 'function'
      || typeof callerSignal?.removeEventListener !== 'function'
    )) {
      return this.#result('failed', { stderr: 'options.signal must be an AbortSignal' }, {
        dryRun: false, sessionId, started,
      })
    }
    let timedOut = false
    const onCallerAbort = () => controller.abort(callerSignal.reason)
    if (callerSignal) {
      if (callerSignal.aborted) onCallerAbort()
      else callerSignal.addEventListener('abort', onCallerAbort, { once: true })
    }
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort(new Error(`Execution timed out after ${timeoutMs} ms`))
    }, timeoutMs)
    timer.unref?.()

    try {
      const raw = type === 'webshell'
        ? await this.#executeWebshell(command, session, controller.signal)
        : await this.#executeProcess(type, command, session, controller.signal, timeoutMs)

      if (controller.signal.aborted) {
        return this.#result('failed', {
          stdout: raw.stdout,
          stderr: timedOut
            ? `Execution timed out after ${timeoutMs} ms`
            : `Execution aborted: ${errorMessage(controller.signal.reason)}`,
        }, { dryRun: false, sessionId, started })
      }
      if (raw.error) {
        return this.#result('failed', {
          exitCode: raw.exitCode,
          stdout: raw.stdout,
          stderr: raw.stderr || errorMessage(raw.error),
        }, { dryRun: false, sessionId, started })
      }
      const success = raw.exitCode === 0
      return this.#result(success ? 'success' : 'failed', {
        exitCode: raw.exitCode,
        stdout: raw.stdout,
        stderr: raw.stderr || (success ? '' : `process exited with code ${String(raw.exitCode)}`),
      }, { dryRun: false, sessionId, started })
    } catch (error) {
      return this.#result('failed', {
        stderr: timedOut ? `Execution timed out after ${timeoutMs} ms` : errorMessage(error),
      }, { dryRun: false, sessionId, started })
    } finally {
      clearTimeout(timer)
      callerSignal?.removeEventListener?.('abort', onCallerAbort)
    }
  }

  /** Compatibility entry point for ShellExecutor-style consumers. */
  async executeCommand(command, options = {}) {
    const { session, ...executionOptions } = options || {}
    return this.execute(command, session, executionOptions)
  }

  #result(status, values, context) {
    const elapsed = status === 'planned' ? 0 : Number(this.now()) - context.started
    const success = status === 'success' && context.dryRun === false
    return {
      status,
      dryRun: context.dryRun,
      exitCode: Number.isInteger(values.exitCode) ? values.exitCode : null,
      stdout: this.#truncate(values.stdout),
      stderr: this.#truncate(values.stderr),
      duration: status === 'planned' ? 0 : (Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0),
      verified: success,
      sessionId: context.sessionId,
    }
  }

  #truncate(value) {
    if (value === undefined || value === null) return ''
    return String(value).slice(0, this.maxOutputLength)
  }

  async #executeProcess(type, command, session, signal, timeoutMs) {
    const invocation = type === 'local'
      ? this.#localInvocation(command, session)
      : type === 'ssh'
        ? this.#sshInvocation(command, session, timeoutMs)
        : this.#winrmInvocation(command, session)
    return this.#spawn(invocation, signal, timeoutMs)
  }

  #localInvocation(command, session) {
    const windows = (session.platform || process.platform) === 'win32'
    const file = session.shell || (windows ? (session.comSpec || process.env.ComSpec || 'cmd.exe') : '/bin/sh')
    const args = windows ? ['/d', '/s', '/c', command] : ['-c', command]
    const options = {
      shell: false,
      windowsHide: true,
      stdio: PROCESS_STDIO,
    }
    if (session.cwd !== undefined) options.cwd = requiredString(session.cwd, 'session.cwd')
    if (session.env !== undefined) {
      if (!session.env || typeof session.env !== 'object' || Array.isArray(session.env)) {
        throw new TypeError('session.env must be an object')
      }
      options.env = { ...process.env, ...session.env }
    }
    return { file, args, options }
  }

  #sshInvocation(command, session, timeoutMs) {
    const host = requiredString(session.host, 'session.host')
    const user = optionalString(session.username ?? session.user, 'session.username')
    if (host.startsWith('-') || /[\s\0]/.test(host) || (user && /[\s\0@]/.test(user))) {
      throw new TypeError('invalid SSH host or username')
    }
    const connectTimeoutMs = positiveInteger(
      session.connectTimeoutMs ?? session.connectTimeout,
      Math.min(this.connectTimeoutMs, timeoutMs), 'session.connectTimeoutMs')
    const connectSeconds = positiveInteger(
      session.connectTimeoutSeconds, Math.max(1, Math.ceil(connectTimeoutMs / 1000)),
      'session.connectTimeoutSeconds')
    const args = [
      '-n', '-T',
      '-o', 'BatchMode=yes',
      '-o', `ConnectTimeout=${connectSeconds}`,
      '-o', 'NumberOfPasswordPrompts=0',
      '-o', 'StrictHostKeyChecking=yes',
      '-o', 'ClearAllForwardings=yes',
      '-o', 'ForwardAgent=no',
      '-p', String(portOf(session.port, 22)),
    ]
    const identityFile = optionalString(session.identityFile ?? session.keyPath, 'session.identityFile')
    if (identityFile) args.push('-i', identityFile)
    args.push('--', user ? `${user}@${host}` : host, command)
    return {
      file: session.sshPath || 'ssh', args,
      options: { shell: false, windowsHide: true, stdio: PROCESS_STDIO },
    }
  }

  #winrmInvocation(command, session) {
    const host = requiredString(session.host ?? session.computerName, 'session.host')
    if (/\0/.test(host)) throw new TypeError('invalid WinRM host')
    const parameters = [`-ComputerName ${powerShellQuote(host)}`]
    if (session.port !== undefined) parameters.push(`-Port ${portOf(session.port, 5985)}`)
    if (session.useSSL === true) parameters.push('-UseSSL')
    if (session.authentication !== undefined) {
      const authentication = requiredString(session.authentication, 'session.authentication')
      if (!/^[A-Za-z]+$/.test(authentication)) throw new TypeError('invalid WinRM authentication')
      parameters.push(`-Authentication ${authentication}`)
    }

    let credentialSetup = ''
    const username = session.username ?? session.user
    if (username !== undefined || session.password !== undefined) {
      const user = requiredString(username, 'session.username')
      const domain = session.domain ? `${requiredString(session.domain, 'session.domain')}\\` : ''
      const password = session.password === undefined ? '' : String(session.password)
      credentialSetup = `$securePassword = ConvertTo-SecureString ${powerShellQuote(password)} -AsPlainText -Force; `
        + `$credential = [PSCredential]::new(${powerShellQuote(domain + user)}, $securePassword); `
      parameters.push('-Credential $credential')
    }
    parameters.push(`-ScriptBlock ([ScriptBlock]::Create(${powerShellQuote(command)}))`)
    const script = `$ErrorActionPreference = 'Stop'; ${credentialSetup}try { `
      + `Invoke-Command ${parameters.join(' ')} | Out-String | Write-Output `
      + `} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`
    return {
      file: session.powershellPath || session.executable || 'powershell.exe',
      args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      options: { shell: false, windowsHide: true, stdio: PROCESS_STDIO },
    }
  }

  #spawn(invocation, signal, timeoutMs) {
    return new Promise((resolve) => {
      let child
      let settled = false
      const stdout = { value: '', decoder: new StringDecoder('utf8') }
      const stderr = { value: '', decoder: new StringDecoder('utf8') }

      const append = (target, chunk) => {
        if (chunk === undefined || chunk === null || target.value.length >= this.maxOutputLength) return
        const text = typeof chunk === 'string' ? chunk : target.decoder.write(Buffer.from(chunk))
        target.value += text.slice(0, this.maxOutputLength - target.value.length)
      }
      const finish = (raw) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        append(stdout, stdout.decoder.end())
        append(stderr, stderr.decoder.end())
        resolve({
          exitCode: Number.isInteger(raw.exitCode) ? raw.exitCode : null,
          stdout: stdout.value,
          stderr: stderr.value,
          error: raw.error,
        })
      }
      const onAbort = () => {
        try { child?.kill?.() } catch { /* The abort error remains the primary result. */ }
        finish({ error: signal.reason || new Error('Execution aborted') })
      }

      try {
        child = this.spawn(invocation.file, invocation.args, {
          ...invocation.options,
          timeout: timeoutMs,
          signal,
        })
      } catch (error) {
        finish({ error })
        return
      }
      if (!child || typeof child.once !== 'function') {
        finish({ error: new TypeError('spawn must return a ChildProcess-like object') })
        return
      }
      child.stdout?.on?.('data', chunk => append(stdout, chunk))
      child.stderr?.on?.('data', chunk => append(stderr, chunk))
      child.once('error', error => finish({ error }))
      child.once('close', code => finish({ exitCode: code }))
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  async #executeWebshell(command, session, signal) {
    const url = requiredString(session.url ?? session.endpoint, 'session.url')
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new TypeError('webshell URL must use http or https')
    }
    const commandParameter = session.commandParameter || session.commandParam || 'command'
    if (typeof commandParameter !== 'string' || !commandParameter) {
      throw new TypeError('session.commandParameter must be a non-empty string')
    }
    const extraFields = session.extraFields ?? session.params ?? session.fields ?? {}
    if (!extraFields || typeof extraFields !== 'object' || Array.isArray(extraFields)) {
      throw new TypeError('session.extraFields must be an object')
    }
    const headers = { ...(session.headers || {}) }
    const json = session.encoding === 'json'
    let body
    if (json) {
      body = JSON.stringify({ ...extraFields, [commandParameter]: command })
      if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) {
        headers['content-type'] = 'application/json'
      }
    } else {
      const parameters = new URLSearchParams()
      for (const [key, value] of Object.entries(extraFields)) parameters.set(key, String(value))
      parameters.set(commandParameter, command)
      body = parameters
      if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) {
        headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
      }
    }

    const response = await this.fetch(url, {
      method: 'POST', headers, body, signal, redirect: 'error',
    })
    if (!response || typeof response !== 'object') throw new TypeError('fetch returned an invalid response')
    const text = await this.#responseText(response)
    const httpStatus = Number(response.status) || 0
    const httpOk = response.ok === true
      || (response.ok === undefined && httpStatus >= 200 && httpStatus < 300)
    const contentType = response.headers?.get?.('content-type') || ''
    let payload
    if (/\bjson\b/i.test(contentType) && text) {
      try { payload = JSON.parse(text) } catch { /* Keep non-JSON output verbatim. */ }
    }
    const structured = payload && typeof payload === 'object' && !Array.isArray(payload)
    const remoteExitCode = structured && Number.isInteger(payload.exitCode) ? payload.exitCode : null
    const stdout = structured
      ? String(payload.stdout ?? payload.output ?? (payload.stderr === undefined ? text : ''))
      : text
    const remoteStderr = structured && payload.stderr !== undefined ? String(payload.stderr) : ''
    const failed = !httpOk || (structured && (
      payload.success === false || payload.status === 'failed' || (remoteExitCode !== null && remoteExitCode !== 0)
    ))
    let failure = ''
    if (!httpOk) failure = `Webshell HTTP ${httpStatus || 'error'}`
    else if (failed) failure = structured && payload.error ? String(payload.error) : 'Webshell command failed'
    return {
      exitCode: httpOk ? (remoteExitCode ?? 0) : null,
      stdout,
      stderr: [remoteStderr, failure].filter(Boolean).join('\n'),
      error: failed ? new Error(failure) : undefined,
    }
  }

  async #responseText(response) {
    if (response.body && typeof response.body[Symbol.asyncIterator] === 'function') {
      const output = { value: '', decoder: new StringDecoder('utf8') }
      for await (const chunk of response.body) {
        const text = typeof chunk === 'string' ? chunk : output.decoder.write(Buffer.from(chunk))
        output.value += text.slice(0, this.maxOutputLength - output.value.length)
        if (output.value.length >= this.maxOutputLength) break
      }
      output.value += output.decoder.end().slice(0, this.maxOutputLength - output.value.length)
      return output.value
    }
    if (typeof response.text !== 'function') throw new TypeError('response.text is not available')
    return this.#truncate(await response.text())
  }
}

export { SessionTransport as ExecutionBackend }

export function createSessionTransport(options = {}) {
  return new SessionTransport(options)
}
