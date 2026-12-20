# 在后台（隐藏窗口）启动 QQ AI Bot，日志写到 logs\bot.log
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$logDir = Join-Path $root 'logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$bat = Join-Path $root 'start-bot-background.bat'
if (-not (Test-Path $bat)) { Write-Host "[x] 找不到 $bat"; exit 1 }
Start-Process -FilePath $bat -WorkingDirectory $root -WindowStyle Hidden
Write-Host "[OK] QQ AI Bot 已在后台启动，日志: $(Join-Path $logDir 'bot.log')"
