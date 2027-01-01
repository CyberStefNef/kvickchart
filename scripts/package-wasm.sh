#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# A CI job that downloaded the file from the job that built it.
if [ "${KVICKCHART_WASM:-}" = "prebuilt" ]; then
  test -s packages/wasm-renderer/src/generated/kvickchart_first.wasm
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
if [[ "$profile" = wasm ]]; then
  # The published engine. Its own copy of the standard library, made for size, and panics that stop
  # without a text save a fifth of the file. Cargo calls both unstable, but rust-toolchain.toml pins
  # the version. Text made with {:?} has to stay, because the engine compares some of it.
  export RUSTC_BOOTSTRAP=1
  RUSTFLAGS+=" -Zlocation-detail=none -Zunstable-options -Cpanic=immediate-abort"
  # Debug and fast builds can use larger stack frames.
  cargo rustc --locked --lib --profile "$profile" --target wasm32-unknown-unknown \
    -Zbuild-std=std,panic_abort -Zbuild-std-features=optimize_for_size -- -C link-arg=-zstack-size=393216
else
  cargo build --locked --profile "$profile" --target wasm32-unknown-unknown
fi

"${wasm_bindgen}" \
  --remove-producers-section \
  --target bundler \
  --out-dir "${bindgen_dir}" \
  --out-name kvickchart \
  "${wasm_path}"
node scripts/shorten-wasm-names.mjs "${bindgen_dir}"
# Cuts the published engine in two. A quick build stays whole, and so does one whose functions
# tests/startup/record.mjs is about to record, which needs their names.
first=scripts/wasm-first.txt
if [[ -n "${KVICKCHART_WASM_NAMES:-}" ]]; then
  cp "${bindgen_dir}/kvickchart_bg.wasm" "${KVICKCHART_WASM_NAMES}"
  first=""
elif [[ "$profile" != wasm ]]; then
  first=""
fi
node scripts/wasm-split.mjs "${bindgen_dir}" ${first:+"$first"}

mkdir -p "${generated_dir}"
cp "${bindgen_dir}/kvickchart_bg.js" \
  "${bindgen_dir}"/kvickchart_{bg,first,rest}.wasm \
  "${bindgen_dir}/kvickchart.d.ts" \
  "${generated_dir}/"
cp packages/wasm-renderer/scripts/kvickchart-vite.js "${generated_dir}/kvickchart.js"
printf '\nexport function initialize(module: WebAssembly.Module, load: () => WebAssembly.Module): Promise<void>;\nexport function installRest(module: WebAssembly.Module): void;\n' >> "${generated_dir}/kvickchart.d.ts"
