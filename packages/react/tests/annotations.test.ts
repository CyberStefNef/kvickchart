import { expect, test } from "vite-plus/test";
import { normalizeChartDefinition, normalizeChartData, type RendererInput } from "@kvickchart/core";
import { annotationContainsPoint, annotationCoordinates } from "../src/annotations.tsx";

function input(reverse = false): RendererInput {
  const { definition } = normalizeChartDefinition({
    axes: [
      {
        id: "x",
        dimension: "x",
        type: "time",
        scale: { type: "time", reverse },
      },
      {
        id: "y",
        dimension: "y",
        type: "number",
        scale: { type: "log", base: 10 },
      },
    ],
    panes: [{ id: "plant", xAxes: ["x"], yAxes: ["y"] }],
    series: [
      {
        id: "power",
        type: "line",
        pane: "plant",
        x: "x",
        y: "y",
        xAxis: "x",
        yAxis: "y",
      },
    ],
  });
  return {
    definition,
    data: normalizeChartData<Record<string, number>>({
      definition,
      data: { x: [1000, 2000], y: [1, 100] },
    }),
    axisDomains: {
      x: { source: "fixed", domain: [1000, 2000], contributors: [] },
      y: { source: "fixed", domain: [1, 100], contributors: [] },
    },
    plotRects: [{ paneId: "plant", x: 74, y: 32, width: 800, height: 200 }],
    seriesVisibility: {},
    seriesStyleOverrides: {},
  };
}

test("annotations follow pane geometry, log scales and reversed time axes", () => {
  const coordinates = annotationCoordinates(input(), "plant", "x", "y")!;
  const rectangle = {
    id: "r",
    type: "rectangle" as const,
    x1: 1250,
    x2: 1750,
    y1: 1,
    y2: 10,
  };
  expect(coordinates.project(rectangle)).toEqual({
    x1: 200,
    x2: 600,
    y1: 200,
    y2: 100,
  });
  expect(annotationCoordinates(input(true), "plant", "x", "y")!.project(rectangle)).toEqual({
    x1: 600,
    x2: 200,
    y1: 200,
    y2: 100,
  });
  expect(annotationCoordinates(input(), "other", "x", "y")).toBeUndefined();
});

test("full-height source intervals keep original coordinates while zoomed and skip invalid values", () => {
  const original = {
    id: "instruction",
    type: "rectangle" as const,
    x1: 500,
    x2: 2500,
  };
  const coordinates = annotationCoordinates(input(), "plant", "x", "y")!;
  expect(coordinates.project(original)).toEqual({
    x1: -400,
    x2: 1200,
    y1: 0,
    y2: 200,
  });
  expect(original).toEqual({
    id: "instruction",
    type: "rectangle",
    x1: 500,
    x2: 2500,
  });
  expect(coordinates.project({ ...original, x1: Number.NaN })).toBeUndefined();
  expect(coordinates.project({ ...original, y1: -1, y2: 1 })).toBeUndefined();
  expect(coordinates.project({ ...original, y1: 1 })).toBeUndefined();
  expect(coordinates.project({ ...original, type: "line", x1: 1500, x2: 1500 })).toEqual({
    x1: 400,
    x2: 400,
    y1: 0,
    y2: 200,
  });
});

test("hover includes overlapping rectangles and follows exact interval edges and line geometry", () => {
  const rectangle = { x1: 600, x2: 200, y1: 200, y2: 100 };
  expect(annotationContainsPoint("rectangle", rectangle, { x: 200, y: 150 })).toBe(true);
  expect(annotationContainsPoint("rectangle", rectangle, { x: 600, y: 150 })).toBe(false);
  expect(annotationContainsPoint("rectangle", rectangle, { x: 400, y: 99 })).toBe(false);
  expect(annotationContainsPoint("rectangle", { ...rectangle, x1: 500 }, { x: 400, y: 150 })).toBe(
    true,
  );
  const line = { x1: 0, x2: 100, y1: 0, y2: 100 };
  expect(annotationContainsPoint("line", line, { x: 51, y: 50 })).toBe(true);
  expect(annotationContainsPoint("line", line, { x: 60, y: 50 })).toBe(false);
  expect(annotationContainsPoint("line", line, { x: 120, y: 120 })).toBe(false);
});
