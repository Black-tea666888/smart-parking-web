// 立體停車場（WebGL）。index.html 先畫 CSS 版，這裡載入成功後才接手；不支援的裝置就一直用 CSS 版。
// three.min.js 是 three 0.180（MIT）只留下用到的部分，用 esbuild 打包：見 README「立體停車場」。
import * as T from "./three.min.js";

const COL = { free: 0x35e8c6, taken: 0xff5b5b, held: 0xf5b700, myheld: 0xf5b700, off: 0x8d99a6, wait: 0x4b5866 };
const CAR = [0xdfe5ea, 0x2f3d49, 0x8fa0b0, 0x1f5f8f, 0xf1f3f5, 0x4d6070, 0xb23a3a, 0x27405a];
const PITCH = 2.7, ROW = 5.9, R = 2.6, FAR = 13;      // 公尺：車位間距、車位中心離車道、轉彎半徑、車子從多遠開進來
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const FONT = '"Inter","Noto Sans TC",system-ui,-apple-system,"PingFang TC",sans-serif';

export function createLot(stage, { keys, label, tr = s => s, onPick, onView, onFail, show = false, force = false, foot = 0 }) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas"); canvas.className = "gl3"; canvas.setAttribute("aria-hidden", "true");
  // 只有軟體模擬、沒有顯示晶片的裝置會很卡，直接不用
  const ctx = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power", failIfMajorPerformanceCaveat: !force });
  if (!ctx) return null;
  const gl = new T.WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true });
  gl.setClearColor(0, 0); gl.toneMapping = T.ACESFilmicToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .5, 200);
  { const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(new T.RoomEnvironment(), .04).texture; pm.dispose(); }

  // ── 小工具 ──
  const box = (w, h, d, x, y, z) => { const g = new T.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
  const std = (color, rough = .7, metal = 0, more = {}) => new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...more });
  const glow = (color, opacity = 1, map = null, more = {}) => new T.MeshBasicMaterial({ color, map, opacity, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, ...more });
  const add = (geo, mat, x = 0, y = 0, z = 0, to = scene, cast = false, recv = false) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = recv; to.add(m); return m; };
  const paint = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const fade = paint(4, 128, (g, w, h) => { const a = g.createLinearGradient(0, 0, 0, h); a.addColorStop(0, "rgba(255,255,255,0)"); a.addColorStop(1, "#fff"); g.fillStyle = a; g.fillRect(0, 0, w, h); });
  const soft = paint(128, 128, (g, w) => { const a = g.createRadialGradient(64, 64, 0, 64, 64, 64); a.addColorStop(0, "#fff"); a.addColorStop(.4, "rgba(255,255,255,.35)"); a.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = a; g.fillRect(0, 0, w, w); });
  const tag = (text, bg, fg, px = 64) => { let W = 0; const t = paint(8, 8, () => {}), c = t.image, g = c.getContext("2d");
    g.font = `700 ${px}px ${FONT}`; W = Math.ceil(g.measureText(text).width) + px; c.width = W; c.height = Math.round(px * 1.9);
    g.font = `700 ${px}px ${FONT}`; g.fillStyle = bg; const H = px * 1.6; g.beginPath(); g.roundRect(0, 0, W, H, px * .42); g.fill(); g.beginPath(); g.moveTo(W / 2 - px * .28, H - 1); g.lineTo(W / 2 + px * .28, H - 1); g.lineTo(W / 2, c.height); g.fill();
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, W / 2, H / 2 + px * .04);
    const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true, toneMapped: false })); s.center.set(.5, 0); s.scale.set(W / c.height, 1, 1).multiplyScalar(1.5); s.renderOrder = 20; return s; };
  const bx = i => (i % 4 - 1.5) * PITCH, side = i => i < 4 ? 1 : -1;    // side：1＝室內（後排），-1＝室外（前排）

  // ── 地面 ──
  const W = 12.8, Z0 = -9.2, Z1 = 11.2, D = Z1 - Z0, PX = 100;
  const floor = paint(W * PX, D * PX, (g, w, h) => {
    const X = x => (x + W / 2) * PX, Y = z => (z - Z0) * PX;
    g.fillStyle = "#10171e"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${i % 2 ? "255,255,255" : "0,0,0"},${.03 + (i % 7) * .006})`; g.fillRect((i * 7919) % w, (i * 104729) % h, 2, 2); }
    g.fillStyle = "#0b1116"; g.fillRect(0, Y(-1.95), w, 3.9 * PX);
    g.strokeStyle = "rgba(245,183,0,.85)"; g.lineWidth = 8;
    for (const s of [-1, 1]) for (let i = 0; i <= 4; i++) { const x = X((i - 2) * PITCH); g.beginPath(); g.moveTo(x, Y(s * 3.2)); g.lineTo(x, Y(s * 8.6)); g.stroke(); }
    g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 7; g.setLineDash([70, 60]); g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(w, Y(0)); g.stroke(); g.setLineDash([]);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = `800 84px ${FONT}`; g.fillStyle = "#fff";
    keys.forEach((k, i) => g.fillText(label(k), X(bx(i)), Y(-side(i) * 2.45)));
    g.fillStyle = "#1d3a30"; g.fillRect(0, Y(9), w, h - Y(9));
    g.fillStyle = "rgba(255,255,255,.25)"; g.fillRect(0, Y(9) - 5, w, 10);
  });
  const slab = add(new T.RoundedBoxGeometry(W + .3, .7, D + .3, 4, .28), std(0x10161d, .35, .6), 0, -.38, (Z0 + Z1) / 2);
  const top = add(new T.PlaneGeometry(W, D), std(0xffffff, .82, .05, { map: floor }), 0, 0, (Z0 + Z1) / 2, scene, false, true); top.rotation.x = -Math.PI / 2;
  const road = paint(128, 8, (g, w, h) => { const a = g.createLinearGradient(0, 0, w, 0); a.addColorStop(0, "rgba(20,27,35,0)"); a.addColorStop(.75, "rgba(20,27,35,.9)"); a.addColorStop(1, "rgba(20,27,35,.95)"); g.fillStyle = a; g.fillRect(0, 0, w, h); });
  for (const s of [-1, 1]) { const m = add(new T.PlaneGeometry(6, 4.4), new T.MeshBasicMaterial({ map: road, transparent: true, depthWrite: false }), s * (W / 2 + 3.1), -.03, 0); m.rotation.set(-Math.PI / 2, 0, s < 0 ? 0 : Math.PI); }
  const under = add(new T.PlaneGeometry(W * 1.5, D * 1.28), new T.MeshBasicMaterial({ map: soft, color: 0x05080c, transparent: true, opacity: .55, depthWrite: false }), 0, -.9, 1.6); under.rotation.x = -Math.PI / 2; under.renderOrder = -1;

  // 邊緣一圈光，晚上看得出輪廓
  const rimM = glow(0x35e8c6, .8), rx = W / 2 + .17, rz0 = Z0 - .17, rz1 = Z1 + .17;
  add(T.mergeGeometries([box(.05, .07, D + .1, -rx, -.32, (Z0 + Z1) / 2), box(.05, .07, D + .1, rx, -.32, (Z0 + Z1) / 2), box(W + .1, .07, .05, 0, -.32, rz0), box(W + .1, .07, .05, 0, -.32, rz1)]), rimM);

  // ── 雨棚、閘門、樹、燈 ──
  const steel = std(0xaab6c2, .3, .85), lamp = glow(0xffe2a0, 1, null, { blending: 1 }), frame = [];
  for (const x of [-5.6, 5.6]) for (const z of [-8.9, -3.35]) frame.push(box(.14, 3.1, .14, x, 1.55, z));
  for (const z of [-8.9, -3.35]) frame.push(box(11.4, .14, .18, 0, 3.1, z));
  for (const x of [-5.6, -2.8, 0, 2.8, 5.6]) frame.push(box(.1, .1, 5.6, x, 3.12, -6.12));
  // 雨棚會擋到後排的車，所以平常往上升起並淡掉，只留牌子和地上的虛線框；要看時再放下來
  const shed = new T.Group(), shedM = std(0xaab6c2, .3, .85, { transparent: true }), shedL = lamp.clone(); scene.add(shed); shedL.transparent = true;
  const shedF = add(T.mergeGeometries(frame), shedM, 0, 0, 0, shed, true);
  const roof = add(new T.BoxGeometry(11.3, .05, 5.5), std(0x9fd8ff, .08, .1, { transparent: true, opacity: .13, depthWrite: false }), 0, 3.2, -6.12, shed);
  add(new T.BoxGeometry(11.2, .05, .05), shedL, 0, 3.0, -3.3, shed); let shedU = 1, shedW = 1;
  const sign = (text, w, x, y, z) => { const t = paint(256, 80, (g, a, b) => { g.fillStyle = "#0f161d"; g.beginPath(); g.roundRect(0, 0, a, b, 18); g.fill(); g.font = `700 44px ${FONT}`; let px = 44; while (g.measureText(text).width > a - 24) g.font = `700 ${--px}px ${FONT}`; g.fillStyle = "#ffd34d"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, a / 2, b / 2 + 2); });
    return add(new T.PlaneGeometry(w, w * 80 / 256), new T.MeshBasicMaterial({ map: t, transparent: true, side: T.DoubleSide, toneMapped: false }), x, y, z); };
  const shedS = sign(tr("雨棚"), 2.6, 0, 3.62, -8.8);
  const stripe = paint(256, 16, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#f4f6f8" : "#e0483f"; g.fillRect(i * w / 8, 0, w / 8, h); } });
  const gates = [-1, 1].map(s => { const g = new T.Group(); g.position.set(s * 6.05, 0, s < 0 ? 2.05 : -2.05); scene.add(g);
    add(new T.RoundedBoxGeometry(.42, 1.15, .42, 2, .08), std(0xf5b700, .4, .2), 0, .57, 0, g, true);
    const arm = new T.Group(); arm.position.y = .95; g.add(arm); add(new T.BoxGeometry(3.9, .1, .1), new T.MeshStandardMaterial({ map: stripe, roughness: .5 }), 1.95, 0, 0, arm, true);
    arm.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; return { arm, open: 0, want: 0 }; });
  sign(tr("入口"), 1.9, -5.75, 1.75, 2.3);
  const leaf = [0x1f7a52, 0x17633f, 0x2f9164].map(c => std(c, .9, 0, { flatShading: true })), trunk = std(0x6b4b34, .9);
  [[-5.4, 1.05], [-3.5, .8], [-.7, 1], [1.1, .75], [3.4, .95], [5.4, .8]].forEach(([x, s], i) => { add(new T.CylinderGeometry(.09, .13, .8, 6), trunk, x, .4, 10.1, scene, true); const m = add(new T.IcosahedronGeometry(.8 * s, 1), leaf[i % 3], x, 1.2 * s + .25, 10.1, scene, true); m.rotation.set(i, i * 2, 0); });
  const pools = []; [-2.1, 2.25].forEach(x => { add(new T.CylinderGeometry(.045, .06, 2.4, 8), steel, x, 1.2, 9.6, scene, true); add(new T.SphereGeometry(.17, 16, 12), lamp, x, 2.45, 9.6);
    const p = add(new T.PlaneGeometry(6, 6), glow(0xffd98a, .3, soft), x, .03, 8.6); p.rotation.x = -Math.PI / 2; pools.push(p); });
  // 路燈的光錐
  const fall = paint(4, 128, (g, w, h) => { const a = g.createLinearGradient(0, 0, 0, h); a.addColorStop(0, "#fff"); a.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = a; g.fillRect(0, 0, w, h); });
  const cones3 = [-2.1, 2.25].map(x => { const m = add(new T.CylinderGeometry(.16, 1.5, 2.4, 28, 1, true), glow(0xffe0a0, .2, fall, { side: T.DoubleSide }), x, 1.22, 9.6); return m.material; });
  // 車道兩側的地燈：平常微亮，有車進出或導引時往前跑
  const LN = 21, lx = i => -6 + (i % LN) * .6, laneG = new T.BufferGeometry(); laneG.setAttribute("position", new T.Float32BufferAttribute(Array.from({ length: LN * 2 }, (_, i) => [lx(i), .06, i < LN ? -1.95 : 1.95]).flat(), 3)); laneG.setAttribute("color", new T.Float32BufferAttribute(new Float32Array(LN * 6), 3));
  const lane = new T.Points(laneG, new T.PointsMaterial({ map: soft, size: .8, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); lane.frustumCulled = false; scene.add(lane);
  const cIdle = new T.Color(0x35e8c6), cGo = new T.Color(0xffc21a), cNow = new T.Color(); let run = 0;
  function laneLights(dt, on, gold, toX, tm) { run += ((on ? 1 : 0) - run) * (still ? 1 : 1 - Math.exp(-dt * 4)); const c = laneG.attributes.color, base = scene.userData.night ? .75 : .3;
    for (let i = 0; i < LN * 2; i++) { const x = lx(i), w = Math.max(0, Math.sin(x * 1.05 - tm * 6)), lit = x <= toX + .3 ? 1 : 0, k = base + run * lit * w * w * w * 2.6; cNow.copy(gold && lit ? cGo : cIdle).multiplyScalar(k); c.setXYZ(i, cNow.r, cNow.g, cNow.b); } c.needsUpdate = true; }
  const inside = add(new T.PlaneGeometry(14, 8), glow(0xffe2b0, .25, soft), 0, .03, -6); inside.rotation.x = -Math.PI / 2; pools.push(inside);

  const hemi = new T.HemisphereLight(0xdcebff, 0x1a222b, 1), sun = new T.DirectionalLight(0xfff1dc, 3);
  sun.position.set(-9, 17, 8); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 13, bottom: -13, near: 2, far: 45 }); scene.add(hemi, sun);

  // ── 車：側面輪廓擠出，轎車、休旅車、掀背車、廂型車、貨卡、電動車，同款共用外形 ──
  const prof = (pts, w, bevel, ax) => { const s = new T.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => s.lineTo(...p));
    if (ax) for (const x of [ax, -ax]) { s.lineTo(x + .43, .34); s.absarc(x, .34, .43, 0, Math.PI, false); }
    const g = new T.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 14, bevelOffset: -bevel }); g.translate(0, 0, -(w - bevel * 2) / 2); return g; };
  const wheel = (r, w, z, ax) => T.mergeGeometries([ax, -ax].flatMap(x => [z, -z].map(z => { const g = new T.CylinderGeometry(r, r, w, 20); g.rotateX(Math.PI / 2); g.translate(x, .35, z); return g; })));
  const shape = c => { const [f, b] = [c.front, c.back], mid = (c.gl[0][0] + c.gl[c.gl.length - 1][0]) / 2;
    return { body: prof(c.body, 1.84, .13, c.ax), glass: prof(c.gl, 1.5, .09), wheels: wheel(.35, .24, .8, c.ax), hubs: wheel(.2, .02, .925, c.ax),
      paint: T.mergeGeometries([prof(c.roof, 1.4, .04), box(.09, c.top - .96, 1.53, mid, (c.top + .94) / 2, 0), ...[1, -1].map(s => box(.16, .12, .2, c.gl[c.gl.length - 1][0] - .22, 1.02, s * 1.0))].map(g => g.index ? g.toNonIndexed() : g)),
      trim: T.mergeGeometries([box(.06, .16, .84, f - .02, .52, 0), box(.05, .2, 1.3, b + .02, .45, 0), ...[1, -1].flatMap(s => [box(.018, .5, .012, mid, .7, s * .918), box(.018, .46, .012, c.gl[c.gl.length - 1][0] - .12, .68, s * .918), box(2.0, .06, .014, 0, .36, s * .915)])]),
      plates: T.mergeGeometries([box(.02, .13, .4, f + .02, .47, 0), box(.02, .13, .4, b - .02, .62, 0)]),
      head: T.mergeGeometries([.6, -.6].map(z => box(.1, .1, .42, f - .07, c.hy, z))), tail: T.mergeGeometries([box(.08, .1, .46, b + .05, c.ty, .6), box(.08, .1, .46, b + .05, c.ty, -.6), box(.06, .03, .9, b + .05, c.ty, 0)]), front: f }; };
  const SHAPES = [
    shape({ body: [[-2.12, .34], [-2.2, .62], [-2.14, .9], [-1.7, .98], [.95, .96], [1.75, .84], [2.14, .68], [2.2, .5], [2.14, .34]], gl: [[-1.85, .9], [-1.2, 1.4], [-.95, 1.45], [.05, 1.45], [.3, 1.4], [1.05, .9]], roof: [[-1.22, 1.4], [-.98, 1.49], [.08, 1.49], [.3, 1.4]], ax: 1.36, front: 2.2, back: -2.2, hy: .68, ty: .8, top: 1.45 }),
    shape({ body: [[-2.1, .34], [-2.2, .6], [-2.18, 1.02], [-2.0, 1.1], [1.0, 1.08], [1.85, .98], [2.14, .82], [2.2, .55], [2.14, .34]], gl: [[-2.08, 1.02], [-1.86, 1.62], [-1.6, 1.68], [.15, 1.68], [.4, 1.62], [1.1, 1.02]], roof: [[-1.92, 1.62], [-1.66, 1.73], [.18, 1.73], [.42, 1.62]], ax: 1.36, front: 2.2, back: -2.2, hy: .8, ty: .95, top: 1.68 }),
    shape({ body: [[-1.88, .34], [-1.96, .6], [-1.94, .94], [-1.75, 1.0], [.95, .98], [1.65, .86], [1.94, .7], [2.0, .5], [1.94, .34]], gl: [[-1.84, .92], [-1.6, 1.42], [-1.32, 1.5], [.05, 1.5], [.3, 1.44], [1.1, .92]], roof: [[-1.66, 1.42], [-1.36, 1.54], [.08, 1.54], [.32, 1.44]], ax: 1.24, front: 2.0, back: -1.96, hy: .7, ty: .86, top: 1.5 }),
    shape({ body: [[-2.14, .34], [-2.2, .6], [-2.2, 1.1], [-2.1, 1.18], [1.55, 1.14], [2.02, 1.0], [2.18, .78], [2.2, .55], [2.14, .34]], gl: [[-2.12, 1.1], [-2.06, 1.84], [-1.86, 1.92], [.95, 1.92], [1.16, 1.84], [1.82, 1.08]], roof: [[-2.1, 1.84], [-1.9, 1.98], [.98, 1.98], [1.18, 1.84]], ax: 1.42, front: 2.2, back: -2.2, hy: .82, ty: 1.0, top: 1.92 }),
    shape({ body: [[-2.14, .34], [-2.2, .6], [-2.2, 1.0], [-2.1, 1.06], [1.0, 1.06], [1.85, .98], [2.14, .84], [2.2, .56], [2.14, .34]], gl: [[-.86, 1.0], [-.74, 1.6], [-.5, 1.68], [.22, 1.68], [.46, 1.6], [1.12, 1.0]], roof: [[-.8, 1.6], [-.54, 1.73], [.25, 1.73], [.48, 1.6]], ax: 1.4, front: 2.2, back: -2.2, hy: .8, ty: .88, top: 1.68 }),
    shape({ body: [[-2.08, .34], [-2.18, .62], [-2.1, .98], [-1.8, 1.04], [1.1, .98], [1.85, .82], [2.12, .64], [2.18, .48], [2.12, .34]], gl: [[-2.0, .96], [-1.35, 1.46], [-1.0, 1.55], [-.1, 1.55], [.25, 1.46], [1.35, .9]], roof: [[-1.3, 1.47], [-1.02, 1.57], [-.98, 1.57], [-1.2, 1.47]], ax: 1.4, front: 2.18, back: -2.16, hy: .72, ty: .92, top: 1.55 })];
  const TYPE = { sedan: 0, suv: 1, hatch: 2, van: 3, pickup: 4, ev: 5, taxi: 0 };
    const M = { glass: std(0x0b1118, .06, .65), tyre: std(0x0c0f12, .9), hub: std(0xc4ccd4, .25, .9), trim: std(0x0a0e12, .5, .3), plate: std(0xf4f6f8, .5), head: new T.MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false }), shade: new T.MeshBasicMaterial({ map: soft, color: 0, transparent: true, opacity: .75, depthWrite: false }) };
  // 車牌：車頭車尾各一面
  const number = (g, S, text) => { const t = paint(256, 96, (c, w, h) => { c.fillStyle = "#f7f9fa"; c.beginPath(); c.roundRect(0, 0, w, h, 14); c.fill(); c.strokeStyle = "#1b2229"; c.lineWidth = 5; c.beginPath(); c.roundRect(5, 5, w - 10, h - 10, 10); c.stroke(); let px = 58; do c.font = `800 ${px--}px ${FONT}`; while (c.measureText(text).width > w - 28); c.fillStyle = "#10161d"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, w / 2, h / 2 + 4); });
    const m = new T.MeshBasicMaterial({ map: t, toneMapped: false }); for (const s of [1, -1]) { const p = add(new T.PlaneGeometry(.62, .23), m, s > 0 ? S.front + .06 : -S.front - .07, s > 0 ? .5 : .62, 0, g); p.rotation.y = s * Math.PI / 2; } };
  const lampTex = paint(128, 48, (c, w, h) => { c.fillStyle = "#ffd84a"; c.fillRect(0, 0, w, h); c.fillStyle = "#1b2229"; c.font = `800 32px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("TAXI", w / 2, h / 2 + 2); });
  const makeCar = (color, type = "sedan", plate = "") => { const S = SHAPES[TYPE[type] ?? 0], g = new T.Group(), body = std(color, .24, .45, { envMapIntensity: 1.35 }), tail = new T.MeshBasicMaterial({ color: 0x8a1c1c, toneMapped: false });
    const shade = add(new T.PlaneGeometry(6, 3.1), M.shade, 0, .03, 0, g); shade.rotation.x = -Math.PI / 2; shade.renderOrder = 1;      // 車底的影子，看起來才是停在地上
    add(S.body, body, 0, 0, 0, g, true); add(S.glass, M.glass, 0, 0, 0, g, true); add(S.paint, body, 0, 0, 0, g); add(S.trim, M.trim, 0, 0, 0, g); add(S.plates, M.plate, 0, 0, 0, g); add(S.wheels, M.tyre, 0, 0, 0, g); add(S.hubs, M.hub, 0, 0, 0, g); add(S.head, M.head, 0, 0, 0, g); add(S.tail, tail, 0, 0, 0, g);
    const beam = add(new T.PlaneGeometry(6, 3.4), glow(0xffeeb8, 0, soft), S.front + 2.2, .05, 0, g); beam.rotation.x = -Math.PI / 2;
    if (plate) number(g, S, plate);
    if (type === "taxi") { const m = add(new T.BoxGeometry(.2, .2, .56), new T.MeshBasicMaterial({ map: lampTex, toneMapped: false }), -.45, 1.6, 0, g); m.castShadow = true; }
    if (type === "pickup") { const bed = add(new T.BoxGeometry(1.14, .04, 1.46), M.tyre, -1.5, 1.1, 0, g); bed.receiveShadow = true; }
    g.userData = { tail: tail.color, beam: beam.material }; return g; };

  // 進場路線：沿車道直走 → 轉彎 → 開進車位。s 是走了幾公尺
  const pathOf = i => { const x = bx(i), sg = side(i), a = x - R + FAR, b = R * Math.PI / 2, c = ROW - R; return { tangent: a, end: a + b + c, x, sg }; };
  const PATH = keys.map((_, i) => pathOf(i));
  const pose = (P, s) => { if (s <= P.tangent) return { x: s - FAR, z: 0, a: 0 }; const f = (s - P.tangent) / R;
    if (f < Math.PI / 2) return { x: P.x - R + R * Math.sin(f), z: -P.sg * R * (1 - Math.cos(f)), a: P.sg * f };
    return { x: P.x, z: -P.sg * (R + s - P.tangent - R * Math.PI / 2), a: P.sg * Math.PI / 2 }; };
  const place = (o, p) => { o.position.x = p.x; o.position.z = p.z; o.rotation.y = p.a; };

  // ── 車位 ──
  const plateTex = paint(256, 512, (g, w, h) => { const a = g.createLinearGradient(0, 0, 0, h); a.addColorStop(0, "rgba(255,255,255,.04)"); a.addColorStop(1, "rgba(255,255,255,.6)"); g.fillStyle = a; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 26); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 9; g.stroke(); });
  const pTex = paint(256, 256, (g) => { g.font = `800 210px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff"; g.fillText("P", 128, 138); });
  const plateG = new T.RoundedBoxGeometry(2.3, .12, 4.9, 2, .05), plateM = std(0x27323d, .45, .55), faceG = new T.PlaneGeometry(2.3, 4.9), hitG = new T.BoxGeometry(PITCH, 1.7, 5.6), ringG = new T.RingGeometry(.86, 1, 48);
  const MARK = { free: new T.SphereGeometry(.24, 20, 14), taken: new T.BoxGeometry(.38, .38, .38), held: new T.OctahedronGeometry(.34), off: new T.TorusGeometry(.2, .07, 10, 24) };
  const at3 = [[-.8, 1.7], [.8, 1.7], [0, .5]], turn = (x, z, r1, r2, h, y) => { const g = new T.CylinderGeometry(r1, r2, h, 18); g.translate(x, y, z); return g; };
  const coneG = T.mergeGeometries(at3.flatMap(([x, z]) => [turn(x, z, .04, .1, .3, .82), turn(x, z, .15, .22, .3, .32)])), bandG = T.mergeGeometries(at3.flatMap(([x, z]) => [turn(x, z, .1, .15, .2, .57)])), footG = T.mergeGeometries(at3.map(([x, z]) => box(.55, .05, .55, x, .15, z)));
  const bays = keys.map((k, i) => { const g = new T.Group(), sg = side(i); g.position.set(bx(i), 0, -sg * ROW); g.rotation.y = sg > 0 ? 0 : Math.PI; scene.add(g);      // 每格都是車道在 +z
    const plate = add(plateG, plateM, 0, .06, 0, g, false, true), face = add(faceG, glow(COL.wait, .5, plateTex), 0, .125, 0, g); face.rotation.x = -Math.PI / 2;
    const p = add(new T.PlaneGeometry(1.5, 1.5), glow(COL.free, 0, pTex), 0, .14, -.2, g); p.rotation.x = -Math.PI / 2; p.rotation.z = sg > 0 ? 0 : Math.PI;
    const wall = add(new T.PlaneGeometry(2.3, 1.5), glow(COL.free, 0, fade, { side: T.DoubleSide }), 0, .87, 2.4, g); wall.scale.y = -1; wall.rotation.x = Math.PI;
    const halo = add(new T.PlaneGeometry(1.7, 1.7), glow(COL.wait, .5, soft), 0, .16, 2.55, g); halo.rotation.x = -Math.PI / 2;
    const mark = add(MARK.free, new T.MeshBasicMaterial({ color: COL.wait, toneMapped: false }), 0, .4, 2.55, g);
    const cones = new T.Group(); g.add(cones); add(coneG, std(0xff6a1f, .55), 0, 0, 0, cones, true); add(bandG, std(0xffffff, .5), 0, 0, 0, cones); add(footG, std(0x171c21, .8), 0, 0, 0, cones); cones.visible = false;
    const ring = add(ringG, glow(0xffffff, 0, null, { side: T.DoubleSide }), 0, .2, 0, g); ring.rotation.x = -Math.PI / 2;
    const hit = add(hitG, new T.MeshBasicMaterial({ visible: false }), 0, .85, .2, g); hit.userData.i = i;
    return { k, i, g, plate, face, p, wall, halo, mark, cones, ring, hit, s: null, color: new T.Color(COL.wait), want: new T.Color(COL.wait), car: null, sink: 0, vel: 0, hover: 0, anim: null, ringT: -1 }; });

  // 壓上感測板 → 一串光點往上飛（把重量資料送上雲端）
  const UP = 22, upG = new T.BufferGeometry(); upG.setAttribute("position", new T.Float32BufferAttribute(new Float32Array(UP * 3), 3));
  const up = new T.Points(upG, new T.PointsMaterial({ map: soft, color: 0x7ff5df, size: .5, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); up.frustumCulled = false; scene.add(up); let upAt = null;
  const uplink = b => { upAt = { b, t: 0 }; b.ringT = 0; };

  // 停好了：跳出打勾，停一下再淡掉
  const tick = tag("✓", "#16A58C", "#fff", 72); tick.visible = false; tick.material.map.needsUpdate = true; scene.add(tick); const TS = tick.scale.clone(); let tickT = -1;
  const cheer = b => { tickT = 0; tick.position.set(bx(b.i), 2.1, -side(b.i) * ROW); tick.visible = true; };
  const spring = u => u >= 1 ? 1 : 1 - Math.pow(2, -9 * u) * Math.cos(u * 11);

  // ── 導引路線 ──
  const chev = paint(64, 64, g => { g.strokeStyle = "#fff"; g.lineWidth = 13; g.lineJoin = "round"; g.beginPath(); g.moveTo(20, 6); g.lineTo(44, 32); g.lineTo(20, 58); g.stroke(); }); chev.wrapS = T.RepeatWrapping;
  const rt = new T.Group(); rt.visible = false; scene.add(rt);
  const ribbon = add(new T.BufferGeometry(), glow(0xffc21a, 1, chev, { side: T.DoubleSide }), 0, .17, 0, rt), bed = add(ribbon.geometry, glow(0xf5b700, .22, null, { side: T.DoubleSide }), 0, .16, 0, rt);
  const pillar = add(new T.CylinderGeometry(.95, .95, 5, 32, 1, true), glow(0xf5b700, .5, fade, { side: T.DoubleSide }), 0, 2.6, 0, rt); pillar.scale.y = -1;
  let ghost = null, ghostT = "";
  const setGhost = type => { if (type === ghostT) return; const old = ghost; ghostT = type; ghost = makeCar(0xf5b700, type); if (old) { ghost.position.copy(old.position); ghost.rotation.copy(old.rotation); ghost.visible = old.visible; rt.remove(old); }
  ghost.traverse(o => { if (o.isMesh && o.material === M.shade) o.visible = false; else if (o.isMesh) { o.castShadow = false; if (o.material.blending !== T.AdditiveBlending) o.material = glow(0xffb52e, .15); } }); rt.add(ghost); }; setGhost("sedan");
  let route = null, pin = null, mineTag = null;
  const strip = P => { const n = 60, s0 = FAR - 6.2, pos = [], uv = [], idx = []; for (let j = 0; j <= n; j++) { const s = s0 + (P.end - .4 - s0) * j / n, p = pose(P, s), nx = Math.sin(p.a) * .42, nz = Math.cos(p.a) * .42; pos.push(p.x - nx, 0, p.z - nz, p.x + nx, 0, p.z + nz); uv.push(s * .8, 0, s * .8, 1); if (j < n) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g; };
  const drop = s => { if (s) { scene.remove(s); s.material.map.dispose(); s.material.dispose(); } };
  function setRoute(k, text) {
    if ((route && route.k) === k && (!k || route.text === text)) return;
    const fresh = !route || route.k !== k; drop(pin); pin = null; rt.visible = !!k;
    if (!k) { route = null; tour = null; aim(null); return wake(); }
    const i = keys.indexOf(k), P = PATH[i]; route = { k, i, P, text, t: fresh ? 0 : route.t };
    ribbon.geometry.dispose(); ribbon.geometry = bed.geometry = strip(P); pillar.position.set(P.x, 2.6, -P.sg * ROW);
    pin = tag(text, "#F5B700", "#1F2933"); pin.position.set(P.x, 3.6, -P.sg * ROW); scene.add(pin);
    if (fresh) { if (still) aim(k); else tour = { P, t: 0 }; }
    wake();
  }

  // ── 鏡頭：拖曳轉動、雙指或 Ctrl＋滾輪縮放，放手後順順停下 ──
  const HOME = { az: 0, el: 52, zoom: 1 }, V = { az: 0, el: 52, zoom: 1, x: 0, z: 0 }, want = { ...V }; let dist = 40, tour = null, hoverX = 0, hoverY = 0, user = false;
  const cv = new T.Vector3(), dirOf = (az, el, o = new T.Vector3()) => o.set(Math.sin(az * Math.PI / 180) * Math.cos(el * Math.PI / 180), Math.sin(el * Math.PI / 180), Math.cos(az * Math.PI / 180) * Math.cos(el * Math.PI / 180));
  const MID = new T.Vector3(0, .3, .8), midS = new T.Vector3(0, .3, .8), corners = []; let distS = 0; for (const x of [-6.1, 6.1]) for (const [y, z] of [[0, -8.9], [3.3, -8.9], [-.7, 11.4], [1.6, 10.4]]) corners.push(new T.Vector3(x, y, z));
  function fit() {      // 整個停車場剛好放進畫面，並放在正中間
    const d = dirOf(HOME.az, HOME.el); let lo = 10, hi = 160, b = canvas.clientHeight ? foot * 2 / canvas.clientHeight : 0; MID.set(0, .3, .8); corners.forEach(c => { if (c.z < -8) c.y = c.y > 0 ? shedW ? 3.3 : 1.2 : 0; });      // foot：底下留給小標籤的高度
    for (let n = 0; n < 48; n++) { const m = (lo + hi) / 2; cam.position.copy(MID).addScaledVector(d, m); cam.lookAt(MID); cam.updateMatrixWorld(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9; corners.forEach(c => { cv.copy(c).project(cam); x0 = Math.min(x0, cv.x); x1 = Math.max(x1, cv.x); y0 = Math.min(y0, cv.y); y1 = Math.max(y1, cv.y); });
      if (n < 26) { if (x1 - x0 < 1.9 && y1 - y0 < 1.86 - b) hi = m; else lo = m; }
      const a = HOME.az * Math.PI / 180, r = (x0 + x1) / 2 * m * .1 * cam.aspect, u = ((y0 + y1) / 2 - b / 2) * m * .12; MID.x += r * Math.cos(a) - u * Math.sin(a); MID.z -= r * Math.sin(a) + u * Math.cos(a); }
    dist = hi; if (!distS || first) { distS = dist; midS.copy(MID); }
  }
  // 導引時整條路線和牌子都要看得到，所以不拉近
  function aim(k) { if (!k) { want.x = want.z = 0; if (!user) Object.assign(want, HOME); } else { const i = keys.indexOf(k); const go = route && route.k === k; want.x = bx(i) * (go ? .2 : .5); want.z = -side(i) * ROW * (go ? .22 : .45); if (!user) want.zoom = go ? 1 : .8; } wake(); }
  const moved = () => { const m = Math.abs(want.az - HOME.az) > 1 || Math.abs(want.el - HOME.el) > 1 || Math.abs(want.zoom - HOME.zoom) > .02; onView(user && m); };
  function look(dt, t) {
    const f = still ? 1 : 1 - Math.exp(-dt * 7), sway = show && !user && !still ? Math.sin(t * .16) * 16 : 0;
    for (const n of ["az", "el", "zoom", "x", "z"]) V[n] += (want[n] + (n === "az" ? sway + hoverX * 5 : n === "el" ? hoverY * -3 : 0) - V[n]) * f;
    distS += (dist - distS) * f; midS.lerp(MID, f);
    const look = new T.Vector3(midS.x + V.x, midS.y, midS.z + V.z), pos = look.clone().addScaledVector(dirOf(V.az, V.el), distS * V.zoom * (1 + intro * .5));
    if (tour) { tour.t += dt;      // 用駕駛的視角先開一遍，再拉回全景
      const { P } = tour, u = clamp(tour.t / 3.4, 0, 1), s = 5 + (P.end - 6.5) * (u * u * (3 - 2 * u)), p = pose(P, s), q = pose(P, Math.min(P.end + 3, s + 5));
      const inn = ease(clamp(tour.t / .9, 0, 1)), out = ease(clamp((tour.t - 3.5) / 1.3, 0, 1)), w = inn * (1 - out), hx = Math.cos(p.a), hz = -Math.sin(p.a);
      pos.lerp(cv.set(p.x - hx * 5.4, 3.1, p.z - hz * 5.4), w); look.lerp(cv.set(q.x, .6, q.z), w);
      place(ghost, p); if (tour.t > 4.8) { tour = null; aim(route && route.k); }
    }
    cam.position.copy(pos); cam.lookAt(look);
  }

  // 感測板上的重量：漂在車頂，和車位狀態對不上就變紅
  function weigh(b, text, warn) {
    const key = text ? text + (warn ? "!" : "") : ""; if (b.wKey === key || !text && !b.wTag) return false;
    b.wKey = key; drop(b.wTag); b.wTag = null; if (!text) return true;
    b.wTag = warn ? tag("⚠ " + text, "#E0483F", "#fff", 48) : tag(text, "rgba(13,20,28,.88)", "#8CF3E4", 48); b.wTag.scale.multiplyScalar(.62); b.wTag.renderOrder = warn ? 19 : 18; scene.add(b.wTag); return true;
  }

  // ── 狀態更新 ──
  // 白天的太陽跟著真實時間走：早上從左邊、傍晚從右邊，低的時候偏金色
  const noonC = new T.Color(0xfff4e4), goldC = new T.Color(0xff8a35), skyC = new T.Color(0xdcebff), duskC = new T.Color(0xffd9c2);
  function daylight(h) { const u = clamp((h - 6) / 12, .04, .96), low = Math.pow(Math.abs(u - .5) * 2, 3); sun.position.set((u - .5) * 26, 18 - low * 10, 9); sun.color.copy(noonC).lerp(goldC, low); sun.intensity = 2.4 + low * 2; scene.environmentIntensity = .5 - low * .2; hemi.color.copy(skyC).lerp(duskC, low); }
  // 車主設定過的車：換成他的車種、顏色和車牌；正在開進來也能換，不會中斷
  const BASE = ["sedan", "suv", "hatch", "suv", "hatch", "sedan", "suv", "sedan"];
  function dress(b, look) { const key = look ? `${look.type}/${look.color}/${look.plate || ""}` : ""; if (!b.car || b.lookK === key) return false;
    const old = b.car, c = look ? makeCar(look.color, look.type, look.plate) : makeCar(CAR[b.i], BASE[b.i]); c.position.copy(old.position); c.rotation.copy(old.rotation); c.visible = old.visible; c.userData.beam.opacity = old.userData.beam.opacity;
    old.traverse(o => { if (o.material && (o.material.map && o.geometry.type === "PlaneGeometry" && o.material.map !== soft)) { o.material.map.dispose(); o.material.dispose(); } }); scene.remove(old); scene.add(c); b.car = c; b.lookK = key; gl.shadowMap.needsUpdate = true; return true; }
  let first = true, mineK = null, mineX = "", gateTimer = [0, 0], queue = 0;
  function update(st) {
    let changed = first;
    const night = st.night; if (night !== scene.userData.night) { scene.userData.night = night; changed = true; gl.shadowMap.needsUpdate = true;
      sun.intensity = night ? .9 : 2.3; sun.color.set(night ? 0x9db8ff : 0xfff1dc); hemi.intensity = night ? .9 : .7; scene.environmentIntensity = night ? .45 : .5; gl.toneMappingExposure = night ? 1.3 : 1; rimM.opacity = night ? .95 : .45; pools.forEach(p => p.material.opacity = night ? .5 : .05); cones3.forEach(m => m.opacity = night ? .5 : 0); top.material.roughness = night ? .42 : .8; top.material.metalness = night ? .35 : .05; under.material.opacity = night ? .55 : .42; under.material.color.set(night ? 0x0f5f55 : 0x05080c); under.material.blending = night ? T.AdditiveBlending : 1; under.material.needsUpdate = true; }
    const h = Math.round((st.hour == null ? 10 : st.hour) * 4) / 4; if (night) { if (scene.userData.h !== -1) { scene.userData.h = -1; sun.position.set(-9, 17, 8); hemi.color.set(0xb9ccff); changed = true; } } else if (scene.userData.h !== h) { scene.userData.h = h; daylight(h); changed = true; gl.shadowMap.needsUpdate = true; }
    st.spots.forEach((n, i) => { const b = bays[i]; if (b.s === n.s) return; const was = b.s; b.s = n.s; changed = true;
      b.want.set(COL[n.s]); b.mark.geometry = MARK[n.s === "myheld" ? "held" : n.s] || MARK.free; b.cones.visible = n.s === "off"; gl.shadowMap.needsUpdate = true;
      const calm = still || first || was === "wait" || was == null;
      if (n.s === "taken") { if (!b.car) { b.car = makeCar(CAR[i], BASE[i]); b.lookK = ""; scene.add(b.car); } b.car.visible = true;
        if (calm) { b.anim = null; b.at = PATH[i].end; place(b.car, pose(PATH[i], b.at)); b.sink = 1; }
        else { b.anim = { kind: "in", t: -queue * 1.1, from: 0, dur: 3.4 }; b.at = 0; queue++; place(b.car, pose(PATH[i], 0)); } }
      else if (b.car && b.car.visible) { if (calm || was !== "taken") { b.car.visible = false; b.anim = null; b.sink = 0; } else { b.anim = { kind: "out", t: -queue * 1.1, from: b.at, dur: 1.9 }; queue++; } } });
    st.spots.forEach((n, i) => { if (n.s === "taken" && dress(bays[i], n.look)) changed = true; }); setGhost(st.ride || "sedan");
    st.spots.forEach((n, i) => { if (weigh(bays[i], n.w, n.warn)) changed = true; });
    const mk = (st.spots.find(n => n.mine) || {}).k || null, mt = st.mineText || tr("我的車");
    if (mk !== mineK || mt !== mineX) { mineK = mk; mineX = mt; changed = true; drop(mineTag); mineTag = null; if (mk) { mineTag = tag(mt, "#1F2933", "#FFD34D", 56); mineTag.scale.multiplyScalar(.72); const i = keys.indexOf(mk); mineTag.position.set(bx(i), 1.9, -side(i) * ROW); scene.add(mineTag); } }
    if (first && !st.spots.some(n => n.s === "wait")) first = false;
    setRoute(st.route, st.pin);
    if (changed) wake();
  }

  // ── 每一格畫面 ──
  let intro = still ? 0 : 1, t = 0, last = 0, raf = 0, until = 0, seen = true, slow = 0, frames = 0, ratio = Math.min(devicePixelRatio || 1, 2), hover = null;
  const busy = () => intro > 0 || shedU !== shedW || tour || upAt || tickT >= 0 || bays.some(b => b.anim || b.ringT >= 0);
  // 動一下之後保持活著一陣子，沒事就完全停下來，不耗電
  function wake(ms = 9000) { if (still) ms = 60; until = Math.max(until, performance.now() + ms); if (!raf && seen) { last = 0; raf = requestAnimationFrame(loop); } }
  function step(dt) {
    t += dt; if (intro > 0) intro = Math.max(0, intro - dt / 1.5); let cars = false; queue = Math.max(0, queue - dt / 1.1); gates[0].want = gates[1].want = 0;
    for (const b of bays) {
      b.color.lerp(b.want, still ? 1 : 1 - Math.exp(-dt * 6)); b.hover += ((hover === b.i ? 1 : 0) - b.hover) * (still ? 1 : 1 - Math.exp(-dt * 12));
      const free = b.s === "free", pulse = free && !still ? .5 + .5 * Math.sin(t * 2.2 + b.i * .7) : .5;
      for (const m of [b.face, b.wall, b.halo, b.mark, b.p]) m.material.color.copy(b.color);
      b.face.material.opacity = (free ? .42 + pulse * .2 : b.s === "taken" ? .3 : .34) + b.hover * .4; b.wall.material.opacity += ((free ? .2 + pulse * .16 : 0) + b.hover * .25 - b.wall.material.opacity) * .2; b.halo.material.opacity = .55 + b.hover * .3;
      b.p.material.opacity += ((free ? .85 : 0) - b.p.material.opacity) * (still ? 1 : .12); b.mark.position.y = .4 + (free && !still ? Math.sin(t * 2.2 + b.i * .7) * .07 : 0) + b.hover * .15; if (!still && b.s !== "off") b.mark.rotation.y = t * .8;
      const a = b.anim, P = PATH[b.i];
      if (a) { a.t += dt; cars = true; const c = b.car, u = clamp(a.t / a.dur, 0, 1);
        if (a.kind === "in") { b.at = P.end * (1 - Math.pow(1 - u, 2.4)); place(c, pose(P, b.at)); c.userData.beam.opacity = .5 * (1 - u * u); c.userData.tail.set(u > .6 && u < 1 ? 0xff3b30 : 0x8a1c1c); if (a.t > -.6 && c.position.x < -3.6) gates[0].want = 1;
          if (u >= 1) { b.anim = null; c.userData.beam.opacity = 0; uplink(b); cheer(b); } }
        else if (a.t < a.dur) { const to = P.tangent - .4; b.at = a.from + (to - a.from) * ease(u); place(c, pose(P, b.at)); c.userData.tail.set(0xff3b30); }
        else { const v = a.t - a.dur - .2, x = P.x - R - .4 + Math.max(0, v) * Math.max(0, v) * 5.5; c.userData.tail.set(0x8a1c1c); c.userData.beam.opacity = .45; place(c, { x, z: 0, a: 0 }); if (x > .8 && x < 8.8) gates[1].want = 1; if (x > FAR) { c.visible = false; c.userData.beam.opacity = 0; b.anim = null; } } }
      // 感測板被壓下去再微微彈回
      const down = b.s === "taken" && !a ? 1 : 0; if (still) b.sink = down; else { b.vel += ((down - b.sink) * 150 - b.vel * 13) * dt; b.sink += b.vel * dt; }
      b.plate.position.y = .06 - b.sink * .05; b.face.position.y = .125 - b.sink * .05; if (b.car) b.car.position.y = a ? 0 : .12 - b.sink * .05;
      if (b.wTag) { const car = b.car && b.car.visible, h = car && !a ? 1.75 : .75; b.wTag.position.set(car && a ? b.car.position.x : bx(b.i), (b.wTag.position.y || h) + (h - (b.wTag.position.y || h)) * (still ? 1 : .15), -side(b.i) * ROW); b.wTag.visible = !a && !(tickT >= 0 && tick.position.x === bx(b.i) && Math.sign(tick.position.z) === -side(b.i)); }
      if (b.ringT >= 0) { b.ringT += dt; const u = b.ringT / 1.1; b.ring.scale.setScalar(.6 + u * 2.6); b.ring.material.color.copy(b.color); b.ring.material.opacity = Math.max(0, .8 * (1 - u)); if (u >= 1) { b.ringT = -1; b.ring.material.opacity = 0; } }
    }
    if (shedU !== shedW) { shedU = still || Math.abs(shedW - shedU) < .01 ? shedW : shedU + (shedW - shedU) * (1 - Math.exp(-dt * 5)); shed.position.y = (1 - shedU) * 2.6; shedM.opacity = shedL.opacity = shedU; roof.material.opacity = .13 * shedU; shed.visible = shedU > .02; shedS.position.y = .75 + 2.87 * shedU; shedF.castShadow = shedU > .5; gl.shadowMap.needsUpdate = true; }
    laneLights(dt, cars || !!route, !!route, route ? route.P.x - R * .4 : 9, t);
    if (tour ? tour.t < 2.4 : route && ghost.visible && ghost.position.x < -3.6) gates[0].want = 1;
    gates.forEach((g, j) => { g.open += (g.want - g.open) * (still ? 1 : 1 - Math.exp(-dt * 5)); g.arm.rotation.z = g.open * 1.3; });
    if (tickT >= 0) { tickT += dt; tick.scale.copy(TS).multiplyScalar(.8 * Math.max(.01, spring(tickT / .7))); tick.position.y = 2 + Math.min(tickT, 2) * .15; tick.material.opacity = clamp((2.1 - tickT) * 3, 0, 1); if (tickT > 2.1) { tickT = -1; tick.visible = false; } }
    if (upAt) { upAt.t += dt; const a = upG.attributes.position, u = upAt.t, g = upAt.b.g.position; for (let j = 0; j < UP; j++) { const y = Math.max(0, u - j * .045) * 5.2; a.setXYZ(j, g.x + Math.sin(j * 2.4 + y * 1.3) * .22, .4 + y, g.z + Math.cos(j * 2.4 + y * 1.3) * .22); } a.needsUpdate = true; up.material.opacity = clamp(u * 5, 0, 1) * clamp((1.9 - u) * 1.6, 0, 1); if (u > 1.9) upAt = null; }
    if (route) { route.t += dt; chev.offset.x = -route.t * 1.5; if (pin) pin.position.y = 3.5 + (still ? 0 : Math.sin(t * 2.4) * .14); pillar.material.opacity = .42 + (still ? 0 : Math.sin(t * 3) * .1);
      if (!tour) { const s0 = FAR - 6, u = still ? 1 : (route.t % 4.2) / 3.4; place(ghost, pose(route.P, s0 + (route.P.end - s0) * ease(clamp(u, 0, 1)))); ghost.visible = u < 1.1; } else ghost.visible = false; }
    if (cars || gates.some(g => Math.abs(g.want - g.open) > .01)) gl.shadowMap.needsUpdate = true;
    if (mineTag) { const b = bays[keys.indexOf(mineK)]; mineTag.visible = !b.anim && tickT < 0 && !(route && route.k === mineK); }      // 車停好才掛牌子
    look(dt, t); gl.render(scene, cam);
  }
  function loop(now) {
    raf = 0; if (!seen) return; const calm = !busy() && !down.size && now > until - 7500;
    if (last && calm && now - last < 30) { raf = requestAnimationFrame(loop); return; }      // 只剩呼吸燈時，每秒 30 張就夠
    const dt = last ? Math.min(.05, (now - last) / 1000) : .016;
    if (last && !calm && !force) { frames++; if (now - last > 40) slow++; if (frames >= 45) { if (slow > 22) { if (ratio > 1) { ratio = 1; size(); } else if (gl.shadowMap.enabled) { gl.shadowMap.enabled = sun.castShadow = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); } else return fail(); } frames = slow = 0; } }
    last = now; step(dt);
    if (busy() || down.size || show && !still || route && !still || now < until) raf = requestAnimationFrame(loop);
  }
  const fail = () => { api.dispose(); onFail(); };

  // ── 操作 ──
  const down = new Map(), ray = new T.Raycaster(), v2 = new T.Vector2(); let base = null, dragged = false;
  const hitAt = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(v2.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam); const h = ray.intersectObjects(bays.map(b => b.hit))[0]; return h ? h.object.userData.i : null; };
  const snap = () => { const a = [...down.values()]; base = { ...want, a: a.map(p => ({ ...p })), d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 }; };
  canvas.addEventListener("pointerdown", e => { down.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (down.size === 1) dragged = false; snap(); if (e.pointerType !== "mouse") { hover = hitAt(e); wake(); } });
  canvas.addEventListener("pointermove", e => {
    if (!down.has(e.pointerId)) { if (e.pointerType === "mouse") { const r = canvas.getBoundingClientRect(); hoverX = still ? 0 : (e.clientX - r.left) / r.width * 2 - 1; hoverY = still ? 0 : (e.clientY - r.top) / r.height * 2 - 1; hover = hitAt(e); canvas.style.cursor = hover == null ? "" : "pointer"; wake(3000); } return; }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY }); const a = [...down.values()];
    if (a.length === 1 && base.a.length === 1) { const dx = a[0].x - base.a[0].x, dy = a[0].y - base.a[0].y; if (!dragged && Math.hypot(dx, dy) < 6) return;
      if (!dragged) { dragged = true; hover = null; try { canvas.setPointerCapture(e.pointerId); } catch {} } want.az = clamp(base.az - dx * .35, -75, 75); if (e.pointerType === "mouse") want.el = clamp(base.el + dy * .25, 16, 82); }
    else if (a.length > 1 && base.a.length > 1) { dragged = true; hover = null; want.zoom = clamp(base.zoom * base.d / (Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1), .45, 1.5); want.el = clamp(base.el + ((a[0].y + a[1].y) - (base.a[0].y + base.a[1].y)) * .13, 16, 82); }
    if (dragged) { user = true; tour = null; intro = 0; moved(); wake(); } });
  const lift = e => { if (!down.delete(e.pointerId)) return; if (e.type === "pointerup" && !dragged && !down.size) { const i = hitAt(e); if (i != null) onPick(keys[i]); } if (e.pointerType !== "mouse") hover = null; if (down.size) snap(); wake(); };
  canvas.addEventListener("pointerup", lift); canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("pointerleave", e => { if (e.pointerType === "mouse" && !down.size) { hover = null; hoverX = hoverY = 0; wake(1500); } });
  canvas.addEventListener("wheel", e => { if (!e.ctrlKey) return; e.preventDefault(); user = true; tour = null; want.zoom = clamp(want.zoom * (1 + e.deltaY * .01), .45, 1.5); moved(); wake(); }, { passive: false });
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); fail(); });

  function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; gl.setPixelRatio(ratio); gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); const wide = clamp((cam.aspect - .9) / .55, 0, 1);
    const was = { ...HOME }; HOME.az = -7 - 19 * wide; HOME.el = 54 - 14 * wide; if (!user) { want.az += HOME.az - was.az; want.el += HOME.el - was.el; if (first) Object.assign(V, want); } fit(); wake(400); }
  const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(4000); });
  stage.appendChild(canvas); size(); ro.observe(canvas); io.observe(canvas);

  // 著色器在背景編好再上場，換成立體畫面時才不會頓一下
  const ready = gl.compileAsync ? Promise.race([gl.compileAsync(scene, cam).catch(() => {}), new Promise(f => setTimeout(f, 4000))]) : Promise.resolve();
  // 「我的車」設定畫面用的預覽圖：借用同一個 WebGL，畫完馬上還回去
  function portrait(look, out) {
    const s = new T.Scene(), c = new T.PerspectiveCamera(26, out.width / out.height, .5, 50), car = makeCar(look.color, look.type, look.plate), l = new T.DirectionalLight(0xffffff, 2.2); l.position.set(4, 8, 6);
    s.environment = scene.environment; s.environmentIntensity = .9; car.rotation.y = -.62; s.add(car, l, new T.HemisphereLight(0xffffff, 0x8894a0, .8)); c.position.set(0, 3.1, 10.4); c.lookAt(0, .72, 0);
    const exp = gl.toneMappingExposure, sh = gl.shadowMap.enabled; gl.toneMappingExposure = 1.05; gl.shadowMap.enabled = false; gl.setPixelRatio(1); gl.setSize(out.width, out.height, false); gl.render(s, c);
    const g = out.getContext("2d"); g.clearRect(0, 0, out.width, out.height); g.drawImage(canvas, 0, 0); gl.toneMappingExposure = exp; gl.shadowMap.enabled = sh; size(); gl.render(scene, cam);
  }
  const api = { update, wake, canvas, ready, portrait, roof(on) { shedW = on ? 1 : 0; fit(); wake(); },
    aim: k => { if (!tour) aim(k || (route && route.k)); }, hover: k => { hover = k ? keys.indexOf(k) : null; wake(3000); },
    reset() { user = false; Object.assign(want, HOME); aim(route && route.k); onView(false); },
    rect(k) { const b = bays[keys.indexOf(k)], r = canvas.getBoundingClientRect(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const x of [-1.3, 1.3]) for (const z of [-2.6, 2.9]) { b.g.localToWorld(cv.set(x, .1, z)).project(cam); const X = r.left + (cv.x + 1) / 2 * r.width, Y = r.top + (1 - cv.y) / 2 * r.height; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } return new DOMRect(x0, y0, x1 - x0, y1 - y0); },
    // 測試用：自己推進時間、看目前狀態
    weights: () => bays.map(b => b.wTag ? b.wKey : ""), step(sec, fps = 30) { cancelAnimationFrame(raf); raf = 0; for (let n = Math.round(sec * fps); n > 0; n--) step(1 / fps); }, running: () => !!raf, looks: () => bays.map(b => b.car && b.car.visible ? b.lookK : null), info: () => ({ roof: shedU, view: { ...V }, cars: bays.map(b => !!(b.car && b.car.visible)), moving: bays.filter(b => b.anim).map(b => b.k), route: route && route.k, tour: !!tour, calls: gl.info.render.calls, tris: gl.info.render.triangles }),
    dispose() { cancelAnimationFrame(raf); raf = 0; seen = false; ro.disconnect(); io.disconnect(); canvas.remove(); gl.dispose(); } };
  return api;
}
