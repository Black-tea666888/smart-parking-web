// 只快取本頁的外殼檔案；車位資料一律即時從 Firebase 取得
const CACHE = "sp-user-v46";
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./qr.png", "/i18n.js", "/cars.js", "./lot3d.js", "./three.min.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// 點空位通知：回到已開著的頁面，沒開就打開
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.registration.scope));
    return w ? w.focus() : self.clients.openWindow("./");
  }));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const nav = e.request.mode === "navigate";
  // 先拿網路最新版，失敗才用快取；只存成功的回應（404／500 不會蓋掉好的版本）
  // 頁面一律存成 ./，?car、?show 這些捷徑離線時也打得開
  e.respondWith(
    fetch(e.request)
      .then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(nav ? "./" : e.request, copy)); } return r; })
      .catch(() => caches.match(nav ? "./" : e.request).then(m => m || caches.match(e.request, {ignoreSearch: true})))
  );
});
