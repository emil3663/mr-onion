<#
.SYNOPSIS
  TFP-316: the logging's cost, then the runs (Step 2's reproduction, or Step 3's clearance), as its own process, each
  step logged with its start and end to <out>\tfp-316.log.
.DESCRIPTION
  In order (the Phase 45 record, TFP-316, owner rulings of 2026-12-08), at the product's CPU setting (2):
    1. cost: 6 pairs, the connection logs on and off, under the load rule: judged per check on the check route (the gap
       check, a pair whose check didn't pass is no sample), the run route's stand-in spec recorded beside it. If the
       step stopped (a nonzero exit) or its answer says revisit, the runs don't start (Step 1's second review).
    2. the runs, host and sandbox in the same loop, each sandbox run's logs read by the fixed rule; a failed side's
       folder (logs, trace, video) kept in -Keep:
       - -Mode step2: Step 2, 50 runs; 0 failures means 50 more (the record's outcomes);
       - -Mode clearance: Step 3's clearance, 100 runs (Docker Desktop only), each run's drops, retried and no-connect
         requests quoted in results.json.
  -NoCost skips step 1: the clearance runs without the cost gate (owner ruling, 2026-12-08: the cost step and the
  stall clearance answer different questions; the logging's cost is measured on the proxy alone, proxy-cost.mts).
  -Keep must be outside the repo: traces and kept folders never go into it.
  A temporary LOCALAPPDATA of its own, with PLAYWRIGHT_BROWSERS_PATH set to the real browsers first (TFP-290). While
  it runs, it asks Windows not to sleep (this process only). Start it with VS Code left open and idle:
    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
      CommandLine = 'powershell -NoProfile -ExecutionPolicy Bypass -File benchmarks\sandbox-measure\tfp-316.ps1 -Mode clearance -Out benchmarks\<date>-tfp-316-clearance -Keep ..\tfp-316-kept-clearance'
      CurrentDirectory = '<repo root>' }
#>
param(
    [Parameter(Mandatory = $true)][ValidateSet("step2", "clearance")][string]$Mode,
    [Parameter(Mandatory = $true)][string]$Out,
    [Parameter(Mandatory = $true)][string]$Keep,
    [switch]$NoCost
)
$ErrorActionPreference = "Continue"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Repo
New-Item -ItemType Directory -Force $Out | Out-Null
$Log = Join-Path $Out "tfp-316.log"
function Write-Log([string]$Line) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Line" | Add-Content -Encoding utf8 $Log }

Add-Type -Namespace Tfp316 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[Tfp316.Power]::SetThreadExecutionState([uint32]"0x80000001") | Out-Null
Write-Log "started (pid $PID); mode $Mode; no cost step: $NoCost; repo $Repo"

if (-not $env:PLAYWRIGHT_BROWSERS_PATH) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:LOCALAPPDATA "ms-playwright" }
$Temp = Join-Path $env:TEMP ("tfp316-lad-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $Temp | Out-Null
$env:LOCALAPPDATA = $Temp
Write-Log "LOCALAPPDATA $Temp; PLAYWRIGHT_BROWSERS_PATH $env:PLAYWRIGHT_BROWSERS_PATH"

$Node = @("--no-warnings", "--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "benchmarks/sandbox-measure/investigate.mts")
function Invoke-Step([string]$Name, [string[]]$StepArgs) {
    Write-Log "step ${Name}: started"
    # UTF-8 step logs (PowerShell's *>> would write UTF-16).
    & node @Node @StepArgs 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 (Join-Path $Out "$Name.log")
    $code = $LASTEXITCODE
    Write-Log "step ${Name}: exit $code"
    return $code
}
function Stop-Run([string]$Why) {
    Write-Log "stopped: $Why"
    Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
    [Tfp316.Power]::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
    Write-Log "finished"
    exit 1
}

if ($NoCost) { Write-Log "step cost: skipped (-NoCost)" } else {
    $costExit = Invoke-Step "cost" @("--mode", "cost", "--pairs", "6", "--cpus", "2", "--out", (Join-Path $Out "cost"), "--keep", (Join-Path $Keep "cost"))
    if ($costExit -ne 0) { Stop-Run "the cost step stopped (exit $costExit): the runs aren't started" }
    $answer = Get-Content -Raw -Encoding utf8 (Join-Path $Out "cost\answer.json") | ConvertFrom-Json
    if ($null -eq $answer -or $answer.revisit) { Stop-Run "the cost step's answer says revisit, or has no pairs: the runs aren't started" }
}

$runs = if ($Mode -eq "clearance") { 100 } else { 50 }
$reproExit = Invoke-Step "repro" @("--mode", "repro", "--runs", "$runs", "--cpus", "2", "--out", (Join-Path $Out "repro"), "--keep", (Join-Path $Keep "repro"))
if ($Mode -eq "step2" -and $reproExit -eq 0) {
    $results = Get-Content -Raw -Encoding utf8 (Join-Path $Out "repro\results.json") | ConvertFrom-Json
    if ($results.stepTwo.outcome -eq "no-failures") {
        Write-Log "0 failures in $runs runs: 50 more (the record's outcomes)"
        Invoke-Step "repro-more" @("--mode", "repro", "--runs", "50", "--cpus", "2", "--out", (Join-Path $Out "repro-more"), "--keep", (Join-Path $Keep "repro-more")) | Out-Null
    }
}
Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
[Tfp316.Power]::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
Write-Log "finished"
