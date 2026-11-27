# Ferma il laboratorio della VM collector (Tornado, forwarder, PostgreSQL di prova) in WSL
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$wsl = '/mnt/' + $here.Substring(0, 1).ToLower() + ($here.Substring(2) -replace '\\', '/') + '/stop.sh'
wsl.exe -d Debian -- bash -c "tr -d '\r' < '$wsl' | bash"
