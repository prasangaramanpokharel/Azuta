import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FixtureServer {
  baseUrl: string;
  port: number;
  receivedAuthHeaders: Array<{ path: string; authorization: string | undefined }>;
  close: () => Promise<void>;
}

const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADklEQVR4nGP4z4AEGJkQAAAp/wEKhjT3QAAAAABJRU5ErkJggg==";

/**
 * Deterministic local HTTP fixture server for browser, accuracy, visual, and security tests.
 */
export async function startFixtureServer(): Promise<FixtureServer> {
  const receivedAuthHeaders: Array<{ path: string; authorization: string | undefined }> = [];

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    receivedAuthHeaders.push({
      path: reqUrl.pathname,
      authorization: req.headers["authorization"],
    });

    if (reqUrl.pathname === "/basic") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Basic Fixture</title>
  <meta name="description" content="A deterministic fixture page" />
  <link rel="canonical" href="https://example.test/basic" />
  <style>
    body { margin: 0; font-family: sans-serif; background: #f8fafc; color: #0f172a; }
    header { background: #1e293b; color: white; padding: 24px; }
    main { padding: 32px; }
    #cookie-banner { position: fixed; bottom: 0; left: 0; right: 0; background: #fde047; padding: 12px; }
    #dynamic-clock { background: #e2e8f0; padding: 8px; display: inline-block; }
  </style>
</head>
<body>
  <header><h1>WebIntel Fixture</h1><nav><a href="/other">Other</a></nav></header>
  <main>
    <section id="hero"><h2>Hero Section</h2><p>Deterministic content block.</p></section>
    <section id="clock-box"><span id="dynamic-clock">12:00:00</span></section>
  </main>
  <div id="cookie-banner"><button id="accept-cookies" onclick="this.parentElement.remove()">Accept</button></div>
</body>
</html>`);
      return;
    }

    if (reqUrl.pathname === "/protected") {
      const auth = req.headers["authorization"];
      if (auth !== "Bearer secret-test-token-999") {
        res.writeHead(401, { "Content-Type": "text/html" });
        res.end("<html><body><h1>Unauthorized</h1></body></html>");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Protected Dashboard</title></head>
        <body style="background:#0f172a;color:#38bdf8;padding:40px;">
          <h1>Authenticated Dashboard</h1>
          <p id="auth-status">Access Granted</p>
        </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/long-page") {
      const sections = Array.from({ length: 40 }, (_, i) =>
        `<div style="height:450px;padding:24px;background:${i % 2 === 0 ? "#e0f2fe" : "#fef3c7"};border-bottom:2px solid #94a3b8;">
          <h2>Section ${i + 1}</h2><p>Block index ${i + 1}</p>
        </div>`,
      ).join("\n");
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Long Page</title>
        <style>body{margin:0;font-family:sans-serif;} #sticky{position:sticky;top:0;height:60px;background:#0f172a;color:#fff;padding:16px;z-index:10;}</style>
      </head><body>
        <div id="sticky">Sticky Header</div>
        ${sections}
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/lazy-load") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Lazy Load Fixture</title></head>
      <body style="margin:0;font-family:sans-serif;">
        <div style="height:2200px;background:linear-gradient(#f1f5f9,#cbd5e1);padding:24px;">
          <h1>Scroll Down for Lazy Content</h1>
        </div>
        <div id="lazy-target" style="height:300px;padding:24px;background:#dcfce7;">
          <img id="lazy-img" data-src="/asset.png" width="200" height="150" alt="Lazy asset" />
        </div>
        <script>
          const obs = new IntersectionObserver((entries) => {
            for (const e of entries) {
              if (e.isIntersecting) {
                const img = e.target;
                img.src = img.dataset.src;
                obs.disconnect();
              }
            }
          });
          obs.observe(document.getElementById("lazy-img"));
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/infinite-scroll") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><body style="margin:0;">
        <div id="feed"></div>
        <script>
          const feed = document.getElementById("feed");
          function addBatch() {
            for (let i = 0; i < 6; i++) {
              const d = document.createElement("div");
              d.style.cssText = "height:400px;background:#e2e8f0;margin-bottom:8px;padding:16px;";
              d.textContent = "Infinite item";
              feed.appendChild(d);
            }
          }
          addBatch();
          window.addEventListener("scroll", () => {
            if (window.scrollY + window.innerHeight >= document.body.scrollHeight - 200) {
              addBatch();
            }
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/polling-analytics") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Polling Fixture</title></head>
      <body style="padding:32px;background:#ecfeff;">
        <h1 id="ready-title">App Loaded</h1>
        <script>
          setInterval(() => { fetch("/analytics-ping").catch(() => {}); }, 120);
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/analytics-ping") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === "/interactive") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Interactive Fixture</title></head>
      <body style="padding:32px;background:#fff;">
        <button id="toggle-btn" onclick="document.getElementById('panel').style.display='block';document.getElementById('panel').textContent='Opened!';">Open</button>
        <input id="name-input" type="text" />
        <div id="panel" style="display:none;background:#fef08a;padding:24px;margin-top:16px;">Hidden</div>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/errors-and-broken") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Errors Fixture</title></head>
      <body style="padding:24px;background:#fff1f2;">
        <h1>Broken Page</h1>
        <img src="/missing-image.png" alt="missing" width="120" height="80" />
        <img src="/asset.png" width="80" height="80" />
        <script>
          console.error("Synthetic console error");
          console.warn("Synthetic console warning");
          fetch("/api-500").catch(() => {});
          setTimeout(() => { throw new Error("Uncaught synthetic boom"); }, 20);
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/api-500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Internal Failure" }));
      return;
    }

    if (reqUrl.pathname === "/redirect-to-basic") {
      res.writeHead(302, { Location: "/basic" });
      res.end();
      return;
    }

    if (reqUrl.pathname === "/redirect-ssrf") {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
      return;
    }

    if (reqUrl.pathname === "/design-flaws") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Design Flaws Fixture</title>
  <style>
    body { margin: 0; font-family: sans-serif; background: #ffffff; color: #0f172a; }
    section { padding: 32px; }
    .low-contrast { color: #cbd5e1; background: #ffffff; font-size: 14px; }
    .tiny-btn { width: 24px; height: 24px; padding: 0; font-size: 10px; background: #1e293b; color: #fff; border: 0; }
    .clipped-card { width: 80px; overflow: hidden; white-space: nowrap; background: #f1f5f9; }
    .stuck-hidden { opacity: 0; height: 120px; background: #e2e8f0; }
  </style>
</head>
<body>
  <section id="sec-hero">
    <h1>Main Headline</h1>
    <p class="low-contrast">Hard to read low contrast subtitle</p>
    <button class="tiny-btn">Go</button>
  </section>
  <section id="sec-cards">
    <div class="clipped-card">Very long clipped card label that overflows container</div>
  </section>
  <section id="sec-stuck" class="stuck-hidden">
    <h2>Invisible Section</h2>
  </section>
  <section id="sec-footer">
    <p>Footer section content</p>
  </section>
</body>
</html>`);
      return;
    }

    if (reqUrl.pathname === "/asset.png") {
      const buf = Buffer.from(PNG_1X1_BASE64, "base64");
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": String(buf.length) });
      res.end(buf);
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  const port = address.port;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    receivedAuthHeaders,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
