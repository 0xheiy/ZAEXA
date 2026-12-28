/* بات تلگرام — بررسیِ فروش‌پذیریِ یک توکن.
   قواعد سخت:
   • هیچ درخواستِ خروجی نمی‌زند؛ جواب در بدنه‌ی خودِ پاسخِ وب‌هوک است.
   • توکنِ بات هرگز در URL، هدر، بدنه، لاگ یا پیامِ خطا نمی‌آید.
   • هیچ شناسه‌ای ذخیره نمی‌شود: نه چت، نه کاربر، نه متن، نه آدرس.
   • این ماژول index.js را import نمی‌کند (چرخه می‌سازد).
   • ۱۱ نوامبر — /exit <کیف>: ارزشِ خروجِ یک کیفِ Base با همان خلاصه‌ی سمتِ سرورِ کارتِ پیش‌نمایش (deps.exit).
     آدرسِ کیف فقط به deps.exit می‌رود؛ خلاصه ۱۰ دقیقه در همان Cache API کارتِ /og/exit می‌نشیند (worker/index.js) —
     نه KV، نه لاگ، نه شمارنده. null از deps.exit یعنی «نمی‌دانیم»، هرگز «صفر دلار». */

import { chainOf } from "./chains.js";
import { plainWhy } from "./report_page.js";
import { publishGuardRow } from "./report.js";
import { exitSummaryValid, exitSolKeyOk, shortAddr } from "./exit.js";
import { exitCardLines } from "./og-exit.js";

export const TG_CHAT_LIMIT = 10;
export const TG_GLOBAL_LIMIT = 30;
export const TG_WINDOW_MS = 60000;
/* /exit گران‌تر از بررسیِ توکن است (هلدینگ + تا ۵ دسته‌ی قیمت + کوت)، پس علاوه بر دو سقفِ بالا سقفِ سراسریِ خودش را دارد. */
export const TG_EXIT_GLOBAL_LIMIT = 10;
/* بیشینه‌ی انتظارِ جوابِ /exit؛ بعد از آن «نمی‌دانیم» — محاسبه در پس‌زمینه ادامه می‌دهد و کش را پر می‌کند (مثلِ کارتِ /og/exit). */
export const TG_EXIT_WAIT_MS = 8000;
const TG_MAX_BODY = 65536;

export const LAST_LINE = "A check of the exit, not a price call.";
export const NOT_ADDRESS = "That is not a token address";
export const ONE_ADDRESS = "One address per message.";
export const CHAT_LIMIT = "Too many checks from this chat. Try again in a minute.";
export const GLOBAL_LIMIT = "Too many checks right now. Try again in a minute.";
export const HELP_TEXT =
  "Send a token address and I check whether it can be sold back.\n\n" +
  "Base: 0x followed by 40 hex characters.\n" +
  "Solana: the token's mint address.\n" +
  "In a group: /check <address>, or mention me with the address.\n\n" +
  "Example:\n/check 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\n\n" +
  "For a wallet: /exit <address> shows what a Base or Solana wallet would fetch if everything in it were sold now.\n\n" + LAST_LINE;
// فقط برای /start — یک خط معرفی پیش از همان راهنما
export const START_TEXT =
  "Zaexa is a DEX aggregator on Base and Solana. This bot runs the same exit check " +
  "as zaexa.com: before you buy a token, see whether there is a route to sell it back.\n\n" + HELP_TEXT;
export const REPORT_URL = "https://zaexa.com/report";

/* ---- /exit <کیف> ---- */
export const EXIT_PAGE_URL = "https://zaexa.com/exit/";
export const EXIT_LAST_LINE = "A floor from live quotes, not a price call.";
export const EXIT_USAGE =
  "Send /exit followed by a wallet address:\n" +
  "Base: 0x and 40 hex characters.\n" +
  "Solana: the wallet's address.";
// «نمی‌دانیم» — هم کیفی که چیزی برای شمردن ندارد، هم داده‌ای که نرسید. هیچ رقمِ دلاری در این متن نیست.
export const EXIT_UNKNOWN =
  "? Could not be worked out right now\n" +
  "The wallet may hold nothing that can be priced, or the data did not arrive in time. That is unknown, not zero.\n" +
  "Try again in a minute, or open the page for the full list.";
// زیرِ جوابِ بررسیِ توکن، فقط وقتی سرویسِ داده آن آدرس را اصلاً توکن نمی‌شناسد (meta:404) — شاید کیف باشد
export const WALLET_HINT = "Is this a wallet? Send /exit and the address to see what it would fetch if sold now.";

