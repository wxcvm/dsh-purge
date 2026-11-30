/** Read-only upstream observations, separate from installing the fork's update channel. */
import { requestTextWithProxy } from './redteam/proxy-network.js'

export const UPSTREAMS = Object.freeze([
  { id: 'original-plugin', repository: 'mmparko/dsh-purge', required: true },
  { id: 'previous-reference', repository: 'YuJunZhiXue/dsh-purge', required: false },
  { id: 'official-host', repository: 'deepseek-ai/deepseek-harness', required: true, releasePrefix: 'dsh-v' },
  { id: 'maintained-reference', repository: 'CallMeGuLab/dsh-purge-safe', required: false },
])

export function compareVersions(left, right) {
  const parse = value => String(value || '').replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([\da-zA-Z.-]+))?$/)
  const a = parse(left), b = parse(right)
  if (!a || !b) return null
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Math.sign(Number(a[i]) - Number(b[i]))
  if (!a[4] || !b[4]) return a[4] === b[4] ? 0 : a[4] ? -1 : 1
  const x = a[4].split('.'), y = b[4].split('.')
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === y[i]) continue
    if (x[i] === undefined || y[i] === undefined) return x[i] === undefined ? -1 : 1
    const nx = /^\d+$/.test(x[i]), ny = /^\d+$/.test(y[i])
    if (nx && ny) return Math.sign(Number(x[i]) - Number(y[i]))
    if (nx !== ny) return nx ? -1 : 1
    return x[i] < y[i] ? -1 : 1
  }
  return 0
}

export function githubUpstreamError(status, url, body) {
  const error = new Error('upstream request failed')
  error.status = status
  if (status === 404 && /\/compare\/[a-f\d]{40}\.\.\.[a-f\d]{40}$/i.test(new URL(url).pathname)) {
    try {
      if (/^No common ancestor\b/i.test(JSON.parse(body)?.message || '')) error.code = 'UPSTREAM_NO_COMMON_ANCESTOR'
    } catch { /* Never expose the response body. */ }
  }
  return error
}

