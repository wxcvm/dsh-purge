/** Read-only preflight for the standalone PowerShell installer. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { classifyHostSupport, profileHostVersion, requireSupportedHost, runningHostVersion } from '../lib/host-support.js';
import { readPrivateInstallManifest } from '../lib/private-install-cache.js';
import { readUpdateCandidateManifest } from '../lib/update.js';

try {
  const { values } = parseArgs({ options: {
    profile: { type: 'string' }, root: { type: 'string' },
    archive: { type: 'string' }, ref: { type: 'string' }, version: { type: 'string' },
  } });
  if (!values.profile || !values.version || Boolean(values.archive) === Boolean(values.ref)) {
    throw new Error('Expected --profile, --version, and exactly one of --archive or --ref');
  }
  const host = profileHostVersion(values.profile, {
    installRoot: values.root, runningVersion: runningHostVersion(),
    env: { ...process.env, DSH_PROFILE: path.basename(values.profile) },
  });
  const { status } = classifyHostSupport(host);
  if (status === 'retired' || status === 'unknown') requireSupportedHost(host);
  const candidate = values.archive
    ? readPrivateInstallManifest(readFileSync(values.archive), values.version)
    : await readUpdateCandidateManifest(values.ref);
  if (candidate.version !== values.version) throw new Error('Candidate version differs from the requested release');
  requireSupportedHost(host, candidate);
  console.log('Purge ' + candidate.version + ' / Harness ' + host + ': compatible');
} catch (error) {
  console.error(error.code ? error.code + ': ' + error.message : error.message);
  process.exitCode = 1;
}
