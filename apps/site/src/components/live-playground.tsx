import { sitePath } from "../lib/shared";
import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { Copy, Download, Play, RotateCcw } from "lucide-react";
import { useTheme } from "./theme-provider";

const CodeEditor = lazy(() => import("./code-editor").then(module => ({ default: module.CodeEditor })));
type Compiled = { revision: number; code: string };

export function LivePlayground({ initialCode, title = "Chart.tsx", compact = false }: {
  initialCode: string; title?: string; compact?: boolean;
}) {
  const { theme } = useTheme();
  const panelId = useId();
  const [source, setSource] = useState(initialCode);
  const [mode, setMode] = useState("playground");
  const [automatic, setAutomatic] = useState(true);
  const [phase, setPhase] = useState("Preparing");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const worker = useRef<Worker>(null);
  const revision = useRef(0);
  const compiled = useRef<Compiled>(null);
  const frameReady = useRef(false);
  const current = useRef({ source, theme });
  current.current = { source, theme };
  const send = useCallback(() => {
    if (frameReady.current && compiled.current) frame.current?.contentWindow?.postMessage({ type: "kvick-playground", ...compiled.current, theme: current.current.theme }, window.location.origin);
  }, []);
  const run = useCallback(() => {
    if (!worker.current) return;
    setPhase("Compiling"); setError(""); setNotice("");
    worker.current.postMessage({ revision: ++revision.current, source: current.current.source });
  }, []);
  useEffect(() => {
    const compiler = new Worker(new URL("../playground/compiler.worker.ts", import.meta.url), { type: "module" });
    worker.current = compiler;
    compiler.onmessage = event => {
      if (event.data.revision !== revision.current) return;
      if (event.data.error) { setError(event.data.error); setPhase("Error"); return; }
      compiled.current = event.data;
      setPhase("Running"); send();
    };
    compiler.onerror = () => { setError("The compiler could not start. Reload the page to try again."); setPhase("Error"); };
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || event.data?.type !== "kvick-playground") return;
      if (event.data.ready) { frameReady.current = true; send(); return; }
      if (event.data.revision !== revision.current) return;
      if (event.data.error) { setError(event.data.error); setPhase("Error"); }
      else if (event.data.rendered) setPhase("Live");
    };
    window.addEventListener("message", receive);
    setReady(true);
    return () => { compiler.terminate(); worker.current = null; window.removeEventListener("message", receive); frameReady.current = false; };
  }, [run, send]);
  useEffect(() => {
    if (!automatic || !ready) return;
    const timer = window.setTimeout(run, 450);
    return () => window.clearTimeout(timer);
  }, [source, automatic, ready, run]);
  useEffect(() => { setSource(initialCode); }, [initialCode]);
  useEffect(() => {
    if (frameReady.current) frame.current?.contentWindow?.postMessage({ type: "kvick-playground", theme }, window.location.origin);
  }, [theme]);
  async function copy() {
    try { await navigator.clipboard.writeText(source); setNotice("Code copied"); }
    catch { setNotice("Select the code in the editor to copy it."); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([source], { type: "text/plain" }));
    const link = document.createElement("a"); link.href = url; link.download = title; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className={`live-playground ${compact ? "live-playground-compact" : ""}`} data-live-playground data-phase={phase}>
    <div className="playground-heading">
      <div role="tablist" aria-label="Example view" className="playground-tabs">
        {["playground", "preview", "source"].map(tab => <button key={tab} role="tab" id={`${panelId}-${tab}`} aria-controls={panelId} tabIndex={mode === tab ? 0 : -1} onKeyDown={event => { const tabs = ["playground", "preview", "source"]; const index = tabs.indexOf(tab); const next = event.key === "ArrowRight" ? (index + 1) % 3 : event.key === "ArrowLeft" ? (index + 2) % 3 : event.key === "Home" ? 0 : event.key === "End" ? 2 : -1; if (next >= 0) { event.preventDefault(); setMode(tabs[next]); document.getElementById(`${panelId}-${tabs[next]}`)?.focus(); } }} aria-selected={mode === tab} disabled={!ready} onClick={() => setMode(tab)}>{tab === "playground" ? "Code + preview" : tab === "preview" ? "Preview" : "Source"}</button>)}
      </div>
      <span className={`playground-status ${error ? "has-error" : ""}`} role="status"><i />{error ? "Check your code" : phase}</span>
    </div>
    <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${mode}`} className={`playground-panes mode-${mode}`}>
      <div className="playground-code" hidden={mode === "preview"}>
        <div className="playground-file"><span><b>TSX</b> {title}</span><div>
          <button aria-label="Copy playground code" title="Copy code" onClick={() => void copy()}><Copy size={14} /></button>
          <button aria-label="Download playground code" title="Download code" onClick={download}><Download size={14} /></button>
        </div></div>
        <Suspense fallback={<textarea className="editor-fallback" aria-label="Chart source code" value={source} onChange={event => setSource(event.target.value)} spellCheck={false} />}>
          <CodeEditor value={source} onChange={setSource} onRun={run} />
        </Suspense>
      </div>
      <div className="playground-preview" hidden={mode === "source"}>
        <div className="playground-file"><span>OUTPUT <span className="output-label">{theme === "dark" ? "Dark" : "Light"} canvas</span></span><span className="preview-axis-icon" aria-hidden="true">↗</span></div>
        <iframe ref={frame} src={sitePath("/playground")} title="Live chart preview" sandbox="allow-scripts allow-same-origin" loading="lazy" />
      </div>
    </div>
    {error && <div className="playground-error" role="alert"><strong>Couldn’t run this edit</strong><pre>{error}</pre></div>}
    <div className="playground-footer">
      <label><input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} /> Live updates</label>
      <span className="playground-hint">Edit data, styles, or JSX.</span>
      <span className="playground-notice" role="status">{notice}</span>
      <button className="playground-reset" disabled={!ready || source === initialCode} onClick={() => { setSource(initialCode); current.current.source = initialCode; run(); }}><RotateCcw size={13} /> Reset</button>
      <button className="playground-run" disabled={!ready} onClick={run}><Play size={13} /> Run <kbd>⌘ ↵</kbd></button>
    </div>
  </div>;
}
