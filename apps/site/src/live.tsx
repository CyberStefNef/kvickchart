import { Component, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

type ChartComponent = ComponentType<{ url?: string; seriesCount?: number }>;

const examples = import.meta.glob<{ default: ChartComponent }>("../.generated/examples/*.tsx");
const blocks = import.meta.glob<Record<string, ChartComponent>>("../../../registry/default/blocks/*.tsx");
const base = document.body.dataset.base ?? "/";
const blockProps: Record<string, { url?: string; seriesCount?: number }> = {
  remote: { url: `${base}examples/signal.columns` },
  signals: { seriesCount: 623 },
};

/** Browsers drop WebGL contexts when a page holds too many, so the ones that were drawn first are removed. */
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
  return <ErrorMessage><Chart {...blockProps[element.dataset.block ?? ""]} /></ErrorMessage>;
}

export function startLiveCharts(): void {
  const mounted = new Map<HTMLElement, Root>();
  const near = new Set<HTMLElement>();

  function removeOldest() {
    for (const [element, root] of mounted) {
      if (mounted.size <= mostMounted) return;
      if (near.has(element)) continue;
      element.style.minHeight = `${element.offsetHeight}px`;
      root.unmount();
      mounted.delete(element);
    }
  }
  async function mount(element: HTMLElement) {
    const chart = await load(element).catch((error: Error) => {
      const message = document.createElement("p");
      message.role = "alert";
      message.textContent = `This chart could not start: ${error.message}`;
      element.replaceChildren(message);
    });
    if (!chart || mounted.has(element) || !near.has(element)) return;
    const root = createRoot(element);
    mounted.set(element, root);
    root.render(<LiveChart chart={chart} element={element} />);
    removeOldest();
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
