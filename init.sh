#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="verify"; MODE_SET=0; TARGET_DIR=""; TARGET_SET=0

usage() { echo "Usage: bash init.sh [--setup|--verify-only] [target-dir]"; }

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --setup|--verify-only)
      NEW_MODE="verify"; [[ "$1" == "--setup" ]] && NEW_MODE="setup"
      if [[ "$MODE_SET" -eq 1 && "$MODE" != "$NEW_MODE" ]]; then
        echo "[FAIL] Cannot combine --setup and --verify-only" >&2; exit 1
      fi
      MODE="$NEW_MODE"; MODE_SET=1; shift ;;
    -*) echo "[FAIL] Unknown option: $1. $(usage)" >&2; exit 1 ;;
    *)
      if [[ "$TARGET_SET" -eq 1 ]]; then echo "[FAIL] Too many arguments. $(usage)" >&2; exit 1; fi
      TARGET_DIR="$1"; TARGET_SET=1; shift ;;
  esac
done

[[ "$TARGET_SET" -eq 0 ]] && TARGET_DIR="$SCRIPT_DIR"
if [[ -z "$TARGET_DIR" || ! -d "$TARGET_DIR" ]]; then
  echo "[MISSING] Target directory does not exist: $TARGET_DIR"; exit 1
fi
TARGET_DIR="$(cd -- "$TARGET_DIR" && pwd)"
cd "$TARGET_DIR"

PASS=0; FAIL=0; SKIP=0; NA=0
ok()   { echo "[OK] $1"; PASS=$((PASS + 1)); }
fail() { echo "[FAIL] $1"; FAIL=$((FAIL + 1)); }
miss() { echo "[MISSING] $1"; FAIL=$((FAIL + 1)); }
skip() { echo "[SKIP] $1"; SKIP=$((SKIP + 1)); }
na()   { echo "[N/A] $1"; NA=$((NA + 1)); }

check_file() { [[ -f "$1" ]] && ok "Found $1" || miss "Required file not found: $1"; }
has_crlf() { [[ "$(LC_ALL=C tr -cd '\r' < "$1" | wc -c | tr -d '[:space:]')" -gt 0 ]]; }

check_script() {
  local fp="$1"
  if [[ ! -f "$fp" ]]; then miss "Required script not found: $fp"; return; fi
  [[ -x "$fp" ]] && ok "Script $fp exists and is executable" || fail "Script $fp is not executable"
  has_crlf "$fp" && fail "Script $fp contains CRLF line endings (expected LF)" || ok "Script $fp uses LF line endings"
}

find_python() {
  if command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then echo "python3"
  elif command -v python >/dev/null 2>&1 && python --version >/dev/null 2>&1; then echo "python"
  fi
}

validate_json() {
  local file="$1" py_bin=""
  if command -v node >/dev/null 2>&1; then
    node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); process.exit(d&&typeof d==="object"&&!Array.isArray(d)?0:1)' < "$file" >/dev/null 2>&1
  elif command -v jq >/dev/null 2>&1; then
    jq -e 'type == "object"' "$file" >/dev/null 2>&1
  else
    py_bin="$(find_python)"
    [[ -z "$py_bin" ]] && return 2
    "$py_bin" -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if isinstance(d,dict) else 1)' < "$file" >/dev/null 2>&1
  fi
}

check_json_file() {
  local file="$1" rc=0
  set +e; validate_json "$file"; rc=$?; set -e
  if [[ "$rc" -eq 0 ]]; then ok "$file is a valid JSON object"; return 0
  elif [[ "$rc" -eq 2 ]]; then fail "No JSON parser available (node, jq, or python required) to validate $file"; return 1
  else fail "$file is not a valid JSON object"; return 1; fi
}

pkg_has_deps() {
  local py_bin=""
  if command -v node >/dev/null 2>&1; then
    node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8")); const n=o=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length>0; process.exit(p&&typeof p==="object"&&!Array.isArray(p)&&(n(p.dependencies)||n(p.devDependencies))?0:1)' < package.json 2>/dev/null
  elif command -v jq >/dev/null 2>&1; then
    jq -e 'type == "object" and (((.dependencies | type == "object" and length > 0) or (.devDependencies | type == "object" and length > 0)))' package.json >/dev/null 2>&1
  else
    py_bin="$(find_python)"
    [[ -n "$py_bin" ]] && "$py_bin" -c 'import json,sys; p=json.load(sys.stdin); ok=lambda k: isinstance(p,dict) and isinstance(p.get(k),dict) and len(p[k])>0; sys.exit(0 if ok("dependencies") or ok("devDependencies") else 1)' < package.json 2>/dev/null
  fi
}

