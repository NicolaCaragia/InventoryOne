<#
    Mostra cosa è successo nel laboratorio:
    - archivio della VM:   archive\<CLIENTE>\<giorno>.jsonl          (scritto da Tornado)
    - database:            tabella collector_reports nel PostgreSQL  (scritto dal forwarder)
    - stato del forwarder: quanto resta da consegnare
#>
param([string]$LabDir = 'C:\temp\Claude\lab-collector')
$ErrorActionPreference = 'Stop'

Write-Host "Archivio (Tornado)" -ForegroundColor Cyan
$files = Get-ChildItem (Join-Path $LabDir 'archive') -Recurse -Filter *.jsonl -ErrorAction SilentlyContinue
if (-not $files) { Write-Host '  vuoto' }
foreach ($f in $files) {
    $n = @(Get-Content $f.FullName | Where-Object { $_.Trim() }).Count
    Write-Host ("  {0}\{1}: {2} rapporti, {3} byte" -f $f.Directory.Name, $f.Name, $n, $f.Length)
}

Write-Host "`nDatabase: collector_reports (PostgreSQL di prova)" -ForegroundColor Cyan
$sql = "select id, client_code, client_name, agent_client, agent_host, to_char(received_at at time zone 'Europe/Rome','YYYY-MM-DD HH24:MI:SS'), " +
       "jsonb_array_length(report->'machines'), (select string_agg(m->>'name' || ' ' || coalesce(m->>'version',''), '; ') from jsonb_array_elements(report->'machines') m) " +
       "from collector_reports order by id"
$rows = $sql | wsl.exe -d Debian -- bash -c "runuser -u postgres -- psql -h /var/tmp/collector-lab-pg -p 55432 -d inventoryone -X -A -t -F '~' 2>/dev/null"
if ($LASTEXITCODE -ne 0) { Write-Host "  database non raggiungibile (fermo?)" -ForegroundColor Yellow }
elseif (-not $rows) { Write-Host '  nessuna riga' }
else {
    foreach ($r in $rows) {
        $c = $r -split '~'
        $warn = if ($c[3] -and $c[3] -ne $c[1]) { "   (l'agent si dichiara $($c[3]))" } else { '' }
        Write-Host ("  #{0}  {5}  cliente {1} «{2}»  agent su {4}  macchine {6}: {7}{8}" -f $c[0], $c[1], $c[2], $c[3], $c[4], $c[5], $c[6], $c[7], $warn)
    }
}

Write-Host "`nForwarder" -ForegroundColor Cyan
$state = Join-Path $LabDir 'forwarder\state.json'
$offsets = if (Test-Path $state) { (Get-Content $state -Raw | ConvertFrom-Json).files } else { $null }
foreach ($f in $files) {
    $rel = "$($f.Directory.Name)/$($f.Name)"
    $done = if ($offsets -and $offsets.$rel) { [int64]$offsets.$rel } else { 0 }
    $left = $f.Length - $done
    Write-Host ("  {0}: {1}" -f $rel, $(if ($left -le 0) { 'tutto consegnato' } else { "$left byte da consegnare" }))
}
$rej = Get-ChildItem (Join-Path $LabDir 'forwarder\rejected') -Filter *.jsonl -ErrorAction SilentlyContinue
if ($rej) { Write-Host ("  rifiutati: {0}" -f (($rej | ForEach-Object Name) -join ', ')) -ForegroundColor Yellow }
