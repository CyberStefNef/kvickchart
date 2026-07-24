#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

wasm_bindgen="${WASM_BINDGEN:-wasm-bindgen}"
wasm_opt="${WASM_OPT:-wasm-opt}"
wasm_path="target/wasm32-unknown-unknown/release/kvickchart.wasm"
generated_dir="packages/wasm-renderer/src/generated"
bindgen_dir="$(mktemp -d -t kvickchart-wasm-bindgen.XXXXXX)"
trap 'rm -rf "${bindgen_dir}"' EXIT

cargo_args=(build --release --target wasm32-unknown-unknown)
if [ "${KVICKCHART_WASM_DEBUG:-0}" != "1" ]; then
  cargo_args+=(--no-default-features)
fi

cargo "${cargo_args[@]}"

"${wasm_bindgen}" \
  --target bundler \
  --out-dir "${bindgen_dir}" \
  --out-name kvickchart \
  "${wasm_path}"

if command -v "${wasm_opt}" >/dev/null 2>&1; then
  "${wasm_opt}" -Os -o "${bindgen_dir}/kvickchart_bg.wasm" "${bindgen_dir}/kvickchart_bg.wasm"
fi

mkdir -p "${generated_dir}"
cp "${bindgen_dir}/kvickchart_bg.js" \
  "${bindgen_dir}/kvickchart_bg.wasm" \
  "${bindgen_dir}/kvickchart.d.ts" \
  "${generated_dir}/"
cp packages/wasm-renderer/scripts/kvickchart-vite.js "${generated_dir}/kvickchart.js"
