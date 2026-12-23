# Brique voice dictation helper: listens to the default microphone and prints one JSON line per event.
#   {"type":"ready","engine":"winrt|sapi"}  {"type":"text","text":"..."}  {"type":"error","code":"...","message":"..."}
# Stops when stdin closes or receives "stop". Engine: Windows online dictation (WinRT, same quality as Win+H),
# falling back to the offline desktop recognizer (System.Speech) when online speech is turned off.
param([string]$Lang = 'fr-FR', [string]$Wave = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Say($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

# Stop request on stdin (any line, or stdin closed), read on a background thread.
# Console.In.ReadLineAsync is synchronous in Windows PowerShell and would block here: use the raw stream.
$stdinStream = [Console]::OpenStandardInput()
$stopBuffer = New-Object byte[] 64
$stopTask = $stdinStream.ReadAsync($stopBuffer, 0, 64)
function StopRequested { return $stopTask.IsCompleted }

function Use-Sapi {
  Add-Type -AssemblyName System.Speech
  $culture = [System.Globalization.CultureInfo]::new($Lang)
  $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq $Lang } | Select-Object -First 1
  if (-not $info) { Say @{ type = 'error'; code = 'no-recognizer'; message = "Aucune reconnaissance vocale $Lang sur ce PC." }; exit 2 }
  $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($info)
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  if ($Wave) { $engine.SetInputToWaveFile($Wave) } else {
    try { $engine.SetInputToDefaultAudioDevice() } catch { Say @{ type = 'error'; code = 'no-microphone'; message = 'Aucun micro trouvé.' }; exit 3 }
  }
  Say @{ type = 'ready'; engine = 'sapi' }
  while ($Wave -or -not (StopRequested)) {
    if ($Wave) {
      # Test mode: read the whole file, phrase by phrase, until its end.
      try { $result = $engine.Recognize() } catch { break }
      if (-not $result) { continue }
    } else {
      $result = $engine.Recognize([TimeSpan]::FromSeconds(4))
    }
    if ($result -and $result.Text) { Say @{ type = 'text'; text = $result.Text } }
  }
  $engine.Dispose()
}

function Use-WinRT {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.SpeechRecognition.SpeechRecognizer, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
  function Await($op, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    while (-not $task.Wait(250)) { if (StopRequested) { return $null } }
    return $task.Result
  }
  # No constraint added = Windows' predefined dictation grammar (PowerShell cannot call Constraints.Add on WinRT vectors).
  $recognizer = [Windows.Media.SpeechRecognition.SpeechRecognizer]::new([Windows.Globalization.Language]::new($Lang))
  $compiled = Await ($recognizer.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
  if ($compiled.Status -ne [Windows.Media.SpeechRecognition.SpeechRecognitionResultStatus]::Success) { throw "compile:$($compiled.Status)" }
  $recognizer.Timeouts.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
  $recognizer.Timeouts.EndSilenceTimeout = [TimeSpan]::FromSeconds(1.2)
  Say @{ type = 'ready'; engine = 'winrt' }
  while ($Wave -or -not (StopRequested)) {
    $result = Await ($recognizer.RecognizeAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionResult])
    if ($null -eq $result) { break }
    $status = "$($result.Status)"
    # Silence or a too-short pause just means "nothing said yet": listen again.
    if ($status -in @('TimeoutExceeded', 'UserCanceled', 'PauseLimitExceeded')) { continue }
    if ($status -ne 'Success') { throw "recognize:$status" }
    if ($result.Text) { Say @{ type = 'text'; text = $result.Text } }
  }
  $recognizer.Dispose()
}

try {
  if ($Wave) { Use-Sapi } else {
    try { Use-WinRT } catch {
      $why = $_.Exception.Message
      # 0x80045509 = online speech recognition is off in Windows privacy settings.
      if ($why -match '80045509|privacy|compile:') { Say @{ type = 'notice'; code = 'online-off'; message = $why } }
      else { Say @{ type = 'notice'; code = 'winrt-failed'; message = $why } }
      Use-Sapi
    }
  }
} catch {
  $msg = $_.Exception.Message
  $code = if ($msg -match '80070005|denied|refus') { 'mic-denied' } else { 'failed' }
  Say @{ type = 'error'; code = $code; message = $msg }
  exit 1
}
