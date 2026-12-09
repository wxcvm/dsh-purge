/**
 * 密钥轮换 CLI。
 *
 * 用法：
 *   node scripts/rotate-secret-key.mjs --check
 *       只统计每个靶标库里有多少加密行、多少明文行，不写盘。
 *
 *   node scripts/rotate-secret-key.mjs --old <64hex> --new <64hex> [--dry-run] [--no-backup]
 *       把全部靶标库从旧密钥轮换到新密钥。默认先备份再提交。
 *
 * 环境：`$DSH_HOME`（缺省 `~/.dsh`）。旧的 `.pre-rotate-*` 备份不会自动清理。
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { engagementDbFiles, inspectSecrets, rotateAllSecretKeys } from '../lib/redteam/secret-rotation.js'

const HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const REDTEAM_ROOT = join(HOME, 'redteam')

function parseArgs(argv) {
  const out = { check: false, dryRun: false, backup: true, oldKey: '', newKey: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') out.check = true
    else if (arg === '--dry-run') out.dryRun = true
    else if (arg === '--no-backup') out.backup = false
    else if (arg === '--old') out.oldKey = String(argv[++i] || '')
    else if (arg === '--new') out.newKey = String(argv[++i] || '')
    else if (arg === '-h' || arg === '--help') out.help = true
  }
  return out
}

const args = parseArgs(process.argv.slice(2))

if (args.help) {
  console.log('用法：node scripts/rotate-secret-key.mjs --check')
  console.log('      node scripts/rotate-secret-key.mjs --old <64hex> --new <64hex> [--dry-run] [--no-backup]')
  process.exit(0)
}

const files = engagementDbFiles(REDTEAM_ROOT)
console.log('DSH_HOME:', HOME)
console.log('靶标库:', files.length, '个')
for (const file of files) {
  const info = inspectSecrets(file)
  console.log('  ', file.replace(HOME, '$DSH_HOME'), '→ 加密', info.encrypted, '/ 明文', info.plaintext)
}

if (args.check) process.exit(0)

if (!args.oldKey || !args.newKey) {
  console.error('轮换需要 --old 与 --new（各 64 位十六进制）')
  process.exit(2)
}

try {
  const result = rotateAllSecretKeys({
    redteamRoot: REDTEAM_ROOT,
    oldKey: args.oldKey,
    newKey: args.newKey,
    dryRun: args.dryRun,
    backup: args.backup,
  })
  console.log(args.dryRun ? '（dry-run，未写盘）' : '（已提交）')
  console.log('轮换', result.rotated, '行 / 明文跳过', result.plaintext, '行 / 失败', result.failed, '库')
  for (const row of result.results) {
    console.log('  ', row.file.replace(HOME, '$DSH_HOME'), row.error ? 'ERROR: ' + row.error : ('rotated ' + row.rotated + (row.backup ? ' · 备份 ' + row.backup.replace(HOME, '$DSH_HOME') : '')))
  }
  if (result.failed) process.exit(1)
  console.log('\n记得把新密钥写进 $DSH_HOME/.env 或密钥文件，再重启宿主；旧备份确认无误后自行清理。')
} catch (error) {
  console.error('轮换失败：' + String(error?.message || error))
  process.exit(1)
}