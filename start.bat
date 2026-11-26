@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HOST=0.0.0.0

echo.
echo   齐做礼仪小老师 · 啟動中
echo   電腦：      http://127.0.0.1:7860/
echo   教師端：    http://127.0.0.1:7860/?role=teacher
echo.
echo   手機／平板（同一個 Wi-Fi）：
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  for /f "tokens=* delims= " %%b in ("%%a") do echo        http://%%b:7860/
)
echo.
echo   手機打不開時：用管理員執行「開放手機連線(需管理員).bat」一次。
echo.

start "" http://127.0.0.1:7860/
node server.js
pause
