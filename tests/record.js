// Records the README pictures (docs/) from the real pages with demo data and placeholder accounts.
// Needs ffmpeg on the PATH. Optional: npm i @fontsource/barlow-condensed @fontsource/inter
// Usage: node record.js [name ...]   e.g. node record.js user admin-phone hero
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const { chromium } = require("playwright"), { serve, open, seed, OWNER } = require("./helpers");
const DOCS = path.join(__dirname, "../docs"), ME = "owner@example.com", H = 3600000, FPS = 10;
const wait = ms => new Promise(r => setTimeout(r, ms));

// A week of comings and goings: busy at breakfast, lunch and dinner. Fixed random numbers, so each run looks alike
function week() {
  const d = seed(), K = Object.keys(d.parking), now = Date.now(); let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
  d.events = {}; let n = 0;
  for (const k of K) {
    let occ = d.parking[k] === "1", t = now - (0.3 + rnd() * 2.5) * H; if (k === "outdoor4") continue;
    while (t > now - 7 * 24 * H) {
      d.events["e" + n++] = { ts: Math.round(t), key: k, label: k, occ: occ ? 1 : 0, prev: occ ? 0 : 1 };
      occ = !occ; const h = new Date(t).getHours(), busy = [7, 8, 11, 12, 13, 17, 18, 19].includes(h);
      t -= (busy ? 0.6 + rnd() * 1.2 : 1.5 + rnd() * 4) * H;
    }
  }
  const by = ME, ts = now - 26 * H, acc = (email, role, x) => [email.replace(/\./g, ","), { email, role, by, ts, ...x }];
  d.access = Object.fromEntries([acc("guard@example.com", "custom", { note: "夜班警衛", perms: { parking: true, maint: true }, expires: now + 9 * 24 * H, seen: now - 2 * H }), acc("manager@example.com", "admin", { note: "停車場主任", seen: now - 20 * H }), acc("partner@example.com", "owner", { note: "共同業主" })]);
  d.accessLog = { a: { ts, by, email: "manager@example.com", action: "add", role: "admin" }, b: { ts: ts + H, by, email: "guard@example.com", action: "add", role: "custom" } };
  return d;
}
const font = (pkg, name, w) => { try { const f = path.join(path.dirname(require.resolve(`@fontsource/${pkg}/package.json`)), `files/${pkg}-latin-${w}-normal.woff2`); return `@font-face{font-family:"${name}";font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(f).toString("base64")})}`; } catch { return ""; } };
const CSS = [["barlow-condensed", "Barlow Condensed", 600], ["barlow-condensed", "Barlow Condensed", 700], ["inter", "Inter", 400], ["inter", "Inter", 600], ["inter", "Inter", 700]].map(a => font(...a)).join("")
  + "#__c{position:fixed;z-index:99999;width:22px;height:22px;margin:-11px;border-radius:50%;background:rgba(245,183,0,.55);border:2px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.4);pointer-events:none;transition:left .45s ease,top .45s ease,transform .15s}#__c.p{transform:scale(.65)}";

