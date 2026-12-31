/* =====================================================================
   متنِ واقعیِ صفحه‌ی توکن برای موتورهای جست‌وجو — /t/<آدرس>
   =====================================================================
   قبلاً هر /t/… یک بدنه‌ی یکسان بود و تنها h1 «How ZAEXA works» بود، پس
   گوگل همه را تکراری می‌دید. اینجا از *همان* داده‌ای که کارتِ OG دارد (meta و
   verdict، بدونِ هیچ تماسِ بالادستیِ تازه) متنی ساخته می‌شود که Worker داخلِ
   همان UI مرئی می‌نشاند؛ چیزی از کاربر پنهان نمی‌ماند.

   قاعده‌ها:
   • verdict اول از publishGuardRow رد می‌شود — nosellِ بی‌علت «تأییدنشده» است،
     و سولانا هرگز nosell نشان نمی‌دهد.
   • زمانِ چک و نامِ صرافی: داده‌ی صادقی در meta/verdict نیست (verdict ممکن
     است تا ۵ دقیقه از کش آمده باشد و dex همراهش نیست) → نمی‌آیند.
   • noindex فقط با شاهدِ مثبت: ذخیره‌ی شناخته‌شده زیرِ حداقلِ گزارش، یا
     empty-poolِ اثبات‌شده. نامعلوم/خطای بالادست → هرگز noindex.
   • هر مقدارِ بیرونی از ogEscape می‌گذرد. */

import { ogEscape, ogBig } from "./og.js";
import { publishGuardRow, REPORT_MIN_RESERVE_USD } from "./report.js";
import { dexLabel, fmtDay, fmtDayYear, fmtDayTime, fmtStamp, fmtLong, shortAddress } from "./tokfacts.js";

/* ۲۷ نوامبر — برچسبِ زنجیره‌ی نمایشی: Solana | Robinhood Chain | Base (هر چیزِ دیگر = Base، مثلِ قبل).
   Robinhood چکِ فروشِ سمتِ سرور ندارد → همه‌جا حکم null («not confirmed»)، حتی اگر کالر vd بدهد. */
const RH = "Robinhood Chain";
const chainName = (c) => (c === "Solana" ? "Solana" : c === RH ? RH : "Base");

/* ۲۹ دسامبر — صفحه‌ای که فقط از ردیف‌های ذخیره‌شده ساخته شده (crawlerStored: خزنده، شبکه‌ی میزبانی، سقفِ tpage) و چکِ ۲۴ ساعتِ
   اخیر ندارد. قبلاً «Not confirmed» می‌گفت، یعنی «سنجیدیم و نشد»، در حالی که هیچ چکی اجرا نشده بود. مرورگر بعد از چکِ خودش همین جمله
   را عوض می‌کند (TK_LINES در web/index.html؛ عیناً یکی، worker/test.mjs می‌سنجد). */
export const TK_OLD_SENTENCE = "Zaexa has no stored exit check for it from the last 24 hours. Opening this page runs a new one in your browser.";
/* ۳۱ دسامبر — Robinhood: این صفحه ردیفِ گزارشِ آن شبکه را نمی‌خواند، پس درباره‌ی «نداشتنِ چک» هم چیزی نمی‌گوید. جمله‌ی قبلی
   («has no sell-back check on Robinhood Chain yet») از ۸ دسامبر نادرست بود: چک هست و در مرورگر اجرا می‌شود. */
export const TK_RH_SENTENCE = "Opening this page runs Zaexa's exit check in your browser.";

/* حکمِ نمایشی: "sell" | "nosell" (فقط با علتِ اثبات‌شده) | null؛ old = چکِ تازه‌ای نداریم */
export function guardedKind(vd, chainLabel) {
  if (!vd || typeof vd !== "object") return { kind: null };
  const none = vd.stored === true && vd.stale === true ? { kind: null, old: true } : { kind: null };
  if (chainLabel === RH) return none;
  const chain = chainLabel === "Solana" ? "solana" : "base";
  const g = publishGuardRow({ v: vd.v, why: vd.why, cause: vd.cause }, chain);
  // ۲۳ دسامبر: استخرِ اندازه‌گیری‌شده‌ی «تقریباً خالی» (زیرِ ۱۰ دلار) دیگر سبز نیست؛ حکمِ /vd همان sell می‌ماند
  if (g.v === "sell") return chain === "base" && vd.pool === "near-empty" ? { kind: "sell", thin: true } : { kind: "sell" };
  if (g.v === "nosell" && chain !== "solana" && (g.cause === "empty-pool" || g.cause === "sell-reverts" || g.cause === "one-way-pool")) {
    return { kind: "nosell", cause: g.cause };
  }
  return none;
}

