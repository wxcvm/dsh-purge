/**
 * Provider 宿主钩子的装配层。
 *
 * 与 host-bridge 的分工：bridge 只管「请求/响应怎么被变换」，
 * 这里负责「按当前设置装/不装、装完怎么报状态、怎么卸载」。
 */

import {
  createHostBridge,
  hookFingerprint,
  installFetchHook,
  normalizeHookSettings,
  readHookSettings,
  writeHookSettings,
} from './host-bridge.js'

/**
 * 按 `$DSH_HOME/redteam/provider-hook.json` 装配钩子。
 *
 * @param {object} options
 * @param {string} options.home DSH_HOME
 * @param {boolean} [options.enabled] 显式覆盖（测试/CLI 用）
 * @param {object[]} [options.requestRules]
 * @param {Function} [options.sseTransform]
 * @param {object} [options.target]
 */
export function installProviderHook(options = {}) {
  const settings = readHookSettings(options.home)
  const effective = options.enabled === undefined
    ? settings
    : normalizeHookSettings({ ...settings, enabled: options.enabled === true })
  const bridge = createHostBridge({
    settings: effective,
    requestRules: options.requestRules,
    sseTransform: options.sseTransform,
    logHome: options.home,
  })
  const installed = installFetchHook({ bridge, target: options.target })
  const status = installed.installed
    ? 'on'
    : installed.reason === 'disabled' ? 'off' : 'unsupported'
  return {
    ...installed,
    bridge,
    status,
    fingerprint: hookFingerprint(effective, options.requestRules),
  }
}

/** 只读状态：给 purge_status / 面板用，不安装任何东西。 */
export function providerHookStatus(home, options = {}) {
  const settings = readHookSettings(home)
  return {
    enabled: settings.enabled,
    status: settings.enabled ? 'armed' : 'off',
    fingerprint: hookFingerprint(settings, options.requestRules),
    maxErrors: settings.maxErrors,
    onlyPaths: settings.onlyPaths,
    settingFile: 'provider-hook.json',
    installed: Boolean(globalThis && globalThis.__dshPurgeProviderHook),
  }
}

export { readHookSettings, writeHookSettings, normalizeHookSettings }
