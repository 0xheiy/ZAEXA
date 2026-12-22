/* گذرِ ساعتیِ جدای Robinhood برای Exit Report — کرونِ «37 * * * *».

   چرا جدا: گذرِ ۱۷ زنده ~۴۶ از ۴۸ ساب‌ریکوئست را می‌سوزاند و Base/Solana را سیر می‌کند؛
   افزودنِ Robinhood به همان گذر یعنی سقف‌خوردن. این گذر بودجه‌ی ۵۰ تایی و کلیدهای خودش
   را دارد و هرگز به سند/لاگ/حلقه‌ی Base دست نمی‌زند.

   🔴 فقط "sell" یا null؛ هرگز nosell. هر چیزِ دیگر از fetchVerdictRh/تزریق → null با
   why="rh:internal" (ساختاری، نه سلیقه‌ای).
   🔴 کلیدها: report-rh:<تاریخ UTC> و report:passlog:rh — هرگز report:<تاریخ>، pairs:base:latest،
   report:passlog یا کلیدهای tokfacts/badges.

   همه‌چیز تزریق‌شدنی است (مثل runReportPass) و تابع هرگز پرتاب نمی‌کند. */
import { REPORT_MIN_RESERVE_USD, REPORT_PACE_MS, REPORT_PASS_LOG_CAP, utcDateOf, kvReadForUpdate } from "./report.js";
import { RH_VD, RH_VD_WHY } from "./verdict_rh.js";

export const RH_REPORT_CRON = "37 * * * *";
export const REPORT_RH_MAX_TOKENS = 10;
export const COST_RH_TOKEN = 5;
export const COST_RH_POOLS = 3;
export const REPORT_RH_PAGES = 3;
export const RH_PASS_LOG_KEY = "report:passlog:rh";
export const RH_CHECK_KIND = "sell-quote";
export const RH_FEW_BUYERS = 10;
export const RH_FEW_SELLERS = 5;

export function rhReportKey(dateStr) {
  return "report-rh:" + dateStr;
}

export function emptyRhDoc(dateStr) {
  return { date: dateStr, generatedAt: null, chains: ["robinhood"], checked: 0, rows: [] };
}

const RH_ADDR_RE = /^0x[0-9a-f]{40}$/;
const RH_META_WHY_RE = /^meta:[A-Za-z0-9]{1,12}$/;

const isStable = (a) => a === RH_VD.weth || a === RH_VD.usdg;

function numOrNull(x, pred) {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) && pred(n) ? n : null;
}

// شمارنده‌ی تراکنش: فقط عددِ صحیحِ نامنفی (رشته/اعشار/منفی → نامعلوم)
function countOrNull(x) {
  return typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null;
}

function tokenIdOf(rel) {
  const id = rel && rel.data && rel.data.id;
  if (typeof id !== "string") return null;
  const rest = id.replace(/^robinhood_/, "").toLowerCase();
  return RH_ADDR_RE.test(rest) && !/^0x0{40}$/.test(rest) ? rest : null;
}

/* یک ردیفِ new_pools → کاندید یا null. سمتِ توکن = سمتی که WETH/USDG نیست؛ اگر هیچ‌کدام
   WETH/USDG نبود (یا هر دو بودند) ردیف رد می‌شود. */
export function rhCandidateFromPool(row) {
  try {
    const rel = row && row.relationships;
    const attrs = (row && row.attributes) || {};
    const baseAddr = tokenIdOf(rel && rel.base_token);
    const quoteAddr = tokenIdOf(rel && rel.quote_token);
    if (!baseAddr || !quoteAddr) return null;
    const bs = isStable(baseAddr), qs = isStable(quoteAddr);
    if (bs === qs) return null;
    const tokenIsBase = qs;
    const address = tokenIsBase ? baseAddr : quoteAddr;

    const reserveUsd = Number(attrs.reserve_in_usd);
    if (!Number.isFinite(reserveUsd) || reserveUsd < REPORT_MIN_RESERVE_USD) return null;

    const dexId = rel && rel.dex && rel.dex.data && rel.dex.data.id;
    if (typeof dexId !== "string" || !RH_VD.coveredGtDex.includes(dexId)) return null;

    const tx = attrs.transactions && attrs.transactions.h24;
    const createdAt = typeof attrs.pool_created_at === "string" ? attrs.pool_created_at : null;
    const ms = createdAt ? Date.parse(createdAt) : NaN;
    return {
      address,
      dex: dexId,
      reserveUsd,
      priceUsd: numOrNull(tokenIsBase ? attrs.base_token_price_usd : attrs.quote_token_price_usd, (n) => n > 0),
      poolCreatedAt: createdAt,
      createdMs: Number.isFinite(ms) ? ms : -Infinity,
      vol24hUsd: numOrNull(attrs.volume_usd && attrs.volume_usd.h24, (n) => n >= 0),
      fdvUsd: numOrNull(attrs.fdv_usd, (n) => n > 0),
      buyers24: countOrNull(tx && tx.buyers),
      sellers24: countOrNull(tx && tx.sellers),
    };
  } catch (e) {
    return null;
  }
}

