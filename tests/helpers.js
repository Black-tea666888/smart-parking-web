// Serves the site locally and opens pages with the fake Firebase SDK in place of the real one.
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".json": "application/manifest+json", ".png": "image/png" };
const OWNER = fs.readFileSync(path.join(ROOT, "owner/index.html"), "utf8").match(/OWNER_EMAIL = '([^']+)'/)[1];

// swap: text to replace in the pages, e.g. the owner email when recording
const serve = (swap = {}) => new Promise(done => {
  const s = http.createServer((q, r) => {
    let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); const body = fs.readFileSync(f);
    r.end(f.endsWith(".html") && Object.keys(swap).length ? Object.entries(swap).reduce((t, [a, b]) => t.split(a).join(b), String(body)) : body);
  }).listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});

const now = Date.now(), H = 3600000;
const ev = (key, ago, occ) => ({ ts: now - ago, key, label: key, occ: occ ? 1 : 0, prev: occ ? 0 : 1 });
const seed = () => ({
  parking: { indoor1: "1", indoor2: "0", indoor3: "0", indoor4: "1", outdoor1: "0", outdoor2: "1", outdoor3: "0", outdoor4: "0" },
  admin: { disabled: { outdoor4: true } },
  device: { lastSeen: now + 24 * H },
  events: { a: ev("indoor1", 5 * H, 1), b: ev("indoor1", 4 * H, 0), c: ev("indoor1", 2 * H, 1), d: ev("indoor4", 3 * H, 1), e: ev("outdoor2", H, 1), f: ev("indoor2", 6 * H, 1), g: ev("indoor2", 5.5 * H, 0), h: ev("outdoor1", 7 * H, 1), i: ev("outdoor1", 6 * H, 0) },
  maintLog: { m: { ts: now - 8 * H, key: "outdoor4", label: "O4", on: true } },
  access: { "staff@example,com": { email: "staff@example.com", role: "custom", perms: { maint: true }, by: OWNER, ts: now }, "old@example,com": { email: "old@example.com", role: "admin", expires: now - H, by: OWNER, ts: now } },
  accessLog: { x: { ts: now, by: OWNER, email: "staff@example.com", action: "add", role: "custom" } }
});

// opts: path, lang, size, storage (localStorage), init (values put on window), blockSdk
async function open(browser, base, o = {}) {
  const ctx = await browser.newContext({ viewport: o.size || { width: 1280, height: 800 }, hasTouch: !!o.touch, serviceWorkers: "block", timezoneId: "Asia/Taipei", locale: "zh-TW", reducedMotion: o.reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", e => page.errors.push(String(e)));
  const sdk = { blocked: !!o.blockSdk };
  await ctx.route(u => !u.href.startsWith(base), r => {
    if (!/gstatic\.com\/firebasejs/.test(r.request().url()) || sdk.blocked) return r.abort();
    return r.fulfill({ contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: `export * from "${base}/tests/fake-firebase.js";` });
  });
  if (!o.gl) await ctx.route(base + "/user/lot3d.js", r => r.abort());   // 3D 場景另外測；其他測試走 CSS 版，也等於測了載不到時的退路
  await ctx.route(base + "/tests/fake-firebase.js", async r => { const x = await r.fetch(); await r.fulfill({ response: x, headers: { ...x.headers(), "access-control-allow-origin": "*" } }); });
  await page.addInitScript(({ storage, init, seed, lang }) => {
    try { if (!sessionStorage.__set) { sessionStorage.__set = 1; localStorage.setItem("sp_intro", "1"); if (lang) localStorage.setItem("sp-lang", lang); localStorage.setItem("sp_list", "true"); for (const k in storage) if (storage[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, storage[k]); } } catch {}
    window.__seed = seed; Object.assign(window, init);
  }, { storage: o.storage || {}, init: o.init || {}, seed: o.seed || seed(), lang: o.lang });
  await page.goto(base + (o.path || "/user/")); page.sdk = sdk;
  return page;
}
module.exports = { serve, open, seed, OWNER };
