# Run every day by the Windows task "Penultima Online backup". Speaks up only when something is wrong.
param([string]$File)
Set-Location "$PSScriptRoot\.."
New-Item -ItemType Directory -Force backups | Out-Null
$rest = if ($File) { "-- $File" } else { '' }
cmd /c "(echo. & date /t & time /t & npm run backup $rest) >> backups\log.txt 2>&1"
if ($LASTEXITCODE -ne 0) {
    $text = "Today's backup of the live world failed or could not be checked.`n`nIs Docker running? Then try: npm run backup`nDetails: $((Get-Location).Path)\backups\log.txt"
    (New-Object -ComObject WScript.Shell).Popup($text, 0, 'Penultima Online backup', 48) | Out-Null
    exit 1
}
