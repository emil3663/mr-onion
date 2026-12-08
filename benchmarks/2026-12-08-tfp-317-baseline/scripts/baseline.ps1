<#
  TFP-317 Step 4: the baseline, TFP-231's gated series only (overnight.ps1's first step, as it runs it), as its own
  process: measure.mts --out <Out>\gated, with a temporary LOCALAPPDATA and the real browsers, the machine kept awake.
  overnight.ps1's other two steps are left out: its ungated 4-CPU series repeats the gated one at the product's new
  limit, and its image-cost step removes and rebuilds the sandbox image.
#>
param([Parameter(Mandatory = $true)][string]$Out)
$ErrorActionPreference = "Continue"
$Repo = "<home>\source\repos\testforge"
Set-Location $Repo
New-Item -ItemType Directory -Force $Out | Out-Null
$Log = Join-Path $Out "baseline.log"
function Write-Log([string]$Line) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Line" | Add-Content -Encoding utf8 $Log }
Add-Type -Namespace Tfp317 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[Tfp317.Power]::SetThreadExecutionState([uint32]"0x80000001") | Out-Null
Write-Log "started (pid $PID); repo $Repo"
$env:PLAYWRIGHT_BROWSERS_PATH = "<home>\AppData\Local\ms-playwright"
$Temp = Join-Path $env:TEMP ("tfp317-lad-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $Temp | Out-Null
$env:LOCALAPPDATA = $Temp
Write-Log "LOCALAPPDATA $Temp; PLAYWRIGHT_BROWSERS_PATH $env:PLAYWRIGHT_BROWSERS_PATH"
try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 http://localhost:4200 | Out-Null; Write-Log "the Toolshop answers" }
catch { Write-Log "the Toolshop isn't answering: nothing run"; exit 2 }
$Node = @("--no-warnings", "--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "benchmarks/sandbox-measure/measure.mts", "--out", (Join-Path $Out "gated"))
Write-Log "step gated: started"
& node @Node *>> (Join-Path $Out "gated.log")
Write-Log "step gated: exit $LASTEXITCODE"
Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
[Tfp317.Power]::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
Write-Log "finished"
