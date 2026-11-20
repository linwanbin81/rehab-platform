$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot
$scriptPath = Join-Path $projectRoot 'start.ps1'
$tokens = $null
$parseErrors = $null
$syntax = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Launcher syntax is invalid.' }
$definition = $syntax.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-NewerSources' }, $true)
. ([scriptblock]::Create($definition.Extent.Text))
$fixtureRoot = Join-Path $projectRoot '.runtime/launcher-sources-test'
New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
$artifactPath = Join-Path $fixtureRoot 'artifact.txt'
$sourcePath = Join-Path $fixtureRoot 'source.txt'
$absentPath = Join-Path $fixtureRoot 'absent-optional-mp4'
Set-Content -LiteralPath $artifactPath -Value 'artifact'
Set-Content -LiteralPath $sourcePath -Value 'source'
[System.IO.File]::SetLastWriteTimeUtc($artifactPath, [DateTime]::UtcNow.AddMinutes(-2))
if (Test-NewerSources -Sources @($absentPath) -Artifact $artifactPath) { throw 'An absent optional directory must not require rebuilding.' }
if (!(Test-NewerSources -Sources @($absentPath, $sourcePath) -Artifact $artifactPath)) { throw 'A newer existing source must require rebuilding.' }
if (!(Test-NewerSources -Sources @($absentPath) -Artifact (Join-Path $fixtureRoot 'missing-artifact'))) { throw 'A missing artifact must require building.' }
Write-Host 'PASS: optional source missing, newer file detected, missing artifact detected.'
