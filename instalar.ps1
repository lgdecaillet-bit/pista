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
# Si Windows la bloquea, el Explorador no da error: se revisa si Pista quedó corriendo.
$abierta = $false
foreach ($i in 1..10) {
  Start-Sleep -Seconds 1
  if (Get-Process Pista -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { $abierta = $true; break }
}
Write-Host ''
if ($abierta) {
  Write-Host '  Listo: Pista quedó instalada y abierta. La encuentras en el menú Inicio.'
} else {
  Write-Host '  Pista quedó instalada, pero Windows no la dejó abrir.'
  Write-Host '  Si viste el aviso de Smart App Control: Pista todavía no está firmada y Windows bloquea los'
  Write-Host '  programas nuevos sin firma. A veces la deja pasar al rato: ábrela más tarde desde el menú Inicio.'
  Write-Host "  Más detalles en https://github.com/$repo#instalar"
}
Write-Host ''
Write-Host '  Pista no escucha hasta que pulsas el botón de empezar la reunión. Desde ahí manda el audio a Groq'
Write-Host '  y el texto a Claude, con tus propias claves, sin pasar por ningún servidor de Plogy. Las reuniones'
Write-Host '  y sus notas se guardan solo en este computador, en %APPDATA%\pista\pista.db. Si prendes el'
Write-Host '  anotador IA, que viene apagado, también manda el texto a Claude cada cierto tiempo. El brief'
Write-Host '  de una reunión va a Claude solo cuando lo pides con «Generar brief», en la Central. Tu perfil'
Write-Host '  y el contexto de tus modos, si los escribes, van solo dentro de esos pedidos; la marca de tus'
Write-Host '  briefs y los PDF que exportas se quedan en este computador.'
Write-Host "  Política de privacidad: https://github.com/$repo/blob/main/PRIVACIDAD.md"
Write-Host ''
}
