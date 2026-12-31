/* =====================================================================
   bot/e2e/run.mjs — ربات، سرتاسر، روی زنجیره‌ی محلی (anvil) با همان SwapExecutorِ واقعی
   =====================================================================
   پیش‌نیاز: anvil و solc 0.8.33 (متغیرهای ANVIL و SOLC مسیر می‌گیرند).   node bot/e2e/run.mjs
   هیچ درخواستی از این کامپیوتر بیرون نمی‌رود: fetch هم این‌جا بسته و شمرده می‌شود.
   هر آزمون شماره دارد؛ خطِ آخر تعداد را می‌گوید تا کم‌شدنِ بی‌صدای پوشش دیده شود. */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { fileURLToPath } from "node:url";
import * as E from "ethers";
import { CHAINS } from "../chains.mjs";
import { createZaexa, ZaexaError } from "../zaexa.mjs";
import { parseRules, newState } from "../rules.mjs";
import { runRules } from "../cli.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "../..");
const ONLY = process.env.ONLY || "";
let n = 0, bad = 0; const cleanup = [];
const ok = (c, m, more = "") => { n++; if (!c) bad++; console.log(`${c ? "PASS" : "FAIL"}  ${m}${c ? "" : "  " + more}`); };
const code = async (p) => { try { await p; return "no error"; } catch (e) { return e instanceof ZaexaError ? e.code : "RAW " + e.message; } };

// ---------- ساخت ----------
const out = JSON.parse(execFileSync(process.env.SOLC || "solc", ["--combined-json", "abi,bin", "--optimize", "--evm-version", "cancun", "--base-path", repo,
  "contracts/src/SwapExecutor.sol", "bot/e2e/Sim.sol"], { cwd: repo, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] })).contracts;
const art = (name) => { const k = Object.keys(out).find((x) => x.endsWith(":" + name)); return { abi: out[k].abi, bin: out[k].bin }; };
const port = 18545 + Math.floor(Math.random() * 2000), url = `http://127.0.0.1:${port}`;
const node = spawn(process.env.ANVIL || "anvil", ["--port", String(port), "--chain-id", "8453", "--silent"], { stdio: "ignore" });
cleanup.push(() => node.kill());
process.on("exit", () => cleanup.forEach((f) => { try { f(); } catch { /* رفته */ } }));
const rpc = new E.JsonRpcProvider(url, 8453, { staticNetwork: true, cacheTimeout: -1 });
for (let i = 0; ; i++) { try { await rpc.send("eth_chainId", []); break; } catch { if (i > 100) throw new Error("anvil did not start"); await new Promise((r) => setTimeout(r, 100)); } }
const boss = E.HDNodeWallet.fromPhrase("test test test test test test test test test test test junk").connect(rpc);
const deploy = async (name, ...args) => { const a = art(name), c = await new E.ContractFactory(a.abi, a.bin, boss).deploy(...args); await c.waitForDeployment(); return c; };
const tx = async (p) => (await p).wait();

const weth = await deploy("SimWETH"), usdc = await deploy("SimToken", "USDC", 6), tok = await deploy("SimToken", "TOK", 18), trap = await deploy("SimToken", "TRAP", 18),
  deaf = await deploy("SimToken", "DEAF", 18), far = await deploy("SimToken", "FAR", 18), tax = await deploy("SimToken", "TAX", 18), v2 = await deploy("SimDex"), v3 = await deploy("SimDex"), mc = await deploy("SimMulticall");
