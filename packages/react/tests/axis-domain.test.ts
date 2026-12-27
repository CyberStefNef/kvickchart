import { beforeEach, expect, test, vi } from "vite-plus/test";

type Domain = readonly [number, number];

/** Just enough of React to run one hook without a page. */
const react = vi.hoisted(() => {
  let slots: any[] = [], index = 0, effects: (() => void)[] = [];
  return {
    reset: () => { slots = []; },
    render(hook: () => void) {
      index = 0;
      effects = [];
      hook();
      effects.forEach((run) => run());
    },
    useRef: (current: unknown) => (slots[index++] ??= { current }),
    useState(initial: unknown) {
      const slot = (slots[index++] ??= { value: initial });
      return [slot.value, (next: (value: unknown) => unknown) => { slot.value = next(slot.value); }];
    },
    useLayoutEffect(run: () => (() => void) | void, inputs: unknown[]) {
      const slot = (slots[index++] ??= {});
      if (slot.inputs?.every((input: unknown, at: number) => Object.is(input, inputs[at]))) return;
      slot.inputs = inputs;
      effects.push(() => { slot.stop?.(); slot.stop = run(); });
    },
  };
});
vi.mock("react", () => react);

const { useChartAxisDomain } = await import("../src/axis-domain.ts");

function fakeChart(initial: Domain) {
  const listeners = new Set<(domains: any) => void>();
  let domains: any = { x: { source: "data", domain: initial } };
  const set = (axis: unknown) => { domains = { x: axis }; listeners.forEach((listener) => listener(domains)); };
  return {
    get domain(): Domain { return domains.x.domain; },
    resolvedStore: { get state() { return { axisDomains: domains }; } },
    resolvedAtoms: {
      axisDomains: {
        get: () => domains,
        subscribe: (listener: (domains: any) => void) => {
          listeners.add(listener);
          return { unsubscribe: () => listeners.delete(listener) };
        },
      },
    },
    setAxisDomain: async (_: string, domain: Domain) => set({ source: "fixed", domain }),
    followAxisData: async () => set({ source: "data", domain: initial }),
  };
}

let frames = new Map<number, () => void>();
const nextFrame = () => { const due = [...frames.values()]; frames.clear(); due.forEach((run) => run()); };
beforeEach(() => {
  react.reset();
  frames = new Map();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (frames.set(++id, run), id));
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
});

function linked(chart: ReturnType<typeof fakeChart>) {
  const reports: (Domain | undefined)[] = [];
  const render = (domain: Domain | undefined, current = chart) => react.render(() => useChartAxisDomain({
    chart: current as never, axisId: "x" as never, domain, onDomainChange: (next) => { reports.push(next); },
  }));
  return { render, reports };
}

test("a chart that takes the place of another goes to the range that was reported before", () => {
  const first = fakeChart([0, 100]), second = fakeChart([0, 100]);
  const { render, reports } = linked(first);
  render(undefined);
  void first.setAxisDomain("x", [10, 20]);
  nextFrame();
  expect(reports).toEqual([[10, 20]]);
  render([10, 20]);
  render([10, 20], second);
  expect(second.domain).toEqual([10, 20]);
});

test("a range from the application replaces a move that is not reported yet", () => {
  const chart = fakeChart([0, 100]);
  const { render, reports } = linked(chart);
  render([0, 50]);
  void chart.setAxisDomain("x", [10, 20]);
  render([60, 70]);
  nextFrame();
  expect(chart.domain).toEqual([60, 70]);
  expect(reports).toEqual([]);
});

test("a reader who goes back before the parent has answered reports that too", () => {
  const chart = fakeChart([0, 100]);
  const { render, reports } = linked(chart);
  render([0, 50]);
  void chart.setAxisDomain("x", [10, 60]);
  nextFrame();
  void chart.setAxisDomain("x", [0, 50]);
  nextFrame();
  expect(reports).toEqual([[10, 60], [0, 50]]);
  render([0, 50]);
  expect(chart.domain).toEqual([0, 50]);
});

test("a chart follows its data again when a parent takes back its range", () => {
  const chart = fakeChart([0, 100]);
  const { render, reports } = linked(chart);
  render([10, 20]);
  expect(chart.domain).toEqual([10, 20]);
  render(undefined);
  expect(chart.domain).toEqual([0, 100]);
  nextFrame();
  expect(reports).toEqual([]);
});
