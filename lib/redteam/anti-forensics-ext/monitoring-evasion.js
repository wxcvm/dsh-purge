/**
 * 安全监控规避规划（Phase 5.2 / M5.2.3）
 *
 * 知识型规划：列出常见监控面的遥测项与"已知缺口"，按缺口给出**方向性**动作，
 * 并明确标注"未验证"。不执行命令、不碰 EDR、不改系统配置。
 *
 * 与反溯源 Agent 的分工：
 *   - Agent 负责具体清除命令（已有 shell-executor 执行链）；
 *   - 本模块只回答"这个监控面看什么、缺什么、该注意什么"。
 */

export const MONITORING_CONTROLS = Object.freeze([
  {
    id: 'windows-sysmon',
    name: 'Sysmon',
    platform: 'windows',
    telemetry: ['process_create', 'network_connect', 'image_load', 'file_create', 'registry_set'],
    gaps: ['进程父子链', '命令行参数', '映像加载路径', 'DNS 查询'],
    actions: ['避免从临时目录直接执行', '命令行不携带敏感串', '注意父子进程不匹配'],
    risk: 'high',
  },
  {
    id: 'windows-eventlog',
    name: 'Windows 安全日志',
    platform: 'windows',
    telemetry: ['4624_logon', '4625_logon_fail', '4688_process', '4672_special_privilege', '7045_service_install'],
    gaps: ['登录类型与来源', '服务安装记录', '特权分配'],
    actions: ['减少新服务/驱动的安装', '注意登录类型与来源一致性'],
    risk: 'high',
  },
  {
    id: 'windows-edr-hooks',
    name: 'EDR 用户态钩子',
    platform: 'windows',
    telemetry: ['ntdll_hooks', 'api_call_sequence', 'memory_scan'],
    gaps: ['直接/间接系统调用', '内存区域属性', '未签名模块加载'],
    actions: ['注意 RWX 内存与未签名模块', '关注钩子覆盖的 API 序列'],
    risk: 'critical',
  },
  {
    id: 'windows-amSI-etw',
    name: 'AMSI / ETW',
    platform: 'windows',
    telemetry: ['amsi_scan', 'etw_provider_events', 'script_block'],
    gaps: ['脚本块内容', 'provider 注册与注销'],
    actions: ['注意脚本块记录', '关注 provider 变更的可观测性'],
    risk: 'high',
  },
  {
    id: 'linux-auditd',
    name: 'auditd',
    platform: 'linux',
    telemetry: ['execve', 'connect', 'openat', 'setuid'],
    gaps: ['完整命令行', 'socket 目标', 'fd 路径'],
    actions: ['注意 execve 参数与 socket 目标', '关注 setuid 调用'],
    risk: 'high',
  },
  {
    id: 'linux-journald',
    name: 'journald / syslog',
    platform: 'linux',
    telemetry: ['auth_log', 'sudo_log', 'cron_log', 'kernel_log'],
    gaps: ['认证来源', 'sudo 命令', '定时任务变更'],
    actions: ['注意 sudo 与 cron 的记录点', '关注认证失败与成功配对'],
    risk: 'medium',
  },
  {
    id: 'linux-ebpf',
    name: 'eBPF 运行时（falco/tetragon）',
    platform: 'linux',
    telemetry: ['process_exec', 'file_open', 'network_connect', 'capability_use'],
    gaps: ['内核态可见性高', '容器边界事件'],
    actions: ['注意容器内异常 exec 与敏感文件打开', '关注 capability 使用'],
    risk: 'critical',
  },
  {
    id: 'linux-history',
    name: 'Shell 历史',
    platform: 'linux',
    telemetry: ['bash_history', 'zsh_history', 'psql_history'],
    gaps: ['临时会话可能未落盘', '多行命令合并'],
    actions: ['注意交互式会话的落盘时机', '关注历史文件时间戳一致性'],
    risk: 'low',
  },
])

/** 列出监控面。 */
export function listControls(filter = {}) {
  const platform = filter.platform ? String(filter.platform).toLowerCase() : null
  return MONITORING_CONTROLS
    .filter((control) => !platform || control.platform === platform)
    .map((control) => ({ ...control, telemetry: [...control.telemetry], gaps: [...control.gaps], actions: [...control.actions] }))
}

/**
 * 生成规避规划。
 *
 * @param {{platform?: 'windows'|'linux', controls?: string[], objective?: string}} [input]
 * @returns {{schemaVersion: number, platform: string, items: object[], coverage: object, note: string}}
 */
export function planEvasion(input = {}) {
  const platform = input.platform ? String(input.platform).toLowerCase() : null
  if (platform && platform !== 'windows' && platform !== 'linux') throw new Error('unsupported platform: ' + platform)

  const explicit = Array.isArray(input.controls) ? input.controls.map(String) : []
  const known = new Set(MONITORING_CONTROLS.map((control) => control.id))
  for (const id of explicit) {
    if (!known.has(id)) throw new Error('unknown control: ' + id)
  }

  const selected = MONITORING_CONTROLS.filter((control) => {
    if (explicit.length) return explicit.includes(control.id)
    return !platform || control.platform === platform
  })

  const items = selected.map((control) => ({
    id: control.id,
    name: control.name,
    platform: control.platform,
    telemetry: [...control.telemetry],
    gaps: [...control.gaps],
    actions: [...control.actions],
    risk: control.risk,
    verification: 'not-verified',
  }))

  const coverage = {
    controls: items.length,
    byRisk: items.reduce((acc, item) => {
      acc[item.risk] = (acc[item.risk] || 0) + 1
      return acc
    }, {}),
    critical: items.filter((item) => item.risk === 'critical').length,
  }

  return {
    schemaVersion: 1,
    platform: platform || 'all',
    items,
    coverage,
    note: '知识型规划：未连接任何监控系统，未验证规避效果；实际行为与遥测覆盖以目标环境为准',
  }
}
