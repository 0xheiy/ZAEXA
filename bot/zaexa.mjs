/* =====================================================================
   bot/zaexa.mjs — کتابخانه‌ی ربات: قیمت، آزمونِ خروج و سواپ از راهِ قراردادِ زائکسا
   =====================================================================
   همان موتورِ مسیرِ web/index.html (findRoutes، findBestSplit، buildParts، minOutOf)، بی‌صفحه و بی‌مرورگر.
   سه قاعده که در این فایل شکستنی نیستند:
     ۱) «نمی‌دانم» هرگز مثلِ «نه» یا «صفر» رفتار نمی‌کند. شبکه‌ی بی‌جواب NETWORK است، نه NO_ROUTE؛
        تراکنشِ بی‌رسید "unknown" است، نه شکست — تکرارش یعنی دو بار معامله.
     ۲) کلیدِ خصوصی فقط در حافظه‌ی همین پردازه است: نه چاپ، نه فایل، نه درخواست به زائکسا.
     ۳) آدرسِ RPC ممکن است کلید داشته باشد؛ هر متنی پیش از بیرون‌رفتن از redact می‌گذرد.
   آدرس‌ها و جدول‌ها: bot/chains.mjs (برابری با صفحه را bot/parity.test.mjs می‌سنجد). */
import * as E from "ethers";
import { CHAINS, KIND } from "./chains.mjs";

export { CHAINS } from "./chains.mjs";
export const VERSION = "1.0.0";

export const ABI = Object.freeze({
  multicall3: ["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])",
    "function aggregate3Value((address target,bool allowFailure,uint256 value,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])"],
  quoterV2: ["function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 a,uint32 b,uint256 c)"],
  quoterCL: ["function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 a,uint32 b,uint256 c)"],
  metaQuoter: ["function quoteExactInputSingleV3(address pool,address tokenIn,uint256 amountIn,uint160 sqrtPriceLimitX96) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed)"],
  v2: ["function getAmountsOut(uint256 amountIn,address[] path) view returns (uint256[])"],
  solidly: ["function getAmountsOut(uint256 amountIn,(address from,address to,bool stable,address factory)[] routes) view returns (uint256[])"],
  executor: ["function executeSwap(address tokenIn,address tokenOut,uint256 totalAmountIn,uint256 minAmountOut,((uint8 kind,address router,address tokenIn,address tokenOut,uint24 feeTier,bool stable,address poolFactory,int24 tickSpacing)[] steps,uint256 amountIn)[] parts,uint256 deadline) returns (uint256)",
    "function allowedRouter(address) view returns (bool)", "function allowedAdapter(address) view returns (bool)", "function feeBps() view returns (uint256)"],
  v4quoter: ["function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)"],
  erc20: ["function symbol() view returns (string)", "function decimals() view returns (uint8)", "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"],
  swapped: ["event Swapped(address indexed user,address indexed tokenIn,address indexed tokenOut,uint256 amountIn,uint256 amountOut,uint256 fee,address feeToken)"],
});
const I = Object.fromEntries(Object.entries(ABI).map(([k, v]) => [k, new E.Interface(v)]));

const ZERO = E.ZeroAddress, U128 = (1n << 128n) - 1n;
const QUOTE_CHUNK = 16, V4_MAX_KEYS = 8, SETUP_TTL = 10 * 60000, KEYS_TTL = 5 * 60000, MID_TTL = 10 * 60000;
const NATIVE = Object.freeze({ symbol: "ETH", address: "NATIVE", decimals: 18, native: true });
// کیفِ ساختگیِ آزمونِ خروج: هیچ کلیدی ندارد و موجودی‌اش صفر است؛ پول فقط داخلِ شبیه‌سازی به آن داده می‌شود
const PROBE = E.getAddress("0x" + E.id("zaexa bot exit check").slice(-40));
const low = (a) => String(a).toLowerCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (n) => "0x" + BigInt(n).toString(16);

export class ZaexaError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "ZaexaError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/* شکستِ انتقال هرگز revert نیست، حتی اگر ethers رویش CALL_EXCEPTION بگذارد — همان قاعده‌ی صفحه */
const TRANSPORT = /status code\s*[45]\d\d|server response [45]\d\d|fetch failed|failed to fetch|network error|networkerror|could not detect network|timeout|timed out|econnrefused|econnreset|enotfound|eai_again|socket hang up|too many requests|rate.?limit|bad gateway|service unavailable|gateway time/i;
export function isTransportError(e) {
  if (!e) return false;
  let info = "";
  try { info = e.info ? JSON.stringify(e.info) : ""; } catch { /* شیءِ حلقه‌دار: بی‌اثر */ }
  return TRANSPORT.test([e.message, e.shortMessage, typeof e.data === "string" ? e.data : "", e.error && e.error.message, info].filter(Boolean).join(" "));
}
/* ethers هر خطای eth_call را CALL_EXCEPTION می‌نامد و «missing revert data» می‌نویسد، حتی وقتی گره گفته «سهمیه‌ات تمام شد».
   پس revert فقط آن است که خودِ گره گفته باشد: کدِ ۳، متنِ «revert»، یا داده‌ی برگشتی. بقیه یعنی «این گره جواب نداد» → بعدی. */
export function isRevert(e) {
  if (!e || isTransportError(e)) return false;
  const raw = e.info && e.info.error;
  if (raw) return raw.code === 3 || /revert/i.test(String(raw.message || ""));
  return typeof e.data === "string" && e.data.length > 2;
}
const GASSY = /out of gas|gas (limit|cap|exhausted)|exceeds? .*gas|execution (aborted|timeout)/i; // فقط برای نصف‌کردنِ دسته؛ هیچ حکمی از این نمی‌آید
const nodeSaid = (e) => String((e && e.info && e.info.error && e.info.error.message) || (e && e.error && e.error.message) || "");
function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(t));
}

