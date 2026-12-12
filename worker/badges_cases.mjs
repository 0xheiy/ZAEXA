/* کاوشگرهای نشان‌ها (worker/badges.js) — از worker/test.mjs صدا زده می‌شود (runBadgesCases(ok, worker)).
   بدونِ شبکه: fetch و KV جعلی. هر رفتار یک کاوشگر دارد؛ شکستنِ عمدی با ZX_BADGES_BREAK=<نام> (فقط برای دیدنِ قرمزشدن). */
import crypto from "node:crypto";
import fs from "node:fs";
import {
  TOPIC0_V5, TOPIC0_V6, SIG_V5, SIG_V6, BASE_STOCKS, RH_STOCKS, RH_STOCK_SYMBOLS, REF_MAGIC, parseRefFromInput, BADGE_IDS, BADGE_TITLES, BADGE_CHAINS, BADGES_RPC_MAX,
  decodeSwapped, classifySwap, applyCounted, emptyUser, runBadgesPass, badgesDoc, badgesRoute, badgePageHtml, baseRpcList,
} from "./badges.js";
import { keccak256, utf8Bytes, bytesToHex } from "./keccak.js";
import { BADGE_SVG, BADGE_SVG_OFF, OG_PNG_PARTS, BADGE_ART_VERSION } from "./badge-art.js";
import { scheduledBadgesPass, sitemapResponse } from "./index.js";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const BAN = /\b(points?|rewards?|eligible|airdrops?|seasons?|earn(?:s|ed|ing)?)\b/i;

const B = BADGE_CHAINS.base, R = BADGE_CHAINS.rh;
const USDC = B.stables[0], WETH = B.weth, ZERO = "0x" + "0".repeat(40);
const TSLA = BASE_STOCKS[12], OTHER = "0x" + "ab".repeat(20), OTHER2 = "0x" + "cd".repeat(20);
const V5 = B.execs[0], V6 = B.execs[1], RHX = R.execs[0];
const pad = (a) => "0x" + "0".repeat(24) + a.replace(/^0x/, "").toLowerCase();
const w = (n) => BigInt(n).toString(16).padStart(64, "0");
const u = (n) => "0x" + n.toString(16).padStart(40, "0");   // کیف جعلیِ شماره n
const hex = (n) => "0x" + n.toString(16);
let txn = 0;
/* تراکنش‌های جعلی برای eth_getTransactionByHash: هش → {from,to,input}. */
const TXS = new Map();
const MARK8021 = "80218021802180218021802180218021";
const DATA0 = "0x12345678" + "00".repeat(64);
const blobOf = (ref) => ref.replace(/^0x/, "").toLowerCase() + REF_MAGIC;
const builderSuffix = (codes) => { const c = Buffer.from(codes || "baseapp").toString("hex"); return c + (c.length / 2).toString(16).padStart(2, "0") + "00" + MARK8021; };
function mkLog(ex, user, tin, tout, ain, aout, block, idx, ts, opts) {
  txn++;
  const o = opts || {};
  TXS.set("0x" + txn.toString(16).padStart(64, "0"), {
    from: o.from || user, to: o.to || ex.addr,
    input: o.input || (o.ref ? DATA0 + blobOf(o.ref) + (ex === RHX || o.noBuilder ? "" : builderSuffix()) : DATA0 + (ex === RHX ? "" : builderSuffix())),
  });
  const data = "0x" + w(ain) + w(aout) + w(0) + (ex.ver === 6 ? "0".repeat(24) + tin.replace(/^0x/, "").slice(0) .padStart(40, "0") : "");
  return { address: ex.addr, topics: [ex.topic, pad(user), pad(tin), pad(tout)], data, blockNumber: hex(block), logIndex: hex(idx),
    transactionHash: "0x" + txn.toString(16).padStart(64, "0"), ...(ts ? { blockTimestamp: hex(ts) } : {}) };
}
const T = (d) => Math.floor(Date.parse(d + "T12:00:00Z") / 1000);
const NOW = Date.parse("2026-11-24T12:00:00Z");

function makeKv() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); },
    list: async () => { throw new Error("list must never be used by badges"); } };
}

/* دنیای جعلی: بلاک‌ها، لاگ‌ها، رفتارِ RPC. */
function world(over) {
  const W = {
    head: 1000100, rhHead: 600, rhDeploy: 337, startV5: 1000000, startV6: 1000040,
    logs: [], failLogs: false, maxSpan: Infinity, gtDays: { "2026-11-09": 3000, "2026-11-10": 3000, "2026-11-23": 2000 },
    gtOk: true, calls: [], gtCalls: [], blockTs: {}, rhLogs: [], failTx: false, ...(over || {}),
  };
  W.fetch = async (url, init) => {
    const s = String(url);
    if (s.startsWith("https://api.geckoterminal.com/api/v2/")) {
      W.gtCalls.push(s);
      if (!W.gtOk) return new Response("x", { status: 500 });
      if (/\/tokens\/.*\/pools/.test(s)) {
        const row = (a, b, q, res) => ({ attributes: { address: a, reserve_in_usd: String(res) },
          relationships: { base_token: { data: { id: "base_" + b } }, quote_token: { data: { id: "base_" + q } } } });
        return Response.json({ data: [row("0x" + "11".repeat(20), WETH, "0x" + "ee".repeat(20), 9e9), row("0x" + "22".repeat(20), WETH, USDC, 5e6), row("0x" + "33".repeat(20), WETH, USDC, 1e6)] });
      }
      if (/\/ohlcv\/hour/.test(s)) {
        return Response.json({ data: { attributes: { ohlcv_list: Object.entries(W.gtHours || {}).map(([h, c]) => [Number(h), c, c, c, c, 1]) } } });
      }
      if (/\/ohlcv\/day/.test(s)) {
        W.ohlcvPool = s;
        return Response.json({ data: { attributes: { ohlcv_list: Object.entries(W.gtDays).map(([d, c]) => [Date.parse(d + "T00:00:00Z") / 1000, c, c, c, c, 1]) } } });
      }
      return new Response("{}", { status: 404 });
    }
    const body = JSON.parse(init.body);
    const isRh = s.includes("robinhood");
    if (Array.isArray(body)) {
      W.calls.push({ url: s, m: "batch", n: body.length, rh: isRh });
      if (W.failBatch) return new Response("x", { status: W.failBatch === true ? 503 : W.failBatch });
      const outs = [];
      for (const it of body) outs.push(await (await W.fetch(url, { body: JSON.stringify(it), sub: true })).json());
      return Response.json(outs.map((o, i) => ({ ...o, id: body[i].id })));
    }
    if (!init.sub) W.calls.push({ url: s, m: body.method, rh: isRh });
    const ok = (r) => Response.json({ jsonrpc: "2.0", id: 1, result: r });
    const err = (code, message) => Response.json({ jsonrpc: "2.0", id: 1, error: { code, message } });
    const p = body.params;
    if (body.method === "eth_blockNumber") {
      if (isRh && W.rhPublic429 && s === R.rpcs[0]) return new Response("x", { status: 429 });
      return ok(hex(isRh ? W.rhHead : W.head));
    }
    if (body.method === "alchemy_getAssetTransfers") {
      if (W.failLogs && !isRh) return new Response("x", { status: 503 });
      if (W.failAlchemyFrom && (W.alchemyN = (W.alchemyN || 0) + 1) >= W.failAlchemyFrom) return new Response("x", { status: 503 });
      if (W.failAlchemy) return W.failAlchemy === "throw" ? (() => { throw new Error("net"); })() : new Response("x", { status: W.failAlchemy });
      const q = p[0];
      const f = parseInt(q.fromBlock, 16), t = parseInt(q.toBlock, 16);
      if (isRh && W.failRhAlchemy) return new Response("x", { status: W.failRhAlchemy });
      const all = (isRh ? W.rhLogs : W.logs).filter((l) => l.address === q.toAddress && parseInt(l.blockNumber, 16) >= f && parseInt(l.blockNumber, 16) <= t)
        .sort((a, b) => parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16));
      const off = q.pageKey ? Number(String(q.pageKey).slice(2)) : 0;
      const size = W.pageSize || 1000;
      W.alchemyQueries = (W.alchemyQueries || []).concat([q]);
      const part = all.slice(off, off + size);
      return ok({ transfers: part.map((l) => ({ blockNum: l.blockNumber, hash: l.transactionHash, category: "erc20", from: "0x" + "00".repeat(20), to: q.toAddress,
        metadata: l.blockTimestamp ? { blockTimestamp: new Date(parseInt(l.blockTimestamp, 16) * 1000).toISOString() } : {} })),
        ...(off + size < all.length ? { pageKey: "pk" + (off + size) } : {}) });
    }
    if (body.method === "eth_getTransactionReceipt" && (isRh ? W.rhLogs : W.logs).some((l) => l.transactionHash === p[0])) {
      if (W.failReceiptTx && W.failReceiptTx.has(p[0])) return W.failReceiptMode === "error" ? err(-32000, "boom") : ok(null);
      const mine = (isRh ? W.rhLogs : W.logs).filter((l) => l.transactionHash === p[0]).map(({ blockTimestamp, ...rest }) => rest);
      return ok({ transactionHash: p[0], blockNumber: mine[0].blockNumber, status: "0x1", logs: mine });
    }
    if (body.method === "eth_getTransactionReceipt") {
      if (W.failReceipt) return new Response("x", { status: 503 });
      if (p[0] === RHX.creationTx) {
        if (W.failRhReceipt) return new Response("x", { status: 503 });
        return ok({ blockNumber: hex(W.rhDeploy), contractAddress: RHX.addr, status: "0x1" });
      }
      const ex = [V5, V6].find((e) => e.creationTx === p[0]);
      return ok({ blockNumber: hex(ex === V5 ? W.startV5 : W.startV6), contractAddress: ex.addr, status: "0x1" });
    }
    if (body.method === "eth_getTransactionByHash") {
      if (W.failTx === true || (W.failTx instanceof Set && W.failTx.has(p[0]))) return new Response("x", { status: 503 });
      return ok(TXS.get(p[0]) || null);
    }
    if (body.method === "eth_getCode") return ok(parseInt(p[1], 16) >= W.rhDeploy ? "0x6080" : "0x");
    if (body.method === "eth_getBlockByNumber") {
      const bn = parseInt(p[0], 16);
      return W.blockTs[bn] ? ok({ timestamp: hex(W.blockTs[bn]) }) : new Response("x", { status: 500 });
    }
    if (body.method === "eth_getLogs") {
      if (W.failLogs) return new Response("x", { status: 503 });
      const f = parseInt(p[0].fromBlock, 16), t = parseInt(p[0].toBlock, 16);
      if (t - f + 1 > W.maxSpan) return err(-32005, "query exceeds max block range");
      const src = isRh ? W.rhLogs : W.logs;
      return ok(src.filter((l) => l.address === p[0].address && parseInt(l.blockNumber, 16) >= f && parseInt(l.blockNumber, 16) <= t));
    }
    return err(-32601, "no method");
  };
  return W;
}

