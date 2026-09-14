import { ClientOnly } from "@tanstack/react-router";
import { useShiki } from "fumadocs-core/highlight/client";
import { Check, Copy, RotateCcw } from "lucide-react";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { cn } from "../lib/utils";
import { docsFrameworks, useDocsFramework, type DocsFramework } from "../live/framework-context";
import { liveExamples, type LiveExample, type LiveExampleId } from "../live/registry";
import { useTheme } from "./theme-provider";
import { LivePlayground } from "./live-playground";
import { ChartFallback } from "./chart-fallback";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./ui/resizable";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

/** Preview controls also select the API shown in the copyable example. */
export function Live({ example }: { readonly example: LiveExampleId }) {
  const spec: LiveExample = liveExamples[example];
  const { theme } = useTheme();
  const { framework, adapterReady, setFramework } = useDocsFramework();
  const [editing, setEditing] = useState(false);
  const [state, setState] = useState<Record<string, string>>({ ...spec.initial });
  const [copied, setCopied] = useState(false);
  const [revision, setRevision] = useState(0);

  const code = spec.code(adapterReady ? framework : "javascript", state);
  const previous = useRef(code);

  const lines = useMemo(() => {
    const next = code.split("\n");
    const before = previous.current.split("\n");
    previous.current = code;
    return next.map((text, index) => ({ text, changed: revision > 0 && before[index] !== text }));
  }, [code, revision]);

  const update = (prop: string, value: string) => {
    setState((current) => ({ ...current, [prop]: value }));
    setRevision((current) => current + 1);
  };

  const reset = () => {
    setState({ ...spec.initial });
    setRevision((current) => current + 1);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const Component = spec.component;
  const dirty = spec.controls.some((control) => state[control.prop] !== spec.initial[control.prop]);

  const preview = (
    <div className="flex h-full min-w-0 flex-col">
      <Suspense fallback={<ChartFallback label={`Loading ${spec.title}`} />}>
        <ClientOnly fallback={<ChartFallback label={`Preparing ${spec.title}`} />}>
          <Component {...state} theme={theme} compact />
        </ClientOnly>
      </Suspense>
    </div>
  );

  const snippet = (
    <div className="bg-muted/30 flex h-full min-w-0 flex-col" data-live-code>
      <p className="border-b px-3 py-2 text-xs text-muted-foreground">
        {example === "first-chart" ? "Complete source for this preview." : "Standalone API example. The preview uses separate demo data."}
        {framework === "javascript" ? " Core code creates chart state; it does not mount a canvas." : ""}
      </p>
      {adapterReady ? null : (
        <Alert className="rounded-none border-x-0 border-t-0">
          <AlertDescription>
            No {framework} adapter is available. This example shows the TypeScript core;
            the preview uses React.
          </AlertDescription>
        </Alert>
      )}

      {/* The snippet must never set the card's height: side by side it fills
          whatever the chart panel measures and scrolls inside that. */}
      <div className="relative max-h-[26rem] min-h-0 flex-1 overflow-auto">
        <div className="docs-scroll h-full overflow-auto">
          <ClientOnly fallback={<PlainCode lines={lines} revision={revision} />}>
            <Suspense fallback={<PlainCode lines={lines} revision={revision} />}>
              <HighlightedCode
                changed={lines.map((line) => line.changed)}
                code={code}
                lang={codeLanguage(adapterReady ? framework : "javascript")}
              />
            </Suspense>
          </ClientOnly>
        </div>
      </div>
    </div>
  );

  if (editing) return <div className="docs-breakout my-8" data-live-example={example}>
    <div className="mb-3 flex items-center justify-between text-xs"><span>{spec.title} · Editable React example</span><button onClick={() => setEditing(false)}>Back to guided example</button></div>
    <ClientOnly><LivePlayground initialCode={spec.code("react", state)} title={`${example}.tsx`} /></ClientOnly>
  </div>;
  return (
    <Card
      className="docs-breakout my-10 gap-0 overflow-hidden py-0 shadow-sm"
      data-live-example={example}
    >
      <div className={`flex flex-wrap items-center gap-3 border-b px-3 py-1.5 ${example === "native-marks" ? "flex-wrap" : ""}`}>
        <span className="shrink-0 truncate text-sm font-medium">{spec.title}</span>
        <select aria-label="Example API" className="max-w-36 rounded border bg-background px-2 py-1 text-xs" value={framework} onChange={event => setFramework(event.target.value as DocsFramework)}>{docsFrameworks.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select>
        {spec.controls.map((control) => (
          <div className={example === "native-marks" ? "order-3 w-full pb-1" : "docs-scroll min-w-0 overflow-x-auto"} key={control.prop}>
            <ToggleGroup
              className={example === "native-marks" ? "flex-wrap justify-start" : undefined}
              aria-label={control.label}
              onValueChange={(value) => {
                if (value) update(control.prop, value);
              }}
              size="sm"
              type="single"
              value={state[control.prop] ?? ""}
              variant="outline"
            >
              {control.options.map((item) => (
                <ToggleGroupItem key={item.value} value={item.value}>
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit code</Button>
          <Button
            aria-label={copied ? "Code copied" : "Copy example code"}
            onClick={copy}
            size="icon-sm"
            title="Copy code"
            variant="ghost"
          >
            {copied ? <Check /> : <Copy />}
          </Button>
          {/* Always rendered, so revealing it cannot reflow the header. */}
          <Button
            aria-label="Reset the example"
            disabled={!dirty}
            onClick={reset}
            size="icon-sm"
            title="Reset"
            variant="ghost"
          >
            <RotateCcw />
          </Button>
        </div>
      </div>

      <Split code={snippet} preview={preview} />
    </Card>
  );
}

function Split({ code, preview }: { readonly code: ReactNode; readonly preview: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => setSide(entry.contentRect.width >= 1000));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={container}>
    {side ? <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel defaultSize="60%" minSize="35%">{preview}</ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="40%" minSize="20%">{code}</ResizablePanel>
    </ResizablePanelGroup> : <div className="flex flex-col">{preview}<div className="border-t">{code}</div></div>}
  </div>;
}

type CodeLine = { readonly text: string; readonly changed: boolean };

const codeShellClass = "docs-code-lines py-3 font-mono text-xs leading-relaxed";

/** The snippet is generated, so pick the dialect the reader is actually reading. */
function codeLanguage(framework: DocsFramework) {
  return framework === "react" ? "tsx" : "ts";
}

/**
 * Highlights generated code in the browser — unlike MDX code blocks, these
 * snippets only exist once the reader has picked a framework and controls, so
 * they cannot be highlighted at build time.
 */
function HighlightedCode({
  changed,
  code,
  lang,
}: {
  readonly changed: readonly boolean[];
  readonly code: string;
  readonly lang: string;
}) {
  return useShiki(
    code,
    {
      lang,
      themes: { light: "github-light", dark: "github-dark" },
      defaultColor: false,
      transformers: [
        {
          name: "kvickchart:changed-lines",
          line(node, line) {
            if (changed[line - 1]) this.addClassToHast(node, "line-changed");
          },
        },
      ],
      components: {
        pre: ({ className, ...props }: ComponentProps<"pre">) => (
          <pre className={cn(codeShellClass, className)} {...props} />
        ),
      },
    },
    [code, lang, changed.join("")],
  );
}

/** Shown while Shiki loads; same geometry, so highlighting does not shift lines. */
function PlainCode({
  lines,
  revision,
}: {
  readonly lines: readonly CodeLine[];
  readonly revision: number;
}) {
  return (
    <pre className={codeShellClass}>
      <code>
        {lines.map((line, index) => (
          <span className={cn("line", line.changed && "line-changed")} key={`${revision}-${index}`}>
            {line.text || " "}
          </span>
        ))}
      </code>
    </pre>
  );
}
