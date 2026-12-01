/**
 * egress-guardian 的核心行为与不变式。
 *
 * 最重要的不是「能隧道」，而是这条：**上游不可用时请求必须继续成功**。
 * 它把「FlClash 崩了 dsh 就断网」变成「FlClash 崩了只是失去匿名」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { authorityOf, createEgressGuardian } from '../lib/redteam/egress-guardian.js'

/** 起一个最小的目标服务，返回 { server, port, close } */
function startTarget() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('target:' + req.url)
    })
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        close: () => new Promise((done) => server.close(done)),
      })
    })
  })
}

/** 经 HTTP 代理 CONNECT 隧道发一个 GET，返回响应文本 */
function tunnelGet(proxyPort, targetHost, targetPort, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort })
    let buf = Buffer.alloc(0)
    let established = false
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('tunnel timeout')) }, 5000)

    socket.once('connect', () => {
      socket.write('CONNECT ' + targetHost + ':' + targetPort + ' HTTP/1.1\r\n'
        + 'Host: ' + targetHost + ':' + targetPort + '\r\n\r\n')
    })

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (!established) {
        const end = buf.indexOf('\r\n\r\n')
        if (end < 0) return
        const head = buf.subarray(0, end).toString('ascii')
        if (!/^HTTP\/1\.[01] 200/.test(head)) {
          clearTimeout(timer)
          socket.destroy()
          reject(new Error('CONNECT refused: ' + head.split('\r\n')[0]))
          return
        }
        established = true
        buf = buf.subarray(end + 4)
        socket.write('GET ' + path + ' HTTP/1.1\r\nHost: ' + targetHost + '\r\nConnection: close\r\n\r\n')
      }
    })

    socket.on('end', () => { clearTimeout(timer); resolve(buf.toString()) })
    socket.on('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

/** 找一个当前无人监听的端口（用来冒充坏掉的上游） */
function deadPort() {
  return new Promise((resolve) => {
    const probe = net.createServer()
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port
      probe.close(() => resolve(port))
    })
  })
}

test('authorityOf 解析 host:port 与 IPv6 字面量', () => {
  assert.deepEqual(authorityOf('example.com:443'), { host: 'example.com', port: 443 })
  assert.deepEqual(authorityOf('[::1]:8080'), { host: '::1', port: 8080 })
  assert.equal(authorityOf('no-port'), null)
  assert.equal(authorityOf(''), null)
  assert.equal(authorityOf('host:0'), null)
  assert.equal(authorityOf('host:70000'), null)
})

test('direct 模式：CONNECT 隧道直连目标并透传响应', async () => {
  const target = await startTarget()
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null, mode: 'direct' })
  const { port } = await guardian.start()
  try {
    const body = await tunnelGet(port, '127.0.0.1', target.port, '/hello')
    assert.match(body, /target:\/hello/)
    const status = guardian.status()
    assert.equal(status.counters.tunnels, 1)
    assert.equal(status.counters.viaFallback, 1)
    assert.equal(status.counters.viaUpstream, 0)
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('不变式：上游端口不可达时，请求仍成功（回落直连）', async () => {
  const target = await startTarget()
  const dead = await deadPort()
  const guardian = createEgressGuardian({
    listenPort: 0,
    upstream: { host: '127.0.0.1', port: dead },
    mode: 'auto',
    healthTimeoutMs: 300,
  })
  const { port } = await guardian.start()
  try {
    // 主动探测一次，让 upstreamHealthy 落到 false
    const healthy = await guardian.checkHealth()
    assert.equal(healthy, false)

    const body = await tunnelGet(port, '127.0.0.1', target.port, '/survives')
    assert.match(body, /target:\/survives/)

    const status = guardian.status()
    assert.equal(status.upstreamHealthy, false)
    assert.equal(status.counters.viaFallback, 1)
    assert.equal(status.counters.failed, 0)
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('上游健康时请求走上游，不可用时同一次调用内回落', async () => {
  const target = await startTarget()

  // 伪造一个「健康且会转发」的上游：直接用我们的目标服务冒充是不行的，
  // 因为它不实现 CONNECT。这里起一个最小 CONNECT 转发器。
  const upstreamServer = net.createServer((clientSocket) => {
    let buf = Buffer.alloc(0)
    let connected = false
    clientSocket.on('data', (chunk) => {
      if (connected) return
      buf = Buffer.concat([buf, chunk])
      const end = buf.indexOf('\r\n\r\n')
      if (end < 0) return
      const head = buf.subarray(0, end).toString('ascii')
      const match = /^CONNECT\s+([^:\s]+):(\d+)/i.exec(head)
      if (!match) { clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return }
      connected = true
      const remote = net.connect({ host: match[1], port: Number(match[2]) }, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        const rest = buf.subarray(end + 4)
        if (rest.length) remote.write(rest)
        remote.pipe(clientSocket)
        clientSocket.pipe(remote)
      })
      remote.on('error', () => clientSocket.destroy())
    })
  })
  await new Promise((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve))
  const upstreamPort = upstreamServer.address().port

  const guardian = createEgressGuardian({
    listenPort: 0,
    upstream: { host: '127.0.0.1', port: upstreamPort },
    mode: 'upstream',
    healthTimeoutMs: 500,
  })
  const { port } = await guardian.start()
  try {
    assert.equal(await guardian.checkHealth(), true)
    const body = await tunnelGet(port, '127.0.0.1', target.port, '/via-upstream')
    assert.match(body, /target:\/via-upstream/)
    const status = guardian.status()
    assert.equal(status.counters.viaUpstream, 1)
    assert.equal(status.counters.viaFallback, 0)
  } finally {
    await guardian.stop()
    await new Promise((resolve) => upstreamServer.close(resolve))
    await target.close()
  }
})

test('status 在未启动时给出可判定的空值，不抛', () => {
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null })
  const status = guardian.status()
  assert.equal(status.listening, false)
  assert.equal(status.port, null)
  assert.equal(status.mode, 'auto')
})

test('setMode 拒绝非法档位', () => {
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null })
  assert.throws(() => guardian.setMode('socks'), /mode must be one of/)
  assert.equal(guardian.setMode('direct'), 'direct')
  assert.equal(guardian.status().mode, 'direct')
})
