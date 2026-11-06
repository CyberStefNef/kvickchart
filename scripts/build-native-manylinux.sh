#!/usr/bin/env bash
# Build a portable Linux x86_64 ABI3 wheel. No registry upload is performed.
set -euo pipefail
release_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
release_out=${1:-"${release_root}/dist/python"}
mkdir -p -- "${release_out}" "${release_root}/packages/python-native/target-manylinux"
release_out=$(cd -- "${release_out}" && pwd)
# Pin the exact build image used for qualification; update deliberately.
release_image=quay.io/pypa/manylinux_2_28_x86_64@sha256:7e41b1c7fd64dfc69703a1124b43c404382973ee06ec5d764b85c34d2221fded
docker run --rm --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=${release_root},target=/io,readonly" \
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
    cd /io/packages/python
    /tmp/kvickchart-tools/bin/maturin build \
      --locked --release --compatibility manylinux_2_28 \
      --out /wheels
    /tmp/kvickchart-tools/bin/maturin sdist --out /wheels
    # Qualify source installs independently of the checkout and its generated files.
    mkdir /tmp/kvickchart-source
    source_version=$(/opt/python/cp312-cp312/bin/python -c '\''import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])'\'')
    tar -xzf "/wheels/kvickchart-${source_version}.tar.gz" -C /tmp/kvickchart-source
    cd /tmp/kvickchart-source/kvickchart-*
    /tmp/kvickchart-tools/bin/maturin build \
      --locked --release --compatibility manylinux_2_28 \
      --out /wheels/from-sdist
  '
