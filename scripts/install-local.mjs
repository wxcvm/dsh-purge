#!/usr/bin/env node
/** Install a local Purge pack into one explicitly selected Harness profile. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { readPrivateInstallManifest } from '../lib/private-install-cache.js'
import {
  installLocalProfile, preflightLocalProfile, privateMigrationCommand,
} from '../lib/private-profile-migration.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const help = [
  'Usage: npm run install:local -- --profile NAME [options]',
  '  --profile NAME          One existing Harness profile (required)',
  '  --dsh-home PATH         Selected DSH_HOME (defaults to DSH_HOME or ~/.dsh)',
  '  --install-root PATH     Selected Harness install/package root',
  '  --pnpm PATH             pnpm executable or JS entry (absolute path)',
  '  --archive PATH          Existing .tgz; otherwise pack the checkout',
  '  --check-only            Inspect the selected profile and candidate only',
  '  --host-stopped          Confirm the selected host is stopped before installing',
  '  --help                  Show this usage',
  'No host process is stopped or started; no lifecycle scripts or host patches run.',
].join('\n')

function npmCommand() {
  const cli = process.env.npm_execpath
  if (cli && path.isAbsolute(cli) && path.basename(cli) === 'npm-cli.js' && fs.existsSync(cli)) {
    return { file: process.execPath, prefix: [cli] }
  }
  if (process.platform !== 'win32') return { file: 'npm', prefix: [] }
  for (const dir of [path.dirname(process.execPath), ...(process.env.PATH || '').split(path.delimiter)]) {
    if (!path.isAbsolute(dir)) continue
    const file = path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (fs.existsSync(file)) return { file: process.execPath, prefix: [file] }
  }
  throw new Error('npm CLI not found; use npm run install:local or pass --archive')
}

function findPnpm(installRoot) {
  if (!installRoot) return undefined
  for (const dir of [installRoot, path.join(installRoot, 'resources'),
    path.join(installRoot, 'Contents', 'Resources')]) {
    const file = path.join(dir, 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
    if (fs.existsSync(file)) return file
  }
  return undefined
}

export async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    profile: { type: 'string' }, 'dsh-home': { type: 'string' },
    'install-root': { type: 'string' }, pnpm: { type: 'string' }, archive: { type: 'string' },
    'check-only': { type: 'boolean' }, 'host-stopped': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) { console.log(help); return }
  if (!values.profile) throw new Error('--profile is required')
  const home = path.resolve(values['dsh-home'] || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'))
  const installRoot = values['install-root'] || process.env.DSH_PURGE_HOST_ROOT
  const selected = { home, profile: values.profile, installRoot: installRoot && path.resolve(installRoot) }
  const archive = values.archive && path.resolve(values.archive)
  if (archive && (path.extname(archive).toLowerCase() !== '.tgz' || !fs.statSync(archive).isFile())) {
    throw new Error('--archive must be a .tgz file')
  }
  if (values['check-only'] || !archive) {
    const bytes = archive ? fs.readFileSync(archive) : null
    const manifest = bytes ? readPrivateInstallManifest(bytes)
      : JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    const ready = await preflightLocalProfile({ ...selected, manifest })
    if (values['check-only']) {
      return { ok: true, mode: 'check-only', ...ready, archive: archive || null, writes: false,
        sha256: bytes ? createHash('sha256').update(bytes).digest('hex') : null }
    }
  }
  if (!values['host-stopped']) throw new Error('--host-stopped is required for installation')
  const pnpm = values.pnpm || findPnpm(selected.installRoot)
  privateMigrationCommand(pnpm, [])
  const install = file => installLocalProfile({ ...selected, archive: file, hostStopped: true, pnpm })
  if (archive) return install(archive)
  const tempRoot = fs.realpathSync(os.tmpdir())
  const temp = fs.mkdtempSync(path.join(tempRoot, 'purge-local-pack-'))
  try {
    const npm = npmCommand()
    const output = execFileSync(npm.file, [...npm.prefix, 'pack', '--json', '--ignore-scripts', '--pack-destination', temp],
      { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
    const [item] = JSON.parse(output)
    const file = item?.filename
    if (!file || path.basename(file) !== file || !file.endsWith('.tgz')) throw new Error('Invalid npm pack filename')
    return await install(path.join(temp, file))
  } finally {
    // Clean only the verified temporary directory created by this process.
    if (fs.existsSync(temp) && fs.realpathSync(temp) === temp && path.dirname(temp) === tempRoot &&
        path.basename(temp).startsWith('purge-local-pack-')) fs.rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(result => {
    if (result) console.log(JSON.stringify(result, null, 2))
  }).catch(error => {
    console.error(error.code ? error.code + ': ' + error.message : error.message)
    process.exitCode = 1
  })
}