const A = async (c) => c.getAddress(), bossAddr = await boss.getAddress();
const ex = await deploy("SwapExecutor", bossAddr, bossAddr, 0, await A(weth), [await A(usdc)]);
await tx(ex.setRoutersAllowed([await A(v2), await A(v3)], true));
const E18 = 10n ** 18n, e = (x) => BigInt(Math.round(x * 1e6)) * 10n ** 12n, u = (x) => BigInt(Math.round(x * 1e6));
await tx(weth.deposit({ value: 3000n * E18 }));
for (const d of [v2, v3]) {
  await tx(weth.transfer(await A(d), 1500n * E18)); await tx(usdc.mint(await A(d), u(5e6)));
  for (const t of [tok, trap, deaf, far, tax]) await tx(t.mint(await A(d), 10n ** 27n));
}
const pools = async () => {
  await tx(v2.setPool(await A(weth), await A(usdc), 3000, 200n * E18, u(320000)));
  await tx(v3.setPool(await A(weth), await A(usdc), 500, 500n * E18, u(800500)));
  await tx(v2.setPool(await A(weth), await A(tok), 3000, 60n * E18, 600000n * E18));
  await tx(v3.setPool(await A(weth), await A(tok), 3000, 50n * E18, 500000n * E18));
  await tx(v2.setPool(await A(weth), await A(trap), 3000, 50n * E18, 500000n * E18));
  await tx(v2.setPool(await A(weth), await A(deaf), 3000, 50n * E18, 500000n * E18));
  await tx(v2.setPool(await A(usdc), await A(far), 3000, u(200000), 500000n * E18));
  await tx(v3.setPool(await A(weth), await A(tax), 3000, 90n * E18, 900000n * E18)); await tx(v2.setPool(await A(weth), await A(tax), 3000, 50n * E18, 490000n * E18));
};
await pools(); await tx(trap.setTrap(await A(v2))); await tx(v2.setDeaf(await A(deaf), true)); await tx(v3.setStrict(true)); await tx(tax.setTax(1000));

const chainConfig = { multicall3: await A(mc), executor: await A(ex), weth: await A(weth), v4KeysUrl: null, v4PositionManager: null, rpcs: [url],
  tokens: { WETH: await A(weth), USDC: await A(usdc), TOK: await A(tok) }, gtDex: {}, dexes: [
    { id: "v3", name: "SimV3", kind: 1, router: await A(v3), factory: E.ZeroAddress, quoter: await A(v3), feeTiers: [500, 3000] },
    { id: "v2", name: "SimV2", kind: 0, router: await A(v2), factory: E.ZeroAddress },
    { id: "off", name: "NotAllowed", kind: 0, router: await A(mc), factory: E.ZeroAddress }] };
const outside = []; globalThis.fetch = async (x) => { outside.push(String(x)); throw new Error("fetch failed"); };
const fresh = async (eth = 10) => { const w = E.Wallet.createRandom(); await tx(boss.sendTransaction({ to: w.address, value: e(eth) })); return w; };
const open = (w, o = {}) => createZaexa({ chain: "base", chainConfig, privateKey: w && w.privateKey, rpc: url, ...o });
const T = async (name, f) => { if (ONLY && !name.includes(ONLY)) return; console.log("\n== " + name); try { await f(); } catch (x) { ok(false, "ran to the end", x.stack); } };
const quiet = () => {};

await T("a token whose only pool is with another token", async () => {
  // GeckoTerminal این‌جا بسته است (fetch پرتاب می‌کند): مثلِ خودِ صفحه، ضدجفت‌های رایجِ شبکه از زنجیره پرسیده می‌شوند
  const side = await deploy("SimToken", "SIDE", 18), addr = await A(side); await tx(side.mint(await A(v2), 10n ** 27n)); await tx(v2.setPool(await A(tok), addr, 3000, 100000n * E18, 200000n * E18));
  const with_ = (list) => open(null, { chainConfig: { ...chainConfig, commonMids: list } }), ask = { tokenIn: "ETH", tokenOut: addr, amountIn: "0.1" };
  ok(await code((await with_([])).quote(ask)) === "NO_ROUTE", "with no counter token to try there is no route");
  const q = await (await with_(["TOK"])).quote(ask);
  ok(q.route[0].path.join(">") === "WETH>TOK>SIDE" && q.amountOut > 0n, "the network's usual counter token is tried when GeckoTerminal does not answer", JSON.stringify(q.route));
  ok((await code((await with_(["NOPE", "TOK"])).quote(ask))) === "no error", "a counter token this network does not have is skipped");
  const back = await (await with_(["TOK"])).quote({ tokenIn: addr, tokenOut: "ETH", amountIn: "100" }); ok(back.route[0].path.join(">") === "SIDE>TOK>WETH", "and on the way back", JSON.stringify(back.route));
});
await T("setup and prices", async () => {
  const z = await open();
  ok(z.enabled.map((d) => d.id).join() === "v3,v2", "only exchanges the contract allows are used", z.enabled.map((d) => d.id).join());
  const q = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" });
  const one = await v2.amountOut(await A(weth), await A(tok), 3000, E18);
  ok(q.amountOut > one, "a split across two pools beats the best single pool", `${q.amountOut} vs ${one}`);
  ok(q.plan.parts.length === 2 && q.plan.parts.reduce((s, p) => s + p.amountIn, 0n) === E18, "the parts add up to exactly the amount");
  ok(q.minOut === (q.amountOut * 9900n) / 10000n, "1% slippage floor");
  const s = await z.quote({ tokenIn: "USDC", tokenOut: "TOK", amountIn: "100" });
  ok(s.route[0].path.join(">") === "USDC>WETH>TOK", "a token without a direct pool goes through WETH", JSON.stringify(s.route));
  ok(s.route[0].venues[0].startsWith("SimV3"), "each leg uses its own best pool");
  ok(s.impactPct >= 0 && s.impactPct < 1, "price impact is measured", String(s.impactPct));
  ok(Math.abs(s.inPerOut * s.outPerIn - 1) < 1e-9, "both price directions agree");
  ok((await code(z.quote({ tokenIn: "ETH", tokenOut: "0x" + "11".repeat(20), amountIn: "1" }))) === "CONFIG", "an address that is not a token is refused");
  ok((await code(z.quote({ tokenIn: "ETH", tokenOut: "PEPE", amountIn: "1" }))) === "CONFIG", "an unknown symbol is never guessed");
  for (const a of ["0", "-1", "1e3", "", "1.0000001", "abc"]) ok((await code(z.quote({ tokenIn: "USDC", tokenOut: "ETH", amountIn: a }))) === "CONFIG", `amount "${a}" is refused`);
  const lone = await deploy("SimToken", "LONE", 18);
  ok((await code(z.quote({ tokenIn: "ETH", tokenOut: await A(lone), amountIn: "1" }))) === "NO_ROUTE", "no pool anywhere is NO_ROUTE");
});

