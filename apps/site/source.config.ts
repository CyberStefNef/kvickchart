import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig, defineDocs } from "fumadocs-mdx/config";

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      // Use the same deterministic grammar engine in both MDX build environments.
      engine: "oniguruma",
      // Emit both themes as CSS variables so a single build serves light and
      // dark without re-highlighting. `app.css` selects between them.
      themes: {
        light: "github-light",
        dark: "github-dark",
      },
      defaultColor: false,
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        {
          name: "kvickchart:code-block",
          pre(node) {
            // The icon markup is for fumadocs-ui's code block, which this site
            // does not use; it would render as a stray DOM attribute.
            delete node.properties.icon;
            node.properties["data-lang"] = this.options.lang;
          },
        },
      ],
    },
  },
});
