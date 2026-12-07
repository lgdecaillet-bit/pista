# Fase 0: comprueba que la ventana de Merlin no sale en las capturas de Windows.
# Abre la ventana de prueba (magenta, protegida) y una de control (verde, normal),
# captura la pantalla con cada método, oculta y vuelve a mostrar la protegida, y repite.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\check-capture.ps1
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path $PSScriptRoot -Parent
$electron = Join-Path $root 'spikes\node_modules\electron\dist\electron.exe'
$spike = Join-Path $root 'spikes\stealth\main.js'
$pixels = Join-Path $PSScriptRoot 'lib\pixels.js'
$out = Join-Path $root ('spikes\stealth\captures\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $out | Out-Null

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Drawing;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr h, out uint a);
  [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static void Shot(string path, int w, int h) {
    using (var b = new Bitmap(w, h)) { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(0, 0, 0, 0, new Size(w, h)); b.Save(path); }
  }
}
'@
[W]::SetProcessDPIAware() | Out-Null

function Read-State { Get-Content (Join-Path $out 'state.json') -Raw | ConvertFrom-Json }
function Wait-Phase($p) {
  for ($i = 0; $i -lt 120; $i++) {
    try { $s = Read-State; if ($s.phase -eq $p) { return $s } } catch {}
    Start-Sleep -Milliseconds 250
  }
  throw "La ventana de prueba no llegó a la fase $p"
}
function Get-Attrs($hwnd) {
  $h = [IntPtr][Int64]$hwnd
  $aff = 0; [W]::GetWindowDisplayAffinity($h, [ref]$aff) | Out-Null
  $ex = [Int64][W]::GetWindowLongPtr($h, -20)
  $owner = [W]::GetWindow($h, 4)
  $tool = [bool]($ex -band 0x80); $app = [bool]($ex -band 0x40000)
  [pscustomobject]@{
    afinidad = ('0x{0:X2}' -f $aff) + $(if ($aff -eq 0x11) { ' (excluida de captura)' } elseif ($aff -eq 1) { ' (solo monitor: recuadro negro)' } else { ' (sin protección)' })
    siempreEncima = [bool]($ex -band 0x8)
    noActivable = [bool]($ex -band 0x08000000)
    ventanaHerramienta = $tool
    enAltTab = ([W]::IsWindowVisible($h) -and ($app -or (-not $tool -and $owner -eq [IntPtr]::Zero)))
  }
}
function Invoke-Ff([string[]]$a, [int]$timeoutMs = 15000) {
  $p = Start-Process ffmpeg -ArgumentList (@('-loglevel', 'error', '-y') + $a) -NoNewWindow -PassThru -RedirectStandardError (Join-Path $out 'ff.err')
  $null = $p.Handle  # PowerShell 5.1 loses ExitCode unless the handle is opened right away
  if (-not $p.WaitForExit($timeoutMs)) { Stop-Process -Id $p.Id -Force; return -2 }  # no frame delivered
  return $p.ExitCode
}
function Measure-Img($img, $s) {
  # A file, because PowerShell 5.1 strips the quotes from JSON passed to native programs.
  $rf = Join-Path $out 'rects.json'
  @{ prot = $s.protected.rect; ctrl = $s.control.rect } | ConvertTo-Json -Compress | Set-Content -Encoding ascii $rf
  (& node $pixels $img $rf) | ConvertFrom-Json
}

$methods = @(
  @{ id = 'gdigrab'; name = 'GDI (BitBlt): Zoom antiguo, capturas clásicas'; kind = 'screen' },
  @{ id = 'ddagrab'; name = 'Desktop Duplication: OBS, Teams, Zoom'; kind = 'screen' },
  @{ id = 'gfxcapture'; name = 'Windows.Graphics.Capture: Meet en Chrome, Recortes'; kind = 'screen' },
  @{ id = 'powershell'; name = 'CopyFromScreen (.NET)'; kind = 'screen' },
  @{ id = 'gfxctrl'; name = 'Compartir solo una ventana (control verde)'; kind = 'ctrlwindow' },
  @{ id = 'gfxwindow'; name = 'Compartir solo la ventana de Merlin'; kind = 'window' }
)

