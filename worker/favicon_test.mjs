/* تستِ فاویکان‌های واقعی — بدونِ شبکه، از راهِ خودِ worker.fetch.
   sha256ِ هر فایل از پکیجِ برندِ v1.4 همین‌جا قفل است (بایت‌به‌بایت، بدونِ بازکشی). */
import worker from "./index.js";
import { FAVICON_FILES } from "./favicon-images.js";
import { createHash } from "node:crypto";
import fs from "node:fs";

let fails = 0;
const ok = (c, w) => { if (!c) { fails++; console.log("FAIL " + w); } };
globalThis.fetch = async () => { throw new Error("no network in favicon test"); };
const env = { ASSETS: { fetch: async () => new Response("<html><head></head><body>the site</body></html>", { status: 200, headers: { "content-type": "text/html" } }) } };
const call = (p, init = {}, e = env) => worker.fetch(new Request("https://zaexa.com" + p, init), e, {});

const EXPECT = {
  "/favicon.ico": ["image/x-icon", 30531, "b9707ddfd1811d0c14ca1c2d3cc5ebbc52b4567116d3e9b50b3740d05dc23d9a", "favicon.ico"],
  "/favicon.svg": ["image/svg+xml", 3119, "c5b83ef16380ea9f015a70532b56da075db272b0470d3abfac13a3bbb757fa96", "favicon.svg"],
  "/favicon-48.png": ["image/png", 1764, "43385bd19e60e76673ca61c0d6fbaabb32158cd7d17dd9f760c835f307e48311", "favicon-48x48.png"],
  "/favicon-96.png": ["image/png", 3948, "2a9399f451ac58ed5173674ff5f24c6ddd32efa01afde9436454a78592a84257", "favicon-96x96.png"],
  "/favicon-192.png": ["image/png", 9296, "be800cd45c1f9a92e866b2f969bf39729f9fb9521dde1979903542e89ac47eb3", "favicon-192x192.png"],
  "/apple-touch-icon.png": ["image/png", 8626, "0a75bc27181967d8964c44659e1df4240bf76662bbff0a07f4153e680d168451", "apple-touch-icon-180.png"],
};
ok(Object.keys(FAVICON_FILES).sort().join() === Object.keys(EXPECT).sort().join(), "exactly the six paths");

for (const [p, [type, size, sha, src]] of Object.entries(EXPECT)) {
  let r = await call(p);
  const buf = Buffer.from(await r.arrayBuffer());
  ok(r.status === 200, p + " 200, got " + r.status);
  ok(r.headers.get("content-type") === type, p + " content-type " + type + ", got " + r.headers.get("content-type"));
  ok(r.headers.get("cache-control") === "public, max-age=604800", p + " cache-control");
  ok(buf.length === size && r.headers.get("content-length") === String(size), p + " length");
  ok(createHash("sha256").update(buf).digest("hex") === sha, p + " body sha256 equals the brand-package file");
  const etag = r.headers.get("etag");
  ok(etag === '"' + sha.slice(0, 16) + '"', p + " etag is the content hash, got " + etag);
  ok(!r.redirected && r.headers.get("location") === null, p + " no redirect");
  const f = "/tmp/icons/" + src;
  if (fs.existsSync(f)) ok(Buffer.compare(fs.readFileSync(f), buf) === 0, p + " byte-identical to " + f);
  r = await call(p, { method: "HEAD" });
  ok(r.status === 200 && (await r.arrayBuffer()).byteLength === 0 && r.headers.get("content-type") === type, p + " HEAD 200, no body");
  r = await call(p, { headers: { "if-none-match": etag } });
  ok(r.status === 304, p + " 304 on matching etag");
  r = await call(p, { method: "POST" });
  ok(r.status === 405, p + " POST 405");
}
const svg = Buffer.from(await (await call("/favicon.svg")).arrayBuffer()).toString("utf8");
ok(!/<script|\son[a-z]+\s*=|javascript:/i.test(svg), "favicon.svg has no script or event handler");
ok(!/^\s*Disallow:\s*\/(favicon|apple-touch)/mi.test(await (await call("/robots.txt")).text()), "robots.txt does not disallow the icons");

// صفحه‌های رندرشده با Worker + فایل‌های HTML: هیچ فاویکونِ data: نمانده، پنج لینکِ تازه هست
const LINK5 = [
  '<link rel="icon" href="/favicon.ico" sizes="any">',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
  '<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png">',
  '<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
];
const dataFav = (h) => /<link[^>]*rel="(?:shortcut )?(?:icon|apple-touch-icon)"[^>]*href="data:/i.test(h) || /<link[^>]*href="data:[^"]*"[^>]*rel="(?:shortcut )?(?:icon|apple-touch-icon)"/i.test(h);
const { LANDING_FAVICON_LINK } = await import("./report_page.js");
ok(LANDING_FAVICON_LINK === LINK5.join("\n"), "LANDING_FAVICON_LINK is the five links");
for (const p of ["/report", "/report/2026-09-14", "/api"]) {
  const r = await call(p, { headers: { "cf-connecting-ip": "203.0.113." + (p.length % 200 + 1) } }, { ASSETS: env.ASSETS });
  const h = await r.text();
  ok(!dataFav(h), p + " has no data: favicon");
  if (p.startsWith("/report")) ok(r.status === 200 && LINK5.every((l) => h.includes(l)), p + " (worker-rendered report page) carries the five links, status " + r.status);
}
for (const f of ["../web/index.html", "../web/landing.html", "../web/pairs.html"]) {
  const h = fs.readFileSync(new URL(f, import.meta.url), "utf8");
  ok(LINK5.every((l) => h.includes(l)), f + " carries the five links");
  ok(!dataFav(h), f + " has no data: favicon");
}
// /t/<addr> و /exit همان web/index.html را می‌دهند
for (const p of ["/t/0x" + "a".repeat(40), "/exit"]) {
  const r = await call(p, { headers: { "cf-connecting-ip": "198.51.100.9" } });
  ok(!dataFav(await r.text()), p + " has no data: favicon");
}

if (fails === 0) console.log("[favicon] six real icon files served from the Worker: 200, content-type, 1-week cache, sha256 = brand package v1.4, ETag/304, HEAD, 405, not blocked by robots.txt; no data: favicon in any page");
process.exit(fails ? 1 : 0);
