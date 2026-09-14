import { sitePath } from "../lib/shared";
import { useEffect, useState } from "react";

export function PageActions({ markdownUrl }: { markdownUrl: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  async function copyPage() {
    setPending(true);
    try {
      const response = await fetch(sitePath(markdownUrl));
      if (!response.ok) throw new Error("Page unavailable");
      await navigator.clipboard.writeText(await response.text());
      setStatus("Page copied");
    } catch { setStatus("Could not copy. Open Markdown to copy the text."); }
    finally { setPending(false); }
  }
  return <div className="docs-plate-actions">
    <button type="button" className="docs-chip" disabled={pending || !ready} onClick={() => void copyPage()}>{pending ? "Copying…" : "Copy page"}</button>
    <a className="docs-chip" href={sitePath(markdownUrl)}>View as Markdown</a>
    <span role="status" className="docs-plate-status">{status}</span>
  </div>;
}
