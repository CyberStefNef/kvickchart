import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BasicMark, type MarkGallerySeries } from "../marks/basic-marks";
import { NativeMark, type NativeKind } from "../marks/native-marks";

/**
 * Every mark with fixed data, ranges, and layout, so browser tests can check pixels,
 * hover positions, and touch input. `/marks` lists all of them. `/marks?switch=1` shows
 * one chart that changes type in place, to check what a previous chart leaves behind.
 */
const basicKinds: readonly MarkGallerySeries[] = ["line", "area", "bar", "scatter"];
const nativeKinds: readonly NativeKind[] = [
  "grouped", "stacked", "percent", "horizontal", "radar", "radial", "pie", "donut",
  "interval", "heatmap", "candlestick", "ohlc", "boxplot", "errorbar",
];
type Kind = MarkGallerySeries | NativeKind;
const isBasic = (kind: Kind): kind is MarkGallerySeries => basicKinds.some((basic) => basic === kind);
type Theme = "light" | "dark";

export const Route = createFileRoute("/marks")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { switch?: boolean } =>
    search.switch ? { switch: true } : {},
  component: MarksRoute,
});

const darkMode = () => window.matchMedia("(prefers-color-scheme: dark)");

function MarksRoute() {
  const { switch: switchInPlace } = Route.useSearch();
  const theme: Theme = useSyncExternalStore(
    (onChange) => {
      const query = darkMode();
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => (darkMode().matches ? "dark" : "light"),
  );
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="mb-4 text-lg font-semibold">Marks</h1>
      {switchInPlace
        ? <SwitchedMark theme={theme} />
        : [...basicKinds, ...nativeKinds].map((kind) => <MarkSection key={kind} kind={kind} theme={theme} />)}
    </main>
  );
}

function SwitchedMark({ theme }: { theme: Theme }) {
  const [kind, setKind] = useState<NativeKind>("grouped");
  return (
    <section data-mark="switch">
      <label>
        Mark{" "}
        <select value={kind} onChange={(event) => setKind(event.target.value as NativeKind)}>
          {nativeKinds.map((candidate) => (
            <option key={candidate}>{candidate}</option>
          ))}
        </select>
      </label>
      <NativeMark kind={kind} fixedDomains={false} cornerRadius={4} barGap={4} theme={theme} />
    </section>
  );
}

/** Browsers limit live WebGL contexts, so only charts near the viewport are mounted. */
function MarkSection({ kind, theme }: { kind: Kind; theme: Theme }) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [cornerRadius, setCornerRadius] = useState(4);
  const [barGap, setBarGap] = useState(4);
  const [gradient, setGradient] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      // Fast scrolling can deliver an exit and a re-entry together; the last one counts.
      const entry = entries.at(-1);
      if (entry) setVisible(entry.isIntersecting);
    }, { rootMargin: "250px" });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <section ref={ref} id={kind} data-mark={kind} className="border-t py-6">
      <h2 className="mb-2 font-medium">{kind}</h2>
      {kind === "bar" && (
        <label>
          Bar radius
          <input aria-label="Bar radius" type="range" min={0} max={12} value={cornerRadius}
            onChange={(event) => setCornerRadius(Number(event.target.value))} />
        </label>
      )}
      {(kind === "grouped" || kind === "horizontal") && (
        <label>
          Bar gap
          <input aria-label="Bar gap" type="range" min={0} max={16} value={barGap}
            onChange={(event) => setBarGap(Number(event.target.value))} />
        </label>
      )}
      {kind === "area" && (
        <label>
          <input type="checkbox" checked={gradient} onChange={(event) => setGradient(event.target.checked)} />
          Gradient fill
        </label>
      )}
      <div className="min-h-[360px] sm:min-h-[420px]">
        {visible && (isBasic(kind)
          ? <BasicMark series={kind} cornerRadius={cornerRadius} gradient={gradient} theme={theme} />
          : <NativeMark kind={kind} fixedDomains cornerRadius={cornerRadius} barGap={barGap} theme={theme} />)}
      </div>
    </section>
  );
}
