/* bot/rules.test.mjs — قاعده‌های ربات: همه‌ی «نه»ها. بی‌شبکه و بی‌وابستگی. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRules, newState, isDue, priceOk, farAway, priceOf, capHit, recordTrade, tokensOf } from "./rules.mjs";

const H = 3600000, base = { name: "r", pair: "WETH/USDC", side: "buy", amount: "20", priceBelow: "2000" };
const one = (r = {}, top = {}) => parseRules({ rules: [{ ...base, ...r }], ...top });
const rule = (r) => { const p = one(r); assert.ok(p.ok, p.errors.join()); return p.config.rules[0]; };

test("the example file is valid", () => {
  const p = parseRules(JSON.parse(readFileSync(new URL("./rules.example.json", import.meta.url), "utf8"))); assert.deepEqual(p.errors, []); assert.equal(p.config.rules.length, 3); assert.equal(p.config.exit, "require");
});
test("a rule that could trade without limit is refused", () => {
  assert.match(one({ priceBelow: undefined }).errors.join(), /every check/);
  for (const bad of [{ priceBellow: "1" }, { amount: "0" }, { amount: "-5" }, { amount: "1e9" }, { amount: "" }, { side: "BUY" }, { pair: "WETH" }, { pair: "WETH/WETH" }, { pair: "a/b/c" }, { name: "" }, { priceBelow: "cheap" }, { maxTimes: 0 }, { cooldownMinutes: "0" }, { priceAbove: "3000" }])
    assert.equal(one(bad).ok, false, JSON.stringify(bad));
  for (const bad of [{ slippagePct: 0 }, { slippagePct: 90 }, { slippagePct: "1" }, { exit: "maybe" }, { chain: "solana" }, { checkEverySeconds: 1 }, { maxTradesPerDay: 0 }, { maxSpendPerDay: { USDC: "lots" } }, { maxSpendPerDay: [] }, { keepEth: "-1" }, { live: true }])
    assert.equal(one({}, bad).ok, false, JSON.stringify(bad));
  for (const bad of [null, [], "x", {}, { rules: [] }, { rules: {} }, { rules: [null] }]) assert.equal(parseRules(bad).ok, false);
  assert.match(parseRules({ rules: [base, base] }).errors.join(), /used twice/);
});
test("buy spends the quote token, sell spends the base token, price reads the same way", () => {
  assert.deepEqual(tokensOf(rule()), { tokenIn: "USDC", tokenOut: "WETH" }); assert.deepEqual(tokensOf(rule({ side: "sell" })), { tokenIn: "WETH", tokenOut: "USDC" });
  assert.equal(priceOf(rule(), { inPerOut: 1600, outPerIn: 1 / 1600 }), 1600); assert.equal(priceOf(rule({ side: "sell" }), { inPerOut: 1 / 1590, outPerIn: 1590 }), 1590);
});
test("price conditions; an unknown price never fires", () => {
  const b = rule(), a = rule({ side: "sell", priceBelow: undefined, priceAbove: "2500" }), band = rule({ priceBelow: "2000", priceAbove: "1500" });
  assert.deepEqual([1999, 2000, 2000.01].map((p) => priceOk(b, p)), [true, true, false]); assert.deepEqual([2499, 2500, 9e9].map((p) => priceOk(a, p)), [false, true, true]);
  assert.deepEqual([1499, 1500, 1800, 2001].map((p) => priceOk(band, p)), [false, true, true, false]);
  for (const x of [NaN, Infinity, 0, -1, undefined, null, "1800"]) assert.equal(priceOk(b, x), false, String(x));
});
test("the cheap price check only skips when the price is clearly away", () => {
  const b = rule(), a = rule({ side: "sell", priceBelow: undefined, priceAbove: "2500" });
  assert.deepEqual([1900, 2000, 2029, 2031].map((p) => farAway(b, p)), [false, false, false, true]); assert.deepEqual([2600, 2500, 2464, 2462].map((p) => farAway(a, p)), [false, false, false, true]);
  for (const x of [NaN, 0, undefined]) assert.equal(farAway(b, x), false, "no price: ask properly"); assert.equal(farAway(rule({ priceBelow: undefined, everyHours: 1 }), 5), false);
});
test("rest time, schedule and maxTimes", () => {
  let s = newState(); const r = rule({ cooldownMinutes: 30 }), t0 = 1e12; assert.equal(isDue(r, s, t0).due, true); s = recordTrade(s, r, t0);
  assert.equal(isDue(r, s, t0 + H / 2 - 1).due, false); assert.equal(isDue(r, s, t0 + H / 2).due, true);
  const w = rule({ priceBelow: undefined, everyHours: 168, cooldownMinutes: 1 }), s2 = recordTrade(newState(), w, t0); assert.equal(isDue(w, newState(), t0).due, true); assert.equal(isDue(w, s2, t0 + 167 * H).due, false); assert.equal(isDue(w, s2, t0 + 168 * H).due, true);
  assert.equal(isDue(rule({ maxTimes: 1, cooldownMinutes: 1 }), s, t0 + 99 * H).due, false);
});
test("limits look back 24 hours, not at the calendar day", () => {
  const p = parseRules({ rules: [base, { ...base, name: "s", side: "sell", amount: "1", priceBelow: undefined, priceAbove: "1" }], maxTradesPerDay: 3, maxSpendPerDay: { usdc: "50" } }).config, [b, s] = p.rules, t0 = 1e12;
  let st = recordTrade(recordTrade(newState(), b, t0), b, t0 + H); assert.match(capHit(p, st, b, t0 + 2 * H), /50 USDC/); assert.equal(capHit(p, st, s, t0 + 2 * H), null);
  assert.equal(capHit(p, st, b, t0 + 24 * H), null, "the first trade is a day old now"); st = recordTrade(st, s, t0 + 2 * H); assert.match(capHit(p, st, s, t0 + 3 * H), /3 trades/);
  assert.equal(recordTrade(st, b, t0 + 40 * H).trades.length, 1, "old trades leave the file");
});
