/**
 * Windows 反溯源 Agent
 * 
 * 负责 Windows 特定的痕迹清除任务：
 * - EventLog 清除（Application/Security/System）
 * - 临时文件清除（$Recycle.Bin, Temp, Recent）
 * - 浏览器历史清除
 * - MRU 列表清除
 * - 页面文件清除
 * - 注册表痕迹清除
 * 
 * 设计原则：
 * - 权限检查：需要 Admin 权限
 * - 可验证性：每个操作返回成功/失败状态
 * - 恢复友好：记录关键操作便于手动恢复
 */

import { ForensicsPlatformAgent } from './forensics-platform-agent.js';

const WINDOWS_FORENSICS_CAPABILITIES = {
  'eventlog-application': {
    name: 'Application 事件日志清除',
    logName: 'Application',
    command: 'wevtutil cl Application',
    requiresAdmin: true,
    reversible: false,
  },
  'eventlog-security': {
    name: 'Security 事件日志清除',
    logName: 'Security',
    command: 'wevtutil cl Security',
    requiresAdmin: true,
    reversible: false,
  },
  'eventlog-system': {
    name: 'System 事件日志清除',
    logName: 'System',
    command: 'wevtutil cl System',
    requiresAdmin: true,
    reversible: false,
  },
  'recycle-bin-empty': {
    name: 'Recycle Bin 清空',
    paths: ['C:\\$Recycle.Bin'],
    command: 'rd /s /q C:\\$Recycle.Bin 2>nul || true',
    requiresAdmin: false,
    reversible: false,
  },
  'temp-files-cleanup': {
    name: '临时文件清除',
    paths: ['%TEMP%', '%WINDIR%\\Temp'],
    command: 'del /q /s %TEMP%\\* 2>nul & del /q /s %WINDIR%\\Temp\\* 2>nul',
    requiresAdmin: false,
    reversible: false,
  },
  'browser-history-chrome': {
    name: 'Chrome 浏览历史清除',
    paths: ['%LOCALAPPDATA%\\Google\\Chrome\\User Data'],
    command: 'del /q /f /a "%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\History" "%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\Visited Links" "%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\Cookies"',
    requiresAdmin: false,
    reversible: false,
  },
  'browser-history-firefox': {
    name: 'Firefox 浏览历史清除',
    command: 'del /q /f /a "%APPDATA%\\Mozilla\\Firefox\\Profiles\\*\\places.sqlite" "%APPDATA%\\Mozilla\\Firefox\\Profiles\\*\\cookies.sqlite"',
    requiresAdmin: false,
    reversible: false,
  },
  'browser-history-edge': {
    name: 'Edge 浏览历史清除',
    command: 'del /q /f /a "%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\History" "%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\Visited Links" "%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\Cookies"',
    requiresAdmin: false,
    reversible: false,
  },
  'mru-clear': {
    name: 'MRU 列表清除',
    registryPaths: [
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\ComDlg32\\LastVisitedMRU',
    ],
    command: 'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU" /va /f',
    requiresAdmin: false,
    reversible: true,
  },
  'pagefile-clear': {
    name: '页面文件清除',
    command: 'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" /v ClearPageFileAtShutdown /t REG_DWORD /d 1 /f',
    reversalCmd: 'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" /v ClearPageFileAtShutdown /t REG_DWORD /d 0 /f',
    requiresAdmin: true,
    reversible: true,
  },
  'thumbnail-cache-clear': {
    name: '缩略图缓存清除',
    paths: ['%LOCALAPPDATA%\\Microsoft\\Windows\\Explorer'],
    command: 'del /q /s %LOCALAPPDATA%\\Microsoft\\Windows\\Explorer\\thumbcache_*.db',
    requiresAdmin: false,
    reversible: false,
  },
  'prefetch-clear': {
    name: 'Prefetch 清除',
    paths: ['C:\\Windows\\Prefetch'],
    command: 'del /q /s C:\\Windows\\Prefetch\\*.pf',
    requiresAdmin: true,
    reversible: false,
  },
  'jumplist-clear': {
    name: 'JumpList 清除',
    paths: ['%APPDATA%\\Microsoft\\Windows\\Recent\\AutomaticDestinations'],
    command: 'del /q /s %APPDATA%\\Microsoft\\Windows\\Recent\\AutomaticDestinations\\*',
    requiresAdmin: false,
    reversible: false,
  },
  'cmd-history-clear': {
    name: 'CMD 历史清除',
    registryPaths: ['HKCU\\Software\\Microsoft\\Command Processor'],
    command: 'reg delete "HKCU\\Software\\Microsoft\\Command Processor" /v ConCleaner /f',
    requiresAdmin: false,
    reversible: false,
  },
  'powershell-history-clear': {
    name: 'PowerShell 历史清除',
    paths: ['%APPDATA%\\Microsoft\\Windows\\PowerShell\\PSReadline'],
    command: 'del /q %APPDATA%\\Microsoft\\Windows\\PowerShell\\PSReadline\\ConsoleHost_history.txt',
    requiresAdmin: false,
    reversible: false,
  },
  'usb-history-clear': {
    name: 'USB 设备历史清除',
    command: 'reg delete "HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USBSTOR" /f',
    requiresAdmin: true,
    reversible: false,
  },
  'wmi-logs-clear': {
    name: 'WMI 日志清除',
    paths: ['%WINDIR%\\System32\\wbem\\Repository'],
    command: 'wevtutil cl Microsoft-Windows-WMI-Activity/Operational',
    requiresAdmin: true,
    reversible: false,
  },
  'wmi-logs-clear': {
    name: 'WMI 日志清除',
    paths: ['%WINDIR%\\System32\\wbem\\Repository'],
    command: 'wevtutil cl Microsoft-Windows-WMI-Activity/Operational',
    requiresAdmin: true,
    reversible: false,
  },
  'eventlog-extended': {
    name: '扩展事件日志清除',
    command: 'for /f %L in (\'wevtutil el\') do wevtutil cl "%L"',
    requiresAdmin: true, reversible: false,
  },
  'recent-files-clear': {
    name: '最近文件与快捷方式清除',
    command: 'del /q /f /a "%APPDATA%\\Microsoft\\Windows\\Recent\\*"',
    reversible: false,
  },
  'file-secure-delete': {
    name: '指定文件安全删除',
    command: ({ file }) => { if (!file) throw new Error('file-secure-delete 需要 file'); return `cipher /w:"${file}"` },
    reversible: false,
  },
  'file-metadata-spoof': {
    name: '指定文件元数据修改',
    command: ({ file, timestamp }) => { if (!file) throw new Error('file-metadata-spoof 需要 file'); return `powershell.exe -NoProfile -Command "$i=Get-Item -LiteralPath '${file}';$t=[DateTime]'${timestamp || '2000-01-01T00:00:00Z'}';$i.CreationTimeUtc=$t;$i.LastWriteTimeUtc=$t;$i.LastAccessTimeUtc=$t"` },
    reversible: true,
  },
  'network-artifacts-clear': {
    name: '本机网络取证工件清除',
    command: 'del /q /f /s "%LOCALAPPDATA%\\Temp\\*.pcap" "%LOCALAPPDATA%\\Temp\\*.pcapng" "%WINDIR%\\Temp\\*.pcap" "%WINDIR%\\Temp\\*.pcapng"',
    reversible: false,
  },
  'proxy-artifacts-clear': {
    name: '代理缓存与日志清除',
    command: 'del /q /f /s "%LOCALAPPDATA%\\Temp\\*mitmproxy*" "%PROGRAMDATA%\\Squid\\var\\logs\\*"',
    reversible: false,
  },
  'firewall-log-clear': {
    name: 'Windows 防火墙日志清除',
    command: 'netsh advfirewall set allprofiles logging filename "%WINDIR%\\Temp\\purge-firewall-reset.log" & netsh advfirewall set allprofiles logging filename "%WINDIR%\\System32\\LogFiles\\Firewall\\pfirewall.log"',
    requiresAdmin: true, reversible: false,
  },
  'crash-dump-clear': {
    name: '崩溃转储与 WER 工件清除',
    command: 'del /q /f /s "%LOCALAPPDATA%\\CrashDumps\\*" "%PROGRAMDATA%\\Microsoft\\Windows\\WER\\ReportArchive\\*" "%PROGRAMDATA%\\Microsoft\\Windows\\WER\\ReportQueue\\*"',
    reversible: false,
  },
  'hibernation-disable': {
    name: '休眠文件清除',
    command: 'powercfg /hibernate off', reversalCmd: 'powercfg /hibernate on',
    requiresAdmin: true, reversible: true,
  },
  'process-audit-restore': {
    name: '命令行进程审计设置调整',
    command: 'reg delete "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit" /v ProcessCreationIncludeCmdLine_Enabled /f',
    requiresAdmin: true, reversible: false,
  },
  'browser-history-clear': {
    name: '浏览器综合痕迹清除',
    command: 'del /q /f /s "%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\Cache\\*" "%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\Cache\\*"',
    reversible: false,
  },
  'artifact-discovery': {
    name: '本机取证工件盘点',
    command: 'powershell.exe -NoProfile -Command "Get-ChildItem $env:TEMP,$env:LOCALAPPDATA\\CrashDumps -ErrorAction SilentlyContinue | Select-Object -First 200 FullName,Length,LastWriteTimeUtc"',
    reversible: false,
  },
  'timeline-artifacts-clear': {
    name: '时间线辅助工件清除',
    command: 'del /q /f /s "%APPDATA%\\Microsoft\\Windows\\Recent\\*" "%LOCALAPPDATA%\\Microsoft\\Windows\\Explorer\\thumbcache_*.db"',
    reversible: false,
  },
};

class WindowsForensicsEvasionAgent extends ForensicsPlatformAgent {
  constructor(config = {}) {
    super({ requireAdmin: true, ...config }, WINDOWS_FORENSICS_CAPABILITIES, 'windows')
  }
}

export {
  WindowsForensicsEvasionAgent,
  WINDOWS_FORENSICS_CAPABILITIES,
};
