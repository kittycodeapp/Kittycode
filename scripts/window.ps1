# Starts KittyCode and takes a picture of its window as Windows shows it, top row included.
# With -Type, it opens a new file first and types that line, to see where the cursor stands:
#   pwsh scripts/window.ps1 -Program <path to kittycode.exe> -Out <picture.jpg> [-Type <line>]
# -Type goes to SendKeys, so the line must not contain + ^ % ~ ( ) { } [ ].
param([Parameter(Mandatory)][string]$Program, [string]$Out = 'window.jpg', [string]$Type)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Shot {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
}
'@

$process = Start-Process $Program -PassThru
try {
  for ($i = 0; $i -lt 30 -and $process.MainWindowHandle -eq [IntPtr]::Zero; $i++) {
    Start-Sleep -Seconds 1
    $process.Refresh()
  }
  if ($process.MainWindowHandle -eq [IntPtr]::Zero) { throw 'no window appeared' }
  # The window comes first, the application draws into it a moment later.
  Start-Sleep -Seconds 12

  if ($Type) {
    [void][Shot]::SetForegroundWindow($process.MainWindowHandle)
    Start-Sleep -Milliseconds 500
    [System.Windows.Forms.SendKeys]::SendWait('^n')
    Start-Sleep -Seconds 2
    [System.Windows.Forms.SendKeys]::SendWait($Type)
    Start-Sleep -Seconds 1
    # The cursor does not blink right after it moved: close suggestions, move away and back.
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}{LEFT}{RIGHT}')
    Start-Sleep -Milliseconds 150
  }

  $rect = New-Object Shot+Rect
  [void][Shot]::GetWindowRect($process.MainWindowHandle, [ref]$rect)
  $bitmap = New-Object System.Drawing.Bitmap ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $hdc = $graphics.GetHdc()
  [void][Shot]::PrintWindow($process.MainWindowHandle, $hdc, 2)
  $graphics.ReleaseHdc($hdc)

  $jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
    Where-Object MimeType -eq 'image/jpeg'
  $quality = New-Object System.Drawing.Imaging.EncoderParameters 1
  $quality.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter `
    ([System.Drawing.Imaging.Encoder]::Quality), 70L
  $bitmap.Save((Join-Path (Get-Location) $Out), $jpeg, $quality)
  "window: $($bitmap.Width) x $($bitmap.Height)"
  $graphics.Dispose()
  $bitmap.Dispose()
}
finally {
  Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
}