/* ۲۴ دسامبر — حکمِ منفیِ *اندازه‌گیری‌شده*‌ی همین لحظه برای پنلِ ایمنیِ کلاینت (data-vd روی #tk-facts)، تا منتظرِ تماسِ دوم نماند.
   فقط Base؛ مثبت و «نامعلوم» → null (کلاینت خودش می‌سنجد). */
export function pageVd(vd, chainLabel) {
  if (chainName(chainLabel) !== "Base") return null;
  const k = guardedKind(vd, "Base");
  if (k.thin) return "near-empty";
  return k.kind === "nosell" ? (k.cause === "empty-pool" ? "empty-pool" : "nosell") : null;
}

/* ۵ نوامبر — همان گارد برای کارتِ OG (meta description و تصویر): nosellِ بی‌علتِ
   اثبات‌شده و هر nosellِ سولانا «نامعلوم» (null) می‌شود، نه «No sell route».
   نمونه: XTO کارتش «you may not be able to exit» می‌گفت و صفحه «Not confirmed». */
export function ogGuarded(vd, chainLabel) {
  const k = guardedKind(vd, chainLabel);
  return k.kind === "nosell" ? { verdict: "nosell", cause: k.cause } : { verdict: k.kind, cause: undefined, pool: k.thin ? "near-empty" : undefined };
}

/* ۲ دسامبر — «مرده‌ی دارای داده»: شاهدِ مرگ همان شاهدِ قدیمیِ noindex است (ذخیره‌ی شناخته‌شده
   زیرِ حداقلِ گزارش، یا empty-poolِ اثبات‌شده) و توکن دست‌کم یک ردیفِ گزارشِ واقعی (tf.rows، پس از
   گاردِ عمومی) دارد. ۱۴ دسامبر: tf === null (تایم‌اوت/خطا/بدونِ KV) = «نامعلوم»، نه «بی‌داده» → noindex *نمی‌شود*
   (نامعلوم هرگز مثلِ «نه» رفتار نمی‌کند). tokFacts وقتی واقعاً داده‌ای نیست {rows:[]} می‌دهد → همان قاعده‌ی قبلی
   (مرده + بی‌ردیف = noindex). tf === undefined (کالرهایی که tf نمی‌دهند) هم دقیقاً مثلِ قبل noindex می‌ماند. */
function deadEvidence(meta, vd, chainLabel) {
  const liq = meta && meta.liquidityUsd;
  const low = typeof liq === "number" && Number.isFinite(liq) && liq < REPORT_MIN_RESERVE_USD;
  const k = guardedKind(vd, chainLabel);
  const empty = k.kind === "nosell" && k.cause === "empty-pool";
  return { dead: low || empty, empty };
}
const hasReportData = (tf) => !!(tf && typeof tf === "object" && Array.isArray(tf.rows) && tf.rows.length >= 1);

export function tokenNoindex(meta, vd, chainLabel, tf) {
  const e = deadEvidence(meta, vd, chainLabel);
  if (!e.dead) return false;
  if (tf === null) return false; // نامعلوم (تایم‌اوت/خطا) هرگز noindex نمی‌سازد
  return !hasReportData(tf);
}

