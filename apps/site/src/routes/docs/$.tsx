import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import browserCollections from "collections/browser";
import type { Root } from "fumadocs-core/page-tree";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import { Suspense } from "react";

import { DocsShell } from "../../components/docs-shell";
import { PageActions } from "../../components/page-actions";
import { getMDXComponents } from "../../components/mdx";
import { sitePath } from "../../lib/shared";
import { documentationData } from "../../lib/source";

export const Route = createFileRoute("/docs/$")({
  component: DocumentationPage,
  loader: async ({ params }) => {
    const slugs = params._splat?.split("/").filter(Boolean) ?? [];
    if (!slugs.length) throw redirect({ to: "/docs/$", params: { _splat: "start/overview" } });
    const data = await loadPage(slugs);
    await clientLoader.preload(data.path);
    return data;
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.title} · KvickChart docs` }, { name: "description", content: loaderData.description }] : [],
    links: loaderData ? [{ rel: "alternate", type: "text/markdown", href: sitePath(loaderData.markdownUrl), title: "Markdown documentation" }] : [],
  }),

});

let cachedData: Promise<Awaited<ReturnType<typeof documentationData>>> | undefined;
const loadData = createIsomorphicFn()
  .server(() => documentationData())
  .client(() => cachedData ??= fetch(sitePath("/api/docs-data.json")).then(async response => {
    if (!response.ok) throw new Error("Documentation unavailable");
    return response.json() as Promise<Awaited<ReturnType<typeof documentationData>>>;
  }).catch(error => { cachedData = undefined; throw error; }));

async function loadPage(slugs: string[]) {
  const data = await loadData();
  const page = data.pages[slugs.join("/")];
  if (!page) throw notFound();
  return { ...page, pageTree: data.pageTree };
}

const clientLoader = browserCollections.docs.createClientLoader({
  component(
    { toc, frontmatter, default: MDX },
    { docsPath, markdownUrl, pageTree }: {
      readonly docsPath: string;
      readonly markdownUrl: string;
      readonly pageTree: Root;
    },
  ) {
    return (
      <DocsShell toc={toc} tree={pageTree}>
        <article className="docs-prose" data-docs-path={docsPath}>
          <header className="docs-plate-header">
            <h1 className="scroll-m-32">{frontmatter.title}</h1>
            <p className="docs-lede">{frontmatter.description}</p>
            <PageActions markdownUrl={markdownUrl} />
          </header>
          <MDX components={getMDXComponents()} />
        </article>
      </DocsShell>
    );
  },
});

function DocumentationPage() {
  const { docsPath, path, pageTree, markdownUrl } = useFumadocsLoader(Route.useLoaderData());
  return (
    <Suspense>
      {clientLoader.useContent(path, { docsPath, markdownUrl, pageTree })}
    </Suspense>
  );
}