/* چند RPC پشتِ هم. revert جوابِ زنجیره است و همان‌جا برمی‌گردد؛ هر شکستِ دیگر سراغِ بعدی می‌رود. */
class Rpc {
  constructor(urls, chainId, timeoutMs) {
    this.urls = urls; this.chainId = chainId; this.timeoutMs = timeoutMs; this.at = 0; this.pool = new Map();
  }
  redact(text) {
    let s = String(text);
    for (const u of this.urls) { let o = "the RPC"; try { o = new URL(u).origin + "/…"; } catch { /* همان */ } s = s.split(u).join(o); }
    return s;
  }
  provider(url) {
    if (!this.pool.has(url)) {
      const req = new E.FetchRequest(url);
      req.timeout = this.timeoutMs;
      req.setThrottleParams({ maxAttempts: 1 }); // تکرارِ خودکارِ ethers روی ۴۲۹ خاموش: نوبتِ RPCِ بعدی است
      // cacheTimeout: -1 → ethers هر جواب را ۲۵۰ میلی‌ثانیه نگه می‌دارد؛ همان یک بار شماره‌ی تراکنشِ کهنه داد
      this.pool.set(url, new E.JsonRpcProvider(req, E.Network.from(this.chainId), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 }));
    }
    return this.pool.get(url);
  }
  async send(fn) {
    let last, said = "";
    const start = this.at;
    for (let k = 0; k < this.urls.length; k++) {
      const i = (start + k) % this.urls.length;
      try {
        const v = await withTimeout(fn(this.provider(this.urls[i])), this.timeoutMs);
        this.at = i;
        return v;
      } catch (e) {
        if (isRevert(e)) throw e;
        last = e; said = said || this.redact(nodeSaid(e)).slice(0, 160);
      }
    }
    throw new ZaexaError("NETWORK", said ? `The RPC refused the request: ${said}` : "No RPC answered. This says nothing about the token or the route.",
      { said, cause: this.redact((last && (last.shortMessage || last.message)) || last) });
  }
}

/* فرستادنِ یک تراکنشِ امضاشده. سه حالت دارد و قاطی‌کردنشان یعنی دو بار معامله:
     "sent"     گرهی گرفتش (یا گفت از قبل دارد)
     "maybe"    ارتباط قطع شد یا گفتند شماره‌اش گذشته؛ شاید رفته باشد → فقط از روی هش معلوم می‌شود
     "refused"  همه‌ی گره‌ها جواب دادند و نپذیرفتند → قطعاً فرستاده نشده */
async function broadcast(rpc, raw) {
  let maybe = false, why = "";
  for (let k = 0; k < rpc.urls.length; k++) {
    try { await withTimeout(rpc.provider(rpc.urls[(rpc.at + k) % rpc.urls.length]).send("eth_sendRawTransaction", [raw]), rpc.timeoutMs); return { state: "sent" }; }
    catch (e) {
      const said = nodeSaid(e);
      if (/already known|already imported|known transaction|already exists/i.test(said)) return { state: "sent" };
      if (!said || /nonce/i.test(said)) maybe = true; else why = said;
    }
  }
  return maybe ? { state: "maybe" } : { state: "refused", why };
}

const newStats = () => ({ attempted: 0, ok: 0, noPool: 0, rpcFailed: 0 });
const unreliable = (s) => s.attempted > 0 && s.rpcFailed / s.attempted > 0.25;

export function parseAmount(x, decimals, what = "amount") {
  if (typeof x === "bigint") { if (x <= 0n) throw new ZaexaError("CONFIG", `The ${what} must be above zero.`); return x; }
  const s = String(x === undefined || x === null ? "" : x).trim();
  if (!/^\d+(\.\d+)?$/.test(s) || (s.split(".")[1] || "").length > decimals)
    throw new ZaexaError("CONFIG", `"${s}" is not a valid ${what}. Use a plain number with at most ${decimals} decimals.`);
  const v = E.parseUnits(s, decimals);
  if (v <= 0n) throw new ZaexaError("CONFIG", `The ${what} must be above zero.`);
  return v;
}
export function slippageToBps(pct) {
  const v = Math.round(Number(pct) * 100);
  if (!Number.isFinite(v) || v < 1 || v > 5000) throw new ZaexaError("CONFIG", "Slippage must be between 0.01 and 50 percent.");
  return v;
}

export async function createZaexa(options = {}) {
  const z = new Zaexa(options);
  await z.ready();
  return z;
}