/* ---------- رمزها ---------- */

async function sha256hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  let out = "";
  for (const b of new Uint8Array(buf)) out += b.toString(16).padStart(2, "0");
  return out;
}

// کشِ یک‌عضویِ هر isolate
const secretCache = new Map();

export async function tgSecrets(token) {
  const hit = secretCache.get(token);
  if (hit) return hit;
  const path = (await sha256hex("zaexa-tg-path:" + token)).slice(0, 32);
  const header = await sha256hex("zaexa-tg-header:" + token);
  const v = { path, header };
  secretCache.clear();
  secretCache.set(token, v);
  return v;
}

// مقایسه‌ی زمان-ثابت: هم‌طول بودن، بعد XOR روی کدِ نویسه‌ها
function ctEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- محدودیتِ نرخ (همان الگوی rateOk) ---------- */

function fnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const chatHits = new Map();
let globalHit = { n: 0, reset: 0 };
let exitHit = { n: 0, reset: 0 };

export function tgRateReset() {
  chatHits.clear();
  globalHit = { n: 0, reset: 0 };
  exitHit = { n: 0, reset: 0 };
}

function chatOk(chatId, now) {
  const key = fnv1a("tg:" + String(chatId)); // فقط هش، نه شناسه‌ی خام
  let e = chatHits.get(key);
  if (!e || now >= e.reset) {
    e = { n: 0, reset: now + TG_WINDOW_MS };
    chatHits.set(key, e);
  }
  e.n++;
  // سقفِ حافظه: اول منقضی‌ها، بعد پاک‌سازیِ کامل
  if (chatHits.size > 2000) {
    for (const [k, v] of chatHits) if (now >= v.reset) chatHits.delete(k);
  }
  if (chatHits.size > 5000) chatHits.clear();
  return e.n <= TG_CHAT_LIMIT;
}

function globalOk(now) {
  if (now >= globalHit.reset) globalHit = { n: 0, reset: now + TG_WINDOW_MS };
  globalHit.n++;
  return globalHit.n <= TG_GLOBAL_LIMIT;
}

// سقفِ سراسریِ جدا برای /exit — فقط بعد از گذشتن از دو سقفِ بالا شمرده می‌شود
function exitOk(now) {
  if (now >= exitHit.reset) exitHit = { n: 0, reset: now + TG_WINDOW_MS };
  exitHit.n++;
  return exitHit.n <= TG_EXIT_GLOBAL_LIMIT;
}

/* ---------- استخراجِ آدرس ---------- */

