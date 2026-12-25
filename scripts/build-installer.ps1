# 构建 LearnBase Windows 安装包（Inno Setup 6）
# 用法（在仓库根目录）：powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $package.version
$stage = Join-Path $root 'dist\win-unpacked'
$outDir = Join-Path $root 'dist'

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null

Write-Host '[1/5] 构建生产包...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'npm run build 失败' }

Write-Host '[2/5] 复制应用文件与依赖...'
robocopy '.next' (Join-Path $stage '.next') /E /XD cache /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw '.next 复制失败' }
robocopy 'node_modules' (Join-Path $stage 'node_modules') /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'node_modules 复制失败' }

$files = @('package.json', 'package-lock.json', 'next.config.mjs', 'launcher.mjs', 'LearnBase.cmd', 'README.md', 'LICENSE')
foreach ($file in $files) {
  Copy-Item (Join-Path $root $file) (Join-Path $stage $file) -Force
}
Copy-Item (Join-Path $root 'assets\icon\learnbase.ico') (Join-Path $stage 'learnbase.ico') -Force

Write-Host '[3/5] 清理开发依赖并放入 Node 运行时...'
Push-Location $stage
npm prune --omit=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'npm prune 失败' }
Pop-Location

$nodeExe = (Get-Command node).Source
# 重命名为 LearnBase.exe：任务栏/进程更易识别，也便于安装卸载时精确结束本应用进程
Copy-Item $nodeExe (Join-Path $stage 'LearnBase.exe') -Force
if (Test-Path (Join-Path $stage 'data')) { Remove-Item (Join-Path $stage 'data') -Recurse -Force }

$stageMb = [Math]::Round(((Get-ChildItem $stage -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "      暂存目录大小：$stageMb MB"

Write-Host '[4/5] 编译 Inno Setup 安装包...'
$isccCandidates = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe'
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw '未找到 Inno Setup 6 的 ISCC.exe，请先安装 Inno Setup 6。' }

& $iscc (Join-Path $root 'installer\learnbase.iss')
if ($LASTEXITCODE -ne 0) { throw 'ISCC 编译失败' }

$installer = Join-Path $outDir "LearnBase-Setup-$version.exe"
$installerMb = [Math]::Round(((Get-Item $installer).Length / 1MB), 1)
Write-Host "[5/5] 完成：$installer（$installerMb MB）"
