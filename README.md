# KvickChart

KvickChart is an open-source chart engine for interactive, high-volume browser
analysis. It combines a framework-independent TypeScript core, a worker-owned
Rust/WebAssembly renderer, and a thin React adapter with headless presentation
primitives.

The renderer keeps data preparation, picking, layout, and wgpu drawing off the
main thread. Applications retain control of accessible text, controls,
tooltips, legends, and visual styling.

## Highlights

- line, scatter, bar, and area series;
- number and time axes with linear, time, log, and symlog scales;
- multiple axes, shared axes, and stacked panes;
- row data, typed numeric columns, and generated monotonic ranges;
- filter, calculate, bin, aggregate, window, and histogram transforms;
- pointer, touch, and keyboard inspection;
- pan, wheel zoom, box zoom, and durable selection;
- headless React components plus copy-owned shadcn-style source;
- resident Rust columns and detail-preserving rendering for large datasets.

## Install

KvickChart is preparing its first alpha release. Once the packages are
published, React applications can install the public entry point with:

```bash
npm install @kvickchart/react
```

Until then, use a source checkout for development and evaluation.

## Contributor quick start

You need Node.js 24 or newer, npm, and the stable Rust toolchain. The checked-in
WASM runtime lets most TypeScript and documentation work start without
rebuilding the Rust bindings.

From a fresh checkout:

```bash
npm ci
npm run build
npm test
cargo test --locked
```

Start the documentation and examples:

```bash
npm run dev:site
```

The site runs at `http://127.0.0.1:59608`. For the larger interactive
development workspace, run `npm run dev:demo` and open
`http://127.0.0.1:59607`.

## Repository structure

| Path | Purpose |
| --- | --- |
| `packages/core` | Chart definitions, normalized data, state, commands, and events |
| `packages/react` | React lifecycle integration and headless `Chart.*` primitives |
| `packages/wasm-renderer` | Worker bridge and WASM runtime integration |
| `src` | Rust layout, transforms, picking, scene construction, and wgpu rendering |
| `registry` | Copy-owned React presentation components |
| `apps/demo` | Integrated development and performance workspace |
| `apps/site` | Documentation and focused examples |

See [the architecture guide](docs/architecture.md) for the runtime flow and
ownership boundaries.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup,
project conventions, generated files, testing, and pull requests.

For a complete local CI run, install the browser runtimes and run:

```bash
npx playwright install --with-deps chromium
npm run ci
```

Please use GitHub Issues in this repository for reproducible bugs and focused
feature proposals. Security reports must follow [SECURITY.md](SECURITY.md) and
must not be filed as public issues.

Maintainers can find the alpha release and one-time npm bootstrap process in
[docs/releasing.md](docs/releasing.md). Release automation never deploys the
documentation site.

## Browser requirements

The default renderer requires WebAssembly, Web Workers, `OffscreenCanvas`,
`transferControlToOffscreen()`, and WebGL2. Applications should provide an
accessible fallback or data view when those capabilities are unavailable.

## License

KvickChart is available under the [MIT License](LICENSE).
