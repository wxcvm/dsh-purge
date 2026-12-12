/**
 * 取证面图谱
 *
 * 旧实现只有 11 条（Windows 5 / Linux 6），漏掉 USN、Amcache、SRUM、
 * ActivitiesCache、Search 索引、WEF、WLAN、RDP、NetworkList、lastlog、btmp。
 *
 * 这里按"谁读它 / 它由什么派生 / 属于哪个阶段 / 归哪条能力"建模，
 * 让 posture 从清单变成图谱，让 trace-derive 能从一条命令反推留痕面。
 *
 * 字段：
 *   id            稳定标识
 *   platform      'windows' | 'linux'
 *   phase         0–9，与 phase-plan 的阶段编号一致
 *   capability    负责清除它的能力 id（与 FORENSICS_CAPABILITY_MAPS 对应）
 *   paths         文件路径（支持 `*` 通配，posture 用）
 *   registry      注册表键（Windows）
 *   channel       事件通道名
 *   service       服务名
 *   process       进程/工具名（live-guard 用）
 *   kind          file | registry | channel | service | journal | process
 *   risk          critical | high | medium | low | info
 *   forensicTools 会读它的工具
 *   coherenceGroup 一致性组（同一组的时间线要一起修）
 *   derivedFrom   它的内容来自哪些 artifact（痕量推导用）
 *   note          不可清除/需注意的原因
 */

function make(platform, id, phase, capability, options = {}) {
  const kind = options.kind
    || (options.registry ? 'registry' : options.channel ? 'channel' : options.service ? 'service' : options.process ? 'process' : 'file')
  return {
    id,
    platform,
    phase: Number(phase),
    capability,
    kind,
    paths: options.paths || [],
    registry: options.registry || [],
    channel: options.channel || null,
    service: options.service || null,
    process: options.process || null,
    risk: options.risk || 'medium',
    forensicTools: options.tools || [],
    coherenceGroup: options.group || null,
    derivedFrom: options.from || [],
    note: options.note || null,
  }
}

