# Native release qualification

The Python distribution shares its version and release with everything else; see
[releasing](releasing.md). The checks below establish the
supported export contract; they do not certify every browser presentation or
application report.

1. Run `node scripts/check-versions.mjs`. It checks that every version is the same and
   that the Python API, native extension and viewers agree on their protocol.
2. Build notebook/browser viewer assets with `npm run build:python`. IDE
   extensions are built and distributed separately; they are not Python artifacts.
3. For local development, run `python scripts/build-python-native.py`. Add
   `--window` only when the standalone executable is needed.
4. For a distributable Linux wheel, create the source archive with
   `uvx maturin@1.16.0 sdist --out ../../dist/python` in `packages/python`, then run
   `scripts/build-native-manylinux.sh dist/python/kvickchart-VERSION.tar.gz`. It builds
   for the architecture it runs on, pins the container digest, Rust 1.95.0 and
   maturin 1.16.0, and uses locked dependencies. Maturin enforces `manylinux_2_28`;
   host-built `linux_x86_64` wheels are not release artifacts.
5. Run `scripts/check-native-wheel.py KVICKCHART_WHEEL
   --platform manylinux_2_28_x86_64` with each supported interpreter. It installs
   outside the checkout, tests CSS pixels, PNG/SVG export, pool parity, ABI version
   alignment, malformed-input errors and absence of browser/subprocess export.

## Platforms

The release workflow builds one source archive, then builds every wheel from it on
the platform the wheel is for. Nothing is cross-compiled.

| Wheel | Runner | CPython versions checked |
| --- | --- | --- |
| `manylinux_2_28_x86_64` | `ubuntu-24.04` | 3.10, 3.12, 3.14 |
| `manylinux_2_28_aarch64` | `ubuntu-24.04-arm` | 3.10, 3.12, 3.14 |
| `macosx_11_0_arm64` | `macos-15` | 3.10, 3.12, 3.14 |
| `macosx_11_0_x86_64` | `macos-15-intel` | 3.10, 3.12, 3.14 |
| `win_amd64` | `windows-2025` | 3.10, 3.12, 3.14 |
| `win_arm64` | `windows-11-arm` | 3.11, 3.12, 3.14 |

Every job also runs the Python tests against the installed wheel with CPython 3.12.
The macOS and Windows jobs open a native window with
`packages/python/tests/check_window.py`; the Linux runners have no display. The
minimum macOS and Windows versions are build targets: the checks run on the
versions above only.

The sdist (`python -m build packages/python`) has the repository as its root,
because the extension depends on the root crate. Generated viewer assets are
gitignored, so `[tool.maturin] include` forces them in; run `npm run build:python`
first. CI rebuilds the wheel from that sdist and runs the wheel checks on it.
Building from the sdist needs a Rust toolchain (1.95.0 is the qualified one).
Release wheels are built from the extracted sdist outside the checkout, so a file
missing from the sdist fails the release.

For Python <3.13, place the declared `typing-extensions` wheel beside the package
wheels before running the offline installation check. The check does not resolve
undeclared dependencies from the network.

The platform wheel includes MIT/Apache notices for Kvickchart and the modified
AnyRender dependency, and the bundled fonts' OFL licenses. The native render
crate's obsolete prototype extension and benchmark bindings have been removed.

Required source checks are `npm run test:python`, `npm run test:core`,
`npm run test:react`, `npm run test:wasm-renderer`, and the focused Rust native
presentation and native CSS suites. Application repositories own their business
fixtures, report adapters, calendars, palettes and full document qualification.
Do not embed private customer fixtures or credentials in Kvickchart releases.

A successful local wheel check is not a substitute for executing the release CI
on the exact source revision.

## Publish from this repository

The `Python release` workflow (`native-release.yml`) runs the Python and native CI
jobs and qualifies the sdist and every platform wheel. The version tag that Release
Please creates, such as `v0.5.0`, publishes that version to the public `kvickchart`
PyPI project only after all of them pass, so a release never misses a platform. Pull
requests that change the packaging run the same wheel jobs without publishing. The
release pull request skips them, because it only raises versions. The tag must match
the shared version. A manual run qualifies without uploading; publishing from a manual
run requires selecting the matching version tag and enabling `publish`.

Configure a PyPI Trusted Publisher for owner `CyberStefNef`, repository
`kvickchart`, workflow `native-release.yml`, environment `pypi`. The publishing
job uses GitHub OIDC and needs no long-lived API token. Configure the matching
GitHub environment before the first release. That external configuration is not
created by committing the workflow.

Only the qualified `kvickchart` wheels and sdist are uploaded. Downloaded
third-party dependency wheels are excluded. Other platforms, such as Alpine, build
from source until they have their own qualified wheel jobs.

There is one PyPI project, `kvickchart`. Platform wheels contain both the Python
API and private native extension. IDE plugins share the version but have their own
marketplace releases; see [IDE distribution](ide-extensions.md).
