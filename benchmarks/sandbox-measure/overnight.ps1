<#
.SYNOPSIS
  TFP-231: the overnight measurement, as its own process (mid-build ruling 4), so VS Code can be closed.
.DESCRIPTION
  Runs, one after another, each logged with its start and end to <out>\overnight.log:
    1. the gated series at the product's settings (Decisions 6 and 7);
    2. the ungated series of 5 pairs with the sandbox's CPU limit at 4 (mid-build ruling 3);
    3. the image's first-run cost, alone and ungated (ruling 10). Last, as it removes the image and rebuilds it.
  A temporary LOCALAPPDATA of its own, never the real one, with PLAYWRIGHT_BROWSERS_PATH set to the real browsers
  first (TFP-290). It starts the local Toolshop (sprint5) if it isn't answering. While it runs, it asks Windows not to
  sleep (SetThreadExecutionState, for this process only; no power setting is changed).
  With -Cpus 2,4,6 it runs TFP-314's diagnostic instead: one ungated series per CPU limit, nothing else.
  Start it as its own process, with VS Code left open and idle: detaching it from VS Code has not been shown to work
  (TFP-314, 2026-12-04, see the README):
    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
      CommandLine = 'powershell -NoProfile -ExecutionPolicy Bypass -File benchmarks\sandbox-measure\overnight.ps1 -Out benchmarks\<date>-tfp-231'
      CurrentDirectory = '<repo root>' }
#>
param(
    [Parameter(Mandatory = $true)][string]$Out,
    # TFP-314's Step 1: the diagnostic instead, one ungated series per CPU limit, in this order (for example 2,4,6).
    # A comma list as one argument: -File passes "2,4,6" as a single string, never as an array.
    [string]$Cpus
)
$ErrorActionPreference = "Continue"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Repo
New-Item -ItemType Directory -Force $Out | Out-Null
$Log = Join-Path $Out "overnight.log"
function Write-Log([string]$Line) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Line" | Add-Content -Encoding utf8 $Log }

Add-Type -Namespace Tfp231 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED: the machine stays awake while this process runs; the display may turn off.
[Tfp231.Power]::SetThreadExecutionState([uint32]"0x80000001") | Out-Null
Write-Log "started (pid $PID); repo $Repo"

if (-not $env:PLAYWRIGHT_BROWSERS_PATH) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:LOCALAPPDATA "ms-playwright" }
$Temp = Join-Path $env:TEMP ("tfp231-lad-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $Temp | Out-Null
$env:LOCALAPPDATA = $Temp
Write-Log "LOCALAPPDATA $Temp; PLAYWRIGHT_BROWSERS_PATH $env:PLAYWRIGHT_BROWSERS_PATH"

try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 http://localhost:4200 | Out-Null; Write-Log "the Toolshop answers" }
catch {
    Write-Log "the Toolshop isn't answering: starting sprint5"
    & (Join-Path $Repo "scripts\toolshop-local\start-toolshop.ps1") -Sprint sprint5 *>> (Join-Path $Out "toolshop-start.log")
    Write-Log "start-toolshop exit $LASTEXITCODE"
}

$Node = @("--no-warnings", "--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "benchmarks/sandbox-measure/measure.mts")
$Steps = @(
    @{ Name = "gated"; Args = @("--out", (Join-Path $Out "gated")) },
    @{ Name = "cpus-4"; Args = @("--out", (Join-Path $Out "cpus-4"), "--cpus", "4") },
    @{ Name = "image-cost"; Args = @("--out", (Join-Path $Out "image-cost"), "--image-cost") }
)
if ($Cpus) {
    $Limits = @($Cpus -split "," | ForEach-Object { $_.Trim() })
    foreach ($Limit in $Limits) { if ($Limit -notmatch '^[1-9][0-9]*$') { Write-Log "not a CPU limit: '$Limit' (from -Cpus '$Cpus'); nothing run"; exit 2 } }
    $Steps = @($Limits | ForEach-Object { @{ Name = "cpus-$_"; Args = @("--out", (Join-Path $Out "cpus-$_"), "--cpus", "$_") } })
    Write-Log "TFP-314 diagnostic: CPU limits $($Limits -join ', ')"
}
foreach ($Step in $Steps) {
    Write-Log "step $($Step.Name): started"
    & node @Node @($Step.Args) *>> (Join-Path $Out "$($Step.Name).log")
    Write-Log "step $($Step.Name): exit $LASTEXITCODE"
}
Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
[Tfp231.Power]::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
Write-Log "finished"
