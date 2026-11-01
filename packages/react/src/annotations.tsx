import { useMemo, useRef, type CSSProperties } from "react";
import { axisValueFraction, type AxisId, type PaneId, type RendererInput } from "@kvickchart/core";
import { useChartPointerPosition, useChartRendererInput } from "./chart.tsx";

/** Data-coordinate marks. Omitted y endpoints create a full-height interval. */
export type ChartAnnotation = {
  readonly id: string;
  readonly type: "rectangle" | "line";
  readonly x1: number;
  readonly x2: number;
  readonly y1?: number;
  readonly y2?: number;
  readonly label?: string;
  readonly color?: string;
  readonly fill?: string;
  readonly fillOpacity?: number;
};

/** Projected annotation endpoints in pane-local CSS pixels. */
export type AnnotationGeometry = {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
};

/** Resolve against the same pane, scales and domains as the native series. */
export function annotationCoordinates(
  input: RendererInput | undefined,
  paneId: string,
  xAxisId: string,
  yAxisId: string,
) {
  const pane = input?.definition.panes.find((p) => p.id === paneId);
  const rect = input?.plotRects.find((p) => p.paneId === paneId);
  const xAxis = input?.definition.axes.find((a) => a.id === xAxisId);
  const yAxis = input?.definition.axes.find((a) => a.id === yAxisId);
  const xd = input?.axisDomains[xAxisId]?.domain;
  const yd = input?.axisDomains[yAxisId]?.domain;
  if (
    !pane?.xAxes.includes(xAxisId) ||
    !pane.yAxes.includes(yAxisId) ||
    !rect ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    !xAxis ||
    !yAxis ||
    !xd ||
    !yd
  )
    return undefined;
  return {
    rect,
    project(mark: ChartAnnotation): AnnotationGeometry | undefined {
      if ((mark.y1 === undefined) !== (mark.y2 === undefined)) return undefined;
      const result = {
        x1: axisValueFraction(xAxis.scale, xd, mark.x1) * rect.width,
        x2: axisValueFraction(xAxis.scale, xd, mark.x2) * rect.width,
        y1:
          mark.y1 === undefined
            ? 0
            : (1 - axisValueFraction(yAxis.scale, yd, mark.y1)) * rect.height,
        y2:
          mark.y2 === undefined
            ? rect.height
            : (1 - axisValueFraction(yAxis.scale, yd, mark.y2)) * rect.height,
      };
      return Object.values(result).every(Number.isFinite) ? result : undefined;
    },
  };
}

/** Hit testing uses native canvas coordinates and never captures pointer input. */
export function annotationContainsPoint(
  type: ChartAnnotation["type"],
  geometry: AnnotationGeometry,
  point: { readonly x: number; readonly y: number },
): boolean {
  if (type === "rectangle") {
    return (
      point.x >= Math.min(geometry.x1, geometry.x2) &&
      point.x < Math.max(geometry.x1, geometry.x2) &&
      point.y >= Math.min(geometry.y1, geometry.y2) &&
      point.y <= Math.max(geometry.y1, geometry.y2)
    );
  }
  const dx = geometry.x2 - geometry.x1;
  const dy = geometry.y2 - geometry.y1;
  const squaredLength = dx * dx + dy * dy;
  const fraction =
    squaredLength === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - geometry.x1) * dx + (point.y - geometry.y1) * dy) / squaredLength,
          ),
        );
  return (
    Math.hypot(point.x - geometry.x1 - fraction * dx, point.y - geometry.y1 - fraction * dy) <= 3
  );
}

/** Pane axes, marks and selection handlers for a declarative annotation overlay. */
export type ChartAnnotationOverlayProps = {
  readonly paneId: PaneId;
  readonly xAxisId: AxisId;
  readonly yAxisId: AxisId;
  readonly annotations: readonly ChartAnnotation[];
  readonly selectedId?: string;
  readonly onSelect?: (id: string) => void;
  readonly className?: string;
  readonly style?: CSSProperties;
};