/* اطلاعاتِ بنر/عنوان/توضیحِ صفحه‌ی مرده‌ی دارای داده، یا null. عددها فقط از meta و ردیف‌های گزارش. */
function deadInfo(meta, vd, chainLabel, tf) {
  if (!meta || !hasReportData(tf)) return null;
  const e = deadEvidence(meta, vd, chainLabel);
  if (!e.dead) return null;
  const rows = tf.rows;
  const firstRow = (tf.firstDate && (rows.find((x) => x.date === tf.firstDate) || {}).row) || null;
  const firstVal = firstRow ? ogBig(firstRow.reserveUsd) : null;
  const firstDay = firstVal && tf.firstDate ? fmtDay(tf.firstDate) : null;
  const was = firstVal && firstDay ? "was " + firstVal + " at first check (" + firstDay + ")" : null;
  const now = !e.empty && meta.liquidity ? meta.liquidity : null;
  const min = String(ogBig(REPORT_MIN_RESERVE_USD)).replace(/\.0K$/, "K"); // «$5K» نه «$5.0K»
  return { empty: e.empty, was, firstVal, firstDay, now, min };
}

export function deadBannerText(d) {
  if (d.empty) return "Pool is empty" + (d.was ? " \u00b7 " + d.was : "");
  return "Liquidity now under " + d.min + (d.now ? " (" + d.now + ")" : "") + (d.was ? " \u00b7 " + d.was : "");
}

/* واژه‌نامه‌ی بسته‌ی حکم — تنها منبعِ متنِ حکم برای چیپ، جعبه‌ی Token facts و عنوان */
const CAUSE_WORDS = { "empty-pool": "pool is empty", "one-way-pool": "one-way pool", "sell-reverts": "the sell reverts" };
function kindOfGuarded(v, cause, chain) {
  if (v === "sell") return { kind: "sell" };
  if (v === "nosell" && chain !== "solana" && Object.prototype.hasOwnProperty.call(CAUSE_WORDS, cause)) return { kind: "nosell", cause };
  return { kind: null };
}
function wordOf(k) {
  if (k.thin) return "Pool nearly empty";
  if (k.kind === "sell") return "Sell route quoted";
  if (k.kind === "nosell") return "No sell route quoted \u00b7 " + CAUSE_WORDS[k.cause];
  return "Not confirmed";
}
const lowerWord = (k) => (k.thin ? "pool nearly empty" : k.kind === "sell" ? "sell route quoted" : k.kind === "nosell" ? "no sell route quoted" : k.old ? "exit check" : "not confirmed");

function identOf(sym, name) {
  return !sym ? name : (!name || name.toLowerCase() === sym.toLowerCase()) ? sym : name + " (" + sym + ")";
}

/* ۲۶ نوامبر — عنوانِ مخصوصِ توکن: «SYM (Chain) — sell route quoted · Zaexa».
   بدونِ نماد → نام؛ بدونِ هر دو → null (کالر عنوانِ عمومیِ همیشگی را نگه می‌دارد). */
export function tokenTitle(meta, vd, chainLabel, tf) {
  if (!meta) return null;
  const lead = meta.symbol || meta.name || null;
  if (!lead) return null;
  const chain = chainName(chainLabel);
  const d = deadInfo(meta, vd, chain, tf);
  if (d) return lead + " (" + chain + ") \u2014 " + (d.empty ? "pool is empty" : "liquidity under " + d.min) + " \u00b7 Zaexa";
  return lead + " (" + chain + ") \u2014 " + lowerWord(guardedKind(vd, chain)) + " \u00b7 Zaexa";
}

const DESC_MAX = 200;
/* «<Name> (<SYM>) on <Chain>, contract <0x12ab…cdef>. Zaexa's last exit check: <word>.
   [ Liquidity now $Y.][ First seen in the Exit Report on D Mon.]» ≤ ۲۰۰ نویسه؛ تکه‌های
   اختیاری از آخر می‌افتند. هر قاعده‌ی ogGuarded (nosellِ بی‌علت/سولانا) همان است. */
