#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  echo "Usage: bash tools/audit-harness.sh [target-dir]"; exit 0
fi
if [[ "$#" -gt 1 ]]; then
  echo "[FAIL] Too many arguments. Usage: bash tools/audit-harness.sh [target-dir]" >&2; exit 1
fi

TARGET_DIR="${1-.}"
if [[ -z "$TARGET_DIR" || ! -d "$TARGET_DIR" ]]; then
  echo "[MISSING] Target directory does not exist: $TARGET_DIR"; exit 1
fi
TARGET_DIR="$(cd -- "$TARGET_DIR" && pwd)"

PASS=0; FAIL=0
ok()      { echo "  [OK] $1"; PASS=$((PASS + 1)); }
missing() { echo "  [MISSING] $1"; FAIL=$((FAIL + 1)); }
fail()    { echo "  [FAIL] $1"; FAIL=$((FAIL + 1)); }

check_file() {
  local rel="$1" label="${2:-$1 exists}"
  if [[ -f "$TARGET_DIR/$rel" ]]; then ok "$label"; else missing "$label ($rel)"; fi
}

check_grep() {
  local rel="$1" pattern="$2" label="$3"
  if [[ -f "$TARGET_DIR/$rel" ]] && grep -qiE "$pattern" "$TARGET_DIR/$rel"; then ok "$label"; else missing "$label"; fi
}

has_crlf() {
  local cr_count
  cr_count="$(LC_ALL=C tr -cd '\r' < "$1" | wc -c | tr -d '[:space:]')"
  [[ "$cr_count" -gt 0 ]]
}

check_script() {
  local rel="$1" full="$TARGET_DIR/$1"
  if [[ ! -f "$full" ]]; then missing "$rel exists and is executable ($rel)"; return; fi
  if [[ -x "$full" ]]; then ok "$rel exists and is executable"; else fail "$rel is not executable"; fi
  if has_crlf "$full"; then fail "$rel contains CRLF line endings (expected LF)"; else ok "$rel uses LF line endings"; fi
}

find_python() {
  if command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then echo "python3"
  elif command -v python >/dev/null 2>&1 && python --version >/dev/null 2>&1; then echo "python"
  fi
}

validate_json() {
  local file="$1" py_bin=""
  if command -v node >/dev/null 2>&1; then
    node -e 'JSON.parse(require("fs").readFileSync(0, "utf8"))' < "$file" >/dev/null 2>&1
  elif command -v jq >/dev/null 2>&1; then
    jq empty "$file" >/dev/null 2>&1
  else
    py_bin="$(find_python)"
    [[ -n "$py_bin" ]] && "$py_bin" -c 'import json, sys; json.load(sys.stdin)' < "$file" >/dev/null 2>&1
  fi
}

check_feature_list() {
  local mode="$1" file="$TARGET_DIR/feature_list.json" py_bin=""
  [[ -f "$file" ]] || return 1
  if command -v node >/dev/null 2>&1; then
    node -e '
const fs=require("fs"),path=require("path"),d=JSON.parse(fs.readFileSync(0,"utf8")),m=process.argv[1],r=process.argv[2],fl=d.features;
if(!Array.isArray(fl)||!fl.length)process.exit(1);
const st=new Set(["pending","pending-review","failed","pass"]),ids=new Set();
if(m==="schema")process.exit(fl.every(f=>f&&typeof f==="object"&&typeof f.id==="string"&&f.id.trim()&&!ids.has(f.id)&&ids.add(f.id)&&typeof f.name==="string"&&f.name.trim()&&st.has(f.status))?0:1);
if(m==="single_review")process.exit(fl.filter(f=>f&&f.status==="pending-review").length<=1?0:1);
if(m==="pass_integrity")process.exit(fl.every(f=>{if(!f||f.status!=="pass")return true;const ep=typeof f.evidencePath==="string"?f.evidencePath:"";return f.verifiedBy==="evaluator"&&ep.length>0&&ep===ep.trim()&&!ep.startsWith("/")&&!/^[A-Za-z]:/.test(ep)&&!ep.includes("\\")&&!ep.split("/").includes("..")&&fs.existsSync(path.join(r,ep))&&fs.statSync(path.join(r,ep)).isFile();})?0:1);
process.exit(1);' "$mode" "$TARGET_DIR" < "$file" >/dev/null 2>&1
  elif py_bin="$(find_python)" && [[ -n "$py_bin" ]]; then
    "$py_bin" -c '
import json,os,re,sys
d=json.load(sys.stdin); m,r=sys.argv[1],sys.argv[2]; fl=d.get("features")
if not isinstance(fl,list) or not fl: sys.exit(1)
st={"pending","pending-review","failed","pass"}; ids=set()
if m=="schema":
  ok=all(isinstance(f,dict) and isinstance(f.get("id"),str) and f["id"].strip() and f["id"] not in ids and not ids.add(f["id"]) and isinstance(f.get("name"),str) and f["name"].strip() and f.get("status") in st for f in fl)
  sys.exit(0 if ok else 1)
if m=="single_review": sys.exit(0 if sum(1 for f in fl if isinstance(f,dict) and f.get("status")=="pending-review")<=1 else 1)
if m=="pass_integrity":
  for f in fl:
    if isinstance(f,dict) and f.get("status")=="pass":
      ep=f.get("evidencePath")
      if f.get("verifiedBy")!="evaluator" or not isinstance(ep,str) or not ep or ep!=ep.strip() or ep.startswith("/") or re.match(r"^[A-Za-z]:",ep) or "\\" in ep or ".." in ep.split("/") or not os.path.isfile(os.path.join(r,ep)): sys.exit(1)
  sys.exit(0)
sys.exit(1)' "$mode" "$TARGET_DIR" < "$file" >/dev/null 2>&1
  else
    return 1
  fi
}

