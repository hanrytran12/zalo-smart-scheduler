#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
HARNESS_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
MODE="all"; TARGET_DIR="."; TARGET_SET=0
PASS=0; FAIL=0

usage() { echo "Usage: bash tools/ci-verify.sh [--static | --state] [target-dir]"; }
ok()   { echo "  [OK] $1"; PASS=$((PASS + 1)); }
fail() { echo "  [FAIL] $1"; FAIL=$((FAIL + 1)); }

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --static)
      if [[ "$MODE" != "all" ]]; then echo "[FAIL] Conflicting mode flags" >&2; exit 1; fi
      MODE="static"; shift ;;
    --state)
      if [[ "$MODE" != "all" ]]; then echo "[FAIL] Conflicting mode flags" >&2; exit 1; fi
      MODE="state"; shift ;;
    -*) echo "[FAIL] Unknown option: $1" >&2; usage >&2; exit 1 ;;
    *)
      if [[ "$TARGET_SET" -eq 1 ]]; then echo "[FAIL] Too many arguments" >&2; usage >&2; exit 1; fi
      if [[ -z "$1" ]]; then echo "[FAIL] Target directory cannot be empty" >&2; exit 1; fi
      TARGET_DIR="$1"; TARGET_SET=1; shift ;;
  esac
done

if [[ ! -d "$TARGET_DIR" ]]; then echo "[FAIL] Target directory does not exist: $TARGET_DIR" >&2; exit 1; fi
TARGET_DIR="$(cd -- "$TARGET_DIR" && pwd)"

resolve_node_path() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi
}

is_harness_repo() {
  local d="$1"
  [[ -f "$d/dist/src/cli/index.js" && -f "$d/dist/src/runtime/state-machine.js" && -f "$d/dist/src/runtime/quality-gate.js" && -f "$d/package.json" ]] \
    && node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8")); process.exit(p&&p.name==="antigravity-harness"?0:1)' < "$d/package.json" 2>/dev/null
}

resolve_cli_entry() {
  local p resolved=""
  for p in "$TARGET_DIR/node_modules/antigravity-harness" "$HARNESS_ROOT/node_modules/antigravity-harness"; do
    if is_harness_repo "$p"; then printf '%s\n' "$p/dist/src/cli/index.js"; return 0; fi
  done
  if command -v node >/dev/null 2>&1; then
    resolved="$(node -e 'try{const fs=require("fs"),path=require("path"),r=require("module").createRequire(path.join(process.argv[1],"package.json")),pkg=r.resolve("antigravity-harness/package.json"),d=path.dirname(pkg),m=JSON.parse(fs.readFileSync(pkg,"utf8")); if(m&&m.name==="antigravity-harness"&&fs.existsSync(path.join(d,"dist/src/cli/index.js"))&&fs.existsSync(path.join(d,"dist/src/runtime/state-machine.js"))&&fs.existsSync(path.join(d,"dist/src/runtime/quality-gate.js"))) console.log(path.join(d,"dist/src/cli/index.js"));}catch{}' "$(resolve_node_path "$TARGET_DIR")" 2>/dev/null || true)"
    if [[ -n "$resolved" && -f "$resolved" ]]; then printf '%s\n' "$resolved"; return 0; fi
  fi
  for p in "$TARGET_DIR" "$HARNESS_ROOT"; do
    if is_harness_repo "$p"; then printf '%s\n' "$p/dist/src/cli/index.js"; return 0; fi
  done
}

has_pkg_script() {
  local name="$1" pkg="$TARGET_DIR/package.json"
  [[ -f "$pkg" ]] && node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8")); const v=p&&typeof p==="object"&&!Array.isArray(p)&&p.scripts&&typeof p.scripts[process.argv[1]]==="string"?p.scripts[process.argv[1]].trim():""; process.exit(v?0:1)' "$name" < "$pkg" 2>/dev/null
}

