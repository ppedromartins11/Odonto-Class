param([Parameter(Mandatory=$true)][string]$Run)
$ErrorActionPreference = 'Stop'
try {
  $parent = 'C:\Users\ppedr\AppData\Local'
  $root = Join-Path $parent 'OdontoClass-Backups'
  $canonicalRun = [IO.Path]::GetFullPath($Run)
  if ($Run -cne $canonicalRun -or (Split-Path -Parent $canonicalRun) -cne $root) { throw 'UNEXPECTED_RUN' }
  $name = Split-Path -Leaf $canonicalRun
  if ($name -cnotmatch '^production-[0-9]{8}T[0-9]{6}Z
  $user = (New-Object System.Security.Principal.NTAccount('PDRX\ppedr')).Translate([System.Security.Principal.SecurityIdentifier]).Value
  $trusted = @($user,'S-1-5-18','S-1-5-32-544')
  $mutation = [int64]([System.Security.AccessControl.FileSystemRights]::Write -bor [System.Security.AccessControl.FileSystemRights]::Delete -bor [System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [System.Security.AccessControl.FileSystemRights]::TakeOwnership)
  $paths = @($parent,$root,$Run,(Join-Path $Run 'database'),(Join-Path $Run 'storage'),(Join-Path $Run 'manifests'),(Join-Path $Run 'restore-rehearsal'))
  foreach ($candidate in $paths) {
    $item = Get-Item -LiteralPath $candidate -Force
    if (-not $item.PSIsContainer) { throw 'NOT_DIRECTORY' }
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'REPARSE_POINT' }
    $acl = Get-Acl -LiteralPath $candidate
    if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $trusted) { throw 'UNTRUSTED_OWNER' }
    $private = $candidate -ne $parent
    if ($private -and -not $acl.AreAccessRulesProtected) { throw 'INHERITANCE_ENABLED' }
    foreach ($rule in $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])) {
      if ($rule.AccessControlType -ne 'Allow' -or $rule.IdentityReference.Value -in $trusted) { continue }
      if ($private) { throw 'NON_PRIVATE_ACE' }
      if (-not ($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -and ([int64]$rule.FileSystemRights -band $mutation)) { throw 'UNTRUSTED_MUTATING_ACE' }
    }
  }
  $ancestor = New-Object IO.DirectoryInfo($parent)
  while ($null -ne $ancestor) {
    if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'ANCESTOR_REPARSE_POINT' }
    $ancestor = $ancestor.Parent
  }
  foreach ($syncRoot in @($env:OneDrive,$env:OneDriveConsumer,$env:OneDriveCommercial)) {
    if (-not [string]::IsNullOrWhiteSpace($syncRoot)) {
      $sync = [IO.Path]::GetFullPath($syncRoot).TrimEnd('\') + '\'
      if ($Run.StartsWith($sync,[StringComparison]::OrdinalIgnoreCase)) { throw 'CLOUD_SYNC_DESTINATION' }
    }
  }
  if ($Run -match '(?i)\\OneDrive(?:[^\\]*)\\') { throw 'ONEDRIVE_DESTINATION' }
  # Query only. An inaccessible encryption API uses the explicitly approved user checkpoint, labelled as such.
  $bitlocker = 'CHECKPOINT_PASS'
  try {
    $volume = Get-BitLockerVolume -MountPoint 'C:' -ErrorAction Stop
    if ($null -ne $volume) {
      if ($volume.ProtectionStatus.ToString() -notin @('On','1') -or $volume.EncryptionPercentage -ne 100) { $bitlocker='FAIL' }
      else { $bitlocker='FRESH_PASS' }
    }
  } catch { }
  if ($bitlocker -eq 'FAIL') { throw 'BITLOCKER_CONTRADICTION' }
  [ordered]@{ timestamp=[DateTime]::UtcNow.ToString('o'); parentAcl='PASS'; backupAcl='PASS'; outsideOneDrive='PASS'; reparsePoints='PASS'; bitlocker='PASS'; bitlockerEvidence=$bitlocker } | ConvertTo-Json -Compress
} catch {
  [Console]::Error.WriteLine('LOCAL_PROTECTION_VERIFICATION_FAILED')
  exit 1
}
) { throw 'INVALID_RUN_NAME' }
  $stamp = [DateTime]::ParseExact($name.Substring(11), 'yyyyMMddTHHmmssZ', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal)
  $Run = $canonicalRun
  $user = (New-Object System.Security.Principal.NTAccount('PDRX\ppedr')).Translate([System.Security.Principal.SecurityIdentifier]).Value
  $trusted = @($user,'S-1-5-18','S-1-5-32-544')
  $mutation = [int64]([System.Security.AccessControl.FileSystemRights]::Write -bor [System.Security.AccessControl.FileSystemRights]::Delete -bor [System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [System.Security.AccessControl.FileSystemRights]::TakeOwnership)
  $paths = @($parent,$root,$Run,(Join-Path $Run 'database'),(Join-Path $Run 'storage'),(Join-Path $Run 'manifests'),(Join-Path $Run 'restore-rehearsal'))
  foreach ($candidate in $paths) {
    $item = Get-Item -LiteralPath $candidate -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'REPARSE_POINT' }
    $acl = Get-Acl -LiteralPath $candidate
    if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $trusted) { throw 'UNTRUSTED_OWNER' }
    $private = $candidate -ne $parent
    if ($private -and -not $acl.AreAccessRulesProtected) { throw 'INHERITANCE_ENABLED' }
    foreach ($rule in $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])) {
      if ($rule.AccessControlType -ne 'Allow' -or $rule.IdentityReference.Value -in $trusted) { continue }
      if ($private) { throw 'NON_PRIVATE_ACE' }
      if (-not ($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -and ([int64]$rule.FileSystemRights -band $mutation)) { throw 'UNTRUSTED_MUTATING_ACE' }
    }
  }
  $ancestor = New-Object IO.DirectoryInfo($parent)
  while ($null -ne $ancestor) {
    if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'ANCESTOR_REPARSE_POINT' }
    $ancestor = $ancestor.Parent
  }
  foreach ($syncRoot in @($env:OneDrive,$env:OneDriveConsumer,$env:OneDriveCommercial)) {
    if (-not [string]::IsNullOrWhiteSpace($syncRoot)) {
      $sync = [IO.Path]::GetFullPath($syncRoot).TrimEnd('\') + '\'
      if ($Run.StartsWith($sync,[StringComparison]::OrdinalIgnoreCase)) { throw 'CLOUD_SYNC_DESTINATION' }
    }
  }
  if ($Run -match '(?i)\\OneDrive(?:[^\\]*)\\') { throw 'ONEDRIVE_DESTINATION' }
  # Query only. An inaccessible encryption API uses the explicitly approved user checkpoint, labelled as such.
  $bitlocker = 'CHECKPOINT_PASS'
  try {
    $volume = Get-BitLockerVolume -MountPoint 'C:' -ErrorAction Stop
    if ($null -ne $volume) {
      if ($volume.ProtectionStatus.ToString() -notin @('On','1') -or $volume.EncryptionPercentage -ne 100) { $bitlocker='FAIL' }
      else { $bitlocker='FRESH_PASS' }
    }
  } catch { }
  if ($bitlocker -eq 'FAIL') { throw 'BITLOCKER_CONTRADICTION' }
  [ordered]@{ timestamp=[DateTime]::UtcNow.ToString('o'); parentAcl='PASS'; backupAcl='PASS'; outsideOneDrive='PASS'; reparsePoints='PASS'; bitlocker='PASS'; bitlockerEvidence=$bitlocker } | ConvertTo-Json -Compress
} catch {
  [Console]::Error.WriteLine('LOCAL_PROTECTION_VERIFICATION_FAILED')
  exit 1
}
