# Native release qualification

The Python distribution releases independently of the npm packages. The checks below establish the
supported Linux export contract; they do not certify every browser presentation,
platform or application report.

1. Run `node scripts/check-python-release.mjs` for Python package, viewer protocol and
   extension API version alignment.
2. Build notebook/browser viewer assets with `npm run build:python`. IDE
   extensions are built and distributed separately; they are not Python artifacts.
3. For local development, run `python scripts/build-python-native.py`. Add
   `--window` only when the standalone executable is needed.
4. For distributable Linux x86_64 artifacts, run
   `scripts/build-native-manylinux.sh dist/python`. It pins the container digest,
   Rust 1.95.0 and maturin 1.16.0 and uses locked dependencies. Maturin enforces
   `manylinux_2_28`; host-built `linux_x86_64` wheels are not release artifacts.
5. Run `scripts/check-native-wheel.py KVICKCHART_WHEEL
   --require-manylinux` with each supported interpreter. It installs outside the
   checkout, tests CSS pixels, PNG/SVG export, pool parity, ABI version alignment,
   malformed-input errors and absence of browser/subprocess export.

The sdist (`python -m build packages/python`) has the repository as its root,
because the extension depends on the root crate. Generated viewer assets are
gitignored, so `[tool.maturin] include` forces them in; run `npm run build:python`
first. CI rebuilds the wheel from that sdist and runs the wheel checks on it.
Building from the sdist needs a Rust toolchain (1.95.0 is the qualified one).
The portable build script also creates the sdist, extracts it outside the
checkout and rebuilds a second portable wheel. The workflow tests both wheels
on CPython 3.10, 3.12 and 3.14. Rebuilt wheels are qualification artifacts, not
additional uploads with the same filename.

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

The `Python release` workflow (`native-release.yml`) runs full repository CI and
portable wheel/source qualification. A push of `python-v0.4.0` publishes version
`0.4.0` to the public `kvickchart` PyPI project only after both jobs pass. Python
tags must match `packages/python/pyproject.toml`; the compatibility check also
requires the native crate version to match. npm release tags and versions remain
independent. A manual run qualifies without uploading; publishing from a manual
run requires selecting the matching Python tag and enabling `publish`.

Configure a PyPI Trusted Publisher for owner `CyberStefNef`, repository
`kvickchart`, workflow `native-release.yml`, environment `pypi`. The publishing
job uses GitHub OIDC and needs no long-lived API token. Configure the matching
GitHub environment before the first release. That external configuration is not
created by committing the workflow.

Only the qualified `kvickchart` wheel and sdist are uploaded. Downloaded
third-party dependency wheels and independently rebuilt qualification wheels
are excluded. The release target is Linux x86_64 with glibc 2.28 or newer; other
platforms build from source until they have their own qualified wheel jobs.

There is one PyPI project, `kvickchart`. Platform wheels contain both the Python
API and private native extension. IDE plugins have their own versions and
marketplace releases; see [IDE distribution](ide-extensions.md).
