export type Theme = "light" | "dark";
const key = "kvickchart-theme";
const root = document.documentElement;

export const currentTheme = (): Theme => (root.classList.contains("dark") ? "dark" : "light");

export function toggleTheme(): void {
  const next = currentTheme() === "dark" ? "light" : "dark";
  root.classList.toggle("dark", next === "dark");
  try {
    localStorage.setItem(key, next);
  } catch {
    // Private windows can refuse storage. The choice then lasts for this page.
  }
}

/** Calls back when the theme changes, for `useSyncExternalStore`. */
export function watchTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
