# 在后台（隐藏窗口）启动 LuckyLillia 协议层
$ErrorActionPreference = 'Continue'
$root    = Split-Path -Parent $MyInvocation.MyCommand.Path
$logDir  = Join-Path $root 'logs'
$logFile = Join-Path $logDir 'protocol.log'
$bat     = Join-Path $root 'start-protocol.bat'

if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

Start-Process -FilePath $bat -WorkingDirectory $root -WindowStyle Hidden

Write-Host "[OK] LuckyLillia 协议层已在后台启动"
Write-Host "     WebUI:   http://127.0.0.1:3080"
Write-Host "     OneBot:  ws://127.0.0.1:3001"
Write-Host "     Log:     $logFile"
