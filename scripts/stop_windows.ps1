<#
.SYNOPSIS
    Stop and remove the FinAlly container. The data volume is NOT removed,
    so your portfolio and trade history survive. Safe to run repeatedly.

.EXAMPLE
    .\scripts\stop_windows.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

# This script inspects $LASTEXITCODE from docker itself, so a non-zero exit from a
# native command must not throw (PowerShell 7.4+ turns those into terminating errors).
if (Test-Path Variable:PSNativeCommandUseErrorActionPreference) {
    $PSNativeCommandUseErrorActionPreference = $false
}

function Write-Failure($Message) {
    Write-Host "Error: $Message" -ForegroundColor Red
}

$ContainerName = 'finally'
$VolumeName = 'finally-data'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Failure 'docker is not installed or not on PATH.'
    exit 1
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Failure 'The Docker daemon is not running.'
    exit 1
}

docker container inspect $ContainerName *> $null
if ($LASTEXITCODE -eq 0) {
    Write-Host "Stopping $ContainerName..."
    docker stop $ContainerName *> $null
    docker rm $ContainerName *> $null
    Write-Host "Stopped and removed '$ContainerName'."
} else {
    Write-Host "No '$ContainerName' container is running - nothing to do."
}

Write-Host "The '$VolumeName' volume was kept. To wipe your data: docker volume rm $VolumeName"