/* کاندیدها: فیلترِ ذخیره/صرافیِ پوشش‌داده‌شده، تازه‌ترین استخر اول، یکتا به‌ازای توکن،
   حذفِ توکن‌های امروز. سقفِ تعداد را کالر اعمال می‌کند. */
export function selectRhCandidates(rawRows, seenAddrs) {
  const list = [];
  for (const r of (Array.isArray(rawRows) ? rawRows : [])) {
    const c = rhCandidateFromPool(r);
    if (c) list.push(c);
  }
  const sorted = list.map((c, i) => ({ c, i }))
    .sort((a, b) => (b.c.createdMs - a.c.createdMs) || (a.i - b.i))
    .map((x) => x.c);
  const seen = new Set(seenAddrs || []);
  const out = [];
  for (const c of sorted) {
    if (seen.has(c.address)) continue;
    seen.add(c.address);
    out.push(c);
  }
  return out;
}

/* ردیفِ ذخیره‌شدنی. v ساختاراً فقط "sell" | null؛ why فقط از واژگانِ بسته.
   meta (اختیاری): { symbol, name } از متادیتا. verdictRes: خروجیِ verdictOf یا null. metaWhy برای وقتی meta نیامد. */
export function buildRhRow(cand, meta, verdictRes, metaWhy, checkedAt) {
  const sym = meta && typeof meta.symbol === "string" ? meta.symbol : null;
  const nm = meta && typeof meta.name === "string" ? meta.name : null;
  let v = null, why = null, ret;
  if (!meta) {
    why = typeof metaWhy === "string" && RH_META_WHY_RE.test(metaWhy) ? metaWhy : "rh:internal";
  } else if (verdictRes && typeof verdictRes === "object" && verdictRes.v === "sell") {
    v = "sell";
    const r = verdictRes.ret;
    if (typeof r === "number" && Number.isFinite(r) && r > 0 && r <= 1000) ret = Math.round(r * 10) / 10;
  } else if (verdictRes && typeof verdictRes === "object" && verdictRes.v === null &&
             typeof verdictRes.why === "string" && RH_VD_WHY.includes(verdictRes.why)) {
    why = verdictRes.why;
  } else {
    why = "rh:internal"; // nosell، شکلِ ناشناخته، why بیرون از واژگان — هرگز ذخیره نمی‌شود
  }
  const row = {
    chain: "robinhood",
    address: cand.address,
    symbol: sym,
    name: nm,
    v,
    checkKind: RH_CHECK_KIND,
    checkedAt,
    poolCreatedAt: cand.poolCreatedAt,
    priceUsd: cand.priceUsd,
    reserveUsd: cand.reserveUsd,
    vol24hUsd: cand.vol24hUsd,
    fdvUsd: cand.fdvUsd,
    dex: cand.dex,
    why,
    buyers24: cand.buyers24,
    sellers24: cand.sellers24,
  };
  if (ret !== undefined) row.ret = ret;
  if (cand.buyers24 !== null && cand.sellers24 !== null &&
      (cand.buyers24 < RH_FEW_BUYERS || cand.sellers24 < RH_FEW_SELLERS)) row.traders = "few";
  return row;
}

/* گاردِ خواندن: هر ردیفِ ذخیره‌شده‌ای که از شکلِ بسته بیرون است ایمن می‌شود (nosell → null/rh:internal). */
export function publishRhRow(r) {
  if (!r || typeof r !== "object") return r;
  let out = r;
  if (r.v !== "sell" && r.v !== null) { out = { ...out, v: null, why: "rh:internal" }; delete out.ret; }
  if (out.v === null && !(typeof out.why === "string" && (RH_VD_WHY.includes(out.why) || RH_META_WHY_RE.test(out.why)))) {
    out = { ...out, why: "rh:internal" };
  }
  if (out.v === "sell" && out.why != null) { out = { ...out, why: null }; }
  return out;
}