export function tokenDescription(meta, vd, chainLabel, addr, tf) {
  if (!meta) return null;
  const sym = meta.symbol || null, name = meta.name || null;
  if (!sym && !name) return null;
  const chain = chainName(chainLabel);
  const k = guardedKind(vd, chain);
  const emptyPool = k.thin === true || (k.kind === "nosell" && k.cause === "empty-pool");
  const dd = deadInfo(meta, vd, chain, tf);
  if (dd) {
    const fs0 = tf.firstDate ? fmtDay(tf.firstDate) : null;
    const ident = identOf(sym, name);
    const down = dd.firstVal && fs0 ? ", down from " + dd.firstVal + " at our first check on " + fs0 : "";
    const rest = " Zaexa's last exit check: " + lowerWord(k) + ".";
    const liqNow = !emptyPool && meta.liquidity ? " Liquidity now " + meta.liquidity + "." : "";
    const seen0 = fs0 ? " First seen in the Exit Report on " + fs0 + "." : "";
    const lead2 = ident + " on " + chain + ": liquidity is now under " + dd.min + down + ".";
    for (const t of [lead2 + rest + liqNow + seen0, lead2 + rest + liqNow, lead2 + rest, lead2]) if (t.length <= DESC_MAX) return t;
    return lead2.slice(0, DESC_MAX - 1).trimEnd() + "\u2026";
  }
  const head = identOf(sym, name) + " on " + chain + (addr ? ", contract " + shortAddress(addr) : "") +
    (k.old ? ". Open the page to run Zaexa's exit check." : ". Zaexa's " + (chain === RH ? "" : "last ") + "exit check: " + lowerWord(k) + ".");
  const liq = !emptyPool && meta.liquidity ? " Liquidity now " + meta.liquidity + "." : "";
  const fs = tf && tf.firstDate ? fmtDay(tf.firstDate) : null;
  const seen = fs ? " First seen in the Exit Report on " + fs + "." : "";
  for (const d of [head + liq + seen, head + liq, head]) if (d.length <= DESC_MAX) return d;
  return head.slice(0, DESC_MAX - 1).trimEnd() + "\u2026";
}

/* ---------- جعبه‌ی Token facts ----------
   فقط وقتی tf (tokFacts) داریم؛ هر بخشِ بی‌داده کلاً حذف می‌شود (نه جای‌نگهدار،
   نه «0»). هر رشته‌ی بیرونی از ogEscape می‌گذرد.
   ۲۶ نوامبر (طراحیِ دوباره): نام/نماد/زنجیره/آدرس دیگر اینجا نیست (کارتِ بالایی همان‌ها را دارد؛
   #tk-addr هم سمتِ سرور پر می‌شود)؛ کاشی‌های آمار، خطِ استخر، خطِ زمانیِ exit check، پیل‌های
   گزارش و یک پنلِ هم‌نام. */
const ex = (t) => ogEscape(t);

/* کاشیِ آمار: مقدارِ «Now» درشت، زیرش «First check …». فقط اولین‌مقدار → همان مقدار می‌شود با «at first check» */
function tile(label, firstVal, firstDay, nowStr) {
  let v = null, sub = "";
  if (nowStr) {
    v = nowStr;
    if (firstVal) sub = "First check " + firstVal + (firstDay ? " \u00b7 " + firstDay : "");
  } else if (firstVal) {
    v = firstVal;
    sub = "at first check" + (firstDay ? ", " + firstDay : "");
  }
  if (!v) return "";
  return '<div class="tkfTile"><div class="k">' + ex(label) + '</div><div class="v">' + ex(v) + "</div>" +
    (sub ? '<div class="s">' + ex(sub) + "</div>" : "") + "</div>";
}

