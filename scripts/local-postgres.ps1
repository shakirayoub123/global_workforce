<#
.SYNOPSIS
  Portable Postgres + PostGIS for Windows machines without Docker or admin rights.

.DESCRIPTION
  Uses the official zip builds (no installer, no service, no admin):
    PostgreSQL  - EnterpriseDB Windows binaries
    PostGIS     - OSGeo Windows bundle
  Everything lives in %USERPROFILE%\workforce-pg (override with WORKFORCE_PG_HOME).
  The server listens on localhost:5432 only, with user app / password app and
  database workforce, matching .env.example and docker-compose.yml.

.EXAMPLE
  pnpm db:local setup    # first time: download, create the database cluster, start
  pnpm db:local start    # after a reboot
  pnpm db:local stop
  pnpm db:local status
#>
param(
  [ValidateSet('setup', 'start', 'stop', 'status')]
  [string]$Command = 'status'
)

$ErrorActionPreference = 'Stop'

$PgVersion = '17.12'
$PostgisVersion = '3.7.0'
$Port = 5432
$User = 'app'
$Password = 'app'
$Database = 'workforce'

$Root = if ($env:WORKFORCE_PG_HOME) { $env:WORKFORCE_PG_HOME } else { Join-Path $env:USERPROFILE 'workforce-pg' }
$PgHome = Join-Path $Root 'pgsql'
$Bin = Join-Path $PgHome 'bin'
$Data = Join-Path $Root 'data'
$Log = Join-Path $Root 'postgres.log'
$Downloads = Join-Path $Root 'downloads'

# Windows' own tools: when run from Git Bash, plain tar/curl resolve to Git's versions.
$Tar = Join-Path $env:SystemRoot 'System32/tar.exe'
$Curl = Join-Path $env:SystemRoot 'System32/curl.exe'

$PgUrl = "https://get.enterprisedb.com/postgresql/postgresql-$PgVersion-1-windows-x64-binaries.zip"
$PostgisName = "postgis-bundle-pg17-${PostgisVersion}x64"
$PostgisUrl = "https://download.osgeo.org/postgis/windows/pg17/$PostgisName.zip"

function Invoke-Download([string]$Url, [string]$Dest) {
  if (Test-Path $Dest) { Write-Host "Already downloaded: $(Split-Path $Dest -Leaf)"; return }
  Write-Host "Downloading $Url"
  # curl.exe ships with Windows 10+ and is much faster than Invoke-WebRequest on PowerShell 5.1.
  & $Curl -fL --retry 3 -o "$Dest.part" $Url
  if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
  Move-Item "$Dest.part" $Dest
}

function Invoke-Pg([string]$Exe, [string[]]$Arguments) {
  & (Join-Path $Bin $Exe) @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Exe failed with exit code $LASTEXITCODE" }
}

function Test-Running {
  if (-not (Test-Path (Join-Path $Data 'postmaster.pid'))) { return $false }
  & (Join-Path $Bin 'pg_ctl.exe') status -D $Data *> $null
  return ($LASTEXITCODE -eq 0)
}

function Start-Db {
  if (Test-Running) { Write-Host "Postgres is already running on localhost:$Port"; return }
  # Launch through the Windows shell (no handle inheritance). Otherwise the server inherits
  # this console's or pipe's handles and the calling terminal never sees the command finish.
  # WaitForExit waits for pg_ctl only; Start-Process -Wait would also wait for the server.
  $p = Start-Process -FilePath (Join-Path $Bin 'pg_ctl.exe') `
    -ArgumentList @('start', '-D', "`"$Data`"", '-l', "`"$Log`"", '-o', "`"-p $Port`"", '-w') `
    -WindowStyle Hidden -PassThru
  $p.WaitForExit()
  if ($p.ExitCode -ne 0) { throw "pg_ctl start failed; see $Log" }
  Write-Host "Postgres running on localhost:$Port (log: $Log)"
}

