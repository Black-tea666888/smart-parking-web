// Films the 3D lot for the README by stepping its clock, so it is smooth even without a graphics chip. Needs ffmpeg.
// Usage: node record3d.js [output.gif|output.mp4] [day|night]
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const { chromium } = require("playwright"), { serve, open } = require("./helpers");
(async () => {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "../docs/lot3d.gif")), sky = process.argv[3] || "night", FPS = 15, dir = fs.mkdtempSync(path.join(os.tmpdir(), "lot"));
  const s = await serve(), b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await open(b, s.url, { path: "/user/?gl&" + sky, gl: 1, size: { width: 1200, height: 800 } }); await p.waitForFunction(() => window.__lot3d); let n = 0;
  await p.evaluate(() => { __lot3d.step(0); });
  const film = async sec => { for (let i = 0; i < sec * FPS; i++) { const u = await p.evaluate(fps => { __lot3d.step(1 / fps, fps); const c = __lot3d.canvas, o = document.createElement("canvas"); o.width = c.width; o.height = c.height; const g = o.getContext("2d"); g.fillStyle = /night/.test(location.search) ? "#0a121a" : "#e9edf3"; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); return o.toDataURL("image/jpeg", .93); }, FPS); fs.writeFileSync(path.join(dir, String(n++).padStart(4, "0") + ".jpg"), Buffer.from(u.split(",")[1], "base64")); } };
  const put = (k, v) => p.evaluate(([k, v]) => __fb.set("parking/" + k, v), [k, v]);
  await film(1.6); await put("indoor3", "1"); await film(4.6); await put("outdoor2", "0"); await film(3.6); await p.click("#pick"); await film(8); await put("indoor2", "1"); await film(5.4);
  await b.close(); s.close(); const src = ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "%04d.jpg")];
  execFileSync("ffmpeg", out.endsWith(".gif") ? [...src, "-vf", "fps=10,scale=560:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", out] : [...src, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
  fs.rmSync(dir, { recursive: true }); console.log(out, n, "frames", Math.round(fs.statSync(out).size / 1024), "KB");
})();
