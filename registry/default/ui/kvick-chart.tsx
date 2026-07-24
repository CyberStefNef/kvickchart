"use client"

import * as React from "react"
import {
  Chart,
  formatAxisDetailValue,
  useKvickChartInstance,
  useChartData,
  useChartInspection,
  useChartInteraction,
  useChartSeries,
  type Color,
  type NormalizedAxisDefinition,
  type NormalizedDataField,
  type RendererPickItem,
} from "@kvickchart/react"

import { cn } from "@/lib/utils"

const KvickChartContainer = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof Chart.Root>
>(({ className, ...props }, ref) => (
  <Chart.Root
    ref={ref}
    className={cn(
      "relative min-h-64 min-w-0 overflow-hidden rounded-lg border bg-background text-foreground",
      className
    )}
    data-slot="kvick-chart"
    {...props}
  />
))
KvickChartContainer.displayName = "KvickChartContainer"

const KvickChartSurface = React.forwardRef<
  HTMLCanvasElement,
  React.ComponentPropsWithoutRef<typeof Chart.Surface>
>(({ className, ...props }, ref) => (
  <Chart.Surface
    ref={ref}
    className={cn(
      "absolute inset-0 size-full rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      className
    )}
    data-slot="kvick-chart-surface"
    {...props}
  />
))
KvickChartSurface.displayName = "KvickChartSurface"

const KvickChartCursor = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof Chart.Cursor>
>(({ className, ...props }, ref) => (
  <Chart.Cursor
    ref={ref}
    aria-hidden="true"
    className={cn("z-30 text-primary", className)}
    data-slot="kvick-chart-cursor"
    {...props}
  />
))
KvickChartCursor.displayName = "KvickChartCursor"

const KvickChartInteractionOverlay = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof Chart.InteractionOverlay>
>(({ className, ...props }, ref) => (
  <Chart.InteractionOverlay
    ref={ref}
    className={cn(
      "z-20 border-primary bg-primary/10 text-primary",
      className
    )}
    data-slot="kvick-chart-interaction-overlay"
    {...props}
  />
))
KvickChartInteractionOverlay.displayName = "KvickChartInteractionOverlay"

type KvickChartToolbarProps = React.ComponentProps<"div"> & {
  dataVisible?: boolean
  onDataVisibleChange?: (visible: boolean) => void
}

function KvickChartToolbar({
  className,
  dataVisible = false,
  onDataVisibleChange,
  ...props
}: KvickChartToolbarProps) {
  const interaction = useChartInteraction()
  const inspection = useChartInspection()
  const [helpVisible, setHelpVisible] = React.useState(false)

  return (
    <div
      aria-label="Chart interaction tools"
      className={cn(
        "absolute left-2 top-2 z-40 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1 rounded-md border bg-background/95 p-1 text-xs shadow-sm backdrop-blur",
        className
      )}
      data-slot="kvick-chart-toolbar"
      role="toolbar"
      {...props}
    >
      {(["pan", "zoom", "select"] as const).map((tool) => (
        <button
          aria-label={`${tool === "zoom" ? "Box zoom" : tool[0].toUpperCase() + tool.slice(1)} tool`}
          aria-pressed={interaction.tool === tool}
          className={cn(
            "rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
            interaction.tool === tool && "bg-accent font-medium"
          )}
          key={tool}
          onClick={() => interaction.setTool(tool)}
          type="button"
        >
          {tool === "zoom"
            ? "Box zoom"
            : tool[0].toUpperCase() + tool.slice(1)}
        </button>
      ))}
      {interaction.tool !== "pan" ? (
        <label className="flex items-center gap-1 px-1">
          <span className="sr-only">Interaction axes</span>
          <select
            aria-label="Interaction axes"
            className="rounded border bg-background px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) =>
              interaction.setSelectionMode(
                event.currentTarget.value as "x" | "y" | "xy"
              )
            }
            value={interaction.selectionMode}
          >
            <option value="x">X</option>
            <option value="y">Y</option>
            <option value="xy">X + Y</option>
          </select>
        </label>
      ) : null}
      <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
      <button
        aria-label="Pan left"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => interaction.panBy(48, 0)}
        type="button"
      >
        ←
      </button>
      <button
        aria-label="Pan right"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => interaction.panBy(-48, 0)}
        type="button"
      >
        →
      </button>
      <button
        aria-label="Pan up"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => interaction.panBy(0, 48)}
        type="button"
      >
        ↑
      </button>
      <button
        aria-label="Pan down"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => interaction.panBy(0, -48)}
        type="button"
      >
        ↓
      </button>
      <button
        aria-label="Zoom out"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={interaction.zoomOut}
        type="button"
      >
        −
      </button>
      <button
        aria-label="Zoom in"
        className="rounded px-1.5 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={interaction.zoomIn}
        type="button"
      >
        +
      </button>
      <button
        className="rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={interaction.reset}
        type="button"
      >
        Reset
      </button>
      <button
        aria-pressed={interaction.exploring}
        className="rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={
          interaction.exploring
            ? interaction.exitExplore
            : interaction.enterExplore
        }
        type="button"
      >
        {interaction.exploring ? "Exit explore" : "Explore"}
      </button>
      <button
        aria-pressed={inspection.pinned}
        className="rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
        disabled={!inspection.pinned && !inspection.canPin}
        onClick={inspection.togglePinned}
        type="button"
      >
        {inspection.pinned ? "Unpin reading" : "Pin reading"}
      </button>
      {onDataVisibleChange ? (
        <button
          aria-pressed={dataVisible}
          className="rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onDataVisibleChange(!dataVisible)}
          type="button"
        >
          View data
        </button>
      ) : null}
      <button
        aria-expanded={helpVisible}
        className="rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setHelpVisible((visible) => !visible)}
        type="button"
      >
        Keyboard help
      </button>
      {helpVisible ? (
        <div
          className="basis-full rounded border bg-muted/70 p-2 leading-relaxed text-muted-foreground"
          role="note"
        >
          Enter starts chart exploration; arrows inspect samples and series;
          Enter or Space selects; P pins the current reading; +/− zoom; Control
          or Command with arrows pans; 0 resets; Escape exits or cancels. Press S for interval
          selection, position with arrows, then hold Space and use arrows to
          size it. Shift+Enter opens data when the chart provides a data view.
        </div>
      ) : null}
    </div>
  )
}

