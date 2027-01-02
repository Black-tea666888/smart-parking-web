// Run: cd tests && npm install && npx playwright install chromium && npm test
const { test, before, after } = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), vm = require("vm");
const pw = require("playwright"), ENGINE = process.env.BROWSER || "chromium", chrome = ENGINE === "chromium", engine = pw[ENGINE], { serve, open, seed, OWNER } = require("./helpers");
let srv, br;
before(async () => { srv = await serve(); br = await engine.launch(); });
after(async () => { await br.close(); srv.close(); });
const page = async (o, fn) => { const p = await open(br, srv.url, o); try { await fn(p); assert.deepEqual(p.errors, [], "page errors"); } finally { await p.context().close(); } };
const text = (p, sel, want) => p.waitForFunction(([s, w]) => document.querySelector(s)?.textContent.includes(w), [sel, want], { timeout: chrome ? 5000 : 20000 });
// Admin page: the numbers are public and can show just before sign-in finishes, so wait for both
const ready = async p => { await text(p, "#kpi-free", "4"); await p.waitForSelector("#login-overlay", { state: "hidden" }); };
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
test("user: reminds once shortly before a hold ends", () => page({ storage: { sp_cid: '"me"' }, seed: { ...seed(), reserve: { indoor3: { until: Date.now() + 100000, by: "me" } } } }, async p => {
  await text(p, "#toast", "I3 的保留剩不到 2 分鐘"); await p.evaluate(() => document.getElementById("toast").textContent = ""); await p.waitForTimeout(1500);
  assert.equal(await p.textContent("#toast"), "");
}));
test("user: a spot held by someone else is not offered", () => page({ seed: { ...seed(), reserve: { indoor2: { until: Date.now() + 3e5, by: "x" } } } }, async p => {
  await text(p, "#free", "3"); assert.equal(await p.getAttribute("#pick", "data-pick"), "indoor3");
}));
test("user: sensor offline is shown", () => page({ seed: { ...seed(), device: { lastSeen: Date.now() - 60000 } } }, async p => { await text(p, "#liveText", "感測器離線"); }));
test("user: opened offline shows the last data, then recovers by itself", async () => {
  const last = { v: { ...seed().parking, indoor2: "1" }, d: {}, t: Date.now() - 6e5 };
  await page({ blockSdk: true, storage: { sp_last: JSON.stringify(last) } }, async p => {
    await text(p, "#free", "4"); await text(p, "#stamp", "最後更新"); assert.ok(await p.isVisible("#offline"));
    p.sdk.blocked = false; const t0 = Date.now(); await p.evaluate(() => dispatchEvent(new Event("online")));
    await text(p, "#stamp", "秒前更新"); assert.ok(Date.now() - t0 < 10000, `back after ${Date.now() - t0} ms`); await text(p, "#free", "4");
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
test("user: AI falls back to local advice", () => page({}, async p => { await text(p, "#free", "4"); await p.click("#aiAskBtn"); await p.waitForFunction(() => /推薦/.test(document.getElementById("aiAns").textContent), null, { timeout: 15000 }); }));
test("user: AI names spots the way the page does", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click("#aiAskBtn"); await p.waitForSelector("#aiAns .aiSpot", { timeout: 15000 });
  assert.match(await p.textContent("#aiAns .aiSpot"), /^[IO][1-4]$/); assert.doesNotMatch(await p.textContent("#aiAns"), /indoor|outdoor/);
}));
test("user: the free count is above the toolbar on a short phone", () => page({ size: { width: 320, height: 640 } }, async p => {
  await text(p, "#free", "4"); await p.waitForTimeout(800);
  assert.ok(await p.evaluate(() => document.getElementById("free").getBoundingClientRect().bottom < document.querySelector(".dock").getBoundingClientRect().top));
}));
test("user: exhibition screen fits the QR code", async () => {
  for (const [width, height] of [[1920, 1080], [1366, 768]]) await page({ path: "/user/?show", size: { width, height } }, async p => {
    await text(p, "#free", "4"); await p.waitForTimeout(300); assert.ok(await p.evaluate(() => document.querySelector(".scan img").getBoundingClientRect().bottom <= innerHeight), `${width}x${height}`);
  });
});
test("user: a sensor heartbeat does not redraw the lot", () => page({}, async p => {
  await text(p, "#free", "4"); await p.waitForTimeout(1200); await p.evaluate(() => { document.querySelectorAll(".bay,.li").forEach(b => b.dataset.old = 1); });
  await p.evaluate(() => __fb.set("device/lastSeen", Date.now())); await put(p, "reserve/indoor3", { until: 0, by: "x" }); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => document.querySelectorAll(".bay:not([data-old])").length), 0);
  await put(p, "parking/indoor2", "1"); await text(p, "#free", "3"); assert.equal(await p.getAttribute('.bay[data-k="indoor3"]', "class"), "bay free best");
}));
test("user: on a computer the toolbar does not cover the lot", () => page({ size: { width: 1200, height: 750 } }, async p => {
  await text(p, "#free", "4"); await p.click("#pick"); await p.waitForTimeout(900);
  assert.ok(await p.evaluate(() => { const d = document.querySelector(".dock").getBoundingClientRect(); return ["lot", "endGuide"].every(id => document.getElementById(id).getBoundingClientRect().bottom <= d.top); }));
}));
test("user: the preloaded Firebase files are the ones the page uses", () => {
  const h = fs.readFileSync(path.join(__dirname, "../user/index.html"), "utf8"), sdk = h.match(/const SDK = "([^"]+)"/)[1];
  assert.deepEqual([...h.matchAll(/modulepreload" href="([^"]+)"/g)].map(m => m[1]), ["app", "database", "app-check"].map(n => `${sdk}firebase-${n}.js`));
});
test("no spot data is not shown as free spots", async () => {
  const empty = () => { const d = seed(); d.parking = null; return d; };
  await page({ seed: empty() }, async p => { await text(p, "#pickTitle", "還沒有車位資料"); assert.doesNotMatch(await p.textContent("#free"), /[1-9]/); await put(p, "parking", seed().parking); await text(p, "#free", "4"); });
  await page({ ...admin, seed: empty() }, async p => { await text(p, "#device-banner", "還沒有車位資料"); assert.doesNotMatch(await p.textContent("#kpi-free"), /[1-9]/); await put(p, "parking", seed().parking); await ready(p); });
});
test("user: guidance moves on when its spot can no longer be used", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click("#pick"); await text(p, "#endGuideT", "I2"); await put(p, "admin/disabled/indoor2", true); await text(p, "#endGuideT", "I3"); await text(p, "#toast", "改帶你去 I3");
  await put(p, "reserve/indoor3", { until: Date.now() + 3e5, by: "x" }); await text(p, "#endGuideT", "O1");
  for (const k of ["outdoor1", "outdoor3"]) await put(p, `admin/disabled/${k}`, true); await p.waitForSelector("#endGuide", { state: "hidden" });
  await p.click('#list [data-k="indoor2"]'); assert.equal(await p.isVisible("#sRoute"), false);
}));
test("user: simple questions are answered from live data when the AI is unavailable", () => page({}, async p => {
  await text(p, "#free", "4");
  for (const [q, want] of [["I1 現在空嗎", /I1.*使用中，已停 \d+ 小時/], ["哪格有雨棚？", /I2.*I3.*共 2 格/], ["還有幾格", /共 4 格/], ["O4 可以停嗎", /O4.*維修中/]]) {
    await p.fill("#aiQ", q); await p.click("#aiAskBtn"); await p.waitForFunction(() => !document.getElementById("aiAskBtn").disabled && document.querySelector("#aiAns .aiBody"), null, { timeout: 20000 });
    await p.waitForTimeout(1500); assert.match(await p.textContent("#aiAns .aiBody"), want);
  }
}));
test("user: those answers are whole English sentences in English", () => page({ lang: "en" }, async p => {
  await text(p, "#free", "4");
  for (const [q, want] of [["is I1 free?", "I1 is taken. It is indoor and covered."], ["which are covered", "I2, I3 are free (2 spots)."], ["when will one open", "4 spots free right now."]]) {
    await p.fill("#aiQ", q); await p.click("#aiAskBtn"); await p.waitForFunction(() => !document.getElementById("aiAskBtn").disabled && document.querySelector("#aiAns .aiBody"), null, { timeout: 20000 });
    await p.waitForTimeout(1800); assert.equal((await p.textContent("#aiAns .aiBody")).trim(), want);
  }
}));
test("user: leaving ends the way-back route, and the question is not under the toolbar", () => page({ size: { width: 390, height: 844 } }, async p => {
  await text(p, "#pickId", "I2"); await p.click("#pick"); await p.waitForTimeout(500); await p.evaluate(() => __fb.set("parking/indoor2", "1")); await p.waitForTimeout(800);
  await p.click("#bCar"); await text(p, "#endGuideT", "帶你回到 I2");
  await p.evaluate(() => __fb.set("parking/indoor2", "0")); await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => document.querySelector("#ask").getBoundingClientRect().bottom <= document.querySelector(".dock").getBoundingClientRect().top), "question above the toolbar");
  await p.click("#askYes"); await p.waitForTimeout(400); assert.ok(await p.locator("#endGuide").isHidden(), "route ended");
}));
test("back button closes the open panel first, then leaves", async () => {
  await page({}, async p => {
    const first = p.url(), shown = () => p.evaluate(() => document.querySelector("#sheet").classList.contains("show"));
    await text(p, "#pickId", "I2"); await p.click('#list [data-k="indoor3"]'); assert.ok(await shown()); await p.goBack(); await p.waitForFunction(() => !document.querySelector("#sheet").classList.contains("show")); assert.equal(p.url(), first);
    await p.click("#bSet"); await p.goBack(); await p.waitForFunction(() => document.querySelector("#setMenu").hidden);
    await p.click('#list [data-k="indoor3"]'); await p.keyboard.press("Escape"); assert.ok(!await shown()); await p.click('#list [data-k="indoor1"]'); assert.ok(await shown(), "opens again"); await p.keyboard.press("Escape");
    await p.goBack().catch(() => {}); await p.waitForFunction(() => location.href === "about:blank").catch(() => {}); assert.equal(p.url(), "about:blank", "one press leaves when nothing is open");
  });
  await page(admin, async p => { await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.waitForTimeout(300); await p.goBack(); await p.waitForFunction(() => document.querySelector("#modal-bg").classList.contains("hidden")); });
});
test("admin: the to-do card lists what needs work, opens it, and does not claim all is well when blind", () => page(admin, async p => {
  await ready(p); await text(p, "#todo", "維修中"); assert.equal(await p.locator("#todo .todo-row").count(), 1);
  await put(p, "admin/weightThreshold", 500); await put(p, "sensors", { indoor1: 1300, indoor2: 860, indoor4: 1400, outdoor2: 1200 }); await text(p, "#todo", "顯示空位，卻壓著 860");
  assert.equal(await p.locator("#todo .todo-row").first().getAttribute("data-todo"), "indoor2"); await p.click('#todo [data-todo="indoor2"]'); await text(p, "#modal-bg", "I2"); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  await put(p, "sensors", { indoor2: 0 }); await put(p, "admin/disabled", null); await text(p, "#todo", "一切正常");
  await put(p, "device/lastSeen", Date.now() - 60000); await text(p, "#todo", "現在無法判斷");
}));
test("owner: extends an expired person by 30 days, and can take it back", () => page({ path: "/owner/", init: { __signedIn: OWNER } }, async p => {
  await p.waitForSelector("[data-ext]"); const exp = () => p.evaluate(() => __fb.db.access["old@example,com"]), was = await exp(); assert.equal(await p.locator("[data-ext]").count(), 1);
  await p.click("[data-ext]"); await p.waitForSelector(".toast-undo"); const now = await exp(); assert.ok(now.expires > Date.now() + 29 * 864e5 && now.role === was.role && now.email === was.email); assert.equal(await p.locator("[data-ext]").count(), 0);
  await p.click(".toast-undo"); await p.waitForSelector("[data-ext]"); assert.equal((await exp()).expires, was.expires);
}));
test("admin: a change can be undone, unless the spot changed again", () => page(admin, async p => {
  await ready(p); const go = async () => { await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.click("#modal-ok"); await p.waitForSelector(".toast-undo"); }, val = k => p.evaluate(k => k.split("/").reduce((o, x) => o?.[x], __fb.db), k);
  await go(); assert.equal(await val("parking/indoor2"), "1"); await p.click(".toast-undo"); await p.waitForTimeout(300); assert.equal(await val("parking/indoor2"), "0");
  await go(); await put(p, "parking/indoor2", "0"); await p.waitForTimeout(200); await p.click(".toast-undo"); await text(p, "#toast-wrap", "沒有復原"); assert.equal(await val("parking/indoor2"), "0");
}));
test("user: spot details use the saved history", () => page({}, async p => {
  await text(p, "#pickId", "I2"); await p.waitForTimeout(300); await p.click('#list [data-k="indoor1"]'); assert.equal(await p.locator("#sHist .e").count(), 3);
  await p.keyboard.press("Escape"); await p.click('#list [data-k="indoor3"]'); await text(p, "#sSince", "還沒有紀錄"); await text(p, "#sHist", "還沒有進出紀錄");
}));
test("pages do not jump while loading, and do nothing when idle", async () => {
  for (const o of [{}, admin]) await page({ ...o, size: { width: 390, height: 844 } }, async p => {
    await p.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput) __cls += e.value; })).observe({ type: "layout-shift", buffered: true }); });
    for (let i = 0; i < 4; i++) { await p.reload(); await p.waitForTimeout(1500); const cls = await p.evaluate(() => __cls); assert.ok(cls < 0.05, `layout shift ${cls}`); }
    if (!chrome) return;      // 這個計數只有 Chromium 有
    const c = await p.context().newCDPSession(p); await c.send("Performance.enable"); const styles = async () => (await c.send("Performance.getMetrics")).metrics.find(m => m.name === "RecalcStyleCount").value;
    const a = await styles(); await p.waitForTimeout(2000); const n = await styles() - a; assert.ok(n < 30, `${n} style updates in 2 s`);
  });
});
test("user: settings menu switches the view and closes with Escape", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click("#bSet"); await p.click("#b3d"); assert.equal(await p.textContent("#b3dV"), "平面"); assert.equal(await p.evaluate(() => document.getElementById("lot").classList.contains("d3")), false);
  await p.keyboard.press("Escape"); assert.equal(await p.isVisible("#setMenu"), false); assert.equal(await p.evaluate(() => document.activeElement.id), "bSet");
}));
test("user: tapping a notification focuses the open page or opens one", async () => {
  const on = {}, done = []; let wins = [];
  const self = { addEventListener: (n, f) => on[n] = f, registration: { scope: "https://x/user/" }, clients: { matchAll: async () => wins, openWindow: u => done.push("open " + u) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../user/sw.js"), "utf8"), { self, URL, location: { origin: "https://x" } });
  const tap = async () => { let w; on.notificationclick({ notification: { close() {} }, waitUntil: x => w = x }); await w; };
  await tap(); wins = [{ url: "https://x/user/?car", focus: () => done.push("focus") }]; await tap(); assert.deepEqual(done, ["open ./", "focus"]);
});

test("admin: owner sees live numbers", () => page(admin, async p => { await ready(p); assert.equal(await p.isVisible("#login-overlay"), false); }));
test("admin: cards show how long a spot has been taken or free", () => {
  const h = 3600000, d = seed(); d.events.c.ts = Date.now() - 13 * h; d.events.b.ts = Date.now() - 14 * h; d.events.a.ts = Date.now() - 15 * h;
  return page({ ...admin, seed: d }, async p => {
    const at = k => `.spot-card[data-key="${k}"] .sc-for`;
    await text(p, at("indoor1"), "久停 13 小時"); await text(p, at("indoor4"), "已停 3 小時"); await text(p, at("indoor2"), "已空 5 小時");
    assert.equal(await p.textContent(at("outdoor3")), ""); assert.equal(await p.textContent(at("outdoor4")), "");   // no record; under maintenance
  });
});
test("admin: works when the browser blocks storage", () => page(admin, async p => {
  await p.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }));
  await p.reload(); await ready(p);
}));
test("admin: maintenance is saved and logged with server time", () => page({ ...admin, init: { __signedIn: OWNER, __skew: 3600000 } }, async p => {
  await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.click("#modal-alt"); await text(p, "#toast-wrap", "已設為維修中");
  assert.equal(await db(p, "admin/disabled/indoor2"), true);
  const log = Object.values(await db(p, "maintLog")).find(x => x.key === "indoor2"); assert.ok(Math.abs(log.ts - Date.now() - 3600000) < 60000);
}));
test("admin: a failed log entry does not hide that maintenance was set", () => page({ ...admin, init: { __signedIn: OWNER, __denied: ["maintLog"] } }, async p => {
  await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.click("#modal-alt");
  await text(p, "#toast-wrap", "已設為維修中"); await text(p, "#toast-wrap", "維修紀錄沒有寫入");
}));
test("admin: floor plan works from the keyboard", () => page(admin, async p => {
  await ready(p); await p.keyboard.press("3"); await p.focus('.fp-spot[data-key="indoor2"]'); await p.keyboard.press("Enter");
  await p.keyboard.press("1"); assert.equal(await p.textContent("#page-title"), "停車場平面圖");
  await p.keyboard.press("Enter"); await p.waitForFunction(() => __fb.db.parking.indoor2 === "1");
}));
test("admin: weight shows once a sensor reports it, and flags a mismatch", () => page(admin, async p => {
  await ready(p); const w = k => p.locator(`.spot-card[data-key="${k}"] .sc-w`); assert.equal(await w("indoor1").isVisible(), false);
  await put(p, "admin/weightThreshold", 500); await put(p, "sensors", { indoor1: 1250, indoor2: { weight: 900 }, outdoor4: 100 });
  await text(p, '.spot-card[data-key="indoor1"] .sc-w', "重量 1,250"); assert.doesNotMatch(await w("indoor1").textContent(), /不符/);
  await text(p, '.spot-card[data-key="indoor2"] .sc-w', "不符"); assert.equal(await w("outdoor4").isVisible(), false);
  await put(p, "parking/indoor2", "1"); await p.waitForFunction(() => !document.querySelector('.spot-card[data-key="indoor2"] .sc-w').textContent.includes("不符"));
}));
test("admin: the dialog closes when its spot changes, or when access is removed", async () => {
  const hidden = p => p.waitForFunction(() => document.getElementById("modal-bg").classList.contains("hidden"));
  await page(admin, async p => { await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await put(p, "parking/indoor3", "1"); await p.waitForTimeout(200); assert.ok(await p.isVisible("#modal-bg")); await put(p, "parking/indoor2", "1"); await hidden(p); await text(p, "#toast-wrap", "剛剛變了"); assert.equal(await db(p, "parking/indoor2"), "1"); });
  await page({ path: "/", init: { __signedIn: "staff@example.com" } }, async p => { await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await put(p, "access/staff@example,com", null); await p.waitForSelector("#login-overlay", { state: "visible" }); await hidden(p); });
});
test("admin: a lost connection is shown, then cleared", () => page(admin, async p => {
  await ready(p); await p.evaluate(() => __fb.online(false)); await text(p, "#device-banner", "連線中斷"); assert.ok(await p.evaluate(() => document.getElementById("top-live-dot").classList.contains("bad")));
  await p.evaluate(() => __fb.online(true)); await p.waitForFunction(() => !document.getElementById("device-banner").textContent && !document.getElementById("top-live-dot").classList.contains("bad"));
}));
test("admin: the badge counts new events and clears when opened", () => page({ ...admin, storage: { evSeen: String(Date.now() - 2.5 * 3600000) } }, async p => {
  await ready(p); await p.waitForFunction(() => document.getElementById("sb-events-badge").textContent === "2"); await p.click('.sb-item[data-tab="events"]');
  await p.click('.sb-item[data-tab="overview"]'); assert.equal(await p.textContent("#sb-events-badge"), "");
}));
test("admin: tapping a card can mark it taken, or put it back in service", () => page(admin, async p => {
  await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.click("#modal-ok"); await text(p, "#kpi-free", "3"); assert.equal(await db(p, "parking/indoor2"), "1");
  await p.click('.spot-card[data-key="outdoor4"] .btn-manage'); assert.equal(await p.textContent("#modal-ok"), "恢復使用"); await p.click("#modal-ok"); await text(p, "#toast-wrap", "已恢復");
  assert.ok(!await db(p, "admin/disabled/outdoor4"));
}));
test("admin: Escape cancels a dialog without writing", () => page(admin, async p => {
  await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); await p.keyboard.press("Escape");
  assert.equal(await p.isVisible("#modal-bg"), false); assert.equal(await db(p, "parking/indoor2"), "0");
}));
test("admin: custom role only gets its own buttons; expired and unknown accounts are refused", async () => {
  await page({ path: "/", init: { __signedIn: "staff@example.com" } }, async p => {
    await ready(p); await p.click('.spot-card[data-key="indoor2"] .btn-manage'); assert.equal(await p.textContent("#modal-ok"), "設為維修中"); assert.equal(await p.isVisible("#modal-alt"), false);
  });
  await page({ path: "/", init: { __signedIn: "old@example.com" } }, p => text(p, "#login-error", "到期"));
  await page({ path: "/", init: { __signedIn: "nobody@example.com" } }, p => text(p, "#login-error", "還沒有被業主授權"));
});
test("admin: CSV export has every event and quotes odd labels", () => page({ ...admin, seed: { ...seed(), events: { ...seed().events, z: { ts: Date.now() - 1000, key: "gate", label: '=1+1,"x"', occ: 1, prev: 0 } } } }, async p => {
  await ready(p); await p.click('.sb-item[data-tab="events"]');
  const [d] = await Promise.all([p.waitForEvent("download"), p.click("#btn-export")]); const csv = fs.readFileSync(await d.path(), "utf8");
  assert.equal(csv.trim().split("\r\n").length, 12); assert.ok(csv.includes(`"'=1+1,""x""",有車,空位`));
}));

