# Small window to paste an API key. The key is encrypted with Windows (DPAPI, current user) and stored in
# %LOCALAPPDATA%\Merlin\claves\<provider>.clave. It is never printed, logged or written in plain text.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Security
[System.Windows.Forms.Application]::EnableVisualStyles()

$providers = [ordered]@{
  'Anthropic (Claude)'    = 'anthropic'
  'OpenAI'                = 'openai'
  'Groq'                  = 'groq'
  'Google Gemini'         = 'gemini'
  'OpenRouter'            = 'openrouter'
  'Cerebras'              = 'cerebras'
  'Soniox (oído en vivo)' = 'soniox'
}

function Find-Provider([string]$key) {
  if ($key.StartsWith('sk-ant-')) { return 'Anthropic (Claude)' }
  if ($key.StartsWith('sk-or-')) { return 'OpenRouter' }
  if ($key.StartsWith('gsk_')) { return 'Groq' }
  if ($key.StartsWith('csk-')) { return 'Cerebras' }
  if ($key.StartsWith('AIza')) { return 'Google Gemini' }
  if ($key.StartsWith('sk-')) { return 'OpenAI' }
  return $null
}

$font = New-Object System.Drawing.Font('Segoe UI', 10)
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Merlin: guardar una clave'
$form.Font = $font
$form.ClientSize = New-Object System.Drawing.Size(480, 250)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true

$intro = New-Object System.Windows.Forms.Label
$intro.Text = 'Pega aquí la clave. Se guarda cifrada en este computador y no se muestra en ningún lado.'
$intro.SetBounds(20, 16, 440, 44)

$box = New-Object System.Windows.Forms.TextBox
$box.UseSystemPasswordChar = $true
$box.SetBounds(20, 66, 440, 28)

$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = 'Es de:'
$lbl.SetBounds(20, 112, 60, 24)

$combo = New-Object System.Windows.Forms.ComboBox
$combo.DropDownStyle = 'DropDownList'
$combo.SetBounds(84, 108, 250, 28)
foreach ($name in $providers.Keys) { [void]$combo.Items.Add($name) }

$save = New-Object System.Windows.Forms.Button
$save.Text = 'Guardar'
$save.SetBounds(350, 106, 110, 32)
$save.Enabled = $false

$status = New-Object System.Windows.Forms.Label
$status.SetBounds(20, 158, 440, 44)

$close = New-Object System.Windows.Forms.Button
$close.Text = 'Cerrar'
$close.SetBounds(350, 204, 110, 32)
$close.Add_Click({ $form.Close() })

$box.Add_TextChanged({
  $key = $box.Text.Trim()
  $found = Find-Provider $key
  if ($found) { $combo.SelectedItem = $found }
  $save.Enabled = ($key.Length -ge 12) -and ($combo.SelectedIndex -ge 0)
})
$combo.Add_SelectedIndexChanged({ $save.Enabled = ($box.Text.Trim().Length -ge 12) -and ($combo.SelectedIndex -ge 0) })

$save.Add_Click({
  try {
    $id = $providers[[string]$combo.SelectedItem]
    $dir = Join-Path $env:LOCALAPPDATA 'Merlin\claves'
    New-Item -ItemType Directory -Force $dir | Out-Null
    $bytes = [Text.Encoding]::UTF8.GetBytes($box.Text.Trim())
    $entropy = [Text.Encoding]::UTF8.GetBytes('Merlin-clave')
    $enc = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, 'CurrentUser')
    [IO.File]::WriteAllBytes((Join-Path $dir "$id.clave"), $enc)
    [Array]::Clear($bytes, 0, $bytes.Length)
    $box.Text = ''
    $status.ForeColor = [System.Drawing.Color]::FromArgb(0, 120, 60)
    $status.Text = "Guardada la clave de $($combo.SelectedItem). Puedes pegar otra o cerrar."
    [Console]::Out.WriteLine("GUARDADA $id")
  } catch {
    $status.ForeColor = [System.Drawing.Color]::Firebrick
    $status.Text = 'No se pudo guardar: ' + $_.Exception.Message
  }
})

$form.Controls.AddRange(@($intro, $box, $lbl, $combo, $save, $status, $close))
$form.AcceptButton = $save
$form.Add_Shown({ $form.Activate(); $box.Focus() })
[void]$form.ShowDialog()
