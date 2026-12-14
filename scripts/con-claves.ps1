# Runs a command with the saved keys as environment variables (MERLIN_KEY_<PROVIDER>), only for that command.
# Keys are decrypted in memory and never printed. Example:
#   scripts\con-claves.ps1 npx vitest run --config vitest.sim.config.ts
param([Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Command)
Add-Type -AssemblyName System.Security
$dir = Join-Path $env:LOCALAPPDATA 'Merlin\claves'
$entropy = [Text.Encoding]::UTF8.GetBytes('Merlin-clave')
$names = @()
if (Test-Path $dir) {
  foreach ($f in Get-ChildItem $dir -Filter *.clave) {
    try {
      $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($f.FullName), $entropy, 'CurrentUser')
      $name = 'MERLIN_KEY_' + $f.BaseName.ToUpper()
      Set-Item -Path "Env:$name" -Value ([Text.Encoding]::UTF8.GetString($plain))
      [Array]::Clear($plain, 0, $plain.Length)
      $names += $name
    } catch {
      Write-Warning "No se pudo leer la clave $($f.BaseName)."
    }
  }
}
$code = 0
try {
  $rest = @($Command | Select-Object -Skip 1)
  & $Command[0] @rest
  $code = $LASTEXITCODE
} finally {
  foreach ($n in $names) { Remove-Item -Path "Env:$n" -ErrorAction SilentlyContinue }
}
exit $code
