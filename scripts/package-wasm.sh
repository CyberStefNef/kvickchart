#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

wasm_bindgen="$(node scripts/wasm-bindgen.mjs)"
wasm_opt="${WASM_OPT:-wasm-opt}"
wasm_path="${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/kvickchart.wasm"
generated_dir="${KVICKCHART_WASM_OUT_DIR:-packages/wasm-renderer/src/generated}"
bindgen_dir="$(mktemp -d -t kvickchart-wasm-bindgen.XXXXXX)"
trap 'rm -rf "${bindgen_dir}"' EXIT

case "${KVICKCHART_WASM_OPT:-0}" in
  0) ;;
  1)
    [ "$("${wasm_opt}" --version)" = "wasm-opt version 132 (version_132)" ] || { echo "Expected Binaryen version_132." >&2; exit 1; }
    ;;
  *) echo "KVICKCHART_WASM_OPT must be 0 or 1." >&2; exit 1 ;;
esac

cargo_args=(build --locked --release --target wasm32-unknown-unknown)
if [ "${KVICKCHART_WASM_DEBUG:-0}" != "1" ]; then
  cargo_args+=(--no-default-features)
fi

# rustc can normalize precompiled standard-library diagnostic paths only when
# their source is installed. Missing rust-src otherwise changes the WASM bytes.
rust_sysroot="$(rustc --print sysroot)"
if [ ! -f "${rust_sysroot}/lib/rustlib/src/rust/library/core/src/lib.rs" ]; then
  echo "Reproducible WASM builds require rust-src. Run: rustup component add rust-src" >&2
  exit 1
fi
# Every browser with the required module workers and OffscreenCanvas WebGL2 also
# has fixed-width SIMD, apart from Chrome releases before 91.
export RUSTFLAGS="-Ctarget-feature=+simd128 --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=${rust_sysroot}=/rust-toolchain --remap-path-prefix=$PWD=."
cargo "${cargo_args[@]}"

"${wasm_bindgen}" \
  --target bundler \
  --out-dir "${bindgen_dir}" \
  --out-name kvickchart \
  "${wasm_path}"

if [ "${KVICKCHART_WASM_OPT:-0}" = "1" ]; then
  "${wasm_opt}" -O3 -o "${bindgen_dir}/kvickchart_bg.wasm" "${bindgen_dir}/kvickchart_bg.wasm"
fi

mkdir -p "${generated_dir}"
cp "${bindgen_dir}/kvickchart_bg.js" \
  "${bindgen_dir}/kvickchart_bg.wasm" \
  "${bindgen_dir}/kvickchart.d.ts" \
  "${generated_dir}/"
cp packages/wasm-renderer/scripts/kvickchart-vite.js "${generated_dir}/kvickchart.js"
