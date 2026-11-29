import { EventEmitter } from 'node:events'
import { ShellExecutor } from '../shell-executor.js'

export const FORENSICS_CAPABILITY_MAPS = {
  'file-secure-delete': ['file-secure-delete', 'file-secure-delete'],
  'file-metadata-spoof': ['file-metadata-spoof', 'file-metadata-spoof'],
  'eventlog-purge-windows': ['eventlog-application', null],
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
    this.config = { dryRun: config.dryRun !== false, ...config }
    this.capabilityMap = capabilityMap
    this.family = family
    this.executor = config.shellExecutor || new ShellExecutor({
      platform: family === 'windows' ? 'win32' : family,
      dryRun: this.config.dryRun,
      shell: family === 'windows' ? 'cmd.exe' : '/bin/bash',
    })
    this.executor.config.dryRun = this.config.dryRun
    this.state = { executed: [], failed: [] }
  }

  getCapabilities() { return Object.keys(this.capabilityMap) }
  getCapabilityDetails(capId) { return this.capabilityMap[capId] || null }

  async executeCapability(capId, context = {}) {
    const cap = this.getCapabilityDetails(capId)
    if (!cap) throw new Error(`Unknown capability: ${capId}`)
    this.emit('execute-start', { capId, capability: cap })
    const command = typeof cap.command === 'function'
      ? cap.command(context)
      : cap.command || `Write-Output 'Discovery only: ${cap.name}'`
    if (!cap.command) return { capId, status: 'unsupported', error: `${cap.name} 尚无平台实现` }
    if (this.family === 'windows') this.executor.config.shell = /powershell\.exe|Get-ChildItem|Write-Output/.test(command) ? 'powershell.exe' : 'cmd.exe'
    if (this.config.dryRun) {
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
      agent: `${this.family}-forensics-evasion`, dryRun: this.config.dryRun,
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
