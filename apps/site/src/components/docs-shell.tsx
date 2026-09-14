import { sitePath, routePath } from "../lib/shared";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import type { Node, Root } from "fumadocs-core/page-tree";
import { useDocsSearch } from "fumadocs-core/search/client";
import { Moon, Search, Sun, Menu } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "./logo";
import { useTheme } from "./theme-provider";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

type TocEntry = { readonly depth: number; readonly title: ReactNode; readonly url: string };
const sections = [
  { id: "start", number: "01", label: "Get started", path: "start/overview" },
  { id: "components", number: "02", label: "Charts", path: "components" },
  { id: "guides", number: "03", label: "Guides", path: "data/inputs" },
  { id: "api", number: "04", label: "API", path: "api" },
] as const;

function sectionFor(path: string) {
  return path.startsWith("/docs/start") ? "start" : path.startsWith("/docs/components") ? "components" : path.startsWith("/docs/api") ? "api" : "guides";
}

function pagesIn(nodes: Node[]): { name: ReactNode; url: string }[] {
  return nodes.flatMap(node => node.type === "page" ? [node] : node.type === "folder" ? [...(node.index ? [node.index] : []), ...pagesIn(node.children)] : []);
}

/** The marketing shell keeps a conventional masthead; the console is for docs. */
export function SiteHeader() {
  const { theme, setTheme } = useTheme();
  return (
    <header className="site-masthead">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:bg-card focus:p-2">Skip to content</a>
      <Link aria-label="KvickChart home" className="site-mark" to="/">
        <Logo className="size-7" />
        <span className="site-wordmark">KvickChart</span>
      </Link>
      <span className="site-edition hidden sm:inline">Alpha</span>
      <div className="site-masthead-actions">
        <Link className="site-link" params={{ _splat: "start/overview" }} to="/docs/$">Docs</Link>
        <a className="site-link site-link-desktop" href="https://github.com/CyberStefNef/kvickchart" rel="noreferrer" target="_blank">GitHub</a>
        <ThemeButton setTheme={setTheme} theme={theme} />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-colophon">
      <div className="site-colophon-inner">
        <div className="site-colophon-mark">
          <Logo className="size-7" />
          <span>KvickChart</span>
        </div>
        <p>An open-source Rust and WebAssembly chart engine for browser analysis.</p>
        <div className="site-colophon-links">
          <a href="https://github.com/CyberStefNef/kvickchart" rel="noreferrer" target="_blank">Source</a>
          <a href={sitePath("/llms.txt")}>Agent index</a>
          <a href={sitePath("/llms-full.txt")}>Full text</a>
        </div>
        <p className="site-colophon-rule" aria-hidden="true">MIT · Rust + WebAssembly · Rendered on canvas</p>
      </div>
    </footer>
  );
}

