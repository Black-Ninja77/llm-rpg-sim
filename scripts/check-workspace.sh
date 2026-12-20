#!/usr/bin/env bash
set -euo pipefail

echo "=== LLM RPG Sim Workspace Check ==="
missing=0
for f in   "AGENTS.md" "STATUS.md" "TASKS.md" "PLAN.md" "WORKFLOW.md"   "docs/design/ORIGINAL_DESIGN_DOC.md"   "docs/architecture/INVARIANTS_AND_RULES.md"   "docs/architecture/SYSTEM_ARCHITECTURE.md"   "docs/architecture/DECISION_STATUS_MATRIX.md"   "fixtures/first-playable-world/world.json"; do
  if [ -f "$f" ]; then
    echo "[OK] $f"
  else
    echo "[MISSING] $f"
    missing=$((missing + 1))
  fi
done

if command -v node >/dev/null 2>&1; then
  echo "[OK] node $(node -v)"
else
  echo "[WARN] node not found in PATH (required starting T0-01)"
fi

if command -v npm >/dev/null 2>&1; then
  echo "[OK] npm $(npm -v)"
else
  echo "[WARN] npm not found in PATH (required starting T0-01)"
fi

if command -v python3 >/dev/null 2>&1; then
  python3 - << 'PY'
import json, pathlib, sys
for p in sorted(list(pathlib.Path("schemas").rglob("*.json")) + list(pathlib.Path("fixtures").rglob("*.json"))):
    try:
        json.loads(p.read_text(encoding="utf-8"))
        print(f"[OK] JSON valid: {p}")
    except Exception as e:
        print(f"[ERROR] Invalid JSON: {p} -> {e}")
        sys.exit(1)
PY
fi

if [ "$missing" -ne 0 ]; then
  echo "Check failed with $missing missing file(s)."
  exit 1
fi
echo "Workspace ready. Next step: open AGENTS.md and claim the next task in TASKS.md."