await T("exit check", async () => {
  const z = await open();
  const a = await z.exitCheck({ tokenOut: "TOK", amountIn: "0.1" });
  ok(a.state === "verified" && a.lossPct > 0.5 && a.lossPct < 1.5, "a sellable token is proven, with its real cost", JSON.stringify(a));
  const b = await z.exitCheck({ tokenOut: await A(trap), amountIn: "0.1" });
  ok(b.state === "blocked", "a token that cannot be sold is caught", JSON.stringify(b));
  const c = await z.exitCheck({ tokenOut: await A(deaf), amountIn: "0.1" });
  ok(c.state === "noexit", "no buyer for it: noexit", JSON.stringify(c));
  ok((await z.exitCheck({ tokenOut: "USDC", amountIn: "0.1" })).state === "skipped", "base assets are skipped");
  const f = await z.exitCheck({ tokenOut: await A(far), amountIn: "0.1" });
  ok(f.state === "verified" && f.lossPct > 0.5 && f.lossPct < 2, "a token reachable only through USDC (two hops each way) is proven too", JSON.stringify(f));
  const g = await z.exitCheck({ tokenOut: await A(tax), amountIn: "0.1" });
  ok(g.state === "verified" && g.lossPct > 25 && g.lossPct < 45, "a 10% transfer tax shows up as the real loss, and a pool that refuses taxed tokens does not make it 'blocked'", JSON.stringify(g));
  const d = await z.exitCheck({ tokenOut: "TOK", tokenIn: "USDC", amountIn: "160" });
  ok(d.state === "verified" && Math.abs(d.lossPct - a.lossPct) < 0.2, "paying with USDC tests the same size in ETH", JSON.stringify(d));
});

