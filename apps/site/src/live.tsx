import { Component, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { currentTheme, watchTheme, type Theme } from "./theme.ts";

type ChartComponent = ComponentType<{ theme?: Theme; url?: string; seriesCount?: number }>;

const examples = import.meta.glob<{ default: ChartComponent }>("../.generated/examples/*.tsx");
const blocks = import.meta.glob<Record<string, ChartComponent>>("../../../registry/default/blocks/*.tsx");
const base = document.body.dataset.base ?? "/";
const blockProps: Record<string, { url?: string; seriesCount?: number }> = {
  remote: { url: `${base}examples/signal.columns` },
  signals: { seriesCount: 623 },
};

/** Browsers drop WebGL contexts when a page holds too many, so far-away charts are removed. */
const mostMounted = 8;

async function load(element: HTMLElement): Promise<ChartComponent> {
  const { example, block, component } = element.dataset;
  if (example) return (await examples[`../.generated/examples/${example}`]()).default;
  return (await blocks[`../../../registry/default/blocks/kvick-chart-${block}.tsx`]())[component!];
}

class ErrorMessage extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error
      ? <p role="alert">This chart could not start: {this.state.error.message}</p>
      : this.props.children;
  }
}

function LiveChart({ chart: Chart, element }: { chart: ChartComponent; element: HTMLElement }) {
  const theme = useSyncExternalStore(watchTheme, currentTheme);
  return <ErrorMessage><Chart theme={theme} {...blockProps[element.dataset.block ?? ""]} /></ErrorMessage>;
}

export function startLiveCharts(): void {
  const mounted = new Map<HTMLElement, Root>();
  const near = new Set<HTMLElement>();

  function removeFarthest() {
    for (const [element, root] of mounted) {
      if (mounted.size <= mostMounted) return;
      if (near.has(element)) continue;
      element.style.minHeight = `${element.offsetHeight}px`;
      root.unmount();
      mounted.delete(element);
    }
  }
  async function mount(element: HTMLElement) {
    const chart = await load(element);
    if (mounted.has(element) || !near.has(element)) return;
    const root = createRoot(element);
    mounted.set(element, root);
    root.render(<LiveChart chart={chart} element={element} />);
    removeFarthest();
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      if (!entry.isIntersecting) {
        near.delete(element);
        continue;
      }
      near.add(element);
      if (!mounted.has(element)) void mount(element);
    }
  }, { rootMargin: "300px" });
  for (const element of document.querySelectorAll<HTMLElement>(".live")) observer.observe(element);
}
