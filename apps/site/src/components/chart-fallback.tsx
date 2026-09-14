import { Activity } from "lucide-react";

export function ChartFallback({ label = "Preparing interactive chart" }: { readonly label?: string }) {
  return (
    <div
      aria-label={label}
      className="grid h-full min-h-72 place-items-center overflow-hidden rounded-[inherit] bg-muted"
      role="status"
    >
      <div className="grid justify-items-center gap-3 text-sm text-muted-foreground">
        <Activity className="size-5 animate-pulse text-primary" />
        <span>{label}</span>
      </div>
    </div>
  );
}
