# Instala o actualiza Pista en Windows (entrada 76 de la bitácora).
# Uso, en PowerShell:
#   irm https://raw.githubusercontent.com/lgdecaillet-bit/pista/main/instalar.ps1 | iex
# Baja la última versión publicada, la deja en %LOCALAPPDATA%\Programs\Pista, crea el acceso del menú Inicio y la
# abre. Volver a correrlo actualiza Pista. Las claves y los ajustes viven aparte (%APPDATA%\pista) y no se tocan.
& {
$ErrorActionPreference = 'Stop'
$repo = 'lgdecaillet-bit/pista'
$destino = Join-Path $env:LOCALAPPDATA 'Programs\Pista'
$tmp = Join-Path $env:TEMP ('pista-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$zip = "$tmp.zip"

Write-Host ''
Write-Host '  Pista, de Plogy'
Write-Host '  - Bajando la última versión (unos 150 MB)...'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
try {
  Invoke-WebRequest "https://github.com/$repo/releases/latest/download/Pista-Windows.zip" -OutFile $zip -UseBasicParsing
} catch {
  # Mientras el repositorio sea privado, la descarga pública falla: se intenta con la sesión de GitHub CLI.
  if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'No pude bajar Pista. Revisa tu conexión y vuelve a intentarlo.' }
  & gh release download --repo $repo --pattern 'Pista-Windows.zip' --output $zip --clobber
  if ($LASTEXITCODE -ne 0) { throw 'No pude bajar Pista. Revisa tu conexión y vuelve a intentarlo.' }
}

Expand-Archive $zip -DestinationPath $tmp -Force
# Desde la entrada 72 el zip trae una carpeta Pista; las versiones anteriores traen los archivos sueltos.
$origen = if (Test-Path (Join-Path $tmp 'Pista\Pista.exe')) { Join-Path $tmp 'Pista' } else { $tmp }
if (-not (Test-Path (Join-Path $origen 'Pista.exe'))) { throw 'Lo que bajé no trae Pista.exe.' }

$abiertas = Get-Process Pista -ErrorAction SilentlyContinue
if ($abiertas) {
  Write-Host '  - Cierro la Pista que estaba abierta...'
  $abiertas | Stop-Process -Force
  Start-Sleep -Seconds 2
}

Write-Host "  - Copiando a $destino..."
New-Item -ItemType Directory -Force $destino | Out-Null
& robocopy $origen $destino /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "No pude copiar Pista a $destino." }
Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue

$exe = Join-Path $destino 'Pista.exe'
$atajo = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Pista.lnk'))
$atajo.TargetPath = $exe
$atajo.WorkingDirectory = $destino
$atajo.Description = 'Pista: te dice qué responder en tus reuniones'
$atajo.Save()

# Se abre a través del Explorador, como un doble clic, con el entorno normal del usuario.
Start-Process explorer.exe -ArgumentList "`"$exe`""
Write-Host ''
Write-Host '  Listo: Pista quedó instalada y abierta. La encuentras en el menú Inicio.'
Write-Host '  Si Windows dice que Smart App Control la bloqueó, lee la sección «Instalar» del README.'
Write-Host ''
}
