# 把 QQ AI Bot 加入「开机自启动」（当前用户，无需管理员权限）
# 用法：右键 -> 使用 PowerShell 运行，或在 PowerShell 里执行 .\install-autostart.ps1

$ErrorActionPreference = 'Stop'

$botDir   = Split-Path -Parent $MyInvocation.MyCommand.Path
$startBat = Join-Path $botDir 'start.bat'
$startupDir = [Environment]::GetFolderPath('Startup')
$lnkPath  = Join-Path $startupDir 'QQ-AI-Bot.lnk'

if (-not (Test-Path $startBat)) {
  Write-Host "[x] 找不到 start.bat：$startBat" -ForegroundColor Red
  exit 1
}

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath       = $startBat
$lnk.WorkingDirectory = $botDir
$lnk.WindowStyle      = 7   # 最小化
$lnk.Description      = 'QQ AI Bot - 开机自启动'
$lnk.Save()

Write-Host "[√] 已添加到开机自启动：$lnkPath" -ForegroundColor Green
Write-Host "    下次登录 Windows 时会自动启动（最小化运行）。"
Write-Host "    要取消：删除该快捷方式即可：$lnkPath"
