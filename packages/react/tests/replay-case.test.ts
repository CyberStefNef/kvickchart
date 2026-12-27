import { expect, test } from "vite-plus/test";
import { redactReplayCredentials } from "../src/replay/case.ts";

test("a recording names the headers that it leaves out, but not their values", () => {
  const headers = { Accept: "text/plain", "Content-Type": "application/json", "X-Api-Key": "secret", authorization: "secret" };
  const stream = { id: "source", request: { url: "/data", init: { headers } } };
  expect(redactReplayCredentials({ stream }).stream).toEqual({
    id: "source",
    request: { url: "/data", init: { headers: { Accept: "text/plain", "Content-Type": "application/json" } } },
    droppedHeaders: ["X-Api-Key", "authorization"],
  });
  expect(headers["X-Api-Key"]).toBe("secret");
  expect(redactReplayCredentials({ stream: undefined }).stream).toBeUndefined();
});
