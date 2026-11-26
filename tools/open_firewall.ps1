# 為礼仪小老师加上 Windows 防火牆允許規則（需系統管理員）
$ErrorActionPreference = "Stop"

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if ($node) {
    New-NetFirewallRule -DisplayName "Liyi 7860" -Direction Inbound `
        -Action Allow -Protocol TCP -LocalPort 7860 -Profile Any -Program $node `
        -Description "礼仪小老师 手机/平板访问" -ErrorAction SilentlyContinue | Out-Null
    Write-Host "已允許 Node 7860：$node" -ForegroundColor Green
} else {
    Write-Host "找不到 node.exe。" -ForegroundColor Yellow
}

Write-Host ""
Get-NetFirewallRule -DisplayName "Liyi*" -ErrorAction SilentlyContinue |
    Select-Object DisplayName, Enabled, Direction, Action | Format-Table -AutoSize
Read-Host "按 Enter 關閉"
