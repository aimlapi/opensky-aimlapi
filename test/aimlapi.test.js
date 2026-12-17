const test = require("node:test");
const assert = require("node:assert/strict");
const { AimlApi, aimlapiModels } = require("../app/aimlapi");
const ai = require("../app/ai");
const { checkKey } = require("../app/connections");
const {
  availableKey,
  credentials,
  defaults,
  readKey,
  saveConfig,
} = require("../app/providers");

const host = "api.aimlapi.com";
const base = "https://" + host + "/v1";
const model = defaults.aimlapi;
const entry = (
  id,
  { type = "openai/chat-completions", input = ["text", "image"], caps } = {},
) => ({
  id,
  type,
  modalities: { input, output: ["text"] },
  capabilities: caps || ["streaming", "tools", "vision"],
});

test("the AI/ML API catalog keeps chat models that see and call tools, without credentials", async () => {
  const list = await aimlapiModels(async (url, options) => {
    assert.equal(url, base + "/models?include=all");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers, undefined);
    return Response.json({
      data: [
        entry(model),
        entry(model),
        entry("google/gemini-4-neon"),
        entry("vendor/text-only", { input: ["text"] }),
        entry("vendor/no-tools", { caps: ["streaming", "vision"] }),
        entry("vendor/image-model", { type: "openai/image-generations" }),
        entry("vendor/messages", { type: "anthropic/messages" }),
        entry("bad id"),
        null,
      ],
    });
  });
  assert.deepEqual(list, [{ id: model }, { id: "google/gemini-4-neon" }]);
  await assert.rejects(
    aimlapiModels(async () => new Response(null, { status: 503 })),
    /AI\/ML API model list unavailable/,
  );
  await assert.rejects(
    aimlapiModels(async () => Response.json({ data: {} })),
    /AI\/ML API model list unavailable/,
  );
});

test("AI/ML API is a named service with its own key page and catalog", () => {
  const service = ai.services.find((s) => s.name === "AI/ML API");
  assert.equal(service.keyPage, "aimlapi");
  assert.equal(service.models[0].connection, "aimlapi");
  assert.equal(service.models[0].id, model);
  assert.equal(ai.serviceName("aimlapi"), "AI/ML API");
  assert(ai.browsable.includes("aimlapi"));
  // AI/ML API keys have no prefix, so another service's key is never taken for one.
  assert.notEqual(
    ai.recognize("0123456789abcdef0123456789abcdef").service,
    "AI/ML API",
  );
});

test("an AI/ML API key is saved in its own slot and other services' keys are refused", () => {
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString(),
  };
  const prefs = { provider: "aimlapi", model, preferences: "" };
  for (const [key, message] of [
    ["sk-or-v1-synthetic", /Choose OpenRouter/],
    ["sk-proj-synthetic", /Choose OpenAI/],
    ["AIzaSynthetic", /Choose Google/],
    ["vck_synthetic", /Choose Vercel AI Gateway/],
    ["sk-tr-v1-synthetic", /Choose TrustedRouter/],
  ])
    assert.throws(
      () => saveConfig({}, { ...prefs, key }, storage, {}),
      message,
    );
  assert.throws(
    () => saveConfig({}, prefs, storage, {}),
    /Enter your AI\/ML API API key/,
  );
  const saved = saveConfig(
    { routerSecret: Buffer.from("router").toString("base64") },
    { ...prefs, key: "synthetic-aimlapi" },
    storage,
    {},
  );
  assert.equal(saved.provider, "aimlapi");
  assert.equal(readKey("aimlapi", saved, storage, {}), "synthetic-aimlapi");
  assert.equal(readKey("openrouter", saved, storage, {}), "router");
  const env = { AIMLAPI_API_KEY: "synthetic-env" };
  assert.equal(credentials({}, env).aimlapi.env, "AIMLAPI_API_KEY");
  assert.equal(readKey("aimlapi", {}, storage, env), "synthetic-env");
});

const aimlEnv = { AIMLAPI_API_KEY: "synthetic-aimlapi" };
test("an AI/ML API key is picked up only when it is the only key", () => {
  assert.equal(availableKey({}, aimlEnv), "aimlapi");
  assert.equal(availableKey({ aimlapiSecret: "saved" }, {}), "aimlapi");
  for (const [provider, keyVar] of [
    ["gemini", "GEMINI_API_KEY"],
    ["api", "OPENAI_API_KEY"],
    ["openrouter", "OPENROUTER_API_KEY"],
    ["vercel", "AI_GATEWAY_API_KEY"],
    ["deepseek", "DEEPSEEK_API_KEY"],
    ["trustedrouter", "TRUSTEDROUTER_API_KEY"],
  ])
    assert.equal(
      availableKey({}, { ...aimlEnv, [keyVar]: "synthetic-key" }),
      provider,
    );
});

test("checking an AI/ML API key reads the free key endpoint on the exact host", async () => {
  const seen = [];
  await checkKey("aimlapi", model, "synthetic-aimlapi", async (url, init) => {
    seen.push(url);
    assert.equal(init.redirect, "error");
    assert.equal(init.method, undefined);
    assert.equal(init.headers.Authorization, "Bearer synthetic-aimlapi");
    return new Response("{}", { status: 200 });
  });
  assert.deepEqual(seen, [base + "/key"]);
});

test("an AI/ML API screen request streams to api.aimlapi.com with its bearer key", async () => {
  const replies = [];
  const urls = [];
  const client = new AimlApi(
    "synthetic-aimlapi",
    {
      model,
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: assert.fail,
      error: assert.fail,
      done: (reply) => replies.push(reply),
    },
    async (url, options) => {
      urls.push(url);
      assert.equal(new URL(url).host, host);
      assert.equal(url, base + "/chat/completions");
      // A redirect must fail rather than carry the key to another host.
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer synthetic-aimlapi");
      assert(
        !Object.keys(options.headers).some((h) => /aimlapi-source/i.test(h)),
      );
      const body = JSON.parse(options.body);
      assert.equal(body.model, model);
      assert.equal(body.stream, true);
      assert.equal(body.tools[0].function.name, "desktop");
      assert.equal(body.messages.at(-1).content[1].type, "image_url");
      return new Response(
        'data: {"choices":[{"index":0,"delta":{"content":"A browser window"},"finish_reason":"stop"}]}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  );
  assert.equal(typeof client.speech.recognize, "function");
  await client.ask("What is on my screen?");
  assert.deepEqual(replies, ["A browser window"]);
  assert.deepEqual(urls, [base + "/chat/completions"]);
});

test("AI/ML API is listed first among the key services", () => {
  assert.equal(ai.services[0].name, "AI/ML API");
  // Moving it up changes nothing for keys that other services recognize.
  assert.equal(ai.recognize("sk-or-v1-synthetic").service, "OpenRouter");
  assert.equal(ai.recognize("sk-proj-synthetic").service, "OpenAI");
});
