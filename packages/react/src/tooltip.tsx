import * as React from "react";
import {
  useChartInspection,
  useChartRendererInput,
  useChartPointerPosition,
} from "./chart.tsx";

/** Tooltip content, chart-relative anchoring, measured placement and motion options. */
export type ChartTooltipProps = Omit<
  React.ComponentProps<"div">,
  "children" | "content"
> & {
  position?: "pointer" | "item" | "fixed";
  offset?: number;
  smooth?: boolean;
  animationDuration?: number;
  content: React.ReactNode;
  open?: boolean;
  anchor?: { readonly x: number; readonly y: number };
};

function useTooltipPosition(
  ref: React.RefObject<HTMLDivElement | null>,
  anchorX: number,
  anchorY: number,
  revision: number,
  fixed: boolean,
  offset: number,
  pinned: boolean,
  plot?: { x: number; y: number; width: number },
) {
  const [size, setSize] = React.useState({
    width: 0,
    height: 0,
    parentWidth: 0,
    parentHeight: 0,
  });
  React.useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.offsetParent as HTMLElement | null;
    if (!element || !parent) return;
    const measure = () => {
      const next = {
        width: element.offsetWidth,
        height: element.offsetHeight,
        parentWidth: parent.clientWidth,
        parentHeight: parent.clientHeight,
      };
      setSize((old) =>
        Object.keys(next).every(
          (key) =>
            old[key as keyof typeof old] === next[key as keyof typeof next],
        )
          ? old
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [ref, revision]);
  const place = (anchorX: number, anchorY: number) => {
    if (pinned && size.parentWidth > 0 && size.parentWidth <= 480) {
      const right =
        plot && size.width + 16 <= plot.width
          ? plot.x + plot.width
          : size.parentWidth;
      return {
        left: Math.max(8, right - size.width - 8),
        top: Math.max(
          8,
          Math.min((plot?.y ?? 0) + 8, size.parentHeight - size.height - 8),
        ),
        placement: "fixed",
      };
    }
    const gap = Math.max(0, offset);
    const leftSide = anchorX + gap + size.width > size.parentWidth - 8;
    const above = anchorY + gap + size.height > size.parentHeight - 8;
    return {
      left: Math.max(
        8,
        Math.min(
          fixed
            ? anchorX - size.width - gap
            : leftSide
              ? anchorX - size.width - gap
              : anchorX + gap,
          size.parentWidth - size.width - 8,
        ),
      ),
      top: Math.max(
        8,
        Math.min(
          fixed
            ? anchorY + gap
            : above
              ? anchorY - size.height - gap
              : anchorY + gap,
          size.parentHeight - size.height - 8,
        ),
      ),
      placement: fixed
        ? "fixed"
        : `${above ? "top" : "bottom"}-${leftSide ? "end" : "start"}`,
    };
  };
  return { ...place(anchorX, anchorY), place };
}

export function ChartTooltip({
  className,
  style,
  position = "pointer",
  offset = 12,
  smooth = true,
  animationDuration = 120,
  content,
  open,
  anchor,
  ...props
}: ChartTooltipProps) {
  const [reducedMotion, setReducedMotion] = React.useState(
    () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );
  React.useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const inspection = useChartInspection();
  const plotRects = useChartRendererInput((input) => input?.plotRects);
  const ref = React.useRef<HTMLDivElement>(null);
  const hover = inspection.result;
  const visible = open ?? hover.active;
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!visible || !element) return;
    element.style.transitionDuration = "0ms";
    if (!smooth || inspection.pinned || reducedMotion) return;
    // Paint the measured position before enabling movement transitions.
    // Otherwise first-use measurement can animate from the fallback at (8, 8).
    let nextFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      nextFrame = requestAnimationFrame(() => {
        element.style.transitionDuration = `${Math.max(0, animationDuration)}ms`;
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(nextFrame);
    };
  }, [visible, smooth, inspection.pinned, animationDuration, reducedMotion]);
  const plot = hover.active
    ? plotRects?.find((rect) => rect.paneId === hover.paneId)
    : undefined;
  const anchorX = hover.active
    ? position === "fixed" && plot
      ? plot.x + plot.width
      : position === "pointer"
        ? (hover.pointerX ?? hover.canvasX)
        : hover.canvasX
    : (anchor?.x ?? 0);
  const anchorY = hover.active
    ? position === "fixed" && plot
      ? plot.y
      : position === "pointer"
        ? (hover.pointerY ?? hover.canvasY)
        : hover.canvasY
    : (anchor?.y ?? 0);
  const placement = useTooltipPosition(
    ref,
    anchorX,
    anchorY,
    visible ? (hover.active ? hover.items.length : 0) + 1 : 0,
    position === "fixed",
    offset,
    inspection.pinned,
    plot,
  );
  useChartPointerPosition(
    (point) => {
      if (!ref.current) return;
      const next = point ? placement.place(point.x, point.y) : placement;
      ref.current.style.transform = `translate(${next.left}px, ${next.top}px)`;
      ref.current.dataset.placement = next.placement;
    },
    smooth && position === "pointer" && visible && !inspection.pinned,
  );
  if (!visible) return null;
  return (
    <div
      {...props}
      ref={ref}
      role={inspection.pinned ? "group" : "tooltip"}
      aria-label={inspection.pinned ? "Pinned chart reading" : undefined}
      aria-live={inspection.pinned ? "polite" : undefined}
      data-slot="kvick-chart-tooltip"
      data-pinned={inspection.pinned ? "true" : "false"}
      data-placement={placement.placement}
      className={className}
      style={{
        position: "absolute",
        pointerEvents: inspection.pinned ? "auto" : "none",
        transitionProperty: smooth && !inspection.pinned && !reducedMotion ? "transform" : "none",
        left: 0,
        top: 0,
        transform: `translate(${placement.left}px, ${placement.top}px)`,
        transitionDuration: "0ms",
        transitionTimingFunction: "ease-out",
        ...style,
      }}
    >
      {content}
    </div>
  );
}
