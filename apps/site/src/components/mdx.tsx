import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import {
  createElement,
  isValidElement,
  type ComponentProps,
  type ElementType,
  type ReactNode,
} from "react";

import { DocsSectionExample } from "./docs-example";

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    ...components,
  };
}

export const useMDXComponents = getMDXComponents;

export function getDocsMDXComponents(docsPath: string): MDXComponents {
  const components = getMDXComponents();
  const H2 = (components.h2 ?? "h2") as ElementType;
  const H3 = (components.h3 ?? "h3") as ElementType;

  return getMDXComponents({
    h2: createSectionHeading(H2, docsPath),
    h3: createSectionHeading(H3, docsPath),
  });
}

function createSectionHeading(Heading: ElementType, docsPath: string) {
  return function SectionHeading(props: ComponentProps<"h2">) {
    const heading = textFromNode(props.children) || humanizeId(props.id);

    return (
      <>
        {createElement(Heading, props)}
        <DocsSectionExample docsPath={docsPath} heading={heading} />
      </>
    );
  };
}

function textFromNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join("");
  if (isValidElement<{ readonly children?: ReactNode }>(node)) {
    return textFromNode(node.props.children);
  }
  return "";
}

function humanizeId(id?: string) {
  if (!id) return "Section";
  return id
    .split("-")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