/** Declarative shapes. Chart hover, pan and zoom remain active underneath. */
export function ChartAnnotationOverlay({
  paneId,
  xAxisId,
  yAxisId,
  annotations,
  selectedId,
  onSelect,
  className,
  style,
}: ChartAnnotationOverlayProps) {
  const overlayRef = useRef<SVGSVGElement>(null);
  const marksById = useMemo(
    () => new Map(annotations.map((mark) => [mark.id, mark])),
    [annotations],
  );
  const input = useChartRendererInput();
  const coordinates = annotationCoordinates(input, paneId, xAxisId, yAxisId);
  // Presentation changes stay outside React and do not recreate chart inputs.
  // All overlapping source marks respond; none is chosen as authoritative.
  useChartPointerPosition((pointer) => {
    if (!coordinates || !overlayRef.current) return;
    const { rect } = coordinates;
    const point = pointer && { x: pointer.x - rect.x, y: pointer.y - rect.y };
    const inPlot =
      point && point.x >= 0 && point.x <= rect.width && point.y >= 0 && point.y <= rect.height;
    for (const group of Array.from(overlayRef.current.children)) {
      const mark = marksById.get(group.getAttribute("data-annotation-id") ?? "");
      const shape = group.firstElementChild;
      if (!mark || !(shape instanceof SVGElement)) continue;
      const geometry = coordinates.project(mark);
      const hovered = Boolean(
        inPlot && geometry && annotationContainsPoint(mark.type, geometry, point!),
      );
      const selected = mark.id === selectedId;
      group.setAttribute("data-annotation-hovered", String(hovered));
      shape.style.strokeOpacity = hovered || selected ? "1" : "0.5";
      shape.style.strokeWidth = String(
        mark.type === "line" ? (hovered || selected ? 3 : 2) : selected ? 2 : hovered ? 1.75 : 1,
      );
      if (mark.type === "rectangle") {
        shape.style.fillOpacity = String(
          selected
            ? Math.max(mark.fillOpacity ?? 0.07, 0.22)
            : hovered
              ? Math.max(mark.fillOpacity ?? 0.07, 0.14)
              : (mark.fillOpacity ?? 0.07),
        );
      }
    }
  });
  if (!coordinates) return null;
  return (
    <svg
      ref={overlayRef}
      className={className}
      data-chart-annotations
      aria-label="Chart annotations"
      style={{
        position: "absolute",
        left: coordinates.rect.x,
        top: coordinates.rect.y,
        width: coordinates.rect.width,
        height: coordinates.rect.height,
        overflow: "hidden",
        zIndex: 2,
        ...style,
        pointerEvents: "none",
      }}
      viewBox={`0 0 ${coordinates.rect.width} ${coordinates.rect.height}`}
    >
      {annotations.map((mark) => {
        const p = coordinates.project(mark);
        if (!p) return null;
        const selected = mark.id === selectedId;
        return (
          <g
            key={mark.id}
            data-annotation-id={mark.id}
            role={onSelect ? "button" : undefined}
            tabIndex={onSelect ? 0 : undefined}
            aria-label={mark.label ?? mark.id}
            aria-pressed={onSelect ? selected : undefined}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                onSelect?.(mark.id);
              }
            }}
          >
            {mark.type === "rectangle" ? (
              <rect
                x={Math.min(p.x1, p.x2)}
                y={Math.min(p.y1, p.y2)}
                width={Math.abs(p.x2 - p.x1)}
                height={Math.abs(p.y2 - p.y1)}
                fill={mark.fill ?? mark.color ?? "currentColor"}
                fillOpacity={
                  selected ? Math.max(mark.fillOpacity ?? 0.07, 0.22) : (mark.fillOpacity ?? 0.07)
                }
                style={{
                  transition:
                    "fill-opacity 140ms ease, stroke-opacity 140ms ease, stroke-width 140ms ease",
                }}
                stroke={mark.color ?? "currentColor"}
                strokeOpacity={selected ? 1 : 0.5}
                strokeWidth={selected ? 2 : 1}
              />
            ) : (
              <line
                x1={p.x1}
                x2={p.x2}
                y1={p.y1}
                y2={p.y2}
                stroke={mark.color ?? "currentColor"}
                strokeWidth={selected ? 3 : 2}
                style={{ transition: "stroke-opacity 140ms ease, stroke-width 140ms ease" }}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