has_valid_npm_script() {
  local script_name="$1" py_bin=""
  if command -v node >/dev/null 2>&1; then
    node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8")); const k=process.argv[1]; const v=p&&typeof p==="object"&&!Array.isArray(p)&&p.scripts&&typeof p.scripts[k]==="string"?p.scripts[k].trim():""; process.exit(v!==""&&!(k==="test"&&v.includes("Error: no test specified"))?0:1)' "$script_name" < package.json 2>/dev/null
  elif command -v jq >/dev/null 2>&1; then
    jq -e --arg name "$script_name" 'type == "object" and (.scripts[$name] | type == "string") and ((.scripts[$name] | gsub("^\\s+|\\s+$"; "")) != "") and (($name != "test") or ((.scripts[$name] | contains("Error: no test specified")) | not))' package.json >/dev/null 2>&1
  else
    py_bin="$(find_python)"
    [[ -n "$py_bin" ]] && "$py_bin" -c 'import json,sys; p=json.load(sys.stdin); k=sys.argv[1]; v=(p.get("scripts") or {}).get(k) if isinstance(p,dict) and isinstance(p.get("scripts"),dict) else None; s=v.strip() if isinstance(v,str) else ""; sys.exit(0 if s and not (k=="test" and "Error: no test specified" in s) else 1)' "$script_name" < package.json 2>/dev/null
  fi
}

run_npm_script() {
  local script_name="$1" mandatory="$2" deps_ready="$3"
  if ! has_valid_npm_script "$script_name"; then
    if [[ "$mandatory" == "mandatory" ]]; then fail "Mandatory npm script '$script_name' is missing or placeholder in package.json"
    else skip "Optional npm script '$script_name' not defined in package.json"; fi
    return
  fi
  if [[ "$deps_ready" -ne 1 ]]; then
    skip "npm script '$script_name' execution skipped (dependencies unavailable)"; return
  fi
  echo "[INFO] Running npm run $script_name..."
  if npm run "$script_name"; then ok "npm run $script_name succeeded"; else fail "npm run $script_name failed"; fi
}

echo "=== Harness Initialization Check (mode: $MODE) ==="
echo "Repository root: $TARGET_DIR"
echo ""
echo "--- 1. Checking required harness files ---"
REQUIRED_FILES=(
  "AGENTS.md" "ANTIGRAVITY.md" "feature_list.json" "progress.md"
  "session-handoff.md" "clean-state-checklist.md" "evaluator-rubric.md"
  "quality-document.md" "maker-prompt.md" "checker-prompt.md" "loop-state.md"
  "docs/ARCHITECTURE.md" "docs/PRODUCT.md" "docs/RELIABILITY.md" ".gitignore"
)
for f in "${REQUIRED_FILES[@]}"; do check_file "$f"; done
if [[ -f "feature_list.json" ]]; then check_json_file "feature_list.json" || true; fi
[[ -d "evaluations" ]] && ok "Found evaluations/ directory" || miss "Required directory not found: evaluations/"

DOCS_COUNT=0
for doc in docs/*.md; do [[ -f "$doc" ]] && DOCS_COUNT=$((DOCS_COUNT + 1)); done
[[ "$DOCS_COUNT" -ge 3 ]] && ok "docs/ contains $DOCS_COUNT markdown files" || miss "docs/ expected at least 3 markdown files, found $DOCS_COUNT"

echo ""
echo "--- 2. Checking required harness scripts ---"
check_script "init.sh"
check_script "tools/audit-harness.sh"

echo ""
echo "--- 3. Checking skills/ directory ---"
if [[ -d "skills" ]]; then
  SKILL_COUNT=0
  for sf in skills/*/SKILL.md; do [[ -f "$sf" ]] && SKILL_COUNT=$((SKILL_COUNT + 1)); done
  [[ "$SKILL_COUNT" -ge 1 ]] && ok "skills/ directory exists with $SKILL_COUNT skill(s)" || miss "skills/ directory exists but contains no skills/*/SKILL.md"
else
  miss "skills/ directory not found"
fi

echo ""
echo "--- 4. Checking Node.js project setup ($MODE) ---"
if [[ -f "package.json" ]]; then
  if check_json_file "package.json"; then
    DEPS_READY=1
    if pkg_has_deps; then
      if [[ "$MODE" == "setup" ]]; then
        if [[ -f "package-lock.json" || -f "npm-shrinkwrap.json" ]]; then
          echo "[INFO] Lockfile found; running reproducible npm ci..."
          if npm ci; then ok "npm ci succeeded (lockfile-pinned)"; else fail "npm ci failed"; DEPS_READY=0; fi
        else
          fail "--setup requires package-lock.json or npm-shrinkwrap.json for reproducible npm ci"; DEPS_READY=0
        fi
      elif [[ -d "node_modules" ]]; then
        ok "node_modules/ present (read-only verification; npm install not executed)"
      else
        fail "Dependencies declared in package.json but node_modules/ is missing (run 'bash init.sh --setup')"; DEPS_READY=0
      fi
    else
      na "No dependencies declared in package.json — dependency installation not applicable"
    fi
    run_npm_script "check" "mandatory" "$DEPS_READY"
    run_npm_script "test" "mandatory" "$DEPS_READY"
    run_npm_script "lint" "optional" "$DEPS_READY"
  fi
else
  na "No package.json found (generic harness template) — Node.js setup and verification not applicable"
fi

echo ""
echo "=== Summary ==="
echo "Passed: $PASS | Failed: $FAIL | Skipped: $SKIP | N/A: $NA"
if [[ "$FAIL" -gt 0 ]]; then echo "Result: FAILED ($FAIL critical check(s) failed)"; exit 1; fi
echo "Result: PASSED (all critical checks succeeded)"
exit 0
