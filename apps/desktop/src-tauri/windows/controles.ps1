# Lee lo que Windows enseña en sus controles multimedia y pausa desde ahí.
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $null = $task.Wait(10000)
  $task.Result
}
$manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$properties = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$sessions = Await ($manager::RequestAsync()) $manager
foreach ($session in $sessions.GetSessions()) {
  $media = Await ($session.TryGetMediaPropertiesAsync()) $properties
  $timeline = $session.GetTimelineProperties()
  "$($session.SourceAppUserModelId) | $($media.Title) | $($timeline.Position) de $($timeline.EndTime)"
  Await ($session.TryPauseAsync()) ([bool])
}
