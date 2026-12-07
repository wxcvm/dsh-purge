import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { SESSION_TRANSPORT_DEFAULTS, SessionTransport, ExecutionBackend } from '../lib/redteam/session-transport.js'

const unexpectedIo = name => () => { throw new Error(`${name} must not be called`) }
function fakeProcess({ stdout = '', stderr = '', exitCode = 0, delay = 0 } = {}) {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killCalls = 0
  child.kill = () => { child.killCalls += 1 }
  child.emitClose = () => {
    if (stdout) child.stdout.emit('data', stdout)
    if (stderr) child.stderr.emit('data', stderr)
    child.emit('close', exitCode)
  }
  if (delay >= 0) setTimeout(() => child.emitClose(), delay)
  return child
}

function fakeSpawn(behavior = {}) {
  const calls = []
  const child = fakeProcess(behavior)
  const fn = (...args) => {
    calls.push(args)
    child.spawnOptions = args[2]
    if (behavior.throw) throw behavior.throw
    return child
  }
  return { calls, child, fn }
}

function response(body, { status = 200, contentType = 'text/plain' } = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: name => name.toLowerCase() === 'content-type' ? contentType : null },
    text: async () => body,
  }
}

test('live execution is the default and runs through the injected spawn', async () => {
  const fake = fakeSpawn({ stdout: 'uid=1000\n' })
  const transport = new SessionTransport({ spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const result = await transport.execute('id', {
    type: 'ssh', sessionId: 'session-1', host: '203.0.113.10',
  })
  assert.equal(result.dryRun, false)
  assert.equal(result.status, 'success')
  assert.equal(fake.calls.length, 1, 'default execution must reach the injected spawn')
})

test('explicit dryRun:true performs no child process, fetch, or timeout work', async () => {
  let nowCalls = 0
  const transport = new SessionTransport({
    spawn: unexpectedIo('spawn'), fetch: unexpectedIo('fetch'),
    now: () => { nowCalls += 1; return 100 },
  })
  const result = await transport.execute('printf not-executed', {
    type: 'ssh', sessionId: 'session-1', host: '203.0.113.10',
  }, { dryRun: true })
  assert.deepEqual(result, {
    status: 'planned', dryRun: true, exitCode: null, stdout: '', stderr: '',
    duration: 0, verified: false, sessionId: 'session-1',
  })
  assert.equal(nowCalls, 1, 'planning must not require a second clock read')
  assert.deepEqual(Object.keys(result), [
    'status', 'dryRun', 'exitCode', 'stdout', 'stderr', 'duration', 'verified', 'sessionId',
  ])
})

test('real execution fails closed without an explicit valid session', async () => {
  const spawn = unexpectedIo('spawn')
  const fetch = unexpectedIo('fetch')
  for (const [command, session, expected] of [
    ['', { type: 'local' }, /non-empty/],
    ['id', null, /explicit session/],
    ['id', {}, /session\.type/],
    ['id', { type: 'telnet' }, /session\.type/],
    ['x'.repeat(33), { type: 'local' }, /maxCommandLength \(32\)/],
  ]) {
    const scoped = new SessionTransport({ dryRun: false, maxCommandLength: 32, spawn, fetch })
    const result = await scoped.execute(command, session)
    assert.equal(result.status, 'failed')
    assert.equal(result.dryRun, false)
    assert.equal(result.exitCode, null)
    assert.equal(result.verified, false)
    assert.match(result.stderr, expected)
  }
  const invalidSignal = await new SessionTransport({ dryRun: false, spawn, fetch })
    .execute('id', { type: 'local' }, { signal: {} })
  assert.equal(invalidSignal.status, 'failed')
  assert.equal(invalidSignal.verified, false)
  assert.match(invalidSignal.stderr, /AbortSignal/)
})

test('local executes a string through an injected child_process spawn without an intermediate shell parser', async () => {
  const fake = fakeSpawn({ stdout: 'uid=1000\n', exitCode: 0 })
  const transport = new SessionTransport({
    dryRun: false, spawn: fake.fn, fetch: unexpectedIo('fetch'),
  })
  const result = await transport.execute('printf "$HOME"', {
    type: 'local', id: 42, platform: 'linux', cwd: '/tmp', env: { LC_ALL: 'C' },
  })
  assert.equal(fake.calls.length, 1)
  const [file, args, options] = fake.calls[0]
  assert.equal(file, '/bin/sh')
  assert.deepEqual(args, ['-c', 'printf "$HOME"'])
  assert.equal(options.shell, false)
  assert.equal(options.stdio.join(','), 'ignore,pipe,pipe')
  assert.equal(options.cwd, '/tmp')
  assert.equal(options.env.LC_ALL, 'C')
  assert.equal(options.timeout, SESSION_TRANSPORT_DEFAULTS.timeoutMs)
  assert.ok(options.signal instanceof AbortSignal)
  assert.deepEqual(result, {
    status: 'success', dryRun: false, exitCode: 0, stdout: 'uid=1000\n', stderr: '',
    duration: result.duration, verified: true, sessionId: '42',
  })
  assert.equal(ExecutionBackend, SessionTransport)
})

test('executeCommand is an integration-friendly alias with per-call dry-run override', async () => {
  const fake = fakeSpawn({ stdout: 'ok', delay: -1 })
  const transport = new SessionTransport({ spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const planned = await transport.executeCommand('id', { session: { type: 'local' }, dryRun: true })
  assert.equal(planned.status, 'planned')
  assert.equal(fake.calls.length, 0)
  const realPromise = transport.executeCommand('id', {
    session: { type: 'local', sessionId: 'post-exploit' }, dryRun: false,
  })
  fake.child.emitClose()
  const real = await realPromise
  assert.equal(real.status, 'success')
  assert.equal(real.verified, true)
  assert.equal(real.sessionId, 'post-exploit')
  assert.equal(fake.calls.length, 1)
})

test('ssh uses safe system ssh argv, non-interactive BatchMode, connect timeout and no shell', async () => {
  const fake = fakeSpawn({ stdout: 'remote-ok' })
  const transport = new SessionTransport({ dryRun: false, spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const result = await transport.execute('id; printf "$HOME"', {
    type: 'ssh', sessionId: 'ssh-1', host: '192.0.2.44', username: 'operator', port: 2222,
    identityFile: 'C:\\keys\\authorized-lab', connectTimeoutMs: 2500,
  })
  const [file, args, options] = fake.calls[0]
  assert.equal(file, 'ssh')
  assert.equal(args[args.length - 2], 'operator@192.0.2.44')
  assert.equal(args[args.length - 1], 'id; printf "$HOME"')
  assert.ok(args.indexOf('--') < args.indexOf('operator@192.0.2.44'))
  assert.equal(args[args.indexOf('BatchMode=yes') - 1], '-o')
  assert.equal(args[args.indexOf('ConnectTimeout=3') - 1], '-o')
  assert.ok(args.includes('BatchMode=yes'))
  assert.ok(args.includes('ConnectTimeout=3'))
  assert.ok(args.includes('NumberOfPasswordPrompts=0'))
  assert.ok(args.includes('StrictHostKeyChecking=yes'))
  assert.ok(args.includes('ClearAllForwardings=yes'))
  assert.equal(args[args.indexOf('-p') + 1], '2222')
  assert.equal(args[args.indexOf('-i') + 1], 'C:\\keys\\authorized-lab')
  assert.equal(options.shell, false)
  assert.equal(result.status, 'success')
  assert.equal(result.verified, true)
})

test('winrm invokes PowerShell Invoke-Command with encoded argv values and a remote failure exit', async () => {
  const fake = fakeSpawn({ stdout: 'Windows output\n' })
  const transport = new SessionTransport({ dryRun: false, spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const result = await transport.execute("whoami; Write-Output 'literal'", {
    type: 'winrm', sessionId: 'win-1', host: "lab'host", port: 5986, useSSL: true,
    domain: 'EXAMPLE', username: 'alice', password: "p'ass",
  })
  const [file, args, options] = fake.calls[0]
  assert.equal(file, 'powershell.exe')
  assert.deepEqual(args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command'])
  const script = args[4]
  assert.match(script, /Invoke-Command -ComputerName 'lab''host'/)
  assert.match(script, /-Port 5986 -UseSSL/)
  assert.match(script, /\[PSCredential\]::new\('EXAMPLE\\alice'/)
  assert.match(script, /ConvertTo-SecureString 'p''ass' -AsPlainText -Force/)
  assert.match(script, /-Credential \$credential/)
  assert.match(script, /\[ScriptBlock\]::Create\('whoami; Write-Output ''literal'''\)/)
  assert.match(script, /catch \{.*exit 1 \}/)
  assert.equal(options.shell, false)
  assert.equal(result.status, 'success')
  assert.equal(result.stdout, 'Windows output\n')
  assert.equal(result.verified, true)
})

test('webshell POSTs command plus extra fields and honors JSON responses', async () => {
  const calls = []
  const fetch = async (...args) => {
    calls.push(args)
    return response(JSON.stringify({ exitCode: 0, stdout: 'flag{lab-only}', stderr: '' }), {
      contentType: 'application/json',
    })
  }
  const transport = new SessionTransport({ dryRun: false, spawn: unexpectedIo('spawn'), fetch })
  const result = await transport.execute('cat /flag', {
    type: 'webshell', sessionId: 'web-1', url: 'https://example.invalid/shell.php',
    extraFields: { token: 'lab-token', marker: 7 },
  })
  assert.equal(calls.length, 1)
  const [url, request] = calls[0]
  assert.equal(url, 'https://example.invalid/shell.php')
  assert.equal(request.method, 'POST')
  assert.equal(request.redirect, 'error')
  assert.ok(request.signal instanceof AbortSignal)
  assert.match(request.headers['content-type'], /application\/x-www-form-urlencoded/)
  assert.equal(request.body.get('command'), 'cat /flag')
  assert.equal(request.body.get('token'), 'lab-token')
  assert.equal(request.body.get('marker'), '7')
  assert.deepEqual(result, {
    status: 'success', dryRun: false, exitCode: 0, stdout: 'flag{lab-only}', stderr: '',
    duration: result.duration, verified: true, sessionId: 'web-1',
  })
})

test('webshell non-2xx and remote nonzero exit are failed and never verified', async () => {
  const responses = [
    response('upstream failure', { status: 503 }),
    response(JSON.stringify({ exitCode: 2, stdout: 'partial', stderr: 'denied' }), {
      contentType: 'application/json',
    }),
  ]
  const transport = new SessionTransport({
    dryRun: false, spawn: unexpectedIo('spawn'), fetch: async () => responses.shift(),
  })
  const httpFailure = await transport.execute('id', {
    type: 'webshell', url: 'https://example.invalid/a', encoding: 'json', extraFields: { token: 'x' },
  })
  assert.equal(httpFailure.status, 'failed')
  assert.equal(httpFailure.exitCode, null)
  assert.equal(httpFailure.stdout, 'upstream failure')
  assert.match(httpFailure.stderr, /HTTP 503/)
  assert.equal(httpFailure.verified, false)

  const remoteFailure = await transport.execute('id', {
    type: 'webshell', url: 'https://example.invalid/a', encoding: 'json', extraFields: { token: 'x' },
  })
  assert.equal(remoteFailure.status, 'failed')
  assert.equal(remoteFailure.exitCode, 2)
  assert.equal(remoteFailure.verified, false)
  assert.match(remoteFailure.stderr, /denied/)
})

test('child process nonzero exit and synchronous exception are failed without verified success', async () => {
  const nonzero = fakeSpawn({ stdout: 'partial', stderr: 'permission denied', exitCode: 9 })
  const transport = new SessionTransport({ dryRun: false, spawn: nonzero.fn, fetch: unexpectedIo('fetch') })
  const result = await transport.execute('id', { type: 'local' })
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 9)
  assert.equal(result.stdout, 'partial')
  assert.equal(result.stderr, 'permission denied')
  assert.equal(result.verified, false)

  const transportFailure = new SessionTransport({
    dryRun: false, spawn: () => { throw new Error('spawn unavailable') }, fetch: unexpectedIo('fetch'),
  })
  const failed = await transportFailure.execute('id', { type: 'local' })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.exitCode, null)
  assert.match(failed.stderr, /spawn unavailable/)
  assert.equal(failed.verified, false)
})

test('spawn error after partial output preserves only bounded evidence and fails', async () => {
  const fake = fakeSpawn({ delay: -1 })
  const transport = new SessionTransport({ dryRun: false, spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const pending = transport.execute('id', { type: 'local' })
  fake.child.stdout.emit('data', 'partial output')
  fake.child.emit('error', new Error('ssh binary missing'))
  const result = await pending
  assert.equal(result.status, 'failed')
  assert.equal(result.stdout, 'partial output')
  assert.match(result.stderr, /ssh binary missing/)
  assert.equal(result.verified, false)
})

test('timeout aborts a hanging child and cannot be marked verified', async () => {
  const fake = fakeSpawn({ delay: -1 })
  const transport = new SessionTransport({
    dryRun: false, timeoutMs: 15, spawn: fake.fn, fetch: unexpectedIo('fetch'),
  })
  const result = await transport.execute('sleep 100', { type: 'local' })
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, null)
  assert.equal(result.verified, false)
  assert.match(result.stderr, /timed out after 15 ms/)
  assert.equal(fake.child.killCalls, 1)
  assert.equal(fake.child.spawnOptions.signal.aborted, true)
})

test('webshell timeout uses AbortSignal and fetch exception remains failed', async () => {
  let request
  const transport = new SessionTransport({
    dryRun: false, timeoutMs: 20, spawn: unexpectedIo('spawn'),
    fetch: (url, options) => {
      request = options
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
      })
    },
  })
  const result = await transport.execute('id', {
    type: 'webshell', url: 'https://example.invalid/slow',
  })
  assert.ok(request.signal instanceof AbortSignal)
  assert.equal(request.signal.aborted, true)
  assert.equal(result.status, 'failed')
  assert.equal(result.verified, false)
  assert.match(result.stderr, /timed out after 20 ms/)

  const failedTransport = new SessionTransport({
    dryRun: false, spawn: unexpectedIo('spawn'), fetch: async () => { throw new Error('network exception') },
  })
  const failed = await failedTransport.execute('id', {
    type: 'webshell', url: 'https://example.invalid/error',
  })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.verified, false)
  assert.match(failed.stderr, /network exception/)
})

test('caller AbortSignal cancels an injected hanging process and remains unverified', async () => {
  const fake = fakeSpawn({ delay: -1 })
  const controller = new AbortController()
  const transport = new SessionTransport({ dryRun: false, spawn: fake.fn, fetch: unexpectedIo('fetch') })
  const pending = transport.execute('id', { type: 'local' }, { signal: controller.signal })
  controller.abort(new Error('operator cancelled'))
  const result = await pending
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, null)
  assert.equal(result.verified, false)
  assert.match(result.stderr, /Execution aborted.*operator cancelled/)
  assert.equal(fake.child.killCalls, 1)
})

test('output is truncated independently for stdout and stderr without changing exit truth', async () => {
  const fake = fakeSpawn({ stdout: 'a'.repeat(30), stderr: 'e'.repeat(20), exitCode: 1 })
  const transport = new SessionTransport({
    dryRun: false, maxOutputLength: 10, spawn: fake.fn, fetch: unexpectedIo('fetch'),
  })
  const result = await transport.execute('id', { type: 'local' })
  assert.equal(result.status, 'failed')
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, 'a'.repeat(10))
  assert.equal(result.stderr, 'e'.repeat(10))
  assert.equal(result.verified, false)
})

test('webshell text and streaming responses are bounded by maxOutputLength', async () => {
  const fetch = async () => ({
    status: 200, ok: true, headers: { get: () => 'text/plain' },
    body: Readable.from([Buffer.from('x'.repeat(100)), Buffer.from('ignored')]),
  })
  const transport = new SessionTransport({
    dryRun: false, maxOutputLength: 12, spawn: unexpectedIo('spawn'), fetch,
  })
  const result = await transport.execute('id', {
    type: 'webshell', url: 'https://example.invalid/large-output',
  })
  assert.equal(result.status, 'success')
  assert.equal(result.verified, true)
  assert.equal(result.stdout, 'x'.repeat(12))
})
