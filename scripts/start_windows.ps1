<#
.SYNOPSIS
    Build (if needed) and run the FinAlly container. Safe to run repeatedly.

.PARAMETER Build
    Force a rebuild of the image even if it already exists.

.PARAMETER Open
    Open the app in your default browser once it is up.

.EXAMPLE
    .\scripts\start_windows.ps1 -Build -Open
#>
[CmdletBinding()]
param(
    [switch]$Build,
    [switch]$Open
)

$ErrorActionPreference = 'Stop'

# This script inspects $LASTEXITCODE from docker itself, so a non-zero exit from a
# native command must not throw (PowerShell 7.4+ turns those into terminating errors).
if (Test-Path Variable:PSNativeCommandUseErrorActionPreference) {
    $PSNativeCommandUseErrorActionPreference = $false
}

function Write-Failure($Message) {
    Write-Host "Error: $Message" -ForegroundColor Red
}

$ImageName = 'finally'
$ContainerName = 'finally'
$VolumeName = 'finally-data'
$Port = 8000
$Url = "http://localhost:$Port"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $ProjectRoot '.env'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Failure 'docker is not installed or not on PATH. Install Docker Desktop: https://docs.docker.com/get-docker/'
    exit 1
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Failure 'The Docker daemon is not running. Start Docker Desktop and try again.'
    exit 1
}

if (-not (Test-Path $EnvFile)) {
    Write-Host 'No .env found - creating one from .env.example.'
    Copy-Item (Join-Path $ProjectRoot '.env.example') $EnvFile
    Write-Host "Edit $EnvFile and add your OPENROUTER_API_KEY to enable the AI chat panel."
}

docker image inspect $ImageName *> $null
$imageMissing = ($LASTEXITCODE -ne 0)

if ($Build -or $imageMissing) {
    Write-Host "Building $ImageName image..."
    docker build -t $ImageName $ProjectRoot
    if ($LASTEXITCODE -ne 0) {
        Write-Failure 'Docker build failed.'
        exit 1
    }
}

# Idempotent: drop any container from a previous run before starting a new one.
# The named volume is untouched, so the database survives.
docker container inspect $ContainerName *> $null
if ($LASTEXITCODE -eq 0) {
    Write-Host "Removing existing '$ContainerName' container (data volume is preserved)..."
    docker rm -f $ContainerName *> $null
}

Write-Host "Starting $ContainerName..."
docker run -d --name $ContainerName -v "${VolumeName}:/app/db" -p "${Port}:8000" --env-file $EnvFile $ImageName *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Failure 'Failed to start the container.'
    exit 1
}

Write-Host 'Waiting for the app to become healthy...'
for ($i = 0; $i -lt 60; $i++) {
    try {
        Invoke-WebRequest -Uri "$Url/api/health" -UseBasicParsing -TimeoutSec 2 | Out-Null
        Write-Host ''
        Write-Host "FinAlly is running at $Url"
        if ($Open) { Start-Process $Url }
        Write-Host "Logs:  docker logs -f $ContainerName"
        Write-Host 'Stop:  .\scripts\stop_windows.ps1'
        exit 0
    } catch {
        Start-Sleep -Seconds 1
    }
}

Write-Failure "The container started but did not report healthy within 60s. Check the logs with: docker logs $ContainerName"
exit 1
