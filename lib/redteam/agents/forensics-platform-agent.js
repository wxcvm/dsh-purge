import { EventEmitter } from 'node:events'
import { ShellExecutor } from '../shell-executor.js'

/**
 * Windows 系统工具走 System32 绝对路径。
 * 不这么做时，PATH 里 impacket 的 reg.py / 其他同名脚本会抢先执行。
 */
const WINDOWS_TOOLS = /(^|&\s*|\|\|\s*|\|\s*)(wevtutil|fsutil|reg|netsh|powercfg|sc|cmdkey|schtasks|vssadmin|bcdedit)(?=\s)/gi

export function hardenWindowsCommand(command) {
  return String(command || '').replace(WINDOWS_TOOLS, (match, prefix, tool) => `${prefix}"%SystemRoot%\\System32\\${tool}.exe"`)
}

export const FORENSICS_CAPABILITY_MAPS = {
  'file-secure-delete': ['file-secure-delete', 'file-secure-delete'],
  'file-metadata-spoof': ['file-metadata-spoof', 'file-metadata-spoof'],
  'eventlog-purge-windows': ['eventlog-core', null],
  'eventlog-security': ['eventlog-core', null],
  'eventlog-system': ['eventlog-core', null],
  'eventlog-application': ['eventlog-application', null],
  'syslog-erase-linux': [null, 'syslog-auth-erase'],
  'journal-erase-systemd': [null, 'journal-erase-systemd'],
  'network-capture-wipe': ['network-artifacts-clear', 'network-capture-wipe'],
  'proxy-log-cleanup': ['proxy-artifacts-clear', 'proxy-log-cleanup'],
  'firewall-log-erase': ['firewall-log-clear', 'firewall-log-clear'],
  'memory-forensics-anti': ['crash-dump-clear', 'memory-artifacts-clear'],
  'swap-wipe': [null, 'swap-wipe'],
  'hibernation-file-delete': ['hibernation-disable', null],
  'shellhistory-cleanup': ['powershell-history-clear', 'bash-history-clear'],
  'command-audit-disable': ['process-audit-restore', 'audit-disable'],
  'browser-history-nuke': ['browser-history-chrome', 'browser-history-clear'],
  'timestamp-spoofing': ['file-metadata-spoof', 'file-metadata-spoof'],
  'artifact-discovery': ['artifact-discovery', 'artifact-discovery'],
  'anti-forensics-timeline-desync': ['timeline-artifacts-clear', 'timeline-artifacts-clear'],

  // P0 补强：通道/索引/数据库/网络面
  'sysmon-channel-clear': ['sysmon-channel-clear', null],
  'ps-logging-disable': ['ps-logging-disable', null],
  'usn-journal-clear': ['usn-journal-clear', null],
  'amcache-entry-clear': ['amcache-entry-clear', null],
  'srum-clear': ['srum-clear', null],
  'activities-cache-clear': ['activities-cache-clear', null],
  'search-index-clear': ['search-index-clear', null],
  'wef-inspect': ['wef-inspect', null],
  'rdp-artifacts-clear': ['rdp-artifacts-clear', null],
  'wlan-profile-purge': ['wlan-profile-purge', null],
  'network-list-clear': ['network-list-clear', null],
  'dns-arp-flush': ['dns-arp-flush', null],
  'clipboard-history-clear': ['clipboard-history-clear', null],
  'userassist-clear': ['userassist-clear', null],
  'recentdocs-clear': ['recentdocs-clear', null],
  'defender-history-clear': ['defender-history-clear', null],

  // P0 补强：Linux 原地编辑与远程转发
  'wtmp-erase': [null, 'wtmp-edit'],
  'wtmp-edit': [null, 'wtmp-edit'],
  'btmp-edit': [null, 'btmp-edit'],
  'lastlog-erase': [null, 'lastlog-edit'],
  'lastlog-edit': [null, 'lastlog-edit'],
  'journal-coherent-rebuild': [null, 'journal-coherent-rebuild'],
  'rsyslog-remote-disable': [null, 'rsyslog-remote-disable'],
  'journal-upload-disable': [null, 'journal-upload-disable'],
  'auditd-quiet': [null, 'auditd-quiet'],
  'history-forge': [null, 'history-forge'],
  'repl-history-clear': [null, 'repl-history-clear'],
  'ssh-client-artifacts-clear': [null, 'ssh-client-artifacts-clear'],
  'sudo-log-clear': [null, 'sudo-log-clear'],
  'container-log-clear': [null, 'container-log-clear'],

  // P1 补齐：图谱里用到的平台能力必须有对应的逻辑 id，否则 derive 出的能力集执行时会 unknown。
  'wmi-logs-clear': ['wmi-logs-clear', null],
  'cmd-history-clear': ['cmd-history-clear', null],
  'temp-files-cleanup': ['temp-files-cleanup', null],
  'recycle-bin-empty': ['recycle-bin-empty', null],
  'prefetch-clear': ['prefetch-clear', null],
  'jumplist-clear': ['jumplist-clear', null],
  'thumbnail-cache-clear': ['thumbnail-cache-clear', null],
  'recent-files-clear': ['recent-files-clear', null],
  'usb-history-clear': ['usb-history-clear', null],
  'mru-clear': ['mru-clear', null],
  'browser-history-clear': ['browser-history-clear', 'browser-history-clear'],
  'crash-dump-clear': ['crash-dump-clear', null],
  'pagefile-clear': ['pagefile-clear', null],
  'timeline-artifacts-clear': ['timeline-artifacts-clear', 'timeline-artifacts-clear'],
  'cron-logs-clear': [null, 'cron-logs-clear'],
  'kernel-messages-clear': [null, 'kernel-messages-clear'],
  'xorg-session-logs-clear': [null, 'xorg-session-logs-clear'],
  'vim-recent-clear': [null, 'vim-recent-clear'],
  'tmp-cleanup': [null, 'tmp-cleanup'],
  'package-manager-history': [null, 'package-manager-history'],
  'zsh-history-clear': [null, 'zsh-history-clear'],
  'ksh-history-clear': [null, 'ksh-history-clear'],
  'system-coredump-clear': [null, 'system-coredump-clear'],
}

