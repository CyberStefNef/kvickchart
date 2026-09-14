"use client"

import * as React from "react"
import {
  Chart,
  colorFromHex,
  type ChartDefinitionInput,
  type KvickChartReactInstance,
  formatAxisDetailValue,
  useKvickChartInstance,
  useChartData,
  useChartRendererInput,
  useChartInspection,
  useChartPointerPosition,
  useChartSeries,
  type Color,
  type AxisCategory,
  type NormalizedAxisDefinition,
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

/** Resolve familiar hex swatches once when the application's theme changes. */
function createKvickChartTheme({ background, foreground, grid, palette }: {
  background: string
  foreground: string
  grid: string
  palette: readonly string[]
}): NonNullable<ChartDefinitionInput["theme"]> & { palette: Color[] } {
  return {
    background: colorFromHex(background),
    axisLine: { color: colorFromHex(foreground, 0.45) },
    grid: { color: colorFromHex(grid), horizontal: true, vertical: false },
    palette: palette.map(color => colorFromHex(color)),
  }
}

const kvickChartThemes = {
  light: createKvickChartTheme({ background: "#ffffff", foreground: "#18181b", grid: "#e4e4e7", palette: ["#0d9488", "#2563eb", "#d97706", "#9333ea"] }),
  dark: createKvickChartTheme({ background: "#18181b", foreground: "#fafafa", grid: "#3f3f46", palette: ["#2dd4bf", "#60a5fa", "#fbbf24", "#c084fc"] }),
} as const

type KvickChartFrameProps = Omit<React.ComponentProps<typeof Chart.Root>, "chart" | "asChild"> & {
  chart: React.ComponentProps<typeof Chart.Root>["chart"] & Pick<KvickChartReactInstance, "ids">
  "aria-label": string
  surfaceProps?: Omit<React.ComponentProps<typeof Chart.Surface>, "aria-label">
  /** Dense charts use a searchable panel instead of a wrapping legend. */
  legend?: "auto" | "compact" | "panel" | false
  /** Polar marks omit Cartesian axes and reserve room for radial labels. */
  layout?: "cartesian" | "polar"
  /** Category or continuous-color legend supplied by the copied block. */
  legendContent?: React.ReactNode
  /** Content supplied by the application for sources without local row access. */
  nativeDataView?: React.ReactNode
  /** Space for each vertical axis, in CSS pixels. Increase for long formatted labels. */
  axisLaneSize?: number
  statusProps?: KvickChartStatusProps
}

/** Copy-owned Cartesian layout. The supplied chart remains the sole state owner. */
function KvickChartFrame({ chart, children, className, style, "aria-label": label,
  surfaceProps, legend = "auto", layout = "cartesian", legendContent, nativeDataView, axisLaneSize = 64, statusProps, ...props
}: KvickChartFrameProps) {
  const [dataVisible, setDataVisible] = React.useState(false)
  const [helpVisible, setHelpVisible] = React.useState(false)
  const [seriesVisible, setSeriesVisible] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const dense = legend === "panel" || (legend === "auto" && chart.model.seriesOrder.length > 12)
  const lane = Number.isFinite(axisLaneSize) ? Math.max(32, axisLaneSize) : 64
  const closePanel = () => {
    setDataVisible(false)
    setSeriesVisible(false)
    setHelpVisible(false)
    rootRef.current?.querySelector("canvas")?.focus({ preventScroll: true })
  }
  return <KvickChartContainer data-render-status={chart.status.renderStatus} {...props} ref={rootRef} chart={chart}
    className={cn("grid grid-rows-[minmax(0,1fr)_auto]", className)} style={{ height: 400, ...style }}>
    <KvickChartSurface {...surfaceProps} aria-label={label}
      onViewDataRequest={() => { setSeriesVisible(false); setDataVisible(true); surfaceProps?.onViewDataRequest?.() }}
      onKeyboardHelpRequest={() => { setHelpVisible(true); surfaceProps?.onKeyboardHelpRequest?.() }} />
    <div className="pointer-events-none relative z-[1] grid min-h-0"
      style={{ gridTemplateRows: `repeat(${Math.max(1, chart.model.paneOrder.length)}, minmax(0, 1fr))` }}>
      {chart.model.paneOrder.map(id => {
        const pane = chart.model.panesById.get(id)!
        const axes = [...pane.xAxes, ...pane.yAxes].map(axis => chart.model.axesById.get(axis)!)
        const count = (side: string) => axes.filter(axis => axis.side === side).length
        return <Chart.Pane key={id} id={chart.ids.panes[id]} className="relative min-h-0"
          style={layout === "polar" ? { padding: 48 } : { paddingLeft: Math.max(16, count("left") * (lane + 20)), paddingRight: Math.max(16, count("right") * (lane + 20)), paddingTop: Math.max(12, count("top") * 28 + (count("top") ? 20 : 0)), paddingBottom: Math.max(16, count("bottom") * 28 + (count("bottom") ? 20 : 0)) }}>
          <Chart.Plot className="size-full" data-slot="kvick-chart-frame-plot">
            {pane.xAxes.map(axis => <Chart.SelectionOverlay key={axis} axisId={chart.ids.axes[axis]} />)}
          </Chart.Plot>
        </Chart.Pane>
      })}
    </div>
    {layout === "cartesian" && chart.model.paneOrder.flatMap(id => {
      const pane = chart.model.panesById.get(id)!
      return [...pane.xAxes, ...pane.yAxes].map(axis => {
        const definition = chart.model.axesById.get(axis)!
        const horizontal = definition.dimension === "x"
        const sameSide = pane.xAxes.filter(id => chart.model.axesById.get(id)?.side === definition.side)
        // Multiple x axes share one outer title lane; value axes each get a lane.
        const showLabel = !horizontal || sameSide.at(-1) === axis
        return <React.Fragment key={`${id}:${axis}`}>
          <Chart.AxisTicks paneId={chart.ids.panes[id]} axisId={chart.ids.axes[axis]}
            tickLaneSize={horizontal ? 28 : lane} labelLaneSize={20}
            className="pointer-events-none z-[2] text-[11px] text-muted-foreground" />
          {showLabel && <Chart.AxisLabel paneId={chart.ids.panes[id]} axisId={chart.ids.axes[axis]}
            tickLaneSize={horizontal ? 28 : lane} labelLaneSize={20}
            className="pointer-events-none z-[2] overflow-hidden whitespace-nowrap text-[11px] text-muted-foreground"
            style={{ display: "flex", alignItems: "center", justifyContent: "center", ...(horizontal ? {} : { writingMode: "vertical-rl", transform: "rotate(180deg)" }) }} />}
        </React.Fragment>
      })
    })}
    <KvickChartInteractionOverlay />
    <KvickChartCursor />
    <KvickChartStatus {...statusProps} />
    <KvickChartTooltip />
    {legendContent ? <div className="relative z-[2] max-h-28 overflow-auto">{legendContent}</div> : dense ? <button type="button" className="relative z-[2] justify-self-end rounded px-3 pb-3 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { setDataVisible(false); setSeriesVisible(true) }}>Series</button>
      : legend ? <KvickChartLegend className="relative z-[2] max-h-20 justify-center overflow-auto px-3 pb-3" /> : <div />}
    {helpVisible && <div role="dialog" aria-label="Chart keyboard help" className="absolute inset-2 z-50 overflow-auto rounded-md border bg-background p-4 text-sm shadow-sm"
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); closePanel() } }}>
      <div className="flex justify-between gap-3"><strong>Keyboard shortcuts</strong><button type="button" autoFocus onClick={closePanel}>Close help</button></div>
      <p className="mt-4">Enter starts exploration. Arrow keys inspect values. P pins a reading; + and − zoom; Control or Command with arrows pans; 0 resets the view.</p>
      <p className="mt-3">S starts interval selection. Shift+Enter opens the data view. Escape exits exploration or cancels a gesture.</p>
    </div>}
    <KvickChartSeriesPanel open={seriesVisible} onClose={closePanel} />
    <KvickChartDataTable open={dataVisible} onClose={closePanel} unavailable={nativeDataView ?? <div className="grid gap-3">
      <p>This source keeps its observations in the chart. Explore or pin a reading to inspect exact values.</p>
      <KvickChartTooltipContent />
      <button type="button" className="rounded border px-2 py-1" onClick={closePanel}>Return to chart</button>
    </div>} />
    {children}
  </KvickChartContainer>
}

