import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import { Logo } from "./logo";

const navigation = [
  { label: "Features", to: "/features" },
  { label: "Examples", to: "/examples" },
  { label: "Docs", to: "/docs" },
] as const;

export function SiteHeader({ className }: { readonly className?: string }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-50 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl",
        className,
      )}
    >
      <div className="site-container flex h-16 items-center justify-between gap-6">
        <Link aria-label="KvickChart home" className="flex items-center gap-2.5" to="/">
          <Logo className="size-8" />
          <span className="font-semibold tracking-[-0.02em] text-slate-950">KvickChart</span>
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-1 sm:flex">
          {navigation.map((item) => (
            <a
              className="rounded-full px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950"
              href={item.to}
              key={item.to}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <a
          className="button button-dark hidden sm:inline-flex"
          href="/docs/getting-started"
        >
          Get started
          <ArrowUpRight className="size-4" />
        </a>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-slate-950 text-slate-300">
      <div className="site-container grid gap-8 py-12 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="max-w-xl">
          <div className="flex items-center gap-2.5 text-white">
            <Logo className="size-8" />
            <span className="font-semibold">KvickChart</span>
          </div>
          <p className="mt-4 text-sm leading-6 text-slate-400">
            An open-source Rust and WebAssembly chart engine for interactive browser analysis.
          </p>
        </div>
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {navigation.map((item) => (
            <a className="hover:text-white" href={item.to} key={item.to}>
              {item.label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}

export function ProductPage({ children }: { readonly children: ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-slate-950">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

export function PageIntro({
  eyebrow,
  title,
  description,
}: {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
}) {
  return (
    <div className="site-container py-16 sm:py-24">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-5 max-w-4xl text-balance text-4xl font-semibold tracking-[-0.045em] sm:text-6xl">
        {title}
      </h1>
      <p className="mt-6 max-w-2xl text-pretty text-lg leading-8 text-slate-600">{description}</p>
    </div>
  );
}
