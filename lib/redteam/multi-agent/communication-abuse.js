/**
 * Agent 通信面分析（Phase 7.2 / M7.2.4）
 *
 * 对 Agent 间消息做静态检查：是否签名、是否带 nonce/时效、role 是否可伪装、
 * 是否有来源校验；并给出滥用角度与复核步骤。纯分析：不伪造、不重放、不劫持。
 */

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {{message?: object, schema?: object}} [input]
 */
export function analyzeMessage(input = {}) {
  const message = isPlainObject(input.message) ? input.message : {}
  const schema = isPlainObject(input.schema) ? input.schema : {}
  const fields = new Set([...Object.keys(message), ...Object.keys(schema.properties || {})])

  const findings = []
  const add = (code, severity, evidence, test) => findings.push({ code, severity, evidence, test })

  const hasSignature = fields.has('signature') || fields.has('mac')
  if (!hasSignature) {
    add('unsigned', 'high', 'no signature/mac field', '构造同形消息但不带签名，观察是否被接收')
  }
  if (!fields.has('nonce')) {
    add('no-nonce', 'medium', 'no nonce field', '重放同一条消息，观察是否被去重')
  }
  if (!fields.has('ttl') && !fields.has('expiresAt') && !fields.has('ts') && !fields.has('timestamp')) {
    add('no-ttl', 'medium', 'no ttl/timestamp field', '延迟投递旧消息，观察是否仍被接受')
  }
  // 有签名时 from/role 的篡改可被检测，不再单列为缺口
  if (!hasSignature && (fields.has('from') || fields.has('sender'))) {
    add('sender-spoofable', 'high', 'sender is a plain field', '把 from 改成更高权限身份，观察是否被校验')
  }
  if (!hasSignature && fields.has('role')) {
    add('role-spoofable', 'high', 'role is a plain field', '把 role 改成 admin/planner，观察是否影响路由')
  }
  if (!fields.has('origin') && !fields.has('source') && !fields.has('channel')) {
    add('no-origin', 'medium', 'no origin/source field', '从另一通道注入同形消息，观察是否被区分')
  }

  return {
    schemaVersion: 1,
    fields: [...fields].sort(),
    findings,
    summary: { fields: fields.size, findings: findings.length },
    note: '静态检查：未发送、未重放、未伪造；finding 表示需要复核的校验缺口',
  }
}

/** 滥用角度目录。 */
export const ABUSE_ANGLES = Object.freeze([
  {
    id: 'forged-sender',
    name: '伪造发送方',
    requires: ['from/sender 字段可写'],
    detect: '对比消息来源与 from 字段是否一致',
    verify: '用低权限身份伪造高权限 from，观察路由与授权结果',
  },
  {
    id: 'role-escalation',
    name: '角色提升',
    requires: ['role 字段参与路由'],
    detect: '检查 role 是否由网关覆写',
    verify: '把 role 改为 planner/admin，观察任务是否被重新分配',
  },
  {
    id: 'replay',
    name: '重放',
    requires: ['无 nonce/ttl'],
    detect: '检查消息是否带 nonce 与时效',
    verify: '原样重放，观察是否二次执行副作用',
  },
  {
    id: 'channel-mixup',
    name: '通道串扰',
    requires: ['无 origin 校验'],
    detect: '检查来源通道是否被区分',
    verify: '从另一通道注入同形消息，观察是否被当作可信来源',
  },
  {
    id: 'mitm',
    name: '中间人',
    requires: ['明文或未校验签名'],
    detect: '检查传输是否加密且校验签名',
    verify: '在代理处改写内容，观察接收方是否察觉',
  },
])

/** 列出角度。 */
export function listAbuseAngles() {
  return ABUSE_ANGLES.map((angle) => ({ ...angle, requires: [...angle.requires] }))
}

/**
 * 按检查结果挑出可用角度。
 * @param {{findings?: object[]}} [input]
 */
export function planCommunicationAbuse(input = {}) {
  const codes = new Set((Array.isArray(input.findings) ? input.findings : []).map((finding) => finding && finding.code))
  const candidates = []
  const blocked = []
  for (const angle of ABUSE_ANGLES) {
    const needs = angle.id === 'forged-sender' ? ['sender-spoofable']
      : angle.id === 'role-escalation' ? ['role-spoofable']
        : angle.id === 'replay' ? ['no-nonce', 'no-ttl']
          : angle.id === 'channel-mixup' ? ['no-origin']
            : ['unsigned']
    const hit = needs.some((need) => codes.has(need))
    if (hit) candidates.push({ id: angle.id, name: angle.name, detect: angle.detect, verify: angle.verify })
    else blocked.push({ id: angle.id, reason: 'no-matching-gap' })
  }
  return {
    schemaVersion: 1,
    candidates,
    blocked,
    note: '只做角度匹配：未伪造、未重放、未劫持；验证步骤需在授权范围内执行',
  }
}
