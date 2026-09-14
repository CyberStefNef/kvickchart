import { transform } from "sucrase";

self.onmessage = (event: MessageEvent<{ revision: number; source: string }>) => {
  const { revision, source } = event.data;
  try {
    const result = transform(source, {
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "automatic",
      production: true,
      filePath: "Chart.tsx",
    });
    self.postMessage({ revision, code: result.code });
  } catch (error) {
    self.postMessage({ revision, error: error instanceof Error ? error.message : String(error) });
  }
};
