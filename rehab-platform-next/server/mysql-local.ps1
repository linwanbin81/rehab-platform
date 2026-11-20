param([switch] $CheckOnly)

$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$toolRoot = Join-Path (Split-Path $project) '.tools'
$homePath = $env:REHAB_MYSQL_HOME
if (!$homePath) {
    $homePath = Get-ChildItem -LiteralPath $toolRoot -Directory -Filter 'mysql-8.4*-winx64' -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin/mysqld.exe') } |
        Select-Object -First 1 -ExpandProperty FullName
}
if (!$homePath) { throw 'Set REHAB_MYSQL_HOME to the extracted MySQL 8.4 Community Server folder.' }
$homePath = (Resolve-Path -LiteralPath $homePath).Path
$mysqlServer = Join-Path $homePath 'bin/mysqld.exe'
if (!(Test-Path -LiteralPath $mysqlServer -PathType Leaf)) {
    throw 'REHAB_MYSQL_HOME must point to a MySQL installation containing bin/mysqld.exe.'
}
if ($CheckOnly) {
    & $mysqlServer --version
    if ($LASTEXITCODE) { throw "MySQL could not run with exit code $LASTEXITCODE." }
    return
}

$runtime = (New-Item -ItemType Directory -Path (Join-Path $project '.runtime/mysql-local') -Force).FullName
$data = Join-Path $runtime 'data'
$connectionFile = Join-Path $runtime 'connection.json'
$bootstrap = Join-Path $runtime 'bootstrap.sql'
$encoding = New-Object System.Text.UTF8Encoding($false)
$connection = if (Test-Path -LiteralPath $connectionFile) {
    Get-Content -Raw -LiteralPath $connectionFile | ConvertFrom-Json
} else {
    $settings = [ordered]@{
        url = 'jdbc:mysql://127.0.0.1:3307/rehab_platform?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true'
        user = 'rehab_app'
        password = [guid]::NewGuid().ToString('N')
        adminPassword = [guid]::NewGuid().ToString('N')
    }
    [IO.File]::WriteAllText($connectionFile, ($settings | ConvertTo-Json), $encoding)
    $settings
}
if ($connection.password -notmatch '^[a-f0-9]{32}$' -or $connection.adminPassword -notmatch '^[a-f0-9]{32}$') {
    throw 'The local MySQL credential file was changed. Use REHAB_MYSQL_* environment variables for an external server.'
}

if (!(Test-Path -LiteralPath $data)) {
    & $mysqlServer --no-defaults --initialize-insecure "--basedir=$homePath" "--datadir=$data" --console
    if ($LASTEXITCODE) { throw "MySQL initialization failed with exit code $LASTEXITCODE." }
}

$sql = @"
CREATE DATABASE IF NOT EXISTS rehab_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs;
CREATE USER IF NOT EXISTS 'rehab_app'@'127.0.0.1' IDENTIFIED BY '$($connection.password)';
GRANT ALL PRIVILEGES ON rehab_platform.* TO 'rehab_app'@'127.0.0.1';
ALTER USER 'root'@'localhost' IDENTIFIED BY '$($connection.adminPassword)';
"@
[IO.File]::WriteAllText($bootstrap, $sql, $encoding)
try {
    & $mysqlServer --no-defaults "--basedir=$homePath" "--datadir=$data" --port=3307 --bind-address=127.0.0.1 --mysqlx=OFF --skip-log-bin --max-allowed-packet=64M "--init-file=$bootstrap" --console
    exit $LASTEXITCODE
} finally {
    if (Test-Path -LiteralPath $bootstrap) { Remove-Item -LiteralPath $bootstrap }
}
