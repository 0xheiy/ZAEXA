/* =====================================================================
   web/test/advanced.test.mjs — حدِ ضرر و حدِ سود: آن‌چه امضا می‌شود، ماشه و کف، و رله‌ی /orbs/new
   =====================================================================
   عددهای طلایی از بیرونِ این مخزن آمده‌اند تا کد خودش را تأیید نکند (همه ۲۷ دسامبر ۲۰۲۶):
     • domain separatorِ هر دو شبکه از خودِ قراردادِ RePermit روی زنجیره
     • یک سفارشِ واقعیِ حدِ ضرر روی Base که سرویس پذیرفته و قرارداد اجرا کرده (کیفِ آزمایشیِ خودِ Orbs)، با خلاصه و امضایش
     • پیکربندیِ زنده‌ی ‎/config?partner=external
   رفتارِ خودِ قراردادها (فروش نرفتن زیرِ کف، لغو، انقضا، ۷۷۰۲) در web/test/advanced-e2e روی anvil سنجیده می‌شود. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { orbsOrder, orbsNewRoute, ORBS_FIXED, ORBS_NEW, WORKER_IP } from "../../worker/orbs.js";

const web = new URL("../", import.meta.url), all = readdirSync(web), named = (b) => all.filter((n) => new RegExp("^" + b + "\\..*\\.js$").test(n));
const read = (n) => readFileSync(new URL(n, web), "utf8"), files = named("advanced"), src = read(files[0]), html = read("index.html");
const m = { exports: {} }; new Function("module", "exports", read(all.find((n) => /^ethers\.umd\.min\..*\.js$/.test(n))))(m, m.exports);
const E = m.exports, WETH = "0x4200000000000000000000000000000000000006", USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", ME = "0x17c5185167401eD00cF5F5b2fc97D9BBfDb7D025", ZERO = "0x" + "0".repeat(40);
const ctx = { window: {}, WETH_ADDR: WETH, E, CHAIN: { id: 8453 }, account: ME }; vm.createContext(ctx);
vm.runInContext(read(named("limit")[0]), ctx); ctx.ZxLimit = ctx.window.ZxLimit; vm.runInContext(src, ctx);
const A = ctx.window.ZxAdv.test, L = ctx.window.ZxLimit.kit, plainObj = (x) => JSON.parse(JSON.stringify(x)), NOW = 1798400000;
const order = (o = {}) => plainObj(A.orderOf({ owner: ME, chainId: 8453, sellToken: WETH, sellAmount: 10n ** 18n, buyToken: USDC, lower: 1500000000n, upper: 2000000000n, limit: 1350000000n, slip: 1000, nonce: 1798400000123, start: NOW, deadline: NOW + 7 * 86400, ...o }));

test("one advanced file, its name is its own hash, and the page asks for exactly that file", () => {
  assert.equal(files.length, 1); assert.equal(files[0], `advanced.${createHash("sha256").update(src).digest("hex").slice(0, 8)}.js`);
  assert.ok(html.includes(`ADV_SRC="/${files[0]}";`));
});
test("the digest is the one the live contract knows", () => {
  assert.equal(E.TypedDataEncoder.hashDomain(plainObj(A.typedOrder(8453, {}).domain)), "0xa7259882c89bda34e1417774aa2a5e0c342a07e09cf9e413d32ac28a8b26931f", "Base, read on chain");
  assert.equal(E.TypedDataEncoder.hashDomain(plainObj(A.typedOrder(4663, {}).domain)), "0xf1100ffa8db63e99c66505cfcb633f673eca9a372e9e4f7434b2b5a4878f2297", "Robinhood Chain, read on chain");
  const T = "1798133985", D = "1798134405", W = "0xC0DE00D6fE1b14c8c97B9a35480EaEd11167500E", R = "0x000000b33fE4fB9d999Dd684F79b110731c3d000";
  const live = { deadline: D, nonce: T, permitted: { amount: "63241106719367588", token: WETH }, spender: R, witness: { chainid: 8453, deadline: D, epoch: 60,
    exchange: { adapter: "0x1A00adA94236eaD0a6564FDC9310c882576fD4B1", data: "0x", ref: ZERO, share: 0 }, exclusivity: 0, executor: "0x000642A0966d9bd49870D9519f76b5cf823f3000", freshness: 50,
    input: { amount: "31620553359683794", maxAmount: "63241106719367588", token: WETH }, nonce: T, output: { limit: "0", recipient: W, token: USDC, triggerLower: "1" + "0".repeat(30), triggerUpper: "0" }, reactor: R, slippage: 500, start: T, swapper: W } };
  const digest = A.digestOf(8453, live); assert.equal(digest, "0x2d946c76287fd7ee0a40f6b38e256d5d6fec985c0b3302614447653c3de0a544", "digest the service stored for a filled stop-loss");
  assert.equal(E.recoverAddress(digest, "0x5d307ddffaea0c9c9044788f7ff0bc18d4d0fbc083956920b084bb00a7ef81e61592285384bc01f9eb3f366ea2dd912222ffb56a0e829095c791e26cb58829d91b"), W, "and its signature belongs to that wallet");
});
test("what the wallet signs: our fixed contracts, back to the signer, one sale, no referral", () => {
  const o = order(), w = o.witness, t = plainObj(A.typedOrder(8453, o));
  assert.equal(t.primaryType, "RePermitWitnessTransferFrom"); assert.equal(t.types.EIP712Domain.map((f) => f.name).join(), "name,version,chainId,verifyingContract");
  assert.equal(t.domain.verifyingContract, "0x00002a9C4D9497df5Bd31768eC5d30eEf5405000"); assert.equal(o.spender, "0x000000b33fE4fB9d999Dd684F79b110731c3d000"); assert.equal(w.reactor, o.spender);
  assert.equal(w.executor, "0x000642A0966d9bd49870D9519f76b5cf823f3000"); assert.deepEqual(w.exchange, { adapter: "0xada00982E8a888a6aa9BFb270591cb54cE7190d0", ref: ZERO, share: 0, data: "0x" });
  assert.equal(w.swapper, ME); assert.equal(w.output.recipient, ME); assert.equal(w.input.amount, w.input.maxAmount); assert.equal(o.permitted.amount, w.input.amount); assert.equal(o.permitted.token, w.input.token);
  assert.equal(w.epoch, 0); assert.equal(w.exclusivity, 0); assert.equal(w.nonce, o.nonce); assert.equal(w.deadline, o.deadline);
  assert.deepEqual([ORBS_FIXED.reactor, ORBS_FIXED.executor, ORBS_FIXED.adapter], [A.REACTOR, A.EXECUTOR, A.ADAPTER], "page and relay know the same contracts");
});
test("triggers and the floor", () => {
  const px = L.parsePx, T = (lo, hi, slip = 1000, amt = 10n ** 18n, i = 18, o = 6) => { const t = A.triggersOf(amt, px(lo), px(hi), slip, i, o); return t && [t.lower, t.upper, t.limit].map(String).join(); };
  assert.equal(T("1500", ""), "1500000000,0,1350000000"); assert.equal(T("", "2000", 500), "0,2000000000,1900000000"); assert.equal(T("1500", "2000"), "1500000000,2000000000,1350000000", "with both, the floor follows the stop-loss");
  assert.equal(T("0.0000000012", "", 2500, 5n * 10n ** 24n, 18, 6), "6000,0,4500", "tiny prices keep their digits"); assert.equal(T("1500", "", 1000, 1n), null, "too small to have a floor"); assert.equal(T("", ""), null);
});
test("Orbs' live settings must name the same contracts", () => {
  const cfg = (f) => { const c = { partner: "external", primaryType: "RePermitWitnessTransferFrom", domain: { chainId: 8453, name: "RePermit", version: "1", verifyingContract: A.REPERMIT },
    order: { spender: A.REACTOR, witness: { reactor: A.REACTOR, executor: A.EXECUTOR, exchange: { adapter: A.ADAPTER } } } }; if (f) f(c); return A.sameConfig(c); };
  assert.equal(cfg(), true); const other = "0x" + "11".repeat(20);
  for (const f of [(c) => { c.domain.verifyingContract = other; }, (c) => { c.order.spender = other; }, (c) => { c.order.witness.reactor = other; }, (c) => { c.order.witness.executor = other; }, (c) => { c.order.witness.exchange.adapter = other; },
    (c) => { c.domain.chainId = 1; }, (c) => { c.domain.version = "2"; }, (c) => { c.primaryType = "X"; }, (c) => { delete c.order; }]) assert.equal(cfg(f), false, String(f));
});
test("the chain decides what happened to an order, the service only fills the gaps", () => {
  const now = Math.floor(Date.now() / 1000), MAX = 2n ** 256n - 1n;
  const o = (days, status, spent, chunks) => { const x = A.norm({ order: order({ start: now, deadline: now + days * 86400 }), metadata: { status, chunks } }); x.spent = spent; return A.stateOf(x); };
  assert.equal(o(3, "pending", 0n), "open"); assert.equal(o(3, "pending", MAX), "cancelled", "cancelled on chain, service still behind"); assert.equal(o(3, "failed", 0n), "open", "a service word alone never closes an order");
  assert.equal(o(3, "pending", 10n ** 18n), "filled"); assert.equal(o(3, "completed", null), "filled"); assert.equal(o(3, "cancelled", null), "cancelled"); assert.equal(o(3, "cancelled", 0n), "open", "the chain says it can still sell"); assert.equal(o(-1, "pending", 0n), "expired"); assert.equal(o(-1, "failed", null), "expired");
  assert.equal(o(3, "pending", 0n, [{ status: "success", outAmount: "5" }]), "filled"); assert.equal(A.norm({ order: order({ chainId: 4663 }) }), null, "another network's order is not listed here"); assert.equal(A.norm({ order: order({ owner: USDC }) }), null); assert.equal(A.norm({}), null);
});

const sig = "0x" + "ab".repeat(65), good = (f) => { const b = { order: order(), signature: sig }; if (f) f(b); return b; };
test("the relay takes the page's order, field by field, and nothing else", () => {
  const c = orbsOrder(good((b) => { b.extra = 1; b.order.evil = 1; b.order.witness.evil = 1; b.order.witness.output.evil = 1; }), NOW);
  assert.deepEqual(c, { signature: sig, status: "pending", order: order() }, "same order, extras gone"); assert.ok(orbsOrder(good((b) => { b.order = order({ chainId: 4663, buyToken: ZERO, upper: 0n }); }), NOW), "Robinhood Chain, native ETH out");
  const x = "0x" + "11".repeat(20), w = (k, v) => (b) => { b.order.witness[k] = v; }, i = (k, v) => (b) => { b.order.witness.input[k] = v; }, u = (k, v) => (b) => { b.order.witness.output[k] = v; }, e = (k, v) => (b) => { b.order.witness.exchange[k] = v; }, o = (k, v) => (b) => { b.order[k] = v; };
  for (const [n, f] of Object.entries({ "short signature": (b) => { b.signature = "0x12"; }, "no signature": (b) => { delete b.signature; }, spender: o("spender", x), reactor: w("reactor", x), executor: w("executor", x), adapter: e("adapter", x), referrer: e("ref", x), share: e("share", 10), "extra data": e("data", "0x12"),
    "another receiver": u("recipient", x), "no floor": u("limit", "0"), "no trigger": (b) => { b.order.witness.output.triggerLower = b.order.witness.output.triggerUpper = "0"; }, "stop above target": u("triggerLower", "2000000001"), "other chain": w("chainid", 1), "chain as text": w("chainid", "8453"), "several sales": w("epoch", 60), exclusivity: w("exclusivity", 5),
    "slippage over the limit": w("slippage", 5001), "slippage as text": w("slippage", "1000"), freshness: w("freshness", 0), "partial amount": i("amount", "1"), "permit amount": (b) => { b.order.permitted.amount = "2"; }, "permit token": (b) => { b.order.permitted.token = x; }, nonce: w("nonce", "7"), deadline: w("deadline", String(NOW + 5)), "same token": u("token", WETH),
    negative: i("amount", "-1"), hex: u("limit", "0x10"), "too big": u("limit", String(2n ** 256n)), "no witness": (b) => { delete b.order.witness; }, "not an object": (b) => { b.order = []; }, "started long ago": (b) => { b.order = order({ start: NOW - 7200 }); }, expired: (b) => { b.order = order({ deadline: NOW - 1 }); }, "too long": (b) => { b.order = order({ deadline: NOW + 40 * 86400 }); } }))
    assert.equal(orbsOrder(good(f), NOW), null, n);
  for (const b of [null, undefined, [], "x", {}, { order: null }]) assert.equal(orbsOrder(b, NOW), null);
});
test("the relay sends no header of the visitor, never repeats, and never calls silence a refusal", async () => {
  const run = async (up, req = {}) => {
    const calls = [], deps = { nowS: NOW, rateOk: () => req.rate !== false, foreignSite: () => !!req.foreign, readJsonBody: async (r) => ({ body: await r.json() }), fetchImpl: async (u, o) => { calls.push([u, o]); const r = up(); if (r instanceof Error) throw r; return r; } };
    const r = await orbsNewRoute(new Request("https://zaexa.com/orbs/new", { method: req.method || "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9", cookie: "a=1", "user-agent": "UA" }, body: req.method === "GET" ? undefined : JSON.stringify(req.body || good()) }), deps);
    return { status: r.status, body: await r.json(), calls, cache: r.headers.get("cache-control") };
  }, J = (s, b) => () => new Response(JSON.stringify(b), { status: s }), h = "0x" + "cd".repeat(32);
  let r = await run(J(200, { success: true, orderHash: h })); assert.deepEqual([r.status, r.body, r.calls.length, r.cache], [200, { ok: true, hash: h }, 1, "no-store"]);
  assert.equal(r.calls[0][0], ORBS_NEW); // کلادفلر خودش آی‌پیِ کاربر را به مقصدِ بیرونی می‌چسباند؛ هر سه هدر باید صریحاً بازنویسی شده باشند
  assert.deepEqual(r.calls[0][1].headers, { "content-type": "application/json", accept: "application/json", "cf-connecting-ip": WORKER_IP, "x-real-ip": WORKER_IP, "x-forwarded-for": WORKER_IP }); assert.ok(!JSON.stringify(r.calls[0]).includes("203.0.113")); assert.deepEqual(JSON.parse(r.calls[0][1].body), { signature: sig, status: "pending", order: order() });
  r = await run(J(400, { success: false, message: "Insufficient\nbalance\u0007 " + "x".repeat(300) })); assert.equal(r.body.ok, false); assert.ok(/^Insufficient balance/.test(r.body.message) && r.body.message.length <= 160 && !/[\n\u0007]/.test(r.body.message));
  r = await run(J(429, {})); assert.equal(r.body.ok, false);
  for (const [n, up] of [["500", J(500, { success: false, message: "x" })], ["html", () => new Response("<html>", { status: 502 })], ["200 without a verdict", J(200, {})], ["network", () => new Error("reset")]]) { r = await run(up); assert.deepEqual([r.status, r.body, r.calls.length], [502, { ok: null }, 1], n); }
  for (const [n, req, code] of [["another site", { foreign: true }, 403], ["too many", { rate: false }, 429], ["GET", { method: "GET" }, 405], ["bad order", { body: { order: {}, signature: sig } }, 400]]) { r = await run(J(200, { success: true, orderHash: h }), req); assert.deepEqual([r.status, r.body.ok, r.calls.length], [code, false, 0], n); }
});
