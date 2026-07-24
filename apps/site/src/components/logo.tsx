import type { SVGProps } from "react";

export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" {...props}>
      <rect fill="#0f172a" height="32" rx="9" width="32" />
      <path
        d="M6.5 21.5 11 17l3.5 2.8 5.2-8.3 5.8 3.7"
        fill="none"
        stroke="#5eead4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.6"
      />
      <circle cx="19.7" cy="11.5" fill="#fb923c" r="2.1" />
    </svg>
  );
}
