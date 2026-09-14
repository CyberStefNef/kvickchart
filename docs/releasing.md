# Releasing KvickChart

Core, the WASM renderer, and React share one version. Release Please prepares
their release pull request from Conventional Commit titles. Review its version,
API changes, and release notes before merging.

Alpha releases use `@alpha`; `latest` remains unchanged until a stable release.
The registry pins the exact React package version. Publish packages before
deploying the documentation that uses them.

## Validation and publication

Merging a release pull request runs the full CI gate on that commit: package
types, unit and Rust tests, browser correctness, package lint, isolated registry
installation, and a static GitHub Pages check. CI packs once and retains the
tested tarballs, SHA-512 hashes, source revision, tool versions, and site in the
`release-<sha>` artifact for 30 days. Publication rejects dirty or mismatched
revisions and uploads those tarballs in dependency order.

The WASM build uses Rust 1.95.0, locked Cargo dependencies, wasm-bindgen 0.2.122,
and the Rust release profile with default features disabled. CI reproduces and
compares the checked-in bindings and binary. Run `npm run build:wasm` after Rust
changes. The additional Binaryen pass is explicitly off by default; installing
`wasm-opt` does not change release output. The build downloads and verifies a
pinned official binding-generator archive into the user cache; a CLI installed
on `PATH` is not used. Release byte comparisons run on Linux x64.

After publication, the workflow deploys the validated static site to
<https://cyberstefnef.github.io/kvickchart/> and checks the public registry with
an isolated consumer using npm dependencies, without local overrides.

## Repository setup

Use GitHub Actions as the Pages build source. The source repository, licence,
and issue tracker must be publicly reachable for the open-source launch.
Set the repository homepage to the documentation URL above.

`RELEASE_PLEASE_TOKEN` needs Contents and Pull requests read/write access so
checks run on its pull requests. Each npm package must trust `release.yml` in
`CyberStefNef/kvickchart`, environment `npm`, for OIDC publication. No persistent
npm token is used. The `github-pages` environment deploys from `main`.

## Partial-publish recovery

Rerun the Release workflow with `recovery_run_id` set to the successful validated
run and `release_sha` set to its full commit SHA. Keep both empty for normal
Release Please operation. Recovery checks all three published versions against
the retained tarball hashes before publishing only missing packages. A version
with different contents stops recovery; never replace or unpublish it.

Recovery then deploys the same site and repeats public consumer verification.
If the retained artifact has expired, prepare a new linked release; do not
rebuild and silently substitute files for the validated candidate.
