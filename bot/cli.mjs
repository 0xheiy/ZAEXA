#!/usr/bin/env node
/* =====================================================================
   bot/cli.mjs — خطِ فرمانِ ربات: quote، check، balance، swap، run
   =====================================================================
   بدونِ --live هیچ تراکنشی ساخته نمی‌شود، نه در swap و نه در run. کلید فقط از محیط یا فایل خوانده می‌شود،
   هرگز از آرگومان (آرگومان در تاریخچه‌ی ترمینال و فهرستِ پردازه‌ها می‌ماند).
   خروجی انگلیسی است؛ --json برای ربات‌های زبان‌های دیگر (Python و …) که همین دستور را صدا می‌زنند. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { formatUnits } from "ethers";
import { createZaexa, ZaexaError } from "./zaexa.mjs";
import { parseRules, newState, tokensOf, priceOf, isDue, priceOk, farAway, capHit, recordTrade } from "./rules.mjs";

const HELP = `Zaexa bot tools

  node cli.mjs quote  <sell> <buy> <amount>     price for this exact amount
  node cli.mjs check  <token> [--size 0.02]     can it be sold back? (size in ETH)
  node cli.mjs balance [token ...]              what the bot wallet holds
  node cli.mjs swap   <sell> <buy> <amount>     one swap (add --live to really send it)
  node cli.mjs run    <rules.json>              follow your rules (add --live to really trade)

Options
  --chain base|robinhood   default: base
  --rpc <https://...>      your own RPC (or set ZAEXA_RPC)
  --slippage <percent>     default: 1
  --exit require|warn|off  default: require (buy only when the exit is proven)
  --json                   machine-readable output
  --once                   with run: check the rules one time and stop
  --clear-pending          with run: forget an unfinished trade after you looked it up yourself
  --live                   allow real transactions

The key is read from ZAEXA_BOT_KEY or from the file named in ZAEXA_BOT_KEY_FILE. Use a separate wallet.`;

export function parseArgs(argv) {
  const o = { _: [], chain: null, rpc: null, slippage: null, exit: null, size: "0.02", json: false, once: false, live: false, "clear-pending": false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--json", "--once", "--live", "--clear-pending"].includes(a)) o[a.slice(2)] = true;
    else if (a === "--help" || a === "-h") o.help = true;
    else if (["--chain", "--rpc", "--slippage", "--exit", "--size"].includes(a)) {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) throw new ZaexaError("CONFIG", `${a} needs a value.`);
      o[a.slice(2)] = argv[++i];
    } else if (a.startsWith("--")) throw new ZaexaError("CONFIG", `Unknown option ${a}.` + (/key/i.test(a) ? " Never pass a key on the command line." : ""));
    else o._.push(a);
  }
  return o;
}
function readKey(env) {
  if (env.ZAEXA_BOT_KEY) return env.ZAEXA_BOT_KEY;
  if (!env.ZAEXA_BOT_KEY_FILE) return null;
  try { return fs.readFileSync(env.ZAEXA_BOT_KEY_FILE, "utf8").trim(); }
  catch { throw new ZaexaError("CONFIG", "The file named in ZAEXA_BOT_KEY_FILE could not be read."); }
}
export const num = (x) => (Number.isFinite(x) ? Number(Number(x).toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 18 }) : "?");
const amt = (v, t) => formatUnits(v, t.decimals);
export function quoteView(q) {
  return { chain: q.chain, sell: { symbol: q.tokenIn.symbol, address: q.tokenIn.address, amount: amt(q.amountIn, q.tokenIn) },
    buy: { symbol: q.tokenOut.symbol, address: q.tokenOut.address, amount: amt(q.amountOut, q.tokenOut), minimum: amt(q.minOut, q.tokenOut) },
    price: { [`${q.tokenOut.symbol}_per_${q.tokenIn.symbol}`]: q.outPerIn, [`${q.tokenIn.symbol}_per_${q.tokenOut.symbol}`]: q.inPerOut },
    priceImpactPct: q.impactPct, route: q.route, poolsAsked: q.stats.attempted, poolsUnanswered: q.stats.rpcFailed };
}
const routeText = (q) => q.route.map((r) => `${r.sharePct < 100 ? r.sharePct + "% " : ""}${r.path.join(" > ")} via ${r.venues.join(" + ")}`).join("; ");
export function exitText(x) {
  const loss = x.lossPct === null || x.lossPct === undefined ? "" : ` Buying and selling back costs about ${Math.max(0, x.lossPct).toFixed(2)}%.`;
  return ({ verified: "Proven: a simulated buy and sell both worked." + loss, blocked: "CANNOT BE SOLD BACK. " + x.reason, noexit: "NO EXIT. " + x.reason,
    estimated: "Not proven." + loss + " " + (x.reason || ""), unknown: "Unknown. " + x.reason, skipped: x.reason, off: "Exit check is off." })[x.state];
}

/* وضعیت روی دیسک: نوشتنِ اتمی، فقط در حالتِ زنده. pending پیش از فرستادن نوشته می‌شود. */
function loadState(file) {
  if (!fs.existsSync(file)) return newState();
  try { const s = JSON.parse(fs.readFileSync(file, "utf8")); return { ...newState(), ...s }; }
  catch { throw new ZaexaError("CONFIG", `${path.basename(file)} is damaged. It records which trades were already made, so the bot will not guess. Check it before you delete it.`); }
}
function saveState(file, s) { const t = file + ".tmp"; fs.writeFileSync(t, JSON.stringify(s, null, 1), { mode: 0o600 }); fs.renameSync(t, file); }
function lock(file) {
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(file, String(process.pid), { flag: "wx" }); return () => { try { fs.unlinkSync(file); } catch { /* رفته */ } }; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(fs.readFileSync(file, "utf8")); let alive = false;
      try { process.kill(pid, 0); alive = pid !== process.pid; } catch (k) { alive = k.code === "EPERM"; }
      if (alive) throw new ZaexaError("CONFIG", "This rules file is already running in another window. Two copies would trade twice.");
      fs.unlinkSync(file);
    }
  }
  throw new ZaexaError("CONFIG", "Could not lock the state file.");
}

