@echo off
chcp 65001 >nul
title QQ AI Bot
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [x] 没有找到 Node.js，请先安装 Node.js 22 或更高版本： https://nodejs.org/
  pause
  exit /b 1
)

if not exist "config.json" (
  echo [!] 没有 config.json，已从 config.example.json 复制一份。
  copy /y "config.example.json" "config.json" >nul
  echo     请先编辑 config.json 填好协议端地址/模型等信息，然后再运行本脚本。
  pause
  exit /b 0
)

if not exist "logs" mkdir "logs"

echo 正在启动 QQ AI Bot ...
node src\index.js 2>&1 | tee logs\bot-session.log
pause
