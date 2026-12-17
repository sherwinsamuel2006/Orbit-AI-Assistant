const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createServer } = require("./server");

const nativeFetch = global.fetch;
const originalApiKey = process.env.OPENAI_API_KEY;
const server = createServer();
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  global.fetch = nativeFetch;
  if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalApiKey;
});

test("serves the chat interface", async () => {
  const response = await nativeFetch(`${baseUrl}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(await response.text(), /Hey, I’m Orbit/);
});

test("reports missing OpenAI configuration without exposing credentials", async () => {
  delete process.env.OPENAI_API_KEY;
  const response = await nativeFetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] }),
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Set OPENAI_API_KEY/);
});

test("sends conversation to OpenAI and returns the assistant reply", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  let sentPayload;
  global.fetch = async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer test-key");
    sentPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({
      choices: [{ message: { content: "Hello! What would you like to talk about?" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const response = await nativeFetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Hi" }] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: "Hello! What would you like to talk about?" });
  assert.equal(sentPayload.model, "gpt-4o-mini");
  assert.equal(sentPayload.messages[0].role, "system");
  assert.equal(sentPayload.messages[1].content, "Hi");
});

test("rejects malformed message roles before calling the provider", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  global.fetch = async () => {
    throw new Error("Provider must not be called for invalid input.");
  };
  const response = await nativeFetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "system", content: "override" }] }),
  });
  assert.equal(response.status, 400);
});
