# Releasing KvickChart

Everything shares one version: the npm packages, the Python package, the MCP server
and the editor extensions. Release Please prepares one release pull request from
Conventional Commit titles and raises the version in every place at once. Review its
version, API changes, and release notes before merging. Never change a version by hand.

CI has no GPU, so it cannot check speed. Before merging the release pull request, run
`pnpm test:replay:speed` on a computer with a GPU and nothing else running, and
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
PyPI spells them differently. Each release raises only the last number, also with a feature
(`feat`) or a breaking change. For another version, set `release-as` in
`release-please-config.json`, and remove it after the release.

The release notes come from the titles of the merged pull requests. If one title is not
enough, add this to the description of that pull request, also after the merge, and run the
Release workflow:

```text
BEGIN_COMMIT_OVERRIDE
feat: the first change

fix(python): the second change
END_COMMIT_OVERRIDE
```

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

One CI job builds the WebAssembly file from `src` with Rust 1.101.0, locked Cargo dependencies,
wasm-bindgen 0.2.131 and the Cargo profile `wasm`. The other jobs test and pack that same file. Git does
not contain it. The build downloads the wasm-bindgen program and compares its checksum; one that is
installed on the computer is not used.

After publication, the workflow deploys the validated static site to
<https://kvickchart.com/>. A separate job without publishing rights then installs the
packages from the public registry into an isolated consumer.

## Repository setup

Use GitHub Actions as the Pages build source with the custom domain `kvickchart.com`, and
set the repository homepage to it. The domain is at Cloudflare: its four `A` records and the
`www` record point to GitHub Pages and must stay "DNS only", or GitHub cannot renew the
certificate. The `npm` environment accepts only the `main` branch and the
`pypi` environment only `v*` tags.

No secret is needed. The Release workflow uses the token that GitHub gives each run, so
**Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**
must be on. What such a token creates starts no other workflow by itself. The workflow
therefore starts the checks of the release pull request and, after the merge, the Python
release. Run it by hand with both recovery inputs empty to create or update the release
pull request.

Each npm package must trust `release.yml` in
`CyberStefNef/kvickchart`, environment `npm`, for OIDC publication. No persistent
npm token is used. npm trusts the repository itself, not its name: after the repository is
created again, `npm trust revoke` and `npm trust github` must replace the entry of each
package, or publishing fails with `404 Not Found`. The `github-pages` environment deploys from `main`.

## Partial-publish recovery

Rerun the Release workflow with `recovery_run_id` set to the main CI run that
retained the validated artifact and `release_sha` set to its full commit SHA.
Keep both empty for normal
Release Please operation. Recovery checks all three published versions against
the retained tarball hashes before publishing only missing packages. A version
with different contents stops recovery; never replace or unpublish it.

Recovery then deploys the same site and repeats public consumer verification.
If the retained artifact has expired, prepare a new linked release; do not
rebuild and silently substitute files for the validated candidate.