const BASE_RE = /(?<![0-9A-Za-z])0x[0-9a-fA-F]{40}(?![0-9A-Za-z])/g;
const SOL_RE = /(?<![0-9A-Za-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![0-9A-Za-z])/g;

export function extractAddresses(text) {
  const found = [];
  if (typeof text !== "string") return found;
  const hits = [];
  for (const m of text.matchAll(BASE_RE)) hits.push({ i: m.index, a: m[0], base: true });
  for (const m of text.matchAll(SOL_RE)) hits.push({ i: m.index, a: m[0], base: false });
  hits.sort((x, y) => x.i - y.i);
  const seen = new Set();
  for (const h of hits) {
    const k = h.base ? "b:" + h.a.toLowerCase() : "s:" + h.a;
    if (seen.has(k)) continue;
    seen.add(k);
    found.push(h.a);
  }
  return found;
}

/* ---------- متنِ جواب ---------- */

const goodRet = (ret) => typeof ret === "number" && Number.isFinite(ret) && ret > 0 && ret <= 100;

// body و outcome را با هم می‌دهد؛ outcome فقط برای شمارنده است
function classify(chain, r) {
  r = r && typeof r === "object" ? r : {};
  /* ۲۲ نوامبر (ممیزیِ فیبل، بند ۷) — همان گاردِ انتشارِ گزارش، /vd و صفحه‌ی توکن، نه یک کپیِ دست‌نویس:
     nosellِ بی‌علتِ اثبات‌شده → null با why ِ گارد (cause:unproven / sol:unconfirmed). */
  const g = publishGuardRow({ v: r.v, why: r.why, cause: r.cause, ret: r.ret }, chain === "solana" ? "solana" : "base");
  const { ret, basis, pool } = r;
  const v = g.v, cause = g.cause;
  let why = g.why;
  if (v === "sell" && chain === "base") {
    // ۲۰ نوامبر: برچسبِ اندازه‌گیری‌شده‌ی سرور (واژه‌نامه‌ی بسته: فقط "near-empty") — حکم همان sell می‌ماند
    const ne = pool === "near-empty" ? " · pool nearly empty" : "";
    return { outcome: "sell", body: goodRet(ret)
      ? "✓ Sell route quoted" + ne + ". A $100 sell quote returned " + Math.round(ret) + "%."
      : "✓ Sell route quoted" + ne + "." };
  }
  if (v === "sell" && chain === "solana") {
    // ۲۹ دسامبر: ادعای «شبیه‌سازی شد» فقط با نشانِ خودِ سرور ("sim")؛ بی‌نشان یعنی نمی‌دانیم، پس فقط همان چیزی که حتماً درست است
    if (basis === "sim") return { outcome: "sell", body: "✓ Passed a simulated buy and sell." };
    if (basis !== "quote") return { outcome: "sell", body: "✓ Sell route quoted." };
    return { outcome: "sell", body: "✓ Sell route quoted, not simulated." +
      (goodRet(ret) ? " A $100 sell quote returned " + Math.round(ret) + "%." : "") };
  }
  if (v === "nosell" && chain === "base") {
    if (cause === "empty-pool") return { outcome: "nosell", body: "⚠ No sell route quoted · pool is empty" };
    if (cause === "sell-reverts") return { outcome: "nosell", body: "⚠ No sell route quoted · the sell reverts" };
    if (cause === "one-way-pool") return { outcome: "nosell", body: "⚠ No sell route quoted · one-way pool\nA $100 buy fills, but selling the same amount back does not: the pool's other side is too thin." };
    why = "cause:unproven"; // گارد این را پیش‌تر می‌گیرد؛ فقط پشتیبان اگر روزی علتِ تازه‌ای به گارد اضافه شد و اینجا نه
  }
  return { outcome: "na", body: "? Could not be checked\n" + plainWhy(chain, why) };
}

/* خطِ عنوان: نماد + شبکه. نماد فقط از فهرستِ سفید (همان قاعده‌ی متنِ گزارش)،
   و هر نمادی که safe یا risk در خودش دارد کنار می‌رود — نامِ توکن را سازنده‌اش
   انتخاب کرده، نه ما؛ نباید از دهانِ ربات حرفی بزند. جایگزین: آدرسِ کوتاه. */
const SYMBOL_OK = /^[A-Za-z0-9_-]{1,16}$/;
const CHAIN_NAME = { base: "Base", solana: "Solana" };
export function headerLine(chain, symbol, addr) {
  const sym = typeof symbol === "string" && SYMBOL_OK.test(symbol) && !/safe|risk/i.test(symbol) ? symbol : null;
  const a = typeof addr === "string" ? addr : "";
  const label = sym || (a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a);
  return label + " · " + (CHAIN_NAME[chain] || "?");
}

// extra (اختیاری): یک بندِ راهنما پیش از خطِ آخر — فقط WALLET_HINT از آن استفاده می‌کند
export function verdictText(chain, r, addr, extra) {
  const head = addr ? headerLine(chain, r && r.symbol, addr) + "\n" : "";
  return head + classify(chain, r).body + (extra ? "\n\n" + extra : "") + "\n\n" + LAST_LINE;
}

/* آدرسی که بررسیِ توکن برایش «meta:404» می‌دهد (سرویسِ داده چنین توکنی نمی‌شناسد) شاید کیف باشد.
   فقط یک راهنماییِ شرطی است، نه حکم؛ هر علتِ دیگری (شلوغی، تایم‌اوت، RPC) راهنما نمی‌گیرد. */
export function walletHint(chain, r) {
  return chain === "base" && !!r && typeof r === "object" && r.v == null && r.why === "meta:404";
}

/* متنِ جوابِ /exit — خط‌ها عیناً از exitCardLines (همان منبعِ کارتِ /og/exit؛ هم‌پایه‌ی کارتِ صفحه):
   وقتی توکنِ بی‌کوت هست «at least» و «On paper» همان quotedPaper است. خلاصه‌ی نامعتبر/null = EXIT_UNKNOWN، هرگز «$0». */
/* chain: «base» (پیش‌فرض) یا «solana» — فقط نامِ شبکه در سطرِ اول. 🔴 آدرسِ سولانا همان‌طور که تایپ شده نشان داده می‌شود. */
export function exitText(wallet, s, chain) {
  const head = "Exit value of " + shortAddr(String(wallet)) + " · " + (chain === "solana" ? "Solana" : "Base") + "\n";
  if (!exitSummaryValid(s)) return head + EXIT_UNKNOWN;
  const L = exitCardLines(s);
  const unk = s.unknownCount > 0 || s.partial === true;
  const lines = ["If sold now: " + (unk ? "at least " : "") + L.exit, "On paper: " + L.paper];
  if (L.lost) lines.push(L.lost + ".");
  if (L.excl) lines.push(L.excl + ".");
  lines.push("Quoted at " + L.time + ".");
  return head + lines.join("\n") + "\n\n" + EXIT_LAST_LINE;
}

/* ---------- مسیر ---------- */

const NS = { "cache-control": "no-store" };
const empty = (status) => new Response(null, { status, headers: NS });

function replyObj(message, text, address) {
  const o = {
    method: "sendMessage",
    chat_id: message.chat.id,
    text,
    reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
    link_preview_options: { is_disabled: true },
  };
  if (address) {
    o.reply_markup = { inline_keyboard: [[
      { text: "Open on Zaexa", url: "https://zaexa.com/t/" + address },
      { text: "Daily report", url: REPORT_URL },
    ]] };
  }
  return o;
}

function jsonReply(o) {
  return new Response(JSON.stringify(o), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// تصمیم می‌گیرد پیام چه بکند: null = نادیده، {help}، {extract: متن}
function plan(message, username) {
  const text = message.text;
  const priv = message.chat.type === "private";
  if (!priv && !username) return null; // بدون نامِ بات، گروه ساکت است
  const t = text.trim();
  if (t.startsWith("/")) {
    const word = t.split(/\s+/)[0];
    const arg = t.slice(word.length).trim();
    const at = word.indexOf("@");
    const name = (at < 0 ? word.slice(1) : word.slice(1, at)).toLowerCase();
    if (at >= 0) {
      const suffix = word.slice(at + 1).toLowerCase();
      if (!username || suffix !== username) return null; // مالِ بات دیگری
    }
    if (name === "start" || name === "help") return { help: true, start: name === "start" };
    if (name === "check") return { extract: arg };
    if (name === "exit") return { exit: true, extract: arg };
    return priv ? { extract: text } : null;
  }
  if (priv) return { extract: text };
  if (!username || !Array.isArray(message.entities)) return null;
  const want = "@" + username;
  for (const e of message.entities) {
    if (!e || e.type !== "mention" || typeof e.offset !== "number" || typeof e.length !== "number") continue;
    if (text.substr(e.offset, e.length).toLowerCase() === want) {
      return { extract: text.slice(0, e.offset) + " " + text.slice(e.offset + e.length) };
    }
  }
  return null;
}

function count(env, outcome, chain) {
  const ds = env && env.ZX_EV;
  if (!ds || typeof ds.writeDataPoint !== "function") return;
  try {
    ds.writeDataPoint({
      blobs: ["tg:check", outcome, "bot", "??", chain],
      doubles: [1],
      indexes: ["tg:check"],
    });
  } catch (e) { /* شمارنده نباید جواب را بشکند */ }
}

/* شمارشِ یک جوابِ /exit که عدد داشت — همان نامِ موجودِ صفحه (exit:check، detail خالی) با سطحِ «bot»ِ همین ربات.
   نامِ تازه، مقدارِ تازه یا آدرس ندارد؛ جوابِ «نمی‌دانیم» شمرده نمی‌شود (صفحه هم خواندنِ ناموفق را نمی‌شمارد). */
function countExit(env, chain) {
  const ds = env && env.ZX_EV;
  if (!ds || typeof ds.writeDataPoint !== "function") return;
  try {
    ds.writeDataPoint({
      blobs: ["exit:check", "", "bot", "??", chain === "solana" ? "solana" : "base"],
      doubles: [1],
      indexes: ["exit:check"],
    });
  } catch (e) { /* شمارنده نباید جواب را بشکند */ }
}

export async function tgRoute(request, url, env, deps) {
  const token = env && typeof env.TG_BOT_TOKEN === "string" ? env.TG_BOT_TOKEN : "";
  if (!token) return empty(404);
  const sec = await tgSecrets(token);
  if (!ctEq(url.pathname, "/tg/" + sec.path)) return empty(404);
  if (request.method !== "POST") return empty(405);
  if (!ctEq(request.headers.get("x-telegram-bot-api-secret-token"), sec.header)) return empty(401);

  // از اینجا به بعد همیشه ۲۰۰ — تلگرام روی غیر-۲۰۰ دوباره می‌فرستد
  try {
    if (Number(request.headers.get("content-length") || "0") > TG_MAX_BODY) return empty(200);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > TG_MAX_BODY) return empty(200);
    let update;
    try { update = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { return empty(200); }
    const message = update && typeof update === "object" ? update.message : null;
    if (!message || typeof message !== "object" || typeof message.text !== "string") return empty(200);
    /* ادمینِ ناشناس (و پیام به نامِ کانال) از طرفِ یک رباتِ سیستمیِ تلگرام می‌آید
       ولی sender_chat دارد — آن آدم است، نه ربات. رونوشتِ خودکارِ کانال نه. */
    if (message.is_automatic_forward === true) return empty(200);
    if (message.from && message.from.is_bot === true && !(message.sender_chat && typeof message.sender_chat === "object"))
      return empty(200);
    const chat = message.chat;
    if (!chat || !["private", "group", "supergroup"].includes(chat.type)) return empty(200);

    let username = typeof env.TG_BOT_USERNAME === "string" ? env.TG_BOT_USERNAME : "";
    username = username.replace(/^@/, "").toLowerCase();

    const p = plan(message, username);
    if (!p) return empty(200);
    if (p.help) return jsonReply(replyObj(message, p.start ? START_TEXT : HELP_TEXT));

    const addrs = extractAddresses(p.extract);
    if (p.exit) {
      if (addrs.length > 1) return jsonReply(replyObj(message, ONE_ADDRESS));
      /* ۱۹ نوامبر — کیفِ سولانا هم: الگوی base58 کافی نیست، باید دقیقاً ۳۲ بایت decode شود (exitSolKeyOk، همان قاعده‌ی صفحه و کارت). */
      const c0 = addrs.length === 1 ? chainOf(addrs[0]) : null;
      const wChain = c0 === "base" ? "base" : c0 === "solana" && exitSolKeyOk(addrs[0]) ? "solana" : null;
      const wallet = wChain ? addrs[0] : null;
      if (!wallet) return jsonReply(replyObj(message, EXIT_USAGE));
      const nowX = deps && typeof deps.now === "number" ? deps.now : Date.now();
      if (!chatOk(chat.id, nowX)) return jsonReply(replyObj(message, CHAT_LIMIT));
      if (!globalOk(nowX) || !exitOk(nowX)) return jsonReply(replyObj(message, GLOBAL_LIMIT));
      let s = null;
      /* کلیدِ کشِ خلاصه‌ی Base حروفِ کوچک است (همان قاعده‌ی /og/exit)؛ 🔴 سولانا هرگز lowercase نمی‌شود.
         پرتاب یا نبودِ deps.exit = «نمی‌دانیم». */
      const key = wChain === "base" ? wallet.toLowerCase() : wallet;
      try { s = deps && typeof deps.exit === "function" ? await deps.exit(key, wChain) : null; } catch (e) { s = null; }
      if (!exitSummaryValid(s)) s = null;
      if (s) countExit(env, wChain);
      const o = replyObj(message, exitText(wallet, s, wChain));
      o.reply_markup = { inline_keyboard: [[{ text: "Open on Zaexa", url: EXIT_PAGE_URL + wallet }]] };
      return jsonReply(o);
    }
    if (addrs.length === 0) return jsonReply(replyObj(message, NOT_ADDRESS));
    if (addrs.length > 1) return jsonReply(replyObj(message, ONE_ADDRESS));
    const addr = addrs[0];
    const chain = chainOf(addr);
    if (chain === null) return jsonReply(replyObj(message, NOT_ADDRESS));

    const now = deps && typeof deps.now === "number" ? deps.now : Date.now();
    if (!chatOk(chat.id, now)) return jsonReply(replyObj(message, CHAT_LIMIT));
    if (!globalOk(now)) return jsonReply(replyObj(message, GLOBAL_LIMIT));

    let r;
    try { r = await deps.verdict(addr); } catch (e) { r = { v: null, why: "internal" }; }
    const { outcome } = classify(chain, r);
    count(env, outcome, chain);
    return jsonReply(replyObj(message, verdictText(chain, r, addr, walletHint(chain, r) ? WALLET_HINT : ""), addr));
  } catch (e) {
    return empty(200);
  }
}
