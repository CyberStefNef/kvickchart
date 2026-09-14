import type { SVGProps } from "react";

/**
 * The field-guide mark: a plotted trace inside a ruled plate, drawn from the
 * theme tokens so it reads on paper and on ink without a second asset.
 */
export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" {...props}>
      <rect x="1.5" y="1.5" width="29" height="29" rx="2" stroke="var(--primary)" strokeOpacity=".45" />
      <path d="M1.5 11.5H30.5M1.5 21.5H30.5M11.5 1.5V30.5M21.5 1.5V30.5" stroke="var(--primary)" strokeOpacity=".15" />
      <path
        d="M5 23.5 11 20l4.4 3.1 6-11.4L27 15.5"
        stroke="var(--primary)"
        strokeLinecap="square"
        strokeLinejoin="miter"
        strokeWidth="2.4"
      />
      <circle cx="21.4" cy="11.7" r="2.6" fill="var(--signal-secondary)" />
    </svg>
  );
}
