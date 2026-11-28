const http = require("node:http");

// Keep API requests away from Metro's HTML fallback, including while Metro starts.
function proxyApiRequest(req, res, port = 8080) {
  const pathname = (req.url || "/").split("?")[0];
  if (pathname !== "/api" && !pathname.startsWith("/api/")) return false;
  const upstream = http.request({
    hostname: "127.0.0.1", port, method: req.method, path: req.url,
    headers: { ...req.headers, host: `127.0.0.1:${port}` },
  }, response => {
    res.writeHead(response.statusCode || 502, response.headers);
    response.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: "Sunucuya şu an ulaşılamıyor. Lütfen tekrar dene.", code: "API_UNAVAILABLE" }));
  });
  req.on("aborted", () => upstream.destroy());
  res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
  return true;
}
module.exports = { proxyApiRequest };
