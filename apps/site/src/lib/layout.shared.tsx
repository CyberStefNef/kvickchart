import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { Logo } from "../components/logo";

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="flex items-center gap-2 font-semibold">
          <Logo className="size-6" />
          KvickChart
        </span>
      ),
    },
    links: [
      { text: "Features", url: "/features" },
      { text: "Examples", url: "/examples" },
      { text: "Documentation", url: "/docs", active: "nested-url" },
    ],
  };
}
