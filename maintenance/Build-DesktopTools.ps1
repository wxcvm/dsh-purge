# Retired: the previous builder pinned Harness 0.2.2-rc.1.
# Historical implementation and validation remain in Git history.
[CmdletBinding()]
param(
  [string]$OfficialPayloadRoot,
  [string]$OutputRoot,
  [string]$Node,
  [string]$NpmCli
)
throw 'DesktopTools 0.1.2 build retired: Harness 0.2.2-rc.1 is no longer maintained. A separately validated rc.5+ release is required.'
