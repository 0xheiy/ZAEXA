/* =====================================================================
   bot/parity.test.mjs — جدولِ ربات با جدولِ صفحه یکی است
   =====================================================================
   منبعِ حقیقت web/index.html است. این‌جا تکه‌ی واقعیِ همان فایل در vm اجرا می‌شود، نه کپیِ دستیِ آن؛
   پس صرافی، روتر، سطحِ کارمزد یا توکنی که فقط در یکی عوض شود همین‌جا قرمز است. هیچ وابستگی و شبکه‌ای ندارد. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CHAINS, KIND } from "./chains.mjs";

const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const cut = (a, b) => { const i = html.indexOf(a); assert.ok(i >= 0 && html.indexOf(a, i + 1) < 0, `"${a}" must be in the page exactly once`); return html.slice(i, html.indexOf(b, i) + b.length).replace(/^const /, "var "); };
const c = { location: { protocol: "file:" } }; vm.createContext(c);
const run = (s) => vm.runInContext(s, c);
run(cut("const KIND=", ";")); run(cut("const CHAIN={", "\n};")); run(cut("const CHAIN_RH={", "\n};")); run(cut("const DEXES=[", "\n];"));
const page = { base: { chain: c.CHAIN, dexes: c.DEXES }, robinhood: { chain: c.CHAIN_RH } };
run("CHAIN=CHAIN_RH;"); run(cut("const RH_DEXES=[", "\n];")); page.robinhood.dexes = c.RH_DEXES;
run(cut("const STK_RH=[", "\n];")); run(cut("const GT_DEX_TO_DEX=", ";")); run(cut("const GT_DEX_TO_DEX_RH=", ";"));
run(`var WETH_ADDR="${CHAINS.base.weth}";`); run(cut("const BASE_TOKENS=[", "\n];"));
run(`WETH_ADDR="${CHAINS.robinhood.weth}";`); run(cut("const RH_TOKENS=[", "\n];"));
const plain = (x) => JSON.parse(JSON.stringify(x)), low = (x) => String(x || "").toLowerCase();

test("contract step kinds are the same numbers", () => assert.deepEqual({ ...KIND }, plain(c.KIND)));

for (const key of ["base", "robinhood"]) {
  const bot = CHAINS[key], p = page[key];
  test(`${key}: contract, v4 and network addresses`, () => {
    assert.equal(bot.id, Number(p.chain.id));
    for (const [mine, theirs] of [["executor", "executor"], ["multicall3", "multicall3"], ["v4Adapter", "v4Adapter"], ["v4Quoter", "v4Quoter"]])
      assert.equal(low(bot[mine]), low(p.chain[theirs]), mine);
    assert.equal(bot.reference, p.chain.reference);
    assert.deepEqual(bot.commonMids, plain(p.chain.commonMids || []));
  });
  test(`${key}: every exchange, with the same router, quoter and tiers`, () => {
    assert.deepEqual(bot.dexes.map((d) => d.id), plain(p.dexes.map((d) => d.id)));
    p.dexes.forEach((d, i) => { for (const k of ["name", "kind", "router", "factory", "quoter", "metaquoter", "poolImpl", "feeTiers", "tickSpacings", "stableModes"]) {
      if (d.kind === KIND.V4 && ["router", "factory", "quoter"].includes(k)) continue; // ربات v4 را از خودِ آداپتر و کوترِ شبکه می‌خواند
      assert.deepEqual(bot.dexes[i][k], d[k] === undefined ? undefined : plain(d[k]), `${d.id}.${k}`);
    } });
  });
}
test("GeckoTerminal exchange names", () => { assert.deepEqual({ ...CHAINS.base.gtDex }, plain(c.GT_DEX_TO_DEX)); assert.deepEqual({ ...CHAINS.robinhood.gtDex }, plain(c.GT_DEX_TO_DEX_RH)); });
test("named tokens", () => {
  const map = (a) => Object.fromEntries(a.map((t) => [t.symbol || t.sym, t.address]).filter(([, a2]) => a2 !== "NATIVE"));
  assert.deepEqual({ ...CHAINS.base.tokens }, map(plain(c.BASE_TOKENS)));
  assert.deepEqual({ ...CHAINS.robinhood.tokens }, { ...map(plain(c.RH_TOKENS)), ...map(plain(c.STK_RH)) });
  assert.equal(CHAINS.base.weth, CHAINS.base.tokens.WETH); assert.equal(CHAINS.robinhood.weth, CHAINS.robinhood.tokens.WETH);
});
test("Base trades carry the same attribution bytes as the site", () => {
  const m = html.match(/["'](?:0x)?(62635f[0-9a-f]+)["']/g); assert.ok(m && m.length, "the page has a builder code");
  assert.ok(m.some((x) => x.replace(/["']|0x/g, "") === CHAINS.base.dataSuffix)); assert.equal(CHAINS.robinhood.dataSuffix, "");
});
test("the contract functions the bot calls exist, with the same shape", () => {
  const sol = readFileSync(new URL("../contracts/src/SwapExecutor.sol", import.meta.url), "utf8"), engine = readFileSync(new URL("./zaexa.mjs", import.meta.url), "utf8");
  const step = sol.slice(sol.indexOf("struct SwapStep"), sol.indexOf("}", sol.indexOf("struct SwapStep"))).match(/^\s+(uint8|address|uint24|bool|int24)\s+\w+/gm).map((x) => x.trim().split(/\s+/).join(" ")).join(",");
  assert.ok(engine.includes(`((${step})[] steps,uint256 amountIn)[] parts`), step);
  assert.match(engine, /event Swapped\(address indexed user,address indexed tokenIn,address indexed tokenOut,uint256 amountIn,uint256 amountOut,uint256 fee,address feeToken\)/);
});
