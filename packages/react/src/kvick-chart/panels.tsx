import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Chart, useChartData, useChartSeries, useKvickChartInstance } from "../chart.tsx";
import { cx } from "./shared.ts";

type PanelProps = Omit<ComponentProps<"div">, "title"> & {
  readonly label: string;
  readonly title: ReactNode;
  readonly closeLabel?: string;
  readonly onClose?: () => void;
  /** Gets the focus when the panel opens. Defaults to the close button. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
};

/** A box over the chart that Escape closes. */
export function Panel({ label, title, closeLabel = "Close", onClose, initialFocus, className, children, onKeyDown, ...props }: PanelProps) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { (initialFocus ?? close).current?.focus({ preventScroll: true }); }, [initialFocus]);
  return (
    <div
      role="dialog"
      aria-label={label}
      aria-modal="false"
      {...props}
      className={cx("kvick-panel", className)}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.key !== "Escape" || !onClose) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="kvick-between">
        <div>{title}</div>
        {onClose && <button ref={close} type="button" className="kvick-button" onClick={onClose}>{closeLabel}</button>}
      </div>
      {children}
    </div>
  );
}

/** Buttons for the previous and the next page around a description of the current one. */
function Pages({ page, count, onChange, suffix = "", children }: {
  page: number; count: number; onChange: (page: number) => void; suffix?: string; children: ReactNode;
}) {
  return (
    <div className="kvick-between">
      <button type="button" className="kvick-button" disabled={page === 0} onClick={() => onChange(page - 1)}>{`Previous${suffix}`}</button>
      <span className="kvick-quiet">{children}</span>
      <button type="button" className="kvick-button" disabled={page >= count - 1} onClick={() => onChange(page + 1)}>{`Next${suffix}`}</button>
    </div>
  );
}

const tableRows = 50;
/** Fields shown side by side. More of them get their own pages. */
const tableColumns = 8;
const listedSeries = 20;