test("owner: grant access, refuse duplicates and bad email", () => page(owner, async p => {
  await text(p, "#count", "共 3 人"); assert.equal(await p.isVisible("#f-email"), false); await p.click("#form-box > summary"); const add = async e => { await p.fill("#f-email", e); await p.click("#f-save"); };
  await add("nope"); await text(p, "#form-msg", "格式不正確"); await add("staff@example.com"); await text(p, "#form-msg", "已經授權過");
  await add("New@Example.com"); await text(p, "#count", "共 4 人"); assert.equal((await db(p, "access/new@example,com")).role, "admin");
}));
test("owner: revoke asks first", () => page(owner, async p => {
  await text(p, "#count", "共 3 人"); await p.click('[data-del="staff@example,com"]'); await p.click("#modal-cancel"); assert.ok(await db(p, "access/staff@example,com"));
  await p.click('[data-del="staff@example,com"]'); await p.click("#modal-ok"); await text(p, "#count", "共 2 人");
}));

// Folded parts are checked too
const openAll = p => p.evaluate(() => { document.querySelectorAll("details:not(.log-spots)").forEach(d => d.open = true); const m = document.getElementById("setMenu"); if (m) m.hidden = false; });

// Layout, in both languages: nothing wider than the screen, language button never on top of another control, no Chinese left in English mode
const PAGES = { user: { path: "/user/" }, admin, owner, "admin sign-in": { path: "/" }, "owner sign-in": { path: "/owner/" } };
for (const [name, o] of Object.entries(PAGES)) for (const lang of ["zh", "en"]) test(`layout: ${name} (${lang})`, async () => {
  for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1280, 800]]) await page({ ...o, lang, size: { width, height } }, async p => {
    await p.waitForTimeout(500); await openAll(p);
    for (const tab of name === "admin" ? ["events", "map", "overview"] : [null]) {
      if (tab) await p.evaluate(t => document.querySelector(`.sb-item[data-tab="${t}"]`).click(), tab);
      const r = await p.evaluate(slack => {      // WebKit rounds fractional widths up by a pixel
        const bad = [], shown = [...document.querySelectorAll("[data-lang]")].filter(b => { const r = b.getBoundingClientRect(); return r.width && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
        if (document.documentElement.scrollWidth > innerWidth + slack) bad.push("wider than the screen by " + (document.documentElement.scrollWidth - innerWidth));
        if (shown.length !== 1) bad.push("language buttons reachable: " + shown.length);
        for (const b of shown) { const a = b.getBoundingClientRect(); document.querySelectorAll("button,a,input").forEach(e => { if (e === b) return; const c = e.getBoundingClientRect(); if (c.width && getComputedStyle(e).visibility !== "hidden" && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1 && b.parentElement.contains(e)) bad.push("language button overlaps " + (e.id || e.className)); }); }
        const left = []; const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) { const e = w.currentNode.parentElement; if (/[一-鿿]/.test(w.currentNode.nodeValue) && !e.closest("script,style,[data-lang]")) left.push(w.currentNode.nodeValue.trim()); }
        return { bad, left };
      }, chrome ? 0 : 1);
      assert.deepEqual(r.bad, [], `${width}px ${tab || ""}`); if (lang === "en") assert.deepEqual(r.left, [], "untranslated");
    }
  });
});

