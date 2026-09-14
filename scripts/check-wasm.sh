#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

candidate_dir="$(mktemp -d -t kvickchart-wasm-check.XXXXXX)"
trap 'rm -rf "${candidate_dir}"' EXIT
KVICKCHART_WASM_DEBUG=0 KVICKCHART_WASM_OPT=0 KVICKCHART_WASM_OUT_DIR="${candidate_dir}" bash scripts/package-wasm.sh
for file in kvickchart_bg.wasm kvickchart_bg.js kvickchart.d.ts kvickchart.js; do
  if ! cmp -s "${candidate_dir}/${file}" "packages/wasm-renderer/src/generated/${file}"; then
    mkdir -p .release/wasm-mismatch
    cp -R "${candidate_dir}/." .release/wasm-mismatch/
    cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/kvickchart.wasm" .release/wasm-mismatch/before-bindgen.wasm
    sha256sum "${candidate_dir}/${file}" "packages/wasm-renderer/src/generated/${file}" >&2
    echo "Generated ${file} is stale. Run npm run build:wasm." >&2
    exit 1
  fi
done
echo "WASM and bindings match the release source."
