/** Read-only checks before or after a Windows desktop update. */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { auditUpdate } from '../maintenance/update-health.mjs';

try {
  const { values } = parseArgs({ options: {
    'install-root': { type: 'string' }, 'profile-root': { type: 'string' },
    'target-archive': { type: 'string' }, 'target-install-root': { type: 'string' },
    'expect-version': { type: 'string' }, 'expect-target-version': { type: 'string' },
    'strict-plugins': { type: 'boolean' }, 'dry-run': { type: 'boolean' },
  } });
  const result = auditUpdate({
    installRoot: values['install-root'] ?? 'D:/dsh',
    profileRoot: values['profile-root'] ?? join(homedir(), '.dsh', 'profiles', 'desktop'),
    targetArchive: values['target-archive'], targetInstallRoot: values['target-install-root'],
    expectedVersion: values['expect-version'], expectedTargetVersion: values['expect-target-version'],
  });
  console.log(JSON.stringify(result, null, 2));
  // Third-party peer warnings do not make the official Desktop update unsafe.
  // Block only on layout/runtime/version blockers; CI can opt into strict plugins.
  if (result.blockers.length || (values['strict-plugins'] && result.pluginWarnings.length)) process.exitCode = 2;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
