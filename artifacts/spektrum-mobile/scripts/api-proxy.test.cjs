const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { proxyApiRequest } = require("./api-proxy.cjs");

const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const close = server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });

test("API requests preserve JSON, method, body, authorization and query; UI paths stay with Metro", async () => {
  const backend = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ url: req.url, method: req.method, auth: req.headers.authorization,
      body: Buffer.concat(chunks).toString() }));
  });
  const backendPort = await listen(backend);
  const frontend = http.createServer((req, res) => {
    if (!proxyApiRequest(req, res, backendPort)) { res.writeHead(200, { "Content-Type": "text/html" }); res.end("Metro"); }
  });
  const port = await listen(frontend);
  try {
    const result = await fetch(`http://127.0.0.1:${port}/api/weekly-votes?language=en`, {
      method: "POST", headers: { Authorization: "Bearer disposable-test", "Content-Type": "application/json" },
      body: '{"storyId":"test"}',
    });
    assert.equal(result.status, 201);
    assert.deepEqual(await result.json(), { url: "/api/weekly-votes?language=en", method: "POST",
      auth: "Bearer disposable-test", body: '{"storyId":"test"}' });
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/discover`)).text(), "Metro");
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/api-not-a-route`)).text(), "Metro");
  } finally { await close(frontend); await close(backend); }
});

test("an unavailable API returns a JSON 503, not Metro HTML", async () => {
  const stopped = http.createServer();
  const stoppedPort = await listen(stopped);
  await close(stopped);
  const frontend = http.createServer((req, res) => proxyApiRequest(req, res, stoppedPort));
  const port = await listen(frontend);
  try {
    const result = await fetch(`http://127.0.0.1:${port}/api/weekly-votes`);
    assert.equal(result.status, 503);
    assert.match(result.headers.get("content-type"), /application\/json/);
    assert.equal((await result.json()).code, "API_UNAVAILABLE");
  } finally { await close(frontend); }
});
