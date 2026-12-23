param(
  [switch]$SharedAgy,
  [switch]$IncludeReflection,
  [string]$Profile = "desktop",
  [switch]$Uninstall,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$adapt = Join-Path $scriptDir "scripts\adapt-dsh.mjs"

if ($Uninstall) {
  node $adapt uninstall --profile $Profile
  exit $LASTEXITCODE
}

$argsList = @($adapt, "install", "--profile", $Profile)
if ($SharedAgy) { $argsList += "--shared-agy" }
if ($IncludeReflection) { $argsList += "--include-reflection" }
if ($DryRun) { $argsList += "--dry-run" }

& node @argsList
exit $LASTEXITCODE
