/**
 * 反溯源编排器（Anti-Forensics Orchestrator）
 * 
 * 红队作战中的痕迹清除协调模块。负责：
 * 1. 多端点证物发现（文件/日志/网络/内存）
 * 2. 分层清除策略编排（安全删除→日志清除→时间戳篡改）
 * 3. 清除前/后的完整性检验
 * 4. 清除失败的回滚与报告
 * 
 * 核心设计原则：
 * - 分端点独立：每个清除任务可单独验证和回滚
 * - 策略可配：不同场景使用不同激进度（安全/平衡/激进）
 * - 完整记录：所有清除操作留下不可篡改的操作审计日志
 * - 无痕反溯源：清除过程本身不留下易识别的特征
 */

import { EventEmitter } from 'events';
import { WindowsForensicsEvasionAgent } from './agents/windows-forensics-evasion-agent.js';
import { LinuxForensicsEvasionAgent } from './agents/linux-forensics-evasion-agent.js';
import { FORENSICS_CAPABILITY_MAPS, platformFamily } from './agents/forensics-platform-agent.js';
const FORENSICS_CAPABILITIES = {
  // 文件层清除
  'file-secure-delete': {
    name: '安全文件删除',
    description: '三遍覆写 → DoD 5220.22-M 或 Gutmann 算法',
    targets: ['shell history', 'log files', 'temp artifacts'],
    riskLevel: 'high', // 可被取证工具检测到删除操作
    reversible: false,
  },
  'file-metadata-spoof': {
    name: '文件元数据篡改',
    description: 'mtime/atime/ctime 篡改，Unix timestomping 或 Windows SetFileTime',
    targets: ['accessed files', 'modified configs'],
    riskLevel: 'low',
    reversible: true,
  },

  // 日志层清除
  'eventlog-purge-windows': {
    name: 'Windows 事件日志清除',
    description: '清除 Application/Security/System 日志，支持选择性删除',
    targets: ['event logs', 'audit trails'],
    osSpecific: 'Windows',
    requiresAdmin: true,
    riskLevel: 'high',
    reversible: false,
  },
  'syslog-erase-linux': {
    name: 'Linux 系统日志清除',
    description: '/var/log/* 文件清除或行级编辑（sed/awk）',
    targets: ['syslog', 'audit.log', 'auth.log'],
    osSpecific: 'Linux',
    requiresRoot: true,
    riskLevel: 'high',
    reversible: false,
  },
  'journal-erase-systemd': {
    name: 'Systemd Journal 清除',
    description: 'journalctl --vacuum, --rotate, 或直接删除 /var/log/journal',
    targets: ['systemd journal'],
    osSpecific: 'Linux',
    requiresRoot: true,
    riskLevel: 'medium',
    reversible: false,
  },

  // 网络层清除
  'network-capture-wipe': {
    name: '网络抓包清除',
    description: 'pcap 文件删除、流量日志清除（netflow/sflow/IPFIX）',
    targets: ['pcap files', 'netflow logs', 'IDS/IPS alerts'],
    riskLevel: 'medium',
    reversible: false,
  },
  'proxy-log-cleanup': {
    name: 'HTTP 代理日志清除',
    description: 'Squid/Tinyproxy/Mitmproxy 日志清除',
    targets: ['proxy logs', 'web cache'],
    riskLevel: 'medium',
    reversible: false,
  },
  'firewall-log-erase': {
    name: '防火墙日志清除',
    description: 'iptables/ufw/Windows Defender 防火墙日志清除',
    targets: ['firewall logs', 'connection tracking'],
    riskLevel: 'high',
    reversible: false,
  },

  // 内存层清除
  'memory-forensics-anti': {
    name: '内存取证规避',
    description: '内存中敏感数据覆写、ASLR 信息泄露防护、敏感结构清除',
    targets: ['process memory', 'kernel buffers'],
    riskLevel: 'low', // 易被检测到但较难取证
    reversible: true,
    note: '通常配合 process restart 或 kexec 完全清空',
  },
  'swap-wipe': {
    name: 'Swap 分区清除',
    description: '交换分区安全覆写，Linux swapoff + dd',
    targets: ['swap partition'],
    osSpecific: 'Linux',
    requiresRoot: true,
    riskLevel: 'high',
    reversible: false,
  },
  'hibernation-file-delete': {
    name: '休眠文件清除',
    description: 'Windows hiberfil.sys / Linux 休眠镜像删除',
    targets: ['hibernation file'],
    riskLevel: 'high',
    reversible: false,
  },

  // 命令历史清除
  'shellhistory-cleanup': {
    name: '命令历史清除',
    description: '清除 bash_history/zsh_history/PowerShell history',
    targets: ['shell history', 'cli audit logs'],
    riskLevel: 'medium',
    reversible: false,
  },
  'command-audit-disable': {
    name: '命令审计禁用',
    description: 'auditd/Process Auditing 禁用或静音',
    targets: ['command audit'],
    osSpecific: 'Linux/Windows',
    riskLevel: 'high',
    reversible: true,
  },

  // 浏览器清除
  'browser-history-nuke': {
    name: '浏览器历史清除',
    description: 'Chrome/Firefox/Safari 浏览历史、缓存、cookie 清除',
    targets: ['browser cache', 'visited links', 'cookies'],
    riskLevel: 'medium',
    reversible: false,
  },

  // 时间戳与证物分析
  'timestamp-spoofing': {
    name: '时间戳篡改',
    description: '文件 mtime/atime/ctime 篡改、系统时钟调整',
    targets: ['file timestamps', 'log timestamps'],
    riskLevel: 'low',
    reversible: true,
  },
  'artifact-discovery': {
    name: '证物发现评估',
    description: '扫描常见取证工具查询路径、敏感文件、易留痕迹位置',
    targets: ['artifact locations', 'forensic artifacts'],
    riskLevel: 'none', // 只读发现
    reversible: 'N/A',
  },

  // 高级规避
  'anti-forensics-timeline-desync': {
    name: '时间线反同步',
    description: '多个日志之间的时间戳不一致，制造假线索',
    targets: ['timestamp coherence'],
    riskLevel: 'low',
    reversible: true,
  },

  // ── P0 补强：Windows 通道 / 索引 / 数据库 / 网络面 ──
  'eventlog-security': {
    name: 'Security 通道清除',
    description: '三主通道一并处理（由 eventlog-core 执行）',
    targets: ['security log', 'audit trail'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'eventlog-system': {
    name: 'System 通道清除',
    description: '三主通道一并处理（由 eventlog-core 执行）',
    targets: ['system log'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'sysmon-channel-clear': {
    name: 'Sysmon 通道清除',
    description: 'Microsoft-Windows-Sysmon/Operational',
    targets: ['sysmon events'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'ps-logging-disable': {
    name: 'PowerShell 日志策略关闭',
    description: 'ScriptBlockLogging / ModuleLogging / Transcription 置 0',
    targets: ['4104 script block', '4103 module'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: true,
  },
  'usn-journal-clear': {
    name: 'USN 变更日志清除',
    description: 'fsutil usn deletejournal + 一致性重建',
    targets: ['$UsnJrnl:$J'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'amcache-entry-clear': {
    name: 'AppCompat 执行痕迹清除',
    description: '保留 Amcache.hve 本体，只清 Store 条目',
    targets: ['AppCompatFlags store'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'medium', reversible: false,
  },
  'srum-clear': {
    name: 'SRUM 资源使用库清除',
    description: '停 DPS/SysMain 后清 sru 目录',
    targets: ['SRUDB.dat'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'activities-cache-clear': {
    name: '时间线活动缓存清除',
    description: 'ConnectedDevicesPlatform ActivitiesCache.db',
    targets: ['activities cache'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'search-index-clear': {
    name: '搜索索引清除',
    description: '停 WSearch 后清 Windows.edb 所在目录',
    targets: ['search index'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'wef-inspect': {
    name: '事件转发订阅盘点',
    description: 'wecutil gr：有订阅则本地清空无效',
    targets: ['wef subscription'],
    osSpecific: 'Windows', riskLevel: 'none', reversible: 'N/A',
  },
  'rdp-artifacts-clear': {
    name: 'RDP 连接痕迹清除',
    description: 'Terminal Server Client Servers / Default.rdp / 位图缓存',
    targets: ['rdp history'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'wlan-profile-purge': {
    name: 'WLAN 配置档案清除',
    description: 'netsh wlan delete profile name=*',
    targets: ['wlan profiles'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'network-list-clear': {
    name: '网络位置历史清除',
    description: 'NetworkList Profiles / Signatures',
    targets: ['network list'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'dns-arp-flush': {
    name: 'DNS / ARP 缓存刷新',
    description: 'ipconfig /flushdns + netsh delete arpcache',
    targets: ['dns cache', 'arp cache'],
    riskLevel: 'medium', reversible: false,
  },
  'clipboard-history-clear': {
    name: '剪贴板历史清除',
    description: 'Windows Clipboard 历史目录',
    targets: ['clipboard history'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'userassist-clear': {
    name: 'UserAssist 清除',
    description: 'Explorer\\UserAssist 执行计数',
    targets: ['userassist'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'recentdocs-clear': {
    name: 'RecentDocs 清除',
    description: 'Explorer\\RecentDocs',
    targets: ['recentdocs'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'defender-history-clear': {
    name: 'Defender 扫描历史清除',
    description: 'Scans\\History 检出记录',
    targets: ['defender history'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },

  // ── P0 补强：Linux 原地编辑 / 远程转发 ──
  'wtmp-erase': {
    name: 'wtmp 裁剪重建',
    description: 'utmpdump 导出→裁剪→回写，不整份删除',
    targets: ['wtmp'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'high', reversible: false,
  },
  'btmp-edit': {
    name: 'btmp 裁剪重建',
    description: '失败登录记录按行裁剪',
    targets: ['btmp'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },
  'lastlog-erase': {
    name: 'lastlog 原位清零',
    description: 'dd 按 struct lastlog 偏移写零',
    targets: ['lastlog'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'high', reversible: false,
  },
  'journal-coherent-rebuild': {
    name: 'Journal 连续区间重建',
    description: 'rotate + vacuum + rotate + header 校验',
    targets: ['journal seq range'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },
  'rsyslog-remote-disable': {
    name: 'rsyslog 远程转发关闭',
    description: '删除 @@ 转发行并重启',
    targets: ['remote syslog'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },
  'journal-upload-disable': {
    name: 'journal-upload 上报关闭',
    description: '停用 systemd-journal-upload',
    targets: ['remote journal'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: true,
  },
  'auditd-quiet': {
    name: 'auditd 静默并禁用',
    description: '先 auditctl -D 再停服务再 disable',
    targets: ['auditd'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'high', reversible: true,
  },
  'history-forge': {
    name: 'shell 历史回填',
    description: 'HISTFILE 置空 + 回填无害条目 + 时间对齐',
    targets: ['bash history'],
    riskLevel: 'medium', reversible: false,
  },
  'repl-history-clear': {
    name: 'REPL 与工具历史清除',
    description: 'python/node/less/wget/vim/sqlite 历史',
    targets: ['repl history'],
    riskLevel: 'medium', reversible: false,
  },
  'ssh-client-artifacts-clear': {
    name: 'SSH 客户端痕迹清除',
    description: 'known_hosts：连接过的目标指纹',
    targets: ['known_hosts'],
    riskLevel: 'medium', reversible: false,
  },
  'sudo-log-clear': {
    name: 'sudo 日志清除',
    description: '/var/log/sudo.log',
    targets: ['sudo log'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },
  'container-log-clear': {
    name: '容器运行时日志清除',
    description: 'docker containers *-json.log',
    targets: ['docker logs'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },

  // ── P1 补齐：图谱用到的平台能力补齐逻辑元数据 ──
  'wmi-logs-clear': {
    name: 'WMI 活动日志清除',
    description: 'Microsoft-Windows-WMI-Activity/Operational + Repository',
    targets: ['wmi repository', 'wmi activity'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'medium', reversible: false,
  },
  'cmd-history-clear': {
    name: 'CMD 历史清除',
    description: 'HKCU\\Software\\Microsoft\\Command Processor',
    targets: ['cmd history'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'temp-files-cleanup': {
    name: '临时文件清除',
    description: '%TEMP% 与 %WINDIR%\\Temp',
    targets: ['temp files'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'recycle-bin-empty': {
    name: '回收站清空',
    description: 'C:\\$Recycle.Bin',
    targets: ['recycle bin'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'prefetch-clear': {
    name: 'Prefetch 清除',
    description: 'C:\\Windows\\Prefetch\\*.pf',
    targets: ['prefetch'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'jumplist-clear': {
    name: 'JumpList 清除',
    description: 'AutomaticDestinations / CustomDestinations',
    targets: ['jumplist'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'thumbnail-cache-clear': {
    name: '缩略图缓存清除',
    description: 'thumbcache_*.db',
    targets: ['thumbcache'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'recent-files-clear': {
    name: '最近文件清除',
    description: '%APPDATA%\\Microsoft\\Windows\\Recent',
    targets: ['recent files'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: false,
  },
  'usb-history-clear': {
    name: 'USB 设备历史清除',
    description: 'USBSTOR / MountedDevices',
    targets: ['usbstor', 'mounted devices'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'high', reversible: false,
  },
  'mru-clear': {
    name: 'MRU 列表清除',
    description: 'RunMRU / ComDlg32 / Office MRU',
    targets: ['mru'],
    osSpecific: 'Windows', riskLevel: 'medium', reversible: true,
  },
  'browser-history-clear': {
    name: '浏览器综合痕迹清除',
    description: 'Chrome/Edge/Firefox 历史、缓存、Cookie',
    targets: ['browser cache', 'visited links', 'cookies'],
    riskLevel: 'medium', reversible: false,
  },
  'crash-dump-clear': {
    name: '崩溃转储清除',
    description: 'CrashDumps / WER ReportArchive / Minidump',
    targets: ['crash dumps'],
    osSpecific: 'Windows', riskLevel: 'high', reversible: false,
  },
  'pagefile-clear': {
    name: '页面文件清除策略',
    description: 'ClearPageFileAtShutdown 置 1',
    targets: ['pagefile'],
    osSpecific: 'Windows', requiresAdmin: true, riskLevel: 'medium', reversible: true,
  },
  'timeline-artifacts-clear': {
    name: '时间线辅助工件清除',
    description: 'recently-used.xbel / 缩略图 / 编辑器记录',
    targets: ['timeline artifacts'],
    riskLevel: 'medium', reversible: false,
  },
  'cron-logs-clear': {
    name: 'Cron 日志清除',
    description: '/var/log/cron*',
    targets: ['cron log'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: false,
  },
  'kernel-messages-clear': {
    name: '内核消息清除',
    description: 'dmesg ring buffer',
    targets: ['dmesg'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'medium', reversible: true,
  },
  'xorg-session-logs-clear': {
    name: '桌面会话日志清除',
    description: '.xsession-errors / Xorg 日志',
    targets: ['xorg logs'],
    riskLevel: 'medium', reversible: false,
  },
  'vim-recent-clear': {
    name: '编辑器与数据库历史清除',
    description: '.viminfo / .lesshst / .mysql_history / .psql_history',
    targets: ['editor history'],
    riskLevel: 'medium', reversible: false,
  },
  'tmp-cleanup': {
    name: '/tmp 与 /var/tmp 清除',
    description: '临时目录文件删除',
    targets: ['tmp'],
    osSpecific: 'Linux', riskLevel: 'medium', reversible: false,
  },
  'package-manager-history': {
    name: '包管理器历史清除',
    description: 'apt/dpkg/pip/npm 记录与缓存',
    targets: ['package history'],
    riskLevel: 'medium', reversible: false,
  },
  'zsh-history-clear': {
    name: 'Zsh/Fish 历史清除',
    description: '.zsh_history / fish_history',
    targets: ['zsh history'],
    riskLevel: 'high', reversible: false,
  },
  'ksh-history-clear': {
    name: 'Ksh 历史清除',
    description: '.sh_history',
    targets: ['ksh history'],
    riskLevel: 'high', reversible: false,
  },
  'system-coredump-clear': {
    name: '系统转储清除',
    description: 'coredumpctl purge + /var/crash',
    targets: ['coredump'],
    osSpecific: 'Linux', requiresRoot: true, riskLevel: 'high', reversible: false,
  },
};

/**
 * 清除策略枚举
 * - 'safe'：只清除明确的恶意工件
 * - 'balanced'：清除常见取证痕迹
 * - 'aggressive'：清除所有可能的痕迹（可能破坏系统）
 */
const EVASION_STRATEGIES = {
  safe: {
    description: '安全模式：仅清除已知恶意工件',
    capabilities: [
      'shellhistory-cleanup',
      'browser-history-nuke',
      'artifact-discovery',
    ],
  },
  balanced: {
    description: '平衡模式：清除常见取证痕迹',
    capabilities: [
      'artifact-discovery',
      'shellhistory-cleanup',
      'eventlog-purge-windows',
      'syslog-erase-linux',
      'network-capture-wipe',
      'timestamp-spoofing',
      'browser-history-nuke',
      'dns-arp-flush',
      'amcache-entry-clear',
      'repl-history-clear',
      'wef-inspect',
    ],
  },
  aggressive: {
    description: '激进模式：最大化清除覆盖',
    capabilities: [
      'file-secure-delete',
      'file-metadata-spoof',
      'eventlog-purge-windows',
      'syslog-erase-linux',
      'journal-erase-systemd',
      'network-capture-wipe',
      'proxy-log-cleanup',
      'firewall-log-erase',
      'memory-forensics-anti',
      'swap-wipe',
      'hibernation-file-delete',
      'shellhistory-cleanup',
      'command-audit-disable',
      'browser-history-nuke',
      'timestamp-spoofing',
      'anti-forensics-timeline-desync',
      'eventlog-security',
      'eventlog-system',
      'sysmon-channel-clear',
      'ps-logging-disable',
      'usn-journal-clear',
      'amcache-entry-clear',
      'srum-clear',
      'activities-cache-clear',
      'search-index-clear',
      'wef-inspect',
      'rdp-artifacts-clear',
      'wlan-profile-purge',
      'network-list-clear',
      'dns-arp-flush',
      'clipboard-history-clear',
      'userassist-clear',
      'recentdocs-clear',
      'defender-history-clear',
      'wtmp-erase',
      'btmp-edit',
      'lastlog-erase',
      'journal-coherent-rebuild',
      'rsyslog-remote-disable',
      'journal-upload-disable',
      'auditd-quiet',
      'history-forge',
      'repl-history-clear',
      'ssh-client-artifacts-clear',
      'sudo-log-clear',
      'container-log-clear',
      'wmi-logs-clear',
      'cmd-history-clear',
      'temp-files-cleanup',
      'recycle-bin-empty',
      'prefetch-clear',
      'jumplist-clear',
      'thumbnail-cache-clear',
      'recent-files-clear',
      'usb-history-clear',
      'mru-clear',
      'browser-history-clear',
      'crash-dump-clear',
      'pagefile-clear',
      'timeline-artifacts-clear',
      'cron-logs-clear',
      'kernel-messages-clear',
      'xorg-session-logs-clear',
      'vim-recent-clear',
      'tmp-cleanup',
      'package-manager-history',
      'zsh-history-clear',
      'ksh-history-clear',
      'system-coredump-clear',
    ],
  },
};

/**
 * 反溯源编排器类
 */
class ForensicsEvasionOrchestrator extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = {
      strategy: config.strategy || 'balanced',
      planOnly: config.planOnly === true, // 默认干运行
      auditLog: config.auditLog || null, // 可选的不可篡改审计日志
      ...config,
    };
    this.family = platformFamily(config.platform)
    const Agent = this.family === 'windows' ? WindowsForensicsEvasionAgent : LinuxForensicsEvasionAgent
    this.agent = config.agent || new Agent({ planOnly: this.config.planOnly, shellExecutor: config.shellExecutor })
    this.operationRecords = []
    this.resetOperations()
    this.state = {
      pending: [],
      completed: [],
      failed: [],
    };
  }

  /**
   * 获取当前策略支持的清除能力
   */
  resetOperations() {
    this.operationRecords = []
  }

  setPlatform(value) {
    this.family = platformFamily(value)
    const Agent = this.family === 'windows' ? WindowsForensicsEvasionAgent : LinuxForensicsEvasionAgent
    const executor = this.config.shellExecutor || this.agent?.executor
    this.agent = new Agent({ planOnly: this.config.planOnly, shellExecutor: executor })
  }

  getOperationRecords() {
    return this.operationRecords.map((record) => ({ ...record }))
  }

  getCapabilities(strategy = this.config.strategy) {
    return EVASION_STRATEGIES[strategy]?.capabilities || [];
  }

  /**
   * 获取能力详情
   */
  getCapabilityDetails(capabilityId) {
    return FORENSICS_CAPABILITIES[capabilityId] || null;
  }

  /**
   * 开始清除编排
   * @param {string[]} targetCapabilities - 要执行的清除能力列表
   * @returns {Promise<ForensicsEvasionResult>}
   */
  async orchestrate(targetCapabilities = null) {
    const capabilities = targetCapabilities || this.getCapabilities();
    
    this.emit('start', {
      strategy: this.config.strategy,
      planOnly: this.config.planOnly,
      capabilityCount: capabilities.length,
    });

    const results = [];
    for (const capabilityId of capabilities) {
      try {
        const result = await this.executeCapability(capabilityId);
        if (result.status === 'simulated' || result.status === 'success') {
          results.push(result)
          this.state.completed.push(capabilityId)
          if (result.status === 'success') this._logOperation(capabilityId, result)
        } else {
          const error = result.error || result.stderr || `unsupported status: ${result.status}`
          this.state.failed.push({ capabilityId, error })
          results.push(result)
          this.emit('capability-failed', { capabilityId, result })
        }
      } catch (error) {
        this.state.failed.push({ capabilityId, error: error.message });
        this.emit('error', { capabilityId, error });
      }
    }

    return {
      strategy: this.config.strategy,
      planOnly: this.config.planOnly,
      completed: this.state.completed,
      failed: this.state.failed,
      results,
    };
  }

  /**
   * 执行单个清除能力
   * @private
   */
  async executeCapability(capabilityId, context = {}) {
    const capability = FORENSICS_CAPABILITIES[capabilityId];
    if (!capability) throw new Error(`Unknown capability: ${capabilityId}`);
    this.emit('capability-start', { capabilityId, capability })
    const mapped = FORENSICS_CAPABILITY_MAPS[capabilityId]?.[this.family === 'windows' ? 0 : 1]
    const supportedOs = capability.osSpecific ? capability.osSpecific.toLowerCase().split('/').map((name) => name.trim()) : null
    if (!mapped || (supportedOs && !supportedOs.includes(this.family))) {
      return { capabilityId, status: 'unsupported', planOnly: this.config.planOnly, error: `${capabilityId} 不支持 ${this.family}` }
    }
    if (this.config.planOnly) {
      return { capabilityId, platformCapabilityId: mapped, planOnly: true, status: 'simulated', message: `[DRY RUN] ${capability.name}` }
    }
    this.agent.config.planOnly = false
    this.agent.executor.config.dryRun = false
    const result = await this.agent.executeCapability(mapped, context)
    return { ...result, capabilityId, platformCapabilityId: mapped, status: result.exitCode === 0 ? 'success' : 'failed' }
  }

  _logOperation(capabilityId, result) {
    const entry = { type: 'OPERATION_EXECUTED', timestamp: new Date().toISOString(), data: {
      capabilityId, status: result.status, command: result.command || null,
      reversible: result.reversible === true, reversalCmd: result.reversalCmd || null,
    } }
    this.operationRecords.push(entry)
    this.config.auditLog?.logOperation?.(entry.data)
  }

  /**
   * 验证清除完整性
   * @returns {Promise<ComplianceReport>}
   */
  async verify() {
    return {
      timestamp: new Date().toISOString(),
      completedCapabilities: this.state.completed,
      failedCapabilities: this.state.failed,
      status: this.config.planOnly ? 'not-verified-dry-run'
        : this.state.completed.length === 0 ? 'not-compliant'
          : this.state.failed.length === 0 ? 'executed' : 'partial',
    };
  }
}

export {
  ForensicsEvasionOrchestrator,
  FORENSICS_CAPABILITY_MAPS,
  platformFamily,
  FORENSICS_CAPABILITIES,
  EVASION_STRATEGIES,
};
