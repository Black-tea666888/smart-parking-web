// In-memory stand-in for the Firebase SDK, so the pages can be tested without touching the live project.
// The test sets window.__seed (database), window.__users and window.__signedIn before the page loads.
const W = window;
const T0 = Date.now();
const F = W.__fb = W.__fb || { db: structuredClone(W.__seed || {}), subs: new Set(), writes: [], connected: W.__connected !== false, denied: W.__denied || [], user: null, authSubs: new Set(), skew: W.__skew || 0 };
const parts = p => p.split("/").filter(Boolean);
const read = p => {
  if (p === ".info/connected") return F.connected;
  if (p === ".info/serverTimeOffset") return F.skew;
  let v = F.db; for (const k of parts(p)) { v = v && typeof v === "object" ? v[k] : undefined; } return v === undefined ? null : v;
};
const stamp = v => v && v.__ts ? Date.now() + F.skew : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x)])) : v;
const write = (p, v) => {
  const ks = parts(p); let o = F.db; for (const k of ks.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === "object" ? o[k] : {};
  if (v === null || v === undefined) delete o[ks.at(-1)]; else o[ks.at(-1)] = stamp(v);
};
const snap = (key, v) => ({ key, val: () => v, exists: () => v !== null, child: c => snap(c, v && v[c] !== undefined ? v[c] : null), forEach: fn => { Object.entries(v || {}).forEach(([k, x]) => fn(snap(k, x))); } });
const take = r => {
  let v = read(r.path);
  if (r.order && v) {
    let e = Object.entries(v).sort((a, b) => (a[1][r.order] || 0) - (b[1][r.order] || 0));
    if (r.from !== undefined) e = e.filter(x => x[1][r.order] >= r.from);
    if (r.to !== undefined) e = e.filter(x => x[1][r.order] <= r.to);
    if (r.last) e = e.slice(-r.last);
    v = e.length ? Object.fromEntries(e) : null;
  }
  return snap(parts(r.path).at(-1), v);
};
const fire = () => { for (const s of [...F.subs]) { const x = take(s.r), j = JSON.stringify(x.val()); if (j !== s.j) { s.j = j; s.cb(x); } } };
const save = list => {
  if (list.some(([p]) => F.denied.some(d => p.startsWith(d)))) return Promise.reject(Object.assign(new Error("PERMISSION_DENIED"), { code: "PERMISSION_DENIED" }));
  list.forEach(([p, v]) => { write(p, v); F.writes.push([p, stamp(v)]); }); fire(); return Promise.resolve();
};
Object.assign(F, { set: (p, v) => { write(p, v); fire(); }, online: v => { F.connected = v; fire(); }, age: () => Date.now() - T0 });

export const initializeApp = () => ({}), getDatabase = () => ({});
export const ref = (_, path = "") => ({ path });
export const query = (r, ...m) => Object.assign({}, r, ...m);
export const orderByChild = order => ({ order }), limitToLast = last => ({ last }), startAt = from => ({ from }), endAt = to => ({ to });
export const serverTimestamp = () => ({ __ts: true });
export const onValue = (r, cb) => { const s = { r, cb, j: undefined }; F.subs.add(s); setTimeout(() => { if (F.subs.has(s) && s.j === undefined && (F.connected || r.path.startsWith(".info"))) { const x = take(r); s.j = JSON.stringify(x.val()); cb(x); } }, 20); return () => F.subs.delete(s); };
export const get = r => F.connected ? Promise.resolve(take(r)) : Promise.reject(new Error("offline"));
export const set = (r, v) => save([[r.path, v]]), remove = r => save([[r.path, null]]);
export const update = (r, o) => save(Object.entries(o).map(([k, v]) => [r.path + "/" + k, v]));
export const push = (r, v) => { const key = "p" + Date.now() + Math.random().toString(36).slice(2, 6); return save([[r.path + "/" + key, v]]); };

const tell = () => F.authSubs.forEach(cb => cb(F.user));
const login = (_, email, pw) => { const u = (W.__users || {})[email]; if (!u || u.pw !== pw) return Promise.reject(Object.assign(new Error(), { code: "auth/invalid-credential" })); F.user = { email, emailVerified: u.verified !== false }; tell(); return Promise.resolve({ user: F.user }); };
export const getAuth = () => ({});
export const onAuthStateChanged = (_, cb) => { F.authSubs.add(cb); setTimeout(() => { if (W.__signedIn && !F.user) F.user = { email: W.__signedIn, emailVerified: true }; cb(F.user); }, 10); };
export const signInWithEmailAndPassword = login;
export const signOut = () => { F.user = null; tell(); return Promise.resolve(); };
export const createUserWithEmailAndPassword = (_, email, pw) => { (W.__users = W.__users || {})[email] = { pw, verified: false }; return login(_, email, pw); };
export const sendEmailVerification = () => Promise.resolve(), sendPasswordResetEmail = () => Promise.resolve();

export const initializeAppCheck = () => ({});
export class ReCaptchaEnterpriseProvider {}
export class GoogleAIBackend {}
export const getAI = () => ({});
export const getGenerativeModel = () => ({ generateContentStream: () => W.__ai ? Promise.resolve({ stream: (async function* () { yield { text: () => W.__ai }; })() }) : Promise.reject(new Error("no AI in tests")) });
