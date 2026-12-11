/**
 * 痕量推导
 *
 * 反取证的本质不是"删清单"，而是"给定做过什么，反推会留下哪些痕迹"。
 * 本模块吃已执行的命令/工具记录，吐受影响的取证面（artifact id），
 * 再由 phase-plan 排阶段、coherence 补一致性。
 *
 * 纯函数：不执行命令、不读系统；evidence 只留命令类别，不留原文。
 */

import { ARTIFACTS, normalizePlatform } from './artifact-graph.js'
import { classifyCommand } from './emit.js'

/**
 * 规则：一条命令模式 → 一组 artifact id（支持前缀通配）。
 * platform 缺省表示两平台通用（只对存在的 id 生效）。
 */
export const TRACE_RULES = Object.freeze([
  // ── Windows ──
  {
    id: 'win-eventlog-clear',
    platform: 'windows',
    match: /wevtutil\s+(?:cl|clear)/i,
    artifacts: ['win-eventlog-*', 'win-usn-journal', 'win-mft'],
    reason: '清通道会改动 .evtx、USN 与 $MFT 时间线',
  },
  {
    id: 'win-powershell',
    platform: 'windows',
    match: /powershell|pwsh|\.ps1/i,
    artifacts: ['win-psreadline', 'win-eventlog-powershell', 'win-pwsh-transcript-file', 'win-amcache', 'win-prefetch', 'win-recentfilecache'],
    reason: 'PowerShell 执行同时落历史、4104、Amcache、Prefetch',
  },
  {
    id: 'win-cmd-inline',
    platform: 'windows',
    match: /cmd(?:\.exe)?\s+\/c/i,
    artifacts: ['win-cmd-history', 'win-prefetch', 'win-amcache'],
    reason: 'cmd /c 每跑一次留 Prefetch 与 Amcache',
  },
  {
    id: 'win-service-install',
    platform: 'windows',
    match: /\bsc\s+(?:create|config)\b|New-Service|psexec|RemCom/i,
    artifacts: ['win-services', 'win-eventlog-system', 'win-eventlog-security', 'win-prefetch', 'win-amcache'],
    reason: '装服务会写 7045/4697（Security/System）并留 Prefetch',
  },
  {
    id: 'win-scheduled-task',
    platform: 'windows',
    match: /schtasks|Register-ScheduledTask/i,
    artifacts: ['win-scheduled-tasks', 'win-eventlog-task', 'win-eventlog-security'],
    reason: '计划任务会写 4698 并留任务文件',
  },
  {
    id: 'win-registry-write',
    platform: 'windows',
    match: /\breg\s+(?:add|delete)\b|Set-ItemProperty/i,
    artifacts: ['win-run-keys', 'win-userassist', 'win-muicache', 'win-comdlg-mru'],
    reason: '注册表写入会改多个 MRU/自启键',
  },
  {
    id: 'win-net-command',
    platform: 'windows',
    match: /\bnet\s+(?:use|view|group|user)\b|New-SmbMapping/i,
    artifacts: ['win-smb-mounts', 'win-network-list', 'win-eventlog-security', 'win-netbios-cache'],
    reason: 'SMB 连接会写 5140/5145 与网络位置',
  },
  {
    id: 'win-rdp',
    platform: 'windows',
    match: /mstsc|Enter-PSSession|winrm/i,
    artifacts: ['win-rdp-servers', 'win-rdp-cache', 'win-rdp-default', 'win-eventlog-rdp', 'win-userassist'],
    reason: 'RDP/WinRM 会写连接历史、位图缓存与 4624 Type 10/3',
  },
  {
    id: 'win-file-delete',
    platform: 'windows',
    match: /\bdel\s|\brd\s+\/s|Remove-Item|cipher\s+\/w/i,
    artifacts: ['win-usn-journal', 'win-mft', 'win-recycle-bin', 'win-prefetch'],
    reason: '删除在 USN/$MFT 与回收站留痕',
  },
  {
    id: 'win-browser',
    platform: 'windows',
    match: /chrome|msedge|firefox/i,
    artifacts: ['win-chrome-history', 'win-edge-history', 'win-firefox-history', 'win-browser-cache'],
    reason: '浏览器启动即刷新 History/Cache',
  },
  {
    id: 'win-wmi',
    platform: 'windows',
    match: /wmic|Get-WmiObject|Get-CimInstance|Invoke-CimMethod/i,
    artifacts: ['win-wmi-repository', 'win-eventlog-wmi'],
    reason: 'WMI 查询/执行写 WMI-Activity 与 Repository',
  },
  {
    id: 'win-defender',
    platform: 'windows',
    match: /MpCmdRun|Add-MpPreference|Set-MpPreference/i,
    artifacts: ['win-defender-history', 'win-eventlog-defender'],
    reason: 'Defender 操作会写扫描历史与 1116/1117',
  },
  {
    id: 'win-usb',
    platform: 'windows',
    match: /diskpart|mountvol|Get-Disk/i,
    artifacts: ['win-usbstor', 'win-mounted-devices'],
    reason: '挂载/枚举磁盘会刷新 USBSTOR 与 MountedDevices',
  },
  {
    id: 'win-enumerate',
    platform: 'windows',
    match: /Get-ChildItem|dir\s|findstr/i,
    artifacts: ['win-search-index', 'win-recentdocs', 'win-userassist'],
    reason: '文件枚举会被搜索索引与 RecentDocs 记录',
  },

  // ── Linux ──
  {
    id: 'lnx-ssh',
    match: /(?:^|\s)ssh\s|scp\s|sftp\s|sshpass/i,
    artifacts: ['lnx-auth-log', 'lnx-secure', 'lnx-wtmp', 'lnx-lastlog', 'lnx-bash-history', 'lnx-known-hosts'],
    reason: 'SSH 登录写 auth.log、wtmp、lastlog，并留 known_hosts',
  },
  {
    id: 'lnx-shell',
    match: /(?:^|\s)(?:bash|sh|zsh|dash)\s+-[ci]|(?:^|\s)bash\s+-s/i,
    artifacts: ['lnx-bash-history', 'lnx-zsh-history', 'lnx-audit-log'],
    reason: '交互/脚本执行落 shell history，auditd 开则记 execve',
  },
  {
    id: 'lnx-privesc',
    match: /\bsudo\b|\bsu\s|pkexec|setcap|chmod\s+\+s/i,
    artifacts: ['lnx-sudo-log', 'lnx-auth-log', 'lnx-secure', 'lnx-audit-log', 'lnx-wtmp'],
    reason: '提权动作同时写 sudo.log、auth.log 与 audit',
  },
  {
    id: 'lnx-service',
    match: /systemctl|service\s+\w+\s+(?:start|stop|restart)/i,
    artifacts: ['lnx-journal', 'lnx-syslog', 'lnx-systemd-units'],
    reason: '服务变更写 journal 与 syslog',
  },
  {
    id: 'lnx-package',
    match: /\bapt(?:-get)?\s|\byum\s|\bdnf\s|\bpip\s+install|\bnpm\s+(?:i|install)/i,
    artifacts: ['lnx-apt-history', 'lnx-dpkg-log', 'lnx-pip-cache', 'lnx-npm-cache'],
    reason: '装包记录在 apt/dpkg 与 pip/npm 缓存',
  },
  {
    id: 'lnx-container',
    match: /\bdocker\s|\bkubectl\s|\bcrictl\s/i,
    artifacts: ['lnx-docker-logs', 'lnx-k8s-audit', 'lnx-journal'],
    reason: '容器操作写 runtime 日志与 k8s audit',
  },
  {
    id: 'lnx-web',
    match: /\bcurl\s|\bwget\s|\bhttpx\s|\bnuclei\s|\bffuf\s|\bfscan\s|\bgobuster\s|\bnmap\s/i,
    artifacts: ['lnx-wget-hsts', 'lnx-cache-tools', 'lnx-nginx-access', 'lnx-apache-access', 'lnx-bash-history'],
    reason: '扫描/下载落工具缓存、目标 access.log 与本地 history',
  },
  {
    id: 'lnx-audit-change',
    match: /auditctl|auditd|augenrules/i,
    artifacts: ['lnx-audit-log', 'lnx-audit-rules', 'lnx-journal'],
    reason: '审计规则变更本身会被 audit 记录',
  },
  {
    id: 'lnx-cron',
    match: /crontab|cron\b|systemctl\s+enable/i,
    artifacts: ['lnx-crontabs', 'lnx-cron-log', 'lnx-systemd-units'],
    reason: '定时任务变更写 cron 日志与 unit 文件',
  },
  {
    id: 'lnx-file-transfer',
    match: /\bscp\b|\brsync\b|\bcurl\s+-[oO]\b|\bwget\s+-O\b/i,
    artifacts: ['lnx-tmp', 'lnx-bash-history', 'lnx-audit-log'],
    reason: '落地文件在 /tmp、/var/tmp 与 audit 留痕',
  },
  {
    id: 'lnx-wipe',
    match: /\bshred\b|\bwipe\b|\bdd\s+if=/i,
    artifacts: ['lnx-ext4-journal', 'lnx-tmp'],
    reason: '覆写不保证物理擦除，ext4 journal 仍留旧块',
  },
  {
    id: 'lnx-log-touch',
    match: /journalctl|\brsyslog\b|\bdmesg\b/i,
    artifacts: ['lnx-journal', 'lnx-syslog', 'lnx-dmesg'],
    reason: '日志操作会刷新 journal 与 syslog 游标',
  },
  {
    id: 'lnx-python-node',
    match: /\bpython[23]?\b|\bnode\b|\birb\b/i,
    artifacts: ['lnx-python-history', 'lnx-node-repl', 'lnx-bash-history'],
    reason: 'REPL 历史落 ~/.python_history / ~/.node_repl_history',
  },
  {
    id: 'lnx-editor',
    match: /\bvim?\b|\bnano\b|\bless\b|\bcat\s/i,
    artifacts: ['lnx-viminfo', 'lnx-lesshst', 'lnx-recently-used'],
    reason: '编辑器/分页器留 viminfo 与 lesshst',
  },
])

