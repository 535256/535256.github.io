# 一键发布脚本：构建 dist/ → 提交 → 推送
#
# 推送成功后，托管平台（Cloudflare Pages / GitHub Actions）会自动构建部署，
# 链接不变，玩家刷新即是最新版。
#
# 用法：
#   .\scripts\publish.ps1 "修了跳跃判定"
#   不写提交信息时使用时间戳。

param([string]$Message = "")

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Resolve-Exe([string]$name, [string[]]$candidates) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
    return $null
}

$node = Resolve-Exe 'node' @(
    "$env:ProgramFiles\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
)
$git = Resolve-Exe 'git' @(
    "$env:ProgramFiles\Git\cmd\git.exe",
    "$env:LOCALAPPDATA\Programs\Git\cmd\git.exe"
)

if (-not $node) {
    Write-Host "✖ 没找到 Node.js。构建需要它，请先安装：https://nodejs.org/ （LTS 版本，一路下一步）" -ForegroundColor Red
    Write-Host "  （如果只用 GitHub Desktop 手动提交 + 平台云端构建，可以不装 Node，跳过本脚本）"
    exit 1
}

Write-Host "▶ [1/4] 构建 dist/ ..." -ForegroundColor Cyan
& $node "scripts/build.mjs"
if ($LASTEXITCODE -ne 0) { Write-Host "✖ 构建失败，已中止" -ForegroundColor Red; exit 1 }

if (-not $git) {
    Write-Host "✖ 没找到 Git。请安装 Git 或改用 GitHub Desktop 提交。" -ForegroundColor Red
    Write-Host "  下载：https://git-scm.com/download/win"
    exit 1
}

if (-not (Test-Path (Join-Path $root '.git'))) {
    Write-Host "✖ 当前目录还不是 Git 仓库，先按《部署说明.md》第 1 步发布仓库。" -ForegroundColor Red
    exit 1
}

if (-not $Message) {
    $Message = "update: " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
}

Write-Host "▶ [2/4] 提交改动 ..." -ForegroundColor Cyan
& $git add -A
$staged = & $git diff --cached --name-only
if (-not $staged) {
    Write-Host "  没有需要提交的改动，跳过提交。" -ForegroundColor Yellow
} else {
    & $git commit -m $Message | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Host "✖ 提交失败" -ForegroundColor Red; exit 1 }
}

Write-Host "▶ [3/4] 推送到 GitHub ..." -ForegroundColor Cyan
$branch = (& $git rev-parse --abbrev-ref HEAD).Trim()
& $git push origin $branch
if ($LASTEXITCODE -ne 0) {
    Write-Host "✖ 推送失败：检查 GitHub 登录状态 / 网络 / 远程地址" -ForegroundColor Red
    exit 1
}

Write-Host "▶ [4/4] 完成。" -ForegroundColor Green
Write-Host "  平台通常 30–90 秒内完成部署，同一链接刷新即是最新版。" -ForegroundColor Green
Write-Host "  验证方法：打开链接 → Ctrl+F5 → 查看网页源码里的 build-id 是否为刚才时间。" -ForegroundColor DarkGray