/** The data of the chart as a table over it, one page at a time. */
export function KvickChartDataTable({ unavailable, onClose }: {
  /** Shown instead of the table when the browser does not hold the values. */
  readonly unavailable?: ReactNode;
  readonly onClose?: () => void;
}) {
  const data = useChartData();
  const [page, setPage] = useState(0);
  const [columnPage, setColumnPage] = useState(0);
  const rowCount = data?.rowCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(rowCount / tableRows));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * tableRows;
  const end = Math.min(rowCount, start + tableRows);
  const firstRow = rowCount === 0 ? 0 : start + 1;
  const all = data?.fields ?? [];
  const columnPageCount = Math.max(1, Math.ceil(all.length / tableColumns));
  const currentColumnPage = Math.min(columnPage, columnPageCount - 1);
  const columnStart = currentColumnPage * tableColumns;
  const fields = all.slice(columnStart, columnStart + tableColumns);
  const fieldRange = `${columnStart + 1}–${columnStart + fields.length} of ${all.length}`;

  return (
    <Panel
      data-slot="kvick-chart-data-table"
      label="Chart data"
      onClose={onClose}
      title={<>
        <strong>Chart data</strong>
        <div className="kvick-quiet">
          {data?.canReadValues ? `Rows ${firstRow}–${end} of ${rowCount}` : `${rowCount} observations`}
        </div>
      </>}
    >
      {!data?.canReadValues ? <div role="status" className="kvick-panel-body">{unavailable}</div> : <>
        <div className="kvick-panel-body kvick-table-box" tabIndex={0}>
          <table className="kvick-table">
            <caption>
              Chart data, rows {firstRow} through {end} of {rowCount}
              {columnPageCount > 1 && `, fields ${fieldRange}`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Row</th>
                {fields.map(({ id }) => <th key={id} scope="col">{id}</th>)}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: Math.max(0, end - start) }, (_, offset) => {
                const row = start + offset;
                return (
                  <tr key={row}>
                    <th scope="row">{row + 1}</th>
                    {fields.map(({ id }) => {
                      const value = data.getValue(id, row);
                      return <td key={id} className="kvick-value">{Number.isFinite(value) ? String(value) : "—"}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pages page={currentPage} count={pageCount} onChange={setPage}>Page {currentPage + 1} of {pageCount}</Pages>
        {columnPageCount > 1 && (
          <Pages page={currentColumnPage} count={columnPageCount} onChange={setColumnPage} suffix=" fields">Fields {fieldRange}</Pages>
        )}
      </>}
    </Panel>
  );
}

export type SeriesVisibility = Readonly<Record<string, boolean>>;

/** A searchable list for charts with too many series for a legend. */
export function KvickChartSeriesPanel({ saved, onSavedChange, onClose }: {
  /** What was visible before the first series was isolated. The chart keeps it while the panel is closed. */
  readonly saved: SeriesVisibility | undefined;
  readonly onSavedChange: (saved: SeriesVisibility | undefined) => void;
  readonly onClose?: () => void;
}) {
  const chart = useKvickChartInstance();
  const styles = useChartSeries();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  // On a phone, the focus would open the keyboard over the list.
  const [typing] = useState(() => !globalThis.matchMedia?.("(pointer: coarse)").matches);
  const order = chart.model.seriesOrder;
  const label = (id: string) => styles[id]?.label ?? id;
  const wanted = query.toLocaleLowerCase();
  const matches = order.filter((id) => `${id} ${label(id)}`.toLocaleLowerCase().includes(wanted));
  const pageCount = Math.max(1, Math.ceil(matches.length / listedSeries));
  const currentPage = Math.min(page, pageCount - 1);
  const setAll = (ids: readonly string[], visible: (id: string) => boolean): SeriesVisibility =>
    Object.fromEntries(ids.map((id) => [id, visible(id)]));

  async function apply(next: SeriesVisibility): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    try {
      const result = await chart.batch((tx) => {
        for (const id of order) if (id in next) tx.setSeriesVisible(id, next[id]!);
      });
      setFailed(result.status !== "applied");
      return result.status === "applied";
    } finally {
      setPending(false);
    }
  }
  async function isolate(id: string) {
    const before = chart.atoms.seriesVisibility.get();
    if (await apply(setAll(order, (other) => other === id)) && !saved) onSavedChange(setAll(order, (other) => before[other] ?? true));
  }

  return (
    <Panel onClose={onClose} label="Chart series" title={<strong>Series</strong>} closeLabel="Close series" initialFocus={typing ? search : undefined}>
      <input
        ref={search}
        type="search"
        aria-label="Search series"
        placeholder="Find a series…"
        className="kvick-search"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setPage(0); }}
      />
      <div className="kvick-actions">
        <button type="button" className="kvick-button" disabled={pending || !matches.length} onClick={() => void apply(setAll(matches, () => true))}>Show matches</button>
        <button type="button" className="kvick-button" disabled={pending || !matches.length} onClick={() => void apply(setAll(matches, () => false))}>Hide matches</button>
        <button type="button" className="kvick-button" disabled={pending || !saved} onClick={async () => { if (saved && await apply(saved)) onSavedChange(undefined); }}>Restore visibility</button>
      </div>
      <Chart.Subscribe source={chart.atoms.seriesVisibility}>
        {(visibility) => (
          <ul className="kvick-panel-body kvick-series-list">
            {matches.slice(currentPage * listedSeries, (currentPage + 1) * listedSeries).map((id) => (
              <li key={id} className="kvick-between">
                <label>
                  <input type="checkbox" checked={visibility[id] ?? true} disabled={pending} onChange={(event) => void apply({ [id]: event.target.checked })} />
                  <span>{label(id)}</span>
                </label>
                <button type="button" className="kvick-button" disabled={pending} aria-label={`Isolate ${label(id)}`} onClick={() => void isolate(id)}>Isolate</button>
              </li>
            ))}
            {!matches.length && <li>No matching series.</li>}
          </ul>
        )}
      </Chart.Subscribe>
      <div role="status" className="kvick-quiet">
        {failed ? "Visibility could not be updated. Try again." : `${matches.length} matching series`}
      </div>
      <Pages page={currentPage} count={pageCount} onChange={setPage} suffix=" series">Page {currentPage + 1} of {pageCount}</Pages>
    </Panel>
  );
}
