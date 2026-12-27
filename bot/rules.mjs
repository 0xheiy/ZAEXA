/* =====================================================================
   bot/rules.mjs — قاعده‌های رباتِ نمونه: خواندنِ فایل و تصمیم «الان بزنم یا نه»
   =====================================================================
   همه تابعِ خالص‌اند؛ نه شبکه، نه ساعت، نه فایل. زمان و قیمت از بیرون می‌آید تا بی‌اینترنت آزمودنی باشد.
   شکل مثلِ صرافی است: جفتِ BASE/QUOTE، سمتِ buy یا sell، قیمت = چند QUOTE برای یک BASE.
     buy : amount = چقدر QUOTE خرج شود     sell: amount = چقدر BASE فروخته شود */
const NUM = /^\d+(\.\d+)?$/;
const isNum = (x) => NUM.test(String(x)) && Number(x) > 0;
const TOKEN = /^(0x[0-9a-fA-F]{40}|[A-Za-z][A-Za-z0-9.]{0,15})$/;
const DAY = 86400000;

/* خروجی: {ok, errors, config}. هر کلیدِ ناشناخته خطاست: «priceBellow»ِ غلط‌املایی نباید یعنی «بی‌شرط بخر». */
export function parseRules(raw) {
  const errors = [], bad = (m) => errors.push(m);
  const only = (o, keys, where) => { for (const k of Object.keys(o || {})) if (!keys.includes(k)) bad(`${where}: unknown setting "${k}". Allowed: ${keys.join(", ")}.`); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["The rules file must hold one JSON object."], config: null };
  only(raw, ["chain", "checkEverySeconds", "slippagePct", "exit", "maxExitLossPct", "keepEth", "maxTradesPerDay", "maxSpendPerDay", "rules"], "rules file");
  const c = { chain: raw.chain ?? "base", checkEverySeconds: raw.checkEverySeconds ?? 60, slippagePct: raw.slippagePct ?? 1, exit: raw.exit ?? "require",
    maxExitLossPct: raw.maxExitLossPct ?? 10, keepEth: String(raw.keepEth ?? "0.002"), maxTradesPerDay: raw.maxTradesPerDay ?? 10, maxSpendPerDay: {}, rules: [] };
  if (!["base", "robinhood"].includes(c.chain)) bad('chain must be "base" or "robinhood".');
  if (!(Number.isFinite(c.checkEverySeconds) && c.checkEverySeconds >= 10)) bad("checkEverySeconds must be 10 or more.");
  if (!(Number.isFinite(c.slippagePct) && c.slippagePct >= 0.01 && c.slippagePct <= 50)) bad("slippagePct must be between 0.01 and 50.");
  if (!["require", "warn", "off"].includes(c.exit)) bad('exit must be "require", "warn" or "off".');
  if (!(Number.isFinite(c.maxExitLossPct) && c.maxExitLossPct > 0 && c.maxExitLossPct <= 100)) bad("maxExitLossPct must be between 0 and 100.");
  if (!NUM.test(c.keepEth)) bad('keepEth must be a plain number, for example "0.002".');
  if (!(Number.isInteger(c.maxTradesPerDay) && c.maxTradesPerDay >= 1)) bad("maxTradesPerDay must be a whole number of 1 or more.");
  if (raw.maxSpendPerDay !== undefined) {
    if (!raw.maxSpendPerDay || typeof raw.maxSpendPerDay !== "object" || Array.isArray(raw.maxSpendPerDay)) bad('maxSpendPerDay must look like {"USDC": "100"}.');
    else for (const [k, v] of Object.entries(raw.maxSpendPerDay)) { if (!TOKEN.test(k) || !isNum(v)) bad(`maxSpendPerDay.${k} must be a plain number above zero.`); else c.maxSpendPerDay[k.toUpperCase()] = Number(v); }
  }
  if (!Array.isArray(raw.rules) || !raw.rules.length) bad("rules must be a list with at least one rule.");
  const names = new Set();
  (Array.isArray(raw.rules) ? raw.rules : []).forEach((r, i) => {
    const w = `rule ${i + 1}` + (r && r.name ? ` (${r.name})` : "");
    if (!r || typeof r !== "object") return bad(`${w}: must be an object.`);
    only(r, ["name", "pair", "side", "amount", "priceBelow", "priceAbove", "everyHours", "cooldownMinutes", "maxTimes"], w);
    const name = String(r.name ?? "").trim(), pair = String(r.pair ?? "").split("/");
    if (!name) bad(`${w}: needs a name.`); else if (names.has(name)) bad(`${w}: this name is used twice.`);
    names.add(name);
    if (pair.length !== 2 || !TOKEN.test(pair[0]) || !TOKEN.test(pair[1]) || pair[0].toLowerCase() === pair[1].toLowerCase()) bad(`${w}: pair must look like "WETH/USDC".`);
    if (!["buy", "sell"].includes(r.side)) bad(`${w}: side must be "buy" or "sell".`);
    if (!isNum(r.amount)) bad(`${w}: amount must be a plain number above zero.`);
    for (const k of ["priceBelow", "priceAbove", "everyHours", "cooldownMinutes"]) if (r[k] !== undefined && !isNum(r[k])) bad(`${w}: ${k} must be a plain number above zero.`);
    if (r.maxTimes !== undefined && !(Number.isInteger(r.maxTimes) && r.maxTimes >= 1)) bad(`${w}: maxTimes must be a whole number of 1 or more.`);
    if (r.priceBelow === undefined && r.priceAbove === undefined && r.everyHours === undefined) bad(`${w}: needs priceBelow, priceAbove or everyHours. A rule without a condition would trade on every check.`);
    if (r.priceBelow !== undefined && r.priceAbove !== undefined && Number(r.priceAbove) >= Number(r.priceBelow)) bad(`${w}: priceAbove must be lower than priceBelow when both are set.`);
    c.rules.push({ name, base: pair[0], quote: pair[1], side: r.side, amount: String(r.amount), priceBelow: r.priceBelow === undefined ? null : Number(r.priceBelow), priceAbove: r.priceAbove === undefined ? null : Number(r.priceAbove),
      everyHours: r.everyHours === undefined ? null : Number(r.everyHours), cooldownMinutes: r.cooldownMinutes === undefined ? 60 : Number(r.cooldownMinutes), maxTimes: r.maxTimes ?? null });
  });
  return { ok: !errors.length, errors, config: errors.length ? null : c };
}

