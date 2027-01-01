const http = require("http");
const net = require("net");

const PORT = Number(process.env.PORT || 5000);
const MOBILE_PREVIEW_PORT = Number(process.env.MOBILE_PREVIEW_PORT || 24811);

const server = http.createServer((req, res) => {
  const upstream = http.request(
    {
      hostname: "127.0.0.1",
      port: MOBILE_PREVIEW_PORT,
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );

  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Mobil önizleme başlatılıyor. Biraz sonra sayfayı yenileyin.");
  });

  req.pipe(upstream);
});

server.on("upgrade", (req, client, head) => {
  const upstream = net.connect(MOBILE_PREVIEW_PORT, "127.0.0.1", () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    }
    lines.push("", "");
    upstream.write(lines.join("\r\n"));
    if (head.length) upstream.write(head);
    client.pipe(upstream);
    upstream.pipe(client);
  });

  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[mobile-preview-webview] Listening on ${PORT} -> ${MOBILE_PREVIEW_PORT}`);
});