/* گرهِ واسط: برای رفتارهایی که anvil خودش ندارد (بدونِ state override، قطعی، پاسخِ گم‌شده) */
async function proxy(rule) {
  const srv = http.createServer((rq, rs) => {
    let body = ""; rq.on("data", (d) => { body += d; }); rq.on("end", async () => {
      const j = JSON.parse(body), r = await rule(j);
      if (r === "drop") return rq.socket.destroy();
      if (typeof r === "number") { rs.writeHead(r); return rs.end("no"); }
      rs.writeHead(200, { "content-type": "application/json" });
      if (r) return rs.end(JSON.stringify({ jsonrpc: "2.0", id: j.id, ...r }));
      try { rs.end(JSON.stringify({ jsonrpc: "2.0", id: j.id, result: await rpc.send(j.method, j.params) })); }
      catch (x) { rs.end(JSON.stringify({ jsonrpc: "2.0", id: j.id, error: (x.info && x.info.error) || { code: -32000, message: x.message } })); }
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); cleanup.push(() => srv.close());
  return `http://127.0.0.1:${srv.address().port}/secret-path-key`;
}

await T("a network that misbehaves is never read as a verdict", async () => {
  const noOverride = await proxy((j) => (j.method === "eth_call" && j.params.length > 2 ? { error: { code: -32602, message: "too many arguments, want at most 2" } } : null));
  const a = await (await open(null, { rpc: noOverride })).exitCheck({ tokenOut: await A(trap), amountIn: "0.1" });
  ok(a.state === "blocked", "an RPC without state override still proves it, from an address that really holds ETH", JSON.stringify(a));
  const poor = await proxy((j) => (j.method === "eth_call" && j.params[0].value ? { error: { code: -32000, message: "insufficient funds for gas * price + value: address 0x1 have 0 want 1" } } : null));
  const b = await (await open(null, { rpc: poor })).exitCheck({ tokenOut: "TOK", amountIn: "0.1" });
  ok(b.state === "estimated", "an RPC that cannot simulate gives an estimate, never a verdict", JSON.stringify(b));
  const both = await (await open(null, { rpc: [poor, url] })).exitCheck({ tokenOut: await A(trap), amountIn: "0.1" });
  ok(both.state === "blocked", "the next RPC is asked when the first cannot run it", JSON.stringify(both));
  const odd = await proxy((j) => (j.method === "eth_call" ? { error: { code: -32005, message: "daily quota used up" } } : null));
  ok((await (await open(null, { rpc: [odd, url] })).quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" })).amountOut > 0n, "an RPC that answers with its own error is skipped, not taken for a revert");
  ok((await code(open(null, { rpc: odd }))) === "NETWORK", "and when it is the only one, that is NETWORK");
  let cap = 0; const small = await proxy(async (j) => (j.method === "eth_call" && j.params[0].data.length > 3500 ? (cap++, { error: { code: -32000, message: "out of gas" } }) : null)), zs = await open(null, { rpc: small });
  ok((await zs.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" })).stats.rpcFailed === 0 && cap > 0, "a batch too big for the RPC is split until it fits", String(cap));
  const down = await proxy(() => 503), late = await proxy(() => 429);
  ok((await code(open(null, { rpc: [down, late] }))) === "NETWORK", "all RPCs down is NETWORK");
  const z = await open(null, { rpc: [down, url] });
  ok((await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" })).amountOut > 0n, "one RPC down: the other one answers");
  let cut = false; const dies = await proxy(() => (cut ? 503 : null)), z2 = await open(null, { rpc: dies });
  await z2.token("USDC"); await z2.token("TOK"); cut = true;
  ok((await code(z2.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" }))) === "NETWORK", "prices lost to the network are NETWORK, never NO_ROUTE");
  const x = await z2.exitCheck({ tokenOut: "TOK", amountIn: "0.1" });
  ok(x.state === "unknown", "an exit check without a network is unknown, never blocked", JSON.stringify(x));
  let msg = ""; try { await z2.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1" }); } catch (y) { msg = z2.redact(y.message + JSON.stringify(y.details, (k, v) => (typeof v === "bigint" ? String(v) : v))); }
  let self = ""; const chatty = await proxy((j) => (j.method === "eth_call" ? { error: { code: -32000, message: "invalid project at " + self } } : null)); self = chatty;
  let m2 = ""; try { await open(null, { rpc: chatty }); } catch (y) { m2 = y.message + JSON.stringify(y.details); }
  ok(!msg.includes("secret-path-key") && m2.includes("invalid project") && !m2.includes("secret-path-key"), "the RPC address never shows up in an error, even when the RPC repeats it", msg + m2);
  ok(z2.rpc.provider(dies)._getOption("cacheTimeout") === -1, "answers are not cached: a cached count once reused a transaction number");
});

await T("real swaps", async () => {
  await pools(); const w = await fresh(), z = await open(w);
  const q = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" });
  const seen = []; const r = await z.swap(q, { onSending: async (x) => { seen.push([x.hash, await rpc.getTransaction(x.hash)]); } });
  ok(r.status === "done" && r.exit.state === "verified", "ETH to token", JSON.stringify(r, (k, v) => (typeof v === "bigint" ? String(v) : v)));
  ok(seen.length === 1 && seen[0][0] === r.hash && seen[0][1] === null, "the hash is known before anything is broadcast");
  ok((await tok.balanceOf(w.address)) === r.amountOut && r.amountOut >= q.minOut, "what the contract reports is what arrived");
  const s = await z.quote({ tokenIn: "TOK", tokenOut: "ETH", amountIn: r.amountOut }), before = await rpc.getBalance(w.address), r2 = await z.swap(s);
  ok(r2.status === "done" && (await tok.balanceOf(w.address)) === 0n, "token back to ETH, the whole balance");
  ok((await rpc.getBalance(w.address)) > before && (await tok.allowance(w.address, await A(ex))) === 0n, "the approval was for this amount only and nothing is left of it");
  await tx(usdc.mint(w.address, u(500)));
  const r3 = await z.swap(await z.quote({ tokenIn: "USDC", tokenOut: "TOK", amountIn: "200" }));
  ok(r3.status === "done" && r3.amountOut === (await tok.balanceOf(w.address)), "USDC to token through WETH");
  const q4 = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.1" }); // قیمت کمی بد می‌شود ولی هنوز داخلِ لغزش است
  await tx(v2.setPool(await A(weth), await A(tok), 3000, 60n * E18, 597000n * E18)); await tx(v3.setPool(await A(weth), await A(tok), 3000, 50n * E18, 497500n * E18));
  const r4 = await z.swap(q4), floor = new E.Interface(art("SwapExecutor").abi).decodeFunctionData("executeSwap", (await rpc.getTransaction(r4.hash)).data)[3];
  ok(r4.status === "done" && r4.amountOut < q4.amountOut && floor === q4.minOut, "a slightly worse fresh price never lowers the floor the user agreed to", `${floor} ${q4.minOut}`);
  const sent = (await rpc.getTransaction(r3.hash)).data;
  ok(sent.endsWith(CHAINS.base.dataSuffix.replace(/^0x/, "")) && CHAINS.base.dataSuffix.length > 20, "the Zaexa attribution code is on the transaction");
});

await T("nothing is sent when it should not be", async () => {
  await pools(); const w = await fresh(2), z = await open(w), nonce = () => rpc.getTransactionCount(w.address, "pending"), n0 = await nonce();
  const qTrap = await z.quote({ tokenIn: "ETH", tokenOut: await A(trap), amountIn: "0.5" });
  ok((await code(z.swap(qTrap))) === "EXIT_BLOCKED", "a honeypot is refused");
  ok((await code(z.swap(await z.quote({ tokenIn: "ETH", tokenOut: await A(deaf), amountIn: "0.5" }), { exit: "warn" }))) === "EXIT_BLOCKED", "warn mode still refuses a token with no exit");
  ok((await code(z.swap(await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" }), { maxExitLossPct: 0.3 }))) === "EXIT_COST", "a round trip dearer than the limit is refused");
  ok((await code(z.swap(await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "2" })))) === "BALANCE", "more than the wallet has is refused");
  ok((await code(z.swap(await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "1.9999" })))) === "BALANCE", "the ETH kept for gas is not spent");
  const q = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" });
  await tx(v2.setPool(await A(weth), await A(tok), 3000, 60n * E18, 500000n * E18)); await tx(v3.setPool(await A(weth), await A(tok), 3000, 50n * E18, 400000n * E18));
  ok((await code(z.swap(q))) === "PRICE_MOVED", "a price that moved past the slippage is refused");
  await pools();
  const noSim = await proxy((j) => (j.method === "eth_call" && j.params[0].value ? { error: { code: -32000, message: "insufficient funds for gas * price + value" } } : null)), z3 = await open(w, { rpc: noSim });
  ok((await code(z3.swap(await z3.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.1" })))) === "EXIT_UNPROVEN", "an unproven exit is refused by default");
  ok((await code((await open(null)).swap(q))) === "CONFIG", "no key, no transaction");
  ok((await nonce()) === n0, "the wallet's transaction count did not change in any of these");
  ok((await z3.swap(await z3.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.1" }), { exit: "warn" })).status === "done", "warn mode accepts an estimate when asked to");
});

await T("a result that cannot be read is never repeated", async () => {
  await pools(); const w = await fresh(), z = await open(w), q = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" });
  await rpc.send("evm_setAutomine", [false]);
  z.waitReceipt = ((orig) => (h) => orig.call(z, h, 2500))(z.waitReceipt); // صبرِ واقعی دو دقیقه است؛ این‌جا کوتاه
  const r = await z.swap(q);
  ok(r.status === "unknown" && /^0x[0-9a-f]{64}$/.test(r.hash), "sent but not mined: unknown, with its hash");
  ok((await code(z.swap(q))) === "BUSY", "while it waits, a second one is refused");
  await rpc.send("evm_mine", []); await rpc.send("evm_setAutomine", [true]);
  ok((await z.settle({ hash: r.hash }, 2000)).status === "done", "later the same hash gives the real result");
  // جوابِ «فرستادم» گم می‌شود، ولی تراکنش واقعاً رفته است
  const swallow = await proxy(async (j) => { if (j.method !== "eth_sendRawTransaction") return null; await rpc.send(j.method, j.params); return "drop"; });
  const z2 = await open(w, { rpc: swallow }), had = await tok.balanceOf(w.address), r2 = await z2.swap(await z2.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" }));
  ok(r2.status === "done" && (await tok.balanceOf(w.address)) - had === r2.amountOut, "a lost reply to the broadcast is resolved by the hash, and bought once");
  const refuse = await proxy((j) => (j.method === "eth_sendRawTransaction" ? { error: { code: -32000, message: "insufficient funds for gas * price + value" } } : null)), z4 = await open(w, { rpc: [refuse, refuse] }), c0 = await rpc.getTransactionCount(w.address);
  ok((await code(z4.swap(await z4.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.1" })))) === "REFUSED" && (await rpc.getTransactionCount(w.address)) === c0, "every RPC answered no: that is a clear refusal, not an unknown");
  let first = true; const oddOne = await proxy((j) => { if (j.method !== "eth_sendRawTransaction" || !first) return null; first = false; return { error: { code: -32000, message: "nonce too low" } }; }), z5 = await open(w, { rpc: oddOne });
  z5.waitReceipt = ((orig) => (h) => orig.call(z5, h, 1500))(z5.waitReceipt);
  ok((await z5.swap(await z5.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.1" }))).status === "unknown", "'nonce too low' may mean it already went through: unknown");
  // کسی جلوتر قیمت را جابه‌جا می‌کند: تراکنش برمی‌گردد
  const q3 = await z.quote({ tokenIn: "ETH", tokenOut: "TOK", amountIn: "0.5" });
  await rpc.send("evm_setAutomine", [false]);
  const p = z.swap(q3, { onSending: async () => { await v2.setPool(await A(weth), await A(tok), 3000, 60n * E18, 100000n * E18, { maxPriorityFeePerGas: 50n * 10n ** 9n, maxFeePerGas: 90n * 10n ** 9n, gasLimit: 200000 }); await v3.setPool(await A(weth), await A(tok), 3000, 50n * E18, 100000n * E18, { maxPriorityFeePerGas: 50n * 10n ** 9n, maxFeePerGas: 90n * 10n ** 9n, gasLimit: 200000 }); setTimeout(() => rpc.send("evm_mine", []), 700); } });
  const r3 = await p; await rpc.send("evm_setAutomine", [true]);
  ok(r3.status === "reverted" && r3.amountOut === null, "front-run past the slippage: reverted, only gas is lost", r3.status);
});

await T("the rule bot", async () => {
  await pools(); const w = await fresh(), z = await open(w), dir = fs.mkdtempSync(path.join(os.tmpdir(), "zxbot-")), stateFile = path.join(dir, "r.state.json");
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const conf = (over, rule) => { const p = parseRules({ rules: [{ name: "dip", pair: "TOK/ETH", side: "buy", amount: "0.2", priceBelow: "0.00011", cooldownMinutes: 60, ...rule }], ...over }); if (!p.ok) throw new Error(p.errors.join()); return p.config; };
  const log = [], say = (o) => log.push(o), last = () => log[log.length - 1].event; let clock = Date.now(); const now = () => clock;
  const count = () => rpc.getTransactionCount(w.address), once = (c, o = {}) => runRules(z, c, { live: true, once: true, stateFile, say, now, sleep: quiet, ...o });
  await once(conf({}), { live: false });
  ok(last() === "dry-run" && (await count()) === 0 && !fs.existsSync(stateFile), "a dry run says what it would do and sends nothing", last());
  await once(conf({}, { priceBelow: "0.00005" })); ok(last() === "price" && (await count()) === 0, "above the asked price it waits");
  await once(conf({})); ok(last() === "trade" && (await count()) === 1, "at the price it buys", JSON.stringify(log[log.length - 1]));
  await once(conf({})); ok(last() === "waiting" && (await count()) === 1, "after a restart it remembers and rests");
  clock += 61 * 60000; await once(conf({ maxTradesPerDay: 1 })); ok(last() === "limit" && (await count()) === 1, "the daily trade limit holds across restarts");
  await once(conf({ maxSpendPerDay: { ETH: "0.3" } })); ok(last() === "limit" && (await count()) === 1, "the daily spend limit counts what was already spent");
  await once(conf({})); ok(last() === "trade" && (await count()) === 2, "after its rest it buys again");
  clock += 61 * 60000; await once(conf({}, { maxTimes: 2 })); ok(last() === "waiting" && (await count()) === 2, "maxTimes is final");
  const c3 = await count(); await once(conf({}, { name: "sell half", side: "sell", amount: "1000", priceBelow: undefined, priceAbove: "0.00009" }));
  ok(last() === "trade" && (await count()) === c3 + 2, "a sell rule approves and sells (two transactions)");
  await once(conf({}, { name: "trap", pair: `${await A(trap)}/ETH`, priceBelow: "1" })); ok(last() === "failed" && log[log.length - 1].code === "EXIT_BLOCKED", "a honeypot rule never trades", JSON.stringify(log[log.length - 1]));
  { let calls = 0, rounds = 0; const marks = [], counted = await proxy((j) => { if (j.method === "eth_call") calls++; return null; }), zc = await open(w, { rpc: counted });
    await runRules(zc, conf({}, { name: "far", priceBelow: "0.00001" }), { live: true, stateFile, say, now, sleep: async () => { clock += 60000; marks.push(calls); rounds++; }, stop: () => rounds >= 4 });
    ok(marks[0] >= 4 && marks[3] - marks[0] <= 6, "while the price is far away a check costs one or two requests, not a full search", marks.join()); }
  { let rounds = 0; const n0 = log.length; await runRules(z, conf({}, { name: "trap2", pair: `${await A(trap)}/ETH`, priceBelow: "1" }), { live: true, stateFile, say, now, sleep: async () => { clock += 1000; rounds++; }, stop: () => rounds >= 240 });
    ok(log.length - n0 === 1, "a rule that keeps failing rests ten minutes and does not flood the screen", String(log.length - n0)); }
  // برق می‌رود: فرستاده شده، رسید نیامده، برنامه می‌میرد
  z.waitReceipt = ((orig) => (h) => orig.call(z, h, 2000))(z.waitReceipt);
  await rpc.send("evm_setAutomine", [false]); const c4 = await count(), endless = conf({}, { name: "crash" });
  ok((await runRules(z, endless, { live: true, stateFile, say, now, sleep: quiet })) === "unknown", "an unreadable result stops the bot instead of looping");
  ok(JSON.parse(fs.readFileSync(stateFile, "utf8")).pending.rule === "crash", "the unfinished trade is on disk");
  await rpc.send("evm_mine", []); await rpc.send("evm_setAutomine", [true]);
  await once(endless); const st = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  ok((await count()) === c4 + 1 && st.pending === null && st.rules.crash.times === 1, "after a restart it finds that trade and does not repeat it", JSON.stringify(st.rules));
  fs.writeFileSync(stateFile, JSON.stringify({ ...st, pending: { rule: "crash", hash: "0x" + "ab".repeat(32), nonce: 0, at: clock } }));
  const c5 = await count(); ok((await runRules(z, endless, { live: true, stateFile, say, now, sleep: quiet })) === "unknown" && (await count()) === c5, "a trade it cannot find, with its number already used, stops the bot");
  clock += 61 * 60000; await once(endless, { clearPending: true }); ok(last() === "trade" && (await count()) === c5 + 1, "--clear-pending lets it go on after a person looked");
  const z6 = await open(w, { rpc: await proxy((j) => (j.method === "eth_sendRawTransaction" ? { error: { code: -32000, message: "gas limit too high" } } : null)) }); clock += 61 * 60000;
  await runRules(z6, endless, { live: true, once: true, stateFile, say, now, sleep: quiet }); ok(log[log.length - 1].code === "REFUSED" && JSON.parse(fs.readFileSync(stateFile, "utf8")).pending === null, "a refused trade leaves nothing pending");
  fs.writeFileSync(stateFile, "{ broken"); ok((await code(once(conf({})))) === "CONFIG", "a damaged state file stops the bot, it does not start from zero");
});

await T("the command line", async () => {
  await pools(); const w = await fresh(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "zxcli-")); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cfg = path.join(dir, "local.mjs"); // CLI همان است؛ فقط جدولِ زنجیره با زنجیره‌ی محلی عوض می‌شود
  fs.writeFileSync(cfg, `import {CHAINS} from ${JSON.stringify(path.join(here, "../chains.mjs"))}; Object.assign(CHAINS.base, ${JSON.stringify(chainConfig)}); globalThis.fetch=async()=>{throw new Error("fetch failed")};`);
  const run = (args, env = {}) => new Promise((r) => { const c = spawn(process.execPath, ["--import", cfg, path.join(here, "../cli.mjs"), ...args], { env: { PATH: process.env.PATH, ZAEXA_RPC: url, ...env } }); let t = ""; c.stdout.on("data", (d) => { t += d; }); c.stderr.on("data", (d) => { t += d; }); c.on("close", (k) => r({ k, t })); });
  const key = { ZAEXA_BOT_KEY: w.privateKey };
  let r = await run(["quote", "ETH", "TOK", "1", "--json"]); let j = JSON.parse(r.t);
  ok(r.k === 0 && Number(j.buy.amount) > 9000 && j.price.TOK_per_ETH > 9000, "quote --json is one clean JSON object", r.t);
  r = await run(["swap", "ETH", "TOK", "1"], key); ok(r.k === 0 && /Nothing was sent/.test(r.t) && (await rpc.getTransactionCount(w.address)) === 0, "swap without --live sends nothing", r.t);
  r = await run(["swap", "ETH", "TOK", "1", "--live"]); ok(r.k === 2 && /ZAEXA_BOT_KEY/.test(r.t), "swap --live without a key explains what is missing", r.t);
  r = await run(["swap", "ETH", "TOK", "1", "--live", "--json"], key); j = JSON.parse(r.t); ok(r.k === 0 && j.status === "done" && Number(j.received) > 9000, "swap --live trades", r.t);
  const kf = path.join(dir, "bot.key"); fs.writeFileSync(kf, w.privateKey + "\n"); r = await run(["balance", "TOK", "--json"], { ZAEXA_BOT_KEY_FILE: kf });
  ok(r.k === 0 && JSON.parse(r.t).address === w.address && Number(JSON.parse(r.t).balances.TOK) > 9000, "the key can come from a file", r.t);
  r = await run(["check", await A(trap)]); ok(r.k === 0 && /CANNOT BE SOLD BACK/.test(r.t), "check names a honeypot", r.t);
  r = await run(["swap", "ETH", "TOK", "1", "--private-key", w.privateKey]); ok(r.k === 2 && !r.t.includes(w.privateKey.slice(2)), "a key on the command line is refused and not echoed", r.t);
  r = await run(["balance"], { ZAEXA_BOT_KEY: "0x1234" }); ok(r.k === 2 && !r.t.includes("0x1234"), "a bad key is refused without showing it", r.t);
  const rf = path.join(dir, "my.json"); fs.writeFileSync(rf, JSON.stringify({ rules: [{ name: "a", pair: "TOK/ETH", side: "buy", amount: "0.1", priceBellow: "1" }] }));
  r = await run(["run", rf]); ok(r.k === 2 && /priceBellow/.test(r.t), "a misspelled setting stops the bot before it starts", r.t);
  fs.writeFileSync(rf, JSON.stringify({ rules: [{ name: "a", pair: "TOK/ETH", side: "buy", amount: "0.1", priceBelow: "1" }] }));
  r = await run(["run", rf, "--once"]); ok(r.k === 0 && /DRY RUN/.test(r.t) && /would BUY TOK/.test(r.t), "run is a dry run unless --live is given", r.t);
  r = await run(["run", rf, "--once", "--live"], key); ok(r.k === 0 && /LIVE/.test(r.t) && /Received/.test(r.t) && fs.existsSync(path.join(dir, "my.state.json")), "run --live trades and records it", r.t);
  fs.writeFileSync(path.join(dir, "my.state.json.lock"), String(process.pid)); r = await run(["run", rf, "--once", "--live"], key); ok(r.k === 2 && /another window/.test(r.t), "a second copy of the same rules is refused", r.t);
  fs.writeFileSync(path.join(dir, "my.state.json.lock"), "999999"); r = await run(["run", rf, "--once", "--live"], key); ok(r.k === 0, "a lock left by a dead process is cleared", r.t);
  const secret = "http://127.0.0.1:9/very-secret-rpc-key"; r = await run(["quote", "ETH", "TOK", "1", "--rpc", secret]); ok(r.k === 1 && !r.t.includes("very-secret"), "the RPC address is not printed", r.t);
});

ok(outside.every((x) => /geckoterminal|zaexa\.com\/v4/.test(x)), "no request left for any other host", outside.join());
console.log(`\n${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
