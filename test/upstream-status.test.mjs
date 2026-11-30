import test from 'node:test'
import assert from 'node:assert/strict'
import { checkUpstreams, compareVersions, githubUpstreamRequest } from '../lib/upstream-status.js'
import { manualGithubRequest } from '../scripts/check-upstream-updates.mjs'

const sha = 'a'.repeat(40)
const request = async url => url.includes('/commits/') ? { sha }
  : url.includes('/releases?') ? [{ tag_name: 'irrelevant', draft: false }, { tag_name: 'dsh-v0.2.2-rc.2', draft: false }, { tag_name: 'dsh-v0.2.2-rc.3', draft: false, prerelease: true }]
    : { default_branch: 'master' }

test('prerelease comparisons distinguish rc.2, rc.3 and stable, invalid versions stay unknown', () => {
  assert.equal(compareVersions('0.2.2-rc.2', '0.2.2-rc.3'), -1)
  assert.equal(compareVersions('0.2.2-rc.3', '0.2.2'), -1)
  assert.equal(compareVersions('0.2.2-rc.3', '0.2.2-rc.3'), 0)
  assert.equal(compareVersions('0.2.2-rc.10', '0.2.2-rc.3'), 1)
  assert.equal(compareVersions('', '0.2.2-rc.3'), null)
})

test('upstream observations preserve local incorporation, official prereleases and read-only separation', async () => {
  const r = await checkUpstreams({ request, localHostVersion: '0.2.2-rc.3', containsCommit: () => true })
  assert.equal(r.ok, true)
  assert.equal(r.sources[0].headIncludedInLocalHistory, true)
  assert.equal(r.sources[2].releaseUpdateAvailable, false)
  assert.equal(r.sources[2].latestRelease.prerelease, true)
  assert.equal(r.autoInstall, false)
  assert.equal(r.sourceSwitch, false)
})

test('errors and missing baselines never become false up-to-date results or leak error bodies', async () => {
  const r = await checkUpstreams({ request: async url => {
    if (url.includes('YuJunZhiXue')) { const e = new Error('PRIVATE_TOKEN'); e.status = 404; throw e }
    return request(url)
  } })
  assert.equal(r.ok, true, 'historical reference failure is reported but primary sources are independent')
  assert.equal(r.sources[1].status, 'unavailable')
  assert.equal(r.sources[1].updateAvailable, null)
  assert.equal(r.sources[0].unincorporatedHead, null)
  assert.equal(r.sources[2].releaseUpdateAvailable, null)
  assert.ok(!JSON.stringify(r).includes('PRIVATE_TOKEN'))
  const failed = await checkUpstreams({ request: async () => { throw new Error('network') } })
  assert.equal(failed.ok, false)
})

test('upstream transport rejects non-GitHub targets before making requests', async () => {
  await assert.rejects(githubUpstreamRequest()('https://example.invalid/'), /unexpected upstream/)
})

test('public Git observations avoid API quotas and distinguish tags from published releases', async () => {
  const r = await checkUpstreams({ localHostVersion: '0.2.2-rc.3', containsCommit: () => true,
    observePublic: async () => ({ head: sha, branch: 'master', tags: ['dsh-v0.2.2-rc.2', 'dsh-v0.2.2-rc.3'] }),
    request: async () => { const e = new Error('rate limited'); e.status = 403; throw e },
  })
  assert.equal(r.ok, true)
  assert.equal(r.sources[2].transport, 'public-git-refs')
  assert.equal(r.sources[2].latestTag.version, '0.2.2-rc.3')
  assert.equal(r.sources[2].latestRelease, undefined)
  assert.equal(r.sources[2].tagUpdateAvailable, false)
  assert.equal(r.sources[1].status, 'unavailable')
})

