import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, expect } from "./_cloudinary-stub";

/**
 * MEH-4467 — self-test for the fixture's `refusedReads` option. A made-up server
 * on this machine refuses the first request and answers the second one.
 */
let server: Server;
let url = "";
let asked = 0;

test.beforeEach(async () => {
  asked = 0;
  server = createServer((_req, res) => {
    asked += 1;
    res.writeHead(asked === 1 ? 429 : 200, asked === 1 ? { "Retry-After": "1" } : {}).end();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

test.afterEach(() => {
  server.close();
});

test("a refused read is asked again by default", async ({ request }) => {
  expect((await request.get(url)).status()).toBe(200);
  expect(asked).toBe(2);
});

test.describe("refusedReads: raw", () => {
  test.use({ refusedReads: "raw" });

  test("the refusal itself comes back, from both request objects", async ({ request, page }) => {
    expect((await request.get(url)).status()).toBe(429);
    asked = 0;
    expect((await page.request.get(url)).status()).toBe(429);
    expect(asked).toBe(1);
  });
});
