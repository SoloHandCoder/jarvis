param([Parameter(Mandatory)][string]$To, [Parameter(Mandatory)][string]$Message)
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public class Win {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, int f, int e);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string Title(IntPtr h) { var b = new StringBuilder(512); GetWindowText(h, b, 512); return b.ToString(); }
  public static void Focus(IntPtr h) { keybd_event(0x12, 0, 0, 0); keybd_event(0x12, 0, 2, 0); if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
}
'@
function Out-Json($o) { $o | ConvertTo-Json -Compress; exit 0 }
function Norm($s) { ($s.ToLower() -replace '[^a-z0-9]', '') }

$proc = Get-Process Discord, DiscordPTB, DiscordCanary -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1
if (-not $proc) { Out-Json @{ ok = $false; error = 'not-running' } }
$discord = $proc.MainWindowHandle
$previous = [Win]::GetForegroundWindow()
$oldClip = $null; try { $oldClip = [System.Windows.Forms.Clipboard]::GetText() } catch {}

function Restore {
  Start-Sleep -Milliseconds 150
  if ($previous -ne [IntPtr]::Zero -and $previous -ne $discord) { [Win]::Focus($previous) }
  try { if ($oldClip) { [System.Windows.Forms.Clipboard]::SetText($oldClip) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch {}
}
function Paste($text) { [System.Windows.Forms.Clipboard]::SetText($text); Start-Sleep -Milliseconds 60; [System.Windows.Forms.SendKeys]::SendWait('^v') }

[Win]::Focus($discord)
Start-Sleep -Milliseconds 350
if ([Win]::GetForegroundWindow() -ne $discord) { Restore; Out-Json @{ ok = $false; error = 'could-not-focus' } }

[System.Windows.Forms.SendKeys]::SendWait('^k'); Start-Sleep -Milliseconds 400
Paste $To; Start-Sleep -Milliseconds 900
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep -Milliseconds 900

$title = [Win]::Title($discord)
$want = Norm $To
if ($want.Length -lt 2 -or -not (Norm $title).Contains($want)) {
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Restore
  Out-Json @{ ok = $false; error = 'wrong-chat'; opened = $title }
}

Paste $Message; Start-Sleep -Milliseconds 150
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep -Milliseconds 300
Restore
Out-Json @{ ok = $true; chat = ($title -replace ' - Discord$', '') }
