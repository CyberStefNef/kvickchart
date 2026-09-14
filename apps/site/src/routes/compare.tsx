import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { ProductPage } from "../components/docs-shell";
const Comparison = lazy(() => import("../examples/chart-comparison").then((module) => ({ default: module.ChartComparison })));
export const Route = createFileRoute("/compare")({
  head: () => ({ meta: [{ title: "Chart style comparison — KvickChart" }] }),
  component: () => <ProductPage><main className="mx-auto max-w-7xl px-4 py-12 sm:px-8"><h1 className="text-3xl font-semibold tracking-tight">Chart style comparison</h1><p className="mt-3 mb-6 max-w-3xl text-muted-foreground">KvickChart beside shadcn/ui and Recharts, using the same observations, palette, fill opacity, and stroke opacity. Grid colors and mark stroke widths are matched; corner rounding and layout retain their example styling. Cartesian charts use matching fixed ranges and plot dimensions. Both renderers composite transparency in sRGB to match CSS colors and opacity. Line and area references use linear interpolation to match KvickChart. Custom marks are labeled where shadcn has no stock example. Use the site theme switch to compare light and dark.</p><ClientOnly fallback={<p>Loading comparisons…</p>}><Suspense fallback={<p>Loading comparisons…</p>}><Comparison /></Suspense></ClientOnly></main></ProductPage>,
});
