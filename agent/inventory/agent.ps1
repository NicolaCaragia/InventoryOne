<#
.SYNOPSIS
    Agent di InventoryOne: lancia i check descritti in config.json, raccoglie i risultati e li invia a Tornado.

.DESCRIPTION
    L'agent non sa niente dei vendor: legge config.json, e per ogni check lancia lo script indicato (cartella scripts\)
    con i suoi argomenti. Gli script .py girano con il Python portabile in python\, gli script .ps1 con PowerShell.

    Contratto con gli script (vedi README.md):
      - argomenti:   quelli di "args" nel config, passati come  --chiave valore
      - credenziali: mai sulla riga di comando; nelle variabili d'ambiente INV_USER, INV_PASSWORD, INV_TOKEN
      - risultato:   su stdout un JSON  {"machines": [ {...}, ... ]}; codice di uscita 0 = riuscito
      - errore:      codice di uscita diverso da 0, messaggio su stderr

    Tutti i risultati (e gli errori dei check) vanno in un unico rapporto, inviato al webhook di Tornado.

.EXAMPLE
    .\agent.ps1                        esegue tutti i check e invia il rapporto
.EXAMPLE
    .\agent.ps1 -DryRun                esegue tutti i check e mostra il rapporto, senza inviarlo
.EXAMPLE
    .\agent.ps1 -Check fw01            esegue un solo check e ne mostra l'uscita (per provare uno script)
.EXAMPLE
    .\agent.ps1 -AddSecret fw01-api    salva cifrate le credenziali "fw01-api" (chiede utente e password, o token)
.EXAMPLE
    .\agent.ps1 -ListSecrets           elenca i nomi delle credenziali salvate (non i valori)
#>
[CmdletBinding(DefaultParameterSetName = 'Run')]
param(
    [Parameter(ParameterSetName = 'Run')][switch]$DryRun,
    [Parameter(ParameterSetName = 'Check', Mandatory)][string]$Check,
    [Parameter(ParameterSetName = 'AddSecret', Mandatory)][ValidatePattern('^[A-Za-z0-9._-]{1,64}$')][string]$AddSecret,
    [Parameter(ParameterSetName = 'AddSecret')][switch]$Token,
    [Parameter(ParameterSetName = 'RemoveSecret', Mandatory)][ValidatePattern('^[A-Za-z0-9._-]{1,64}$')][string]$RemoveSecret,
    [Parameter(ParameterSetName = 'ListSecrets', Mandatory)][switch]$ListSecrets,
    [string]$ConfigPath = ''
)

$ErrorActionPreference = 'Stop'
$AgentVersion = '0.1.0'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path   # in PowerShell 5.1 $PSScriptRoot è vuoto nei parametri
if (-not $ConfigPath) { $ConfigPath = Join-Path $Root 'config.json' }
$ScriptsDir = Join-Path $Root 'scripts'
$SecretsDir = Join-Path $Root 'secrets'
$LogsDir = Join-Path $Root 'logs'
$PythonExe = Join-Path $Root 'python\python.exe'
Add-Type -AssemblyName System.Security

# ======================================================================= registro
function Write-Log([string]$Level, [string]$Message) {
    $line = '{0:yyyy-MM-dd HH:mm:ss} {1,-5} {2}' -f (Get-Date), $Level, $Message
    if (-not (Test-Path $LogsDir)) { New-Item -ItemType Directory -Path $LogsDir | Out-Null }
    $log = Join-Path $LogsDir 'agent.log'
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 2MB) { Move-Item $log "$log.1" -Force }
    Add-Content -Path $log -Value $line -Encoding UTF8
    # avvisi ed errori su stderr: stdout resta pulito (con -DryRun contiene solo il JSON del rapporto)
    if ($Level -ne 'INFO') { [Console]::Error.WriteLine($line) } else { Write-Verbose $line }
}

