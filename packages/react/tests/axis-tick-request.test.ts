import { expect, test } from "vite-plus/test";
import { normalizeChartDefinition } from "@kvickchart/core";
import { axisTickRequestKey } from "../src/internal/axis-tick-request.ts";

test("stream snapshots with unchanged axes reuse the native tick request", () => {
  const { definition } = normalizeChartDefinition({
    axes: [
      { id: "time", type: "time", dimension: "x" },
      { id: "value", type: "number", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
    series: [],
  });
  const axis = definition.axes[0]!;
  const plotRect = { paneId: "main", x: 0, y: 0, width: 500, height: 300 };
  const snapshot = { axis, domain: [0, 100] as const, plotRect };
  const key = axisTickRequestKey(snapshot);
  // React/core can publish fresh objects after every append or resolved-domain update.
  expect(
    axisTickRequestKey({ axis: { ...axis }, domain: [0, 100], plotRect: { ...plotRect } }),
  ).toBe(key);
  expect(axisTickRequestKey({ ...snapshot, domain: [0, 200] })).not.toBe(key);
  expect(axisTickRequestKey({ ...snapshot, plotRect: { ...plotRect, width: 800 } })).not.toBe(key);
  expect(axisTickRequestKey({ ...snapshot, axis: { ...axis, tickCount: 10 } })).not.toBe(key);
  expect(
    axisTickRequestKey({
      ...snapshot,
      axis: { ...axis, scale: { ...axis.scale, reverse: !axis.scale.reverse } },
    }),
  ).not.toBe(key);
});


test("polar frame rotation and units invalidate ticks without changing data domains", () => {
 const {definition}=normalizeChartDefinition({axes:[{id:"angle",dimension:"x"}],panes:[],series:[]});
 const axis=definition.axes[0]!;const plotRect={paneId:"main",x:0,y:0,width:400,height:400};
 const snapshot={axis,domain:[0,360] as const,plotRect};
 expect(axisTickRequestKey({...snapshot,polarFrame:["degrees",0]})).not.toBe(axisTickRequestKey({...snapshot,polarFrame:["degrees",Math.PI/2]}));
});
