<#
    Check: versione di Windows (con livello di patch), hardware e numero di serie.

    -ComputerName   computer da interrogare via WinRM (CIM). Vuoto = questo computer.
                    Credenziali (facoltative): INV_USER / INV_PASSWORD dalla credenziale del check;
                    senza, si usa l'account con cui gira l'agent.

    Risultato (contratto dell'agent): su stdout {"machines": [ ... ]}, codice di uscita 0.
    version = build completa con il livello di patch, es. 10.0.20348.2849 (Windows Server 2022, patch di novembre).
#>
param([string]$ComputerName = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # stdout e stderr in UTF-8, come li legge l'agent (accenti compresi)
$HKLM = [uint32]2147483650
$CurrentVersion = 'SOFTWARE\Microsoft\Windows NT\CurrentVersion'

try {
    $cim = @{}
    $session = $null
    if ($ComputerName) {
        $opt = @{ ComputerName = $ComputerName; OperationTimeoutSec = 30 }
        if ($env:INV_USER -and $env:INV_PASSWORD) {
            $pw = ConvertTo-SecureString $env:INV_PASSWORD -AsPlainText -Force
            $opt.Credential = New-Object Management.Automation.PSCredential ($env:INV_USER, $pw)
        }
        try { $session = New-CimSession @opt } catch { throw "${ComputerName}: WinRM non raggiungibile o accesso negato ($($_.Exception.Message.Split([Environment]::NewLine)[0]))" }
        $cim.CimSession = $session
    }

    $os = Get-CimInstance @cim -ClassName Win32_OperatingSystem
    $cs = Get-CimInstance @cim -ClassName Win32_ComputerSystem
    $bios = Get-CimInstance @cim -ClassName Win32_BIOS

    # livello di patch (UBR) e rilascio (es. 24H2) dal registro, anche da remoto (StdRegProv)
    function Get-RegValue([string]$Name, [string]$Method, [string]$Field) {
        $r = Invoke-CimMethod @cim -Namespace root/default -ClassName StdRegProv -MethodName $Method `
             -Arguments @{ hDefKey = $HKLM; sSubKeyName = $CurrentVersion; sValueName = $Name }
        if ($r.ReturnValue -eq 0) { $r.$Field } else { $null }
    }
    $ubr = Get-RegValue 'UBR' 'GetDWORDValue' 'uValue'
    $release = Get-RegValue 'DisplayVersion' 'GetStringValue' 'sValue'
    if (-not $release) { $release = Get-RegValue 'ReleaseId' 'GetStringValue' 'sValue' }

    $hw = '{0} {1} {2}' -f $cs.Manufacturer, $cs.Model, $bios.SerialNumber
    $virtual = $hw -match 'VMware|Virtual Machine|Microsoft Corporation Virtual|KVM|QEMU|Xen|HVM domU|VirtualBox|Nutanix|Proxmox|Parallels'
    $kind = if ($os.ProductType -eq 1) { 'workstation' } else { 'server' }   # 1 = PC; 2 = controller di dominio; 3 = server
    $version = if ($null -ne $ubr) { '{0}.{1}' -f $os.Version, $ubr } else { [string]$os.Version }

    $machine = [ordered]@{
        kind    = $kind
        vendor  = 'Microsoft'
        name    = [string]$cs.Name
        model   = ('{0} {1}' -f $cs.Manufacturer, $cs.Model).Trim()
        serial  = ([string]$bios.SerialNumber).Trim()
        version = $version
        extra   = [ordered]@{
            os           = [string]$os.Caption
            release      = [string]$release
            build        = [string]$os.BuildNumber
            patch        = $ubr
            architecture = [string]$os.OSArchitecture
            virtual      = [bool]$virtual
            domain       = [string]$cs.Domain
            last_boot    = $os.LastBootUpTime.ToUniversalTime().ToString('o')
            installed    = $os.InstallDate.ToUniversalTime().ToString('o')
        }
    }
    [Console]::Out.WriteLine((@{ machines = @($machine) } | ConvertTo-Json -Depth 5 -Compress))
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 2
} finally {
    if ($session) { Remove-CimSession $session }
}