export function ProductPage({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}

function ThemeButton({ theme, setTheme }: { readonly theme: string; readonly setTheme: (value: "light" | "dark") => void }) {
  return (
    <button
      aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}
      className="console-icon-button"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      type="button"
    >
      {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
    </button>
  );
}

/**
 * Reports how far the reader is through the document as a 0–1 custom property,
 * which the readout strip draws as a one-value bar chart.
 */
function useScrollProgress() {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => {
      const travel = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = travel > 0 ? Math.min(1, Math.max(0, window.scrollY / travel)) : 0;
      target.current?.style.setProperty("--scroll", ratio.toFixed(4));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return target;
}

export function DocsShell({ children, toc, tree }: { readonly children: ReactNode; readonly toc: readonly TocEntry[]; readonly tree: Root }) {
  const pathname = useRouterState({ select: state => routePath(state.location.pathname) });
  const { theme, setTheme } = useTheme();
  const section = sections.find(item => item.id === sectionFor(pathname)) ?? sections[0];
  const index = useRef<HTMLElement>(null);
  const meter = useScrollProgress();
  useEffect(() => {
    const container = index.current;
    const active = container?.querySelector('[aria-current="page"]');
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom) container.scrollTop += row.top - bounds.top - 60;
  }, [pathname]);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const nodes = tree.children.filter(node => {
    const url = node.type === "page" ? node.url : node.type === "folder" ? (node.index?.url ?? pagesIn(node.children)[0]?.url) : undefined;
    return url && sectionFor(url) === section.id;
  });
  const pages = pagesIn(nodes);
  const position = pages.findIndex(page => page.url === pathname);

  const chapters = <nav aria-label="Documentation sections" className="console-chapters">
    {sections.map(item => <Link key={item.id} to="/docs/$" params={{ _splat: item.path }} aria-current={section.id === item.id ? "true" : undefined}>
      <span aria-hidden="true">{item.number}</span>{item.label}
    </Link>)}
  </nav>;

  const navigation = <nav aria-label="Documentation navigation" className="console-index" ref={index}>
    {nodes.map((node, i) => {
      const entries = pagesIn([node]);
      return <div className="console-index-group" key={i}>
        {node.type === "folder" && <p className="console-index-label">{node.name}<span aria-hidden="true">{String(entries.length).padStart(2, "0")}</span></p>}
        {entries.map(page => <Link key={page.url} to={page.url} activeOptions={{ exact: true }}
          aria-current={pathname === page.url ? "page" : undefined} className="console-index-entry">{page.name}</Link>)}
      </div>;
    })}
    <div className="console-index-group">
      <p className="console-index-label">Appendix</p>
      <Link to="/docs/$" params={{ _splat: "start/agents" }} className="console-index-entry">For AI agents</Link>
    </div>
  </nav>;

  return <div className="console">
    <aside className="console-rail">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:bg-card focus:p-2">Skip to content</a>
      <Link aria-label="KvickChart home" className="console-brand" to="/">
        <Logo className="size-7" />
        <b>KvickChart</b>
        <i aria-hidden="true">Docs</i>
      </Link>
      <SearchButton className="console-search" />
      {chapters}
      {navigation}
      <div className="console-rail-foot">
        <a href="https://github.com/CyberStefNef/kvickchart" rel="noreferrer" target="_blank">GitHub</a>
        <a href={sitePath("/llms.txt")}>Agents</a>
        <ThemeButton setTheme={setTheme} theme={theme} />
      </div>
    </aside>

    <div className="console-main">
      <div className="console-topbar">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <button aria-label="Open documentation menu" className="console-icon-button" type="button"><Menu size={15} /></button>
          </SheetTrigger>
          <SheetContent side="left" className="console-drawer">
            <SheetTitle className="console-brand"><Logo className="size-6" /><b>KvickChart</b></SheetTitle>
            {chapters}
            {navigation}
          </SheetContent>
        </Sheet>
        <Link aria-label="KvickChart home" className="site-mark" to="/"><span className="site-wordmark">KvickChart</span></Link>
        <SearchButton className="console-search-compact" />
        <ThemeButton setTheme={setTheme} theme={theme} />
      </div>

      <div className="console-readout" ref={meter}>
        <p className="console-readout-crumb">{section.label} <span aria-hidden="true">/</span> <b>{position >= 0 ? pages[position].name : "Index"}</b></p>
        {position >= 0 && <p className="console-readout-count" aria-hidden="true"><b>{String(position + 1).padStart(2, "0")}</b> / {String(pages.length).padStart(2, "0")}</p>}
        <span aria-hidden="true" className="console-meter" />
      </div>

      <main id="main-content" tabIndex={-1} className="console-page @container/docs">
        {children}
        {toc.length > 0 && <details className="docs-toc-inline"><summary>On this page</summary><PageToc toc={toc} /></details>}
        {position >= 0 && <nav aria-label="Previous and next pages" className="docs-plate-nav">
          <div>{pages[position - 1] && <Link to={pages[position - 1].url} className="docs-plate-step" data-direction="previous"><span>← Previous</span>{pages[position - 1].name}</Link>}</div>
          <div>{pages[position + 1] && <Link to={pages[position + 1].url} className="docs-plate-step" data-direction="next"><span>Next →</span>{pages[position + 1].name}</Link>}</div>
        </nav>}
      </main>
    </div>

    {toc.length > 0 && <nav aria-label="On this page" className="console-axis">
      <p className="console-axis-label">On this page</p>
      <PageToc toc={toc} />
      <div className="console-axis-foot"><a href={sitePath("/llms.txt")}>Agent index</a><a href={sitePath("/llms-full.txt")}>Full text</a></div>
    </nav>}
  </div>;
}

/** The heading list, plotted as ticks on an axis. */
function PageToc({ toc }: { readonly toc: readonly TocEntry[] }) {
  const [active, setActive] = useState(toc[0]?.url);
  useEffect(() => {
    setActive(toc[0]?.url);
    const observer = new IntersectionObserver(entries => {
      const visible = entries.find(entry => entry.isIntersecting);
      if (visible) setActive(`#${visible.target.id}`);
    }, { rootMargin: "-15% 0px -70%" });
    toc.forEach(item => { const heading = document.getElementById(item.url.slice(1)); if (heading) observer.observe(heading); });
    return () => observer.disconnect();
  }, [toc]);
  return <ul className="console-axis-track">{toc.map(item => <li key={item.url} data-depth={Math.min(3, Math.max(1, item.depth - 1))}>
    <a href={item.url} aria-current={active === item.url ? "location" : undefined}>{item.title}</a>
  </li>)}</ul>;
}

/** Orama returns match highlights as `<mark>` markup; render it as plain text. */
function plainText(value: string) {
  return value.replace(/<[^>]+>/g, "");
}

function SearchButton({ className }: { readonly className: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <>
      <button aria-label="Search documentation" className={className} onClick={() => setOpen(true)} type="button">
        <Search size={13} />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden sm:inline">⌘K</kbd>
      </button>
      {open ? <SearchDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SearchDialog({ onClose }: { readonly onClose: () => void }) {
  const navigate = useNavigate();
  const { search, setSearch, query } = useDocsSearch({ type: "static", from: sitePath("/api/search") });
  const results = query.data === "empty" || !query.data ? [] : query.data;

  return (
    <CommandDialog
      description="Search the documentation"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
      title="Search documentation"
    >
      {/* The Orama index already ranked these, so cmdk must not filter again. */}
      <Command shouldFilter={false}>
        <CommandInput
          onValueChange={setSearch}
          placeholder="Search documentation…"
          value={search}
        />
        <CommandList>
          {query.isLoading ? null : (
            <CommandEmpty>
              {search ? `No results for “${search}”.` : "Type to search the documentation."}
            </CommandEmpty>
          )}
          {results.length > 0 ? (
            <CommandGroup heading="Pages">
              {results.map((result) => (
                <CommandItem
                  key={result.id}
                  onSelect={() => {
                    onClose();
                    void navigate({ to: result.url });
                  }}
                  value={result.id}
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{plainText(result.content)}</span>
                    {result.breadcrumbs?.length ? (
                      <span className="text-muted-foreground truncate text-xs">
                        {result.breadcrumbs.join(" / ")}
                      </span>
                    ) : null}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
