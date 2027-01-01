import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const host = document.querySelector("#root");
const root = createRoot(host);
flushSync(() => root.render(<div />));
const frame = () => new Promise(requestAnimationFrame);

function draw(root, host, Example, rows, ready) {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!ready(host)) return;
      observer.disconnect();
      resolve(performance.now());
    });
    observer.observe(host, { subtree: true, childList: true, attributes: true });
    root.render(<Example rows={rows} />);
  });
}

window.measure = async (count) => {
  const rows = Array.from({ length: count }, (_, x) => ({ x, y: 50 + 35 * Math.sin(22 * x / count) }));
  const before = await performance.measureUserAgentSpecificMemory();
  const start = performance.now();
  const { Example, ready } = await import("fixture");
  const imported = performance.now();
  const drawn = await draw(root, host, Example, rows, ready);
  // A draw notification can precede compositing. Report a frame proxy separately.
  await frame();
  await frame();
  const presented = performance.now();
  const after = await performance.measureUserAgentSpecificMemory();

  // Keep the first chart and its input alive while measuring a second independent mount.
  window.second = async () => {
    const sibling = document.createElement("div");
    sibling.style.cssText = host.style.cssText;
    document.body.append(sibling);
    const next = createRoot(sibling);
    const start = performance.now();
    return (await draw(next, sibling, Example, rows, ready)) - start;
  };
  return {
    load: imported - start, mount: drawn - imported, ready: drawn - start, frames: presented - start,
    memory: after.bytes - before.bytes,
  };
};
