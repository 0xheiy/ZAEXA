/* =====================================================================
   web/test/limit.test.mjs — سفارشِ لیمیت: آن‌چه امضا می‌شود و حسابِ قیمت
   =====================================================================
   عددهای طلایی از بیرونِ این مخزن آمده‌اند تا کد خودش را تأیید نکند:
     • domain separatorِ هر دو شبکه از خودِ قراردادِ تسویه روی زنجیره خوانده شده (۲۶ دسامبر ۲۰۲۶)
     • هشِ appData، سفارش، UID و لغو از بسته‌ی رسمیِ ‎@cowprotocol/cow-sdk 10.0.4
   فایلِ واقعی در vm اجرا می‌شود؛ شبکه و کیف ندارد. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const web = new URL("../", import.meta.url), names = readdirSync(web).filter((n) => /^limit\..*\.js$/.test(n));
const src = readFileSync(new URL(names[0], web), "utf8"), html = readFileSync(new URL("index.html", web), "utf8");
const m = { exports: {} }; new Function("module", "exports", readFileSync(new URL(readdirSync(web).find((n) => /^ethers\.umd\.min\..*\.js$/.test(n)), web), "utf8"))(m, m.exports);
const E = m.exports, WETH = "0x4200000000000000000000000000000000000006", USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const ctx = { window: {}, WETH_ADDR: WETH }; vm.createContext(ctx); vm.runInContext(src, ctx);
const L = ctx.window.ZxLimit.test, plainObj = (x) => JSON.parse(JSON.stringify(x));
const usdc = { symbol: "USDC", address: USDC, decimals: 6, stable: true }, eth = { symbol: "ETH", native: true, address: "NATIVE", decimals: 18 }, tok = { symbol: "TOK", address: "0x" + "77".repeat(20), decimals: 18 };

test("one limit file, its name is its own hash, and the page asks for exactly that file", () => {
  assert.equal(names.length, 1); assert.equal(names[0], `limit.${createHash("sha256").update(src).digest("hex").slice(0, 8)}.js`);
  assert.ok(html.includes(`const LIMIT_SRC="/${names[0]}";`));
});
test("the signed order is the one CoW expects", () => {
  assert.equal(E.id(L.APP_DATA), L.APP_HASH, "appData hash"); assert.equal(L.APP_HASH, "0x9efb237f6fa67a3f1738480a7f7ba2396f592e84c626d63f06ac75c74c9a3d82");
  const owner = "0x17c5185167401eD00cF5F5b2fc97D9BBfDb7D025";
  const order = plainObj(L.orderOf({ owner, sellToken: USDC, buyToken: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", sellAmount: 20000000n, buyAmount: 13333333333333333n, validTo: 1798900000 }));
  const t = plainObj(L.typedOrder(8453, order)), types = (x) => { const { EIP712Domain, ...rest } = x.types; assert.equal(EIP712Domain.map((f) => f.name + ":" + f.type).join(), "name:string,version:string,chainId:uint256,verifyingContract:address"); return rest; };
  assert.equal(E.TypedDataEncoder.hashDomain(t.domain), "0xd72ffa789b6fae41254d0b5a13e6e1e92ed947ec6a251edf1cf0b6c02c257b4b", "Base domain, read on chain");
  assert.equal(E.TypedDataEncoder.hashDomain(plainObj(L.typedOrder(4663, order)).domain), "0x83b6480345d102049324d0fb06ab167a486c46172b27b0c15059932ef74ce29c", "Robinhood Chain domain, read on chain");
  assert.equal(E.TypedDataEncoder.hash(t.domain, types(t), t.message), "0xf6e3d21ed01466e5db7e79be78f9dc78b1d098b66037b3f98e6f7cc86a5e4515", "digest from the official package");
  assert.equal(t.primaryType, "Order"); assert.equal(order.receiver, owner, "the tokens come back to the signer"); assert.equal(order.feeAmount, "0"); assert.equal(order.partiallyFillable, false);
  const c = plainObj(L.typedCancel(8453, ["0xf6e3d21ed01466e5db7e79be78f9dc78b1d098b66037b3f98e6f7cc86a5e451517c5185167401ed00cf5f5b2fc97d9bbfdb7d0256b390920"]));
  assert.equal(E.TypedDataEncoder.hash(c.domain, types(c), c.message), "0x852361442dcbd7517ce084af531c0c0f405056fcd8b1b3220016d6928f515751", "cancel digest from the official package");
  assert.equal(L.SETTLEMENT, "0x9008D19f58AAbD9eD0D60971565AA8510560ab41"); assert.equal(L.RELAYER, "0xC92E8bdf79f0507f65a392b0ab4667716BFE0110");
});
test("signatures: 0/1 becomes 27/28, anything that is not 65 bytes is refused", () => {
  const b = "0x" + "ab".repeat(64); assert.equal(L.normSig(b + "00"), b + "1b"); assert.equal(L.normSig(b + "01"), b + "1c"); assert.equal(L.normSig(b + "1c"), b + "1c");
  for (const x of [b, b + "1b00", "0x", null, undefined, "", "0x" + "zz".repeat(65)]) assert.equal(L.normSig(x), null, String(x).slice(0, 12));
});
test("typed prices", () => {
  assert.equal(L.parsePx("1850.5"), 18505n * 10n ** 29n); assert.equal(L.parsePx(".5"), 5n * 10n ** 29n); assert.equal(L.parsePx("3."), 3n * 10n ** 30n);
  for (const x of ["", "0", "0.0", "-1", "1e3", "1,5", "abc", "1.2.3", null, undefined, "."]) assert.equal(L.parsePx(x), null, String(x));
});
test("buying reads as pay token per token, selling the other way round", () => {
  assert.equal(L.isBuy(usdc, eth), true); assert.equal(L.isBuy(eth, usdc), false); assert.equal(L.isBuy(eth, tok), true); assert.equal(L.isBuy(tok, eth), false); assert.equal(L.isBuy(tok, usdc), false); assert.equal(L.isBuy(usdc, tok), true);
  assert.equal(L.outFor(20000000n, L.parsePx("2000"), true, 6, 18), 10n ** 16n, "20 USDC at 2,000 = 0.01 ETH"); assert.equal(L.outFor(10n ** 16n, L.parsePx("2000"), false, 18, 6), 20000000n, "0.01 ETH at 2,000 = 20 USDC");
});
test("amount and price give each other back, for tiny and huge tokens too", () => {
  for (const cost of [true, false]) for (const [a, b] of [[6, 18], [18, 6], [18, 18], [8, 6], [0, 18]]) for (const px of ["0.000000000001234", "0.5", "1", "1850.123456", "987654321.5"]) for (const units of [1n, 12345n, 10n ** 9n]) {
    const p = L.parsePx(px), inn = units * 10n ** BigInt(a), out = L.outFor(inn, p, cost, a, b); if (out < 10n ** 6n) continue;
    const back = Number(L.pxFor(inn, out, cost, a, b)) / Number(p); assert.ok(Math.abs(back - 1) < 1e-5, `${cost} ${a}/${b} ${px}: ${back}`);
    const need = L.inFor(out, p, cost, a, b); assert.ok(need <= inn && L.outFor(need, p, cost, a, b) >= out - 1n, "paying what it asks gives at least what was typed");
  }
});
test("numbers are always plain and never rounded away", () => {
  assert.equal(L.plain(1909.8123), "1909.81"); assert.equal(L.plain(0.00000000123456789), "0.00000000123457"); assert.equal(L.plain(1234567.89), "1234568"); assert.equal(L.plain(2000), "2000"); assert.equal(L.show(1909.8123), "1,909.81"); assert.equal(L.show(0.5), "0.5");
  for (const x of [1e-12, 3.3e-7, 1, 99999, 1e15]) { assert.ok(!/e/i.test(L.plain(x))); assert.ok(Math.abs(Number(L.plain(x)) / x - 1) < 1e-5, String(x)); }
  for (const x of [0, -1, NaN, Infinity]) assert.equal(L.plain(x), "");
});
test("worse than the market is negative, whichever side it is on", () => {
  const rate = 1e18 / (2000 * 1e6); // خریدِ اتر با ۲۰۰۰ دلار: واحدِ خامِ دریافتی بر پرداختی
  assert.ok(L.edge(L.outFor(20000000n, L.parsePx("1800"), true, 6, 18), 20000000n, rate) > 0.1); assert.ok(L.edge(L.outFor(20000000n, L.parsePx("20000"), true, 6, 18), 20000000n, rate) < -0.89);
  assert.ok(L.edge(L.outFor(10n ** 16n, L.parsePx("200"), false, 18, 6), 10n ** 16n, 1 / rate) < -0.89);
});
