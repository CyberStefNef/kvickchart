/** Generate telemetry off-thread and transfer the columns to the page. */
import { buildTelemetry, type TelemetryColumns } from "./home-telemetry";

export type TelemetryRequest = { readonly samples: number; readonly offsetSeconds?: number };
export type TelemetryResponse = { readonly columns: TelemetryColumns };

/** The site's lib does not include the worker globals, so name the two used here. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<TelemetryRequest>) => void) | null;
  postMessage: (message: TelemetryResponse, transfer: readonly ArrayBufferLike[]) => void;
};

scope.onmessage = (event: MessageEvent<TelemetryRequest>) => {
  const columns = buildTelemetry(event.data.samples, 1, event.data.offsetSeconds ?? 0);
  const response: TelemetryResponse = { columns };
  // Transferred, not copied: the columns leave this thread outright.
  scope.postMessage(response, Object.values(columns).map((column) => column.buffer));
};
