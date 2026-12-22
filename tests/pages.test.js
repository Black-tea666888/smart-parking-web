// Run: cd tests && npm install && npx playwright install chromium && npm test
const { test, before, after } = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), vm = require("vm");
const { chromium } = require("playwright"), { serve, open, seed, OWNER } = require("./helpers");
let srv, br;
before(async () => { srv = await serve(); br = await chromium.launch(); });
after(async () => { await br.close(); srv.close(); });
const page = async (o, fn) => { const p = await open(br, srv.url, o); try { await fn(p); assert.deepEqual(p.errors, [], "page errors"); } finally { await p.context().close(); } };
const text = (p, sel, want) => p.waitForFunction(([s, w]) => document.querySelector(s)?.textContent.includes(w), [sel, want], { timeout: 5000 });
const put = (p, k, v) => p.evaluate(([k, v]) => __fb.set(k, v), [k, v]);
const db = (p, k) => p.evaluate(k => k.split("/").reduce((o, x) => o?.[x], __fb.db), k);
const admin = { path: "/", init: { __signedIn: OWNER } }, owner = { path: "/owner/", init: { __signedIn: OWNER } };

test("user: free count follows the sensors", () => page({}, async p => {
  await text(p, "#free", "4"); await put(p, "parking/indoor2", "1"); await text(p, "#free", "3");
}));
test("user: hold a spot, then cancel it", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click('#list [data-k="indoor3"]'); await p.click("#sHold");
  await p.waitForSelector("#hold:not([hidden])"); assert.ok((await db(p, "reserve/indoor3")).until > Date.now() + 9 * 60000);
  await p.click("#holdCancel"); await p.waitForSelector("#hold", { state: "hidden" }); assert.equal((await db(p, "reserve/indoor3")).until, 0);
}));
test("user: a spot held by someone else is not offered", () => page({ seed: { ...seed(), reserve: { indoor2: { until: Date.now() + 3e5, by: "x" } } } }, async p => {
  await text(p, "#free", "3"); assert.equal(await p.getAttribute("#pick", "data-pick"), "indoor3");
}));
test("user: sensor offline is shown", () => page({ seed: { ...seed(), device: { lastSeen: Date.now() - 60000 } } }, async p => { await text(p, "#liveText", "感測器離線"); }));
test("user: opened offline shows the last data, then recovers by itself", async () => {
  const last = { v: { ...seed().parking, indoor2: "1" }, d: {}, t: Date.now() - 6e5 };
  await page({ blockSdk: true, storage: { sp_last: JSON.stringify(last) } }, async p => {
    await text(p, "#free", "4"); await text(p, "#stamp", "最後更新"); assert.ok(await p.isVisible("#offline"));
    p.sdk.blocked = false; await p.evaluate(() => dispatchEvent(new Event("online")));
    await text(p, "#stamp", "秒前更新"); await text(p, "#free", "4");
    assert.equal(await p.isVisible("#offline"), false);
  });
});
test("user: find my car works offline", () => page({ path: "/user/?car", blockSdk: true, storage: { sp_mycar: JSON.stringify({ key: "indoor2", ts: Date.now() }) } }, async p => {
  await p.waitForFunction(() => document.getElementById("route").innerHTML.length > 0);
}));
test("user: keyboard focus survives live updates and returns after the sheet closes", () => page({}, async p => {
  await text(p, "#free", "4"); await p.focus('.bay[data-k="indoor3"]'); await put(p, "parking/outdoor1", "1"); await text(p, "#free", "3");
  const at = () => p.evaluate(() => document.activeElement.dataset.k);
  assert.equal(await at(), "indoor3"); await p.keyboard.press("Enter"); assert.equal(await p.evaluate(() => document.querySelector("main").inert), true);
  await p.keyboard.press("Escape"); assert.equal(await at(), "indoor3");
}));
test("user: AI falls back to local advice", () => page({}, async p => { await text(p, "#free", "4"); await p.click("#aiBtn"); await p.waitForFunction(() => /推薦/.test(document.getElementById("aiAns").textContent), null, { timeout: 15000 }); }));
test("user: tapping a notification focuses the open page or opens one", async () => {
  const on = {}, done = []; let wins = [];
  const self = { addEventListener: (n, f) => on[n] = f, registration: { scope: "https://x/user/" }, clients: { matchAll: async () => wins, openWindow: u => done.push("open " + u) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../user/sw.js"), "utf8"), { self, URL, location: { origin: "https://x" } });
  const tap = async () => { let w; on.notificationclick({ notification: { close() {} }, waitUntil: x => w = x }); await w; };
  await tap(); wins = [{ url: "https://x/user/?car", focus: () => done.push("focus") }]; await tap(); assert.deepEqual(done, ["open ./", "focus"]);
});

test("admin: owner sees live numbers", () => page(admin, async p => { await text(p, "#kpi-free", "4"); assert.equal(await p.isVisible("#login-overlay"), false); }));
test("admin: works when the browser blocks storage", () => page(admin, async p => {
  await p.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }));
  await p.reload(); await text(p, "#kpi-free", "4");
}));
test("admin: maintenance is saved and logged with server time", () => page({ ...admin, init: { __signedIn: OWNER, __skew: 3600000 } }, async p => {
  await text(p, "#kpi-free", "4"); await p.click('.spot-card[data-key="indoor2"] .btn-maint'); await p.click("#modal-ok"); await text(p, "#toast-wrap", "已設為維修中");
  assert.equal(await db(p, "admin/disabled/indoor2"), true);
  const log = Object.values(await db(p, "maintLog")).find(x => x.key === "indoor2"); assert.ok(Math.abs(log.ts - Date.now() - 3600000) < 60000);
}));
test("admin: a failed log entry does not hide that maintenance was set", () => page({ ...admin, init: { __signedIn: OWNER, __denied: ["maintLog"] } }, async p => {
  await text(p, "#kpi-free", "4"); await p.click('.spot-card[data-key="indoor2"] .btn-maint'); await p.click("#modal-ok");
  await text(p, "#toast-wrap", "已設為維修中"); await text(p, "#toast-wrap", "維修紀錄沒有寫入");
}));
test("admin: floor plan works from the keyboard", () => page(admin, async p => {
  await text(p, "#kpi-free", "4"); await p.keyboard.press("3"); await p.focus('.fp-spot[data-key="indoor2"]'); await p.keyboard.press("Enter");
  await p.keyboard.press("1"); assert.equal(await p.textContent("#page-title"), "停車場平面圖");
  await p.keyboard.press("Enter"); await p.waitForFunction(() => __fb.db.parking.indoor2 === "1");
}));
test("admin: Escape cancels a dialog without writing", () => page(admin, async p => {
  await text(p, "#kpi-free", "4"); await p.click('.spot-card[data-key="indoor2"] .btn-toggle'); await p.keyboard.press("Escape");
  assert.equal(await p.isVisible("#modal-bg"), false); assert.equal(await db(p, "parking/indoor2"), "0");
}));
test("admin: custom role only gets its own buttons; expired and unknown accounts are refused", async () => {
  await page({ path: "/", init: { __signedIn: "staff@example.com" } }, async p => {
    await text(p, "#kpi-free", "4"); assert.ok(await p.isVisible('.spot-card[data-key="indoor2"] .btn-maint')); assert.equal(await p.isVisible('.spot-card[data-key="indoor2"] .btn-toggle'), false);
  });
  await page({ path: "/", init: { __signedIn: "old@example.com" } }, p => text(p, "#login-error", "到期"));
  await page({ path: "/", init: { __signedIn: "nobody@example.com" } }, p => text(p, "#login-error", "還沒有被業主授權"));
});
test("admin: CSV export has every event and quotes odd labels", () => page({ ...admin, seed: { ...seed(), events: { ...seed().events, z: { ts: Date.now() - 1000, key: "gate", label: '=1+1,"x"', occ: 1, prev: 0 } } } }, async p => {
  await text(p, "#kpi-free", "4"); await p.click('.sb-item[data-tab="events"]');
  const [d] = await Promise.all([p.waitForEvent("download"), p.click("#btn-export")]); const csv = fs.readFileSync(await d.path(), "utf8");
  assert.equal(csv.trim().split("\r\n").length, 12); assert.ok(csv.includes(`"'=1+1,""x""",有車,空位`));
}));

