import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type DocsFramework = "javascript" | "react";

/** APIs supported by the running examples. */
export const docsFrameworks = [
  { id: "react", label: "React", ready: true },
  { id: "javascript", label: "TypeScript core", ready: true },
] as const satisfies readonly {
  readonly id: DocsFramework;
  readonly label: string;
  readonly ready: boolean;
}[];

const storageKey = "kvickchart-docs-framework";

const FrameworkContext = createContext<{
  readonly framework: DocsFramework;
  /** False when the selected framework has no shipped adapter yet. */
  readonly adapterReady: boolean;
  readonly setFramework: (framework: DocsFramework) => void;
} | null>(null);

function isFramework(value: string | null): value is DocsFramework {
  return docsFrameworks.some((entry) => entry.id === value);
}

export function FrameworkProvider({ children }: { readonly children: ReactNode }) {
  const [framework, setFramework] = useState<DocsFramework>("react");

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (isFramework(saved)) setFramework(saved);
  }, []);

  const value = useMemo(
    () => ({
      framework,
      adapterReady: docsFrameworks.find((entry) => entry.id === framework)?.ready ?? false,
      setFramework: (next: DocsFramework) => {
        setFramework(next);
        localStorage.setItem(storageKey, next);
      },
    }),
    [framework],
  );

  return <FrameworkContext.Provider value={value}>{children}</FrameworkContext.Provider>;
}

export function useDocsFramework() {
  const value = useContext(FrameworkContext);
  if (!value) throw new Error("useDocsFramework must be used inside FrameworkProvider.");
  return value;
}