async function withWorld(W, fn) {
  const saved = globalThis.fetch;
  globalThis.fetch = W.fetch;
  try { return await fn(); } finally { globalThis.fetch = saved; }
}

const BASE_URL = "https://base.test/rpc/SECRETKEY";
const ENV = (kv, extra) => ({ ZX_KV: kv, BASE_RPC: BASE_URL, ...(extra || {}) });
const DEPS = (extra) => ({ now: () => NOW, baseRpcs: [BASE_URL],
  gt: (rest) => globalThis.fetch("https://api.geckoterminal.com/api/v2/" + rest), ...(extra || {}) });
const userOf = (kv, n) => { const r = kv.m.get("badge:u:" + u(n)); return r ? JSON.parse(r) : null; };
const curOf = (kv, ex) => kv.m.get("badges:cur:" + (ex === RHX ? "rh" : "base") + ":" + ex.addr);

export async function runBadgesCases(ok, worker) {
  const brk = process.env.ZX_BADGES_BREAK || "";
  // ---------- topic0: از امضا دوباره حساب می‌شود، و امضا با خودِ SwapExecutor.sol می‌خواند ----------
  {
    const h = (sig) => "0x" + bytesToHex(keccak256(utf8Bytes(sig)));
    ok(TOPIC0_V6 === h("Swapped(address,address,address,uint256,uint256,uint256,address)") && TOPIC0_V5 === h("Swapped(address,address,address,uint256,uint256,uint256)"),
      "[badges topic0] both topic0 values are recomputed from the event signatures");
    ok(/^0x[0-9a-f]{64}$/.test(TOPIC0_V6) && TOPIC0_V6 !== TOPIC0_V5, "[badges topic0] v5 and v6 differ and are 32-byte hex");
    const sol = read("../contracts/src/SwapExecutor.sol");
    const m = /event Swapped\(([^)]*)\);/.exec(sol);
    const sig = "Swapped(" + m[1].split(",").map((x) => x.trim().split(/\s+/)[0]).join(",") + ")";
    ok(sig === SIG_V6, "[badges topic0] the v6 signature in contracts/src/SwapExecutor.sol is " + sig + ", worker uses " + SIG_V6);
    ok(h("") === "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470", "[badges topic0] keccak vector (empty string) holds");
  }
  // ---------- رمزگشایی هر دو نسخه ----------
  {
    const l6 = mkLog(V6, u(1), USDC, TSLA, 12_345_678, 5, 7, 3, 100);
    const e6 = decodeSwapped(l6, 6);
    ok(e6 && e6.user === u(1) && e6.tokenIn === USDC && e6.tokenOut === TSLA && e6.amountIn === 12345678n && e6.amountOut === 5n && e6.fee === 0n && e6.feeToken === USDC,
      "[badges decode] v6 event: user/tokenIn/tokenOut indexed, amounts and feeToken from data: " + JSON.stringify(e6, (k, v) => typeof v === "bigint" ? v.toString() : v));
    const l5 = mkLog(V5, u(2), ZERO, OTHER, 10n ** 16n, 99, 7, 4, 100);
    const e5 = decodeSwapped(l5, 5);
    ok(e5 && e5.tokenIn === ZERO && e5.amountIn === 10n ** 16n && e5.feeToken === null, "[badges decode] v5 event (3 data words, no feeToken)");
    ok(decodeSwapped({ ...l6, data: l6.data.slice(0, 100) }, 6) === null && decodeSwapped({ ...l6, topics: l6.topics.slice(0, 3) }, 6) === null,
      "[badges decode] a short data or missing topics decodes to null (never to a guess)");
  }
  // ---------- قاعده‌ی دلار ----------
  {
    const ev = (tin, tout, ain, aout) => ({ tokenIn: tin, tokenOut: tout, amountIn: BigInt(ain), amountOut: BigInt(aout) });
    const c1 = classifySwap(ev(USDC, OTHER, 5_000_000, 1), "base");
    ok(c1.kind === "usd" && c1.usd === 5, "[badges usd] stable side: amount / 1e6 (6 decimals) = $5, got " + JSON.stringify(c1));
    const c2 = classifySwap(ev(OTHER, B.stables[1], 1, 7_250_000), "base");
    ok(c2.kind === "usd" && c2.usd === 7.25, "[badges usd] stable on the output side (USDT): " + JSON.stringify(c2));
    const c3 = classifySwap(ev(ZERO, OTHER, 2n * 10n ** 15n, 1), "base");
    ok(c3.kind === "eth" && Math.abs(c3.eth - 0.002) < 1e-12, "[badges usd] native ETH (address(0)) in: ETH amount, price comes from the daily table: " + JSON.stringify(c3));
    const c4 = classifySwap(ev(OTHER, WETH, 1, 3n * 10n ** 18n), "base");
    ok(c4.kind === "eth" && c4.eth === 3, "[badges usd] WETH out counts as ETH side");
    const c5 = classifySwap(ev(OTHER, OTHER2, 10n ** 30n, 10n ** 30n), "base");
    ok(c5.kind === "skip", "[badges usd] neither side ETH/stable: not counted (skip), however large the amounts");
    const c6 = classifySwap(ev("0x5fc5360d0400a0fd4f2af552add042d716f1d168", OTHER, 9_000_000, 1), "rh");
    ok(c6.kind === "usd" && c6.usd === 9, "[badges usd] Robinhood USDG is a 6-decimal stable");
    const c7 = classifySwap(ev(R.weth, OTHER, 10n ** 18n, 1), "rh");
    ok(c7.kind === "eth", "[badges usd] Robinhood WETH is the ETH side there");
    ok(classifySwap(ev(USDC, OTHER, 1, 1), "rh").kind === "skip", "[badges usd] a Base stable address means nothing on Robinhood (per-chain lists)");
  }
  // ---------- اشتقاقِ نشان‌ها، dedupe، ten، stock ----------
  {
    const r = emptyUser();
    ok(applyCounted(r, "base", "0xaa", 1, 1000, OTHER) && r.n === 1 && r.first && r.base && !r.rh && !r.stock && !r.ten, "[badges derive] one Base swap -> first + base only");
    ok(!applyCounted(r, "base", "0xaa", 1, 1000, OTHER) && r.n === 1, "[badges derive] the same chain:tx:logIndex is never counted twice (dedupe)");
    applyCounted(r, "rh", "0xbb", 0, 2000, OTHER);
    ok(r.rh && r.rh.c === "rh" && r.first.ts === 1000, "[badges derive] a Robinhood swap gives rh; first stays the earliest");
    applyCounted(r, "base", "0xcc", 0, 3000, TSLA.toUpperCase().replace("0X", "0x"));
    ok(r.stock && r.stock.tx === "0xcc", "[badges derive] stock = Base swap whose tokenOut is in the B20 list (case-insensitive)");
    const r2 = emptyUser();
    applyCounted(r2, "rh", "0xdd", 0, 10, TSLA);
    ok(!r2.stock, "[badges derive] a stock address on Robinhood is not a stock badge (Base list only)");
    for (let i = 0; i < 8; i++) applyCounted(r, "base", "0xe" + i, 0, 4000 + i, OTHER);
    ok(r.n === 11 && r.ten, "[badges derive] ten appears at the tenth counted swap");
    ok(r.ten && r.ten.ts === [1000, 2000, 3000, 4000, 4001, 4002, 4003, 4004, 4005, 4006][9], "[badges derive] ten carries the timestamp of the 10th swap in time, not in processing order: " + JSON.stringify(r.ten));
    const r3 = emptyUser();
    for (let i = 0; i < 9; i++) applyCounted(r3, "base", "0xf" + i, 0, 100 + i, OTHER);
    ok(!r3.ten && badgesDoc(u(9), r3, { base: { complete: true }, rh: { complete: true } }).progress.ten === 9, "[badges derive] nine swaps: no ten, progress 9");
    const r4 = emptyUser();
    applyCounted(r4, "base", "0x01", 5, 50, OTHER, { x: "ex", b: 10, i: 5 });
    ok(!applyCounted(r4, "base", "0x02", 4, 50, OTHER, { x: "ex", b: 10, i: 4 }) && !applyCounted(r4, "base", "0x03", 9, 50, OTHER, { x: "ex", b: 9, i: 9 }) && r4.n === 1,
      "[badges derive] the per-executor watermark skips a replayed earlier position even when seen[] has rolled over");
    ok(JSON.stringify(Object.keys(emptyUser()).sort()) === JSON.stringify(["base", "first", "n", "ref1", "ref10", "refBy", "refs", "rh", "seen", "stock", "ten", "ts10", "v", "w"]), "[badges derive] user record shape {v,n,first,base,rh,stock,ten,seen}+ts10,w+refs,ref1,ref10,refBy");
  }
  // ---------- گذر: شمارش، cursor، شکست ----------
  {
    const W = world({ blockTs: {} });
    const tsA = T("2026-11-09");
    W.logs = [
      mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, tsA),                // $20 شمرده
      mkLog(V5, u(2), ZERO, OTHER, 10n ** 16n, 1, 1000020, 0, tsA),                 // 0.01 ETH × 3000 = $30 شمرده
      mkLog(V5, u(2), ZERO, OTHER, 10n ** 15n, 1, 1000021, 0, tsA),                 // 0.001 ETH = $3 نه
      mkLog(V5, u(3), OTHER, OTHER2, 10n ** 30n, 10n ** 30n, 1000022, 0, tsA),         // هیچ‌کدام: نه
      mkLog(V6, u(1), USDC, TSLA, 10_000_000, 5, 1000060, 0, T("2026-11-10")),      // سهام
      mkLog(V6, u(4), USDC, OTHER, 4_990_000, 5, 1000061, 0, T("2026-11-10")),      // $4.99 نه
    ];
    for (let i = 0; i < 10; i++) W.logs.push(mkLog(i < 5 ? V5 : V6, u(5), USDC, OTHER, 6_000_000, 1, i < 5 ? 1000030 + i : 1000070 + i, 0, i < 5 ? tsA : T("2026-11-10")));
    const kv = makeKv();
    const res = await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(res && res.rpc <= BADGES_RPC_MAX, "[badges budget] one pass uses at most " + BADGES_RPC_MAX + " RPC calls, used " + (res && res.rpc));
    ok(curOf(kv, V5) === String(1000090) && curOf(kv, V6) === String(1000090), "[badges cursor] after a clean pass both Base cursors sit at head-10: " + curOf(kv, V5) + "/" + curOf(kv, V6));
    ok(kv.m.get("badges:start:base:" + V5.addr) === "1000000" && kv.m.get("badges:start:base:" + V6.addr) === "1000040", "[badges start] Base start blocks come from the creation receipts and are cached in KV");
    const a1 = userOf(kv, 1), a2 = userOf(kv, 2), a3 = userOf(kv, 3), a4 = userOf(kv, 4), a5 = userOf(kv, 5);
    ok(a1 && a1.n === 2 && a1.first && a1.base && a1.stock && !a1.ten && !a1.rh, "[badges pass] a USDC swap and a USDC->TSLAc swap: first, base, stock; no ten");
    ok(a2 && a2.n === 1, "[badges pass] ETH swap: 0.01 ETH x the day's close = $30 counted, 0.001 ETH = $3 not counted");
    ok(a3 === null && a4 === null, "[badges pass] a swap with neither side ETH/stable, and a $4.99 swap, write no record at all");
    ok(a5 && a5.n === 10 && a5.ten && a5.ten.ts === T("2026-11-10") && a5.ten.c === "base", "[badges pass] ten across v5 then v6: the 10th swap's own timestamp");
    ok(W.calls.some((c) => c.m === "alchemy_getAssetTransfers" && c.url === BASE_URL) && !W.calls.some((c) => c.m === "eth_getLogs" && !c.rh), "[badges pass] Base discovery goes through env.BASE_RPC with alchemy_getAssetTransfers, never eth_getLogs");
    ok(!W.calls.some((c) => c.m === "eth_getLogs" && c.rh && c.url.includes("base")), "[badges pass] chains never mix endpoints");
    ok(W.gtCalls.length === 2 && /ohlcv\/day/.test(W.gtCalls[1]) && W.ohlcvPool.includes("0x" + "22".repeat(20)), "[badges eth] the ETH-USD table comes from one pool lookup + one daily OHLCV call (the deepest WETH/USDC pool): " + W.gtCalls.length);
    ok(kv.m.get("badges:ethusd:2026-11-09") === "3000", "[badges eth] a finished day's close is cached under badges:ethusd:<date>");
    const st = JSON.parse(kv.m.get("badges:status"));
    ok(st.base && st.base.cursor === 1000090 && st.base.head === 1000100 && st.base.complete === true, "[badges status] Base status is complete when the cursor is within an hour of head: " + JSON.stringify(st.base));
    ok(st.rh && Number.isFinite(st.rh.cursor) && st.rh.stale !== true, "[badges status] Robinhood resolves its start from the creation receipt in the first pass and reports a real cursor: " + JSON.stringify(st.rh));
    // بازپخشِ همان گذر با cursor پاک‌شده: هیچ سواپی دوبار شمرده نمی‌شود
    const before = JSON.stringify([...kv.m.entries()].filter(([k]) => k.startsWith("badge:u:")));
    kv.m.delete("badges:cur:base:" + V5.addr); kv.m.delete("badges:cur:base:" + V6.addr);
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const after = JSON.stringify([...kv.m.entries()].filter(([k]) => k.startsWith("badge:u:")));
    {
      // [badges weekly] ۶ دسامبر — شمارِ هفتگیِ کیف‌های یکتا: همه‌ی سواپ‌های رمزگشایی‌شده (هر مبلغی، حتی بی‌طرفِ اتر/استیبل)،
      // بازپخش دوبار نمی‌شمارد، هیچ آدرسِ خامی در KV نیست، و خروجی فقط پشتِ RUN_KEY است.
      const wkRaw = kv.m.get("stats:wk:2026-W48");
      const wk = wkRaw ? JSON.parse(wkRaw) : null;
      const expect = new Set(W.logs.map((l) => l.topics[1].toLowerCase())).size;
      ok(wk && wk.base.length === expect && wk.rh.length === 0 && wk.sw.length === W.logs.length,
        "[badges weekly] week 2026-W48 counts every decoded swap's wallet once (" + expect + " wallets, " + W.logs.length + " swaps) after a pass and its replay: " + wkRaw);
      ok(!/0x[0-9a-f]{40}/i.test(wkRaw || ""), "[badges weekly] the weekly record holds short hashes only, never a raw address");
      const route = (hdr) => badgesRoute(new Request("https://zaexa.com/badges/weekly.json", { headers: hdr || {} }), new URL("https://zaexa.com/badges/weekly.json"), ENV(kv, { RUN_KEY: "rk-test" }));
      const r404 = await route(), rBad = await route({ "x-run-key": "nope" }), rOk = await route({ "x-run-key": "rk-test" });
      ok(r404.status === 404 && rBad.status === 404, "[badges weekly] /badges/weekly.json without or with a wrong x-run-key is 404: " + r404.status + "/" + rBad.status);
      const body = await rOk.text();
      const j = JSON.parse(body);
      const w48 = j.weeks.find((x) => x.week === "2026-W48");
      ok(rOk.status === 200 && rOk.headers.get("x-robots-tag") === "noindex" && rOk.headers.get("cache-control") === "no-store" && j.weeks.length === 8,
        "[badges weekly] with the run key: 200, noindex, no-store, 8 weeks: " + rOk.status + " " + j.weeks.length);
      ok(!/0x[0-9a-f]{40}|"sw"|"base":\[/.test(body), "[badges weekly] the response carries counts only, no addresses or hashes: " + body.slice(0, 200));
      const isNowWeek = j.weeks[0].week; // ۸ هفته از امروزِ واقعی؛ W48 فقط وقتی در بازه است چک می‌شود
      if (w48) ok(w48.wallets.base === expect && w48.wallets.total === expect && w48.swaps === W.logs.length, "[badges weekly] counts for W48: " + JSON.stringify(w48));
      const kvBad = { get: async () => { throw new Error("kv down"); }, put: async () => {} };
      const rU = await badgesRoute(new Request("https://zaexa.com/badges/weekly.json", { headers: { "x-run-key": "rk-test" } }), new URL("https://zaexa.com/badges/weekly.json"), ENV(kvBad, { RUN_KEY: "rk-test" }));
      const jU = JSON.parse(await rU.text());
      ok(jU.weeks.every((x) => x.unknown === true && x.wallets === undefined), "[badges weekly] a KV read failure reads 'unknown', never 0: " + JSON.stringify(jU.weeks[0]) + " " + isNowWeek);
      console.log("[badges weekly] weekly unique swapping wallets per ISO week (Base + Robinhood), replay-safe, hashes only, counts behind RUN_KEY, unknown never 0");
    }
    ok(before === after, "[badges dedupe] re-reading the whole history (cursor lost) changes no user record");
    // کارتِ دوم: دومین گذر فقط همان یک ohlcv را از KV می‌گیرد
    const gt0 = W.gtCalls.length;
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(W.gtCalls.length === gt0, "[badges eth] cached days need no GeckoTerminal call");
  }
  {
    // شکستِ RPC: cursor جلو نمی‌رود، رکوردی نوشته نمی‌شود
    const W = world({ failLogs: true });
    W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09"))];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(curOf(kv, V5) === undefined && curOf(kv, V5) !== "1000090" && !userOf(kv, 1), "[badges unknown] a failed getLogs advances no cursor and writes no record (a failed read is never 'no swaps'): " + curOf(kv, V5));
    const st = JSON.parse(kv.m.get("badges:status"));
    ok(st.base.complete === false, "[badges unknown] and the chain is reported incomplete (pending), not complete");
    W.failLogs = false;
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(userOf(kv, 1) && userOf(kv, 1).n === 1, "[badges unknown] the next healthy pass reads the same range and counts the swap");
  }
  {
    // ۲۴ نوامبر — قاعده عوض شد (قبلاً این آزمون «تا بسته‌ی روز صبر کن» را پین می‌کرد): سواپِ اتریِ امروز با بسته‌ی ساعتِ تمام‌شده‌اش شمرده می‌شود؛
    // سواپِ داخلِ ساعتِ جاری (هنوز بسته نشده) نامعلوم است و cursor پیش از آن بلاک می‌ایستد
    const W = world();
    W.gtDays["2026-11-24"] = 2500;
    const today = Math.floor(NOW / 1000) - 60;   // داخلِ ساعتِ جاری
    const doneHour = Math.floor((Math.floor(NOW / 1000) - 7200) / 3600) * 3600;
    W.gtHours = { [doneHour]: 2600 };
    W.logs = [
      mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09")),
      mkLog(V5, u(2), ZERO, OTHER, 10n ** 17n, 1, 1000020, 0, today),                // ساعتِ جاری: هنوز بسته‌ای نیست
      mkLog(V5, u(3), USDC, OTHER, 30_000_000, 1, 1000030, 0, T("2026-11-09")),
    ];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(curOf(kv, V5) === "1000019", "[badges unknown] an ETH swap inside the still-open hour has no close yet: the cursor stops one block before it, got " + curOf(kv, V5));
    ok(userOf(kv, 1) && !userOf(kv, 2) && !userOf(kv, 3), "[badges unknown] earlier swaps are recorded, the unpriced one and everything after it wait");
    ok(curOf(kv, V6) === undefined, "[badges unknown] v6 is not read until v5 is fully read (time order)");
    const later = { ...DEPS(), now: () => NOW + 86400_000 };
    {
      // همان روز، ساعتِ تمام‌شده: با بسته‌ی ساعتی ($2600 × 0.1 = $260) بی‌انتظار شمرده می‌شود
      const W3 = world(); W3.gtHours = { [doneHour]: 2600 };
      W3.logs = [mkLog(V5, u(4), ZERO, OTHER, 10n ** 17n, 1, 1000020, 0, doneHour + 120)];
      const kv3 = makeKv();
      await withWorld(W3, () => runBadgesPass(ENV(kv3), DEPS()));
      ok(userOf(kv3, 4) && userOf(kv3, 4).n === 1 && W3.gtCalls.some((c) => /ohlcv\/hour/.test(c)), "[badges hour] today's ETH swap in a finished hour counts from that hour's close, without waiting for the day");
      const W4 = world(); W4.gtHours = {};
      W4.logs = [mkLog(V5, u(4), ZERO, OTHER, 10n ** 17n, 1, 1000020, 0, doneHour + 120)];
      const kv4 = makeKv();
      await withWorld(W4, () => runBadgesPass(ENV(kv4), DEPS()));
      ok(!userOf(kv4, 4) && curOf(kv4, V5) === "1000019", "[badges hour] a missing hourly close is unknown, never zero: the cursor waits");
    }
    await withWorld(W, () => runBadgesPass(ENV(kv), later));
    ok(userOf(kv, 2) && userOf(kv, 2).n === 1 && userOf(kv, 3) && curOf(kv, V5) === "1000090", "[badges unknown] once the day is over and its close is known, the ETH swap counts ($250) and the cursor moves on");
    // GT خراب برای روزِ تمام‌شده هم نامعلوم است
    const W2 = world({ gtOk: false });
    W2.logs = [mkLog(V5, u(2), ZERO, OTHER, 10n ** 17n, 1, 1000020, 0, T("2026-11-09"))];
    const kv2 = makeKv();
    await withWorld(W2, () => runBadgesPass(ENV(kv2), DEPS()));
    ok(curOf(kv2, V5) === "1000019" && !userOf(kv2, 2), "[badges unknown] a price source that fails is unknown, never zero: no record, cursor before the swap");
  }
  {
    // بلاک‌زمان از eth_getBlockByNumber وقتی لاگ زمان ندارد؛ شکستش هم «نامعلوم» است
    const W = world();
    W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, null)];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(!userOf(kv, 1) && curOf(kv, V5) === "1000009", "[badges unknown] no blockTimestamp and the block lookup fails: stop before that block");
    W.blockTs[1000010] = T("2026-11-09");
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(userOf(kv, 1) && userOf(kv, 1).first.ts === T("2026-11-09"), "[badges ts] the timestamp comes from eth_getBlockByNumber when the log has none");
  }
  {
    // شکلِ پرسشِ آلکمی + رسیدهای دسته‌ای: یک POSTِ دسته‌ایِ N رسید، نه N تماس
    const W = world();
    W.logs = [1, 2, 3].map((n) => mkLog(V5, u(n), USDC, OTHER, 20_000_000, 1, 1000010 + n, 0, T("2026-11-09")));
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const q = (W.alchemyQueries || [])[0];
    ok(q && q.toAddress === V5.addr && q.fromBlock === hex(1000000) && q.toBlock === hex(1000090) && q.maxCount === "0x3e8" && q.order === "asc" && q.withMetadata === true && q.excludeZeroValue === true
      && JSON.stringify(q.category) === JSON.stringify(["external", "erc20"]) && !("pageKey" in q), "[badges base] the transfers query is exactly toAddress/category/withMetadata/excludeZeroValue/maxCount 0x3e8/asc from start to head-10: " + JSON.stringify(q));
    const bt = W.calls.filter((c) => c.m === "batch");
    ok(bt.length === 1 && bt[0].n === 3 && !W.calls.some((c) => c.m === "eth_getTransactionReceipt" && c.url === BASE_URL && c.n) , "[badges base] three swaps = ONE batch POST carrying 3 receipt requests: " + JSON.stringify(bt.map((c) => c.n)));
    ok([1, 2, 3].every((n) => userOf(kv, n) && userOf(kv, n).n === 1 && userOf(kv, n).base && userOf(kv, n).first) && curOf(kv, V5) === "1000090", "[badges base] one page without pageKey: all 3 users credited like the getLogs path, cursor = safeHead");
    ok(JSON.parse(kv.m.get("badges:status")).base.complete === true, "[badges base] head-cursor within one hour of blocks: complete");
    ok(W.calls.filter((c) => !c.rh).length <= BADGES_RPC_MAX - 8, "[badges base] Base fetches stay within its share: " + W.calls.filter((c) => !c.rh).length);
  }
  {
    // دو صفحه با pageKey: cursor روی lastBlock-1، بعد safeHead؛ سواپِ بلاکِ مرزی یک بار
    const mk = () => { const W = world({ pageSize: 2 });
      W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09")), mkLog(V5, u(2), USDC, OTHER, 20_000_000, 1, 1000020, 0, T("2026-11-09")),
        mkLog(V5, u(3), USDC, OTHER, 20_000_000, 1, 1000020, 1, T("2026-11-09")), mkLog(V5, u(4), USDC, OTHER, 20_000_000, 1, 1000030, 0, T("2026-11-09"))]; return W; };
    const W = mk(); W.failAlchemyFrom = 2;
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(curOf(kv, V5) === "1000019", "[badges base pages] after page 1 (last block 1000020) the cursor is lastBlock-1 = 1000019, got " + curOf(kv, V5));
    ok(userOf(kv, 1) && userOf(kv, 2) && !userOf(kv, 3) && !userOf(kv, 4), "[badges base pages] page 1 credited only its own swaps");
    W.failAlchemyFrom = 0;
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(curOf(kv, V5) === "1000090" && [1, 2, 3, 4].every((n) => userOf(kv, n) && userOf(kv, n).n === 1), "[badges base pages] page 2 read next: cursor = safeHead and the boundary-block swap (replayed) is counted exactly once, all n=1");
    const W2 = mk(), kv2 = makeKv();
    await withWorld(W2, () => runBadgesPass(ENV(kv2), DEPS()));
    ok(curOf(kv2, V5) === "1000090" && [1, 2, 3, 4].every((n) => userOf(kv2, n) && userOf(kv2, n).n === 1) && (W2.alchemyQueries || []).length >= 2 && W2.alchemyQueries[1].pageKey === "pk2" && W2.alchemyQueries[1].fromBlock === W2.alchemyQueries[0].fromBlock,
      "[badges base pages] both pages in one pass while the budget lasts; page 2 carries the pageKey with the same fromBlock");
  }
  {
    // شکستِ رسید/429/پرتاب: cursor ثابت، هیچ اعتباری، why ثبت، هرگز «no»
    const run = async (mut) => {
      const W = world(); W.logs = [1, 2, 3].map((n) => mkLog(V5, u(n), USDC, OTHER, 20_000_000, 1, 1000010 + n, 0, T("2026-11-09")));
      mut(W); const kv = makeKv();
      await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
      return { W, kv, st: JSON.parse(kv.m.get("badges:status")).base };
    };
    const bad = (r, why, label) => {
      ok(curOf(r.kv, V5) === undefined && !userOf(r.kv, 1) && !userOf(r.kv, 2) && !userOf(r.kv, 3) && r.st.complete === false && r.st.why === why, "[badges base fail] " + label + ": cursor unchanged, nothing credited, why=" + why + ", got " + JSON.stringify(r.st));
      ok(badgesDoc(u(1), null, { base: r.st, rh: { complete: true } }).badges.filter((b) => b.id !== "rh").every((b) => b.state !== "none"), "[badges base fail] " + label + ": no badge is ever 'none' while the chain is incomplete");
    };
    bad(await run((W) => { W.failReceiptTx = new Set([W.logs[1].transactionHash]); }), "unknown", "one receipt missing in the batch");
    bad(await run((W) => { W.failReceiptTx = new Set([W.logs[1].transactionHash]); W.failReceiptMode = "error"; }), "unknown", "one receipt answered with an error");
    bad(await run((W) => { W.failBatch = 429; }), "rpc:429", "the batch POST answers 429");
    bad(await run((W) => { W.failAlchemy = 429; }), "rpc:429", "alchemy answers 429");
    bad(await run((W) => { W.failAlchemy = "throw"; }), "rpc:0", "a thrown fetch");
  }
  {
    // بدونِ BASE_RPC: Base رد می‌شود (نامعلوم)، Robinhood با سهمِ خودش ادامه می‌دهد
    const W = world({ rhHead: 700 });
    W.rhLogs = [mkLog(RHX, u(7), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09"))];
    const kv = makeKv();
    for (let i = 0; i < 4; i++) await withWorld(W, () => runBadgesPass({ ZX_KV: kv }, DEPS()));
    const st = JSON.parse(kv.m.get("badges:status"));
    ok(W.calls.filter((c) => !c.rh).length === 0, "[badges base norpc] no Base call at all without env.BASE_RPC (the public list is never used): " + W.calls.filter((c) => !c.rh).length);
    ok(st.base.why === "no-base-rpc" && st.base.complete === false && st.base.stale === true && !userOf(kv, 1), "[badges base norpc] status base.why = no-base-rpc, incomplete, nothing credited: " + JSON.stringify(st.base));
    ok(userOf(kv, 7) && userOf(kv, 7).rh && st.rh.complete === true, "[badges base norpc] Robinhood still runs and completes");
    ok(W.calls.filter((c) => c.rh).length <= 4 * 8, "[badges base norpc] Robinhood stays inside its own share");
  }
  {
    // بودجه: Base بیشتر از (کل - سهمِ RH) نمی‌گیرد، حتی وقتی RH بیکار است و Base کارِ زیاد دارد
    const W = world({ pageSize: 1, rhHead: 600 });
    W.logs = []; for (let i = 0; i < 40; i++) W.logs.push(mkLog(V5, u(100 + i), USDC, OTHER, 20_000_000, 1, 1000010 + i, 0, T("2026-11-09")));
    W.rhLogs = [mkLog(RHX, u(7), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv = makeKv();
    kv.m.set("badges:start:rh:" + RHX.addr, "337");
    const res = await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const baseN = W.calls.filter((c) => !c.rh).length, rhN = W.calls.filter((c) => c.rh).length;
    ok(baseN === BADGES_RPC_MAX - 8 && rhN >= 1 && res.rpc <= BADGES_RPC_MAX, "[badges base budget] a long Base backlog uses exactly " + (BADGES_RPC_MAX - 8) + " calls and leaves Robinhood its share (base " + baseN + ", rh " + rhN + ", total " + res.rpc + ")");
    const st = JSON.parse(kv.m.get("badges:status"));
    ok(st.base.complete === false && st.base.why === "budget" && Number(curOf(kv, V5)) < 1000090, "[badges base budget] backlog: not complete, why=budget, cursor short of safeHead: " + JSON.stringify(st.base));
    ok(userOf(kv, 7) && userOf(kv, 7).rh, "[badges base budget] Robinhood still counted its swap in the same pass");
  }
  {
    // /badges/status.json: شکلِ بسته، بدونِ URL و آدرس، GET-only
    const W = world({ failAlchemy: 429 }); W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09"))];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const get = (m) => badgesRoute(new Request("https://zaexa.com/badges/status.json", { method: m || "GET" }), new URL("https://zaexa.com/badges/status.json"), ENV(kv));
    const r = await get(), txt = await r.text(), j = JSON.parse(txt);
    ok(r.status === 200 && /no-store/.test(r.headers.get("cache-control")) && /noindex/.test(r.headers.get("x-robots-tag")), "[badges status] 200, no-store, noindex");
    const shape = (c) => JSON.stringify(Object.keys(c)) === JSON.stringify(["cursor", "head", "complete", "stale", "why", "at", "behind"]);
    ok(shape(j.base) && shape(j.rh) && Object.keys(j).length === 2, "[badges status] closed shape {base,rh} x {cursor,head,complete,stale,why,at,behind}");
    ok(j.base.why === "rpc:429" && j.base.complete === false && j.base.stale === true, "[badges status] why for a 429 is rpc:429: " + JSON.stringify(j.base));
    ok(!/base\.test|SECRETKEY|https?:|0x[0-9a-f]{40}/i.test(txt), "[badges status] no URL, host, key or address anywhere in the body");
    kv.m.set("badges:status", JSON.stringify({ base: { cursor: 5, head: 25, complete: false, stale: true, why: BASE_URL + "?k=1", at: 1 }, rh: { cursor: 1, head: 1, complete: true, extra: BASE_URL } }));
    const t2 = await (await get()).text(), j2 = JSON.parse(t2);
    ok(j2.base.why === null && j2.base.behind === 20 && j2.rh.behind === 0 && !/base\.test|SECRETKEY/.test(t2), "[badges status] a poisoned stored doc is projected: unknown why -> null, behind = head-cursor, extra fields dropped");
    kv.m.set("badges:status", "garbage");
    const j3 = await (await get()).json();
    ok(j3.base.cursor === null && j3.base.behind === null && j3.base.complete === false, "[badges status] an unreadable doc gives nulls, never a guess");
    ok((await get("POST")).status === 405 && (await get("HEAD")).status === 405, "[badges status] only GET: POST and HEAD answer 405");
    const pj = await badgesRoute(new Request("https://zaexa.com/badges/" + u(1) + ".json"), new URL("https://zaexa.com/badges/" + u(1) + ".json"), ENV(kv));
    ok(!/base\.test|SECRETKEY/.test(await pj.text()), "[badges status] the per-address json never carries the RPC URL either");
  }
  // ---------- Robinhood: شروعِ بلاک از رسیدِ تراکنشِ ساخت (RPCِ عمومی آرشیو نیست) ----------
  {
    const W = world({ rhHead: 700, rhDeploy: 337 });
    W.rhLogs = [mkLog(RHX, u(7), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const rhCalls1 = W.calls.filter((c) => c.rh).length;
    ok(rhCalls1 <= 8, "[badges rh] Robinhood gets its own cap of 8 calls per pass, used " + rhCalls1);
    for (let i = 0; i < 3; i++) await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    const raw = kv.m.get("badges:start:rh:" + RHX.addr);
    ok(raw && /^\d+$/.test(raw) && Number(raw) === 337, "[badges rh] the start block comes from the creation receipt (337): " + raw);
    ok(!W.calls.some((c) => c.m === "eth_getCode"), "[badges rh] the non-archive Robinhood RPC is never asked eth_getCode for an old block");
    ok(userOf(kv, 7) && userOf(kv, 7).rh && userOf(kv, 7).first && !userOf(kv, 7).base, "[badges rh] USDG swap on Robinhood: rh + first, never base");
    const W2 = world({ rhHead: 20000, rhDeploy: 9001 });
    const kv2 = makeKv();
    await withWorld(W2, () => runBadgesPass(ENV(kv2), DEPS()));
    ok(kv2.m.get("badges:start:rh:" + RHX.addr) === "9001", "[badges rh] a far-away deploy block is found in one pass from the receipt: " + kv2.m.get("badges:start:rh:" + RHX.addr));
    const W3 = world({ rhHead: 700, rhDeploy: 337 }); W3.failRhReceipt = true;
    W3.rhLogs = [mkLog(RHX, u(8), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv3 = makeKv();
    await withWorld(W3, () => runBadgesPass(ENV(kv3), DEPS()));
    ok(!kv3.m.has("badges:start:rh:" + RHX.addr) && !userOf(kv3, 8), "[badges rh] an unreadable creation receipt -> no start stored, nothing credited (unknown, never no)");
  }
  // ---------- [badges rh alchemy] RH_RPC (آلکمی) به‌جای RPCِ عمومی که به کلادفلر 429 می‌دهد ----------
  {
    const RH_URL = "https://robinhood-mainnet.test/v2/RHSECRETKEY";
    const W = world({ rhHead: 700, rhDeploy: 337, rhPublic429: true });
    W.rhLogs = [mkLog(RHX, u(21), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09")), mkLog(RHX, u(22), R.stables[0], RH_STOCKS[3], 9_000_000, 1, 450, 0, T("2026-11-09"))];
    const kv = makeKv();
    await withWorld(W, () => runBadgesPass(ENV(kv, { RH_RPC: RH_URL }), DEPS()));
    const rhCalls = W.calls.filter((c) => c.rh);
    ok(rhCalls.length > 0 && rhCalls.every((c) => c.url === RH_URL), "[badges rh alchemy] with env.RH_RPC every Robinhood call goes to it, never the public RPC: " + JSON.stringify([...new Set(rhCalls.map((c) => c.url))]));
    ok(rhCalls.some((c) => c.m === "alchemy_getAssetTransfers") && !rhCalls.some((c) => c.m === "eth_getLogs"), "[badges rh alchemy] Robinhood discovery uses alchemy_getAssetTransfers, never eth_getLogs (free-tier log range)");
    ok(rhCalls.length <= 8, "[badges rh alchemy] still inside the Robinhood share of 8 calls: " + rhCalls.length);
    const st = JSON.parse(kv.m.get("badges:status"));
    ok(st.rh && st.rh.complete === true && st.rh.stale !== true && !st.rh.why, "[badges rh alchemy] the chain completes with no why: " + JSON.stringify(st.rh));
    ok(userOf(kv, 21) && userOf(kv, 21).rh && !userOf(kv, 21).base && userOf(kv, 22) && userOf(kv, 22).stock && userOf(kv, 22).stock.c === "rh", "[badges rh alchemy] swaps found through transfers are credited the same way (rh, and stock for an RH stock token)");
    ok(!/RHSECRETKEY|robinhood-mainnet\.test/.test([...kv.m.values()].join("\n")), "[badges rh alchemy] the RH_RPC URL is never written to KV (status included)");
    // بدونِ RH_RPC همان رفتارِ قبلی: RPCِ عمومی + eth_getLogs؛ 429 = نامعلوم با why، هیچ اعتباری داده نمی‌شود
    const W2 = world({ rhHead: 700, rhDeploy: 337, rhPublic429: true });
    W2.rhLogs = [mkLog(RHX, u(23), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv2 = makeKv();
    await withWorld(W2, () => runBadgesPass(ENV(kv2), DEPS()));
    const st2 = JSON.parse(kv2.m.get("badges:status"));
    ok(st2.rh.why === "rpc:429" && st2.rh.stale === true && st2.rh.complete === false && !userOf(kv2, 23), "[badges rh alchemy] without RH_RPC a public 429 stays unknown with why rpc:429 and credits nothing: " + JSON.stringify(st2.rh));
    const W3 = world({ rhHead: 700, rhDeploy: 337 });
    W3.rhLogs = [mkLog(RHX, u(24), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv3 = makeKv();
    await withWorld(W3, () => runBadgesPass(ENV(kv3, { RH_RPC: "http://plain.robinhood.test/x" }), DEPS()));
    ok(W3.calls.filter((c) => c.rh).every((c) => c.url === R.rpcs[0]), "[badges rh alchemy] a non-https RH_RPC is ignored (public RPC used)");
    // آلکمی 429 بدهد: نامعلوم، بدونِ برگشت به RPCِ عمومی
    const W4 = world({ rhHead: 40000, rhDeploy: 337, failRhAlchemy: 429 });
    W4.rhLogs = [mkLog(RHX, u(25), R.stables[0], OTHER, 8_000_000, 1, 400, 0, T("2026-11-09"))];
    const kv4 = makeKv();
    await withWorld(W4, () => runBadgesPass(ENV(kv4, { RH_RPC: RH_URL }), DEPS()));
    const st4 = JSON.parse(kv4.m.get("badges:status"));
    ok(st4.rh.why === "rpc:429" && st4.rh.complete === false && !userOf(kv4, 25) && !W4.calls.some((c) => c.rh && c.url === R.rpcs[0]), "[badges rh alchemy] an RH_RPC 429 is unknown (why rpc:429), credits nothing, and never falls back to the public RPC: " + JSON.stringify(st4.rh) + " " + JSON.stringify(W4.calls.filter((c) => c.rh).map((c) => c.m)));
  }
  // ---------- [ref parse] ----------
  {
    const REFA = u(0x7e1);
    const good = DATA0 + blobOf(REFA);
    ok(parseRefFromInput(good + builderSuffix()) === REFA, "[ref parse] blob followed by an ERC-8021 builder suffix -> the referrer");
    ok(parseRefFromInput(good) === REFA, "[ref parse] blob without a builder suffix (Robinhood) -> the referrer");
    ok(parseRefFromInput(good + builderSuffix("a,bb,cccc")) === REFA, "[ref parse] a longer builder code list is stripped by its declared length");
    ok(["", "0x", "0xzz", "0x123", "nonsense", null, undefined, 5, {}, "0x" + "ff".repeat(40)].every((x) => parseRefFromInput(x) === null), "[ref parse] garbage input -> null, never a throw");
    ok(parseRefFromInput("0x" + blobOf(REFA)) === null && parseRefFromInput("0x12345678" + blobOf(REFA).slice(8)) === null, "[ref parse] too short (no selector, or fewer than selector+20+4 bytes) -> null");
    ok(parseRefFromInput(DATA0 + REFA.slice(2) + "5a585202") === null && parseRefFromInput(DATA0 + REFA.slice(2) + "5a585200" + builderSuffix()) === null, "[ref parse] wrong magic (version byte) -> null");
    ok(parseRefFromInput(DATA0 + blobOf(ZERO)) === null, "[ref parse] the zero address -> null");
    ok(parseRefFromInput("0x" + (DATA0 + blobOf(REFA) + builderSuffix()).slice(2).toUpperCase()) === REFA, "[ref parse] uppercase hex input -> lowercase 0x address");
    ok(parseRefFromInput(DATA0 + blobOf(REFA) + "aabb" + "ff" + "00" + MARK8021) === null, "[ref parse] a builder suffix whose declared length overruns the input -> null");
    ok(parseRefFromInput(DATA0 + blobOf(REFA) + MARK8021) === null, "[ref parse] a marker with no room for schema/length bytes in front of it -> null or no magic, never a guess");
    ok(REF_MAGIC === "5a585201", "[ref parse] REF_MAGIC is ZXR + version 01");
  }
  // ---------- [ref index] ----------
  {
    const REF = u(900), REF2 = u(901);
    const D = T("2026-11-09");
    const lg = (user, blk, ts, opts, amt) => mkLog(V5, user, USDC, OTHER, amt || 20_000_000, 1, blk, 0, ts, opts);
    const runAll = async (W, kv, n) => { let last = null; for (let i = 0; i < (n || 6); i++) last = await withWorld(W, () => runBadgesPass(ENV(kv), DEPS())); return last; };
    const txCalls = (W) => W.calls.filter((c) => c.m === "eth_getTransactionByHash").length;
    {
      const W = world();
      W.logs = [
        lg(u(101), 1000010, D, { ref: REF }),                       // اولین سواپِ دوست با دعوت
        lg(u(101), 1000011, D + 10, { ref: REF2 }),                 // سواپِ بعدی با دعوتِ دیگر: هیچ
        lg(u(101), 1000012, D + 20, { ref: REF }),                  // همان دوست دوباره: یک بار
        lg(u(102), 1000013, D + 30, {}),                            // اولین سواپ بی‌دعوت
        lg(u(102), 1000014, D + 40, { ref: REF }),                  // بعداً دعوت: هرگز
        lg(u(103), 1000015, D + 50, { ref: u(103) }),               // خوددعوتی
        lg(u(104), 1000016, D + 60, { ref: REF, to: OTHER }),       // to ≠ اجراکننده
        lg(u(105), 1000017, D + 70, { ref: REF, from: OTHER }),     // from ≠ کاربر
      ];
      const kv = makeKv();
      await runAll(W, kv);
      ok(curOf(kv, V5) === "1000090", "[ref index] the replay-safe pass reads the whole range (cursor at head-10)");
      const R = userOf(kv, 900);
      ok(R && R.refs.length === 1 && R.refs[0].u === u(101) && R.ref1 && R.ref1.tx === R.refs[0].tx && R.ref1.c === "base" && R.ref1.ts === D && R.ref10 === null,
        "[ref index] first counted swap carrying a ref -> referrer has 1 friend and ref1 {c,tx,ts}: " + JSON.stringify(R && R.ref1));
      ok(badgesDoc(REF, R, { base: { complete: true }, rh: { complete: true } }).progress.ref === 1, "[ref index] progress.ref is 1");
      ok(userOf(kv, 901) === null, "[ref index] the friend's later swap with another ref credits nobody");
      ok(userOf(kv, 101).refBy.a === REF && userOf(kv, 101).n === 3, "[ref index] the friend records who invited them");
      ok(userOf(kv, 102).refBy && userOf(kv, 102).refBy.a === null && R.refs.length === 1, "[ref index] a first counted swap without a ref -> refBy {a:null}, and a later ref never counts");
      ok(userOf(kv, 103).refBy.a === null && userOf(kv, 103).refs.length === 0, "[ref index] a self-invite is ignored");
      ok(userOf(kv, 104).refBy.a === null && userOf(kv, 105).refBy.a === null, "[ref index] tx.to != the emitting executor, and tx.from != the swapping user, are both ignored");
      ok(txCalls(W) === 5, "[ref index] one eth_getTransactionByHash per first swap (5 users), none for later swaps: " + txCalls(W));
    }
    {
      // شکستِ جست‌وجوی تراکنش: Unknown، cursor جلو نمی‌رود، و بعد از بازپخشِ موفق دقیقاً ۱ (نه ۰، نه ۲)
      const W = world();
      const l0 = lg(u(110), 1000010, D, {});
      const l1 = lg(u(111), 1000020, D + 10, { ref: REF });
      W.logs = [l0, l1];
      W.failTx = new Set([l1.transactionHash]);
      const kv = makeKv();
      await runAll(W, kv, 3);
      ok(curOf(kv, V5) === "1000019" && !userOf(kv, 111) && !userOf(kv, 900), "[ref index] a failing eth_getTransactionByHash is Unknown: the cursor stops before that block and nothing about it is written: " + curOf(kv, V5));
      ok(userOf(kv, 110) && userOf(kv, 110).n === 1, "[ref index] swaps before the failing one are kept");
      W.failTx = false;
      await runAll(W, kv, 4);
      const R = userOf(kv, 900);
      ok(R && R.refs.length === 1 && userOf(kv, 111).n === 1 && userOf(kv, 111).refBy.a === REF && curOf(kv, V5) === "1000090", "[ref index] after the replay succeeds the referrer has exactly 1 friend (not 0, not 2) and the friend's swap counted once");
      // بازپخشِ کاملِ تاریخچه (cursor گم‌شده) چیزی را دوبار نمی‌شمارد
      const before = JSON.stringify([...kv.m.entries()].filter(([k]) => k.startsWith("badge:u:")));
      kv.m.delete("badges:cur:base:" + V5.addr); kv.m.delete("badges:cur:base:" + V6.addr);
      await runAll(W, kv, 4);
      ok(before === JSON.stringify([...kv.m.entries()].filter(([k]) => k.startsWith("badge:u:"))), "[ref index] re-reading the whole history changes no record (no double attribution)");
    }
    {
      // ده دوستِ متفاوت: ref10 = دهمی به ترتیبِ زمان؛ یازدهم هیچ؛ یک دوستِ زودتر جای دهمی را می‌گیرد
      const W = world();
      W.logs = [];
      for (let k = 1; k <= 10; k++) W.logs.push(lg(u(200 + k), 1000010 + k, D + ((k * 7) % 10) * 100, { ref: REF }));
      W.logs.push(lg(u(211), 1000030, D + 5000, { ref: REF }));
      const kv = makeKv();
      await runAll(W, kv, 8);
      const R = userOf(kv, 900);
      ok(R && R.refs.length === 10 && R.ref1.ts === D && R.ref10 && R.ref10.ts === D + 900, "[ref index] 10 distinct friends -> ref10 is the 10th by time (not by processing order): " + JSON.stringify(R && R.ref10));
      ok(R.refs.every((x) => x.u !== u(211)) && R.refs.length === 10 && userOf(kv, 211).refBy.a === REF, "[ref index] an 11th friend (later) changes nothing in the referrer's list");
      ok(badgesDoc(REF, R, { base: { complete: true }, rh: { complete: true } }).progress.ref === 10, "[ref index] progress.ref caps at 10");
      const W2 = world(); W2.logs = W.logs.concat([lg(u(212), 1000031, D - 1000, { ref: REF })]);
      const kv2 = makeKv();
      await runAll(W2, kv2, 8);
      const R2 = userOf(kv2, 900);
      ok(R2.refs.length === 10 && R2.ref1.ts === D - 1000 && R2.ref10.ts === D + 800 && R2.refs.every((x) => x.u !== u(207)), "[ref index] a friend earlier than the 10th pushes the 10th out, still capped at 10");
    }
    {
      // زیر ۵ دلار: هیچ جست‌وجویی (صفر تماسِ اضافه)
      const W = world();
      W.logs = [lg(u(120), 1000010, D, { ref: REF }, 4_990_000)];
      const kv = makeKv();
      await runAll(W, kv, 2);
      ok(txCalls(W) === 0 && !userOf(kv, 120) && !userOf(kv, 900), "[ref index] a swap under $5 never triggers the transaction lookup (0 extra RPC calls) and writes nothing");
      const W5 = world();
      W5.logs = [lg(u(120), 1000010, D, { ref: REF }, 4_990_000), lg(u(120), 1000011, D + 5, { ref: REF }, 6_000_000)];
      const kv5 = makeKv();
      await runAll(W5, kv5, 3);
      ok(txCalls(W5) === 1 && userOf(kv5, 900) && userOf(kv5, 900).refs.length === 1 && userOf(kv5, 120).n === 1, "[ref index] the first COUNTED swap is the one that is looked up and attributed");
    }
    {
      const W = world();
      W.logs = [lg(u(130), 1000010, D, { ref: REF })];
      const kv = makeKv();
      const res = await runAll(W, kv, 1);
      ok(res.rpc <= BADGES_RPC_MAX, "[ref index] the lookup counts toward the same RPC budget: " + res.rpc);
    }
  }
  // ---------- [ref privacy] ----------
  {
    const REF = u(900), F = u(101), D = T("2026-11-09");
    const W = world();
    W.logs = [mkLog(V5, F, USDC, OTHER, 20_000_000, 1, 1000010, 0, D, { ref: REF })];
    const kv = makeKv();
    for (let i = 0; i < 4; i++) await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    kv.m.set("badges:status", JSON.stringify({ base: { cursor: 1, head: 1, complete: true }, rh: { cursor: 1, head: 1, complete: true } }));
    const env = ENV(kv);
    const get = (p) => worker.fetch(new Request("https://zaexa.com" + p), env, { waitUntil() {} });
    const pieces = (a) => [a, a.toUpperCase().replace("0X", "0x"), a.slice(0, 6) + "…" + a.slice(-4), a.slice(2)];
    const refJson = await (await get("/badges/" + REF + ".json")).text(), refPage = await (await get("/badges/" + REF)).text();
    const frJson = await (await get("/badges/" + F + ".json")).text(), frPage = await (await get("/badges/" + F)).text();
    ok(userOf(kv, 900) && userOf(kv, 900).refs.length === 1 && userOf(kv, 101).refBy.a === REF, "[ref privacy] fixture: the attribution exists in the stored records");
    ok(!pieces(F).some((x) => refJson.includes(x) || refPage.includes(x)), "[ref privacy] the referrer's json and page never contain the friend's address");
    ok(!pieces(REF).some((x) => frJson.includes(x) || frPage.includes(x)), "[ref privacy] the friend's json and page never contain the referrer's address");
    ok(!/"refs"|"refBy"|"ref1".*"u"/.test(refJson + frJson) && !/refBy|"refs"/.test(refPage + frPage), "[ref privacy] no refs / refBy field anywhere in the public output");
    const jd = JSON.parse(refJson);
    ok(jd.progress.ref === 1 && jd.badges.find((b) => b.id === "ref1").got === true && jd.badges.find((b) => b.id === "ref10").state === "none" && JSON.parse(frJson).progress.ref === 0, "[ref privacy] the public doc only has the count (progress.ref) and the badge states");
  }
  // ---------- [badges stock rh] ----------
  {
    ok(RH_STOCKS.length === 205 && new Set(RH_STOCKS).size === 205 && RH_STOCKS.every((a) => /^0x[0-9a-f]{40}$/.test(a)) && RH_STOCK_SYMBOLS.length === 205, "[badges stock rh] 205 distinct lowercase official addresses with a parallel symbol list");
    // اثرِ انگشتِ فهرستِ رسمیِ ۲۰۵ سهم (نماد و آدرس، خط به خط) — بدون وابستگی به فایلی بیرون از مخزن
    const listHash = crypto.createHash("sha256").update(RH_STOCK_SYMBOLS.map((sy, i) => sy + " " + RH_STOCKS[i]).join("\n")).digest("hex");
    ok(listHash === "4ed8c37ab79ac325ec019ea0ea519b3759f6dd4a65db66228af72f221ebc4608", "[badges stock rh] the list matches the official 205-line docs list (sha256 fingerprint)");
    const r = emptyUser();
    applyCounted(r, "rh", "0x01", 0, 10, RH_STOCKS[7].toUpperCase().replace("0X", "0x"));
    ok(r.stock && r.stock.c === "rh", "[badges stock rh] an RH swap whose tokenOut is in RH_STOCKS gets stock (case-insensitive)");
    const r2 = emptyUser();
    applyCounted(r2, "rh", "0x02", 0, 10, OTHER);
    applyCounted(r2, "base", "0x03", 0, 11, RH_STOCKS[7]);
    ok(!r2.stock, "[badges stock rh] a non-stock RH token, or an RH stock address on Base, does not");
    const r3 = emptyUser();
    applyCounted(r3, "base", "0x04", 0, 10, TSLA);
    ok(r3.stock && r3.stock.c === "base", "[badges stock rh] the Base rule is unchanged");
    const W = world({ rhHead: 700, rhDeploy: 337 });
    W.rhLogs = [mkLog(RHX, u(8), R.stables[0], RH_STOCKS[3], 8_000_000, 1, 400, 0, T("2026-11-09")), mkLog(RHX, u(9), R.stables[0], OTHER, 8_000_000, 1, 401, 0, T("2026-11-09"))];
    const kv = makeKv();
    for (let i = 0; i < 6; i++) await withWorld(W, () => runBadgesPass(ENV(kv), DEPS()));
    ok(userOf(kv, 8) && userOf(kv, 8).stock && userOf(kv, 8).stock.c === "rh" && userOf(kv, 9) && !userOf(kv, 9).stock, "[badges stock rh] through a real pass: stock-token swap on Robinhood -> stock, other token -> none");
  }
  // ---------- نقطه‌های پایانی ----------
  {
    const kv = makeKv();
    const A = u(0xabc1);
    const rec = emptyUser();
    applyCounted(rec, "base", "0xaa", 0, T("2026-11-10"), OTHER);
    kv.m.set("badge:u:" + A, JSON.stringify(rec));
    kv.m.set("badges:status", JSON.stringify({ base: { cursor: 1, head: 1, complete: true }, rh: { cursor: null, head: null, complete: false } }));
    const env = ENV(kv);
    const get = (p, init) => worker.fetch(new Request("https://zaexa.com" + p, init), env, { waitUntil() {} });
    const r = await get("/badges/" + A + ".json");
    const j = await r.json();
    ok(r.status === 200 && r.headers.get("x-robots-tag") === "noindex" && /public/.test(r.headers.get("cache-control")) && /max-age=60/.test(r.headers.get("cache-control")), "[badges json] 200, Cache-Control public 60s, X-Robots-Tag noindex: " + r.headers.get("cache-control"));
    ok(j.address === A && j.n === 1 && j.complete.base === true && j.complete.rh === false && j.badges.length === 7 && j.progress.ten === 1 && j.progress.ref === 0, "[badges json] shape {address,complete,n,badges,progress}: " + JSON.stringify(j).slice(0, 200));
    const by = Object.fromEntries(j.badges.map((b) => [b.id, b]));
    ok(JSON.stringify(j.badges.map((b) => b.id)) === JSON.stringify(BADGE_IDS), "[badges json] the seven ids in order");
    ok(by.base.state === "got" && by.base.got === true && by.base.chain === "base" && by.base.tx === "0xaa" && by.base.ts === T("2026-11-10"), "[badges json] a got badge carries ts/tx/chain");
    ok(by.first.state === "got", "[badges json] first is got");
    ok(by.stock.state === "pending" && by.stock.got === false && by.ref1.state === "pending" && by.ref10.state === "pending", "[badges json] stock (Base or Robinhood) and the friend badges need both chains: pending while Robinhood is still being read");
    ok(by.rh.state === "pending" && by.ten.state === "pending", "[badges json] an incomplete chain makes a not-got badge 'pending', never 'none' (rh, and ten which needs both chains)");
    for (const bad of ["/badges/0x123.json", "/badges/" + A.slice(0, 41) + ".json", "/badges/" + A + "0.json", "/badges/0x" + "g".repeat(40) + ".json", "/badges/" + A + "/", "/badges/" + A + ".json/x", "/badges", "/badges/", "/badges/index", "/badges/list", "/badges/art/nope.svg", "/badges/art/__proto__.svg", "/badges/art/first.png", "/badges/art/nope-off.svg", "/badges/art/first-off-off.svg", "/badges/art/__proto__-off.svg", "/badges/art/first-OFF.svg"]) {
      const x = await get(bad);
      ok(x.status === 404 && x.headers.get("x-robots-tag") === "noindex", "[badges json] strict validation / no index: " + bad + " -> " + x.status);
    }
    const post = await get("/badges/" + A + ".json", { method: "POST" });
    ok(post.status === 405, "[badges json] POST is refused");
    const none = await (await get("/badges/" + u(0xdead) + ".json")).json();
    ok(none.n === 0 && none.badges.find((b) => b.id === "base").state === "none" && none.badges.find((b) => b.id === "rh").state === "pending", "[badges json] an unknown wallet on a complete Base: base none, rh pending (rh is still being read)");
    const e503 = await worker.fetch(new Request("https://zaexa.com/badges/" + A + ".json"), { ZX_KV: { get: async () => { throw new Error("kv down"); } } }, { waitUntil() {} });
    ok(e503.status === 503 && !/public/.test(e503.headers.get("cache-control") || ""), "[badges json] a KV failure is a 503 that is not cached, never an all-'none' answer");
    // صفحه
    const pr = await get("/badges/" + A);
    const html = await pr.text();
    ok(pr.status === 200 && /text\/html/.test(pr.headers.get("content-type")) && pr.headers.get("x-robots-tag") === "noindex", "[badges page] 200 html with X-Robots-Tag noindex");
    ok(/<meta name="robots" content="noindex">/.test(html), "[badges page] <meta name=robots content=noindex>");
    ok(/<meta property="og:title" content="Zaexa badges">/.test(html) && /<meta property="og:description" content="2 of 7 Zaexa badges">/.test(html) && /<meta property="og:image" content="https:\/\/zaexa\.com\/badges\/og\.png">/.test(html) && /<meta name="twitter:card" content="summary_large_image">/.test(html), "[badges page] og:title, og:description '<n> of 7 Zaexa badges', og:image, twitter:card");
    ok(html.includes(A.slice(0, 6) + "…" + A.slice(-4)) && !html.includes(A), "[badges page] the short address on screen, the full address nowhere in the page");
    ok((html.match(/0x[0-9a-fA-F]{40}/g) || []).length === 0 && !/href="\/badges/.test(html), "[badges page] no wallet address and no link to other wallets or badge pages");
    ok(BADGE_IDS.every((id) => /\/badges\/art\/[a-z0-9]+(-off)?\.svg/.test(html) && html.includes("/badges/art/" + id) && html.includes(BADGE_TITLES[id])) && html.includes("Still reading history") && html.includes("Nov 10, 2026"), "[badges page] seven medals with titles, 'Not yet' / 'Still reading history' / date");
    ok(badgePageHtml(A, badgesDoc(A, rec, { base: { complete: true }, rh: { complete: true } })).includes("Not yet"), "[badges page] with both chains complete a not-got medal says 'Not yet'");
    ok(/href="\/app"[^>]*>Open Zaexa</.test(html) && html.includes("Zaexa badges"), "[badges page] 'Open Zaexa' goes to /app");
    ok((html.match(/class="medal off"/g) || []).length === 5, "[badges page] the five not-got medals are dimmed");
    ok(html.includes("#0a0810"), "[badges page] dark palette");
    ok((html.match(/\/badges\/art\/[a-z0-9]+-off\.svg/g) || []).length === 5 && (html.match(/\/badges\/art\/[a-z0-9]+\.svg/g) || []).length === 2 && !/grayscale/i.test(html), "[badges page] the five not-got medals use the -off art file, the two got ones the earned art, and the page CSS has no grayscale");
    // هنر
    const art = await get("/badges/art/first.svg?v=" + BADGE_ART_VERSION);
    ok(art.status === 200 && art.headers.get("content-type").startsWith("image/svg+xml") && /immutable/.test(art.headers.get("cache-control")) && art.headers.get("x-robots-tag") === "noindex" && (await art.text()) === BADGE_SVG.first, "[badges art] svg served from badge-art.js with a long cache for the versioned URL");
    const off = await get("/badges/art/first-off.svg?v=" + BADGE_ART_VERSION);
    ok(off.status === 200 && off.headers.get("content-type").startsWith("image/svg+xml") && (await off.text()) === BADGE_SVG_OFF.first, "[badges art off] first-off.svg serves the locked art from BADGE_SVG_OFF");
    {
      const bad = [];
      for (const [mapName, map] of [["BADGE_SVG", BADGE_SVG], ["BADGE_SVG_OFF", BADGE_SVG_OFF]]) {
        for (const [id, svg] of Object.entries(map)) {
          const tag = mapName + "." + id;
          if (!svg.startsWith("<svg")) bad.push(tag + " start");
          if (!svg.includes('viewBox="-24 -16 248 248"')) bad.push(tag + " viewBox");
          if (/<text/i.test(svg) || /font-family/i.test(svg) || /<script/i.test(svg) || /\son[a-z]+=/i.test(svg)) bad.push(tag + " forbidden markup");
          if (/http/i.test(svg.split("http://www.w3.org/2000/svg").join(""))) bad.push(tag + " external url");
          if (mapName === "BADGE_SVG" && !svg.includes('class="lt" pathLength="1"')) bad.push(tag + " no light line");
          if (mapName === "BADGE_SVG_OFF" && svg.includes('class="lt"')) bad.push(tag + " has light line");
        }
      }
      ok(bad.length === 0 && Object.keys(BADGE_SVG).length === 7 && Object.keys(BADGE_SVG_OFF).length === 7 && BADGE_ART_VERSION === "4", "[badges art shape] all 14 svgs (art v4): -24 -16 248 248 viewBox, no text/fonts/script/handlers/external urls; earned have class lt pathLength 1, locked have none " + bad.join(","));
    }
    {
      // سایه‌ی نرم: بیضیِ پای مدال گرادیانی است نه فیلتردار، و هر چه سایه می‌کشد داخلِ viewBox می‌ماند (قبلاً پنجره‌ی ۲۰۰×۲۰۰ لبه‌ی سایه را صاف می‌برید)
      const bad = [];
      let n = 0;
      for (const [mapName, map] of [["BADGE_SVG", BADGE_SVG], ["BADGE_SVG_OFF", BADGE_SVG_OFF]]) {
        for (const [id, svg] of Object.entries(map)) {
          const tag = mapName + "." + id;
          n++;
          const vb = (svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/) || []).slice(1).map(Number);
          if (vb.length !== 4) { bad.push(tag + " no viewBox"); continue; }
          const [vx, vy, vw, vh] = vb, x0 = vx, x1 = vx + vw, y0 = vy, y1 = vy + vh;
          const ells = svg.match(/<ellipse\b[^>]*>/g) || [];
          if (ells.some((e) => /\sfilter=/.test(e))) bad.push(tag + " ellipse has filter");
          const gd = ells.filter((e) => /fill="url\(#gds[^)]*\)"/.test(e));
          if (gd.length !== 1) { bad.push(tag + " gradient ellipses=" + gd.length); continue; }
          const gid = gd[0].match(/fill="url\(#(gds[^)]*)\)"/)[1];
          const rg = svg.match(new RegExp('<radialGradient id="' + gid + '"[^>]*>([\\s\\S]*?)</radialGradient>'));
          const stops = rg ? rg[1].match(/<stop\b[^>]*>/g) || [] : [];
          if (!rg || !stops.length || !/stop-opacity="0"/.test(stops[stops.length - 1])) bad.push(tag + " gradient last stop not transparent");
          const num = (a) => Number((gd[0].match(new RegExp('\\s' + a + '="([-\\d.]+)"')) || [])[1]);
          const cx = num("cx"), cy = num("cy"), rx = num("rx"), ry = num("ry");
          if ([cx, cy, rx, ry].some((v) => !Number.isFinite(v))) { bad.push(tag + " ellipse numbers"); continue; }
          if (cx - rx < x0 || cx + rx > x1 || cy - ry < y0 || cy + ry > y1) bad.push(tag + " ellipse box outside viewBox");
          const fid = svg.match(/<g filter="url\(#(ds[a-z0-9]+)\)"/);
          const fm = fid && svg.match(new RegExp('<filter id="' + fid[1] + '"[^>]*>([\\s\\S]*?)</filter>'));
          const sh = fm ? [...fm[1].matchAll(/<feDropShadow\b[^>]*dy="([-\d.]+)"[^>]*stdDeviation="([-\d.]+)"/g)].map((m) => Number(m[1]) + 3 * Number(m[2])) : [];
          if (!sh.length) { bad.push(tag + " no frame drop shadow"); continue; }
          const reach = Math.max(...sh), R = 94 * 0.934;
          if (100 - R - 3 * 0 < x0 || 100 + R > x1 || 100 - R - reach < y0 || 100 + R + reach > y1) bad.push(tag + " frame shadow outside viewBox");
        }
      }
      ok(n === 14 && bad.length === 0, "[badges art shadow] all 14 svgs: no ellipse carries a filter, exactly one gradient ellipse whose radialGradient ends transparent, and the ellipse plus the frame drop shadow (outer radius 94*0.934, dy+3*std) fit inside the viewBox " + bad.join(","));
    }
    for (const id of ["ref1", "ref10"]) {
      const a1 = await get("/badges/art/" + id + ".svg?v=" + BADGE_ART_VERSION), a2 = await get("/badges/art/" + id + "-off.svg?v=" + BADGE_ART_VERSION);
      ok(a1.status === 200 && (await a1.text()) === BADGE_SVG[id] && a2.status === 200 && (await a2.text()) === BADGE_SVG_OFF[id], "[badges art off] " + id + ".svg and " + id + "-off.svg are served from the art maps");
    }
    const og = await get("/badges/og.png");
    const bytes = new Uint8Array(await og.arrayBuffer());
    ok(og.status === 200 && og.headers.get("content-type") === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length === Buffer.from(OG_PNG_PARTS.join(""), "base64").length, "[badges art] og.png decodes from the base64 parts in badge-art.js");
    ok(read("./badge-art.js").includes("OG_PNG_PARTS") && !/"\s*\+\s*"/.test(read("./badge-art.js").slice(0, 100000)), "[badges art] the og.png base64 is an array joined with '', not a '+' chain");
    // سایت‌مپ
    const savedSm = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("offline"); };
    let smx = "";
    try { smx = await (await sitemapResponse(new URL("https://zaexa.com/sitemap.xml"), { ZX_KV: kv }, { waitUntil() {} })).text(); } finally { globalThis.fetch = savedSm; }
    ok(smx.includes("<loc>https://zaexa.com/app</loc>"), "[badges sitemap] the sitemap itself was built (so the absence below means something)");
    ok(!/badges/i.test(smx), "[badges sitemap] /badges never appears in the sitemap");
    const rb = await get("/robots.txt");
    ok(!/badges/i.test(await rb.text()), "[badges robots] robots.txt does not block /badges (the crawler must be able to read noindex)");
  }
  // ---------- واژه‌های ممنوع ----------
  {
    const bj = read("./badges.js");
    ok(!BAN.test(bj), "[badges words] worker/badges.js has none of: points, reward(s), eligible, airdrop, season, earn(ed): " + (BAN.exec(bj) || [""])[0]);
    const html = badgePageHtml(u(1), badgesDoc(u(1), emptyUser(), {}));
    ok(!BAN.test(html), "[badges words] the badge page HTML has none of the banned words");
    ok(!BAN.test(Object.values(BADGE_TITLES).join(" ")), "[badges words] the badge titles have none of the banned words");
    ok(BAN.test("Earned 5 points") && BAN.test("airdrop") && !BAN.test("endpoint") && !BAN.test("earlier"), "[badges words] the scan itself catches the words and does not trip on endpoint/earlier");
  }
  // ---------- برابریِ فهرستِ سهام با web/index.html ----------
  {
    const idx = read("../web/index.html");
    const found = [...idx.matchAll(/\{symbol:"([A-Z.]+c)",name:"[^"]*",address:"(0x[0-9a-fA-F]{40})",decimals:8\}/g)].map((m) => m[2].toLowerCase());
    const mine = [...BASE_STOCKS].sort(), theirs = [...found].sort();
    ok(found.length === 38 && JSON.stringify(mine) === JSON.stringify(theirs), "[badges stocks] the worker's B20 list equals the BASE_TOKENS stock rows of web/index.html (" + found.length + " vs " + BASE_STOCKS.length + ")");
    ok(BASE_STOCKS.includes("0xb20000000000000000000016e38fd364d271ba28") && new Set(BASE_STOCKS).size === 38, "[badges stocks] 38 distinct addresses incl. ANTc");
    ok(BASE_STOCKS.length === 38 && BASE_STOCKS.includes("0xb20000000000000000000058b8c947e44011dfe6") && !BASE_STOCKS.includes("0xe904aea5e1b110c9174728fa2effc8aed19e98ef"), "[badges stocks gold] 38 stock addresses incl. the new NFLXc 0xb2…dfe6; Paxos Gold (PAXG) is not a stock and is not in the list");
    const apptitles = /BADGE_DEF=\[([\s\S]*?)\];/.exec(idx);
    ok(!!apptitles && BADGE_IDS.every((id) => apptitles[1].includes('"' + BADGE_TITLES[id] + '"')), "[badges stocks] the app's badge titles equal the worker's");
  }
  // ---------- scheduled(): دو کرون ----------
  {
    const kv = makeKv();
    const W = world();
    W.logs = [mkLog(V5, u(1), USDC, OTHER, 20_000_000, 1, 1000010, 0, T("2026-11-09"))];
    const saved = globalThis.fetch;
    globalThis.fetch = (url, init) => W.fetch(url, init);
    const waited = [];
    try {
      await worker.scheduled({ cron: "47 * * * *" }, ENV(kv), { waitUntil: (p) => waited.push(p) });
    } finally { globalThis.fetch = saved; }
    ok(kv.m.has("badges:status") && !kv.m.has("report:passlog"), "[badges cron] the 47-minute cron runs the badges pass and nothing of the report pass");
    const kv2 = makeKv();
    const saved2 = globalThis.fetch;
    globalThis.fetch = async (url) => (String(url).includes("/new_pools") ? Response.json({ data: [] }) : new Response("{}", { status: 200 }));
    try { await worker.scheduled({ cron: "17 * * * *" }, { ZX_KV: kv2 }, { waitUntil() {} }); } finally { globalThis.fetch = saved2; }
    ok(kv2.m.has("report:passlog") && !kv2.m.has("badges:status"), "[badges cron] the 17-minute cron is the unchanged report pass and writes no badges key");
    const tml = read("../wrangler.toml");
    ok(/crons = \["17 \* \* \* \*", "47 \* \* \* \*", "37 \* \* \* \*"\]/.test(tml), "[badges cron] wrangler.toml lists exactly the report, badges and Robinhood crons");
  }
  // ---------- هیچ فهرستی از کیف‌ها ----------
  {
    const bj = read("./badges.js");
    ok(!/\.list\(/.test(bj), "[badges privacy] worker/badges.js never calls KV list (no enumeration of wallets)");
    ok(!/(?:\/ev|"ev")/.test(bj) && !/Solana|solana/.test(bj.replace(/\/\*[\s\S]*?\*\//g, "")), "[badges privacy] no new /ev event name and no Solana badge");
  }
  void scheduledBadgesPass; void baseRpcList; void brk;
  console.log("[ref parse] referrer read from tx input: blob = 20-byte address + 5a585201, with or without the ERC-8021 builder suffix (stripped by its declared length); garbage, too short, wrong magic, zero address, overrunning suffix -> null; uppercase -> lowercase; never throws");
  console.log("[ref index] first counted swap only ($5+, one tx lookup before applyCounted, failure = Unknown + clean replay with exactly one attribution); tx.to must be the emitting executor, tx.from the user, no self-invite, no-ref first swap closes the door; 10 friends by time, 11th ignored, same friend once, under-$5 swap makes no lookup");
  console.log("[ref privacy] badgesDoc and /badges pages of a referrer and a friend contain neither address of the other and no refs/refBy field");
  console.log("[badges rh alchemy] with env.RH_RPC Robinhood is read through Alchemy transfers + batched receipts (no public RPC, no eth_getLogs, URL never stored); without it the old public path, a 429 stays unknown");
  console.log("[badges stock rh] 205 official Robinhood stock tokens match the docs list fingerprint; an RH swap into one gives stock, any other RH token does not, Base rule unchanged");
  console.log("[badges] topic0 from signatures (and from SwapExecutor.sol), v5/v6 decode, usd rule (stable 6dp, ETH x daily close, >= $5, neither side not counted), derivation (first/base/rh/stock/ten/ref1/ref10, dedupe, watermark), unknown is never no (RPC failure, unknown price, missing timestamp, range errors), 20-call budget, Robinhood resumable start search, /badges json+page+art+og (noindex, validation, pending, no enumeration), sitemap/robots, banned words, B20 parity, two-cron dispatch");
}