const DOT = { sell: "g", nosell: "r", none: "n" };
const dotOf = (k) => (k.thin ? "w" : DOT[k.kind || "none"]);
function exitItems(vd, chain, tf) {
  // صفحه‌ی ذخیره‌شده چکِ زنده‌ای نکرده، پس سطرِ «Live, this page» ندارد (تازه یا کهنه)
  const items = vd && vd.stored === true ? [] : [{ t: Infinity, cls: dotOf(guardedKind(vd, chain)), text: wordOf(guardedKind(vd, chain)), time: "Live, this page" }];
  const ev = [];
  const lc = chain.toLowerCase();
  for (const { row: r } of tf.rows) {
    const k = kindOfGuarded(r.v, r.cause, lc);
    const t = Date.parse(r.checkedAt), st = fmtStamp(r.checkedAt);
    /* ۹ دسامبر (طرحِ «ب» مالک): کنارِ هر «Sell route quoted»ِ ثبت‌شده، برگشتِ صد دلارِ فرضیِ همان بررسی — فقط از retِ خودِ ردیف (اندازه‌گیری‌شده، ۰<ret≤۱۰۰۰)؛ بی‌ret، بی‌عدد. */
    const retTxt = k.kind === "sell" && typeof r.ret === "number" && Number.isFinite(r.ret) && r.ret > 0 && r.ret <= 1000 ? " \u00b7 $100 \u2192 $" + (r.ret >= 10 ? Math.round(r.ret) : r.ret.toFixed(1)) : "";
    if (st && Number.isFinite(t)) ev.push({ t, cls: DOT[k.kind || "none"], text: wordOf(k) + retTxt, time: st });
    if (r.v === "sell" && (r.follow === "pool-there" || r.follow === "pool-empty")) {
      const ft = Date.parse(r.followAt), fs = fmtStamp(r.followAt);
      if (fs && Number.isFinite(ft)) ev.push({ t: ft, cls: r.follow === "pool-there" ? "g" : "r", text: r.follow === "pool-there" ? "Pool still there an hour later" : "Pool empty an hour later", time: fs });
    }
    if (r.v == null && (r.recheck === "sell" || r.recheck === "nosell")) {
      const rt = Date.parse(r.recheckAt), rs = fmtStamp(r.recheckAt);
      const rk = kindOfGuarded(r.recheck, r.recheckCause, lc);
      if (rs && Number.isFinite(rt)) ev.push({ t: rt, cls: DOT[rk.kind || "none"], text: "Rechecked: " + wordOf(rk), time: rs });
    }
  }
  ev.sort((a, b) => b.t - a.t);
  return items.concat(ev).slice(0, 5);
}

const tokPill = (s) => {
  const bits = [];
  if (s.y) bits.push(s.y);
  bits.push(shortAddress(s.a));
  const d = fmtDay(s.d);
  return '<a class="fbChip" href="/t/' + ex(s.a) + '">' + ex(bits.join(" \u00b7 ")) + (d ? ' <span class="d">' + ex(d) + "</span>" : "") + "</a>";
};

function panelHtml(nb, sb, name, sym, range) {
  const hashes = (b) => new Set(String(b.set || "").split(",").filter(Boolean));
  const from = range && fmtDay(range.from), to = range && fmtDay(range.to);
  const sameYear = range && range.from.slice(0, 4) === range.to.slice(0, 4);
  const span = from && to ? "In Zaexa's daily reports, " + (sameYear ? from + " \u2013 " + to : fmtDayYear(range.from) + " \u2013 " + fmtDayYear(range.to)) : "";
  const plural = (n) => n + " other token" + (n === 1 ? "" : "s");
  const one = (blk, word, shown, tail) => '<div class="tkfPanel"><b>' + ex(plural(blk.count) + " used the " + word + " \u201c" + shown + "\u201d" + (tail || "")) + "</b>" +
    (span ? '<div class="s">' + ex(span) + "</div>" : "") +
    (blk.samples.length ? '<div class="tkfPills">' + blk.samples.map(tokPill).join("") + "</div>" : "") + "</div>";
  let out = "";
  if (nb && name) {
    let tail = "";
    let symNew = false;
    if (sb && sym) {
      const nh = hashes(nb), sh = hashes(sb);
      const both = [...sh].filter((h) => nh.has(h)).length;
      symNew = [...sh].some((h) => !nh.has(h));
      if (!symNew && both >= 1) tail = " (" + both + (both === 1 ? " of them also uses" : " of them also use") + " the symbol " + sym + ")";
    }
    out += one(nb, "name", name, tail);
    if (sb && sym && symNew) out += one(sb, "symbol", sym);
  } else if (sb && sym) {
    out += one(sb, "symbol", sym);
  }
  return out;
}

