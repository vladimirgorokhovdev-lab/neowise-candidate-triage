import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createTriageServer } from "./server.mjs";

test("POST /api/triage", async (suite) => {
  const server = createTriageServer().listen(0, "127.0.0.1");
  suite.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");

  const url = `http://127.0.0.1:${server.address().port}/api/triage`;
  const post = (body) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(2000),
  });

  for (const [name, body] of [
    ["empty body", ""],
    ["malformed JSON", "{"],
    ["missing text", "{}"],
    ["null payload", "null"],
    ["non-string text", '{"text":42}'],
    ["empty text", '{"text":""}'],
    ["whitespace only", JSON.stringify({ text: " \t\n" })],
  ]) {
    await suite.test(name, async () => {
      const response = await post(body);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { status: "invalid_input" });
    });
  }

  for (const [text, topic] of [
    [" Когда доставите заказ? ", "delivery"],
    ["Какая цена оформления?", "pricing"],
    ["Как с вами связаться?", "other"],
  ]) {
    await suite.test(`valid model response: ${topic}`, async () => {
      const response = await post(JSON.stringify({ text }));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        status: "ready",
        topic,
        draft: "Спасибо за обращение. Уточним детали заявки.",
      });
    });
  }

  for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    await suite.test(`manual review: ${marker}`, async () => {
      const startedAt = performance.now();
      const response = await post(JSON.stringify({ text: marker }));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        status: "manual_review",
        topic: null,
        draft: null,
      });
      if (marker === "[timeout]") {
        assert.ok(performance.now() - startedAt < 1000, "Response waited for the provider");
      }
    });
  }
});
