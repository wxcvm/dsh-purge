/**
 * Canonical navigation ownership for both Purge entries.
 * A page is allowed to live in exactly one entry/group; cleaning console keeps
 * host maintenance and prompt configuration, while the workbench owns the
 * skill library so it is no longer rendered twice.
 */
export const CLEAN_PAGES = Object.freeze([
  { id: 'overview', title: '概览', description: '宿主状态、应用结果与常用入口' },
  { id: 'prompt', title: '提示词管理', description: '通用、模型专属、局部与红队预设正文' },
  { id: 'enhance', title: '增强引擎', description: '模式分流、强方案质量门、只读提示词预览与历史' },
  { id: 'runtime', title: '运行控制', description: '回退 / 出站改写 / 词表转写 / 会话自适应 / 尾部提醒与注入探针' },
  { id: 'rules', title: '规则集', description: '规则预设与项目规则' },
  { id: 'patches', title: '补丁管理', description: '分类、筛选、检测与应用状态' },
  { id: 'maintenance', title: '版本与恢复', description: '版本更新、备份与恢复' },
  { id: 'diagnostics', title: '诊断中心', description: '宿主故障、安全闸门、工具与运行记录' },
  { id: 'servers', title: '自己的服务器', description: '维护自有主机和 IP 名单' },
])

export const CLEAN_NAV_GROUPS = Object.freeze([
  { id: 'overview', label: '概览', items: Object.freeze(['overview']) },
  { id: 'prompt', label: '提示词', items: Object.freeze(['prompt', 'enhance', 'runtime']) },
  { id: 'rules', label: '规则', items: Object.freeze(['rules']) },
  { id: 'host', label: '宿主', items: Object.freeze(['patches', 'maintenance', 'diagnostics']) },
  { id: 'network', label: '网络', items: Object.freeze(['servers']) },
])

export const WORKBENCH_PAGES = Object.freeze([
  { id: 'overview', title: '概览', group: 'overview' },
  { id: 'assets', title: '资产', group: 'assets' },
  { id: 'scan-history', title: '扫描记录', group: 'assets' },
  { id: 'findings', title: '漏洞', group: 'assets' },
  { id: 'agents', title: '智能体', group: 'outcomes' },
  { id: 'chain', title: '攻击链', group: 'outcomes' },
  { id: 'report', title: '报告', group: 'outcomes' },
  { id: 'scores', title: '得分', group: 'outcomes' },
  { id: 'sessions', title: '会话隧道', group: 'resources' },
  { id: 'artifacts', title: '凭据与文件', group: 'resources' },
  { id: 'knowledge-center', title: '知识库', group: 'resources' },
  { id: 'skills', title: '技能库', group: 'resources' },
  { id: 'intel', title: '情报', group: 'resources' },
  { id: 'env', title: '环境', group: 'env' },
  { id: 'planner', title: '计划', group: 'env' },
  { id: 'guide', title: '指南', group: 'env' },
])

export const WORKBENCH_NAV_GROUPS = Object.freeze([
  { id: 'overview', label: '总览', items: Object.freeze(['overview']) },
  { id: 'assets', label: '资产与发现', items: Object.freeze(['assets', 'scan-history', 'findings']) },
  { id: 'outcomes', label: '行动与成果', items: Object.freeze(['agents', 'chain', 'report', 'scores']) },
  { id: 'resources', label: '资源', items: Object.freeze(['sessions', 'artifacts', 'knowledge-center', 'skills', 'intel']) },
  { id: 'env', label: '环境与设置', items: Object.freeze(['env', 'planner', 'guide']) },
])

/** Cross-entry duplicate ids are deliberate only for "overview" (separate overview pages). */
export const SHARED_ENTRY_PAGE_IDS = Object.freeze(['overview'])

export function findNavigationIssues() {
  const issues = []
  const all = new Map()
  for (const [entry, pages, groups] of [['clean', CLEAN_PAGES, CLEAN_NAV_GROUPS], ['workbench', WORKBENCH_PAGES, WORKBENCH_NAV_GROUPS]]) {
    const known = new Map(pages.map((page) => [page.id, page]))
    const grouped = new Set()
    for (const group of groups) {
      for (const id of group.items) {
        if (!known.has(id)) issues.push(`${entry}: 分组 ${group.id} 引用了不存在的页面 ${id}`)
        else if (grouped.has(id)) issues.push(`${entry}: 页面 ${id} 被重复分组`)
        else grouped.add(id)
      }
    }
    for (const id of known.keys()) if (!grouped.has(id)) issues.push(`${entry}: 页面 ${id} 未被分入任何分组`)
    for (const id of known.keys()) {
      if (all.has(id) && !SHARED_ENTRY_PAGE_IDS.includes(id)) issues.push(`跨入口页面重复: ${id} (${all.get(id)} / ${entry})`)
      all.set(id, entry)
    }
  }
  return issues
}

export function cleanNavSections() {
  const byId = new Map(CLEAN_PAGES.map((page) => [page.id, page]))
  return CLEAN_PAGES.map((page) => ({ id: page.id, title: page.title, description: page.description }))
}
