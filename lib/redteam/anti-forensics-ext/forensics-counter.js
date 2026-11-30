/**
 * 取证工具对抗分析（Phase 5.2 / M5.2.2）
 *
 * 两件事：
 *   1. `analyzeExposure`：对**调用方提供的**进程名/文件路径做只读匹配，判断
 *      当前环境是否出现常见取证工具的痕迹或镜像/转储文件；
 *   2. `planCounter`：按发现给出方向性处置建议。
 *
 * 纯函数：不扫描磁盘、不枚举进程、不联网；不声称"已对抗成功"。
 */

const TOOL_PATTERNS = Object.freeze([
  { tool: 'volatility', pattern: /(?:^|[\\/])vol(?:atility)?(?:\.py|\.exe)?$/i },
  { tool: 'winpmem', pattern: /winpmem/i },
  { tool: 'dumpit', pattern: /dumpit/i },
  { tool: 'avml', pattern: /(?:^|[\\/])avml(?:\.exe)?$/i },
  { tool: 'autopsy', pattern: /autopsy/i },
  { tool: 'sleuthkit', pattern: /(?:^|[\\/])(?:fls|icat|blkls|mmls|fsstat)(?:\.exe)?$/i },
  { tool: 'plaso', pattern: /(?:log2timeline|psort|plaso)/i },
  { tool: 'kape', pattern: /(?:^|[\\/])kape(?:\.exe)?$/i },
  { tool: 'velociraptor', pattern: /velociraptor/i },
  { tool: 'ftk', pattern: /(?:^|[\\/])ftk(?:imager)?(?:\.exe)?$/i },
  { tool: 'dc3dd', pattern: /dc3dd/i },
  { tool: 'dd', pattern: /(?:^|[\\/])dd(?:\.exe)?$/i },
])

const IMAGE_EXTENSIONS = Object.freeze(['.raw', '.vmem', '.dmp', '.e01', '.dd', '.aff4', '.vhd', '.vmdk', '.pcap', '.pcapng', '.hive', '.evtx'])

/** 列出已知取证工具。 */
export function listForensicTools() {
  return TOOL_PATTERNS.map((entry) => entry.tool)
}

function basenameOf(path) {
  const text = String(path || '')
  const parts = text.split(/[\\/]/)
  return parts[parts.length - 1] || text
}

/**
 * 分析暴露面（只读匹配调用方给的数据）。
 *
 * @param {{processes?: string[], files?: string[]}} [input]
 * @returns {{schemaVersion: number, findings: object[], summary: object, score: number}}
 */
export function analyzeExposure(input = {}) {
  const processes = Array.isArray(input.processes) ? input.processes.map(String) : []
  const files = Array.isArray(input.files) ? input.files.map(String) : []
  const findings = []

  for (const process of processes) {
    // 取第一个空白分隔的 token 当可执行名，忽略后续参数
    const candidate = String(process).trim().split(/\s+/)[0] || ''
    const name = basenameOf(candidate)
    for (const entry of TOOL_PATTERNS) {
      if (!entry.pattern.test(candidate) && !entry.pattern.test(name)) continue
      findings.push({ kind: 'tool-process', tool: entry.tool, value: process })
      break
    }
  }

  for (const file of files) {
    const lower = file.toLowerCase()
    const extension = IMAGE_EXTENSIONS.find((ext) => lower.endsWith(ext))
    if (extension) findings.push({ kind: 'image-or-dump', extension, value: file })
  }

  const byKind = findings.reduce((acc, finding) => {
    acc[finding.kind] = (acc[finding.kind] || 0) + 1
    return acc
  }, {})

  const score = Math.max(0, 100 - findings.length * 15)
  return {
    schemaVersion: 1,
    findings,
    summary: { processes: processes.length, files: files.length, findings: findings.length, byKind },
    score,
  }
}

const ACTIONS = Object.freeze({
  'tool-process': [
    '先确认该进程的采集范围与权限，再决定是否继续操作',
    '记录进程名、启动时间与命令行，作为后续时间线的一部分',
    '避免在采集进程运行期间改动它正在读取的文件',
  ],
  'image-or-dump': [
    '镜像/转储可能已包含改动前状态，删除目标文件不等于清除镜像内的副本',
    '评估保留与删除的取证价值，不要默认"删掉就没了"',
    '记录文件的创建时间与大小，避免自身操作改变时间线',
  ],
})

/**
 * 按发现给出处置建议。
 * @param {{findings: object[]}} input
 */
export function planCounter(input = {}) {
  const findings = Array.isArray(input.findings) ? input.findings : []
  const steps = []
  const seen = new Set()
  for (const finding of findings) {
    if (!finding || typeof finding !== 'object') continue
    const kind = String(finding.kind || '')
    if (seen.has(kind)) continue
    seen.add(kind)
    steps.push({
      kind,
      actions: [...(ACTIONS[kind] || [])],
      evidence: finding.value === undefined ? '' : String(finding.value),
    })
  }
  return {
    schemaVersion: 1,
    steps,
    note: '方向性建议：未连接目标环境，未验证处置效果；镜像与远端副本不在本模块处理范围内',
  }
}
