@echo off
chcp 65001 >nul
title QQ AI Bot - 环境自检
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [x] 没有找到 Node.js，请先安装 Node.js 22 或更高版本： https://nodejs.org/
  pause
  exit /b 1
)
node src\index.js --check
echo.
echo 自检结束。按任意键关闭。
pause >nul
