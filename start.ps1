$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$PythonExe = "C:\Users\ACER\AppData\Local\Python\pythoncore-3.15-64\python.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = "python"
}
Write-Host "Starting KadalCart Platform on http://localhost:8080 ..." -ForegroundColor Cyan
Start-Process "http://localhost:8080/"
& $PythonExe "$Root\backend\server.py"