function Capture($m, $s, $tag) {
  $img = Join-Path $out "$tag-$($m.id).png"  # $out has no spaces; tags must not either
  $w = $s.display.w; $h = $s.display.h
  switch ($m.id) {
    'gdigrab'    { $c = Invoke-Ff @('-f', 'gdigrab', '-offset_x', '0', '-offset_y', '0', '-video_size', "${w}x${h}", '-i', 'desktop', '-frames:v', '1', $img) }
    'ddagrab'    { $c = Invoke-Ff @('-f', 'lavfi', '-i', 'ddagrab=output_idx=0:framerate=5', '-frames:v', '1', '-vf', 'hwdownload,format=bgra', $img) }
    'gfxcapture' { $c = Invoke-Ff @('-f', 'lavfi', '-i', 'gfxcapture=monitor_idx=0', '-frames:v', '1', '-vf', 'hwdownload,format=bgra', $img) }
    'powershell' { try { [W]::Shot($img, $w, $h); $c = 0 } catch { $c = 1 } }
    'gfxctrl'    { $c = Invoke-Ff @('-f', 'lavfi', '-i', "gfxcapture=hwnd=$($s.control.hwnd)", '-frames:v', '1', '-vf', 'hwdownload,format=bgra', $img) 8000 }
    'gfxwindow'  { $c = Invoke-Ff @('-f', 'lavfi', '-i', "gfxcapture=hwnd=$($s.protected.hwnd)", '-frames:v', '1', '-vf', 'hwdownload,format=bgra', $img) 8000 }
  }
  if ($c -ne 0 -or -not (Test-Path $img)) {
    $err = (Get-Content (Join-Path $out 'ff.err') -Raw -ErrorAction SilentlyContinue)
    if ($m.kind -eq 'window') { return @{ verdict = 'oculta'; detail = $(if ($c -eq -2) { 'Windows no entrega ninguna imagen' } else { 'Windows no deja capturarla' }) } }
    if ($m.kind -eq 'ctrlwindow') { return @{ verdict = 'sin control'; detail = 'no se pudo capturar la ventana verde; prueba no válida' } }
    return @{ verdict = 'ERROR'; detail = "$err".Trim() }
  }
  $r = Measure-Img $img $s
  if ($m.kind -eq 'ctrlwindow') {
    if ($r.whole.green -gt 0.5) { return @{ verdict = 'se ve (correcto)'; detail = "verde $($r.whole.green)" } }
    return @{ verdict = 'sin control'; detail = "verde $($r.whole.green); prueba no válida" }
  }
  if ($m.kind -eq 'window') {
    if ($r.whole.magenta -gt 0.01) { return @{ verdict = 'VISIBLE'; detail = "magenta $($r.whole.magenta)" } }
    return @{ verdict = 'oculta'; detail = "imagen sin contenido (negro $($r.whole.black))" }
  }
  if ($r.rects.ctrl.green -lt 0.8) { return @{ verdict = 'sin control'; detail = "la ventana verde no se ve ($($r.rects.ctrl.green)); prueba no válida" } }
  if ($r.whole.magenta -gt 0.002) { return @{ verdict = 'VISIBLE'; detail = "magenta $($r.whole.magenta)" } }
  if ($r.rects.prot.black -gt 0.5) { return @{ verdict = 'RECUADRO NEGRO'; detail = "negro $($r.rects.prot.black)" } }
  return @{ verdict = 'oculta'; detail = "control verde $($r.rects.ctrl.green), magenta 0" }
}

function Capture-All($s, $tag) {
  foreach ($m in $methods) {
    $res = $null
    for ($try = 1; $try -le 3; $try++) {
      $res = Capture $m $s $tag
      if ($res.verdict -ne 'sin control') { break }
      Start-Sleep -Seconds 1
    }
    [pscustomobject]@{ momento = $tag; metodo = $m.name; resultado = $res.verdict; detalle = $res.detail }
  }
}

$proc = Start-Process $electron -ArgumentList @("`"$spike`"", "--state=`"$out`"") -PassThru
try {
  $s = Wait-Phase 'initial'
  Start-Sleep -Seconds 2
  $attrs = Get-Attrs $s.protected.hwnd
  $rows = @(Capture-All $s 'inicio')
  Set-Content (Join-Path $out 'cmd.txt') 'reshow'
  $s = Wait-Phase 'reshown'
  Start-Sleep -Seconds 1
  $attrs2 = Get-Attrs $s.protected.hwnd
  $rows += Capture-All $s 'reaparece'
} finally {
  Set-Content (Join-Path $out 'cmd.txt') 'quit'
  Start-Sleep -Milliseconds 800
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}

$os = (Get-CimInstance Win32_OperatingSystem)
$report = [pscustomobject]@{
  fecha = (Get-Date -Format 'yyyy-MM-dd HH:mm'); windows = "$($os.Caption) $($os.Version)"; electron = $s.electron
  escala = $s.scale; pantalla = "$($s.display.w)x$($s.display.h)"
  ventana = $attrs; ventanaTrasMostrar = $attrs2; capturas = $rows
}
$report | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 (Join-Path $out 'resultado.json')
Write-Host "`nWindows: $($report.windows) · Electron $($report.electron) · escala $($report.escala)"
Write-Host "Atributos de la ventana protegida:"; $attrs | Format-List | Out-String | Write-Host
$rows | Format-Table -AutoSize -Wrap | Out-String -Width 200 | Write-Host
Write-Host "Capturas y resultado en: $out"
$bad = @($rows | Where-Object { $_.resultado -notin @('oculta', 'se ve (correcto)') })
if ($bad.Count) { exit 1 } else { exit 0 }