// WCAG AA contrast for all visible text, light and dark
const DARK = { user: { sp_mode: '"night"' }, admin: { dark: "1" }, owner: { dark: "1" } };
for (const name of ["user", "admin", "owner"]) for (const dark of [false, true]) test(`contrast: ${name} ${dark ? "dark" : "light"}`, () => page({ ...PAGES[name], storage: dark ? DARK[name] : {} }, async p => {
  await p.waitForTimeout(4200); await openAll(p);
  for (const tab of name === "admin" ? ["overview", "events", "map"] : [null]) {
    if (tab) { await p.evaluate(t => document.querySelector(`.sb-item[data-tab="${t}"]`).click(), tab); await p.waitForTimeout(400); }
    assert.deepEqual(await p.evaluate(() => {
      const rgba = c => { const m = c.match(/[\d.]+/g).map(Number), k = c.startsWith("color(") ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : m[3]]; };
      const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3]));
      const lum = c => { const a = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; };
      const bad = new Set(), w = document.createTreeWalker(document.body, 4);
      while (w.nextNode()) {
        const t = w.currentNode.nodeValue.trim(), e = w.currentNode.parentElement; if (!t || e.closest("script,style,.lot,[aria-hidden=true],:disabled")) continue;
        const cs = getComputedStyle(e); if (!e.getBoundingClientRect().width || cs.visibility === "hidden") continue;
        const layers = []; let op = 1; for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x); op *= +c.opacity; layers.push(rgba(c.backgroundColor)); if (layers.at(-1)[3] === 1) break; }
        if (op < .95) continue;
        const bg = layers.reverse().reduce((b, l) => over(l, b), [255, 255, 255]), a = lum(over(rgba(cs.color), bg)), b = lum(bg), size = parseFloat(cs.fontSize);
        const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (ratio < (size >= 24 || (size >= 18.6 && +cs.fontWeight >= 700) ? 3 : 4.5)) bad.add(`${e.className || e.tagName} "${t.slice(0, 16)}" ${ratio.toFixed(2)}`);
      }
      return [...bad];
    }), [], tab || name);
  }
}));