test('maintained reference is observed independently without changing required sources or update policy', async () => {
  const head = 'b'.repeat(40)
  const r = await checkUpstreams({ request: async url => {
    if (url.includes('CallMeGuLab/dsh-purge-safe')) {
      return url.includes('/commits/') ? { sha: head } : { default_branch: 'main' }
    }
    return request(url)
  }, containsCommit: value => value === head ? false : true })
  const reference = r.sources.find(row => row.id === 'maintained-reference')
  assert.equal(reference.repository, 'CallMeGuLab/dsh-purge-safe')
  assert.equal(reference.branch, 'main')
  assert.equal(reference.head, head)
  assert.equal(reference.unincorporatedHead, true)
  assert.equal(r.autoInstall, false)
  assert.equal(r.sourceSwitch, false)
  const unavailable = await checkUpstreams({ request: async url => {
    if (url.includes('CallMeGuLab')) throw Object.assign(Error('unavailable'), { status: 404 })
    return request(url)
  } })
  assert.equal(unavailable.ok, true)
  assert.equal(unavailable.sources.find(row => row.id === 'maintained-reference').status, 'unavailable')
})

test('maintained references separate branch histories, a published Release and identical trees', async () => {
  const def = 'b'.repeat(40), maint = 'c'.repeat(40), archive = 'd'.repeat(40), tag = 'e'.repeat(40)
  const treeMain = 'f'.repeat(40), treeRelease = '1'.repeat(40), treeArchive = '2'.repeat(40)
  const tagObject = '3'.repeat(40)
  const prefix = 'https://api.github.com/repos/CallMeGuLab/dsh-purge-safe'
  const urls = []
  const found = await checkUpstreams({ inspectBranches: true, containsCommit: () => false,
    request: async url => {
      if (!url.startsWith(prefix)) return request(url)
      urls.push(url)
      const tail = url.slice(prefix.length)
      if (!tail) return { default_branch: 'main' }
      if (tail === '/commits/main') return { sha: def, commit: { tree: { sha: treeMain } } }
      if (tail === '/branches?per_page=100&page=1') return [
        { name: 'main', commit: { sha: def } },
        { name: '2.0.2', commit: { sha: maint } },
        { name: 'release/mirror', commit: { sha: maint } },
        { name: 'archive', commit: { sha: archive } },
      ]
      if (tail === '/releases/latest') return {
        tag_name: 'v2.0.2', draft: false, prerelease: false, published_at: '2026-11-22T08:37:04Z',
      }
      if (tail === '/git/ref/tags/v2.0.2') return { object: { type: 'tag', sha: tagObject } }
      if (tail === '/git/tags/' + tagObject) return { object: { type: 'commit', sha: tag } }
      if (tail === '/git/commits/' + maint) return { sha: maint, tree: { sha: treeRelease } }
      if (tail === '/git/commits/' + tag) return { sha: tag, tree: { sha: treeRelease } }
      if (tail === '/git/commits/' + archive) return { sha: archive, tree: { sha: treeArchive } }
      if (tail === '/compare/' + def + '...' + maint) return { status: 'diverged', ahead_by: 3, behind_by: 8 }
      if (tail === '/compare/' + def + '...' + archive) {
        throw Object.assign(new Error('private upstream text'), { status: 404, code: 'UPSTREAM_NO_COMMON_ANCESTOR' })
      }
      throw new Error('Unexpected path: ' + tail)
    } })
  const ref = found.sources.find(source => source.id === 'maintained-reference')
  assert.equal(ref.status, 'observed')
  assert.equal(ref.refs.branchStatus, 'observed')
  assert.equal(ref.refs.releaseStatus, 'observed')
  assert.deepEqual(ref.refs.branches.map(branch => [branch.name, branch.isDefault, branch.historyToDefault.relation, branch.sameTreeAsLatestRelease]), [
    ['main', true, 'identical', false], ['2.0.2', false, 'diverged', true],
    ['release/mirror', false, 'diverged', true], ['archive', false, 'unrelated', false],
  ])
  assert.equal(ref.refs.latestRelease.head, tag)
  assert.deepEqual(ref.refs.equivalentTrees, [{ tree: treeRelease, refs: [
    { kind: 'branch', name: '2.0.2' }, { kind: 'branch', name: 'release/mirror' }, { kind: 'release', name: 'v2.0.2' },
  ] }])
  assert.equal(urls.filter(url => url.endsWith('/git/commits/' + maint)).length, 1)
  assert.equal(urls.filter(url => url.endsWith('/compare/' + def + '...' + maint)).length, 1)
  assert.equal(found.autoInstall, false)
  assert.equal(found.sourceSwitch, false)
  assert.ok(!JSON.stringify(found).includes('private upstream text'))
})

