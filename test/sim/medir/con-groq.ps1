# Runs a command with PATCH's Groq key as MERLIN_KEY_GROQ, only in memory and only for that command.
param([Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Command)
Add-Type -AssemblyName System.Security
$b = [IO.File]::ReadAllBytes("$env:LOCALAPPDATA\PATCH\groq.clave")
$env:MERLIN_KEY_GROQ = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b, [Text.Encoding]::UTF8.GetBytes('PATCH-groq'), 'CurrentUser'))
$b = $null
$code = 0
try { $rest = @($Command | Select-Object -Skip 1); & $Command[0] @rest; $code = $LASTEXITCODE } finally { Remove-Item Env:MERLIN_KEY_GROQ -ErrorAction SilentlyContinue }
exit $code
