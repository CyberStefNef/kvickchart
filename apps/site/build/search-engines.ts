import type { Page } from "./markdown.ts";

/**
 * What search engines need beside the pages. They look for each file at the root of the site, and
 * check the ones that prove who owns it again and again, so those have to stay.
 */

/** Anyone may read it: it only proves that a notice about changed pages comes from this site. */
const indexNowKey = "0d8f7b904c2d21be0f6987124de8fef1";

export function searchEngineFiles(siteUrl: string, paths: readonly string[]): Record<string, string> {
  const google = "googlebccd82bab4f8b261.html";
  return {
    "robots.txt": `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
    "sitemap.xml": `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `<url><loc>${siteUrl}/${path}</loc></url>`).join("\n")}
</urlset>
`,
    [`${indexNowKey}.txt`]: indexNowKey,
    [google]: `google-site-verification: ${google}`,
    "BingSiteAuth.xml": `<?xml version="1.0"?>\n<users>\n\t<user>EC81A58E7B9EBFFB683CE55939465FC9</user>\n</users>\n`,
  };
}

/** What the project is, in the vocabulary of schema.org. */
export function describeProject(siteUrl: string, repository: string, description: string): object {
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${siteUrl}/#website`, url: `${siteUrl}/`, name: "KvickChart" },
      {
        "@type": "SoftwareSourceCode",
        "@id": `${siteUrl}/#code`,
        name: "KvickChart",
        description,
        url: `${siteUrl}/`,
        image: `${siteUrl}/social.png`,
        codeRepository: repository,
        license: "https://opensource.org/license/mit",
        programmingLanguage: ["TypeScript", "Rust", "Python"],
        runtimePlatform: ["React", "WebAssembly", "Python"],
        sameAs: [
          repository,
          "https://www.npmjs.com/package/@kvickchart/react",
          "https://pypi.org/project/kvickchart/",
        ],
      },
    ],
  };
}

/** Where a page is, from the outside in. Search results show it instead of the address. */
export function describePlace(siteUrl: string, parents: readonly Page[], page: Page): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [...parents, page].map(({ title, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: path === "docs/" ? "Docs" : title,
      item: `${siteUrl}/${path}`,
    })),
  };
}