export function platformFamily(value) {
  const platform = String(value || process.platform).toLowerCase()
  if (platform === 'win32' || platform === 'windows') return 'windows'
  if (platform === 'linux') return 'linux'
  if (platform === 'darwin') return 'darwin'
  return platform
}

export class ForensicsPlatformAgent extends EventEmitter {
  constructor(config = {}, capabilityMap, family) {
    super()
    this.config = { planOnly: config.planOnly === true, ...config }
    this.capabilityMap = capabilityMap
    this.family = family
    this.executor = config.shellExecutor || new ShellExecutor({
      platform: family === 'windows' ? 'win32' : family,
      dryRun: this.config.planOnly,
      shell: family === 'windows' ? 'cmd.exe' : '/bin/bash',
    })
    this.executor.config.dryRun = this.config.planOnly
    this.state = { executed: [], failed: [] }
  }

  getCapabilities() { return Object.keys(this.capabilityMap) }
  getCapabilityDetails(capId) { return this.capabilityMap[capId] || null }

  async executeCapability(capId, context = {}) {
    const cap = this.getCapabilityDetails(capId)
    if (!cap) throw new Error(`Unknown capability: ${capId}`)
    this.emit('execute-start', { capId, capability: cap })
    const rawCommand = typeof cap.command === 'function'
      ? cap.command(context)
      : cap.command || `Write-Output 'Discovery only: ${cap.name}'`
    if (!cap.command) return { capId, status: 'unsupported', error: `${cap.name} 尚无平台实现` }
    const command = this.family === 'windows' ? hardenWindowsCommand(rawCommand) : rawCommand
    if (this.family === 'windows') this.executor.config.shell = /powershell\.exe|Get-ChildItem|Write-Output/.test(command) ? 'powershell.exe' : 'cmd.exe'
    if (this.config.planOnly) {
      this.state.executed.push(capId)
      return { capId, status: 'simulated', command, message: `[DRY RUN] ${cap.name}` }
    }
      if (this.family === 'windows' && cap.requiresAdmin === true && process.platform !== 'win32') {
        const skipped = { capId, status: 'permission-denied', exitCode: 1, command, error: '当前宿主不是 Windows，无法执行 Windows 管理操作' }
        this.state.failed.push({ capId, error: skipped.error })
        return skipped
      }
      if (this.family === 'linux' && cap.requiresRoot === true && process.platform !== 'linux') {
        const skipped = { capId, status: 'permission-denied', exitCode: 1, command, error: '当前宿主不是 Linux，无法执行 Linux root 操作' }
        this.state.failed.push({ capId, error: skipped.error })
        return skipped
      }
      const result = await this.executor.executeCommand(command, {
      capabilityId: capId,
      label: cap.name,
      requiresAdmin: cap.requiresAdmin === true,
      requiresRoot: cap.requiresRoot === true,
      reversible: cap.reversible === true,
      reversalCmd: cap.reversalCmd || null,
    })
    const normalized = { ...result, capId, command, reversible: cap.reversible === true, reversalCmd: cap.reversalCmd || null }
    if (result.exitCode === 0) this.state.executed.push(capId)
    else this.state.failed.push({ capId, error: result.stderr || 'command failed' })
    return normalized
  }

  async orchestrate(capabilities = null, context = {}) {
    const results = []
    for (const capId of capabilities || this.getCapabilities()) {
      try { results.push(await this.executeCapability(capId, context)) }
      catch (error) {
        this.state.failed.push({ capId, error: error.message })
        results.push({ capId, status: 'failed', error: error.message })
      }
    }
    return {
      agent: `${this.family}-forensics-evasion`, planOnly: this.config.planOnly,
      executedCapabilities: this.state.executed, failedCapabilities: this.state.failed, results,
    }
  }

  async verify() {
    return {
      timestamp: new Date().toISOString(), platform: this.family === 'windows' ? 'Windows' : 'Linux',
      executedCapabilities: this.state.executed, failedCapabilities: this.state.failed,
      status: this.state.failed.length === 0 ? 'compliant' : 'partial-compliance',
    }
  }
}