export function tokenFactsBox(meta, vd, chainLabel, addr, tf) {
  if (!meta || !tf || typeof tf !== "object") return "";
  const chain = chainName(chainLabel);
  const k = guardedKind(vd, chain);
  const emptyPool = k.thin === true || (k.kind === "nosell" && k.cause === "empty-pool");
  const rows = Array.isArray(tf.rows) ? tf.rows : [];
  const newest = rows.length ? rows[0].row : null;
  const firstRow = (tf.firstDate && (rows.find((x) => x.date === tf.firstDate) || {}).row) || null;
  const firstDay = firstRow && tf.firstDate ? fmtDay(tf.firstDate) : null;

  const nowLiq = emptyPool ? null : meta.liquidity || null;
  const nowVol = emptyPool ? null : meta.vol24 || null;
  const nowFdv = emptyPool ? null : ogBig(meta.fdvUsd);
  /* ۱۷ دسامبر — توکنِ دارای شناسه‌ی کوین‌گکو: FDVِ GT (و FDVِ ذخیره‌شده‌ی روزِ اول) فقط عرضه‌ی همین شبکه است → به‌جایش Market cap */
  const cgTok = !!meta.cgId;
  const nowMc = emptyPool ? null : ogBig(meta.mcUsd);
  const tiles =
    tile("Liquidity", firstRow ? ogBig(firstRow.reserveUsd) : null, firstDay, nowLiq) +
    (cgTok ? tile("Market cap", null, null, nowMc) : tile("FDV", firstRow ? ogBig(firstRow.fdvUsd) : null, firstDay, nowFdv)) +
    tile("Volume 24h", firstRow ? ogBig(firstRow.vol24hUsd) : null, firstDay, nowVol);

  let pool = "";
  if (newest) {
    const lab = dexLabel(newest.dex), cr = fmtLong(newest.poolCreatedAt);
    pool = lab && cr ? lab + " pool \u00b7 created " + cr : lab ? lab + " pool" : cr ? "Pool created " + cr : "";
  }

  /* Robinhood: ردیفِ گزارش، خطِ زمانیِ چک و پیلِ Exit Report وجود ندارد — فقط کاشی‌های «Now» از meta */
  if (chain === RH) {
    return tiles
      ? '<section class="tkFactsBox" aria-labelledby="tk-facts-h"><h2 id="tk-facts-h" class="tkfH">Token facts</h2><div class="tkfTiles">' + tiles + "</div></section>"
      : "";
  }
  const items = exitItems(vd, chain, tf);
  const tl = '<ol class="tkfTl">' + items.map((i) => '<li class="' + i.cls + '"><i></i><span>' + ex(i.text) + "</span><time>" + ex(i.time) + "</time></li>").join("") + "</ol>";
  const dates = (Array.isArray(tf.dates) ? tf.dates : []).slice().sort().reverse().slice(0, 5);
  const pills = dates.map((d) => '<a class="fbChip" href="/report/' + ex(d) + '">Exit Report \u00b7 ' + ex(fmtDay(d) || d) + "</a>").join("");

  const sm = tf.same && typeof tf.same === "object" ? tf.same : null;
  const nb = sm && sm.name && sm.name.count >= 1 ? sm.name : null;
  const sb = sm && sm.symbol && sm.symbol.count >= 1 ? sm.symbol : null;
  const name = meta.name || (newest && typeof newest.name === "string" ? newest.name : null);
  const sym = meta.symbol || (newest && typeof newest.symbol === "string" ? newest.symbol : null);

  const body = (tiles ? '<div class="tkfTiles">' + tiles + "</div>" : "") +
    (pool ? '<p class="tkfPool">' + ex(pool) + "</p>" : "") +
    (items.length ? '<div class="tkfGroup"><h3 class="tkfH">Exit checks</h3>' + tl + "</div>" : "") +
    (pills ? '<div class="tkfGroup"><h3 class="tkfH">In Exit Report</h3><div class="tkfPills">' + pills + "</div></div>" : "") +
    panelHtml(nb, sb, name, sym, tf.range);
  // توکنِ شناخته‌شده‌ی بی‌ردیف (known_tokens.js) هیچ‌کدام را ندارد → نه یک تیترِ تنها
  return body ? '<section class="tkFactsBox" aria-labelledby="tk-facts-h"><h2 id="tk-facts-h" class="tkfH">Token facts</h2>' + body + "</section>" : "";
}