find_py_yaml() {
  local py
  for py in python3 python; do
    if command -v "$py" >/dev/null 2>&1 && "$py" -c 'import yaml' >/dev/null 2>&1; then printf '%s\n' "$py"; return 0; fi
  done
  return 1
}

has_crlf() {
  local cr
  cr="$(LC_ALL=C tr -cd '\r' < "$1" | wc -c | tr -d '[:space:]')"
  [[ "$cr" -gt 0 ]]
}

run_gate() {
  local label="$1" out; shift
  if out="$(cd -- "$TARGET_DIR" && "$@" 2>&1)"; then ok "$label"
  else fail "$label"; printf '%s\n' "$out" >&2; fi
}

validate_workflow_yaml() {
  local wf="$1" py_bin="" node_wf err=""
  node_wf="$(resolve_node_path "$wf")"
  if py_bin="$(find_py_yaml)"; then
    if ! err="$("$py_bin" -c '
import sys, yaml
doc = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))
if not isinstance(doc, dict) or not isinstance(doc.get("jobs"), dict) or not doc["jobs"]:
    sys.exit("workflow must define non-empty top-level jobs mapping")
def walk(n):
    if isinstance(n, dict):
        for k, v in n.items():
            if str(k).lower() == "continue-on-error" and v is not False:
                sys.exit(f"forbidden continue-on-error (only literal false allowed): {v!r}")
            walk(v)
    elif isinstance(n, list):
        for i in n: walk(i)
walk(doc)' "$node_wf" 2>&1)"; then
      fail "Workflow YAML invalid or contains continue-on-error bypass: $err"; return
    fi
  fi
  if ! err="$(node -e '
const fs = require("fs"), lines = fs.readFileSync(process.argv[1], "utf8").split("\n");
let hasName = false, hasJobs = false;
for (let i = 0; i < lines.length; i++) {
  const raw = lines[i], t = raw.trim();
  if (!t || t.startsWith("#")) continue;
  if (/^\t/.test(raw)) { console.error("tab indent line " + (i + 1)); process.exit(1); }
  const code = t.replace(/\s+#.*$/, "");
  if (/^name\s*:/.test(raw)) hasName = true;
  if (/^jobs\s*:/.test(raw)) hasJobs = true;
  const coe = /(?:^|[\s{,-])["'\'']?continue-on-error["'\'']?\s*:\s*(.*)$/i.exec(code);
  if (coe && !/^false$/i.test((coe[1] || "").replace(/[},]+\s*$/, "").trim())) { console.error("forbidden continue-on-error line " + (i + 1)); process.exit(1); }
  if ((code.match(/\[/g) || []).length !== (code.match(/\]/g) || []).length) { console.error("unbalanced brackets line " + (i + 1)); process.exit(1); }
}
if (!hasName || !hasJobs) { console.error("missing name or jobs"); process.exit(1); }' "$node_wf" 2>&1)"; then
    fail "Workflow static validation failed: $err"; return
  fi
  ok "Workflow YAML valid with zero continue-on-error bypasses"
}