function Install-Db {
  New-Item -ItemType Directory -Force -Path $Downloads | Out-Null

  if (-not (Test-Path (Join-Path $Bin 'postgres.exe'))) {
    $zip = Join-Path $Downloads "postgresql-$PgVersion.zip"
    Invoke-Download $PgUrl $zip
    Write-Host 'Extracting PostgreSQL...'
    & $Tar -xf $zip -C $Root
    if ($LASTEXITCODE -ne 0) { throw 'Extracting PostgreSQL failed' }
  }

  if (-not (Test-Path (Join-Path $PgHome 'share\extension\postgis.control'))) {
    $zip = Join-Path $Downloads "$PostgisName.zip"
    Invoke-Download $PostgisUrl $zip
    Write-Host 'Extracting PostGIS into PostgreSQL...'
    $tmp = Join-Path $Downloads 'postgis'
    if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    & $Tar -xf $zip -C $tmp
    if ($LASTEXITCODE -ne 0) { throw 'Extracting PostGIS failed' }
    $bundle = Join-Path $tmp $PostgisName
    # Never overwrite PostgreSQL's own files. The bundle ships its own builds of DLLs that
    # PostgreSQL already has (libcurl, libssl, libcrypto, zlib1, ...), and its libcurl.dll
    # needs libnghttp2 and libbrotli DLLs that it doesn't put in bin, so CREATE EXTENSION
    # postgis fails with "could not load library postgis-3.dll". PostGIS works with
    # PostgreSQL's versions of these DLLs.
    foreach ($dir in 'bin', 'lib', 'share') {
      $src = Join-Path $bundle $dir
      Get-ChildItem -Path $src -Recurse -File | ForEach-Object {
        $dest = Join-Path (Join-Path $PgHome $dir) $_.FullName.Substring($src.Length + 1)
        if (-not (Test-Path $dest)) {
          New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
          Copy-Item -LiteralPath $_.FullName -Destination $dest
        }
      }
    }
    Remove-Item -Recurse -Force $tmp
  }

  if (-not (Test-Path (Join-Path $Data 'PG_VERSION'))) {
    Write-Host 'Creating the database cluster...'
    $pwFile = Join-Path $Root 'pwfile.tmp'
    Set-Content -Path $pwFile -Value $Password -NoNewline -Encoding ascii
    try {
      Invoke-Pg 'initdb.exe' @('-D', $Data, '-U', $User, "--pwfile=$pwFile", '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C')
    } finally {
      Remove-Item $pwFile -Force
    }
  }

  Start-Db

  $env:PGPASSWORD = $Password
  $exists = & (Join-Path $Bin 'psql.exe') -h localhost -p $Port -U $User -d postgres -tAc "select 1 from pg_database where datname = '$Database'"
  if ($exists -ne '1') { Invoke-Pg 'createdb.exe' @('-h', 'localhost', '-p', "$Port", '-U', $User, $Database) }
  Invoke-Pg 'psql.exe' @('-h', 'localhost', '-p', "$Port", '-U', $User, '-d', $Database, '-v', 'ON_ERROR_STOP=1', '-c', 'CREATE EXTENSION IF NOT EXISTS postgis; SELECT postgis_version();')

  Write-Host ''
  Write-Host "Ready: postgres://${User}:${Password}@localhost:$Port/$Database"
  Write-Host 'Next: copy .env.example to .env (if you have not), then run pnpm db:migrate'
}

switch ($Command) {
  'setup' { Install-Db }
  'start' { Start-Db }
  'stop' {
    if (Test-Running) { Invoke-Pg 'pg_ctl.exe' @('stop', '-D', $Data, '-m', 'fast') } else { Write-Host 'Postgres is not running' }
  }
  'status' {
    if (Test-Running) { Write-Host "Running on localhost:$Port (data: $Data)" } else { Write-Host "Not running (data: $Data)" }
  }
}
