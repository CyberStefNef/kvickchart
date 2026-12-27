import { createFileRoute } from "@tanstack/react-router";
import { KvickChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { useEffect, useMemo, useState } from "react";

/**
 * The same rows twice. The first chart gets them in pieces of very different sizes, the second one
 * all at once. Whatever the engine keeps from piece to piece, both have to look the same.
 * With `together`, one chart of each kind grows at the same time instead.
 */
const KINDS = ["lines", "points", "loop", "bars"] as const;
type Kind = (typeof KINDS)[number];

export const Route = createFileRoute("/growing")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    kind: KINDS.find((kind) => kind === search.kind) ?? KINDS[0],
    together: search.together === true || undefined,
  }),
  component: GrowingRoute,
});

const ROWS: Record<Kind, number> = { lines: 2_400_000, points: 1_500_000, loop: 1_300_000, bars: 600_000 };
const START = 10_000;
/** Parts of the rows that are left. The small ones come one after another in a frame each. */
const PIECES = [0.4, 0.0001, 0.0001, 0.0001, 0.3, 0.00001, 0.7];

/** A number between 0 and 1 that looks random, but is the same each time. */
function wild(index: number): number {
  let bits = Math.imul(index ^ 0x5bd1e995, 0x9e3779b1);
  bits = Math.imul(bits ^ (bits >>> 15), 0x85ebca6b);
  return ((bits ^ (bits >>> 13)) >>> 0) / 4_294_967_296;
}

/** Only the lines have a second series. */
type Columns = { x: Float64Array<ArrayBuffer>; a: Float64Array<ArrayBuffer>; b?: Float64Array<ArrayBuffer> };

function columnsOf(kind: Kind): Columns {
  const rows = ROWS[kind];
  const column = (value: (index: number) => number) => Float64Array.from({ length: rows }, (_, index) => value(index));
  if (kind === "points") {
    return { x: column((i) => wild(i) * 100), a: column((i) => wild(i + 7) ** 2 * 100) };
  }
  if (kind === "loop") {
    const turn = (i: number) => (i / rows) * 300;
    return {
      x: column((i) => Math.cos(turn(i)) * (60 + wild(i) * 20)),
      a: column((i) => Math.sin(turn(i) * 1.01) * (60 + wild(i + 3) * 20)),
    };
  }
  const wave = (i: number, shift: number) => Math.sin((i / rows) * 40 + shift) * 20 + wild(i + shift) * 6;
  const columns = { x: column((i) => i), a: column((i) => 30 + wave(i, 0)) };
  return kind === "lines" ? { ...columns, b: column((i) => 80 + wave(i, 2)) } : columns;
}

function definitionOf(kind: Kind) {
  const type = { lines: "line", loop: "line", points: "scatter", bars: "bar" }[kind] as "line" | "scatter" | "bar";
  const ids = kind === "lines" ? (["a", "b"] as const) : (["a"] as const);
  return {
    axes: [
      { id: "x", dimension: "x" as const },
      { id: "y", dimension: "y" as const, domain: kind === "loop" ? ([-90, 90] as const) : ([0, 110] as const) },
    ],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: ids.map((id) => ({ id, type, pane: "main", x: "x", xAxis: "x", y: id, yAxis: "y" })),
  };
}

function GrowingRoute() {
  const { kind, together } = Route.useSearch();
  return together ? <Together /> : <Twice kind={kind} />;
}

function Together() {
  const all = useMemo(() => KINDS.map((kind) => ({ kind, all: columnsOf(kind) })), []);
  const parts = useMemo(() => all.map((part) => ({ ...part, start: cut(part.all, 0, START) })), [all]);
  const [round, setRound] = useState(0);
  return (
    <main>
      <button onClick={() => setRound(round + 1)} type="button">New charts</button>
      <div style={{ display: "flex", flexWrap: "wrap" }}>
        {parts.map(({ kind, all, start }) => (
          <Growing key={`${kind}-${round}`} label={kind} kind={kind} data={start} all={all} size={{ width: 560, height: 380 }} />
        ))}
      </div>
    </main>
  );
}

function Twice({ kind }: { kind: Kind }) {
  const all = useMemo(() => columnsOf(kind), [kind]);
  const start = useMemo(() => cut(all, 0, START), [all]);
  return (
    <main>
      <Growing key={`${kind}-pieces`} label="In pieces" kind={kind} data={start} all={all} />
      <Growing key={`${kind}-all`} label="At once" kind={kind} data={all} />
    </main>
  );
}

function cut(columns: Columns, start: number, end: number): Columns {
  const part = (values: Float64Array<ArrayBuffer>) => values.slice(start, end);
  return { x: part(columns.x), a: part(columns.a), ...(columns.b && { b: part(columns.b) }) };
}

function Growing({ label, kind, data, all, size = { width: 900, height: 420 } }: {
  label: string;
  kind: Kind;
  data: Columns;
  all?: Columns;
  size?: { width: number; height: number };
}) {
  const definition = useMemo(() => definitionOf(kind), [kind]);
  const chart = useKvickChart({ data, definition });
  const [rows, setRows] = useState(data.x.length);
  useEffect(() => {
    if (!all) return;
    let stopped = false;
    void (async () => {
      // In development, React runs each effect twice. The first run must not append anything.
      await Promise.resolve();
      if (stopped) return;
      let done = data.x.length;
      for (const piece of [...PIECES, 1]) {
        const end = Math.min(all.x.length, done + Math.ceil((all.x.length - done) * piece));
        const result = await chart.appendData(cut(all, done, end));
        await new Promise(requestAnimationFrame);
        if (stopped) return;
        if (result.status !== "applied") throw new Error(`${kind}: rows ${done} to ${end} were ${result.status}`);
        done = end;
        setRows(done);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [all, chart, data, kind]);
  return (
    <div data-rows={rows}>
      <KvickChart
        chart={chart}
        aria-label={label}
        style={size}
        surfaceProps={{ pixelRatio: 1, wheelZoom: true, dragPanMode: "x" }}
      />
    </div>
  );
}