export const newState = () => ({ rules: {}, trades: [], pending: null });
export const tokensOf = (r) => (r.side === "buy" ? { tokenIn: r.quote, tokenOut: r.base } : { tokenIn: r.base, tokenOut: r.quote });
// قیمتِ واقعیِ همین مبلغ: برای خرید خرج ÷ گرفته، برای فروش گرفته ÷ فروخته
export const priceOf = (r, q) => (r.side === "buy" ? q.inPerOut : q.outPerIn);

/* بی‌نیاز به قیمت: آیا اصلاً نوبتِ این قاعده هست؟ تا قاعده‌ی خوابیده درخواستِ بیهوده نسازد. */
export function isDue(rule, state, now) {
  const s = state.rules[rule.name] || { last: 0, times: 0 };
  if (rule.maxTimes !== null && s.times >= rule.maxTimes) return { due: false, why: "done" };
  if (s.last && now - s.last < rule.cooldownMinutes * 60000) return { due: false, why: "cooldown" };
  if (rule.everyHours !== null && s.last && now - s.last < rule.everyHours * 3600000) return { due: false, why: "waiting for its time" };
  return { due: true, why: null };
}
export function priceOk(rule, price) {
  if (!Number.isFinite(price) || price <= 0) return false; // قیمتِ نامعلوم هرگز شرط را برقرار نمی‌کند
  return (rule.priceBelow === null || price <= rule.priceBelow) && (rule.priceAbove === null || price >= rule.priceAbove);
}
/* با قیمتِ ارزانِ چند مسیرِ قبلی: آیا آن‌قدر دور است که کوتِ کامل بیهوده باشد؟ ۱٫۵٪ جا برای مسیرِ بهتری که ندیده‌ایم */
export function farAway(rule, price) {
  if (!Number.isFinite(price) || price <= 0) return false;
  return (rule.priceBelow !== null && price > rule.priceBelow * 1.015) || (rule.priceAbove !== null && price < rule.priceAbove / 1.015);
}
/* سقفِ ۲۴ ساعتِ گذشته، نه «روزِ تقویمی»: دو روزِ پشتِ هم نمی‌توانند دورِ نیمه‌شب دو سقف خرج کنند */
export function capHit(config, state, rule, now) {
  const day = state.trades.filter((t) => now - t.at < DAY);
  if (day.length >= config.maxTradesPerDay) return `the limit of ${config.maxTradesPerDay} trades in 24 hours is reached`;
  const spent = tokensOf(rule).tokenIn.toUpperCase(), cap = config.maxSpendPerDay[spent];
  if (cap !== undefined && day.filter((t) => t.spent === spent).reduce((a, t) => a + t.amount, 0) + Number(rule.amount) > cap + 1e-12) return `the limit of ${cap} ${spent} in 24 hours would be passed`;
  return null;
}
export function recordTrade(state, rule, now) {
  const s = state.rules[rule.name] || { last: 0, times: 0 };
  return { ...state, rules: { ...state.rules, [rule.name]: { last: now, times: s.times + 1 } },
    trades: [...state.trades.filter((t) => now - t.at < DAY), { at: now, rule: rule.name, spent: tokensOf(rule).tokenIn.toUpperCase(), amount: Number(rule.amount) }] };
}