function expandWildcard(pattern, platform) {
  if (!pattern.endsWith('*')) return [pattern]
  const prefix = pattern.slice(0, -1)
  return ARTIFACTS
    .filter((artifact) => (!platform || artifact.platform === platform) && artifact.id.startsWith(prefix))
    .map((artifact) => artifact.id)
}

function describeArtifacts(ids, platform) {
  const wanted = new Set(ids)
  return ARTIFACTS
    .filter((artifact) => wanted.has(artifact.id) && (!platform || artifact.platform === platform))
    .map((artifact) => ({
      id: artifact.id,
      phase: artifact.phase,
      capability: artifact.capability,
      risk: artifact.risk,
      kind: artifact.kind,
    }))
}

/**
 * 从已执行记录推导痕迹。
 *
 * @param {{platform?: string, executed?: Array<{command?: string, tool?: string, args?: object}>}} input
 * @returns {{schemaVersion: number, platform: string, traces: object[], artifacts: object[], byPhase: object, capabilities: string[], unknown: object[], note: string}}
 */
export function deriveTraces(input = {}) {
  const family = normalizePlatform(input.platform) || (process.platform === 'win32' ? 'windows' : 'linux')
  const executed = Array.isArray(input.executed) ? input.executed : []

  const traces = []
  const matchedIds = new Set()
  const unknown = []

  for (const item of executed) {
    const raw = item && (item.command || item.tool) ? String(item.command || item.tool) : ''
    if (!raw.trim()) continue
    const classified = classifyCommand(raw)
    let hitAny = false
    for (const rule of TRACE_RULES) {
      if (rule.platform && rule.platform !== family) continue
      if (!rule.match.test(raw)) continue
      hitAny = true
      const ids = rule.artifacts.flatMap((pattern) => expandWildcard(pattern, family))
      const fresh = ids.filter((id) => !matchedIds.has(id))
      for (const id of ids) matchedIds.add(id)
      traces.push({
        ruleId: rule.id,
        commandClass: classified.commandClass,
        commandDigest: classified.commandDigest,
        reason: rule.reason,
        artifacts: ids,
        newArtifacts: fresh,
      })
    }
    if (!hitAny) {
      // 没有规则命中：至少记 shell 历史，避免"以为清干净了"。
      const fallback = family === 'windows' ? ['win-psreadline'] : ['lnx-bash-history']
      const ids = fallback.filter((id) => ARTIFACTS.some((artifact) => artifact.id === id))
      for (const id of ids) matchedIds.add(id)
      unknown.push({ commandClass: classified.commandClass, commandDigest: classified.commandDigest, artifacts: ids })
    }
  }

  const artifacts = describeArtifacts([...matchedIds], family)
  const byPhase = {}
  for (const artifact of artifacts) byPhase[artifact.phase] = (byPhase[artifact.phase] || 0) + 1
  const capabilities = [...new Set(artifacts.map((artifact) => artifact.capability))]

  return {
    schemaVersion: 1,
    platform: family,
    traces,
    artifacts,
    byPhase,
    capabilities,
    unknown,
    note: '只按命令类别匹配，不解析目标与参数；unknown 里的记录仍会落到 shell 历史。',
  }
}

/**
 * 把推导结果翻成"要执行的能力集合"，按阶段排序。
 * @param {{platform?: string, executed?: object[], includeDiscovery?: boolean}} input
 */
export function deriveCapabilities(input = {}) {
  const derived = deriveTraces(input)
  const ordered = [...derived.artifacts].sort((a, b) => a.phase - b.phase || a.id.localeCompare(b.id))
  const capabilities = [...new Set(ordered.map((artifact) => artifact.capability))]
  if (input.includeDiscovery === true && !capabilities.includes('artifact-discovery')) {
    capabilities.unshift('artifact-discovery')
  }
  const byPhase = {}
  for (const artifact of ordered) {
    byPhase[artifact.phase] = byPhase[artifact.phase] || []
    if (!byPhase[artifact.phase].includes(artifact.capability)) byPhase[artifact.phase].push(artifact.capability)
  }
  return {
    schemaVersion: 1,
    platform: derived.platform,
    capabilities,
    byPhase,
    artifacts: ordered,
    traces: derived.traces,
    unknown: derived.unknown,
  }
}