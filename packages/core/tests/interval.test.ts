import { expect, test } from "vite-plus/test";
import { createKvickChartCore, defineChart, normalizeChartData, validateChartDefinition, validateChartData } from "../src/index.ts";
const definition = defineChart<{start: number; end: number; lane: string; color: number}>()({
  axes: [{id:"time",dimension:"x",type:"time"},{id:"lane",dimension:"y",type:"category",categories:["A","B"]}],
  panes:[{id:"main",xAxes:["time"],yAxes:["lane"]}],
  series:[{id:"events",type:"interval",x:"start",x2:"end",y:"lane",colorField:"color",colors:[[1,0,0,1],[0,1,0,1]],xAxis:"time",yAxis:"lane",pane:"main"}],
});
test("intervals preserve independent boundaries, duplicate lanes, palette indices and missing endpoints", () => {
  const data = [{start:1,end:10,lane:"A",color:0},{start:3,end:4,lane:"A",color:1},{start:5,end:NaN,lane:"B",color:0}];
  expect(validateChartDefinition(definition)).toEqual([]);
  expect(validateChartData({definition,data})).toEqual([]);
  const { fields } = normalizeChartData({definition,data});
  expect(fields.get("start")).toMatchObject({ values: Float64Array.of(1, 3, 5) });
  expect(fields.get("end")).toMatchObject({ values: Float64Array.of(10, 4, NaN) });
  expect(fields.get("lane")).toMatchObject({ values: Float64Array.of(0, 0, 1) });
  expect(fields.get("color")).toMatchObject({ values: Float64Array.of(0, 1, 0) });
});
test("interval bindings reject missing fields, incompatible axes, invalid height and missing palette", () => {
  const series=definition.series[0]!;
  for(const extra of [{x2:""},{cellHeight:0},{colorField:"color",colors:[]}]) {
    expect(validateChartDefinition<Record<string,unknown>>({...definition,series:[{...series,...extra}]})).not.toEqual([]);
  }
  expect(validateChartDefinition({...definition,axes:[{id:"time",dimension:"x",type:"category",categories:["x"]},definition.axes[1]!]})).not.toEqual([]);
  expect(validateChartData({definition,data:{start:[1,2],end:[3],lane:["A","A"],color:[0,0]}})).not.toEqual([]);
});
test.each(["linear", "log"] as const)("intervals span their ends on x and only their lanes on y (%s)", (scale) => {
  const numbered = defineChart<{ start: number; end: number; lane: number; color: number }>()({
    ...definition,
    axes: [definition.axes[0]!, { id: "lane", dimension: "y", scale: { type: scale } }],
  });
  const data = { start: [1000, 2000], end: [5000, 9000], lane: [scale === "log" ? 0 : 1, 4], color: [0, 1] };
  const domains = createKvickChartCore({ definition: numbered, data }).resolvedStore.state.axisDomains;
  expect(domains.time?.domain).toEqual([1000, 9000]);
  expect(domains.lane?.domain).toEqual(scale === "log" ? [2, 8] : [1, 4]);
});
