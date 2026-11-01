import { useLayoutEffect, useRef } from "react";
import type { AxisId } from "@kvickchart/core";
import type { KvickChartReactInstance } from "./runtime.ts";

/** Control an axis and report gesture changes once per frame without feeding acknowledgements back into the chart. */
export function useChartAxisDomain({ chart, axisId, domain, onDomainChange, locked = false }: {
  chart: KvickChartReactInstance<any, any>;
  axisId: AxisId;
  domain?: readonly [number, number];
  onDomainChange?: (domain: readonly [number, number]) => void;
  locked?: boolean;
}) {
  const controlledDomain = useRef(domain);
  controlledDomain.current = domain;
  const domainChange = useRef(onDomainChange);
  domainChange.current = onDomainChange;
  const reportsDomain = !!onDomainChange;
  const reportedDomain = useRef<readonly [number, number] | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    if (!domain) return;
    const current = chart.resolvedStore.state.axisDomains[axisId]?.domain;
    // A parent can acknowledge an earlier frame after the pointer has advanced.
    // That acknowledgement must not roll the originating chart backwards.
    if (
      domain[0] === reportedDomain.current?.[0] &&
      domain[1] === reportedDomain.current?.[1]
    )
      return;
    // A different controlled range ends the acknowledgement of our last
    // gesture. Revisiting that old range must apply it like any other selection.
    reportedDomain.current = undefined;
    if (current?.[0] !== domain[0] || current?.[1] !== domain[1])
      void chart.setAxisDomain(axisId, domain);
  }, [chart, axisId, domain]);
  useLayoutEffect(() => {
    if (!reportsDomain && !locked) return;
    let frame = 0;
    let pending: readonly [number, number] | undefined;
    const axisDomains = chart.resolvedAtoms.axisDomains;
    if (!axisDomains) return;
    let previous = axisDomains.get()[axisId]?.domain;
    // Viewport synchronization only needs domain changes, not hover, status or
    // render-input updates from the aggregated chart store.
    const subscription = axisDomains.subscribe((domains) => {
      const domain = domains[axisId]?.domain;
      if (
        !domain ||
        (domain[0] === previous?.[0] && domain[1] === previous?.[1])
      )
        return;
      previous = domain;
      // A peer's controlled update is an acknowledgement, not another gesture.
      if (
        domain[0] === controlledDomain.current?.[0] &&
        domain[1] === controlledDomain.current?.[1]
      )
        return;
      if (locked && controlledDomain.current) {
        void chart.setAxisDomain(axisId, controlledDomain.current);
        return;
      }
      pending = [domain[0], domain[1]];
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (pending) {
            reportedDomain.current = pending;
            domainChange.current?.(pending);
          }
        });
    });
    return () => {
      subscription.unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [chart, axisId, reportsDomain, locked]);

}