type KvickChartDataTableProps = Omit<React.ComponentProps<"div">, "children"> & {
  formatValue?: (value: number, fieldId: string, rowIndex: number) => React.ReactNode
  onClose?: () => void
  open?: boolean
  pageSize?: number
}

function KvickChartDataTable({
  className,
  formatValue = defaultDataValueFormatter,
  onClose,
  open = true,
  pageSize = 50,
  ...props
}: KvickChartDataTableProps) {
  const input = useChartData()
  const [page, setPage] = React.useState(0)
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const safePageSize = Math.max(1, Math.floor(pageSize))
  const rowCount = input?.data.rowCount ?? 0
  const pageCount = Math.max(1, Math.ceil(rowCount / safePageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const start = currentPage * safePageSize
  const end = Math.min(rowCount, start + safePageSize)
  const fields = input ? Array.from(input.data.fields.entries()) : []

  React.useEffect(() => {
    setPage(0)
  }, [input?.data.revision, safePageSize])

  React.useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true })
  }, [open])

  if (!open) return null

  return (
    <div
      aria-label="Chart data"
      aria-modal="false"
      className={cn(
        "absolute inset-2 z-50 grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-2 rounded-md border bg-background p-3 shadow-xl",
        className
      )}
      data-slot="kvick-chart-data-table"
      onKeyDown={(event) => {
        if (event.key === "Escape" && onClose) {
          event.preventDefault()
          onClose()
        }
      }}
      role="dialog"
      {...props}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-medium">Chart data</div>
          <div className="text-xs text-muted-foreground">
            Rows {rowCount === 0 ? 0 : start + 1}–{end} of {rowCount}
          </div>
        </div>
        {onClose ? (
          <button
            className="rounded border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
            ref={closeRef}
            type="button"
          >
            Close
          </button>
        ) : null}
      </div>
      <div className="min-h-0 overflow-auto rounded border">
        <table className="w-full border-collapse text-left text-xs">
          <caption className="sr-only">
            Chart data, rows {rowCount === 0 ? 0 : start + 1} through {end} of{" "}
            {rowCount}
          </caption>
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="border-b px-2 py-1.5 font-medium" scope="col">
                Row
              </th>
              {fields.map(([fieldId]) => (
                <th
                  className="border-b px-2 py-1.5 font-medium"
                  key={fieldId}
                  scope="col"
                >
                  {fieldId}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.max(0, end - start) }, (_, offset) => {
              const rowIndex = start + offset
              return (
                <tr className="odd:bg-muted/30" key={rowIndex}>
                  <th className="border-b px-2 py-1 font-normal" scope="row">
                    {rowIndex + 1}
                  </th>
                  {fields.map(([fieldId, field]) => {
                    const value = normalizedFieldValue(field, rowIndex)
                    return (
                      <td
                        className="border-b px-2 py-1 font-mono tabular-nums"
                        key={fieldId}
                      >
                        {value === undefined
                          ? "—"
                          : formatValue(value, fieldId, rowIndex)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-3">
        <button
          className="rounded border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          disabled={currentPage === 0}
          onClick={() => setPage((value) => Math.max(0, value - 1))}
          type="button"
        >
          Previous
        </button>
        <span className="text-xs text-muted-foreground">
          Page {currentPage + 1} of {pageCount}
        </span>
        <button
          className="rounded border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          disabled={currentPage >= pageCount - 1}
          onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
          type="button"
        >
          Next
        </button>
      </div>
    </div>
  )
}

type KvickChartTooltipProps = React.ComponentProps<"div"> & {
  formatSeriesLabel?: (seriesId: string, fallback: string) => React.ReactNode
  formatValue?: (
    value: number,
    item: RendererPickItem,
    axis: NormalizedAxisDefinition | undefined
  ) => React.ReactNode
  formatX?: (
    value: number,
    axis: NormalizedAxisDefinition | undefined
  ) => React.ReactNode
  hideLabel?: boolean
  icons?: Readonly<Record<string, React.ComponentType<{ className?: string }>>>
  locale?: string
}

type TooltipPosition = {
  left: number
  placement: "bottom-end" | "bottom-start" | "top-end" | "top-start"
  top: number
}

function useCollisionAwareTooltipPosition(
  ref: React.RefObject<HTMLDivElement | null>,
  anchorX: number,
  anchorY: number,
  contentRevision: number
): TooltipPosition {
  const [position, setPosition] = React.useState<TooltipPosition>({
    left: anchorX + 8,
    placement: "top-start",
    top: anchorY + 8,
  })

  React.useLayoutEffect(() => {
    const tooltip = ref.current
    const parent = tooltip?.offsetParent as HTMLElement | null
    if (!tooltip || !parent) return

    const update = () => {
      const gap = 8
      const padding = 8
      const width = tooltip.offsetWidth
      const height = tooltip.offsetHeight
      const placeLeft = anchorX + gap + width > parent.clientWidth - padding
      const placeBelow = anchorY - gap - height < padding
      const unclampedLeft = placeLeft
        ? anchorX - gap - width
        : anchorX + gap
      const unclampedTop = placeBelow
        ? anchorY + gap
        : anchorY - gap - height
      const next: TooltipPosition = {
        left: Math.max(
          padding,
          Math.min(unclampedLeft, parent.clientWidth - width - padding)
        ),
        placement: `${placeBelow ? "bottom" : "top"}-${
          placeLeft ? "end" : "start"
        }` as TooltipPosition["placement"],
        top: Math.max(
          padding,
          Math.min(unclampedTop, parent.clientHeight - height - padding)
        ),
      }
      setPosition((current) =>
        current.left === next.left &&
        current.top === next.top &&
        current.placement === next.placement
          ? current
          : next
      )
    }

    update()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(update)
    observer.observe(parent)
    observer.observe(tooltip)
    return () => observer.disconnect()
  }, [anchorX, anchorY, contentRevision, ref])

  return position
}

function KvickChartTooltip({
  className,
  formatSeriesLabel,
  formatValue,
  formatX,
  hideLabel = false,
  icons,
  locale,
  style,
  ...props
}: KvickChartTooltipProps) {
  const inspection = useChartInspection()
  const input = useChartData()
  const series = useChartSeries()
  const tooltipRef = React.useRef<HTMLDivElement>(null)
  const hover = inspection.result
  const position = useCollisionAwareTooltipPosition(
    tooltipRef,
    hover.active ? hover.canvasX : 0,
    hover.active ? hover.canvasY : 0,
    hover.active ? hover.items.length : 0
  )

  if (!hover.active) {
    return null
  }
  const xAxis = input?.definition.axes.find(
    (axis) => axis.id === hover.items[0]?.xAxisId
  )

  return (
    <div
      aria-label={inspection.pinned ? "Pinned chart reading" : undefined}
      aria-live={inspection.pinned ? "polite" : undefined}
      className={cn(
        "absolute z-50 grid max-h-[calc(100%-1rem)] min-w-36 max-w-[min(24rem,calc(100%-1rem))] gap-1.5 overflow-auto rounded-lg border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-xl",
        inspection.pinned ? "pointer-events-auto" : "pointer-events-none",
        className
      )}
      data-pinned={inspection.pinned ? "true" : "false"}
      data-placement={position.placement}
      data-slot="kvick-chart-tooltip"
      onPointerLeave={() => inspection.setEmphasizedSeries(undefined)}
      ref={tooltipRef}
      role={inspection.pinned ? "group" : "tooltip"}
      style={{ left: position.left, top: position.top, ...style }}
      {...props}
    >
      <div className="flex items-start justify-between gap-3">
        {!hideLabel ? (
          <div className="font-medium tabular-nums">
            {formatX
              ? formatX(hover.x, xAxis)
              : defaultAxisFormatter(hover.x, xAxis, locale)}
          </div>
        ) : (
          <span />
        )}
        {inspection.pinned ? (
          <button
            aria-label="Unpin chart reading"
            className="-mr-1 -mt-1 rounded px-1.5 py-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const surface = tooltipRef.current
                ?.closest('[data-slot="kvick-chart"]')
                ?.querySelector<HTMLCanvasElement>(
                  '[data-slot="kvick-chart-surface"]'
                )
              inspection.setEmphasizedSeries(undefined)
              inspection.clearPinned()
              surface?.focus({ preventScroll: true })
            }}
            type="button"
          >
            ×
          </button>
        ) : null}
      </div>
      <div className="grid gap-1.5">
        {hover.items.map((item) => {
          const itemSeries = series[item.seriesId]
          const yAxis = input?.definition.axes.find(
            (axis) => axis.id === item.yAxisId
          )
          const Icon = icons?.[item.seriesId]
          const content = (
            <>
              {Icon ? (
                <Icon className="size-3 shrink-0 text-muted-foreground" />
              ) : (
                <span
                  className="size-2 shrink-0 rounded-[2px]"
                  style={{
                    backgroundColor: resolvedSeriesColor(itemSeries?.color),
                  }}
                />
              )}
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {formatSeriesLabel
                  ? formatSeriesLabel(
                      item.seriesId,
                      itemSeries?.label ?? item.seriesId
                    )
                  : itemSeries?.label ?? item.seriesId}
              </span>
              <span className="font-mono font-medium tabular-nums">
                {formatValue
                  ? formatValue(item.y, item, yAxis)
                  : defaultAxisFormatter(item.y, yAxis, locale)}
              </span>
            </>
          )
          return inspection.pinned ? (
            <button
              aria-label={`Highlight ${itemSeries?.label ?? item.seriesId}`}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded-sm text-left outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring",
                inspection.emphasizedSeriesId &&
                  inspection.emphasizedSeriesId !== item.seriesId &&
                  "opacity-45"
              )}
              key={`${item.seriesId}:${item.index}`}
              onBlur={() => inspection.setEmphasizedSeries(undefined)}
              onClick={() => inspection.setEmphasizedSeries(item.seriesId)}
              onFocus={() => inspection.setEmphasizedSeries(item.seriesId)}
              onPointerEnter={() => inspection.setEmphasizedSeries(item.seriesId)}
              onPointerLeave={() => inspection.setEmphasizedSeries(undefined)}
              type="button"
            >
              {content}
            </button>
          ) : (
            <div
              className="flex min-w-0 items-center gap-2"
              key={`${item.seriesId}:${item.index}`}
            >
              {content}
            </div>
          )
        })}
      </div>
    </div>
  )
}

type KvickChartLegendProps = React.ComponentProps<"div"> & {
  interactive?: boolean
  icons?: Readonly<Record<string, React.ComponentType<{ className?: string }>>>
}

type KvickChartStatusProps = Omit<React.ComponentProps<"div">, "children"> & {
  empty?: React.ReactNode
  error?: React.ReactNode | ((error: unknown) => React.ReactNode)
  loading?: React.ReactNode
  unsupported?: React.ReactNode
}

function KvickChartStatus({
  className,
  empty = "No data to display",
  error = "Chart couldn’t be rendered",
  loading = "Preparing chart…",
  unsupported = "Interactive charts aren’t supported in this browser",
  ...props
}: KvickChartStatusProps) {
  return (
    <Chart.Status>
      {(status) => {
        if (status.state === "ready") return null

        const content =
          status.state === "empty"
            ? empty
            : status.state === "unsupported"
              ? unsupported
              : status.state === "error"
                ? typeof error === "function"
                  ? error(status.error)
                  : error
                : loading

        return (
          <div
            aria-live={status.state === "error" ? "assertive" : "polite"}
            className={cn(
              "absolute inset-0 z-40 grid place-items-center bg-background/85 px-6 text-center backdrop-blur-[1px]",
              className
            )}
            data-slot="kvick-chart-status"
            data-state={status.state}
            role={status.state === "error" ? "alert" : "status"}
            {...props}
          >
            <div className="grid max-w-sm justify-items-center gap-2 text-sm text-muted-foreground">
              {status.state === "loading" ? (
                <span
                  aria-hidden="true"
                  className="size-2 animate-pulse rounded-full bg-current opacity-60"
                />
              ) : null}
              <span>{content}</span>
            </div>
          </div>
        )
      }}
    </Chart.Status>
  )
}

function KvickChartLegend({
  className,
  interactive = true,
  icons,
  ...props
}: KvickChartLegendProps) {
  const chart = useKvickChartInstance()
  const inspection = useChartInspection()
  const series = useChartSeries()
  const visibilityAtom = chart.atoms.seriesVisibility

  return (
    <Chart.Subscribe source={visibilityAtom}>
      {(visibility) => (
        <div
          aria-label="Chart legend"
          className={cn("flex flex-wrap items-center gap-3 text-xs", className)}
          data-slot="kvick-chart-legend"
          {...props}
        >
          {chart.model.seriesOrder.map((seriesId) => {
            const visible = visibility[seriesId] ?? true
            const itemSeries = series[seriesId]
            const Icon = icons?.[seriesId]
            return (
              <button
                aria-pressed={visible}
                className={cn(
                  "flex items-center gap-1.5 rounded-md outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring",
                  !visible && "opacity-45",
                  inspection.emphasizedSeriesId &&
                    inspection.emphasizedSeriesId !== seriesId &&
                    "opacity-35",
                  inspection.emphasizedSeriesId === seriesId && "font-medium",
                  !interactive && "pointer-events-none"
                )}
                data-emphasized={
                  inspection.emphasizedSeriesId === seriesId ? "true" : "false"
                }
                disabled={!interactive}
                key={seriesId}
                onBlur={() => inspection.setEmphasizedSeries(undefined)}
                onClick={() =>
                  void chart.setSeriesVisible(seriesId, !visible, "legend")
                }
                onFocus={() => inspection.setEmphasizedSeries(seriesId)}
                onPointerEnter={() => inspection.setEmphasizedSeries(seriesId)}
                onPointerLeave={() => inspection.setEmphasizedSeries(undefined)}
                type="button"
              >
                {Icon ? (
                  <Icon className="size-3" />
                ) : (
                  <span
                    className="size-2 rounded-[2px]"
                    style={{
                      backgroundColor: resolvedSeriesColor(itemSeries?.color),
                    }}
                  />
                )}
                <span>{itemSeries?.label ?? seriesId}</span>
              </button>
            )
          })}
        </div>
      )}
    </Chart.Subscribe>
  )
}

function defaultAxisFormatter(
  value: number,
  axis: NormalizedAxisDefinition | undefined,
  locale: string | undefined
): React.ReactNode {
  return formatAxisDetailValue(value, axis, { locale })
}

function defaultDataValueFormatter(value: number): React.ReactNode {
  return Number.isFinite(value) ? String(value) : "—"
}

function normalizedFieldValue(
  field: NormalizedDataField,
  index: number
): number | undefined {
  if (index < 0 || index >= field.length) return undefined
  return field.kind === "range"
    ? field.start + field.step * index
    : field.values[index]
}

function resolvedSeriesColor(color: Color | undefined): string | undefined {
  if (!color) return undefined
  const [red, green, blue, alpha] = color
  return `rgba(${Math.round(red * 255)}, ${Math.round(green * 255)}, ${Math.round(
    blue * 255
  )}, ${alpha})`
}

export {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartDataTable,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartToolbar,
  KvickChartTooltip,
}
export type {
  KvickChartDataTableProps,
  KvickChartLegendProps,
  KvickChartStatusProps,
  KvickChartToolbarProps,
  KvickChartTooltipProps,
}
