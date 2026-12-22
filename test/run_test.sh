#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

PYTHON="$(command -v python3 || command -v python)"
"$PYTHON" -m json.tool "$ROOT/manifest.json" >/dev/null
for file in extractor.js content.js popup.js preview.js vendor/mathjax/config.js test/mathjax-test.js test/layout-test.js test/preview-naming.test.js test/title-extraction.test.js; do
  node --check "$ROOT/$file"
done
echo "Static checks: PASS"
node "$ROOT/test/preview-naming.test.js"
node "$ROOT/test/title-extraction.test.js"

BROWSER="$(command -v chromium || command -v chromium-browser || command -v google-chrome || true)"
if [[ -z "$BROWSER" ]]; then
  echo "Browser tests: SKIP (Chromium not found)"
  exit 0
fi

PROBE_OUT="$(mktemp)"
PROBE_DIR="$(mktemp -d)"
trap 'rm -f "$PROBE_OUT"; rm -rf "$PROBE_DIR"' EXIT
if ! timeout --kill-after=2s 8s "$BROWSER" --headless=new --no-sandbox --no-zygote \
  --disable-gpu --disable-dev-shm-usage --disable-background-networking \
  --user-data-dir="$PROBE_DIR" --dump-dom 'data:text/html,<p>probe</p>' > "$PROBE_OUT" 2>/dev/null; then
  echo "Browser tests: SKIP (headless Chromium cannot start in this environment)"
  exit 0
fi

run_browser_test() {
  local page="$1"
  local label="$2"
  local out user_dir
  out="$(mktemp)"
  user_dir="$(mktemp -d)"
  if timeout --kill-after=2s 20s "$BROWSER" --headless=new --no-sandbox --no-zygote \
    --disable-gpu --disable-dev-shm-usage --disable-background-networking \
    --allow-file-access-from-files --run-all-compositor-stages-before-draw \
    --virtual-time-budget=7000 --user-data-dir="$user_dir" \
    --dump-dom "file://$ROOT/test/$page" > "$out" 2>/dev/null; then
    if grep -q 'data-test-result="PASS"' "$out"; then
      echo "$label: PASS"
      rm -f "$out"
      rm -rf "$user_dir"
      return 0
    fi
    echo "$label: FAIL"
    sed -n '1,240p' "$out"
    rm -f "$out"
    rm -rf "$user_dir"
    return 1
  fi
  echo "$label: FAIL (Chromium timed out after a successful startup probe)"
  rm -f "$out"
  rm -rf "$user_dir"
  return 1
}

run_browser_test "mock-answer.html" "Extractor DOM test"
run_browser_test "mathjax-test.html" "Offline formula renderer test"
run_browser_test "layout-test.html" "Inline link layout test"