check_line_limits() {
  local core_files=(
    "AGENTS.md" "ANTIGRAVITY.md" "progress.md" "session-handoff.md"
    "clean-state-checklist.md" "evaluator-rubric.md" "quality-document.md" "maker-prompt.md"
    "checker-prompt.md" "loop-state.md" "docs/ARCHITECTURE.md" "docs/PRODUCT.md"
    "docs/RELIABILITY.md" "init.sh" "tools/audit-harness.sh"
  )
  local over=0 f lines
  for f in "${core_files[@]}"; do
    if [[ -f "$TARGET_DIR/$f" ]]; then
      lines="$(awk 'END{print NR}' "$TARGET_DIR/$f")"
      if [[ "$lines" -ge 200 ]]; then fail "$f has $lines lines (must be < 200)"; over=$((over + 1)); fi
    fi
  done
  if [[ "$over" -eq 0 ]]; then ok "All core harness files are under 200 lines"; fi
}

echo "=== Harness Audit (6 Subsystems) ==="
echo "Target: $TARGET_DIR"
echo ""
echo "[1/6] Instructions"
check_file "AGENTS.md" "AGENTS.md exists"
check_grep "AGENTS.md" "startup rules" "AGENTS.md has startup rules"
check_grep "AGENTS.md" "definition of done" "AGENTS.md has definition of done"
check_grep "AGENTS.md" "maker-checker" "AGENTS.md has maker-checker section"
check_file "ANTIGRAVITY.md" "ANTIGRAVITY.md exists"
check_file "docs/ARCHITECTURE.md" "docs/ARCHITECTURE.md exists"
check_file "docs/PRODUCT.md" "docs/PRODUCT.md exists"
check_file "docs/RELIABILITY.md" "docs/RELIABILITY.md exists"
SKILL_COUNT=0
for sf in "$TARGET_DIR"/skills/*/SKILL.md; do
  if [[ -f "$sf" ]]; then SKILL_COUNT=$((SKILL_COUNT + 1)); fi
done
if [[ "$SKILL_COUNT" -ge 1 ]]; then ok "skills/ contains $SKILL_COUNT skill(s)"; else missing "skills/*/SKILL.md"; fi

echo ""
echo "[2/6] State"
if [[ -f "$TARGET_DIR/feature_list.json" ]] && validate_json "$TARGET_DIR/feature_list.json"; then ok "feature_list.json exists and is valid JSON"; else missing "feature_list.json valid JSON"; fi
check_file "progress.md" "progress.md exists"
check_file "session-handoff.md" "session-handoff.md exists"
check_file "loop-state.md" "loop-state.md exists"

echo ""
echo "[3/6] Verification"
check_script "init.sh"
check_script "tools/audit-harness.sh"
check_file "clean-state-checklist.md" "clean-state-checklist.md exists"
check_file "evaluator-rubric.md" "evaluator-rubric.md exists"
check_file "quality-document.md" "quality-document.md exists"
check_line_limits

echo ""
echo "[4/6] Scope"
if check_feature_list "schema"; then ok "feature_list.json has valid non-empty features schema"; else fail "feature_list.json features schema invalid or empty"; fi
if check_feature_list "single_review"; then ok "At most one feature is pending-review at a time"; else fail "Multiple features are pending-review simultaneously"; fi
check_grep "AGENTS.md" "one feature at a time" "AGENTS.md mentions 'one feature at a time'"

echo ""
echo "[5/6] Session Lifecycle"
check_file "init.sh" "init.sh exists"
check_file "clean-state-checklist.md" "clean-state-checklist.md exists"
check_grep "session-handoff.md" "loop state" "session-handoff.md has Loop State section"
check_file ".gitignore" ".gitignore exists"

echo ""
echo "[6/6] Maker-Checker Loop"
check_file "maker-prompt.md" "maker-prompt.md exists"
check_file "checker-prompt.md" "checker-prompt.md exists"
if [[ -d "$TARGET_DIR/evaluations" ]]; then ok "evaluations/ directory exists for immutable evaluation reports"; else missing "evaluations/ directory"; fi
check_grep "AGENTS.md" "pending-review" "AGENTS.md mentions 'pending-review'"
check_grep "AGENTS.md" "evaluator" "AGENTS.md mentions 'evaluator'"
check_grep "AGENTS.md" "invoke_subagent" "AGENTS.md mentions 'invoke_subagent'"
if check_feature_list "pass_integrity"; then ok "All passed features have verifiedBy='evaluator' and existing report files"; else fail "Passed feature missing verifiedBy='evaluator' or report file"; fi

echo ""
echo "=== Audit Summary ==="
echo "Passed: $PASS | Failed: $FAIL"
if [[ "$FAIL" -gt 0 ]]; then echo "Audit Result: FAILED ($FAIL issue(s) found)"; exit 1; fi
echo "Audit Result: PASSED (all 6 subsystems verified)"
exit 0
