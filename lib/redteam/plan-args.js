/**
 * 规划入口共用的参数校验助手。
 *
 * 三个规划套件（plan-suite / attack-plan-suite / agent-plan-suite）都收
 * JSON 字符串或原生值，统一在这里把「缺参」「类型不对」变成稳定的错误文案，
 * 避免每个 op 各写一套校验。
 */

export function requireArg(args, key) {
  const value = args[key]
  if (value === undefined || value === null || value === '') throw new Error(key + ' 必填')
  return value
}

export function asObject(value, key) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      throw new Error(key + ' 必须是 JSON 对象')
    }
  }
  throw new Error(key + ' 必须是 JSON 对象')
}

export function asArray(value, key) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed
    } catch {
      throw new Error(key + ' 必须是 JSON 数组')
    }
  }
  throw new Error(key + ' 必须是 JSON 数组')
}

/**
 * 兼容两种写法：op 直接收扁平参数，或把模块原生参数塞进 `args` 对象。
 * 返回合并后的参数对象（`args` 优先，且不会把 `args` 自身传给下游）。
 */
export function withArgs(input) {
  if (input.args === undefined || input.args === null || input.args === '') return input
  const nested = asObject(input.args, 'args')
  return { ...input, ...nested, args: undefined }
}
