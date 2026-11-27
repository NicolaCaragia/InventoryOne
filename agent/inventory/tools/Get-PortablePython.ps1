<#
.SYNOPSIS
    Prepara il Python portabile dentro la cartella dell'agent (inventory\python\): niente da installare sul server.

.DESCRIPTION
    - scarica da python.org la distribuzione «embeddable» ufficiale (zip, circa 10 MB) e la estrae in python\
    - abilita i pacchetti aggiuntivi e aggiunge scripts\_lib al percorso di ricerca (per «import inventory_agent»)
    - installa pip e le librerie elencate in scripts\requirements.txt

    Si lancia una volta, su un PC con Internet; poi la cartella inventory\ si copia così com'è sul server di
    management (che quindi non ha bisogno di Internet per Python). Rilanciarlo aggiorna le librerie.

.EXAMPLE
    .\tools\Get-PortablePython.ps1
.EXAMPLE
    .\tools\Get-PortablePython.ps1 -Version 3.12.10 -Force      riscarica da zero
#>
[CmdletBinding()]
param(
    [ValidatePattern('^3\.\d+\.\d+$')][string]$Version = '3.12.10',
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot
$Py = Join-Path $Root 'python'
$Exe = Join-Path $Py 'python.exe'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

if ($Force -and (Test-Path $Py)) { Remove-Item $Py -Recurse -Force }
if (-not (Test-Path $Exe)) {
    $zip = Join-Path $env:TEMP "python-$Version-embed-amd64.zip"
    $url = "https://www.python.org/ftp/python/$Version/python-$Version-embed-amd64.zip"
    Write-Host "Scarico $url"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $Py -Force
    Remove-Item $zip

    # file ._pth: decide dove Python cerca i moduli. Si abilita «import site» (per pip e le librerie) e si aggiunge scripts\_lib
    $pth = Get-ChildItem -Path $Py -Filter 'python*._pth' | Select-Object -First 1
    $lines = Get-Content $pth.FullName | ForEach-Object { if ($_ -match '^#\s*import site') { 'import site' } else { $_ } }
    $lines += '..\scripts\_lib'
    Set-Content -Path $pth.FullName -Value $lines -Encoding ASCII
    Write-Host "Python $Version estratto in $Py"
}

& $Exe -m pip --version *> $null
if ($LASTEXITCODE -ne 0) {
    $getPip = Join-Path $env:TEMP 'get-pip.py'
    Write-Host 'Scarico pip (bootstrap.pypa.io)'
    Invoke-WebRequest -Uri 'https://bootstrap.pypa.io/get-pip.py' -OutFile $getPip -UseBasicParsing
    & $Exe $getPip --no-warn-script-location --disable-pip-version-check | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Installazione di pip non riuscita' }
    Remove-Item $getPip
}

$req = Join-Path $Root 'scripts\requirements.txt'
if (Test-Path $req) {
    Write-Host 'Installo le librerie di scripts\requirements.txt'
    & $Exe -m pip install --disable-pip-version-check --no-warn-script-location -q -r $req | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Installazione delle librerie non riuscita' }
}
# i lanciatori in python\Scripts (pip.exe...) contengono il percorso assoluto di questa cartella: non funzionerebbero
# dopo averla copiata su un altro server. Si tolgono; pip si usa con  python\python.exe -m pip
Remove-Item (Join-Path $Py 'Scripts') -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $Py -Recurse -Directory -Filter __pycache__ | Remove-Item -Recurse -Force
& $Exe -c "import sys, inventory_agent; print('Pronto: Python', sys.version.split()[0])"
