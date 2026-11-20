param(
    [ValidateSet('Check', 'Open', 'Api', 'Web', 'Mongo', 'MySql', 'ImportMySql')][string] $Service = 'Check',
    [ValidateRange(1024, 65535)][int] $WebPort = 8081,
    [ValidateRange(1024, 65535)][int] $DebugPort = 5005,
    [switch] $NoOpen,
    [switch] $WithMongo,
    [switch] $WithMySql,
    [string] $H2File = ''
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

function Test-FreeLocalPort([int] $Port) {
    $probe = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
    $probe.ExclusiveAddressUse = $true
    try { $probe.Start(); return $true }
    catch { return $false }
    finally { $probe.Stop() }
}

function Assert-FreeLocalPort([int] $Port) {
    if (!(Test-FreeLocalPort $Port)) {
        throw "Port $Port is occupied or unavailable. Stop the old service first. In VS Code use Terminal > Terminate Task. See docs/2026-12-01-vscode.md."
    }
}

function Check-Node {
    $version = & node.exe --version
    if ($LASTEXITCODE -or $version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {
        throw 'Node.js 24 or newer is required. Restart VS Code after installing Node.js.'
    }
    $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
    Write-Host "NODE_READY $version"
    Write-Host "NPM_READY $npm"
}

function Use-MySqlConnection {
    $config = Join-Path $root '.runtime/mysql-local/connection.json'
    if (!$env:REHAB_MYSQL_URL -and (Test-Path -LiteralPath $config)) {
        $local = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
        $env:REHAB_MYSQL_URL = $local.url
        $env:REHAB_MYSQL_USER = $local.user
        $env:REHAB_MYSQL_PASSWORD = $local.password
    }
    if (!$env:REHAB_MYSQL_URL) { throw 'Start the local MySQL task or set REHAB_MYSQL_URL, REHAB_MYSQL_USER and REHAB_MYSQL_PASSWORD.' }
}

if ($Service -eq 'Open') {
    Check-Node
    $javaRuntime = & (Join-Path $root 'server/start.ps1') -CheckOnly -PassThru
    $runtime = Join-Path $root '.runtime'
    New-Item -ItemType Directory -Force -Path $runtime | Out-Null
    $workspace = Join-Path $runtime 'vscode.code-workspace'
    $configuration = @{
        folders = @(@{ name = 'rehab-platform-next'; path = '..' })
        settings = @{
            'java.configuration.runtimes' = @(@{ name = "JavaSE-$($javaRuntime.JavaMajor)"; path = $javaRuntime.JavaHome; default = $true })
            'java.import.maven.java.home' = $javaRuntime.JavaHome
            'terminal.integrated.env.windows' = @{ JAVA_HOME = $javaRuntime.JavaHome; PATH = (Join-Path $javaRuntime.JavaHome 'bin') + ';${env:PATH}' }
        }
    }
    [System.IO.File]::WriteAllText($workspace, ($configuration | ConvertTo-Json -Depth 8), (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "WORKSPACE_READY $workspace"
    if (!$NoOpen) {
        & code.cmd --new-window $workspace
        if ($LASTEXITCODE) { throw 'Could not open VS Code. Open .runtime/vscode.code-workspace manually.' }
    }
    exit 0
}

if ($Service -eq 'Check') {
    Check-Node
    & (Join-Path $root 'server/start.ps1') -CheckOnly
    try { & (Join-Path $root 'server/mysql-local.ps1') -CheckOnly }
    catch { Write-Warning $_.Exception.Message }
    foreach ($port in @($WebPort, 8082, 3307, $DebugPort)) {
        if (Test-FreeLocalPort $port) { Write-Host "PORT_FREE $port" }
        else { Write-Warning "PORT_OCCUPIED_OR_UNAVAILABLE $port - stop the old service before starting development." }
    }
    Write-Host 'CHECK_COMPLETE'
    exit 0
}

if ($Service -eq 'Api') {
    Assert-FreeLocalPort 8082
    Assert-FreeLocalPort $DebugPort
    if ($WithMongo -and !$env:REHAB_MONGO_URI) { $env:REHAB_MONGO_URI = 'mongodb://127.0.0.1:27017' }
    Write-Host 'REHAB_API_START'
    if ($WithMySql) {
        Use-MySqlConnection
        & (Join-Path $root 'server/start.ps1') -DebugPort $DebugPort -JarName 'rehab-next-server-mysql' -ApplicationArgs @('--spring.profiles.active=mysql')
    } else {
        & (Join-Path $root 'server/start.ps1') -DebugPort $DebugPort
    }
    exit $LASTEXITCODE
}

if ($Service -eq 'MySql') {
    Assert-FreeLocalPort 3307
    Write-Host 'REHAB_MYSQL_START'
    & (Join-Path $root 'server/mysql-local.ps1')
    exit $LASTEXITCODE
}

if ($Service -eq 'ImportMySql') {
    Use-MySqlConnection
    if (!$H2File) { $H2File = Join-Path $root 'server/data/rehab-next.mv.db' }
    $H2File = (Resolve-Path -LiteralPath $H2File).Path
    & (Join-Path $root 'server/start.ps1') -JarName 'rehab-next-server-mysql' -ApplicationArgs @('--import-h2', $H2File)
    exit $LASTEXITCODE
}

if ($Service -eq 'Mongo') {
    Assert-FreeLocalPort 27017
    $portableMongo = Join-Path (Split-Path $root) '.tools/mongodb-8.0.16/bin/mongod.exe'
    $mongo = if (Test-Path -LiteralPath $portableMongo) { $portableMongo }
             else { (Get-Command mongod.exe -ErrorAction Stop).Source }
    $data = Join-Path $root '.runtime/mongo-data'
    New-Item -ItemType Directory -Force -Path $data | Out-Null
    & $mongo --bind_ip 127.0.0.1 --port 27017 --dbpath $data
    exit $LASTEXITCODE
}

Check-Node
Assert-FreeLocalPort $WebPort
Write-Host 'REHAB_WEB_START'
Push-Location -LiteralPath (Join-Path $root 'web')
try {
    if (!(Test-Path -LiteralPath 'node_modules/vite/bin/vite.js')) {
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'npm ci failed. Check the terminal output and retry.' }
    }
    & npm.cmd run dev -- --port $WebPort
    if ($LASTEXITCODE) { throw "Frontend terminated with exit code $LASTEXITCODE." }
} finally { Pop-Location }
