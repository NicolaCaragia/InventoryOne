<#
.SYNOPSIS
    Laboratorio in localhost della VM collector: agent su Windows → Tornado in WSL → archivio → forwarder → PostgreSQL.

.DESCRIPTION
    Usa la configurazione vera di collector\config e l'agent del branch agent-automation: -AgentSource è una cartella
    con quel branch clonato (copiata in -LabDir\agent, senza credenziali, log e configurazione).
    Richiede WSL Debian con Tornado compilato in /root/tornado-src, postgresql e python3-psycopg (vedi collector\README.md).

        .\Start-Lab.ps1                   avvia tutto
        & "$LabDir\agent\agent.ps1"       l'agent esegue i check e invia
        .\Show-Lab.ps1                    archivio, righe nel database, stato del forwarder
        .\Stop-Lab.ps1                    ferma tutto
#>
param(
    [string]$LabDir = 'C:\temp\Claude\lab-collector',
    [string]$AgentSource = 'C:\temp\Claude\agent-wt'   # clone del branch agent-automation
)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Agent = Join-Path $LabDir 'agent'
if (-not (Test-Path (Join-Path $AgentSource 'agent.ps1'))) {
    throw "Agent non trovato in $AgentSource. Clona il branch agent-automation:  git clone -b agent-automation --single-branch <repository> $AgentSource"
}
function ConvertTo-WslPath([string]$p) { '/mnt/' + $p.Substring(0, 1).ToLower() + ($p.Substring(2) -replace '\\', '/') }

New-Item -ItemType Directory -Path $LabDir -Force | Out-Null
function New-Token { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ }) }
foreach ($t in '.token-agent', '.password-db') {
    $f = Join-Path $LabDir $t
    if (-not (Test-Path $f)) { New-Token | Set-Content -Path $f -NoNewline -Encoding ASCII }
}

# agent aggiornato dal branch agent-automation (senza git, credenziali, log e configurazione)
& robocopy.exe $AgentSource $Agent /MIR /XD .git secrets logs in-arrivo __pycache__ /XF .git config.json agent-id /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copia dell'agent non riuscita (robocopy $LASTEXITCODE)" }
@'
{
  "client": { "code": "LAB01", "name": "Laboratorio Srl" },
  "send": { "url": "http://localhost:8080/event/inv-LAB01", "secret": "tornado" },
  "defaults": { "timeout": 60 },
  "checks": [
    { "name": "esempio-locale", "note": "script di esempio: legge questo PC", "script": "esempi/esempio.ps1" }
  ]
}
'@ | Set-Content -Path (Join-Path $Agent 'config.json') -Encoding UTF8

# token del webhook cifrato, come  agent.ps1 -AddSecret tornado -Token
Add-Type -AssemblyName System.Security
New-Item -ItemType Directory -Path (Join-Path $Agent 'secrets') -Force | Out-Null
$tok = (Get-Content (Join-Path $LabDir '.token-agent') -Raw).Trim()
$bytes = [Text.Encoding]::UTF8.GetBytes((@{ token = $tok } | ConvertTo-Json -Compress))
[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'LocalMachine')) |
    Set-Content -Path (Join-Path $Agent 'secrets\tornado.secret') -Encoding ASCII

wsl.exe -d Debian -- bash -c "tr -d '\r' < '$(ConvertTo-WslPath (Join-Path $Here 'start.sh'))' | bash -s -- '$(ConvertTo-WslPath $LabDir)'"
if ($LASTEXITCODE -ne 0) { throw 'Il laboratorio non è partito' }
Write-Host "Pronto. Ora:  & '$Agent\agent.ps1'   e poi   .\Show-Lab.ps1" -ForegroundColor Green