# ======================================================================= credenziali (DPAPI, ambito macchina)
# Cifrate con DPAPI "LocalMachine": si decifrano solo su questo server (anche dall'attività pianificata che gira come
# SYSTEM). La cartella secrets\ è accessibile solo a SYSTEM e Amministratori.
function Initialize-SecretsDir {
    if (-not (Test-Path $SecretsDir)) { New-Item -ItemType Directory -Path $SecretsDir | Out-Null }
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in 'S-1-5-18', 'S-1-5-32-544') {   # SYSTEM, Amministratori
        $id = New-Object Security.Principal.SecurityIdentifier $sid
        $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule $id, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    Set-Acl -Path $SecretsDir -AclObject $acl
}

function Protect-Text([string]$Text) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
    [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'LocalMachine'))
}

function Unprotect-Text([string]$Base64) {
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($Base64), $null, 'LocalMachine')
    [Text.Encoding]::UTF8.GetString($bytes)
}

function ConvertFrom-Secure([Security.SecureString]$s) {
    $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}

function Get-Secret([string]$Name) {
    $file = Join-Path $SecretsDir "$Name.secret"
    if (-not (Test-Path $file)) { throw "Credenziale «$Name» non trovata: aggiungila con  .\agent.ps1 -AddSecret $Name" }
    Unprotect-Text (Get-Content -Path $file -Raw) | ConvertFrom-Json
}

