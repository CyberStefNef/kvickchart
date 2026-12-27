import { toggleTheme } from "./theme.ts";

type Entry = { readonly page: string; readonly title: string; readonly url: string; readonly text: string };

const base = document.body.dataset.base ?? "/";

/** Adds the controls that need JavaScript: theme, copy buttons, search, and TOC highlight. */
export function startPage(): void {
  const theme = document.querySelector<HTMLButtonElement>("[data-theme-toggle]")!;
  theme.hidden = false;
  theme.addEventListener("click", toggleTheme);
  for (const code of document.querySelectorAll<HTMLElement>(".code")) addCopyButton(code);
  startSearch(document.querySelector<HTMLButtonElement>("[data-search-open]")!);
  startTocSpy();
}

function addCopyButton(code: HTMLElement): void {
  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "copy ml-auto rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground";
  button.textContent = "Copy";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.querySelector("pre")!.innerText);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
    setTimeout(() => (button.textContent = "Copy"), 1600);
  });
  code.querySelector(".code-bar")!.append(button);
}

function startTocSpy(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>("[data-toc-link]")];
  if (!links.length) return;
  const targets = links
    .map((link) => ({ link, el: document.getElementById(link.hash.slice(1)) }))
    .filter((item): item is { link: HTMLAnchorElement; el: HTMLElement } => item.el !== null);
  const activate = (id: string) => {
    for (const { link } of targets) {
      const current = link.hash.slice(1) === id;
      link.classList.toggle("text-brand", current);
      link.classList.toggle("font-medium", current);
      link.classList.toggle("text-muted-foreground", !current);
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      if (visible) activate(visible.target.id);
    },
    { rootMargin: "-80px 0px -70% 0px" },
  );
  for (const { el } of targets) observer.observe(el);
}

function startSearch(open: HTMLButtonElement): void {
  const dialog = document.createElement("dialog");
  dialog.className =
    "search mx-auto mt-[12vh] max-h-[72vh] w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl";
  dialog.setAttribute("aria-label", "Search the documentation");
  dialog.innerHTML = `<form method="dialog" class="sticky top-0 flex items-center border-b border-border bg-surface"><input type="search" aria-label="Search" placeholder="Search documentation…" autocomplete="off" autofocus class="min-w-0 flex-1 bg-transparent px-4 py-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"><button class="px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">Close</button></form><ol class="max-h-[55vh] overflow-y-auto p-2"></ol><p role="status" class="px-4 pb-3.5 text-sm text-muted-foreground empty:hidden"></p>`;
  document.body.append(dialog);
  const input = dialog.querySelector("input")!;
  const results = dialog.querySelector("ol")!;
  const status = dialog.querySelector("p")!;
  let entries: readonly Entry[] | undefined;

  async function show() {
    dialog.showModal();
    input.select();
    if (entries) return;
    try {
      entries = (await (await fetch(`${base}search.json`)).json()) as Entry[];
      update();
    } catch {
      status.textContent = "Search could not be loaded.";
    }
  }
  function update() {
    if (!entries) return;
    const query = input.value.trim();
    const matches = query ? search(entries, query) : [];
    results.replaceChildren(...matches.map((entry) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = base + entry.url;
      link.className = "block rounded-lg px-3 py-2 transition-colors hover:bg-muted focus:bg-muted focus:outline-none";
      const title = document.createElement("strong");
      title.className = "block truncate text-sm font-semibold text-foreground";
      title.textContent = entry.title;
      const page = document.createElement("span");
      page.className = "mt-0.5 block truncate text-xs text-muted-foreground";
      page.textContent = entry.title === entry.page ? entry.text : `${entry.page} — ${entry.text}`;
      link.append(title, page);
      item.append(link);
      return item;
    }));
    status.textContent = query && !matches.length ? `Nothing found for “${query}”.` : "";
  }

  open.hidden = false;
  open.addEventListener("click", () => void show());
  document.addEventListener("keydown", (event) => {
    const typing = event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable], canvas");
    const shortcut = (event.key === "/" && !typing) || (event.key === "k" && (event.metaKey || event.ctrlKey));
    if (!shortcut || dialog.open) return;
    event.preventDefault();
    void show();
  });
  input.addEventListener("input", update);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || (event.target as Element).closest("a")) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      results.querySelector("a")?.click();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const stops = [input, ...results.querySelectorAll("a")];
    const index = stops.indexOf(document.activeElement as HTMLAnchorElement);
    stops[Math.min(stops.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))].focus();
  });
}

function search(entries: readonly Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/);
  return entries
    .map((entry) => {
      const title = entry.title.toLowerCase();
      const text = `${entry.page} ${entry.text}`.toLowerCase();
      let score = title === words.join(" ") ? 20 : 0;
      for (const word of words) {
        if (title.startsWith(word)) score += 10;
        else if (title.includes(word)) score += 6;
        else if (text.includes(word)) score += 1;
        else return { entry, score: 0 };
      }
      return { entry, score: entry.url.startsWith("docs/api/") ? score - 0.5 : score + 2 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ entry }) => entry);
}
