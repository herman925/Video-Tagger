param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
$note = [string][char]0x6E2C + [char]0x8A66 + [char]0x8A18 + [char]0x9304
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($File)
try {
    foreach ($name in @('xl/workbook.xml','xl/worksheets/sheet1.xml','[Content_Types].xml')) {
        if (!$zip.GetEntry($name)) { throw 'Missing workbook part.' }
    }
    $cells = foreach ($name in @('xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml')) {
        $part = $zip.GetEntry($name)
        if (!$part) { continue }
        $reader = [IO.StreamReader]::new($part.Open())
        try {
            $doc = [xml]$reader.ReadToEnd()
            $doc.SelectNodes("//*[local-name()='t' or local-name()='v']") | ForEach-Object { $_.InnerText }
        } finally { $reader.Dispose() }
    }
    if ($cells -notcontains 'GUEST-QA' -or $cells -notcontains $note -or
        !($cells -match '^(?:2(?:\.0+)?|00:00:02(?:\.000)?)$') -or !($cells -match '^(?:5(?:\.0+)?|00:00:05(?:\.000)?)$')) {
        throw 'Exported sheet differs from the fixture ID, times or Chinese remarks.'
    }
} finally { $zip.Dispose() }
if (![type]::GetTypeFromProgID('Excel.Application')) {
    Write-Output 'Workbook XML contains the ID, times and Chinese remarks. Excel application unavailable on this image.'
    return
}
$excel = New-Object -ComObject Excel.Application
try {
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.AutomationSecurity = 3
    $book = $excel.Workbooks.Open($File, 0, $true)
    $values = $book.Sheets.Item(1).UsedRange.Value2
    if ($values.GetLength(0) -lt 2 -or $values -notcontains 'GUEST-QA' -or $values -notcontains $note) {
        throw 'Excel cells differ from the fixture.'
    }
    $book.Close($false)
    Write-Output 'Excel opened the exported workbook and read the ID and Chinese remarks.'
} finally { $excel.Quit() }