/* بلوکِ Robinhood برای /report/<تاریخ>.txt — به انتهای متنِ Base/Solana می‌چسبد. null = خوانده نشد (≠ صفر)؛ [] = بی‌خط. */
export function reportTextRh(rows) {
  if (rows === null) return "\nRobinhood Chain results could not be loaded right now.\n";
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const sell = rows.filter((r) => r && r.v === "sell");
  const few = sell.filter((r) => r.traders === "few").length;
  return "\n" + [
    rows.length + " new Robinhood Chain token" + (rows.length === 1 ? "" : "s") + " checked.",
    sell.length + " had a sell route quoted.",
    ...(few ? [few + " of those had few traders in 24h."] : []),
    (rows.length - sell.length) + " could not be checked. A missing quote is not proof of no exit.",
  ].join("\n") + "\n";
}

export function mergeRhDoc(prevDoc, dateStr, newRows, checkedDelta, generatedAt) {
  const prev = prevDoc && typeof prevDoc === "object" && Array.isArray(prevDoc.rows) ? prevDoc : null;
  const seen = new Set();
  const rows = [];
  for (const r of (prev ? prev.rows : []).concat(Array.isArray(newRows) ? newRows : [])) {
    if (r && typeof r.address === "string" && !seen.has(r.address)) { seen.add(r.address); rows.push(r); }
  }
  const prevChecked = prev && Number.isFinite(prev.checked) ? prev.checked : 0;
  const delta = Number.isFinite(checkedDelta) ? checkedDelta : 0;
  return { date: dateStr, generatedAt: generatedAt || null, chains: ["robinhood"], checked: prevChecked + delta, rows };
}

