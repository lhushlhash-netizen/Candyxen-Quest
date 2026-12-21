# CandyXen Quest — 1-command Vercel Production Deploy
$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

Write-Host "==> Checking Vercel authentication..." -ForegroundColor Cyan
npx --yes vercel whoami 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "==> Please approve the Vercel browser login prompt..." -ForegroundColor Yellow
  npx --yes vercel login
  if ($LASTEXITCODE -ne 0) { throw "Vercel login failed." }
}

Write-Host "==> Linking project 'candyxen-quest'..." -ForegroundColor Cyan
npx --yes vercel link --yes --project candyxen-quest
if ($LASTEXITCODE -ne 0) { throw "Vercel link failed." }

Write-Host "==> Deploying to Production (https://quest.candyxen.mn)..." -ForegroundColor Green
npx --yes vercel --prod
if ($LASTEXITCODE -ne 0) { throw "Vercel production deploy failed." }

Write-Host "==> DONE! Live at https://quest.candyxen.mn" -ForegroundColor Green