export function githubUpstreamRequest(proxy = null) {
  return async url => {
    const target = new URL(url)
    if (target.origin !== 'https://api.github.com' || target.username || target.password) throw new Error('unexpected upstream endpoint')
    const result = await requestTextWithProxy(target, { timeout: 12000,
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-purge-upstream-check' } }, proxy)
    if (result.statusCode !== 200) {
      throw githubUpstreamError(result.statusCode, url, result.body)
    }
    return JSON.parse(result.body)
  }
}

const objectId = value => typeof value === 'string' && /^[a-f\d]{40}$/i.test(value) ? value.toLowerCase() : null

// Only the manual inspection requests the extra public metadata; no background
// status timer, update channel or installation target is coupled to it.
async function inspectMaintainedRefs(request, base, defaultBranch, defaultCommit) {
  const defaultHead = objectId(defaultCommit.sha)
  const ids = new Map([[defaultBranch, defaultHead]])
  let branchStatus = 'observed'
  for (let page = 1; ; page++) {
    let listed
    try {
      listed = await request(base + '/branches?per_page=100&page=' + page)
      if (!Array.isArray(listed)) throw new Error('invalid branches')
    } catch {
      branchStatus = page === 1 ? 'unavailable' : 'partial'
      break
    }
    const before = ids.size
    for (const row of listed) {
      const name = row?.name, head = objectId(row?.commit?.sha)
      if (typeof name !== 'string' || !name || !head || (ids.has(name) && ids.get(name) !== head)) {
        branchStatus = 'partial'
        continue
      }
      ids.set(name, head)
    }
    if (listed.length < 100) break
    if (ids.size === before) { branchStatus = 'partial'; break }
  }

  const trees = new Map()
  const defaultTree = objectId(defaultCommit.commit?.tree?.sha)
  if (defaultTree) trees.set(defaultHead, Promise.resolve(defaultTree))
  const comparisons = new Map()
  function tree(head) {
    if (!trees.has(head)) trees.set(head, request(base + '/git/commits/' + head)
      .then(row => objectId(row.sha) === head ? objectId(row.tree?.sha) : null).catch(() => null))
    return trees.get(head)
  }
  function history(head) {
    if (head === defaultHead) return Promise.resolve({ relation: 'identical', ahead: 0, behind: 0 })
    if (!comparisons.has(head)) comparisons.set(head, request(base + '/compare/' + defaultHead + '...' + head)
      .then(row => ['ahead', 'behind', 'diverged', 'identical'].includes(row.status) &&
        Number.isSafeInteger(row.ahead_by) && row.ahead_by >= 0 && Number.isSafeInteger(row.behind_by) && row.behind_by >= 0
        ? { relation: row.status, ahead: row.ahead_by, behind: row.behind_by }
        : { relation: 'unknown', ahead: null, behind: null })
      .catch(error => ({ relation: error?.code === 'UPSTREAM_NO_COMMON_ANCESTOR' ? 'unrelated' : 'unknown', ahead: null, behind: null })))
    return comparisons.get(head)
  }

  let latestRelease = null, releaseStatus = 'unavailable'
  try {
    const release = await request(base + '/releases/latest')
    if (release?.draft === false && release.prerelease === false &&
      typeof release.tag_name === 'string' && release.tag_name && typeof release.published_at === 'string') {
      latestRelease = { tag: release.tag_name, publishedAt: release.published_at, head: null, tree: null }
      releaseStatus = 'partial'
    }
  } catch {
    // GitHub returns 404 here for a public repository with no stable latest Release.
    // Keep this an unverified observation rather than declaring that no release exists.
  }
  if (latestRelease) {
    try {
      let ref = (await request(base + '/git/ref/tags/' + encodeURIComponent(latestRelease.tag))).object
      const visited = new Set()
      while (ref?.type === 'tag') {
        const id = objectId(ref.sha)
        if (!id || visited.has(id)) throw new Error('invalid tag chain')
        visited.add(id)
        ref = (await request(base + '/git/tags/' + id)).object
      }
      latestRelease.head = ref?.type === 'commit' ? objectId(ref.sha) : null
      if (latestRelease.head) latestRelease.tree = await tree(latestRelease.head)
      if (latestRelease.tree) releaseStatus = 'observed'
    } catch { /* Keep the Release identity even if the tag cannot be resolved. */ }
  }

  const branches = []
  // Bound network concurrency when inspecting a repo with many branches.
  const entries = [...ids]
  for (let i = 0; i < entries.length; i += 4) {
    branches.push(...await Promise.all(entries.slice(i, i + 4).map(async ([name, head]) => {
      const [treeId, historyToDefault] = await Promise.all([tree(head), history(head)])
      return {
        name, head, tree: treeId, isDefault: name === defaultBranch, historyToDefault,
        sameTreeAsLatestRelease: treeId && latestRelease?.tree ? treeId === latestRelease.tree : null,
      }
    })))
  }

  if (branchStatus === 'observed' && branches.some(row => !row.tree || row.historyToDefault.relation === 'unknown')) branchStatus = 'partial'
  const groupByTree = new Map()
  function add(treeId, kind, name) {
    if (!treeId) return
    if (!groupByTree.has(treeId)) groupByTree.set(treeId, [])
    groupByTree.get(treeId).push({ kind, name })
  }
  for (const branch of branches) add(branch.tree, 'branch', branch.name)
  add(latestRelease?.tree, 'release', latestRelease?.tag)
  const equivalentTrees = [...groupByTree].filter(([, refs]) => refs.length > 1)
    .map(([treeId, refs]) => ({ tree: treeId, refs }))
  return { branchStatus, releaseStatus, branches, latestRelease, equivalentTrees,
    note: 'History compares pinned commits. Equal trees deduplicate source content, not releases or adoption.' }
}

export async function checkUpstreams({ request = githubUpstreamRequest(), localHostVersion = '', containsCommit = () => null,
  observePublic, inspectBranches = false } = {}) {
  const sources = await Promise.all(UPSTREAMS.map(async source => {
    try {
      if (source.required && observePublic) {
        try {
          const observed = await observePublic(source)
          const row = { ...source, status: 'observed', transport: 'public-git-refs', branch: observed.branch,
            head: observed.head, url: 'https://github.com/' + source.repository, observedAt: new Date().toISOString() }
          if (source.releasePrefix) {
            const tag = observed.tags.filter(t => t.startsWith(source.releasePrefix) && compareVersions(t.slice(source.releasePrefix.length), t.slice(source.releasePrefix.length)) !== null)
              .sort((a, b) => compareVersions(b.slice(source.releasePrefix.length), a.slice(source.releasePrefix.length)))[0]
            row.latestTag = tag ? { tag, version: tag.slice(source.releasePrefix.length) } : null
            const comparison = compareVersions(localHostVersion, row.latestTag?.version)
            row.tagUpdateAvailable = comparison === null ? null : comparison < 0
            row.localHostVersion = localHostVersion || null
            row.note = 'Public tags observed without API rate limits; GitHub Release publication/assets not verified.'
          } else {
            const included = await containsCommit(observed.head)
            row.headIncludedInLocalHistory = typeof included === 'boolean' ? included : null
            row.unincorporatedHead = typeof included === 'boolean' ? !included : null
          }
          return row
        } catch { /* API remains a fallback; neither transport failure means up-to-date. */ }
      }
      const base = 'https://api.github.com/repos/' + source.repository
      const metadata = await request(base)
      if (typeof metadata.default_branch !== 'string' || !metadata.default_branch) throw new Error('invalid repository metadata')
      const head = await request(base + '/commits/' + encodeURIComponent(metadata.default_branch))
      if (!/^[a-f\d]{40}$/i.test(head.sha || '')) throw new Error('invalid upstream commit')
      const row = { ...source, status: 'observed', branch: metadata.default_branch, head: head.sha,
        url: 'https://github.com/' + source.repository, observedAt: new Date().toISOString() }
      if (source.releasePrefix) {
        const releases = await request(base + '/releases?per_page=20')
        if (!Array.isArray(releases)) throw new Error('invalid releases')
        const latest = releases.filter(r => !r.draft && typeof r.tag_name === 'string' && r.tag_name.startsWith(source.releasePrefix)
          && compareVersions(r.tag_name.slice(source.releasePrefix.length), r.tag_name.slice(source.releasePrefix.length)) !== null)
          .sort((a, b) => compareVersions(b.tag_name.slice(source.releasePrefix.length), a.tag_name.slice(source.releasePrefix.length)))[0]
        row.latestRelease = latest ? { tag: latest.tag_name, version: latest.tag_name.slice(source.releasePrefix.length), prerelease: !!latest.prerelease } : null
        const comparison = compareVersions(localHostVersion, row.latestRelease?.version)
        row.releaseUpdateAvailable = comparison === null ? null : comparison < 0
        row.localHostVersion = localHostVersion || null
        row.note = 'Release comparison includes prereleases; branch head is a separate observation, not a claim that unreleased code is installed.'
      } else {
        const included = await containsCommit(head.sha)
        row.headIncludedInLocalHistory = typeof included === 'boolean' ? included : null
        row.unincorporatedHead = typeof included === 'boolean' ? !included : null
        if (inspectBranches && source.id === 'maintained-reference') {
          row.refs = await inspectMaintainedRefs(request, base, row.branch, head)
        }
      }
      return row
    } catch (error) {
      return { ...source, status: 'unavailable', httpStatus: Number(error?.status) || null,
        code: /^[A-Z_\d]{1,40}$/.test(error?.code || '') ? error.code : 'UPSTREAM_UNAVAILABLE',
        updateAvailable: null, note: 'Unavailable is unknown, never up-to-date. No installation or source switch performed.' }
    }
  }))
  return { schemaVersion: 1, mode: 'read-only', ok: sources.filter(s => s.required).every(s => s.status === 'observed'),
    sources, autoInstall: false, sourceSwitch: false }
}
