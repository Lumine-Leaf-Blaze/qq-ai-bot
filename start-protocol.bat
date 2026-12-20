@echo off
chcp 65001 >nul
title LuckyLillia QQ Protocol
cd /d "%~dp0protocol\luckylillia"

if not exist "%~dp0protocol\luckylillia\LuckyLillia.cmd" (
  echo [x] 没找到 protocol\luckylillia\LuckyLillia.cmd
  echo     请先按 README 的「安装协议层」章节放置 LuckyLilliaBot。
  pause
  exit /b 1
)

set "LOGDIR=%~dp0logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

rem LuckyLilliaBot（QQ 协议端）
rem   OneBot 11 正向 WebSocket: ws://127.0.0.1:3001
rem   WebUI 管理界面:            http://127.0.0.1:3080
call "%~dp0protocol\luckylillia\LuckyLillia.cmd" %* >> "%LOGDIR%\protocol.log" 2>&1