run_static_checks() {
  echo "=== CI Static & Cross-Platform Checks ==="
  local sh_files=() f
  if [[ -f "$TARGET_DIR/init.sh" ]]; then sh_files+=("$TARGET_DIR/init.sh"); else fail "Missing required script: init.sh"; fi
  if [[ -d "$TARGET_DIR/tools" ]]; then
    for f in "$TARGET_DIR"/tools/*.sh; do if [[ -f "$f" ]]; then sh_files+=("$f"); fi; done
  fi
  for f in "${sh_files[@]}"; do
    local rel="${f#"$TARGET_DIR/"}"
    if [[ -x "$f" ]]; then ok "Executable script: $rel"; else fail "Script not executable: $rel"; fi
    if bash -n "$f" 2>/dev/null; then ok "bash -n syntax valid: $rel"; else fail "bash -n syntax error: $rel"; fi
    if has_crlf "$f"; then fail "CRLF line endings in $rel"; else ok "Pure LF line endings: $rel"; fi
  done
  local wf="$TARGET_DIR/.github/workflows/harness-ci.yml"
  if [[ ! -f "$wf" ]]; then fail "Missing .github/workflows/harness-ci.yml"
  else
    if has_crlf "$wf"; then fail "CRLF line endings in .github/workflows/harness-ci.yml"; else ok "Pure LF workflow YAML"; fi
    validate_workflow_yaml "$wf"
  fi
  local crlf_ts=0 dir_name
  for dir_name in src tests; do
    if [[ -d "$TARGET_DIR/$dir_name" ]]; then
      while IFS= read -r -d '' f; do
        if has_crlf "$f"; then fail "CRLF line endings in ${f#"$TARGET_DIR/"}"; crlf_ts=$((crlf_ts + 1)); fi
      done < <(find "$TARGET_DIR/$dir_name" -type f -name '*.ts' -print0)
    fi
  done
  if [[ "$crlf_ts" -eq 0 ]]; then ok "All TypeScript files under src/ and tests/ use LF"; fi
}

run_state_checks() {
  echo "=== CI State, Schema & PASS Integrity Checks ==="
  local out cli_entry node_cli node_target
  if [[ -f "$TARGET_DIR/tools/audit-harness.sh" ]]; then
    if out="$(bash "$TARGET_DIR/tools/audit-harness.sh" "$TARGET_DIR" 2>&1)"; then ok "audit-harness.sh passed"
    else fail "audit-harness.sh failed"; printf '%s\n' "$out" >&2; fi
  else fail "Missing tools/audit-harness.sh"; fi
  cli_entry="$(resolve_cli_entry)"
  if [[ -z "$cli_entry" ]]; then fail "Built harness CLI not found (run npm run build or install antigravity-harness)"
  else
    node_cli="$(resolve_node_path "$cli_entry")"; node_target="$(resolve_node_path "$TARGET_DIR")"
    if out="$(node "$node_cli" verify --root "$node_target" --json 2>&1)"; then
      ok "harness verify passed (schema, active-run & bound PASS integrity valid)"
    else fail "harness verify failed (invalid state, schema, or unauthorized PASS)"; printf '%s\n' "$out" >&2; fi
  fi
}

run_full_pipeline() {
  run_static_checks
  echo "=== CI Mandatory Build, Test & Bootstrap Pipeline ==="
  run_gate "npm run check" npm run check
  if has_pkg_script "build"; then run_gate "npm run build" npm run build; fi
  run_gate "npm test" npm test
  if has_pkg_script "test:e2e"; then run_gate "npm run test:e2e" npm run test:e2e; fi
  run_gate "bash init.sh" bash init.sh
  local cli_entry node_cli node_target
  cli_entry="$(resolve_cli_entry)"
  if [[ -z "$cli_entry" ]]; then fail "harness bootstrap --verify-only (built CLI missing)"
  else
    node_cli="$(resolve_node_path "$cli_entry")"; node_target="$(resolve_node_path "$TARGET_DIR")"
    run_gate "harness bootstrap --verify-only" node "$node_cli" bootstrap --root "$node_target" --verify-only --json
  fi
  if [[ -f "$TARGET_DIR/tools/test-init.sh" ]]; then run_gate "bash tools/test-init.sh" bash tools/test-init.sh; fi
  if [[ -f "$TARGET_DIR/tools/test-audit-harness.sh" ]]; then run_gate "bash tools/test-audit-harness.sh" bash tools/test-audit-harness.sh; fi
  run_state_checks
}

case "$MODE" in
  static) run_static_checks ;;
  state)  run_state_checks ;;
  all)    run_full_pipeline ;;
esac
echo "=== CI Verify Summary: Passed: $PASS | Failed: $FAIL ==="
[[ "$FAIL" -eq 0 ]]