test('manual branch pagination retains observed heads when a later page fails', async () => {
  const prefix = 'https://api.github.com/repos/CallMeGuLab/dsh-purge-safe'
  const calls = []
  const result = await checkUpstreams({ inspectBranches: true, request: async url => {
    if (!url.startsWith(prefix)) return request(url)
    calls.push(url)
    const tail = url.slice(prefix.length)
    if (!tail) return { default_branch: 'main' }
    if (tail === '/commits/main') return { sha, commit: { tree: { sha: 'b'.repeat(40) } } }
    if (tail === '/branches?per_page=100&page=1') return Array.from({ length: 100 }, (_, i) => ({
      name: i === 0 ? 'main' : 'branch-' + i, commit: { sha },
    }))
    throw Object.assign(new Error('rate limit'), { status: 403 })
  } })
  const source = result.sources.find(r => r.id === 'maintained-reference')
  assert.equal(result.ok, true)
  assert.equal(source.status, 'observed')
  assert.equal(source.refs.branchStatus, 'partial')
  assert.equal(source.refs.releaseStatus, 'unavailable')
  assert.equal(source.refs.branches.length, 100)
  assert.ok(calls.some(url => url.endsWith('page=2')))
  assert.equal(source.refs.latestRelease, null)
})

test('ordinary in-app status does not add branch or Release requests for the maintained reference', async () => {
  const urls = []
  const result = await checkUpstreams({ request: async url => { urls.push(url); return request(url) } })
  const source = result.sources.find(r => r.id === 'maintained-reference')
  assert.equal(source.refs, undefined)
  assert.equal(urls.filter(url => url.includes('CallMeGuLab/dsh-purge-safe')).length, 2)
})

test('manual status can recover a throttled public observation with read-only GitHub CLI', async () => {
  const paths = []
  let direct = 0
  const prefix = 'https://api.github.com/repos/CallMeGuLab/dsh-purge-safe'
  const raw = 'private raw detail'
  const cliRequest = manualGithubRequest(async () => {
    direct++
    throw Object.assign(new Error('rate limited'), { status: 403 })
  }, async (bin, args, opts) => {
    assert.equal(bin, 'gh')
    assert.deepEqual(args.slice(0, 5), ['api', '--hostname', 'github.com', '--method', 'GET'])
    assert.equal(opts.env.GH_PROMPT_DISABLED, '1')
    paths.push(args[5])
    if (args[5].includes('/compare/')) throw Object.assign(new Error('not found'), {
      stdout: JSON.stringify({ message: 'No common ancestor between pinned commits: ' + raw }),
      stderr: 'gh: Not Found (HTTP 404)',
    })
    return { stdout: JSON.stringify({ default_branch: 'main' }) }
  })
  assert.deepEqual(await cliRequest(prefix), { default_branch: 'main' })
  const blob = 'c'.repeat(40)
  await assert.rejects(cliRequest(prefix + '/compare/' + sha + '...' + blob), error => {
    assert.equal(error.status, 404)
    assert.equal(error.code, 'UPSTREAM_NO_COMMON_ANCESTOR')
    assert.ok(!error.message.includes(raw))
    return true
  })
  await assert.rejects(cliRequest('https://example.invalid/repo'), /unexpected upstream endpoint/)
  assert.equal(direct, 1)
  assert.equal(paths.length, 2)
})