async function kvGetJson(kv, key) {
  try {
    const raw = await kv.get(key);
    if (typeof raw !== "string") return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

async function kvPutJson(kv, key, value) {
  try { await kv.put(key, JSON.stringify(value)); } catch (e) { /* هرگز پرتاب نمی‌کند */ }
}

/* گذر. تزریق‌ها:
     kv, fetchPoolsPage(n) → { ok, rows }, metaOf(addr) → { meta, why }, verdictOf(addr, meta, dex) → { v, why, ret },
     now, sleep, meter?, capHit?, budgetLeft?  (همان الگوی runReportPass) */
export async function runRhReportPass({ kv, fetchPoolsPage, metaOf, verdictOf, now, sleep, meter, capHit, budgetLeft }) {
  try {
    if (!kv) return { checked: 0, added: 0 };
    const m = meter && typeof meter === "object" ? meter : null;
    const mStage = (n) => { if (m && typeof m.stage === "function") m.stage(n); };
    const mTokenStart = () => { if (m && typeof m.tokenStart === "function") m.tokenStart(); };
    const mTokenEnd = () => { if (m && typeof m.tokenEnd === "function") m.tokenEnd(); };
    const isCapped = () => {
      if (typeof capHit !== "function") return false;
      try { return !!capHit(); } catch (e) { return false; }
    };
    const budgetOk = (need) => {
      if (typeof budgetLeft !== "function") return true;
      let b;
      try { b = budgetLeft(); } catch (e) { return true; }
      if (typeof b !== "number" || Number.isNaN(b)) return true;
      return b >= need;
    };

    let deferred = 0, deferredAt = null, discarded = 0, stoppedAt = null;
    const noteDeferred = (stage, n) => { deferred += n; if (deferredAt === null) deferredAt = stage; };

    const startMs = now();
    const dateStr = utcDateOf(startMs);
    // ۲۲ دسامبر: این سند پایین‌تر بازنویسی می‌شود. ناخوانا → گذر همین‌جا می‌ایستد؛ قبلاً null می‌شد و ردیف‌های قبلیِ روز پاک می‌شدند
    const docRead = await kvReadForUpdate(kv, rhReportKey(dateStr));
    if (!docRead.ok) return { checked: 0, added: 0 };
    const prevDoc = docRead.value;
    /* ۲۱ دسامبر (تصمیمِ حسام): سندِ دیروز هم دیده می‌شود، وگرنه توکنی که ۲۳:۳۷ چک شد در اولین گذرِ بعد از نیمه‌شبِ UTC
       دوباره «تازه» می‌آمد و جای یک توکنِ واقعاً تازه را می‌گرفت. سندِ ناخوانای دیروز = فقط مثلِ قبل (بی‌حذف). */
    const ydayDoc = await kvGetJson(kv, rhReportKey(utcDateOf(startMs - 86400000)));
    const seenRecent = [prevDoc, ydayDoc].flatMap((d) => (d && Array.isArray(d.rows) ? d.rows : []))
      .filter((r) => r && typeof r.address === "string").map((r) => r.address);

    // صفحه‌ها: روی اولین ناموفق می‌ایستد؛ هر صفحه بودجه‌ی COST_RH_POOLS می‌خواهد
    mStage("pools");
    const rawRows = [];
    let pages = 0;
    for (let n = 1; n <= REPORT_RH_PAGES; n++) {
      if (isCapped()) { stoppedAt = "pools"; break; }
      if (!budgetOk(COST_RH_POOLS)) { noteDeferred("pools", 1); break; }
      let page = null;
      try { page = await fetchPoolsPage(n); } catch (e) { page = null; }
      pages++;
      if (isCapped()) { stoppedAt = "pools"; break; }
      if (!page || page.ok !== true || !Array.isArray(page.rows)) break;
      for (const r of page.rows) rawRows.push(r);
    }

    const tokens = stoppedAt === null ? selectRhCandidates(rawRows, seenRecent).slice(0, REPORT_RH_MAX_TOKENS) : [];

    const builtRows = [];
    let checked = 0;
    for (let ti = 0; ti < tokens.length; ti++) {
      const cand = tokens[ti];
      if (stoppedAt === null && isCapped()) stoppedAt = "base-token";
      if (stoppedAt !== null) break;
      if (!budgetOk(COST_RH_TOKEN)) { noteDeferred("base-token", tokens.length - ti); break; }

      await sleep(REPORT_PACE_MS);
      checked++;
      mStage("base-token");
      mTokenStart();

      let metaResult;
      try { metaResult = await metaOf(cand.address); } catch (e) { metaResult = null; }
      const metaOk = !!metaResult && typeof metaResult === "object" && Object.prototype.hasOwnProperty.call(metaResult, "meta");
      const meta = metaOk && metaResult.meta && typeof metaResult.meta === "object" ? metaResult.meta : null;
      const metaWhy = metaOk ? metaResult.why : "rh:internal";

      let verdictRes = null;
      if (meta) {
        try { verdictRes = await verdictOf(cand.address, meta, cand.dex); } catch (e) { verdictRes = null; }
      }
      const row = buildRhRow(cand, meta, verdictRes, metaWhy, new Date(now()).toISOString());
      mTokenEnd();

      // سقف در میانه‌ی همین توکن → دور ریخته می‌شود (یک «نامعلوم»ِ ساختگی از بودجه‌ی خودمان)
      if (isCapped()) {
        discarded++;
        if (stoppedAt === null) stoppedAt = "base-token";
        break;
      }
      builtRows.push(row);
    }

    const nowMs = now();
    const generatedAt = new Date(nowMs).toISOString();

    // نوشتنِ سند: فقط اگر چیزی چک شد
    if (checked > 0) {
      mStage("kv-write");
      await kvPutJson(kv, rhReportKey(dateStr), mergeRhDoc(prevDoc, dateStr, builtRows, checked, generatedAt));
    }

    // لاگِ گذر: فقط عدد و نامِ بسته؛ هرگز آدرس/symbol/why/URL
    try {
      let nulls = 0, firstNullIdx = -1;
      for (let i = 0; i < builtRows.length; i++) {
        if (builtRows[i].v === null) { nulls++; if (firstNullIdx === -1) firstNullIdx = i; }
      }
      const rec = {
        at: generatedAt, chain: "robinhood", checked, added: builtRows.length,
        rh: { n: builtRows.length, nulls, firstNullIdx },
        pages, discarded, stoppedAt, deferred, deferredAt,
        capAt: m && m.capAt ? m.capAt : null,
      };
      if (m && typeof m.snapshot === "function") rec.sub = m.snapshot();
      const logRead = await kvReadForUpdate(kv, RH_PASS_LOG_KEY);
      if (!logRead.ok) throw new Error("log unreadable");
      const prevLogRaw = logRead.value;
      const prevLog = Array.isArray(prevLogRaw) ? prevLogRaw : [];
      mStage("kv-write");
      await kvPutJson(kv, RH_PASS_LOG_KEY, [rec, ...prevLog].slice(0, REPORT_PASS_LOG_CAP));
    } catch (e) { /* اندازه‌گیری هرگز گذر را نمی‌شکند */ }

    const result = { checked, added: builtRows.length, deferred, deferredAt, discarded, stoppedAt };
    if (m && typeof m.snapshot === "function") result.sub = m.snapshot();
    return result;
  } catch (e) {
    return { checked: 0, added: 0 };
  }
}
