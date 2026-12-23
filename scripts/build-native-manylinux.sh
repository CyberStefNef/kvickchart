#!/usr/bin/env bash
# Build a portable Linux ABI3 wheel for this machine's architecture from the
# source archive, outside the checkout. No registry upload is performed.
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "usage: $0 KVICKCHART_SDIST [OUTPUT_DIRECTORY]" >&2
  exit 2
fi
source_archive=$(realpath -- "$1")
release_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
release_out=${2:-"${release_root}/dist/python"}
release_image=$("${release_root}/scripts/manylinux-image.sh")
mkdir -p -- "${release_out}" "${release_root}/packages/python-native/target-manylinux"
release_out=$(cd -- "${release_out}" && pwd)
docker run --rm --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=${source_archive},target=/source.tar.gz,readonly" \
  --mount "type=bind,source=${release_root}/packages/python-native/target-manylinux,target=/target" \
  --mount "type=bind,source=${release_out},target=/wheels" \
  --env CARGO_HOME=/tmp/kvickchart-cargo --env RUSTUP_HOME=/tmp/kvickchart-rustup \
  --env CARGO_TARGET_DIR=/target --env PYO3_PYTHON=/opt/python/cp310-cp310/bin/python \
  --env CARGO_BUILD_JOBS=4 \
  "${release_image}" /bin/bash -euc '
    curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs -o /tmp/kvickchart-rustup.sh
    sh /tmp/kvickchart-rustup.sh -y --no-modify-path --profile minimal --default-toolchain 1.95.0
    export PATH="${CARGO_HOME}/bin:${PATH}"
    /opt/python/cp310-cp310/bin/python -m pip install --no-warn-script-location --target /tmp/kvickchart-tools maturin==1.16.0
    mkdir /tmp/kvickchart-source
    tar -xzf /source.tar.gz -C /tmp/kvickchart-source
    cd /tmp/kvickchart-source/kvickchart-*
    /tmp/kvickchart-tools/bin/maturin build \
      --locked --release --compatibility manylinux_2_28 \
      --out /wheels
  '