export class Zaexa {
  /* options: { chain: "base"|"robinhood", rpc: "https://…" | ["https://…"], privateKey, timeoutMs, chainConfig }
     chainConfig فقط برای آزمون است (زنجیره‌ی محلی)؛ روی کارِ واقعی نده. */
  constructor(options = {}) {
    const base = CHAINS[options.chain || "base"];
    if (!base) throw new ZaexaError("CONFIG", `Unknown chain "${options.chain}". Use base or robinhood.`);
    this.chain = { ...base, ...(options.chainConfig || {}) };
    const own = [].concat(options.rpc || []).filter(Boolean);
    for (const u of own) if (!/^https:\/\//i.test(u) && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i.test(u))
      throw new ZaexaError("CONFIG", "The RPC address must start with https:// (http is accepted only for this computer).");
    this.rpcUrls = own.length ? own : this.chain.rpcs.slice();
    this.rpc = new Rpc(this.rpcUrls, this.chain.id, options.timeoutMs || 8000);
    this.wallet = null;
    if (options.privateKey) {
      try { this.wallet = new E.Wallet(String(options.privateKey).trim()); }
      catch { throw new ZaexaError("CONFIG", "The private key is not valid."); } // خودِ مقدار هرگز در خطا نمی‌آید
    }
    this.address = this.wallet ? this.wallet.address : null;
    this.weth = { symbol: "WETH", address: E.getAddress(low(this.chain.weth)), decimals: 18 };
    this.feeBps = 0; this.enabled = []; this.readyAt = 0;
    this._tokens = new Map([[low(this.weth.address), this.weth]]);
    this._v4 = new Map(); this._v4At = new Map(); this._mids = new Map();
  }

  redact(text) { return this.rpc.redact(text); }

  /* کدام صرافی را قرارداد همین حالا مجاز می‌داند، و کارمزدِ پروتکل. بی‌جواب = خطا، نه «هیچ‌کدام مجاز نیست». */
  async ready() {
    if (this.readyAt && Date.now() - this.readyAt < SETUP_TTL) return;
    const d = this.chain.dexes, ex = this.chain.executor;
    const calls = d.map((x) => ({ target: ex, data: x.kind === KIND.V4
      ? I.executor.encodeFunctionData("allowedAdapter", [this.chain.v4Adapter]) : I.executor.encodeFunctionData("allowedRouter", [x.router]) }));
    calls.push({ target: ex, data: I.executor.encodeFunctionData("feeBps", []) });
    const r = await this.multicall(calls);
    if (r.some((x) => !x.ok || x.data === "0x")) throw new ZaexaError("NETWORK", "The Zaexa contract did not answer on this RPC. Check that the RPC serves " + this.chain.name + ".");
    this.enabled = d.filter((x, i) => I.executor.decodeFunctionResult(x.kind === KIND.V4 ? "allowedAdapter" : "allowedRouter", r[i].data)[0]);
    this.feeBps = Number(I.executor.decodeFunctionResult("feeBps", r[d.length].data)[0]);
    this.readyAt = Date.now();
  }

  async multicall(calls) {
    if (!calls.length) return [];
    const data = I.multicall3.encodeFunctionData("aggregate3", [calls.map((c) => [c.target, true, c.data])]);
    const raw = await this.rpc.send((p) => p.call({ to: this.chain.multicall3, data }));
    return I.multicall3.decodeFunctionResult("aggregate3", raw)[0].map((r) => ({ ok: r[0], data: r[1] }));
  }

  /* "ETH"، یک نماد از فهرستِ خودمان، یا آدرس. نمادِ ناشناخته هرگز جست‌وجو نمی‌شود: هم‌نامِ جعلی زیاد است. */
  async token(x) {
    if (x && typeof x === "object" && x.address) return x;
    const s = String(x === undefined || x === null ? "" : x).trim();
    if (/^eth$/i.test(s)) return NATIVE;
    let addr = /^0x[0-9a-fA-F]{40}$/.test(s) ? s : null;
    if (!addr) { const k = Object.keys(this.chain.tokens).find((n) => n.toLowerCase() === s.toLowerCase()); if (k) addr = this.chain.tokens[k]; }
    if (!addr) throw new ZaexaError("CONFIG", `Unknown token "${s}" on ${this.chain.name}. Use its contract address.`);
    const key = low(addr);
    if (this._tokens.has(key)) return this._tokens.get(key);
    const target = E.getAddress(key);
    const r = await this.multicall([{ target, data: I.erc20.encodeFunctionData("decimals", []) }, { target, data: I.erc20.encodeFunctionData("symbol", []) }]);
    let decimals = null, symbol = target.slice(0, 6) + "…" + target.slice(-4);
    try { if (r[0].ok) decimals = Number(I.erc20.decodeFunctionResult("decimals", r[0].data)[0]); } catch { /* پایین */ }
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new ZaexaError("CONFIG", `${target} does not look like a token on ${this.chain.name}.`);
    try { if (r[1].ok) symbol = String(I.erc20.decodeFunctionResult("symbol", r[1].data)[0]).replace(/[^\x20-\x7e]/g, "").slice(0, 16) || symbol; } catch { /* نمادِ غیراستاندارد: همان آدرسِ کوتاه */ }
    const t = { symbol, address: target, decimals };
    this._tokens.set(key, t);
    return t;
  }
  _routable(t) { return t.native ? this.weth : t; }
  _isHub(a) { return low(a) === low(this.weth.address) || low(a) === low(this.chain.tokens[this.chain.reference]); }

  // ---------- Uniswap v4: کلیدِ واقعیِ استخر ----------
  _v4KeyOk(k) {
    const A = /^0x[0-9a-fA-F]{40}$/;
    return !!k && A.test(k.currency0) && A.test(k.currency1) && A.test(k.hooks) && Number.isInteger(k.fee) && k.fee >= 0 && k.fee < (1 << 24) &&
      Number.isInteger(k.tickSpacing) && k.tickSpacing > 0 && k.tickSpacing < 32768 && low(k.currency0) < low(k.currency1);
  }
  _v4Add(dex, k) {
    const id = [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks].map(low).join("|");
    if (this._v4.has(id)) return;
    const key = { currency0: k.currency0, currency1: k.currency1, fee: k.fee, tickSpacing: k.tickSpacing, hooks: k.hooks };
    this._v4.set(id, { dex, v4: true, key, feeTier: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks, stable: low(key.currency0) === ZERO || low(key.currency1) === ZERO });
  }
  _v4Cur(a) { a = low(a); return a === ZERO ? low(this.weth.address) : a; }
  _v4Matches(v, a, b) {
    const x = this._v4Cur(v.key.currency0), y = this._v4Cur(v.key.currency1), p = low(a), q = low(b);
    return (x === p && y === q) || (x === q && y === p);
  }
  async _json(url, ms) {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: "application/json", "user-agent": "zaexa-bot/" + VERSION } });
    if (!r.ok) throw new Error("status code " + r.status);
    return r.json();
  }
  async _discoverV4(tokens) {
    const dex = this.enabled.find((d) => d.kind === KIND.V4);
    if (!dex) return;
    await Promise.all(tokens.map(async (t) => {
      const a = low(t.address);
      if (a === low(this.weth.address) || (this._v4At.get(a) && Date.now() - this._v4At.get(a) < KEYS_TTL)) return;
      try {
        const keys = this.chain.v4KeysUrl ? ((await this._json(this.chain.v4KeysUrl + t.address, 6000)).keys || []) : await this._v4KeysOnchain(t);
        keys.slice(0, V4_MAX_KEYS).filter((k) => this._v4KeyOk(k)).forEach((k) => this._v4Add(dex, k));
        this._v4At.set(a, Date.now());
      } catch { /* v4 فقط یک مسیرِ اضافه است: بی‌جوابش یعنی بقیه‌ی مسیرها */ }
    }));
  }
  async _v4KeysOnchain(t) {
    if (!this.chain.v4PositionManager) return [];
    const j = await this._json(`https://api.geckoterminal.com/api/v2/networks/${this.chain.gtNetwork}/tokens/${t.address}/pools?page=1`, 6000);
    const ids = (Array.isArray(j && j.data) ? j.data : []).filter((r) => r?.relationships?.dex?.data?.id === this.chain.v4GtDex && /^0x[0-9a-fA-F]{64}$/.test(String(r?.attributes?.address)))
      .map((r) => low(r.attributes.address)).slice(0, 3);
    const res = await this.multicall(ids.map((id) => ({ target: this.chain.v4PositionManager, data: "0x86b6be7d" + id.slice(2, 52).padEnd(64, "0") })));
    const out = [];
    res.forEach((r, i) => {
      if (!r.ok || !/^0x[0-9a-fA-F]{320}$/.test(r.data)) return;
      const w = (n) => r.data.slice(2 + n * 64, 66 + n * 64).toLowerCase(), addr = (n) => "0x" + w(n).slice(24);
      if (BigInt("0x" + w(3)) >= (1n << 23n) || low(E.keccak256(r.data)) !== ids[i]) return; // کلیدی که به شناسه‌ی خودش نمی‌خورد کنار می‌رود
      out.push({ currency0: addr(0), currency1: addr(1), fee: Number(BigInt("0x" + w(2))), tickSpacing: Number(BigInt("0x" + w(3))), hooks: addr(4) });
    });
    return out;
  }

  // ---------- کوت ----------
  _venues() {
    const o = [];
    for (const d of this.enabled) {
      if (d.kind === KIND.V3 || d.kind === KIND.V3_LEGACY) d.feeTiers.forEach((t) => o.push({ dex: d, feeTier: t }));
      else if (d.kind === KIND.SLIPSTREAM) d.tickSpacings.forEach((t) => o.push({ dex: d, tickSpacing: t }));
      else if (d.kind === KIND.SOLIDLY) d.stableModes.forEach((s) => o.push({ dex: d, stable: s }));
      else if (d.kind === KIND.V4) this._v4.forEach((v) => o.push(v));
      else o.push({ dex: d });
    }
    return o;
  }
  venueLabel(v) {
    if (v.dex.kind === KIND.V4) return `${v.dex.name} ${(v.feeTier / 10000).toFixed(2)}% tick ${v.tickSpacing}`;
    if (v.dex.kind === KIND.V3 || v.dex.kind === KIND.V3_LEGACY) return `${v.dex.name} ${(v.feeTier / 10000).toFixed(2)}%`;
    if (v.dex.kind === KIND.SLIPSTREAM) return `${v.dex.name} tick ${v.tickSpacing}`;
    if (v.dex.kind === KIND.SOLIDLY) return `${v.dex.name} ${v.stable ? "stable" : "volatile"}`;
    return v.dex.name;
  }
  /* استخرِ کارخانه‌ی سومِ Slipstream کلونِ minimal-proxy است؛ آدرسش با CREATE2 حساب می‌شود */
  _clPool(dex, a, b, ts) {
    const [t0, t1] = BigInt(a) < BigInt(b) ? [low(a), low(b)] : [low(b), low(a)];
    const salt = E.keccak256(E.AbiCoder.defaultAbiCoder().encode(["address", "address", "int24"], [t0, t1, ts]));
    return E.getCreate2Address(dex.factory, salt, E.keccak256("0x3d602d80600a3d3981f3363d3d373d3d3d363d73" + low(dex.poolImpl).slice(2) + "5af43d82803e903d91602b57fd5bf3"));
  }
  _encodeQuote(v, a, b, amt) {
    const first = (i) => (d) => i.decodeFunctionResult("quoteExactInputSingle", d)[0];
    if (v.dex.kind === KIND.V4) {
      const k = v.key, w = low(this.weth.address), nat = low(k.currency0) === ZERO || low(k.currency1) === ZERO, cin = low(a) === w && nat ? ZERO : low(a);
      return { target: this.chain.v4Quoter, dec: first(I.v4quoter),
        data: I.v4quoter.encodeFunctionData("quoteExactInputSingle", [[[k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks], cin === low(k.currency0), amt, "0x"]]) };
    }
    if (v.dex.metaquoter) return { target: v.dex.quoter, dec: (d) => I.metaQuoter.decodeFunctionResult("quoteExactInputSingleV3", d)[0],
      data: I.metaQuoter.encodeFunctionData("quoteExactInputSingleV3", [this._clPool(v.dex, a, b, v.tickSpacing), a, amt, 0]) };
    if (v.dex.quoter) {
      const i = v.dex.kind === KIND.SLIPSTREAM ? I.quoterCL : I.quoterV2;
      return { target: v.dex.quoter, dec: first(i), data: i.encodeFunctionData("quoteExactInputSingle", [[a, b, amt, v.dex.kind === KIND.SLIPSTREAM ? v.tickSpacing : v.feeTier, 0]]) };
    }
    const lastOf = (i) => (d) => { const r = i.decodeFunctionResult("getAmountsOut", d)[0]; return r[r.length - 1]; };
    if (v.dex.kind === KIND.SOLIDLY) return { target: v.dex.router, dec: lastOf(I.solidly), data: I.solidly.encodeFunctionData("getAmountsOut", [amt, [[a, b, !!v.stable, v.dex.factory]]]) };
    return { target: v.dex.router, dec: lastOf(I.v2), data: I.v2.encodeFunctionData("getAmountsOut", [amt, [a, b]]) };
  }
  async _quoteMany(specs, stats) {
    const res = specs.map(() => null), live = [];
    specs.forEach((s, i) => { if (!(s.venue.v4 && (!this._v4Matches(s.venue, s.tokenIn, s.tokenOut) || s.amountIn > U128))) live.push(i); });
    stats.attempted += live.length;
    const chunks = [];
    for (let i = 0; i < live.length; i += QUOTE_CHUNK) chunks.push(live.slice(i, i + QUOTE_CHUNK));
    await Promise.all(chunks.map(async (idx) => { (await this._quoteBatch(idx.map((i) => specs[i]), stats)).forEach((v, k) => { res[idx[k]] = v; }); }));
    return res; // null = این استخر جوابی نداد؛ شمارِ بی‌جواب‌های شبکه در stats.rpcFailed است
  }
  /* aggregate3 سقفِ گازِ جدا ندارد: یک کوتِ پرخرج کلِ دسته را می‌اندازد. پس دسته‌ی revertشده نصف می‌شود. */
  async _quoteBatch(specs, stats) {
    const enc = specs.map((s) => this._encodeQuote(s.venue, s.tokenIn, s.tokenOut, s.amountIn));
    let r;
    try { r = await this.multicall(enc); } catch (e) {
      if (specs.length > 1 && (isRevert(e) || GASSY.test((e.details && e.details.said) || ""))) {
        const m = specs.length >> 1;
        return (await Promise.all([this._quoteBatch(specs.slice(0, m), stats), this._quoteBatch(specs.slice(m), stats)])).flat();
      }
      stats.rpcFailed += specs.length;
      return specs.map(() => null);
    }
    return r.map((x, i) => {
      let v = 0n;
      if (x.ok && x.data && x.data !== "0x") try { v = enc[i].dec(x.data); } catch { /* شکلِ دیگر = استخر نیست */ }
      if (v > 0n) { stats.ok++; return v; }
      stats.noPool++;
      return null;
    });
  }
  /* توکنی که نقدینگی‌اش در جفتِ توکنِ دیگری است (نه WETH و نه استیبل): همان جفت یک مسیرِ دوجهشیِ اضافه می‌شود.
     undefined = GeckoTerminal جواب نداد؛ آن‌وقت مثلِ خودِ صفحه ضدجفت‌های رایجِ شبکه از زنجیره پرسیده می‌شوند (LUNA با ۶۶۶ هزار دلار در استخرِ VIRTUAL). */
  async _counterMid(t, other) {
    const key = low(t.address), hit = this._mids.get(key);
    if (hit && Date.now() - hit.t < MID_TTL) return hit.v;
    try {
      const j = await this._json(`https://api.geckoterminal.com/api/v2/networks/${this.chain.gtNetwork}/tokens/${t.address}/pools?page=1`, 6000);
      let best = null;
      for (const p of Array.isArray(j && j.data) ? j.data : []) {
        const id = (r) => String(p?.relationships?.[r]?.data?.id || "").replace(/^(base|robinhood)_/, "").toLowerCase();
        const mapped = this.chain.gtDex[p?.relationships?.dex?.data?.id], b = id("base_token"), q = id("quote_token"), reserve = Number(p?.attributes?.reserve_in_usd);
        const c = b === key ? q : q === key ? b : null;
        if (!mapped || !this.enabled.some((d) => d.id === mapped) || !/^0x[0-9a-f]{40}$/.test(c || "") || c === key || c === low(other) || this._isHub(c) || !(reserve >= 10000)) continue;
        if (!best || reserve > best.reserve) best = { c, reserve };
      }
      const v = best ? await this.token(best.c) : null;
      this._mids.set(key, { t: Date.now(), v });
      return v;
    } catch (e) {
      if (/\b404\b/.test(e && e.message)) { this._mids.set(key, { t: Date.now(), v: null }); return null; } // جوابِ قطعی: این توکن را نمی‌شناسد
      return hit ? hit.v : undefined; // شکستِ گذرا کش نمی‌شود؛ جفتِ قبلی همان است
    }
  }
  async _findRoutes(tin, tout, amountIn, stats) {
    await this._discoverV4([tin, tout]);
    const venues = this._venues(), routes = [], used = new Set([low(tin.address), low(tout.address)]), mids = [];
    const add = (m) => { if (m && !used.has(low(m.address))) { used.add(low(m.address)); mids.push(m); } };
    add(this.weth); add(await this.token(this.chain.reference));
    for (const [t, other] of [[tin, tout.address], [tout, tin.address]]) {
      if (this._isHub(t.address)) continue;
      const m = await this._counterMid(t, other);
      if (m !== undefined) add(m); else for (const s of this.chain.commonMids) add(await this.token(s).catch(() => null));
    }
    const specs = venues.map((venue) => ({ venue, tokenIn: tin.address, tokenOut: tout.address, amountIn }));
    mids.forEach((mid) => venues.forEach((venue) => specs.push({ venue, tokenIn: tin.address, tokenOut: mid.address, amountIn, mid })));
    const r1 = await this._quoteMany(specs, stats), leg1 = new Map();
    specs.forEach((s, i) => {
      const out = r1[i];
      if (!out) return;
      if (!s.mid) routes.push({ hops: [{ venue: s.venue, tokenIn: tin, tokenOut: tout, amountIn, amountOut: out }], amountIn, amountOut: out });
      else { const k = low(s.mid.address), c = leg1.get(k); if (!c || out > c.out) leg1.set(k, { out, venue: s.venue, mid: s.mid }); }
    });
    const s2 = [];
    leg1.forEach((b) => venues.forEach((venue) => s2.push({ venue, tokenIn: b.mid.address, tokenOut: tout.address, amountIn: b.out, b })));
    const r2 = await this._quoteMany(s2, stats), leg2 = new Map();
    s2.forEach((s, i) => { const out = r2[i], k = low(s.b.mid.address), c = leg2.get(k); if (out && (!c || out > c.out)) leg2.set(k, { out, venue: s.venue, b: s.b }); });
    leg2.forEach((x) => routes.push({ amountIn, amountOut: x.out, hops: [
      { venue: x.b.venue, tokenIn: tin, tokenOut: x.b.mid, amountIn, amountOut: x.b.out }, { venue: x.venue, tokenIn: x.b.mid, tokenOut: tout, amountIn: x.b.out, amountOut: x.out }] }));
    return routes.sort((a, b) => (b.amountOut > a.amountOut ? 1 : b.amountOut < a.amountOut ? -1 : 0));
  }
  async _routesAt(entries, stats) {
    const amt = entries.map((e) => e.amountIn);
    for (let h = 0; h < 3; h++) {
      const specs = [], idx = [];
      entries.forEach((e, i) => {
        const hop = e.route.hops[h];
        if (amt[i] === null || !hop) return;
        specs.push({ venue: hop.venue, tokenIn: hop.tokenIn.address, tokenOut: hop.tokenOut.address, amountIn: amt[i] }); idx.push(i);
      });
      if (!specs.length) break;
      (await this._quoteMany(specs, stats)).forEach((v, k) => { amt[idx[k]] = v; });
    }
    return amt;
  }
  async _bestSplit(routes, amountIn, stats) {
    const plan = { parts: [{ route: routes[0], amountIn }], totalIn: amountIn, totalOut: routes[0].amountOut, allRoutes: routes };
    const second = routes[1];
    if (!second || second.amountOut * 100n < routes[0].amountOut * 80n) return plan;
    const entries = [];
    for (let i = 1n; i < 4n; i++) { const b = (amountIn * i) / 4n, a = amountIn - b; if (a > 0n && b > 0n) entries.push({ route: routes[0], amountIn: a }, { route: second, amountIn: b }); }
    const o = await this._routesAt(entries, stats);
    for (let i = 0; i < entries.length; i += 2) {
      if (o[i] === null || o[i + 1] === null || o[i] + o[i + 1] <= plan.totalOut) continue;
      plan.totalOut = o[i] + o[i + 1];
      plan.parts = [{ route: routes[0], amountIn: entries[i].amountIn }, { route: second, amountIn: entries[i + 1].amountIn }];
    }
    return plan;
  }
  _net(x) { return (x * BigInt(10000 - this.feeBps)) / 10000n; }
  buildParts(plan) {
    return plan.parts.map((p) => [p.route.hops.map((h) => {
      const v = h.venue, v4 = v.dex.kind === KIND.V4;
      return [v.dex.kind, v4 ? this.chain.v4Adapter : v.dex.router, h.tokenIn.address, h.tokenOut.address, v.feeTier || 0, !!v.stable, v4 ? v.hooks : v.dex.factory, v.tickSpacing || 0];
    }), p.amountIn]);
  }

  /* قیمتِ واقعیِ همین مبلغ، خالص از کارمزدِ پروتکل. NO_ROUTE فقط وقتی همه جواب داده باشند. */
  async quote({ tokenIn, tokenOut, amountIn, slippagePct = 1 }) {
    await this.ready();
    const tin = await this.token(tokenIn), tout = await this.token(tokenOut), a = this._routable(tin), b = this._routable(tout);
    if (low(a.address) === low(b.address)) throw new ZaexaError("CONFIG", "Pick two different tokens.");
    const amount = parseAmount(amountIn, tin.decimals), slippageBps = slippageToBps(slippagePct), stats = newStats();
    const routes = await this._findRoutes(a, b, amount, stats);
    if (!routes.length) {
      if (unreliable(stats) || stats.ok === 0 && stats.rpcFailed > 0) throw new ZaexaError("NETWORK", `${stats.rpcFailed} of ${stats.attempted} price requests failed, so we cannot tell whether a route exists.`, { stats });
      throw new ZaexaError("NO_ROUTE", `No route from ${tin.symbol} to ${tout.symbol} for this amount.` + (stats.rpcFailed ? ` ${stats.rpcFailed} of ${stats.attempted} pools did not answer.` : ""), { stats });
    }
    const small = amount / 1000n > 0n ? amount / 1000n : 1n;
    const [plan, sr] = await Promise.all([this._bestSplit(routes, amount, stats), this._findRoutes(a, b, small, stats)]);
    let impactPct = null;
    if (sr.length) { const S = 10n ** 18n, rs = (sr[0].amountOut * S) / small, rb = (plan.totalOut * S) / amount; if (rs > 0n) impactPct = Math.max(0, Number(((rs - rb) * 10000n) / rs) / 100); }
    const amountOut = this._net(plan.totalOut), minOut = (amountOut * BigInt(10000 - slippageBps)) / 10000n;
    const nIn = Number(E.formatUnits(amount, tin.decimals)), nOut = Number(E.formatUnits(amountOut, tout.decimals));
    return { chain: this.chain.key, tokenIn: tin, tokenOut: tout, amountIn: amount, amountOut, minOut, slippageBps, impactPct,
      outPerIn: nOut / nIn, inPerOut: nIn / nOut, at: Date.now(), stats, plan,
      route: plan.parts.map((p) => ({ sharePct: Number((p.amountIn * 10000n) / amount) / 100, path: [p.route.hops[0].tokenIn.symbol, ...p.route.hops.map((h) => h.tokenOut.symbol)], venues: p.route.hops.map((h) => this.venueLabel(h.venue)) })) };
  }

  /* بازکوتِ ارزانِ همان مسیرهای قبلی: یک یا دو درخواست به‌جای ده‌ها. فقط برای «هنوز وقتش نشده؟» —
     تصمیمِ معامله همیشه با quote کامل است. null = این بار جوابی نیامد. */
  async requote(q) {
    const o = await this._routesAt(q.plan.allRoutes.slice(0, 3).map((route) => ({ route, amountIn: q.amountIn })), newStats());
    const best = o.reduce((m, v) => (v !== null && v > m ? v : m), 0n);
    if (!best) return null;
    const nIn = Number(E.formatUnits(q.amountIn, q.tokenIn.decimals)), nOut = Number(E.formatUnits(this._net(best), q.tokenOut.decimals));
    return { outPerIn: nOut / nIn, inPerOut: nIn / nOut };
  }

  // ---------- آزمونِ خروج ----------
  /* خرید، approve و فروشِ پشتِ‌سرهم در یک eth_call. بازیگرش Multicall3 است: توکن به او می‌رسد و همو می‌فروشد،
     یعنی همان راهِ یک کیفِ واقعی. هر قدم پرچمِ موفقیتِ جدا دارد؛ پس حکم از «کدام قدم شکست» می‌آید، نه از متنِ خطا.
     پولش ساختگی است: موجودیِ یک آدرسِ بی‌صاحب (state override)، و روی گرهی که این را نمی‌پذیرد فرستنده خودِ
     قراردادِ WETH است که واقعاً اتر دارد — eth_call از هر آدرسی مجاز است و چیزی جابه‌جا نمی‌شود. */
  async _roundTrip(p, t, buy, sells, size, amount) {
    const mc = this.chain.multicall3, ex = this.chain.executor, erc = (f, a) => [t.address, true, 0n, I.erc20.encodeFunctionData(f, a)];
    const swap = (a, b, amt, route, value) => [ex, true, value, I.executor.encodeFunctionData("executeSwap", [a, b, amt, 1n, this.buildParts({ parts: [{ route, amountIn: amt }] }), 10n ** 12n])];
    const steps = [erc("balanceOf", [mc]), swap(ZERO, t.address, size, buy, size), erc("balanceOf", [mc]), erc("approve", [ex, amount]), ...sells.map((r) => swap(t.address, this.weth.address, amount, r, 0n))];
    const tx = { to: mc, value: hex(size), data: I.multicall3.encodeFunctionData("aggregate3Value", [steps]) };
    let raw;
    try { raw = await p.send("eth_call", [{ from: PROBE, ...tx }, "latest", { [PROBE]: { balance: hex(size + 10n ** 18n) } }]); }
    catch { try { raw = await p.send("eth_call", [{ from: this.weth.address, ...tx }, "latest"]); } catch { throw new Error("network error: this RPC cannot run the simulation"); } } // نوبتِ گرهِ بعدی
    const r = I.multicall3.decodeFunctionResult("aggregate3Value", raw)[0], u = (x) => (x[0] && x[1].length >= 66 ? BigInt(x[1].slice(0, 66)) : null);
    const before = u(r[0]), after = u(r[2]), out = r.slice(4).map(u).find((v) => v !== null && v > 0n);
    return { bought: r[1][0] && before !== null && after !== null ? after - before : 0n, out: out === undefined ? null : out };
  }
  /* state: verified | blocked | noexit | estimated | unknown | skipped
     blocked فقط وقتی که خرید انجام شد و هیچ‌یک از سه مسیرِ اولِ فروش نشد؛ هر شکِ دیگر «unknown»/«estimated» است. */
  async exitCheck({ tokenOut, tokenIn = "ETH", amountIn }) {
    await this.ready();
    const tout = await this.token(tokenOut), tin = await this.token(tokenIn), t = this._routable(tout);
    if (tout.native || this._isHub(t.address)) return { state: "skipped", lossPct: null, reason: `${tout.symbol} is a base asset, so there is nothing to test.` };
    const st = newStats(), miss = (s, no) => (unreliable(s) || s.ok === 0 && s.rpcFailed > 0 ? { state: "unknown", lossPct: null, reason: "The network did not answer, so the sell side could not be tested." } : no);
    let size = parseAmount(amountIn, tin.decimals);
    if (low(this._routable(tin).address) !== low(this.weth.address)) {
      const s = await this._findRoutes(this._routable(tin), this.weth, size, st);
      if (!s.length) return miss(st, { state: "unknown", lossPct: null, reason: `Could not price ${tin.symbol} in ETH to size the test.` });
      size = s[0].amountOut;
    }
    const buy = (await this._findRoutes(this.weth, t, size, st))[0];
    if (!buy) return miss(st, { state: "unknown", lossPct: null, reason: `No pool this tool can reach sells ${t.symbol} for ETH, so the round trip could not be built.` });
    const st2 = newStats(), sells = (await this._findRoutes(t, this.weth, buy.amountOut, st2)).slice(0, 3);
    if (!sells.length) return miss(st2, { state: "noexit", lossPct: null, reason: `No pool would quote selling ${t.symbol} back.` });
    const est = { state: "estimated", lossPct: (1 - Number(this._net(sells[0].amountOut)) / Number(size)) * 100, reason: "No RPC here could run the simulation. The figure is from quotes; use your own RPC to prove it." };
    let x, amount = (this._net(buy.amountOut) * 98n) / 100n; // ۲٪ جا برای لغزشِ قیمت بینِ کوت و شبیه‌سازی
    try {
      x = await this.rpc.send(async (p) => {
        const a = await this._roundTrip(p, t, buy, sells, size, amount);
        if (a.out !== null || a.bought <= 0n || a.bought >= amount) return a;
        amount = (a.bought * 98n) / 100n; // توکنِ مالیات‌دار: کمتر رسیده، پس با همان که رسیده دوباره
        return this._roundTrip(p, t, buy, sells, size, amount);
      });
    } catch { return est; }
    if (x.bought <= 0n) return { state: "unknown", lossPct: est.lossPct, reason: "The test buy itself failed, so the sell side could not be proven." };
    if (x.out === null) return { state: "blocked", lossPct: null, reason: `Buying ${t.symbol} works, but selling it back right away reverts.` };
    return { state: "verified", lossPct: (1 - (Number(x.out) * Number(x.bought)) / (Number(amount) * Number(size))) * 100, reason: null };
  }

  // ---------- کیف ----------
  _needWallet() { if (!this.wallet) throw new ZaexaError("CONFIG", "No private key was given, so nothing can be sent."); }
  async balance(token) {
    const t = await this.token(token);
    if (!this.address) throw new ZaexaError("CONFIG", "No wallet.");
    if (t.native) return this.rpc.send((p) => p.getBalance(this.address));
    const r = await this.multicall([{ target: t.address, data: I.erc20.encodeFunctionData("balanceOf", [this.address]) }]);
    if (!r[0].ok || r[0].data === "0x") throw new ZaexaError("NETWORK", `Could not read the ${t.symbol} balance.`);
    return I.erc20.decodeFunctionResult("balanceOf", r[0].data)[0];
  }
  async allowance(token) {
    const t = await this.token(token);
    const r = await this.multicall([{ target: t.address, data: I.erc20.encodeFunctionData("allowance", [this.address, this.chain.executor]) }]);
    if (!r[0].ok || r[0].data === "0x") throw new ZaexaError("NETWORK", `Could not read the ${t.symbol} approval.`);
    return I.erc20.decodeFunctionResult("allowance", r[0].data)[0];
  }
  /* امضا روی همین دستگاه؛ هش پیش از فرستادن معلوم است و onSending آن را می‌گیرد تا اگر جوابِ شبکه گم شد یا برنامه مُرد،
     بشود همان تراکنش را پیدا کرد نه اینکه دوباره فرستاد. */
  async _send({ to, data, value = 0n, gasLimit }, onSending) {
    const { nonce, pending, fee, bal } = await this.rpc.send(async (p) => {
      const [n, q, f, b] = await Promise.all([p.getTransactionCount(this.address, "latest"), p.getTransactionCount(this.address, "pending"), p.getFeeData(), p.getBalance(this.address)]);
      return { nonce: n, pending: q, fee: f, bal: b };
    });
    if (pending > nonce) throw new ZaexaError("BUSY", "This wallet has another transaction waiting. Nothing was sent.");
    const maxFeePerGas = fee.maxFeePerGas ?? fee.gasPrice;
    if (!maxFeePerGas) throw new ZaexaError("NETWORK", "Could not read the gas price.");
    if (bal < value + gasLimit * maxFeePerGas) throw new ZaexaError("GAS", `Not enough ETH for this transaction and its gas. The wallet has ${E.formatEther(bal)} ETH.`);
    const tx = { type: 2, chainId: this.chain.id, nonce, to, data, value, gasLimit, maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas ?? 0n };
    const raw = await this.wallet.signTransaction(tx), hash = E.keccak256(raw);
    if (onSending) await onSending({ hash, nonce });
    const b = await broadcast(this.rpc, raw);
    if (b.state === "refused") throw new ZaexaError("REFUSED", "The network refused the transaction, so nothing was sent. " + this.redact(b.why), { hash });
    return { hash, nonce, maybe: b.state === "maybe" };
  }
  async waitReceipt(hash, ms = 120000) {
    const until = Date.now() + ms;
    for (;;) {
      try { const r = await this.rpc.send((p) => p.getTransactionReceipt(hash)); if (r) return r; } catch { /* دوباره */ }
      if (Date.now() >= until) return null;
      await sleep(1500);
    }
  }
  async _gas(tx) { const g = await this.rpc.send((p) => p.estimateGas({ from: this.address, ...tx })); return (g * 125n) / 100n; }
  async approve(token, amount) {
    this._needWallet();
    const t = await this.token(token), go = async (v) => {
      const tx = { to: t.address, data: I.erc20.encodeFunctionData("approve", [this.chain.executor, v]) };
      const s = await this._send({ ...tx, gasLimit: await this._gas(tx) }), r = await this.waitReceipt(s.hash);
      if (!r) throw new ZaexaError("UNKNOWN", `The approval ${s.hash} was sent but its result could not be read. Nothing was swapped.`, { hash: s.hash });
      if (r.status !== 1) throw new ZaexaError("REVERTED", `The approval ${s.hash} reverted. Nothing was swapped.`, { hash: s.hash });
      return s.hash;
    };
    try { return await go(amount); }
    catch (e) { if (!isRevert(e) || (await this.allowance(t)) === 0n) throw e; await go(0n); return go(amount); } // توکنی که اول صفر می‌خواهد (سبکِ USDT)
  }

  /* یک سواپِ واقعی. q خروجیِ quote است و کفِ آن (q.minOut) در هیچ حالتی شل‌تر نمی‌شود.
     exit: "require" (پیش‌فرض: فقط با اثبات) | "warn" (تخمین و نامعلوم هم می‌گذرد) | "off"
     خروجی: {status: "done"|"reverted"|"unknown", hash, amountIn, amountOut, exit, url}
     ⚠️ "unknown" یعنی فرستاده شد و جوابش خوانده نشد: پیش از هر تکرار هش را ببین. */
  async swap(q, { exit = "require", maxExitLossPct = 10, keepEth = "0.0005", deadlineSeconds = 180, onSending } = {}) {
    this._needWallet();
    if (!["require", "warn", "off"].includes(exit)) throw new ZaexaError("CONFIG", "exit must be require, warn or off.");
    const f = await this.quote({ tokenIn: q.tokenIn, tokenOut: q.tokenOut, amountIn: q.amountIn, slippagePct: q.slippageBps / 100 });
    if (f.amountOut < q.minOut) throw new ZaexaError("PRICE_MOVED", "The price moved past your slippage. Nothing was sent.", { was: q.amountOut, now: f.amountOut });
    const tin = f.tokenIn, tout = f.tokenOut, reserve = E.parseEther(String(keepEth));
    const have = await this.balance(tin);
    if (have < q.amountIn + (tin.native ? reserve : 0n)) throw new ZaexaError("BALANCE", `Not enough ${tin.symbol}: the wallet has ${E.formatUnits(have, tin.decimals)}.`);
    let checked = { state: "off", lossPct: null, reason: null };
    if (exit !== "off") {
      checked = await this.exitCheck({ tokenOut: tout, tokenIn: tin, amountIn: q.amountIn });
      if (checked.state === "blocked" || checked.state === "noexit") throw new ZaexaError("EXIT_BLOCKED", checked.reason + " Nothing was sent.", checked);
      if (exit === "require" && !["verified", "skipped"].includes(checked.state)) throw new ZaexaError("EXIT_UNPROVEN", "The exit could not be proven, so nothing was sent. " + (checked.reason || ""), checked);
      if (checked.lossPct !== null && checked.lossPct > maxExitLossPct) throw new ZaexaError("EXIT_COST", `Selling back right away would cost ${checked.lossPct.toFixed(1)}%, above your ${maxExitLossPct}% limit. Nothing was sent.`, checked);
    }
    if (!tin.native && (await this.allowance(tin)) < q.amountIn) {
      await this.approve(tin, q.amountIn); // دقیقاً همین مبلغ، نه نامحدود
      // گرهِ بعدی ممکن است چند ثانیه عقب باشد؛ بی این صبر، شبیه‌سازی بی‌دلیل «approve نداری» می‌گرفت
      for (let i = 0; i < 12 && (await this.allowance(tin)) < q.amountIn; i++) await sleep(1500);
    }
    const arg = (t) => (t.native ? ZERO : t.address), value = tin.native ? q.amountIn : 0n;
    const cands = [f.plan, ...f.plan.allRoutes.slice(0, 4).map((r) => ({ parts: [{ route: r, amountIn: q.amountIn }], totalOut: r.amountOut }))];
    const head = await this.rpc.send((p) => p.getBlock("latest")), deadline = BigInt(head.timestamp + deadlineSeconds); // ساعتِ زنجیره، نه این کامپیوتر: ساعتِ عقبِ WSL هر سواپ را رد می‌کرد
    let tx = null, why = null;
    for (const c of cands) {
      const own = (this._net(c.totalOut) * BigInt(10000 - q.slippageBps)) / 10000n, minOut = own > q.minOut ? own : q.minOut;
      const data = I.executor.encodeFunctionData("executeSwap", [arg(tin), arg(tout), q.amountIn, minOut, this.buildParts(c), deadline]) + this.chain.dataSuffix;
      try { const t = { to: this.chain.executor, data, value }; tx = { ...t, gasLimit: await this._gas(t) }; break; } // تخمینِ گاز خودش شبیه‌سازیِ کامل است
      catch (e) { if (!isRevert(e)) throw e; why = why || e; }
    }
    if (!tx) throw new ZaexaError("SIMULATION", "The swap would fail, so nothing was sent and no gas was spent. " + this.redact((why && (why.reason || why.shortMessage)) || ""), { exit: checked });
    const s = await this._send(tx, onSending), out = { hash: s.hash, nonce: s.nonce, amountIn: q.amountIn, amountOut: null, exit: checked, url: `${this.chain.explorer}/tx/${s.hash}` };
    return this.settle(out, s.maybe ? 45000 : 120000);
  }
  /* رسیدِ یک هش را به نتیجه تبدیل می‌کند؛ رباتِ دوباره‌روشن‌شده هم همین را برای تراکنشِ نیمه‌کاره صدا می‌زند */
  async settle(out, ms) {
    const r = await this.waitReceipt(out.hash, ms);
    if (!r) return { ...out, status: "unknown" };
    if (r.status !== 1) return { ...out, status: "reverted" };
    for (const l of r.logs) {
      if (low(l.address) !== low(this.chain.executor)) continue;
      try { const ev = I.swapped.parseLog(l); if (ev) return { ...out, status: "done", amountOut: ev.args.amountOut }; } catch { /* رویدادِ دیگر */ }
    }
    return { ...out, status: "done" };
  }
}
