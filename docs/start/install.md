# Install

Install React support or the framework-independent core.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/install
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/install.md



## Install a chart block [#install-a-chart-block]

Use React 19 and a shadcn application with Tailwind, an `@/` import alias, and
`cn` at `@/lib/utils`. Choose a block from the [chart catalog](https://cyberstefnef.github.io/kvickchart/docs/components)
and run its install command. It installs the React dependency and copies the
editable source into your app.



Then follow [Your first chart](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart). To build without
Tailwind, use the package installation below and the [headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless).

## Install the React package [#install-the-react-package]

```bash
npm install @kvickchart/react
```

Use React 19. Import `Chart`, `defineChart`, `useKvickChart`, and the common data
helpers from `@kvickchart/react`. The package includes the core and renderer dependencies.

APIs may still change between releases before 1.0. Registry commands install the
exact documented version. The npm packages, the Python package and the MCP server
always share one version.

## Bundler and browser [#bundler-and-browser]

The default renderer starts a module worker and loads a `.wasm` asset. The
packages find both files with `new URL("./file", import.meta.url)`, so the bundler
must support that form for workers and assets. Do not copy a development worker URL
into application code.

| Bundler                           | Development server      | Production build |
| --------------------------------- | ----------------------- | ---------------- |
| Vite 8                            | Works                   | Works            |
| Vite 6 and 7                      | Needs the setting below | Works            |
| webpack 5                         | Not checked             | Works            |
| Next.js 16 (webpack or Turbopack) | Works                   | Works            |

Automated checks draw a chart with the Vite and webpack rows above. The Next.js row
was checked by hand with version 16.5. Verify other bundlers in your application.

With Vite 6 or 7, keep the development server from moving the worker script. Without
this setting the browser cannot load the script and the chart reports an error:

```js title="vite.config.js"
export default {
  optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] },
};
```

This also works when `@kvickchart/react` is the only package you installed yourself.

The browser needs WebAssembly, Web Workers, `OffscreenCanvas`, canvas transfer,
and WebGL2. Mount the chart on the client. The React hook handles its renderer
lifecycle; browser-side stream loading belongs in an effect or application loader.

Each release loads the production worker and WASM, renders, and exercises pointer,
keyboard, and back/forward-cache restoration in desktop Chromium, Firefox, and
WebKit on macOS. Mobile browsers and real touch devices are not in that matrix;
verify them in your application before relying on them.
Touch gestures also have trusted multi-contact Chromium emulation tests for
pinch, panning, page scrolling, cancellation, and tap inspection. This does not
replace testing on physical devices.

## Core without React [#core-without-react]

```bash
npm install @kvickchart/core @kvickchart/wasm-renderer
```

The core manages definitions, data, state, and commands. It does not create DOM,
measure plots, or attach pointer handlers. Use it when building an adapter; the
[renderer reference](https://cyberstefnef.github.io/kvickchart/docs/api) describes the bridge contract. The live example's
TypeScript core tab demonstrates state setup, while its preview uses React.

Next: [Your first chart](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart).


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json
```
