# Releasing KvickChart

KvickChart releases three linked npm packages:

- `@kvickchart/core`
- `@kvickchart/wasm-renderer`
- `@kvickchart/react`

They always share one version. The Rust crate is an internal implementation
artifact and is not published to crates.io.

## Normal release flow

Pull request titles follow Conventional Commits. Release Please collects the
squash-merged titles on `main` and maintains one release pull request. During
the alpha phase, linked versions use the `0.0.x-alpha.n` form.

Merging the release pull request creates the component tags and GitHub
prereleases. The publish job then:

1. installs the locked workspace dependencies;
2. builds and validates each package with publint and Are the Types Wrong;
3. publishes core, the WASM renderer, and React in dependency order.

Alpha releases use the `alpha` npm dist-tag. Change the Release Please
prerelease configuration and the three publish commands together when the
project is ready to use `latest`.

The documentation site is not deployed by this workflow.

## Repository credentials

Set an Actions secret named `RELEASE_PLEASE_TOKEN` to a GitHub App installation
token or fine-grained personal access token with repository Contents and Pull
requests read/write access. This lets checks run on Release Please pull
requests. Without it, Release Please falls back to `GITHUB_TOKEN`; GitHub does
not trigger additional workflows for pull requests created by that token.

Store a granular npm access token as the `NPM_TOKEN` secret in the protected
`npm` GitHub environment before merging the first release pull request. The
token needs permission to create and publish the three public packages in the
`@kvickchart` scope. The Actions workflow performs the first and subsequent
publishes in dependency order.
