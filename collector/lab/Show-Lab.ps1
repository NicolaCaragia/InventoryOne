<#
    Mostra cosa è successo nel laboratorio:
    - archivio della VM:   archive\<CLIENTE>\<giorno>.jsonl  (scritto da Tornado)
    - InventoryOne finto:  inventoryone-ricevuti.jsonl      (consegnato dal forwarder)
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

Write-Host "`nConsegnati a InventoryOne (finto)" -ForegroundColor Cyan
$rec = Join-Path $LabDir 'inventoryone-ricevuti.jsonl'
if (-not (Test-Path $rec)) { Write-Host '  ancora niente' } else {
    foreach ($l in (Get-Content $rec -Encoding UTF8 | Where-Object { $_.Trim() })) {
        $d = $l | ConvertFrom-Json
        $when = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]$d.received_ms).LocalDateTime
        Write-Host ("  {0:yyyy-MM-dd HH:mm:ss}  cliente {1} «{2}»  agent su {3}" -f $when, $d.client.code, $d.client.name, $d.report.agent.host)
        foreach ($c in $d.report.checks) { Write-Host ("      check {0,-16} ok={1,-5} {2}" -f $c.name, $c.ok, $c.error) }
        foreach ($m in $d.report.machines) { Write-Host ("      {0} | {1} | {2} | {3} | seriale {4}" -f $m.kind, $m.vendor, $m.name, $m.version, $m.serial) }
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
if ($rej) { Write-Host ("  rifiutati da InventoryOne: {0}" -f (($rej | ForEach-Object Name) -join ', ')) -ForegroundColor Yellow }