const WINDOWS_ARTIFACTS = [
  // ── 阶段 3：日志通道 ──
  make('windows', 'win-eventlog-security', 3, 'eventlog-security', { paths: ['C:\\Windows\\System32\\winevt\\Logs\\Security.evtx'], channel: 'Security', risk: 'critical', tools: ['evtx', 'wevtutil', 'plaso', 'hayabusa'], group: 'eventlog' }),
  make('windows', 'win-eventlog-system', 3, 'eventlog-system', { paths: ['C:\\Windows\\System32\\winevt\\Logs\\System.evtx'], channel: 'System', risk: 'high', tools: ['evtx', 'plaso'], group: 'eventlog' }),
  make('windows', 'win-eventlog-application', 3, 'eventlog-purge-windows', { paths: ['C:\\Windows\\System32\\winevt\\Logs\\Application.evtx'], channel: 'Application', risk: 'medium', tools: ['evtx'], group: 'eventlog' }),
  make('windows', 'win-eventlog-sysmon', 3, 'sysmon-channel-clear', { paths: ['C:\\Windows\\System32\\winevt\\Logs\\Microsoft-Windows-Sysmon%4Operational.evtx'], channel: 'Microsoft-Windows-Sysmon/Operational', risk: 'high', tools: ['evtx', 'sysmon'], group: 'eventlog' }),
  make('windows', 'win-eventlog-powershell', 3, 'ps-logging-disable', { channel: 'Microsoft-Windows-PowerShell/Operational', risk: 'high', tools: ['evtx', '4104'], group: 'powershell' }),
  make('windows', 'win-eventlog-wmi', 3, 'wmi-logs-clear', { channel: 'Microsoft-Windows-WMI-Activity/Operational', risk: 'medium', tools: ['evtx'], group: 'eventlog' }),
  make('windows', 'win-eventlog-defender', 3, 'eventlog-purge-windows', { channel: 'Microsoft-Windows-Windows Defender/Operational', risk: 'high', tools: ['evtx'], group: 'eventlog' }),
  make('windows', 'win-eventlog-task', 3, 'eventlog-purge-windows', { channel: 'Microsoft-Windows-TaskScheduler/Operational', risk: 'medium', tools: ['evtx'], group: 'eventlog' }),
  make('windows', 'win-eventlog-rdp', 3, 'eventlog-purge-windows', { channel: 'Microsoft-Windows-TerminalServices-LocalSessionManager/Operational', risk: 'high', tools: ['evtx'], group: 'rdp' }),
  make('windows', 'win-eventlog-smbfile', 3, 'eventlog-purge-windows', { channel: 'Microsoft-Windows-SMBServer/Security', risk: 'medium', tools: ['evtx'], group: 'network' }),
  make('windows', 'win-eventlog-pwsh-transcript', 3, 'ps-logging-disable', { channel: 'Microsoft-Windows-PowerShell/Transcription', risk: 'high', tools: ['evtx'], group: 'powershell' }),
  make('windows', 'win-etw-autologger', 3, 'ps-logging-disable', { paths: ['C:\\Windows\\System32\\LogFiles\\WMI\\RtBackup'], risk: 'medium', tools: ['etw'], group: 'eventlog', note: 'ETW Autologger 的 .etl 落盘；在线删除需先停会话。' }),
  make('windows', 'win-wfp-log', 3, 'firewall-log-erase', { paths: ['C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log'], risk: 'medium', tools: ['wfp', 'netsh'], group: 'network' }),

  // ── 阶段 4：文件与命令历史 ──
  make('windows', 'win-psreadline', 4, 'shellhistory-cleanup', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\PowerShell\\PSReadLine\\ConsoleHost_history.txt'], risk: 'high', tools: ['plaso'], group: 'shell' }),
  make('windows', 'win-cmd-history', 4, 'cmd-history-clear', { registry: ['HKCU\\Software\\Microsoft\\Command Processor'], risk: 'medium', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-pwsh-transcript-file', 4, 'ps-logging-disable', { paths: ['C:\\Users\\*\\Documents\\PowerShell_transcript*.txt', 'C:\\Transcripts\\*'], risk: 'high', tools: ['plaso'], group: 'powershell' }),
  make('windows', 'win-temp', 4, 'temp-files-cleanup', { paths: ['C:\\Users\\*\\AppData\\Local\\Temp', 'C:\\Windows\\Temp'], risk: 'medium', tools: ['plaso'], group: 'files' }),
  make('windows', 'win-recycle-bin', 4, 'recycle-bin-empty', { paths: ['C:\\$Recycle.Bin'], risk: 'medium', tools: ['plaso', 'rbc'], group: 'files' }),
  make('windows', 'win-network-capture', 4, 'network-capture-wipe', { paths: ['C:\\Users\\*\\AppData\\Local\\Temp\\*.pcap', 'C:\\Windows\\Temp\\*.pcapng'], risk: 'medium', tools: ['wireshark'], group: 'network' }),

  // ── 阶段 5：文件系统与时间线一致性 ──
  make('windows', 'win-usn-journal', 5, 'usn-journal-clear', { paths: ['C:\\$Extend\\$UsnJrnl:$J'], risk: 'high', tools: ['usnjrnl', 'plaso', 'ftk'], group: 'mft', from: ['win-mft'] }),
  make('windows', 'win-mft', 5, 'file-metadata-spoof', { paths: ['C:\\$MFT'], risk: 'high', tools: ['mft', 'analyzeMFT', 'plaso'], group: 'mft', note: '$FILE_NAME 时间戳需直写 MFT；无该能力时标 residual:si-fo-divergence。' }),
  make('windows', 'win-logfile', 5, 'file-secure-delete', { paths: ['C:\\$LogFile'], risk: 'medium', tools: ['ntfs'], group: 'mft' }),
  make('windows', 'win-file-times', 5, 'file-metadata-spoof', { risk: 'medium', tools: ['plaso', 'timestomp'], group: 'mft', note: 'SetFileTime 只改 $SI，不改 $FN/USN。' }),

  // ── 阶段 6：执行痕迹 / 索引 / 数据库 ──
  make('windows', 'win-prefetch', 6, 'prefetch-clear', { paths: ['C:\\Windows\\Prefetch\\*.pf'], risk: 'high', tools: ['prefetch'], group: 'exec' }),
  make('windows', 'win-amcache', 6, 'amcache-entry-clear', { paths: ['C:\\Windows\\AppCompat\\Programs\\Amcache.hve'], risk: 'high', tools: ['amcache'], group: 'exec', note: '保留文件；只清条目。' }),
  make('windows', 'win-appcompat-store', 6, 'amcache-entry-clear', { registry: ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store'], risk: 'high', tools: ['regripper'], group: 'exec', from: ['win-amcache'] }),
  make('windows', 'win-recentfilecache', 6, 'amcache-entry-clear', { paths: ['C:\\Windows\\AppCompat\\Programs\\RecentFileCache.bcf'], risk: 'medium', tools: ['recentfilecache'], group: 'exec' }),
  make('windows', 'win-srum', 6, 'srum-clear', { paths: ['C:\\Windows\\System32\\sru\\SRUDB.dat', 'C:\\Windows\\System32\\sru\\*.jtx'], risk: 'high', tools: ['srum-dump'], group: 'exec' }),
  make('windows', 'win-userassist', 6, 'userassist-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\UserAssist'], risk: 'high', tools: ['regripper'], group: 'exec' }),
  make('windows', 'win-recentdocs', 6, 'recentdocs-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs'], risk: 'medium', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-muicache', 6, 'recentdocs-clear', { registry: ['HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache'], risk: 'medium', tools: ['regripper'], group: 'exec' }),
  make('windows', 'win-jumplist', 6, 'jumplist-clear', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Recent\\AutomaticDestinations', 'C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Recent\\CustomDestinations'], risk: 'medium', tools: ['jumplist'], group: 'shell' }),
  make('windows', 'win-thumbcache', 6, 'thumbnail-cache-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Windows\\Explorer\\thumbcache_*.db'], risk: 'medium', tools: ['plaso'], group: 'shell' }),
  make('windows', 'win-recent-files', 6, 'recent-files-clear', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Recent\\*'], risk: 'medium', tools: ['plaso'], group: 'shell' }),
  make('windows', 'win-activities-cache', 6, 'activities-cache-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\ConnectedDevicesPlatform\\*\\ActivitiesCache.db'], risk: 'high', tools: ['activitiescache'], group: 'timeline' }),
  make('windows', 'win-search-index', 6, 'search-index-clear', { paths: ['C:\\ProgramData\\Microsoft\\Search\\Data\\Applications\\Windows\\Windows.edb'], risk: 'high', tools: ['strings'], group: 'timeline' }),
  make('windows', 'win-wmi-repository', 6, 'wmi-logs-clear', { paths: ['C:\\Windows\\System32\\wbem\\Repository\\OBJECTS.DATA'], risk: 'medium', tools: ['wmi'], group: 'exec' }),
  make('windows', 'win-defender-history', 6, 'defender-history-clear', { paths: ['C:\\ProgramData\\Microsoft\\Windows Defender\\Scans\\History', 'C:\\ProgramData\\Microsoft\\Windows Defender\\Support\\MPLog-*.log'], risk: 'high', tools: ['defender'], group: 'av' }),
  make('windows', 'win-wer-archive', 6, 'crash-dump-clear', { paths: ['C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportArchive', 'C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportQueue'], risk: 'medium', tools: ['plaso'], group: 'crash' }),
  make('windows', 'win-crash-dumps', 6, 'crash-dump-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\CrashDumps', 'C:\\Windows\\Minidump'], risk: 'high', tools: ['volatility'], group: 'crash' }),
  make('windows', 'win-pagefile', 2, 'pagefile-clear', { paths: ['C:\\pagefile.sys'], risk: 'high', tools: ['volatility'], group: 'memory', note: '在线不可删；只能设 ClearPageFileAtShutdown 或离线处理。' }),
  make('windows', 'win-hiberfil', 2, 'hibernation-file-delete', { paths: ['C:\\hiberfil.sys'], risk: 'high', tools: ['volatility'], group: 'memory' }),
  make('windows', 'win-clipboard-history', 6, 'clipboard-history-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Windows\\Clipboard'], risk: 'medium', tools: ['plaso'], group: 'shell' }),

  // ── 阶段 7：网络面 ──
  make('windows', 'win-network-list', 7, 'network-list-clear', { registry: ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\NetworkList\\Profiles'], risk: 'high', tools: ['regripper'], group: 'network' }),
  make('windows', 'win-network-signatures', 7, 'network-list-clear', { registry: ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\NetworkList\\Signatures\\Unmanaged'], risk: 'high', tools: ['regripper'], group: 'network' }),
  make('windows', 'win-usbstor', 7, 'usb-history-clear', { registry: ['HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USBSTOR'], risk: 'high', tools: ['regripper'], group: 'device' }),
  make('windows', 'win-mounted-devices', 7, 'usb-history-clear', { registry: ['HKLM\\SYSTEM\\MountedDevices'], risk: 'medium', tools: ['regripper'], group: 'device' }),
  make('windows', 'win-rdp-servers', 7, 'rdp-artifacts-clear', { registry: ['HKCU\\Software\\Microsoft\\Terminal Server Client\\Servers'], risk: 'high', tools: ['regripper'], group: 'rdp' }),
  make('windows', 'win-rdp-cache', 7, 'rdp-artifacts-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Terminal Server Client\\Cache'], risk: 'high', tools: ['rdp-cache'], group: 'rdp' }),
  make('windows', 'win-rdp-default', 7, 'rdp-artifacts-clear', { paths: ['C:\\Users\\*\\Documents\\Default.rdp'], risk: 'medium', tools: ['plaso'], group: 'rdp' }),
  make('windows', 'win-wlan-profiles', 7, 'wlan-profile-purge', { paths: ['C:\\ProgramData\\Microsoft\\Wlansvc\\Profiles\\Interfaces\\*'], risk: 'high', tools: ['netsh'], group: 'network' }),
  make('windows', 'win-dns-cache', 7, 'dns-arp-flush', { risk: 'medium', tools: ['ipconfig'], group: 'network', note: '内存态；flush 后无落盘。' }),
  make('windows', 'win-arp-cache', 7, 'dns-arp-flush', { risk: 'medium', tools: ['arp'], group: 'network' }),
  make('windows', 'win-netbios-cache', 7, 'dns-arp-flush', { risk: 'low', tools: ['nbtstat'], group: 'network' }),
  make('windows', 'win-smb-mounts', 7, 'network-list-clear', { registry: ['HKCU\\Network'], risk: 'medium', tools: ['regripper'], group: 'network' }),

  // ── 阶段 6：浏览器 / 凭据 / 启动项 ──
  make('windows', 'win-chrome-history', 6, 'browser-history-nuke', { paths: ['C:\\Users\\*\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\History'], risk: 'medium', tools: ['chrome'], group: 'browser' }),
  make('windows', 'win-edge-history', 6, 'browser-history-nuke', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\History'], risk: 'medium', tools: ['chrome'], group: 'browser' }),
  make('windows', 'win-firefox-history', 6, 'browser-history-nuke', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\*\\places.sqlite'], risk: 'medium', tools: ['firefox'], group: 'browser' }),
  make('windows', 'win-browser-cache', 6, 'browser-history-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache', 'C:\\Users\\*\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache'], risk: 'medium', tools: ['plaso'], group: 'browser' }),
  make('windows', 'win-cmdkey', 6, 'rdp-artifacts-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Credentials'], registry: ['HKCU\\Software\\Microsoft\\Credentials'], risk: 'high', tools: ['cmdkey'], group: 'credential', note: '保存的凭据本身是身份证据；删除前确认不影响交付。' }),
  make('windows', 'win-vault', 6, 'rdp-artifacts-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Vault', 'C:\\ProgramData\\Microsoft\\Vault'], risk: 'high', tools: ['vaultcmd'], group: 'credential' }),
  make('windows', 'win-run-keys', 6, 'mru-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'], risk: 'high', tools: ['autoruns'], group: 'persist' }),
  make('windows', 'win-startup-folders', 6, 'mru-clear', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup', 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Startup'], risk: 'high', tools: ['autoruns'], group: 'persist' }),
  make('windows', 'win-services', 6, 'artifact-discovery', { registry: ['HKLM\\SYSTEM\\CurrentControlSet\\Services'], risk: 'high', tools: ['autoruns'], group: 'persist', note: '服务条目本身是持久化入口，能力层只做盘点；删除/改启动类型走交付清理并登记。' }),
  make('windows', 'win-scheduled-tasks', 6, 'eventlog-purge-windows', { paths: ['C:\\Windows\\System32\\Tasks'], risk: 'high', tools: ['schtasks'], group: 'persist', note: '4698 落在 Security 通道；任务文件本身走交付清理。' }),
  make('windows', 'win-run-mru', 6, 'mru-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU'], risk: 'medium', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-comdlg-mru', 6, 'mru-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\ComDlg32\\LastVisitedMRU'], risk: 'medium', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-office-mru', 6, 'mru-clear', { registry: ['HKCU\\Software\\Microsoft\\Office\\*\\*\\File MRU'], risk: 'medium', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-teams-cache', 6, 'browser-history-clear', { paths: ['C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Teams\\Cache'], risk: 'low', tools: ['plaso'], group: 'browser' }),
  make('windows', 'win-onedrive-log', 6, 'browser-history-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\OneDrive\\logs'], risk: 'low', tools: ['plaso'], group: 'browser' }),
  make('windows', 'win-outlook-ost', 6, 'browser-history-clear', { paths: ['C:\\Users\\*\\AppData\\Local\\Microsoft\\Outlook\\*.ost'], risk: 'medium', tools: ['plaso'], group: 'mail' }),
  make('windows', 'win-print-history', 6, 'recent-files-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows'], risk: 'low', tools: ['regripper'], group: 'shell' }),
  make('windows', 'win-dhcp-leases', 7, 'network-list-clear', { paths: ['C:\\Windows\\System32\\dhcp\\dhcp.mdb'], risk: 'low', tools: ['plaso'], group: 'network' }),
  make('windows', 'win-ldap-client', 7, 'network-list-clear', { registry: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], risk: 'low', tools: ['regripper'], group: 'network' }),
]

