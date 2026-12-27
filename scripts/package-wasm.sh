#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# A CI job that downloaded the file from the job that built it.
if [ "${KVICKCHART_WASM:-}" = "prebuilt" ]; then
  test -s packages/wasm-renderer/src/generated/kvickchart_bg.wasm
  exit 0
fi

wasm_bindgen="$(node scripts/wasm-bindgen.mjs)"
# "fast" builds in a tenth of the time, for work on the engine. CI publishes "wasm".
profile="${KVICKCHART_WASM_PROFILE:-${CI:+wasm}}"
profile="${profile:-fast}"
wasm_path="${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/${profile}/kvickchart.wasm"
generated_dir="packages/wasm-renderer/src/generated"
bindgen_dir="$(mktemp -d -t kvickchart-wasm-bindgen.XXXXXX)"
trap 'rm -rf "${bindgen_dir}"' EXIT

# Keeps the folders of this computer out of the published file.
rust_sysroot="$(rustc --print sysroot)"
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=${rust_sysroot}=/rust-toolchain --remap-path-prefix=$PWD=."
cargo build --locked --profile "${profile}" --target wasm32-unknown-unknown --no-default-features

"${wasm_bindgen}" \
  --target bundler \
  --out-dir "${bindgen_dir}" \
  --out-name kvickchart \
  "${wasm_path}"

mkdir -p "${generated_dir}"
cp "${bindgen_dir}/kvickchart_bg.js" \
  "${bindgen_dir}/kvickchart_bg.wasm" \
  "${bindgen_dir}/kvickchart.d.ts" \
  "${generated_dir}/"
cp packages/wasm-renderer/scripts/kvickchart-vite.js "${generated_dir}/kvickchart.js"
printf '\n/** Settles when the module can be used. */\nexport const ready: Promise<void>;\n' >> "${generated_dir}/kvickchart.d.ts"