/* { sym, facts } — facts رشته‌ی HTML (همه‌ی مقادیر گریزخورده) یا null.
   tf (اختیاری) خروجیِ tokFacts است؛ بدونِ آن، خروجی بایت‌به‌بایت همان قبلی است
   (عنوان/توضیحِ تازه فقط با meta ساخته می‌شوند و جدا از tf‌اند). */
export function tokenSeo(meta, vd, chainLabel, addr, tf) {
  const out = { sym: null, name: null, facts: null, noindex: false, title: null, desc: null };
  if (!meta) return out;
  out.noindex = tokenNoindex(meta, vd, chainLabel, tf);
  const sym = meta.symbol || null, name = meta.name || null;
  if (!sym && !name) return out;
  out.sym = sym || name;
  out.name = name;
  out.title = tokenTitle(meta, vd, chainLabel, tf);
  out.desc = tokenDescription(meta, vd, chainLabel, addr, tf);

  const chain = chainName(chainLabel);
  const k = guardedKind(vd, chain);
  const ident = identOf(sym, name);

  let chip, cls = "fbChip", pred, tail = "";
  if (k.thin) {
    chip = "Pool nearly empty"; cls += " w";
    pred = "found the pool nearly empty: under $10 on its WETH or USDC side, so a sell would return almost nothing";
  } else if (k.kind === "sell") {
    chip = "Sell route quoted"; cls += " p"; pred = "quoted a sell route"; tail = " A quote is not a guarantee.";
  } else if (k.kind === "nosell") {
    const why = k.cause === "empty-pool" ? "pool is empty" : k.cause === "one-way-pool" ? "one-way pool" : "the sell reverts";
    chip = "No sell route quoted · " + why; cls += " n";
    pred = "found no sell route: " + why;
  } else if (k.old) {
    chip = "No recent result";
  } else {
    chip = "Not confirmed";
    pred = "could not confirm a sell route (this is not a verdict that you cannot sell)";
  }

  /* استخرِ خالیِ اثبات‌شده: عددِ ذخیره/حجمِ GT شاهدِ نقدینگی نیست و کنارِ
     «pool is empty» متناقض دیده می‌شود (JFF، ۵ نوامبر) → هیچ مبلغی نمی‌آید. */
  const emptyPool = k.thin === true || (k.kind === "nosell" && k.cause === "empty-pool");
  const pool = emptyPool ? null : (meta.liquidity || null), vol = emptyPool ? null : (meta.vol24 || null);
  let money = "";
  if (pool && vol) money = " Its pools held about " + pool + " with " + vol + " traded in the last 24 hours.";
  else if (pool) money = " Its pools held about " + pool + ".";
  else if (vol) money = " Its pools had " + vol + " traded in the last 24 hours.";

  const text = ident + " is a token on " + chain + ". " + (chain === RH ? TK_RH_SENTENCE : k.old ? TK_OLD_SENTENCE : "Zaexa's last exit check " + pred + ".") + money + tail;
  const chips = ['<span class="' + cls + '">Exit check: ' + ogEscape(chip) + "</span>"];
  if (pool) chips.push('<span class="fbChip">Pool ' + ogEscape(pool) + "</span>");
  if (vol) chips.push('<span class="fbChip">Vol 24h ' + ogEscape(vol) + "</span>");
  /* ۲ دسامبر: صفحه‌ی مرده‌ی دارای داده — خطِ هشدار اولین عنصرِ #tk-facts (بدونِ واژه‌ی drained/rug/scam/dead) */
  const dead = deadInfo(meta, vd, chainLabel, tf);
  const banner = dead ? '<p class="tkDead">' + ogEscape(deadBannerText(dead)) + "</p>" : "";
  out.facts = banner + '<div class="tkChips">' + chips.join("") + '</div><p class="tkAbout">' + ogEscape(text) + "</p>" +
    tokenFactsBox(meta, vd, chainLabel, addr, tf);
  return out;
}