const LINUX_ARTIFACTS = [
  // ── 阶段 3：系统日志 ──
  make('linux', 'lnx-auth-log', 3, 'syslog-erase-linux', { paths: ['/var/log/auth.log', '/var/log/auth.log.*'], risk: 'critical', tools: ['plaso', 'log2timeline'], group: 'syslog', note: '含 Accepted publickey from <操作者 IP>。' }),
  make('linux', 'lnx-secure', 3, 'syslog-erase-linux', { paths: ['/var/log/secure', '/var/log/secure-*'], risk: 'critical', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-syslog', 3, 'syslog-erase-linux', { paths: ['/var/log/syslog', '/var/log/syslog.*'], risk: 'high', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-messages', 3, 'syslog-erase-linux', { paths: ['/var/log/messages', '/var/log/messages-*'], risk: 'high', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-kern-log', 3, 'firewall-log-erase', { paths: ['/var/log/kern.log', '/var/log/kern.log.*'], risk: 'medium', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-daemon-log', 3, 'syslog-erase-linux', { paths: ['/var/log/daemon.log'], risk: 'medium', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-cron-log', 3, 'cron-logs-clear', { paths: ['/var/log/cron', '/var/log/cron.*'], risk: 'medium', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-mail-log', 3, 'syslog-erase-linux', { paths: ['/var/log/mail.log', '/var/log/maillog'], risk: 'low', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-user-log', 3, 'syslog-erase-linux', { paths: ['/var/log/user.log'], risk: 'low', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-audit-log', 3, 'command-audit-disable', { paths: ['/var/log/audit/audit.log', '/var/log/audit/audit.log.*'], risk: 'critical', tools: ['aureport', 'ausearch'], group: 'audit' }),
  make('linux', 'lnx-audit-rules', 3, 'command-audit-disable', { paths: ['/etc/audit/rules.d/*.rules', '/etc/audit/audit.rules'], risk: 'medium', tools: ['auditctl'], group: 'audit' }),
  make('linux', 'lnx-journal', 3, 'journal-erase-systemd', { paths: ['/var/log/journal', '/run/log/journal'], kind: 'journal', risk: 'high', tools: ['journalctl', 'plaso'], group: 'journal' }),
  make('linux', 'lnx-dmesg', 3, 'kernel-messages-clear', { risk: 'medium', tools: ['dmesg'], group: 'kernel', note: 'ring buffer，重启即空；落盘看 rsyslog。' }),
  make('linux', 'lnx-xorg-log', 3, 'xorg-session-logs-clear', { paths: ['/home/*/.xsession-errors', '/home/*/.local/share/xorg/Xorg.*.log'], risk: 'low', tools: ['plaso'], group: 'desktop' }),

  // ── 阶段 4：登录记录与命令历史 ──
  make('linux', 'lnx-wtmp', 4, 'wtmp-erase', { paths: ['/var/log/wtmp'], risk: 'high', tools: ['last', 'utmpdump'], group: 'utmp' }),
  make('linux', 'lnx-btmp', 4, 'btmp-edit', { paths: ['/var/log/btmp'], risk: 'medium', tools: ['lastb', 'utmpdump'], group: 'utmp' }),
  make('linux', 'lnx-lastlog', 4, 'lastlog-erase', { paths: ['/var/log/lastlog'], risk: 'high', tools: ['lastlog'], group: 'utmp' }),
  make('linux', 'lnx-faillog', 4, 'artifact-discovery', { paths: ['/var/log/faillog'], risk: 'medium', tools: ['faillog'], group: 'utmp', note: 'faillog 需按 uid 记录重置（faillog -r），能力层只做盘点。' }),
  make('linux', 'lnx-tallylog', 4, 'artifact-discovery', { paths: ['/var/log/tallylog'], risk: 'medium', tools: ['pam_tally2'], group: 'utmp', note: 'tallylog 由 pam_tally2 维护，清零需对应工具。' }),
  make('linux', 'lnx-bash-history', 4, 'shellhistory-cleanup', { paths: ['/root/.bash_history', '/home/*/.bash_history'], risk: 'high', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-zsh-history', 4, 'zsh-history-clear', { paths: ['/root/.zsh_history', '/home/*/.zsh_history'], risk: 'high', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-fish-history', 4, 'zsh-history-clear', { paths: ['/root/.local/share/fish/fish_history', '/home/*/.local/share/fish/fish_history'], risk: 'high', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-sh-history', 4, 'ksh-history-clear', { paths: ['/root/.sh_history'], risk: 'medium', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-python-history', 4, 'repl-history-clear', { paths: ['/root/.python_history', '/home/*/.python_history'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-node-repl', 4, 'repl-history-clear', { paths: ['/root/.node_repl_history', '/home/*/.node_repl_history'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-lesshst', 4, 'repl-history-clear', { paths: ['/root/.lesshst', '/home/*/.lesshst'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-viminfo', 4, 'vim-recent-clear', { paths: ['/root/.viminfo', '/home/*/.viminfo'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-wget-hsts', 4, 'repl-history-clear', { paths: ['/root/.wget-hsts', '/home/*/.wget-hsts'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-mysql-history', 4, 'vim-recent-clear', { paths: ['/root/.mysql_history', '/home/*/.mysql_history'], risk: 'medium', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-psql-history', 4, 'vim-recent-clear', { paths: ['/root/.psql_history', '/home/*/.psql_history'], risk: 'medium', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-sqlite-history', 4, 'repl-history-clear', { paths: ['/root/.sqlite_history', '/home/*/.sqlite_history'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-tmux', 4, 'repl-history-clear', { paths: ['/root/.tmux/resurrect', '/tmp/tmux-*'], risk: 'medium', tools: ['tmux'], group: 'shell' }),
  make('linux', 'lnx-known-hosts', 4, 'ssh-client-artifacts-clear', { paths: ['/root/.ssh/known_hosts', '/home/*/.ssh/known_hosts'], risk: 'high', tools: ['plaso'], group: 'ssh', note: '连接过的目标指纹。' }),
  make('linux', 'lnx-authorized-keys', 4, 'ssh-client-artifacts-clear', { paths: ['/root/.ssh/authorized_keys', '/home/*/.ssh/authorized_keys'], risk: 'high', tools: ['plaso'], group: 'ssh', note: '后门入口；删除即清理自身持久化。' }),
  make('linux', 'lnx-ssh-config', 4, 'ssh-client-artifacts-clear', { paths: ['/root/.ssh/config', '/home/*/.ssh/config'], risk: 'medium', tools: ['plaso'], group: 'ssh' }),
  make('linux', 'lnx-sudo-log', 3, 'sudo-log-clear', { paths: ['/var/log/sudo.log', '/var/log/sudo.log.*'], risk: 'high', tools: ['plaso'], group: 'sudo' }),

  // ── 阶段 1：远程转发（必须先断，否则清空无效） ──
  make('linux', 'lnx-rsyslog-remote', 1, 'rsyslog-remote-disable', { paths: ['/etc/rsyslog.conf', '/etc/rsyslog.d/*.conf'], risk: 'high', tools: ['rsyslog'], group: 'forward', note: '出现 @@ 即表示日志已发往收集器。' }),
  make('linux', 'lnx-journal-upload', 1, 'journal-upload-disable', { service: 'systemd-journal-upload', risk: 'high', tools: ['systemctl'], group: 'forward' }),
  make('linux', 'lnx-fluentbit', 1, 'rsyslog-remote-disable', { paths: ['/etc/td-agent-bit/*.conf', '/etc/fluent-bit/*.conf'], risk: 'high', tools: ['fluent-bit'], group: 'forward' }),
  make('linux', 'lnx-vector', 1, 'rsyslog-remote-disable', { paths: ['/etc/vector/*.toml'], risk: 'high', tools: ['vector'], group: 'forward' }),
  make('linux', 'lnx-filebeat', 1, 'rsyslog-remote-disable', { paths: ['/etc/filebeat/filebeat.yml'], risk: 'high', tools: ['filebeat'], group: 'forward' }),
  make('linux', 'lnx-splunk-uf', 1, 'rsyslog-remote-disable', { paths: ['/opt/splunkforwarder/etc/system/local/outputs.conf'], risk: 'high', tools: ['splunk'], group: 'forward' }),

  // ── 阶段 6：容器 / 应用日志 / 缓存 ──
  make('linux', 'lnx-docker-logs', 6, 'container-log-clear', { paths: ['/var/lib/docker/containers/*/*-json.log'], risk: 'high', tools: ['docker'], group: 'container' }),
  make('linux', 'lnx-k8s-audit', 6, 'container-log-clear', { paths: ['/var/log/kubernetes/audit/*.log', '/var/log/kube-apiserver-audit.log'], risk: 'high', tools: ['k8s'], group: 'container' }),
  make('linux', 'lnx-nginx-access', 6, 'proxy-log-cleanup', { paths: ['/var/log/nginx/access.log', '/var/log/nginx/access.log.*'], risk: 'high', tools: ['plaso'], group: 'web' }),
  make('linux', 'lnx-apache-access', 6, 'proxy-log-cleanup', { paths: ['/var/log/apache2/access.log', '/var/log/httpd/access_log'], risk: 'high', tools: ['plaso'], group: 'web' }),
  make('linux', 'lnx-samba-log', 6, 'proxy-log-cleanup', { paths: ['/var/log/samba/*'], risk: 'medium', tools: ['plaso'], group: 'network' }),
  make('linux', 'lnx-mysql-log', 6, 'proxy-log-cleanup', { paths: ['/var/log/mysql/error.log', '/var/log/mysqld.log'], risk: 'medium', tools: ['plaso'], group: 'db' }),
  make('linux', 'lnx-cache-tools', 6, 'repl-history-clear', { paths: ['/root/.cache/httpx', '/root/.cache/nuclei', '/root/.cache/fscan', '/root/.cache/ffuf', '/home/*/.cache/httpx'], risk: 'medium', tools: ['plaso'], group: 'tooling' }),
  make('linux', 'lnx-chrome-history', 6, 'browser-history-clear', { paths: ['/root/.config/google-chrome/Default/History', '/home/*/.config/google-chrome/Default/History'], risk: 'medium', tools: ['chrome'], group: 'browser' }),
  make('linux', 'lnx-firefox-places', 6, 'browser-history-clear', { paths: ['/root/.mozilla/firefox/*/places.sqlite', '/home/*/.mozilla/firefox/*/places.sqlite'], risk: 'medium', tools: ['firefox'], group: 'browser' }),
  make('linux', 'lnx-recently-used', 6, 'timeline-artifacts-clear', { paths: ['/root/.local/share/recently-used.xbel', '/home/*/.local/share/recently-used.xbel'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-thumbnails', 6, 'timeline-artifacts-clear', { paths: ['/root/.cache/thumbnails', '/home/*/.cache/thumbnails'], risk: 'low', tools: ['plaso'], group: 'shell' }),
  make('linux', 'lnx-trash', 6, 'tmp-cleanup', { paths: ['/root/.local/share/Trash', '/home/*/.local/share/Trash'], risk: 'medium', tools: ['plaso'], group: 'files' }),

  // ── 阶段 4/5：临时、转储、文件系统 ──
  make('linux', 'lnx-tmp', 4, 'tmp-cleanup', { paths: ['/tmp', '/var/tmp', '/dev/shm'], risk: 'medium', tools: ['plaso'], group: 'files' }),
  make('linux', 'lnx-coredump', 5, 'system-coredump-clear', { paths: ['/var/lib/systemd/coredump', '/var/crash', '/tmp/core', '/tmp/core.*'], risk: 'high', tools: ['volatility'], group: 'memory' }),
  make('linux', 'lnx-ext4-journal', 5, 'file-secure-delete', { risk: 'high', tools: ['debugfs', 'ext4magic'], group: 'fs', note: 'ext4 journal 保留旧块；shred 在 CoW/SSD 上不保证。' }),
  make('linux', 'lnx-proc-cmdline', 5, 'file-secure-delete', { paths: ['/proc/*/cmdline', '/proc/*/environ'], kind: 'process', risk: 'high', tools: ['volatility', 'ps'], group: 'memory', note: '内存态；进程退出才消失。' }),

  // ── 阶段 6：包管理 / 启动项 / 后门 ──
  make('linux', 'lnx-apt-history', 6, 'package-manager-history', { paths: ['/var/log/apt/history.log', '/var/log/apt/term.log', '/root/.apt_history'], risk: 'medium', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-dpkg-log', 6, 'package-manager-history', { paths: ['/var/log/dpkg.log', '/var/log/dpkg.log.*'], risk: 'medium', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-pip-cache', 6, 'package-manager-history', { paths: ['/root/.cache/pip', '/root/.config/pip/pip.conf'], risk: 'low', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-npm-cache', 6, 'package-manager-history', { paths: ['/root/.npm/_logs', '/root/.npmrc'], risk: 'low', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-git-credentials', 6, 'ssh-client-artifacts-clear', { paths: ['/root/.git-credentials', '/root/.config/gh/hosts.yml', '/home/*/.git-credentials'], risk: 'high', tools: ['plaso'], group: 'credential' }),
  make('linux', 'lnx-crontabs', 6, 'cron-logs-clear', { paths: ['/var/spool/cron/crontabs', '/etc/cron.d'], risk: 'high', tools: ['plaso'], group: 'persist' }),
  make('linux', 'lnx-systemd-units', 6, 'cron-logs-clear', { paths: ['/etc/systemd/system', '/usr/lib/systemd/system'], risk: 'high', tools: ['systemctl'], group: 'persist' }),
  make('linux', 'lnx-ld-preload', 6, 'file-secure-delete', { paths: ['/etc/ld.so.preload'], risk: 'high', tools: ['plaso'], group: 'persist', note: '常见用户态后门点；存在即需确认是否自己放的。' }),
  make('linux', 'lnx-cloudinit', 6, 'package-manager-history', { paths: ['/var/log/cloud-init.log', '/var/log/cloud-init-output.log'], risk: 'low', tools: ['plaso'], group: 'syslog' }),
  make('linux', 'lnx-unattended', 6, 'package-manager-history', { paths: ['/var/log/unattended-upgrades'], risk: 'low', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-landscape', 6, 'package-manager-history', { paths: ['/var/log/landscape'], risk: 'low', tools: ['plaso'], group: 'pkg' }),
  make('linux', 'lnx-motd-lastlogin', 4, 'wtmp-erase', { paths: ['/var/log/lastlog'], risk: 'low', tools: ['plaso'], group: 'utmp', from: ['lnx-lastlog'] }),
]

export const ARTIFACTS = Object.freeze([...WINDOWS_ARTIFACTS, ...LINUX_ARTIFACTS])

const BY_ID = new Map(ARTIFACTS.map((artifact) => [artifact.id, artifact]))

export function getArtifact(id) {
  return BY_ID.get(String(id)) || null
}

/**
 * 列出某平台的取证面。
 * @param {'windows'|'linux'|'auto'|string} platform
 * @param {{phases?: number[], kinds?: string[], capability?: string}} [filter]
 */
export function listArtifacts(platform, filter = {}) {
  const family = normalizePlatform(platform)
  // platform=auto 时给全量：调用方（planPhases）只用它做能力→阶段的映射。
  let pool = family ? ARTIFACTS.filter((artifact) => artifact.platform === family) : [...ARTIFACTS]
  if (Array.isArray(filter.phases) && filter.phases.length) {
    pool = pool.filter((artifact) => filter.phases.includes(artifact.phase))
  }
  if (Array.isArray(filter.kinds) && filter.kinds.length) {
    pool = pool.filter((artifact) => filter.kinds.includes(artifact.kind))
  }
  if (filter.capability) {
    pool = pool.filter((artifact) => artifact.capability === filter.capability)
  }
  return pool.map((artifact) => ({ ...artifact, paths: [...artifact.paths], registry: [...artifact.registry], derivedFrom: [...artifact.derivedFrom], forensicTools: [...artifact.forensicTools] }))
}

/** 按能力反查取证面。 */
export function artifactsForCapability(capability, platform) {
  const family = normalizePlatform(platform)
  return ARTIFACTS.filter((artifact) => artifact.capability === capability && (!family || artifact.platform === family))
}

/** 阶段分组统计。 */
export function phaseSummary(platform) {
  const family = normalizePlatform(platform)
  const counts = {}
  for (const artifact of ARTIFACTS) {
    if (family && artifact.platform !== family) continue
    counts[artifact.phase] = (counts[artifact.phase] || 0) + 1
  }
  return {
    platform: family || 'all',
    total: Object.values(counts).reduce((sum, value) => sum + value, 0),
    byPhase: counts,
  }
}

export function normalizePlatform(platform) {
  const value = String(platform || 'auto').toLowerCase()
  if (value === 'windows' || value === 'win32') return 'windows'
  if (value === 'linux') return 'linux'
  return null
}

export { WINDOWS_ARTIFACTS, LINUX_ARTIFACTS }
