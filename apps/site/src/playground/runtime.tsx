import * as React from "react";
import * as ReactDOM from "react-dom";
import * as JSX from "react/jsx-runtime";
import * as KvickChart from "@kvickchart/react";
import * as Core from "@kvickchart/core";
import * as Renderer from "@kvickchart/wasm-renderer";
import * as UI from "../../../../registry/default/ui/kvick-chart";
import * as Utils from "../lib/utils";
import * as FirstChart from "../examples/first-chart";

const blocks = import.meta.glob("../../../../registry/default/blocks/*.tsx", { eager: true });
const modules: Record<string, unknown> = {
  react: React, "react-dom": ReactDOM, "react/jsx-runtime": JSX,
  "@kvickchart/react": KvickChart, "@kvickchart/core": Core,
  "@kvickchart/wasm-renderer": Renderer, "@/components/ui/kvick-chart": UI,
  "@/lib/utils": Utils, "./first-chart": FirstChart,
  ...Object.fromEntries(Object.entries(blocks).map(([path, module]) => [`@/components/${path.split("/").at(-1)!.replace(/\.tsx$/, "")}`, module])),
};

type State = { Component?: React.ComponentType<{ theme?: "light" | "dark" }>; revision: number; theme: "light" | "dark" };
function report(data: object) { window.parent.postMessage({ type: "kvick-playground", ...data }, window.location.origin); }

class PreviewBoundary extends React.Component<{ revision: number; children: React.ReactNode }, { error?: string }> {
  state: { error?: string } = {};
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  componentDidCatch(error: Error) { report({ revision: this.props.revision, error: error.message }); }
  render() { return this.state.error ? <div className="runtime-error">The example couldn’t render. Correct the code to continue.</div> : this.props.children; }
}

/** Runs only code explicitly supplied by this page's editor, never code from a URL. */
export function PlaygroundRuntime() {
  const [state, setState] = React.useState<State>({ revision: 0, theme: "light" });
  React.useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.type !== "kvick-playground") return;
      const { code, revision, theme } = event.data;
      if (theme !== "light" && theme !== "dark") return;
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.style.colorScheme = theme;
      if (typeof code !== "string") { setState(current => ({ ...current, theme })); return; }
      try {
        const module = { exports: {} as Record<string, unknown> };
        const require = (name: string) => {
          if (!(name in modules)) throw new Error(`Import “${name}” is not available here. Use React, @kvickchart packages, or the installed chart components.`);
          return modules[name];
        };
        new Function("require", "module", "exports", code)(require, module, module.exports);
        const exports = module.exports;
        const Component = exports.default ?? exports.Example ?? exports.FirstChart ?? exports.MyChart ?? Object.entries(exports).find(([name, value]) => /^KvickChart/.test(name) && typeof value === "function")?.[1] ?? Object.values(exports).find(value => typeof value === "function");
        if (typeof Component !== "function") throw new Error("Export a React component (for example: export default function Example()).");
        setState({ Component: Component as State["Component"], revision, theme });
      } catch (error) { report({ revision, error: error instanceof Error ? error.message : String(error) }); }
    };
    window.addEventListener("message", receive);
    report({ ready: true });
    return () => window.removeEventListener("message", receive);
  }, []);
  React.useEffect(() => {
    if (!state.Component) return;
    const node = document.getElementById("runtime-preview");
    if (!node) return;
    const check = () => {
      if (node.querySelector('[data-render-status="rendered"]')) report({ revision: state.revision, rendered: true });
    };
    const observer = new MutationObserver(check);
    observer.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-render-status"] });
    check();
    return () => observer.disconnect();
  }, [state.Component, state.revision]);
  const Component = state.Component;
  return <div id="runtime-preview" className="runtime-preview">
    {Component ? <PreviewBoundary key={`${state.revision}-${state.theme}`} revision={state.revision}><Component theme={state.theme} /></PreviewBoundary> : <div className="runtime-wait">Preparing the canvas…</div>}
  </div>;
}
