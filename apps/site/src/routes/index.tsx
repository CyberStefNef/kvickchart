import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ProductPage } from "../components/docs-shell";
import { blockFacts } from "../components/home-blocks";
import { HomeStage, stageFacts } from "../components/home-stage";
import { chartExamples } from "../components/registry-chart-catalog";

const install = "npm install @kvickchart/react@alpha";

/**
 * Facts, not adjectives: everything on this page is either a real capability of
 * the library, a number measured while the page runs it, or a property read off
 * the registry blocks themselves.
 */
const specification = [
  ["Renderer", "Rust → WebAssembly worker → WebGL2 canvas"],
  ["Marks", "line · area · scatter · bar · interval · heatmap · pie · donut · radar · radial · candlestick · OHLC · box plot · error bars"],
  ["Axes", "numeric, time, and categorical · linear, log, and symlog scales · shared axes and panes"],
  ["React", "headless Chart.* primitives, or copy a finished block out of the registry"],
  ["Data", "row objects, column arrays, typed arrays, and direct WASM streams"],
  ["Interaction", "pointer and keyboard inspection · pan and zoom · selection"],
  ["Not included", "server-side image rendering, geographic projections, a Vue adapter"],
  ["License", "MIT · React 19 · alpha, APIs still move"],
] as const;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "KvickChart — React charts with a Rust renderer" },
      {
        name: "description",
        content:
          "Line, bar, area, heatmap, financial, and statistical charts drawn on canvas from a Rust and WebAssembly worker, with headless React primitives and copyable blocks.",
      },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  return (
    <ProductPage>
      <h1 className="sr-only">KvickChart — React charts with a Rust renderer</h1>

      <HomeStage />

      <section className="home-lead">
        <div className="home-lead-copy">
          <p>
            A chart definition, a column of data, and a stream of commands cross into a WebAssembly
            worker that owns a WebGL2 canvas. The worker keeps the columns resident and owns the
            pixels from then on, so panning and zooming a million points never round-trips through
            React.
          </p>
          <p className="home-lead-note">
            The {stageFacts.channels} channels above are a simulated bench run, generated in a
            worker and transferred as typed arrays — {stageFacts.points.toLocaleString("en-US")}{" "}
            points is not something to send over the wire to read a homepage. Everything else is the
            library: the panes, the shared time axis, the pan and zoom, and the hover readings are
            what you install.
          </p>
        </div>
        <div>
          <InstallCommand />
          <p className="home-actions">
            <Link to="/docs/$" params={{ _splat: "start/your-first-chart" }}>Build your first chart</Link>
            <Link to="/docs/$" params={{ _splat: "meta/scope" }}>Scope and limits</Link>
          </p>
        </div>
      </section>

      <section className="home-blocks">
        <table>
          <caption>
            {chartExamples.length} installable blocks — copied into your project, source and all
          </caption>
          <thead>
            <tr>
              <th scope="col">Block</th>
              <th scope="col">Values</th>
              <th scope="col">Series</th>
              <th scope="col">Data</th>
              <th scope="col">Install name</th>
            </tr>
          </thead>
          <tbody>
            {chartExamples.map(chart => {
              const fact = blockFacts[chart.kind as keyof typeof blockFacts];
              return (
                <tr key={chart.kind}>
                  <th scope="row">
                    <Link to="/docs/$" params={{ _splat: `components/${chart.kind}` }}>{chart.title}</Link>
                  </th>
                  <td data-numeric>{fact.values}</td>
                  <td data-numeric>{fact.series}</td>
                  <td>{fact.shape}</td>
                  <td><code>kvick-chart-{chart.kind}</code></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="home-spec">
        <h2>What you are installing</h2>
        <dl>
          {specification.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </ProductPage>
  );
}

function InstallCommand() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="install-command"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(install);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch { setCopied(false); }
      }}
      type="button"
    >
      <code>{install}</code>
      <span aria-hidden="true">{copied ? "copied" : "copy"}</span>
      <span className="sr-only">{copied ? "Install command copied" : "Copy the install command"}</span>
    </button>
  );
}
