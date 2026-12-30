/* ------------------------------------------------------------------
   Offline test double for ethers v6 + a fake Base network.
   Only used by test/harness.html — never shipped with index.html.
   It implements just enough of the ethers surface that index.html uses,
   plus a constant-product AMM so route search / split search / price
   impact produce realistic numbers without touching the network.
   ------------------------------------------------------------------ */
(function () {
  const ser = (x) => JSON.stringify(x, (k, v) => (typeof v === "bigint" ? { __b: v.toString() } : v));
  const de  = (s) => JSON.parse(s, (k, v) => (v && v.__b !== undefined ? BigInt(v.__b) : v));

  const toHex = (s) => "0x" + Array.from(new TextEncoder().encode(s))
    .map(b => b.toString(16).padStart(2, "0")).join("");
  const fromHex = (h) => new TextDecoder().decode(
    new Uint8Array((h.slice(2).match(/../g) || []).map(x => parseInt(x, 16))));

  function Interface(abi) { this.abi = abi; }
  Interface.prototype.encodeFunctionData = function (name, args) {
    return toHex(ser({ name, args }));
  };
  Interface.prototype.decodeFunctionResult = function (name, data) {
    return de(fromHex(data)).ret;
  };
  Interface.prototype.getEvent = function () { return { topicHash: "0x" + "ee".repeat(32) }; };
  Interface.prototype.parseLog = function (lg) { return { args: de(fromHex(lg.data)) }; };
  const pack = (ret) => toHex(ser({ ret }));
  const unpack = (d) => de(fromHex(d));

  /* ---------------- fake liquidity ---------------- */
  const T = {
    WETH: "0x4200000000000000000000000000000000000006",
    USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    AERO: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
    cbBTC:"0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
    DAI:  "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
  };
  const DEC = { [T.WETH.toLowerCase()]:18, [T.USDC.toLowerCase()]:6, [T.AERO.toLowerCase()]:18,
                [T.cbBTC.toLowerCase()]:8, [T.DAI.toLowerCase()]:18 };
  // قیمت تقریبی هر توکن به دلار — برای ساختن ذخایر متقارن
  const USD = { [T.WETH.toLowerCase()]:3000, [T.USDC.toLowerCase()]:1, [T.AERO.toLowerCase()]:0.9,
                [T.cbBTC.toLowerCase()]:95000, [T.DAI.toLowerCase()]:1 };

  // عمق استخر (دلار) برای هر (venueKey, pair). عمدی نامتقارن تا تقسیم سفارش معنا پیدا کند.
  const DEPTH = {
    // Aerodrome Slipstream — کلید استخرش tickSpacing است، نه fee؛ prefix
    // "cl" جدا از "uni"/"pcs" است تا استخرهای دو نسل قاطی نشوند.
    "cl-100|weth-usdc": 5_000_000,
    "cl1-100|weth-usdc": 5_000_000,
    "uni-500|weth-usdc": 9_000_000, "uni-3000|weth-usdc": 1_200_000,
    "uni-100|weth-usdc": 0,         "uni-10000|weth-usdc": 90_000,
    "aero-vol|weth-usdc": 6_500_000, "aero-stb|weth-usdc": 0,
    "uni-3000|aero-usdc": 250_000,  "aero-vol|aero-usdc": 2_000_000,
    "uni-500|aero-weth": 0,         "aero-vol|aero-weth": 3_000_000,
    "uni-3000|cbbtc-weth": 800_000, "uni-500|cbbtc-usdc": 400_000,
    "aero-stb|usdc-dai": 1_500_000, "uni-100|usdc-dai": 4_000_000,
    // PancakeSwap V3 — نسل اول روتر، ولی از نظر استخر مثل بقیه‌ی V3
    "pcs-500|weth-usdc": 2_200_000, "pcs-2500|weth-usdc": 300_000,
    "pcs-100|weth-usdc": 0,         "pcs-10000|weth-usdc": 0,
    "uv2|weth-usdc": 4_000_000,
    "v4-500|weth-usdc": 30_000_000,   // Uniswap V4 (فقط وقتی CHAIN.v4Adapter پر و لیست‌سفید باشد دیده می‌شود)
  };
  // کلیدهای جفت‌ها را به همان شکلی که pairKey می‌سازد (مرتب‌شده) نرمال می‌کنیم
  for (const k of Object.keys(DEPTH)) {
    const [v, pr] = k.split("|");
    const norm = v + "|" + pr.split("-").sort().join("-");
    if (norm !== k) { DEPTH[norm] = DEPTH[k]; delete DEPTH[k]; }
  }

  const FEE = { "uni-100":1n, "uni-500":5n, "uni-3000":30n, "uni-10000":100n,
                "pcs-100":1n, "pcs-500":5n, "pcs-2500":25n, "pcs-10000":100n,
                "aero-vol":30n, "aero-stb":5n, "uv2":30n, "cl-100":5n, "cl1-100":5n, "v4-500":5n };  // در ده‌هزارم

  const QUOTER = "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a".toLowerCase();
  const PCS_Q  = "0xB048Bbc1Ee6b733FFfCFb9e9cEF7375518e25997".toLowerCase();
  const CL_Q   = "0x514c8B5f54112481E28028F1166Bd78501089259".toLowerCase();
  // کوتر کارخانه‌ی قدیمیِ Slipstream (aerodrome-cl-v1) — همان سلکتور CL،
  // قرارداد جدا.
  const CL_Q1  = "0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0".toLowerCase();
  // هر کوتر (V3 یا Slipstream) به یک پیشوند venue نگاشت می‌شود، تا استخرهای
  // چند صرافی قاطی نشوند. آرگومان چهارم برای "cl"/"cl1" همان tickSpacing
  // است، ولی amm() فقط یک عدد کلید می‌خواهد و برایش فرقی نمی‌کند fee باشد
  // یا tickSpacing.
  const V3_QUOTERS = { [QUOTER]: "uni", [PCS_Q]: "pcs", [CL_Q]: "cl", [CL_Q1]: "cl1" };
  const AERO_R = "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43".toLowerCase();
  // Uniswap V2 (kind V2، getAmountsOut با مسیر address[]). مثل زنجیره‌ی واقعی
  // کد دارد ولی executor هنوز لیست‌سفیدش نکرده: allowedRouter پیش‌فرضِ این
  // یکی false است و فقط با window.__STUB_ROUTER_ALLOWED__ روشن می‌شود.
  const UNIV2_R = "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24".toLowerCase();
  // Uniswap V4: کوترِ واقعیِ Base و یک آدرسِ آداپترِ آزمایشی (در پروداکشن null است).
  const V4_Q   = "0x0d5e0F971ED27FBfF6c2837bf31316121532048D".toLowerCase();
  const V4_ADAPTER = "0xA4a4A4a4A4a4A4a4A4a4A4a4A4a4A4a4A4a4A4a4".toLowerCase();
  const MC3    = "0xcA11bde05977b3631167028862bE2a173976CA11".toLowerCase();
  // باید با CHAIN.executor در index.html یکی باشد، وگرنه allowedRouter و feeBps
  // در استاب هرگز match نمی‌شوند و دروازه‌ی ۳ بی‌صدا از تست بیرون می‌ماند.
  const EXEC   = "0x5f3FCcfF3339DAa9eA7D2EBC3f77017D65467132".toLowerCase();
  /* ۲۳ نوامبر — Robinhood Chain (4663). همان استاب، زنجیره‌ی دوم: اجراکننده‌ی RH (همان آدرسِ CREATE روی زنجیره‌ی دیگر)،
     روتر/کوترِ Uniswap V3 و دو توکنِ RH. WETH/USDG در AMM همان «weth»/«usdc» هستند تا عمقِ استخرها یکی باشد.
     ⚠️ سلکتورِ Slipstream/V4 عمداً روی RH کد ندارد: دروازه‌ی چهارم آن‌ها را خاموش نگه می‌دارد، فقط V3 زنده است. */
  const RH_RPC   = "https://rpc.mainnet.chain.robinhood.com";
  const RH_EXEC  = "0xC261E57cF5739A8a538884405600E4e45dF24802".toLowerCase();
  const RH_V3_R  = "0xcaf681a66d020601342297493863e78c959e5cb2".toLowerCase();
  const RH_V3_Q  = "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7".toLowerCase();
  const RH_WETH  = "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73".toLowerCase();
  const RH_USDG  = "0x5fc5360d0400a0fd4f2af552add042d716f1d168".toLowerCase();
  const RH_SYM   = { [RH_WETH]: "WETH", [RH_USDG]: "USDC" };      // نامِ AMM
  const RH_TSYM  = { [RH_WETH]: "WETH", [RH_USDG]: "USDG" };      // نمادِ symbol()
  V3_QUOTERS[RH_V3_Q] = "uni";
  const isExec = t => t === EXEC || t === RH_EXEC;
  const chainIdOf = url => (String(url).startsWith(RH_RPC) ? 4663 : 8453);

  /* ۱۱ نوامبر — توکن‌های دلخواهِ تست (Exit value): window.__STUB_TOKENS__ = { "<آدرسِ lower>": { sym, dec, usd, pools: { "uni-3000|weth": عمقِ دلاری, … } } }.
     کلیدِ pools همان «<venueKey>|<نمادِ طرفِ مقابل>» است (طرفِ مقابل weth یا usdc). توکنِ بی‌pool همان «مسیری نیست» است.
     ⚠️ فقط وقتی window.__STUB_TOKENS__ پر باشد اثر دارد؛ همه‌ی کاوشگرهای قدیمی بدونِ آن دقیقاً مثلِ قبل‌اند. */
  const custom = a => (window.__STUB_TOKENS__ || {})[String(a).toLowerCase()];
  const symOf = a => RH_SYM[String(a).toLowerCase()] || (custom(a) ? "@" + String(a).toLowerCase() : null) || Object.keys(T).find(k => T[k].toLowerCase() === a.toLowerCase()) || "???";
  const decOf = a => RH_SYM[String(a).toLowerCase()] ? (RH_SYM[String(a).toLowerCase()] === "WETH" ? 18 : 6) : custom(a) ? custom(a).dec : DEC[String(a).toLowerCase()];
  const usdOf = a => RH_SYM[String(a).toLowerCase()] ? (RH_SYM[String(a).toLowerCase()] === "WETH" ? 3000 : 1) : custom(a) ? custom(a).usd : USD[String(a).toLowerCase()];
  const pairKey = (a, b) => [symOf(a).toLowerCase(), symOf(b).toLowerCase()].sort().join("-");

  function venueKeyV3(prefix, fee) { return prefix + "-" + fee; }
  function venueKeySolidly(stable) { return stable ? "aero-stb" : "aero-vol"; }

  function reserves(vk, a, b) {
    let depth = DEPTH[vk + "|" + pairKey(a, b)];
    if (!depth) {
      // توکنِ دلخواه: عمقِ استخرش با طرفِ مقابل (weth/usdc)
      const ca = custom(a), cb = custom(b);
      const side = (c, other) => c && c.pools && c.pools[vk + "|" + symOf(other).toLowerCase()];
      depth = side(ca, b) || side(cb, a) || 0;
    }
    if (!depth) return null;
    const mk = (addr) => {
      const d = decOf(addr), p = usdOf(addr);
      return BigInt(Math.floor((depth / 2 / p) * 1e6)) * 10n ** BigInt(d) / 1000000n;
    };
    return { rIn: mk(a), rOut: mk(b) };
  }

  function amm(vk, a, b, amountIn) {
    const r = reserves(vk, a, b);
    if (!r || amountIn <= 0n) return null;
    const fee = FEE[vk] || 30n;
    const aIn = (amountIn * (10000n - fee)) / 10000n;
    const out = (aIn * r.rOut) / (r.rIn + aIn);
    return out > 0n ? out : null;
  }

  /* ---------------- provider ---------------- */
  /* هش غیررمزنگاری ولی قطعی — فقط برای اینکه selectorOf() چیزی برگرداند */
  function fakeId(s) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      h1 = (h1 ^ s.charCodeAt(i)) * 16777619 >>> 0;
      h2 = (h2 + s.charCodeAt(i) * (i + 7)) >>> 0;
    }
    const hx = n => n.toString(16).padStart(8, "0");
    return "0x" + (hx(h1) + hx(h2)).repeat(4);
  }

  // بایت‌کد ساختگی: عمداً سلکتور دو تابع خطرناک را داخلش می‌گذاریم
  const DANGER_IN_CODE = ["setFee(uint256)", "setMaxTxAmount(uint256)"];
  /* ⚠️ هر سلکتور با `63` — یعنی PUSH4 — می‌آید، چون جدولِ توزیعِ سالیدیتی
     دقیقاً همین را تولید می‌کند. نسخه‌ی اول سلکتورها را با «dead» به هم
     می‌چسباند و هیچ PUSH4ی نداشت؛ یعنی ماک شکلی از بایت‌کد را بازی می‌کرد
     که در واقعیت وجود ندارد. تا وقتی اسکنر با زیررشته می‌گشت این تفاوت
     دیده نمی‌شد — و همان اسکنرِ زیررشته‌ای بود که روی سایت زنده به AERO
     ریسک ۷۷ داد. ماک باید واقعیت را آینه کند، وگرنه سبزیِ تست چیزی را
     اثبات نمی‌کند.
     طولِ همه‌ی تکه‌ها زوج است تا موقعیتِ هر سلکتور روی مرزِ بایت بماند. */
  const FAKE_CODE = "0x60806040" +
    DANGER_IN_CODE.map(s => "63" + fakeId(s).slice(2, 10)).join("dead") +
    "00".repeat(40);

  // روترها/کوترهایی که در این تست «سالم»اند — بقیه عمداً کد ندارند تا
  // مسیر «صرافی تأیید نشد» هم آزموده شود.
  const GOOD_ROUTERS = [
    "0x2626664c2603336E57B271c5C0b26F421741e481",   // Uniswap V3 router (نسل ۰۲)
    "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43",   // Aerodrome router
    "0x1b81D678ffb9C0263b24A97847620C99d213eB14",   // PancakeSwap V3 router (نسل ۰۱)
    "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",   // Aerodrome Slipstream router
    "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",   // Aerodrome Slipstream v1 router (old factory)
    "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24",   // Uniswap V2 router (روی زنجیره کد دارد؛ لیست‌سفید نیست — پایین)
    "0xcaf681a66d020601342297493863e78c959e5cb2",   // Robinhood: Uniswap V3 SwapRouter02
  ].map(a => a.toLowerCase());
  // کوترها کد جدا دارند: دروازه‌ی جدید سلکتور کوتر را در بایت‌کد می‌گردد،
  // پس اگر کد کوتر همان کد روتر باشد تست چیزی را ثابت نمی‌کند.
  const GOOD_QUOTERS = [
    "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a",   // Uniswap V3 quoter
    "0xB048Bbc1Ee6b733FFfCFb9e9cEF7375518e25997",   // PancakeSwap V3 quoter
    "0x514c8B5f54112481E28028F1166Bd78501089259",   // Aerodrome Slipstream quoter
    "0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0",   // Aerodrome Slipstream v1 quoter (old factory)
    "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",   // Robinhood: Uniswap V3 QuoterV2
  ].map(a => a.toLowerCase());
  const SWAP_SIGS = [
    "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))",
    "exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))",
    "swapExactTokensForTokens(uint256,uint256,(address,address,bool,address)[],address,uint256)",
    "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)",
    // Slipstream: همان شکلِ هشت‌فیلدیِ نسل اول، ولی fee سوم int24 است نه
    // uint24 — سلکتور 0xa026383e، جدا از 0x414bf389.
    "exactInputSingle((address,address,int24,address,uint256,uint256,uint256,uint160))",
  ];
  const ROUTER_CODE = "0x60806040" + SWAP_SIGS.map(s => fakeId(s).slice(2, 10)).join("beef");
  // دو نسل کوتر: fee (uint24 — V3/PancakeSwap) و tickSpacing (int24 — Slipstream).
  // هر دو سلکتور در همان بلوکِ کدِ مشترکِ کوترها نشسته‌اند، درست مثل ROUTER_CODE
  // که سلکتور همه‌ی روترهای «سالم» را با هم دارد.
  const QUOTER_SIGS = [
    "quoteExactInputSingle((address,address,uint256,uint24,uint160))",
    "quoteExactInputSingle((address,address,uint256,int24,uint160))",
  ];
  const V4_QUOTE_SIG = "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))";
  const V4_SWAP_SIG  = "swap(address,address,uint256,uint24,int24,bool,address,address)";
  const V4_QUOTER_CODE  = "0x60806040" + fakeId(V4_QUOTE_SIG).slice(2, 10);
  const V4_ADAPTER_CODE = "0x60806040" + fakeId(V4_SWAP_SIG).slice(2, 10);
  const QUOTER_CODE = "0x60806040" + QUOTER_SIGS.map(s => fakeId(s).slice(2, 10)).join("beef");
  // آدرس‌هایی که روی زنجیره‌ی واقعی هم قرارداد ندارند. بدون این‌ها استاب
  // *هر* آدرسی را یک ERC-20 سالم نشان می‌داد و مسیر «توکن قابل تأیید نیست»
  // اصلاً آزموده نمی‌شد.
  const NOCODE = [
    "0x000000000000000000000000000000000000dEaD",
    "0x0000000000000000000000000000000000000000",
  ].map(a => a.toLowerCase());
  // عمداً بدون کد می‌مانند تا مسیر «صرافی تأیید نشد» هم آزموده شود
  const CANDIDATE_ROUTERS = [
    "0x327Df1E6de05895d2ab08513aaDD9313Fe505d86",
    "0x6BDED42c6DA8FBf0d2bA55B2fa120C5e0c8D7891",
    "0x8c1A3cF8f83074169FE5D7aD50B978e1cD6b37c7",
  ].map(a => a.toLowerCase());

  /* استاب باید بتواند اندپوینت *بد* را هم بازی کند، وگرنه نه مسیرهای خطای
     Custom RPC و نه چرخشِ rpcSend روی اندپوینتِ عمومیِ مرده آزموده می‌شوند.
     window.__STUB_RPC__ = { "https://…": 1 }            → زنجیره‌ی اشتباه (فقط getNetwork)
     window.__STUB_RPC__ = { "https://…": "unreachable" } → اصلاً جواب نمی‌دهد (همه‌ی متدها)
     stubAlive را هر متدی که rpcSend صدا می‌زند (call/getCode/getStorage/
     getBalance/getLogs) اول کار خودش صدا می‌زند تا شبیه‌سازیِ اندپوینتِ مرده
     واقعاً کل مسیرِ خواندن را بپوشاند، نه فقط تست دکمه‌ی Custom RPC. */
  function stubAlive(url) {
    // اختیاری: تست با window.__STUB_RPC_LOG__=[] فعالش می‌کند تا ببیند
    // rpcSend واقعاً کدام اندپوینت‌ها را امتحان کرد (و کدام را رد کرد).
    if (window.__STUB_RPC_LOG__) window.__STUB_RPC_LOG__.push(url);
    if ((window.__STUB_RPC__ || {})[url] === "unreachable")
      throw Object.assign(new Error("Failed to fetch"), { code: "NETWORK_ERROR" });
  }

  function JsonRpcProvider(url) { this.url = url; }
  JsonRpcProvider.prototype.destroy = function () {};
  JsonRpcProvider.prototype.send = async function (method) {
    stubAlive(this.url);
    if (method !== "eth_chainId") throw new Error("unexpected RPC method: " + method);
    const cfg = (window.__STUB_RPC__ || {})[this.url];
    return "0x" + BigInt(cfg === undefined ? chainIdOf(this.url) : cfg).toString(16);
  };
  JsonRpcProvider.prototype.getBalance = async function () {
    stubAlive(this.url);
    if (window.__STUB_NATIVE__ !== undefined) return BigInt(window.__STUB_NATIVE__);
    return 42n * 10n ** 15n;
  };
  JsonRpcProvider.prototype.getCode = async function (addr) {
    stubAlive(this.url);
    const own = (window.__STUB_CODE_OF__ || {})[String(addr || "").toLowerCase()];   // کیفِ کاربر: EOA، قراردادی یا EIP-7702
    if (own !== undefined) return own;
    const a = String(addr || "").toLowerCase();
    if (NOCODE.includes(a)) return "0x";
    if (a === V4_Q) return V4_QUOTER_CODE;
    if (a === V4_ADAPTER) return V4_ADAPTER_CODE;
    if (GOOD_ROUTERS.includes(a)) return ROUTER_CODE;
    if (GOOD_QUOTERS.includes(a)) return QUOTER_CODE;
    if (CANDIDATE_ROUTERS.includes(a)) return "0x";     // هنوز تأیید نشده
    return FAKE_CODE;                                    // توکن
  };
  JsonRpcProvider.prototype.getBlockNumber = async function () { return 50000000; };
  /* ۹ دسامبر — «Date» (سواپ‌های خودِ کاربر در یک روز): بلوکِ سر 50000000 با زمانِ سرِ ثابت (از ساعتِ صفحه، یک‌بار) و بلوکِ ۲ ثانیه.
     همه‌ی زمان‌های فیکسچر از همین یک پایه می‌آیند. window.__STUB_DAY__ = {user, swaps:[{ts,ver,exec?,tIn,tOut,aIn,aOut,hash}],
     failAll, maxSpan, failBlocks:[a,b], noBlocks} — بدونِ آن getLogs همان فهرستِ قدیمیِ Uniswap را می‌دهد. درخواست‌ها در window.__STUB_DAYLOG_REQS__ . */
  const HEAD_N = 50000000;
  const headTs = () => window.__STUB_HEAD_TS__ || (window.__STUB_HEAD_TS__ = Math.floor(Date.now() / 1000));
  JsonRpcProvider.prototype.getBlock = async function (n) {
    stubAlive(this.url);
    const d = window.__STUB_DAY__;
    (window.__STUB_BLOCK_REQS__ = window.__STUB_BLOCK_REQS__ || []).push(n);
    if (d && d.noBlocks) throw new Error("stub getBlock down");
    const num = n === "latest" ? HEAD_N : Number(n);
    return { number: num, timestamp: headTs() - (HEAD_N - num) * 2 };
  };
  const OWN_SIG_V5 = "Swapped(address,address,address,uint256,uint256,uint256)";
  const OWN_SIG_V6 = "Swapped(address,address,address,uint256,uint256,uint256,address)";
  const OWN_EXEC_V5 = "0x15e511bf2ea1a0f50f25e973d57dce0d01946b6d";
  const OWN_EXEC_V6 = "0x5f3fccff3339daa9ea7d2ebc3f77017d65467132";
  const OWN_EXEC_RH = "0xc261e57cf5739a8a538884405600e4e45df24802";
  const w32 = (x) => BigInt(x).toString(16).padStart(64, "0");
  const t32 = (a) => "0x" + "0".repeat(24) + String(a).toLowerCase().slice(2);
  function dayLogs(d, url) {
    const rh = chainIdOf(url) === 4663;
    return (d.swaps || []).map((s, i) => {
      const ver = s.ver || 6, exec = s.exec || (rh ? OWN_EXEC_RH : ver === 5 ? OWN_EXEC_V5 : OWN_EXEC_V6);
      const data = "0x" + w32(s.aIn) + w32(s.aOut) + w32(0) + (ver === 6 ? "0".repeat(24) + String(s.tIn).toLowerCase().slice(2) : "");
      return { address: exec, ts: s.ts, blockNumber: HEAD_N - Math.round((headTs() - s.ts) / 2), index: i,
        transactionHash: s.hash || "0x" + (i + 1).toString(16).padStart(64, "0"),
        topics: [fakeId(ver === 5 ? OWN_SIG_V5 : OWN_SIG_V6), t32(d.user), t32(s.tIn), t32(s.tOut)], data };
    });
  }
  /* getNetwork جدا مانده چون علاوه بر "unreachable" باید زنجیره‌ی اشتباه
     (عدد) را هم بازی کند — چیزی که rpcSend به آن کاری ندارد. */
  JsonRpcProvider.prototype.getNetwork = async function () {
    const cfg = (window.__STUB_RPC__ || {})[this.url];
    if (cfg === "unreachable")
      throw Object.assign(new Error("fetch failed"), { code: "NETWORK_ERROR" });
    return { chainId: BigInt(cfg === undefined ? chainIdOf(this.url) : cfg) };
  };
  JsonRpcProvider.prototype.getLogs = async function (f) {
    stubAlive(this.url);
    const dd = window.__STUB_DAY__;
    if (dd && f && f.topics && Array.isArray(f.topics[0])) {
      (window.__STUB_DAYLOG_REQS__ = window.__STUB_DAYLOG_REQS__ || []).push([f.fromBlock, f.toBlock]);
      if (dd.failAll) throw new Error("stub getLogs down");
      (window.__STUB_DAYLOG_URLS__ = window.__STUB_DAYLOG_URLS__ || []).push(this.url);
      if (dd.maxSpanUrl && this.url === dd.maxSpanUrl && f.toBlock - f.fromBlock + 1 > 10000) throw new Error("block range too large (this node)");
      if (dd.maxSpan && f.toBlock - f.fromBlock + 1 > dd.maxSpan) throw new Error("block range too large");
      if (dd.failBlocks && f.fromBlock <= dd.failBlocks[1] && f.toBlock >= dd.failBlocks[0]) throw new Error("stub getLogs range down");
      const addrs = [].concat(f.address).map(a => String(a).toLowerCase());
      return dayLogs(dd, this.url).filter(l => l.blockNumber >= f.fromBlock && l.blockNumber <= f.toBlock &&
        addrs.includes(l.address) && f.topics[0].includes(l.topics[0]) && l.topics[1] === f.topics[1]);
    }
    // چند سواپ ساختگی: amount منفی برای توکن ما = خرید
    const mk = (ourAmt, refAmt, who, block) => ({ blockNumber: block,
      data: toHex(ser({ amount0: ourAmt, amount1: refAmt, recipient: who })) });
    return [
      mk(-3n * 10n ** 17n,  600n * 10n ** 6n, "0x" + "11".repeat(20), 49999970),
      mk( 2n * 10n ** 17n, -390n * 10n ** 6n, "0x" + "22".repeat(20), 49999950),
      mk(-9n * 10n ** 17n, 1800n * 10n ** 6n, "0x" + "11".repeat(20), 49999900),
      mk(-1n * 10n ** 17n,  200n * 10n ** 6n, "0x" + "33".repeat(20), 49999800),
    ];
  };
  JsonRpcProvider.prototype.getStorage = async function () {
    stubAlive(this.url);
    return "0x" + "00".repeat(32);        // proxy نیست
  };
  JsonRpcProvider.prototype.call = async function (tx) {
    stubAlive(this.url);
    if (tx.to.toLowerCase() !== MC3) {
      // کیفِ EIP-7702: سفارشِ پیشرفته پیش از ثبت از خودِ کیف می‌پرسد امضا را قبول دارد یا نه
      if (window.__STUB_1271__ !== undefined && unpack(tx.data).name === "isValidSignature") return window.__STUB_1271__;
      throw new Error("unexpected target");
    }
    const outer = unpack(tx.data);
    const calls = outer.args[0];
    const results = calls.map(([target, allowFail, data]) => {
      const c = unpack(data);
      const t = target.toLowerCase();
      if (NOCODE.includes(t)) return [false, "0x"];
      try {
        if (V3_QUOTERS[t] && c.name === "quoteExactInputSingle") {
          const [tin, tout, amt, fee] = c.args[0];
          const o = amm(venueKeyV3(V3_QUOTERS[t], Number(fee)), tin, tout, amt);
          if (o === null) return [false, "0x"];
          return [true, pack([o, 0n, 0, 0n])];
        }
        if (t === V4_Q && c.name === "quoteExactInputSingle") {
          // args[0] = [[c0, c1, fee, tickSpacing, hooks], zeroForOne, amount, hookData]
          (window.__STUB_V4_QUOTES__ = window.__STUB_V4_QUOTES__ || []).push(ser(c.args[0]));
          if (window.__STUB_V4_QUOTER_REVERT__) return [false, "0x"];
          const [key, z4o, amt4] = c.args[0];
          const Z = "0x0000000000000000000000000000000000000000";
          const m = x => (x.toLowerCase() === Z ? T.WETH : x);
          const [tin4, tout4] = z4o ? [m(key[0]), m(key[1])] : [m(key[1]), m(key[0])];
          const o = amm(venueKeyV3("v4", Number(key[2])), tin4, tout4, amt4);
          if (o === null) return [false, "0x"];
          return [true, pack([o, 0n])];
        }
        if (t === AERO_R && c.name === "getAmountsOut") {
          const amt = c.args[0], routes = c.args[1];
          const [from, to, stable] = routes[0];
          const o = amm(venueKeySolidly(!!stable), from, to, amt);
          if (o === null) return [false, "0x"];
          return [true, pack([[amt, o]])];
        }
        if (t === UNIV2_R && c.name === "getAmountsOut") {
          const amt = c.args[0], path = c.args[1];
          const o = amm("uv2", path[0], path[1], amt);
          if (o === null) return [false, "0x"];
          return [true, pack([[amt, o]])];
        }
        if (c.name === "balanceOf") {
          const d = decOf(t) || 18;
          /* موجودی هم مثل allowance قابل تنظیم شد. تا قبل از این ثابت ۲۵۰۰
             بود، و هر تستی که می‌خواست مسیر «موجودی هست ولی allowance بین
             پای شبیه‌سازی و کل سفارش است» را بسنجد، اول به سنگِ موجودی
             می‌خورد و آن شاخه هرگز اجرا نمی‌شد. ماک باید بتواند واقعیت را
             آینه کند، وگرنه خودش باگ را پنهان می‌کند. */
          // جداگانه برای هر توکن (سفارشِ لیمیت: موجودیِ WETH و USDC باید مستقل باشند)
          const bo = (window.__STUB_BAL_OF__ || {})[String(t).toLowerCase()];
          if (bo !== undefined) return [true, pack([BigInt(bo)])];
          if (window.__STUB_BALANCE__ !== undefined)
            return [true, pack([BigInt(window.__STUB_BALANCE__)])];
          return [true, pack([2500n * 10n ** BigInt(d)])];
        }
        // allowance قابل تنظیم است تا تست بتواند «کاربر approve کرده» و
        // «نکرده» را از هم جدا کند. پیش‌فرض همان صفرِ قبلی است.
        // کلیدِ «توکن|گیرنده»: اجازه‌ی CoW و اجازه‌ی قراردادِ خودمان دو چیزِ جدا هستند
        const ao = c.name === "allowance" ? (window.__STUB_ALLOW_OF__ || {})[(t + "|" + c.args[1]).toLowerCase()] : undefined;
        if (ao !== undefined) return [true, pack([BigInt(ao)])];
        if (c.name === "allowance")
          return [true, pack([window.__STUB_ALLOWANCE__ === undefined ? 0n : window.__STUB_ALLOWANCE__])];
        // RePermit.spent(کیف، خلاصه‌ی سفارش): صفر = باز، بیشینه = لغو. تستِ «زنجیره جواب نداد» با رشته‌ی "down"
        if (c.name === "spent") {
          const sp = (window.__STUB_SPENT__ || {})[String(c.args[1]).toLowerCase()];
          return sp === "down" || window.__STUB_SPENT_DOWN__ ? [false, "0x"] : [true, pack([BigInt(sp || 0)])];
        }
        if (c.name === "totalSupply") return [true, pack([10n ** 24n])];
        if (c.name === "owner") return [true, pack(["0x1111111111111111111111111111111111111111"])];
        if (c.name === "token0") return [true, pack([T.WETH])];
        // هر (توکن، مرجع، tier/stable) باید آدرس *متفاوتی* بدهد، چون روی
        // زنجیره‌ی واقعی هم همین‌طور است. نسخه‌ی قبل برای همه یک آدرس ثابت
        // برمی‌گرداند؛ نتیجه این بود که measureLiquidity یک استخر را چند بار
        // می‌شمرد و هیچ تستی متوجه نمی‌شد.
        if (c.name === "getPool" || c.name === "getPair") {
          const key = target + "|" + JSON.stringify(c.args);
          return [true, pack(["0x" + fakeId(key).slice(2, 42)])];
        }
        if (c.name === "symbol")   return [true, pack([RH_TSYM[t] || (custom(target) ? custom(target).sym : symOf(target))])];
        if (c.name === "name")     return [true, pack(["Test Token"])];
        if (c.name === "decimals") return [true, pack([decOf(t) || 18])];
        if (isExec(t) && c.name === "feeBps") return [true, pack([0n])];
        // پیش‌فرض true برای همه (وضعیت زنده‌ی امروز)، ولی قابل بازنویسی
        // به‌ازای هر روتر — window.__STUB_ROUTER_ALLOWED__ = {"<router>": false}
        // — تا دروازه‌ی ۳ (allowListGate) بدون لیست‌سفید شدن یک روتر خاص
        // آزموده شود.
        if (isExec(t) && c.name === "allowedAdapter") {
          const r = String(c.args[0]).toLowerCase();
          return [true, pack([!!(window.__STUB_ADAPTER_ALLOWED__ || {})[r]])];
        }
        if (isExec(t) && c.name === "allowedRouter") {
          const r = String(c.args[0]).toLowerCase();
          const ov = (window.__STUB_ROUTER_ALLOWED__ || {})[r];
          return [true, pack([ov === undefined ? r !== UNIV2_R : ov])];
        }
      } catch (e) { /* fallthrough */ }
      return [false, "0x"];
    });
    return pack([results]);
  };

  function BrowserProvider() {}
  // اپ signer را مستقیم از آدرس می‌سازد (بدونِ getSigner که درخواستِ دوم می‌فرستاد)
  function JsonRpcSigner(provider, address) { this.provider = provider; this.address = address; }
  function Contract() {}

  function formatUnits(v, d) {
    d = Number(d); const neg = v < 0n; if (neg) v = -v;
    const s = v.toString().padStart(d + 1, "0");
    const i = s.slice(0, s.length - d), f = d ? s.slice(s.length - d).replace(/0+$/, "") : "";
    return (neg ? "-" : "") + (f ? i + "." + f : i);
  }
  function parseUnits(s, d) {
    d = Number(d); const [i, f = ""] = String(s).split(".");
    return BigInt(i + (f + "0".repeat(d)).slice(0, d));
  }

  /* ---------------- fake GeckoTerminal ----------------
     مسیر قیمت قطعی (بدون تصادف) تا اسکرین‌شات‌ها قابل تکرار بمانند. */
  const realFetch = window.fetch && window.fetch.bind(window);
  window.fetch = async function (url, opts) {
    const u = String(url);
    if (/\/v4\/keys\/0x[0-9a-fA-F]{40}$/.test(u)) {
      (window.__STUB_V4_FETCHES__ = window.__STUB_V4_FETCHES__ || []).push(u);
      const who = u.split("/v4/keys/")[1].toLowerCase();
      const keys = (window.__STUB_V4_KEYS__ || {})[who] || [];
      return { ok: true, status: 200, json: async () => ({ keys, indexed: true }) };
    }
    /* دور ۳ — Blockscout REST v2 برای «My swaps» (شکلِ واقعی که روی zaexa.com اندازه‌گرفته شد): فقط وقتی window.__STUB_BS__ = {} باشد جواب می‌دهد؛
       وگرنه شبکه «قطع» است (مسیرِ پشتیبانِ زنجیره). کلیدها: fail (خطای شبکه)، notJson، rate:{reset} (همه‌ی درخواست‌ها ۴۲۹ با x-ratelimit-reset)،
       rateFirst:{reset} (فقط اولین درخواست ۴۲۹)، pageSize (پیش‌فرض ۵۰)، noise (تعدادِ تراکنشِ نامربوط وسطِ فهرست)، failed (تعدادِ تراکنشِ ناموفق به اجراکننده)، logsFail (لاگِ تراکنش ۵۰۰). */
    const bsm = /^https:\/\/(base|robinhoodchain)\.blockscout\.com\/api\/v2(\/[^?]*)(?:\?(.*))?$/.exec(u);
    if (bsm) {
      const bs = window.__STUB_BS__;
      (window.__STUB_BS_REQS__ = window.__STUB_BS_REQS__ || []).push(u);
      if (!bs || bs.fail) throw new TypeError("Failed to fetch");
      const good = body => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
      const r429 = reset => ({ ok: false, status: 429, headers: { get: k => String(k).toLowerCase() === "x-ratelimit-reset" ? String(reset) : null }, json: async () => ({ message: "Too many requests" }) });
      if (bs.rate) return r429(bs.rate.reset);
      if (bs.rateFirst && !bs.__rated) { bs.__rated = true; return r429(bs.rateFirst.reset); }
      if (bs.notJson) return { ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new SyntaxError("Unexpected token <"); } };
      const q = Object.fromEntries(new URLSearchParams(bsm[3] || ""));
      const dd = window.__STUB_DAY__ || { user: "", swaps: [] };
      const logs = dayLogs(dd, bsm[1] === "robinhoodchain" ? RH_RPC : "https://base");
      const iso = ts => new Date(ts * 1000).toISOString().replace(".000Z", ".000000Z");
      let m;
      if ((m = /^\/addresses\/(0x[0-9a-fA-F]{40})\/transactions$/.exec(bsm[2]))) {
        if (q.filter !== "from") return good({ items: [], next_page_params: null });
        let items = m[1].toLowerCase() === String(dd.user).toLowerCase() ? logs.map(l => ({ hash: l.transactionHash, method: "executeSwap", to: { hash: l.address }, timestamp: iso(l.ts), result: "success", status: "ok", block_number: l.blockNumber, _ts: l.ts })) : [];
        for (let i = 0; i < (bs.noise || 0); i++) items.push({ hash: "0x" + (0xe00 + i).toString(16).padStart(64, "0"), method: "transfer", to: { hash: "0x" + "ee".repeat(20) }, timestamp: iso(Math.max(...items.map(x => x._ts), 0) - 10 - i), result: "success", status: "ok", block_number: 1, _ts: Math.max(...items.map(x => x._ts), 0) - 10 - i });
        for (let i = 0; i < (bs.failed || 0); i++) items.push({ hash: "0x" + (0xf00 + i).toString(16).padStart(64, "0"), method: "executeSwap", to: { hash: logs.length ? logs[0].address : "0x" + "ee".repeat(20) }, timestamp: iso(Math.max(...items.map(x => x._ts), 0) + 1), result: "error", status: "error", block_number: 1, _ts: Math.max(...items.map(x => x._ts), 0) + 1 });   // تراکنشِ ناموفق به اجراکننده: نباید خوانده شود
        items.sort((a, b) => b._ts - a._ts);
        const size = bs.pageSize || 50, off = q.index ? Number(q.index) : 0, page = items.slice(off, off + size).map(x => { const y = Object.assign({}, x); delete y._ts; return y; });
        const more = off + size < items.length;
        return good({ items: page, next_page_params: more ? { block_number: page[page.length - 1].block_number, index: off + size, items_count: off + size } : null });
      }
      if ((m = /^\/transactions\/(0x[0-9a-fA-F]{64})\/logs$/.exec(bsm[2]))) {
        if (bs.logsFail) return { ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) };
        const l = logs.find(x => String(x.transactionHash).toLowerCase() === m[1].toLowerCase());
        if (!l) return good({ items: [], next_page_params: null });
        const noise = { address: { hash: "0x" + "ab".repeat(20) }, topics: [fakeId("Transfer(address,address,uint256)"), null, null, null], data: "0x" + w32(1), block_timestamp: iso(l.ts), transaction_hash: l.transactionHash };
        const lg = { address: { hash: l.address }, topics: l.topics.concat([null]), data: l.data, block_timestamp: iso(l.ts), transaction_hash: l.transactionHash };
        return good({ items: [noise, lg], next_page_params: null });
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    }
    if (!u.includes("api.geckoterminal.com")) {
      if (realFetch) return realFetch(url, opts);
      throw new Error("offline");
    }
    (window.__STUB_GT_URLS__ = window.__STUB_GT_URLS__ || []).push(u);   // ۹ دسامبر: همه‌ی درخواست‌های مستقیمِ GT (page.route آن‌ها را نمی‌بیند)
    if (window.__STUB_GT_DOWN__) throw new Error("gt down");   // آزمونِ قطعیِ GT (Exit value): مسیر مستقیم هم نمی‌دهد
    const ok = body => ({ ok: true, status: 200, json: async () => body });

    // اطلاعات توکن (برای لوگو) — یک PNG یک‌پیکسلی به‌صورت data URI
    if (/\/trades/.test(u)) {
      const own = window.__STUB_TRADES__;   // "down" یا {tok, rows:[[ثانیه، ۱ خرید | ۰ فروش، دلار], …]} با شکلِ واقعیِ GT (سمت از آدرس‌ها)
      if (own === "down") return { ok: false, status: 403, headers: { get: () => null }, json: async () => ({}) };
      if (own) return ok({ data: own.rows.map(([ts, buy, usd]) => ({ attributes: { block_timestamp: new Date(ts * 1000).toISOString(), volume_in_usd: String(usd),
        to_token_address: buy ? own.tok : "0x" + "99".repeat(20), from_token_address: buy ? "0x" + "99".repeat(20) : own.tok, tx_from_address: "0x" + "33".repeat(20) } })) });
      const now = Date.now();   // نسبت به زمان واقعی، تا داخل پنجره‌ی ۱ ساعته بیفتد
      const mk = (kind, usd, minsAgo) => ({ attributes: {
        kind, volume_in_usd: String(usd),
        block_timestamp: new Date(now - minsAgo * 60000).toISOString(),
        tx_hash: "0x" + "ab".repeat(32),
        tx_from_address: "0x" + (kind === "buy" ? "11" : "22").repeat(20) } });
      return ok({ data: [
        mk("buy", 42000, 4), mk("sell", 12000, 9), mk("buy", 18500, 17),
        mk("buy", 9100, 28), mk("sell", 30500, 41), mk("buy", 6400, 52),
        mk("sell", 2200, 300), mk("buy", 155000, 700) ] });
    }
    // GeckoTerminal کنار قیمت و لوگو، مارکت‌کپ/FDV/والیوم/نقدینگی هم می‌دهد.
    // ماک قبلاً فقط دو فیلد اول را داشت، پس پنل آمار توکن در تست اصلاً
    // ظاهر نمی‌شد و ادعای «آمار را نشان می‌دهیم» بی‌صدا نیازموده می‌ماند.
    // market_cap_usd عمداً برای یکی null است — سرویس واقعی هم برای توکن‌های
    // تازه همین کار را می‌کند و رابط باید «—» بدهد نه اینکه FDV را جایش بگذارد.
    const GT_STATS = a => ({
      market_cap_usd: /^0x833589/i.test(a) ? null : "412530000.0",
      fdv_usd: "938120000.0",
      volume_usd: { h24: "27450000.0" },
      total_reserve_in_usd: "61900000.0",
    });
    if (/\/tokens\/multi\//.test(u)) {
      const addrs = u.split("/multi/")[1].split("?")[0].split(",");
      return ok({ data: addrs.map(a => ({ attributes: Object.assign({
        address: a, price_usd: "1908.85",
        image_url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" }, GT_STATS(a)) })) });
    }
    if (/\/tokens\/0x[0-9a-fA-F]{40}$/.test(u)) {
      return ok({ data: { attributes: { price_usd: "1908.85", image_url:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } } });
    }
    if (/\/tokens\/.+\/pools/.test(u)) {
      // GeckoTerminal فقط آدرس قرارداد می‌شناسد. تا امروز این ماک *هر*
      // رشته‌ای را یک توکن معتبر جا می‌زد، و برای همین باگ ETH بومی را
      // پنهان کرده بود: آدرس ETH در جدول ما "NATIVE" است، سرویس واقعی
      // ۴۰۴ می‌داد و کل نمودار می‌افتاد، ولی تست سبز بود.
      const who = u.split("/tokens/")[1].split("/")[0];
      if (!/^0x[0-9a-fA-F]{40}$/.test(who))
        return { ok: false, status: 404, json: async () => ({}) };
      return ok({ data: [{ id: "base_0x" + "cd".repeat(20) }] });
    }
    if (/\/ohlcv\//.test(u)) {
      if (window.__STUB_OHLCV_FAIL_BEFORE__ && /before_timestamp=/.test(u))
        return { ok: false, status: 429, json: async () => ({}) };
      const m = u.match(/limit=(\d+)/);
      const n = m ? Math.min(300, +m[1]) : 96;
      const real = window.__STUB_OHLCV_REAL__, pm = u.match(/\/ohlcv\/(minute|hour|day)\?aggregate=(\d+)/);
      const step = real && pm ? { minute: 60, hour: 3600, day: 86400 }[pm[1]] * +pm[2] : 900;   // دور ۳: با __STUB_OHLCV_REAL__ فاصلهٔ شمع‌ها به aggregate می‌خورد و زنده به «حالا» ختم می‌شود
      const bm = u.match(/before_timestamp=(\d+)/);   // ۹ دسامبر: «روزِ انتخابی» — شمع‌ها به before_timestamp ختم می‌شوند
      const t0 = (bm ? +bm[1] : real ? Math.floor(Date.now() / 1000) : 1785000000) - n * step;
      const list = [];
      for (let i = 0; i < n; i++) {
        const base = 1900;
        const c = base
          + Math.sin(i / 9) * 42
          + Math.sin(i / 3.3) * 11
          + i * 0.55;                       // روند ملایم صعودی
        list.push([t0 + i * step, c, c * 1.004, c * 0.996, c, 1e6]);
      }
      return ok({ data: { attributes: { ohlcv_list: list } } });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  /* ۳۰ دسامبر — سفارشِ لیمیتِ سولانا آدرس‌هایش را با sha256 می‌سازد؛ این‌جا نسخه‌ی کوچکِ خودِ استاندارد (FIPS 180-4)، تا آدرس‌ها در کاوشگرها واقعی باشند */
  const getBytes = (v) => v instanceof Uint8Array ? v : Uint8Array.from(String(v).slice(2).match(/../g) || [], (x) => parseInt(x, 16));
  const SHA_K = (() => { const k = []; for (let n = 2; k.length < 64; n++) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) p = false; if (!p) continue;
    let lo = 0n, hi = 1n << 40n; const N = BigInt(n) << 96n; while (hi - lo > 1n) { const m = (lo + hi) >> 1n; if (m * m * m <= N) lo = m; else hi = m; } k.push(Number(lo & 0xffffffffn)); } return k; })();
  const sha256 = (v) => {
    const b = getBytes(v), n = b.length, m = new Uint8Array(((n + 72) >> 6) << 6); m.set(b); m[n] = 128; new DataView(m.buffer).setUint32(m.length - 4, n * 8);
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], r = (x, c) => (x >>> c) | (x << (32 - c)), d = new DataView(m.buffer);
    for (let o = 0; o < m.length; o += 64) {
      const w = []; for (let i = 0; i < 64; i++) w[i] = i < 16 ? d.getUint32(o + i * 4) : (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
      let [a, B, c, D, e, f, g, H] = h;
      for (let i = 0; i < 64; i++) { const t = (H + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0, u = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & B) ^ (a & c) ^ (B & c))) | 0; H = g; g = f; f = e; e = (D + t) | 0; D = c; c = B; B = a; a = (t + u) | 0; }
      [a, B, c, D, e, f, g, H].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
    }
    return "0x" + h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  };
  window.ethers = {
    getBytes, sha256,
    Interface, JsonRpcProvider, BrowserProvider, JsonRpcSigner, Contract,
    getAddress: a => a,
    id: fakeId,
    formatUnits, parseUnits,
    MaxUint256: (1n << 256n) - 1n,
  };
  window.__STUB_READY__ = true;
})();