# ======================================================================= esecuzione di un check
function ConvertTo-Argument([string]$a) {
    # quotatura per la riga di comando di Windows (regole di CommandLineToArgvW)
    if ($a -ne '' -and $a -notmatch '[\s"]') { return $a }
    '"' + ($a -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}

function Get-ArgumentList($ArgsObject, [string]$Prefix) {
    # Python: --chiave valore   ·   PowerShell: -Chiave valore   ·   true = solo l'opzione, false = niente
    $list = New-Object System.Collections.Generic.List[string]
    if ($null -eq $ArgsObject) { return $list }
    foreach ($p in $ArgsObject.PSObject.Properties) {
        if ($p.Name -notmatch '^[A-Za-z][A-Za-z0-9_-]*$') { throw "Nome di argomento non valido: «$($p.Name)»" }
        if ($p.Value -is [bool]) { if ($p.Value) { $list.Add("$Prefix$($p.Name)") }; continue }
        if ($null -eq $p.Value) { continue }
        $list.Add("$Prefix$($p.Name)")
        $list.Add([string]$p.Value)
    }
    $list
}

function Resolve-CheckScript([string]$Relative) {
    $full = [IO.Path]::GetFullPath((Join-Path $ScriptsDir $Relative))
    $base = [IO.Path]::GetFullPath($ScriptsDir).TrimEnd('\') + '\'
    if (-not $full.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { throw "Lo script deve stare dentro la cartella scripts: «$Relative»" }
    if (-not (Test-Path $full -PathType Leaf)) { throw "Script non trovato: scripts\$Relative" }
    $full
}

function Invoke-CheckScript($Cfg, $CheckDef, [int]$DefaultTimeout) {
    $script = Resolve-CheckScript $CheckDef.script
    $ext = [IO.Path]::GetExtension($script).ToLowerInvariant()
    $argList = @(Get-ArgumentList $CheckDef.args $(if ($ext -eq '.ps1') { '-' } else { '--' }))
    switch ($ext) {
        '.py'  {
            if (-not (Test-Path $PythonExe)) { throw "Python portabile non trovato in python\: lancia  .\tools\Get-PortablePython.ps1" }
            $exe = $PythonExe; $pre = @('-X', 'utf8', $script)
        }
        '.ps1' { $exe = (Get-Command powershell.exe).Source; $pre = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $script) }
        default { throw "Tipo di script non gestito: $ext (servono .py o .ps1)" }
    }

    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $exe
    $psi.Arguments = (@($pre) + $argList | ForEach-Object { ConvertTo-Argument $_ }) -join ' '
    $psi.WorkingDirectory = Split-Path $script
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [Text.Encoding]::UTF8
    $psi.CreateNoWindow = $true
    # informazioni per lo script, e le credenziali solo nell'ambiente del processo figlio
    $psi.EnvironmentVariables['INV_CLIENT'] = [string]$Cfg.client.code
    $psi.EnvironmentVariables['INV_CLIENT_NAME'] = [string]$Cfg.client.name
    $psi.EnvironmentVariables['INV_CHECK'] = [string]$CheckDef.name
    $psi.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
    foreach ($k in 'INV_USER', 'INV_PASSWORD', 'INV_TOKEN') { $psi.EnvironmentVariables.Remove($k) }
    if ($CheckDef.secret) {
        $sec = Get-Secret $CheckDef.secret
        if ($sec.user) { $psi.EnvironmentVariables['INV_USER'] = [string]$sec.user }
        if ($sec.password) { $psi.EnvironmentVariables['INV_PASSWORD'] = [string]$sec.password }
        if ($sec.token) { $psi.EnvironmentVariables['INV_TOKEN'] = [string]$sec.token }
    }

    $timeout = if ($CheckDef.timeout) { [int]$CheckDef.timeout } else { $DefaultTimeout }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $proc = [Diagnostics.Process]::Start($psi)
    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    if (-not $proc.WaitForExit($timeout * 1000)) {
        try { & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null } catch { }
        throw "Tempo scaduto: il check non ha risposto entro $timeout secondi"
    }
    $proc.WaitForExit()
    [pscustomobject]@{
        ExitCode = $proc.ExitCode
        Stdout   = $outTask.Result
        Stderr   = $errTask.Result
        Ms       = [int]$sw.Elapsed.TotalMilliseconds
    }
}

function Read-CheckOutput([string]$Stdout) {
    $text = $Stdout.Trim()
    if (-not $text) { throw 'Lo script non ha scritto niente su stdout (serve un JSON {"machines": [...]})' }
    try { $obj = $text | ConvertFrom-Json } catch { throw "L'uscita dello script non è un JSON valido: $($text.Substring(0, [Math]::Min(200, $text.Length)))" }
    if ($null -eq $obj.PSObject.Properties['machines']) { throw 'Nel JSON dello script manca "machines"' }
    @($obj.machines)
}

# ======================================================================= configurazione
function Read-Config {
    if (-not (Test-Path $ConfigPath)) { throw "Configurazione non trovata: $ConfigPath (parti da config.example.json)" }
    $cfg = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.client -isnot [pscustomobject]) { throw 'config.json: "client" deve essere { "code": "ACME01", "name": "Nome del cliente" }' }
    if ([string]$cfg.client.code -notmatch '^[A-Za-z0-9]{3,12}$') { throw 'config.json: "client.code" deve essere il codice cliente di InventoryOne (3-12 lettere o numeri)' }
    $name = ([string]$cfg.client.name).Trim()
    if (-not $name -or $name.Length -gt 80) { throw 'config.json: "client.name" è obbligatorio (massimo 80 caratteri)' }
    if (-not $cfg.checks) { throw 'config.json: nessun check in "checks"' }
    $names = @{}
    foreach ($c in $cfg.checks) {
        if ($c.name -notmatch '^[A-Za-z0-9._-]{1,64}$') { throw "config.json: nome di check non valido «$($c.name)»" }
        if ($names.ContainsKey($c.name)) { throw "config.json: il check «$($c.name)» compare due volte" }
        $names[$c.name] = $true
        if (-not $c.script) { throw "config.json: al check «$($c.name)» manca «script»" }
    }
    $cfg
}

function Get-AgentId {
    $file = Join-Path $Root 'agent-id'
    if (-not (Test-Path $file)) { [guid]::NewGuid().ToString() | Set-Content -Path $file -Encoding ASCII }
    (Get-Content -Path $file -Raw).Trim()
}

# ======================================================================= invio a Tornado
function Send-Report($Cfg, [string]$ReportJson) {
    $url = [string]$Cfg.send.url
    if (-not $url) { throw 'config.json: manca "send.url" (indirizzo del webhook di Tornado)' }
    $uri = [Uri]$url
    if ($uri.Scheme -ne 'https' -and $uri.Host -notin 'localhost', '127.0.0.1') { throw 'L''indirizzo di invio deve essere https:// (il token viaggia nell''indirizzo)' }
    $tok = (Get-Secret ([string]$Cfg.send.secret)).token
    if (-not $tok) { throw "La credenziale «$($Cfg.send.secret)» deve contenere un token (aggiungila con -AddSecret $($Cfg.send.secret) -Token)" }

    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    # day (UTC): la VM collector archivia in <CLIENTE>/<giorno>.jsonl
    # client: il codice di config.json; la VM lo confronta con quello del webhook e segnala se non coincidono
    $body = [Text.Encoding]::UTF8.GetBytes((@{ day = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd'); client = [string]$Cfg.client.code
                                              report = $ReportJson } | ConvertTo-Json -Compress))
    $params = @{ Uri = '{0}?token={1}' -f $url, [Uri]::EscapeDataString($tok); Method = 'Post'; ContentType = 'application/json; charset=utf-8'
                 Body = $body; UseBasicParsing = $true; TimeoutSec = 60 }
    if ($Cfg.send.proxy) { $params.Proxy = [string]$Cfg.send.proxy }
    foreach ($wait in 0, 30, 120) {
        Start-Sleep -Seconds $wait
        try {
            $r = Invoke-WebRequest @params
            Write-Log 'INFO' ("Rapporto inviato ({0} byte): risposta {1}" -f $body.Length, $r.StatusCode)
            return
        } catch {
            $code = $null
            if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
            if ($code -in 401, 404, 413) { throw "Rapporto rifiutato da Tornado (HTTP $code): controlla send.url e la credenziale «$($Cfg.send.secret)»" }
            Write-Log 'WARN' ("Invio non riuscito ({0}): {1}" -f $code, $_.Exception.Message)
        }
    }
    throw 'Invio non riuscito dopo 3 tentativi'
}

# ======================================================================= comandi
try {
    switch ($PSCmdlet.ParameterSetName) {
        'AddSecret' {
            Initialize-SecretsDir
            if ($Token) {
                $value = @{ token = (ConvertFrom-Secure (Read-Host "Token per «$AddSecret»" -AsSecureString)) }
            } else {
                $user = Read-Host "Utente per «$AddSecret»"
                $value = @{ user = $user; password = (ConvertFrom-Secure (Read-Host "Password per «$AddSecret»" -AsSecureString)) }
            }
            Protect-Text ($value | ConvertTo-Json -Compress) | Set-Content -Path (Join-Path $SecretsDir "$AddSecret.secret") -Encoding ASCII
            Write-Host "Credenziale «$AddSecret» salvata (cifrata, leggibile solo su questo server)."
            exit 0
        }
        'RemoveSecret' {
            Remove-Item -Path (Join-Path $SecretsDir "$RemoveSecret.secret") -ErrorAction SilentlyContinue
            Write-Host "Credenziale «$RemoveSecret» tolta."
            exit 0
        }
        'ListSecrets' {
            Get-ChildItem -Path $SecretsDir -Filter '*.secret' -ErrorAction SilentlyContinue | ForEach-Object { $_.BaseName }
            exit 0
        }
        'Check' {
            $cfg = Read-Config
            $c = @($cfg.checks | Where-Object name -eq $Check)
            if (-not $c) { throw "Check «$Check» non trovato in config.json" }
            $defTimeout = if ($cfg.defaults.timeout) { [int]$cfg.defaults.timeout } else { 120 }
            $r = Invoke-CheckScript $cfg $c[0] $defTimeout
            Write-Host "Codice di uscita: $($r.ExitCode)   durata: $($r.Ms) ms"
            if ($r.Stderr.Trim()) { Write-Host "--- stderr"; Write-Host $r.Stderr.Trim() -ForegroundColor Yellow }
            Write-Host "--- stdout"; Write-Host $r.Stdout.Trim()
            if ($r.ExitCode -eq 0) { $m = Read-CheckOutput $r.Stdout; Write-Host "--- contratto rispettato: $(@($m).Count) macchine" -ForegroundColor Green }
            exit $r.ExitCode
        }
        'Run' {
            $cfg = Read-Config
            $defTimeout = if ($cfg.defaults.timeout) { [int]$cfg.defaults.timeout } else { 120 }
            $started = Get-Date
            $machines = New-Object System.Collections.ArrayList
            $results = New-Object System.Collections.ArrayList
            foreach ($c in $cfg.checks) {
                if ($c.PSObject.Properties['enabled'] -and $c.enabled -eq $false) { continue }
                $res = [ordered]@{ name = [string]$c.name; script = [string]$c.script; ok = $false; ms = 0; machines = 0; error = '' }
                $sw = [Diagnostics.Stopwatch]::StartNew()
                try {
                    $r = Invoke-CheckScript $cfg $c $defTimeout
                    $res.ms = $r.Ms
                    if ($r.ExitCode -ne 0) {
                        $msg = ($r.Stderr.Trim() -split "`n")[-1]
                        throw ("uscito con codice {0}{1}" -f $r.ExitCode, $(if ($msg) { ": $msg" } else { '' }))
                    }
                    foreach ($m in (Read-CheckOutput $r.Stdout)) {
                        $m | Add-Member -NotePropertyName check -NotePropertyValue ([string]$c.name) -Force
                        [void]$machines.Add($m)
                    }
                    $res.ok = $true
                    $res.machines = @($machines | Where-Object check -eq $c.name).Count
                    Write-Log 'INFO' ("Check {0}: {1} macchine in {2} ms" -f $c.name, $res.machines, $res.ms)
                } catch {
                    $res.ms = [int]$sw.Elapsed.TotalMilliseconds
                    $res.error = $_.Exception.Message.Substring(0, [Math]::Min(500, $_.Exception.Message.Length))
                    Write-Log 'WARN' ("Check {0}: {1}" -f $c.name, $res.error)
                }
                [void]$results.Add($res)
            }
            $report = [ordered]@{
                schema   = 1
                agent    = [ordered]@{ id = Get-AgentId; version = $AgentVersion; host = $env:COMPUTERNAME }
                client   = [ordered]@{ code = [string]$cfg.client.code; name = ([string]$cfg.client.name).Trim() }
                started  = $started.ToUniversalTime().ToString('o')
                finished = (Get-Date).ToUniversalTime().ToString('o')
                machines = @($machines)
                checks   = @($results)
            }
            $json = $report | ConvertTo-Json -Depth 10 -Compress
            if (-not (Test-Path $LogsDir)) { New-Item -ItemType Directory -Path $LogsDir | Out-Null }
            $report | ConvertTo-Json -Depth 10 | Set-Content -Path (Join-Path $LogsDir 'last-report.json') -Encoding UTF8
            $failed = @($results | Where-Object { -not $_.ok }).Count
            if ($DryRun) {
                [Console]::Out.WriteLine(($report | ConvertTo-Json -Depth 10))
                [Console]::Error.WriteLine(("--- {0} check, {1} falliti, {2} macchine (non inviato: -DryRun)" -f $results.Count, $failed, $machines.Count))
                exit 0
            }
            Send-Report $cfg $json
            exit 0
        }
    }
} catch {
    Write-Log 'ERROR' $_.Exception.Message
    exit 1
}
