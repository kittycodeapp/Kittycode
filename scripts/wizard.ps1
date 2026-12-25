# Clicks through the installer as a person would and takes a picture of every page:
#   pwsh scripts/wizard.ps1 -Setup <path to the setup program> -Out <folder>
# It installs the application. Meant for CI machines, which are thrown away afterwards.
param([Parameter(Mandatory)][string]$Setup, [string]$Out = 'wizard')
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  public delegate bool Visit(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr window, Visit visit, IntPtr data);

  // What a page shows in words, for the log. Text inside input fields is not readable this way.
  public static string Words(IntPtr window) {
    var found = new StringBuilder();
    EnumChildWindows(window, (child, data) => {
      var text = new StringBuilder(160);
      if (IsWindowVisible(child) && GetWindowText(child, text, 160) > 0)
        found.Append(" | ").Append(text.ToString().Replace("\r", " ").Replace("\n", " "));
      return true;
    }, IntPtr.Zero);
    return found.ToString();
  }
}
'@

function Get-Text($window) {
  $text = New-Object System.Text.StringBuilder 200
  [void][Win]::GetWindowText($window, $text, 200)
  $text.ToString()
}

New-Item -ItemType Directory -Force $Out | Out-Null
$process = Start-Process $Setup -PassThru
$page = 0
for ($attempt = 0; $attempt -lt 30 -and $page -lt 10; $attempt++) {
  Start-Sleep -Seconds 3
  $process.Refresh()
  if ($process.HasExited) { break }
  $window = $process.MainWindowHandle
  if ($window -eq [IntPtr]::Zero) { continue }
  # Control 1 is the wizard's Next, I Agree, Install or Finish button.
  $button = [Win]::GetDlgItem($window, 1)
  if (![Win]::IsWindowEnabled($button)) { continue }

  $page++
  $rect = New-Object Win+Rect
  [void][Win]::GetWindowRect($window, [ref]$rect)
  $bitmap = New-Object System.Drawing.Bitmap ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $hdc = $graphics.GetHdc()
  [void][Win]::PrintWindow($window, $hdc, 2)
  $graphics.ReleaseHdc($hdc)
  $bitmap.Save((Join-Path (Resolve-Path $Out) "page-$page.png"))
  $graphics.Dispose()
  $bitmap.Dispose()
  "page ${page}: $(Get-Text $window), button '$(Get-Text $button)'"
  "  shows$([Win]::Words($window))"

  [void][Win]::PostMessage($window, 0x0111, [IntPtr]1, $button)
}
# The last page starts the application.
Start-Sleep -Seconds 5
Get-Process kittycode -ErrorAction SilentlyContinue | Stop-Process -Force
if (!$process.HasExited) {
  $process | Stop-Process -Force
  throw "the wizard did not finish after $page pages"
}
"the wizard finished after $page pages"
