import { sitePath } from "../lib/shared";
import type { MDXComponents } from "mdx/types";
import type { ComponentProps, ReactNode } from "react";

import { CodeBlock } from "./code-block";
import { Live } from "./live";
import { ChartCatalog, ChartExample, RegistryInstall } from "./registry-examples";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

/**
 * Headings carry two field-guide devices: an aria-hidden section index that
 * counts h2s down the plate, and a "§" anchor that hangs in the left margin
 * and only inks in on hover, so the reading column keeps its measured edge.
 */
function heading(Tag: "h1" | "h2" | "h3" | "h4") {
  return function Heading({ children, id, ...props }: ComponentProps<"h2">) {
    return (
      <Tag id={id} {...props}>
        {Tag === "h2" ? <span aria-hidden="true" className="docs-h2-index" /> : null}
        {children}
        {id ? (
          <a aria-label={`Link to “${textOf(children)}”`} className="docs-anchor" href={`#${id}`}>
            <span aria-hidden="true">§</span>
          </a>
        ) : null}
      </Tag>
    );
  };
}

const calloutLabel = { note: "Note", tip: "Field note", warning: "Caution" } as const;

export function Callout({
  children,
  title,
  type = "note",
}: {
  readonly children: ReactNode;
  readonly title?: string;
  readonly type?: "note" | "warning" | "tip";
}) {
  return (
    <aside className="docs-note" data-kind={type}>
      <p className="docs-note-label">
        <span className="signal-dot" aria-hidden="true" />
        {title ?? calloutLabel[type]}
      </p>
      <div className="docs-note-body">{children}</div>
    </aside>
  );
}

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    a: ({ href, ...props }) => <a {...props} href={href ? sitePath(href) : href} />,
    h1: heading("h1"),
    h2: heading("h2"),
    h3: heading("h3"),
    h4: heading("h4"),
    code: (props) => <code className="docs-code-inline" {...props} />,
    pre: CodeBlock,
    table: (props) => (
      <div className="docs-table-frame docs-scroll">
        <table className="docs-table" {...props} />
      </div>
    ),
    Callout,
    Live,
    ChartCatalog,
    ChartExample,
    RegistryInstall,
    ...components,
  };
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
