import { reportContext, fetch, cacheStore } from './request-context.js';
/* =====================================================================
   پراکسی GeckoTerminal — روی همان Worker که خود سایت را سرو می‌کند
   =====================================================================
   مسئله: GeckoTerminal رایگان و بی‌کلید است و سقف نرخش روی *IP کاربر*
   حساب می‌شود. یعنی هر بازدیدکننده سهم خودش را دارد و به‌سرعت ۴۲۹ می‌گیرد.
   بدتر: پاسخ ۴۲۹ هدر CORS ندارد، پس مرورگر اصلاً وضعیت را به جاوااسکریپت
   نمی‌دهد و `fetch` فقط throw می‌کند — از داخل صفحه نمی‌شود فهمید چه شد.

   با پراکسی‌کردن از همین‌جا سه چیز حل می‌شود:
   • درخواست از IP کلادفلر می‌رود، نه از IP کاربر (که در ایران با VPN
     می‌تواند IP مشترک و از قبل سوخته باشد).
   • پاسخ در کش لبه می‌نشیند، پس همه‌ی کاربرانِ یک منطقه روی یک تماس
     واقعی جمع می‌شوند — به‌جای اینکه هرکدام جدا بپرسند.
   • هدر CORS را خودمان می‌گذاریم، پس ۴۲۹ *دیده* می‌شود و دیگر با قطعی
     شبکه اشتباه گرفته نمی‌شود.

   ⚠️ این Worker همچنان فایل‌های ثابت را هم سرو می‌کند. هر مسیری غیر از
   /gt/ دست‌نخورده به بایندینگ ASSETS می‌رود.
   ===================================================================== */

/* دو بالادست، با شکل مسیر یکسان.
   • بی‌کلید: API عمومی GeckoTerminal — سقفش ۳۰ درخواست در دقیقه *روی IP*
     است، و IP خروجی Workers مشترک و سوخته. عملاً بی‌فایده.
   • با کلید: همان داده از CoinGecko زیر /onchain. سقف روی *کلید ما*ست، نه
     روی IP. کلید در `env.CG_KEY` (secret در پنل کلادفلر) می‌ماند و هرگز
     به مرورگر نمی‌رسد — دلیل اصلی وجود این پراکسی همین است.
   هر چهار مسیری که سایت می‌زند زیر /onchain آزموده شد و ۲۰۰ داد. */
const UPSTREAM_FREE = "https://api.geckoterminal.com/api/v2";
const UPSTREAM_KEYED = "https://api.coingecko.com/api/v3/onchain";

/* ⚠️ ۱۳ اکتبر: کلیدِ Demo به سقفِ ماهانه (۱۰٬۰۰۰ تماس) خورد و هر تماسِ
   کلیددار ۴۲۹ (error_code 10006) داد. gtUpstream تنها دروازه‌ی بالادست است:
   اول کلیددار، و اگر ۴۲۹/۴۰۱/۴۰۳ آمد برای ۱۰ دقیقه (در همین ایزوله) کلید را
   کنار می‌گذارد و همان مسیر را بی‌کلید از GeckoTerminal می‌زند. بی‌کلید از
   IPِ مشترکِ کلادفلر فقط بهترین‌تلاش است، نه منبعِ اصلی (اوت ۲۰۲۶: همان
   تماسِ اول ۴۲۹ بود). هرگز به‌خاطرِ وضعیتِ HTTP پرتاب نمی‌کند؛ شبکه‌ی
   تماسِ بی‌کلید می‌تواند پرتاب کند و کالر try/catchِ خودش را دارد.
   src: "cg" کلیددار، "gt" بی‌کلید. کلید فقط در هدر می‌رود، هرگز در URL. */
let cgKeyDownUntil = 0;
const CG_KEY_DOWN_MS = 10 * 60 * 1000;
/* ۱۳ اکتبر: رله‌ی کش (nginx روی سرورِ خودِ مالک، IPِ اختصاصی) اولین گزینه است
   چون IPِ مشترکِ کلادفلر از هر سه منبع ۴۲۹ می‌گیرد. فقط اگر هر دو secret پر
   باشند و آدرس https باشد. ۲۰۰/۴۰۴/سایرِ ۴xx نهایی‌اند؛ ۴۲۹/۴۰۳/۵xx یا پرتاب
   → زنجیره‌ی قبلی. ۴۰۳/۵xx/پرتاب رله را ۶۰ ثانیه کنار می‌گذارد، ۴۲۹ نه
   (بودجه‌ی خودِ رله تمام شده، مرده نیست). آدرس و کلید هرگز در پاسخ/لاگ نیست. */
let relayDownUntil = 0;
const RELAY_DOWN_MS = 60 * 1000;
function relayCfg(env) {
  const u = env && typeof env.GT_RELAY_URL === "string" ? env.GT_RELAY_URL : "";
  const k = env && typeof env.GT_RELAY_KEY === "string" ? env.GT_RELAY_KEY : "";
  if (!u || !k || !u.startsWith("https://")) return null;
  return { base: u.replace(/\/+$/, ""), key: k };
}
/* ۴ دسامبر — نامِ میزبانِ رله هرگز در خروجیِ عمومی دیده نشود. /vd/passes بی‌کلید
   خواناست و sub.byHost نامِ میزبان را می‌شمارد؛ پیش از پاسخ هر رخدادِ نامِ میزبانِ
   GT_RELAY_URL (در کلید یا مقدار، هر جای رکورد، حتی ردیف‌های قدیمیِ ذخیره‌شده) با
   برچسبِ ثابتِ «relay» عوض می‌شود. بی‌رله یا آدرسِ ناخوانا → دست‌نخورده. */
function maskRelayHost(value, env) {
  const cfg = relayCfg(env);
  if (!cfg) return value;
  let host = "";
  try { host = new URL(cfg.base).hostname; } catch (e) { return value; }
  if (!host) return value;
  const txt = JSON.stringify(value);
  if (txt.indexOf(host) < 0) return value;
  return JSON.parse(txt.split(host).join("relay"));
}
/* ۱۴ اکتبر: CoinMarketCap فقط پشتیبانِ متادیتای بدونِ مبلغ در گذرِ ساعتی است.
   کلید فقط در هدر می‌رود — هرگز در URL، پاسخ، لاگ یا رکوردِ گذر. */
const CMC_TOKEN_URL = "https://pro-api.coinmarketcap.com/v1/dex/token";
function cmcKey(env) {
  return env && typeof env.CMC_KEY === "string" && env.CMC_KEY ? env.CMC_KEY : "";
}
/* ۱۳ اکتبر: ریتم‌دهیِ گذرِ ساعتی. رله یک IPv4 دارد و GeckoTerminal بی‌کلید
   حدود ۳۰ تماس در دقیقه به ازای هر IP می‌دهد؛ گذر ~۲۰ تماس را در چند ثانیه
   می‌زد و ۴۲۹ می‌خورد. فقط در طولِ گذر (passPace != null): تماس‌های رله
   یکی‌یکی و با فاصله‌ی ≥ ۲۱۰۰ms شروع می‌شوند، و ۴۲۹ با انتظار دوباره
   امتحان می‌شود. بیرون از گذر هیچ‌چیز عوض نمی‌شود. */
const PACE_GAP_MS = 2100;
const PACE_RETRY_WAITS = [8000, 20000];
const PACE_WALL_MS = 8 * 60 * 1000;
let testPace = null;
const currentPace = () => reportContext.getStore()?.pace || testPace;
const defaultPaceSleep = (ms) => new Promise((r) => setTimeout(r, ms));
let paceSleepImpl = defaultPaceSleep;
let paceNowImpl = () => Date.now();
function paceStart() {
  const pc = {
    gate: Promise.resolve(), next: 0, t0: paceNowImpl(),
    calls: 0, waitsMs: 0, r429: 0, retries: 0, ok: 0,
    retryMs: 0, // ۲۲ نوامبر — جمعِ انتظارهای بعد از ۴۲۹ (waitsMs فقط فاصله‌ی نوبت است و معنایش در رکورد عوض نمی‌شود)
    cmc: { calls: 0, ok: 0, used: 0, rej: 0 },
  };
  const scope = reportContext.getStore();
  if (scope) scope.pace = pc; else testPace = pc;
  return pc;
}
// یک نوبت: زنجیره‌ی وعده‌ها، نه حلقه‌ی مشغول
async function paceSlot(pc) {
  const prev = pc.gate;
  let release;
  pc.gate = new Promise((r) => { release = r; });
  try {
    await prev;
    const wait = Math.max(0, pc.next - paceNowImpl());
    if (wait > 0) { pc.waitsMs += wait; await paceSleepImpl(wait); }
    pc.next = paceNowImpl() + PACE_GAP_MS;
  } finally {
    release();
  }
}
// مهلتِ هر تماس؛ در گذر تا گرفتنِ نوبت شروع نمی‌شود (انتظار از مهلت کم نشود)
function makeDeadline(ac, ms) {
  let t = null;
  const clear = () => { if (t !== null) { clearTimeout(t); t = null; } };
  const arm = () => { clear(); t = setTimeout(() => ac.abort(), ms); };
  if (!currentPace()) arm();
  return { arm, clear };
}
/* ۱۶ دسامبر — شمارشِ مصرفِ کلیدِ CoinGecko، بدونِ KV و بدونِ تماسِ شبکه. هر درخواستی که هدرِ کلید را می‌برد یک رکورد می‌نویسد:
   Analytics Engine (env.CG_USAGE، اگر بود) + شمارنده‌ی حافظه‌ی همین isolate برای GET /vd/usage. برچسب مسیر: gt | t-meta | cg-mcap | cron | other.
   کلید، IP و آدرس هرگز اینجا نمی‌آید؛ ASN فقط به‌صورت شمارش (۱۰ تای اول برای هر مسیر). */
export const HOSTING_ASNS = new Set([16276, 24940, 14061, 16509, 14618, 396982, 8075, 63949, 51167, 20473]);
// ۱۷ دسامبر: در سطحِ ماژولِ ورکر ساعت صفر است (۱۹۷۰ نشان می‌داد)؛ زمانِ شروع در اولین استفاده داخلِ درخواست ثبت می‌شود
const usageMem = { day: "", started: "", counts: new Map(), asn: new Map() };
const USAGE_ASN_CAP = 200;
function usageDay() { return new Date().toISOString().slice(0, 10); }
function usageReset(day) { if (!usageMem.started) usageMem.started = new Date().toISOString(); if (usageMem.day !== day) { usageMem.day = day; usageMem.counts = new Map(); usageMem.asn = new Map(); } }
function cgUsage(env, route, status, asn) {
  try {
    const st = String(status), as = asn ? String(asn) : "";
    usageReset(usageDay());
    const byStatus = usageMem.counts.get(route) || new Map();
    byStatus.set(st, (byStatus.get(st) || 0) + 1);
    usageMem.counts.set(route, byStatus);
    if (as) {
      const m = usageMem.asn.get(route) || new Map();
      if (m.has(as) || m.size < USAGE_ASN_CAP) m.set(as, (m.get(as) || 0) + 1);
      usageMem.asn.set(route, m);
    }
    const ds = env && env.CG_USAGE;
    if (ds && typeof ds.writeDataPoint === "function") ds.writeDataPoint({ blobs: [route, st, as], doubles: [1], indexes: [route] });
  } catch (e) { /* شمارنده نباید پاسخ را بشکند */ }
}
function usageSnapshot() {
  usageReset(usageDay());
  const counts = {}, topAsn = {};
  for (const [r, m] of usageMem.counts) counts[r] = Object.fromEntries(m);
  for (const [r, m] of usageMem.asn) topAsn[r] = [...m].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([asn, n]) => ({ asn, n }));
  return { day: usageMem.day, isolateStartedAt: usageMem.started, counts, topAsn, note: "per-isolate, resets on deploy/evict" };
}
const GT_STALL_MS = 8000;
async function gtUpstream(rest, env, opts) {
  const key = (env && typeof env.CG_KEY === "string" && env.CG_KEY) || "";
  /* ۲۲ دسامبر: کالرِ بی‌signal (/gt، فهرستِ استخرهای کرون) پشتِ رله‌ای که وصل می‌شود ولی جواب نمی‌دهد تا ابد می‌ماند و هرگز به
     منبعِ بعدی نمی‌رسید. هر تماس مهلتِ خودش را دارد؛ پرتابش همان مسیرِ «رله پایین است» را می‌رود. */
  const stallSig = () => (opts && opts.signal ? { signal: opts.signal } : { signal: AbortSignal.timeout(GT_STALL_MS) });
  const dl = opts && opts.dl;
  const rl = relayCfg(env);
  const pc = currentPace();
  if (pc && dl) dl.clear();
  if (rl && relayDownUntil <= Date.now()) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (pc) { await paceSlot(pc); if (dl) dl.arm(); pc.calls++; }
        const res = await fetch(rl.base + "/gt/" + rest,
          { headers: { accept: "application/json", "x-zaexa-relay": rl.key }, ...stallSig() });
        if (res.status === 403 || res.status >= 500) {
          relayDownUntil = Date.now() + RELAY_DOWN_MS;
        } else if (res.status !== 429) {
          if (pc) pc.ok++;
          return { res, src: "relay" };
        } else if (pc) {
          pc.r429++;
          if (attempt < PACE_RETRY_WAITS.length && paceNowImpl() - pc.t0 <= PACE_WALL_MS) {
            pc.retries++;
            if (dl) dl.clear();
            pc.retryMs += PACE_RETRY_WAITS[attempt];
            await paceSleepImpl(PACE_RETRY_WAITS[attempt]);
            continue;
          }
        }
      } catch (e) {
        if (opts && opts.signal && opts.signal.aborted) throw e;
        relayDownUntil = Date.now() + RELAY_DOWN_MS;
      }
      break;
    }
  }
  if (pc && dl) dl.arm();
  if (key && cgKeyDownUntil <= Date.now()) {
    try {
      const uRoute = reportContext.getStore() ? "cron" : (opts && opts.route) || "other";
      let res;
      try {
        res = await fetch(UPSTREAM_KEYED + "/" + rest,
          { headers: { accept: "application/json", "x-cg-demo-api-key": key }, ...stallSig() });
      } catch (e) { cgUsage(env, uRoute, 0, opts && opts.asn); throw e; }
      cgUsage(env, uRoute, res.status, opts && opts.asn);
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        cgKeyDownUntil = Date.now() + CG_KEY_DOWN_MS; // سقف/کلید خراب → کنار بگذار
      } else {
        return { res, src: "cg" };
      }
    } catch (e) {
      // مهلت تمام شده (abort) → تماسِ دوم فایده‌ای ندارد؛ بقیه‌ی پرتاب‌ها بی‌پرچم می‌افتند به بی‌کلید
      if (opts && opts.signal && opts.signal.aborted) throw e;
    }
  }
  const res = await fetch(UPSTREAM_FREE + "/" + rest, { headers: { accept: "application/json" }, ...stallSig() });
  return { res, src: "gt" };
}

import { ogTags, ogTitle, pickTokenMeta, pickDsMeta, dsDry, DS_DRY_MAX_USD, pickCmcMeta, ogBig } from "./og.js";
import { pageVd, tokenSeo, ogGuarded } from "./tokseo.js";
import { knownToken } from "./known_tokens.js";
import { tokFacts, tokenIndexCurrent, readTokenShardEntries, sitemapKeep, SITEMAP_MIN_DAYS, SITEMAP_FRESH_DAYS, SITEMAP_SHARD_KEEP, IDX_SHARDS as TIDX_SHARDS, idxPassStep, SOL_CHIP_INNER, RH_CHIP_INNER } from "./tokfacts.js";
import { ogImageResponse } from "./og-image.js";
import { fcManifestRoute, denyFraming } from "./farcaster.js";
import { badgesRoute, runBadgesPass, baseRpcList, BADGES_CRON } from "./badges.js";
import { tokenCardPng, renderable, logoFromJpeg } from "./og-token.js";
import { logoResponse } from "./logo-image.js";
import { isFaviconPath, faviconResponse } from "./favicon-images.js";
import { measureNearEmpty, VD_NEAR_EMPTY_RET_PCT, fetchVerdict, fetchBetterRet, fetchDrainedPool, VD_RET_RECHECK_PCT, fetchCounterSell, poolDirectedProof, v4OneWayProof, oneWayCounterFor, VD_VENUES, VD_RPCS, VD_V4_STAGE_COUNTERS,
  WETH_ADDR, USDC_ADDR, sellAmountFrom, canaryCall, canaryUsdPerEth, VD_MAX_ENDPOINTS } from "./verdict.js";
import { fetchVerdictRh, RH_VD } from "./verdict_rh.js";
import {
  EXIT_BATCH, EXIT_EXECUTOR, MULTICALL3, SEL_FEE_BPS, EXIT_SUBREQ_BUDGET, EXIT_QUOTE_MAX_TOKENS, EXIT_MC_CHUNK, EXIT_TTL_S,
  EXIT_SOL_SUBREQ_BUDGET, EXIT_SOL_MAX_QUOTES, exitSolKeyOk, EXIT_ADDR_RE, unitsToNumber, exitParsePrices, exitMakeRow, exitSummaryFrom, exitSummaryValid, encodeAggregate3, decodeAggregate3,
  exitProbesFor, bestWethOut, feeBpsFrom, exitOgFields, exitOgTags, EXIT_BOT_UA,
} from "./exit.js";

/* ۸ دسامبر — خزنده‌ی ایندکس (گوگل، بینگ، اِیچ‌رِفس، …) هرگز تماسِ بالادستی نمی‌سازد: AhrefsBot با ۱۴ هزار صفحه‌ی /t/ رله را به سقف رساند و سهمیه‌ی ماهانه‌ی CoinGecko را در دو روز سوزاند. رباتِ پیش‌نمایشِ لینک (تلگرام، توییتر، …) کاربر-محور و کم‌حجم است و همان مسیرِ زنده را می‌گیرد. */
const CRAWL_UA = /(bot|crawl|spider|slurp|headless)/i;
const PREVIEW_UA = /(telegrambot|twitterbot|facebookexternalhit|slackbot|discordbot|whatsapp|linkedinbot|skypeuripreview|mastodon|redditbot|pinterestbot|embedly|vkshare|bluesky|cardyb)/i;
export function isIndexCrawler(ua) { return typeof ua === "string" && CRAWL_UA.test(ua) && !PREVIEW_UA.test(ua); }

/* ۸ دسامبر — صفحه‌ی /t/ برای خزنده فقط از ردیف‌های ذخیره‌شده‌ی گزارش (KV) ساخته می‌شود: tokFacts دقیقاً یک بار، بدونِ هیچ تماسِ بالادستی.
   ردیف‌های tf از قبل از گاردِ tokFacts گذشته‌اند و tokenSeo/ogGuarded دوباره گاردِ حکم را می‌زنند؛ پس nosellِ تازه‌ای پیدا نمی‌شود. */
export const CRAWLER_FRESH_MS = 24 * 3600 * 1000;
export async function crawlerStored(addr, pageChain, env, deadlineAt) {
  const tf = await tokFacts(addr, pageChain, env, deadlineAt, null);
  if (!tf || !Array.isArray(tf.rows)) return { meta: null, vd: null, tf };   // نامعلوم: نه نام، نه noindex
  if (tf.rows.length === 0) {
    /* ۳۱ دسامبر — بی‌ردیف. توکنِ فهرستِ خودِ سایت فقط نام می‌گیرد (بی‌حکم و بی‌مبلغ، «No recent result»). بقیه بی‌نام می‌مانند و متنشان با هم
       یکی است: noindex (bare)، ولی فقط وقتی اثبات شده که در هیچ گزارشی نیستند. تاریخ هست و ردیف خوانده نشد، یا ایندکس عقب است →
       نمی‌دانیم → noindex نه. Robinhood اینجا هیچ ردیفی ندارد (tokFacts برایش KV نمی‌خواند)، پس ایندکس هم پرسیده نمی‌شود. */
    const known = knownToken(addr, pageChain);
    if (known) return { meta: { symbol: known.symbol, name: known.name, liquidityUsd: null, liquidity: null, vol24: null, stored: true },
      vd: { v: null, why: null, cause: undefined, stored: true, stale: true }, tf };
    const none = Array.isArray(tf.dates) && tf.dates.length === 0;
    return { meta: null, vd: null, tf, bare: none && (pageChain === "robinhood" || await tokenIndexCurrent(env, deadlineAt)) };
  }
  // ردیفِ تازه‌ترین checkedAt؛ برابری → اولی. هر عنصرِ tf.rows شکلِ {date, row} دارد.
  let row = null;
  for (const e of tf.rows) {
    const r = e && e.row ? e.row : null;
    if (!r) continue;
    if (!row || (typeof r.checkedAt === "string" && (typeof row.checkedAt !== "string" || r.checkedAt > row.checkedAt))) row = r;
  }
  if (!row) return { meta: null, vd: null, tf };
  const fin = (x) => typeof x === "number" && Number.isFinite(x);
  /* ۸ دسامبر — حکم و مبلغِ ردیفِ ذخیره‌شده فقط تا CRAWLER_FRESH_MS معتبرند. سنجشِ زنده: SWLLW برای خزنده
     «sell route quoted · $11.7K» نشان داد در حالی که کاربر همان لحظه «pool is empty» می‌دید — یک «فروش‌پذیر»ِ کهنه
     بدترین خروجیِ این سیستم است. ردیفِ کهنه‌تر: فقط نام/نماد؛ حکم null و بی‌مبلغ، با نشانِ stale تا صفحه «No recent result» بگوید،
     نه «Not confirmed» (هیچ چکی اجرا نشده که نتیجه‌اش تأیید نشده باشد — ۲۹ دسامبر). */
  const ageMs = Date.now() - Date.parse(row.checkedAt);
  const fresh = Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= CRAWLER_FRESH_MS;
  const meta = {
    symbol: row.symbol || null, name: row.name || null,
    liquidityUsd: fresh && fin(row.reserveUsd) ? row.reserveUsd : null,
    liquidity: fresh && fin(row.reserveUsd) ? ogBig(row.reserveUsd) : null,
    vol24: fresh && fin(row.vol24hUsd) ? ogBig(row.vol24hUsd) : null,
    stored: true,
  };
  if (!meta.symbol && !meta.name) return { meta: null, vd: null, tf };
  // ردیفِ ذخیره‌شده حکم را در کلیدِ v نگه می‌دارد (reportRow)؛ verdict فقط پشتیبان است
  const rv = row.v !== undefined ? row.v : row.verdict;
  const vd = {
    v: fresh && (rv === "sell" || rv === "nosell") ? rv : null,
    why: typeof row.why === "string" ? row.why : null,
    cause: typeof row.cause === "string" ? row.cause : undefined,
    stored: true, stale: !fresh,
  };
  return { meta, vd, tf };
}
import { exitCardPng } from "./og-exit.js";
import { EVM_ADDR, SOL_MINT, chainOf, gtNetworkOf } from "./chains.js";
import { tgRoute, TG_EXIT_WAIT_MS } from "./tg.js";
import {
  REPORT_DATE_RE, PAIRS_KEY_BASE, reportKey, utcDateOf, emptyReportDoc, runReportPass, publishGuardRow,
  reportText, REPORT_TEXT_FIRST_DATE, followForRow, recheckForRow, causeForRow, readPassLog,
  REPORT_METER_STAGES, REPORT_PASS_BASE_CAP, REPORT_PAIRS_CAP, PASS_LOG_KEY, REPORT_MIN_RESERVE_USD,
} from "./report.js";
import { RH_REPORT_CRON, RH_PASS_LOG_KEY, runRhReportPass, rhReportKey, emptyRhDoc, publishRhRow, reportTextRh } from "./report_rh.js";
import { renderReportPage, renderReportNotFound, dayCounts, addDays, isRealDate, REPORT_HISTORY_DAYS, REPORT_RH_FIRST_DATE } from "./report_page.js";
import { renderApiPage } from "./api_page.js";
import { orbsNewRoute } from "./orbs.js";
import {
  fetchVerdictSol, VD_SOL_RPCS, VD_SOL_JUP_BASE, VD_SOL_PAYER,
  VD_SOL_RPC_METHODS, VD_SOL_RPC_PROBE_PARAMS, probeRpcMethod,
} from "./verdict_sol.js";
import { indexV4Keys, v4KvKey, V4_REASONS, V4_LOG_RPCS, V4_LOG_RPC_CANDIDATES, V4_LOGS_ONLY_RPCS, V4_BLOCK_RPCS, V4_KEY_TTL_S, V4_MISS_TTL_S,
  V4_POOL_MANAGER, V4_INITIALIZE_TOPIC, v4CompleteStillHolds } from "./v4index.js";

/* پراکسی باز نیست. فقط شکل مسیرهایی که خودِ سایت می‌زند اجازه دارد:
     networks/base/tokens/<addr>
     networks/base/tokens/<addr>/pools
     networks/base/tokens/multi/<addr,addr,...>
     networks/base/pools/<pool>/ohlcv/<tf>
   چون هر بخش فقط حروف و رقم و , _ - می‌پذیرد، نه `..` رد می‌شود نه `%2e`
   نه یک URL کامل به میزبان دیگر. کسی نمی‌تواند از دامنه‌ی ما برای زدن به
   جای دیگری استفاده کند. */
/* ۱۷ دسامبر — سقفِ هر تکه ۱۲۰۰ بود؛ تابلوی Flow روی سولانا ۳۰ مینت (۴۳–۴۴ نویسه) را در یک tokens/multi می‌فرستد ≈ ۱۳۵۰ نویسه،
   پس پراکسی ۴۰۰ «this path is not proxied» می‌داد و «New tokens» روی سولانا همیشه «Market activity is unavailable» نشان می‌داد.
   ۳۰ (سقفِ multiِ گِکوترمینال) × ۴۴ + ۲۹ ویرگول = ۱۳۴۹؛ ۱۴۰۰ با حاشیه. */
const PATH_OK = /^networks\/[a-z0-9_-]{1,32}(?:\/[A-Za-z0-9,_-]{1,1400}){1,4}$/;

/* پارامترها هم allowlist‌اند و رشته‌ی پرس‌وجو از نو ساخته می‌شود — یعنی
   هرچه در ورودی بود دور ریخته می‌شود، نه اینکه «تمیز» شود. */
const QUERY_OK = {
  page: /^[0-9]{1,3}$/,
  aggregate: /^[0-9]{1,4}$/,
  limit: /^[0-9]{1,4}$/,
  currency: /^[a-z]{1,8}$/,
  before_timestamp: /^[0-9]{1,12}$/,
  /* ۲۳ نوامبر — نمودارِ سواپِ Robinhood سمتِ WETH را با آدرس می‌فرستد (token=0x…، ۴۲ نویسه)؛ شکلِ قبلی
     فقط base/quote را می‌پذیرفت، پس هر بار که مرورگر «اول پراکسی» بود نمودار ۴۰۰ می‌گرفت و
     «Price history is unavailable» نشان می‌داد. فقط آدرسِ دقیقِ EVM اضافه شد، نه هر رشته‌ای. */
  token: /^(?:[A-Za-z0-9]{1,10}|0x[0-9a-fA-F]{40})$/,
  /* ۴ نوامبر — این دو را خودِ سایت می‌فرستد ولی در فهرست نبودند، پس هر وقت مرورگر «اول پراکسی» بود
     (IPِ ایران/وی‌پی‌ان، یا ۴۲۹ِ مستقیم) تابلوی Established روی Base خالی می‌ماند (tokens/multi?include=top_pools → ۴۰۰)
     و کارتِ Large trades «could not be loaded» می‌داد (trades?trade_volume_in_usd_greater_than=1000 → ۴۰۰).
     فقط همان مقدارهایی که سایت می‌فرستد. */
  include: /^top_pools$/,
  trade_volume_in_usd_greater_than: /^[0-9]{1,7}$/,
};

/* همان عمرهایی که gtTtl در index.html دارد — استخر برتر زود عوض نمی‌شود،
   شمع‌های قیمت زود. */
function ttlFor(path) {
  if (/\/pools$/.test(path)) return 600;
  if (/\/ohlcv\//.test(path)) return 45;
  return 60;
}

/* =====================================================================
   محدودکننده‌ی نرخ — درون‌ایزوله، بدون هیچ بایندینگ تازه
   =====================================================================
   /ev و /gt امروز بی‌سقف‌اند: هر کسی با curl می‌تواند انبار آمار را باد
   کند، سهمیه‌ی رایگان ۱۰۰هزارتاییِ روزانه‌ی Worker را بسوزاند، و کلید
   مشترکِ CoinGecko را هم با خودش.

   ⚠️ چرا یک Map درون‌حافظه و نه یک بایندینگِ نرخ یا KV: هر بایندینگ تازه
   یک قدمِ دستیِ پنل کلادفلر می‌خواهد، و نبودنش در پنل کل استقرار را
   می‌شکند — این دقیقاً همان اتفاقی است که یک‌بار با Analytics Engine
   افتاد. یک محدودکننده‌ی درون‌ایزوله صفر کارِ پنلی می‌خواهد و نمی‌تواند
   استقرار را بشکند.

   ضعف‌هایش را عمداً و آگاهانه می‌پذیریم:
   • مالِ *یک* ایزوله در *یک* colo است — یک IP که هم‌زمان از دو colo بزند
     دو سهمیه‌ی جدا می‌گیرد.
   • با بازیافتِ ایزوله (که کلادفلر هر چند دقیقه انجامش می‌دهد) صفر می‌شود.
   • جلوی سیلِ توزیع‌شده از صدها IP را نمی‌گیرد.
   کارش جلوگیری از حالتِ *واقعی* است، نه حالتِ نظری: یک اسکریپت که از یک
   آدرس می‌کوبد — نه یک بات‌نت هماهنگ. آن حالتِ دوم را چیزِ دیگری باید حل
   کند، اگر روزی واقعاً پیش آمد. */
const rlHits = new Map();

/* FNV-1a سیِ‌ودو-بیتی روی IP، *نه* خودِ IP. مرزِ حریم خصوصیِ کل این سایت
   این است که IP را نگه نمی‌داریم؛ یک IP خام که در یک Map زنده — هرچند
   درون‌حافظه — نشسته باشد، باز هم یک IP نگه‌داشته‌شده است. کارش رمزنگاری
   نیست، فقط یک عدد که برای یک IP همیشه یکسان دربیاید. */
function fnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* `bucket` («ev» یا «gt») در همان ورودیِ هش تا شدن جای می‌گیرد، نه در کلید
   به‌شکلِ رشته — وگرنه کلیدِ Map یک رشته می‌شد که IP را در خودش دارد، و
   همان چیزی می‌شد که این تابع قرار است جلویش را بگیرد. با فولدشدن در هش،
   کلید همیشه یک عدد است و دو مسیر مستقل شمرده می‌شوند.
   ⚠️ پارامترِ `now` *فقط* برای تست‌هاست — تا بشود ساعت را جلو برد بدون
   واقعاً صبرکردنِ ۶۰ ثانیه؛ روی خودِ Worker همیشه Date.now() است. پنجره‌ی
   ثابت (نه لغزان) کافی است، چون این‌جا دقتِ سرِ ثانیه لازم نیست، فقط سقف. */
function rateOk(request, bucket, limit, windowMs, now = Date.now()) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  const key = fnv1a(bucket + ":" + ip);
  let e = rlHits.get(key);
  if (!e || now >= e.reset) {
    e = { n: 0, reset: now + windowMs };
    rlHits.set(key, e);
  }
  e.n++;

  /* سقفِ حافظه: یک Map بی‌سقف خودش یک ازکارافتادگی می‌شود. اول پنجره‌های
     منقضی‌شده پاک می‌شوند. اگر باز هم زیاد بود، همه‌چیز دور ریخته می‌شود —
     خشن، ولی حافظه‌ی محدود از حسابداریِ دقیق مهم‌تر است این‌جا؛ چند کاربرِ
     بی‌گناه که سهمیه‌شان زودتر از موعد صفر می‌شود بهتر از یک Worker است که
     حافظه‌اش بی‌انتها رشد کند. */
  if (rlHits.size > 2000) {
    for (const [k, v] of rlHits) {
      if (now >= v.reset) rlHits.delete(k);
    }
    if (rlHits.size > 5000) rlHits.clear();
  }
  return e.n <= limit;
}

/* ۲۱ دسامبر (خواستِ حسام) — صفحه‌ی یک سایتِ دیگر نباید سهمیه‌ی کلیدهای ما را خرج کند. مرورگر روی POST و درخواستِ
   میان‌سایتی خودش Origin می‌گذارد و روی GETِ no-cors دست‌کم Sec-Fetch-Site: cross-site؛ صفحه نمی‌تواند هیچ‌کدام را جعل کند.
   درخواستِ بی‌هدر (curl، ربات، مرورگرِ قدیمیِ هم‌دامنه) رد نمی‌شود — آن را rateOk و سقفِ ساعتیِ پایین نگه می‌دارند. */
const SITE_ORIGIN = "https://zaexa.com";
function foreignSite(request) {
  const o = request.headers.get("origin");
  if (o) {
    if (o === SITE_ORIGIN) return false;
    try { return o !== new URL(request.url).origin; } catch (e) { return true; }
  }
  return request.headers.get("sec-fetch-site") === "cross-site";
}

/* سقفِ ساعتیِ مشترکِ همه‌ی IPها، برای کارهایی که یک سهمیه‌ی روزانه/ماهانه را خرج می‌کنند. مثلِ rateOk درون‌ایزوله است و
   بایندینگ نمی‌خواهد؛ پرشدنش هرگز «نه» نمی‌سازد — فقط آن کارِ اختیاری در این ساعت انجام نمی‌شود. */
const HOUR_MS = 3600000;
const V4_ONDEMAND_PER_HOUR = 30;   // ایندکسِ v4 به درخواستِ بازدیدکننده (هر کدام تا یک نوشتنِ KV از ۱۰۰۰ِ روز)
const CG_KEYED_PER_HOUR = 30;      // تماسِ کلیددارِ /cg/mcap (سهمیه: ۱۰هزار در ماه)؛ بیشتر از آن بی‌کلید می‌رود
const CMC_KEYED_PER_HOUR = 60;     // تماسِ کلیددارِ /cmc/kline (پشتیبانِ نمودار) و /cmc/swaps (Large tradesِ نمودار)؛ بیشتر از آن بی‌کلید
const hourSpend = new Map();
function hourBudgetOk(name, limit, now = Date.now()) {
  let e = hourSpend.get(name);
  if (!e || now >= e.reset) { e = { n: 0, reset: now + HOUR_MS }; hourSpend.set(name, e); }
  if (e.n >= limit) return false;
  e.n++;
  return true;
}

/* هر سه مسیر (ev، gt، og — این آخری پایین‌تر برای /t/<آدرس>) روی همین دو
   عدد. ⚠️ تنگ‌ترش نکن: بسیاری از کاربرانِ این سایت از پشتِ VPN می‌آیند و
   چند کاربرِ واقعی می‌توانند یک IP خروجیِ مشترک داشته باشند؛ ۱۲۰ در دقیقه
   از مصرفِ واقعی (صفحه تماس‌های /gt را سریالایز و کش می‌کند) خیلی بالاتر
   است ولی از هر سیلی خیلی پایین‌تر. هر بستهٔ (bucket) با IP یک شمارندهٔ
   جدا دارد، پس سیل روی یکی سهمیهٔ بقیه را نمی‌خورد. */
const RL_LIMIT = 120;
const RL_WINDOW_MS = 60000;

/* =====================================================================
   /ev — شمارش رویداد، روی همان Worker
   =====================================================================
   چرا اصلاً لازم است: سایت با بایندینگ ASSETS سرو می‌شود و وقتی یک آدرس با
   فایلی در _site جور دربیاید، این Worker *اجرا نمی‌شود*. پس بازکردن صفحه از
   سمت سرور دیده نمی‌شود و شمارش باید از خود صفحه بیاید. `/ev` هیچ فایلی در
   _site ندارد، پس تنها مسیری است که همیشه به کد می‌رسد.

   ⚠️ مرز حریم خصوصی — این فهرست عمدی است، بدون پرسیدن گسترشش نده:
   • ثبت می‌شود: نام رویداد، یک جزئیات کوتاه از فهرست بسته (یا برای سه
     رویدادِ err: به‌جای آن یک کدِ چهار-رقمیِ شانزده‌شانزدهی که *کدام* باگ
     را می‌گوید، نه چیزِ دیگری)، مبایل/دسکتاپ، و کد کشور که خودِ کلادفلر
     می‌دهد.
   • ثبت *نمی‌شود*: آدرس کیف پول، مبلغ، نام یا آدرس توکن، IP، رشته‌ی
     User-Agent، Referer، کوکی، پیام خطا، نام فایل، خط/ستون، پشته‌ی
     فراخوانی، و هیچ شناسه‌ی نشست یا بازدیدکننده. یعنی دو رویداد از یک نفر
     قابل به‌هم‌بستن نیستند — این عمدی است.
   دلیلش: با ترافیک کم، «سواپ در ۱۴:۳۲» به‌علاوه‌ی تراکنشی که در همان دقیقه
   روی زنجیره نشسته، ردیف آمار را به یک کیف پول وصل می‌کند — حتی بدون آدرس.
   ===================================================================== */

/* هر نام رویداد باید اینجا باشد وگرنه رد می‌شود. صفحه هم فهرست خودش را دارد
   و کاوشگر [events] در run.py تطبیقشان را می‌سنجد — وگرنه یک رویداد تازه در
   صفحه بی‌صدا دور ریخته می‌شد و ما فکر می‌کردیم «کسی این کار را نمی‌کند». */
/* شکلِ مسیر حالا هر دو خانواده‌ی آدرس را می‌پذیرد — از رویِ همان دو الگویی
   که chains.js دارد ساخته می‌شود (source.slice(1,-1) فقط لنگرهای ^/$ را
   برمی‌دارد تا بشود این دو را کنارِ هم، زیرِ یک «یا»، گذاشت) تا این مسیر و
   chainOf هرگز از هم جدا نیفتند. ⚠️ ولی «پذیرفتنِ شکل» به‌معنایِ «سرودادنِ
   صفحه» نیست — پایین‌تر، جایی که این regex استفاده می‌شود، توضیح داده شده
   چرا آدرسِ سولانا با همین شکل باز هم ۴۰۴ می‌گیرد. */
const TOKEN_PAGE = new RegExp(
  "^\\/t\\/(" + EVM_ADDR.source.slice(1, -1) + "|" + SOL_MINT.source.slice(1, -1) + ")\\/?$"
);

const EV_OK = new Set([
  "load",
  "view:swap", "view:folio", "view:flow", "view:token", "view:faq",
  /* ⚠️ این دو از صفحه‌ی معرفی می‌آیند، نه از اپ — تنها دو نامی که اپ هرگز
     نمی‌فرستد. تا امروز صفحه‌ی معرفی هیچ رویدادی نداشت، پس نرخِ تبدیل
     («از هر چند نفر که صفحه را دیدند، یکی وارد اپ شد») اصلاً سنجیده
     نمی‌شد — دقیقاً همان عددی که کلِ آن صفحه برایش ساخته شده. */
  "view:home", "cta:app",
  "check:open",
  "wallet:open", "wallet:on",
  "quote:ok", "quote:none",
  "approve:click", "approve:done",
  "swap:click", "swap:blocked", "swap:sim-fail", "swap:sent",
  "swap:done", "swap:revert", "swap:lost", "swap:fail",
  /* خطاهای گرفته‌نشده‌ی سمت مرورگر. سه نامِ جدا، نه یک نام با detail
     دلبخواه، چون *کدام دسته* (js/promise/res) با name شمرده می‌شود — این
     تصمیم عوض نشده.
     ⚠️ ولی حالا (با اجازه‌ی صریح صاحب سایت) هر سه‌تا اجازه دارند در detail
     *فقط* چهار نویسه‌ی پایانیِ همان کدی که روی صفحه به کاربر نشان داده
     می‌شود را حمل کنند — نگاه کن به EV_ERR_NAMES / EV_ERR_HEX پایین‌تر.
     پیام خطا، نام فایل، خط/ستون و پشته‌ی فراخوانی همچنان هیچ‌کدام نمی‌آیند؛
     فقط می‌شود شمرد «چند باگِ *متمایز*»، نه «کدام پیام». */
  "err:js", "err:promise", "err:res",
  /* شمرده می‌شود وقتی لینکِ چکِ یک توکن با موفقیت کپی می‌شود — هیچ توکن،
     آدرس یا URLای هرگز فرستاده نمی‌شود، فقط خودِ رخداد. */
  "share:copy",
  /* ۱۱ نوامبر — Exit value (/exit): «یک بررسی تمام شد» و «کارت دانلود یا لینک کپی شد». فقط نام — نه آدرسِ کیف، نه هیچ مقدار؛
     detail همیشه خالی است. صفحه‌ی اپ همین دو را در EV_NAMES دارد و کاوشگرِ [events] یکی‌بودنِ دو فهرست را می‌سنجد. */
  "exit:check", "exit:share",
]);
/* جزئیات هم بسته است. رشته‌ی آزاد یعنی هرکسی می‌تواند هرچه خواست در انبار ما
   بنویسد، و یک روز چیزی که نباید ثبت شود از همین راه ثبت می‌شود. */
const EV_DETAIL_OK = new Set(["", "inj", "wc"]);
/* ⚠️ تنها استثنا روی مرزِ بالا، و عمداً *باریک*: نه یک regex سراسری روی
   همه‌ی رویدادها — که بی‌صدا مرزِ detail را برای wallet:on و هر رویدادِ
   دیگری هم باز می‌کرد — بلکه فقط برای همین سه نامِ err:. شکل هم قفل است:
   دقیقاً چهار رقمِ شانزده‌شانزدهیِ *بزرگ* (همان‌طور که tag() در index.html
   می‌سازد؛ حروفِ کوچک یا هر طولِ دیگری رد می‌شود). ۱۶ بیت یعنی نمی‌شود از
   این راه داده‌ی کاربر را قاچاق کرد — فقط می‌گوید «کدام باگ»، نه «چه کسی»
   یا «با چه پیامی». */
const EV_ERR_NAMES = new Set(["err:js", "err:promise", "err:res"]);
const EV_ERR_HEX = /^[0-9A-F]{4}$/;
const EV_SURFACE_OK = new Set(["desktop", "mobile"]);
const EV_MAX_BODY = 256;

function evDone(status, extraHeaders) {
  return new Response(null, {
    status,
    headers: Object.assign({ "cache-control": "no-store" }, extraHeaders),
  });
}

async function collectEv(request, url, env) {
  /* ⚠️ همیشه اولین خط: پیش از هر بررسیِ دیگری، تا یک اسکریپتِ کوبنده حتی
     شکلِ درخواست را هم مجانی نسنجد. یک ۴۲۹ ساده کافی است — صفحه پاسخِ
     /ev را اصلاً نمی‌خواند. */
  if (!rateOk(request, "ev", RL_LIMIT, RL_WINDOW_MS))
    return evDone(429, { "retry-after": "60" });

  if (request.method !== "POST") return evDone(405);

  /* اگر مرورگر Origin فرستاد، باید خودِ ما باشیم. جلوی «صفحه‌ی کسی دیگر که
     در پس‌زمینه شمارنده‌ی ما را باد می‌کند» را می‌گیرد. curl را نمی‌گیرد و
     ادعا هم نمی‌کنیم که می‌گیرد — یک اندپوینت عمومی روی سایت ثابت راه
     رمزنگاشتی ندارد. */
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return evDone(403);

  const parsed = await readJsonBody(request, EV_MAX_BODY);
  if (parsed.error) return evDone(parsed.error === "body-too-large" ? 413 : 400);
  const msg = parsed.body;

  const name = typeof msg.e === "string" ? msg.e : "";
  const detail = typeof msg.d === "string" ? msg.d : "";
  const chain = msg.c == null ? "base" : msg.c;
  if (chain !== "base" && chain !== "solana") return evDone(400);
  const surface = typeof msg.v === "string" ? msg.v : "";
  if (!EV_OK.has(name)) return evDone(400);
  /* فهرست بسته‌ی همیشگی، به‌علاوه‌ی همان استثنای باریک: کدِ چهار-رقمی فقط
     وقتی name یکی از سه رویدادِ خطاست. ⚠️ این باید همیشه دو شرط را با هم
     بخواهد — تنها EV_ERR_HEX.test(detail) کافی نیست، وگرنه wallet:on هم
     می‌توانست چهار رقم شانزده‌شانزدهی به‌عنوان جزئیات بفرستد و مرز باز
     می‌شد. */
  if (!(EV_DETAIL_OK.has(detail) || (EV_ERR_NAMES.has(name) && EV_ERR_HEX.test(detail))))
    return evDone(400);
  if (!EV_SURFACE_OK.has(surface)) return evDone(400);

  /* کشور از خودِ کلادفلر می‌آید، نه از چیزی که صفحه گفته. «T1» یعنی Tor.
     هر شکل دیگری «??» می‌شود — با رشته تصمیم نمی‌گیریم. */
  const raw = (request.cf && request.cf.country) || "";
  const country = /^[A-Z][A-Z0-9]$/.test(raw) ? raw : "??";

  /* بایندینگ ممکن است هنوز در پنل اضافه نشده باشد. نبودنش خطا نیست — فقط
     یعنی چیزی ثبت نمی‌شود؛ سایت نباید به‌خاطرش بشکند. */
  const ds = env && env.ZX_EV;
  if (ds && typeof ds.writeDataPoint === "function") {
    ds.writeDataPoint({
      blobs: [name, detail, surface, country, chain],
      doubles: [1],
      // ایندکس کلید نمونه‌برداری است؛ نام رویداد یعنی نمونه‌برداری
      // پُرترافیک‌ها به کم‌ترافیک‌ها آسیب نمی‌زند.
      indexes: [name],
    });
  }
  return evDone(204);
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,HEAD,OPTIONS",
  "access-control-max-age": "86400",
  // صفحه باید بتواند نشان پراکسی را بخواند تا «۴۰۴ از GeckoTerminal» را از
  // «/gt اصلاً وجود ندارد» تشخیص بدهد.
  "access-control-expose-headers": "x-zaexa-proxy",
};

function fail(status, msg, extraHeaders) {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: {
      ...CORS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

async function proxyGt(request, url, ctx, env) {
  /* ⚠️ همیشه اولین خط، پیش از OPTIONS و پیش از هر کشِ لبه یا فراخوانی
     بالادست. برخلافِ /ev، این ۴۲۹ باید CORS داشته باشد وگرنه مرورگر آن را
     به یک خطای مبهم شبکه تبدیل می‌کند و مدارِ قطع‌کننده‌ی صفحه غلط
     می‌خواند — دقیقاً همان مشکلی که خودِ این پراکسی برای ۴۲۹ِ GeckoTerminal
     حل کرده بود؛ اینجا نباید همان اشتباه را روی ۴۲۹ِ خودمان تکرار کنیم. */
  if (!rateOk(request, "gt", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD")
    return fail(405, "only GET is proxied");

  const rest = url.pathname.slice("/gt/".length);
  if (!PATH_OK.test(rest)) return fail(400, "this path is not proxied");

  const qs = [];
  for (const [k, v] of url.searchParams) {
    const shape = Object.prototype.hasOwnProperty.call(QUERY_OK, k) ? QUERY_OK[k] : null;
    if (!shape || !shape.test(v)) return fail(400, "this query parameter is not proxied: " + k);
    qs.push(k + "=" + encodeURIComponent(v));
  }

  const key = (env && typeof env.CG_KEY === "string" && env.CG_KEY) || "";
  const restQ = rest + (qs.length ? "?" + qs.join("&") : "");
  // کلیدِ کش همیشه آدرسِ کلیددار است، هر کدام از دو منبع که جواب داد
  const target = (key ? UPSTREAM_KEYED : UPSTREAM_FREE) + "/" + restQ;
  const ttl = ttlFor(rest);

  /* کش لبه. عمداً از Cache API استفاده می‌شود و نه از cf.cacheTtl، چون
     فقط پاسخ موفق باید کش شود؛ کش‌شدن یک ۴۲۹ برای ده دقیقه یعنی همان
     «نمی‌دانم = نه» که قاعده‌ی اول این پروژه است.
     `caches` بیرون از محیط Workers وجود ندارد (مثلاً در تست Node)، پس
     نبودنش خطا نیست — فقط یعنی بدون کش کار کن. */
  const store = cacheStore();
  const cacheKey = new Request(target, { method: "GET" });
  if (store) {
    const hit = await store.match(cacheKey);
    if (hit) return hit;
  }

  let up, src;
  try {
    /* هیچ‌کدام از هدرهای کاربر (کوکی، Referer، …) به بالادست نمی‌رود؛ هدرها
       در gtUpstream از نو ساخته می‌شوند. کلید فقط در هدر است — نه در URL
       (وگرنه در کش و در لاگ‌ها می‌نشست) و نه در هیچ پاسخی که برمی‌گردانیم. */
    ({ res: up, src } = await gtUpstream(restQ, env, { route: "gt", asn: request.cf?.asn }));
  } catch (e) {
    return fail(502, "the price service is unreachable");
  }

  const body = await up.arrayBuffer();
  const headers = {
    ...CORS,
    "content-type": up.headers.get("content-type") || "application/json; charset=utf-8",
    "cache-control": up.ok ? "public, max-age=" + ttl : "no-store",
    /* برای بازرسی از بیرون: هم معلوم است پاسخ از پراکسی آمده، هم اینکه
       کلید واقعاً به Worker رسیده یا نه. خودِ کلید هرگز چاپ نمی‌شود. */
    "x-zaexa-proxy": up.ok ? (src === "cg" ? "miss-keyed" : src === "relay" ? "miss-relay" : "miss-free")
                           : "upstream-" + up.status,
  };
  const res = new Response(body, { status: up.status, headers });

  if (up.ok && store) {
    const stash = new Response(body, {
      status: up.status,
      headers: { ...headers, "x-zaexa-proxy": "hit" },
    });
    const put = store.put(cacheKey, stash);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  }
  return res;
}

/* =====================================================================
   داده‌ی کارت پیش‌نمایش — سمت سرور
   =====================================================================
   ⚠️ فقط از کش *می‌خواند* و هرگز در آن نمی‌نویسد. کلید کش عمداً همان کلیدی
   است که proxyGt می‌سازد، پس اگر مرورگری همین توکن را تازه گرفته باشد این
   رندر مجانی است. ولی اگر ما هم می‌نوشتیم، پاسخِ بی‌هدرِ CORS ما زیر همان
   کلید می‌نشست و فراخوانی بعدیِ /gt از داخل مرورگر با خطای CORS می‌افتاد —
   یعنی یک کارت پیش‌نمایش، قیمت را روی خودِ سایت خراب می‌کرد.

   ⚠️ شبکه‌ی دوم (سولانا) دیگر رسیده — این ثابت دیگر تصمیم‌گیرنده نیست، فقط
   یک بازمانده‌ی سازگاریِ عقب‌رو است (برای هر کدی که هنوز از رویِ نام این
   export چیزی می‌خواند). تصمیمِ واقعی از رویِ خودِ آدرس گرفته می‌شود:
   `gtNetworkOf(chainOf(addr))` — ogFetchMeta و ogFetchVerdict هر دو همین
   را صدا می‌زنند، نه این ثابت را. `CHAIN.gtNetwork` در web/index.html هم
   «base» است چون آن صفحه هنوز فقط Base را رندر می‌کند (پایین‌تر، کنارِ
   TOKEN_PAGE، توضیح داده شده چرا). */
const OG_NETWORK = "base";
const OG_TIMEOUT_MS = 1200;
const OG_HEDGE_MS = 600, OG_HEDGE_WAIT_MS = 300;   // ogFetchMetaDetail: GT تا این‌جا ساکت بود → DexScreener هم‌زمان؛ بعد از مهلتِ GT همین‌قدر دیگر صبر

/* ۲۷ نوامبر — زنجیره‌ی *صفحه*: آدرسِ EVM به‌تنهایی Base است (chainOf)؛ فقط پرچمِ دقیقِ
   ?chain=robinhood آن را Robinhood می‌کند — همان قاعده‌ی کلاینت (BOOT_RH). هر مقدارِ دیگر
   (حروفِ بزرگ، ناشناخته) نادیده گرفته می‌شود و رفتار عیناً قبلی است؛ سولانا هرگز پرچم نمی‌گیرد.
   chains.js دست‌نخورده می‌ماند: شبکه‌ی GT این برچسب همین‌جا (ogGtNetwork) می‌آید. */
function pageChainOf(addr, search) {
  const c = chainOf(addr);
  if (c !== "base") return c;
  try {
    const q = search instanceof URLSearchParams ? search : new URLSearchParams(search || "");
    return q.get("chain") === "robinhood" ? "robinhood" : "base";
  } catch (e) {
    return "base";
  }
}
const ogGtNetwork = (ck) => (ck === "robinhood" ? "robinhood" : gtNetworkOf(ck) || OG_NETWORK);

/* سقفِ کلِ خط‌لوله‌ی کارت — متادیتا + verdict، هر دو. یک آدم پشتِ این
   درخواست منتظر است؛ handlerهای HTMLRewriter پایین‌تر همین Promiseها را
   await می‌کنند، پس هر میلی‌ثانیه‌ی اینجا یک میلی‌ثانیه‌ی صفحه‌ی سفید است.
   OG_TIMEOUT_MS (سقفِ خودِ متادیتا) دست‌نخورده می‌ماند؛ این یکی سقفِ
   مجموع است، نه جایگزینِ آن. */
export const OG_BUDGET_MS = 2000;

/* میزبانِ خصوصیِ کشِ verdict — هیچ‌جا واقعاً درخواست نمی‌رود، فقط کلیدِ
   Cache API است. عمداً از هر دو بالادستِ /gt جدا: UPSTREAM_FREE/KEYED هر
   دو زیرِ همین کلیدها در proxyGt نشسته‌اند، و اگر verdict هم همان کلیدها
   را به کار می‌گرفت، ⚠️ پاسخِ ما (بدونِ هدرِ CORS) زیرِ کلیدِ یک URLِ
   بالادستِ /gt می‌نشست و فراخوانیِ بعدیِ همان آدرس از داخلِ مرورگر با خطای
   CORS می‌شکست — دقیقاً همان مشکلی که ogFetchMeta با فقط-خواندن دورش
   می‌زند. یک میزبانِ ساختگیِ خودمان با هیچ URLِ واقعیِ /gt برخورد نمی‌کند،
   پس اینجا هم خواندن امن است هم نوشتن. */
export const VD_CACHE_HOST = "zaexa-verdict.internal";

/* نسخه‌ی جزئیات‌دارِ ogFetchMeta — { meta, why }. ogFetchMeta پایین‌تر فقط
   .meta همین تابع را برمی‌گرداند؛ همان تماس‌ها، همان تایم‌اوت، همان خواندنِ
   کش. why فقط برای سنجش است (worker/report.js/reportRow آن را ذخیره
   می‌کند)؛ خودِ meta و رفتارِ کشِ لبه بایت‌به‌بایت دست‌نخورده می‌ماند.
   ⚠️ چرا fetch و json() دو try جدا دارند: تشخیصِ «fetch پرتاب کرد» (که
   signal.aborted می‌گوید تایم‌اوت بود یا نه) از «بدنه‌ی غیرقابلِ‌پارس/شکلِ
   بد» فقط با دو مرحله‌ی جدا ممکن است — یک try مشترک هر دو را زیرِ یک
   catch گم می‌کرد. */
/* ۲۹ دسامبر — GeckoTerminal جواب داده ولی قیمتی برای توکن ندارد و همه‌ی پولِ استخرهایش (همه‌ی ضدجفت‌ها) ناچیز است: PATOSHI با price
   خالی و ۰٫۰۰۳ دلار ذخیره «نامعلوم» می‌ماند، چون DexScreener فقط وقتی پرسیده می‌شود که GT جواب نداده باشد. همان پرچمِ dsDry:
   فقط اجازه‌ی پرسیدن از خودِ زنجیره (fetchDrainedPool)، نه حکم. */
const gtDry = (ck, m) => ck === "base" && !!m && m.priceUsd == null && m.liquidityUsd != null && m.liquidityUsd < DS_DRY_MAX_USD;
async function ogFetchMetaDetail(addr, env, chainKey, asn) {
  // شبکه از رویِ خودِ آدرس، نه از رویِ OG_NETWORK — از امروز این تابع هم
  // برای Base هم برای سولانا صدا زده می‌شود (/t/<mint سولانا> دیگر ۴۰۴
  // نمی‌گیرد)، و همین یک خط بدونِ هیچ تغییری هر دو را درست می‌فهمد.
  // ۲۷ نوامبر: chainKey (اختیاری) = زنجیره‌ی صفحه (pageChainOf)؛ «robinhood» شبکه‌ی GT همان را می‌خواهد.
  // بدونِ آن (همه‌ی فراخوانیِ قبلی) رفتار بایت‌به‌بایت همان است.
  const ck = chainKey || chainOf(addr);
  const network = ogGtNetwork(ck);
  const key = (env && typeof env.CG_KEY === "string" && env.CG_KEY) || "";
  const rest = "networks/" + network + "/tokens/" + addr;
  const target = (key ? UPSTREAM_KEYED : UPSTREAM_FREE) + "/" + rest;

  const store = cacheStore();
  if (store) {
    try {
      const hit = await store.match(new Request(target, { method: "GET" }));
      if (hit) {
        const meta = pickTokenMeta(await hit.json()), r = { meta, why: meta ? null : "meta:shape" };
        if (gtDry(ck, meta)) r.dry = true;
        return r;
      }
    } catch (e) { /* کش خراب = بی‌کش، نه بی‌کارت */ }
  }

  /* سقف زمانی سخت. اگر بالادست کند بود، کارت عمومی می‌شود ولی صفحه‌ی کاربر
     منتظر نمی‌ماند — «نمی‌دانم» نباید به «صفحه بالا نیامد» ترجمه شود. */
  const ac = new AbortController();
  const dl = makeDeadline(ac, OG_TIMEOUT_MS);
  /* ۳۱ دسامبر — وقتی GT نه جواب می‌داد نه خطا (meta:timeout)، دیگر وقتی برای DexScreener نبود و چکِ فروش اصلاً اجرا نمی‌شد. حالا اگر
     تا ۶۰۰ms خبری نشد، هم‌زمان از DexScreener هم می‌پرسیم؛ جوابِ GT همیشه مقدم است. در گذرِ ساعتی هرگز: بودجه‌ی درخواست تنگ است. */
  let early = null;
  const hedge = currentPace() ? null : setTimeout(() => { early = dsFetchMeta(addr, ck, env); }, OG_HEDGE_MS);
  let out;
  try {
    let up;
    try {
      ({ res: up } = await gtUpstream(rest, env, { signal: ac.signal, dl, route: "t-meta", asn }));
    } catch (e) {
      out = { meta: null, why: ac.signal.aborted ? "meta:timeout" : "meta:0" };
    }
    if (!out) {
      if (!up.ok) out = { meta: null, why: "meta:" + up.status };
      else {
        try {
          const meta = pickTokenMeta(await up.json());
          out = { meta, why: meta ? null : "meta:shape" };
          if (gtDry(ck, meta)) out.dry = true;
        } catch (e) {
          out = { meta: null, why: "meta:shape" };
        }
      }
    }
  } finally {
    dl.clear();
    clearTimeout(hedge);
  }
  /* پشتیبانِ DexScreener — فقط برای کارتِ تک‌توکن (/t/، /og/t، /vd)، هرگز در
     گذرِ گزارش، metaMany، پراکسی یا سایت‌مپ. اعدادِ نقدینگی/حجمِ آن با
     عددِ صفحه (GeckoTerminal) نمی‌خواند (اندازه‌گیری: ۹۹۶k در برابر ۷۲۲k)،
     پس فقط هویت (نام و نماد) می‌دهد و بقیه null است؛ حکمِ سولانا
     هیچ‌کدام را لازم ندارد. بعد از تایم‌اوتِ GT فقط همان پرسشِ ازپیش‌رفته، حداکثر OG_HEDGE_WAIT_MS دیگر.
     ۲۹ دسامبر — چکِ فروشِ Base با همین متا هم اجرا می‌شود: dsAmountMeta. */
  if (!out.meta && (early || out.why !== "meta:timeout")) {
    let bell;
    const ds = await (out.why !== "meta:timeout" ? early || dsFetchMeta(addr, ck, env)   // robinhood: dsFetchMeta فقط base/solana را می‌شناسد → null
      : Promise.race([early, new Promise((ok) => { bell = setTimeout(ok, OG_HEDGE_WAIT_MS, { meta: null, dry: false }); })]));
    clearTimeout(bell);
    if (ds.meta) return { meta: ds.meta, why: null, dry: ds.dry };
    out.dry = ds.dry; // متا نیست ولی DexScreener جواب داده که استخری نمی‌شناسد (HEX)
  }
  return out;
}

/* ۲۹ دسامبر — وقتی GeckoTerminal جواب نداده (۴۲۹)، مبلغِ ~۱۰۰ دلاریِ آزمایشِ فروش از دو جای دیگر می‌آید: قیمت از همان جوابِ
   DexScreener (amtUsd، شرط‌هایش در og.js) و decimals از خودِ توکن با یک eth_call. برمی‌گرداند: همان متا با priceUsd و decimals،
   فقط برای fetchVerdict؛ خودِ meta که صفحه و کارت نشان می‌دهند دست نمی‌خورد. null = مبلغی نداریم و همه‌چیز مثلِ قبل "no-amount"
   می‌ماند (قطعی، ریوِرت، "0x"، عددِ بی‌معنا، زمانِ ناکافی). هرگز پرتاب نمی‌کند.
   در گذرِ ساعتی هرگز: آن‌جا cmcMetaFix هست و بودجه‌ی درخواست تنگ است. */
const SEL_DECIMALS = "0x313ce567";
const DS_DECIMALS_TIMEOUT_MS = 400, DS_DECIMALS_CAP_MS = 700; // سقفِ کل جداست: rpcCallBase مهلتش را فقط تا رسیدنِ هدر نگه می‌دارد
async function dsAmountMeta(addr, meta, env, deadlineAt) {
  if (!meta || meta.src !== "ds" || meta.amtUsd == null || currentPace()) return null;
  const left = Math.min(DS_DECIMALS_CAP_MS, deadlineAt == null ? DS_DECIMALS_CAP_MS : deadlineAt - Date.now() - 400); // ۴۰۰: کمترین چیزی که خودِ چک لازم دارد
  if (left <= 0) return null;
  let timer;
  const cap = new Promise((r) => { timer = setTimeout(() => r(null), left); });
  try {
    const r = await Promise.race([cap,
      rpcCallBase("eth_call", [{ to: addr, data: SEL_DECIMALS }, "latest"], DS_DECIMALS_TIMEOUT_MS, undefined, baseRpcsFor(env).slice(0, 2))]);
    if (!r || !r.ok || typeof r.result !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(r.result)) return null;
    const decimals = Number(BigInt(r.result));
    if (sellAmountFrom(meta.amtUsd, decimals) == null) return null; // همان سقفِ ۳۶ رقمِ fetchVerdict
    return { ...meta, priceUsd: meta.amtUsd, decimals };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
/* کنترلِ قیمتِ DexScreener با خودِ زنجیره: اگر فروشِ «صد دلار» کمتر از این برگرداند، یا قیمت غلط بوده (مبلغ در اصل خیلی کوچک بوده)
   یا نمی‌شود فهمید؛ در هر دو حال «برای صد دلار مسیرِ فروش هست» را نسنجیده‌ایم. */
export const DS_AMT_MIN_RET_PCT = 20;

// → { meta, dry }؛ dry فقط روی Base و فقط وقتی خودِ DexScreener جواب داده (dsDry). هر شکست → { meta: null, dry: false }
async function dsFetchMeta(addr, chain, env) {
  let out = { meta: null, dry: false };
  if (chain !== "base" && chain !== "solana") return out;
  const read = (pairs) => ({ meta: pickDsMeta(pairs, addr, chain), dry: chain === "base" && dsDry(pairs) });
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), OG_TIMEOUT_MS);
  try {
    const path = "token-pairs/v1/" + chain + "/" + addr;
    /* اول رله (IPِ اختصاصی)؛ شکست → همان تماسِ مستقیمِ قبلی */
    const rl = relayCfg(env);
    if (rl) {
      try {
        const r = await fetch(rl.base + "/ds/" + path,
          { headers: { accept: "application/json", "x-zaexa-relay": rl.key }, signal: ac.signal });
        if (r.ok) {
          out = read(await r.json());
          if (out.meta) return out;
        }
      } catch (e) { if (ac.signal.aborted) return out; }
    }
    const up = await fetch("https://api.dexscreener.com/" + path,
      { headers: { accept: "application/json" }, signal: ac.signal });
    if (!up.ok) return out;
    return read(await up.json());
  } catch (e) {
    return out;
  } finally {
    clearTimeout(timer);
  }
}

async function ogFetchMeta(addr, env, chainKey, asn) {
  return (await ogFetchMetaDetail(addr, env, chainKey, asn)).meta;
}

/* نسخه‌ی دسته‌ایِ ogFetchMetaDetail — فقط Base، فقط برایِ گذرِ گزارش (worker/
   report.js → runReportPass با metaMany تزریق می‌کند). یک GET برای چند
   آدرس با هم، دقیقاً همان الگوی بالادستِ کلیددار/رایگان + هدر +
   AbortController(OG_TIMEOUT_MS) که ogFetchMetaDetail بالا دارد — بدونِ
   Cache API (این یک تماسِ دسته‌ایِ یک‌باره است، نه یک کارتِ تک‌آدرسه که
   ترافیکِ تکراری داشته باشد و از کشِ لبه سود ببرد).
   خروجی: Map آدرس(کوچک) → { meta, why }؛ هر meta دقیقاً از همان
   pickTokenMeta‌ای می‌آید که ogFetchMetaDetail استفاده می‌کند، با شکلِ
   تک‌آیتمیِ { data: item } — یعنی هیچ قاعده‌ی دومِ موازی برای «متا چیست»
   ساخته نمی‌شود.
   ⚠️ آدرسی که در پاسخِ موفق نباشد → why:"meta:404" (همان چیزی که
   تک‌آدرسه در آن ۴۰۴ می‌گفت). شکستِ کلِ تماس (fetch پرتاب کرد، status
   ناموفق، JSON خراب، شکلِ بدنه بد) → null، هرگز پرتاب — کالر (runReportPass)
   با غیابِ این نتیجه دقیقاً مثلِ نبودِ metaMany رفتار می‌کند: fallback به
   metaOf تک‌آدرسه‌ی امروز، برای هر توکن. */
async function ogFetchMetaMany(addrs, env) {
  try {
    if (!Array.isArray(addrs) || addrs.length === 0) return null;
    const rest = "networks/base/tokens/multi/" + addrs.join(",");

    const ac = new AbortController();
    const dl = makeDeadline(ac, OG_TIMEOUT_MS);
    try {
      let up;
      try {
        ({ res: up } = await gtUpstream(rest, env, { signal: ac.signal, dl }));
      } catch (e) {
        return null;
      }
      if (!up.ok) return null;
      let body;
      try {
        body = await up.json();
      } catch (e) {
        return null;
      }
      if (!body || !Array.isArray(body.data)) return null;

      const byAddr = new Map();
      for (const item of body.data) {
        const a = item && item.attributes && typeof item.attributes.address === "string"
          ? item.attributes.address.toLowerCase() : null;
        if (!a) continue;
        const meta = pickTokenMeta({ data: item });
        byAddr.set(a, { meta, why: meta ? null : "meta:shape" });
      }

      const out = new Map();
      for (const addr of addrs) {
        const a = typeof addr === "string" ? addr.toLowerCase() : null;
        if (!a) continue;
        out.set(a, byAddr.has(a) ? byAddr.get(a) : { meta: null, why: "meta:404" });
      }
      return out;
    } finally {
      dl.clear();
    }
  } catch (e) {
    return null;
  }
}

/* هستهٔ مشترکِ کش‌کردنِ verdict — هم برای Base هم برای سولانا. قبلاً این
   منطق فقط داخلِ ogFetchVerdict بود؛ با آمدنِ سولانا دو نسخه از همان قاعده‌ی
   «هرگز نامعلوم را کش نکن» می‌شد، و این دقیقاً همان کلاس‌خطایی است که یک بار
   با کپی‌شدنِ منطقِ verdict این مخزن را گزیده. کلیدِ کش را کالر می‌سازد، نه
   این تابع، چون شکلِ آدرسِ دو زنجیره فرق دارد: چک‌سامِ EVM یعنی حروفِ
   کوچک/بزرگ همان آدرس‌اند، پس toLowerCase لازم است؛ mint سولانا حساس به
   حروف است — lowercase کردنش آدرسِ دیگری می‌سازد، نه همان یکی. */
/* out (اختیاری) یک شیءِ مشاهده‌گر است، دقیقاً مثلِ whyOut در fetchVerdict:
   computeFn می‌تواند out.v4Proof را پر کند و همان مقدار **کنارِ خودِ حکم کش
   می‌شود**، و روی هر ضربه‌ی کش دوباره در همان out می‌نشیند.
   🔴 چرا لازم شد: بدونِ این، یک "nosell"ِ کش‌شده در درخواستِ بعدی شاهدِ
   نسخه ۴ خود را نداشت و گاردِ پوشش دوباره به «نامعلوم» تنزلش می‌داد —
   اندازه‌گیریِ زنده‌ی ۱۹ شهریور: همان توکن در دو اجرای پشت‌سرهم دو جوابِ
   متفاوت داد. یک حکم نباید بینِ دو درخواستِ یک‌دقیقه‌ای عوض شود. */
async function cachedVerdict(cacheKeyPath, computeFn, ctx, out) {
  try {
    const store = cacheStore();
    const cacheKey = new Request("https://" + VD_CACHE_HOST + cacheKeyPath);

    if (store) {
      const hit = await store.match(cacheKey);
      if (hit) {
        const body = await hit.json();
        if (out && body && body.v4Proof === true) out.v4Proof = true;
        if (out && body && body.v4Keyed === true) out.v4Keyed = true;
        if (out && body && body.pool === "near-empty") out.pool = "near-empty"; // برچسبِ اندازه‌گیری‌شده کنارِ همان حکمِ کش‌شده می‌ماند
        if (out && body && typeof body.rhRet === "number") out.rhRet = body.rhRet; // فقط مسیرِ Robinhood: ret کنارِ همان sellِ کش‌شده می‌ماند
        if (out && body && (body.solBasis === "quote" || body.solBasis === "sim")) { // فقط سولانا: این sell کوت بود یا شبیه‌سازی (واژه‌نامه‌ی بسته)
          out.solBasis = body.solBasis;
          if (typeof body.solRet === "number") out.solRet = body.solRet;
        }
        return body && (body.verdict === "sell" || body.verdict === "nosell") ? body.verdict : null;
      }
    }

    const verdict = await computeFn();

    /* هرگز «نمی‌دانم» را کش نکن. یک تعلیقِ گذرای یک RPC را به پنج دقیقه‌ی
       خاموشِ کارتِ تنزل‌یافته تبدیل می‌کند — دقیقاً همان «نمی‌دانم که مثل
       نه رفتار کند» که این پروژه هرگز نمی‌پذیرد. */
    if ((verdict === "sell" || verdict === "nosell") && store) {
      const stashBody = { verdict };
      if (out && out.v4Proof === true) stashBody.v4Proof = true;
      if (out && out.v4Keyed === true) stashBody.v4Keyed = true;
      if (out && out.pool === "near-empty") stashBody.pool = "near-empty";
      if (out && typeof out.rhRet === "number") stashBody.rhRet = out.rhRet;
      if (out && out.solBasis) {
        stashBody.solBasis = out.solBasis;
        if (typeof out.solRet === "number") stashBody.solRet = out.solRet;
      }
      const stash = new Response(JSON.stringify(stashBody), {
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=300",
        },
      });
      const put = store.put(cacheKey, stash);
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
      else await put;
    }
    return verdict;
  } catch (e) {
    return null; // این تابع هرگز نباید کارت را بشکند
  }
}

/* =====================================================================
   حفاظِ Base — یک "nosell" بدونِ استخرِ پوشش‌داده‌شده اثبات نیست
   =====================================================================
   اندازه‌گیریِ زنده: یک توکنِ واقعاً قابلِ‌فروش روی Base «nosell» گرفت چون
   استخرهای واقعی‌اش روی صرافی‌هایی بودند که VD_VENUES اصلاً پروب نمی‌کند
   (شش‌تا روی uniswap-v4، یکی روی uniswap-v2) — هر پروب رد شد (چهارتا حتی
   با صفرِ SOLIDLY، لایه‌ی بالا همین را جدا کرد)، ولی هیچ‌کدام چیزی درباره‌ی
   *فروش* نگفتند؛ فقط گفتند «من استخر ندارم». یک ریوِرت از صرافی‌ای که
   اصلاً استخر ندارد اثباتِ هیچ‌چیزی نیست.

   پس یک nosell دیگر به‌تنهایی کافی نیست: باید شاهدِ مثبت هم باشد که
   دست‌کم یک صرافیِ *پوشش‌داده‌شده* واقعاً برای این توکن استخر دارد.

   این هفت id دقیقاً همان‌هایی‌اند که امروز از خودِ فهرستِ زنده‌ی
   networks/base/dexes خوانده شدند — اندازه‌گیری‌شده، نه حدسی. هر idِ دیگرِ
   همان شبکه (از‌جمله uniswap-v4-base، uniswap-v2-base، baseswap-v3،
   sushiswap-v3-base، alien-base-v3، aerodrome-slipstream-2) عمداً غایب
   است: قراردادهای دیگری‌اند که ما پروب نمی‌کنیم، پس نبایدِ نگاشت‌شدنشان
   باید به‌سمتِ «نامعلوم» شکست بخورد، نه به‌سمتِ یک اتهام.

   ⚠️ Slipstream دو کارخانه دارد و GeckoTerminal برای هرکدام یک دکسِ جدا
   می‌سازد: aerodrome-slipstream یعنی کارخانه‌ی قدیمی (0x5e7B…809A) که
   کوترش ردیفِ aerodrome-cl-v1 است، و aerodrome-slipstream-3 یعنی
   کارخانه‌ی جدید (0xf8f2…061Ef) که کوترش ردیفِ aerodrome-cl است. پیش‌ازاین
   aerodrome-slipstream به‌اشتباه به aerodrome-cl نگاشته شده بود — کوترِ
   aerodrome-cl رویِ استخرهای کارخانه‌ی قدیمی ریورت می‌کند، پس آن توکن‌ها
   بی‌صدا «پوشش‌داده‌شده» به‌حساب می‌آمدند بدونِ آنکه واقعاً پرسیده شوند.
   aerodrome-slipstream-2 هنوز کوترِ تأییدشده ندارد و عمداً نگاشت نشده —
   نامعلوم می‌ماند، نه متهم.
   ۲۰ نوامبر ۲۰۲۶: کارخانه‌ی سومِ Slipstream (0x9CB2…7a76، Dromos Labs) که
   GeckoTerminal با aero-slipstream-base برچسب می‌زند به ردیفِ
   aerodrome-cl-3 (متاکوترِ آدرسِ‌استخر) نگاشت شد؛ آن ردیف رویِ زنجیره
   تأیید شده است. */
export const GT_DEX_TO_VENUE = Object.freeze({
  "uniswap-v3-base": "uniswap-v3",
  "pancakeswap-v3-base": "pancake-v3",
  "aerodrome-slipstream": "aerodrome-cl-v1",
  "aerodrome-slipstream-3": "aerodrome-cl",
  "aero-slipstream-base": "aerodrome-cl-3",
  "aerodrome-base": "aerodrome",
  "baseswap": "baseswap",
  "sushiswap-v2-base": "sushiswap",
  "alien-base": "alienbase",
  // از ۸ سپتامبر پوشش داده می‌شود؛ پیش از آن عمداً بیرون بود چون روترش در
  // VD_VENUES نبود. جدول و فهرستِ صرافی‌ها باید همیشه با هم جابه‌جا شوند.
  "uniswap-v2-base": "uniswap-v2",
});

/* از رویِ خودِ VD_VENUES ساخته می‌شود — یک فهرستِ دستیِ دومِ idِ صرافی‌ها
   دقیقاً همان کلاسِ drift است که این فایل جاهای دیگر هم رویش هشدار داده. */
const VD_VENUE_ID_SET = new Set(VD_VENUES.map((v) => v.id));

// Successful token-pool responses are memoized only within the current pass.
// AsyncLocalStorage isolates this map from parallel passes and public requests.
const poolsMemo = () => reportContext.getStore()?.poolsMemo;

/* آیا برای این توکن، دست‌کم یک استخر روی یکی از صرافی‌های *پوشش‌داده‌شده*
   واقعاً وجود دارد؟ true/false/null — هرگز پرتاب نمی‌کند.
   همان الگوی upstream/کلید که ogFetchMeta دارد (UPSTREAM_KEYED با هدرِ
   x-cg-demo-api-key وقتی env.CG_KEY هست، وگرنه UPSTREAM_FREE)، و همان
   سبکِ سقفِ زمانیِ سخت. */
/* تماسِ خامِ پایه — یک fetch به networks/base/tokens/<addr>/pools، هرگز
   پرتاب نمی‌کند: { ok:true, data } یا { ok:false, why }. baseVenueCoveredDetail
   و fetchV4Pools هر دو رویِ همین یک تابع سوارند (پایین‌تر)، به‌جای دو کپیِ
   جدا از همین fetch — passPoolsMemo بالا فقط همین‌جا خوانده/نوشته می‌شود. */
/* network اختیاری است — پیش‌فرض "base"، دقیقاً رفتارِ امروز. سولانا
   (solNosellVeto) با network="solana" همین تابع را صدا می‌زند تا کدِ
   fetchِ خامِ GT دوباره نوشته نشود؛ passPoolsMemo با پیشوندِ شبکه کلید
   می‌خورد تا آدرسِ سولانا (که هرگز چک‌سامِ EVM نیست) هرگز با یک آدرسِ Base
   قاطی نشود — با اینکه امروز چنین برخوردی عملاً ناممکن است. */
async function fetchBaseTokenPoolsRaw(addr, env, network) {
  const net = typeof network === "string" && network ? network : "base";
  const memoKey = net + ":" + (typeof addr === "string" ? (net==="solana"?addr:addr.toLowerCase()) : "");
  const passPoolsMemo = poolsMemo();
  if (passPoolsMemo instanceof Map && passPoolsMemo.has(memoKey)) {
    return passPoolsMemo.get(memoKey); // ضربه‌ی حافظه‌ی همین گذر — بدونِ fetch
  }

  let result;
  try {
    const rest = "networks/" + net + "/tokens/" + addr + "/pools";

    const ac = new AbortController();
    const dl = makeDeadline(ac, OG_TIMEOUT_MS);
    let up;
    try {
      try {
        ({ res: up } = await gtUpstream(rest, env, { signal: ac.signal, dl }));
      } catch (e) {
        result = { ok: false, why: ac.signal.aborted ? "cover:timeout" : "cover:0" };
      }
    } finally {
      dl.clear();
    }
    if (!result) {
      if (!up || !up.ok) {
        result = { ok: false, why: "cover:" + (up ? up.status : 0) }; // غیر-۲۰۰ → نامعلوم، نه false
      } else {
        const body = await up.json();
        result = (!body || !Array.isArray(body.data))
          ? { ok: false, why: "cover:shape" } // شکلِ غیرقابلِ‌اعتماد → نامعلوم
          : { ok: true, data: body.data };
      }
    }
  } catch (e) {
    result = { ok: false, why: "cover:shape" }; // پرتاب (پارس) → نامعلوم، هرگز false
  }

  if (result.ok === true && passPoolsMemo instanceof Map) passPoolsMemo.set(memoKey, result);
  return result;
}

/* نسخه‌ی جزئیات‌دارِ baseVenueCovered — { covered, why }. baseVenueCovered
   پایین‌تر فقط .covered همین تابع را برمی‌گرداند؛ خودِ تصمیمِ true/false/null
   بایت‌به‌بایت دست‌نخورده می‌ماند، why فقط برای سنجش (ogFetchVerdictDetail)
   اضافه شده. همان دلیلِ ogFetchMetaDetail بالا برای try جداگانه‌ی fetch. */
/* جمعِ فروشنده‌های یکتای ساعتِ گذشته روی همه‌ی استخرهای یک توکن (بدنه‌ی
   tokens/<addr>/pools گِکوترمینال: attributes.transactions.h1.sellers). اگر حتی
   یک استخر این عدد را به شکلِ درست نداشت → null («نمی‌دانیم»، نه صفر). */
export function sellersH1Of(pools) {
  if (!Array.isArray(pools)) return null;
  let sum = 0;
  for (const pool of pools) {
    const t = pool && pool.attributes && pool.attributes.transactions;
    const n = t && t.h1 && t.h1.sellers;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    sum += n;
  }
  return sum;
}

/* همان sellersH1Of، برای ۲۴ ساعت — کنترلِ منفیِ دومِ solNosellVeto پایین‌تر.
   شکلِ ناشناخته یا عددِ نامعتبر در هر استخر → null («نمی‌دانیم»)، نه صفر —
   دقیقاً همان انضباطِ sellersH1Of. */
export function sellers24Of(pools) {
  if (!Array.isArray(pools)) return null;
  let sum = 0;
  for (const pool of pools) {
    const t = pool && pool.attributes && pool.attributes.transactions;
    const n = t && t.h24 && t.h24.sellers;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    sum += n;
  }
  return sum;
}

/* ۲۴ سپتامبر — SN80 (0x6f63…4378): «nosell» ولی استخرِ اصلی‌اش SN80/TAO روی
   aerodrome-slipstream است، ۹۲ هزار دلار و ۲۵ فروشنده در ۲۴ ساعت. ما فقط به اتر و
   USDC کوت می‌گیریم؛ استخرهای SN80 با آن دو خالی بودند، پس حکمِ منفی «از راه‌هایی
   که پرسیدیم» درست بود ولی «نمی‌شود فروخت» غلط. (ادعای بازرس که وتوی فروشنده فقط
   روی v4 است سنجیده و رد شد: sellersH1Of روی همه‌ی استخرهاست؛ جمعِ ساعتِ آخر ۲ بود.)
   این شمارنده فروشنده‌های ۲۴ ساعتِ استخرهایی را جمع می‌کند که ضدجفتشان را اصلاً
   نمی‌پرسیم. استخری که شکلش را نشناسیم شمرده نمی‌شود (وتو نمی‌سازد). */
export function sellersElsewhere24Of(pools, tokenAddr, probed) {
  if (!Array.isArray(pools) || typeof tokenAddr !== "string") return null;
  const t = tokenAddr.toLowerCase();
  const probedSet = new Set((probed || []).map((a) => String(a).toLowerCase()));
  const side = (rel) => {
    const id = rel && rel.data && rel.data.id;
    if (typeof id !== "string") return null;
    const i = id.indexOf("_");
    const a = i === -1 ? null : id.slice(i + 1).toLowerCase();
    return a && /^0x[0-9a-f]{40}$/.test(a) ? a : null;
  };
  let sum = 0;
  for (const pool of pools) {
    const rel = pool && pool.relationships;
    const b = side(rel && rel.base_token), q = side(rel && rel.quote_token);
    if (!b || !q) continue;
    const counter = b === t ? q : q === t ? b : null;
    if (!counter || probedSet.has(counter)) continue;
    const n = pool.attributes && pool.attributes.transactions && pool.attributes.transactions.h24 &&
      pool.attributes.transactions.h24.sellers;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) continue;
    sum += n;
  }
  return sum;
}

/* ۲۴ سپتامبر — همان بدنه‌ای که sellersElsewhere24Of می‌بیند، این‌بار برای
   پیداکردنِ *کدام* ضدجفت اصلی است — تا fetchCounterSell (worker/verdict.js)
   بداند دقیقاً از کجا بپرسد. بزرگ‌ترینِ reserve_in_usd (رشته در بدنه‌ی
   واقعی، پس همیشه با Number خوانده می‌شود) در میانِ استخرهایی که:
     ۱. دکسشان از رویِ GT_DEX_TO_VENUE به یک venueِ پروب‌شونده نگاشته شود
        (وگرنه fetchCounterSell اصلاً نمی‌داند کدام کوتر را بزند)،
     ۲. رزروشان دست‌کم ده‌هزار دلار باشد (یک استخرِ خاک‌خورده دلیلِ کافی
        برای دو eth_call اضافه نیست)،
     ۳. ضدجفتشان نه خودِ توکن باشد نه WETH نه USDC — آن دو تا را همین حالا
        می‌پرسیم؛ اگر آنجا نقدینگی داشت، حکم اصلاً به sells:elsewhere
        نمی‌رسید.
   شکلِ ناشناخته یا بدنه‌ی غیرِآرایه → null، هرگز پرتاب. */
export function baseCounterTopOf(pools, tokenAddr) {
  if (!Array.isArray(pools) || typeof tokenAddr !== "string") return null;
  const t = tokenAddr.toLowerCase();
  const weth = WETH_ADDR.toLowerCase();
  const usdc = USDC_ADDR.toLowerCase();
  const side = (rel) => {
    const id = rel && rel.data && rel.data.id;
    if (typeof id !== "string") return null;
    const i = id.indexOf("_");
    const a = i === -1 ? null : id.slice(i + 1).toLowerCase();
    return a && /^0x[0-9a-f]{40}$/.test(a) ? a : null;
  };
  let best = null; // { counter, venue, reserve }
  for (const pool of pools) {
    try {
      const dexId = pool && pool.relationships && pool.relationships.dex &&
        pool.relationships.dex.data && pool.relationships.dex.data.id;
      if (typeof dexId !== "string") continue;
      const venue = GT_DEX_TO_VENUE[dexId];
      if (!venue || !VD_VENUE_ID_SET.has(venue)) continue;
      const rel = pool.relationships;
      const b = side(rel && rel.base_token), q = side(rel && rel.quote_token);
      if (!b || !q) continue;
      const counter = b === t ? q : q === t ? b : null;
      if (!counter || counter === t || counter === weth || counter === usdc) continue;
      const reserve = Number(pool.attributes && pool.attributes.reserve_in_usd);
      if (!Number.isFinite(reserve) || reserve < 10000) continue;
      if (!best || reserve > best.reserve) best = { counter, venue, reserve };
    } catch (e) { continue; } // یک استخرِ بدشکل فقط خودش رد می‌شود، نه کلِ حلقه
  }
  return best ? { counter: best.counter, venue: best.venue } : null;
}

async function baseVenueCoveredDetail(addr, env) {
  const r = await fetchBaseTokenPoolsRaw(addr, env);
  if (!r.ok) return { covered: null, why: r.why };
  try {
    // v4Listed: آیا در همینِ بدنه‌ی سالم، دست‌کم یک استخر دقیقاً روی
    // uniswap-v4-base دیده شد؟
    let v4Listed = false;
    /* فروشنده‌های یکتای ساعتِ گذشته، جمع روی همه‌ی استخرهای همین توکن — از
       همین بدنه، بدونِ هیچ درخواستِ اضافه. کنترلِ منفیِ nosell پایین‌تر از آن
       استفاده می‌کند. null یعنی شکل را نشناختیم (نه صفر). */
    const sellersH1 = sellersH1Of(r.data);
    const sellersElsewhere24 = sellersElsewhere24Of(r.data, addr, V4_ALL_COUNTERS);
    // همان بدنه، همان محاسبه — fetchCounterSell فقط وقتی صدا زده می‌شود که
    // این مقدار چیزی جز null باشد (finalizeBaseNosell/ogFetchVerdictDetail).
    const counterTop = baseCounterTopOf(r.data, addr);
    // ۲۷ سپتامبر — pools: همان بدنه‌ی خام، برای poolDirectedProof
    // (worker/verdict.js/ogFetchVerdictDetail) — بدونِ این، آن اثبات یک
    // فراخوانیِ *دومِ* همین pools را لازم داشت؛ حالا فقط همین‌جا نشسته است.
    /* ۲۲ نوامبر (ممیزیِ فیبل، بند ۷): v4Listed روی *همه‌ی* ردیف‌ها، نه فقط تا اولین صرافیِ
       پوشش‌دار — finalizeBaseNosell حالا «sell-reverts»ِ توکنِ دارای استخرِ v4 را نامعلوم می‌کند. */
    const dexOf = (pool) => pool && pool.relationships && pool.relationships.dex &&
      pool.relationships.dex.data && pool.relationships.dex.data.id;
    v4Listed = r.data.some((pool) => dexOf(pool) === "uniswap-v4-base");
    for (const pool of r.data) {
      const dexId = dexOf(pool);
      if (typeof dexId !== "string") continue;
      const venue = GT_DEX_TO_VENUE[dexId];
      if (venue && VD_VENUE_ID_SET.has(venue)) return { covered: true, why: null, v4Listed, sellersH1, sellersElsewhere24, counterTop, pools: r.data };
    }
    return { covered: false, why: "cover:false", v4Listed, sellersH1, sellersElsewhere24, counterTop, pools: r.data }; // بدنه سالم بود، ولی هیچ استخری روی یک صرافیِ پوشش‌داده‌شده نبود
  } catch (e) {
    return { covered: null, why: "cover:shape" }; // پرتاب → نامعلوم، هرگز false
  }
}

async function baseVenueCovered(addr, env) {
  return (await baseVenueCoveredDetail(addr, env)).covered;
}

/* env.BASE_RPC — یک RPC اختصاصیِ Base، دقیقاً هم‌شکل با env.SOL_RPC/env.CG_KEY
   بالا: خوانده می‌شود defensively (typeof … === "string")، در پنل کلادفلر
   به‌صورتِ یک Secret می‌نشیند، و هرگز به مرورگر نمی‌رسد. اگر ست شده باشد،
   *اولین* اندپوینتی است که fetchVerdict امتحان می‌کند؛ فهرستِ عمومیِ VD_RPCS
   (worker/verdict.js) دقیقاً پشتِ آن، بدونِ هیچ تغییری، به‌عنوانِ fallback
   می‌ماند. غایب‌بودنش رفتار را بایت‌به‌بایت همان چیزی نگه می‌دارد که امروز
   است (خودِ VD_RPCS، بدونِ افزوده).

   ⚠️ برخلافِ CG_KEY، یک RPC اختصاصی معمولاً کلید را در خودِ URL حمل می‌کند —
   یا در مسیر یا در کوئری، دقیقاً همان‌طور که env.SOL_RPC می‌کند. پس این URL
   کاملش هرگز نباید در هیچ پاسخ، هیچ لاگ، یا خروجیِ probe (?probe=1 پایین‌تر)
   ظاهر شود. برخلافِ سولانا که یک اندپوینتِ تشخیصیِ هم‌شکل با /vd/rpc دارد
   (که حداقل hostname را گزارش می‌کند)، Base چنین چیزی ندارد — لاگِ پروبِ
   fetchVerdict (opts.collect) اصلاً هیچ اشاره‌ای به کدام RPC ندارد، فقط
   venue/key/stage/out. پس قاعده اینجا حتی سخت‌گیرانه‌تر از سولانا است: نه
   فقط مسیر/کوئری، هیچ‌چیزِ URL هرگز به بیرون نمی‌رود. */
export function baseRpcsFor(env) {
  const baseRpc = (env && typeof env.BASE_RPC === "string" && env.BASE_RPC) || "";
  return baseRpc ? [baseRpc, ...VD_RPCS] : VD_RPCS;
}

/* =====================================================================
   ایندکسِ کلیدِ واقعیِ v4 — سیم‌کشیِ worker/v4index.js داخلِ Worker
   =====================================================================
   خودِ worker/v4index.js خالص است و هیچ fetchی ندارد؛ همین‌جا سه چیز به
   آن تزریق می‌شود: pools (از همان بالادستِ GeckoTerminal که
   baseVenueCovered هم می‌زند)، rpcCall (یک تماسِ تکی؛ failover-اش هم
   همین‌جاست، نه در v4index.js)، و کلیدِ ذخیره‌سازی (v4KvKey). */

/* سقفِ هر تلاشِ RPC — هم‌رده‌ی VD_RPC_PROBE_TIMEOUT_MS پایین‌ترِ همین فایل
   (که برای پروبِ سولانا به‌کار می‌رود)؛ eth_getLogs هم یک تماسِ تکی است،
   پس همان مرتبه از تایم‌اوت منطقی است. */
const V4_LOG_TIMEOUT_MS = 1500;
const V4_429_RETRY_MS = 800; // تأخیرِ تلاشِ دوباره‌ی eth_getLogs بعد از ۴۲۹ (کلِ تماس همچنان زیرِ V4_LOG_TIMEOUT_MS)

/* فهرستِ بلاک‌خوانی: BASE_RPC (اگر تنظیم شده) اول، بعد V4_BLOCK_RPCS؛ بدونِ تکرار.
   🔴 URLِ BASE_RPC هرگز بیرون نمی‌رود (rpcCallBase فقط hostname ثبت می‌کند). */
function v4BlockRpcsFor(env) {
  const baseRpc = (env && typeof env.BASE_RPC === "string" && env.BASE_RPC) || "";
  return baseRpc ? [baseRpc, ...V4_BLOCK_RPCS.filter((u) => u !== baseRpc)] : V4_BLOCK_RPCS;
}

/* یک JSON-RPC POSTِ تکی، با failover بینِ V4_LOG_RPCS — همان شکلِ
   {ok, result} که indexV4Keys از تابعِ تزریق‌شده‌ی rpcCall می‌خواهد.
   failover *اینجا* اتفاق می‌افتد، نه در v4index.js — همان‌طور که بالای
   خودِ آن فایل هم نوشته شده: indexV4Keys فقط یک rpcCall(method, params)
   می‌خواهد و نمی‌داند پشتش چند اندپوینت است.
   🔴 هرگز URLِ هیچ اندپوینتی را لاگ یا برنگردان — همان قاعده‌ی بالای
   baseRpcsFor، بدونِ هیچ استثنایی برای این تابع. */
async function rpcCallBase(method, params, timeoutMs, collect, rpcs, retry429Ms) {
  /* collect یک مشاهده‌گرِ محض است (همان الگوی opts.collect در
     worker/verdict.js): وقتی آرایه نباشد، این تابع بایت‌به‌بایت همان چیزی
     است که بود. هرگز هیچ تصمیمی از رویش گرفته نمی‌شود.
     🔴 فقط hostname ثبت می‌شود، هرگز خودِ URL — همان قاعده‌ی بالای
     baseRpcsFor. و دلیلِ رد همیشه از کدِ عددی می‌آید (وضعیتِ HTTP و کدِ
     JSON-RPC)، هرگز از متنِ پیامِ خطا: متنِ خطای drpc در اندازه‌گیریِ
     ۱۴ سپتامبر از ۱۰۰۰۰ بلاک حرف می‌زد در حالی که روی ۵۰۰ بلاک هم رد
     می‌کرد — متنِ خطا شاهد نیست. */
  const log_ = Array.isArray(collect) ? collect : null;
  function note(rpcUrl, stage, status, code) {
    if (!log_) return;
    let h = "unparseable-url";
    try { h = new URL(rpcUrl).hostname; } catch (e) { /* عمداً خاموش */ }
    log_.push({ h, m: method, stage, status, code });
  }

  /* rpcs: فهرستِ اندپوینت (پیش‌فرض V4_LOG_RPCS — همان رفتارِ قبلی).
     retry429Ms > 0: روی ۴۲۹ یک بار بعد از این تأخیر دوباره همان اندپوینت؛ کلِ
     تماس هرگز از timeoutMs بیشتر نمی‌شود (تلاشِ دوم فقط با زمانِ باقی‌مانده). */
  const list = Array.isArray(rpcs) && rpcs.length > 0 ? rpcs : V4_LOG_RPCS;
  const t0 = Date.now();
  for (const rpcUrl of list) {
    let retried = false;
    let res;
    for (;;) {
      let tmo = timeoutMs;
      if (retried) tmo = timeoutMs - (Date.now() - t0);
      if (retried && tmo < 100) { note(rpcUrl, "throw", 0, null); res = null; break; }
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), tmo);
      try {
        res = await fetch(rpcUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: ac.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        note(rpcUrl, "throw", 0, null);
        res = null;
        break;
      }
      clearTimeout(timer);
      if (res && res.status === 429 && retry429Ms > 0 && !retried) {
        note(rpcUrl, "status", 429, null);
        if (timeoutMs - (Date.now() - t0) - retry429Ms < 100) { res = null; break; } // جا برای تلاشِ دوم نیست
        await new Promise((r) => setTimeout(r, retry429Ms));
        retried = true;
        continue;
      }
      break;
    }
    if (res === null) continue; // پرتابِ شبکه‌ای/تایم‌اوت (یا ۴۲۹ بدون جا برای تلاشِ دوم) → بعدی
    if (!res || res.status !== 200) {
      note(rpcUrl, "status", res ? res.status : 0, null);
      continue; // غیرِ ۲۰۰ → این اندپوینت نامعلوم
    }
    let body;
    try { body = await res.json(); } catch (e) {
      note(rpcUrl, "body", res.status, null);
      continue; // بدنه‌ی ناخوانا → نامعلوم
    }
    if (!body || typeof body !== "object" || body.error) {
      const code = body && body.error && typeof body.error === "object" &&
        typeof body.error.code === "number" ? body.error.code : null;
      note(rpcUrl, "rpc-error", res.status, code);
      continue; // خطای JSON-RPC → نامعلوم
    }
    note(rpcUrl, "ok", res.status, null);
    return { ok: true, result: body.result };
  }
  return { ok: false, result: null }; // هیچ اندپوینتی جوابِ خوش‌شکل نداد
}

/* همان بالادستِ baseVenueCovered (networks/base/tokens/<addr>/pools) —
   امروز دیگر یک فراخوانیِ جدا نیست: هر دو رویِ همان fetchBaseTokenPoolsRaw
   بالاتر سوارند، تا در طولِ یک گذر (passPoolsMemo) همان آدرس دوبار
   پرسیده نشود. fetchV4Pools فقط شکلش با baseVenueCoveredDetail فرق دارد —
   این‌جا ردیف‌های خامِ data برمی‌گردد (v4PoolsFromGt در v4index.js خودش
   شکلشان را می‌سنجد)، آن‌جا فقط true/false/null. */
async function fetchV4Pools(addr, env) {
  const r = await fetchBaseTokenPoolsRaw(addr, env);
  return r.ok ? r.data : null; // غیرِ۲۰۰/پرتاب/شکلِ بد → نامعلوم، نه فهرستِ خالی
}

/* ضدجفت‌های مجاز، مسطح و بدونِ تکرار، از رویِ VD_V4_STAGE_COUNTERS خودِ
   worker/verdict.js — تنها جایی که آن قاعده نوشته می‌شود؛ اینجا فقط مصرف
   می‌شود. v4PoolsFromGt خودش با حروفِ کوچک مقایسه می‌کند، لوئرکِردنِ اینجا
   فقط برای dedupe است. */
const V4_ALL_COUNTERS = Object.freeze(
  [...new Set(Object.values(VD_V4_STAGE_COUNTERS).flat().map((a) => String(a).toLowerCase()))]
);

/* چه مدت (ثانیه) نتیجه‌ی ایندکس ذخیره شود، یا اصلاً ذخیره نشود.
   🔴 «ok» با V4_KEY_TTL_S (۳۰ روز — یک PoolKey هرگز عوض نمی‌شود) می‌نشیند.
   no-v4-pool/no-created-at/no-log با V4_MISS_TTL_S (۶ ساعت) — این سه از
   دلِ خودِ pools یا لاگِ زنجیره‌ای که واقعاً خوانده شده می‌آیند، یک منفیِ
   صادقانه‌اند، هرچند کوتاه‌عمر.
   rpc-down/no-anchor هرگز نوشته نمی‌شوند — نامعلوم هرگز کش نمی‌شود؛
   دفعه‌ی بعد دوباره امتحان می‌شود.
   ⚠️ no-pool-id در اسپکِ این تغییر از قلمِ این فهرست افتاده بود (فقط
   no-v4-pool/no-created-at/no-log به‌عنوانِ میسِ ذخیره‌شدنی نام برده شده
   بودند) — ولی از همان جنسِ no-created-at است: هر دو از شکلِ دادهٔ خودِ
   GeckoTerminal می‌آیند (نه از یک RPCِ نامعلوم)، پس همان رفتار به آن هم
   داده شد؛ در گزارشِ نهایی به‌عنوانِ یک نکته گزارش می‌شود، نه یک تصمیمِ
   بی‌صدا.
   no-v4-counter هم از همین جنس است — از رویِ شکلِ خودِ pools (ضدجفتِ هیچ
   ردیفی با VD_V4_STAGE_COUNTERS جور درنیامد)، نه یک RPCِ نامعلوم. */
function v4StoreTtl(reason) {
  if (reason === "ok") return V4_KEY_TTL_S;
  if (reason === "no-v4-pool" || reason === "no-pool-id" ||
      reason === "no-created-at" || reason === "no-log" || reason === "no-v4-counter") return V4_MISS_TTL_S;
  return null; // rpc-down / no-anchor / no-kv → هرگز نوشته نمی‌شود
}

async function storeV4Result(addr, env, result) {
  try {
    const kv = env && env.ZX_KV;
    if (!kv) return false;
    const ttl = v4StoreTtl(result && result.reason);
    if (ttl === null) return false;
    const body = JSON.stringify({
      keys: Array.isArray(result && result.keys) ? result.keys : [],
      reason: result.reason,
      complete: result && result.complete === true,
    });
    await kv.put(v4KvKey("base", addr), body, { expirationTtl: ttl });
    return true;
  } catch (e) {
    return false; // نوشتنِ ناموفق نباید هیچ‌چیزِ دیگری را بشکند
  }
}

/* { found, keys, complete } — found فقط برای تشخیصِ «هیچ‌وقت ایندکس نشده» از
   «ایندکس شده ولی میسِ خالی» لازم است (هر دو حالت آرایه‌ی [] می‌دهند).
   complete از رویِ همان فیلدی می‌آید که storeV4Result نوشته؛ یک ورودیِ
   قدیمی‌تر که هنوز آن فیلد را ندارد → complete:false (نامعلوم هرگز true
   فرض نمی‌شود). هر مسیرِ شکست هم complete:false می‌دهد. */
async function readV4Entry(addr, env) {
  try {
    const kv = env && env.ZX_KV;
    if (!kv) return { found: false, keys: [], complete: false };
    const raw = await kv.get(v4KvKey("base", addr));
    if (typeof raw !== "string") return { found: false, keys: [], complete: false };
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return { found: false, keys: [], complete: false }; }
    if (!parsed || !Array.isArray(parsed.keys)) return { found: false, keys: [], complete: false };
    // legacy: ورودیِ پیش از ۲۴ سپتامبر که فیلدِ complete ندارد — کالرِ /vd و کارت آن را
    // در پس‌زمینه دوباره ایندکس می‌کند تا cause="empty-pool" (مثلِ WHEN) برگردد.
    return { found: true, keys: parsed.keys, complete: parsed.complete === true,
             legacy: !Object.prototype.hasOwnProperty.call(parsed, "complete") };
  } catch (e) {
    return { found: false, keys: [], complete: false };
  }
}

// readV4Keys(addr, env) → آرایه‌ی ذخیره‌شده یا []. بدونِ ZX_KV ⇒ []، هرگز پرتاب نمی‌کند.
async function readV4Keys(addr, env) {
  return (await readV4Entry(addr, env)).keys;
}

/* آدرسِ StateView در Base — روی زنجیره‌ی زنده تایید شده (۲۰ سپتامبر)؛
   چک‌سامِ حروف بزرگ/کوچکِ این آدرس معنادار است، دقیقاً همان‌طور که این‌جا
   نوشته شده فرستاده شود، نه lowercase/uppercase‌شده. */
export const V4_STATE_VIEW = "0xa3c0c9b65baD0b08107Aa264b0f3dB444b867A71";
// سلکتورِ getLiquidity(bytes32) روی همان StateView — از رویِ ABI واقعی‌اش،
// همان‌جا که آدرسِ بالا تایید شد.
export const V4_GET_LIQUIDITY_SEL = "0xfa6793d5";
/* سقفِ یک تماسِ شاهد، و کف‌ِ بودجه‌ای که زیرش اصلاً پرسیده نمی‌شود. */
export const V4_EMPTY_CALL_MS = 1200;
export const V4_EMPTY_MIN_MS = 400;

/* شاهدِ زنده‌ی «آیا استخرِ واقعیِ این توکن هنوز چیزی دارد؟» — true فقط وقتی
   *هر* کلیدِ واقعیِ v4ِ این توکن روی StateView.getLiquidity صفر پاسخ داد،
   false به‌محضِ اولین پاسخِ غیرصفر (نقدینگی هست)، و null هر جا که واقعاً
   نتوانستیم بپرسیم — بدونِ کلید، پاسخِ ناخواندنی، تایم‌اوت. هرگز پرتاب
   نمی‌کند: صفر از یک پاسخِ *خواندنی* شاهد است، پاسخِ ناخواندنی هرگز به یک
   ادعا تبدیل نمی‌شود.
   🔴 این تابع هرگز یک حکمِ منفی نمی‌سازد — فقط حکمِ منفی‌ای را که از جایی
   دیگر (پوششِ صرافی/اثباتِ لاگِ v4) آمده توضیح می‌دهد؛ کالر فقط زمانی
   صدایش می‌زند که raw از قبل "nosell" است.
   🔴 ۲۳ سپتامبر — SPIKE بیست استخرِ v4 داشت، فقط سه‌تا ایندکس شدند و آن سه
   دقیقاً همان استخرهایی نبودند که واقعاً معامله می‌شدند: هر کلیدِ *ایندکس‌شده*
   صفر بود، ولی این هرگز به‌معنیِ «همه‌ی استخرهای v4 این توکن خالی‌اند» نبود —
   یک empty-pool غلط که رویِ /vd زنده منتشر شد. entry.complete دقیقاً همین را
   می‌سنجد: آیا آن‌چه ایندکس شده *همه‌ی* آن چیزی بود که باید ایندکس می‌شد؟
   اگر نه، جواب null می‌ماند، نه false و نه true — ورودی‌های ذخیره‌شده‌ی
   قدیمی‌تر (بدونِ این فیلد) هم تا دوباره ایندکس‌شدن همین‌طور نامعلوم
   می‌مانند؛ نامعلوم هرگز «نه» نیست. */
/* ۲۲ نوامبر (ممیزیِ فیبل، بند ۵) — «complete»ِ ذخیره‌شده فقط وقتی معتبر است که فهرستِ امروزِ استخرها
   هم همان را بگوید (v4CompleteStillHolds). داخلِ گذر، فهرست از حافظه‌ی همان گذر می‌آید (پوشش قبلاً
   گرفته‌اش)؛ بیرون از گذر یک تماسِ GT، فقط برای کاندیدِ منفی. شکست → false (نامعلوم). */
export async function v4EntryComplete(entry, addr, env) {
  try {
    if (!entry || entry.complete !== true || !Array.isArray(entry.keys)) return false;
    const r = await fetchBaseTokenPoolsRaw(addr, env);
    if (!r || r.ok !== true) return false;
    return v4CompleteStillHolds(entry.keys, r.data, addr, V4_ALL_COUNTERS);
  } catch (e) { return false; }
}
/* ۲۲ دسامبر — پیگیریِ دسته‌ایِ گزارش: rows = [{address, chain, dex}] → Map(address → true خالی | false سرجایش)؛ نامعلوم کلید ندارد.
   Base v2/v3: دو aggregate3 — (۱) آدرسِ استخر در برابرِ WETH و USDC از خودِ کارخانه، (۲) موجودیِ WETH/USDC همان استخر.
     «خالی» فقط برای v2 و فقط وقتی همه‌ی استخرهای پیداشده خوانده شدند و هیچ‌کدام به کف نرسید؛ v3ِ کم‌موجودی می‌تواند نقدینگیِ یک‌طرفه باشد → نامعلوم.
   سولانا: یک tokens/multi؛ همان قاعده‌ی solPoolsEmpty (ذخیره‌ی مثبت → false؛ صفر یا نبودن → نامعلوم، هرگز «خالی»). */
const FOLLOW_V2_FACTORY = "0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6";
const FOLLOW_V3_FACTORY = "0x33128a8fC17869897dcE68Ed026d694621f6FDfD";
const FOLLOW_V3_FEES = [100, 500, 3000, 10000];
export const FOLLOW_MIN_WETH = 3000000000000000n;   // ۰٫۰۰۳ WETH، هم‌مرتبه با VD_NEAR_EMPTY_USD (۱۰$)
export const FOLLOW_MIN_USDC = 10000000n;           // ۱۰ USDC
export async function followPoolsMany(rows, env) {
  const out = new Map(), w = (x) => String(x).replace(/^0x/, "").toLowerCase().padStart(64, "0");
  const base = [], sol = [], v4 = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r.address !== "string") continue;
    if (r.chain === "solana") { if (SOL_MINT.test(r.address)) sol.push(r.address); }
    else if (/^0x[0-9a-fA-F]{40}$/.test(r.address) && (r.dex === "uniswap-v2-base" || r.dex === "uniswap-v3-base")) base.push(r);
    /* v4: کلیدهای ایندکس‌شده در KV‌اند (بی GT). نقدینگیِ مثبتِ یکی کافی است → سرجایش؛ صفر اینجا هیچ نمی‌گوید
       (کامل‌بودنِ فهرست را v4PoolsEmpty می‌سنجد). */
    else if (/^0x[0-9a-fA-F]{40}$/.test(r.address) && typeof r.dex === "string" && r.dex.startsWith("uniswap-v4")) {
      try { const e = await readV4Entry(r.address, env);
        for (const k of (Array.isArray(e.keys) ? e.keys : []).slice(0, 8)) if (k && /^0x[0-9a-fA-F]{64}$/.test(k.poolId)) v4.push([r.address, k.poolId]);
      } catch (e2) { /* نامعلوم */ }
    }
  }
  const agg = async (calls) => {
    const res = await rpcCallBase("eth_call", [{ to: MULTICALL3, data: encodeAggregate3(calls) }, "latest"], 4000, undefined, v4BlockRpcsFor(env));
    return res && res.ok ? decodeAggregate3(res.result, calls.length) : null;
  };
  if (base.length || v4.length) try {
    const quotes = [[WETH_ADDR, FOLLOW_MIN_WETH], [USDC_ADDR, FOLLOW_MIN_USDC]], asks = [];
    for (const r of base) for (const [q, min] of quotes) {
      if (r.dex === "uniswap-v2-base") asks.push({ r, q, min, to: FOLLOW_V2_FACTORY, data: "0xe6a43905" + w(r.address) + w(q) });
      else for (const fee of FOLLOW_V3_FEES) asks.push({ r, q, min, to: FOLLOW_V3_FACTORY, data: "0x1698ee82" + w(r.address) + w(q) + w(fee.toString(16)) });
    }
    const v4At = asks.length;
    for (const [, id] of v4) asks.push({ to: V4_STATE_VIEW, data: V4_GET_LIQUIDITY_SEL + id.slice(2) });
    const g = await agg(asks), bad = new Set(), pools = [];
    if (g) {
      g.forEach((x, i) => {
        const a = asks[i];
        if (i >= v4At) { if (x.ok && /^0x[0-9a-fA-F]{64}$/.test(x.data) && BigInt(x.data) > 0n) out.set(v4[i - v4At][0], false); return; }
        if (!x.ok || !/^0x0{24}[0-9a-fA-F]{40}$/.test(x.data)) { bad.add(a.r.address); return; }
        if (!/^0x0{64}$/.test(x.data)) pools.push({ ...a, pool: "0x" + x.data.slice(26) });
      });
      const b = pools.length ? await agg(pools.map((p) => ({ to: p.q, data: "0x70a08231" + w(p.pool) }))) : null;
      if (b) for (const r of base) {
        let seen = 0, there = false, unread = bad.has(r.address);
        pools.forEach((p, i) => {
          if (p.r !== r) return;
          if (!b[i].ok || !/^0x[0-9a-fA-F]{64}$/.test(b[i].data)) { unread = true; return; }
          seen++; if (BigInt(b[i].data) >= p.min) there = true;
        });
        if (there) out.set(r.address, false);
        else if (seen > 0 && !unread && r.dex === "uniswap-v2-base") out.set(r.address, true);
      }
    }
  } catch (e) { /* نامعلوم */ }
  if (sol.length) try {
    const ac = new AbortController(), dl = makeDeadline(ac, OG_TIMEOUT_MS);
    try {
      const { res } = await gtUpstream("networks/solana/tokens/multi/" + sol.slice(0, 30).join(","), env, { signal: ac.signal, dl });
      const j = res && res.ok ? await res.json() : null;
      for (const d of (j && Array.isArray(j.data) ? j.data : [])) {
        const a = d && d.attributes, v = a ? a.total_reserve_in_usd : null;
        if (a && sol.includes(a.address) && v != null && v !== "" && Number(v) > 0) out.set(a.address, false);
      }
    } finally { dl.clear(); }
  } catch (e) { /* نامعلوم */ }
  return out;
}
export async function v4PoolsEmpty(addr, env, deadlineAt) {
  /* ⚠️ بودجه‌ی زمانی: این تابع روی مسیرِ کارتِ OG هم اجرا می‌شود که کلِ
     بودجه‌اش OG_BUDGET_MS است. یک توضیح هرگز نباید خودِ جواب را دیر کند،
     پس اگر کمتر از V4_EMPTY_MIN_MS از بودجه مانده باشد اصلاً شروع نمی‌شود
     و تایم‌اوتِ هر تماس هم به باقی‌مانده‌ی بودجه بریده می‌شود. */
  const left = typeof deadlineAt === "number" ? deadlineAt - Date.now() : V4_EMPTY_CALL_MS;
  if (left < V4_EMPTY_MIN_MS) return null;
  const entry = await readV4Entry(addr, env);
  if (entry.complete !== true) return null; // ایندکسِ ناقص/قدیمی — نامعلوم، نه ادعا
  if (!(await v4EntryComplete(entry, addr, env))) return null; // استخرِ تازه از زمانِ ایندکس، یا فهرست خوانده نشد — نامعلوم
  const keys = entry.keys;
  if (!Array.isArray(keys) || keys.length === 0) return null;
  const use = keys.slice(0, 4);
  for (const key of use) {
    const poolId = key && typeof key.poolId === "string" ? key.poolId : null;
    if (!poolId) return null;
    const data = V4_GET_LIQUIDITY_SEL + poolId.slice(2);
    const budget = typeof deadlineAt === "number"
      ? Math.min(V4_EMPTY_CALL_MS, deadlineAt - Date.now()) : V4_EMPTY_CALL_MS;
    if (budget < V4_EMPTY_MIN_MS) return null;   // بودجه تمام شد → نامعلوم، نه ادعا
    const res = await rpcCallBase("eth_call", [{ to: V4_STATE_VIEW, data }, "latest"], budget);
    if (!res || !res.ok || typeof res.result !== "string" || !/^0x[0-9a-fA-F]*$/.test(res.result))
      return null; // پاسخِ ناخواندنی — «نتوانستیم بپرسیم» هرگز یک ادعا نیست
    let liquidity;
    try { liquidity = BigInt(res.result); } catch (e) { return null; }
    if (liquidity !== 0n) return false; // اولین کلیدِ پرنقدینگی کافی است
  }
  return true; // همه‌ی کلیدهای پرسیده‌شده، با پاسخی خواندنی، صفر بودند
}

/* یک گذرِ کاملِ ایندکس: pools را بگیر، indexV4Keys را با failover-rpcCall
   صدا بزن، نتیجه را ذخیره کن. هم از ctx.waitUntil (ogFetchVerdict) هم از
   GET /vd/v4/<address> صدا زده می‌شود — یک‌جا نوشته شده تا این دو مسیر
   هرگز از هم جدا نیفتند، دقیقاً همان استدلالِ همیشگیِ این فایل
   (cachedVerdict بالاتر برای verdict همین کار را می‌کند). */
async function runV4Index(addr, env, diag, opts) {
  /* diag، وقتی شیء باشد، دو آرایه‌ی مشاهده‌گر می‌گیرد: rpc (به‌ازای هر تلاشِ
     اندپوینت) و windows (به‌ازای هر تکه‌ی بلاک). فقط GET /vd/v4/…?debug=1
     آن را می‌دهد؛ مسیرِ عادی هیچ‌کدام را نمی‌سازد. */
  const rpcLog = diag && Array.isArray(diag.rpc) ? diag.rpc : null;
  const winLog = diag && Array.isArray(diag.windows) ? diag.windows : null;
  const pools = await fetchV4Pools(addr, env);
  let result;
  if (!Array.isArray(pools)) {
    /* 🔴 خودِ فهرستِ استخرها به‌دست نیامد — indexV4Keys اصلاً صدا زده
       نمی‌شود، چون ورودی‌اش وجود ندارد. قاعده‌ی ذخیره‌اش همان rpc-down است
       (هرگز نوشته نمی‌شود)، ولی دلیلش عمداً جداست: rpc-down یعنی آرپی‌سیِ
       زنجیره جواب نداد و no-pools یعنی بالادستِ قیمت. یکی‌کردنشان همان
       «کجا ایستاد» را کور می‌کند که این اندپوینت برای دیدنش ساخته شده. */
    result = { keys: [], reason: "no-pools", complete: false };
  } else {
    /* ۹ نوامبر: eth_getLogs فقط به tenderly (۴۲۹ → یک تلاشِ دوباره بعد از ~۸۰۰ms)،
       بقیه‌ی متدها (انکر، نرخ، eth_call) روی BASE_RPC اول، بعد tenderly، بعد publicnode. */
    const blockRpcs = v4BlockRpcsFor(env);
    const rpcCall = (method, params) => (method === "eth_getLogs"
      ? rpcCallBase(method, params, V4_LOG_TIMEOUT_MS, rpcLog, V4_LOGS_ONLY_RPCS, V4_429_RETRY_MS)
      : rpcCallBase(method, params, V4_LOG_TIMEOUT_MS, rpcLog, blockRpcs));
    result = await indexV4Keys({
      tokenAddr: addr, pools, rpcCall, ethCall: rpcCall, now: Date.now, collect: winLog, counters: V4_ALL_COUNTERS,
    });
  }
  // keepMiss:false (فقط /v4/keys): «این توکن v4 ندارد» نوشتنِ KV نمی‌ارزد — هر آدرسِ دلخواهی یک نوشتن می‌سوزاند
  const skipStore = !!opts && opts.keepMiss === false && result.reason !== "ok";
  const stored = skipStore ? false : await storeV4Result(addr, env, result);
  const out = {
    reason: result.reason, keys: Array.isArray(result.keys) ? result.keys : [], stored,
    complete: result.complete === true,
  };
  if (result.via === "posm") out.via = "posm";
  return out;
}

/* آیا هنوز جایی این توکن قیمت فروش می‌دهد؟ — سمت سرور، فقط برای همین یک
   جمله‌ی اولِ توضیح؛ Base و سولانا هر دو، از رویِ chainOf(addr).
   ⚠️ برخلافِ ogFetchMeta که فقط از کش می‌خواند، اینجا هم می‌خوانیم هم
   می‌نویسیم — روی VD_CACHE_HOST که هیچ ربطی به proxyGt ندارد (توضیح بالای
   همین فایل، کنارِ VD_CACHE_HOST). */
/* نسخه‌ی جزئیات‌دارِ ogFetchVerdict — { v, why }. ogFetchVerdict پایین‌تر
   فقط .v همین تابع را برمی‌گرداند؛ خودِ verdict/کش/گیتِ پوشش بایت‌به‌بایت
   دست‌نخورده می‌ماند. metaWhy اختیاری است: کالر (مثلاً scheduledReportPass)
   وقتی خودش متادیتا را جدا از ogFetchMetaDetail گرفته، دلیلِ نبودِ آن را
   همین‌جا پاس می‌دهد؛ نبودنش (undefined) یعنی "internal". */
/* ۲۴ سپتامبر — گذرِ اثباتِ counter، فقط روی «sells:elsewhere». finalizeBaseNosell
   سه‌جا صدا زده می‌شود (پایین‌تر همین تابع)؛ این یک‌بار پیاده‌سازی، به‌جای سه
   کپی، همانی است که خواسته شده. covered.counterTop از baseVenueCoveredDetail
   می‌آید (همان یک تماسِ pools که پیش‌ازاین هم زده شده، هزینه‌ی اضافه‌ای ندارد).
   meterHooks اختیاری است — فقط گذرِ ساعتی (scheduledReportPassInner) آن را
   می‌دهد تا این دو تماس زیرِ سطلِ «counter» بنشینند و وقتی بودجه از قبل
   خورده شده، اصلاً امتحان نشوند؛ نبودنش یعنی این تابع دقیقاً همان دو
   eth_call‌ِ بدونِ متر را می‌زند که هر مسیرِ دیگر (مثلِ /vd) هم می‌زند. */
export const COUNTER_PROOF_PASS_MAX_USED = 44; // ۵۰ منهای ۲ تماسِ اثبات منهای ۴ حاشیه

/* ۲۷ سپتامبر — گاردِ بودجه‌ی هر دو گذرِ اثباتِ دو-ساب‌ریکوئستی (counter-sell و
   حالا pool-directed proof): پیش از این هرکدام همین چک را جدا نوشته بودند —
   این تابع همان یک‌بار-نوشتنِ قاعده است. capHit فقط *بعد* از خوردن به سقف
   true می‌شود؛ used<=COUNTER_PROOF_PASS_MAX_USED یعنی دو زیر‌درخواستِ اضافه
   هنوز جا دارد. بدونِ meterHooks (مثلِ /vd) هرگز محدود نمی‌کند — هرگز پرتاب
   نمی‌کند. */
function passBudgetHasRoom(meterHooks, maxUsed) {
  if (!meterHooks) return true;
  if (typeof meterHooks.capHit === "function") {
    try { if (meterHooks.capHit()) return false; } catch (e) { return false; } // رصدگر هرگز نباید حکم را بشکند
  }
  if (typeof meterHooks.used === "function") {
    try { if (!(meterHooks.used() <= (typeof maxUsed === "number" ? maxUsed : COUNTER_PROOF_PASS_MAX_USED))) return false; } catch (e) { return false; }
  }
  return true;
}

export async function withCounterProof(result, addr, meta, deadlineAt, env, covered, meterHooks) {
  if (!result || result.why !== "sells:elsewhere") return result;
  if (!covered || !covered.counterTop) return result;
  if (deadlineAt != null && deadlineAt - Date.now() < 400) return result; // مهلت کافی برای دو eth_callِ دیگر نیست
  if (!passBudgetHasRoom(meterHooks)) return result;
  const hasStage = meterHooks && typeof meterHooks.stage === "function";
  if (hasStage) {
    try { meterHooks.stage("counter"); } catch (e) { /* رصدگر هرگز نباید حکم را بشکند */ }
  }
  let proof;
  try {
    proof = await fetchCounterSell(addr, covered.counterTop.counter, covered.counterTop.venue, meta,
      { deadlineAt, fetchImpl: fetch, rpcs: baseRpcsFor(env) });
  } catch (e) {
    proof = null; // fetchCounterSell خودش هم هرگز نباید پرتاب کند؛ این فقط احتیاط است
  } finally {
    // برگرداندنِ برچسبِ مرحله به "base-token" — کالرِ این تابع (فقط
    // scheduledReportPassInner) همیشه از دلِ حلقه‌ی base-token صدایش
    // می‌زند؛ بدونِ این، meter.tokenEnd() بعدِ همین توکن دیگر stage_ را
    // "base-token" نمی‌دید و هزینه‌ی این توکن از آمارِ baseTokens می‌افتاد.
    if (hasStage) {
      try { meterHooks.stage("base-token"); } catch (e) { /* فقط رصد */ }
    }
  }
  if (proof && proof.v === "sell") {
    return { v: "sell", why: null, ret: typeof proof.ret === "number" ? proof.ret : undefined, via: "counter" };
  }
  return result; // هر شکستی، دقیقاً همان {v:null, why:"sells:elsewhere"} امروز
}

/* ۲۶ اکتبر — one-way-pool: فقط وقتی حکم وگرنه v4:unproven می‌شد. ۶ نوامبر: دو
   ساب‌ریکوئست (batchِ قیمت، batchِ round trip)؛ سقفِ بودجه‌ی گذر عمداً همان
   قدیمیِ سه‌تایی ماند (یکی کمتر از COUNTER_PROOF_PASS_MAX_USED). هر شکستی → false. */
export const ONE_WAY_PASS_MAX_USED = COUNTER_PROOF_PASS_MAX_USED - 1;
/* ۲۰ نوامبر — خواندنِ ذخایرِ برچسبِ near-empty تا سه ساب‌ریکوئست می‌خواهد (V2:
   factory، getPair، ذخایر)؛ سقفِ گذر یکی کمتر از counter-proof تا همان چهار
   ساب‌ریکوئستِ حاشیه بماند. بدونِ meterHooks (مثلِ /vd) هرگز محدود نمی‌کند. */
export const NEAR_EMPTY_PASS_MAX_USED = COUNTER_PROOF_PASS_MAX_USED - 1;
/* ۲۹ دسامبر — fetchBetterRet تا پنج ساب‌ریکوئست؛ بعد از آن باید جای near-empty مانده باشد. زنده (۲۰ تا ۲۹ دسامبر): ۸۳ از ۵۴۳
   ردیفِ sellِ گزارش برگشتِ زیرِ ۹۰٪، بی‌عدد یا خالی داشتند، یعنی ~۸ توکن در روز. */
export const RET_RECHECK_PASS_MAX_USED = NEAR_EMPTY_PASS_MAX_USED - 5;
/* ۱ نوامبر — ناظرِ نتیجه: هر بار یک برچسبِ کوتاه و ثابت (هرگز آدرس) به
   meterHooks.oneWay می‌رود تا در /vd/passes (sub.oneWay) شمرده شود. فقط رصد؛
   روی خودِ حکم هیچ اثری ندارد. */
function noteOneWay(meterHooks, label) {
  if (meterHooks && typeof meterHooks.oneWay === "function") {
    try { meterHooks.oneWay(label); } catch (e) { /* فقط رصد */ }
  }
}
/* ۸ نوامبر — ناظرِ ایندکسِ v4 داخلِ گذرِ ساعتی: فقط برچسبِ بسته (found:keys،
   found:empty، یکی از V4_REASONS یا other، threw:cap، threw:other، slow، slow:queue)، هرگز
   آدرس. فقط رصد؛ نه پرتاب می‌کند نه جریان را عوض. */
/* ۲۲ نوامبر — کلِ زمانی که گذر تا این لحظه در صفِ ریتمِ رله منتظر مانده (فاصله‌ی نوبت + انتظارِ بعد از ۴۲۹).
   سنجش ۲۱ نوامبر: «slow» تقریباً همیشه همین صف بود، نه خودِ ایندکس (روی ردیف‌های بی‌RPCِ no-v4-counter هم شلیک می‌شد).
   بیرون از گذر صفر. حلقه‌های حکم در گذر پشت‌سرهم‌اند، پس تفاوتِ دو خواندن مالِ همان ایندکس است. */
function paceQueuedMs() {
  const pc = currentPace();
  return pc ? (pc.waitsMs || 0) + (pc.retryMs || 0) : 0;
}
/* برچسبِ زمانِ یک ایندکس: کار (بی‌صف) بیش از ۵ث → slow؛ فقط با صف بیش از ۵ث → slow:queue؛ وگرنه هیچ. */
export function v4IdxSlowLabel(totalMs, queuedMs) {
  if (!(totalMs > 5000)) return null;
  return totalMs - Math.max(0, queuedMs || 0) > 5000 ? "slow" : "slow:queue";
}
function noteV4Idx(meter, label) {
  try {
    if (meter && typeof meter.v4idx === "function") meter.v4idx(label);
  } catch (e) { /* فقط رصد */ }
}
// آخرین آیتمِ غیرِکاناریِ collect → «oneway-sell:revert:3» و مانندِ آن؛ هر دو جزء از فهرستِ بسته‌اند.
function oneWayFailLabel(collect) {
  for (let i = collect.length - 1; i >= 0; i--) {
    const c = collect[i];
    if (c && c.venue !== "canary" && typeof c.stage === "string" && typeof c.out === "string") return c.stage + ":" + c.out;
  }
  return "no-call";
}
/* ۵ نوامبر خاموش شد، ۶ نوامبر دوباره روشن: نسخه‌ی قبلی خرید و فروش را دو کوتِ جدا
   روی وضعِ فعلیِ استخر می‌گرفت و هر استخرِ تازه‌ی تک‌سمتی (کلانکر v4) «یک‌طرفه»
   دیده می‌شد (XTO، ۴ نوامبر). حالا v4OneWayProof خرید ← فروش را پشت‌سرهم در یک
   eth_call (V4RoundTrip با stateOverride) می‌سنجد، پس اترِ خریدار در استخر هست. */
export const V4_ONE_WAY_ENABLED = true;
export async function v4OneWayCheck(addr, meta, env, deadlineAt, meterHooks) {
  try {
    if (deadlineAt != null && deadlineAt - Date.now() < 1200) { noteOneWay(meterHooks, "skip:deadline"); return false; }
    if (!passBudgetHasRoom(meterHooks, ONE_WAY_PASS_MAX_USED)) { noteOneWay(meterHooks, "skip:budget"); return false; }
    const entry = await readV4Entry(addr, env);
    if (entry.complete !== true || !Array.isArray(entry.keys)) { noteOneWay(meterHooks, "skip:index"); return false; } // همان شرطِ v4PoolsEmpty
    if (!(await v4EntryComplete(entry, addr, env))) { noteOneWay(meterHooks, "skip:index"); return false; } // ۲۲ نوامبر: «دقیقاً یک کلید» روی فهرستِ امروز
    // فقط وقتی توکن دقیقاً یک استخرِ v4 دارد: با چند استخر، یک‌طرفه‌بودنِ یکی چیزی درباره‌ی بقیه نمی‌گوید.
    if (entry.keys.length !== 1) { noteOneWay(meterHooks, "skip:keys"); return false; }
    const key = entry.keys.find((k) => oneWayCounterFor(k, addr) != null);
    if (!key) { noteOneWay(meterHooks, "skip:counter"); return false; }
    // ۶ نوامبر — سمتِ USDC در V4RoundTrip پشتیبانی نمی‌شود (بدونِ تماس)
    if (String(oneWayCounterFor(key, addr)).toLowerCase() === USDC_ADDR.toLowerCase()) { noteOneWay(meterHooks, "skip:usdc"); return false; }
    const hasStage = meterHooks && typeof meterHooks.stage === "function";
    if (hasStage) { try { meterHooks.stage("oneway"); } catch (e) { /* فقط رصد */ } }
    const collect = [];
    try {
      const ok = await v4OneWayProof(addr, key, { deadlineAt, fetchImpl: fetch, rpcs: baseRpcsFor(env), collect });
      noteOneWay(meterHooks, ok === true ? "proved" : oneWayFailLabel(collect));
      return ok;
    } finally {
      if (hasStage) { try { meterHooks.stage("base-token"); } catch (e) { /* فقط رصد */ } }
    }
  } catch (e) {
    noteOneWay(meterHooks, "throw");
    return false;
  }
}

// کلیدِ pool فقط وقتی اندازه‌گیری شده کلید می‌شود — undefined هرگز کلید نمی‌سازد
function withPoolLabel(obj, on) {
  if (on) obj.pool = "near-empty";
  return obj;
}
/* dry (۲۹ دسامبر، از ogFetchMetaDetail): GeckoTerminal جواب نداده و DexScreener در هیچ استخری پولی نمی‌بیند، پس مبلغِ «صد دلار»
   ساختنی نیست. فقط یک پرسش می‌ماند، از خودِ زنجیره: استخرش واقعاً خالی است؟ (fetchDrainedPool). بله → "sell" با همان برچسبِ
   near-empty، بی ret؛ هر چیزِ دیگر → همان نامعلومِ قبلی با همان why. گذرِ ساعتی dry نمی‌دهد. */
async function ogFetchVerdictDetail(...args) {
  const seen = {}, r = await verdictDetail(seen, ...args);
  // برچسبِ گذرِ سبک («sell/none»، «rpc:429/sell») — فقط برای سنجش از بیرون (هدرِ x-zaexa-vd)، هرگز در بدنه یا کش
  if (seen.light) r.light = seen.light;
  return r;
}
async function verdictDetail(seen, addr, meta, deadlineAt, env, ctx, metaWhy, meterHooks, dry) {
  if (!meta && dry !== true) return { v: null, why: typeof metaWhy === "string" ? metaWhy : "internal" }; // بدونِ متادیتا حتی یک تلاش هم لازم نیست
  const chain = chainOf(addr);
  if (chain === "solana") {
    /* ⚠️ اینجا toLowerCase نمی‌شود — mint سولانا حساسِ به حروف است،
       برخلافِ چک‌سامِ Base؛ همان قاعده‌ای که solFetchVerdict/diagVerdict
       رعایت می‌کنند (توضیحِ بالای cachedVerdict). و همان fetchVerdictSol
       صدا زده می‌شود، نه یک کپیِ دومِ منطقِ verdict — دقیقاً همان استدلالِ
       همیشگیِ این فایل؛ بدونِ این شاخه، تابعِ Base-محورِ fetchVerdict یک
       رشته‌ی base58 را به‌جای آدرس EVM می‌گرفت و بی‌فایده یک eth_call واقعی
       به RPCهای Base می‌فرستاد. کشِ آن هم با /vd/<mint> مشترک است: اگر
       کاربر همین mint را تازه چک کرده باشد، این رایگان است. */
    return await solFetchVerdict(addr, deadlineAt, ctx, env);
  }
  const network = gtNetworkOf(chain) || OG_NETWORK;
  // فقط computeFn (نه یک ضربه‌ی کش) آن را پر می‌کند، و فقط وقتی raw نهایتاً
  // null بماند معنا دارد — دقیقاً همان الگویی که solFetchVerdict برای why
  // بیرونِ cachedVerdict دارد.
  let baseWhy;
  // ret فقط از computeFn پر می‌شود، هرگز از ضربه‌ی کش — یک "sell"ِ کش‌شده
  // بدونِ batchِ تازه، ret ندارد و همین درست است؛ چیزی حدسی جایش نمی‌نشیند.
  let ret;
  const cacheOut = {}; // {v4Proof} — هم از computeFn پر می‌شود هم از ضربه‌ی کش
  const raw = await cachedVerdict(
    "/v1/" + network + "/" + addr.toLowerCase(),
    async () => {
      if (dry === true) {
        baseWhy = metaWhy || "no-amount";
        if (await fetchDrainedPool(addr, { deadlineAt, fetchImpl: fetch, rpcs: baseRpcsFor(env) }) !== "near-empty") return null;
        cacheOut.pool = "near-empty";
        return "sell";
      }
      /* کلیدهای واقعیِ v4 — فقط داخلِ خودِ computeFn خوانده می‌شوند، نه
         بیرون از cachedVerdict: یک ضربه‌ی کش اصلاً به آن‌ها نیازی ندارد، پس
         این‌جا خواندنِ KV و برنامه‌ریزیِ ایندکس هر دو فقط وقتی واقعاً اتفاق
         می‌افتند که computeFn قرار است اجرا شود.
         ⚠️ اگر هنوز هیچ ورودی‌ای برای این توکن ایندکس نشده، خودِ
         ایندکس‌کردن با ctx.waitUntil به پس‌زمینه فرستاده می‌شود تا *همین*
         درخواست هزینه‌اش را نپردازد — فقط درخواستِ بعدیِ همین توکن از
         کلیدهای واقعی بهره می‌برد. */
      const amtP = dsAmountMeta(addr, meta, env, deadlineAt); // هم‌زمان با خواندنِ KV، تا زمانی اضافه نشود؛ متای عادی → null بی هیچ تماسی
      let v4Keys = [];
      if (env && env.ZX_KV) {
        const entry = await readV4Entry(addr, env);
        v4Keys = entry.keys;
        if ((!entry.found || entry.legacy) && ctx && typeof ctx.waitUntil === "function" &&
            hourBudgetOk("v4idx", V4_ONDEMAND_PER_HOUR)) {
          ctx.waitUntil(runV4Index(addr, env));
        }
      }
      // فقط مشاهده‌گر: آیا دست‌کم یک کلیدِ واقعیِ v4 برای این توکن ایندکس
      // شده؟ درست مثلِ v4Proof پایین‌تر، هرگز روی fetchVerdict اثر نمی‌گذارد.
      cacheOut.v4Keyed = v4Keys.length > 0;
      const whyOut = {};
      const retOut = {};
      const amtMeta = await amtP;
      const result = await fetchVerdict(addr, amtMeta || meta,
        // گذرِ ساعتی (meterHooks) سبک نمی‌خواهد: آن‌جا سقف تعدادِ درخواست است، نه بارِ هر اندپوینت
        { deadlineAt, fetchImpl: fetch, rpcs: baseRpcsFor(env), v4Keys, whyOut, retOut, light: !meterHooks });
      baseWhy = whyOut.why;
      seen.light = retOut.light;
      /* ۲۹ دسامبر — برگشتِ کم شاید فقط عمقِ همان استخری باشد که اول جواب داد. پیش از قاعده‌ی مبلغِ DexScreener و پیش از برچسبِ
         near-empty، چون هر دو از همین عدد تصمیم می‌گیرند. خودِ حکم عوض نمی‌شود. جای زمانیِ برچسب پیش از این پرسش سنجیده می‌شود،
         تا همین پرسش استخرِ واقعاً خالی را سبز نکند (خواندنِ ذخیره خودش هم مهلت را نگاه می‌کند). */
      const labelRoom = deadlineAt == null || deadlineAt - Date.now() >= 1200;
      if (result === "sell" && !(retOut.ret >= VD_RET_RECHECK_PCT) && passBudgetHasRoom(meterHooks, RET_RECHECK_PASS_MAX_USED)) {
        const better = await fetchBetterRet(addr, amtMeta || meta, retOut, { deadlineAt, fetchImpl: fetch, v4Keys, light: !meterHooks });
        if (better) { retOut.ret = better.ret; if (better.src) retOut.src = better.src; }
      }
      /* 🔴 با مبلغِ DexScreener فقط یک "sell"ِ کنترل‌شده پذیرفته است. قیمتِ غلط یعنی مبلغِ خیلی بزرگ، و مبلغِ خیلی بزرگ یک توکنِ
         سالم را «غیرقابلِ فروش» نشان می‌دهد؛ پس nosell نامعلوم می‌شود. همین‌جا داخلِ computeFn، تا هرگز در کش ننشیند. */
      if (amtMeta && (result === "nosell" || (result === "sell" && !(retOut.ret >= DS_AMT_MIN_RET_PCT)))) {
        baseWhy = "no-amount";
        return null;
      }
      ret = retOut.ret;
      if (whyOut.v4Proof === true) cacheOut.v4Proof = true;
      /* ۲۰ نوامبر — برچسبِ «pool: near-empty»: فقط کنارِ یک "sell"ِ تازه‌محاسبه با
         ret زیرِ آستانه یا بی‌ret (۲۳ دسامبر: زیرِ ۵ سنت به null گرد می‌شود)، و فقط با بودجه/مهلتِ کافی. اندازه‌گیری شکست بخورد یا
         نشدنی باشد، هیچ برچسبی نمی‌نشیند؛ خودِ حکم هرگز عوض نمی‌شود. */
      if (result === "sell" && (retOut.ret == null || retOut.ret < VD_NEAR_EMPTY_RET_PCT) && retOut.src && labelRoom &&
          passBudgetHasRoom(meterHooks, NEAR_EMPTY_PASS_MAX_USED)) {
        try {
          const lbl = await measureNearEmpty(addr, retOut.src, retOut.ret, { fetchImpl: fetch, deadlineAt });
          if (lbl === "near-empty") cacheOut.pool = "near-empty";
        } catch (e) { /* اندازه‌گیری هرگز حکم را نمی‌شکند */ }
      }
      return result;
    },
    ctx,
    cacheOut,
  );

  /* حفاظِ پوشش — فقط روی Base، و فقط وقتی raw واقعاً "nosell" است. مثبت
     هرگز از این‌جا رد نمی‌شود (baseVenueCoveredDetail اصلاً صدا زده
     نمی‌شود)، و نامعلوم همان نامعلوم می‌ماند. توجه: raw همان چیزی است که
     cachedVerdict کش کرد/می‌کند (بدونِ تغییر در منطقِ کش)، پس یک ضربه‌ی کش
     هم دوباره از همین گیت رد می‌شود — یک "nosell"ِ کش‌شده هرگز بدونِ این
     چک به بیرون نمی‌رود. */
  if (chain !== "base" || raw !== "nosell") {
    return raw === null
      ? { v: null, why: baseWhy || "internal" }
      // ret فقط کنارِ یک "sell" واقعی می‌نشیند — یک "nosellِ" غیرِBase هم از
      // همین شاخه رد می‌شود ولی هرگز ret نمی‌گیرد. و حتی روی "sell" هم ret
      // فقط وقتی عدد است می‌نشیند — retPctFrom که نتوانسته قیمت‌گذاری کند
      // null می‌دهد، و آن null هم باید undefined بشود، نه یک کلیدِ واقعی با
      // مقدارِ null: «نتوانستیم اندازه بگیریم» باید غایب باشد، نه صفر/null.
      : withPoolLabel({ v: raw, why: null, ret: raw === "sell" && typeof ret === "number" ? ret : undefined },
        raw === "sell" && cacheOut.pool === "near-empty");
  }
  const covered = await baseVenueCoveredDetail(addr, env);

  /* 🔴 اثباتِ کلید-واقعیِ استخر (۲۷ سپتامبر) — پیش از finalizeBaseNosell،
     چون یک کوتِ مثبت با کلیدِ واقعی می‌تواند کلِ nosellِ خام را باطل کند
     (PAID/YAP: کارمزدِ واقعیِ استخر اصلاً جزوِ حدس‌های ایستا نبود). همان
     بدنه‌ی pools که baseVenueCoveredDetail همین بالا گرفت، بدونِ هیچ
     فراخوانیِ دومِ GT. زیرِ همان گاردِ بودجه‌ی گذرِ ساعتی که counter-sell هم
     دارد — هر دو دقیقاً دو ساب‌ریکوئستِ اضافه‌اند. */
  let poolProof = null;
  if (deadlineAt == null || deadlineAt - Date.now() >= 400) {
    if (passBudgetHasRoom(meterHooks)) {
      poolProof = await poolDirectedProof(addr, covered.pools, {
        meta, deadlineAt, fetchImpl: fetch, rpcs: baseRpcsFor(env), dexToVenue: GT_DEX_TO_VENUE,
        minReserveUsd: REPORT_MIN_RESERVE_USD,
      });
    }
  }
  if (poolProof && poolProof.v === "sell") {
    return { v: "sell", why: null, ret: typeof poolProof.ret === "number" ? poolProof.ret : undefined, via: "pool-key" };
  }
  // فقط وقتی خودِ اثبات یک nosellِ باعلت داد؛ در غیرِاین‌صورت undefined —
  // یعنی finalizeBaseNosell دقیقاً رفتارِ امروز را دارد.
  const poolCause = poolProof && poolProof.v === "nosell" ? poolProof.cause : undefined;

  // 🔴 شکستِ خودِ چکِ پوشش (false یا null) هم به نامعلوم تنزل می‌کند —
  // «نتوانستیم پوشش را بسنجیم» هرگز اجازه‌ی اتهام نیست.
  /* ⚠️ تماسِ اضافه‌ی v4PoolsEmpty فقط همین‌جا، روی مسیرِ منفی، اتفاق
     می‌افتد — هرگز روی مثبت یا نامعلوم. شکستِ همین یک eth_call چیزی برای
     کالر هزینه ندارد جز خودِ توضیح (cause می‌شود undefined، خودِ حکم دست‌نخورده
     می‌ماند)؛ این با v4PoolsEmpty که هرگز پرتاب نمی‌کند تضمین می‌شود. */
  if (covered.covered === true) {
    const empty = await v4PoolsEmpty(addr, env, deadlineAt);
    return withCounterProof(finalizeBaseNosell(empty, covered, false, poolCause), addr, meta, deadlineAt, env, covered, meterHooks);
  }
  /* 🔴 استثنای پوشش (۱۹ شهریور، با تصمیمِ صریحِ حسام): وقتی خودِ حکمِ منفی از
     شاهدِ «استخرِ واقعیِ این توکن هیچ اندازه‌ای را پر نمی‌کند» آمده باشد، ما
     *واقعاً* از استخرِ خودش پرسیده‌ایم — حتی اگر بالادست هیچ استخری روی
     صرافی‌های پروب‌شونده نشان ندهد. کلید از لاگِ Initialize زنجیره آمده و
     شناسه‌ی داخلِ خطا با همان کلید یکی است (verdict.js/v4NoLiquidityProof).
     ⚠️ این پرچم کنارِ خودِ حکم کش می‌شود (cachedVerdict بالاتر)، وگرنه همان
     توکن در درخواستِ بعدی جوابِ دیگری می‌گرفت. */
  if (cacheOut.v4Proof === true) {
    const empty = await v4PoolsEmpty(addr, env, deadlineAt);
    // شاهدِ واقعی از خودِ استخر: «هیچ اندازه‌ای پر نمی‌شود»
    let fin = finalizeBaseNosell(empty, covered, false, poolCause);
    /* ۱ نوامبر — سنجشِ زنده (BTG، MECHAHITLER): استخرِ یک‌طرفه دقیقاً از همین شاخه
       می‌گذرد (فروش روی کلیدِ واقعی NotEnoughLiquidity ⇒ v4Proof)، نه از شاخه‌ی
       پوششِ v4 پایین — پس v4OneWayCheck هرگز صدا زده نمی‌شد و گاردِ انتشار nosellِ
       بی‌علت را v4:unproven می‌کرد. فقط وقتی پوشش قطعاً false است (چکِ ناکام هرگز
       اتهام نیست) و حکم وگرنه nosellِ بی‌علت می‌ماند؛ vetoها و empty-pool و
       sell-reverts جلوتر برنده‌اند. */
    if (V4_ONE_WAY_ENABLED && fin.v === "nosell" && fin.cause === undefined && covered.covered === false
        && await v4OneWayCheck(addr, meta, env, deadlineAt, meterHooks)) {
      fin = finalizeBaseNosell(empty, covered, true, poolCause, true);
    }
    return withCounterProof(fin, addr, meta, deadlineAt, env, covered, meterHooks);
  }
  /* 🔴 استثنای پوششِ v4 (۲۹ شهریور): بالادست برای همین توکن یک استخرِ
     uniswap-v4-base *دید* (v4Listed) و ما دست‌کم یک کلیدِ واقعیِ ایندکس‌شده
     برای همان توکن داریم (v4Keyed) — یعنی واقعاً از استخرِ خودِ این توکن
     پرسیده‌ایم، حتی اگر جدولِ GT_DEX_TO_VENUE این صرافی را پروب نمی‌کند.
     ⚠️ عمداً فقط covered.covered === false، نه null: چکی که اصلاً نتوانسته
     جواب بدهد (cover:timeout / cover:shape / cover:<status>) هرگز به این
     شاخه نمی‌رسد و همیشه نامعلوم می‌ماند — یک چکِ ناکام هرگز اتهام نیست. */
  if (covered.covered === false && covered.v4Listed === true && cacheOut.v4Keyed === true) {
    const empty = await v4PoolsEmpty(addr, env, deadlineAt);
    let fin = finalizeBaseNosell(empty, covered, true, poolCause);
    // فقط جایی که وگرنه v4:unproven بود (vetoها و empty-pool جلوتر برنده‌اند)
    if (V4_ONE_WAY_ENABLED && fin.why === "v4:unproven" && await v4OneWayCheck(addr, meta, env, deadlineAt, meterHooks)) {
      fin = finalizeBaseNosell(empty, covered, true, poolCause, true);
    }
    return withCounterProof(fin, addr, meta, deadlineAt, env, covered, meterHooks);
  }
  return { v: null, why: covered.why || "cover:shape" };
}

/* ۲۳ سپتامبر — منفیِ کاذبِ منتشرشده ($SPIKE، ۰x1685…): تنها استخرش روی v4 با
   ۲۰۶ هزار دلار نقدینگی و ۲۹۶ فروشنده‌ی یکتا در ساعتِ گذشته، ولی حکمِ ما
   «nosell» بدونِ هیچ cause بود. ریشه: شاهدِ منفی از صرافی‌هایی آمد که این توکن
   اصلاً روی‌شان استخر ندارد، و خودِ v4 فقط مثبت را می‌تواند ثابت کند (کوترِ ما
   روی استخرهای هوک‌دار جواب نمی‌دهد). قاعده‌ها، به این ترتیب:
   ۱. استخرِ خالی ثابت شد → nosell با cause="empty-pool" (مثلِ $WHEN).
   ۲. کنترلِ منفی از خودِ زنجیره: اگر در ساعتِ گذشته دست‌کم SELLERS_H1_VETO
      فروشنده‌ی *یکتا* فروخته‌اند، «فروش نمی‌رود» با واقعیت نقض شده → نامعلوم.
      آستانه ۳ است نه ۱، چون هانی‌پات‌ها معمولاً یکی‌دو آدرسِ سفیدشده (سازنده)
      دارند که می‌توانند بفروشند.
   ۳. حکمی که فقط به v4 تکیه دارد و خالی‌بودن را ثابت نکرده → نامعلوم.
   ۴. در بقیه (شاهدِ واقعیِ ریوِرت روی صرافیِ پوشش‌داده‌شده) → nosell، همان
      هانی‌پاتِ کلاسیک که نقدینگی دارد و cause ندارد. این را عمداً نگه می‌داریم:
      «هیچ nosellی بدونِ cause» کلِ یافته‌ی اصلیِ محصول را پاک می‌کرد. */
export const SELLERS_H1_VETO = 3;
/* ۲۷ سپتامبر — poolCause از poolDirectedProof (worker/verdict.js) می‌آید،
   فقط وقتی خودِ آن اثبات یک nosellِ باعلت داده باشد ("empty-pool" یا
   "sell-reverts")؛ undefined یعنی رفتارِ امروز، بدونِ کم‌وکاست.
   "empty-pool" دقیقاً هم‌ردیفِ empty===true قرار می‌گیرد — روی sells:recent
   برنده می‌شود، درست مثلِ شاهدِ خالیِ v4. "sell-reverts" فقط در انتها، به‌جایِ
   causeِ undefinedِ همیشگی می‌نشیند — هرگز رویِ sells:elsewhere یا
   sells:recent برنده نمی‌شود. */
export function finalizeBaseNosell(empty, covered, v4Only, poolCause, oneWay) {
  /* ۰. (۲۴ سپتامبر، SN80) استخرِ زنده با ضدجفتی که نمی‌پرسیم و دست‌کم SELLERS_H1_VETO
     فروشنده در ۲۴ ساعت → نامعلوم، حتی پیش از «استخرِ خالی»: خالی‌بودنِ استخرهای
     اتر/USDC یعنی از راهِ ما نمی‌شود، نه اینکه هیچ راهی نیست. */
  const elsewhere = covered && covered.sellersElsewhere24;
  if (typeof elsewhere === "number" && elsewhere >= SELLERS_H1_VETO) return { v: null, why: "sells:elsewhere" };
  if (empty === true || poolCause === "empty-pool") return { v: "nosell", why: null, cause: "empty-pool" };
  const sellers = covered && covered.sellersH1;
  if (typeof sellers === "number" && sellers >= SELLERS_H1_VETO) return { v: null, why: "sells:recent" };
  // ۲۶ اکتبر — خرید پر می‌شود و فروشِ همان مقدار NotEnoughLiquidity (v4OneWayProof)؛
  // بعد از sells:recent، پیش از v4:unproven، و فقط برای حکمِ v4-only.
  if (v4Only && oneWay === true) return { v: "nosell", why: null, cause: "one-way-pool" };
  if (v4Only) return { v: null, why: "v4:unproven" };
  /* ۲۲ نوامبر (ممیزیِ فیبل، بند ۷) — توکنی که استخرِ v4 دارد: ریوِرتِ صرافی‌های پوشش‌دار ثابت
     نمی‌کند که فروش از استخرِ v4 هم نمی‌رود (ردیفِ v4 فقط-مثبت است). گزارش همین را برای ردیفِ v4
     نامعلوم نشان می‌داد ولی /vd، صفحه‌ی توکن، کارت و ربات منتشر می‌کردند؛ حالا همه‌جا یکی است.
     «empty-pool» و «one-way-pool» دست نمی‌خورند (شاهدِ v4ِ خودشان را دارند). */
  if (poolCause === "sell-reverts" && covered && covered.v4Listed === true) return { v: null, why: "v4:unproven" };
  return { v: "nosell", why: null, cause: poolCause === "sell-reverts" ? "sell-reverts" : undefined };
}

async function ogFetchVerdict(addr, meta, deadlineAt, env, ctx) {
  return (await ogFetchVerdictDetail(addr, meta, deadlineAt, env, ctx)).v;
}

/* env.SOL_RPC — یک RPC اختصاصیِ سولانا، دقیقاً هم‌شکل با env.CG_KEY بالای
   همین فایل: خوانده می‌شود defensively (typeof … === "string")، در پنل
   کلادفلر به‌صورتِ یک Secret می‌نشیند، و هرگز به مرورگر نمی‌رسد. اگر ست شده
   باشد، *اولین* اندپوینتی است که fetchVerdictSol (و پروبِ GET /vd/rpc
   پایین‌تر) امتحان می‌کنند؛ فهرستِ عمومیِ VD_SOL_RPCS دقیقاً پشتِ آن، بدونِ
   هیچ تغییری، به‌عنوانِ fallback می‌ماند. غایب‌بودنش رفتار را بایت‌به‌بایت
   همان چیزی نگه می‌دارد که امروز است (خودِ VD_SOL_RPCS، بدونِ افزوده).

   ⚠️ برخلافِ CG_KEY که همیشه در هدر می‌رود، یک RPC اختصاصی معمولاً کلید را
   در خودِ URL حمل می‌کند — یا در مسیر (…/rpc/<KEY>) یا در کوئری
   (…?api-key=<KEY>). پس این URL کاملش هرگز نباید در هیچ پاسخ، هیچ لاگ، یا
   خروجیِ GET /vd/rpc ظاهر شود. diagVerdictRpc پایین‌تر همیشه فقط
   new URL(rpcUrl).hostname را گزارش می‌کند — همان تابعی که مسیر و کوئری را
   خودش دور می‌ریزد، نه چیزی که این تابع باید جداگانه پاک کند. */
export function solRpcsFor(env) {
  const solRpc = (env && typeof env.SOL_RPC === "string" && env.SOL_RPC) || "";
  return solRpc ? [solRpc, ...VD_SOL_RPCS] : VD_SOL_RPCS;
}

/* env.JUP_KEY — دقیقاً همان الگوی env.CG_KEY/env.SOL_RPC بالا: خوانده
   می‌شود defensively (typeof … === "string")، در پنل کلادفلر به‌صورتِ یک
   Secret می‌نشیند، و هرگز به مرورگر نمی‌رسد. کلید‌دار (Jupiter's Swap API
   plan) سقفِ نرخش خیلی بالاتر از میزبانِ کلیددارِ رایگان است — بی‌کلید
   حدودِ ۰٫۵ درخواست در ثانیه، و یک verdict چند تماس لازم دارد؛ همان کاری
   که CG_KEY برای GeckoTerminal حل کرد، این برای Jupiter می‌کند.

   ⚠️ برخلافِ SOL_RPC (که کلید را در خودِ URL می‌برد)، اینجا کلید همیشه در
   هدر می‌رود — VD_SOL_JUP_BASE (worker/verdict_sol.js) دست‌نخورده می‌ماند،
   میزبان برای کلیددار و بی‌کلید یکی است، فقط هدرِ x-api-key فرق می‌کند؛
   کسی این را «تعمیر» نکند به عوض‌کردنِ میزبان. غایب‌بودنِ JUP_KEY رفتار را
   بایت‌به‌بایت همان چیزی نگه می‌دارد که امروز است: هیچ هدرِ x-api-key‌ای
   اضافه نمی‌شود. */
export function jupKeyFor(env) {
  return (env && typeof env.JUP_KEY === "string" && env.JUP_KEY) || "";
}

/* =====================================================================
   /sol/quote ، /sol/swap ، /sol/rpc — سوآپِ زنده‌ی سولانا
   =====================================================================
   سه مسیرِ تازه، هر سه پشتِ همان الگوی /gt: نرخ‌محدود با سطلِ خودشان،
   cache-control: no-store، CORS فقط برای zaexa.com (foreignSite → ۴۰۳)، واژگانِ خطا بسته (هرگز متنِ بالادست).
   کلیدها (JUP_KEY از jupKeyFor، SOL_RPC از solRpcsFor) فقط در هدر/به‌عنوانِ
   اندپوینتِ داخلی به‌کار می‌روند و هرگز در بدنه‌ی پاسخ منعکس نمی‌شوند —
   دقیقاً همان قاعده‌ای که diagVerdictRpc برای GET /vd/rpc رعایت می‌کند. */

const SOL_CORS = {
  "access-control-allow-origin": SITE_ORIGIN,   // ۲۱ دسامبر: قبلاً * بود — هر سایتی با سهمیه‌ی کلیدهای ما سواپ می‌ساخت
  "vary": "Origin",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-max-age": "86400",
};

function solDone(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign(
      { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      SOL_CORS,
      extraHeaders),
  });
}

const SOL_JUP_TIMEOUT_MS = 4000;
const SOL_RPC_TIMEOUT_MS = 6000;
const SOL_SWAP_BODY_MAX = 65536; // ۶۴ کیلوبایت، طبق اسپک
const SOL_RPC_BODY_MAX = 4096;

function isSolMintStr(s) {
  return typeof s === "string" && SOL_MINT.test(s);
}
// همان الفبای SOL_MINT، ولی برای رشته‌هایی که mint نیستند (آدرسِ کیف‌پول،
// امضا) — طولِ مجاز جدا از هم پاس داده می‌شود، خودِ الگو یکی است.
function isBase58Str(s, minLen, maxLen) {
  return typeof s === "string" && s.length >= minLen && s.length <= maxLen &&
    /^[1-9A-HJ-NP-Za-km-z]+$/.test(s);
}
function isAmountStr(s) {
  if (typeof s !== "string" || !/^[0-9]{1,20}$/.test(s)) return false;
  try { return BigInt(s) > 0n; } catch { return false; }
}

// همان jupCall الگوی worker/verdict_sol.js، ولی مستقل — این‌جا فقط برای
// پراکسی‌کردنِ مستقیمِ بدنه/کدِ HTTPِ جوپیتر لازم است، نه محاسبه‌ی verdict.
async function jupProxyFetch(env, path, init, timeoutMs) {
  const jupKey = jupKeyFor(env);
  const headers = Object.assign({}, init.headers);
  if (jupKey) headers["x-api-key"] = jupKey;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(VD_SOL_JUP_BASE + path, Object.assign({}, init, { headers, signal: ac.signal }));
  } catch {
    return { ok: false, status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
  let json = null;
  try { json = await res.json(); } catch { /* بدنه‌ی غیرِ JSON پایین با json:null رد می‌شود */ }
  return { ok: !!res.ok, status: res.status, json };
}

// Read bounded bytes, including chunked requests without Content-Length.
async function readJsonBody(request, maxBytes) {
  const cl = Number(request.headers.get("content-length") || "0");
  if (cl > maxBytes) { request.body?.cancel().catch(() => {}); return { error: "body-too-large" }; }
  if (!request.body) return { error: "bad-json" };
  const reader = request.body.getReader();
  let size = 0, timer, timedOut = false;
  const chunks = [];
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reader.cancel().catch(() => {}); reject(new Error("body timeout")); }, 5000);
  });
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (timedOut) return { error: "bad-body" };
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { reader.cancel().catch(() => {}); return { error: "body-too-large" }; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return body && typeof body === "object" && !Array.isArray(body) ? { body } : { error: "bad-json" };
  } catch { return { error: "bad-body" }; }
  finally { clearTimeout(timer); reader.releaseLock(); }
}

/* ---- کشِ کوتِ «شکلِ Exit» (۱۸ نوامبر) ----
   کارتِ پیش‌نمایشِ سولانا باید عددی نزدیک به صفحه بدهد. راهِ مطمئن: کوت‌های خودِ صفحه را به اشتراک بگذاریم، نه عددها را.
   صفحه کوت‌هایش را از همین /sol/quote می‌گیرد؛ هر ۲۰۰ِ موفقِ «شکلِ Exit» (ExactIn، slippage ۱۰۰، بدونِ onlyDirectRoutes، مقصد SOL یا USDC)
   اینجا فقط *نوشته* می‌شود: { out, at } زیرِ exit.zaexa.internal/q/<ورودی>/<مقصد>/<مقدار> (mintها با همان بزرگی/کوچکی).
   🔴 خودِ /sol/quote هرگز از این کش نمی‌خواند — سواپِ زنده همیشه کوتِ زنده می‌گیرد. فقط خلاصه‌ی سمتِ سرور (exitSummaryInnerSol) می‌خواند؛
   مقدار از Jupiterِ خودِ ما آمده و amount همان موجودیِ روی زنجیر است که سرور خودش خوانده، پس قابلِ اعتماد است. عددی از مرورگر پذیرفته نمی‌شود.
   🔴 خطای کش هرگز پاسخِ /sol/quote را عوض نمی‌کند. */
const SOL_WSOL_MINT = "So11111111111111111111111111111111111111112";
const SOL_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Cache API مستقیم (نه cacheStore): داخلِ محاسبه‌ی خلاصه، cacheStore خاموش است ولی کشِ کوت باید کار کند — و این‌ها ساب‌ریکوئست نیستند
function solQuoteStore() { return typeof caches !== "undefined" && caches ? caches.default : null; }
const solQuoteKey = (inM, outM, amount) => new Request("https://exit.zaexa.internal/q/" + inM + "/" + outM + "/" + amount, { method: "GET" });
// پارامترهای کوت — یک جا برای مسیرِ /sol/quote و کوتِ زنده‌ی خلاصه، تا از هم جدا نشوند
function solQuoteParams(p) {
  const q = new URLSearchParams({
    inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount, slippageBps: String(p.slippageBps),
    restrictIntermediateTokens: "true", swapMode: p.swapMode,
  });
  if (p.direct === true) q.set("onlyDirectRoutes", "true");
  return q;
}
function solQuoteExitShape(p) {
  return p.swapMode === "ExactIn" && p.slippageBps === 100 && p.direct !== true
    && (p.outputMint === SOL_WSOL_MINT || p.outputMint === SOL_USDC_MINT);
}
// کوتِ Jupiter + (اگر شکلِ Exit و موفق بود) نوشتنِ کش. خطای کش بی‌صدا؛ ctx.waitUntil اگر هست.
async function solQuoteCall(env, p, ctx) {
  const r = await jupProxyFetch(env, "/swap/v1/quote?" + solQuoteParams(p).toString(), { method: "GET" }, SOL_JUP_TIMEOUT_MS);
  if (r.ok && r.json && solQuoteExitShape(p)) {
    try {
      const oa = r.json.outAmount, store = solQuoteStore();
      if (store && !r.json.error && typeof oa === "string" && /^\d{1,40}$/.test(oa)) {
        const put = Promise.resolve(store.put(solQuoteKey(p.inputMint, p.outputMint, p.amount),
          new Response(JSON.stringify({ out: oa, at: Date.now() }), { status: 200, headers: { "cache-control": "public, max-age=" + EXIT_TTL_S } }))).catch(() => {});
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
      }
    } catch (e) { /* کش خراب = بی‌اثر روی پاسخ */ }
  }
  return r;
}
// فقط برای خلاصه: خواندنِ کوتِ کش‌شده → BigInt یا undefined
async function solQuoteCacheGet(inM, outM, amount) {
  try {
    const store = solQuoteStore();
    if (!store) return undefined;
    const hit = await store.match(solQuoteKey(inM, outM, amount));
    if (!hit) return undefined;
    const j = await hit.json();
    if (!j || typeof j.out !== "string" || !/^\d{1,40}$/.test(j.out) || !Number.isFinite(j.at) || Date.now() - j.at > EXIT_TTL_S * 1000) return undefined;
    return BigInt(j.out);
  } catch (e) { return undefined; }
}

/* GET /sol/quote?inputMint=&outputMint=&amount=&slippageBps= — پراکسیِ خامِ
   Jupiter /swap/v1/quote. restrictIntermediateTokens همیشه اضافه می‌شود،
   کاربر نمی‌تواند خاموشش کند. بدنه‌ی ۲۰۰ عیناً پاس داده می‌شود؛ غیرِ۲۰۰ →
   ۵۰۲ با کدِ بسته، هرگز متنِ جوپیتر. */
async function solQuoteRoute(request, url, env, ctx) {
  if (!rateOk(request, "solq", RL_LIMIT, RL_WINDOW_MS))
    return solDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (foreignSite(request)) return solDone(403, { error: "origin-not-allowed" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: SOL_CORS });
  if (request.method !== "GET") return solDone(405, { error: "only GET" });

  const inputMint = url.searchParams.get("inputMint") || "";
  const outputMint = url.searchParams.get("outputMint") || "";
  const amount = url.searchParams.get("amount") || "";
  const slipRaw = url.searchParams.get("slippageBps");
  // ۲۸ سپتامبر — مورد E: swapMode برای «You receive را بنویس» (ExactOut).
  // غیابش دقیقاً همان پیش‌فرضِ امروز (ExactIn) است — بایت‌به‌بایت همان
  // چیزی که پیش از این round بود، وقتی کسی swapMode نمی‌فرستد.
  const swapModeRaw = url.searchParams.get("swapMode");
  const swapMode = (swapModeRaw === "ExactOut") ? "ExactOut" : "ExactIn";
  if (swapModeRaw != null && swapModeRaw !== "ExactIn" && swapModeRaw !== "ExactOut")
    return solDone(400, { error: "bad-swap-mode" });

  if (!isSolMintStr(inputMint) || !isSolMintStr(outputMint)) return solDone(400, { error: "bad-mint" });
  if (inputMint === outputMint) return solDone(400, { error: "same-mint" });
  if (!isAmountStr(amount)) return solDone(400, { error: "bad-amount" });

  let slippageBps = 100;
  if (slipRaw != null) {
    if (!/^[0-9]{1,4}$/.test(slipRaw)) return solDone(400, { error: "bad-slippage" });
    slippageBps = Number(slipRaw);
    if (!(slippageBps >= 1 && slippageBps <= 5000)) return solDone(400, { error: "bad-slippage" });
  }

  const direct=url.searchParams.get("onlyDirectRoutes");
  if(direct!=null&&direct!=="true"&&direct!=="false")return solDone(400,{error:"bad-direct-mode"});
  const r = await solQuoteCall(env, { inputMint, outputMint, amount, slippageBps, swapMode, direct: direct === "true" }, ctx);
  if (!r.ok || !r.json) return solDone(502, { error: "jup:quote:" + r.status, reason: solQuoteFailReason(r.status, r.json) });
  return solDone(200, r.json);
}

/* واژه‌نامه‌ی بسته‌ی دلیلِ شکستِ کوت — فقط از رویِ کدِ HTTP و فیلدِ errorCodeِ
   JSONِ جوپیتر ({error, errorCode})؛ هرگز متنِ آزادِ error. */
export function solQuoteFailReason(status, json) {
  if (status === 429) return "rate-limited";
  if (!status || status >= 500) return "upstream";
  if (status >= 400) {
    const code = json && typeof json === "object" && typeof json.errorCode === "string" ? json.errorCode : "";
    if (code === "COULD_NOT_FIND_ANY_ROUTE" || code === "NO_ROUTES_FOUND") return "no-route";
    if (code === "TOKEN_NOT_TRADABLE") return "not-tradable";
    // ۴ اکتبر — از مستنداتِ رسمیِ جوپیتر (Swap API › Common Errors): کدِ «مقدار کوچک» وجود ندارد.
    // ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT = مسیر کلِ مبلغ را جذب نمی‌کند (مقدار بزرگ‌تر از نقدینگی)؛
    // CANNOT_COMPUTE_OTHER_AMOUNT_THRESHOLD = کفِ خروجی حساب نشد (معمولاً مبلغی که خروجی‌اش صفر می‌شود — حدس، پیام خنثی).
    if (code === "ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT") return "amount-too-large";
    if (code === "CANNOT_COMPUTE_OTHER_AMOUNT_THRESHOLD") return "amount-unpriced";
    if (/AMOUNT.*SMALL|TOO_SMALL/.test(code)) return "amount-too-small";
    return "bad-request";
  }
  return "upstream";
}

/* ۳۱ دسامبر — نشانِ Zaexa روی سواپ‌های سولانا (با تأییدِ مالک). روی Base و Robinhood قرارداد معلوم می‌کند سواپ از کجا آمده؛ روی سولانا
   سواپ یک‌راست به ژوپیتر می‌رفت و هیچ نشانی نداشت. trackingAccountِ ژوپیتر یک آدرسِ فقط‌خواندنی به آخرِ حساب‌های همان دستور اضافه می‌کند:
   امضا ندارد، چیزی نمی‌گیرد، هزینه ندارد. آدرس خودِ نام است و بیرونِ منحنیِ ed25519 (مثلِ PDA)، یعنی کلیدِ خصوصی برایش وجود ندارد.
   شمردن: solscan.io/account/<نشان>. 🔴 هرگز عوض نشود: شمارِ گذشته به همین آدرس بسته است.
   بهایش: هر کسی می‌بیند کدام کیف‌ها با زائکسا معامله کرده‌اند، مثلِ Base (در FAQ و README نوشته شده).
   زنده سنجیده شد: در ۱۲ مسیرِ ۱ تا ۵ پله هر بار دقیقاً ۳۳ بایت بیشتر (۶۷۱ تا ۹۸۴ بایت)، شبیه‌سازیِ مین‌نت سالم، و intent.js بی‌تغییر می‌پذیرد.
   🔴 نشان هرگز نباید سواپی را ببندد: تراکنشی که با آن از سقفِ سولانا بگذرد، یا ردِ ژوپیتر → همان سواپ بی‌نشان. */
const SOL_MARK = "ZaexaDex11111111111111111111111111111111111", SOL_TX_MAX = 1232;
const solTxBytes = (r) => { const b = r.ok && r.json && r.json.swapTransaction; return typeof b === "string" ? Math.floor(b.replace(/=+$/, "").length * 3 / 4) : 0; };

/* POST /sol/swap {quoteResponse, userPublicKey} — فیلدهای ثابت
   (dynamicComputeUnitLimit، wrapAndUnwrapSol، prioritizationFeeLamports)
   همیشه همین‌جا تحمیل می‌شوند؛ کاربر هرچه در بدنه بفرستد رویشان اثر ندارد.
   خروجی فقط swapTransaction/lastValidBlockHeight — هرچیزِ دیگری که
   جوپیتر برگرداند دور ریخته می‌شود. */
async function solSwapRoute(request, url, env) {
  if (!rateOk(request, "sols", RL_LIMIT, RL_WINDOW_MS))
    return solDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (foreignSite(request)) return solDone(403, { error: "origin-not-allowed" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: SOL_CORS });
  if (request.method !== "POST") return solDone(405, { error: "only POST" });

  const parsed = await readJsonBody(request, SOL_SWAP_BODY_MAX);
  if (parsed.error) return solDone(parsed.error === "body-too-large" ? 413 : 400, { error: parsed.error });
  const { quoteResponse, userPublicKey } = parsed.body;

  if (!isBase58Str(userPublicKey, 32, 44)) return solDone(400, { error: "bad-pubkey" });
  if (!quoteResponse || typeof quoteResponse !== "object" ||
      !isSolMintStr(quoteResponse.inputMint) || !isSolMintStr(quoteResponse.outputMint))
    return solDone(400, { error: "bad-quote" });

  // ۲۸ سپتامبر — round 3، مورد D: veryHigh/1,000,000 لَمپورت (~۰٫۰۰۱ SOL)
  // روی یک سواپِ چندسنتی مسخره بود. سقفِ تازه medium/200,000 (~۰٫۰۰۰۲ SOL)،
  // و کاربر نمی‌تواند این را در بدنه دور بزند — همیشه همین‌جا تحمیل می‌شود.
  /* ۲۰ اکتبر — useSharedAccounts: true. بی‌آن، جوپیتر برای بعضی مسیرهای چندمرحله‌ای (مثلاً
     USDC→USD1→SOL→JUP از Manifest) دستورِ route را با حساب‌های واسطه‌ی *خودِ کاربر* می‌سازد:
     ATA برای مینت‌های واسطه + بستنِ wSOL. اعتبارسنجِ intent.js این را عمداً رد می‌کند
     («Refused: … unsupported instruction»)، پس سواپِ سالم بی‌صدا بسته می‌شد. با حساب‌های
     مشترک، واسطه‌ها مالِ برنامه‌ی جوپیتر می‌مانند و اعتبارسنج دست نمی‌خورد (روی همان کوتِ
     شکست‌خورده سنجیده شد: VALID). اگر جوپیتر این مسیر را با حساب‌های مشترک نسازد (۴xx غیرِ ۴۲۹)،
     یک‌بار بی‌این فیلد دوباره می‌سازیم — همان رفتارِ قبل. */
  const plain = {
    quoteResponse, userPublicKey,
    dynamicComputeUnitLimit: true,
    wrapAndUnwrapSol: true,
    prioritizationFeeLamports: {
      priorityLevelWithMaxLamports: { maxLamports: 200000, priorityLevel: "medium" },
    },
  };
  // ۱۱ اکتبر — کلیدِ ما حدودِ ۱ درخواست در ثانیه دارد و ساختِ تراکنش گاهی ۴۲۹ می‌خورد. فقط برای ۴۲۹
  // و فقط یک‌بار برای هر ساخت: ۱۱۰۰ms صبر، همان بدنه، با همان سقفِ زمانِ هر تماس. هیچ وضعیتِ دیگری تکرار نمی‌شود.
  const build = async (extra) => {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...plain, ...extra }) };
    const res = await jupProxyFetch(env, "/swap/v1/swap", init, SOL_JUP_TIMEOUT_MS);
    if (res.status !== 429) return res;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    return jupProxyFetch(env, "/swap/v1/swap", init, SOL_JUP_TIMEOUT_MS);
  };
  const refused = (res) => res.status >= 400 && res.status < 500 && res.status !== 429;
  let shared = { useSharedAccounts: true }, r = await build({ ...shared, trackingAccount: SOL_MARK });
  if (refused(r)) { shared = {}; r = await build({ trackingAccount: SOL_MARK }); }
  if (refused(r) || solTxBytes(r) > SOL_TX_MAX) {
    const bare = await build(refused(r) ? { useSharedAccounts: true } : shared);
    if (solTxBytes(bare)) r = bare;
  }
  if (!r.ok || !r.json || typeof r.json.swapTransaction !== "string")
    return solDone(502, { error: "jup:swap:" + r.status });
  // ۲۷ سپتامبر — پیش‌تر simulationError خودِ جوپیتر اینجا دور ریخته می‌شد؛
  // یعنی وقتی جوپیتر از قبل می‌دانست این تراکنش شبیه‌سازی‌اش شکست می‌خورد،
  // کلاینت هیچ‌وقت نمی‌فهمید و مستقیم سراغِ کیف‌پول می‌رفت — دقیقاً همان
  // «Request blocked»ی که فانتوم بعداً نشان می‌داد. شکلِ بسته: فقط دو رشته،
  // هرکدام حداکثر ۲۰۰ نویسه — هرگز شیءِ خام/تودرتوی جوپیتر که می‌تواند
  // هرچیزی حمل کند.
  const rawSimErr = r.json.simulationError;
  // undefined (نه null) وقتی نیست — JSON.stringify کلیدِ undefined را حذف
  // می‌کند، پس یک سواپِ سالم دقیقاً همان شکلِ امروز (فقط swapTransaction/
  // lastValidBlockHeight) را بایت‌به‌بایت نگه می‌دارد.
  const simulationError = (rawSimErr && typeof rawSimErr === "object" &&
      typeof rawSimErr.errorCode === "string" && typeof rawSimErr.error === "string")
    ? { errorCode: rawSimErr.errorCode.slice(0, 200), error: rawSimErr.error.slice(0, 200) }
    : undefined;
  // ۲۸ سپتامبر — مورد D: ردیفِ «Network fee» سمتِ کلاینت به همین عدد نیاز
  // دارد (+۵۰۰۰ لَمپورت به‌ازای هر امضا، که کلاینت خودش می‌داند). فقط یک
  // عددِ صحیحِ غیرِمنفی پاس داده می‌شود؛ هرچیزِ دیگر یعنی نداریم.
  const rawPrioFee = r.json.prioritizationFeeLamports;
  const prioritizationFeeLamports = (typeof rawPrioFee === "number" &&
      Number.isFinite(rawPrioFee) && rawPrioFee >= 0)
    ? Math.round(rawPrioFee) : undefined;
  return solDone(200, {
    swapTransaction: r.json.swapTransaction,
    lastValidBlockHeight: r.json.lastValidBlockHeight,
    simulationError,
    prioritizationFeeLamports,
  });
}

// فهرستِ بسته‌ی متدهای مجاز روی /sol/rpc — هرچیزِ دیگر، حتی یک متدِ
// بی‌خطرِ خواندنی، رد می‌شود؛ افزودنِ متدِ تازه یعنی این فهرست دستی عوض شود.
const BASE_RPC_METHODS_ALLOWED = new Set([
  "eth_call", "eth_chainId", "eth_blockNumber", "eth_getBalance", "eth_getCode",
  "eth_estimateGas", "eth_gasPrice", "eth_maxPriorityFeePerGas",
  "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_feeHistory", "eth_getBlockByNumber",
]);
const BASE_RPC_CORS = {
  "access-control-allow-origin": "https://zaexa.com",
  "access-control-allow-methods": "POST,OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

// Public reads only. Never forward upstream headers, error text or credential URLs.
async function baseRpcRoute(request, env) {
  let id = null;
  const done = (status, body, headers = {}) => new Response(JSON.stringify({ jsonrpc: "2.0", id, ...body }), {
    status, headers: { ...BASE_RPC_CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
  const fail = (status, code, message, headers) => done(status, { error: { code, message } }, headers);
  if (!rateOk(request, "baser", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, -32005, "Too many requests", { "retry-after": "60" });
  const origin = request.headers.get("origin");
  if (origin && origin !== "https://zaexa.com") return fail(403, -32600, "Origin not allowed");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: BASE_RPC_CORS });
  if (request.method !== "POST") return fail(405, -32600, "Only POST");
  const parsed = await readJsonBody(request, SOL_RPC_BODY_MAX);
  if (parsed.error) return fail(parsed.error === "body-too-large" ? 413 : 400, -32600, parsed.error);
  const body = parsed.body;
  if (typeof body.id === "string" || (typeof body.id === "number" && Number.isFinite(body.id))) id = body.id;
  if (typeof body.method !== "string" || !BASE_RPC_METHODS_ALLOWED.has(body.method))
    return fail(400, -32601, "Method not allowed");
  if (!Array.isArray(body.params)) return fail(400, -32602, "Invalid params");
  if (!env.BASE_RPC) return fail(503, -32000, "Base RPC unavailable");
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), SOL_RPC_TIMEOUT_MS);
  try {
    const res = await fetch(env.BASE_RPC, {
      method: "POST", headers: { "content-type": "application/json" }, redirect: "manual",
      body: JSON.stringify({ jsonrpc: "2.0", id, method: body.method, params: body.params }), signal: ac.signal,
    });
    if (!res.ok) return fail(502, -32000, "Base RPC unavailable");
    const json = await res.json();
    if (!json || typeof json !== "object" || Array.isArray(json)) return fail(502, -32000, "Invalid RPC response");
    if (json.error) {
      const code = Number.isInteger(json.error.code) ? json.error.code : -32000;
      return done(200, { error: { code, message: "Base RPC request failed" } });
    }
    if (!Object.prototype.hasOwnProperty.call(json, "result")) return fail(502, -32000, "Invalid RPC response");
    const endpoint = new URL(env.BASE_RPC);
    const secrets = [env.BASE_RPC, ...endpoint.pathname.split("/").filter(p => p.length >= 8), ...endpoint.searchParams.values()];
    const resultText = JSON.stringify(json.result);
    if (secrets.some(s => s && resultText.includes(s))) return fail(502, -32000, "Invalid RPC response");
    return done(200, { result: json.result });
  } catch { return fail(502, -32000, "Base RPC unavailable"); }
  finally { clearTimeout(timer); }
}

const SOL_RPC_METHODS_ALLOWED = new Set([
  "getBalance", "getTokenAccountsByOwner", "getSignatureStatuses", "sendTransaction",
  "simulateTransaction", "getAccountInfo", "getTokenLargestAccounts", "getEpochInfo", "getMultipleAccounts",
  "getLatestBlockhash",   // ۳۰ دسامبر: سفارشِ لیمیتِ سولانا تراکنشش را خودِ مرورگر می‌سازد (web/sol-limit.<hash>.js)
]);

// کلیدِ عمومیِ سولانا: base58 که دقیقاً ۳۲ بایت دیکد شود (نه فقط طولِ رشته)
function isSolKey32(s) {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n, zeros = 0;
  for (const c of s) { const i = A.indexOf(c); if (i < 0) return false; n = n * 58n + BigInt(i); }
  for (const c of s) { if (c === "1") zeros++; else break; }
  let len = 0;
  for (let x = n; x > 0n; x >>= 8n) len++;
  return zeros + len === 32;
}

function solRpcParamsOk(method, params) {
  if(method==="getMultipleAccounts")return Array.isArray(params)&&params.length===2&&Array.isArray(params[0])&&params[0].length>0&&params[0].length<=32&&params[0].every(isSolMintStr)&&params[1]?.encoding==="base64"&&Object.keys(params[1]).length===1;
  if(method==="getAccountInfo")return Array.isArray(params)&&params.length===2&&isSolMintStr(params[0])&&["jsonParsed","base64"].includes(params[1]?.encoding)&&Object.keys(params[1]).length===1;
  if(method==="getTokenLargestAccounts")return Array.isArray(params)&&params.length===1&&isSolMintStr(params[0]);
  if(method==="getEpochInfo")return Array.isArray(params)&&params.length===0;
  if(method==="getLatestBlockhash")return Array.isArray(params)&&params.length===1&&!!params[0]&&typeof params[0]==="object"&&params[0].commitment==="confirmed"&&Object.keys(params[0]).length===1;
  if (method === "getBalance") {
    return Array.isArray(params) && params.length >= 1 && isBase58Str(params[0], 32, 44);
  }
  if (method === "getTokenAccountsByOwner") {
    if (!Array.isArray(params) || params.length !== 3) return false;
    const [owner, filt, enc] = params;
    if (!isBase58Str(owner, 32, 44)) return false;
    if (!filt || typeof filt !== "object" || Object.keys(filt).length !== 1) return false;
    const knownProgram = filt.programId === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" ||
      filt.programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
    if (!isSolMintStr(filt.mint) && !knownProgram) return false;
    if (!enc || typeof enc !== "object" || Object.keys(enc).length !== 1 || enc.encoding !== "jsonParsed") return false;
    return true;
  }
  if (method === "getSignatureStatuses") {
    if (!Array.isArray(params) || params.length < 1 || !Array.isArray(params[0])) return false;
    const sigs = params[0];
    if (sigs.length < 1 || sigs.length > 4) return false;
    return sigs.every((s) => isBase58Str(s, 64, 100));
  }
  if (method === "sendTransaction") {
    if (!Array.isArray(params) || params.length !== 2) return false;
    const [tx, opts] = params;
    if (typeof tx !== "string" || tx.length < 1 || tx.length > 1700) return false;
    if (!/^[A-Za-z0-9+/]+=*$/.test(tx)) return false;
    if (!opts || typeof opts !== "object") return false;
    if (opts.encoding !== "base64" || opts.skipPreflight !== false) return false;
    // preflightCommitment فقط "confirmed" (یا نبودنِ کلید برای کلاینت‌های کشِ‌شده)؛ کلیدِ ناشناخته رد می‌شود
    if (Object.keys(opts).some((k) => !["encoding", "skipPreflight", "maxRetries", "preflightCommitment"].includes(k))) return false;
    if (Object.prototype.hasOwnProperty.call(opts, "preflightCommitment") && opts.preflightCommitment !== "confirmed") return false;
    if (!Number.isInteger(opts.maxRetries) || opts.maxRetries < 0 || opts.maxRetries > 5) return false;
    return true;
  }
  // ۲۷ سپتامبر — پیش‌شبیه‌سازیِ کلاینت پیش از رفتن سراغِ کیف‌پول (Phantom
  // «Request blocked» می‌دهد وقتی خودش نتواند شبیه‌سازی کند؛ ما همان کار را
  // زودتر، با شکلِ دقیقِ توصیه‌شده‌ی خودِ فانتوم، انجام می‌دهیم). پارامترها
  // دقیقاً همان شکلی که fetchVerdictSol/worker/verdict_sol.js هم برای
  // simulateTransaction می‌سازد — sigVerify همیشه false، هرگز true.
  if (method === "simulateTransaction") {
    if (!Array.isArray(params) || params.length !== 2) return false;
    const [tx, opts] = params;
    if (typeof tx !== "string" || tx.length < 1 || tx.length > 1700) return false;
    if (!/^[A-Za-z0-9+/]+=*$/.test(tx)) return false;
    if (!opts || typeof opts !== "object") return false;
    // ۱۰ نوامبر — اختیاری: accounts:{encoding:"base64",addresses:[≤۴ کلیدِ ۳۲بایتی]} تا حالتِ بعد از شبیه‌سازیِ
    // حساب‌های خودِ کاربر را برای بررسیِ موجودی بخوانیم؛ هیچ کلیدِ تازه‌ی دیگری مجاز نیست.
    const hasAcc = Object.prototype.hasOwnProperty.call(opts, "accounts");
    if (Object.keys(opts).length !== (hasAcc ? 5 : 4)) return false;
    if (opts.encoding !== "base64") return false;
    if (opts.sigVerify !== false) return false;
    if (opts.replaceRecentBlockhash !== true) return false;
    if (opts.commitment !== "processed") return false;
    if (hasAcc) {
      const a = opts.accounts;
      if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).length !== 2) return false;
      if (a.encoding !== "base64") return false;
      if (!Array.isArray(a.addresses) || a.addresses.length < 1 || a.addresses.length > 4) return false;
      if (!a.addresses.every(isSolKey32)) return false;
    }
    return true;
  }
  return false;
}

/* POST /sol/rpc {method, params} — تک‌تونلِ محدودِ RPCِ سولانا، عبورداده‌شده
   از solRpcsFor(env) (همان SOL_RPC اختصاصی، اگر ست باشد، بعد فهرستِ
   عمومی). فقط چهار متدِ بالا؛ هر پارامترِ دیگری رد می‌شود. اولین اندپوینتی
   که ۲۰۰-JSON برگرداند نتیجه است — نه URL، نه هاست، فقط result/error در
   پاسخ. */
async function solRpcRoute(request, url, env) {
  if (!rateOk(request, "solr", RL_LIMIT, RL_WINDOW_MS))
    return solDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (foreignSite(request)) return solDone(403, { error: "origin-not-allowed" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: SOL_CORS });
  if (request.method !== "POST") return solDone(405, { error: "only POST" });

  const parsed = await readJsonBody(request, SOL_RPC_BODY_MAX);
  if (parsed.error) return solDone(parsed.error === "body-too-large" ? 413 : 400, { error: parsed.error });
  const { method, params } = parsed.body;

  if (typeof method !== "string" || !SOL_RPC_METHODS_ALLOWED.has(method))
    return solDone(400, { error: "method-not-allowed" });
  if (!solRpcParamsOk(method, params)) return solDone(400, { error: "bad-params" });

  const rpcs = solRpcsFor(env);
  let maybeSent = false;   // ۲۲ دسامبر: یک RPC شاید تراکنش را پخش کرده و بعد بی‌جواب مانده؛ خطای RPCِ بعدی دیگر «رد شد» نیست
  for (let i = 0; i < rpcs.length && i < 3; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), SOL_RPC_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(rpcs[i], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ac.signal,
      });
    } catch {
      clearTimeout(timer);
      maybeSent = true;
      continue;
    }
    clearTimeout(timer);
    if (res.status !== 200) { if (res.status >= 500) maybeSent = true; continue; }
    let json;
    try { json = await res.json(); } catch { maybeSent = true; continue; }
    if (!json || typeof json !== "object") { maybeSent = true; continue; }
    if (json.error) {
      if (method === "sendTransaction" && maybeSent) return solDone(502, { error: "rpc:sendTransaction:0" });
      const code = typeof json.error === "object" && typeof json.error.code === "number"
        ? json.error.code : 200;
      // ۲۸ سپتامبر — مورد B: پیش‌تر فقط همین کد برمی‌گشت و کلاینت هیچ‌وقت
      // نمی‌فهمید -32002 (پیش‌شبیه‌سازیِ sendTransaction) از رویِ چه چیزی
      // شکسته. برای sendTransaction/simulateTransaction یک detail بسته هم
      // اضافه می‌شود: err (رشته‌ی JSONِ err، حداکثر ۲۰۰ نویسه) و logs (حداکثر
      // ۵ خطِ آخر، هرکدام حداکثر ۲۰۰ نویسه) — هرگز شیءِ خامِ بالادست، و هیچ
      // URLای در آن‌ها نمی‌ماند (می‌تواند کلیدِ RPC را در query لو بدهد).
      let detail;
      if (method === "sendTransaction" || method === "simulateTransaction") {
        const data = (typeof json.error === "object" && json.error.data &&
          typeof json.error.data === "object") ? json.error.data : {};
        const stripUrls = (s) => String(s).replace(/https?:\/\/\S+/gi, "");
        let errStr = "";
        if (data.err !== undefined) {
          try { errStr = stripUrls(JSON.stringify(data.err)).slice(0, 200); } catch { errStr = ""; }
        }
        const rawLogs = Array.isArray(data.logs) ? data.logs : [];
        const logs = rawLogs.slice(-5).map((l) => stripUrls(String(l)).slice(0, 200));
        detail = { err: errStr, logs };
      }
      return solDone(502, Object.assign({ error: "rpc:" + method + ":" + code }, detail ? { detail } : {}));
    }
    return solDone(200, { result: json.result });
  }
  return solDone(502, { error: "rpc:" + method + ":0" });
}

/* همان سوال، برای سولانا — بدونِ متادیتای GeckoTerminal، چون
   fetchVerdictSol چیزی از قیمت/دسیمال نمی‌خواهد (رفت‌وبرگشتش را جوپیتر با
   quote خودش حساب می‌کند، نه با priceUsd ما).

   ⚠️ cachedVerdict عمداً دست‌نخورده مانده (همان قراردادِ خامِ
   "sell"/"nosell"/null که ogFetchVerdict هم می‌بیند و کارتِ Base هم رویش
   حساب باز کرده) — پس «why» را همین‌جا، بیرونِ آن تابعِ مشترک، از دلِ
   شیءِ برگشتیِ fetchVerdictSol جدا می‌کنیم. هرگز کش نمی‌شود، چون فقط وقتی
   پر می‌شود که computeFn واقعاً اجرا شده باشد (نه از cache hit) و
   cachedVerdict فقط verdictِ sell/nosell را می‌نویسد، نه why را. */
/* ۲۷ سپتامبر — کنترلِ منفیِ فروشنده‌های اخیر، هم‌ردیفِ SN80 روی Base: یک
   شبیه‌سازیِ «nosell» درست است که فقط این آدرس نتوانست بفروشد، ولی زنجیره
   خودش شاهدِ عکسِ آن را دارد اگر ساعتِ گذشته (یا ۲۴ ساعتِ گذشته) فروشنده‌ی
   واقعی دیده باشد. همان بالادستِ GT_ که Base هم می‌زند (fetchBaseTokenPoolsRaw
   با network="solana")، یک تماسِ اضافه به‌ازای هر nosellِ خام — شکستِ آن
   تماس، nosell را دست‌نخورده می‌گذارد، هرگز چیزی اختراع نمی‌کند. */
export const SOL_SELLERS_24_VETO = 10;
export async function solPoolsEmpty(mint,env){
  const r=await fetchBaseTokenPoolsRaw(mint,env,"solana");
  if(!r.ok||!Array.isArray(r.data)||!r.data.length)return null;
  const rows=r.data.filter(p=>[p.relationships?.base_token?.data?.id,p.relationships?.quote_token?.data?.id].includes("solana_"+mint));
  if(!rows.length)return null;
  const values=rows.map(p=>p.attributes?.reserve_in_usd);
  if(values.some(x=>x!=null&&x!==""&&Number.isFinite(Number(x))&&Number(x)>0))return false;
  /* ۲۲ نوامبر (ممیزیِ فیبل، بند ۶) — ذخیره‌ی صفرِ GT شاهدِ خالی‌بودن نیست (خودارجاع است؛ تصمیمِ ثابت)،
     پس برچسبِ «Pool empty» روی سولانا هرگز از این عدد نمی‌آید: صفر → null (نامعلوم). */
  return null;
}
async function solNosellVeto(mint, env) {
  const r = await fetchBaseTokenPoolsRaw(mint, env, "solana");
  if (!r.ok) return null; // GT شکست خورد → nosellِ خام دست‌نخورده می‌ماند
  const h1 = sellersH1Of(r.data);
  if (typeof h1 === "number" && h1 >= SELLERS_H1_VETO) return "sells:recent";
  const h24 = sellers24Of(r.data);
  if (typeof h24 === "number" && h24 >= SOL_SELLERS_24_VETO) return "sells:recent24";
  return null;
}

async function solFetchVerdict(mint, deadlineAt, ctx, env) {
  let why; // فقط computeFn (نه cache hit) آن را پر می‌کند، و فقط وقتی v نهایی null باشد معنا دارد
  /* ۲۹ دسامبر — basis و ret کنارِ خودِ حکم کش می‌شوند (cachedVerdict). پیش از این فقط از محاسبه‌ی تازه می‌آمدند و تا پنج دقیقه
     بعد هر جوابِ همان mint بی‌نشان بود؛ ربات و صفحه‌ی توکن هم بی‌نشان را «شبیه‌سازی شد» می‌خواندند، در حالی که توکن فقط کوت شده
     بود (زنده روی BONK، ۲۸ دسامبر). solBasis: "quote" یا "sim"؛ ورودیِ کشِ بی‌نشان → undefined، و ربات برایش ادعای شبیه‌سازی نمی‌کند. */
  const out = {};
  const v = await cachedVerdict(
    "/v1/solana/" + mint,
    async () => {
      const res = await fetchVerdictSol(mint,
        { deadlineAt, fetchImpl: fetch, rpcs: solRpcsFor(env), jupBase: VD_SOL_JUP_BASE, payer: VD_SOL_PAYER,
          jupKey: jupKeyFor(env) });
      why = res.why;
      if (res.v === "sell") {
        out.solBasis = res.basis === "quote" ? "quote" : "sim";
        if (res.basis === "quote" && typeof res.ret === "number") out.solRet = res.ret;
      }
      return res.v;
    },
    ctx,
    out,
  );
  /* 🔴 وتو *بعدِ* کش هم اعمال می‌شود — یک "nosell"ِ کش‌شده هم باید همین گیت
     را رد کند، دقیقاً همان انضباطِ گاردِ پوششِ Base بالاتر (ogFetchVerdictDetail).
     چون این یک تماسِ GT دیگر است، فقط وقتی v واقعاً "nosell" شد اجرا می‌شود —
     یک "sell"/null هرگز این هزینه را نمی‌پردازد. */
  if (v === "nosell") {
    const vetoWhy = await solNosellVeto(mint, env);
    if (vetoWhy) return { v: null, why: vetoWhy };
    // ۴ اکتبر — تصمیمِ مالک: nosellِ سولانا (حتی empty-pool) هیچ‌جا منتشر نمی‌شود
    return { v: null, why: "sol:unconfirmed" };
  }
  return v === null ? { v: null, why: why || "internal" } : { v, basis: out.solBasis, ret: out.solRet };
}

/* ۱۴ دسامبر — web/index.html یک canonical به /app دارد، ولی Worker همان سند را زیرِ /t/<آدرس>، /exit و
   /exit/<آدرس> هم سرو می‌کند؛ بدونِ این تابع هر صفحه‌ی توکن می‌گفت «canonicalِ من /app است».
   canonical را روی خودِ مسیر می‌گذارد (حروفِ آدرس همان‌طور که در مسیر آمده؛ سولانا حساس به بزرگی/کوچکی)،
   و فقط روی /t/<آدرس> با ?chain=robinhood — همان قاعده‌ی pageChainOf — پرچمِ زنجیره را نگه می‌دارد.
   drop=true (۴۰۴ی توکنِ نامعتبر): تگ برداشته می‌شود، نه اینکه به /app اشاره کند.
   بیرون از Workers (تستِ node) و برای پاسخِ غیرِ HTML/غیرِ ۲۰۰ دست‌نخورده برمی‌گردد. */
function selfCanonical(res, url, drop) {
  if (typeof HTMLRewriter === "undefined") return res;
  if (!res || res.status !== 200) return res;
  if (!/text\/html/i.test(res.headers.get("content-type") || "")) return res;
  let href = null;
  if (!drop) {
    let q = "";
    const tm = /^\/t\/([^/]+)\/?$/.exec(url.pathname);
    if (tm && pageChainOf(tm[1], url.searchParams) === "robinhood") q = "?chain=robinhood";
    href = "https://zaexa.com" + url.pathname + q;
  }
  return new HTMLRewriter()
    .on('link[rel="canonical"]', { element(el) { if (drop) el.remove(); else el.setAttribute("href", href); } })
    .transform(res);
}

/* تگ‌ها را داخل همان HTML می‌نشاند.
   HTMLRewriter جریانی است، پس ۲۹۰KB صفحه در حافظه بافر نمی‌شود.
   ترتیب مهم است: اول تگ‌های ثابتِ صفحه‌ی اصلی (که با data-og علامت خورده‌اند)
   برداشته می‌شوند، بعد تگ‌های این توکن اضافه می‌شود — وگرنه ربات دو og:title
   می‌دید و کدام را برمی‌دارد به خودش بستگی داشت. */
function injectOg(res, url, addr, metaPromise, vdPromise, chain, tfPromise, live = false, bareP = null) {
  if (typeof HTMLRewriter === "undefined") return res;   // بیرون از Workers (تست node)
  if (!res || res.status !== 200) return res;
  const ct = res.headers.get("content-type") || "";
  if (!/text\/html/i.test(ct)) return res;
  // هر خطا → صفحه‌ی بدونِ متنِ سئو، نه صفحه‌ی شکسته؛ نتیجه یک بار حساب می‌شود
  let memo = null;
  /* tokFacts (worker/tokfacts.js): خودش زیرِ مهلتِ OG_BUDGET_MS است و هرگز رد نمی‌شود؛ هر خطا → null */
  const tfP = Promise.resolve(tfPromise || null).catch(() => null);
  const seoOf = (meta, vd, tf) => {
    if (memo) return memo;
    try { memo = tokenSeo(meta, vd, chain, addr, tf); } catch (e) { memo = { sym: null, name: null, facts: null, noindex: false, title: null, desc: null }; }
    return memo;
  };
  return new HTMLRewriter()
    .on("meta[data-og]", { element(el) { el.remove(); } })
    .on("link[data-og]", { element(el) { el.remove(); } })
    .on("head > title", { // نه «title»ِ تنها: لوگوی هدر هم <title> دارد و نامش عنوانِ صفحه می‌شد (۲۹ دسامبر)
      async element(el) {
        // عنوان به verdict نیازی ندارد، ولی باید همان Promise را await کند
        // تا سرِ نخِ زمانی هر دو handler یکی باشد — نه اینکه عنوان زودتر
        // از verdict چاپ شود و بعد head دوباره صبر کند.
        const [meta, vd, tf] = await Promise.all([metaPromise, vdPromise, tfP]);
        el.setInnerContent(seoOf(meta, vd, tf).title || ogTitle(meta, chain, addr), { html: false });
      },
    })
    .on("head", {
      async element(el) {
        const [meta, vd, tf, bare] = await Promise.all([metaPromise, vdPromise, tfP, bareP]);
        // حکم از همان گاردِ صفحه (ogGuarded) — کارت و صفحه یک حرف بزنند
        const { verdict, cause, pool } = ogGuarded(vd, chain);
        const seo = seoOf(meta, vd, tf);
        // برچسبِ زنجیره از همان chainOf(addr) که کالر پاس داده — نه حدسی
        // که اینجا دوباره زده شود. عنوان/توضیحِ مخصوصِ توکن از tokenSeo (۲۶ نوامبر).
        el.append(ogTags(meta, addr, url.origin, verdict, chain, cause, { title: seo.title, desc: seo.desc }, pool), { html: true });
        if (seo.noindex || bare === true) el.append('<meta name="robots" content="noindex,follow">', { html: true });
      },
    })
    // متنِ واقعیِ توکن داخلِ UI مرئی (worker/tokseo.js) — همان meta/verdictِ بالا، بدونِ تماسِ تازه
    .on("h1#tk-sym", {
      async element(el) {
        const [meta, vd, tf] = await Promise.all([metaPromise, vdPromise, tfP]);
        const s = seoOf(meta, vd, tf);
        if (s.sym) el.setInnerContent(s.sym, { html: false });
      },
    })
    .on("#tk-name", {
      async element(el) {
        const [meta, vd, tf] = await Promise.all([metaPromise, vdPromise, tfP]);
        const s = seoOf(meta, vd, tf);
        if (s.name) el.setInnerContent(s.name, { html: false });
      },
    })
    /* ۲۶ نوامبر — چیپِ زنجیره در HTMLِ اولیه: web/index.html سخت‌کد Base است؛ برای سولانا
       همان آیکون و متنی که کلاینت (paintReportNetwork) می‌نشاند از سرور می‌آید. Base دست‌نخورده. */
    .on("#tk-chip", {
      element(el) {
        if (chain === "Robinhood Chain") {
          // ۲۷ نوامبر: همان آیکون و متنی که کلاینت (paintReportNetwork("robinhood")) می‌نشاند
          el.setAttribute("data-chain", "robinhood");
          el.setInnerContent(RH_CHIP_INNER, { html: true });
          return;
        }
        if (chain !== "Solana") return;
        el.setAttribute("data-chain", "solana");
        el.setInnerContent(SOL_CHIP_INNER, { html: true });
      },
    })
    /* ۲۶ نوامبر: هدرِ کارت سمتِ سرور پر می‌شود (همان قالبِ کلاینت: آدرسِ کوتاه + لینکِ explorer با آدرسِ کامل)،
       فقط وقتی جعبه‌ی Token facts هم می‌آید */
    .on("#tk-addr", {
      async element(el) {
        const [meta, vd, tf] = await Promise.all([metaPromise, vdPromise, tfP]);
        if (!tf || !seoOf(meta, vd, tf).facts) return;
        el.setAttribute("href", (chain === "Solana" ? "https://solscan.io/token/" : chain === "Robinhood Chain" ? "https://robinhoodchain.blockscout.com/token/" : "https://basescan.org/token/") + addr);
        el.setAttribute("title", addr);
        el.setInnerContent(addr.slice(0, 6) + "\u2026" + addr.slice(-4), { html: false });
      },
    })
    .on("#tk-facts", {
      async element(el) {
        const [meta, vd, tf] = await Promise.all([metaPromise, vdPromise, tfP]);
        const s = seoOf(meta, vd, tf);
        if (!s.facts) return;
        el.removeAttribute("hidden");
        el.setAttribute("data-addr", addr);
        const pv = live ? pageVd(vd, chain) : null;   // فقط حکمِ زنده؛ ردیفِ ذخیره‌شده (kvOnly) نه
        if (pv) el.setAttribute("data-vd", pv);
        el.setInnerContent(s.facts, { html: true });
      },
    })
    .transform(res);
}

/* =====================================================================
   /og/t/<آدرس>.png — کارتِ پیش‌نمایشِ مخصوصِ توکن (worker/og-token.js)
   =====================================================================
   همان خط‌لوله‌ی صفحه‌ی /t/: متا با ogFetchMetaDetail، verdict با
   ogFetchVerdict و همان مهلتِ OG_BUDGET_MS که از لحظه‌ی رسیدنِ درخواست شروع
   می‌شود — تصویر هرگز بیشتر از صفحه نمی‌گوید. بستهٔ نرخ همان «og»ِ صفحه‌ی
   توکن است (کلید مشترکِ CoinGecko را همین دو مصرف می‌کنند).
   هر خطا → کارتِ عمومی؛ ربات هرگز ۵۰۰ نمی‌بیند. */
const OG_LOGO_TIMEOUT_MS = 1500;
const OG_LOGO_MAX_BYTES = 65536;
const OG_LOGO_OUTCOMES = ["ok", "none", "fetch", "status", "type", "size", "decode"];

/* لوگو → { logo: Uint8Array(68*68*3) | null, why: یکی از OG_LOGO_OUTCOMES }.
   ⚠️ نشانیِ لوگو هرگز لاگ یا بازتاب نمی‌شود (فقط میزبانش می‌توانست). */
async function ogFetchLogo(imageUrl) {
  if (!imageUrl) return { logo: null, why: "none" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), OG_LOGO_TIMEOUT_MS);
  try {
    let r;
    try {
      r = await fetch(imageUrl, {
        cf: { image: { width: 68, height: 68, fit: "cover", format: "baseline-jpeg", background: "#151821", quality: 85 } },
        signal: ac.signal,
      });
    } catch (e) {
      return { logo: null, why: "fetch" };
    }
    if (r.status !== 200) return { logo: null, why: "status" };
    const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "image/jpeg") return { logo: null, why: "type" };
    const cl = Number(r.headers.get("content-length"));
    if (Number.isFinite(cl) && cl > OG_LOGO_MAX_BYTES) return { logo: null, why: "size" };
    let bytes;
    try {
      const chunks = [];
      let n = 0;
      const rd = r.body.getReader();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        n += value.length;
        if (n > OG_LOGO_MAX_BYTES) { try { rd.cancel(); } catch (e) { /* مهم نیست */ } return { logo: null, why: "size" }; }
        chunks.push(value);
      }
      bytes = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) { bytes.set(c, o); o += c.length; }
    } catch (e) {
      return { logo: null, why: "fetch" };
    }
    try {
      return { logo: logoFromJpeg(bytes), why: "ok" };
    } catch (e) {
      return { logo: null, why: e && e.message === "size" ? "size" : "decode" };
    }
  } finally {
    clearTimeout(timer);
  }
}

function ogGenericFallback(request, url) {
  const r = ogImageResponse(new Request(url.origin + "/og.png", { method: request.method === "HEAD" ? "HEAD" : "GET" }));
  const h = new Headers(r.headers);
  h.set("cache-control", "public, max-age=60");
  h.delete("etag");
  return new Response(r.body, { status: 200, headers: h });
}

async function ogTokenRoute(request, url, env, ctx, addr) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  // خزنده‌ی ایندکس کارتِ عمومیِ سایت را می‌گیرد؛ ربات‌های پیش‌نمایش خزنده نیستند و کارتِ زنده‌ی توکن را نگه می‌دارند
  if (isIndexCrawler(request.headers.get("user-agent") || "")) return Response.redirect(new URL("/og.png", url.origin).toString(), 302);
  try {
    const chainKey = chainOf(addr);
    if (!chainKey) return ogGenericFallback(request, url);
    /* ۲۷ نوامبر: ?chain=robinhood را می‌پذیرد (og:image صفحه‌ی توکنِ Robinhood آن را دارد). پیکسلِ نوارِ بالای کارت
       (Base/Solana) از اطلسِ ازپیش‌ساخته می‌آید و نوارِ Robinhood ندارد؛ کشیدنِ آن با برچسبِ «Base» غلط است
       → کارتِ عمومی (همان بازگشتِ همیشگی)، بدونِ هیچ تماسِ GT یا verdict. پرچمِ دیگر نادیده گرفته می‌شود. */
    if (pageChainOf(addr, url.searchParams) === "robinhood") return ogGenericFallback(request, url);
    const store = cacheStore();
    const cacheKey = new Request(url.toString(), { method: "GET" });
    if (store) {
      try {
        const hit = await store.match(cacheKey);
        if (hit) return request.method === "HEAD" ? new Response(null, { status: hit.status, headers: hit.headers }) : hit;
      } catch (e) { /* کش خراب = بی‌کش */ }
    }
    if (!rateOk(request, "og", RL_LIMIT, RL_WINDOW_MS)) return ogGenericFallback(request, url);
    const deadlineAt = Date.now() + OG_BUDGET_MS;
    const { meta, dry } = await ogFetchMetaDetail(addr, env);
    if (!meta || !meta.symbol || !renderable(meta.symbol)) return ogGenericFallback(request, url);
    const chain = chainKey === "solana" ? "Solana" : "Base";
    const [vd, lg] = await Promise.all([
      ogFetchVerdictDetail(addr, meta, deadlineAt, env, ctx, undefined, undefined, dry).catch(() => null),
      ogFetchLogo(meta.imageUrl).catch(() => ({ logo: null, why: "fetch" })),
    ]);
    const { verdict, cause: gCause, pool: gPool } = ogGuarded(vd, chain);   // همان گاردِ صفحه
    const png = await tokenCardPng({
      symbol: meta.symbol, name: meta.name, liquidity: gPool ? null : meta.liquidity, vol24: gPool ? null : meta.vol24,   // استخرِ تقریباً خالی: عددِ کهنه‌ی بالادست نمی‌آید
      verdict, chain, logo: lg.logo, cause: gCause, pool: gPool,
    });
    const res = new Response(request.method === "HEAD" ? null : png, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-length": String(png.length),
        // ۲۲ دسامبر: کارتِ بی‌حکم (مهلت یا ۴۲۹) ۱۵ دقیقه زیرِ همان نشانیِ کارتِ «Sellable» نماند
        "cache-control": verdict ? "public, max-age=900" : "public, max-age=60",
        "access-control-allow-origin": "*",
        "x-zaexa-logo": OG_LOGO_OUTCOMES.includes(lg.why) ? lg.why : "fetch",
      },
    });
    if (store && request.method === "GET") {
      let put = null;
      try { put = Promise.resolve(store.put(cacheKey, res.clone())).catch(() => {}); } catch (e) { /* کش خراب = بی‌کش */ }
      if (put && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    }
    return res;
  } catch (e) {
    return ogGenericFallback(request, url);
  }
}

/* =====================================================================
   /vd/<آدرس> — پروبِ تشخیصیِ verdict، بدونِ کارت
   =====================================================================
   مسئله: یک verdictِ نامعلوم روی کارت بایت‌به‌بایت همان توضیحِ قدیمی است،
   پس «RPC از کار افتاده» با «کد هنوز دیپلوی نشده» با «priceUsd جایی null
   شد» از بیرون هیچ فرقی ندارند — بدونِ این مسیر، فهمیدنِ کدام‌یک، یک حلقه‌ی
   سه‌دقیقه‌ایِ دیپلوی-و-چک می‌خواست.

   ⚠️ همان خط‌لوله‌ی کارت را صدا می‌زند (ogFetchMeta سپس ogFetchVerdict) —
   یک کپیِ دومِ منطقِ verdict نیست؛ اگر بود، این دو می‌توانستند از هم جدا
   بیفتند و همین مسیر هم چیزِ اشتباهی نشان می‌داد.

   بستهٔ (bucket) نرخِ خودش «vd» است، جدا از «og» — کاوش‌کردن با این مسیر
   نباید سهمیه‌ی رندرِ کارتِ واقعی را بخورد. هیچ‌چیزی ثبت یا لاگ نمی‌شود؛
   فقط یک عددِ خام برمی‌گردد.

   ⚠️ برخلافِ /t/ که تا رسیدنِ صفحه‌اش یک mint سولانا را رد می‌کند، /vd/
   همین امروز هر دو زنجیره را جواب می‌دهد — این مسیر کارتی سرو نمی‌کند، فقط
   یک عدد؛ محدودیتِ web/index.html اینجا معنایی ندارد. chainOf همان تصمیمی
   را می‌گیرد که chains.js همه‌جای دیگر هم می‌گیرد. */
const VD_ADDR_RE = EVM_ADDR; // برای هرکسی که هنوز این نام را ایمپورت می‌کند

/* ۲۷ اکتبر — شمارنده‌ی استفاده‌ی بیرونی از /vd. «بیرونی» = درخواستی که از خودِ سایت
   نیامده. خودِ سایت سه نشانه دارد: Origin برابرِ https://zaexa.com، Referer با همان مبدأ،
   یا Sec-Fetch-Site: same-origin. ⚠️ سومی لازم است: سایت Referrer-Policy: no-referrer دارد و
   یک GETِ هم‌مبدأ Origin ندارد، پس fetchِ خودِ اپ (fetchVdVerdict) بدونِ آن بیرونی شمرده می‌شد.
   فقط { blobs:["vd:ext", chain] } نوشته می‌شود — نه IP، نه UA، نه آدرس، نه Referer، نه کشور.
   هرگز پرتاب نمی‌کند و هیچ await/شبکه‌ای ندارد. روی /ev نیست (مسیرِ سرورساید)، پس فهرست‌های /ev دست نمی‌خورند. */
const VD_SITE_ORIGIN = "https://zaexa.com";
function vdIsInternal(request) {
  const h = request.headers;
  if (h.get("origin") === VD_SITE_ORIGIN) return true;
  const ref = h.get("referer");
  if (ref) { try { if (new URL(ref).origin === VD_SITE_ORIGIN) return true; } catch (e) { /* Referer خراب = بیرونی */ } }
  return h.get("sec-fetch-site") === "same-origin";
}
function countVdExternal(request, env, chain) {
  try {
    const ds = env && env.ZX_EV;
    if (!ds || typeof ds.writeDataPoint !== "function") return;
    if (vdIsInternal(request)) return;
    ds.writeDataPoint({ blobs: ["vd:ext", chain], doubles: [1], indexes: ["vd:ext"] });
  } catch (e) { /* شمارنده نباید جواب را بشکند */ }
}

function vdDone(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign(
      { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      extraHeaders),
  });
}

// همان vdDone، برای پاسخِ متنیِ ساده‌ی /report/<...>.txt — content-type متن، نه JSON.
function textDone(status, text, extraHeaders) {
  return new Response(text, {
    status,
    headers: Object.assign({
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    }, extraHeaders),
  });
}

const VD_RPC_PROBE_TIMEOUT_MS = 1500; // سقفِ هر تماسِ تک‌متدی

// سقفِ سختِ کلِ درخواست (همه‌ی اندپوینت‌ها، همه‌ی متدها) — یک نودِ کند نباید
// کلِ /vd/rpc را کند کند؛ هر متدی که تا این لحظه نوبتش نرسیده skip می‌شود،
// نه اینکه بی‌صدا از خروجی بیفتد.
const VD_RPC_PROBE_BUDGET_MS = 4000;

/* GET /vd/rpc — پروبِ تشخیصیِ خودِ اندپوینت‌های RPC سولانا، از کلادفلر،
   حالا به‌صورتِ یک ماتریسِ اندپوینت×متد، نه فقط یک getHealth تنها.
   مسئله‌ای که این تغییر را لازم کرد: getHealth موفق‌بودن به این معنا
   نیست که همان نود متدهایی را هم که مسیرِ verdict واقعاً به آن‌ها نیاز
   دارد جواب می‌دهد — بعضی نودهای عمومی دقیقاً همین متدهای سنگین‌تر را
   عمداً می‌بندند. بدونِ این ماتریس، یک why:"rpc:…" فقط می‌گفت *که* شکست
   خورد، نه کدام تماس — این پروب دقیقاً همان سوال را پیش از نیاز به یک
   deploy-and-guess دیگر جواب می‌دهد.

   فهرستِ متدها از VD_SOL_RPC_METHODS در worker/verdict_sol.js می‌آید —
   دقیقاً همان سه رشته‌ای که fetchVerdictSol صدا می‌زند، نه یک کپیِ دستیِ
   جدا؛ worker/test.mjs با regex روی خودِ کدِ verdict_sol.js می‌سنجد که این
   دو هیچ‌وقت از هم جدا نیفتند. (getTokenAccountsByOwner دیگر عضوِ این
   فهرست نیست — verdict_sol.js دیگر آن را صدا نمی‌زند؛ چکِ «فی‌پیر قبلاً این
   mint را دارد» حالا با یک شبیه‌سازیِ کنترل انجام می‌شود، نه یک lookup.)
   simulateTransaction بدونِ ترکیبِ یک تراکنشِ کامل هیچ راهِ صادقانه‌ای برای
   پروب‌شدن ندارد، پس اصلاً فراخوانی نمی‌شود — ردیفش ok:null با
   skipped:"unprobeable" است، نه یک پاسِ جعلی.

   اندپوینت‌ها موازی امتحان می‌شوند (یک نودِ کند نباید بقیه را منتظر بگذارد)،
   ولی متدهای *داخلِ* یک اندپوینت پشتِ‌سرِهم — همان‌طور که فهرستِ متدها به
   ترتیب صدا زده می‌شوند، تا یک نودِ حساس به نرخ زیرِ فشارِ موازی سه تماس
   قرار نگیرد. VD_RPC_PROBE_BUDGET_MS سقفِ کلِ درخواست است، جدا از سقفِ
   هر تماس؛ هر متدی که مهلتش رسیده باشد اما نوبتش نرسیده skipped:"deadline"
   می‌گیرد.

   خروجی فقط میزبان/نامِ متد/ok/کدِ HTTP/کدِ JSON-RPC/میلی‌ثانیه است — نه
   بدنه، نه URL کامل، نه متنِ خطا.

   ⚠️ اگر env.SOL_RPC ست شده باشد (solRpcsFor بالا)، همان اندپوینتِ
   اختصاصی هم *ردیفِ اول* همین ماتریس است — ولی باز هم فقط با hostname، نه
   URL کامل؛ هیچ استثنایی برای این یک اندپوینت در قاعده‌ی بالا نیست. */
async function diagVerdictRpc(env) {
  const deadlineAt = Date.now() + VD_RPC_PROBE_BUDGET_MS;
  const rpcs = solRpcsFor(env);
  const endpoints = await Promise.all(rpcs.map(async (rpcUrl) => {
    const methods = [];
    for (const m of VD_SOL_RPC_METHODS) {
      if (m === "simulateTransaction") {
        methods.push({ m, ok: null, status: null, code: null, ms: 0, skipped: "unprobeable" });
        continue;
      }
      if (Date.now() >= deadlineAt) {
        methods.push({ m, ok: null, status: null, code: null, ms: 0, skipped: "deadline" });
        continue;
      }
      const row = await probeRpcMethod(fetch, rpcUrl, m, VD_SOL_RPC_PROBE_PARAMS[m], VD_RPC_PROBE_TIMEOUT_MS);
      methods.push(row);
    }
    return { h: new URL(rpcUrl).hostname, methods };
  }));
  return vdDone(200, { endpoints });
}

/* GET /vd/v4/<address> — پروبِ تشخیصیِ ایندکسِ v4: همین حالا اجرایش کن،
   نتیجه را با همان قاعده‌ی storeV4Result ذخیره کن، و بگو چه شد.
   rateOk و متد از قبل در diagVerdict سنجیده شده‌اند (همان سطلِ «vd»)، پس
   اینجا دوباره تکرار نمی‌شود.
   بدونِ ZX_KV: reason="no-kv" و هیچ فراخوانیِ بالادستی اصلاً انجام نمی‌شود —
   نه pools، نه هیچ RPC ای. */
async function diagVerdictV4(url, env) {
  const addr = url.pathname.slice("/vd/v4/".length);
  if (chainOf(addr) !== "base") return vdDone(400, { error: "bad address" });

  const t0 = Date.now();
  const kv = env && env.ZX_KV;
  if (!kv) {
    return vdDone(200, { addr, reason: "no-kv", keys: [], stored: false, complete: false, store: false, ms: Date.now() - t0 });
  }

  /* ?debug=1 — همان گذر، ولی با دو مشاهده‌گر. چرا لازم است: «rpc-down» فقط
     می‌گوید هیچ اندپوینتی جواب نداد، نه اینکه کدام و با چه کدی رد کرد. یک
     اندازه‌گیری از ویندوزِ حسام هم این را نمی‌گوید، چون آن‌جا کدِ ما اجرا
     نمی‌شود. این تنها جایی است که پاسخِ واقعی دیده می‌شود.
     🔴 هیچ URLی بیرون نمی‌رود — فقط hostname، و فقط کدهای عددی. */
  const debug = url.searchParams.get("debug") === "1";
  const diag = debug ? { rpc: [], windows: [] } : null;
  const result = await runV4Index(addr, env, diag);
  const body = {
    addr, reason: result.reason, keys: result.keys, stored: result.stored,
    complete: result.complete, store: true, ms: Date.now() - t0,
  };
  if (result.via) body.via = result.via;
  if (debug) { body.rpc = diag.rpc; body.windows = diag.windows; }
  return vdDone(200, body);
}

/* =====================================================================
   GET /vd/logrpc — ماتریسِ «کدام اندپوینت لاگ می‌دهد»، از داخلِ خودِ Worker
   =====================================================================
   ۲۴ سپتامبر ۲۰۲۶: هر سه‌ی V4_LOG_RPCS از کلادفلر رد کردند و ایندکسِ v4
   بی‌صدا ایستاد. اندازه‌گیری از ویندوزِ حسام یا از کانتینر شاهد نیست (همان
   اندپوینت از WSL جواب می‌دهد و از کلادفلر ۴۰۳)؛ فقط همین‌جا.
   برای هر کاندید (V4_LOG_RPCS + V4_LOG_RPC_CANDIDATES + env.BASE_RPC، بدونِ تکرار):
     head      eth_blockNumber — کنترلِ مثبت: اندپوینت اصلاً زنده است؟
     recent1k  eth_getLogs روی PoolManager، topic=Initialize، ۱۰۰۰ بلاکِ آخر
     old1k     همان، ۱۰۰۰ بلاک حدودِ ۴٫۶ روز عقب‌تر (ایندکس‌کننده پنجره‌ی
               ساختِ استخر را می‌پرسد، نه نوکِ زنجیره را — یک نودِ هرس‌شده
               اولی را می‌دهد و دومی را نه)
     recent10  فقط وقتی recent1k با خطای JSON-RPC رد شد: همان با ۱۰ بلاک —
               تا «سقفِ بازه» از «متد بسته است» جدا شود.
   n = تعدادِ لاگِ برگشتی. عددِ صفر روی recent1k مشکوک است (روی Base در هر
   نیم‌ساعت استخرِ v4 تازه ساخته می‌شود) ولی خودِ این ابزار حکم نمی‌کند.
   🔴 فقط hostname بیرون می‌رود — BASE_RPC کلید را در مسیر دارد. دلیلِ رد
   فقط از کدهای عددی (وضعیتِ HTTP و کدِ JSON-RPC)، هرگز از متنِ پیام.
   🔴 سقفِ زیر‌درخواست: کلادفلرِ رایگان ۵۰ زیر‌درخواست در هر درخواست دارد؛
   بیش از LOGRPC_SUBREQ_CAP هرگز زده نمی‌شود و بقیه skipped:"budget" می‌گیرند.
   هیچ‌چیز در KV نوشته نمی‌شود و ایندکس‌کننده هیچ تغییری نمی‌کند. */
export const LOGRPC_SUBREQ_CAP = 46;
export const LOGRPC_TIMEOUT_MS = 3000;
export const LOGRPC_BUDGET_MS = 20000;
export const LOGRPC_OLD_BACK = 200000; // حدودِ ۴٫۶ روز روی Base (بلاکِ ۲ ثانیه‌ای)
export const LOGRPC_STEPS = Object.freeze(["head", "recent1k", "old1k", "recent10"]);

export function logRpcCandidates(env) {
  const out = [];
  const seen = new Set();
  const add = (u, isEnv) => {
    let h;
    try { h = new URL(u).hostname; } catch (e) { return; }
    const k = isEnv ? "env:" + u : u; // BASE_RPC با کلیدِ خودش جداست حتی اگر میزبانش تکراری باشد
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ url: u, h, env: isEnv });
  };
  for (const u of V4_LOG_RPCS) add(u, false);
  for (const u of V4_LOG_RPC_CANDIDATES) add(u, false);
  const baseRpc = (env && typeof env.BASE_RPC === "string" && env.BASE_RPC) || "";
  if (baseRpc) add(baseRpc, true);
  return out;
}

async function diagLogRpc(env) {
  const deadlineAt = Date.now() + LOGRPC_BUDGET_MS;
  let used = 0;
  const hex = (n) => "0x" + Math.max(0, n).toString(16);

  async function call(rpcUrl, method, params) {
    if (used >= LOGRPC_SUBREQ_CAP) return { skipped: "budget" };
    if (Date.now() >= deadlineAt) return { skipped: "deadline" };
    used++;
    const t0 = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), LOGRPC_TIMEOUT_MS);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ac.signal,
      });
      if (!res || res.status !== 200) return { ok: false, status: res ? res.status : 0, code: null, ms: Date.now() - t0 };
      let body;
      try { body = await res.json(); } catch (e) { return { ok: false, status: 200, code: null, ms: Date.now() - t0, shape: "body" }; }
      if (!body || typeof body !== "object" || body.error) {
        const code = body && body.error && typeof body.error === "object" &&
          typeof body.error.code === "number" ? body.error.code : null;
        return { ok: false, status: 200, code, ms: Date.now() - t0, rpcError: true };
      }
      return { ok: true, status: 200, code: null, ms: Date.now() - t0, result: body.result };
    } catch (e) {
      return { ok: false, status: 0, code: null, ms: Date.now() - t0 };
    } finally {
      clearTimeout(timer);
    }
  }
  const row = (s, r, extra) => r.skipped
    ? { s, ok: null, status: null, code: null, ms: 0, skipped: r.skipped }
    : { s, ok: r.ok, status: r.status, code: r.code, ms: r.ms, ...(extra || {}) };
  const logsRow = (s, r) => {
    if (r.ok && !Array.isArray(r.result)) return { s, ok: false, status: r.status, code: null, ms: r.ms, shape: "not-array" };
    return row(s, r, r.ok ? { n: r.result.length } : null);
  };
  const logParams = (from, to) => [{
    address: V4_POOL_MANAGER, topics: [V4_INITIALIZE_TOPIC], fromBlock: hex(from), toBlock: hex(to),
  }];

  const endpoints = await Promise.all(logRpcCandidates(env).map(async (c) => {
    const steps = [];
    const h0 = await call(c.url, "eth_blockNumber", []);
    let head = null;
    if (h0.ok && typeof h0.result === "string" && /^0x[0-9a-f]+$/i.test(h0.result)) head = parseInt(h0.result, 16);
    steps.push(h0.ok && head === null
      ? { s: "head", ok: false, status: 200, code: null, ms: h0.ms, shape: "not-hex" }
      : row("head", h0));
    if (head === null) {
      for (const s of LOGRPC_STEPS.slice(1)) steps.push({ s, ok: null, status: null, code: null, ms: 0, skipped: "no-head" });
      return { h: c.h, env: c.env, steps };
    }
    const tip = head - 5; // نوکِ زنجیره روی بعضی نودها هنوز لاگ ندارد
    const r1 = await call(c.url, "eth_getLogs", logParams(tip - 1000, tip));
    steps.push(logsRow("recent1k", r1));
    const r2 = await call(c.url, "eth_getLogs", logParams(tip - LOGRPC_OLD_BACK - 1000, tip - LOGRPC_OLD_BACK));
    steps.push(logsRow("old1k", r2));
    if (r1.rpcError) {
      steps.push(logsRow("recent10", await call(c.url, "eth_getLogs", logParams(tip - 10, tip))));
    } else {
      steps.push({ s: "recent10", ok: null, status: null, code: null, ms: 0, skipped: "not-needed" });
    }
    return { h: c.h, env: c.env, steps };
  }));
  return vdDone(200, { endpoints, subreq: { used, cap: LOGRPC_SUBREQ_CAP } });
}

/* حکمِ یک توکن برای هر مصرف‌کننده‌ی غیرِ probe (/vd و بات تلگرام) — یک مسیر،
   نه دو نسخه. آدرس باید پیشتر معتبر باشد؛ chain=null فقط دفاعی است. */
export async function tokenVerdict(addr, env, ctx, deadlineAt, opts) {
  const chain = chainOf(addr);
  if (chain === "solana") {
    /* نماد فقط برای بات خواسته می‌شود (opts.withSymbol) — /vd همان هزینه‌ی
       امروز را می‌دهد. متادیتا هم‌زمان با حکم، نه پشتِ سرش. */
    const want = !!(opts && opts.withSymbol);
    const [r, m] = await Promise.all([
      solFetchVerdict(addr, deadlineAt, ctx, env),
      want ? ogFetchMetaDetail(addr, env).catch(() => ({ meta: null })) : Promise.resolve({ meta: null }),
    ]);
    return { chain, v: r.v, why: r.why, cause: r.cause, basis: r.basis, ret: r.ret,
      symbol: m.meta && m.meta.symbol ? m.meta.symbol : undefined };
  }
  if (chain === "base") {
    const { meta, why: metaWhy, dry } = await ogFetchMetaDetail(addr, env);
    const { v, why, cause, ret, via, pool, light } = await ogFetchVerdictDetail(addr, meta, deadlineAt, env, ctx, metaWhy, undefined, dry);
    return withPoolLabel({ chain, v, why, cause, ret, via, light, symbol: meta && meta.symbol ? meta.symbol : undefined },
      v === "sell" && pool === "near-empty");
  }
  return { chain: null, v: null, why: "internal" };
}

/* ۱۴ اکتبر: پشتیبانِ CMC برای متایی که مبلغِ فروش نمی‌دهد. فقط در گذر، فقط
   Base، فقط با کلید، و فقط وقتی متای فعلی قیمت+decimals ندارد؛ وگرنه ورودی
   همان شیء برمی‌گردد. هرگز پرتاب نمی‌کند. دو چکِ عقل: decimals با متای موجود
   نخواند، یا قیمت بیش از ۳ برابر با قیمتِ استخر فاصله داشته باشد → رد. */
async function cmcMetaFix(addr, metaResult, poolPriceUsd, env) {
  try {
    const pc = currentPace();
    if (pc === null) return metaResult;
    if (chainOf(addr) !== "base") return metaResult;
    const key = cmcKey(env);
    if (!key) return metaResult;
    if (metaResult && metaResult.meta &&
        sellAmountFrom(metaResult.meta.priceUsd, metaResult.meta.decimals) != null) return metaResult;
    pc.cmc.calls++;
    const ac = new AbortController();
    const dl = makeDeadline(ac, OG_TIMEOUT_MS);
    dl.arm(); // در گذر makeDeadline خودش مسلح نمی‌کند
    let json;
    try {
      const r = await fetch(CMC_TOKEN_URL + "?platform=base&address=" + addr.toLowerCase(),
        { headers: { accept: "application/json", "X-CMC_PRO_API_KEY": key }, signal: ac.signal });
      if (!r.ok) return metaResult;
      json = await r.json();
    } finally {
      dl.clear();
    }
    const c = pickCmcMeta(json, addr);
    if (!c) return metaResult;
    pc.cmc.ok++;
    const old = metaResult && metaResult.meta && typeof metaResult.meta === "object" ? metaResult.meta : null;
    if (old && Number.isInteger(old.decimals) && old.decimals !== c.decimals) { pc.cmc.rej++; return metaResult; }
    if (typeof poolPriceUsd === "number" && Number.isFinite(poolPriceUsd) && poolPriceUsd > 0 &&
        (c.priceUsd / poolPriceUsd > 3 || poolPriceUsd / c.priceUsd > 3)) { pc.cmc.rej++; return metaResult; }
    pc.cmc.used++;
    const base = old || { name: null, symbol: null, liquidity: null, vol24: null, imageUrl: null };
    return {
      meta: { ...base, name: base.name || c.name, symbol: base.symbol || c.symbol,
        decimals: c.decimals, priceUsd: c.priceUsd, src: "cmc" },
      why: null,
    };
  } catch (e) {
    return metaResult;
  }
}

async function diagSrc(env) {
  const t0 = Date.now();
  const rest = "networks/base/tokens/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
  const key = (env && typeof env.CG_KEY === "string" && env.CG_KEY) || "";
  const probe = async (url, headers, withCode, strCode) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), OG_TIMEOUT_MS * 2);
    try {
      const r = await fetch(url, { headers, signal: ac.signal });
      const o = { s: r.status };
      if (withCode) {
        let code = null;
        try {
          const j = await r.json();
          const c = j && j.status && j.status.error_code;
          if (typeof c === "number" && Number.isFinite(c)) code = c;
          else if (strCode && typeof c === "string" && c.trim() !== "" && Number.isFinite(Number(c))) code = Number(c);
        } catch (e) { /* بدنه‌ی غیر JSON */ }
        o.code = code;
      }
      return o;
    } catch (e) {
      return withCode ? { s: 0, code: null } : { s: 0 };
    } finally {
      clearTimeout(timer);
    }
  };
  /* رله: relayDownUntil را نه می‌خواند نه می‌نویسد؛ فقط وضعیت، هرگز آدرس */
  const rl = relayCfg(env);
  const relayP = rl ? probe(rl.base + "/gt/" + rest,
    { accept: "application/json", "x-zaexa-relay": rl.key }, false) : Promise.resolve({ s: "unset" });
  const cmcK = cmcKey(env);
  const [cg, gt, ds, relay, cmc] = await Promise.all([
    key ? probe(UPSTREAM_KEYED + "/" + rest, { accept: "application/json", "x-cg-demo-api-key": key }, true).then((o) => { cgUsage(env, "other", o.s); return o; })
        : Promise.resolve({ s: "nokey", code: null }),
    probe(UPSTREAM_FREE + "/" + rest, { accept: "application/json" }, false),
    probe("https://api.dexscreener.com/token-pairs/v1/base/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
      { accept: "application/json" }, false),
    relayP,
    cmcK ? probe(CMC_TOKEN_URL + "?platform=base&address=0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
      { accept: "application/json", "X-CMC_PRO_API_KEY": cmcK }, true, true)
         : Promise.resolve({ s: "unset" }),
  ]);
  return vdDone(200, { cg, gt, ds, relay, cmc, down: cgKeyDownUntil > Date.now(), ms: Date.now() - t0 });
}
async function diagVerdict(request, url, env, ctx) {
  /* همیشه اولین خط، پیش از هر بررسیِ دیگری — همان قاعده‌ای که /gt و /ev
     دارند: یک اسکریپتِ کوبنده نباید حتی شکلِ درخواست را هم مجانی بسنجد. */
  if (!rateOk(request, "vd", RL_LIMIT, RL_WINDOW_MS))
    return vdDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (request.method !== "GET") return vdDone(405, { error: "only GET" });

  const diagnostic = ["/vd/rpc", "/vd/src", "/vd/logrpc"].includes(url.pathname)
    || url.pathname.startsWith("/vd/v4/") || url.searchParams.get("probe") === "1";
  if (diagnostic && (!env?.RUN_KEY || request.headers.get("x-run-key") !== env.RUN_KEY))
    return vdDone(404, { error: "not found" });

  // «rpc» هرگز نمی‌تواند با یک mint واقعی قاطی شود — کوتاه‌ترین SOL_MINT
  // معتبر ۳۲ نویسه‌ی base58 است، «rpc» فقط ۳ نویسه. پس این چک باید پیش از
  // chainOf/parsing بیاید؛ وگرنه این مسیر فقط با ۴۰۰ («bad address») رد
  // می‌شد، نه با پاسخِ خودِ probe. همان سطلِ نرخِ «vd» بالا برایش هم سنجیده
  // شده، پس این مسیر نمی‌تواند سهمیه‌ای جدا از /vd/<mint> بخورد.
  if (url.pathname === "/vd/rpc") return diagVerdictRpc(env);

  /* GET /vd/src — از دیدِ خودِ Worker: کدام منبعِ داده جواب می‌دهد. cgKeyDownUntil
     را نه می‌خواند نه می‌نویسد (همیشه واقعاً کلیددار را امتحان می‌کند). بدنه
     فقط برچسب و عدد است — هرگز URL، مسیر، کوئری یا کلید. */
  if (url.pathname === "/vd/src") return diagSrc(env);

  /* GET /vd/v4/<address> — دقیقاً پیش از پارسِ آدرسِ خودِ /vd/<address> زیر،
     درست مثلِ /vd/rpc بالا؛ وگرنه «v4/<address>» خودش به‌عنوانِ یک آدرسِ
     بدشکل رد می‌شد و هرگز به این تشخیص نمی‌رسید. همان سطلِ نرخِ «vd» (بالای
     همین تابع) را می‌خورد، سطلِ جداگانه ندارد. */
  if (url.pathname.startsWith("/vd/v4/")) return diagVerdictV4(url, env);

  /* GET /vd/logrpc — کدام RPC از *داخلِ کلادفلر* eth_getLogs را جواب می‌دهد.
     همان سطلِ نرخِ «vd» بالا را می‌خورد. */
  if (url.pathname === "/vd/logrpc") return diagLogRpc(env);

  /* GET /vd/passes — رونوشتِ خواندنیِ لاگِ گذر (report:passlog)، فقط برای
     اندازه‌گیری. متد/سطلِ نرخ همین بالای diagVerdict سنجیده شده، دوباره
     تکرار نمی‌شود. بدونِ ZX_KV → passes:[]، نه خطا. */
  if (url.pathname === "/vd/passes") {
    const kv = env && env.ZX_KV;
    const passes = kv ? await readPassLog(kv, url.searchParams.get("chain") === "robinhood" ? RH_PASS_LOG_KEY : PASS_LOG_KEY) : [];
    return vdDone(200, { passes: maskRelayHost(passes, env) });
  }

  /* GET /vd/sitemap — فقط شمارش‌ها (هرگز آدرس) از ۱۶ شاردِ ایندکسِ توکن، برای دیدنِ اثرِ فیلترِ
     سایت‌مپ. همان سطلِ نرخِ «vd» بالا؛ JSON یک ساعت در Cache API می‌ماند. خطای KV → ۵۰۳ بی‌کش. */
  if (url.pathname === "/vd/sitemap") return sitemapStatsResponse(env, ctx);

  /* GET /vd/usage — شمارش‌های درون‌حافظه‌ی همین isolate از درخواست‌های کلیددار (روز UTC ← مسیر ← status). بدونِ کلید/IP؛ ASN فقط شمارشِ ۱۰ تای اول. */
  if (url.pathname === "/vd/usage") return vdDone(200, usageSnapshot());

  const addr = url.pathname.slice("/vd/".length);
  const chain = chainOf(addr);
  if (chain === null) return vdDone(400, { error: "bad address" });
  countVdExternal(request, env, chain); // فقط آدرسِ معتبرِ GETِ غیرِ تشخیصی که به بررسی می‌رسد

  const t0 = Date.now();

  /* Robinhood (فقط با ?chain=robinhood — آدرسِ 0x بین Base و Robinhood مشترک است، پس
     بدونِ پرچم همیشه مسیرِ Base می‌ماند). 🔴 این مرحله هرگز "nosell" نمی‌دهد: فقط
     "sell" یا null با why از RH_VD_WHY. صفر خواندن/نوشتنِ KV؛ فقط "sell" در Cache API. */
  if (pageChainOf(addr, url.searchParams) === "robinhood") {
    const { meta, why: metaWhy } = await ogFetchMetaDetail(addr, env, "robinhood");
    if (!meta) return vdDone(200, { v: null, ms: Date.now() - t0, why: metaWhy || "meta:shape" });
    const lcAddr = addr.toLowerCase();
    const rhOpts = { deadlineAt: t0 + OG_BUDGET_MS, fetchImpl: fetch, env };
    // فقط روی مسیرِ شکست (rh:no-quote) یک تماسِ اضافه: صرافیِ اولِ استخرها پوشش‌داده‌شده است یا نه
    const rhTopDex = async () => {
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), OG_TIMEOUT_MS);
        try {
          const { res: up } = await gtUpstream("networks/robinhood/tokens/" + lcAddr + "/pools?page=1", env, { signal: ac.signal });
          if (!up.ok) return null;
          const id = (await up.json())?.data?.[0]?.relationships?.dex?.data?.id;
          return typeof id === "string" && /^[a-z0-9-]{1,48}$/.test(id) ? id : null;
        } finally { clearTimeout(timer); }
      } catch (e) { return null; }
    };
    const rhFinish = async (r) => {
      if (r.v === null && r.why === "rh:no-quote") {
        const dex = await rhTopDex();
        if (dex && !RH_VD.coveredGtDex.includes(dex)) { r.why = "rh:uncovered"; r.dex = dex; }
      }
      return r;
    };
    if (url.searchParams.get("probe") === "1") {
      const r = await rhFinish(await fetchVerdictRh(addr, meta, rhOpts));
      return vdDone(200, { v: r.v, ms: Date.now() - t0, why: r.why, ret: r.ret, stage: r.stage, rpc: r.rpc, calls: r.calls, dex: r.dex });
    }
    const rhOut = {};
    let rhRes = null;
    const cv = await cachedVerdict("/vd/rh/" + lcAddr, async () => {
      rhRes = await fetchVerdictRh(addr, meta, rhOpts);
      if (rhRes.v === "sell" && typeof rhRes.ret === "number") rhOut.rhRet = rhRes.ret;
      return rhRes.v;
    }, ctx, rhOut);
    if (rhRes) {
      const r = await rhFinish(rhRes);
      return vdDone(200, { v: r.v, ms: Date.now() - t0, why: r.v === null ? r.why : undefined,
        ret: r.v === "sell" && typeof r.ret === "number" ? r.ret : undefined,
        dex: r.v === null ? r.dex : undefined, chain: "robinhood" });
    }
    // ضربه‌ی کش (فقط "sell" کش می‌شود)؛ هر چیزِ دیگر یعنی خودِ کش خراب شد → نامعلوم، هرگز sell حدسی
    if (cv === "sell") {
      return vdDone(200, { v: "sell", ms: Date.now() - t0,
        ret: typeof rhOut.rhRet === "number" ? rhOut.rhRet : undefined, chain: "robinhood" });
    }
    return vdDone(200, { v: null, ms: Date.now() - t0, why: "rh:internal", chain: "robinhood" });
  }
  /* ۲۰ نوامبر — GET /vd/<mint سولانا>?probe=1 (فقط با هدرِ x-run-key = env.RUN_KEY؛
     همان گیتِ diagnostic بالا: بدونِ کلید ۴۰۴ می‌شود پیش از رسیدن به اینجا).
     دقیقاً مثلِ ?probe=1 روی Base: کش را دور می‌زند و حکمِ *خامِ* fetchVerdictSol را
     با یک observer (simOut) برمی‌گرداند — sim/simControl فقط همین‌جا بیرون می‌آیند،
     هرگز در پاسخِ عمومیِ /vd/<mint>. هیچ چیز در کش نوشته نمی‌شود. */
  if (chain === "solana" && url.searchParams.get("probe") === "1") {
    const simOut = {};
    const res = await fetchVerdictSol(addr,
      { deadlineAt: t0 + OG_BUDGET_MS, fetchImpl: fetch, rpcs: solRpcsFor(env), jupBase: VD_SOL_JUP_BASE,
        payer: VD_SOL_PAYER, jupKey: jupKeyFor(env), simOut });
    return vdDone(200, { v: res.v, ms: Date.now() - t0, why: res.why, sim: simOut.sim, simControl: simOut.simControl });
  }
  if (chain === "solana") {
    // «why» فقط وقتی v واقعاً null باشد چیزی غیرِ undefined است؛ JSON.stringify
    // کلیدی با مقدارِ undefined را خودش حذف می‌کند، پس یک sell/nosell همان
    // شکلِ {v,ms} امروز را بایت‌به‌بایت نگه می‌دارد.
    const { v, why, basis, ret, cause } = await tokenVerdict(addr, env, ctx, t0 + OG_BUDGET_MS);
    return vdDone(200, {
      v, ms: Date.now() - t0, why, cause: v === "nosell" ? cause : undefined,
      basis: v === "sell" && basis === "quote" ? "quote" : undefined,
      ret: v === "sell" && typeof ret === "number" ? ret : undefined,
    });
  }
  // چرا با ogFetchMetaDetail: پایین‌تر (شاخه‌ی غیرِ probe) metaWhy لازم است
  // تا وقتی خودِ متادیتا نیامد، دلیلش هم گزارش شود، نه فقط internal حدسی.
  // شاخه‌ی ?probe=1 دست‌نخورده همان meta را می‌گیرد، پس رفتارش عوض نمی‌شود.
  // ?probe=1 — همان سطلِ نرخِ «vd» بالا را می‌خورد (هیچ مسیرِ ارزان‌تری
  // ندارد)، ولی ogFetchVerdict را دور می‌زند: آن تابع از کشِ verdict
  // می‌خواند و در آن می‌نویسد، و یک برخوردِ کش دقیقاً یک verdict بدونِ هیچ
  // جزئیاتِ صرافی‌ای برمی‌گرداند — این ابزار برای همان «کدام صرافی چه
  // گفت» ساخته شده، پس باید مستقیم fetchVerdict را با یک collect تازه صدا
  // بزند، نه از پشتِ کش. هیچ‌چیزی هم در کش نوشته نمی‌شود؛ این یک پروبِ
  // یک‌باره است، نه چیزی که verdictِ بعدیِ همین آدرس را رنگ بزند.
  // ⚠️ اینجا عمداً همچنان verdictِ خامِ fetchVerdict را گزارش می‌کند، نه
  // خروجیِ گیت‌شده‌ی ogFetchVerdict — این یک ابزارِ تشخیصی است، باید نشان
  // بدهد صرافی‌ها واقعاً چه گفتند، نه جوابِ نهایی‌ای که کاربر می‌بیند.
  // covered دقیقاً همان ورودیِ گیت را از بیرون قابلِ‌دیدن می‌کند — کسی روزی
  // این تابع را «تعمیر» نکند تا با /vd هم‌رنگ شود؛ آن هم‌رنگی خودِ این
  // ابزارِ تشخیصی را کور می‌کند.
  if (url.searchParams.get("probe") === "1") {
    const { meta, dry } = await ogFetchMetaDetail(addr, env);
    const collect = [];
    /* 🔴 کلیدهای واقعیِ ذخیره‌شده *باید* اینجا هم داده شوند. بدونشان این
       ابزار دقیقاً همان چیزی را نمی‌بیند که برای دیدنش هست: مسیرِ واقعی
       (ogFetchVerdict) ردیف‌های `real:` را می‌سازد و این‌جا نمی‌ساخت، پس
       خروجی‌اش شبیهِ «کلیدِ واقعی اصلاً پروب نشد» به‌نظر می‌رسید در حالی که
       هیچ‌چیزی درباره‌اش نمی‌گفت. یک ابزارِ تشخیصی که ورودیِ مسیرِ واقعی را
       ندارد، شاهد نیست.
       v4Keys در پاسخ هم می‌آید تا «هیچ کلیدی ذخیره نشده» از «کلید ذخیره شده
       ولی ردیفش ساخته نشد» قابلِ‌تفکیک باشد — این دو از بیرون یک شکل‌اند. */
    const v4Keys = await readV4Keys(addr, env);
    // whyOut هم اینجا داده می‌شود — فقط مشاهده‌گر، دقیقاً همان الگویی که
    // ogFetchVerdictDetail بالاتر برای خواندنِ why/v4Proof دارد؛ فیلدهای
    // افزوده‌ی why/errName زیر همان observer را به بیرون قابلِ‌دیدن می‌کنند.
    const whyOut = {};
    const amtMeta = await dsAmountMeta(addr, meta, env, t0 + OG_BUDGET_MS); // همان مبلغی که مسیرِ واقعی می‌گیرد (ogFetchVerdictDetail)
    const v = await fetchVerdict(addr, amtMeta || meta,
      { deadlineAt: t0 + OG_BUDGET_MS, fetchImpl: fetch, collect, rpcs: baseRpcsFor(env), v4Keys, whyOut });
    // نه قیمت، نه پولی در فهرستِ DexScreener: همان پرسشی که مسیرِ واقعی از زنجیره می‌کند، و جوابش
    const dryPool = dry === true ? (await fetchDrainedPool(addr, { deadlineAt: t0 + OG_BUDGET_MS, fetchImpl: fetch, rpcs: baseRpcsFor(env) }) || "unproven") : undefined;
    const covered = await baseVenueCovered(addr, env);
    return vdDone(200, {
      v, ms: Date.now() - t0, venues: collect, covered, v4Keys: v4Keys.length,
      why: whyOut.why, errName: whyOut.errName,
      // فقط وقتی GeckoTerminal جواب نداده: مبلغ از DexScreener ساخته شد ("ds") یا چرا نشد
      amt: meta && meta.src === "ds" ? (amtMeta ? "ds" : meta.amtUsd == null ? "ds:price" : "ds:decimals") : undefined,
      dry: dryPool,
    });
  }

  // ⚠️ ماژولِ Base (worker/verdict.js) حالا واژه‌نامه‌ی بسته‌ی why دارد
  // (VD_BASE_WHY) — این کلید فقط وقتی v واقعاً null است در پاسخ می‌آید
  // (undefined پایین‌تر با JSON.stringify حذف می‌شود، دقیقاً همان ترفندی که
  // شاخه‌ی سولانا بالاتر هم دارد)، نه اینکه همیشه یک internal حدسی بگوید.
  // cause هم از همان قاعده پیروی می‌کند: فقط وقتی v واقعاً "nosell" است —
  // یک sell/null همان شکلِ امروز را بایت‌به‌بایت نگه می‌دارد.
  // ret هم دقیقاً همین قاعده را دارد، ولی برعکس: فقط کنارِ v==="sell" —
  // چقدر از صد دلارِ فرضی برگشت، نه اینکه فروش رخ داد یا نه؛ nosell/null
  // هرگز ret نمی‌گیرد.
  /* گاردِ انتشار — همان publishGuardRow‌ی گزارش و /pairs.json و بات: /vd هرگز
     nosellِ بدونِ cause اثبات‌شده نمی‌دهد (→ null با cause:unproven). dex اینجا
     در دسترس نیست (tokenVerdict فقط حکم برمی‌گرداند)، پس شاخه‌ی v4 گارد
     عمل نمی‌کند؛ v4-onlyِ اثبات‌نشده را خودِ finalizeBaseNosell قبلاً می‌گیرد. */
  const raw = await tokenVerdict(addr, env, ctx, t0 + OG_BUDGET_MS);
  const { v, why, cause, ret, via, pool } = publishGuardRow(
    withPoolLabel({ v: raw.v, why: raw.why, cause: raw.cause, ret: raw.ret, via: raw.via }, raw.pool === "near-empty"), "base");
  return vdDone(200, {
    v, ms: Date.now() - t0,
    why: v === null ? why : undefined,
    cause: v === "nosell" ? cause : undefined,
    ret: v === "sell" && typeof ret === "number" ? ret : undefined,
    via: v === "sell" && (via === "counter" || via === "pool-key") ? via : undefined,
    pool: v === "sell" && pool === "near-empty" ? "near-empty" : undefined,
  }, raw.light ? { "x-zaexa-vd": raw.light } : undefined);
}

/* =====================================================================
   robots.txt — چه کسی اجازه دارد این سایت را بخواند
   =====================================================================
   ۷ سپتامبر ۲۰۲۶: `zaexa.com/robots.txt` هیچ‌وقت مالِ ما نبود. کلادفلر
   نسخه‌ی «مدیریت‌شده»ی خودش را سرو می‌کرد و آن نسخه ClaudeBot، GPTBot،
   CCBot، Google-Extended، Amazonbot، Applebot-Extended، Bytespider و
   meta-externalagent را با `Disallow: /` می‌بست.

   چرا این برای *این* سایت مهم است و برای خیلی سایت‌ها نیست: کاربرِ Zaexa
   دقیقاً همان کسی است که از یک دستیار می‌پرسد «چطور بفهمم این توکن
   هانی‌پات است؟». اگر دستیارها اجازه‌ی خواندنِ ما را نداشته باشند، آن
   سؤال با ما جواب داده نمی‌شود — بی‌آنکه هیچ‌جا خطایی دیده شود. این یک
   تصمیمِ محصولی است که کسی نگرفته بود، فقط پیش‌فرضِ یک پنل بود.

   ⚠️ سرو کردنش از این‌جا لزوماً نسخه‌ی مدیریت‌شده را کنار نمی‌زند: آن
   قابلیت در سطحِ زون کار می‌کند و ممکن است جلوتر از Worker بنشیند. پس
   بعد از انتشار باید *سنجیده* شود، نه فرض:
     curl -s https://zaexa.com/robots.txt | head -20
   اگر باز هم «Cloudflare Managed content» دیدی، خاموش‌کردنش در داشبورد
   لازم است و این فایل به‌تنهایی کافی نیست.

   `Content-Signal` دو تا را باز می‌گذارد و یکی را نه، و این تفکیک عمدی است:
   • `search=yes` و `ai-input=yes` — خوانده‌شدن و جواب‌داده‌شدن **هدفِ** این
     سایت است. کاربرِ ما همان کسی است که از یک دستیار می‌پرسد «این توکن
     هانی‌پات است؟»؛ نادیدنی‌بودن برای دستیارها یعنی آن سؤال بدونِ ما جواب
     داده شود.
   • `ai-train=no` — چون README همین مخزن صریح می‌گوید «It is not open
     source: no license is granted to copy, modify, or redistribute it»
     (و عمداً هیچ فایل LICENSE‌ای هم ندارد). اجازه‌ی آموزش دادن با آن جمله
     در تناقض بود. تصمیمِ صاحب سایت، ۷ سپتامبر ۲۰۲۶.
   ⚠️ خواندن برای جواب‌دادن با برداشتن برای آموزش یکی نیست؛ این خط همان
   مرز است و نگهبانش در worker/test.mjs پینش می‌کند. */
export const ROBOTS_DISALLOW = Object.freeze([
  "/gt/", "/cg/", "/cmc/", "/vd/", "/sol/", "/base/", "/v4/", "/pnl/", "/ev", "/report/run",
  // ۱۱ نوامبر — فقط خودِ اندپوینتِ داده؛ /exit و /exit/<آدرس> صفحه‌اند و باز می‌مانند (noindex را هدر می‌گوید، پس خزنده باید بتواند آن را ببیند)
  "/exit/holdings",
]);
export const ROBOTS_TXT = [
  "# Zaexa — a DEX aggregator with an exit check. Read us; that is the point.",
  "",
  "User-agent: *",
  "Content-Signal: search=yes,ai-input=yes,ai-train=no",
  "Allow: /",
  // ۹ نوامبر — مسیرهای داده/API صفحه نیستند و گوگل رویشان 4xx گرفت. /api (راهنما) باز می‌ماند.
  ...ROBOTS_DISALLOW.map((p) => "Disallow: " + p),
  "",
  "Sitemap: https://zaexa.com/sitemap.xml",
  "",
].join("\n");

function robotsResponse() {
  return new Response(ROBOTS_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

/* sitemap.xml — چهار صفحه‌ی همیشگی («/»، «/app»، «/pairs» و «/api» (۲۷ اکتبر) — تا ۲۱ سپتامبر
   ۲۰۲۶ هیچ‌جای سایت به /pairs لینک نداشت و اینجا هم نبود، پس هیچ‌کس پیدایش
   نمی‌کرد) به‌علاوه‌ی صفحه‌های
   `/t/<آدرس>` — همان دنباله‌ی بلندِ جست‌وجو («فلان توکن هانی‌پات است؟»،
   «می‌شود فلان را فروخت؟») که سرورساید با عنوان و رقمِ واقعیِ همان توکن
   رندر می‌شود، پس واقعاً قابلِ ایندکس است؛ فقط تا امروز هیچ‌جا فهرست
   نمی‌شد. فهرستِ دستیِ «توکن‌های مهم» دقیقاً همان چیزی است که در این پروژه
   بارها بی‌صدا drift کرده، پس منبعِ توکن‌ها خودِ GeckoTerminal است:
   استخرهای Base به‌ترتیبِ حجمِ ۲۴ساعته، از رویِ همان پراکسیِ کلیددار که
   proxyGt/ogFetchMeta هم به کار می‌برند.

   ⚠️ چرا صفحه‌های ۱ تا ۳ (حداکثر ۶۰ استخر، حداکثر ۳ فراخوانیِ بالادست) و نه
   مثلاً ۵۰۰۰ آدرس: ۵۰۰۰ یعنی ۲۵۰ فراخوانیِ بالادست روی یک کلیدِ مشترک، برای
   فایلی که کراولرها مکرراً دوباره می‌گیرند — دقیقاً همان مصرفی که proxyGt
   برای *کاربر* حل کرده بود را اینجا خودمان بازتولید می‌کردیم. */
const SITEMAP_TOKEN_PAGES = 3;
const SITEMAP_TOKEN_CAP = 50;

/* میزبانِ خصوصیِ کشِ سایت‌مپ — دقیقاً همان تکنیکِ VD_CACHE_HOST بالاتر: هیچ‌جا
   واقعاً درخواست نمی‌رود، فقط کلیدِ Cache API است، و عمداً از میزبانِ واقعیِ
   بالادست جداست تا کلیدش هرگز با یک ورودیِ کشِ /gt برخورد نکند. */
const SITEMAP_REPORT_DAYS = 30;
const SITEMAP_CACHE_HOST = "zaexa-sitemap.internal";
const SITEMAP_CACHE_PATH = "/tokens-base-solana-v2";

/* یک صفحه از networks/base/pools — بدونِ هیچ فرضی روی شکلِ پاسخ. اگر بدنه
   آرایه‌ی data نداشته باشد یعنی «قابلِ استفاده نیست»، دقیقاً هم‌ردیفِ ۴۰۴/۵۰۰:
   کالر باید هر دو را یک‌جور شکست بداند. */
async function fetchSitemapPoolsPage(page, env, network="base") {
  const { res: up } = await gtUpstream("networks/"+network+"/pools?page=" + page, env);
  if (!up.ok) throw new Error("sitemap upstream status " + up.status);
  const body = await up.json();
  if (!body || !Array.isArray(body.data)) throw new Error("sitemap upstream: unusable body");
  return body.data;
}

/* یک ردیفِ استخر → آدرسِ توکنِ پایه، یا null. هر فیلد «نامعتمد» است — از
   بالادستی می‌آید که کنترلش دستِ ما نیست — پس یک ردیفِ عجیب فقط خودش را رد
   می‌کند، نه کل فایل را می‌شکند. */
function sitemapTokenFromPool(row, network="base") {
  try {
    const rawId = row && row.relationships && row.relationships.base_token &&
      row.relationships.base_token.data && row.relationships.base_token.data.id;
    if (typeof rawId !== "string") return null;
    const addr = rawId.replace(new RegExp("^"+network+"_"), "");
    if (chainOf(addr) !== network) return null; // شکلِ دیگر یا زنجیره‌ی دیگر → دور ریخته می‌شود، نه گزارش
    /* 🔴 آدرسِ صفر یک توکن نیست و صفحه‌اش هیچ‌وقت چیزی برای نشان‌دادن ندارد.
       یک سایت‌مپِ واقعی یک بار همین را لیست کرد. newPoolRowToToken در
       worker/report.js از همان روز ردش می‌کند؛ این مسیر جا مانده بود، و
       جاماندنش دیده نمی‌شد چون خروجی‌اش فقط یک آدرسِ اضافه در یک فایلِ XML
       است که هیچ‌کس نمی‌خواندش — تا وقتی یک کراولر بخواند. */
    if (/^0x0{40}$/i.test(addr)) return null;

    // reserve_in_usd گم/غیرِ عددی/۰/منفی → همان «استخری که کسی معامله نمی‌کند»؛
    // Number روی هرکدام از این‌ها (undefined، null، ""، رشته‌ی غیرِ عددی) یا
    // NaN می‌دهد یا ۰، پس یک شرط برای همه کافی است.
    const reserve = Number(row && row.attributes && row.attributes.reserve_in_usd);
    if (!Number.isFinite(reserve) || reserve <= 0) return null;
    /* ۹ نوامبر — صفحه‌ی توکنی که noindex است (tokenNoindex: ذخیره زیرِ حداقلِ
       گزارش) نباید در sitemap باشد؛ گوگل این تناقض را برای ۳۳ صفحه گزارش داد. */
    if (reserve < REPORT_MIN_RESERVE_USD) return null;

    return addr;
  } catch (e) {
    return null;
  }
}

/* فهرستِ نهاییِ آدرس‌ها، به همان ترتیبی که بالادست داد (حجم‌محور)، بدونِ
   تکرار، سقف‌خورده در SITEMAP_TOKEN_CAP. null یعنی «بالادست قابلِ اعتماد
   نبود» — کالر باید دقیقاً مثلِ یک ۵۰۰/پرتاب رفتار کند، نه مثلِ فهرستِ خالی. */
async function buildSitemapTokens(env) {
  const tokens=[],seen=new Set();let succeeded=false,partial=false;
  for(const network of ["base","solana"]){
    let count=0,netOk=false;
    for(let page=1;page<=SITEMAP_TOKEN_PAGES;page++){
      // صفحه‌ی بعدیِ شکست‌خورده هم یعنی فهرستِ ناقص (قبلاً یک روز کش می‌شد)
      let rows;try{rows=await fetchSitemapPoolsPage(page,env,network);succeeded=true;netOk=true;}catch{partial=true;break;}
      for(const row of rows){
        const addr=sitemapTokenFromPool(row,network),key=network=== "base"?addr?.toLowerCase():addr;
        if(!addr||seen.has(key)||count>=SITEMAP_TOKEN_CAP)continue;
        seen.add(key);tokens.push(addr);count++;
      }
    }
    // شبکه‌ای که هیچ صفحه‌ای نداد یعنی فهرست ناقص است — کالر نباید یک روز کش‌اش کند.
    if(!netOk)partial=true;
  }
  Object.defineProperty(tokens,"partial",{value:partial}); // غیرقابل‌شمارش: آرایه همان آرایه‌ی ساده بماند
  return succeeded?tokens:null;
}

function renderSitemapXml(origin, paths, lastmod) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map((p) =>
      "<url><loc>" + origin + p + "</loc><lastmod>" + lastmod + "</lastmod></url>"
    ).join("") +
    "</urlset>"
  );
}

/* 🔴 هرگز شکست را کش نکن، هرگز یک سایت‌مپِ شکسته سرو نکن. «/»، «/app» و
   «/pairs» همیشه اول‌اند، هرچه پیش بیاید. توکن‌ها فقط وقتی اضافه می‌شوند که buildSitemapTokens
   واقعاً یک آرایه بدهد (حتی خالی — یعنی بالادست جواب داد ولی چیزِ قابلِ
   استفاده‌ای نداشت)؛ اگر بالادست پرتاب کرد یا ۲۰۰ نداد یا به چیزِ قابلِ فهم
   parse نشد (null)، دقیقاً همان دو مسیرِ ثابت با عمرِ کوتاه برمی‌گردد تا
   درخواستِ بعدی دوباره تلاش کند — نه یک روز کامل بدونِ صفحه‌های توکن. */
async function sitemapResponse(url, env, ctx) {
  const origin = url.origin;
  const staticPaths = ["/", "/app", "/pairs", "/api"];
  const lastmod = new Date().toISOString().slice(0, 10);

  const store = cacheStore();
  const cacheKey = store ? new Request("https://" + SITEMAP_CACHE_HOST + SITEMAP_CACHE_PATH) : null;
  if (store) {
    try {
      const hit = await store.match(cacheKey);
      if (hit) return hit;
    } catch (e) { /* کش خراب = بی‌کش، نه بی‌سایت‌مپ */ }
  }

  let tokens = null;
  try {
    tokens = await buildSitemapTokens(env);
  } catch (e) {
    tokens = null; // هرگز نباید به اینجا برسد (buildSitemapTokens خودش try/catch دارد)، ولی محافظِ آخر باشد
  }
  const ok = Array.isArray(tokens) && !tokens.partial; // ناقص (یک شبکه بی‌جواب) = عمرِ کوتاه، ولی توکن‌های موجود می‌مانند
  // گزارش: «/report» + هر روزِ ۳۰ روزِ اخیر (امروز به عقب، نه پیش از اولین گزارش).
  const reportPaths = ["/report"];
  for (let i = 0; i < SITEMAP_REPORT_DAYS; i++) {
    const d = addDays(lastmod, -i);
    if (d < REPORT_TEXT_FIRST_DATE) break;
    reportPaths.push("/report/" + d);
  }
  const paths = staticPaths.concat(reportPaths, Array.isArray(tokens) ? tokens.map((a) => "/t/" + a) : []);
  const body = renderSitemapXml(origin, paths, lastmod);

  const headers = {
    "content-type": "application/xml; charset=utf-8",
    // موفق: ۲۴ ساعت، لبه نگهش می‌دارد. ناموفق: عمرِ کوتاه، تا درخواستِ بعدی
    // دوباره امتحان کند — نه یک روزِ کامل با فقط دو URL.
    "cache-control": ok ? "public, max-age=86400" : "public, max-age=300",
  };
  const res = new Response(body, { headers });

  if (ok && store) {
    const stash = new Response(body, { headers });
    const put = store.put(cacheKey, stash);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  }
  return res;
}

/* ۲ دسامبر — sitemap.xml حالا یک «ایندکسِ سایت‌مپ» است:
   • /sitemap-pages.xml = همان سایت‌مپِ قبلی (sitemapResponse بالا، بدونِ تغییر).
   • /sitemap-tokens-<n>.xml (n = ۰..۱۵) = یک شاردِ ایندکسِ توکن (tidx:v1:<n>)؛ هر توکنی که در یک گزارش دیده شده،
     lastmod = تازه‌ترین روزِ گزارشش؛ Robinhood هرگز. دقیقاً یک خواندنِ KV؛ ۲۴ ساعت کش؛
     خطا → ۵۰۳ کوتاه‌عمر و هرگز کش نمی‌شود (نه urlsetِ خالیِ یک‌روزه). */
const SITEMAP_TOK_CACHE_PATH = "/tokens-idx-v2-"; // ۱۴ دسامبر: v2 تا نسخه‌ی فیلترنشده‌ی v1 تا ۲۴ ساعت سرو نشود
const SITEMAP_INDEX_CACHE_PATH = "/index-v2";
const SITEMAP_STATS_CACHE_PATH = "/sitemap-stats-v1";
const SITEMAP_NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

async function sitemapIndexResponse(url, env, ctx) {
  const origin = url.origin;
  const today = new Date().toISOString().slice(0, 10);
  const store = cacheStore();
  const cacheKey = store ? new Request("https://" + SITEMAP_CACHE_HOST + SITEMAP_INDEX_CACHE_PATH) : null;
  if (store) {
    try { const hit = await store.match(cacheKey); if (hit) return hit; } catch (e) { /* کش خراب = بی‌کش */ }
  }
  /* هر شارد یک خواندن؛ شاردِ خالی در فهرست نمی‌آید. هر خطا → فقط sitemap-pages، عمرِ کوتاه، کش‌نشده */
  const kv = env && env.ZX_KV;
  const parts = [];
  let ok = !!kv;
  if (kv) {
    const res = await Promise.all(Array.from({ length: TIDX_SHARDS }, (_, n) => readTokenShardEntries(kv, n).then((e) => e, () => null)));
    res.forEach((e, n) => {
      if (e === null) { ok = false; return; }
      const kept = sitemapKeep(e, today);
      if (kept.length) parts.push({ n, last: kept[0].last });
    });
  }
  const body = '<?xml version="1.0" encoding="UTF-8"?><sitemapindex ' + SITEMAP_NS + ">" +
    "<sitemap><loc>" + origin + "/sitemap-pages.xml</loc><lastmod>" + today + "</lastmod></sitemap>" +
    (ok ? parts.map((x) => "<sitemap><loc>" + origin + "/sitemap-tokens-" + x.n + ".xml</loc><lastmod>" + x.last + "</lastmod></sitemap>").join("") : "") +
    "</sitemapindex>";
  const headers = { "content-type": "application/xml; charset=utf-8", "cache-control": ok ? "public, max-age=86400" : "public, max-age=300" };
  if (ok && store) {
    const put = store.put(cacheKey, new Response(body, { headers }));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
  }
  return new Response(body, { headers });
}

async function sitemapShardResponse(url, env, ctx, n) {
  if (!Number.isInteger(n) || n < 0 || n >= TIDX_SHARDS) return new Response("not found", { status: 404 });
  const origin = url.origin;
  const store = cacheStore();
  const cacheKey = store ? new Request("https://" + SITEMAP_CACHE_HOST + SITEMAP_TOK_CACHE_PATH + n) : null;
  if (store) {
    try { const hit = await store.match(cacheKey); if (hit) return hit; } catch (e) { /* کش خراب = بی‌کش */ }
  }
  let entries;
  try {
    const kv = env && env.ZX_KV;
    if (!kv) throw new Error("no-kv");
    entries = sitemapKeep(await readTokenShardEntries(kv, n), new Date().toISOString().slice(0, 10));
  } catch (e) {
    return new Response("sitemap temporarily unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "300" } });
  }
  const body = '<?xml version="1.0" encoding="UTF-8"?><urlset ' + SITEMAP_NS + ">" +
    entries.map((t) => "<url><loc>" + origin + "/t/" + t.addr + "</loc><lastmod>" + t.last + "</lastmod></url>").join("") + "</urlset>";
  const good = entries.length > 0; // شاردِ خالی (قانونی ولی بی‌اثر) کش‌ِ یک‌روزه نمی‌گیرد
  const headers = { "content-type": "application/xml; charset=utf-8", "cache-control": good ? "public, max-age=86400" : "public, max-age=300" };
  if (good && store) {
    const put = store.put(cacheKey, new Response(body, { headers }));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
  }
  return new Response(body, { headers });
}

/* GET /vd/sitemap — فقط شمارش (۱۶ خواندنِ KV، یک ساعت کش). هرگز آدرس یا کلیدِ توکن در بدنه نیست. */
async function sitemapStatsResponse(env, ctx) {
  const store = cacheStore();
  const cacheKey = store ? new Request("https://" + SITEMAP_CACHE_HOST + SITEMAP_STATS_CACHE_PATH) : null;
  if (store) {
    try { const hit = await store.match(cacheKey); if (hit) return hit; } catch (e) { /* کش خراب = بی‌کش */ }
  }
  const kv = env && env.ZX_KV;
  let shards;
  try {
    if (!kv) throw new Error("no-kv");
    shards = await Promise.all(Array.from({ length: TIDX_SHARDS }, (_, n) => readTokenShardEntries(kv, n)));
  } catch (e) {
    return vdDone(503, { error: "unavailable" }, { "retry-after": "300" });
  }
  const today = new Date().toISOString().slice(0, 10);
  const from = (k) => addDays(today, -k);
  const st = { total: 0, days1: 0, days2plus: 0, last3: 0, last7: 0, last14: 0, keptByRule: 0, keptAfterCap: 0, perShard: [],
    rule: { minDays: SITEMAP_MIN_DAYS, freshDays: SITEMAP_FRESH_DAYS, shardKeep: SITEMAP_SHARD_KEEP } };
  for (const entries of shards) {
    for (const e of entries) {
      st.total++;
      if (e.days >= 2) st.days2plus++; else st.days1++;
      if (e.last >= from(3)) st.last3++;
      if (e.last >= from(7)) st.last7++;
      if (e.last >= from(14)) st.last14++;
      if (e.days >= SITEMAP_MIN_DAYS || e.last >= from(SITEMAP_FRESH_DAYS)) st.keptByRule++;
    }
    const kept = sitemapKeep(entries, today).length;
    st.keptAfterCap += kept;
    st.perShard.push(kept);
  }
  const res = vdDone(200, st, { "cache-control": "public, max-age=3600" });
  if (store) {
    const put = store.put(cacheKey, res.clone());
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
  }
  return res;
}

/* =====================================================================
   /report/<...>.json و /pairs.json — دو نمای همان یک انبار
   =====================================================================
   worker/report.js تصمیم می‌گیرد سند چه شکلی است؛ اینجا فقط مسیر و سقفِ
   کش و رفتارِ «بدونِ KV نشکن» هستند. هر سه مسیر بستهٔ نرخِ خودشان را دارند
   («report»، جدا از ev/gt/vd/og) تا کاوش روی این سه سهمیهٔ بقیه را نخورد. */

/* ۲۱ دسامبر: «نتوانستیم بخوانیم» ≠ «امروز چیزی بررسی نشد». سندِ خالیِ حاصل از پرتابِ KV یا JSONِ خراب
   در این WeakSet علامت می‌خورد تا مسیرها ۵۰۳/no-store بدهند و یک خطای گذرا یک روز در کش نماند.
   (کلیدِ غایب همان سندِ خالیِ واقعی است و علامت نمی‌خورد.) */
const REPORT_UNREAD = new WeakSet();
function reportDocUnread(doc) { return !!doc && REPORT_UNREAD.has(doc); }
function unreadReportDoc(dateStr) { const d = emptyReportDoc(dateStr); REPORT_UNREAD.add(d); return d; }

async function reportDocFor(env, dateStr) {
  const kv = env && env.ZX_KV;
  if (!kv) return emptyReportDoc(dateStr); // بایندینگ نبود → سایت نباید بشکند، فقط سندِ خالی
  try {
    const raw = await kv.get(reportKey(dateStr));
    if (typeof raw !== "string") return emptyReportDoc(dateStr);
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows)) return unreadReportDoc(dateStr);
    // گاردِ زمانِ انتشار (publishGuardRow در worker/report.js) — انبار دست نمی‌خورد.
    return { ...parsed, rows: parsed.rows.map((r) => publishGuardRow(r, undefined)) };
  } catch (e) {
    // 🔴 خواندنِ KV پرتاب کرد یا JSON خراب بود — سندِ خالی (هرگز ۵۰۰)، ولی علامت‌خورده
    return unreadReportDoc(dateStr);
  }
}

/* پیوستِ follow/recheck در زمانِ خواندن — حلقه‌ی pairs:base:latest فقط یک
   بار نوشته می‌شود و هرگز follow (یک ساعت بعد، فقط در سندِ روزانه) یا
   recheck (رِی‌چکِ ردیفِ نامعلوم، همان‌جا) نمی‌گیرد. این تابع خودِ حلقه را
   دست‌نخورده می‌گذارد و فقط در پاسخ این دو کلید را از سندِ روزانه قرض
   می‌گیرد — روزِ تازه‌تر (UTC) برنده وقتی چند سند همان آدرس را دارند.
   reportDocFor هرگز پرتاب نمی‌کند و هر شکستِ خواندن/پارس را به
   سندِ خالی تخت می‌کند، پس هر شکست اینجا فقط یعنی «چیزی برای قرض‌گرفتن
   نیست»، نه شکستِ کل تابع — ردیف‌های حلقه همان می‌مانند که بودند.
   ۲۹ دسامبر — سندِ *هر روزی که حلقه پوشش می‌دهد*، نه فقط امروز و دیروز: حلقه ۲۰۰ ردیف است و عقب‌تر می‌رود، پس هر شب سرِ ۰۰:۰۰ UTC
   نشانِ «pool-empty» از ردیف‌های پریروز می‌افتاد و استخری که خودمان خالی دیده بودیم دوباره سبز می‌شد (۲۸ دسامبر: ۵۸ ردیف در
   آستانه‌ی نیمه‌شب). ردیفِ قدیمی‌تر از PAIRS_DOC_DAYS روز از فهرست می‌افتد، چون نمی‌خوانیم بعدش چه شده؛ ردیفِ بی‌زمان می‌ماند. */
export const PAIRS_DOC_DAYS = 7;
async function pairsRowsFor(env, chain) {
  // سولانا مسیرِ جدایی دارد (سندهای روزانه، نه حلقه‌ی base) — مسیرِ Base
  // زیر همان‌طور که بود دست‌نخورده می‌ماند.
  if (chain === "solana") return pairsRowsForSolana(env);
  const kv = env && env.ZX_KV;
  if (!kv) return [];
  let ringRows;
  try {
    const raw = await kv.get(PAIRS_KEY_BASE);
    if (typeof raw !== "string") return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;   // ۲۱ دسامبر: حلقه‌ی خراب = ناخوانا (۵۰۳)، نه «جفتِ تازه‌ای نیست»
    ringRows = parsed.map((r) => publishGuardRow(r, "base"));
  } catch (e) {
    return null;
  }

  const nowMs = Date.now();
  const daysAgo = (n) => utcDateOf(nowMs - n * 86400000);
  const dayOf = (r) => { const t = r ? Date.parse(r.checkedAt) : NaN; return Number.isNaN(t) ? null : utcDateOf(t); };
  ringRows = ringRows.filter((r) => { const d = dayOf(r); return d === null || d >= daysAgo(PAIRS_DOC_DAYS - 1); });
  // امروز و دیروز همیشه؛ عقب‌تر فقط تا قدیمی‌ترین ردیف — حلقه‌ی دوروزه همان سه خواندنِ KV می‌ماند
  const oldest = ringRows.reduce((min, r) => { const d = dayOf(r); return d !== null && d < min ? d : min; }, daysAgo(1));
  const dates = Array.from({ length: PAIRS_DOC_DAYS }, (_, n) => daysAgo(n)).filter((d) => d >= oldest);
  const docs = await Promise.all(dates.map((d) => reportDocFor(env, d)));

  // نقشه‌ی آدرس → ردیفِ سندِ روزانه — قدیمی‌ترین روز اول، پس روزِ تازه‌تر
  // (اگر همان آدرس را داشته باشد) برنده می‌شود.
  const byAddr = new Map();
  for (const doc of docs.reverse()) {
    for (const r of (doc && Array.isArray(doc.rows) ? doc.rows : [])) {
      if (r && typeof r.address === "string") byAddr.set(r.address, r);
    }
  }
  if (byAddr.size === 0) return ringRows;

  return ringRows.map((ringRow) => {
    if (!ringRow || typeof ringRow.address !== "string" || !byAddr.has(ringRow.address)) return ringRow;
    const docRow = byAddr.get(ringRow.address);
    // 🔴 همیشه یک کپی — هیچ کلیدِ دیگری از ringRow عوض نمی‌شود، هیچ کلیدِ
    // دیگری از docRow قرض گرفته نمی‌شود.
    const out = { ...ringRow };

    const follow = followForRow(ringRow.v, docRow.follow);
    if (follow !== undefined && typeof docRow.followAt === "string" &&
        !Number.isNaN(Date.parse(docRow.followAt))) {
      out.follow = follow;
      out.followAt = docRow.followAt;
    }

    const recheck = recheckForRow(ringRow.v, docRow.recheck);
    if (recheck !== undefined && typeof docRow.recheckAt === "string" &&
        !Number.isNaN(Date.parse(docRow.recheckAt))) {
      out.recheck = recheck;
      out.recheckAt = docRow.recheckAt;
      if (recheck === "nosell") {
        const recheckCause = causeForRow("nosell", docRow.recheckCause);
        if (recheckCause !== undefined) out.recheckCause = recheckCause;
      }
    }

    return out;
  });
}

/* ردیف‌های سولانا برای /pairs.json?chain=solana — بر خلافِ Base هیچ حلقه‌ی
   جداگانه‌ای برای سولانا نداریم، پس مستقیماً از همان دو سندِ روزانه
   (امروز و دیروز UTC) می‌خوانیم، همان دو reportDocFor بالا. فقط ردیف‌هایی
   با chain === "solana" و آدرسِ رشته‌ای برداشته می‌شوند؛ یکتاسازی بر
   اساسِ آدرس با برنده‌بودنِ امروز (دیروز اول نوشته می‌شود، امروز رویش
   می‌نشیند)، سپس مرتب‌سازیِ نزولی بر اساسِ checkedAt — ردیف‌هایی که
   checkedAt قابلِ‌پارس ندارند آخر صف می‌روند، نه اول یا وسط. سقف همان
   REPORT_PAIRS_CAP است که حلقه‌ی Base هم دارد. هر ردیفِ خروجی یک کپیِ
   دست‌نخورده است — هیچ کلیدی افزوده/کم نمی‌شود، برخلافِ پیوستِ follow/
   recheck که فقط برای Base معنا دارد. */
async function pairsRowsForSolana(env) {
  const kv = env && env.ZX_KV;
  if (!kv) return [];

  const nowMs = Date.now();
  const todayStr = utcDateOf(nowMs);
  const yesterdayStr = utcDateOf(nowMs - 86400000);
  const [todayDoc, yesterdayDoc] = await Promise.all([
    reportDocFor(env, todayStr),
    reportDocFor(env, yesterdayStr),
  ]);
  if (reportDocUnread(todayDoc) || reportDocUnread(yesterdayDoc)) return null;   // ۲۱ دسامبر: فهرستِ ناقص ۵ دقیقه کش نشود

  const byAddr = new Map();
  for (const r of (yesterdayDoc && Array.isArray(yesterdayDoc.rows) ? yesterdayDoc.rows : [])) {
    if (r && r.chain === "solana" && typeof r.address === "string") byAddr.set(r.address, r);
  }
  for (const r of (todayDoc && Array.isArray(todayDoc.rows) ? todayDoc.rows : [])) {
    if (r && r.chain === "solana" && typeof r.address === "string") byAddr.set(r.address, r);
  }

  const rows = Array.from(byAddr.values());
  rows.sort((a, b) => {
    const at = Date.parse(a && a.checkedAt);
    const bt = Date.parse(b && b.checkedAt);
    const aOk = !Number.isNaN(at);
    const bOk = !Number.isNaN(bt);
    if (aOk && bOk) return bt - at;
    if (aOk) return -1; // فقط a قابلِ‌پارس است → a جلوتر
    if (bOk) return 1;  // فقط b قابلِ‌پارس است → b جلوتر
    return 0;            // هیچ‌کدام قابلِ‌پارس نیستند → ترتیبِ نسبی دست‌نخورده
  });

  return rows.slice(0, REPORT_PAIRS_CAP).map((r) => ({ ...r }));
}

/* 🔴 هدرهای امنیتیِ صفحه‌ی HTMLِ گزارش — عیناً همان مقدارهای بلوکِ `/*`
   در web/_headers. خودِ فایلِ _headers فقط روی فایل‌های ثابتِ سرو‌شده از
   _site اعمال می‌شود، نه روی پاسخی که Worker می‌سازد؛ پس همان‌ها را اینجا
   یک‌بار تعریف می‌کنیم. تستِ worker/test.mjs خودِ _headers را می‌خواند و
   برابری را می‌سنجد — اگر یکی را عوض کردی، آن یکی را هم عوض کن. */
const REPORT_PAGE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; worker-src 'self' blob:; frame-src https://verify.walletconnect.org https://verify.walletconnect.com; base-uri 'self'; object-src 'none'; form-action 'none'; frame-ancestors 'none'";
const REPORT_PAGE_SEC_HEADERS = Object.freeze({
  "content-security-policy": REPORT_PAGE_CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
});

function reportHtmlDone(status, html, extraHeaders, method) {
  return new Response(method === "HEAD" ? null : html, {
    status,
    headers: Object.assign(
      { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      REPORT_PAGE_SEC_HEADERS, extraHeaders),
  });
}

/* GET /api و /api/ (و HEAD) — راهنمای عمومیِ /vd؛ worker/api_page.js. همان سطلِ «report»
   و همان سرصفحه‌های امنیتیِ صفحه‌ی گزارش؛ سقفِ نرخِ نمایش‌داده‌شده از همین RL_LIMIT/RL_WINDOW_MS. */
function apiPageRoute(request) {
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return reportHtmlDone(429, "too many requests\n", { "content-type": "text/plain; charset=utf-8", "retry-after": "60" }, "GET");
  if (request.method !== "GET" && request.method !== "HEAD")
    return reportHtmlDone(405, "only GET or HEAD\n", { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" }, "GET");
  return reportHtmlDone(200, renderApiPage({ limit: RL_LIMIT, windowMs: RL_WINDOW_MS }),
    { "cache-control": "public, max-age=3600" }, request.method);
}

/* GET /report و GET /report/<YYYY-MM-DD> (بدونِ پسوند) — صفحه‌ی HTML.
   هر ردیف فقط از reportDocFor می‌آید (publishGuardRow روی همه‌ی ردیف‌ها
   زده شده)؛ هیچ مسیرِ دیگری به KV نیست. روزهای پیش از REPORT_TEXT_FIRST_DATE
   هرگز خوانده نمی‌شوند (ردیف‌های nosellِ نادرستِ قدیمی) — ۴۰۴ با noindex. */
async function reportPageRoute(request, url, env) {
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return reportHtmlDone(429, "too many requests\n", { "content-type": "text/plain; charset=utf-8", "retry-after": "60" }, "GET");
  if (request.method !== "GET" && request.method !== "HEAD")
    return reportHtmlDone(405, "only GET or HEAD\n", { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" }, "GET");
  const method = request.method;

  const today = utcDateOf(Date.now());
  const rest = url.pathname.slice("/report".length).replace(/^\//, "");
  const date = rest === "" ? today : rest;
  const notFoundHeaders = { "cache-control": "public, max-age=300" };
  if (!REPORT_DATE_RE.test(date) || !isRealDate(date))
    return reportHtmlDone(404, renderReportNotFound("That is not a valid report date."), notFoundHeaders, method);
  if (date > today)
    return reportHtmlDone(404, renderReportNotFound("There is no report for a date that has not happened yet."), notFoundHeaders, method);

  // 🔴 روزِ پیش از اولین گزارش: ۴۰۴ (همان صفحه‌ی ۴۰۴، با noindex) — صفحه‌ی خالی در گوگل نمی‌ماند؛ بدونِ هیچ خواندنی از KV.
  if (date < REPORT_TEXT_FIRST_DATE)
    return reportHtmlDone(404, renderReportNotFound("There is no report for a date before the first report."), { "cache-control": "public, max-age=86400" }, method);

  // حداکثر ۱۴ روزِ منتهی به همین روز، فقط روزهای >= اولین گزارش (ستونِ پیش از آن هرگز نمی‌آید)؛ موازی.
  const dates = [];
  for (let i = REPORT_HISTORY_DAYS - 1; i >= 0; i--) {
    const d = addDays(date, -i);
    if (d >= REPORT_TEXT_FIRST_DATE) dates.push(d);
  }
  const rhWanted = date >= REPORT_RH_FIRST_DATE;
  const [docs, rhRows] = await Promise.all([
    Promise.all(dates.map((d) => reportDocFor(env, d))),
    rhWanted ? rhReportRows(env, date) : undefined,
  ]);
  // ۲۱ دسامبر: سندِ همین روز خوانده نشد → ۵۰۳ بی‌کش، نه صفحه‌ی «هیچ توکنی» که یک روز کش می‌شد
  if (reportDocUnread(docs[dates.length - 1]))
    return reportHtmlDone(503, renderReportNotFound("This report could not be loaded right now. Please try again in a minute."), { "cache-control": "no-store" }, method);
  const someUnread = docs.some(reportDocUnread);
  const history = dates.map((d, i) => dayCounts(d, docs[i].rows));
  const rows = docs[dates.length - 1].rows;

  const html = renderReportPage({ date, today, firstDate: REPORT_TEXT_FIRST_DATE, rows, history, rhRows });
  const live = date >= today;
  // سندِ Robinhood خوانده نشد → صفحه‌ی ناقص نباید یک روز در کش بماند
  return reportHtmlDone(200, html, { "cache-control": rhRows === null || someUnread ? "no-store" : live ? "public, max-age=300" : "public, max-age=86400" }, method);
}

/* ردیف‌های Robinhood برای صفحه‌ی HTML — [] یعنی سندی برای این روز نیست؛ null یعنی نتوانستیم بخوانیم (هرگز صفر نمایش داده نمی‌شود). */
async function rhReportRows(env, dateStr) {
  const kv = env && env.ZX_KV;
  if (!kv) return null;
  try {
    const raw = await kv.get(rhReportKey(dateStr));
    if (raw === null || raw === undefined) return [];
    const doc = JSON.parse(raw);
    return doc && Array.isArray(doc.rows) ? doc.rows.map(publishRhRow) : null;
  } catch (e) { return null; }
}

/* GET /report/robinhood/<تاریخ>.json و /report/robinhood/today.json — سندِ جدای Robinhood (بدونِ UI).
   هم‌عمرِ کشِ reportRoute؛ noindex؛ ردیف‌ها از publishRhRow می‌گذرند (nosell هرگز نشان داده نمی‌شود). */
async function reportRhRoute(request, url, env) {
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return vdDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (request.method !== "GET") return vdDone(405, { error: "only GET" });

  const rest = url.pathname.slice("/report/robinhood/".length);
  if (!rest.endsWith(".json")) return vdDone(400, { error: "bad date" });
  const datePart = rest.slice(0, -".json".length);
  const isToday = datePart === "today";
  if (!isToday && !REPORT_DATE_RE.test(datePart)) return vdDone(400, { error: "bad date" });

  const dateStr = isToday ? utcDateOf(Date.now()) : datePart;
  let doc = emptyRhDoc(dateStr);
  const kv = env && env.ZX_KV;
  if (kv) {
    try {
      const raw = await kv.get(rhReportKey(dateStr));
      const parsed = typeof raw === "string" ? JSON.parse(raw) : null;
      if (parsed && Array.isArray(parsed.rows)) doc = { ...parsed, rows: parsed.rows.map(publishRhRow) };
      else if (typeof raw === "string") throw new Error("shape");
    } catch (e) {   // ۲۲ دسامبر: همان قاعده‌ی reportDocFor — ناخوانا سندِ خالیِ یک‌روزه نیست
      return vdDone(503, { error: "report store unreadable" }, { "cache-control": "no-store" });
    }
  }
  const live = dateStr >= utcDateOf(Date.now());
  return vdDone(200, { ...doc, store: !!kv },
    { "cache-control": live ? "public, max-age=300" : "public, max-age=86400", "x-robots-tag": "noindex" });
}

async function reportRoute(request, url, env) {
  // همیشه اولین خط — همان قاعده‌ای که /ev و /gt و /vd دارند.
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return vdDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (request.method !== "GET") return vdDone(405, { error: "only GET" });

  const rest = url.pathname.slice("/report/".length);
  const isToday = rest === "today.json";
  const datePart = rest.endsWith(".json") ? rest.slice(0, -".json".length) : rest;
  if (!isToday && !REPORT_DATE_RE.test(datePart)) return vdDone(400, { error: "bad date" });

  const dateStr = isToday ? utcDateOf(Date.now()) : datePart;
  const doc = await reportDocFor(env, dateStr);
  if (reportDocUnread(doc)) return vdDone(503, { error: "report store unreadable" }, { "cache-control": "no-store" });
  const live = dateStr >= utcDateOf(Date.now());
  // امروز زود عوض می‌شود (اجرای ساعتی بعدی)، روزِ گذشته دیگر هرگز عوض
  // نمی‌شود — عمرِ کش هم همین تفاوت را باید نشان بدهد. تاریخِ صریحِ امروز هم
  // مثل today.json همین رفتار را می‌گیرد.
  const cacheControl = live ? "public, max-age=300" : "public, max-age=86400";
  // 🔴 store فقط از بیرون دیده می‌شود، هرگز در KV نمی‌نشیند — یک بایندینگِ
  // بسته‌شده-ولی-خالی و یک ZX_KV کاملاً غایب امروز پاسخِ یکسان می‌دهند، و از
  // بیرون هیچ راهی برای فرق‌گذاشتنشان نیست. rows:[] با store:true یعنی
  // «هنوز چیزی جمع نشده»؛ با store:false یعنی «خودِ بایندینگ هرگز نرسید».
  return vdDone(200, { ...doc, store: !!(env && env.ZX_KV) }, { "cache-control": cacheControl });
}

/* GET /report/<...>.txt — همان انبار، نمای متنِ ساده برای پُستِ عمومی.
   🔴 عمداً reportDocFor را دوباره به‌کار نمی‌گیرد: آن تابع «نبودِ بایندینگ»،
   «پرتاب» و «کلیدِ غایب» را همه در یک سندِ خالی تخت می‌کند — دقیقاً همان
   قاطی‌کردنی که این مسیر نباید بکند (بدونِ KV باید ۵۰۳ بدهد، نه یک متنِ
   خالیِ ۲۰۰). */
async function reportTextRoute(request, url, env) {
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return textDone(429, "too many requests\n", { "retry-after": "60" });
  if (request.method !== "GET") return textDone(405, "only GET\n");

  const rest = url.pathname.slice("/report/".length);
  const isToday = rest === "today.txt";
  const datePart = rest.endsWith(".txt") ? rest.slice(0, -".txt".length) : rest;
  if (!isToday && !REPORT_DATE_RE.test(datePart)) return textDone(400, "bad date\n");

  const dateStr = isToday ? utcDateOf(Date.now()) : datePart;
  // پیش از هر چیز، حتی پیش از لمسِ KV — report:2026-09-07 هنوز ردیف‌های
  // nosellِ نادرست دارد.
  if (dateStr < REPORT_TEXT_FIRST_DATE)
    return textDone(404, "no text report before " + REPORT_TEXT_FIRST_DATE + "\n");

  const kv = env && env.ZX_KV;
  if (!kv) return textDone(503, "report store unavailable\n");

  let raw;
  try {
    raw = await kv.get(reportKey(dateStr));
  } catch (e) {
    return textDone(503, "report store unavailable\n");
  }
  if (typeof raw !== "string") return textDone(404, "no report for " + dateStr + " yet\n");

  let text, rhRows;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.date !== dateStr) return textDone(503, "report unreadable\n");
    if (Array.isArray(parsed.rows)) parsed.rows = parsed.rows.map((r) => publishGuardRow(r, undefined));
    text = reportText(parsed, { solana: true });
    if (text === null) return textDone(503, "report unreadable\n");
    if (dateStr >= REPORT_RH_FIRST_DATE) { rhRows = await rhReportRows(env, dateStr); text += reportTextRh(rhRows); }
  } catch (e) {
    return textDone(503, "report unreadable\n");
  }

  // همان تفاوتِ عمرِ کشِ reportRoute: امروز زود عوض می‌شود، روزِ گذشته هرگز —
  // و تاریخِ صریحِ امروز هم مثل today.txt همین رفتار را می‌گیرد.
  const live = dateStr >= utcDateOf(Date.now());
  const cacheControl = rhRows === null ? "no-store" : live ? "public, max-age=300" : "public, max-age=86400";
  return textDone(200, text, { "cache-control": cacheControl });
}

/* ۲۰ دسامبر — ردیف‌های Robinhood برای /pairs.json?chain=robinhood (صفحه‌ی /pairs و تابلوی Flow): دو سندِ روزانه‌ی
   report-rh (دیروز و امروز، امروز برنده)، تازه‌ترین چک اول. ردیف‌ها از publishRhRow گذشته‌اند: فقط sell یا null.
   ذخیره‌ی اعلام‌شده‌ی ردیفِ بی‌کوت شاهد نیست (استخرهای ساختگیِ چندده‌میلیونی، همان قاعده‌ی islandRow) → null.
   null = هیچ سندی خوانده نشد (≠ فهرستِ خالی). */
async function pairsRowsForRobinhood(env) {
  if (!(env && env.ZX_KV)) return [];
  const nowMs = Date.now();
  const [today, yesterday] = await Promise.all([
    rhReportRows(env, utcDateOf(nowMs)),
    rhReportRows(env, utcDateOf(nowMs - 86400000)),
  ]);
  if (today === null) return null; // امروز خوانده نشد: فهرستِ دیروز را «تازه‌ترین» جا نمی‌زنیم
  const byAddr = new Map();
  for (const r of (yesterday || []).concat(today)) {
    if (r && r.chain === "robinhood" && typeof r.address === "string") byAddr.set(r.address, r);
  }
  const at = (r) => { const t = Date.parse(r.checkedAt); return Number.isNaN(t) ? -Infinity : t; };
  return Array.from(byAddr.values())
    .sort((a, b) => (at(b) === at(a) ? 0 : at(b) > at(a) ? 1 : -1))
    .slice(0, REPORT_PAIRS_CAP)
    .map((r) => (r.v === "sell" ? { ...r } : { ...r, reserveUsd: null }));
}

async function pairsRoute(request, url, env) {
  if (!rateOk(request, "report", RL_LIMIT, RL_WINDOW_MS))
    return vdDone(429, { error: "too many requests" }, { "retry-after": "60" });
  if (request.method !== "GET") return vdDone(405, { error: "only GET" });

  const chain = url.searchParams.get("chain") || "base";
  if (chain !== "base" && chain !== "solana" && chain !== "robinhood") return vdDone(400, { error: "bad chain" });

  const rows = chain === "robinhood" ? await pairsRowsForRobinhood(env) : await pairsRowsFor(env, chain);
  if (rows === null) return vdDone(503, { error: "store unreadable" }, { "cache-control": "no-store" });
  // 🔴 همان دلیلِ reportRoute: store فقط می‌گوید بایندینگ حاضر است یا نه —
  // یک حلقه‌ی خالی به‌تنهایی این را نمی‌گوید.
  return vdDone(200, { chain, rows, store: !!(env && env.ZX_KV) }, { "cache-control": "public, max-age=300" });
}

/* بدنه‌ی scheduled — تابعِ جداگانه تا worker/test.mjs بتواند بدونِ ساختنِ
   یک event واقعیِ کرون آن را صدا بزند، همان الگویی که sitemapResponse و
   diagVerdict برای تست‌پذیریِ handlerهای دیگر دنبال می‌کنند. */
/* =====================================================================
   متر ساب‌ریکوئست — فقط اندازه‌گیری، هیچ رفتاری از گذرِ گزارش عوض نمی‌شود
   =====================================================================
   اندازه‌گیریِ زنده‌ی ۱۸:۱۷ UTC نشان داد گذرِ ساعتی به سقفِ ساب‌ریکوئستِ
   Worker می‌خورد (capProbe:"cap")، ولی معلوم نبود *کدام* مرحله هزینه‌بر
   است. این متر دقیقاً همان چیزی را می‌شمارد که سقف را می‌سوزاند: هر
   fetch واقعی (زیرِ hostname مقصد، هرگز مسیر/کوئری — یک راز می‌تواند در
   مسیر بنشیند، مثلِ URLِ RPCِ سولانا)، هر عملیاتِ Cache API، و هر عملیاتِ
   KV — همه زیرِ برچسبِ «الان کدام مرحله‌ایم».

   🔴 شمارش دقیقِ همان چیزی نیست که واقعاً روی زیرساختِ کلادفلر اتفاق
   می‌افتد — این یک بالاسری امنِ عمدی است (پایین‌تر توضیح داده شده)، نه
   یک ادعای دقیقِ صددرصد. */
function makeSubMeter() {
  // fetchِ واقعی همین الان (پیش از اینکه کالر globalThis.fetch را با
  // meter.fetch عوض کند) — وگرنه meter.fetch خودش را صدا می‌زد و هرگز به
  // شبکه نمی‌رسید.
  const realFetch = globalThis.fetch;

  let stage_ = "?";
  let total = 0;
  const byStage = {};
  const byHost = {};
  let cacheN = 0;
  let cacheSkipN = 0;
  let kvN = 0;
  let fetchN = 0;
  const baseTokens = [];
  // ۱ نوامبر — نتیجه‌ی v4OneWayCheck به ازای برچسب (فهرستِ کوتاه و ثابت، هرگز آدرس)؛ حداکثر ۱۶ کلید.
  const oneWay = {};
  // ۸ نوامبر — نتیجه‌ی ایندکسِ کلیدِ v4 داخلِ گذر به ازای برچسب (بسته، هرگز آدرس)؛ حداکثر ۱۶ کلید.
  const v4idx = {};
  const solTokens = [];
  let tokenBase = null;

  // سقفِ ساب‌ریکوئست — capHit/capAt. این کلاس فقط از رویِ متنِ پیام سنجیده
  // می‌شود چون خودِ پلتفرم برایش هیچ کدِ جداگانه‌ای نمی‌دهد (همان کلاسی که
  // classifyCapProbe در worker/report.js با /too many subrequests/i تشخیص
  // می‌دهد)؛ capProbe در انتهای گذر همان کنترلِ مثبتِ این تشخیص است. فقط
  // اولین بار ثبت می‌شود (capAt دیگر جابه‌جا نمی‌شود)، و پیام هرگز اینجا
  // بلعیده نمی‌شود — نوتِ زیر همیشه پیام را بدونِ دست‌کاری دوباره پرتاب
  // می‌کند، این تابع فقط رصد می‌کند.
  let capHit_ = false;
  let capAt_ = null;
  function noteThrow(e) {
    if (capHit_) return; // فقط اولین ضربه
    if (e && typeof e.message === "string" && /too many subrequests/i.test(e.message)) {
      capHit_ = true;
      capAt_ = { ops: total, fetches: fetchN, cache: cacheN };
    }
  }

  function bumpStage() {
    total++;
    byStage[stage_] = (byStage[stage_] || 0) + 1;
  }

  return {
    // ⚠️ همیشه fetchِ واقعی را صدا می‌زند، هرگز globalThis.fetch را (که
    // ممکن است خودِ همین تابع باشد) — شمارش هیچ‌وقت نباید حلقه بزند.
    async fetch(input, init) {
      let host = "?";
      try {
        const u = typeof input === "string" ? input : (input && input.url);
        host = new URL(u).hostname;
      } catch (e) {
        host = "?"; // پارسِ URL شکست خورد → فقط زیرِ «؟»، هرگز چیزِ خامِ ورودی
      }
      bumpStage();
      byHost[host] = (byHost[host] || 0) + 1;
      fetchN++;
      try {
        return await realFetch(input, init);
      } catch (e) {
        noteThrow(e); // پیام دست‌نخورده دوباره پرتاب می‌شود؛ این فقط رصد می‌کند
        throw e;
      }
    },
    // فقط برای فراخوانیِ بیرونی (کالرِ cache/kv که خودِ عملیات را await
    // می‌کند و خطایش را می‌گیرد) — همان تشخیصی که fetch بالا رویِ خودش دارد.
    noteThrow,
    isCapHit() { return capHit_; },
    get total() { return total; },
    // فقط خواندنی: شمارنده‌های fetch و Cache API (KV جدا و جزوِ این دو نیست)
    get fetches() { return fetchN; },
    get cacheOps() { return cacheN; },
    get capAt() { return capAt_; },
    stage(name) {
      // 🔴 فقط از REPORT_METER_STAGES — یک نامِ ناشناخته گذرِ آینده را
      // نمی‌شکند، فقط زیرِ همان نامِ دست‌ساز می‌نشیند (هنوز یک عدد است، نه
      // یک رشته‌ی دلخواهِ کاربر، پس ریسکِ نشتِ داده‌ای ندارد).
      stage_ = typeof name === "string" && name ? name : "?";
    },
    oneWay(label) {
      if (typeof label !== "string" || !/^[a-z0-9:-]{1,40}$/.test(label)) return;
      if (!Object.prototype.hasOwnProperty.call(oneWay, label) && Object.keys(oneWay).length >= 16) return;
      oneWay[label] = (oneWay[label] || 0) + 1;
    },
    v4idx(label) {
      if (typeof label !== "string" || !/^[a-z0-9:-]{1,40}$/.test(label)) return;
      if (!Object.prototype.hasOwnProperty.call(v4idx, label) && Object.keys(v4idx).length >= 16) return;
      v4idx[label] = (v4idx[label] || 0) + 1;
    },
    tokenStart() { tokenBase = total; },
    tokenEnd() {
      const delta = total - (tokenBase === null ? total : tokenBase);
      tokenBase = null;
      if (stage_ === "base-token") baseTokens.push(delta);
      else if (stage_ === "sol-token") solTokens.push(delta);
    },
    // Cache API — caches.default.match/put را wrap می‌کند (پایین‌تر، در
    // scheduledReportPass)؛ تحتِ یک سطلِ ثابتِ «cache»، نه hostname واقعی.
    cacheOp() {
      bumpStage();
      cacheN++;
    },
    // Cache API خاموش است (پایین‌تر، در scheduledReportPass) — این فقط
    // شمارش می‌کند که تلاش برای کش وجود داشت، هرگز bumpStage را صدا
    // نمی‌زند و به total/byStage/byHost دست نمی‌زند: یک عملیاتِ رد‌شده
    // یک ساب‌ریکوئستِ واقعی نیست.
    cacheSkip() {
      cacheSkipN++;
    },
    // KV — همان الگو، تحتِ یک سطلِ ثابتِ «kv». نامِ دومِ متفاوت (نه
    // cacheOp دوباره) تا شمارشِ cache/kv هرگز با هم قاطی نشود.
    kvOp() {
      bumpStage();
      kvN++;
    },
    // رونوشتِ فقط-خواندنی برای نشستن در passRecord — فقط عدد/hostname/نامِ
    // مرحله، هرگز مسیر/کوئری/کلید.
    snapshot() {
      return {
        total,
        byStage: { ...byStage },
        byHost: { ...byHost },
        cache: cacheN,
        cacheSkipped: cacheSkipN,
        kv: kvN,
        baseTokens: baseTokens.slice(),
        solTokens: solTokens.slice(),
        oneWay: { ...oneWay },
        v4idx: { ...v4idx },
      };
    },
  };
}

/* پوششِ نازکِ get/put/list رویِ env.ZX_KV — فقط شمارش، هرگز نتیجه را عوض
   نمی‌کند (همان مقدارِ برگشتی/پرتابِ خودِ kv بدونِ دست‌کاری رد می‌شود). */
function meterKv(kv, meter) {
  if (!kv || !meter) return kv;
  return {
    get: (...args) => { meter.kvOp(); return kv.get(...args); },
    put: (...args) => { meter.kvOp(); return kv.put(...args); },
    list: (...args) => { meter.kvOp(); return kv.list(...args); },
  };
}

/* بودجه‌ی ساب‌ریکوئستِ یک گذر. اندازه‌گیریِ زنده‌ی ۴ اکتبر ۲۰۲۶ از
   /vd/passes: در ۴۸ گذرِ آخر ۱۶ تا به سقف خوردند (capProbe:"cap")، بیشترشان
   وسطِ sol-token و یکی در recheck؛ سقف حدودِ ۵۱ فچ می‌افتد. ۴۸ یعنی دو
   کمتر از سقفِ دیده‌شده، برای خودِ پروب و کمی حاشیه. */
const REPORT_SUBREQ_BUDGET = 48;
// فقط fetch + Cache API؛ KV عمداً شمرده نمی‌شود (سقفِ پلتفرم آن را نمی‌شمرد)
function reportBudgetLeft(meter) {
  return REPORT_SUBREQ_BUDGET - (meter.fetches + meter.cacheOps);
}

async function scheduledBadgesPass(env) {
  try {
    return await runBadgesPass(env, {
      gt: (rest) => gtUpstream(rest, env).then((r) => r.res),
      baseRpcs: baseRpcList(env, V4_LOG_RPCS),
    });
  } catch (e) {
    return { error: true }; // کرون هرگز پرتاب نمی‌کند
  }
}

async function scheduledReportPass(env, ctx, opts) {
  try {
    // بدونِ KV، حتی یک تماسِ بالادست هم روا نیست — همان گاردِ اولِ
    // runReportPass، اینجا هم پیش از ساختنِ fetchPools تکرار می‌شود.
    if (!env || !env.ZX_KV) return { checked: 0, added: 0 };

    const meter = makeSubMeter();
    return await reportContext.run({ meter, pace: null, poolsMemo: new Map() },
      () => scheduledReportPassInner(env, ctx, opts, meter));
  } catch (e) {
    return { checked: 0, added: 0 }; // یک اجرای زمان‌بندی‌شده هرگز نباید پرتاب کند
  }
}

// بدنه‌ی واقعیِ گذر — جدا از scheduledReportPass تا سیم‌کشیِ متر (بالا) و
// خودِ منطقِ گذر (اینجا) قاطی نشوند؛ همان تقسیمِ مسئولیتی که خودِ
// runReportPass با kv/fetchPools/... تزریقی رعایت می‌کند.
async function scheduledReportPassInner(env, ctx, opts, meter) {
  paceStart();
  try {
    return await scheduledReportPassBody(env, ctx, opts, meter);
  } finally {
    reportContext.getStore().pace = null;
  }
}

/* خلاصه‌ی رله (فقط عدد) را روی اولین رکوردِ لاگِ گذر می‌نشاند — همان put
   که runReportPass می‌زند؛ هر خطایی → put بدونِ دست‌کاری. */
function paceKv(kv, logKey = PASS_LOG_KEY) {
  if (!kv) return kv;
  return {
    get: (...a) => kv.get(...a),
    list: (...a) => kv.list(...a),
    put: (k, v, ...rest) => {
      try {
        const pc = currentPace();
        if (pc && k === logKey && typeof v === "string") {
          const arr = JSON.parse(v);
          if (Array.isArray(arr) && arr[0] && typeof arr[0] === "object") {
            arr[0].relay = { calls: pc.calls, waitsMs: pc.waitsMs, r429: pc.r429, retries: pc.retries, ok: pc.ok };
            arr[0].cmc = { calls: pc.cmc.calls, ok: pc.cmc.ok, used: pc.cmc.used, rej: pc.cmc.rej };
            v = JSON.stringify(arr);
          }
        }
      } catch (e) { /* بدونِ دست‌کاری */ }
      return kv.put(k, v, ...rest);
    },
  };
}

/* گذرِ ساعتیِ Robinhood (کرونِ «37 * * * *»، worker/report_rh.js) — بودجه‌ی ساب‌ریکوئستِ جدا،
   سند/لاگِ جدا؛ هرگز به سند/لاگ/حلقه‌ی Base دست نمی‌زند. بدونِ KV هیچ تماسِ بالادستی نمی‌زند. */
async function scheduledRhReportPass(env, ctx) {
  try {
    if (!env || !env.ZX_KV) return { checked: 0, added: 0 };
    const meter = makeSubMeter();
    return await reportContext.run({ meter, pace: null, poolsMemo: new Map() }, async () => {
      paceStart();
      try {
        return await runRhReportPass({
          kv: paceKv(meterKv(env.ZX_KV, meter), RH_PASS_LOG_KEY),
          meter,
          fetchPoolsPage: async (n) => {
            try {
              const { res: up } = await gtUpstream("networks/robinhood/new_pools?page=" + n, env);
              if (!up.ok) return { ok: false, rows: [] };
              const body = await up.json();
              if (!body || !Array.isArray(body.data)) return { ok: false, rows: [] };
              return { ok: true, rows: body.data };
            } catch (e) {
              return { ok: false, rows: [] };
            }
          },
          metaOf: (addr) => ogFetchMetaDetail(addr, env, "robinhood"),
          verdictOf: (addr, meta, dex) => fetchVerdictRh(addr, meta,
            { deadlineAt: Date.now() + 20000, fetchImpl: fetch, env, topDex: dex }),
          now: () => Date.now(),
          sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          capHit: () => meter.isCapHit(),
          budgetLeft: () => reportBudgetLeft(meter),
        });
      } finally {
        reportContext.getStore().pace = null;
      }
    });
  } catch (e) {
    return { checked: 0, added: 0 }; // یک اجرای زمان‌بندی‌شده هرگز نباید پرتاب کند
  }
}

async function scheduledReportPassBody(env, ctx, opts, meter) {
  try {
    const fetchPools = async () => {
      try {
        const { res: up } = await gtUpstream("networks/base/new_pools", env);
        if (!up.ok) return [];
        const body = await up.json();
        if (!body || !Array.isArray(body.data)) return [];
        return body.data;
      } catch (e) {
        return []; // همان قاعده‌ی fetchSitemapPoolsPage: بالادستِ نامعتبر یعنی «چیزی نداریم»
      }
    };

    /* همان کلید/هدر/قاعده‌ی fetchPools بالا، ولی برای سولانا و دو صفحه: امروز
       اندازه‌گیری شد که صفحه‌ی اول هیچ استخری بالای آستانه‌ی رزرو نداشت و
       سه‌تای واجدِ شرط همه در صفحه‌ی دوم بودند — پس بدونِ صفحه‌ی دوم این پا
       عملاً همیشه خالی می‌ماند. هر صفحه try/catchِ خودش را دارد؛ شکستِ یکی
       فقط یعنی هرچه صفحه‌ی دیگر داد، نه شکستِ کلِ fetchPoolsSol. */
    const fetchPoolsSol = async () => {
      const base = "networks/solana/new_pools";
      const fetchPage = async (rest) => {
        try {
          const { res: up } = await gtUpstream(rest, env);
          if (!up.ok) return [];
          const body = await up.json();
          if (!body || !Array.isArray(body.data)) return [];
          return body.data;
        } catch (e) {
          return [];
        }
      };
      const page1 = await fetchPage(base);
      const page2 = await fetchPage(base + "?page=2");
      return page1.concat(page2);
    };

    const passResult = await runReportPass({
      kv: paceKv(meterKv(env.ZX_KV, meter)),
      meter,
      fetchPools,
      metaOf: (addr) => ogFetchMetaDetail(addr, env),
      metaFix: (addr, r, poolPriceUsd) => cmcMetaFix(addr, r, poolPriceUsd, env),
      /* 🔴 ۱۹ شهریور: تا امروز کلیدِ واقعیِ v4 با ctx.waitUntil *بعد* از حکم
         ساخته می‌شد، و چون گزارش هر توکن را فقط یک بار می‌بیند (حلقه‌ی
         pairs)، آن کلید هرگز روی هیچ ردیفی اثر نمی‌گذاشت — اندازه‌گیری:
         ۶۴ از ۶۵ توکنِ v4 در گزارشِ ۱۹ شهریور «نامعلوم». پس این‌جا، و فقط
         این‌جا (مسیرِ کارتِ /t/ دست‌نخورده)، ایندکس پیش از حکم و منتظرشونده
         اجرا می‌شود — تنها برای توکنی که دکسش v4 است و هنوز ورودی ندارد. */
      verdictOf: async (addr, meta, metaWhy, dex) => {
        if (env.ZX_KV && typeof dex === "string" && dex.startsWith("uniswap-v4")) {
          let idxT0 = 0, idxQ0 = 0;
          try {
            const entry = await readV4Entry(addr, env);
            if (entry.found) {
              noteV4Idx(meter, Array.isArray(entry.keys) && entry.keys.length >= 1 ? "found:keys" : "found:empty");
            } else {
              idxT0 = Date.now();
              idxQ0 = paceQueuedMs();
              const idxRes = await runV4Index(addr, env);
              const idxMs = Date.now() - idxT0;
              idxT0 = 0;
              const why = idxRes && idxRes.reason;
              noteV4Idx(meter, typeof why === "string" && V4_REASONS.includes(why) ? why : "other");
              if (idxRes && idxRes.via === "posm") noteV4Idx(meter, "posm");
              const slowL = v4IdxSlowLabel(idxMs, paceQueuedMs() - idxQ0);
              if (slowL) noteV4Idx(meter, slowL);
            }
          } catch (e) {
            /* ایندکس هرگز نباید گذرِ گزارش را بشکند */
            let capped = false;
            try { capped = meter.isCapHit() === true; } catch (e2) { /* فقط رصد */ }
            noteV4Idx(meter, capped ? "threw:cap" : "threw:other");
            try { const slowL = idxT0 ? v4IdxSlowLabel(Date.now() - idxT0, paceQueuedMs() - idxQ0) : null; if (slowL) noteV4Idx(meter, slowL); } catch (e3) { /* فقط رصد */ }
          }
        }
        return ogFetchVerdictDetail(addr, meta, Date.now() + OG_BUDGET_MS, env, ctx, metaWhy,
          { stage: (name) => meter.stage(name), capHit: () => meter.isCapHit(), used: () => meter.total,
            oneWay: (label) => meter.oneWay(label) });
      },
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      // 🔴 اجرای دستی (/report/run) سقفِ کوچک‌ترِ خودش را می‌دهد
      // (REPORT_RUN_MAX_TOKENS)؛ کرونِ ساعتی هیچ opts.maxTokens‌ای نمی‌دهد،
      // پس همان‌جا REPORT_PASS_BASE_CAP (=۵) به کار می‌رود — از رویِ لاگِ
      // گذرِ زنده‌ی ۱۹:۱۷ UTC تنظیم شده (پایِ Base پیش از توکنِ چهارم به
      // سقفِ ساب‌ریکوئستِ Worker خورد)، جزئیاتش کنارِ خودِ ثابت در
      // worker/report.js.
      maxTokens: (opts && opts.maxTokens) || REPORT_PASS_BASE_CAP,
      // فالوآپِ «یک ساعت بعد»: pickFollowUpTargets داخلِ runReportPass خودش
      // به ۳ آدرس در هر گذر سقف‌گذاری شده (از ۱۲، هم‌رده‌ی کاهشِ سهمِ Base) —
      // این حداکثر ۳ eth_call کوتاهِ اضافه در ساعت است، روی مسیری که هیچ
      // کاربری منتظرش نیست.
      poolEmptyOf: (addr) => chainOf(addr)==="solana"?solPoolsEmpty(addr,env):v4PoolsEmpty(addr, env, Date.now() + 1200),
      followMany: (rows) => followPoolsMany(rows, env),
      fetchPoolsSol,
      // از ۶ به ۲ — همان تنظیمِ سهمِ هر مرحله از رویِ لاگِ گذرِ زنده‌ی
      // ۱۹:۱۷ UTC (کنارِ REPORT_PASS_BASE_CAP در worker/report.js).
      solMaxTokens: 2,
      // سقفِ ساب‌ریکوئست — هرگز خودش یک ساب‌ریکوئست دیگر مصرف نمی‌کند تا
      // بودجه بسوزاند؛ فقط رصدِ همان capHit_ی است که meter.fetch/noteThrow
      // بالاتر ثبت می‌کنند.
      capHit: () => meter.isCapHit(),
      // بودجه‌ی برنامه‌ریزی‌شده — هم کرونِ ساعتی هم /report/run از همین مسیر می‌گذرند
      budgetLeft: () => reportBudgetLeft(meter),
      // متادیتای دسته‌ایِ Base — یک تماس به‌جای N؛ غایب یا ناموفق یعنی
      // runReportPass دقیقاً مسیرِ metaOf تک‌آدرسه‌ی امروز را طی می‌کند.
      metaMany: (addrs) => ogFetchMetaMany(addrs, env),
      /* پروبِ سقفِ ساب‌ریکوئست — فقط اندازه‌گیری: یک HEAD تک به همان بالادستِ
         GeckoTerminal، پشتِ مهلتِ ۱۵۰۰ میلی‌ثانیه‌ایِ خودش. اثباتِ «گذرِ ساعتی
         به سقفِ ساب‌ریکوئستِ Worker می‌خورد یا نه» — هیچ رفتاری از خودِ گذر
         عوض نمی‌شود. */
      probeFetch: async () => {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), REPORT_CAP_PROBE_TIMEOUT_MS);
        try {
          return await fetch(UPSTREAM_FREE + "/networks?page=1", {
            method: "HEAD", signal: controller.signal,
          });
        } finally {
          clearTimeout(t);
        }
      },
    });
    /* ۲۶ نوامبر — آخرِ گذر، فقط کرونِ دقیقه‌ی ۱۷: ادغامِ یک روزِ گزارش در ایندکسِ Token facts
       (worker/tokfacts.js). فقط KV؛ بدونِ هیچ تماسِ بالادستی. هم‌انضباطِ بودجه: اگر سقفِ
       ساب‌ریکوئست خورده یا بودجه‌ی گذر تمام است، رد می‌شود. هرگز پرتاب نمی‌کند و روی
       نتیجه‌ی گذر اثری ندارد. */
    if (opts && opts.idxMerge === true) {
      await idxPassStep(env.ZX_KV, Date.now(),
        () => passBudgetHasRoom({ capHit: () => meter.isCapHit() }) && reportBudgetLeft(meter) > 0);
    }
    return passResult;
  } catch (e) {
    return { checked: 0, added: 0 }; // یک اجرای زمان‌بندی‌شده هرگز نباید پرتاب کند
  }
}

/* ---------------------------------------------------------------------
   GET /report/run — همان گذرِ زمان‌بند، ولی به‌دستور.
   ---------------------------------------------------------------------
   چرا هست: وقتی زمان‌بند چیزی نمی‌نویسد، از بیرون نمی‌شود فهمید «کرون شلیک
   نکرد» یا «گذر شلیک شد و وسطش افتاد». این مسیر همان تفاوت را با یک
   درخواست روشن می‌کند — همان الگویی که /vd و /vd/rpc برای حکم انجام دادند.

   🔴 کلید از هدر می‌آید نه از کوئری: یک راز می‌تواند در مسیر یا کوئریِ URL
   بنشیند و از آن‌جا در لاگ و تاریخچه‌ی شل بماند. هدر هیچ‌کدام را نمی‌سازد.
   🔴 نبودِ RUN_KEY و کلیدِ غلط هر دو ۴۰۴ می‌گیرند، نه ۴۰۱: از بیرون اصلاً
   معلوم نشود چنین مسیری وجود دارد.
   ⚠️ سقفِ توکن اینجا ۵ است نه ۳۰ — پاسخ باید در چند ثانیه برگردد، و
   tokenCap در report.js هم اجازه نمی‌دهد هیچ کالری از سقفِ اصلی بالاتر برود. */
const REPORT_RUN_MAX_TOKENS = 5;
// سقفِ زمانیِ همان پروبِ سقفِ ساب‌ریکوئست — عمداً کوتاه، این یک اندازه‌گیریِ
// اضافه در انتهای گذر است، نباید خودش کند شدنِ گذر را بسازد.
const REPORT_CAP_PROBE_TIMEOUT_MS = 1500;

async function reportRunRoute(request, env, ctx) {
  const want = (env && typeof env.RUN_KEY === "string" && env.RUN_KEY) || "";
  const got = request.headers.get("x-run-key") || "";
  if (!want || got !== want) return vdDone(404, { error: "not found" });
  if (request.method !== "GET") return vdDone(405, { error: "only GET" });

  const t0 = Date.now();
  const r = await scheduledReportPass(env, ctx, { maxTokens: REPORT_RUN_MAX_TOKENS });
  return vdDone(200, {
    ran: true,
    checked: r.checked,
    added: r.added,
    followed: r.followed,
    rechecked: r.rechecked,
    sub: r.sub,
    recheckTried: r.recheckTried,
    capProbe: r.capProbe,
    ms: Date.now() - t0,
    store: !!(env && env.ZX_KV),
  });
}

/* ۱۸ اکتبر: /cmc/kline — پشتیبانِ نمودار وقتی GeckoTerminal برای IPِ کاربر بسته است.
   چرا از Worker: k-line کوین‌مارکت‌کپ هدرِ CORS برای zaexa.com نمی‌فرستد.
   🔴 کلید فقط در هدرِ درخواستِ بالادست می‌رود — هرگز در URL، پاسخ یا لاگ.
   ⚠️ زمان‌ها در پاسخِ واقعی میلی‌ثانیه‌اند (مستندات می‌گوید ثانیه)؛ هر دو را می‌پذیریم.
   فقط پاسخِ موفق کش می‌شود؛ «خالی» و خطا هرگز. */
const CMC_HOST = "https://pro-api.coinmarketcap.com", CMC_FREE = CMC_HOST + "/public-api";
const CMC_KLINE_PATH = "/v1/k-line/candles";
const CMC_KLINE_TIMEOUT_MS = 6000;
// tf -> [interval, limit, cacheSeconds]
const CMC_KLINE_TF = {
  "1H": ["1min", 60, 60],
  "1D": ["15min", 96, 300],
  "1W": ["1h", 168, 900],
  "1M": ["4h", 180, 1800],
  /* ۲۹ دسامبر — برای «بازهٔ تاریخ». پلنِ رایگان from/to را رد می‌کند (error 1013، سنجیده)، ولی بی‌آن‌ها تا ۶۰۰ شمعِ آخر
     می‌دهد: ۶ روز، ۲۵ روز، ۱۰۰ روز، ۲۰ ماه. صفحه ریزترین ردیفی را می‌خواهد که تا اولِ بازه برسد و خودش می‌بُرد؛
     پس کلیدِ کش به بازه‌ی کاربر وابسته نیست. */
  "r15m": ["15min", 600, 900],
  "r1h": ["1h", 600, 1800],
  "r4h": ["4h", 600, 3600],
  "r1d": ["1d", 600, 7200],
};
// زنجیره و توکنِ یک درخواستِ /cmc/*؛ null = نامعتبر. نامِ Robinhood در CMC هم «robinhood» است (زنده سنجیده، ۲۹ دسامبر)
function cmcTarget(url) {
  const chain = url.searchParams.get("chain") || "", addr = url.searchParams.get("address") || "";
  if ((chain === "base" || chain === "robinhood") && EVM_ADDR.test(addr)) return { chain, addr: addr.toLowerCase() };
  if (chain === "solana" && SOL_MINT.test(addr)) return { chain, addr };   // بزرگ‌وکوچکی مهم است
  return null;
}
// اول با کلید (فقط در هدر، تا سقفِ ساعتی)، بعد یک بار بی‌کلید. null = هیچ‌کدام جواب نداد
async function cmcAsk(env, path, q) {
  const key = cmcKey(env), accept = "application/json";
  if (key && hourBudgetOk("cmckey", CMC_KEYED_PER_HOUR)) {
    const body = await cmcKlineCall(CMC_HOST + path + q, { accept, "X-CMC_PRO_API_KEY": key });
    if (body) return { body, src: "cmc-key" };
  }
  const body = await cmcKlineCall(CMC_FREE + path + q, { accept });
  return body ? { body, src: "cmc-free" } : null;
}
async function cmcKlineCall(url, headers) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CMC_KLINE_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: ac.signal });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || String(body.status && body.status.error_code) !== "0") return null;
    return body;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function cmcKlineNormalise(body) {
  const rows = body && body.data;
  if (!Array.isArray(rows)) return [];
  const byT = new Map();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const c = Number(row[3]);
    let t = Number(row[5]);
    if (!isFinite(c) || !(c > 0) || !isFinite(t)) continue;
    if (t > 1e12) t = Math.floor(t / 1000);
    if (!(t > 0)) continue;
    if (byT.has(t)) continue;
    // ۹ دسامبر — ردیفِ واقعیِ CMC: [open, high, low, close, volume, timestampMs, traders]. خروجی: [t, c, o, h, l, v]؛
    // دو عضوِ اولش مثلِ قبل (سازگار با عقب). o/h/l فقط وقتی هر سه متناهی و >۰ باشند، v فقط وقتی متناهی و ≥۰.
    const o = Number(row[0]), h = Number(row[1]), l = Number(row[2]), v = Number(row[4]);
    const out = [t, c];
    const ohl = isFinite(o) && isFinite(h) && isFinite(l) && o > 0 && h > 0 && l > 0;
    if (ohl) out.push(o, h, l);
    if (isFinite(v) && v >= 0) {
      if (!ohl) out.push(null, null, null);   // جای o/h/l خالی می‌ماند تا v همیشه اندیسِ ۵ باشد
      out.push(v);
    }
    byT.set(t, out);
  }
  return [...byT.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}
async function cmcKlineRoute(request, url, ctx, env) {
  if (!rateOk(request, "cmc", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method !== "GET") return fail(405, "only GET");

  const at = cmcTarget(url), tf = url.searchParams.get("tf") || "";
  const cfg = Object.prototype.hasOwnProperty.call(CMC_KLINE_TF, tf) ? CMC_KLINE_TF[tf] : null;
  if (!at || !cfg) return fail(400, "bad request");
  const { chain, addr } = at, [interval, limit, ttl] = cfg;

  const store = cacheStore();
  const cacheKey = new Request("https://cmc-kline.zaexa.internal/" + chain + "/" + addr + "/" + tf);
  if (store) {
    const hit = await store.match(cacheKey);
    if (hit) {
      const h = new Headers(hit.headers);
      h.set("x-zaexa-src", "cache");
      return new Response(hit.body, { status: 200, headers: h });
    }
  }

  if (foreignSite(request)) return fail(403, "origin not allowed");   // ۲۲ دسامبر: مثلِ /cg/mcap — فقط جوابِ کش‌شده
  const got = await cmcAsk(env, CMC_KLINE_PATH, "?platform=" + chain + "&address=" + encodeURIComponent(addr) +
    "&interval=" + interval + "&limit=" + limit + "&unit=usd");
  if (!got) return fail(502, "upstream");
  const { body, src } = got;

  const candles = cmcKlineNormalise(body);
  if (!candles.length) return fail(404, "empty");

  const headers = {
    ...CORS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=" + ttl,
    "x-zaexa-src": src,
  };
  const payload = JSON.stringify({ candles });
  if (store) {
    const put = store.put(cacheKey, new Response(payload, { status: 200, headers }));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  }
  return new Response(payload, { status: 200, headers });
}

/* ۲۹ دسامبر: /cmc/swaps — معامله‌های بزرگِ یک توکن برای نمودار: 1W و 1M همیشه، 1H و 1D وقتی GeckoTerminal نداد یا فهرستش به اولِ نمودار نرسید.
   زنده سنجیده شد (Base، Solana، Robinhood): فهرستِ CMC بی‌startTime حدودِ ۹۰ روز عقب می‌رود (با startTime پلنِ رایگان 1013 می‌دهد)،
   تازه‌ترین اول، حداکثر ۱۰۰ ردیف در صفحه؛ lastId یعنی ردیفِ دیگری هم هست. به‌جای ورق‌زدنِ بی‌پایان، آستانه را بالا می‌بریم تا کلِ بازه
   در یکی دو صفحه جا شود: جواب «همه‌ی معامله‌های ≥ min از since تا حالا» است، نه تکه‌ای که صفحه آن را کامل جلوه دهد.
   ex:true معامله‌ای است که خودِ CMC از قیمت کنار می‌گذارد (آربیتراژ، لانچ، رفت‌وبرگشت در یک تراکنش) → حذف، جز JupiterZ (پایین).
   پاسخ: {min, since, trades:[[ثانیه، ۱ خرید | ۰ فروش، دلار], …]}؛ نه کیف، نه تراکنش.
   ۳۰ دسامبر، زنده روی ETH: پرشِ خطیِ آستانه از ۱۰۰۰$ یک‌راست به ۱۰ میلیون می‌رسید («No trades of $10,000,000 or more») و برای ANT به
   ۵۰ هزار، در حالی که هفته‌ی ETH با ۵۰۰ هزار ۲۰ معامله و هفته‌ی ANT با ۱۰ هزار ۳۱ معامله داشت. حالا شمارِ هر صفحه جای آستانه‌ی بعدی را
   می‌گوید: اگر زیاد بالا رفتیم، بینِ دو آستانه‌ی دیده‌شده برمی‌گردیم. آستانه‌ی خوبِ هر توکن یک روز به یاد می‌ماند (Cache API) تا دفعه‌ی بعد یک درخواست بس باشد. */
const CMC_SWAPS_PATH = "/v1/dex/tokens/transactions";
const CMC_SWAPS_TF = { "1H": [3600, 120], "1D": [86400, 300], "1W": [7 * 86400, 900], "1M": [30 * 86400, 3600] };   // tf -> [طولِ بازه، کش]
const CMC_SWAPS_TRIES = 5, CMC_SWAPS_ENOUGH = 12, CMC_SWAPS_AIM = 40, CMC_SWAPS_ROOM = 180;   // سقفِ درخواست؛ شمارِ معامله‌ای که بس است؛ شماری که دنبالش می‌گردیم؛ ردیفی که در دو صفحه‌ی ۱۰۰تایی جا می‌شود
/* ۳۱ دسامبر، زنده روی هر سه شبکه — فهرستِ CMC برای «معامله‌ی بزرگِ این توکن» چیزهای دیگری هم قاتی دارد:
   • وامِ لحظه‌ای: ۹۱٬۶۸۲ WETH در برابرِ ۲ وِی DAI، «۱۴۳ میلیون دلار»، تا ۳۳ ردیف در یک تراکنش. ۱W و ۱Mِ اتریوم فقط همین‌ها را نشان می‌داد
     («۴٫۸ میلیارد دلار خرید»). نشانه‌اش قیمتِ نشدنیِ یک سمت است (هر DAI ‎10^25 دلار)؛ maxVolume نمی‌گذارد صفحه را پر کنند.
   • معامله‌ی توکنِ دیگری که پولش این توکن است: ۸۵ ردیف از ۱۰۰ ردیفِ هفته‌ی SOL خرید و فروشِ UGR و FCR و P27 با SOL بود. qi می‌گوید کدام
     سمت «پول» است؛ ولی WETH/USDG روی Robinhood را هم پولِ WETH می‌گیرد، پس استیبل‌ها را خودمان می‌شناسیم.
   • گذرِ بین‌راهی و آربیتراژ: تراکنشی که همان‌قدر خرید که فروخت (CLAWDE ← ANT ← USDG). خالصِ هر تراکنش شمرده می‌شود.
   برعکسش: ex:true روی سولانا بیشتر JupiterZ است، معامله‌ی واقعیِ کاربر با بازارساز (روی زنجیره: ۱۵٬۸۰۳ SOL به ۹۳۵٬۳۸۴ USDC). ۸۸ تا از ۱۰۰
     معامله‌ی بزرگِ BONK و ۷۴ تا از ۱۰۰ تای JUP همین است و جا می‌افتاد؛ حالا می‌ماند. */
const CMC_SWAPS_TOP = 50000000, CMC_UNIT_TOP = 1e7;   // تک‌معامله‌ی بالای ۵۰ میلیون روی این سه شبکه ندیده‌ایم؛ هیچ توکنی دانه‌ای ۱۰ میلیون دلار نیست
const CMC_RFQ = new Set(["61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH", "2En5Y11SEAGLNmEezTuRUCwTyzyNReHaMbSnS5gjGsL1"]);   // Order Engineِ ژوپیتر (JupiterZ)، هر دو نسخه
const CMC_USD = {
  base: new Set(["0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb"]),   // USDC USDbC USDT DAI
  robinhood: new Set(["0x5fc5360d0400a0fd4f2af552add042d716f1d168"]),   // USDG
  solana: new Set(["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"]),   // USDC USDT PYUSD USDG USD1 USDS
};
// رو به بالا به عددی گرد: کلیدِ کش کم‌شمار و «این مقدار یا بیشتر» خوانا می‌ماند
const NICE_STEPS = [1, 1.5, 2, 3, 5, 7, 10];
function niceUsd(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  return Math.round(p * NICE_STEPS.find((s) => x / p <= s * 1.000001));
}
// عددِ گردِ بینِ lo و hi (خودشان نه) که به want نزدیک‌تر است؛ نبود → ۰
function niceBetween(lo, hi, want) {
  let best = 0;
  for (let v = niceUsd(lo * 1.001); v < hi; v = niceUsd(v * 1.001))
    if (!best || Math.abs(Math.log(v / want)) < Math.abs(Math.log(best / want))) best = v;
  return best;
}
function cmcSwapsPage(body, addr, chain, from) {
  const d = body && body.data, list = d && Array.isArray(d.swaps) ? d.swaps : null;
  if (!list) return null;
  const nm = (x) => (chain === "solana" ? String(x || "") : String(x || "").toLowerCase()), usd = CMC_USD[chain];
  const legs = [];
  let oldest = Infinity, raw = 0;   // raw: هر ردیفِ داخلِ بازه، حتی کنارگذاشته‌ها؛ سقفِ صفحه همین را می‌شمارد
  for (const s of list) {
    if (!s) continue;
    let t = Number(s.ts);
    if (t > 1e12) t = Math.floor(t / 1000);
    if (!(t > 0)) continue;
    if (t < oldest) oldest = t;
    if (t < from) continue;   // فهرست تا ۹۰ روز عقب می‌رود: معامله‌ی بیرون از بازه «یافتیم» نیست
    raw++;
    const v = Number(s.v), a = nm(s.t0a), b = nm(s.t1a), me = a === addr ? 0 : b === addr ? 1 : -1;
    if (me < 0 || !Number.isFinite(v) || !(v > 0) || (s.tp !== "buy" && s.tp !== "sell")) continue;
    if (s.ex === true && !CMC_RFQ.has(s.f)) continue;
    if (Number(s.t0pu) > CMC_UNIT_TOP || Number(s.t1pu) > CMC_UNIT_TOP) continue;
    // tp از دیدِ t0 است؛ در سنجش همیشه توکنِ پرسیده‌شده بود، ولی اگر سمتِ دیگر نشست خرید و فروش جابه‌جاست
    legs.push({ tx: s.tx, t, v: (s.tp === "buy") === (me === 0) ? v : -v, own: usd.has(addr) || usd.has(me ? a : b) || s.qi !== me });
  }
  const last = typeof d.lastId === "string" ? d.lastId : "";
  return { legs, raw, oldest, last, full: !last || oldest <= from };   // full: کلِ بازه تا همین صفحه است
}
// هر تراکنش یک معامله است: چند استخر جمع می‌شود، خرید و فروشِ هم‌زمان از هم کم. own: خودِ این توکن معامله شده، نه توکنی که با آن خریده‌اند
function cmcSwapsNet(legs, min) {
  const by = new Map();
  for (const g of legs) {
    const e = by.get(g.tx);
    if (e) { e.v += g.v; e.own = e.own || g.own; } else by.set(g.tx, { ...g });
  }
  return [...by.values()].filter((e) => e.own && Math.abs(e.v) >= min * 0.999)
    .map((e) => [e.t, e.v > 0 ? 1 : 0, Math.round(Math.abs(e.v))]).sort((x, y) => x[0] - y[0]);
}
async function cmcSwapsRoute(request, url, ctx, env) {
  if (!rateOk(request, "cmc", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method !== "GET") return fail(405, "only GET");
  const at = cmcTarget(url), tf = url.searchParams.get("tf") || "", want = url.searchParams.get("min") || "";
  const cfg = Object.prototype.hasOwnProperty.call(CMC_SWAPS_TF, tf) ? CMC_SWAPS_TF[tf] : null;
  if (!at || !cfg || !/^[0-9]{1,9}$/.test(want)) return fail(400, "bad request");
  const { chain, addr } = at, [span, ttl] = cfg, first = niceUsd(Math.max(100, Number(want)));

  const store = cacheStore();
  const cacheKey = new Request("https://cmc-swaps.zaexa.internal/" + chain + "/" + addr + "/" + tf + "/" + first);
  if (store) {
    const hit = await store.match(cacheKey);
    if (hit) {
      const h = new Headers(hit.headers);
      h.set("x-zaexa-src", "cache");
      return new Response(hit.body, { status: 200, headers: h });
    }
  }
  if (foreignSite(request)) return fail(403, "origin not allowed");

  const t0 = Date.now(), now = Math.floor(t0 / 1000), from = now - span;
  // آستانه‌ی خوبِ این توکن برای هر بازه، از دفعه‌ی قبل؛ بازه‌ای که ندیده‌ایم از نزدیک‌ترین بازه‌ی دیده‌شده حساب می‌شود
  const hintKey = new Request("https://cmc-swaps.zaexa.internal/hint/" + chain + "/" + addr);
  let sizes = {};
  try { const h = store && await store.match(hintKey); if (h) sizes = (await h.json()) || {}; } catch (e) { sizes = {}; }
  const gap = (k) => Math.abs(Math.log(span / CMC_SWAPS_TF[k][0])), near = Object.keys(CMC_SWAPS_TF).filter((k) => sizes[k] > 0).sort((x, y) => gap(x) - gap(y))[0];
  const hint = near ? niceUsd(sizes[near] * (span / CMC_SWAPS_TF[near][0]) ** (1 / 1.5)) : 0;
  // کدام جواب گویاتر است: اول معامله داشتن، بعد کامل‌بودن؛ بینِ دو کامل آستانه‌ی پایین‌تر، بینِ دو ناقص آن که عقب‌تر می‌رود
  const rank = (c) => (c.rows.length ? 2 : 0) + (c.full ? 1 : 0);
  let best = null, src = "", cut = false, lo = null, hi = null, min = Math.min(CMC_SWAPS_TOP / 2, Math.max(first, hint));
  let legs = [], raw = 0, pages = 0, last = "";   // همه‌ی ورق‌های همین آستانه
  for (let i = 0; i < CMC_SWAPS_TRIES; i++) {
    const got = Date.now() - t0 < CMC_KLINE_TIMEOUT_MS && await cmcAsk(env, CMC_SWAPS_PATH, "?platform=" + chain + "&address=" + encodeURIComponent(addr) +
      "&minVolume=" + min + "&maxVolume=" + CMC_SWAPS_TOP + "&limit=100" + (last ? "&lastId=" + encodeURIComponent(last) : ""));
    const page = got && cmcSwapsPage(got.body, addr, chain, from);
    if (!page) { cut = true; break; }   // جواب نیامد یا وقت تمام شد
    legs = legs.concat(page.legs); raw += page.raw; pages++;
    const c = { min, full: page.full, since: page.full ? from : page.oldest, rows: cmcSwapsNet(legs, min) };
    if (!best || rank(c) > rank(best) || (rank(c) === rank(best) && (c.full ? c.min < best.min : c.since < best.since))) { best = c; src = got.src; }
    if (page.full && (c.rows.length >= CMC_SWAPS_ENOUGH || min <= first)) break;
    // n = بارِ کلِ بازه در این آستانه: ۱ یعنی حدودِ ۴۰ معامله که در دو صفحه جا می‌شود. برای تکه‌ی ناقص از سرعتِ همان تکه
    const times = page.full ? 1 : span / Math.max(1, now - page.oldest);
    const here = { min, n: Math.max(c.rows.length * times / CMC_SWAPS_AIM, raw * times / CMC_SWAPS_ROOM, 1 / CMC_SWAPS_AIM) };
    // تا اولِ بازه چیزی نمانده: ورقِ بعدیِ همین آستانه؛ بالا بردنش فقط معامله‌های واقعی را هم می‌ریزد
    if (!page.full && here.n <= 1.5 && pages * (times - 1) <= CMC_SWAPS_TRIES - 1 - i) { last = page.last; continue; }
    if (page.full) hi = here; else lo = here;
    // از آستانه‌ی یادمانده شروع شد و پایین‌ترش دیده نشده: خودِ first هم هنوز پرسیدنی است
    if (!lo) lo = { min: first * 0.99, n: hi.n * (min / first) ** 1.5 };
    const slope = hi ? Math.max(0.5, Math.log(lo.n / hi.n) / Math.log(hi.min / lo.min)) : 1.5, at = hi || lo;
    const want = at.min * at.n ** (1 / slope);
    min = hi ? niceBetween(lo.min, hi.min, want) : niceUsd(Math.min(CMC_SWAPS_TOP / 2, Math.max(want, lo.min * 1.4)));
    if (!min || (!hi && min <= lo.min)) break;
    legs = []; raw = 0; pages = 0; last = "";
  }
  if (!best) return fail(502, "upstream");
  const keep = cut ? 60 : ttl;   // جست‌وجو نیمه‌کاره ماند: همین تکه درست است ولی زود دوباره می‌پرسیم

  const headers = {
    ...CORS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=" + keep,
    "x-zaexa-src": src,
  };
  const payload = JSON.stringify({ min: best.min, since: best.since, trades: best.rows });
  if (store) {
    const puts = [store.put(cacheKey, new Response(payload, { status: 200, headers }))];
    if (best.full && best.rows.length && best.min !== sizes[tf])
      puts.push(store.put(hintKey, new Response(JSON.stringify({ ...sizes, [tf]: best.min }), { headers: { "cache-control": "public, max-age=86400" } })));
    const put = Promise.all(puts);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  }
  return new Response(payload, { status: 200, headers });
}


/* ۵ نوامبر: /cg/mcap/<coingecko_id> — مارکت‌کپ و FDV هم‌دامنه از CoinGecko.
   چرا: در GeckoTerminal برای توکن‌های چندزنجیره‌ای market_cap_usd مارکت‌کپ
   *جهانی* کوین‌گکو است ولی fdv_usd قیمت × عرضه‌ی *فقط روی Base* (USDC: ۷۰.۷B در
   برابر ۴.۳B). هر دو عدد از /coins/markets می‌آیند و هم‌دامنه‌اند.
   🔴 کلید فقط در هدر (x-cg-demo-api-key، همان میزبان و هدرِ gtUpstream — کد فقط
   کلیدِ Demo را می‌شناسد)، هرگز در URL. بدون کلید یا با کلیدِ افتاده → بی‌کلید.
   فقط پاسخِ موفق ۱۲ ساعت کش می‌شود؛ خطا و «ردیفِ خالی» هرگز.
   ۱۶ دسامبر — ۱۸۷ تا 502 در هفته، همه‌شان شکستِ خودِ CoinGecko (۴۲۹/مهلت)، نه کوینِ ناشناخته. پس سه کشِ تازه،
   همه فقط Cache API (هیچ KV write، هیچ درخواستِ بیشتر به CoinGecko):
   • last/<id> — آخرین جوابِ درست، ۷ روز. اگر CoinGecko جواب نداد: همان با ۲۰۰ و stale:true و `at`ِ قدیمی (max-age=300).
   • fail/<id> — نشانه‌ی شکست، ۵ دقیقه، فقط وقتی last-good نداریم؛ در این بازه بی‌تماس فوراً همان 502.
   • none/<id> — CoinGecko با ۲۰۰ جواب داد ولی ردیفی برای id نبود («پیدا نشد»، نه شکست): ۴۰۴ با nulls، ۱ ساعت.
     هرگز جای last-good نمی‌نشیند. «شکست» = وضعیتِ غیر۲۰۰/مهلت/JSONِ خراب/بدنه‌ی غیرآرایه ؛ ردیفی که mc و fdv هر دو null دارد «پیدا نشد» حساب می‌شود. */
const CG_MARKETS_URL = "https://api.coingecko.com/api/v3/coins/markets";
const CG_MCAP_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const CG_MCAP_TIMEOUT_MS = 6000;
const CG_MCAP_MAX_BYTES = 65536;
const CG_MCAP_STORE_S = 12 * 3600;
const CG_MCAP_BROWSER_S = 3600;
const CG_MCAP_LAST_S = 7 * 86400;
const CG_MCAP_FAIL_S = 300;
const CG_MCAP_NONE_S = 3600;
const CG_MCAP_STALE_BROWSER_S = 300;
async function cgMcapCall(url, headers) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CG_MCAP_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: ac.signal });
    if (!res.ok) return { status: res.status, body: null };
    const chunks = [];
    let n = 0;
    const rd = res.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      if (n > CG_MCAP_MAX_BYTES) { try { rd.cancel(); } catch (e) { /* مهم نیست */ } return { status: res.status, body: null }; }
      chunks.push(value);
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return { status: res.status, body: JSON.parse(new TextDecoder().decode(buf)) };
  } catch (e) {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}
const cgNum = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
async function cgMcapRoute(request, url, ctx, env) {
  if (!rateOk(request, "cg", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") return fail(405, "only GET");
  const id = url.pathname.slice("/cg/mcap/".length);
  if (!CG_MCAP_ID.test(id)) return fail(400, "bad id");

  const store = cacheStore();
  const cacheKey = new Request("https://cg-mcap.zaexa.internal/" + id, { method: "GET" });
  const lastKey = new Request("https://cg-mcap.zaexa.internal/last/" + id, { method: "GET" });
  const failKey = new Request("https://cg-mcap.zaexa.internal/fail/" + id, { method: "GET" });
  const noneKey = new Request("https://cg-mcap.zaexa.internal/none/" + id, { method: "GET" });
  const out = (obj, status, cc) => new Response(JSON.stringify(obj), { status, headers: {
    ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": cc } });
  const keep = async (k, obj, status, seconds) => {
    if (!store) return;
    const put = store.put(k, out(obj, status, "public, max-age=" + seconds));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  };
  const nulls = { id, mc: null, fdv: null };
  if (store) {
    try {
      const hit = await store.match(cacheKey);
      if (hit) return out(await hit.json(), 200, "public, max-age=" + CG_MCAP_BROWSER_S);
      if (await store.match(noneKey)) return out(nulls, 404, "no-store");
      if (await store.match(failKey)) return out(nulls, 502, "no-store");
    } catch (e) { /* کش خراب = بی‌کش */ }
  }

  // ۲۱ دسامبر: سایتِ دیگر فقط جوابِ کش‌شده را می‌گیرد؛ تماسِ تازه سهمیه‌ی ماست
  if (foreignSite(request)) return fail(403, "origin not allowed");
  const q = "?vs_currency=usd&ids=" + id;
  const key = (env && typeof env.CG_KEY === "string" && env.CG_KEY) || "";
  let r = null;
  if (key && cgKeyDownUntil <= Date.now() && hourBudgetOk("cgkey", CG_KEYED_PER_HOUR)) {
    r = await cgMcapCall(CG_MARKETS_URL + q, { accept: "application/json", "x-cg-demo-api-key": key });
    cgUsage(env, "cg-mcap", r.status, request.cf?.asn);
    if (r.status === 429 || r.status === 401 || r.status === 403) { cgKeyDownUntil = Date.now() + CG_KEY_DOWN_MS; r = null; }
  }
  if (!r || !r.body) {
    if (!r || r.status === 0 || r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500 || !key)
      r = await cgMcapCall(CG_MARKETS_URL + q, { accept: "application/json" });
  }
  const answered = !!(r && Array.isArray(r.body));
  const row = answered ? r.body.find((x) => x && x.id === id) : null;
  const mc = row ? cgNum(row.market_cap) : null;
  const fdv = row ? cgNum(row.fully_diluted_valuation) : null;
  if (answered && (!row || (mc === null && fdv === null))) {
    // CoinGecko جواب داد و برای این کوین عددی ندارد (ردیف نیست، یا ردیف هست ولی mc و fdv هر دو null): شکست نیست، last-good را هم لمس نمی‌کند
    await keep(noneKey, nulls, 200, CG_MCAP_NONE_S);   // نشانه‌ی داخلی: همیشه ۲۰۰ تا Cache API هیچ‌وقت وضعیتِ غیرمعمول نبیند
    return out(nulls, 404, "no-store");
  }
  if (mc === null && fdv === null) {
    if (store) {
      try {
        const last = await store.match(lastKey);
        if (last) {
          const old = await last.json();
          return out({ id, mc: old.mc, fdv: old.fdv, at: old.at, stale: true }, 200, "public, max-age=" + CG_MCAP_STALE_BROWSER_S);
        }
      } catch (e) { /* کش خراب = بی‌last-good */ }
    }
    await keep(failKey, nulls, 200, CG_MCAP_FAIL_S);
    return out(nulls, 502, "no-store");
  }

  const payload = { id, mc, fdv, at: new Date().toISOString() };
  await keep(cacheKey, payload, 200, CG_MCAP_STORE_S);
  await keep(lastKey, payload, 200, CG_MCAP_LAST_S);
  return out(payload, 200, "public, max-age=" + CG_MCAP_BROWSER_S);
}

/* ۶ نوامبر: /pnl/<توکن>/<کیف> — سود/زیانِ تقریبیِ یک کیف روی یک توکنِ Base، فقط از
   انتقال‌های خودِ کیف (Alchemy alchemy_getAssetTransfers روی env.BASE_RPC).
   خرید = توکنی که آمد با پولی که در همان tx از کیف رفت (ETH/WETH/USDC)؛ فروش برعکس.
   🔴 URLِ BASE_RPC کلید را در خودش دارد: هرگز در پاسخ، لاگ یا خطا نمی‌آید.
   🔴 مقدارِ نامعلوم null می‌ماند، هرگز صفر یا حدس. شکست هرگز کش نمی‌شود؛ پاسخِ ناقص
   (قیمتِ اتر نیامد ولی لازم بود) هم کش نمی‌شود. قیمتِ توکن را کلاینت با ?p می‌دهد،
   پس کش فقط بخشِ مستقل از p را نگه می‌دارد و holding/pnl هر بار از p ساخته می‌شود. */
const PNL_ADDR = /^0x[0-9a-fA-F]{40}$/;
const PNL_TIMEOUT_MS = 8000;
const PNL_MAX_BYTES = 2 * 1024 * 1024;
const PNL_STORE_S = 600;
const PNL_BROWSER_S = 300;
const PNL_P_MAX = 1e9;
const PNL_LC = (a) => String(a).toLowerCase();

// یک JSON-RPC POST با سقفِ حجمِ بدنه و مهلت؛ فقط { status, body } برمی‌گردد، هرگز URL.
function pnlRpc(rpcUrl, method, params) {
  return pnlPost(rpcUrl, { jsonrpc: "2.0", id: 1, method, params });
}
// دسته: calls = [[method, params], …] → آرایه‌ی result به همان ترتیب (null برای هر خطا/نبود)، یا null اگر کلِ دسته شکست
async function pnlRpcBatch(rpcUrl, calls) {
  if (!calls.length) return [];
  const r = await pnlPost(rpcUrl, calls.map(([method, params], i) => ({ jsonrpc: "2.0", id: i + 1, method, params })));
  if (r.status !== 200 || !Array.isArray(r.body)) return null;
  const out = calls.map(() => null);
  for (const x of r.body) {
    if (x && Number.isInteger(x.id) && x.id >= 1 && x.id <= calls.length && !x.error && x.result != null) out[x.id - 1] = x.result;
  }
  return out;
}
async function pnlPost(rpcUrl, payload, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs || PNL_TIMEOUT_MS);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST", headers: { "content-type": "application/json" }, redirect: "manual",
      body: JSON.stringify(payload), signal: ac.signal,
    });
    if (!res || !res.body) return { status: res ? res.status : 0, body: null };
    const chunks = [];
    let n = 0;
    const rd = res.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      if (n > PNL_MAX_BYTES) { try { rd.cancel(); } catch (e) { /* مهم نیست */ } return { status: res.status, body: null }; }
      chunks.push(value);
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    let body = null;
    try { body = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { /* بدنه‌ی نامعتبر */ }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

// یک پرس‌وجوی alchemy_getAssetTransfers. خروجی: { transfers, more } یا { err: "category"|"upstream" }
async function pnlTransfers(rpcUrl, filter) {
  const r = await pnlRpc(rpcUrl, "alchemy_getAssetTransfers", [{
    fromBlock: "0x0", order: "asc", withMetadata: false, excludeZeroValue: true, maxCount: "0x3e8", ...filter }]);
  const j = r.body;
  if (j && typeof j === "object" && j.error) {
    // تنها جایی که به متن نگاه می‌کنیم: رد شدنِ دسته‌ی internal برای Base (کدِ عددیِ پایدار ندارد)
    const msg = typeof j.error.message === "string" ? j.error.message : "";
    return { err: /categor|internal/i.test(msg) ? "category" : "upstream" };
  }
  if (r.status !== 200 || !j || !j.result || !Array.isArray(j.result.transfers)) return { err: "upstream" };
  return { transfers: j.result.transfers, more: typeof j.result.pageKey === "string" && j.result.pageKey !== "" };
}

// مقدارِ اعشاری: value الکمی، وگرنه rawContract.value با decimals؛ نامعلوم → null
function pnlAmt(t, fallbackDec) {
  if (typeof t.value === "number" && Number.isFinite(t.value) && t.value >= 0) return t.value;
  const rc = t.rawContract;
  if (rc && typeof rc.value === "string" && /^0x[0-9a-fA-F]+$/.test(rc.value)) {
    const dec = typeof rc.decimal === "string" && /^0x[0-9a-fA-F]+$/.test(rc.decimal) ? parseInt(rc.decimal, 16) : fallbackDec;
    if (Number.isInteger(dec) && dec >= 0 && dec <= 36) {
      const v = Number(BigInt(rc.value)) / 10 ** dec;
      if (Number.isFinite(v)) return v;
    }
  }
  return null;
}

// پای «پول» یک انتقال: ETH (بومی یا WETH) یا USDC؛ هر چیزِ دیگر null
function pnlQuoteLeg(t) {
  const rc = t.rawContract || {};
  const addr = typeof rc.address === "string" ? PNL_LC(rc.address) : null;
  if (t.category === "erc20") {
    if (addr === PNL_LC(WETH_ADDR)) { const a = pnlAmt(t, 18); return a == null ? null : { k: "eth", a }; }
    if (addr === PNL_LC(USDC_ADDR)) { const a = pnlAmt(t, 6); return a == null ? null : { k: "usd", a }; }
    return null;
  }
  if ((t.category === "external" || t.category === "internal") && t.asset === "ETH" && !addr) {
    const a = pnlAmt(t, 18); return a == null ? null : { k: "eth", a };
  }
  return null;
}

// قیمتِ ETH/USD از همان کاناریِ verdict (canaryUsdPerEth)، با eth_call روی BASE_RPC و بعد VD_RPCS
async function pnlEthUsd(env) {
  const c = canaryCall();
  for (const rpcUrl of baseRpcsFor(env).slice(0, 3)) {
    const r = await pnlRpc(rpcUrl, "eth_call", [{ to: c.to, data: c.data }, "latest"]);
    const res = r.status === 200 && r.body && typeof r.body.result === "string" ? r.body.result : null;
    const p = res ? canaryUsdPerEth({ canary: { result: res } }) : null;
    if (p != null) return p;
  }
  return null;
}

const pnlR2 = (v) => Math.round(v * 100) / 100;
const pnlR6 = (v) => Math.round(v * 1e6) / 1e6;

/* ۶ نوامبر — مبلغِ یک خرید/فروشِ «بی‌پرداخت» از رسیدِ خودِ tx: پولِ آن به کیفِ دیگری رفته یا از
   موجودیِ ربات آمده (ری‌بوت: ۸۰٫۵ هزار توکن در استخرِ v4 فروخته شد، ۰٫۶۲۶ ETH به آدرسِ دیگری رفت و
   موجودیِ امضاکننده فقط به‌اندازه‌ی کارمزد کم شد). مبلغ = آنچه استخر رد و بدل کرد:
   - استخرِ عادی (v2/v3/آئرودروم): آدرسی که توکن را داد (خرید) یا گرفت (فروش) و همان‌جا WETH/USDC
     در جهتِ درست جابه‌جا شد؛
   - PoolManagerِ v4: رویدادِ Swap با کلیدِ استخر (currency0/1 از PositionManager.poolKeys)؛ مقادیر
     از دیدِ فراخوان‌اند (منفی = پرداخت به استخر) — روی زنجیره سنجیده شد.
   🔴 هر ابهام → null (بی‌پرداخت می‌ماند): مسیرِ چندمرحله‌ای از جفتِ غیرِ پول، شناسه‌ی v4 بی‌کلید که
   توکن از PoolManager رد شده، فرستنده‌ی توکن بی‌پولِ دیده‌شده در خرید. اگر چند کیف در یک tx خریدند/
   فروختند، سهمِ این کیف (اگر ≥۸۰٪ نبود — باقی را مالیاتِ توکن فرض می‌کنیم) نسبتاً حساب می‌شود.
   keyOf: Map(poolId → { c0, c1 }) با آدرس‌های lowercase. خروجی { eth, usd } یا null. */
export const PNL_V4_SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
export const PNL_V4_POSM = "0x7c5f5a4bbd8fd63184577525326123b519429bdc";   // PositionManagerِ v4 روی Base (اسنادِ یونی‌سواپ)، poolKeys(bytes25) = 0x86b6be7d
const PNL_I128 = (w) => { let b = BigInt("0x" + w); if (b >= 1n << 255n) b -= 1n << 256n; return b; };
export function pnlV4SwapIds(logs) {
  const ids = new Set();
  for (const l of Array.isArray(logs) ? logs : []) {
    if (l && l.removed !== true && PNL_LC(l.address) === PNL_LC(V4_POOL_MANAGER) && Array.isArray(l.topics)
      && PNL_LC(l.topics[0]) === PNL_V4_SWAP_TOPIC && /^0x[0-9a-fA-F]{64}$/.test(String(l.topics[1]))) ids.add(PNL_LC(l.topics[1]));
  }
  return [...ids];
}
export function pnlSwapQuote(logs, token, holder, keyOf) {
  const T = PNL_LC(token), H = PNL_LC(holder), PM = PNL_LC(V4_POOL_MANAGER), W = PNL_LC(WETH_ADDR), U = PNL_LC(USDC_ADDR);
  const nets = { [T]: new Map(), [W]: new Map(), [U]: new Map() };
  let tViaPm = false;
  const swaps = [];
  for (const l of Array.isArray(logs) ? logs : []) {
    if (!l || l.removed === true || !Array.isArray(l.topics)) continue;
    const a = PNL_LC(l.address), t = l.topics;
    if (a === PM && PNL_LC(t[0]) === PNL_V4_SWAP_TOPIC) {
      if (typeof l.data !== "string" || !/^0x[0-9a-fA-F]{128,}$/.test(l.data) || !/^0x[0-9a-fA-F]{64}$/.test(String(t[1]))) return null;
      swaps.push({ id: PNL_LC(t[1]), a0: PNL_I128(l.data.slice(2, 66)), a1: PNL_I128(l.data.slice(66, 130)) });
      continue;
    }
    const m = nets[a];
    if (!m || t.length !== 3 || PNL_LC(t[0]) !== PNL_TRANSFER_TOPIC) continue;
    if (typeof l.data !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(l.data)) continue;
    const from = "0x" + PNL_LC(t[1]).slice(26), to = "0x" + PNL_LC(t[2]).slice(26), v = BigInt(l.data);
    if (a === T && (from === PM || to === PM)) tViaPm = true;
    m.set(from, (m.get(from) || 0n) - v);
    m.set(to, (m.get(to) || 0n) + v);
  }
  const nT = nets[T], dH = nT.get(H) || 0n;
  if (dH === 0n) return null;
  const buy = dH > 0n, sgn = buy ? 1n : -1n;
  let eth = 0n, usd = 0n, found = false;
  // استخرهای عادی: طرفِ مقابلِ توکن (جز کیف، PoolManager و صفر)
  const pools = new Set();
  for (const [addr, v] of nT) {
    if (addr === H || addr === PM || addr === PNL_ZERO || v === 0n || (v > 0n) === buy) continue;
    const qw = sgn * (nets[W].get(addr) || 0n), qu = sgn * (nets[U].get(addr) || 0n);   // پولی که به استخر رفت (خرید) / از آن آمد (فروش)
    if (qw > 0n || qu > 0n) { pools.add(addr); if (qw > 0n) eth += qw; if (qu > 0n) usd += qu; found = true; }
    else if (buy) return null;   // توکن از جایی بی‌پولِ دیده‌شده آمد (جفتِ غیرِ پول، مسیرِ چندمرحله‌ای) → مبهم
  }
  // v4
  for (const s of swaps) {
    const k = keyOf && keyOf.get(s.id);
    if (!k) { if (tViaPm) return null; continue; }
    let aT, aO, other;
    if (k.c0 === T) { aT = s.a0; aO = s.a1; other = k.c1; } else if (k.c1 === T) { aT = s.a1; aO = s.a0; other = k.c0; } else continue;
    if (buy ? !(aT > 0n && aO < 0n) : !(aT < 0n && aO > 0n)) continue;
    const q = aO < 0n ? -aO : aO;
    if (other === PNL_ZERO || other === W) eth += q; else if (other === U) usd += q; else return null;
    found = true;
  }
  if (!found) return null;
  // سهمِ این کیف از گیرندگان (خرید) / فرستندگانِ (فروش) توکن
  let others = 0n;
  for (const [addr, v] of nT) {
    if (addr === H || addr === PM || addr === PNL_ZERO || pools.has(addr) || v === 0n || (v > 0n) !== buy) continue;
    others += v > 0n ? v : -v;
  }
  const aH = dH > 0n ? dH : -dH;
  let ratio = Number((aH * 1000000n) / (aH + others)) / 1e6;
  if (ratio >= 0.8) ratio = 1;
  return { eth: (Number(eth) / 1e18) * ratio, usd: (Number(usd) / 1e6) * ratio };   // wei و واحدِ ۶ رقمیِ USDC
}

// join بر اساس hash — خالص، برای تست
function pnlJoin(tokIn, tokOut, qIn, qOut, ethUsd, swapLegs) {
  const inM = new Map(), outM = new Map(); // hash → مجموعِ توکن
  let unreadable = 0;   // ۲۲ دسامبر: انتقالِ بی‌مقدار (توکنِ بی‌decimals) بی‌صدا می‌افتاد و سود از تاریخچه‌ی ناقص «کامل» حساب می‌شد
  const add = (m, t) => { const a = pnlAmt(t, null); if (a == null) { unreadable++; return 0; } const h = String(t.hash).toLowerCase(); m.set(h, (m.get(h) || 0) + a); return 1; };
  let transfers = 0;
  for (const t of tokIn) transfers += add(inM, t);
  for (const t of tokOut) transfers += add(outM, t);
  const legs = (list) => {
    const m = new Map();
    for (const t of list) {
      const q = pnlQuoteLeg(t); if (!q) continue;
      const h = String(t.hash).toLowerCase();
      const e = m.get(h) || { eth: 0, usd: 0 };
      e[q.k] += q.a; m.set(h, e);
    }
    return m;
  };
  const paid = legs(qOut), got = legs(qIn); // پولی که رفت / آمد
  let boughtTok = 0, soldTok = 0, unIn = 0, unOut = 0, unInTok = 0, unOutTok = 0, fromSwap = 0;
  const unpaid = [];
  let boughtUsd = 0, soldUsd = 0;
  const side = (m, legM, other) => {
    let tok = 0, usd = 0, unTok = 0, un = 0, needNull = false;
    for (const [h, amt] of m) {
      let q = legM.get(h);
      // توکن هم آمده هم رفته در یک tx: پای پول مبهم است → بی‌پرداخت
      if (other.has(h)) { un++; unTok += amt; continue; }
      if (!q || (q.eth <= 0 && q.usd <= 0)) {
        // پولِ این tx از/به کیفِ دیگری بوده؛ مبلغ از رویدادِ معامله‌ی خودِ tx (pnlSwapQuote)، وگرنه بی‌پرداخت
        const sw = swapLegs && swapLegs.get(h);
        if (!sw) { un++; unTok += amt; unpaid.push(h); continue; }
        q = sw; fromSwap++;
      }
      tok += amt; usd += q.usd;
      if (q.eth > 0) { if (ethUsd == null) needNull = true; else usd += q.eth * ethUsd; }
    }
    return { tok, usd: needNull ? null : usd, unTok, un };
  };
  const b = side(inM, paid, outM), s = side(outM, got, inM);
  boughtTok = b.tok; soldTok = s.tok; unIn = b.un; unOut = s.un; unInTok = b.unTok; unOutTok = s.unTok;
  boughtUsd = b.usd; soldUsd = s.usd;
  const holdingTok = Math.max(0, boughtTok + unInTok - soldTok - unOutTok);
  return { unreadable,
    boughtUsd: boughtUsd == null ? null : pnlR2(boughtUsd), boughtTok: pnlR6(boughtTok),
    soldUsd: soldUsd == null ? null : pnlR2(soldUsd), soldTok: pnlR6(soldTok),
    holdingTok: pnlR6(holdingTok), transfers, unmatchedIn: unIn, unmatchedOut: unOut,
    movedOutTok: pnlR6(unOutTok), fromSwap, unpaid,
  };
}

// قیمتِ ?p: undefined = نبود، null = نامعتبر، عدد = معتبر
function pnlParseP(url) {
  if (!url.searchParams.has("p")) return undefined;
  const raw = url.searchParams.get("p");
  const n = /^[0-9]*\.?[0-9]+(?:[eE]-?[0-9]+)?$/.test(raw) ? Number(raw) : NaN;
  return !Number.isFinite(n) || n <= 0 || n > PNL_P_MAX ? null : n;
}

// بدنه‌ی پاسخ از core (مستقل از p) و p؛ holding و pnl هر بار از p ساخته می‌شود
export function pnlBody(core, p) {
  const holdingUsd = p != null && core.holdingTok != null ? pnlR2(core.holdingTok * p) : null;
  /* ۶ نوامبر — هر ورود/خروجِ توکن بی پرداختِ دیده‌شده (ربات‌هایی که از موجودیِ ازپیش‌واریزشده
     می‌پردازند، کیف‌پولِ دیگر، هدیه) هزینه/درآمد را نامعلوم می‌کند؛ صفر شمردنش سودِ جعلی می‌ساخت
     (Surplus: خریدِ ۱٬۷۸۱ دلاری «+۲٬۳۳۸» نشان داد). تاریخچه‌ی بریده هم همین‌طور. */
  const complete = !(core.unmatchedIn > 0) && !(core.unmatchedOut > 0) && core.partial !== true;
  const pnlUsd = complete && holdingUsd != null && core.soldUsd != null && core.boughtUsd != null
    ? pnlR2(core.soldUsd + holdingUsd - core.boughtUsd) : null;
  /* ۶ نوامبر — سودِ تحقق‌یافته روی بخشِ فروخته‌شده: وقتی همه‌ی ورودی‌ها پرداختِ دیده‌شده دارند (میانگینِ
     هزینه معلوم) و تاریخچه کامل است، ولی بخشی از توکن بی‌پرداخت بیرون رفته (کیف‌پولِ دیگر). سودِ کل نیست. */
  const realizedOk = pnlUsd == null && core.unmatchedOut > 0 && !(core.unmatchedIn > 0) && core.partial !== true
    && core.boughtTok > 0 && core.soldTok > 0 && core.soldTok <= core.boughtTok * (1 + 1e-9)
    && core.boughtUsd != null && core.soldUsd != null;
  const realizedUsd = realizedOk ? pnlR2(core.soldUsd - core.soldTok * (core.boughtUsd / core.boughtTok)) : null;
  return {
    wallet: core.wallet, token: core.token, boughtUsd: core.boughtUsd, boughtTok: core.boughtTok,
    soldUsd: core.soldUsd, soldTok: core.soldTok, holdingTok: core.holdingTok, holdingUsd, pnlUsd, realizedUsd,
    movedOutTok: core.movedOutTok ?? null,
    transfers: core.transfers, sinceBlock: core.sinceBlock, unmatchedIn: core.unmatchedIn,
    unmatchedOut: core.unmatchedOut, partial: core.partial, noInternal: core.noInternal, ethUsd: core.ethUsd,
    fromSwap: core.fromSwap ?? 0,
  };
}

function pnlJson(body, status, cc) {
  return new Response(JSON.stringify(body), { status, headers: {
    ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": cc } });
}

const PNL_SWAP_MAX = 20, PNL_SWAP_IDS_MAX = 8;
// رسیدهای tx‌های بی‌پرداخت (یک دسته) + کلیدِ استخرهای v4 (یک دسته) → Map(hash → { eth, usd }). شکستِ شبکه → null
async function pnlSwapLegs(rpcUrl, hashes, token, wallet) {
  const rcs = await pnlRpcBatch(rpcUrl, hashes.map((h) => ["eth_getTransactionReceipt", [h]]));
  if (rcs == null) return null;
  // tx ها وجود دارند؛ رسیدِ null یعنی خطای همان ردیف (۴۲۹ داخلِ دسته) → ناقص، کالر کش نمی‌کند
  let holes = rcs.some((r) => r == null);
  const ids = new Set();
  for (const rc of rcs) for (const id of pnlV4SwapIds(rc && rc.logs)) ids.add(id);
  const keyOf = new Map();
  const idl = [...ids].slice(0, PNL_SWAP_IDS_MAX);   // بیشتر از سقف: بقیه بی‌کلید → tx‌شان مبهم و نامعلوم
  if (idl.length) {
    const ks = await pnlRpcBatch(rpcUrl, idl.map((id) => ["eth_call", [{ to: PNL_V4_POSM, data: "0x86b6be7d" + id.slice(2, 52).padEnd(64, "0") }, "latest"]]));
    if (ks == null) return null;
    holes = holes || ks.some((r) => r == null);
    idl.forEach((id, i) => {
      const r = ks[i];
      if (typeof r !== "string" || !/^0x[0-9a-fA-F]{320}$/.test(r)) return;
      const c0 = "0x" + PNL_LC(r.slice(26, 66)), c1 = "0x" + PNL_LC(r.slice(90, 130));
      if (c1 !== PNL_ZERO) keyOf.set(id, { c0, c1 });   // استخرِ ناشناخته کلیدِ تماماً صفر می‌دهد
    });
  }
  const out = new Map();
  hashes.forEach((h, i) => {
    const rc = rcs[i];
    if (!rc || rc.status !== "0x1") return;
    const q = pnlSwapQuote(rc.logs, token, wallet, keyOf);
    if (q && (q.eth > 0 || q.usd > 0)) out.set(h, q);
  });
  out.holes = holes;
  return out;
}

// محاسبه‌ی P&L یک کیفِ مشخص (مشترکِ دو مسیر). خروجی: { core, cc } یا { fail: Response }
async function pnlWalletCore(token, wallet, ctx, env) {
  const store = cacheStore();
  const cacheKey = new Request("https://pnl.zaexa.internal/" + token + "/" + wallet, { method: "GET" });
  if (store) {
    try {
      const hit = await store.match(cacheKey);
      if (hit) return { core: await hit.json(), cc: "public, max-age=" + PNL_BROWSER_S };
    } catch (e) { /* کش خراب = بی‌کش */ }
  }

  const rpcUrl = env && typeof env.BASE_RPC === "string" ? env.BASE_RPC : "";
  if (!rpcUrl) return { fail: fail(503, "unavailable") };

  // الف/ب) توکنِ آمده و رفته
  const [a, b] = await Promise.all([
    pnlTransfers(rpcUrl, { toAddress: wallet, contractAddresses: [token], category: ["erc20"] }),
    pnlTransfers(rpcUrl, { fromAddress: wallet, contractAddresses: [token], category: ["erc20"] }),
  ]);
  if (a.err || b.err) return { fail: fail(502, "upstream") };
  const core0 = { wallet, token, partial: a.more || b.more, noInternal: false, ethUsd: null };
  if (a.transfers.length + b.transfers.length === 0) {
    const core = { ...core0, boughtUsd: null, boughtTok: null, soldUsd: null, soldTok: null, holdingTok: null,
      transfers: 0, sinceBlock: null, unmatchedIn: 0, unmatchedOut: 0 };
    if (store) {
      const put = store.put(cacheKey, new Response(JSON.stringify(core), { status: 200, headers: { "cache-control": "public, max-age=" + PNL_STORE_S } }));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
    }
    return { core, cc: "public, max-age=" + PNL_BROWSER_S };
  }
  const blocks = [...a.transfers, ...b.transfers].map((t) => parseInt(t && t.blockNum, 16)).filter((n) => Number.isFinite(n));
  const since = blocks.length ? Math.min(...blocks) : null;
  // پای پول از اولین بلاکِ توکن به بعد (پیش از آن به هیچ خریدی ربط ندارد؛ سقفِ ۱۰۰۰ را کمتر پر می‌کند)
  const fromBlock = since != null ? "0x" + since.toString(16) : "0x0";

  // پ/ت) پولِ آمده و رفته؛ internal برای Base رد شد → بدونِ آن
  const cats = ["external", "internal", "erc20"];
  let noInternal = false;
  const quote = async (dir) => {
    let r = await pnlTransfers(rpcUrl, { fromBlock, [dir]: wallet, category: cats });
    if (r.err === "category") { noInternal = true; r = await pnlTransfers(rpcUrl, { fromBlock, [dir]: wallet, category: ["external", "erc20"] }); }
    return r;
  };
  const [c, d, ethUsd] = await Promise.all([quote("toAddress"), quote("fromAddress"), pnlEthUsd(env)]);
  if (c.err || d.err) return { fail: fail(502, "upstream") };
  let j = pnlJoin(a.transfers, b.transfers, c.transfers, d.transfers, ethUsd);
  // ۶ نوامبر — tx‌های بی‌پرداخت (حداکثر PNL_SWAP_MAX): مبلغ از رویدادِ معامله‌ی خودِ tx؛ بیشتر از سقف → دست‌نخورده (نامعلوم)
  let swapFail = false;
  if (j.unpaid.length > 0 && j.unpaid.length <= PNL_SWAP_MAX) {
    const legs = await pnlSwapLegs(rpcUrl, j.unpaid, token, wallet);
    if (legs == null || legs.holes) swapFail = true;
    if (legs == null) { /* بی‌داده */ }
    else if (legs.size) j = pnlJoin(a.transfers, b.transfers, c.transfers, d.transfers, ethUsd, legs);
  }
  const { unpaid: _unpaid, unreadable: _unreadable, ...jc } = j;
  const core = { ...core0, ...jc, sinceBlock: since, noInternal, ethUsd: ethUsd == null ? null : pnlR2(ethUsd),
    partial: a.more || b.more || c.more || d.more || j.unreadable > 0 };
  // ناقص (قیمتِ اتر لازم بود و نیامد، یا خواندنِ رسیدها شکست) = شکستِ جزئی: بدونِ کش
  const incomplete = core.boughtUsd == null || core.soldUsd == null || swapFail;
  if (incomplete) return { core, cc: "no-store" };
  if (store) {
    const put = store.put(cacheKey, new Response(JSON.stringify(core), { status: 200, headers: { "cache-control": "public, max-age=" + PNL_STORE_S } }));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
  }
  return { core, cc: "public, max-age=" + PNL_BROWSER_S };
}

/* ۶ نوامبر: /pnl/<توکن>/tx/<هش>?side=buy|sell&p= — دارنده‌ی واقعیِ توکن از روی رسیدِ تراکنش.
   tx_from_address امضاکننده است (ربات/رلیر/سالور)، نه گیرنده‌ی توکن. از لاگ‌های Transfer خودِ توکن،
   خالصِ تغییرِ هر آدرس را می‌گیریم: خرید = بیشترین مثبت، فروش = بیشترین منفی. کانتراکت (روتر/
   اگرگیتور/کیف هوشمند) هرگز P&L نمی‌گیرد؛ EOA و EOAی دلگیتِ EIP-7702 (۰xef0100 + ۲۰ بایت) آری.
   🔴 رسید تغییرناپذیر است: نتیجه‌ی تعیینِ دارنده ۷ روز کش می‌شود؛ شکست/نبودِ رسید هرگز. */
const PNL_TX = /^0x[0-9a-fA-F]{64}$/;
const PNL_TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const PNL_HOLDER_STORE_S = 7 * 24 * 3600;
const PNL_ZERO = "0x" + "0".repeat(40);

function pnlHolderFromLogs(logs, token, side) {
  const net = new Map();
  for (const l of Array.isArray(logs) ? logs : []) {
    if (!l || l.removed === true || PNL_LC(l.address) !== token) continue;
    const t = l.topics;
    if (!Array.isArray(t) || t.length !== 3 || PNL_LC(t[0]) !== PNL_TRANSFER_TOPIC) continue;   // ERC-721 چهار topic دارد
    if (typeof l.data !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(l.data)) continue;
    const from = "0x" + PNL_LC(t[1]).slice(26), to = "0x" + PNL_LC(t[2]).slice(26);
    if (!PNL_ADDR.test(from) || !PNL_ADDR.test(to)) continue;
    const v = BigInt(l.data);
    net.set(from, (net.get(from) || 0n) - v);
    net.set(to, (net.get(to) || 0n) + v);
  }
  let best = null, bestV = 0n;
  for (const [addr, v] of net) {
    if (addr === PNL_ZERO) continue;   // mint/burn دارنده نیست
    if (side === "buy" ? v > bestV : v < bestV) { best = addr; bestV = v; }
  }
  return best;
}

function pnlIsEoaCode(code) {
  const c = PNL_LC(code);
  return c === "0x" || (c.startsWith("0xef0100") && c.length === 2 + 23 * 2);
}

async function pnlTxRoute(token, txHash, side, p, ctx, env) {
  const store = cacheStore();
  const hKey = new Request("https://pnl.zaexa.internal/h/" + token + "/" + txHash + "/" + side, { method: "GET" });
  let h = null;
  if (store) {
    try {
      const hit = await store.match(hKey);
      if (hit) h = await hit.json();
    } catch (e) { /* کش خراب = بی‌کش */ }
  }
  if (!h) {
    const rpcUrl = env && typeof env.BASE_RPC === "string" ? env.BASE_RPC : "";
    if (!rpcUrl) return fail(503, "unavailable");
    const rc = await pnlRpc(rpcUrl, "eth_getTransactionReceipt", [txHash]);
    if (rc.status !== 200 || !rc.body || rc.body.error) return fail(502, "upstream");
    const rec = rc.body.result;
    if (!rec || typeof rec !== "object") return fail(502, "upstream");   // pending/pruned: بدونِ کش
    const signer = PNL_ADDR.test(String(rec.from)) ? PNL_LC(rec.from) : null;
    const holder = pnlHolderFromLogs(rec.logs, token, side);
    if (!holder) h = { holder: null, signer, eoa: false, reason: "no-transfer" };
    else {
      const gc = await pnlRpc(rpcUrl, "eth_getCode", [holder, "latest"]);
      const code = gc.body && gc.body.result;
      if (gc.status !== 200 || !gc.body || gc.body.error || typeof code !== "string" || !/^0x[0-9a-fA-F]*$/.test(code))
        return fail(502, "upstream");
      const eoa = pnlIsEoaCode(code);
      h = { holder, signer, eoa, reason: eoa ? null : "contract" };
    }
    if (store) {
      const put = store.put(hKey, new Response(JSON.stringify(h), { status: 200, headers: { "cache-control": "public, max-age=" + PNL_HOLDER_STORE_S } }));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
    }
  }
  const base = { token, holder: h.holder, signer: h.signer, resolvedFrom: "receipt" };
  if (!h.eoa) return pnlJson({ ...base, reason: h.reason }, 200, "public, max-age=" + PNL_BROWSER_S);
  const r = await pnlWalletCore(token, h.holder, ctx, env);
  if (r.fail) return r.fail;
  return pnlJson({ ...pnlBody(r.core, p), ...base }, 200, r.cc);
}

async function pnlRoute(request, url, ctx, env) {
  if (!rateOk(request, "pnl", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") return fail(405, "only GET");
  const parts = url.pathname.slice("/pnl/".length).split("/");
  const isTx = parts.length === 3 && parts[1] === "tx";
  if (!isTx && parts.length !== 2) return fail(400, "bad address");
  if (!PNL_ADDR.test(parts[0])) return fail(400, "bad address");
  const token = parts[0].toLowerCase();
  const p = pnlParseP(url);
  if (isTx) {
    const side = url.searchParams.get("side");
    if (!PNL_TX.test(parts[2])) return fail(400, "bad tx");
    if (side !== "buy" && side !== "sell") return fail(400, "bad side");
    if (p === null) return fail(400, "bad price");
    return pnlTxRoute(token, parts[2].toLowerCase(), side, p, ctx, env);
  }
  if (!PNL_ADDR.test(parts[1])) return fail(400, "bad address");
  if (p === null) return fail(400, "bad price");
  const r = await pnlWalletCore(token, parts[1].toLowerCase(), ctx, env);
  if (r.fail) return r.fail;
  return pnlJson(pnlBody(r.core, p), 200, r.cc);
}

/* =====================================================================
   ۱۱ نوامبر — «Exit value»: GET /exit/holdings/<کیف> و صفحه‌ی /exit
   =====================================================================
   سؤال: «اگر همه‌ی این کیف را همین حالا بفروشم چند دلار می‌گیرم؟» این مسیر فقط *فهرستِ داراییِ* کیف را
   می‌دهد (ETH + توکن‌های ERC-20 با موجودیِ غیرصفر)؛ قیمت و کوتِ فروش را خودِ مرورگر می‌گیرد.
   • alchemy_getTokenBalances + eth_getBalance روی env.BASE_RPC (همان pnlRpcBatch: مهلت و سقفِ حجمِ بدنه).
   • 🔴 شکستِ بالادست = {err:"upstream"} با وضعیتِ غیر-۲۰۰ — هرگز فهرستِ خالی (خالی یعنی «می‌دانیم چیزی ندارد»).
   • 🔴 آدرسِ کیف هرگز در KV، لاگ یا /ev نمی‌نشیند؛ تنها جایی که هست کلیدِ کشِ ۶۰ثانیه‌ایِ Cache API است
     (مثلِ /pnl) و شکست هرگز کش نمی‌شود. URLِ BASE_RPC کلید را دارد و هرگز در پاسخ نمی‌آید.
   • بیشینه EXIT_HOLD_MAX توکن؛ بیشتر از آن (یا pageKey از بالادست) → more:true.
   • مقدارها رشته‌ی دهدهیِ خام‌اند (wei / واحدِ کوچکِ توکن)، نه عدد — تا دقت نرود.
   صفحه: /exit و /exit/<آدرس> همان سندِ اپ (/app) را سرو می‌کنند، نه یک html تازه (html تازه یک قدمِ دستیِ پنلِ کلادفلر
   می‌خواهد). /exit/<آدرس> هدرِ X-Robots-Tag: noindex می‌گیرد؛ خودِ /exit نه. */
const EXIT_HOLD_MAX = 100, EXIT_HOLD_TTL_S = 60;
const EXIT_PAGE = /^\/exit(?:\/([^/]*))?$/;
function exitJson(body, status, cc) {
  return new Response(JSON.stringify(body), { status, headers: {
    ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": cc || "no-store" } });
}
const exitUpstream = () => exitJson({ err: "upstream" }, 502);
function exitDec(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex) || hex.length > 2 + 64) return null;
  try { return BigInt(hex).toString(); } catch (e) { return null; }
}
/* ۱۵ نوامبر (۲) — کیف‌های پر از اسپم: jesse.base.eth ده‌ها هزار توکنِ هوایی دارد؛ پنج صفحه‌ی Portfolio و پنج صفحه‌ی RPC
   (هر دو به ترتیبِ آدرس) فقط آدرس‌های 0x00…–0x01… را پوشاندند (زنده: src rpc، pf:pages). خواندنِ کامل در هیچ بودجه‌ای شدنی نیست.
   پس وقتی فهرست کامل نشد، موجودیِ «توکن‌های شناخته‌شده» مستقیم پرسیده می‌شود: هزار توکنِ بزرگِ Base در کوین‌گکو بر اساسِ ارزشِ بازار
   (ثبت در کوین‌گکو خودش صافیِ ضدِ اسپم است). فهرست روزی یک بار در KV ساخته می‌شود (coins/markets دسته‌ی base-ecosystem برای
   ترتیب + coins/list?include_platform=true برای آدرسِ Base)؛ تازه‌سازی تنبل است — اولین درخواست بعد از کهنگی در پس‌زمینه، با قفلِ KV.
   موجودیِ هزار آدرس = یک دسته‌ی JSON-RPC (۱۰ تکه‌ی ۱۰۰تایی) = یک زیردرخواست. این فقط *فهرستِ نامزد* است؛ شمارش مثلِ قبل از GT و کوت. */
const EXIT_KNOWN_KEY = "exit:known:v1", EXIT_KNOWN_LOCK = "exit:known:lock";
const EXIT_HOLD_KNOWN_MAX = 200;
const EXIT_KNOWN_MAX = 1000, EXIT_KNOWN_CHUNK = 100, EXIT_KNOWN_PAGES = 4;
const EXIT_KNOWN_FRESH_MS = 24 * 3600 * 1000, EXIT_KNOWN_MEM_MS = 10 * 60 * 1000, EXIT_KNOWN_LOCK_S = 6 * 3600;   // قفلِ بلند: تازه‌سازیِ نیمه‌کاره (قطع به‌خاطرِ سقفِ CPU) سهمیه‌ی ماهانه‌ی کلیدِ کوین‌گکو را نخورد
const EXIT_KNOWN_LIST_MAX_BYTES = 24 * 1024 * 1024, EXIT_KNOWN_TIMEOUT_MS = 20000;
export const EXIT_KNOWN_WHY = Object.freeze(["cg:markets", "cg:list", "cg:empty"]);
let exitKnownMem = null;   // { at, addrs, rank: Map } — کشِ ایزوله
export function _exitKnownReset() { exitKnownMem = null; }
async function cgGetJson(url, env, maxBytes) {
  const key = env && typeof env.CG_KEY === "string" && env.CG_KEY ? env.CG_KEY : "";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), EXIT_KNOWN_TIMEOUT_MS);
  try {
    let res;
    try { res = await fetch(url, { headers: key ? { accept: "application/json", "x-cg-demo-api-key": key } : { accept: "application/json" }, signal: ac.signal }); }
    catch (e) { if (key) cgUsage(env, reportContext.getStore() ? "cron" : "other", 0); throw e; }
    if (key) cgUsage(env, reportContext.getStore() ? "cron" : "other", res.status);
    if (!res.ok || !res.body) return null;
    const chunks = []; let n = 0;
    const rd = res.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      if (n > maxBytes) { try { rd.cancel(); } catch (e) { /* مهم نیست */ } return null; }
      chunks.push(value);
    }
    const buf = new Uint8Array(n); let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return JSON.parse(new TextDecoder().decode(buf));
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
/* ساختِ فهرست. خروجی: { addrs } یا { why } (واژگانِ بسته‌ی EXIT_KNOWN_WHY). هرگز فهرستِ خالی را «ساخته شد» نمی‌نامد. */
export async function exitKnownBuild(env) {
  const ids = [];
  for (let page = 1; page <= EXIT_KNOWN_PAGES; page++) {
    const m = await cgGetJson(CG_MARKETS_URL + "?vs_currency=usd&category=base-ecosystem&order=market_cap_desc&per_page=250&page=" + page, env, 4 * 1024 * 1024);
    if (!Array.isArray(m)) { if (page === 1) return { why: "cg:markets" }; break; }
    for (const c of m) if (c && typeof c.id === "string") ids.push(c.id);
    if (m.length < 250) break;
  }
  if (!ids.length) return { why: "cg:empty" };
  const list = await cgGetJson("https://api.coingecko.com/api/v3/coins/list?include_platform=true", env, EXIT_KNOWN_LIST_MAX_BYTES);
  if (!Array.isArray(list)) return { why: "cg:list" };
  const base = new Map();
  for (const c of list) {
    const a = c && c.platforms && typeof c.platforms.base === "string" ? c.platforms.base.trim() : "";
    if (c && typeof c.id === "string" && EVM_ADDR.test(a)) base.set(c.id, a.toLowerCase());
  }
  const addrs = [], seen = new Set();
  for (const id of ids) {
    const a = base.get(id);
    if (a && !seen.has(a)) { seen.add(a); addrs.push(a); if (addrs.length >= EXIT_KNOWN_MAX) break; }
  }
  return addrs.length ? { addrs } : { why: "cg:empty" };
}
export async function exitKnownRefresh(env) {
  const kv = env && env.ZX_KV;
  if (!kv) return;
  try {
    if (await kv.get(EXIT_KNOWN_LOCK)) return;
    await kv.put(EXIT_KNOWN_LOCK, "1", { expirationTtl: EXIT_KNOWN_LOCK_S });
    const r = await exitKnownBuild(env);
    if (r.addrs) {
      await kv.put(EXIT_KNOWN_KEY, JSON.stringify({ at: Date.now(), addrs: r.addrs }));
      exitKnownMem = null;
    } else {
      // شکست فهرستِ قبلی را پاک نمی‌کند؛ فقط علت ثبت می‌شود (برای /exit/known)
      const old = await kv.get(EXIT_KNOWN_KEY, "json");
      await kv.put(EXIT_KNOWN_KEY, JSON.stringify(Object.assign({}, old && Array.isArray(old.addrs) ? old : { addrs: [] }, { lastFail: r.why, lastFailAt: Date.now() })));
    }
  } catch (e) { /* تازه‌سازی نباید چیزی را بشکند */ }
}
/* فهرستِ فعلی (از کشِ ایزوله یا KV). کهنه/خالی + ctx → تازه‌سازی در پس‌زمینه. خروجی: { addrs, rank } (شاید خالی) */
async function exitKnownGet(env, ctx) {
  const now = Date.now();
  if (exitKnownMem && now - exitKnownMem.memAt < EXIT_KNOWN_MEM_MS) return exitKnownMem;
  const kv = env && env.ZX_KV;
  let v = null;
  try { v = kv ? await kv.get(EXIT_KNOWN_KEY, "json") : null; } catch (e) { v = null; }
  const addrs = v && Array.isArray(v.addrs) ? v.addrs.filter((a) => typeof a === "string" && EVM_ADDR.test(a)).slice(0, EXIT_KNOWN_MAX) : [];
  const fresh = v && typeof v.at === "number" && now - v.at < EXIT_KNOWN_FRESH_MS && addrs.length > 0;
  if (!fresh && kv && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(exitKnownRefresh(env));
  const rank = new Map(addrs.map((a, i) => [a, i]));
  exitKnownMem = { memAt: now, addrs, rank };
  return exitKnownMem;
}
/* موجودیِ فهرستِ شناخته‌شده در یک دسته‌ی JSON-RPC. خروجی: { list:[{address,balance}], ok } — ok:false یعنی جواب نیامد (نامعلوم) */
async function exitKnownBalances(wallet, rpcUrl, addrs) {
  if (!addrs.length) return { list: [], ok: true };
  const calls = [];
  for (let i = 0; i < addrs.length; i += EXIT_KNOWN_CHUNK) calls.push(["alchemy_getTokenBalances", [wallet, addrs.slice(i, i + EXIT_KNOWN_CHUNK)]]);
  const r = await pnlRpcBatch(rpcUrl, calls);
  if (!r) return { list: [], ok: false };
  const list = [];
  let ok = true;
  for (const res of r) {
    if (!res || !Array.isArray(res.tokenBalances)) { ok = false; continue; }
    for (const t of res.tokenBalances) {
      const a = t && typeof t.contractAddress === "string" ? t.contractAddress : "";
      if (!EVM_ADDR.test(a) || t.error || t.tokenBalance == null) continue;
      const bal = exitDec(t.tokenBalance);
      if (bal != null && bal !== "0") list.push({ address: a.toLowerCase(), balance: bal });
    }
  }
  return { list, ok };
}

/* ۱۵ نوامبر — فهرستِ بریده: alchemy_getTokenBalances هر صفحه حداکثر ۱۰۰ توکن و به ترتیبِ آدرسِ قرارداد می‌دهد؛ در کیفی پر از
   اسپمِ هوایی (آدرس‌هایی که با صفرهای زیاد شروع می‌شوند) صفحه‌ی اول فقط اسپم بود و cbETH/ZORA اصلاً به فهرست نرسیدند
   (jesse.base.eth: ۹۷ توکن تا 0x011d…، more:true؛ ربات ۱۳٬۹۸۰$ گفت، دارایی ~۲۵۷ هزار$).
   حالا: (۱) اول Portfolio APIِ آلچمی (همان کلیدِ BASE_RPC) با قیمت — فقط برای *رتبه‌بندی*؛ عددِ شمرده‌شده مثلِ قبل از
   GT (استخرِ ≥ حداقلِ ذخیره) و کوتِ فروش می‌آید. (۲) شکستِ آن → همه‌ی صفحه‌های alchemy_getTokenBalances تا سقف.
   هر دو راه به همان شکلِ خروجی می‌رسند؛ ترتیبِ tokens = اهمیت (ارزشِ تخمینیِ آلچمی، نزولی) تا سقفِ ۱۰۰تاییِ بعدی و بودجه‌ی
   قیمت اول سرِ توکن‌های باارزش برود. src: "pf" | "rpc"؛ وقتی rpc، pf = علتِ شکست از واژگانِ بسته‌ی EXIT_PF_WHY. */
const EXIT_PF_PAGES = 5, EXIT_RPC_PAGES = 5, EXIT_PF_TIMEOUT_MS = 5000;
export const EXIT_PF_WHY = Object.freeze(["pf:nokey", "pf:http", "pf:shape", "pf:pages"]);
// کلیدِ آلچمی فقط از شکلِ استانداردِ URLِ BASE_RPC؛ هر شکلِ دیگر = بی‌کلید (هرگز حدس نزن)
function exitAlchemyKey(rpcUrl) {
  const m = /^https:\/\/base-mainnet\.g\.alchemy\.com\/v2\/([A-Za-z0-9_-]{8,})$/.exec(String(rpcUrl || ""));
  return m ? m[1] : null;
}
function exitPfUsd(t, bal) {
  const pr = Array.isArray(t.tokenPrices) ? t.tokenPrices.find((x) => x && x.currency === "usd") : null;
  const px = pr ? Number(pr.value) : NaN;
  const dec = t.tokenMetadata && Number.isInteger(t.tokenMetadata.decimals) ? t.tokenMetadata.decimals : null;
  if (!(px > 0) || !Number.isFinite(px) || dec == null || dec < 0 || dec > 36) return null;
  const v = Number(bal) / Math.pow(10, dec) * px;
  return Number.isFinite(v) && v >= 0 ? v : null;
}
/* فهرستِ کامل از Portfolio API. خروجی: { ok:true, list:[{address,balance,usd}], unread } یا { ok:false, why } */
async function exitPortfolio(wallet, rpcUrl) {
  const key = exitAlchemyKey(rpcUrl);
  if (!key) return { ok: false, why: "pf:nokey" };
  const url = "https://api.g.alchemy.com/data/v1/" + key + "/assets/tokens/by-address";
  const list = [], seen = new Set();
  let pageKey = null, unread = 0, eth = null;
  for (let page = 0; page < EXIT_PF_PAGES; page++) {
    const body = { addresses: [{ address: wallet, networks: ["base-mainnet"] }], withMetadata: true, withPrices: true,
      includeNativeTokens: true, includeErc20Tokens: true };
    if (pageKey) body.pageKey = pageKey;
    const r = await pnlPost(url, body, EXIT_PF_TIMEOUT_MS);
    if (r.status !== 200 || !r.body || typeof r.body !== "object") return { ok: false, why: "pf:http" };
    const d = r.body.data;
    if (!d || !Array.isArray(d.tokens)) return { ok: false, why: "pf:shape" };
    // شبکه‌ای که کامل شکست خورد (partialErrors) = نامعلوم، نه «خالی»
    if (r.body.error && Array.isArray(r.body.error.partialErrors) && r.body.error.partialErrors.length) return { ok: false, why: "pf:http" };
    for (const t of d.tokens) {
      if (!t || t.network !== "base-mainnet") continue;
      // ETHِ بومی: در اسنادِ آلچمی tokenAddress = null؛ آدرسِ صفر هم همان معنا را دارد (هرگز یک «توکن» شمرده نشود)
      if (t.tokenAddress == null || /^0x0{40}$/i.test(String(t.tokenAddress))) { const e = exitDec(t.tokenBalance); if (e != null) eth = e; continue; }
      const a = typeof t.tokenAddress === "string" ? t.tokenAddress : "";
      if (!EVM_ADDR.test(a)) { unread++; continue; }
      const bal = exitDec(t.tokenBalance);
      if (bal == null) { unread++; continue; }
      if (bal === "0") continue;
      const k = a.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ address: k, balance: bal, usd: exitPfUsd(t, bal) });
    }
    pageKey = typeof d.pageKey === "string" && d.pageKey !== "" ? d.pageKey : null;
    if (!pageKey) return eth == null ? { ok: false, why: "pf:shape" } : { ok: true, eth, list, unread };   // بی‌ETH = نامعلوم، نه صفر
  }
  return { ok: false, why: "pf:pages", list, unread, eth };   // فهرستِ نیمه‌کاره (با قیمت) نگه داشته می‌شود   // صفحه‌ها تمام نشد — rpc جایگزین؛ اگر آن هم بریده شد، more:true
}
/* پشتیبان: همه‌ی صفحه‌های alchemy_getTokenBalances تا EXIT_RPC_PAGES؛ صفحه‌ی اول در همان دسته‌ی eth_getBalance (شکلِ قبلی).
   خروجی: { eth, list, unread, more } یا null (نامعلوم) */
async function exitRpcPages(wallet, rpcUrl) {
  const list = [], seen = new Set();
  let pageKey = null, unread = 0, eth = null;
  for (let page = 0; page < EXIT_RPC_PAGES; page++) {
    const opt = { maxCount: EXIT_HOLD_MAX };
    if (pageKey) opt.pageKey = pageKey;
    const calls = [["alchemy_getTokenBalances", [wallet, "erc20", opt]]];
    if (page === 0) calls.push(["eth_getBalance", [wallet, "latest"]]);
    const r = await pnlRpcBatch(rpcUrl, calls);
    const res = r && r[0];
    if (page === 0) {
      // هر دو باید جواب داده باشند: نیمه‌جواب «نمی‌دانم» است، نه «ندارد»
      eth = r && r[1] ? exitDec(r[1]) : null;
      if (eth == null || !res || !Array.isArray(res.tokenBalances)) return null;
    } else if (!res || !Array.isArray(res.tokenBalances)) return { eth, list, unread, more: true };
    for (const t of res.tokenBalances) {
      const a = t && typeof t.contractAddress === "string" ? t.contractAddress : "";
      if (!EVM_ADDR.test(a)) { unread++; continue; }
      if (t.error || t.tokenBalance == null) { unread++; continue; }   // خواندنی نیست = نامعلوم؛ شمرده می‌شود، صفر نمی‌شود
      const bal = exitDec(t.tokenBalance);
      if (bal == null) { unread++; continue; }
      if (bal === "0") continue;                                        // صفرِ واقعی
      const k = a.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ address: k, balance: bal, usd: null });
    }
    pageKey = typeof res.pageKey === "string" && res.pageKey !== "" ? res.pageKey : null;
    if (!pageKey) return { eth, list, unread, more: false };
  }
  return { eth, list, unread, more: true };
}
/* هسته‌ی خواندنِ فهرستِ دارایی — هم مسیرِ /exit/holdings و هم خلاصه‌ی سمتِ سرور (exitSummary) از همین یک تابع می‌گذرند.
   null = بالادست جواب کاملی نداد (نامعلوم، نه «خالی»). بدونِ کش: کش کارِ مسیرِ بیرونی است. */
async function exitHoldingsCore(wallet, rpcUrl, env, ctx) {
  const pf = await exitPortfolio(wallet, rpcUrl);
  let src = "pf", eth, list, unread, more = false, why = null;
  if (pf.ok) { eth = pf.eth; list = pf.list; unread = pf.unread; }
  else if (pf.why === "pf:pages" && pf.eth != null) {
    // صفحه‌های بیشتری هست: RPC هم به ترتیبِ آدرس است و کمکی نمی‌کند — مستقیم سراغِ فهرستِ شناخته‌شده
    why = pf.why; eth = pf.eth; list = pf.list; unread = pf.unread; more = true;
  } else {
    why = pf.why;
    const rp = await exitRpcPages(wallet, rpcUrl);
    if (!rp) return null;
    src = "rpc"; eth = rp.eth; list = rp.list; unread = rp.unread; more = rp.more;
  }
  // فهرستِ ناقص → موجودیِ توکن‌های شناخته‌شده؛ خودِ کیف همچنان «کامل خوانده نشد» می‌ماند (more:true)
  let kn = null, known = null;
  if (more) {
    known = await exitKnownGet(env, ctx);
    if (known.addrs.length) {
      const kb = await exitKnownBalances(wallet, rpcUrl, known.addrs);
      const have = new Set(list.map((t) => t.address));
      let added = 0;
      for (const t of kb.list) if (!have.has(t.address)) { have.add(t.address); list.push({ address: t.address, balance: t.balance, usd: null }); added++; }
      kn = kb.ok ? "known:" + added : "known:down";
    } else kn = "known:none";
  }
  const rank = known ? known.rank : null;
  // ترتیب = اهمیت: ارزشِ تخمینیِ آلچمی نزولی؛ بی‌قیمت‌ها بعد (به ترتیبِ آدرس، پایدار). سقف بعد از مرتب‌سازی.
  /* ۱۶ نوامبر (زنده، jesse.base.eth): اسپم‌هایی که از آلچمی قیمتِ ساختگی دارند جلوی توکن‌های شناخته‌شده نشستند و سقفِ ۱۰۰ تایی
     JESSE (~۳۲ هزار$) را بیرون انداخت. ترتیب حالا: (۱) شناخته‌شده‌ها به ترتیبِ ارزشِ بازار، (۲) بقیه با قیمتِ آلچمی نزولی، (۳) بی‌قیمت‌ها به ترتیبِ آدرس.
     بی‌فهرستِ شناخته‌شده (کیفِ کامل‌خوانده) همه‌ی rkها بی‌نهایت است و ترتیب همان «قیمتِ آلچمی نزولی» قبلی است. */
  const rk = (t) => (rank && rank.has(t.address) ? rank.get(t.address) : Infinity);
  list.sort((x, y) => (rk(x) === rk(y) ? 0 : rk(x) < rk(y) ? -1 : 1) || (y.usd == null ? -1 : y.usd) - (x.usd == null ? -1 : x.usd)
    || (x.address < y.address ? -1 : x.address > y.address ? 1 : 0));
  // سقف: ۱۰۰؛ وقتی شناخته‌شده‌های پیداشده بیشترند، همه‌شان تا EXIT_HOLD_KNOWN_MAX (بودجه‌ی قیمت: ۸ دسته‌ی ۲۵تایی)
  const knownHeld = rank ? list.filter((t) => rank.has(t.address)).length : 0;
  const cap = knownHeld > EXIT_HOLD_MAX ? EXIT_HOLD_KNOWN_MAX : EXIT_HOLD_MAX;   // جا برای قیمت‌دارهای ناشناس هم بماند
  if (list.length > cap) more = true;
  const tokens = list.slice(0, cap).map((t) => ({ address: t.address, balance: t.balance }));
  const body = { eth, tokens, more, src };
  if (why) body.pf = why;
  if (kn) body.kn = kn;
  if (unread > 0) body.unread = unread;
  return body;
}
/* ۱۷ نوامبر — Exit value روی سولانا: GET /exit/holdings/sol/<کیف> — همان شکلِ پاسخِ Base ({eth, tokens, more, unread})
   تا صفحه کمترین تغییر را بخواهد: eth = لمپورت‌های SOL، tokens = mint‌ها (🔴 base58، حساس به بزرگی/کوچکی — هرگز lowercase).
   منبع: getBalance + getTokenAccountsByOwner (jsonParsed) روی هر دو برنامه‌ی توکن (SPL و Token-2022) از SOL_RPC و سپس
   فهرستِ عمومیِ VD_SOL_RPCS (solRpcsFor). موجودیِ چند حسابِ یک mint جمع می‌شود. سقفِ ۲۰۰ mint؛ بیشتر → more:true.
   هر شکستِ هر سه خواندن = null (نامعلوم، نه «خالی»). آدرس هرگز در KV/لاگ/ev نمی‌رود؛ کشِ ۶۰ثانیه‌ای مثلِ Base. */
const SOL_TOKEN_PROGRAMS = Object.freeze(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const EXIT_SOL_HOLD_MAX = 200, EXIT_SOL_TIMEOUT_MS = 8000;
async function exitSolRpc(rpcs, method, params) {
  for (const u of rpcs) {
    const r = await pnlPost(u, { jsonrpc: "2.0", id: 1, method, params }, EXIT_SOL_TIMEOUT_MS);
    if (r.status === 200 && r.body && typeof r.body === "object" && "result" in r.body && !r.body.error) return r.body.result;
  }
  return undefined;   // هیچ RPCای جواب نداد
}
export async function exitSolHoldingsCore(owner, env) {
  const rpcs = solRpcsFor(env);
  const [bal, ...progs] = await Promise.all([exitSolRpc(rpcs, "getBalance", [owner, { commitment: "confirmed" }])]
    .concat(SOL_TOKEN_PROGRAMS.map((pid) => exitSolRpc(rpcs, "getTokenAccountsByOwner", [owner, { programId: pid }, { encoding: "jsonParsed", commitment: "confirmed" }]))));
  const lamports = bal && typeof bal === "object" ? bal.value : undefined;
  if (!Number.isSafeInteger(lamports) || lamports < 0) return null;
  const sums = new Map();
  let unread = 0;
  for (const res of progs) {
    if (!res || typeof res !== "object" || !Array.isArray(res.value)) return null;
    for (const acc of res.value) {
      const info = acc && acc.account && acc.account.data && acc.account.data.parsed && acc.account.data.parsed.info;
      const mint = info && typeof info.mint === "string" ? info.mint : "";
      const amt = info && info.tokenAmount && typeof info.tokenAmount.amount === "string" ? info.tokenAmount.amount : "";
      if (!isSolMintStr(mint) || !/^[0-9]{1,30}$/.test(amt)) { unread++; continue; }
      if (amt === "0" || /^0+$/.test(amt)) continue;
      sums.set(mint, (sums.get(mint) || 0n) + BigInt(amt));
    }
  }
  const tokens = [...sums].map(([address, b]) => ({ address, balance: b.toString() }));
  const body = { eth: String(lamports), tokens: tokens.slice(0, EXIT_SOL_HOLD_MAX), more: tokens.length > EXIT_SOL_HOLD_MAX, chain: "solana" };
  if (unread > 0) body.unread = unread;
  return body;
}

async function exitHoldingsRoute(request, url, ctx, env) {
  if (!rateOk(request, "exit", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") return fail(405, "only GET");
  const rest = url.pathname.slice("/exit/holdings".length);
  if (!rest.startsWith("/")) return fail(400, "bad address");
  if (rest.startsWith("/sol/")) {
    const owner = rest.slice("/sol/".length);
    if (!isSolMintStr(owner)) return fail(400, "bad address");
    const storeS = cacheStore();
    const keyS = new Request("https://exit.zaexa.internal/hs/" + owner, { method: "GET" });   // base58 همان‌طور که هست
    if (storeS) {
      try { const hit = await storeS.match(keyS); if (hit) return exitJson(await hit.json(), 200, "public, max-age=" + EXIT_HOLD_TTL_S); }
      catch (e) { /* کش خراب = بی‌کش */ }
    }
    const bodyS = await exitSolHoldingsCore(owner, env);
    if (!bodyS) return exitUpstream();
    if (storeS) {
      const put = storeS.put(keyS, new Response(JSON.stringify(bodyS), { status: 200, headers: { "cache-control": "public, max-age=" + EXIT_HOLD_TTL_S } }));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
    }
    return exitJson(bodyS, 200, "public, max-age=" + EXIT_HOLD_TTL_S);
  }
  const addr = rest.slice(1);
  if (!PNL_ADDR.test(addr)) return fail(400, "bad address");
  const wallet = addr.toLowerCase();

  const store = cacheStore();
  const cacheKey = new Request("https://exit.zaexa.internal/h/" + wallet, { method: "GET" });
  if (store) {
    try {
      const hit = await store.match(cacheKey);
      if (hit) return exitJson(await hit.json(), 200, "public, max-age=" + EXIT_HOLD_TTL_S);
    } catch (e) { /* کش خراب = بی‌کش */ }
  }
  const rpcUrl = env && typeof env.BASE_RPC === "string" ? env.BASE_RPC : "";
  if (!rpcUrl) return exitUpstream();
  const body = await exitHoldingsCore(wallet, rpcUrl, env, ctx);
  if (!body) return exitUpstream();
  if (store) {
    const put = store.put(cacheKey, new Response(JSON.stringify(body), { status: 200,
      headers: { "cache-control": "public, max-age=" + EXIT_HOLD_TTL_S } }));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else await put;
  }
  return exitJson(body, 200, "public, max-age=" + EXIT_HOLD_TTL_S);
}
/* =====================================================================
   ۱۱ نوامبر — کارتِ پیش‌نمایشِ Exit value: exitSummary، /og/exit/<آدرس>.png، تگ‌های /exit/<آدرس>
   =====================================================================
   وقتی کسی لینکِ /exit/<آدرس> را در ایکس/تلگرام می‌گذارد، ربات جاوااسکریپت اجرا نمی‌کند؛ پس عددهای *آن کیف* باید سمتِ سرور
   حساب شوند — با همان قواعدِ صفحه (worker/exit.js؛ ثابت‌ها یک منبع و با web/index.html تست می‌شوند).
   • هلدینگ: همان exitHoldingsCore که /exit/holdings دارد. قیمت و ذخیره‌ی استخرِ برتر: همان gtUpstream، دسته‌های ۲۵تایی.
   • کوت: یک درخواستِ JSON-RPCِ واحد به BASE_RPC (بعد VD_RPCS) که چند eth_callِ Multicall3.aggregate3 دارد — فروشِ *کلِ*
     موجودی → WETH روی همه‌ی صرافی‌هایی که verdict.js بلد است (همان encoderها)؛ بهترینِ مثبت. کارمزدِ اجراکننده در همان
     درخواست خوانده می‌شود. توکنِ فقط-v4 یا بی‌کوت = Unknown (نه صفر). USDC فقط مقصدِ دوم در کلاینت است؛ اینجا نیست
     (کفِ محافظه‌کارانه — «Floor»).
   • 🔴 بودجه: کلِ محاسبه زیرِ یک متر (makeSubMeter) با سقفِ صریحِ EXIT_SUBREQ_BUDGET اجرا می‌شود؛ fetchِ بعد از سقف
     پرتاب می‌شود و هرچه کوت/قیمت نگرفته Unknown می‌ماند — هرگز صفر. (همان AsyncLocalStorage‌ی گذرِ ساعتی؛ Cache API
     داخلِ محاسبه خاموش است و کش فقط روی لایه‌ی بیرونی است.)
   • کش: خلاصه ۱۰ دقیقه، فقط Cache API (کلیدِ ساختگیِ exit.zaexa.internal/s/<کیف>). 🔴 آدرسِ کیف هرگز در KV، لاگ یا /ev
     نمی‌نشیند؛ تنها جاهایش کلیدِ Cache API و یک Mapِ درون‌حافظه‌ی همان isolate (ادغامِ دو درخواستِ هم‌زمان) است.
   • تلگرام صفحه را بر اساسِ آدرسِ *صفحه* کش می‌کند (نه تصویر) — پس عددِ داخلِ تصویر فقط برای اولین بار/لینکِ تازه تازه
     است؛ ?r=<سطلِ ۱۰دقیقه‌ای> روی آدرسِ تصویر کلیدِ کشِ لبه و ربات‌های بی‌کشِ صفحه را می‌چرخاند (قراردادِ ?r= در zaexa_og). */
const EXIT_PRICE_TIMEOUT_MS = 4000;
const EXIT_PAGE_WAIT_MS = 3500;      // صفحه‌ی /exit/<آدرس> برای رباتِ پیش‌نمایش تا این‌قدر منتظرِ عدد می‌ماند
const EXIT_IMG_WAIT_MS = 8000;       // تصویر تا این‌قدر؛ بعد کارتِ عمومی (محاسبه در پس‌زمینه ادامه می‌دهد و کش را پر می‌کند)
const exitInflight = new Map();      // کیف → Promise (فقط حافظه‌ی همین isolate)

async function exitPricesServer(addrs, env, st, sol) {
  const info = new Map(), failed = new Set();
  // 🔴 سولانا (sol=true): mintها حساس به بزرگی/کوچکی‌اند — هرگز lowercase نمی‌شوند؛ Base مثلِ قبل lowercase
  const list = [...new Set(sol ? addrs : addrs.map((a) => a.toLowerCase()))];
  for (let i = 0; i < list.length; i += EXIT_BATCH) {
    const batch = list.slice(i, i + EXIT_BATCH);
    if (st.blown) { batch.forEach((a) => failed.add(a)); continue; }      // بودجه تمام: نپرس، Unknown بماند
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), EXIT_PRICE_TIMEOUT_MS);
    try {
      const { res } = await gtUpstream("networks/" + (sol ? "solana" : "base") + "/tokens/multi/" + batch.join(",") + "?include=top_pools", env, { signal: ac.signal });
      if (!res || !res.ok) throw new Error("status");
      exitParsePrices(await res.json(), info, sol === true);
    } catch (e) { batch.forEach((a) => failed.add(a)); }
    finally { clearTimeout(timer); }
  }
  return { info, failed };
}

/* یک درخواستِ JSON-RPC با چند aggregate3: [feeBps] + تکه‌های توکن (مرزِ تکه روی توکن).
   خروجی: Map(آدرسِ توکن → بهترین خروجیِ WETH (BigInt) یا null) + feeBps. توکنی که تکه‌اش هیچ‌جا جواب نگرفت اصلاً در Map نیست
   (کالر آن را Unknown می‌گذارد). */
async function exitQuoteServer(tokenRows, env, st) {
  const chunks = [];
  let cur = null;
  for (const r of tokenRows) {
    const probes = exitProbesFor(r.addr, r.bal);
    if (!cur || cur.calls.length + probes.length > EXIT_MC_CHUNK) { cur = { calls: [], items: [] }; chunks.push(cur); }
    cur.items.push({ r, probes, at: cur.calls.length });
    for (const p of probes) cur.calls.push({ to: p.to, data: p.data });
  }
  const mkReq = (id, calls) => ({ jsonrpc: "2.0", id, method: "eth_call",
    params: [{ to: MULTICALL3, data: encodeAggregate3(calls) }, "latest"] });
  const feeCalls = [{ to: EXIT_EXECUTOR, data: SEL_FEE_BPS }];
  let feeRes = null;
  const out = new Map();
  const pending = new Set(chunks.map((_, i) => i));
  for (const rpc of baseRpcsFor(env).slice(0, VD_MAX_ENDPOINTS)) {
    if (!pending.size || st.blown) break;
    const reqs = [];
    if (feeRes == null) reqs.push(mkReq(0, feeCalls));
    for (const ci of pending) reqs.push(mkReq(ci + 1, chunks[ci].calls));
    const r = await pnlPost(rpc, reqs);
    if (r.status !== 200 || !Array.isArray(r.body)) continue;
    for (const x of r.body) {
      if (!x || !Number.isInteger(x.id) || x.error || typeof x.result !== "string") continue;
      if (x.id === 0) { const d = decodeAggregate3(x.result, 1); if (d) feeRes = d; continue; }
      const ci = x.id - 1;
      if (!pending.has(ci)) continue;
      const ch = chunks[ci];
      const d = decodeAggregate3(x.result, ch.calls.length);
      if (!d) continue;                                                    // تکه‌ی خراب: همین توکن‌ها برای اندپوینتِ بعدی می‌مانند
      for (const it of ch.items) out.set(it.r.addr, bestWethOut(it.probes, d.slice(it.at, it.at + it.probes.length)));
      pending.delete(ci);
    }
  }
  return { out, feeBps: feeBpsFrom(feeRes) };
}

async function exitSummaryInner(wallet, env, st) {
  const rpcUrl = env && typeof env.BASE_RPC === "string" ? env.BASE_RPC : "";
  if (!rpcUrl) return { s: null, why: "rpc" };
  // بی‌ctx: تازه‌سازیِ فهرستِ شناخته‌شده از داخلِ بودجه‌ی خلاصه راه نمی‌افتد (کارِ مسیرِ /exit/holdings است)؛ فقط خواندنِ KV
  const h = await exitHoldingsCore(wallet, rpcUrl, env, null);
  if (!h) return { s: null, why: "holdings" };
  const wl = WETH_ADDR.toLowerCase();
  const { info, failed } = await exitPricesServer([wl].concat(h.tokens.map((t) => t.address)), env, st);   // WETH اول: قیمتِ ETH در دسته‌ی اولِ قیمت می‌آید
  const wm = info.get(wl);
  const ethUsd = wm && wm.price != null && wm.price > 0 ? wm.price : null;
  const rows = [];
  const ethBal = BigInt(h.eth);
  if (ethBal > 0n) {
    const eth = { native: true, addr: "native", bal: ethBal, dec: 18, price: null, paper: null, exit: null, quote: "done", state: "counted", why: "" };
    eth.amt = unitsToNumber(ethBal, 18);
    if (ethUsd != null) { eth.paper = eth.amt * ethUsd; eth.exit = eth.paper; eth.price = ethUsd; }   // ETH: کاغذی = خروج
    rows.push(eth);
  }
  for (const t of h.tokens) rows.push(exitMakeRow(t, info, failed));
  const todo = rows.filter((r) => r.state === "counted" && r.quote === "pending");
  const toQuote = [];
  for (const r of todo) {
    if (r.addr === wl) {                                    // WETH → ETH: باز کردنِ ۱ به ۱، بدونِ استخر
      r.exit = ethUsd == null ? null : r.amt * ethUsd;
      r.quote = r.exit == null ? "unknown" : "ok";
    } else if (ethUsd == null || toQuote.length >= EXIT_QUOTE_MAX_TOKENS) {
      r.quote = "unknown";                                  // بدونِ قیمتِ ETH یا بیش از سقف: Unknown، هرگز صفر
    } else toQuote.push(r);
  }
  if (toQuote.length) {
    const { out, feeBps } = await exitQuoteServer(toQuote, env, st);
    for (const r of toQuote) {
      const best = out.get(r.addr);
      let usd = null;
      if (best != null) {
        const net = (best * BigInt(10000 - feeBps)) / 10000n;
        usd = unitsToNumber(net, 18) * ethUsd;
      }
      r.exit = usd != null && Number.isFinite(usd) && usd >= 0 ? usd : null;    // 🔴 null = Unknown؛ هرگز ۰
      r.quote = r.exit == null ? "unknown" : "ok";
    }
  }
  return { s: exitSummaryFrom(rows, h, Date.now()), why: "done" };
}

/* ---- ۱۸ نوامبر — خلاصه‌ی سولانا ----
   همان قواعدِ Base (exitMakeRow، شمارش، Unknown هرگز صفر) با این تفاوت‌ها:
   • هلدینگ: exitSolHoldingsCore؛ قیمت: GeckoTerminal شبکه‌ی solana با mintِ wrapped-SOL اول (قیمتش = SOL/USD)؛ ردیفِ SOL بومی مثلِ ETH (dec ۹).
   • کوت: Jupiter به SOL و به USDC، بیشینه — همان exitQuoteSol صفحه. کارمزدِ پلتفرم روی سولانا صفر است.
   • ۳ گذر: (۱) خواندنِ کشِ q/ برای همه‌ی کاندیداها (بی‌هزینه، ساب‌ریکوئست نیست)؛ (۲) کوتِ زنده‌ی SOL برای آن‌ها که ندارند؛
     (۳) کوتِ زنده‌ی USDC برای آن‌ها که ندارند — فقط تا وقتی بودجه هست. هر دو گذرِ زنده هم‌زمانیِ ۲ و به ترتیبِ ارزش؛ ۴۲۹ → یک بار بعد از ۱۱۰۰ms.
   • فقط EXIT_SOL_MAX_QUOTES توکنِ باارزش کاندیدای کوت‌اند؛ بقیه Unknown. بودجه که تمام شد دیگر نمی‌پرسیم و هرچه نتیجه ندارد Unknown می‌ماند.
   • qc/ql شمارنده‌های بسته‌ی تشخیصی‌اند (ردیف‌هایی که حداقل یک کوتِ کش‌شده داشتند / فقط زنده)، نه آدرس. */
const EXIT_SOL_RETRY_MS = 1100;
const exitSolCanAsk = (st) => !st.blown && (typeof st.room !== "function" || st.room() > 0);
async function exitSolAskLive(env, st, mint, outMint, amount) {
  for (let k = 0; k < 2; k++) {
    if (!exitSolCanAsk(st)) return undefined;
    const r = await solQuoteCall(env, { inputMint: mint, outputMint: outMint, amount, slippageBps: 100, swapMode: "ExactIn", direct: false }, null);
    if (r.status === 429 && k === 0) { await new Promise((z) => setTimeout(z, EXIT_SOL_RETRY_MS)); continue; }
    const oa = r.json && r.json.outAmount;
    if (r.ok && r.json && !r.json.error && typeof oa === "string" && /^\d{1,40}$/.test(oa)) return BigInt(oa);
    return undefined;
  }
  return undefined;
}
async function exitSummaryInnerSol(owner, env, st) {
  const h = await exitSolHoldingsCore(owner, env);
  if (!h) return { s: null, why: "holdings" };
  const { info, failed } = await exitPricesServer([SOL_WSOL_MINT].concat(h.tokens.map((t) => t.address)), env, st, true);   // wrapped SOL اول: SOL/USD در دسته‌ی اولِ قیمت
  const wm = info.get(SOL_WSOL_MINT);
  const solUsd = wm && wm.price != null && wm.price > 0 ? wm.price : null;
  const rows = [];
  const lamports = BigInt(h.eth);
  if (lamports > 0n) {
    const nat = { native: true, addr: "native", bal: lamports, dec: 9, price: null, paper: null, exit: null, quote: "done", state: "counted", why: "" };
    nat.amt = unitsToNumber(lamports, 9);
    if (solUsd != null) { nat.paper = nat.amt * solUsd; nat.exit = nat.paper; nat.price = solUsd; }   // SOL: کاغذی = خروج
    rows.push(nat);
  }
  for (const t of h.tokens) rows.push(exitMakeRow(t, info, failed));
  const todo = rows.filter((r) => r.state === "counted" && r.quote === "pending").sort((x, y) => (y.paper || 0) - (x.paper || 0));
  todo.slice(EXIT_SOL_MAX_QUOTES).forEach((r) => { r.quote = "unknown"; r.exit = null; });   // بیش از سقف: Unknown، هرگز صفر
  const need = [];
  for (const r of todo.slice(0, EXIT_SOL_MAX_QUOTES)) {
    if (r.addr === SOL_WSOL_MINT) {                       // خودِ wrapped SOL: مقدار × قیمت، بی‌کوت
      r.exit = solUsd == null ? null : r.amt * solUsd;
      r.quote = r.exit == null ? "unknown" : "ok";
    } else need.push(r);
  }
  const res = new Map(need.map((r) => [r, { sol: undefined, usdc: undefined, cSol: false, cUsdc: false, amount: r.bal.toString() }]));
  const askable = need.filter((r) => isAmountStr(res.get(r).amount));
  const wantSol = (r) => solUsd != null;
  const wantUsdc = (r) => r.addr !== SOL_USDC_MINT;
  // گذرِ ۱: کشِ q/ (بی‌هزینه)
  await Promise.all(askable.map(async (r) => {
    const x = res.get(r);
    if (wantSol(r)) { x.sol = await solQuoteCacheGet(r.addr, SOL_WSOL_MINT, x.amount); x.cSol = x.sol !== undefined; }
    if (wantUsdc(r)) { x.usdc = await solQuoteCacheGet(r.addr, SOL_USDC_MINT, x.amount); x.cUsdc = x.usdc !== undefined; }
  }));
  const pool = async (items, fn) => {
    let i = 0;
    const run = async () => { while (i < items.length) { if (!exitSolCanAsk(st)) return; await fn(items[i++]); } };
    await Promise.all([run(), run()]);
  };
  // گذرِ ۲: کوتِ زنده‌ی SOL
  await pool(askable.filter((r) => wantSol(r) && res.get(r).sol === undefined), async (r) => {
    const x = res.get(r); x.sol = await exitSolAskLive(env, st, r.addr, SOL_WSOL_MINT, x.amount);
  });
  // گذرِ ۳: کوتِ زنده‌ی USDC، فقط تا وقتی بودجه هست
  await pool(askable.filter((r) => wantUsdc(r) && res.get(r).usdc === undefined), async (r) => {
    const x = res.get(r); x.usdc = await exitSolAskLive(env, st, r.addr, SOL_USDC_MINT, x.amount);
  });
  let qc = 0, ql = 0;
  for (const r of need) {
    const x = res.get(r), outs = [];
    let cached = false;
    if (solUsd != null && x.sol != null && x.sol > 0n) { outs.push(unitsToNumber(x.sol, 9) * solUsd); cached = cached || x.cSol; }
    if (x.usdc != null && x.usdc > 0n) { outs.push(unitsToNumber(x.usdc, 6)); cached = cached || x.cUsdc; }
    const ok = outs.filter((v) => Number.isFinite(v) && v >= 0);
    r.exit = ok.length ? Math.max(...ok) : null;          // 🔴 null = Unknown؛ هرگز ۰
    r.quote = r.exit == null ? "unknown" : "ok";
    if (r.exit != null) { if (cached) qc++; else ql++; }
  }
  const s = exitSummaryFrom(rows, h, Date.now());
  return { s: s && { ...s, chain: "solana", qc, ql }, why: "done" };
}

/* محاسبه‌ی بی‌کش. opts.budget فقط برای تست. chain: "base" (پیش‌فرض) یا "solana". خروجی { s, why, fetches } — هرگز پرتاب نمی‌کند.
   denied = تعدادِ fetchهایی که نگهبانِ بودجه ردشان کرد (تشخیصی/تست: گذرهای زنده باید پیش از رسیدن به سقف بایستند). */
async function exitSummaryCompute(wallet, env, opts, chain) {
  const sol = chain === "solana";
  const budget = opts && Number.isInteger(opts.budget) ? opts.budget : sol ? EXIT_SOL_SUBREQ_BUDGET : EXIT_SUBREQ_BUDGET;
  const meter = makeSubMeter();
  const st = { blown: false, denied: 0, room: () => budget - meter.fetches };
  const guarded = Object.create(meter);
  guarded.fetch = (input, init) => {
    if (meter.fetches >= budget) { st.blown = true; st.denied++; return Promise.reject(new Error("exit-budget")); }
    return meter.fetch(input, init);
  };
  try {
    const r = await reportContext.run({ meter: guarded, pace: null, poolsMemo: new Map() }, () => (sol ? exitSummaryInnerSol(wallet, env, st) : exitSummaryInner(wallet, env, st)));
    return { ...r, fetches: meter.fetches, blown: st.blown, denied: st.denied };
  } catch (e) {
    return { s: null, why: "error", fetches: meter.fetches, blown: st.blown, denied: st.denied };
  }
}

/* کش ۱۰دقیقه‌ای + ادغامِ هم‌زمان. o.compute=false: فقط کش. o.waitMs: بیشینه‌ی انتظار (محاسبه در پس‌زمینه ادامه می‌دهد). */
async function exitSummaryCached(wallet, env, ctx, o, chain) {
  const sol = chain === "solana";
  const store = cacheStore();
  // کلیدِ سولانا جدا از Base (و با همان بزرگی/کوچکیِ آدرس)؛ کلیدِ Base بی‌تغییر
  const key = new Request("https://exit.zaexa.internal/s/" + (sol ? "sol/" : "") + wallet, { method: "GET" });
  const ikey = sol ? "sol:" + wallet : wallet;
  if (store) {
    try {
      const hit = await store.match(key);
      if (hit) { const j = await hit.json(); if (exitSummaryValid(j)) return j; }
    } catch (e) { /* کش خراب = بی‌کش */ }
  }
  if (!o || !o.compute) return null;
  let p = exitInflight.get(ikey);
  if (!p) {
    p = (async () => {
      try {
        const r = await exitSummaryCompute(wallet, env, o, chain);
        if (r.s && store) {
          const put = Promise.resolve(store.put(key, new Response(JSON.stringify(r.s), { status: 200,
            headers: { "cache-control": "public, max-age=" + EXIT_TTL_S } }))).catch(() => {});
          await put;
        }
        return r.s;
      } catch (e) { return null; }
      finally { exitInflight.delete(ikey); }
    })();
    exitInflight.set(ikey, p);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
  }
  if (!o.waitMs) return p;
  let t;
  try { return await Promise.race([p, new Promise((r) => { t = setTimeout(() => r(null), o.waitMs); })]); }
  finally { clearTimeout(t); }
}

const OG_EXIT_RE = /^\/og\/exit\/([^/.]+)\.png$/;
async function ogExitRoute(request, url, env, ctx, raw) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const isBase = EXIT_ADDR_RE.test(raw);
  if (!isBase && !exitSolKeyOk(raw))
    return new Response("bad address", { status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  try {
    const chain = isBase ? "base" : "solana";
    const wallet = isBase ? raw.toLowerCase() : raw;      // 🔴 سولانا هرگز lowercase نمی‌شود
    const store = cacheStore();
    const cacheKey = new Request(url.toString(), { method: "GET" });
    if (store) {
      try {
        const hit = await store.match(cacheKey);
        if (hit) return request.method === "HEAD" ? new Response(null, { status: hit.status, headers: hit.headers }) : hit;
      } catch (e) { /* کش خراب = بی‌کش */ }
    }
    const compute = rateOk(request, "exog", RL_LIMIT, RL_WINDOW_MS);
    let s = null;
    try { s = await exitSummaryCached(wallet, env, ctx, { compute, waitMs: EXIT_IMG_WAIT_MS }, chain); } catch (e) { s = null; }
    const png = await exitCardPng(s ? { addr: wallet, summary: s } : { generic: true });
    const res = new Response(request.method === "HEAD" ? null : png, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-length": String(png.length),
        // عددِ واقعی ۱۰ دقیقه؛ کارتِ «نمی‌دانم» فقط ۶۰ ثانیه و هرگز در کش نمی‌نشیند
        "cache-control": s ? "public, max-age=" + EXIT_TTL_S : "public, max-age=60",
        "access-control-allow-origin": "*",
        "x-robots-tag": "noindex",
      },
    });
    /* هدرِ تشخیصیِ بسته: c = ردیف‌هایی که کوتِ کش‌شده‌ی صفحه را به کار بردند، l = فقط زنده، u = Unknown. بی‌آدرس.
       خلاصه‌ی Base qc/ql ندارد → هدر را نمی‌گذاریم (پاسخِ Base بایت‌به‌بایت مثلِ قبل می‌ماند). */
    if (s && Number.isInteger(s.qc) && Number.isInteger(s.ql)) res.headers.set("x-exit-src", "c=" + s.qc + ";l=" + s.ql + ";u=" + s.unknownCount);
    if (s && store && request.method === "GET") {
      let put = null;
      try { put = Promise.resolve(store.put(cacheKey, res.clone())).catch(() => {}); } catch (e) { /* کش خراب = بی‌کش */ }
      if (put && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put); else if (put) await put;
    }
    return res;
  } catch (e) {
    return ogGenericFallback(request, url);
  }
}

// تگ‌های پیش‌نمایش داخلِ همان HTMLِ اپ. wallet=null → کارتِ عمومیِ سایت با عنوانِ Exit value.
function injectExitOg(res, url, wallet, sumPromise) {
  if (typeof HTMLRewriter === "undefined") return res;   // بیرون از Workers (تست node)
  if (!res || res.status !== 200) return res;
  if (!/text\/html/i.test(res.headers.get("content-type") || "")) return res;
  let memo = null;
  const fields = () => memo || (memo = Promise.resolve(sumPromise).then((s) => exitOgFields(wallet, url.origin, s, Date.now())));
  return new HTMLRewriter()
    .on("meta[data-og]", { element(el) { el.remove(); } })
    .on("link[data-og]", { element(el) { el.remove(); } })
    // «head > title»، نه هر <title>: wordmarkِ SVG هم یک <title>Zaexa</title> دارد
    .on("head > title", { async element(el) { el.setInnerContent((await fields()).title, { html: false }); } })
    .on("head", { async element(el) { el.append(exitOgTags(await fields()), { html: true }); } })
    .transform(res);
}

async function exitPageRoute(request, url, env, ctx) {
  const m = EXIT_PAGE.exec(url.pathname.replace(/(.)\/$/, "$1"));
  const raw = m && m[1] ? m[1] : null;
  const isBase = raw !== null && EXIT_ADDR_RE.test(raw);
  const isSol = raw !== null && !isBase && exitSolKeyOk(raw);
  const valid = isBase || isSol;
  const wallet = isBase ? raw.toLowerCase() : isSol ? raw : null;     // 🔴 سولانا همان‌طور که تایپ شده (حساس به بزرگی/کوچکی)
  /* عدد فقط برای رباتِ پیش‌نمایش محاسبه می‌شود (انسان منتظرِ ۳ ثانیه‌ی سرور نمی‌ماند؛ خودِ صفحه همان را در مرورگر می‌سازد).
     کش اگر باشد برای همه می‌آید. شروعِ محاسبه *پیش از* await روی ASSETS تا موازی بروند. */
  let sum = null;
  if (valid && request.method === "GET") {
    const bot = EXIT_BOT_UA.test(request.headers.get("user-agent") || "");
    const compute = bot && rateOk(request, "exog", RL_LIMIT, RL_WINDOW_MS);
    sum = exitSummaryCached(wallet, env, ctx, { compute, waitMs: EXIT_PAGE_WAIT_MS }, isSol ? "solana" : "base").catch(() => null);
  }
  const res = selfCanonical(denyFraming(await env.ASSETS.fetch(new Request(new URL("/app", url), request))), url);
  const headers = new Headers(res.headers);
  // صفحه‌ی یک کیف خصوصیِ همان کیف است، نه محتوایی برای گوگل؛ خودِ /exit باز می‌ماند
  if (m && m[1]) headers.set("x-robots-tag", "noindex");
  const out = new Response(res.body, { status: res.status, headers });
  if (request.method !== "GET") return out;
  if (m && m[1] && !valid) return out;                    // /exit/<چیزِ نامعتبر>: همان کارتِ عمومیِ سایت
  return injectExitOg(out, url, wallet, sum);
}

/* =====================================================================
   GET /v4/keys/<آدرسِ توکنِ Base> — PoolKeyهای ایندکسِ v4 برای مسیریابیِ اپ
   =====================================================================
   عمومی، فقط GET، زیرِ همان سطل‌پترنِ rateOk. کلیدها همان‌هایی‌اند که
   readV4Entry ذخیره کرده (currency0/1، fee، tickSpacing، hooks)؛ poolId و
   هر فیلدِ دیگرِ ذخیره‌شده عمداً بیرون نمی‌رود. اگر توکن هنوز ورودی ندارد،
   همان runV4Index‌ای که مسیرِ حکم صدا می‌زند یک بار اجرا می‌شود. هرگز بیش از ۸
   کلید؛ هیچ URL یا کلیدِ بالادستی در بدنه نیست. */
const V4_KEYS_MAX = 8;
function v4KeysShape(keys) {
  const out = [];
  for (const k of Array.isArray(keys) ? keys : []) {
    if (!k || !EVM_ADDR.test(String(k.currency0)) || !EVM_ADDR.test(String(k.currency1))
      || !EVM_ADDR.test(String(k.hooks)) || !Number.isInteger(k.fee) || !Number.isInteger(k.tickSpacing)) continue;
    out.push({ currency0: k.currency0, currency1: k.currency1, fee: k.fee, tickSpacing: k.tickSpacing, hooks: k.hooks });
    if (out.length >= V4_KEYS_MAX) break;
  }
  return out;
}
async function v4KeysRoute(request, url, env) {
  if (!rateOk(request, "v4k", RL_LIMIT, RL_WINDOW_MS))
    return fail(429, "too many requests", { "retry-after": "60" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET") return fail(405, "only GET");
  const addr = url.pathname.slice("/v4/keys/".length);
  if (!EVM_ADDR.test(addr)) return fail(400, "bad address");
  let entry = await readV4Entry(addr, env);
  /* ۲۱ دسامبر — ایندکسِ درخواستی فقط برای بازدیدکننده‌ی خودمان، با سقفِ ساعتی. میسِ صادقانه به‌جای KV در Cache API
     می‌نشیند (همان ۶ ساعت)، پس آدرس‌های دلخواه سهمیه‌ی ۱۰۰۰ نوشتنِ روز را که گزارش هم از آن می‌خورد نمی‌سوزانند. */
  if (!entry.found && env && env.ZX_KV && !foreignSite(request)) {
    const store = cacheStore();
    const missKey = new Request("https://v4-miss.zaexa.internal/" + addr.toLowerCase(), { method: "GET" });
    let miss = false;
    try { miss = !!(store && await store.match(missKey)); } catch (e) { /* کش خراب = بی‌کش */ }
    if (miss) entry = { ...entry, found: true };
    else if (hourBudgetOk("v4idx", V4_ONDEMAND_PER_HOUR)) {
      try {
        const res = await runV4Index(addr, env, undefined, { keepMiss: false });
        if (res.reason === "ok") entry = { found: true, keys: res.keys, complete: res.complete };
        else if (v4StoreTtl(res.reason) !== null) {
          entry = { ...entry, found: true };
          if (store) await store.put(missKey, new Response("1", { headers: { "cache-control": "public, max-age=" + V4_MISS_TTL_S } }));
        }
      } catch (e) { /* ادامه با خالی */ }
    }
  }
  const keys = v4KeysShape(entry.keys);
  return new Response(JSON.stringify({ keys, indexed: entry.found === true }), {
    status: 200,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8",
      "cache-control": entry.found ? "public, max-age=300" : "no-store" },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/v4/keys/")) return v4KeysRoute(request, url, env);
    // ۲۴ نوامبر — نشان‌های Portfolio: /badges/<آدرس>(.json)، /badges/art/<id>.svg، /badges/og.png (هیچ فهرستی نیست)
    if (url.pathname === "/badges" || url.pathname.startsWith("/badges/")) return badgesRoute(request, url, env);
    if (url.pathname === "/gt" || url.pathname.startsWith("/gt/"))
      return proxyGt(request, url, ctx, env);
    if (url.pathname === "/cmc/kline") return cmcKlineRoute(request, url, ctx, env);
    if (url.pathname === "/cmc/swaps") return cmcSwapsRoute(request, url, ctx, env);
    if (url.pathname.startsWith("/cg/mcap/")) return cgMcapRoute(request, url, ctx, env);
    if (url.pathname.startsWith("/pnl/")) return pnlRoute(request, url, ctx, env);
    if (url.pathname === "/exit/holdings" || url.pathname.startsWith("/exit/holdings/")) return exitHoldingsRoute(request, url, ctx, env);
    if (url.pathname === "/.well-known/farcaster.json") return fcManifestRoute(request);
    if (url.pathname === "/ev") return collectEv(request, url, env);
    /* تصویر کارت نیست، بایندینگ ASSETS هم نیست — مثل /gt و /ev همیشه باید
       به کد برسد، نه به فایل‌های ثابت. */
    if (url.pathname === "/vd" || url.pathname.startsWith("/vd/"))
      return diagVerdict(request, url, env, ctx);
    /* وب‌هوکِ بات تلگرام — هیچ درخواستِ خروجی ندارد؛ جواب در بدنه‌ی پاسخ است. */
    if (url.pathname === "/tg" || url.pathname.startsWith("/tg/"))
      return tgRoute(request, url, env, {
        verdict: (a) => tokenVerdict(a, env, ctx, Date.now() + OG_BUDGET_MS, { withSymbol: true }),
        /* /exit <کیف> — همان خلاصه‌ی ۱۰دقیقه‌ایِ کارتِ پیش‌نمایش (یک کش، یک محاسبه برای هر دو). null = نمی‌دانیم، هرگز صفر. */
        exit: (w, chain) => exitSummaryCached(w, env, ctx, { compute: true, waitMs: TG_EXIT_WAIT_MS }, chain === "solana" ? "solana" : "base"),
      });
    /* سوآپِ زنده‌ی سولانا — هر سه پیش از /vd بررسی نمی‌شوند چون پیشوندشان
       فرق دارد؛ ترتیب اینجا اهمیتی ندارد، فقط برای هم‌جواری با بقیه‌ی
       مسیرهای تازه نگه داشته شده. */
    if (url.pathname === "/sol/quote") return solQuoteRoute(request, url, env, ctx);
    if (url.pathname === "/sol/swap") return solSwapRoute(request, url, env);
    if (url.pathname === "/sol/rpc") return solRpcRoute(request, url, env);
    if (url.pathname === "/base/rpc") return baseRpcRoute(request, env);
    // ۲۷ دسامبر — حدِ ضرر و حدِ سود: سفارشِ امضاشده بی‌آی‌پیِ کاربر به Orbs می‌رود (worker/orbs.js)
    if (url.pathname === "/orbs/new") return orbsNewRoute(request, { rateOk: (r) => rateOk(r, "orbs", 20, RL_WINDOW_MS), foreignSite, readJsonBody });
    /* گزارشِ روزانه و نمای «تازه‌ها». نه فایل‌اند، نه بایندینگ ASSETS، پس
       باید مثلِ /gt و /ev و /vd همیشه به کد برسند — همان دلیلی که پایین‌تر
       برای robots.txt/sitemap.xml هم تکرار شده: خط Build در پنل فقط
       html/js/_headers را کپی می‌کند، پس یک مسیرِ تازه باید از همین‌جا سرو
       شود، نه از `_site`، وگرنه بی‌صدا ۴۰۴ می‌گرفت. */
    if (url.pathname === "/api" || url.pathname === "/api/") return apiPageRoute(request);
    /* پیش از reportRoute: وگرنه «run» یک تاریخِ بدشکل حساب می‌شد و ۴۰۰
       می‌گرفت، نه اجرا. */
    if (url.pathname === "/report/run") return reportRunRoute(request, env, ctx);
    /* صفحه‌ی HTML: «/report» و «/report/<تاریخ>» بدونِ پسوند. هر چیزی با پسوند
       (.json/.txt) یا زیرمسیرِ بیشتر همان‌جا که بود می‌ماند. */
    if (url.pathname === "/report" || url.pathname === "/report/" || /^\/report\/[^/.]+$/.test(url.pathname))
      return reportPageRoute(request, url, env);
    // Robinhood: پیش از هر تجزیه‌ی تاریخِ /report/ (وگرنه «robinhood/…» یک تاریخِ بدشکل حساب می‌شد)
    if (url.pathname.startsWith("/report/robinhood/")) return reportRhRoute(request, url, env);
    if (url.pathname.startsWith("/report/") && url.pathname.endsWith(".txt"))
      return reportTextRoute(request, url, env);
    if (url.pathname.startsWith("/report/")) return reportRoute(request, url, env);
    if (url.pathname === "/pairs.json") return pairsRoute(request, url, env);
    /* تصویر کارت. عمداً در `_site` نیست، پس همیشه به کد می‌رسد — مثل /gt و
       /ev. یعنی برای اضافه‌شدنش لازم نیست کسی Build command را در پنل عوض
       کند، و انتشارش با خودِ کد اتمیک است. */
    if (url.pathname === "/og.png") return ogImageResponse(request);
    // کارتِ مخصوصِ توکن — آدرس همان شکل‌هایی که /t/ می‌پذیرد
    const ogTok = /^\/og\/t\/([^/.]+)\.png$/.exec(url.pathname);
    if (ogTok) return ogTokenRoute(request, url, env, ctx, ogTok[1]);
    // کارتِ Exit value — آدرسِ نامعتبر ۴۰۰ می‌گیرد (نه کارتِ عمومی)
    const ogEx = OG_EXIT_RE.exec(url.pathname);
    if (ogEx) return ogExitRoute(request, url, env, ctx, ogEx[1]);
    /* لوگوی مربعی برای فرم‌های فهرست‌شدن — همان دلیلِ og.png: داخلِ کد، نه _site. */
    if (url.pathname === "/logo.png") return logoResponse(request);
    /* فاویکان‌های واقعی (ico/svg/png/apple-touch) — همان دلیل: داخلِ کد، نه _site. */
    if (isFaviconPath(url.pathname)) return faviconResponse(request, url.pathname);
    if(/^\/t\/[^/]+\/?$/.test(url.pathname)&&!chainOf(url.pathname.split("/")[2])){
      const asset=selfCanonical(denyFraming(await env.ASSETS.fetch(new Request(new URL("/app",url.origin),request))),url,true);
      return new Response(asset.body,{status:404,headers:asset.headers});
    }
    /* robots.txt و sitemap.xml هم از کد می‌آیند، نه از `_site` — به همان
       دلیلِ بالا: خط Build در پنل فقط `web/*.html`، `web/_headers` و
       `web/*.js` را کپی می‌کند، پس یک فایلِ `.txt` یا `.xml` کنارِ
       index.html بی‌صدا منتشر *نمی‌شود* و ما فکر می‌کنیم شده. از این‌جا،
       انتشارش با خودِ کد اتمیک است و هیچ قدمِ دستیِ پنلی نمی‌خواهد. */
    if (url.pathname === "/robots.txt") return robotsResponse();
    if (url.pathname === "/sitemap.xml") return sitemapIndexResponse(url, env, ctx);
    if (url.pathname === "/sitemap-pages.xml") return sitemapResponse(url, env, ctx);
    {
      const sm = /^\/sitemap-tokens-(0|[1-9]\d?)\.xml$/.exec(url.pathname);
      if (sm) return sitemapShardResponse(url, env, ctx, Number(sm[1]));
    }
    /* GET /pairs — نسخه‌ی تمیزِ آدرس برای web/pairs.html.
       🔴 برخلافِ /gt و /ev و /vd، این مسیر یک فایل *دارد*: خطِ Build در
       پنل همین امروز `web/*.html` را (پس web/pairs.html را هم) داخلِ
       `_site` کپی می‌کند، یعنی بایندینگِ [assets] معمولاً خودش زودتر از
       این خط به این pathname جواب می‌دهد و این شرط هرگز در عمل اجرا
       نمی‌شود. با این‌حال این‌جا نگه داشته می‌شود تا اگر یک‌روز آن رفتار
       عوض شد (مثلاً فایل از _site جا افتاد)، آدرس تمیز بی‌صدا ۴۰۴ نگیرد.
       الگو عیناً همان الگوی /t/<آدرس> پایین‌تر است: یک Request تازه با
       pathname واقعیِ فایل ساخته می‌شود و به env.ASSETS داده می‌شود. */
    /* /exit و /exit/<آدرس> — همان سندِ اپ (/app)، نمای «exit». هرگز یک فایلِ html تازه. */
    if (EXIT_PAGE.test(url.pathname.replace(/(.)\/$/, "$1")) && env && env.ASSETS) return exitPageRoute(request, url, env, ctx);
    if (url.pathname === "/pairs" && env && env.ASSETS)
      return env.ASSETS.fetch(new Request(new URL("/pairs.html", url), request));
    /* /t/<آدرس> یک صفحه‌ی واقعی است، نه یک هش. بایندینگ [assets] برای مسیری
       که فایل ندارد ۴۰۴ می‌دهد، پس خودمان همان index.html را برایش سرو
       می‌کنیم و صفحه از روی pathname می‌فهمد کدام توکن را باید نشان بدهد.
       چرا مسیر و نه هش: هش هیچ‌وقت به سرور نمی‌رسد، پس با هش هرگز نمی‌شد
       کارت پیش‌نمایش (OG) برای تلگرام و ایکس ساخت. */
    /* ⚠️ «/» نه «/index.html». سرویس فایل‌های ثابت برای /index.html طبق
       قاعده‌ی خودش ۳۰۷ به / می‌دهد، و آن ریدایرکت از همین‌جا بیرون می‌رفت:
       مرورگر سر از صفحه‌ی اصلی درمی‌آورد، pathname دیگر /t/… نبود، و صفحه‌ی
       توکن هیچ‌وقت باز نمی‌شد. اندازه‌گیری‌شده روی سایت زنده:
         /t/0x8335…  307 -> https://zaexa.com/
       در حالی که /tx/0xabc و /hello-there ۴۰۴ می‌دادند — یعنی مسیرهای
       ناشناخته سالم بودند و فقط همین یکی ریدایرکت می‌شد. */
    if (TOKEN_PAGE.test(url.pathname) && env && env.ASSETS) {
      const addr = url.pathname.slice(3).replace(/\/$/, "");
      /* ⚠️ سولانا از امروز همین‌جا صفحه می‌گیرد، نه ۴۰۴. تا همین‌جا، یک mint
         سولانا با همان ۴۰۴ای که هر مسیرِ ناشناخته می‌گرفت رد می‌شد، چون
         web/index.html نمی‌توانست آن را رندر کند و سرودادنِ اپ برایش یک
         صفحه‌ی ساکت‌شکسته می‌ساخت. حالا web/index.html یک «حالتِ فقط-چکِ
         سولانا» دارد (بدونِ ethers، بدونِ کیف‌پول، فقط GET /gt +‌ GET /vd) —
         پس آن رد دیگر لازم نیست: chainOf(addr) اینجا دیگر چک نمی‌شود، هر
         دو شکل همان مسیرِ زیر را طی می‌کنند و همان index.html (زیرِ /app)
         سرو می‌شود. */
      /* ⚠️ /gt و /ev هر دو زیر rateOk بودند، این مسیر نبود — و همین یکی
         مستقیم به ogFetchMeta می‌رسد که کلید مشترکِ CoinGecko را می‌سوزاند.
         یک حلقه روی آدرس‌های تصادفیِ /t/0x… دقیقاً همان کلیدی را تمام
         می‌کند که rateOk قرار است از آن محافظت کند — بدونِ این‌که هیچ‌وقت
         از خودِ rateOk رد شود.
         ⚠️ ولی ۴۲۹ اینجا غلط است: پشتِ این درخواست یک آدم است که دارد یک
         صفحه‌ی واقعی باز می‌کند، نه یک اسکریپت که باید عقب رانده شود. پس
         روی سقف، صفحه هنوز ۲۰۰ برمی‌گردد — فقط تزریقِ OGِ مخصوصِ توکن حذف
         می‌شود و کارتِ عمومیِ سایت (همان data-og ثابت) جایش می‌ماند. تنزلِ
         پیش‌نمایش، نه تنزلِ صفحه. بستهٔ (bucket) «og» جدا از «gt» است چون
         این دو مصرفِ متفاوتی از همان کلید دارند و نباید سهمیهٔ هم را بخورند. */
      const withinLimit = rateOk(request, "og", RL_LIMIT, RL_WINDOW_MS);
      /* ⚠️ فراخوانی داده **قبل** از await روی ASSETS شروع می‌شود تا این دو
         موازی بروند، نه پشت سر هم. همان درسی که در خودِ صفحه‌ی توکن گرفتیم:
         خواندن توکن پشت verifyDexes منتظر می‌ماند در حالی که ربطی به آن
         نداشت. اینجا هم صفحه نباید پشت یک API بیرونی صف بایستد.
         روی سقف، metaPromise اصلاً ساخته نمی‌شود — نه فقط نتیجه‌اش دور
         ریخته می‌شود — وگرنه خودِ همین شرط بی‌فایده می‌شد: هر کاربرِ آخرِ
         سقف باز هم یک بار به CoinGecko می‌زد. */
      /* مهلتِ verdict از همین‌جا، پیش از شروعِ خودِ متادیتا، محاسبه می‌شود —
         تا شمارشِ OG_BUDGET_MS واقعاً از لحظه‌ی رسیدنِ درخواست باشد، نه از
         لحظه‌ای که متادیتا برگشت (که خودش می‌تواند تا OG_TIMEOUT_MS طول
         بکشد و مهلتِ verdict را بی‌صدا آب کند). */
      const deadlineAt = Date.now() + OG_BUDGET_MS;
      /* ۲۷ نوامبر: زنجیره‌ی صفحه — فقط ?chain=robinhood روی آدرسِ EVM آن را Robinhood می‌کند؛ بقیه‌ی مقدارها نادیده‌اند */
      const pageChain = pageChainOf(addr, url.searchParams);
      // خزنده‌ی ایندکس: فقط از KV، صفر تماسِ بالادستی، و سهمیه‌ی «og» را مصرف نمی‌کند
      /* ۱۶ دسامبر — ترتیبِ شرط‌ها: ۱) خزنده‌ی ایندکس (UA) ۲) رباتِ پیش‌نمایش (PREVIEW_UA) همیشه مسیرِ زنده‌ی کارتِ OG را می‌گیرد، حتی از ASNِ ابری و بدونِ سقفِ tpage
         ۳) ASNِ میزبانی (HOSTING_ASNS) ۴) سقفِ tpage (۱۰ در دقیقه برای هر IP) — فقط وقتی تا اینجا کسی مسیرِ فقط-KV نشده، پس سهمیه‌اش را فقط درخواستِ کلیددار می‌خورد.
         هیچ‌کدام بلاک نیست: صفحه کامل ۲۰۰ می‌شود، فقط متای سروری تازه گرفته نمی‌شود. */
      const ua = request.headers.get("user-agent") || "";
      const kvOnly = isIndexCrawler(ua)
        || (!PREVIEW_UA.test(ua) && (HOSTING_ASNS.has(Number(request.cf?.asn)) || !rateOk(request, "tpage", 10, 60000)));
      if (kvOnly) {
        const storedP = crawlerStored(addr, pageChain, env, deadlineAt).catch(() => ({ meta: null, vd: null, tf: null }));
        const res = selfCanonical(denyFraming(await env.ASSETS.fetch(new Request(new URL("/app", url), request))), url);
        const chainLbl = pageChain === "solana" ? "Solana" : pageChain === "robinhood" ? "Robinhood Chain" : "Base";
        return injectOg(res, url, addr, storedP.then((s) => s.meta), storedP.then((s) => s.vd), chainLbl, storedP.then((s) => s.tf), false, storedP.then((s) => s.bare));
      }
      const metaD = withinLimit ? ogFetchMetaDetail(addr, env, pageChain, request.cf?.asn) : null;
      const metaPromise = metaD && metaD.then((d) => d.meta);
      /* verdict فقط بعد از متادیتا معنا دارد (به decimals/priceUsd همان
         نیاز دارد)، پس زنجیر می‌شود، نه موازیِ کامل — ولی چون خودش هم یک
         Promise جداست، صفحه هنوز پشتِ آن صف نمی‌ایستد؛ هر دو Promise با
         هم در injectOg پایین await می‌شوند.
         روی سقف نرخ metaPromise اصلاً null است، پس اینجا هم هیچ verdict‌ای
         ساخته نمی‌شود — دقیقاً همان استدلالِ metaPromise بالا. */
      /* Robinhood: چکِ فروشِ سمتِ سرور نداریم → verdict همیشه null («not confirmed»)؛ هیچ تماسِ verdictِ Base نمی‌رود */
      const vdPromise = metaPromise
        ? (pageChain === "robinhood" ? metaPromise.then(() => null) : metaD.then((d) => ogFetchVerdictDetail(addr, d.meta, deadlineAt, env, ctx, d.why, undefined, d.dry)))
        : null;
      /* ۲۶ نوامبر — «Token facts»: ردیف‌های گزارش + هم‌نام‌ها از KV (فقط KV، بدونِ تماسِ بالادستی)،
         زیرِ همان مهلتِ OG_BUDGET_MS؛ تایم‌اوت/خطا → null و صفحه مثلِ قبل. */
      const tfPromise = metaPromise ? tokFacts(addr, pageChain, env, deadlineAt, metaPromise) : null;
      /* ⚠️ «/app» نه «/». از روزی که صفحه‌ی معرفی روی ریشه نشست، «/» دیگر
         اپ نیست. اگر این خط روی «/» بماند، هر لینکِ /t/<آدرس> صفحه‌ی
         معرفی را باز می‌کند و اپ هرگز بالا نمی‌آید — و چون ۲۰۰ برمی‌گردد،
         هیچ خطایی هم دیده نمی‌شود. بدونِ پسوند، به همان دلیلِ زیر: /app.html
         یک ۳۰۷ به /app می‌دهد و آن ریدایرکت مسیر را جا می‌گذارد. */
      const res = selfCanonical(denyFraming(await env.ASSETS.fetch(new Request(new URL("/app", url), request))), url);
      // همان chainOf(addr) که ogFetchVerdict بالاتر برای انتخابِ verdictِ
      // درست به کار می‌برد — یک منبعِ حقیقت، نه تشخیصِ دومی داخلِ og.js.
      const chain = pageChain === "solana" ? "Solana" : pageChain === "robinhood" ? "Robinhood Chain" : "Base";
      return withinLimit ? injectOg(res, url, addr, metaPromise, vdPromise, chain, tfPromise, true) : res;
    }
    // بقیه‌ی سایت دست‌نخورده از فایل‌های ثابت می‌آید.
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("not found", { status: 404 });
  },

  // اجرای ساعتیِ کرون (wrangler.toml، [triggers]). بدنه‌ی واقعی در
  // scheduledReportPass است تا worker/test.mjs بتواند بدونِ event واقعیِ
  // کرون آن را صدا بزند.
  /* ۱۳ اکتبر: گذر باید await شود، نه waitUntil. کارِ waitUntil بعد از
     برگشتنِ هندلر فقط حدودِ ۳۰ ثانیه فرصت دارد؛ از وقتی ریتم‌دهیِ رله
     (≥۲۱۰۰ms بینِ تماس‌ها + انتظارِ ۴۲۹) آمد، گذر از ۳۰ ثانیه گذشت و پیش
     از نوشتنِ لاگ قطع شد — گذرهای ۱۹:۱۸ و ۲۰:۱۸ UTC هیچ رکوردی نداشتند.
     خودِ هندلرِ کرونِ ساعتی تا چند دقیقه زمانِ دیواری دارد. */
  async scheduled(event, env, ctx) {
    // ۲۴ نوامبر: کرونِ دومِ نشان‌ها بودجه‌ی ساب‌ریکوئستِ جدا دارد؛ هر کرونِ دیگر دقیقاً همان گذرِ قبلی است.
    if (event && event.cron === BADGES_CRON) {
      await scheduledBadgesPass(env);
      return;
    }
    /* 🔴 گذرِ Robinhood (کرونِ «37») باید پیش از شاخه‌ی پیش‌فرض بیاید — وگرنه این کرون یک گذرِ دومِ Base اجرا می‌کرد. */
    if (event && event.cron === RH_REPORT_CRON) {
      await scheduledRhReportPass(env, ctx);
      return;
    }
    /* ۲۶ نوامبر: ادغامِ یک روزِ گزارش در ایندکسِ «Token facts» فقط در کرونِ دقیقه‌ی ۱۷
       (آخرِ همان گذر)؛ کرونِ دقیقه‌ی ۴۷ و /report/run هرگز. */
    await scheduledReportPass(env, ctx, { idxMerge: !!(event && typeof event.cron === "string" && /^17\s/.test(event.cron)) });
  },
};

// برای تست‌ها — در زمان اجرا روی Worker استفاده نمی‌شود.
export { injectOg, pageChainOf, PATH_OK, QUERY_OK, ttlFor, EV_OK, EV_DETAIL_OK, EV_SURFACE_OK, EV_MAX_BODY, pairsRowsFor };
export { rateOk, rlHits, RL_LIMIT, RL_WINDOW_MS };
export { foreignSite, hourBudgetOk, hourSpend, V4_ONDEMAND_PER_HOUR, CG_KEYED_PER_HOUR, SOL_MARK };
export { OG_NETWORK, OG_TIMEOUT_MS, ogFetchMeta, ogFetchMetaDetail, ogFetchVerdict, ogFetchMetaMany };
export { baseVenueCovered, baseVenueCoveredDetail, ogFetchVerdictDetail };
export { solNosellVeto };
export { UPSTREAM_FREE, UPSTREAM_KEYED };
// فقط برای تست: پرچمِ «کلید افتاده» در سطحِ ایزوله است و بینِ بخش‌ها نشت می‌کند
export function _paceHooks(h) { if (h && h.sleep) paceSleepImpl = h.sleep; if (h && h.now) paceNowImpl = h.now; if (h && h.reset) { paceSleepImpl = defaultPaceSleep; paceNowImpl = () => Date.now(); } }
export { cmcMetaFix };
export function _paceActive() { return currentPace(); }
export function _paceBegin() { return paceStart(); }
export function _paceEnd() { testPace = null; }
export function _relayDownUntil(set) { if (set !== undefined) relayDownUntil = set; return relayDownUntil; }
export function _cgKeyDownUntil(set) { if (set !== undefined) cgKeyDownUntil = set; return cgKeyDownUntil; }
export { VD_ADDR_RE };
export { TOKEN_PAGE, solFetchVerdict };
export { SITEMAP_TOKEN_PAGES, SITEMAP_TOKEN_CAP, sitemapResponse, buildSitemapTokens, sitemapIndexResponse, sitemapShardResponse };
export { scheduledBadgesPass, scheduledRhReportPass };
export { reportRoute, pairsRoute, scheduledReportPass, reportRunRoute, REPORT_RUN_MAX_TOKENS };
export { makeSubMeter, meterKv, REPORT_SUBREQ_BUDGET, reportBudgetLeft };
export { readV4Keys, readV4Entry, rpcCallBase, fetchV4Pools, storeV4Result, v4StoreTtl, runV4Index };
export { V4_LOG_TIMEOUT_MS };
export { pnlJoin };
export { exitSummaryCompute, exitSummaryCached, exitInflight, injectExitOg };