/* حلقه‌ی ربات. زمان، خواب و خروجی از بیرون می‌آیند تا آزمون بی‌انتظار اجرا شود.
   خروجی: "stopped" | "once" | "unknown" (تراکنشی فرستاده شد و نتیجه‌اش خوانده نشد؛ ربات عمداً می‌ایستد) */
export async function runRules(z, config, { live = false, once = false, clearPending = false, stateFile = null, say, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stop = () => false }) {
  let state = live && stateFile ? loadState(stateFile) : newState();
  const save = () => { if (live && stateFile) saveState(stateFile, state); };
  const shown = new Map(), known = new Map(), restUntil = new Map(), tell = (rule, event, text, extra) => { // همان حرف را هر دقیقه تکرار نمی‌کند
    const k = shown.get(rule.name), id = event + ((extra && extra.code) || "");
    if (k && k.id === id && now() - k.at < 15 * 60000 && !["trade", "dry-run", "reverted"].includes(event)) return;
    shown.set(rule.name, { id, at: now() });
    say({ event, rule: rule.name, ...extra }, `${rule.name}: ${text}`);
  };
  if (live && state.pending && clearPending) { state = { ...state, pending: null }; save(); }
  if (live && state.pending) { // برنامه وسطِ یک معامله بسته شده بود
    const p = state.pending, rule = config.rules.find((r) => r.name === p.rule);
    say({ event: "resume", hash: p.hash }, `Checking the trade that was in progress when the bot stopped: ${p.hash}`);
    const r = await z.settle({ hash: p.hash }, 15000);
    if (r.status === "unknown") {
      const used = await z.rpc.send((q) => q.getTransactionCount(z.address, "latest")) > p.nonce;
      if (used) { say({ event: "unknown", hash: p.hash }, `Its result could not be read, so the bot stopped rather than trade twice. Look at ${z.chain.explorer}/tx/${p.hash} first. If that trade did not happen, start again with --clear-pending.`); return "unknown"; }
    } else if (rule) state = recordTrade(state, rule, p.at);
    state = { ...state, pending: null }; save();
  }
  for (;;) {
    for (const rule of config.rules) {
      if (stop()) return "stopped";
      const due = isDue(rule, state, now());
      if (!due.due) { tell(rule, "waiting", due.why); continue; }
      const cap = capHit(config, state, rule, now());
      if (cap) { tell(rule, "limit", cap); continue; }
      if (now() < (restUntil.get(rule.name) || 0)) continue;
      const { tokenIn, tokenOut } = tokensOf(rule), side = rule.side === "buy" ? "BUY" : "SELL";
      let sent = null;
      try {
        const want = [rule.priceBelow !== null ? `${num(rule.priceBelow)} or lower` : "", rule.priceAbove !== null ? `${num(rule.priceAbove)} or higher` : ""].filter(Boolean).join(" and ");
        const wait = (p) => tell(rule, "price", `price is ${num(p)} ${rule.quote} per ${rule.base}, waiting for ${want}`, { price: p });
        const old = known.get(rule.name); // کوتِ کامل ده‌ها درخواست است؛ تا قیمت دور است همان مسیرها ارزان پرسیده می‌شوند
        if (old && now() - old.at < 10 * 60000) { const r = await z.requote(old); if (r && farAway(rule, priceOf(rule, r))) { wait(priceOf(rule, r)); continue; } }
        const q = await z.quote({ tokenIn, tokenOut, amountIn: rule.amount, slippagePct: config.slippagePct });
        known.set(rule.name, { ...q, at: now() });
        const price = priceOf(rule, q), unit = `${num(price)} ${rule.quote} per ${rule.base}`;
        if (!priceOk(rule, price)) { wait(price); continue; }
        const what = `${side} ${rule.base} at ${unit}: ${amt(q.amountIn, q.tokenIn)} ${q.tokenIn.symbol} for about ${num(Number(amt(q.amountOut, q.tokenOut)))} ${q.tokenOut.symbol}`;
        if (!live) {
          const x = config.exit === "off" ? { state: "off", lossPct: null } : await z.exitCheck({ tokenOut: q.tokenOut, tokenIn: q.tokenIn, amountIn: q.amountIn });
          tell(rule, "dry-run", `would ${what}. ${exitText(x)}`, { price, exit: x });
          state = recordTrade(state, rule, now()); continue;
        }
        const r = await z.swap(q, { exit: config.exit, maxExitLossPct: config.maxExitLossPct, keepEth: config.keepEth,
          onSending: ({ hash, nonce }) => { sent = hash; state = { ...state, pending: { rule: rule.name, hash, nonce, at: now() } }; save(); } });
        if (r.status === "unknown") {
          say({ event: "unknown", rule: rule.name, hash: r.hash, url: r.url }, `${rule.name}: sent, but its result could not be read: ${r.url}\nThe bot stopped so it does not trade twice. Look at that link, then start the bot again.`);
          return "unknown";
        }
        state = { ...recordTrade(state, rule, now()), pending: null }; save(); // برگشت‌خورده هم نوبتِ خود را می‌سوزاند تا پشتِ هم گاز ندهد
        if (r.status === "reverted") tell(rule, "reverted", `the transaction reverted, only gas was spent: ${r.url}`, { hash: r.hash });
        else tell(rule, "trade", `${what}. Received ${r.amountOut === null ? "(see link)" : num(Number(amt(r.amountOut, q.tokenOut)))} ${q.tokenOut.symbol}. ${r.url}`, { price, hash: r.hash, exit: r.exit });
      } catch (e) {
        if (sent && !(e instanceof ZaexaError && e.code === "REFUSED")) throw e; // بعد از امضا فقط REFUSED یعنی «قطعاً نرفت»؛ بقیه را pending روی دیسک نگه می‌دارد
        if (sent) { state = { ...state, pending: null }; save(); }
        const c = (e && e.code) || "ERROR"; restUntil.set(rule.name, now() + (c === "NETWORK" ? 1 : 10) * 60000); // همان شکست را هر دقیقه تکرار نکن
        tell(rule, "failed", z.redact((e && e.message) || e), { code: c });
      }
    }
    if (once) return "once";
    for (let left = config.checkEverySeconds * 1000; left > 0; left -= 1000) { if (stop()) return "stopped"; await sleep(Math.min(1000, left)); }
  }
}

