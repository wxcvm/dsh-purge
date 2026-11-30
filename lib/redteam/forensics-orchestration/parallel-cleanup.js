/**
 * 并行清除规划（Phase 5.3 / M5.3.1）
 *
 * 把多端点清除任务按并发上限切成波次。纯规划：
 * 不执行命令、不连接端点。
 */

/**
 * @param {{targets?: object[], capabilities?: string[], maxParallel?: number}} [input]
 */
export function planParallelCleanup(input = {}) {
  const targets = Array.isArray(input.targets) ? input.targets : []
  if (!targets.length) throw new Error('targets required')
  const capabilities = Array.isArray(input.capabilities) ? input.capabilities.map(String) : []
  if (!capabilities.length) throw new Error('capabilities required')
  const maxParallel = Number.isFinite(input.maxParallel) ? Math.max(1, Math.min(16, Math.trunc(input.maxParallel))) : 3

  const normalized = targets.map((target, index) => {
    if (!target || typeof target !== 'object') throw new Error('target[' + index + '] must be an object')
    const id = String(target.id || '')
    if (!id) throw new Error('target[' + index + '].id required')
    return { id, platform: target.platform ? String(target.platform) : '[PLATFORM]' }
  })
  const duplicate = normalized.find((target, index) => normalized.findIndex((item) => item.id === target.id) !== index)
  if (duplicate) throw new Error('duplicate target id: ' + duplicate.id)

  const waves = []
  for (let index = 0; index < normalized.length; index += maxParallel) {
    const slice = normalized.slice(index, index + maxParallel)
    waves.push({
      index: waves.length + 1,
      tasks: slice.map((target, offset) => ({
        order: index + offset + 1,
        targetId: target.id,
        platform: target.platform,
        capabilities: [...capabilities],
      })),
    })
  }

  return {
    schemaVersion: 1,
    maxParallel,
    waves,
    summary: { targets: normalized.length, capabilities: capabilities.length, waves: waves.length },
    note: '只读规划：未执行任何清除；同一目标内的能力顺序由编排器决定',
  }
}