type KvickChartSeriesPanelProps = React.ComponentProps<"div"> & {
  open?: boolean
  onClose?: () => void
  pageSize?: number
}

/** Bounded list with an explicit snapshot for reversible isolation. */
function KvickChartSeriesPanel({ className, onClose, pageSize = 20, open = true, ...props }: KvickChartSeriesPanelProps) {
  const chart = useKvickChartInstance()
  const series = useChartSeries()
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [snapshot, setSnapshot] = React.useState<Readonly<Record<string, boolean>>>()
  const [message, setMessage] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const searchRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => { if (open) searchRef.current?.focus({ preventScroll: true }) }, [open])
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 20
  const matches = chart.model.seriesOrder.filter(id => `${id} ${series[id]?.label ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const pageCount = Math.max(1, Math.ceil(matches.length / size))
  const currentPage = Math.min(page, pageCount - 1)
  async function apply(next: Readonly<Record<string, boolean>>, saveSnapshot = false) {
    if (pending) return
    const previous = chart.atoms.seriesVisibility.get()
    setPending(true)
    try {
      const result = await chart.batch(tx => {
        for (const id of chart.model.seriesOrder) {
          if (id in next) tx.setSeriesVisible(id, next[id])
        }
      })
      if (result.status === "applied") {
        if (saveSnapshot && !snapshot) setSnapshot(Object.fromEntries(chart.model.seriesOrder.map(id => [id, previous[id] ?? true])))
        setMessage("")
        return true
      }
      setMessage("Visibility could not be updated. Try again.")
    } finally { setPending(false) }
    return false
  }
  if (!open) return null
  return <div {...props} role="dialog" aria-label="Chart series" aria-modal="false"
    onKeyDown={event => { props.onKeyDown?.(event); if (!event.defaultPrevented && event.key === "Escape") { event.preventDefault(); onClose?.() } }}
    className={cn("absolute inset-2 z-50 flex min-h-0 flex-col gap-3 rounded-md border bg-background p-3 shadow-xl", className)}>
    <div className="flex items-center justify-between gap-3"><strong>Series</strong>{onClose && <button type="button" onClick={onClose}>Close series</button>}</div>
    <input ref={searchRef} aria-label="Search series" type="search" placeholder="Find a signal…" className="rounded border bg-background px-2 py-1"
      value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} />
    <div className="flex flex-wrap gap-2 text-xs">
      <button type="button" disabled={pending || !matches.length} onClick={() => void apply(Object.fromEntries(matches.map(id => [id, true])))}>Show matches</button>
      <button type="button" disabled={pending || !matches.length} onClick={() => void apply(Object.fromEntries(matches.map(id => [id, false])))}>Hide matches</button>
      <button type="button" disabled={pending || !snapshot} onClick={async () => { if (snapshot && await apply(snapshot)) setSnapshot(undefined) }}>Restore visibility</button>
    </div>
    <Chart.Subscribe source={chart.atoms.seriesVisibility}>{visibility => <ul className="min-h-0 flex-1 overflow-auto text-sm">
      {matches.slice(currentPage * size, (currentPage + 1) * size).map(id => <li key={id} className="flex items-center justify-between gap-3 border-b py-2">
        <label className="flex min-w-0 items-center gap-2"><input type="checkbox" checked={visibility[id] ?? true} disabled={pending}
          onChange={event => void apply({ [id]: event.target.checked })} /><span className="break-words">{series[id]?.label ?? id}</span></label>
        <button type="button" disabled={pending} aria-label={`Isolate ${series[id]?.label ?? id}`} className="shrink-0 rounded border px-2 py-1 text-xs"
          onClick={() => void apply(Object.fromEntries(chart.model.seriesOrder.map(other => [other, other === id])), true)}>Isolate</button>
      </li>)}
      {!matches.length && <li>No matching series.</li>}
    </ul>}</Chart.Subscribe>
    <p role="status" className="text-xs">{message || `${matches.length} matching series · Page ${currentPage + 1} of ${pageCount}`}</p>
    <div className="flex justify-between text-sm">
      <button type="button" aria-label="Previous series" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <button type="button" aria-label="Next series" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
    </div>
  </div>
}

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

type KvickChartDataTableProps = Omit<React.ComponentProps<"div">, "children"> & {
  unavailable?: React.ReactNode
  formatValue?: (value: number, fieldId: string, rowIndex: number) => React.ReactNode
  onClose?: () => void
  open?: boolean
  /** Rows mounted per page. */
  pageSize?: number
  /** Fields mounted per column page, so wide sources stay bounded. */
  columnPageSize?: number
  /** Field IDs to show, in order. Defaults to every readable field. */
  fields?: readonly string[]
}

function KvickChartDataTable({
  className,
  formatValue = defaultDataValueFormatter,
  onClose,
  open = true,
  pageSize = 50,
  columnPageSize = 8,
  fields: fieldIds,
  unavailable = "A data table is not available for this source. Use the chart to inspect individual values.",
  ...props
}: KvickChartDataTableProps) {
  const input = useChartData()
  const [page, setPage] = React.useState(0)
  const [columnPage, setColumnPage] = React.useState(0)
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const safePageSize = Math.max(1, Math.floor(pageSize))
  const safeColumnPageSize = Math.max(1, Math.floor(columnPageSize))
  const rowCount = input?.rowCount ?? 0
  const pageCount = Math.max(1, Math.ceil(rowCount / safePageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const start = currentPage * safePageSize
  const end = Math.min(rowCount, start + safePageSize)
  const allFields = input?.fields ?? []
  const selectedFields = fieldIds
    ? fieldIds.flatMap((id) => allFields.filter((field) => field.id === id))
    : allFields
  const columnPageCount = Math.max(
    1,
    Math.ceil(selectedFields.length / safeColumnPageSize)
  )
  const currentColumnPage = Math.min(columnPage, columnPageCount - 1)
  const columnStart = currentColumnPage * safeColumnPageSize
  const fields = selectedFields.slice(
    columnStart,
    columnStart + safeColumnPageSize
  )
  const fieldRange =
    selectedFields.length > fields.length
      ? `, fields ${columnStart + 1} through ${columnStart + fields.length} of ${selectedFields.length}`
      : ""

  React.useEffect(() => {
    setPage(0)
  }, [input?.revision, safePageSize])

  // Key on the IDs so an inline `fields` array does not reset paging each render.
  const fieldKey = fieldIds?.join("\u0000")
  React.useEffect(() => {
    setColumnPage(0)
  }, [fieldKey, safeColumnPageSize])

  React.useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true })
  }, [open])

  if (!open) return null

  return (
    <div
      aria-label="Chart data"
      aria-modal="false"
      className={cn(
        "absolute inset-2 z-50 grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto_auto] gap-2 rounded-md border bg-background p-3 shadow-xl",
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
            {input?.canReadValues
              ? `Rows ${rowCount === 0 ? 0 : start + 1}–${end} of ${rowCount}`
              : `${rowCount} observations`}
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
      {!input?.canReadValues ? (
        <div role="status">{unavailable}</div>
      ) : (
        <>
          <div className="min-h-0 overflow-auto rounded border">
            <table className="w-full border-collapse text-left text-xs">
              <caption className="sr-only">
                Chart data, rows {rowCount === 0 ? 0 : start + 1} through {end}{" "}
                of {rowCount}
                {fieldRange}
              </caption>
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="border-b px-2 py-1.5 font-medium" scope="col">
                    Row
                  </th>
                  {fields.map(({ id: fieldId }) => (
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
                {Array.from(
                  { length: Math.max(0, end - start) },
                  (_, offset) => {
                    const rowIndex = start + offset
                    return (
                      <tr className="odd:bg-muted/30" key={rowIndex}>
                        <th
                          className="border-b px-2 py-1 font-normal"
                          scope="row"
                        >
                          {rowIndex + 1}
                        </th>
                        {fields.map(({ id: fieldId }) => {
                          const value = input?.getValue(fieldId, rowIndex)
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
                  }
                )}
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
              onClick={() =>
                setPage((value) => Math.min(pageCount - 1, value + 1))
              }
              type="button"
            >
              Next
            </button>
          </div>
          {columnPageCount > 1 ? (
            <div className="flex items-center justify-between gap-3">
              <button
                className="rounded border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                disabled={currentColumnPage === 0}
                onClick={() => setColumnPage((value) => Math.max(0, value - 1))}
                type="button"
              >
                Previous fields
              </button>
              <span className="text-xs text-muted-foreground">
                Fields {columnStart + 1}–{columnStart + fields.length} of{" "}
                {selectedFields.length}
              </span>
              <button
                className="rounded border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                disabled={currentColumnPage >= columnPageCount - 1}
                onClick={() =>
                  setColumnPage((value) =>
                    Math.min(columnPageCount - 1, value + 1)
                  )
                }
                type="button"
              >
                Next fields
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}


type KvickChartTooltipContentProps = React.ComponentProps<"div"> & {
  formatSeriesLabel?: (seriesId: string, fallback: string) => React.ReactNode
  formatValue?: (value: number, item: RendererPickItem, axis: NormalizedAxisDefinition | undefined) => React.ReactNode
  formatX?: (value: number, axis: NormalizedAxisDefinition | undefined) => React.ReactNode
  hideLabel?: boolean
  hideIndicator?: boolean
  indicator?: "dot" | "line" | "dashed"
  icons?: Readonly<Record<string, React.ComponentType<{ className?: string }>>>
  locale?: string
  /** Maximum readings mounted at once. Pin a reading to page through all results. */
  pageSize?: number
}

type KvickChartTooltipProps = KvickChartTooltipContentProps & {
  /** Pointer placement is independent of data selection. Fixed stays in the plot's top right. */
  position?: "pointer" | "item" | "fixed"
  offset?: number
  /** Track pointer movement independently of data picking. Defaults to true. */
  smooth?: boolean
  /** CSS transform easing duration; 0 tracks immediately. Defaults to 120 ms. */
  animationDuration?: number
  /** Replace the content while retaining positioning and pinned-reading controls. */
  content?: React.ReactNode
}

function useTooltipPosition(ref: React.RefObject<HTMLDivElement | null>, anchorX: number, anchorY: number, revision: number, fixed: boolean, offset: number) {
  const [size, setSize] = React.useState({ width: 0, height: 0, parentWidth: 0, parentHeight: 0 })
  React.useLayoutEffect(() => {
    const element = ref.current
    const parent = element?.offsetParent as HTMLElement | null
    if (!element || !parent) return
    const measure = () => {
      const next = { width: element.offsetWidth, height: element.offsetHeight, parentWidth: parent.clientWidth, parentHeight: parent.clientHeight }
      setSize(old => Object.keys(next).every(key => old[key as keyof typeof old] === next[key as keyof typeof next]) ? old : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [ref, revision])
  const place = (anchorX: number, anchorY: number) => {
    const gap = Math.max(0, offset)
    const leftSide = anchorX + gap + size.width > size.parentWidth - 8
    const above = anchorY + gap + size.height > size.parentHeight - 8
    return {
      left: Math.max(8, Math.min(fixed ? anchorX - size.width - gap : leftSide ? anchorX - size.width - gap : anchorX + gap, size.parentWidth - size.width - 8)),
      top: Math.max(8, Math.min(fixed ? anchorY + gap : above ? anchorY - size.height - gap : anchorY + gap, size.parentHeight - size.height - 8)),
      placement: fixed ? "fixed" : `${above ? "top" : "bottom"}-${leftSide ? "end" : "start"}`,
    }
  }
  return { ...place(anchorX, anchorY), place }
}

function KvickChartTooltip({ className, style, position = "pointer", offset = 12, smooth = true, animationDuration = 120, content, formatSeriesLabel, formatValue, formatX, hideLabel, hideIndicator, indicator, icons, locale, pageSize, ...props }: KvickChartTooltipProps) {
  const inspection = useChartInspection()
  const input = useChartRendererInput()
  const ref = React.useRef<HTMLDivElement>(null)
  const hover = inspection.result
  const [trackingReady, setTrackingReady] = React.useState(false)
  React.useEffect(() => {
    setTrackingReady(false)
    if (!hover.active) return
    // Paint the measured position before enabling movement transitions.
    // Otherwise first-use measurement can animate from the fallback at (8, 8).
    let nextFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      nextFrame = requestAnimationFrame(() => setTrackingReady(true))
    })
    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(nextFrame)
    }
  }, [hover.active])
  const plot = hover.active ? input?.plotRects.find(rect => rect.paneId === hover.paneId) : undefined
  const anchorX = hover.active ? position === "fixed" && plot ? plot.x + plot.width : position === "pointer" ? hover.pointerX ?? hover.canvasX : hover.canvasX : 0
  const anchorY = hover.active ? position === "fixed" && plot ? plot.y : position === "pointer" ? hover.pointerY ?? hover.canvasY : hover.canvasY : 0
  const placement = useTooltipPosition(ref, anchorX, anchorY, hover.active ? hover.items.length : 0, position === "fixed", offset)
  useChartPointerPosition(point => {
    if (!ref.current) return
    const next = point ? placement.place(point.x, point.y) : placement
    ref.current.style.transform = `translate(${next.left}px, ${next.top}px)`
    ref.current.dataset.placement = next.placement
  }, smooth && position === "pointer" && hover.active && !inspection.pinned)
  if (!hover.active) return null
  return <div {...props} ref={ref} role={inspection.pinned ? "group" : "tooltip"}
    aria-label={inspection.pinned ? "Pinned chart reading" : undefined} aria-live={inspection.pinned ? "polite" : undefined}
    data-slot="kvick-chart-tooltip" data-pinned={inspection.pinned ? "true" : "false"} data-placement={placement.placement}
    className={cn("absolute z-50 grid max-h-[calc(100%-1rem)] min-w-32 max-w-[min(24rem,calc(100%-1rem))] gap-2 overflow-auto rounded-lg border border-border/60 bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md motion-reduce:transition-none", smooth && trackingReady && !inspection.pinned ? "transition-transform" : "transition-none", inspection.pinned ? "pointer-events-auto" : "pointer-events-none", className)}
    style={{ left: 0, top: 0, transform: `translate(${placement.left}px, ${placement.top}px)`, transitionDuration: `${Math.max(0, animationDuration)}ms`, transitionTimingFunction: "ease-out", ...style }}>
    {inspection.pinned && <div className="flex items-center justify-between gap-4 text-muted-foreground"><span>Pinned reading</span><button type="button" aria-label="Unpin chart reading" className="rounded px-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring" onClick={() => {
      const surface = ref.current?.closest('[data-slot="kvick-chart"]')?.querySelector<HTMLCanvasElement>('canvas')
      inspection.setEmphasizedSeries(undefined)
      inspection.clearPinned()
      surface?.focus({ preventScroll: true })
    }}>×</button></div>}
    {content ?? <KvickChartTooltipContent {...{ formatSeriesLabel, formatValue, formatX, hideLabel, hideIndicator, indicator, icons, locale, pageSize }} />}
  </div>
}

/** Copyable content component; usable inside the default tooltip or a custom inspection panel. */
function KvickChartTooltipContent({ className, formatSeriesLabel, formatValue, formatX, hideLabel = false, hideIndicator = false, indicator = "dot", icons, locale, pageSize = 12, ...props }: KvickChartTooltipContentProps) {
  const inspection = useChartInspection()
  const input = useChartRendererInput()
  const series = useChartSeries()
  const definitions = React.useMemo(() => new Map(input?.definition.series.map(series => [series.id, series])), [input?.definition])
  const axes = React.useMemo(() => new Map(input?.definition.axes.map(axis => [axis.id, axis])), [input?.definition])
  const hover = inspection.result
  const [page, setPage] = React.useState(0)
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 12
  React.useEffect(() => { setPage(0) }, [inspection.pinned, hover.active ? hover.x : undefined])
  if (!hover.active || !hover.items.length) return null
  const pageCount = Math.ceil(hover.items.length / size)
  const currentPage = inspection.pinned ? Math.min(page, pageCount - 1) : 0
  const start = currentPage * size
  const first = hover.items[0]
  const firstSeries = definitions.get(first.seriesId)
  const horizontal = firstSeries?.type === "bar" && firstSeries.orientation === "horizontal"
  const headerAxis = axes.get(horizontal ? first.yAxisId : first.xAxisId)
  const headerValue = horizontal ? first.y : hover.x
  const rowAxis = axes.get(first.yAxisId)
  const header = formatX ? formatX(headerValue, headerAxis) : first.mark === "heatmap"
    ? `${defaultAxisFormatter(first.x, headerAxis, locale)} · ${defaultAxisFormatter(first.y, rowAxis, locale)}`
    : `${headerAxis?.type === "number" ? `${headerAxis.label ?? "x"} ` : ""}${defaultAxisFormatter(headerValue, headerAxis, locale)}`
  return <div {...props} className={cn("grid gap-2", className)}>
    {!hideLabel && <div className="font-medium tabular-nums">{header}</div>}
    {hover.items.slice(start, start + size).map(item => {
      const definition = definitions.get(item.seriesId)
      const horizontal = definition?.type === "bar" && definition.orientation === "horizontal"
      const axis = axes.get(horizontal ? item.xAxisId : item.yAxisId)
      const value = item.values?.value ?? (horizontal ? item.x : item.y)
      const color = item.color ?? series[item.seriesId]?.color
      const label = formatSeriesLabel ? formatSeriesLabel(item.seriesId, series[item.seriesId]?.label ?? item.seriesId) : series[item.seriesId]?.label ?? item.seriesId
      const Icon = icons?.[item.seriesId]
      const multi = ["candlestick", "ohlc", "boxplot", "errorbar"].includes(item.mark)
      const valueContent = formatValue ? formatValue(value, item, axis)
        : multi ? <MarkValues item={item} axis={axis} locale={locale} />
        : item.mark === "bar" && item.values ? <MarkValues item={item} axis={axis} locale={locale} />
        : <span className="font-mono font-medium tabular-nums">{defaultAxisFormatter(value, item.mark === "heatmap" ? undefined : axis, locale)}</span>
      const reading = <>
        <div className="flex items-center gap-2">
          {Icon ? <Icon className="size-3 shrink-0" /> : !hideIndicator && <span aria-hidden="true" className={cn("shrink-0 rounded-[2px]", indicator === "dot" ? "size-2.5" : indicator === "line" ? "h-4 w-1" : "h-4 w-0 border-l-2 border-dashed")} style={{ backgroundColor: indicator === "dashed" ? undefined : resolvedSeriesColor(color), borderColor: resolvedSeriesColor(color) }} />}
          <span className="min-w-0 flex-1 text-muted-foreground">{label}</span>
          {!multi && <span className="ml-4 text-right">{valueContent}</span>}
        </div>
        {multi && <div className="mt-2">{valueContent}</div>}
        {item.mark === "pie" && item.values?.fraction !== undefined && <div className="mt-1 flex justify-between gap-6 text-muted-foreground"><span>Share</span><span className="font-mono tabular-nums">{new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(item.values.fraction)}</span></div>}
      </>
      return inspection.pinned ? <button key={`${item.seriesId}:${item.index}`} type="button" aria-label={`Highlight ${series[item.seriesId]?.label ?? item.seriesId}`} className={cn("block w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", inspection.emphasizedSeriesId && inspection.emphasizedSeriesId !== item.seriesId && "opacity-45")}
        onFocus={() => inspection.setEmphasizedSeries(item.seriesId)} onBlur={() => inspection.setEmphasizedSeries(undefined)} onPointerEnter={() => inspection.setEmphasizedSeries(item.seriesId)} onPointerLeave={() => inspection.setEmphasizedSeries(undefined)} onClick={() => inspection.setEmphasizedSeries(item.seriesId)}>{reading}</button>
        : <div key={`${item.seriesId}:${item.index}`}>{reading}</div>
    })}
    {pageCount > 1 && <div className="border-t pt-2 text-muted-foreground" data-slot="kvick-chart-reading-pages">
      <span>Readings {start + 1}–{Math.min(start + size, hover.items.length)} of {hover.items.length}</span>
      {inspection.pinned ? <div className="mt-2 flex justify-between gap-3">
        <button type="button" aria-label="Previous readings" disabled={currentPage === 0} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(currentPage - 1)}>Previous</button>
        <button type="button" aria-label="Next readings" disabled={currentPage === pageCount - 1} className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => setPage(currentPage + 1)}>Next</button>
      </div> : <p className="mt-1">Press P to pin and browse all readings.</p>}
    </div>}
  </div>
}

function MarkValues({
  item,
  axis,
  locale,
}: {
  item: RendererPickItem
  axis: NormalizedAxisDefinition | undefined
  locale?: string
}) {
  const values = item.values ?? {}
  const labels: Record<string, string> = {
    value: "Value",
    fraction: "Share",
    open: "Open",
    close: "Close",
    low: "Low",
    high: "High",
    q1: "Lower quartile",
    median: "Median",
    q3: "Upper quartile",
  }
  const order = item.mark === "boxplot" ? ["low", "q1", "median", "q3", "high"] : item.mark === "candlestick" || item.mark === "ohlc" ? ["open", "high", "low", "close"] : ["value", "low", "high"]
  const entries = order.filter(name => values[name] !== undefined).map(name => [name, values[name]] as const)
  if (item.mark === "bar") {
    // Stack boundaries describe geometry; the reading remains the original value.
    const valueAxis =
      axis?.format.notation === "percent"
        ? { ...axis, format: { ...axis.format, notation: "standard" as const } }
        : axis
    return (
      <span className="grid gap-1 text-right font-mono">
        <span>
          {defaultAxisFormatter(values.value ?? item.y, valueAxis, locale)}
        </span>
        {axis?.format.notation === "percent" &&
          values.stackEnd !== undefined &&
          values.stackStart !== undefined && (
            <span className="text-muted-foreground">
              {new Intl.NumberFormat(locale, {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(values.stackEnd - values.stackStart)}
            </span>
          )}
      </span>
    )
  }
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1">
      {entries.map(([name, value]) => (
        <React.Fragment key={name}>
          <span className="text-muted-foreground">{labels[name]}</span>
          <span className="text-right font-mono">
            {name === "fraction"
              ? new Intl.NumberFormat(locale, {
                  style: "percent",
                  maximumFractionDigits: 1,
                }).format(value)
              : defaultAxisFormatter(
                  value,
                  item.mark === "heatmap" ? undefined : axis,
                  locale,
                )}
          </span>
        </React.Fragment>
      ))}
    </span>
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
                  interactive ? "cursor-pointer" : "pointer-events-none cursor-default"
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

function resolvedSeriesColor(color: Color | undefined): string | undefined {
  if (!color) return undefined
  return paletteColorCss(color)
}

function paletteColorCss(color: Color | undefined): string | undefined {
  if (!color) return undefined
  const channel = (value: number) =>
    Math.round(
      255 *
        (value <= 0.0031308
          ? value * 12.92
          : 1.055 * value ** (1 / 2.4) - 0.055),
    )
  return `rgba(${channel(color[0])}, ${channel(color[1])}, ${channel(color[2])}, ${color[3]})`
}

/** Labels for a supplied categorical palette, including native pie slices. */
function KvickChartCategoryLegend({
  categories,
  colors,
  className,
  ...props
}: React.ComponentProps<"ul"> & {
  categories: readonly AxisCategory[]
  colors: readonly Color[]
}) {
  return (
    <ul
      aria-label="Chart categories"
      className={cn("flex flex-wrap gap-x-4 gap-y-2 text-xs", className)}
      {...props}
    >
      {categories.map((category, index) => (
        <li
          key={typeof category === "string" ? category : category.id}
          className="flex items-center gap-2"
        >
          <span
            aria-hidden="true"
            className="size-2 rounded-sm"
            style={{
              backgroundColor: paletteColorCss(colors[index % colors.length]),
            }}
          />
          {typeof category === "string"
            ? category
            : (category.label ?? category.id)}
        </li>
      ))}
    </ul>
  )
}

/** A color key for an explicit native heatmap domain and palette. */
function KvickChartColorLegend({
  domain,
  colors,
  label = "Value",
  className,
  ...props
}: React.ComponentProps<"div"> & {
  domain: readonly [number, number]
  colors: readonly Color[]
  label?: string
}) {
  return (
    <div
      aria-label={`${label}: ${domain[0]} to ${domain[1]}`}
      className={cn("grid min-w-32 gap-1 text-xs", className)}
      {...props}
    >
      <span>{label}</span>
      <div
        aria-hidden="true"
        className="h-2 rounded-sm"
        style={{
          background: `linear-gradient(to right in srgb-linear, ${colors.map(paletteColorCss).join(", ")})`,
        }}
      />
      <div className="flex justify-between tabular-nums">
        <span>{domain[0]}</span>
        <span>{domain[1]}</span>
      </div>
    </div>
  )
}

/** Category labels for a native radar plot. Composes independently of the canvas marks. */
function KvickChartPolarLabels({ seriesId, offset = 12, className, formatLabel }: {
  seriesId: string
  offset?: number
  className?: string
  formatLabel?: (label: string, index: number) => React.ReactNode
}) {
  const input = useChartRendererInput()
  const series = input?.definition.series.find(series => series.id === seriesId)
  if (!input || series?.type !== "radar") return null
  const plot = input.plotRects.find(plot => plot.paneId === series.pane)
  const categories = input.definition.axes.find(axis => axis.id === series.xAxis)?.categories ?? []
  if (!plot) return null
  const radius = Math.max(0, Math.min(plot.width, plot.height) / 2 - 2) * (series.outerRadius ?? 0.8) + offset
  return <div className={cn("pointer-events-none absolute inset-0 text-[11px] text-muted-foreground", className)}>
    {categories.map((category, index) => {
      const label = typeof category === "string" ? category : category.label ?? category.id
      const angle = (series.startAngle ?? -Math.PI / 2) + Math.PI * 2 * index / categories.length
      const cosine = Math.cos(angle)
      return <span key={index} className="absolute whitespace-nowrap" style={{ left: plot.x + plot.width / 2 + radius * cosine, top: plot.y + plot.height / 2 + radius * Math.sin(angle), transform: `translate(${Math.abs(cosine) < 0.01 ? -50 : cosine > 0 ? 0 : -100}%, -50%)` }}>{formatLabel ? formatLabel(label, index) : label}</span>
    })}
  </div>
}

export {
  createKvickChartTheme,
  kvickChartThemes,
  KvickChartFrame,
  KvickChartSeriesPanel,
  KvickChartPolarLabels,
  KvickChartCategoryLegend,
  KvickChartColorLegend,
  KvickChartContainer,
  KvickChartCursor,
  KvickChartDataTable,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
  KvickChartTooltipContent,
}
export type {
  KvickChartFrameProps,
  KvickChartSeriesPanelProps,
  KvickChartTooltipContentProps,
  KvickChartDataTableProps,
  KvickChartLegendProps,
  KvickChartStatusProps,
  KvickChartTooltipProps,
}