async function main(argv, env) {
  const o = parseArgs(argv), [cmd, ...a] = o._;
  if (o.help || !cmd) { console.log(HELP); return 0; }
  const out = (obj, text) => console.log(o.json ? JSON.stringify(obj) : text);
  let config = null, file = null;
  if (cmd === "run") {
    if (!a[0]) throw new ZaexaError("CONFIG", "Name the rules file: node cli.mjs run rules.json");
    file = path.resolve(a[0]);
    let raw; try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { throw new ZaexaError("CONFIG", `${a[0]} could not be read as JSON: ${e.message}`); }
    const p = parseRules(raw);
    if (!p.ok) throw new ZaexaError("CONFIG", "Please fix the rules file:\n  - " + p.errors.join("\n  - "));
    config = p.config;
    if (o.chain && o.chain !== config.chain) throw new ZaexaError("CONFIG", `--chain says ${o.chain} but the rules file says ${config.chain}.`);
  } else if (!["quote", "check", "balance", "swap"].includes(cmd)) throw new ZaexaError("CONFIG", `Unknown command "${cmd}". Run: node cli.mjs --help`);
  if ((cmd === "quote" || cmd === "swap") && a.length !== 3) throw new ZaexaError("CONFIG", `Use: node cli.mjs ${cmd} USDC WETH 20`);
  if (cmd === "check" && a.length !== 1) throw new ZaexaError("CONFIG", "Use: node cli.mjs check <token address>");
  const needKey = cmd === "balance" || (o.live && (cmd === "swap" || cmd === "run")), key = needKey ? readKey(env) : null;
  if (needKey && !key) throw new ZaexaError("CONFIG", "Set ZAEXA_BOT_KEY or ZAEXA_BOT_KEY_FILE first. Use a separate wallet that holds only what the bot may spend.");
  const z = await createZaexa({ chain: config ? config.chain : o.chain || "base", rpc: o.rpc || env.ZAEXA_RPC || undefined, privateKey: key || undefined });
  const slippagePct = o.slippage === null ? 1 : Number(o.slippage), exit = o.exit || "require";

  if (cmd === "check") {
    const t = await z.token(a[0]), x = await z.exitCheck({ tokenOut: t, amountIn: o.size });
    out({ token: t.address, symbol: t.symbol, sizeEth: o.size, ...x }, `${t.symbol} (${t.address})\n${exitText(x)}`);
    return 0;
  }
  if (cmd === "balance") {
    const list = a.length ? a : ["ETH", "WETH", z.chain.reference], rows = {};
    for (const s of list) { const t = await z.token(s); rows[t.symbol] = amt(await z.balance(t), t); }
    out({ address: z.address, balances: rows }, `${z.address} on ${z.chain.name}\n` + Object.entries(rows).map(([k, v]) => `  ${v} ${k}`).join("\n"));
    return 0;
  }
  if (cmd === "quote" || cmd === "swap") {
    const q = await z.quote({ tokenIn: a[0], tokenOut: a[1], amountIn: a[2], slippagePct });
    const head = `${amt(q.amountIn, q.tokenIn)} ${q.tokenIn.symbol} -> ${amt(q.amountOut, q.tokenOut)} ${q.tokenOut.symbol} (at least ${amt(q.minOut, q.tokenOut)})\n` +
      `1 ${q.tokenOut.symbol} = ${num(q.inPerOut)} ${q.tokenIn.symbol}   price impact ${q.impactPct === null ? "?" : q.impactPct.toFixed(2) + "%"}\nroute: ${routeText(q)}` +
      (q.stats.rpcFailed ? `\n${q.stats.rpcFailed} of ${q.stats.attempted} pools did not answer, so a better route may exist.` : "");
    if (cmd === "quote") { out(quoteView(q), head); return 0; }
    if (!o.live) {
      const x = exit === "off" ? { state: "off", lossPct: null } : await z.exitCheck({ tokenOut: q.tokenOut, tokenIn: q.tokenIn, amountIn: q.amountIn });
      out({ sent: false, quote: quoteView(q), exit: x }, `${head}\n${exitText(x)}\nNothing was sent. Add --live to send it.`);
      return 0;
    }
    const r = await z.swap(q, { exit });
    out({ sent: true, status: r.status, hash: r.hash, url: r.url, received: r.amountOut === null ? null : amt(r.amountOut, q.tokenOut), exit: r.exit },
      { done: `Done. Received ${r.amountOut === null ? "(see link)" : amt(r.amountOut, q.tokenOut)} ${q.tokenOut.symbol}. ${r.url}`, reverted: `The transaction reverted. Only gas was spent. ${r.url}`,
        unknown: `Sent, but the result could not be read. Look at it before you try again: ${r.url}` }[r.status]);
    return r.status === "done" ? 0 : r.status === "unknown" ? 3 : 1;
  }
  // run
  const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19), say = (obj, text) => console.log(o.json ? JSON.stringify({ at: new Date().toISOString(), ...obj }) : `${stamp()}  ${text}`);
  const stateFile = file.replace(/\.json$/i, "") + ".state.json", release = o.live ? lock(stateFile + ".lock") : () => {};
  let halt = false; for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { if (halt) process.exit(130); halt = true; say({ event: "stopping" }, "Stopping after the current step."); });
  try {
    say({ event: "start", live: o.live, address: z.address, rules: config.rules.length }, o.live
      ? `LIVE on ${z.chain.name} with ${z.address}. ${config.rules.length} rules, at most ${config.maxTradesPerDay} trades in 24 hours. Press Ctrl+C to stop.`
      : `DRY RUN on ${z.chain.name}: prices are real, nothing is sent. Add --live to trade.`);
    return (await runRules(z, config, { live: o.live, once: o.once, clearPending: o["clear-pending"], stateFile, say, stop: () => halt })) === "unknown" ? 3 : 0;
  } finally { release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const argv = process.argv.slice(2);
  main(argv, process.env).then((c) => process.exit(c)).catch((e) => {
    const known = e instanceof ZaexaError, hide = (s) => { for (const u of [process.env.ZAEXA_RPC, argv[argv.indexOf("--rpc") + 1]]) if (u && /^https?:/.test(u)) s = s.split(u).join("the RPC"); return s; };
    const msg = hide(String((e && e.message) || e));
    if (argv.includes("--json")) console.log(JSON.stringify({ error: known ? e.code : "ERROR", message: msg })); else console.error((known ? "" : "Unexpected error: ") + msg);
    process.exit(known && e.code === "CONFIG" ? 2 : 1);
  });
}
