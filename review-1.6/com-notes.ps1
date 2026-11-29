
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$rows = @()
for ($i = 1; $i -le $pres.Slides.Count; $i++) {
  $notes = ""
  foreach ($s in $pres.Slides.Item($i).NotesPage.Shapes) {
    if ($s.HasTextFrame -eq -1) { $notes += $s.TextFrame.TextRange.Text }
  }
  $rows += [pscustomobject]@{ Index=$i; Notes=$notes }
}
$pres.Close(); $ppt.Quit()
$rows | ConvertTo-Json -Compress
