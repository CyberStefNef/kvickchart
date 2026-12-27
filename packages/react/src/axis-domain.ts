import { useLayoutEffect, useRef, useState } from "react";
import type { AxisId } from "@kvickchart/core";
import type { KvickChartReactInstance } from "./runtime.ts";

type Domain = readonly [number, number];

/** The part of a chart that the hook uses, so that it takes charts of every definition. */
type ChartWithAxes = Pick<KvickChartReactInstance<any, any>, "resolvedStore" | "resolvedAtoms"> & {
  // Declared as methods, because a chart only accepts the IDs of its own axes.
  setAxisDomain(axisId: string, domain: Domain): Promise<unknown>;
  followAxisData(axisId: string): Promise<unknown>;
};

const same = (left: Domain | undefined, right: Domain | undefined) =>
  left?.[0] === right?.[0] && left?.[1] === right?.[1];

/**
 * Keeps an axis at `domain` and reports where the reader moves it, at most once per frame.
 *
 * Give several charts the same state to link them. While `domain` is `undefined`, the axis fits its
 * data. A reset reports `undefined`; an axis that grows with its data reports nothing. With `locked`,
 * the axis returns to `domain` after every move.
 *
 * `KvickChart` does this for its first x axis with `xRange` and `onXRangeChange`.
 */
export function useChartAxisDomain({ chart, axisId, domain, onDomainChange, locked = false }: {
  readonly chart: ChartWithAxes;
  readonly axisId: AxisId;
  readonly domain?: Domain;
  readonly onDomainChange?: (domain: Domain | undefined) => void;
  readonly locked?: boolean;
}) {
  const controlled = useRef(domain);
  const domainChange = useRef(onDomainChange);
  domainChange.current = onDomainChange;
  const reportsDomain = !!onDomainChange;
  const reported = useRef<{ readonly domain: Domain | undefined }>(undefined);
  const [resets, setResets] = useState(0);
  const restored = useRef(false);
  const reporter = useRef(chart);
  useLayoutEffect(() => {
    const before = controlled.current;
    controlled.current = domain;
    // Another chart has not made the last gesture, and still has to go to the range.
    if (reporter.current !== chart) reported.current = undefined;
    reporter.current = chart;
    // A parent can acknowledge an earlier frame after the pointer has advanced.
    // That acknowledgement must not roll the originating chart backwards.
    if (reported.current && same(domain, reported.current.domain) && !restored.current) return;
    restored.current = false;
    // A different controlled range ends the acknowledgement of our last
    // gesture. Revisiting that old range must apply it like any other selection.
    reported.current = undefined;
    if (!domain) {
      if (before) void chart.followAxisData(axisId);
    } else if (!same(chart.resolvedStore.state.axisDomains[axisId]?.domain, domain)) {
      void chart.setAxisDomain(axisId, domain);
    }
  }, [chart, axisId, domain]);
  // React commits this together with the parent's answer to a reset, however long that takes. A
  // parent that answers with the range it already had would not render on its own.
  useLayoutEffect(() => {
    const kept = controlled.current;
    if (!resets || !kept || !reported.current || reported.current.domain) return;
    // The parent may still answer later, such as after a transition.
    restored.current = true;
    void chart.setAxisDomain(axisId, kept);
  }, [chart, axisId, resets]);
  useLayoutEffect(() => {
    if (!reportsDomain && !locked) return;
    let frame = 0;
    let pending: Domain | undefined;
    const axisDomains = chart.resolvedAtoms.axisDomains;
    const read = (domains: ReturnType<typeof axisDomains.get>): Domain | undefined => {
      const axis = domains[axisId];
      return axis?.source === "fixed" ? axis.domain : undefined;
    };
    let previous = read(axisDomains.get());
    // Viewport synchronization only needs domain changes, not hover, status or
    // render-input updates from the aggregated chart store.
    const subscription = axisDomains.subscribe((domains) => {
      const next = read(domains);
      if (same(next, previous)) return;
      previous = next;
      // A peer's controlled update is an acknowledgement, not another gesture. It also replaces a move
      // that waits for its frame. A reader who returns to where the parent still is reports that.
      const last = reported.current;
      if (same(next, controlled.current) && (!last || restored.current || same(next, last.domain))) {
        cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      if (locked && controlled.current) {
        void chart.setAxisDomain(axisId, controlled.current);
        return;
      }
      pending = next && [next[0], next[1]];
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        reported.current = { domain: pending };
        restored.current = false;
        domainChange.current?.(pending);
        if (!pending) setResets((count) => count + 1);
      });
    });
    return () => {
      subscription.unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [chart, axisId, reportsDomain, locked]);
}
