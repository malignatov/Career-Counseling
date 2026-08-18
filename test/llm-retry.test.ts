/**
 * With the provider pinned (LLM_ALLOW_PROVIDERS=DeepInfra) there is no
 * fallback routing — a 429 burst must be ridden out by the adapter, not
 * surfaced into the middle of an interview. Fetch is stubbed; time is faked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { OpenAICompatAdapter } from "../src/llm.ts";

const ok = (content: string) =>
  ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) }) as unknown as Response;
const status = (code: number) =>
  ({ ok: false, status: code, text: async () => `err ${code}` }) as unknown as Response;

function withFetch(responses: Response[], calls: { n: number }) {
  globalThis.fetch = (async () => {
    calls.n++;
    return responses.shift() ?? status(500);
  }) as typeof fetch;
}

process.env.LLM_PROVIDER = "openrouter";
process.env.LLM_API_KEY = "test-key-not-real";
process.env.LLM_RETRY_MS = "1,1,1"; // real timers, instant backoff

test("a 429 burst is retried with backoff and the call succeeds", async () => {
  const realFetch = globalThis.fetch;
  const calls = { n: 0 };
  withFetch([status(429), status(429), ok("ready")], calls);
  try {
    const out = await new OpenAICompatAdapter("openrouter").complete({
      tier: "small", system: "s", messages: [{ role: "user", content: "u" }],
    });
    assert.equal(out, "ready");
    assert.equal(calls.n, 3, "two bursts, two backoffs, then the answer");
  } finally { globalThis.fetch = realFetch; }
});

test("a non-retriable status still fails fast", async () => {
  const realFetch = globalThis.fetch;
  const calls = { n: 0 };
  withFetch([status(401)], calls);
  try {
    await assert.rejects(
      new OpenAICompatAdapter("openrouter").complete({
        tier: "small", system: "s", messages: [{ role: "user", content: "u" }],
      }),
      /401/,
    );
    assert.equal(calls.n, 1, "auth errors must not be retried");
  } finally { globalThis.fetch = realFetch; }
});

test("a sustained outage exhausts the retries and reports the last status", async () => {
  const realFetch = globalThis.fetch;
  const calls = { n: 0 };
  withFetch([status(429), status(429), status(429), status(429), status(429)], calls);
  try {
    await assert.rejects(
      new OpenAICompatAdapter("openrouter").complete({
        tier: "small", system: "s", messages: [{ role: "user", content: "u" }],
      }),
      /429/,
    );
    assert.equal(calls.n, 4, "three backoffs → four attempts, then the truth");
  } finally { globalThis.fetch = realFetch; }
});

test("a per-tier pin overrides the global for its tier only", async () => {
  const realFetch = globalThis.fetch;
  process.env.LLM_ORDER_PROVIDERS = "DeepInfra";
  process.env.LLM_ALLOW_PROVIDERS = "DeepInfra,BaseTen";
  process.env.LLM_SMALL_ORDER_PROVIDERS = "CoreWeave";
  process.env.LLM_SMALL_ALLOW_PROVIDERS = "CoreWeave";
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return ok("ready");
  }) as unknown as typeof fetch;
  try {
    const adapter = new OpenAICompatAdapter("openrouter");
    await adapter.complete({ tier: "small", system: "s", messages: [{ role: "user", content: "u" }] });
    await adapter.complete({ tier: "large", system: "s", messages: [{ role: "user", content: "u" }] });
    const [small, large] = bodies.map((b) => b.provider as { order?: string[]; only?: string[] });
    assert.deepEqual(small.only, ["CoreWeave"], "the candidate arm owns the small tier");
    assert.deepEqual(small.order, ["CoreWeave"]);
    assert.deepEqual(large.only, ["DeepInfra", "BaseTen"],
      "the large tier must stay inside the production fence");
    assert.deepEqual(large.order, ["DeepInfra"]);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.LLM_ORDER_PROVIDERS;
    delete process.env.LLM_ALLOW_PROVIDERS;
    delete process.env.LLM_SMALL_ORDER_PROVIDERS;
    delete process.env.LLM_SMALL_ALLOW_PROVIDERS;
  }
});

test("LLM_SMALL_TEMPERATURE=off drops the field for that tier only", async () => {
  const realFetch = globalThis.fetch;
  process.env.LLM_SMALL_TEMPERATURE = "off";
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return ok("ready");
  }) as unknown as typeof fetch;
  try {
    const adapter = new OpenAICompatAdapter("openrouter");
    await adapter.complete({ tier: "small", system: "s", temperature: 0.2, messages: [{ role: "user", content: "u" }] });
    await adapter.complete({ tier: "large", system: "s", temperature: 0.2, messages: [{ role: "user", content: "u" }] });
    assert.equal("temperature" in bodies[0], false, "Vertex-bound tier must not send temperature");
    assert.equal(bodies[1].temperature, 0.2, "the other tier keeps the engine's value");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.LLM_SMALL_TEMPERATURE;
  }
});

test("the pinned host leads every request, inside the vetted fence", async () => {
  const realFetch = globalThis.fetch;
  process.env.LLM_ORDER_PROVIDERS = "DeepInfra";
  process.env.LLM_ALLOW_PROVIDERS = "DeepInfra,BaseTen,AtlasCloud";
  let sent: Record<string, unknown> = {};
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    sent = JSON.parse(init.body);
    return ok("ready");
  }) as unknown as typeof fetch;
  try {
    await new OpenAICompatAdapter("openrouter").complete({
      tier: "small", system: "s", messages: [{ role: "user", content: "u" }],
    });
    const provider = sent.provider as { order?: string[]; only?: string[] };
    assert.deepEqual(provider.order, ["DeepInfra"], "the demo's host must be asked first, every request");
    assert.deepEqual(provider.only, ["DeepInfra", "BaseTen", "AtlasCloud"],
      "the fence must survive the ordering — order is preference, only is permission");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.LLM_ORDER_PROVIDERS;
    delete process.env.LLM_ALLOW_PROVIDERS;
  }
});
