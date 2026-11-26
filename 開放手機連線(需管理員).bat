@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在要求系統管理員權限（會跳出 UAC，請按「是」）...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%~dp0tools\open_firewall.ps1'"
