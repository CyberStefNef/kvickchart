# Releasing KvickChart

Everything shares one version: the npm packages, the Python package, the MCP server
and the editor extensions. Release Please prepares one release pull request from
Conventional Commit titles and raises the version in every place at once. Review its
version, API changes, and release notes before merging. Never change a version by hand.

CI has no GPU, so it cannot check speed. Before merging the release pull request, run
`npm run test:replay:performance` on a computer with a GPU and nothing else running, and
name the result in the pull request. Other programs that use the CPU or GPU make cases
miss their budgets: repeat a failed case alone before treating it as a regression.

`scripts/check-versions.mjs` fails in CI when a version differs. A new place that holds
the version belongs in that script and in `extra-files` in `release-please-config.json`.

Merging the release pull request creates one tag, such as `v0.5.0`, and publishes:

1. The Python package, once its [wheels](native-release.md) pass on every platform.
2. The npm packages, once PyPI has the same version.
3. The documentation, whose registry pins the exact React package version.

PyPI waits until CI passed on `main` for the release commit. If CI fails, nothing is
published: rerun its failed jobs, then the failed jobs of the Python release. If the
Python release fails, npm and the documentation stay as they were: rerun the failed jobs
of the Python release, then those of the Release workflow.

The MCP server and the editor extensions get the version but are
[not published](ide-extensions.md) yet.

A version without a suffix goes to npm's `latest` tag, one such as `0.6.0-alpha.1` to
`alpha`. KvickChart uses plain versions, because pip ignores prereleases by default and
PyPI spells them differently. Before 1.0, a breaking change raises the middle number.

## Validation and publication

Pull requests and main CI select the affected web, Rust and Python checks.
Publisher-only workflow changes run static workflow validation. Rust dependency
builds are cached, and Rust/WASM checks have one job owner. Python releases call
only the native and Python suites, not the documentation/browser release suite.

For a release commit, main CI packs once and retains the tested npm tarballs,
SHA-512 hashes, source revision, tool versions and site in `release-<sha>` for
7 days. The Release workflow responds to successful main CI, verifies that the
version tag names that exact commit, and consumes the artifact from that
run. It does not launch another CI run. Publication rejects dirty or mismatched
revisions and uploads the validated tarballs in dependency order. npm can take several minutes to
serve a new version, so each package waits until the one before it can be downloaded,
and the documentation waits for all three. If npm takes longer than 20 minutes, the job
fails: rerun it once the version is available.

The WASM build uses Rust 1.95.0, locked Cargo dependencies, wasm-bindgen 0.2.122,
and the Rust release profile with default features disabled. CI reproduces and
compares the checked-in bindings and binary. Run `npm run build:wasm` after Rust
changes. The additional Binaryen pass is explicitly off by default; installing
`wasm-opt` does not change release output. The build downloads and verifies a
pinned official binding-generator archive into the user cache; a CLI installed
on `PATH` is not used. Release byte comparisons run on Linux x64.

After publication, the workflow deploys the validated static site to
<https://cyberstefnef.github.io/kvickchart/>. A separate job without publishing rights
then installs the packages from the public registry into an isolated consumer.

## Repository setup

Use GitHub Actions as the Pages build source, and set the repository homepage to the
documentation URL above. The `npm` environment accepts only the `main` branch and the
`pypi` environment only `v*` tags.

Install the private `KvickChart Releases` GitHub App on this repository only,
with Contents, Issues, and Pull requests read/write access. Store its App ID in
the Actions variable `RELEASE_APP_ID` and its PEM private key in the Actions
secret `RELEASE_APP_PRIVATE_KEY`. Disable webhooks and user authorization for
this App. The workflow generates a short-lived installation token for each run
and revokes it when the job finishes. App-created release pull requests trigger
CI checks without a personal access token to renew.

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
