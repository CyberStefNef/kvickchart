import { createServer } from "node:net";

/** A free port for a test server, so that two checkouts can be tested at the same time. */
export async function testPort(variable: string): Promise<number> {
  // Playwright reads its config again in every worker, which has to find the same port.
  process.env[variable] ??= await new Promise<string>((done, fail) => {
    const server = createServer().once("error", fail).listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => done(String(typeof address === "object" && address?.port)));
    });
  });
  return Number(process.env[variable]);
}
