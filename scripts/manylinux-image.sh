#!/usr/bin/env bash
# Print the exact manylinux 2.28 image that builds and checks wheels on this
# machine's architecture. Both are the 2026.11.01-2 images; update them together.
set -euo pipefail
case "$(uname -m)" in
  x86_64) echo quay.io/pypa/manylinux_2_28_x86_64@sha256:7e41b1c7fd64dfc69703a1124b43c404382973ee06ec5d764b85c34d2221fded ;;
  aarch64 | arm64) echo quay.io/pypa/manylinux_2_28_aarch64@sha256:54b271d9562a3686298880df05367909e949ed317e7b1b79b59c696d75f78676 ;;
  *) echo "No manylinux image is pinned for $(uname -m)" >&2; exit 1 ;;
esac
