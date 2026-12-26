# Windows' own text reader, for agent/reading.ts, which starts this and stops it.
#
# It is here as a script because the reader is a part of Windows that Node
# cannot call and PowerShell can. A picture comes in on standard input (width
# and height as two 32-bit numbers, then four bytes a pixel) and what it says
# goes back as one line of JSON. Nothing is written to disk, nothing is sent
# anywhere, and it ends when its input does, which is when the agent does.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]

$in = [Console]::OpenStandardInput()
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), (New-Object System.Text.UTF8Encoding $false))
function Write-Answer($answer) {
  $out.WriteLine((ConvertTo-Json -InputObject $answer -Compress -Depth 4))
  $out.Flush()
}

# In the languages Windows is set to, or else any it can read.
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
  $any = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Select-Object -First 1
  if ($any) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($any) }
}

# How PowerShell 5.1 waits for one of Windows' own background jobs.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$wait = $asTask.MakeGenericMethod([Windows.Media.Ocr.OcrResult])

function Read-Exactly([int]$count) {
  $bytes = New-Object byte[] $count
  $at = 0
  while ($at -lt $count) {
    $got = $in.Read($bytes, $at, $count - $at)
    if ($got -le 0) { exit 0 }
    $at += $got
  }
  , $bytes
}

while ($true) {
  $head = Read-Exactly 8
  $width = [BitConverter]::ToInt32($head, 0)
  $height = [BitConverter]::ToInt32($head, 4)
  $bytes = Read-Exactly ($width * $height * 4)
  if (-not $engine) { Write-Answer @{ error = 'no-language' }; continue }
  try {
    $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($bytes)
    $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer($buffer, 'Bgra8', $width, $height)
    $task = $wait.Invoke($null, @($engine.RecognizeAsync($bitmap)))
    $task.Wait()
    $bitmap.Dispose()
    # A flat row for each word, with the number of the line it is on.
    $words = New-Object System.Collections.ArrayList
    $number = 0
    foreach ($line in $task.Result.Lines) {
      foreach ($word in $line.Words) {
        $r = $word.BoundingRect
        [void]$words.Add(@{ line = $number; text = $word.Text; x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height })
      }
      $number++
    }
    Write-Answer @{ words = $words.ToArray() }
  } catch {
    Write-Answer @{ error = $_.Exception.Message }
  }
}