// Accessibility audit (axe): screen reader names, landmarks, headings
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"), tab = t => p => p.evaluate(t => document.querySelector(`.sb-item[data-tab="${t}"]`).click(), t);
for (const [name, o, act] of [["user", {}], ["user settings", {}, p => p.click("#bSet")], ["user sheet", {}, p => p.click('#list [data-k="indoor3"]')], ["admin", admin], ["admin dialog", admin, p => p.click('.spot-card[data-key="indoor2"] .btn-manage')],
  ["admin events", admin, tab("events")], ["admin floor plan", admin, tab("map")], ["admin sign-in", { path: "/" }], ["owner", owner, p => openAll(p)], ["owner sign-in", { path: "/owner/" }]])
  test(`axe: ${name}`, () => page(o, async p => {
    if (o === admin) await ready(p); else await p.waitForTimeout(800); if (act) await act(p); await p.waitForTimeout(500); await p.evaluate(AXE);
    assert.deepEqual(await p.evaluate(async () => (await axe.run({ runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] })).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(" ")).join(", ")}`)), []);
  }));

test("user: one main card at a time, and it fits the first screen", async () => {
  for (const [size, storage] of [[{ width: 360, height: 640 }], [{ width: 360, height: 640 }, { sp_flat: "1" }], [{ width: 375, height: 667 }], [{ width: 390, height: 844 }]]) await page({ size, storage }, async p => {
    const seen = () => p.evaluate(() => ["endGuide", "pick", "mine"].filter(i => !document.getElementById(i).hidden)), fits = id => p.evaluate(id => document.querySelector(id).getBoundingClientRect().bottom <= document.querySelector(".dock .in").getBoundingClientRect().top, id);
    await text(p, "#pickTitle", "帶我去這格"); await text(p, "#pickSub", "左手邊第 2 格"); assert.deepEqual(await seen(), ["pick"]); assert.ok(await fits("#pick")); assert.ok(await fits("#quick"), `hold button hidden at ${size.width}x${size.height}`);
    await p.click("#qHold"); await p.waitForSelector("#hold:not([hidden])"); assert.deepEqual(await seen(), ["endGuide"]); await text(p, "#egHow", "進入口直走，左手邊第 2 格"); assert.ok(await fits("#endGuide")); assert.equal(await p.getAttribute("#quick", "hidden"), "");
    await put(p, "parking/indoor2", "1"); await p.waitForTimeout(600); assert.deepEqual(await seen(), ["mine"]); assert.ok(await fits("#mine"));
    await p.click("#mineGo"); await text(p, "#endGuideT", "帶你回到 I2"); assert.deepEqual(await seen(), ["endGuide"]);
  });
});
test("user: with the sensor offline the buttons still fit and the advice is careful", async () => {
  for (const size of [{ width: 375, height: 667 }, { width: 393, height: 720 }, { width: 393, height: 760 }, { width: 393, height: 844 }]) await page({ size }, async p => {
    await text(p, "#pickId", "I2"); await put(p, "device/lastSeen", null); await p.waitForTimeout(500); assert.ok(await p.locator("#offline").isVisible()); await text(p, "#pickSub", "以現場為準");
    assert.ok(await p.evaluate(() => document.querySelector("#quick").getBoundingClientRect().bottom <= document.querySelector(".dock .in").getBoundingClientRect().top), `${size.width}x${size.height}`);
  });
});
test("user: the toolbar tucks away behind a labelled tab, and help says where things went", () => page({ size: { width: 393, height: 760 }, storage: { sp_list: null } }, async p => {
  await text(p, "#pickId", "I2"); const y = q => p.evaluate(q => document.querySelector(q).getBoundingClientRect().top, q), H = 760, seen = async q => { await p.waitForTimeout(450); return await y(q) < H; };
  assert.equal(await p.evaluate(() => document.querySelector("#listBox").open), false); await text(p, "#listH", "4 空"); assert.ok(await seen(".dock")); assert.ok(!await seen("#dockTab"));
  await p.mouse.move(100, 700); await p.mouse.wheel(0, 200); assert.ok(!await seen(".dock"), "tucked"); assert.ok(await seen("#dockTab")); assert.ok(await p.evaluate(() => document.querySelector(".dock").inert));
  await text(p, "#dockTab", "提醒・我的車・分享"); await p.click("#dockTab"); assert.ok(await seen(".dock")); await p.click("#bAlert");
  await p.click("#listH"); assert.ok(await p.locator('#list [data-k="indoor1"]').isVisible()); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  await p.click("#bHelp"); assert.ok(await p.locator("#help").isVisible()); await text(p, "#help", "點畫面底部的「工具」"); await p.goBack(); await p.waitForFunction(() => !document.querySelector("#help").open);
  await p.click("#pick"); assert.ok(!await seen(".dock"), "out of the way while guiding"); await p.click("#endGuide"); assert.ok(await seen(".dock"));
  await p.reload(); await text(p, "#pickId", "I2"); assert.ok(await p.evaluate(() => document.querySelector("#listBox").open), "remembered");
}));
test("user: choosing near the entrance changes the suggestion and is remembered", () => page({}, async p => {
  await text(p, "#pickId", "I2"); await p.click("#qPref"); await text(p, "#pickId", "O1"); await text(p, "#pickSub", "右手邊第 1 格"); await p.reload(); await text(p, "#pickId", "O1");
}));
test("user: double taps and a damaged saved record do no harm", async () => {
  await page({}, async p => {
    await text(p, "#pickId", "I2"); await p.click('#list [data-k="indoor3"]'); await p.evaluate(() => { const b = document.querySelector("#sPark"); b.click(); b.click(); });
    await text(p, "#mineId", "I3"); assert.equal(await p.evaluate(() => JSON.parse(localStorage.sp_mycar).key), "indoor3"); assert.ok(await p.evaluate(() => document.querySelector("#sheet").inert));
  });
  await page({ storage: { sp_mycar: '{"key":null,"ts":1}' } }, async p => { await text(p, "#free", "4"); assert.ok(await p.locator("#mine").isHidden()); });
});

// ── 3D scene (WebGL) ── ?gl lets it run on the software renderer that test machines have
const page3 = async (o, fn) => { const b = await engine.launch(chrome ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
  try { const p = await open(b, srv.url, { path: "/user/?gl&day", gl: 1, size: { width: 390, height: 844 }, ...o }); if (o.admin3) { await ready(p); await p.click('.bn-item[data-tab="map"]'); } await p.waitForFunction(() => window.__lot3d && document.querySelector("#stage.gl, .floor-plan.on3"), null, { timeout: 30000 }); await p.evaluate(() => __lot3d.step(2, 10)); await fn(p, (sec, fps = 10) => p.evaluate(([s, f]) => { __lot3d.step(s, f); return __lot3d.info(); }, [sec, fps])); assert.deepEqual(p.errors, []); } finally { await b.close(); } };
const spot = (p, k) => p.evaluate(k => { const r = __lot3d.rect(k); return [r.x + r.width / 2, r.y + r.height / 2]; }, k);
test("3D: cars drive in and out with the sensors", () => page3({}, async (p, run) => {
  assert.deepEqual((await run(0)).cars, [true, false, false, true, false, true, false, false]);
  await put(p, "parking/indoor2", "1"); let i = await run(1); assert.deepEqual(i.moving, ["indoor2"]); i = await run(4); assert.deepEqual(i.moving, []); assert.ok(i.cars[1]);
  await put(p, "parking/indoor2", "0"); i = await run(1); assert.deepEqual(i.moving, ["indoor2"]); i = await run(6); assert.deepEqual(i.moving, []); assert.ok(!i.cars[1]);
  await put(p, "parking/indoor2", "1"); await run(1); await put(p, "parking/indoor2", "0"); i = await run(7); assert.ok(!i.cars[1] && !i.moving.length, "leaves again halfway in");
}));
test("3D: tapping a spot opens it, dragging turns the view, reset puts it back", () => page3({}, async (p, run) => {
  const [x, y] = await spot(p, "outdoor1"); await p.mouse.click(x, y); await text(p, "#sId", "O1"); await p.keyboard.press("Escape"); await run(2);
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 120, y, { steps: 4 }); await p.mouse.up(); const v = (await run(1.5)).view; assert.ok(Math.abs(v.az + 7) > 20, `turned ${v.az}`); assert.equal(await p.evaluate(() => document.querySelector("#sheet").classList.contains("show")), false);
  await p.click("#resetView"); assert.ok(Math.abs((await run(3)).view.zoom - 1) < .02); assert.ok(await p.locator("#resetView").isHidden());
}));
test("3D: the roof is out of the way until asked for", () => page3({}, async (p, run) => {
  assert.equal((await run(3)).roof, 0); await text(p, "#bRoof", "雨棚已收起"); await p.click("#bRoof"); assert.equal((await run(3)).roof, 1); assert.equal(await p.getAttribute("#bRoof", "aria-pressed"), "true"); await p.click("#bRoof"); assert.equal((await run(3)).roof, 0);
}));
test("3D: guiding plays the drive once, then shows the whole lot", () => page3({}, async (p, run) => {
  await p.click("#pick"); let i = await run(1); assert.equal(i.route, "indoor2"); assert.ok(i.tour); i = await run(5); assert.ok(!i.tour); assert.equal(i.route, "indoor2");
  await p.click("#endGuide"); assert.equal((await run(.2)).route, null);
}));
test("3D: stops drawing when nothing happens, and can be switched off", () => page3({}, async p => {
  await p.evaluate(() => __lot3d.wake(100)); await p.waitForFunction(() => !__lot3d.running(), null, { timeout: 25000 });
  await p.click("#bSet"); await p.click("#b3d"); assert.equal(await p.evaluate(() => document.querySelector("#stage").classList.contains("gl")), false); assert.ok(await p.locator("#rowIn .bay").first().isVisible());
}));
test("3D: falls back to the simple view when the graphics chip gives up", () => page3({}, async p => {
  await p.evaluate(() => document.querySelector(".gl3").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()); await p.waitForFunction(() => !document.querySelector("#stage").classList.contains("gl")); assert.equal(await p.locator(".gl3").count(), 0);
  await put(p, "parking/indoor2", "1"); await text(p, "#free", "3");
}));
test("3D: reduced motion changes at once, without animation", async () => { const b = await engine.launch(chrome ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
  try { const p = await open(b, srv.url, { path: "/user/?gl", gl: 1, reduced: true }); await p.waitForFunction(() => window.__lot3d, null, { timeout: 30000 }); await put(p, "parking/indoor2", "1"); await p.click("#pick"); const i = await p.evaluate(() => { __lot3d.step(.1); return __lot3d.info(); }); assert.deepEqual(i.moving, []); assert.ok(i.cars[1] && !i.tour); assert.deepEqual(p.errors, []); } finally { await b.close(); } });
test("3D: the admin map opens the change dialog, and can go back to flat", () => page3({ path: "/?gl", init: { __signedIn: OWNER }, admin3: 1 }, async (p, run) => {
  await put(p, "parking/indoor2", "1"); await run(5); assert.ok((await run(0)).cars[1]);
  const [x, y] = await spot(p, "indoor2"); await p.mouse.click(x, y); await text(p, "#modal-bg", "I2"); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  await put(p, "admin/weightThreshold", 500); await put(p, "sensors", { indoor2: 1250, indoor3: 900 }); await p.waitForTimeout(200); await run(1);
  assert.deepEqual(await p.evaluate(() => __lot3d.weights()), ["", "1,250", "900!", "", "", "", "", ""]);
  await p.focus('.fp-spot[data-key="outdoor1"]'); await p.keyboard.press("Enter"); await text(p, "#modal-bg", "O1"); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  await p.click("#btn-map3"); assert.ok(await p.locator('#map-grid-indoor [data-key="indoor2"]').isVisible()); assert.ok(await p.locator("#map3").isHidden());
}));
test("3D: morning, evening and night light all draw without errors", async () => {
  for (const q of ["&day=6.5", "&day=17.5", "&night"]) await page3({ path: "/user/?gl" + q }, async (p, run) => { await put(p, "parking/indoor2", "1"); const i = await run(5); assert.ok(i.cars[1]); assert.ok(i.calls > 20); });
});
test("user: my car — a plate is checked, saved, and shown on the row", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click("#rideRow"); await p.waitForSelector("#ride[open]");
  await p.fill("#rideIn", "eab1234"); await p.press("#rideIn", "Enter"); await text(p, "#rideHint", "電動車");
  assert.equal(await p.inputValue("#rideIn"), "EAB-1234");
  assert.equal(await p.getAttribute('#rideTypes [data-v="ev"]', "aria-checked"), "true");
  await p.click("#rideSave"); await p.waitForSelector("#ride", { state: "hidden" });
  assert.deepEqual(JSON.parse(await p.evaluate(() => localStorage.getItem("sp_ride"))).plate, "EAB-1234");
  await text(p, "#rideP", "EAB-1234");
}));
test("user: my car — a bad plate is refused and nothing is saved", () => page({}, async p => {
  await text(p, "#free", "4"); await p.click("#rideRow"); await p.waitForSelector("#ride[open]");
  await p.fill("#rideIn", "AB"); await p.press("#rideIn", "Enter"); await p.click("#rideSave");
  await text(p, "#rideHint", "車號格式不對"); assert.equal(await p.evaluate(() => localStorage.getItem("sp_ride")), null);
  assert.ok(await p.evaluate(() => document.getElementById("ride").open));
}));
test("user: parking writes the car: plate only to cars/, type and color to looks/", () => page({ storage: { sp_ride: '{"plate":"ABC-1234","type":"van","color":"blue","share":true}' } }, async p => {
  await text(p, "#free", "4"); await p.click('#list [data-k="indoor1"]'); await p.click("#sPark");
  await p.waitForTimeout(400);
  const c = await db(p, "cars/indoor1"), l = await db(p, "looks/indoor1");
  assert.equal(c && c.plate, "ABC-1234"); assert.equal(c && c.type, "van"); assert.ok(c.by && c.by.length >= 16, "secret id");
  assert.equal(l && l.type, "van"); assert.equal(l && l.color, "blue"); assert.equal(l && l.plate, undefined, "no plate in the public copy");
}));
test("user: leaving clears the car (off flag, no plate kept)", () => page({ storage: { sp_ride: '{"plate":"ABC-1234","type":"van","color":"blue","share":true}' } }, async p => {
  await text(p, "#free", "4"); await p.click('#list [data-k="indoor1"]'); await p.click("#sPark");
  await p.waitForSelector("#mine:not([hidden])"); await p.click("#mineClear"); await p.waitForTimeout(300);
  const c = await db(p, "cars/indoor1"); assert.equal(c && c.off, true); assert.equal(c && c.plate, undefined);
}));
test("admin: a parked car shows its plate and type on the spot card", () => page({ ...admin }, async p => {
  await ready(p); await put(p, "cars/indoor1", { plate: "ABC-1234", type: "van", color: "blue", by: "x".repeat(20), ts: Date.now() });
  await text(p, '[data-car="indoor1"]', "ABC-1234"); await text(p, '[data-car="indoor1"]', "藍色廂型車");
}));
test("admin: a car no longer in the lot is not shown", () => page({ ...admin, seed: { ...seed(), cars: { indoor1: { plate: "ABC-1234", type: "van", color: "blue", by: "x".repeat(20), ts: Date.now() - 3600000 * 30 } } } }, async p => {
  await ready(p); await p.waitForTimeout(300);
  assert.equal(await p.getAttribute('[data-car="indoor1"]', "hidden"), "", "hidden for a car that left long ago");
}));
test("user: 3D lot draws every car type with a plate, and the preview follows the choice", () => page({ path: "/user/?gl", gl: 1, size: { width: 390, height: 844 }, storage: { sp_ride: '{"plate":"ABC-1234","type":"van","color":"blue","share":true}' } }, async p => {
  await text(p, "#free", "4"); await p.waitForFunction(() => window.__lot3d, null, { timeout: 30000 });
  await p.click("#rideRow"); await p.waitForSelector("#ride[open]");
  for (const t of ["taxi", "pickup", "ev", "suv", "hatch", "sedan", "van"]) { await p.click(`#rideTypes [data-v="${t}"]`); }
  await p.fill("#rideIn", "EAM-2468"); await p.press("#rideIn", "Enter"); await text(p, "#rideHint", "計程車");
  assert.equal(await p.getAttribute('#rideTypes [data-v="van"]', "aria-checked"), "true", "a type the driver chose is kept over the plate guess");
  await p.click("#rideSave"); await p.waitForSelector("#ride", { state: "hidden" }); await p.waitForTimeout(400);
}));
test("user: 3D lot shows a parked car as its public type and color", () => page({ path: "/user/?gl", gl: 1, size: { width: 390, height: 844 } }, async p => {
  await text(p, "#free", "4"); await p.waitForFunction(() => window.__lot3d, null, { timeout: 30000 });
  await put(p, "parking/indoor2", "1"); await put(p, "looks/indoor2", { type: "taxi", color: "yellow", ts: Date.now() });
  await p.waitForTimeout(500); await p.evaluate(() => __lot3d.step(1, 10));
  const looks = await p.evaluate(() => __lot3d.looks()); assert.match(looks[1] || "", /^taxi\//, "indoor2 is drawn as the taxi");
  await put(p, "looks/indoor2", { type: "taxi", color: "yellow", ts: Date.now() - 3600000 * 30 });
  await p.waitForTimeout(500); await p.evaluate(() => __lot3d.step(1, 10)); assert.ok(!(await p.evaluate(() => __lot3d.looks()))[1], "an old record is not used");
}));
