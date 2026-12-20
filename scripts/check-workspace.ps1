# Windows PowerShell workspace health check (read-only)
$ErrorActionPreference = "Stop"

Write-Host "=== LLM RPG Sim Workspace Check ===" -ForegroundColor Cyan

# Required root files
$required = @(
  "AGENTS.md", "STATUS.md", "TASKS.md", "PLAN.md", "WORKFLOW.md",
  "docs/design/ORIGINAL_DESIGN_DOC.md",
  "docs/architecture/INVARIANTS_AND_RULES.md",
  "docs/architecture/SYSTEM_ARCHITECTURE.md",
  "docs/architecture/DECISION_STATUS_MATRIX.md",
  "fixtures/first-playable-world/world.json"
)
$missing = 0
foreach ($f in $required) {
  if (Test-Path $f) {
    Write-Host "[OK] $f" -ForegroundColor Green
  } else {
    Write-Host "[MISSING] $f" -ForegroundColor Red
    $missing++
  }
}

# Check Node.js & npm
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
  $nodeVer = (& node -v)
  Write-Host "[OK] node $nodeVer" -ForegroundColor Green
} else {
  Write-Host "[WARN] node not found in PATH (required starting T0-01)" -ForegroundColor Yellow
}

$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if ($npmCmd) {
  $npmVer = (& npm -v)
  Write-Host "[OK] npm $npmVer" -ForegroundColor Green
} else {
  Write-Host "[WARN] npm not found in PATH (required starting T0-01)" -ForegroundColor Yellow
}

# Validate JSON files
Get-ChildItem -Path "schemas","fixtures" -Filter "*.json" -Recurse | ForEach-Object {
  try {
    Get-Content $_.FullName -Raw | ConvertFrom-Json | Out-Null
    Write-Host "[OK] JSON valid: $($_.Name)" -ForegroundColor Green
  } catch {
    Write-Host "[ERROR] Invalid JSON: $($_.FullName)" -ForegroundColor Red
    $missing++
  }
}

if ($missing -gt 0) {
  Write-Host "Check failed with $missing issue(s)." -ForegroundColor Red
  exit 1
}
Write-Host "Workspace ready. Next step: open AGENTS.md and claim the next task in TASKS.md." -ForegroundColor Cyan