test("owner: grant access, refuse duplicates and bad email", () => page(owner, async p => {
  await text(p, "#count", "共 3 人"); const add = async e => { await p.fill("#f-email", e); await p.click("#f-save"); };
  await add("nope"); await text(p, "#form-msg", "格式不正確"); await add("staff@example.com"); await text(p, "#form-msg", "已經授權過");
  await add("New@Example.com"); await text(p, "#count", "共 4 人"); assert.equal((await db(p, "access/new@example,com")).role, "admin");
}));
test("owner: revoke asks first", () => page(owner, async p => {
  await text(p, "#count", "共 3 人"); await p.click('[data-del="staff@example,com"]'); await p.click("#modal-cancel"); assert.ok(await db(p, "access/staff@example,com"));
  await p.click('[data-del="staff@example,com"]'); await p.click("#modal-ok"); await text(p, "#count", "共 2 人");
}));

// Layout, in both languages: nothing wider than the screen, language button never on top of another control, no Chinese left in English mode
const PAGES = { user: { path: "/user/" }, admin, owner, "admin sign-in": { path: "/" }, "owner sign-in": { path: "/owner/" } };
for (const [name, o] of Object.entries(PAGES)) for (const lang of ["zh", "en"]) test(`layout: ${name} (${lang})`, async () => {
  for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) await page({ ...o, lang, size: { width, height } }, async p => {
    await p.waitForTimeout(500);
    for (const tab of name === "admin" ? ["events", "map", "overview"] : [null]) {
      if (tab) await p.evaluate(t => document.querySelector(`.sb-item[data-tab="${t}"]`).click(), tab);
      const r = await p.evaluate(() => {
        const bad = [], shown = [...document.querySelectorAll("[data-lang]")].filter(b => { const r = b.getBoundingClientRect(); return r.width && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
        if (document.documentElement.scrollWidth > innerWidth) bad.push("wider than the screen by " + (document.documentElement.scrollWidth - innerWidth));
        if (shown.length !== 1) bad.push("language buttons reachable: " + shown.length);
        for (const b of shown) { const a = b.getBoundingClientRect(); document.querySelectorAll("button,a,input").forEach(e => { if (e === b) return; const c = e.getBoundingClientRect(); if (c.width && getComputedStyle(e).visibility !== "hidden" && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1 && b.parentElement.contains(e)) bad.push("language button overlaps " + (e.id || e.className)); }); }
        const left = []; const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) { const e = w.currentNode.parentElement; if (/[一-鿿]/.test(w.currentNode.nodeValue) && !e.closest("script,style,[data-lang]")) left.push(w.currentNode.nodeValue.trim()); }
        return { bad, left };
      });
      assert.deepEqual(r.bad, [], `${width}px ${tab || ""}`); if (lang === "en") assert.deepEqual(r.left, [], "untranslated");
    }
  });
});
