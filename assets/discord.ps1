$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$AE = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
$PC = [System.Windows.Automation.PropertyCondition]

$proc = Get-Process Discord, DiscordPTB, DiscordCanary -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1
if (-not $proc) { @{ ok = $true; running = $false } | ConvertTo-Json -Compress; exit 0 }
$root = $AE::FromHandle($proc.MainWindowHandle)
$btnType = New-Object $PC ($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)

function Find-Button([string[]]$names) {
  foreach ($n in $names) {
    $c = New-Object System.Windows.Automation.AndCondition($btnType, (New-Object $PC ($AE::NameProperty, $n)))
    $el = $root.FindFirst($TS::Descendants, $c)
    if ($el) { return $el }
  }
  return $null
}

$m = $null
for ($i = 0; $i -lt 6 -and -not $m; $i++) {
  $m = Find-Button @('Mute', 'Unmute')
  if (-not $m) { Start-Sleep -Milliseconds 400 }
}
if (-not $m) { @{ ok = $false; running = $true; error = 'not-readable' } | ConvertTo-Json -Compress; exit 0 }
$d = Find-Button @('Deafen', 'Undeafen')
$call = Find-Button @('Disconnect')
@{ ok = $true; running = $true; muted = ($m.Current.Name -eq 'Unmute'); deafened = ($d -and $d.Current.Name -eq 'Undeafen'); inCall = [bool]$call } | ConvertTo-Json -Compress
