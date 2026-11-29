
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$slide = $pres.Slides.Item(1)
$shapes = @()
foreach ($s in $slide.Shapes) {
  $shapes += [pscustomobject]@{ Left=$s.Left; Top=$s.Top; Width=$s.Width; Height=$s.Height }
}
$pres.Close(); $ppt.Quit()
$shapes | ConvertTo-Json -Compress
