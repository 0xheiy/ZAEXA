/* تست واقعیِ تزریق کارت پیش‌نمایش — روی خودِ workerd، نه روی ماک.
   ---------------------------------------------------------------------
   چرا جدا از test.mjs: `HTMLRewriter` یک API محیط Workers است و در node
   وجود ندارد. test.mjs بدون هیچ وابستگی با node اجرا می‌شود و تگ‌ها را از
   توابع خالص می‌سنجد؛ ولی آن بخشِ *تزریق* — اینکه تگ‌ها واقعاً داخل HTML
   بنشینند و تگ‌های ثابتِ صفحه‌ی اصلی برداشته شوند — فقط روی موتور واقعی
   سنجیدنی است. این فایل همان را می‌سنجد و به miniflare نیاز دارد:

     npm i -D miniflare@3
     node worker/og_live_test.mjs

   اگر miniflare نصب نباشد، با پیام واضح رد می‌شود و کد خروجی ۰ می‌دهد —
   یعنی «آزموده نشد»، نه «سبز شد». این دو یکی نیستند. */

import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { OG_IMAGE_V } from "./og.js";
import { OG_EXIT_IMAGE_V } from "./exit.js";
import { OG_BUDGET_MS } from "./index.js";

let Miniflare;
try {
  ({ Miniflare } = await import("miniflare"));
} catch (e) {
  console.log("[og live] SKIPPED — miniflare is not installed (npm i -D miniflare@3)");
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const ADDR = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/* صفحه‌ای که ASSETS برمی‌گرداند: همان شکلی که index.html دارد — یک title و
   تگ‌های ثابتِ data-og که باید برداشته شوند. */
const PAGE =
  '<!DOCTYPE html><html><head><meta charset="utf-8">' +
  "<title>Zaexa</title>" +
  '<meta data-og property="og:title" content="Zaexa — DEX aggregator on Base">' +
  '<meta data-og property="og:description" content="the home page blurb">' +
  '<meta data-og name="twitter:card" content="summary_large_image">' +
  "</head><body>app</body></html>";

let upstreamHits = [];
let upstreamReply = null;

function mf(page = PAGE) {
  return new Miniflare({
    modules: true,
    /* یک ورودیِ نازک که فقط `default` را بیرون می‌دهد.
       index.js چند چیز دیگر هم export می‌کند (PATH_OK، ttlFor، …) که فقط
       برای تست‌اند؛ workerd یک export غیرتابع روی ماژول ورودی را رد می‌کند.
       wrangler موقع باندل‌کردن همان‌ها را کنار می‌گذارد، پس این تفاوتِ
       محیط تست است نه تفاوت رفتار. */
    script: 'import w from "./index.js"; export default w;',
    scriptPath: path.join(here, "__og_live_entry.js"),
    modulesRoot: here,
    /* wrangler خودش با esbuild باندل می‌کند و .js را ESM می‌بیند؛ miniflare
       بدون این قاعده آن را CommonJS فرض می‌کند. */
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    compatibilityDate: "2026-08-10",
    // request-context.js به AsyncLocalStorage نیاز دارد (همان پرچمِ runtime-security.test.mjs)
    compatibilityFlags: ["nodejs_als"],
    bindings: { CG_KEY: "CG-secret-do-not-leak-me" },
    serviceBindings: {
      ASSETS: () =>
        new Response(page, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    },
    // هر fetch بیرونیِ Worker از اینجا رد می‌شود — بالادست واقعی زده نمی‌شود.
    outboundService: (req) => {
      upstreamHits.push(req.url);
      /* درخواست‌های verdict به یکی از RPCهای Base می‌روند. این کانتینر
         واقعاً به هیچ‌کدام دسترسی ندارد؛ به‌جایِ ساختنِ یک پاسخِ موفقِ
         ساختگی (که «شبکه را جعل‌کردن» می‌شد)، همین نبودِ دسترسی را با یک
         ردِ صریح نشان می‌دهیم — دقیقاً همان چیزی که یک اندپوینتِ واقعاً
         غیرقابل‌دسترس هم برمی‌گرداند. */
      if (/publicnode\.com|meowrpc\.com|drpc\.org|tenderly\.co|mainnet\.base\.org|onfinality\.io|api\.jup\.ag|mainnet-beta\.solana\.com/.test(req.url))
        return Promise.reject(new Error("no route to Base/Solana RPC or Jupiter in this sandbox"));
      if (upstreamReply === "slow")
        return new Promise((r) => setTimeout(() => r(new Response("{}")), 5000));
      if (upstreamReply === "error") return new Response("nope", { status: 500 });
      return new Response(JSON.stringify(upstreamReply), {
        headers: { "content-type": "application/json" },
      });
    },
  });
}

let fails = 0;
function ok(cond, what) {
  if (!cond) { fails++; console.log("FAIL " + what); }
}

const GOOD = {
  data: {
    attributes: {
      name: "USD Coin",
      symbol: "USDC",
      total_reserve_in_usd: "12400000",
      volume_usd: { h24: "3120000" },
    },
  },
};

/* ---- ۱. تگ‌های توکن تزریق می‌شوند و تگ‌های ثابت می‌روند ---- */
{
  upstreamHits = []; upstreamReply = GOOD;
  const m = mf();
  const res = await m.dispatchFetch("https://zaexa.com/t/" + ADDR);
  const html = await res.text();
  await m.dispose();

  ok(res.status === 200, "the token page did not return 200 (" + res.status + ")");
  // ۲۶ نوامبر: عنوان/توضیحِ مخصوصِ توکن («SYM (Chain) — حکم · Zaexa»، «… Liquidity now $Y.»)
  ok(html.includes('content="USDC (Base) \u2014 not confirmed \u00b7 Zaexa"'),
     "og:title does not carry the token:\n" + html.slice(0, 900));
  ok(html.includes("Liquidity now $12.40M."), "the description lost the liquidity figure");
  ok(!html.includes("Vol 24h $3.12M"), "the new description must not carry the old volume phrase");
  ok(/property="og:image" content="https:\/\/zaexa\.com\/og\/t\/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\.png\?v=1&amp;h=[0-9a-f]{8}"/.test(html),
     "og:image is not the absolute, versioned per-token card");
  ok(html.includes('property="og:image:alt" content="USDC on Base — Zaexa"'), "og:image:alt is not the token's");
  ok(html.includes('content="https://zaexa.com/t/' + ADDR + '"'),
     "og:url is not the canonical token url");
  ok(!html.includes("DEX aggregator on Base"),
     "the home page's static og tags were left in place — a bot would see two og:title " +
     "and which one it picks is not ours to decide");
  ok(!html.includes("the home page blurb"), "the static og:description survived");
  ok((html.match(/property="og:title"/g) || []).length === 1,
     "there is more than one og:title in the page");
  ok(html.includes("<title>USDC (Base) \u2014 not confirmed \u00b7 Zaexa</title>"),
     "the browser tab title was not replaced");
  ok(html.includes("<body>app</body>"), "the body was damaged by the rewrite");
  ok(upstreamHits.length === 1 &&
     upstreamHits[0] === "https://api.coingecko.com/api/v3/onchain/networks/base/tokens/" + ADDR,
     "wrong upstream call: " + JSON.stringify(upstreamHits));
  console.log("[og live] token tags injected, static tags removed, title replaced");
}

/* ---- ۲. نام دشمن‌خو از HTML بیرون نمی‌زند ---- */
{
  upstreamHits = [];
  upstreamReply = {
    data: { attributes: {
      name: '"><script>alert(1)</script>',
      symbol: "EVIL",
      total_reserve_in_usd: "1000",
    } },
  };
  const m = mf();
  const html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  ok(!html.includes("<script>alert(1)</script>"),
     "a token name broke out of the meta tag — this is XSS on our own domain");
  ok(html.includes("&lt;script&gt;"), "the name was dropped instead of escaped");
  console.log("[og live] a hostile token name stays inside the attribute");
}

/* ---- ۳. بالادست خراب یا کند → کارت عمومی، نه صفحه‌ی شکسته ---- */
for (const [mode, label] of [["error", "a 500 from upstream"], ["slow", "an upstream that never answers"]]) {
  upstreamHits = []; upstreamReply = mode;
  const m = mf();
  const t0 = Date.now();
  const res = await m.dispatchFetch("https://zaexa.com/t/" + ADDR);
  const html = await res.text();
  const ms = Date.now() - t0;
  await m.dispose();
  ok(res.status === 200, label + " broke the page (" + res.status + ")");
  ok(html.includes('content="Token 0x8335…2913 on Base — Zaexa"'),
     label + " did not fall back to a generic card:\n" + html.slice(0, 700));
  ok(html.includes("<body>app</body>"), label + " damaged the page body");
  if (mode === "slow")
    ok(ms < 4000, "the page waited " + ms + "ms for a dead upstream — the timeout did not bite");
  console.log("[og live] " + label + " -> generic card, page still serves");
}

/* ---- ۴. تصویر کارت واقعاً از /og.png می‌آید ---- */
{
  const m = mf();
  const res = await m.dispatchFetch("https://zaexa.com/og.png?v=" + OG_IMAGE_V);
  const buf = new Uint8Array(await res.arrayBuffer());
  const etag = res.headers.get("etag");
  const res304 = await m.dispatchFetch("https://zaexa.com/og.png", {
    headers: { "if-none-match": etag },
  });
  await m.dispose();
  ok(res.status === 200, "/og.png did not answer 200 (" + res.status + ")");
  ok(res.headers.get("content-type") === "image/png", "/og.png is not served as a png");
  ok(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47,
     "/og.png is not actually a png");
  ok(buf.length > 100000, "/og.png looks truncated (" + buf.length + " bytes)");
  ok(res304.status === 304, "/og.png ignores if-none-match (" + res304.status + ")");
  console.log("[og live] /og.png serves the real image and answers 304 on revalidation");
}

/* ---- ۴ب. کارتِ مخصوصِ توکن روی workerd واقعی ---- */
{
  // الف) بالادست در دسترس نیست → کارتِ عمومی با ۲۰۰، و خودِ صفحه هنوز رندر می‌شود
  upstreamHits = []; upstreamReply = "error";
  let m = mf();
  const gen = new Uint8Array(await (await m.dispatchFetch("https://zaexa.com/og.png")).arrayBuffer());
  let res = await m.dispatchFetch("https://zaexa.com/og/t/" + ADDR + ".png?v=1&h=00000000");
  let buf = new Uint8Array(await res.arrayBuffer());
  const page = await m.dispatchFetch("https://zaexa.com/t/" + ADDR);
  const html = await page.text();
  await m.dispose();
  ok(res.status === 200 && res.headers.get("content-type") === "image/png",
     "[og token live] unreachable upstream: /og/t/<addr>.png did not answer 200 image/png (" + res.status + ")");
  ok(buf.length === gen.length && buf.every((b, i) => b === gen[i]),
     "[og token live] unreachable upstream: the response is not the generic card");
  ok(res.headers.get("cache-control") === "public, max-age=60", "[og token live] fallback cache-control: " + res.headers.get("cache-control"));
  ok(page.status === 200 && html.includes("<body>app</body>") && html.includes('content="Token 0x8335…2913 on Base — Zaexa"'),
     "[og token live] the /t/ page must still render with a generic card when upstream is down");
  console.log("[og token live] upstream unreachable: /og/t/<addr>.png -> 200 image/png (generic card), /t/<addr> still renders");

  // ب) بالادست سالم → کارتِ واقعی با DecompressionStream و بقیه‌ی APIهای workerd
  upstreamHits = []; upstreamReply = GOOD;
  m = mf();
  res = await m.dispatchFetch("https://zaexa.com/og/t/" + ADDR + ".png?v=1&h=00000000");
  buf = new Uint8Array(await res.arrayBuffer());
  await m.dispose();
  ok(res.status === 200 && res.headers.get("content-type") === "image/png" && res.headers.get("x-zaexa-logo") === "none",
     "[og token live] real card: status/type/logo header wrong (" + res.status + ", " + res.headers.get("x-zaexa-logo") + ")");
  ok(buf[0] === 0x89 && buf[1] === 0x50 && buf.length > 800000 && buf.length !== gen.length,
     "[og token live] real card does not look like a rendered token card (" + buf.length + " bytes)");
  console.log("[og token live] healthy upstream: workerd renders the token card (" + buf.length + " bytes, logo none)");
}

/* ---- ۵. صفحه‌ی اصلی دست‌نخورده می‌ماند ---- */
{
  upstreamHits = []; upstreamReply = GOOD;
  const m = mf();
  const html = await (await m.dispatchFetch("https://zaexa.com/")).text();
  await m.dispose();
  ok(html.includes("DEX aggregator on Base"),
     "the home page lost its own og tags — the worker rewrote a page it should not touch");
  ok(upstreamHits.length === 0,
     "the home page triggered a token lookup: " + JSON.stringify(upstreamHits));
  console.log("[og live] the home page keeps its own tags and costs no upstream call");
}

/* ---- ۶. verdict — RPC واقعاً غیرقابل‌دسترس → تنزلِ باوقار ----
   این کانتینر به هیچ RPC ای از Base دسترسی ندارد؛ پس صادقانه‌ترین probeِ
   زنده همین است: با RPC غیرقابل‌دسترس، توضیحِ کارت باید بایت‌به‌بایت همان
   چیزی بماند که امروز سرو می‌شود (یعنی verdict چیزی اضافه نکند)، و صفحه
   باید همچنان ۲۰۰ بدهد و کاملاً داخلِ OG_BUDGET_MS تمام شود. */
{
  upstreamHits = [];
  upstreamReply = {
    data: { attributes: {
      name: "USD Coin", symbol: "USDC",
      total_reserve_in_usd: "12400000",
      volume_usd: { h24: "3120000" },
      decimals: 6, price_usd: 1,
    } },
  };
  const m = mf();
  const t0 = Date.now();
  const res = await m.dispatchFetch("https://zaexa.com/t/" + ADDR);
  const html = await res.text();
  const ms = Date.now() - t0;
  await m.dispose();

  // ۲۶ نوامبر: توضیحِ مخصوصِ توکن (جایگزینِ جمله‌ی عمومیِ قدیمی)؛ RPC در دسترس نیست → «not confirmed»
  const wantDesc = "USD Coin (USDC) on Base, contract 0x8335\u20262913. Zaexa&#39;s last exit check: not confirmed. Liquidity now $12.40M.";
  ok(res.status === 200,
     "the token page with an unreachable RPC did not return 200 (" + res.status + ")");
  ok(html.includes('content="' + wantDesc + '"'),
     "with the RPC unreachable, og:description is not the token description with 'not confirmed':\n" +
     html.slice(0, 900));
  ok(!html.includes("sell route"),
     "an unknown verdict leaked a verdict sentence into the description anyway");
  ok(ms < OG_BUDGET_MS,
     "the page waited " + ms + "ms with an unreachable RPC — that must stay well inside the " +
     OG_BUDGET_MS + "ms card budget");
  ok(upstreamHits.some((u) => /publicnode\.com|meowrpc\.com|drpc\.org|tenderly\.co|base\.org/.test(u)),
     "the verdict path never even attempted an RPC call — is it actually wired up? hits: " +
     JSON.stringify(upstreamHits));
  console.log("[og live] verdict: RPC genuinely unreachable -> 'not confirmed' token description, "
    + "page 200 in " + ms + "ms (budget " + OG_BUDGET_MS + "ms)");
}

/* ---- ۷. /vd/<address> — با RPC واقعاً غیرقابل‌دسترس ----
   همان دلیلِ بخشِ ۶: این کانتینر واقعاً به هیچ Base RPCای دسترسی ندارد.
   پروبِ تشخیصی باید همچنان ۲۰۰ بدهد با v:null — نه خطا، نه آویزان‌شدن —
   و کاملاً داخلِ بودجه بماند. */
{
  upstreamHits = [];
  upstreamReply = {
    data: { attributes: {
      name: "USD Coin", symbol: "USDC",
      total_reserve_in_usd: "12400000",
      decimals: 6, price_usd: 1,
    } },
  };
  const m = mf();
  const t0 = Date.now();
  const res = await m.dispatchFetch("https://zaexa.com/vd/" + ADDR);
  const ms = Date.now() - t0;
  const body = await res.json();
  await m.dispose();

  ok(res.status === 200, "/vd with an unreachable RPC did not return 200 (" + res.status + ")");
  ok(res.headers.get("content-type").includes("application/json"), "/vd must answer JSON");
  ok(res.headers.get("cache-control") === "no-store", "/vd must never be cached");
  ok(body.v === null, "/vd with an unreachable RPC should say v:null, not an error: " +
     JSON.stringify(body));
  ok(typeof body.ms === "number" && body.ms >= 0, "/vd's own ms field looks wrong: " +
     JSON.stringify(body));
  ok(ms < OG_BUDGET_MS,
     "/vd waited " + ms + "ms with an unreachable RPC — must stay well inside the " +
     OG_BUDGET_MS + "ms budget");
  console.log("[og live] /vd: RPC genuinely unreachable -> 200 with v:null, " + ms + "ms " +
    "(budget " + OG_BUDGET_MS + "ms)");
}

/* ---- ۸. متنِ واقعیِ توکن داخلِ UI مرئی (worker/tokseo.js) ----
   الف) خطِ لولهٔ کاملِ Worker روی index.html واقعی: h1، نام، tk-facts، بدونِ تماسِ تازه؛
   ب) همان injectOg با verdictِ کنترل‌شده (sell / nosellِ بی‌علت / empty-pool / سولانا). */
{
  const REAL = fs.readFileSync(path.join(here, "..", "web", "index.html"), "utf8");
  const tag = (html, id) => (new RegExp("<[a-z0-9]+ [^>]*id=\"" + id + "\"[^>]*>").exec(html) || [""])[0];
  const inner = (html, re) => (re.exec(html) || [])[1];
  const h1Of = (html) => inner(html, /<h1 class="tkSym" id="tk-sym">([^<]*)<\/h1>/);
  const aboutOf = (html) => inner(html, /<p class="tkAbout">([^<]*)<\/p>/);
  const factsOf = (html) => (/<div class="tkChips">.*?<\/p>/.exec(html) || [""])[0];
  const robots = (html) => /<meta name="robots" content="noindex,follow">/.test(html);
  const attrs = (reserve, sym, name) => ({ data: { attributes: { name, symbol: sym, total_reserve_in_usd: reserve, volume_usd: { h24: "3120000" } } } });

  // الف-۱) سالم، بدونِ قیمت (verdict اصلاً تلاش نمی‌شود): دقیقاً یک تماسِ GT، h1 = نماد، facts دیده می‌شود
  upstreamHits = []; upstreamReply = attrs("12400000", "USDC", "USD Coin");
  let m = mf(REAL);
  let html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  ok(h1Of(html) === "USDC", "[token seo live] h1 must be the symbol, got " + h1Of(html));
  ok((html.match(/<h1[ >]/g) || []).length === 1, "[token seo live] #tk-sym must be the only h1 in the page");
  ok(!/hidden/.test(tag(html, "tk-facts")) && tag(html, "tk-facts").includes('data-addr="' + ADDR + '"'),
     "[token seo live] tk-facts must be visible and stamped with the address: " + tag(html, "tk-facts"));
  ok(/<span id="tk-name">USD Coin<\/span>/.test(html), "[token seo live] #tk-name must carry the token name");
  ok(/Zaexa&#39;s last exit check could not confirm a sell route/.test(aboutOf(html) || ""), "[token seo live] about: " + aboutOf(html));
  ok(html.includes("Pool $12.40M") && html.includes("Vol 24h $3.12M"), "[token seo live] pool and volume chips");
  ok(!robots(html), "[token seo live] a healthy token must not be noindex");
  ok(upstreamHits.length === 1 && /onchain\/networks\/base\/tokens\//.test(upstreamHits[0]),
     "[token seo live] the page must cost exactly the one meta call it cost before: " + JSON.stringify(upstreamHits));

  // الف-۲) با قیمت: verdict تلاش می‌شود (RPC در دسترس نیست) → «Not confirmed»، هنوز بدونِ noindex
  upstreamHits = []; upstreamReply = { data: { attributes: { ...attrs("12400000", "USDC", "USD Coin").data.attributes, decimals: 6, price_usd: 1 } } };
  m = mf(REAL);
  html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  ok(/Exit check: Not confirmed/.test(html) && !robots(html), "[token seo live] unreachable RPC: Not confirmed, not noindex");
  // ۲۹ دسامبر: عنوانِ صفحه فقط <title>ِ head را عوض می‌کند، نه نامِ لوگوی هدر را (<svg><title>)
  ok(html.includes("<title>USDC (Base) \u2014 not confirmed \u00b7 Zaexa</title>") && /<svg class="wordmark"[^>]*><title>Zaexa<\/title>/.test(html),
     "[token seo live] the page title goes in the head and the header logo keeps its own name: " + JSON.stringify(html.match(/<title>[^<]*<\/title>/g)));
  ok(upstreamHits.every((u) => /coingecko|publicnode|meowrpc|drpc|tenderly|base\.org|onfinality|dexscreener/.test(u)),
     "[token seo live] unexpected upstream host: " + JSON.stringify(upstreamHits));

  // الف-۳) ذخیره زیرِ حداقل → noindex؛ ذخیره‌ی نامعلوم → نه
  upstreamHits = []; upstreamReply = attrs("1200", "LOW", "Low Coin");
  m = mf(REAL);
  html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  // ۱۴ دسامبر: این اجرا KV ندارد → tokFacts = null (نامعلوم)، و نامعلوم هرگز noindex نمی‌سازد (noindexِ ردیف‌نداشته با {rows:[]} در [token facts live])
  ok(!robots(html), "[token seo live] reserve below the report minimum, tokFacts unknown (no KV): not noindex");
  upstreamHits = []; upstreamReply = attrs(null, "UNK", "Unknown Reserve");
  m = mf(REAL);
  html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  ok(!robots(html) && h1Of(html) === "UNK", "[token seo live] an unknown reserve must not be noindex");

  // الف-۴) بالادست خراب → صفحه بدونِ تغییر: h1 «—»، facts مخفی، بدونِ noindex
  upstreamHits = []; upstreamReply = "error";
  m = mf(REAL);
  html = await (await m.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  await m.dispose();
  ok(h1Of(html) === "\u2014" && /hidden/.test(tag(html, "tk-facts")) && !/tkAbout/.test(html.replace(/\.tkAbout\{[^}]*\}/, "")) && !robots(html),
     "[token seo live] upstream failure must leave the page as is, never noindex: " + tag(html, "tk-facts"));

  // ب) injectOg با verdictِ کنترل‌شده
  const HARNESS =
    'import { injectOg } from "./index.js";' +
    "export default { async fetch(req, env) {" +
    "  const u = new URL(req.url); const c = JSON.parse(u.searchParams.get('c'));" +
    "  const page = await env.ASSETS.fetch(req);" +
    "  return injectOg(page, u, c.addr, Promise.resolve(c.meta), Promise.resolve(c.vd), c.chain);" +
    "} };";
  const hm = new Miniflare({
    modules: true, script: HARNESS, scriptPath: path.join(here, "__tokseo_harness.js"), modulesRoot: here,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    compatibilityDate: "2026-08-10", compatibilityFlags: ["nodejs_als"],
    serviceBindings: { ASSETS: () => new Response(REAL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) },
  });
  const run = async (meta, vd, chain, addr) => {
    const c = encodeURIComponent(JSON.stringify({ meta, vd, chain, addr: addr || ADDR }));
    return await (await hm.dispatchFetch("https://zaexa.com/t/" + (addr || ADDR) + "?c=" + c)).text();
  };
  const M = (sym, name, liqUsd, liq) => ({ name, symbol: sym, liquidity: liq, vol24: "$3.1K", liquidityUsd: liqUsd, decimals: 18, priceUsd: 1, imageUrl: null });
  const a1 = await run(M("AAA", "Alpha Coin", 22500, "$22.5K"), { v: "sell" }, "Base");
  const a2 = await run(M("BBB", "Beta Coin", 90000, "$90.0K"), { v: "sell" }, "Base");
  ok(h1Of(a1) === "AAA" && h1Of(a2) === "BBB" && aboutOf(a1) && aboutOf(a1) !== aboutOf(a2),
     "[token seo live] two tokens must differ in h1 and .tkAbout");
  ok(/class="fbChip p">Exit check: Sell route quoted</.test(a1) && /A quote is not a guarantee\./.test(a1), "[token seo live] sell chip and sentence");
  ok(/<title>AAA \(Base\) \u2014 sell route quoted \u00b7 Zaexa<\/title>/.test(a1), "[token seo live] title is per-token: SYM (Chain) \u2014 word \u00b7 Zaexa");

  const EVIL = '<script>alert(1)</script>"&\'';
  const ev = await run(M(EVIL, EVIL, 22500, "$22.5K"), { v: "sell" }, "Base");
  ok(!ev.includes("<script>alert(1)") && !ev.includes('</script>"&'), "[token seo live] a hostile symbol/name broke out somewhere");
  ok(h1Of(ev) && h1Of(ev).includes("&lt;script&gt;alert(1)&lt;/script&gt;\"&amp;") && /<title>[^<]*&lt;script&gt;/.test(ev) &&
     /<span id="tk-name">[^<]*&lt;script&gt;/.test(ev) && /Exit check:/.test(ev) && /&lt;script&gt;[^<]*is a token on Base/.test(aboutOf(ev) || ""),
     "[token seo live] the hostile symbol must be escaped in h1, name, title and paragraph: " + h1Of(ev));

  const nc = await run(M("NCS", "Nocause", 22500, "$22.5K"), { v: "nosell" }, "Base");
  ok(/Exit check: Not confirmed/.test(factsOf(nc)) && !/No sell route|found no sell/.test(factsOf(nc)) && !robots(nc), "[token seo live] a cause-less nosell is Not confirmed");
  const SOLM = "So11111111111111111111111111111111111111112";
  const sl = await run(M("SOLX", "Solx", 22500, "$22.5K"), { v: "nosell", cause: "empty-pool" }, "Solana", SOLM);
  ok(/Exit check: Not confirmed/.test(factsOf(sl)) && !/No sell route|found no sell/.test(factsOf(sl)) && !robots(sl) && /is a token on Solana/.test(sl),
     "[token seo live] a Solana nosell must never be shown");
  const ep = await run(M("EMP", "Empty", 22500, "$22.5K"), { v: "nosell", cause: "empty-pool" }, "Base");
  ok(/pool is empty/.test(factsOf(ep)) && !robots(ep), "[token seo live] empty-pool: pool is empty, tokFacts unknown (no KV) -> not noindex");
  const nm = await run(null, null, "Base");
  ok(h1Of(nm) === "\u2014" && /hidden/.test(tag(nm, "tk-facts")) && !robots(nm), "[token seo live] no meta: page unchanged, no noindex");
  await hm.dispose();
  console.log("[token seo live] real rewriter on the real index.html: h1 = symbol, only h1, facts visible and escaped, nosell guard, noindex only on positive evidence, no extra upstream call");
}


/* ---- ۸ب. «Token facts» روی workerd واقعی (HTMLRewriter + KVِ miniflare) ----
   الف) injectOg با tfِ کنترل‌شده: جعبه، عنوان/توضیح، چیپِ سولانا، Base دست‌نخورده، tf=null → صفحه مثلِ قبل؛
   ب) خطِ لولهٔ کاملِ Worker با ZX_KV واقعی (ایندکس با mergeDay ساخته می‌شود): جعبه + هم‌نام‌ها، بدونِ تماسِ بالادستیِ اضافه. */
{
  const REAL = fs.readFileSync(path.join(here, "..", "web", "index.html"), "utf8");
  const TFM = await import("./tokfacts.js");
  const tag = (html, id) => (new RegExp("<[a-z0-9]+ [^>]*id=\"" + id + "\"[^>]*>").exec(html) || [""])[0];
  const chipOf = (html) => (/<span class="tkChip" id="tk-chip"[^>]*>[\s\S]*?<\/span>\s*<a class="tkAddr/.exec(html) || [""])[0];
  const boxOf = (html) => (/<section class="tkFactsBox"[\s\S]*?<\/section>/.exec(html) || [""])[0];
  const HARNESS =
    'import { injectOg } from "./index.js";' +
    "export default { async fetch(req, env) {" +
    "  const u = new URL(req.url); const c = JSON.parse(u.searchParams.get('c'));" +
    "  const page = await env.ASSETS.fetch(req);" +
    "  return injectOg(page, u, c.addr, Promise.resolve(c.meta), Promise.resolve(c.vd), c.chain, c.tf === undefined ? undefined : Promise.resolve(c.tf));" +
    "} };";
  const hm = new Miniflare({
    modules: true, script: HARNESS, scriptPath: path.join(here, "__tokfacts_harness.js"), modulesRoot: here,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    compatibilityDate: "2026-08-10", compatibilityFlags: ["nodejs_als"],
    serviceBindings: { ASSETS: () => new Response(REAL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) },
  });
  const run = async (c) => {
    const q = encodeURIComponent(JSON.stringify(c));
    return await (await hm.dispatchFetch("https://zaexa.com/t/" + c.addr + "?c=" + q)).text();
  };
  const SOLM = "So11111111111111111111111111111111111111112";
  const meta = (sym, name) => ({ name, symbol: sym, liquidity: "$22.5K", liquidityUsd: 22500, vol24: "$3.1K", fdvUsd: 900000, decimals: 9, priceUsd: 1, imageUrl: null });
  const row = (o) => ({ chain: "base", address: ADDR.toLowerCase(), symbol: "GRAVY", name: "Gravy Coin", v: "sell", why: null, checkKind: "sell-quote",
    checkedAt: "2026-11-20T09:17:00.000Z", poolCreatedAt: "2026-11-20T08:00:00Z", priceUsd: 0.1, reserveUsd: 8000, vol24hUsd: 1200, fdvUsd: 100000, dex: "uniswap-v3-base", ...o });
  const tf = { rows: [{ date: "2026-11-23", row: row({ checkedAt: "2026-11-23T10:17:00.000Z", follow: "pool-there", followAt: "2026-11-23T11:20:00.000Z" }) }, { date: "2026-11-20", row: row({}) }],
    same: { name: { count: 2, norm: "gravy coin", set: "a,b", samples: [{ c: "base", a: "0x" + "b".repeat(40), d: "2026-11-22", y: "GRV" }] }, symbol: null },
    range: { from: "2026-09-08", to: "2026-11-25" }, dates: ["2026-11-20", "2026-11-23"], firstDate: "2026-11-20" };
  const withTf = await run({ meta: meta("GRAVY", "Gravy Coin"), vd: { v: "sell" }, chain: "Base", addr: ADDR, tf });
  ok(boxOf(withTf).startsWith('<section class="tkFactsBox" aria-labelledby="tk-facts-h"><h2 id="tk-facts-h" class="tkfH">Token facts</h2>') && /<div id="tk-facts"|<div class="tkFacts" id="tk-facts"/.test(withTf) && withTf.indexOf("tkFactsBox\"") > withTf.indexOf('class="tkAbout"'),
     "[token facts live] the box sits inside #tk-facts after the chips and p.tkAbout");
  ok((withTf.match(/<h1[ >]/g) || []).length === 1 && (withTf.match(/id="tk-facts-h"/g) || []).length === 1, "[token facts live] still exactly one h1, one box heading");
  ok(/<title>GRAVY \(Base\) \u2014 sell route quoted \u00b7 Zaexa<\/title>/.test(withTf) && /property="og:title" content="GRAVY \(Base\) \u2014 sell route quoted \u00b7 Zaexa"/.test(withTf), "[token facts live] title and og:title");
  ok(/name="description" content="Gravy Coin \(GRAVY\) on Base, contract 0x8335\u20262913\. Zaexa&#39;s last exit check: sell route quoted\. Liquidity now \$22\.5K\. First seen in the Exit Report on 20 Nov\."/.test(withTf.replace(/0x[0-9a-fA-F]{4}\u2026[0-9a-fA-F]{4}/, "0x8335\u20262913")),
     "[token facts live] description: " + (/name="description" content="[^"]*"/.exec(withTf) || [""])[0]);
  ok(withTf.includes('<div class="k">Liquidity</div><div class="v">$22.5K</div><div class="s">First check $8.0K \u00b7 20 Nov</div>'), "[token facts live] liquidity tile: now with first check under it");
  ok(/<a class="tkAddr mono" id="tk-addr"[^>]*href="https:\/\/basescan\.org\/token\/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"[^>]*>0x8335\u20262913<\/a>/.test(withTf), "[token facts live] the header address is server-filled (client format: short text, explorer href with the full address)");
  ok(chipOf(withTf).includes('data-chain="base"') && chipOf(withTf).includes("<span>Base</span>") && chipOf(withTf).includes('fill="#0052FF"'), "[token facts live] a Base page keeps the Base chip");
  const sol = await run({ meta: meta("SOLX", "Solx"), vd: { v: "nosell", cause: "empty-pool" }, chain: "Solana", addr: SOLM,
    tf: { rows: [], same: null, range: null, dates: [], firstDate: null } });
  const solChip = chipOf(sol);
  ok(solChip.includes('data-chain="solana"') && solChip.includes("<span>Solana</span>") && solChip.includes('viewBox="0 0 101 88"') && solChip.includes("url(#paint0_linear_174_4403Report)") && !solChip.includes("0052FF") && !solChip.includes("<span>Base</span>"),
     "[token facts live] a Solana page gets the Solana chip (icon and text) in the initial HTML: " + solChip.slice(0, 200));
  ok(/<title>SOLX \(Solana\) \u2014 not confirmed \u00b7 Zaexa<\/title>/.test(sol) && !/No sell route/.test(boxOf(sol)) && /id="tk-addr"[^>]*href="https:\/\/solscan\.io\/token\/So11/.test(sol), "[token facts live] Solana: not confirmed title, solscan header link, never nosell");
  ok(!/tkfPool|In Exit Report|tkfPanel/.test(boxOf(sol)) && /Exit checks/.test(boxOf(sol)), "[token facts live] a token with no report row: no pool / report / panel, the live exit item stays");
  // tf = null → صفحه دقیقاً مثلِ قبل (بدونِ جعبه) ولی عنوان/چیپ همان‌اند
  const noTf = await run({ meta: meta("GRAVY", "Gravy Coin"), vd: { v: "sell" }, chain: "Base", addr: ADDR, tf: null });
  ok(!noTf.includes("tkFactsBox\"") && /class="tkAbout"/.test(noTf) && /<title>GRAVY \(Base\)/.test(noTf), "[token facts live] tf null: no box, the rest of the page as before");
  const none = await run({ meta: meta("GRAVY", "Gravy Coin"), vd: { v: "sell" }, chain: "Base", addr: ADDR });
  ok(none === noTf, "[token facts live] tf omitted and tf null render identically");
  const robots = (h) => /<meta name="robots" content="noindex,follow">/.test(h);
  const emp = (m, vd, t) => run({ meta: m, vd, chain: "Base", addr: ADDR, tf: t });
  const lowM = { ...meta("EMP", "Empty"), liquidityUsd: 100, liquidity: "$100" };
  const EPV = { v: "nosell", cause: "empty-pool" };
  const noRows = { rows: [], same: null, range: null, dates: [], firstDate: null };
  ok(robots(await emp(lowM, null, noRows)) === true && robots(await emp(meta("EMP", "Empty"), EPV, noRows)) === true &&
     robots(await emp(lowM, null, null)) === false && robots(await emp(lowM, null, undefined)) === false &&
     robots(withTf) === false && robots(sol) === false, "[token facts live] the noindex rule: dead with {rows:[]} is noindex, tokFacts null or omitted (injectOg normalises both to null = unknown) is not; live pages and Solana unchanged");
  const deadHtml = await emp(lowM, null, tf), emptyHtml = await emp(meta("EMP", "Empty"), EPV, tf);
  ok(!robots(deadHtml) && !robots(emptyHtml), "[dead index live] dead + report row -> no noindex");
  const inFacts = (h) => /id="tk-facts"[^>]*>(<p class="tkDead">[^<]*<\/p>)/.exec(h);
  ok(inFacts(deadHtml) && inFacts(deadHtml)[1] === '<p class="tkDead">Liquidity now under $5K ($100) \u00b7 was $8.0K at first check (20 Nov)</p>', "[dead index live] banner first inside #tk-facts: " + (inFacts(deadHtml) || [])[1]);
  ok(inFacts(emptyHtml) && inFacts(emptyHtml)[1] === '<p class="tkDead">Pool is empty \u00b7 was $8.0K at first check (20 Nov)</p>', "[dead index live] empty-pool banner: " + (inFacts(emptyHtml) || [])[1]);
  ok(/<title>EMP \(Base\) \u2014 liquidity under \$5K \u00b7 Zaexa<\/title>/.test(deadHtml) && /<title>EMP \(Base\) \u2014 pool is empty \u00b7 Zaexa<\/title>/.test(emptyHtml), "[dead index live] titles");
  ok(/name="description" content="Empty \(EMP\) on Base: liquidity is now under \$5K, down from \$8\.0K at our first check on 20 Nov\./.test(deadHtml), "[dead index live] description: " + (/name="description" content="[^"]*"/.exec(deadHtml) || [""])[0]);
  ok(!/drained|\brug\b|scam/i.test(inFacts(deadHtml)[1] + inFacts(emptyHtml)[1]), "[dead index live] banned words absent");
  const EVIL = '<script>alert(1)</script>\u202e"\'&';
  const ev = await run({ meta: meta(EVIL, EVIL), vd: { v: "sell" }, chain: "Base", addr: ADDR,
    tf: { ...tf, rows: [{ date: "2026-11-20", row: row({ name: EVIL, symbol: EVIL, dex: "<img src=x onerror=1>" }) }],
      same: { name: { count: 1, norm: "x", set: "a", samples: [{ c: "base", a: "0x" + "b".repeat(40), d: "2026-11-22", y: EVIL }] }, symbol: null } } });
  ok(!ev.includes("<script>alert(1)") && !/<img src=x/.test(ev) && boxOf(ev).includes("&lt;script&gt;"), "[token facts live] hostile strings stay inert in the box, title and description");
  await hm.dispose();

  // ب) خطِ لولهٔ کامل با KVِ واقعیِ miniflare
  const BASE_ADDR = ADDR.toLowerCase();
  const OTHER = "0x" + "b".repeat(40), OTHER2 = "0x" + "c".repeat(40);
  const today = new Date().toISOString().slice(0, 10);
  const dAgo = (n) => TFM.addDays(today, -n);
  const mf2 = new Miniflare({
    modules: true, script: 'import w from "./index.js"; export default w;', scriptPath: path.join(here, "__tokfacts_live_entry.js"), modulesRoot: here,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }], compatibilityDate: "2026-08-10", compatibilityFlags: ["nodejs_als"],
    kvNamespaces: ["ZX_KV"],
    serviceBindings: { ASSETS: () => new Response(REAL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) },
    outboundService: (req) => {
      upstreamHits.push(req.url);
      if (/publicnode\.com|meowrpc\.com|drpc\.org|tenderly\.co|mainnet\.base\.org|onfinality\.io|api\.jup\.ag|mainnet-beta\.solana\.com/.test(req.url))
        return Promise.reject(new Error("no route to Base/Solana RPC or Jupiter in this sandbox"));
      return new Response(JSON.stringify(upstreamReply), { headers: { "content-type": "application/json" } });
    },
  });
  const kv = await mf2.getKVNamespace("ZX_KV");
  const rw = (o) => ({ chain: "base", address: BASE_ADDR, symbol: "USDC", name: "USD Coin", v: "sell", why: null, checkKind: "sell-quote",
    checkedAt: dAgo(3) + "T09:17:00.000Z", poolCreatedAt: dAgo(3) + "T08:00:00Z", priceUsd: 1, reserveUsd: 8000, vol24hUsd: 1200, fdvUsd: 100000, dex: "aerodrome-base", ...o });
  const doc = (d, rows) => kv.put("report:" + d, JSON.stringify({ date: d, generatedAt: d + "T10:00:00Z", chains: ["base"], checked: rows.length, rows }));
  await doc(dAgo(3), [rw({}), rw({ address: OTHER, symbol: "USDC", name: "USD Coin" })]);
  await doc(dAgo(1), [rw({ checkedAt: dAgo(1) + "T10:00:00.000Z", poolCreatedAt: dAgo(3) + "T08:00:00Z", follow: "pool-empty", followAt: dAgo(1) + "T11:05:00.000Z" }), rw({ address: OTHER2, symbol: "USDC", name: "Other USD" })]);
  for (let d = TFM.IDX_FIRST_DATE; d <= dAgo(1); d = TFM.addDays(d, 1)) await TFM.mergeDay(kv, d);
  upstreamHits = []; upstreamReply = GOOD;
  const t0 = Date.now();
  const e2e = await (await mf2.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  const ms = Date.now() - t0;
  const b2 = boxOf(e2e);
  ok(b2.includes('<p class="tkfPool">Aerodrome pool \u00b7 created ' + (+dAgo(3).slice(8)) + " "), "[token facts live e2e] pool row from the report: " + b2.slice(0, 500));
  ok(b2.includes("1 other token used the name \u201cUSD Coin\u201d") && b2.includes("2 other tokens used the symbol \u201cUSDC\u201d") && b2.includes('<a class="fbChip" href="/t/' + OTHER + '">USDC \u00b7 0xbbbb\u2026bbbb') && !b2.includes('href="/t/' + BASE_ADDR + '"'),
     "[token facts live e2e] name panel and symbol panel list the other tokens and not this one: " + b2.slice(b2.indexOf("tkfPanel")));
  // نام و نماد در دو شارد → فقط دو سند (امروز + اولین تاریخ)؛ ردیفِ دیروز (با follow) خوانده نمی‌شود، ولی هر دو تاریخ لینک دارند
  ok(/First check \$8\.0K \u00b7 \d+ \w{3}/.test(b2) && (b2.match(/href="\/report\//g) || []).length === 2, "[token facts live e2e] first-check figures and two Exit Report links: " + b2.slice(0, 600));
  ok(upstreamHits.every((u) => /coingecko|geckoterminal|publicnode|meowrpc|drpc|tenderly|base\.org|onfinality|dexscreener/.test(u)), "[token facts live e2e] no new upstream host: " + JSON.stringify(upstreamHits));
  ok(ms < OG_BUDGET_MS + 1500, "[token facts live e2e] page time " + ms + "ms stays inside the card budget");
  /* ۳۱ دسامبر — [nameless page] خزنده روی همین KV، صفحه‌ی واقعی و بازنویسِ واقعی: بی‌نامِ اثبات‌شده noindex، توکنِ فهرست نامِ خودش، ردیف‌دار مثلِ قبل */
  {
    const PUMP = "D6f71N4KD5hRVLqsvcbCoeKSTY9SqaYWAhrhcvw5pump", shard = "tidx:v1:" + TFM.shardOf(TFM.tokenKeyOf("solana", PUMP));
    if (!(await kv.get(shard))) await kv.put(shard, JSON.stringify({ v: 1, e: {} }));
    const bing = async (p) => {
      upstreamHits = [];
      const res = await mf2.dispatchFetch("https://zaexa.com/t/" + p, { headers: { "user-agent": "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)" } }), h = await res.text();
      return { h, ok: res.status === 200 && upstreamHits.length === 0, title: (/<title>([^<]*)</.exec(h) || [])[1], desc: (/name="description" content="([^"]*)"/.exec(h) || [])[1], robots: (h.match(/<meta name="robots"[^>]*>/g) || []).join() };
    };
    const NOIDX = '<meta name="robots" content="noindex,follow">', TITLE = "Token D6f71N\u2026pump on Solana \u2014 Zaexa";
    let c = await bing(PUMP);
    ok(c.ok && c.title === TITLE && c.robots === "", "[nameless page live] the index state is not written yet = unknown: own title, no noindex: " + JSON.stringify([c.title, c.robots]));
    await kv.put("idx:v1:tstate", JSON.stringify({ next: today }));
    c = await bing(PUMP);
    ok(c.ok && c.title === TITLE && c.robots === NOIDX && c.desc === "Check whether you can sell this token back before you buy it. No wallet needed." && chipOf(c.h).includes("<span>Solana</span>") && boxOf(c.h) === "", "[nameless page live] proven nameless: " + JSON.stringify([c.ok, c.title, c.robots, c.desc]));
    c = await bing("0x940181a94A35A4569E4529A3CDfB74e38FD98631");
    ok(c.ok && c.title === "AERO (Base) \u2014 exit check \u00b7 Zaexa" && c.robots === "" && /<h1[^>]*id="tk-sym"[^>]*>AERO<\/h1>/.test(c.h) && c.h.includes('<span class="fbChip">Exit check: No recent result</span></div><p class="tkAbout">Aerodrome (AERO) is a token on Base. ') && boxOf(c.h) === "",
       "[nameless page live] AERO without a report row: name, no verdict, indexable: " + JSON.stringify([c.ok, c.title, c.robots]));
    c = await bing(OTHER);
    ok(c.ok && c.title === "USDC (Base) \u2014 exit check \u00b7 Zaexa" && c.robots === "" && boxOf(c.h).includes("In Exit Report"), "[nameless page live] a token with a stored row keeps its page: " + JSON.stringify([c.ok, c.title, c.robots]));
    console.log("[nameless page live] real rewriter and KV: a proven nameless token is noindex,follow with its own title, not before the index is complete; AERO has its name; no upstream call");
  }
  // KV غایب/کند نباید صفحه را بشکند: بدونِ هیچ ایندکسی هم صفحه ۲۰۰ و بدونِ same-name
  await mf2.dispose();
  const mf3 = new Miniflare({
    modules: true, script: 'import w from "./index.js"; export default w;', scriptPath: path.join(here, "__tokfacts_live_entry2.js"), modulesRoot: here,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }], compatibilityDate: "2026-08-10", compatibilityFlags: ["nodejs_als"],
    kvNamespaces: ["ZX_KV"],
    serviceBindings: { ASSETS: () => new Response(REAL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) },
    outboundService: () => new Response(JSON.stringify(upstreamReply), { headers: { "content-type": "application/json" } }),
  });
  upstreamReply = GOOD;
  const fresh = await (await mf3.dispatchFetch("https://zaexa.com/t/" + ADDR)).text();
  ok(/Exit checks/.test(boxOf(fresh)) && !/tkfPanel|tkfPool/.test(fresh.slice(fresh.indexOf("tkFactsBox\""))) && /<title>USDC \(Base\)/.test(fresh), "[token facts live e2e] an empty KV: identity rows only, no same-name block, page fine");
  await mf3.dispose();
  console.log("[token facts live] real rewriter on the real index.html: box inside #tk-facts, specific title/description, Solana chip in the initial HTML (Base unchanged), tf null = old page, noindex unchanged, hostile strings inert; full pipeline with a real KV: pool/same-symbol/follow/report links, no extra upstream host");
}

/* ---- ۸ج. [token rh] /t/<0x…>?chain=robinhood روی workerd واقعی ----
   فیکسچر شکلِ پاسخِ واقعیِ GT را دارد (price_usd رشته، relationships.top_pools). هیچ تماسِ verdictِ Base نباید برود. */
{
  const REAL = fs.readFileSync(path.join(here, "..", "web", "index.html"), "utf8");
  const TSLA = "0xA1B2c3D4e5F60718293a4B5c6D7e8F9012345678";
  const RHGT = (liq) => ({
    data: {
      id: "robinhood_" + TSLA.toLowerCase(), type: "token",
      attributes: { address: TSLA.toLowerCase(), name: "Tesla", symbol: "TSLA", decimals: 18, image_url: "https://assets.example/tsla.png",
        coingecko_coin_id: null, price_usd: "412.5500", fdv_usd: "9876543.21", total_reserve_in_usd: liq,
        volume_usd: { h24: "123456.7" }, market_cap_usd: null },
      relationships: { top_pools: { data: [{ id: "robinhood_0xpool", type: "pool" }] } },
    },
  });
  const chipOf = (html) => (/<span class="tkChip" id="tk-chip"[^>]*>[\s\S]*?<\/span>\s*<a class="tkAddr/.exec(html) || [""])[0];
  const boxOf = (html) => (/<section class="tkFactsBox"[\s\S]*?<\/section>/.exec(html) || [""])[0];
  const fetchPage = async (qs, reply) => {
    upstreamHits = []; upstreamReply = reply;
    const m = mf(REAL);
    const res = await m.dispatchFetch("https://zaexa.com/t/" + TSLA + qs);
    const html = await res.text();
    await m.dispose();
    return { html, hits: upstreamHits.slice(), status: res.status };
  };
  const rh = await fetchPage("?chain=robinhood", RHGT("250500"));
  ok(rh.status === 200, "[token rh] status " + rh.status);
  ok(rh.hits.some((u) => u.includes("/networks/robinhood/tokens/" + TSLA)) && !rh.hits.some((u) => /\/networks\/base\//.test(u)),
     "[token rh] GT robinhood meta requested, no Base network call: " + JSON.stringify(rh.hits));
  ok(rh.hits.every((u) => /coingecko|geckoterminal/.test(u)), "[token rh] no Base verdict/RPC/DexScreener call: " + JSON.stringify(rh.hits));
  const rc = chipOf(rh.html);
  ok(rc.includes('data-chain="robinhood"') && rc.includes("<span>Robinhood Chain</span>") && rc.includes('fill="#00C805"') && !rc.includes("0052FF") && !rc.includes("<span>Base</span>"),
     "[token rh] chip is the Robinhood chip: " + rc.slice(0, 220));
  // آیکون عیناً همان که کلاینت می‌نشاند: کپیِ svgِ #srcOptRobinhood
  const srcSvg = /id="srcOptRobinhood"[\s\S]*?(<svg[\s\S]*?<\/svg>)/.exec(REAL)[1];
  ok(rc.includes(srcSvg), "[token rh] the chip icon is byte-identical to the client's #srcOptRobinhood svg");
  ok(rh.html.includes("<title>TSLA (Robinhood Chain) \u2014 not confirmed \u00b7 Zaexa</title>") &&
     rh.html.includes('property="og:title" content="TSLA (Robinhood Chain) \u2014 not confirmed \u00b7 Zaexa"'), "[token rh] title and og:title");
  ok(!/Exit check: (Sell route quoted|No sell route)|exit check: (sell route quoted|no sell route)/.test(rh.html) && /Exit check: Not confirmed/.test(rh.html) && /exit check: not confirmed\./.test(rh.html), "[token rh] verdict is null: 'not confirmed' chip and description, never 'sell route quoted' without a check");
  ok(new RegExp('property="og:image" content="https://zaexa\\.com/og/t/' + TSLA + '\\.png\\?v=1&amp;h=[0-9a-f]{8}&amp;chain=robinhood"').test(rh.html), "[token rh] og:image carries the chain");
  ok(rh.html.includes('property="og:url" content="https://zaexa.com/t/' + TSLA + '?chain=robinhood"') && rh.html.includes('<link rel="canonical" href="https://zaexa.com/t/' + TSLA + '?chain=robinhood">'), "[token rh] og:url and canonical keep ?chain=robinhood");
  ok(rh.html.includes('property="og:image:alt" content="TSLA on Robinhood Chain \u2014 Zaexa"'), "[token rh] image alt names the chain");
  ok(new RegExp('id="tk-addr"[^>]*href="https://robinhoodchain\\.blockscout\\.com/token/' + TSLA + '"').test(rh.html) && !/basescan/.test(boxOf(rh.html) + (/id="tk-addr"[^>]*>/.exec(rh.html) || [""])[0]),
     "[token rh] explorer link is the Robinhood explorer, never basescan");
  const bx = boxOf(rh.html);
  ok(bx.includes('<div class="k">Liquidity</div><div class="v">$250.5K</div>') && bx.includes('<div class="k">FDV</div><div class="v">$9.88M</div>') && !/Exit checks|In Exit Report|tkfPanel|tkfPool|First check/.test(bx),
     "[token rh] facts box: Now tiles only, no report rows, no same-name block: " + bx.slice(0, 300));
  ok(!/<meta name="robots"/.test(rh.html), "[token rh] liquidity above the minimum is indexable");
  const thin = await fetchPage("?chain=robinhood", RHGT("120"));
  ok(/<meta name="robots" content="noindex,follow">/.test(thin.html), "[token rh] liquidity below the report minimum -> noindex (Robinhood meta)");
  const unk = await fetchPage("", RHGT("250500")), unk2 = await fetchPage("?chain=Robinhood", RHGT("250500")), unk3 = await fetchPage("?chain=solana&x=1", RHGT("250500"));
  ok(unk.html === unk2.html && unk.html === unk3.html && unk.hits.some((u) => /\/networks\/base\/tokens\//.test(u)) && /\(Base\)/.test(unk.html) && !/property="og:url" content="[^"]*chain=robinhood/.test(unk.html) && !/og\/t\/[^"]*chain=robinhood/.test(unk.html),
     "[token rh] an unknown chain value is ignored: same page as no param, Base network");
  // کارتِ تصویر: ?chain=robinhood → کارتِ عمومی، بدونِ تماسِ بالادستی (نوارِ Robinhood در اطلسِ کارت نیست)
  upstreamHits = []; upstreamReply = RHGT("250500");
  const m2 = mf(REAL);
  const ogr = await m2.dispatchFetch("https://zaexa.com/og/t/" + TSLA + ".png?v=1&h=00000000&chain=robinhood");
  const buf = Buffer.from(await ogr.arrayBuffer());
  const gen = await m2.dispatchFetch("https://zaexa.com/og.png");
  const genBuf = Buffer.from(await gen.arrayBuffer());
  await m2.dispose();
  ok(ogr.status === 200 && ogr.headers.get("content-type") === "image/png" && buf.equals(genBuf) && upstreamHits.length === 0,
     "[token rh] /og/t/<addr>.png?chain=robinhood honours the chain: generic card (never a Base-labelled one), no upstream call");
  console.log("[token rh] workerd: GT robinhood meta, Robinhood chip (client svg byte-identical), '(Robinhood Chain) \u2014 not confirmed' title, chain on og:image/og:url/canonical, Robinhood explorer, Now-only facts, noindex by liquidity, unknown chain ignored, image route honours the chain, no Base verdict call");
}

/* ---- ۹. Exit value: تگ‌های /exit/<آدرس> و /og/exit/<آدرس>.png روی workerd (HTMLRewriter و Cache API واقعی) ----
   جهانِ ساختگی فقط یک کیفِ «فقط ETH» است (هلدینگ + یک دسته‌ی قیمت؛ کوت لازم نیست)، تا بدونِ شبکه‌ی واقعی
   همه‌ی مسیرِ سرور — محاسبه، کش، رندرِ PNG، تزریقِ تگ — روی موتورِ واقعی اجرا شود. */
{
  const REAL = fs.readFileSync(path.join(here, "..", "web", "index.html"), "utf8");
  const WALLET = "0x" + "ab".repeat(20);
  const RPC = "https://exit-live-rpc.example/SECRETKEY-EXITLIVE";
  const WETH = "0x4200000000000000000000000000000000000006";
  let hits = [];
  const m = new Miniflare({
    modules: true,
    script: 'import w from "./index.js"; export default w;',
    scriptPath: path.join(here, "__og_live_entry.js"),
    modulesRoot: here,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    compatibilityDate: "2026-08-10",
    compatibilityFlags: ["nodejs_als"],
    bindings: { BASE_RPC: RPC },
    serviceBindings: { ASSETS: () => new Response(REAL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) },
    outboundService: async (req) => {
      hits.push(req.url);
      const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "content-type": "application/json" } });
      if (req.url === RPC) {
        const body = await req.json();
        return j(body.map((x) => x.method === "alchemy_getTokenBalances"
          ? { jsonrpc: "2.0", id: x.id, result: { address: x.params[0], tokenBalances: [] } }
          : { jsonrpc: "2.0", id: x.id, result: "0xde0b6b3a7640000" }));   // ۱ ETH
      }
      if (/\/tokens\/multi\//.test(req.url)) {
        return j({ data: [{ id: "base_" + WETH, type: "token", attributes: { address: WETH, symbol: "WETH", decimals: 18, price_usd: "3000" },
          relationships: { top_pools: { data: [{ id: "base_pool1", type: "pool" }] } } }],
          included: [{ id: "base_pool1", type: "pool", attributes: { reserve_in_usd: "9000000" } }] });
      }
      return j({ error: "unreachable in this sandbox" }, 500);
    },
  });
  const BOT = { headers: { "user-agent": "TelegramBot (like TwitterBot)" } };
  const tag = (html, k) => { const mm = new RegExp('<meta (?:property|name)="' + k + '" content="([^"]*)">').exec(html); return mm ? mm[1].replace(/&amp;/g, "&") : null; };
  const res = await m.dispatchFetch("https://zaexa.com/exit/" + WALLET, BOT);
  const html = await res.text();
  const bucket = Math.floor(Date.now() / 600000);
  ok(res.status === 200 && (res.headers.get("x-robots-tag") || "").includes("noindex"), "[exit og live] /exit/<addr> is 200 and noindex");
  ok(tag(html, "og:title") === "Exit value of 0xabab…abab: $3,000 if sold now", "[exit og live] og:title from the wallet's real numbers, got " + tag(html, "og:title"));
  const want = "https://zaexa.com/og/exit/" + WALLET + ".png?v=" + OG_EXIT_IMAGE_V + "&r=" + bucket;
  ok(tag(html, "og:image") === want && tag(html, "twitter:image") === want && tag(html, "twitter:card") === "summary_large_image", "[exit og live] og:image / twitter:image / card, got " + tag(html, "og:image"));
  ok((html.match(/property="og:title"/g) || []).length === 1 && !html.includes('content="Zaexa — DEX aggregator on Base"'), "[exit og live] the real page's static data-og tags are gone, one og:title");
  ok(/<head>[\s\S]*?<title>Exit value of 0xabab…abab/.test(html) && /<svg class="wordmark"[^>]*><title>Zaexa<\/title>/.test(html), "[exit og live] only the head title changed (the wordmark's SVG title is intact)");
  ok(hits.filter((u) => u === RPC).length === 1 && hits.length === 2, "[exit og live] one summary computation = 2 subrequests for an ETH-only wallet (holdings + price), got " + hits.length);
  ok(!html.includes("SECRETKEY-EXITLIVE"), "[exit og live] the BASE_RPC secret is not in the page");
  const before = hits.length;
  const img = await m.dispatchFetch(want);
  const bytes = new Uint8Array(await img.arrayBuffer());
  ok(img.status === 200 && img.headers.get("content-type") === "image/png" && bytes.length > 1000000 && bytes[0] === 0x89 && bytes[1] === 0x50, "[exit og live] the card renders on workerd (" + bytes.length + " bytes)");
  ok(hits.length === before, "[exit og live] the card reuses the summary cached by the page request (real Cache API): zero new subrequests, got " + (hits.length - before));
  const human = await m.dispatchFetch("https://zaexa.com/exit/" + WALLET, { headers: { "user-agent": "Mozilla/5.0 Firefox/130" } });
  ok(tag(await human.text(), "og:title") === "Exit value of 0xabab…abab: $3,000 if sold now" && hits.length === before, "[exit og live] a human visit afterwards sees the cached numbers with no recomputation");
  const bad = await m.dispatchFetch("https://zaexa.com/og/exit/0x123.png");
  ok(bad.status === 400, "[exit og live] a bad address is 400 on workerd, got " + bad.status);
  const g = await m.dispatchFetch("https://zaexa.com/exit", BOT);
  const gh = await g.text();
  ok(/^Exit value/.test(tag(gh, "og:title") || "") && tag(gh, "og:image") === "https://zaexa.com/og.png?v=5" && !g.headers.get("x-robots-tag"), "[exit og live] /exit keeps the generic card with an Exit value title and stays indexable");
  await m.dispose();
  console.log("[exit og live] workerd: /exit/<addr> tags from the wallet's numbers (real HTMLRewriter), card PNG, summary reused through the real Cache API, 400 on a bad address, /exit generic");
}

console.log(fails === 0
  ? "[og live] ok — injection, escaping, fallback, image and home page all verified on workerd"
  : "[og live] " + fails + " FAILURES");
process.exit(fails === 0 ? 0 : 1);
