
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$rows = @()
for ($i = 1; $i -le $pres.Slides.Count; $i++) {
  $rows += [pscustomobject]@{ Index=$i; EntryEffect=$pres.Slides.Item($i).SlideShowTransition.EntryEffect }
}
$pres.Close(); $ppt.Quit()
$rows | ConvertTo-Json -Compress