async function start(b, base, o) {
  const p = await open(b, base, { seed: week(), ...o, storage: { evSeen: String(Date.now() - 4 * H), ...o.storage } });
  await p.addStyleTag({ content: CSS });
  await p.evaluate(() => { const c = document.createElement("div"); c.id = "__c"; c.style.left = "50%"; c.style.top = "70%"; document.body.appendChild(c); });
  p.tap = async (sel, hold = 700) => {
    const e = p.locator(sel).first(); await e.scrollIntoViewIfNeeded(); const r = await e.boundingBox();
    await p.evaluate(([x, y]) => { const c = document.getElementById("__c"); c.style.left = x + "px"; c.style.top = y + "px"; }, [r.x + r.width / 2, r.y + r.height / 2]);
    await wait(550); await p.evaluate(() => { const c = document.getElementById("__c"); c.classList.add("p"); setTimeout(() => c.classList.remove("p"), 180); }); await e.click(); await wait(hold);
  };
  p.db = (k, v) => p.evaluate(([k, v]) => __fb.set(k, v), [k, v]);
  p.scroll = async (sel, y, ms = 900) => { await p.evaluate(([s, y]) => (s ? document.querySelector(s) : window).scrollTo({ top: y, behavior: "smooth" }), [sel, y]); await wait(ms); };
  await wait(1600); return p;
}
// Real-time capture: each frame keeps the time it was taken, ffmpeg evens it out
async function record(p, act, out, width) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec")), T = []; let on = true;
  const loop = (async () => { while (on) { const f = path.join(dir, T.length + ".jpg"), t = Date.now(); await p.screenshot({ path: f, type: "jpeg", quality: 92 }); T.push([f, t]); } })();
  await act(p); on = false; await loop;
  fs.writeFileSync(path.join(dir, "l.txt"), T.map(([f, t], i) => `file '${f}'\nduration ${((T[i + 1] ? T[i + 1][1] : t + 800) - t) / 1000}`).join("\n") + `\nfile '${T[T.length - 1][0]}'\n`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "l.txt"), "-vf", `fps=${FPS},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, path.join(DOCS, out)]);
  fs.rmSync(dir, { recursive: true }); console.log(out, T.length, "frames", Math.round(fs.statSync(path.join(DOCS, out)).size / 1024), "KB");
}

const DESK = { width: 1200, height: 750 }, PHONE = { width: 390, height: 844 }, A = { __signedIn: ME };
const user = async p => { await wait(900); await p.db("parking/indoor3", "1"); await wait(1500); await p.db("parking/outdoor2", "0"); await wait(1500); await p.tap("#pick", 2200); await p.tap("#guide button, #pick", 900).catch(() => {}); await p.tap('#list [data-k="outdoor3"]', 1300); await p.tap("#sHold", 1600); await p.scroll(null, 0, 1500); };
const adminAct = async p => { await wait(900); await p.db("parking/outdoor3", "1"); await wait(1300); await p.tap('.spot-card[data-key="indoor2"] .btn-manage', 1100); await p.tap("#modal-alt", 1300); };
const nav = (p, t) => p.tap(`${p.viewportSize().width < 700 ? ".bn-item" : ".sb-item"}[data-tab="${t}"]`, 1500);
const ownerAct = async p => { await wait(900); await p.tap("#form-box > summary", 700); await p.locator("#f-email").pressSequentially("nightshift@example.com", { delay: 45 }); await p.tap('label[for="r-custom"]', 800); await p.tap("#f-submit, #form button[type=submit]", 1600); await p.scroll(null, 0, 600); await wait(900); };
const JOBS = {
  "user": b => ({ path: "/user/", size: DESK, act: user, w: 720 }), "user-phone": b => ({ path: "/user/", size: PHONE, act: user, w: 300 }),
  "admin": b => ({ path: "/", size: DESK, init: A, w: 720, act: async p => { await adminAct(p); await nav(p, "map"); await nav(p, "events"); await nav(p, "overview"); } }),
  "admin-phone": b => ({ path: "/", size: PHONE, init: A, w: 300, act: async p => { await adminAct(p); await nav(p, "map"); await nav(p, "events"); await nav(p, "overview"); } }),
  "owner": b => ({ path: "/owner/", size: DESK, init: A, w: 720, act: ownerAct }), "owner-phone": b => ({ path: "/owner/", size: PHONE, init: A, w: 300, act: ownerAct })
};

(async () => {
  const s = await serve({ [OWNER]: ME }), b = await chromium.launch(), want = process.argv.slice(2), all = !want.length;
  for (const [n, f] of Object.entries(JOBS)) if (all || want.includes(n)) { const j = f(b), p = await start(b, s.url, j); await record(p, j.act, n + ".gif", j.w); if (p.errors.length) console.log(n, p.errors); await p.context().close(); }
  if (all || want.includes("hero")) {
    const shots = [];
    for (const [n, o] of [["user", { path: "/user/" }], ["admin", { path: "/", init: A }], ["owner", { path: "/owner/", init: A }]]) {
      const p = await start(b, s.url, { ...o, size: { width: 1440, height: 900 } }); await wait(700); await p.evaluate(() => document.getElementById("__c").remove());
      const f = path.join(os.tmpdir(), `hero-${n}.png`); await p.screenshot({ path: path.join(DOCS, n + ".jpg"), type: "jpeg", quality: 86 }); await p.screenshot({ path: f }); shots.push(f); await p.context().close();
    }
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...shots.flatMap(f => ["-i", f]), "-filter_complex", "[0]scale=800:500[a];[1]scale=800:500[b];[2]scale=800:500[c];color=0x0C131C:s=2560x580,format=rgb24[g];[g][a]overlay=40:40:format=rgb[x];[x][b]overlay=880:40:format=rgb[y];[y][c]overlay=1720:40:format=rgb,format=yuvj420p", "-frames:v", "1", "-q:v", "3", path.join(DOCS, "hero.jpg")]);
  }
  await b.close(); s.close();
})();
