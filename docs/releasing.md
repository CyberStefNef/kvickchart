# Releasing

The npm packages, the Python package, the MCP server, and the editor extensions share one version.
Release Please raises it in a pull request made from the titles of the merged ones.

1. Read the version and the notes in that pull request.
2. Check speed. The [benchmark](../tests/startup/README.md) runs for every pull request. It does not
   cover the graphics card, so also run `pnpm test:replay:speed` on a computer that has one and is
   otherwise idle. Repeat a failed case alone before you trust it.
3. Merge. A tag such as `v0.5.0` then publishes the Python package, the npm packages, and the
   website, in this order. Each step waits for the one before it, and PyPI waits for CI on `main`.

Never change a version by hand. Each release raises the last number only. For another one, set
`release-as` in `release-please-config.json` and remove it afterwards. A new file that contains the
version belongs in `extra-files` there and in `scripts/check-versions.mjs`.

To change the notes, add this to the description of a merged pull request and run the Release
workflow:

```text
BEGIN_COMMIT_OVERRIDE
feat: the first change

fix(python): the second change
END_COMMIT_OVERRIDE
```

## When something fails

- **CI or a wheel:** nothing was published. Rerun the failed jobs, first of CI, then of the Python
  release, then of the Release workflow.
- **npm is slow:** the job gives up after 20 minutes. Rerun it once the version is there.
- **Only some packages were published:** run the Release workflow with `recovery_run_id`, the CI run
  on `main` that kept the packages, and `release_sha`, its full commit. It publishes the missing
  ones from the same files. CI keeps those for 7 days; after that, make a new release.

Never replace or unpublish a version.

## Wheels

`native-release.yml` builds one source archive, and from it every wheel on its own platform. It then
installs each wheel outside the repository and tests it. To do that on Linux:

```sh
pnpm build:python
(cd packages/python && uvx maturin@1.16.0 sdist --out ../../dist/python)
scripts/build-native-manylinux.sh dist/python/kvickchart-VERSION.tar.gz
python scripts/check-native-wheel.py dist/python/WHEEL --platform manylinux_2_28_x86_64
```

A file that is missing in the source archive fails the release. For Python before 3.13, put the
`typing-extensions` wheel beside the others, because the check installs offline.

## Not published yet

| | Build | Before the first release |
| --- | --- | --- |
| VS Code | `pnpm pack:vscode` | Register the publisher `kvickchart`, test that file, upload it with `vsce` |
| PyCharm | `python extensions/jetbrains/build.py --ide /path/to/pycharm` | Run the JetBrains Plugin Verifier and test that file |
| MCP server | `pnpm pack:mcp` | Install that file in the Claude desktop app on macOS and Windows |

## Settings outside the repository

No secret is needed.

- **GitHub Actions** may create and approve pull requests (Settings → Actions → General).
- **Environments:** `npm` and `github-pages` accept only `main`, `pypi` only `v*` tags.
- **PyPI** trusts `native-release.yml` with the environment `pypi`.
- **npm** trusts `release.yml` with the environment `npm`, for each package. It knows the repository
  by its ID: if that is ever created again, renew the entries with `npm trust`, or publishing fails
  with `404 Not Found`.
- **Google Search Console** and **Bing Webmaster Tools** know the site through two files that the build adds
  (`apps/site/build/search-engines.ts`). After a release, the workflow reports the pages to Bing through IndexNow.
- **GitHub Pages** builds from Actions with the domain `kvickchart.com`. Its DNS records at
  Cloudflare must stay "DNS only", or the certificate cannot be renewed.
