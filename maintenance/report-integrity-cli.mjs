// Standalone local JSON integrity audit; never invokes network or scanning tools.
import { readFileSync } from 'node:fs'
import { auditReportIntegrity } from './report-integrity.mjs'

const args = process.argv.slice(2)
const usage = 'Usage: node maintenance/report-integrity-cli.mjs <report.json|->\nExit codes: 0 = valid structure, 1 = integrity issues, 2 = input/usage error.\nStructural validity does not establish factual truth.'

if (args.length === 1 && args[0] === '--help') {
  console.log(usage)
} else if (args.length !== 1 || (args[0].startsWith('-') && args[0] !== '-')) {
  console.error(usage)
  process.exitCode = 2
} else {
  try {
    const raw = readFileSync(args[0] === '-' ? 0 : args[0], 'utf8')
    const result = auditReportIntegrity(JSON.parse(raw.replace(/^\uFEFF/, '')))
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = result.ok ? 0 : 1
  } catch (error) {
    const code = error instanceof SyntaxError ? 'invalid_json' :
      error instanceof TypeError ? 'invalid_report' : 'input_error'
    console.error(JSON.stringify({ ok: false, error: code }))
    process.exitCode = 2
  }
}
