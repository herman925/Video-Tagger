# Run with pwsh on Windows with Excel, PLAYWRIGHT_MODULE and VT_QA_CHROMIUM.
# Only open the synthetic workbook created by this invocation.
$ErrorActionPreference = 'Stop'
$out = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("vt-excel-" + [guid]::NewGuid()))
$file = Join-Path $out.FullName 'browser-export.xlsx'
& node (Join-Path $PSScriptRoot 'export-workbook-headless.cjs') $file
if ($LASTEXITCODE -ne 0) { throw 'Browser export did not pass.' }

if (-not ('WorkbookCheck.Window' -as [type])) {
    Add-Type -Namespace WorkbookCheck -Name Window -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint processId);
'@
}
$before = @(Get-Process -Name EXCEL -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$owned = $false
$excel = $books = $book = $sheets = $sheet = $range = $null
try {
    $excel = New-Object -ComObject Excel.Application
    [uint32]$excelProcess = 0
    [void][WorkbookCheck.Window]::GetWindowThreadProcessId([IntPtr]$excel.Hwnd, [ref]$excelProcess)
    if ($excelProcess -eq 0 -or $before -contains $excelProcess) { throw 'A separate Excel process is required.' }
    $owned = $true
    $books = $excel.Workbooks
    if ($excel.Visible -or $books.Count -ne 0) { throw 'A new hidden Excel instance with no open workbooks is required.' }
    $excel.DisplayAlerts = $false
    # UpdateLinks=0 and ReadOnly=true. The defaults are xlNormalLoad and AddToMru=false.
    $book = $books.Open($file, 0, $true)
    if (-not $book.ReadOnly -or $book.FileFormat -ne 51) { throw 'Expected a read-only XLSX workbook.' }
    $sheets = $book.Worksheets
    $sheet = $sheets.Item(1)
    $range = $sheet.UsedRange
    $values = $range.Value2
    if ($sheets.Count -ne 1 -or $sheet.Name -cne 'Tags' -or $range.HasFormula -ne $false) { throw 'Expected one formula-free Tags sheet.' }
    $expected = @(
        ,@('Video Source','VID','Start (s)','End (s)','Start (HH:MM:SS.mmm)','End (HH:MM:SS.mmm)','Cantonese','English','Mandarin','共同閱讀','Remarks')
        ,@('課堂.webm','00123',0.125,1.25,'00:00:00.125','00:00:01.250',1,0,1,1,'=觀察 "開始"')
        ,@('課堂.webm','00123',5.125,6.1,'00:00:05.125','00:00:06.100',0,0,0,0,'9999')
    )
    if ($values.GetLength(0) -ne $expected.Length -or $values.GetLength(1) -ne $expected[0].Length) { throw 'Incorrect worksheet dimensions.' }
    $observed = for ($r = 1; $r -le $expected.Length; $r++) {
        for ($c = 1; $c -le $expected[0].Length; $c++) {
            $want = $expected[$r-1][$c-1]
            $value = $values[$r,$c]
            $type = if ($want -is [string]) { [string] } else { [double] }
            if ($value -isnot $type -or $value -cne $want) { throw "Unexpected value or type at R${r}C${c}: $value ($($value.GetType().Name)), expected $want ($($type.Name))." }
            [pscustomobject]@{ row=$r; column=$c; value=$value; type=$value.GetType().Name }
        }
    }
    $report = [pscustomobject]@{ excel=$excel.Version; build=$excel.Build; workbook=$file; sha256=(Get-FileHash $file).Hash
        readOnly=$book.ReadOnly; openMode='xlNormalLoad (first open)'; fileFormat=$book.FileFormat
        sheet=$sheet.Name; hasFormula=$range.HasFormula; cells=$observed }
    $evidenceFile = Join-Path $out.FullName 'excel-readback.json'
    $report | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 -LiteralPath $evidenceFile
    Write-Output "Verified $($observed.Count) cells in Excel $($excel.Version) build $($excel.Build). Evidence: $evidenceFile"
} finally {
    try {
        if ($book) { $book.Close($false) }
    } finally {
        if ($owned) { $excel.Quit() }
        foreach ($obj in @($range,$sheet,$sheets,$book,$books,$excel)) {
            if ($null -ne $obj) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($obj) }
        }
    }
}
