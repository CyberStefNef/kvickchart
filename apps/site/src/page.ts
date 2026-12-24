import { toggleTheme } from "./theme.ts";

type Entry = { readonly page: string; readonly title: string; readonly url: string; readonly text: string };

const base = document.body.dataset.base ?? "/";

/** Adds the controls that need JavaScript: theme, copy buttons, and search. */
export function startPage(): void {
  const theme = document.querySelector<HTMLButtonElement>("[data-theme-toggle]")!;
  theme.hidden = false;
  theme.addEventListener("click", toggleTheme);
  for (const code of document.querySelectorAll<HTMLElement>(".code")) addCopyButton(code);
  startSearch(document.querySelector<HTMLButtonElement>("[data-search-open]")!);
}

function addCopyButton(code: HTMLElement): void {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy";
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
  code.append(button);
}

function startSearch(open: HTMLButtonElement): void {
  const dialog = document.createElement("dialog");
  dialog.className = "search";
  dialog.setAttribute("aria-label", "Search the documentation");
  dialog.innerHTML = `<form method="dialog"><input type="search" aria-label="Search" placeholder="Search the docs" autocomplete="off" autofocus><button>Close</button></form><ol></ol><p role="status"></p>`;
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
      const title = document.createElement("strong");
      title.textContent = entry.title;
      const page = document.createElement("span");
      page.textContent = entry.title === entry.page ? entry.text : `${entry.page} · ${entry.text}`;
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
    // A click on the backdrop, or on a result that only changes the hash.
    if (event.target === dialog || (event.target as Element).closest("a")) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      // A search field would only clear itself on the first press.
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

/** Every word must match. A match in the heading counts more than one in the text. */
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
      // Guides answer more questions than the API list does.
      return { entry, score: entry.url.startsWith("docs/api/") ? score - 0.5 : score + 2 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ entry }) => entry);
}
