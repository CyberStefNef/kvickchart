"use client";

import { Check, Copy } from "lucide-react";
import { type ComponentProps, useRef, useState } from "react";

import { cn } from "../lib/utils";

/**
 * A code specimen: hairline plate, mono slug for the language, and a copy
 * affordance that stays quiet until the reader is over the block. Shiki owns
 * the token colours (via `--shiki-light` / `--shiki-dark`, mapped in `app.css`).
 */
export function CodeBlock({
  children,
  className,
  "data-lang": lang,
  ...props
}: ComponentProps<"pre"> & { readonly "data-lang"?: string }) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(pre.current?.textContent ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <figure className="docs-specimen">
      <figcaption>
        <span className="docs-specimen-lang">{lang ?? "code"}</span>
        <button aria-label="Copy code" className="docs-specimen-copy" onClick={copy} type="button">
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </figcaption>
      <pre className={cn("docs-scroll", className)} ref={pre} {...props}>
        {children}
      </pre>
    </figure>
  );
}
