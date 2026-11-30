/**
 * 上游 dsh-purge-safe 的 Agent Teams 默认开启入口（`lib/redteam/team-mode.js`）。
 *
 * 本仓实现在 `native-team-mode.js`（同一套「只写根会话、只写一次、只对红队会话写」边界）。
 * 这个文件做名称对齐，保证上游 `installTeamMode()` / `ensureRedteamTeamMode()` 可调用。
 */
import { ensureNativeRedteamTeam, installNativeRedteamTeams } from './native-team-mode.js'

/** 上游名：给一个会话补写 team/mode。 */
export const ensureRedteamTeamMode = ensureNativeRedteamTeam

/** 上游名：在 host 半侧安装团队模式自举。 */
export const installTeamMode = installNativeRedteamTeams

/**
 * 上游用一个进程内 `checked` WeakSet 去重；本仓的 `succeeded` 由调用方传入、
 * 每次安装各一份，没有进程级状态需要清。保留导出以兼容上游调用方。
 */
export function forgetTeamModeCheck() {
  return true
}
