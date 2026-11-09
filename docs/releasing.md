# Releasing KvickChart

Core, the WASM renderer, and React share one version. Release Please prepares
their release pull request from Conventional Commit titles. Review its version,
API changes, and release notes before merging.

Alpha releases use `@alpha`; `latest` remains unchanged until a stable release.
The registry pins the exact React package version. Publish packages before
deploying the documentation that uses them.

## Validation and publication

Pull requests and main CI select the affected web, Rust and Python checks.
Publisher-only workflow changes run static workflow validation. Rust dependency
builds are cached, and Rust/WASM checks have one job owner. Python releases call
only the native and Python suites, not the documentation/browser release suite.

For a release commit, main CI packs once and retains the tested npm tarballs,
SHA-512 hashes, source revision, tool versions and site in `release-<sha>` for
7 days. The Release workflow responds to successful main CI, verifies that all
three version tags name that exact commit, and consumes the artifact from that
run. It does not launch another CI run. Publication rejects dirty or mismatched
revisions and uploads the validated tarballs in dependency order.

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

Install the private `KvickChart Releases` GitHub App on this repository only,
with Contents, Issues, and Pull requests read/write access. Store its App ID in
the Actions variable `RELEASE_APP_ID` and its PEM private key in the Actions
secret `RELEASE_APP_PRIVATE_KEY`. Disable webhooks and user authorization for
this App. The workflow generates a short-lived installation token for each run
and revokes it when the job finishes. App-created release pull requests trigger
CI checks without a personal access token to renew. The old
`RELEASE_PLEASE_TOKEN` secret is no longer used and can be removed.

The App private key has no scheduled expiration. If it is revoked or replaced,
update `RELEASE_APP_PRIVATE_KEY` before removing the old key. Test authentication
by manually running the Release workflow with both recovery inputs empty; it
should create or update the release pull request. Review that pull request
before merging to publish packages and deploy documentation.

Each npm package must trust `release.yml` in
`CyberStefNef/kvickchart`, environment `npm`, for OIDC publication. No persistent
npm token is used. The `github-pages` environment deploys from `main`.

## Partial-publish recovery

Rerun the Release workflow with `recovery_run_id` set to the main CI run that
retained the validated artifact and `release_sha` set to its full commit SHA.
Recovery also accepts an earlier Release run whose validation and artifact upload
passed before publication failed. Keep both empty for normal
Release Please operation. Recovery checks all three published versions against
the retained tarball hashes before publishing only missing packages. A version
with different contents stops recovery; never replace or unpublish it.

Recovery then deploys the same site and repeats public consumer verification.
If the retained artifact has expired, prepare a new linked release; do not
rebuild and silently substitute files for the validated candidate.
