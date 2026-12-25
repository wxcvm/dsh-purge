/**
 * Cross-file truth checks for the published project contract.
 *
 * Keep this focused on facts that have drifted repeatedly: runtime versions,
 * lockfile root metadata, supported host range, and CI setup assumptions.
 * Historical release notes and docs/internal snapshots are intentionally not
 * rewritten or checked here.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import semver from 'semver'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const READMES = ['README.md', 'README.en.md', 'README.ja.md']
const MIN_NODE = '24.9.0'
const HOST_RANGE = '^0.3.0-rc.4 || ^0.4.0-0'

function json(value) { return JSON.stringify(value) }

export function checkProjectContract({ root = ROOT, overrides = {} } = {}) {
  const errors = []
  const read = (rel) => Object.prototype.hasOwnProperty.call(overrides, rel)
    ? overrides[rel]
    : readFileSync(join(root, rel), 'utf8')
  const fail = (message) => errors.push(message)

  let manifest
  let lock
  try { manifest = JSON.parse(read('package.json')) } catch (error) { fail(`package.json: invalid JSON (${error.message})`) }
  try { lock = JSON.parse(read('package-lock.json')) } catch (error) { fail(`package-lock.json: invalid JSON (${error.message})`) }
  if (!manifest || !lock) return { ok: false, errors, facts: null }

  const nodeRange = manifest.engines?.node
  const hostRange = manifest.engines?.dsh
  const minNode = nodeRange && semver.validRange(nodeRange) ? semver.minVersion(nodeRange) : null
  if (!minNode) fail(`package.json engines.node is not a valid semver range: ${json(nodeRange)}`)
  else {
    if (semver.lt(minNode, MIN_NODE)) fail(`engines.node minimum ${minNode.version} is below required ${MIN_NODE}`)
    for (const old of ['18.20.0', '20.19.0', '22.23.0', '24.8.0']) {
      if (semver.satisfies(old, nodeRange)) fail(`engines.node ${nodeRange} still accepts unsupported Node ${old}`)
    }
    if (!semver.satisfies(MIN_NODE, nodeRange)) fail(`engines.node ${nodeRange} rejects baseline ${MIN_NODE}`)
  }
  if (hostRange !== HOST_RANGE) fail(`engines.dsh must remain ${HOST_RANGE}, got ${json(hostRange)}`)
  else {
    for (const host of [manifest.dshTarget, ...(manifest.dshTargets || [])]) {
      if (!semver.satisfies(host, hostRange)) fail(`declared DSH target ${json(host)} falls outside ${hostRange}`)
    }
    if (!Array.isArray(manifest.dshTargets) || !manifest.dshTargets.includes(manifest.dshTarget)) {
      fail('dshTarget must be one of dshTargets')
    }
    for (const old of ['0.2.3-alpha.3', '0.2.3-alpha.4', '0.3.0-rc.2', '0.3.0-rc.3', '0.5.0-0']) {
      if (semver.satisfies(old, hostRange)) fail(`engines.dsh ${hostRange} unexpectedly accepts ${old}`)
    }
  }

  const lockRoot = lock.packages?.['']
  if (!lockRoot) fail('package-lock.json packages[""] missing')
  else {
    for (const field of ['name', 'version', 'license', 'dependencies', 'optionalDependencies', 'peerDependencies', 'engines', 'bin']) {
      if (!isDeepStrictEqual(lockRoot[field], manifest[field])) {
        fail(`package-lock root ${field} differs from package.json; regenerate the lockfile`)
      }
    }
  }

  const min = minNode ? minNode.version : MIN_NODE
  for (const name of READMES) {
    const text = read(name)
    if (!text.includes(manifest.version)) fail(`${name} does not mention current version ${manifest.version}`)
    if (hostRange && !text.includes(hostRange)) fail(`${name} does not state the current host range ${hostRange}`)
    if (!text.includes(`>=${min}`)) fail(`${name} does not state the required Node.js >=${min}`)
    if (text.includes('Node.js-%3E%3D18')) fail(`${name} still advertises the retired Node >=18 requirement`)
    if (text.includes('dsh-0.2.2--rc.5-blue')) fail(`${name} still advertises DSH rc.5 as the current target`)
  }

  const agents = read('AGENTS.md')
  if (!agents.includes(manifest.version)) fail(`AGENTS.md does not mention current version ${manifest.version}`)
  if (!agents.includes(`>=${min}`)) fail(`AGENTS.md does not state the required Node.js >=${min}`)
  if (agents.includes('engines: >=18')) fail('AGENTS.md still describes engines.node as >=18')

  const workflowDir = join(root, '.github', 'workflows')
  const workflowNames = readdirSync(workflowDir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml')).sort()
  const versions = new Set()
  for (const name of workflowNames) {
    const rel = `.github/workflows/${name}`
    const text = read(rel)
    if (text.includes('--package-lock=false')) fail(`${rel} bypasses the lockfile`)
    for (const match of text.matchAll(/^\s*node-version:\s*['"]?([^'"\s#]+)['"]?/gm)) {
      const version = match[1]
      versions.add(version)
      if (!semver.valid(version)) fail(`${rel} must pin an exact Node version, got ${json(version)}`)
      else if (nodeRange && !semver.satisfies(version, nodeRange)) fail(`${rel} Node ${version} does not satisfy engines.node ${nodeRange}`)
    }
  }
  if (!versions.has('24.22.3')) fail('CI should exercise the reviewed Node 24.22.3 baseline')

  const compatibility = read('.github/workflows/compatibility.yml')
  const compiledMatrix = ['0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1']
    .every((host) => compatibility.includes(`'${host}'`))
  const offlineRunner = compatibility.split('\n').some((line) => /^\s*runs-on:/.test(line) && line.includes('self-hosted'))
  if (offlineRunner) fail('compatibility.yml release gate must stay on GitHub-hosted runners')
  if (compatibility.includes('fromJSON(github.event_name')) fail('compatibility.yml still conditionally routes jobs to self-hosted runners')
  if (!compatibility.includes('check-host-fixture.mjs 0.4.0-alpha.1')) {
    fail('compatibility.yml api-contracts must verify the default fixture version (0.4.0-alpha.1)')
  }
  if (!compiledMatrix) {
    fail('compatibility.yml must exercise the reviewed host samples 0.3.0-rc.4, 0.3.0-rc.5 and 0.4.0-alpha.1')
  }

  return {
    ok: errors.length === 0,
    errors,
    facts: { name: manifest.name, version: manifest.version, nodeRange, nodeMin: min, hostRange, workflows: workflowNames.length, nodeVersions: [...versions].sort() },
  }
}

function main() {
  const result = checkProjectContract()
  if (!result.ok) {
    for (const error of result.errors) console.error('contract error: ' + error)
    process.exitCode = 1
    return
  }
  const f = result.facts
  console.log(`Project contract OK: ${f.name}@${f.version}; Node ${f.nodeRange}; DSH ${f.hostRange}; lockfile synchronized; ${READMES.length} READMEs; ${f.workflows} workflows pinned to ${f.nodeVersions.join(', ')}.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
