<#
.SYNOPSIS
  TFP-315: the investigation, as its own process, each step logged with its start and end to <out>\investigate.log.
.DESCRIPTION
  In order (the Phase 45 record, TFP-315, owner rulings of 2026-12-05):
    1. repro: Part 1, 100 runs of the stand-in specs on the run route at the product's CPU setting (2), host and
       sandbox in the same loop; a failed side's folder kept in -Keep;
    2. pairs: Part 2(a), 6 pairs of the traced copies at 4 CPUs, every side's folder kept;
    3. proxy-1: variant (b), the same at 4 CPUs with the proxy's CPU limit at 1, docker stats sampled.
  -Keep must be outside the repo: traces and kept folders never go into it.
  A temporary LOCALAPPDATA of its own, with PLAYWRIGHT_BROWSERS_PATH set to the real browsers first (TFP-290). While
  it runs, it asks Windows not to sleep (this process only). Start it with VS Code left open and idle (see the README):
    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
      CommandLine = 'powershell -NoProfile -ExecutionPolicy Bypass -File benchmarks\sandbox-measure\investigate.ps1 -Out benchmarks\<date>-tfp-315 -Keep ..\tfp-315-kept'
      CurrentDirectory = '<repo root>' }
#>
param(
    [Parameter(Mandatory = $true)][string]$Out,
    [Parameter(Mandatory = $true)][string]$Keep
)
$ErrorActionPreference = "Continue"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Repo
New-Item -ItemType Directory -Force $Out | Out-Null
$Log = Join-Path $Out "investigate.log"
function Write-Log([string]$Line) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Line" | Add-Content -Encoding utf8 $Log }

Add-Type -Namespace Tfp315 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[Tfp315.Power]::SetThreadExecutionState([uint32]"0x80000001") | Out-Null
Write-Log "started (pid $PID); repo $Repo"

if (-not $env:PLAYWRIGHT_BROWSERS_PATH) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:LOCALAPPDATA "ms-playwright" }
$Temp = Join-Path $env:TEMP ("tfp315-lad-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $Temp | Out-Null
$env:LOCALAPPDATA = $Temp
Write-Log "LOCALAPPDATA $Temp; PLAYWRIGHT_BROWSERS_PATH $env:PLAYWRIGHT_BROWSERS_PATH"

$Node = @("--no-warnings", "--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "benchmarks/sandbox-measure/investigate.mts")
$Steps = @(
    @{ Name = "repro"; Args = @("--mode", "repro", "--runs", "100", "--cpus", "2", "--out", (Join-Path $Out "repro"), "--keep", (Join-Path $Keep "repro")) },
    @{ Name = "pairs"; Args = @("--mode", "pairs", "--pairs", "6", "--cpus", "4", "--out", (Join-Path $Out "pairs"), "--keep", (Join-Path $Keep "pairs")) },
    @{ Name = "proxy-1"; Args = @("--mode", "pairs", "--pairs", "6", "--cpus", "4", "--proxy-cpus", "1", "--out", (Join-Path $Out "proxy-1"), "--keep", (Join-Path $Keep "proxy-1")) }
)
foreach ($Step in $Steps) {
    Write-Log "step $($Step.Name): started"
    & node @Node @($Step.Args) *>> (Join-Path $Out "$($Step.Name).log")
    Write-Log "step $($Step.Name): exit $LASTEXITCODE"
}
Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
[Tfp315.Power]::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
Write-Log "finished"
