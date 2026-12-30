/* =====================================================================
   آیا هنوز صرافی‌ای این توکن را برای فروش قیمت می‌دهد؟
   =====================================================================
   این ماژول **خالص** است: هیچ چیزی را خودش fetch نمی‌کند مگر آنچه از بیرون
   به‌اش تزریق شده (`opts.fetchImpl`، `opts.now`، ...). دلیلش این نیست که
   fetch گران است؛ دلیلش این است که بدون تزریق، هیچ تستی نمی‌تواند رفتار
   این ماژول را در Node بدون شبکه‌ی واقعی بسنجد — و این کانتینر اصلاً به
   Base RPC دسترسی ندارد.

   ✅ وصل است و زنده: `worker/index.js` همین ماژول را import می‌کند و از دو
   جا صدایش می‌زند — اندپوینتِ `/vd/<آدرس>` و ساختِ کارتِ پیش‌نمایشِ
   `/t/<آدرس>` (که جمله‌ی حکم را از همین‌جا می‌گیرد). `worker/og.js` هم
   verdict را به‌عنوان آرگومان می‌گیرد.
   ⚠️ این‌جا قبلاً نوشته بود «هنوز به هیچ‌جا وصل نیست». آن جمله بعد از
   وصل‌شدن پاک نشد و **دو بار** خواننده را به این نتیجه رساند که کارت
   حکم را نشان نمی‌دهد. کامنتِ کهنه از کامنتِ نبوده بدتر است: خواننده به آن
   اعتماد می‌کند. اگر روزی اتصال عوض شد، همین‌جا هم عوض شود.

   ⚠️ در Workers کِکاک۲۵۶ نیست، پس چهار سلکتور تابع را نمی‌شود این‌جا
   محاسبه کرد — هرکدام دستی نوشته شده، کنار امضای کاملش. یک سلکتورِ
   دستیِ بی‌تست دقیقاً همان کلاس باگی است که این مخزن را یک بار گزیده؛
   worker/test.mjs همه را از رویِ امضا با ethers.id بازمحاسبه می‌کند.
   ===================================================================== */

// فقط برای فهمیدنِ اینکه یک کلیدِ واقعیِ v4 اصلاً این توکن را در بر دارد یا
// نه (کدام ضدجفتش مجاز است تصمیمی است که همین‌جا، در VD_V4_STAGE_COUNTERS
// پایین‌تر گرفته می‌شود، نه در v4index.js) — worker/v4index.js خودش هیچ
// fetchی ندارد، پس این ایمپورت هیچ چیزی را از «خالص‌بودنِ» این ماژول کم
// نمی‌کند.
import { keyUsableFor } from "./v4index.js";
// کِکاک۲۵۶ خودکفا — فقط برای آدرسِ CREATE2ِ استخرهای کارخانه‌ی سومِ Slipstream (clMetaPoolAddr)
import { keccak256, hexToBytes, bytesToHex, utf8Bytes } from "./keccak.js";
// بایت‌کدِ runtime همان V4RoundTrip.sol (تولیدشده؛ contracts/script/build_roundtrip.sh) — فقط در stateOverride می‌نشیند
import { V4RT_ADDRESS, V4RT_CODE } from "./v4_roundtrip_code.js";

import { MULTICALL3, encodeAggregate3, decodeAggregate3 } from "./multicall3.js";

// quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96))
export const SEL_CL_UINT24 = "0xc6a5026a";
// quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96))
// ⚠️ شکل تاپل با CL_UINT24 یکی به‌نظر می‌رسد، ولی چون نوعِ میدانِ چهارم فرق
// دارد (int24 به‌جای uint24) سلکتور هم فرق می‌کند — کپی از آن یکی اشتباه است.
export const SEL_CL_INT24 = "0x9e7defe6";
// quoteExactInputSingleV3(address pool,address tokenIn,uint256 amountIn,uint160 sqrtPriceLimitX96) — متاکوترِ
// کارخانه‌ی سومِ Slipstream؛ برخلافِ دو کوترِ بالا *آدرسِ استخر* می‌گیرد، نه جفت و کلید.
// ⚠️ ⚠️ در Workers کِکاک۲۵۶ نیست، پس این سلکتور هم مثل بقیه دستی نوشته شده؛
// worker/test.mjs آن را با keccak.js (و با ethers.id) از رویِ امضا بازمحاسبه می‌کند.
export const SEL_CL_META = "0x0a674142";
// getAmountsOut(uint256 amountIn,(address from,address to,bool stable,address factory)[] routes)
export const SEL_SOLIDLY = "0x5509a1ac";
// getAmountsOut(uint256 amountIn,address[] path)
export const SEL_V2 = "0xd06ca61f";
// quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))
export const SEL_V4_SINGLE = "0xaa9d21cb";

export const WETH_ADDR = "0x4200000000000000000000000000000000000006";
export const USDC_ADDR = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // ۶ رقم اعشار
export const NATIVE_ADDR = "0x0000000000000000000000000000000000000000"; // اتر بومی، currency0 همیشه در v4

/* در Uniswap v4 استخرِ WETH پوشیده وجود ندارد؛ ارزِ متقابلِ کانونیک اترِ
   بومی است که آدرسش address(0) است. پس وقتی outAddr مرحله WETH است، ردیفِ
   v4 باید به‌جای WETH با اترِ بومی کوت بگیرد. جدول بسته است تا هم این
   قاعده فقط همین‌جا نوشته شود، هم worker/test.mjs بتواند خودش را پین کند.
   مرحله‌ی USDC دست‌نخورده می‌ماند — USDC در v4 هم یک ERC-20 واقعی است، پس
   با نبودش در این جدول به خودش نگاشت می‌شود. */
export const VD_V4_COUNTER = Object.freeze({
  [WETH_ADDR.toLowerCase()]: NATIVE_ADDR,
});

/* حداکثر چند پروبِ کلید-واقعی به‌ازای هر مرحله (WETH/USDC) اضافه می‌شود —
   یک توکن با ده‌ها استخرِ واقعی نباید batch را باد کند؛ v4index.js خودش
   هم روی V4_MAX_KEYS سقف دارد، این یکی سقفِ *مصرفِ* آن‌جاست، نه سقفِ ذخیره. */
export const VD_V4_REAL_MAX = 4;

/* کلیدهای واقعی (opts.v4Keys در buildProbe) از رویِ لاگِ Initialize خودِ
   PoolManager آمده‌اند (worker/v4index.js) — یعنی یک استخرِ *واقعیِ* این
   توکن با یک ضدجفتِ مشخص. ولی یک استخرِ واقعی که توکن را با یک توکنِ کاملاً
   نامرتبط جفت کرده باشد، یک استخرِ واقعی *هست* ولی کوت‌گرفتن از آن هیچ‌چیز
   درباره‌ی «خروج» اثبات نمی‌کند — پس تنها وقتی این کلید پروب می‌شود که
   ضدجفتش یکی از همان ضدجفت‌هایی باشد که آن مرحله (VD_V4_COUNTER هم همین
   منطق را برای حدس‌ها دارد) از قبل به‌عنوانِ راهِ خروج می‌شناسد. در v4 سمتِ
   اتر می‌تواند بومی باشد یا پوشیده، برای همین مرحله‌ی WETH دو ورودی دارد.
   جدول بسته است تا هم این قاعده فقط همین‌جا نوشته شود، هم worker/test.mjs
   بتواند خودش را پین کند. */
export const VD_V4_STAGE_COUNTERS = Object.freeze({
  [WETH_ADDR.toLowerCase()]: [NATIVE_ADDR, WETH_ADDR],
  [USDC_ADDR.toLowerCase()]: [USDC_ADDR],
});

/* ⚠️ این فهرست فقط برای batchِ eth_call است، نه برای یک تماسِ تکی — یک
   اندپوینت فقط وقتی حق دارد این‌جا باشد که واقعاً batch را با موفقیت جواب
   داده باشد؛ جواب‌دادن به یک تماسِ تکی چیزی را اثبات نمی‌کند. اندازه‌گیریِ
   ۱۳ سپتامبر ۲۰۲۶ (control = ۱ تماس ×۳، batch = ۱۸ تماس ×۵، HTTP واقعی،
   user-agentِ مرورگر):
     https://base.publicnode.com         control 3/3   batch 5/5
     https://base.gateway.tenderly.co    control 3/3   batch 3/5
     https://base.meowrpc.com            control 1/3   batch 0/5
     https://base.drpc.org               control 3/3   batch 0/5
     https://mainnet.base.org            control 3/3   batch 0/5
   سه‌تای زیر عمداً بیرون‌اند، نه اینکه یادمان رفته باشد:
     - base.meowrpc.com   → batch 0/5 (و حتی control هم 1/3 بود؛ اندپوینتِ
       ناپایدار، نه فقط بدونِ batch)
     - base.drpc.org      → batch 0/5 (تماسِ تکی همیشه جواب داد، batch هرگز)
     - mainnet.base.org   → batch 0/5 (همان داستان؛ تماسِ تکی سالم، batch هیچ)
   این سه هرگز به این فهرست برنگردند مگر با یک اندازه‌گیریِ batch تازه که
   خلافِ همین جدول را نشان دهد — «تماسِ تکی جواب داد» کافی نیست.
   ⚠️ قبلاً این‌جا نوشته بود «همان فهرست و همان ترتیبِ CHAIN.rpcs در
   web/index.html». آن دیگر درست نیست و عمدی است، نه یک ناهماهنگیِ فراموش‌شده:
   مرورگر (web/index.html) هر تماس را تکی می‌زند، هرگز batch نمی‌سازد، پس
   فهرستِ آن‌جا این اندازه‌گیری را اصلاً نمی‌بیند و باید دست‌نخورده با هر پنج
   اندپوینت بماند. این‌جا (سمتِ Worker، جایی که buildProbe یک batchِ ۱۸تایی
   می‌سازد) تنها دو اندپوینتِ اثبات‌شده کافی است. */
export const VD_RPCS = [
  "https://base.publicnode.com",
  "https://base.gateway.tenderly.co",
];

/* سقفِ تعدادِ اندپوینتی که یک درخواستِ /vd می‌تواند امتحان کند — برای
   محدودکردنِ تأخیر، نه برای صرفه‌جویی؛ هر اندپوینتِ اضافه یک تایم‌اوتِ
   کامل (timeoutMs) دیگر به بدترین‌حالت اضافه می‌کند. باید همیشه *حداقل*
   به‌اندازه‌ی تعدادِ کاندیدهای batch-capable باشد — یعنی امروز حداقل ۳:
   دو تای VD_RPCS بالا، به‌علاوه‌ی env.BASE_RPC وقتی ست شده باشد (Change 3،
   baseRpcsFor در worker/index.js). اگر این عدد از تعدادِ کاندیدها کمتر
   شود، یک تک‌هیچکاپ می‌تواند کلِ فهرست را قبل از رسیدن به اندپوینتِ سالم
   تمام کند و verdict بی‌جهت به "نامعلوم" تنزل پیدا کند — دقیقاً همان
   باگی که این فایل امروز رفع کرد (توضیحِ بالای همین فایل). */
export const VD_MAX_ENDPOINTS = 3;

export const VD_NOTIONAL_USD = 100;

/* جدول صرافی‌ها — دقیقاً همین ردیف‌ها، نه بیشتر نه کمتر.
   کارمزدِ ۱۰۰۰۰ برای uniswap-v3 عمداً کنار گذاشته نشده (آن یکی که کنار
   گذاشته شده کارمزدِ ۱۰۰۰۰۰ نیست — این‌جا اصلاً چنین ردیفی وجود ندارد؛
   سطحِ استیبل-به-استیبلِ یونی‌سواپ که کنار گذاشته شده هرگز جزوِ این چهار
   کارمزد نبوده). جمعِ فراخوانی‌ها بدونِ کلیدهای واقعی همیشه ۳۲ تاست:
   ۳+۳+۶+۵+۵+۲+۱+۱+۱+۱+۴. با کلیدهای واقعی (opts.v4Keys در buildProbe) تا
   VD_V4_REAL_MAX=۴ تای دیگر به‌ازای هر مرحله اضافه می‌شود، یعنی حداکثر ۳۶.
   ۲۰ نوامبر ۲۰۲۶: ردیفِ aerodrome-cl-3 (کارخانه‌ی سوم) پنج تماس اضافه کرد و
   جمع از ۲۷ به ۳۲ رسید؛ همین پنج تماس هم در همان batchِ هر مرحله می‌روند،
   پس باز هم ساب‌ریکوئستِ تازه‌ای به کلادفلر اضافه نمی‌شود.
   ۷ اکتبر ۲۰۲۶: tickSpacing ۱۰ به aerodrome-cl اضافه شد (سهام توکنیزه‌ی
   Coinbase آن‌جا معامله می‌شوند) و جمع از ۲۶ به ۲۷ رسید. این تماس‌ها در
   *یک* batch از JSON-RPC به‌ازای هر مرحله می‌روند، پس ساب‌ریکوئستِ تازه‌ای
   به کلادفلر اضافه نمی‌شود؛ فقط همان batch یک تماس بزرگ‌تر می‌شود.
   ⚠️ این کامنت یک‌بار کهنه ماند و همین‌جا («۲۱ تاست»، بدونِ قیدِ «بدون
   کلیدهای واقعی») یک روزِ تمام هزینه داشت — با هر تغییرِ این عدد، همین‌جا
   هم عوض شود.
   ⚠️ هر ردیفی که این‌جا اضافه شود باید در GT_DEX_TO_VENUE در
   worker/index.js هم شناسه‌ی دکسش بیاید، وگرنه گاردِ پوشش هرگز آن صرافی را
   نمی‌بیند و حکمِ منفی برایش بی‌صدا غیرممکن می‌شود. تست هر دو سو را می‌پیماید.
   ⚠️ استثنا: یک ردیفِ positive-only (VD_POSITIVE_ONLY) اصلاً حکمِ منفی
   نمی‌سازد، پس نه لازم دارد در آن جدول باشد و نه *مجاز* است باشد — تست
   همین را هم می‌پیماید. امروز فقط uniswap-v4 این‌طور است. */
export const VD_VENUES = [
  { id: "uniswap-v3", kind: "CL_UINT24",
    to: "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a", keys: [500, 3000, 10000] },
  { id: "pancake-v3", kind: "CL_UINT24",
    to: "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997", keys: [500, 2500, 10000] },
  { id: "aerodrome-cl", kind: "CL_INT24",
    /* این کوتر متعلق به کارخانه‌ی 0xf8f2…061Ef است — همان که GeckoTerminal
       با دکسِ aerodrome-slipstream-3 برچسب می‌زند، نه aerodrome-slipstream. */
    to: "0x514c8B5f54112481E28028F1166Bd78501089259", keys: [1, 10, 50, 100, 200, 2000] },
  { id: "aerodrome-cl-v1", kind: "CL_INT24",
    /* کارخانه‌ی قدیمیِ Slipstream (0x5e7B…809A، برچسبِ GeckoTerminal
       aerodrome-slipstream) کوترِ خودش را دارد و کوترِ ردیفِ aerodrome-cl
       بالا رویِ استخرهای آن ریورت می‌کند. این آدرس ۲۴ سپتامبر ۲۰۲۶
       رویِ زنجیره تأیید شد: factory() برابرِ 0x5e7B…809A برگشت و یک
       کوتِ زنده برای WETH→USDC گرفت. */
    to: "0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0", keys: [1, 50, 100, 200, 2000] },
  /* کارخانه‌ی سومِ Slipstream (Dromos Labs، ۲۱ اکتبر ۲۰۲۶؛ منبع:
     github.com/dromos-labs/metadex-slipstream-public،
     deployment-addresses/cl-base.json) — حدود ۲۷٪ سواپ‌های CLِ Base.
     GeckoTerminal استخرهایش را با دکسِ aero-slipstream-base برچسب می‌زند.
     QuoterV2 ندارد؛ فقط یک متاکوتر دارد که تابعش
     quoteExactInputSingleV3(pool, tokenIn, amountIn, sqrtPriceLimitX96)
     *آدرسِ استخر* می‌گیرد. آدرسِ استخر قطعی است: CREATE2 با deployer =
     کارخانه، salt = keccak256(abi.encode(token0, token1, tickSpacing)) با
     token0 < token1، و initCodeHash = هشِ کلونِ مینیمالِ EIP-1167 روی
     poolImpl (clMetaPoolAddr). ۱۹ نوامبر ۲۰۲۶ رویِ Base تأیید شد: بردارِ
     USDC/ANTc/۱۰ برابرِ factory.getPool شد، کوتِ زنده برگشت، و یک سواپِ
     واقعی از روترِ همین کارخانه با اجراکننده‌ی ما موفق بود.
     متاکوتر روی آدرسی که استخر ندارد ریوِرت می‌کند — پس CL_META در
     verdictFrom مثلِ CL_INT24 رفتار می‌کند. کلیدها همان ردیفِ کلاینتند. */
  { id: "aerodrome-cl-3", kind: "CL_META",
    to: "0x1dDfeC5058180C207F55BB77D95AcDd0d8227868",
    factory: "0x9CB220581b91b0C83223012FE69688b92aD07a76",
    poolImpl: "0x1642634C8CB1C9f1B84c9a1a08534F8c3F4E89f8",
    keys: [1, 10, 50, 100, 200] },
  { id: "aerodrome", kind: "SOLIDLY",
    to: "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43",
    factory: "0x420DD381b31aEf6683db6B902084cB0FFECe40Da", keys: [false, true] },
  { id: "baseswap", kind: "V2", to: "0x327Df1E6de05895d2ab08513aaDD9313Fe505d86", keys: [null] },
  { id: "sushiswap", kind: "V2", to: "0x6BDED42c6DA8FBf0d2bA55B2fa120C5e0c8D7891", keys: [null] },
  { id: "alienbase", kind: "V2", to: "0x8c1A3cF8f83074169FE5D7aD50B978e1cD6b37c7", keys: [null] },
  /* روترِ خودِ Uniswap نسخه‌ی ۲ روی Base. تا امشب در فهرست نبود و همین یکی
     از هفت توکنِ اولین گزارش را بی‌دلیل «نامعلوم» می‌کرد: استخر داشت، ما
     جایی برای پرسیدن نداشتیم. آدرس از صفحه‌ی رسمیِ استقرارهای Uniswap
     نسخه‌ی ۲ خوانده شد، نه حدس. کارخانه‌اش
     0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6 است و اینجا لازم نیست —
     getAmountsOut خودش از روترِ خودش کارخانه را می‌شناسد. */
  { id: "uniswap-v2", kind: "V2", to: "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24", keys: [null] },
  /* Uniswap v4 روی Base — آدرسِ V4Quoter از Uniswap/contracts/deployments/8453.md
     و برچسبِ تأییدشده‌ی BaseScan «Uniswap V4: Quoter» خوانده شد. کوتر id
     استخر می‌خواهد، نه آدرسِ توکن؛ id هشِ PoolKey است، پس از رویِ آدرسِ توکن
     قابلِ‌بازیابی نیست — این چهار جفتِ (fee, tickSpacing) چهار PoolKeyِ
     استانداردِ بدونِ هوک‌اند که فقط *حدس* می‌زنیم؛ استخرهای هوک‌دار عمداً
     در دسترسِ این ردیف نیستند. یک کوتِ مثبت اینجا اثباتِ واقعیِ فروش است،
     ولی یک ریوِرت فقط یعنی حدسِ ما غلط بود یا استخر هوک دارد — هیچ‌چیزی
     اثبات نمی‌کند. به همین دلیل این ردیف positive-only است (VD_POSITIVE_ONLY)
     و هرگز، تحتِ هیچ شرایطی، نباید در GT_DEX_TO_VENUE در worker/index.js
     ظاهر شود — برخلافِ هر ردیفِ دیگرِ این جدول. */
  { id: "uniswap-v4", kind: "V4_SINGLE",
    to: "0x0d5e0F971ED27FBfF6c2837bf31316121532048D",
    keys: [[100, 1], [500, 10], [3000, 60], [10000, 200]] },
];

const VENUE_KIND_BY_ID = new Map(VD_VENUES.map((v) => [v.id, v.kind]));

/* ---------------------------------------------------------------------
   رمزگذاریِ دستیِ ABI — بدون هیچ کتابخانه‌ای (Workers چیزی مثل ethers را
   بارگذاری‌شده ندارد و این ماژول باید خودکفا باشد).
   هرچهار شکل در worker/test.mjs بایت‌به‌بایت با ethers.Interface سنجیده
   می‌شوند؛ خودِ این رمزگذاری «طلای» تست است.
   --------------------------------------------------------------------- */
const WORD = 64; // یک کلمه‌ی ABI = ۳۲ بایت = ۶۴ نویسه‌ی هگز

export function wordAddr(addr) {
  return String(addr).toLowerCase().replace(/^0x/, "").padStart(WORD, "0");
}

export function wordUint(n) {
  return BigInt(n).toString(16).padStart(WORD, "0");
}

function wordBool(b) {
  return wordUint(b ? 1 : 0);
}

/* تاپلِ (tokenIn,tokenOut,amountIn,fee|tickSpacing,sqrtPriceLimitX96) کاملاً
   ایستا است، پس کالدیتا فقط سلکتور + پنج کلمه است — هیچ آفستی لازم نیست.
   میدانِ چهارم برای CL_INT24 در واقع int24 امضادار است؛ همه‌ی tickSpacing
   هایی که می‌فرستیم مثبت‌اند، پس چپ‌چینِ صفر درست است — برای یک مقدارِ
   منفی باید علامت را با تکرارِ بیتِ نشانه چپ‌چین می‌کردیم (sign extension)
   که این‌جا هرگز رخ نمی‌دهد. */
export function encodeQuoteSingle(selector, tokenIn, tokenOut, amountIn, feeOrTickSpacing) {
  return (
    "0x" + selector.slice(2) +
    wordAddr(tokenIn) + wordAddr(tokenOut) + wordUint(amountIn) +
    wordUint(feeOrTickSpacing) + wordUint(0) // sqrtPriceLimitX96 = بدون محدودیت
  );
}

/* آدرسِ استخرِ کارخانه‌ی سومِ Slipstream — CREATE2 با deployer = factory:
     salt = keccak256(abi.encode(address token0, address token1, int24 tickSpacing))
     initCodeHash = keccak256(0x3d602d80600a3d3981f3363d3d373d3d3d363d73 ‖ poolImpl ‖ 5af43d82803e903d91602b57fd5bf3)
     آدرس = keccak256(0xff ‖ factory ‖ salt ‖ initCodeHash)[12:]
   token0 همیشه عددیِ کوچک‌تر است؛ ترتیبِ آرگومان‌ها و بزرگیِ حروفِ آدرس بی‌اثر
   است. خروجی کوچک‌حرف و با 0x است. tickSpacing مثبت است (int24 بدونِ علامت
   چپ‌چین می‌شود، مثل encodeQuoteSingle). */
export function clMetaPoolAddr(factory, poolImpl, a, b, tickSpacing) {
  const x = String(a).toLowerCase().replace(/^0x/, "");
  const y = String(b).toLowerCase().replace(/^0x/, "");
  const [t0, t1] = BigInt("0x" + x) < BigInt("0x" + y) ? [x, y] : [y, x];
  const salt = keccak256(hexToBytes(t0.padStart(WORD, "0") + t1.padStart(WORD, "0") + wordUint(tickSpacing)));
  const initCodeHash = keccak256(hexToBytes(
    "3d602d80600a3d3981f3363d3d373d3d3d363d73" + wordAddr(poolImpl).slice(24) + "5af43d82803e903d91602b57fd5bf3"));
  const h = keccak256(hexToBytes(
    "ff" + wordAddr(factory).slice(24) + bytesToHex(salt) + bytesToHex(initCodeHash)));
  return "0x" + bytesToHex(h).slice(24);
}

/* getAmountsOut(uint256,address[]) — امضای V2. آرایه پویاست: بعد از دو
   کلمه‌ی سر (amountIn، آفستِ آرایه) بدنه با طولِ آرایه شروع می‌شود. چون
   آدرس نوعِ ایستاست، هر عضو فقط یک کلمه است — نه یک آفستِ دیگر. */
export function encodeV2GetAmountsOut(amountIn, path) {
  const head = wordUint(amountIn) + wordUint(0x40);
  const body = wordUint(path.length) + path.map(wordAddr).join("");
  return "0x" + SEL_V2.slice(2) + head + body;
}

/* getAmountsOut(uint256,(address,address,bool,address)[]) — امضای SOLIDLY.
   هر عضوِ آرایه یک تاپلِ کاملاً ایستاست (۴ میدانِ ایستا)، پس مثل V2 هر عضو
   فقط چهار کلمه‌ی پشتِ‌سرهم است، بدون آفستِ جداگانه برای خودِ تاپل. */
function encodeSolidlyGetAmountsOut(amountIn, routes) {
  const head = wordUint(amountIn) + wordUint(0x40);
  const body =
    wordUint(routes.length) +
    routes.map((r) => wordAddr(r.from) + wordAddr(r.to) + wordBool(r.stable) + wordAddr(r.factory)).join("");
  return "0x" + SEL_SOLIDLY.slice(2) + head + body;
}

/* quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) — امضای
   V4_SINGLE. PoolKey کاملاً ایستاست، پس مستقیم داخلِ سرِ تاپلِ بیرونی جا
   می‌شود و آفستِ جداگانه‌ی خودش را نمی‌گیرد؛ فقط hookData که bytes است
   دینامیک است و آفستش نسبت‌به شروعِ خودِ تاپل حساب می‌شود (۸ کلمه‌ی سر).
   exactAmount اینجا uint128 است، نه uint256 — یک مقدارِ بزرگ‌تر باید ردیف
   را حذف کند، نه اینکه بی‌صدا بریده شود و کوتِ توکنِ دیگری را بپرسد.

   ⚠️ این نسخه یک PoolKeyِ *کامل* می‌گیرد (currency0/currency1/fee/
   tickSpacing/hooks آماده)، نه اینکه خودش جفت را مرتب کند یا hooks را حدس
   بزند — با یک کلیدِ واقعی (worker/v4index.js) ترتیب و hooks از قبل معلوم
   و داده‌شده‌اند، نه چیزی که این‌جا از رویِ آدرس دوباره ساخته شود.
   zeroForOne از رویِ tokenIn === currency0 گرفته می‌شود، *نه* از رویِ
   مقایسه‌ی عددیِ آدرس — با یک کلیدِ واقعی ترتیب را خودِ رویدادِ Initialize
   گفته، نه چیزی که این‌جا دوباره از رویِ بزرگی/کوچکیِ آدرس استنتاج شود. */
export function encodeV4QuoteExactInputSingleKey(key, tokenIn, amountIn) {
  if (BigInt(amountIn) >= 2n ** 128n) return null; // بیش از ظرفیتِ uint128 — هرگز ماسک/برش
  if (!key) return null;

  const t = String(tokenIn).toLowerCase();
  const c0 = String(key.currency0).toLowerCase();
  const c1 = String(key.currency1).toLowerCase();
  if (t !== c0 && t !== c1) return null; // tokenIn اصلاً در این کلید نیست
  const zeroForOne = t === c0;

  const head =
    wordUint(0x20) +           // آفستِ تاپل؛ چون hookData بایتی درونش هست، تاپل دینامیک است
    wordAddr(key.currency0) +  // به همان ترتیبی که خودِ کلید می‌گوید — این‌جا دوباره مرتب نمی‌شود
    wordAddr(key.currency1) +
    wordUint(key.fee) +        // uint24
    wordUint(key.tickSpacing) + // int24؛ decodeInitializeLog همیشه مثبت می‌دهد، پس چپ‌چینِ صفر درست است
    wordAddr(key.hooks) +
    wordBool(zeroForOne) +
    wordUint(amountIn) +
    wordUint(0x100) +          // آفستِ hookData، نسبت‌به شروعِ تاپل = ۸ کلمه‌ی سر
    wordUint(0);               // طولِ hookData

  return "0x" + SEL_V4_SINGLE.slice(2) + head;
}

/* نسخه‌ی حدسی — همان امضای صادرشده و همان بایت‌های خروجیِ امروز، حالا فقط
   با مرتب‌کردنِ جفت و delegate به تابعِ بالا با hooks=NATIVE_ADDR (همان
   حدسِ «بدونِ هوک»ِ همیشگی). worker/test.mjs این را بایت‌به‌بایت پین می‌کند،
   پس این تغییر نباید حتی یک بایتِ خروجی را عوض کند. */
export function encodeV4QuoteExactInputSingle(tokenIn, tokenOut, amountIn, fee, tickSpacing) {
  const a = BigInt(String(tokenIn).toLowerCase());
  const b = BigInt(String(tokenOut).toLowerCase());
  const currency0 = a < b ? tokenIn : tokenOut;
  const currency1 = a < b ? tokenOut : tokenIn;

  return encodeV4QuoteExactInputSingleKey(
    { currency0, currency1, fee, tickSpacing, hooks: NATIVE_ADDR },
    tokenIn,
    amountIn,
  );
}

/* ---------------------------------------------------------------------
   sellAmountFrom — قیمتِ دلاری → مقدارِ خامِ توکن معادلِ VD_NOTIONAL_USD.
   با اعداد اعشاری کار نمی‌کنیم (سرریز/گردشِ کف‌شناور برای قیمت‌های خیلی
   ریز یا خیلی بزرگ واقعی است)؛ رشته‌ی اعشاری را دستی به BigIntِ مقیاس‌شده
   تبدیل می‌کنیم و همه‌جا تقسیمِ صحیح انجام می‌دهیم.
   --------------------------------------------------------------------- */
const PRICE_PREC = 18; // تعداد رقمِ اعشاریِ نگه‌داشته‌شده از قیمت، قبل از تقسیم

function priceToDecimalString(v) {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null; // NaN یا بی‌نهایت
    return v.toFixed(30); // toFixed نمادِ علمی نمی‌دهد؛ برای این مقیاس کافی است
  }
  return null;
}

/* رشته‌ی اعشاری → BigIntِ مقیاس‌شده با PRICE_PREC رقمِ اعشار، یا null.
   اعشارِ بیشتر از PRICE_PREC رقم فقط بریده می‌شود (نه گرد به بالا) — یعنی
   نتیجه کمی کوچک‌تر از واقعی، هرگز بزرگ‌تر؛ برای «آیا صفر شد» امن‌تر است. */
function parsePriceToScaled(s) {
  if (!s) return null; // رشته‌ی خالی هم این‌جا رد می‌شود
  const m = /^([+-]?)(\d+)?(?:\.(\d+))?$/.exec(s);
  if (!m || (m[2] === undefined && m[3] === undefined)) return null;
  const negative = m[1] === "-";
  const intPart = m[2] || "0";
  const fracPart = (m[3] || "").slice(0, PRICE_PREC).padEnd(PRICE_PREC, "0");
  const scaled = BigInt(intPart + fracPart);
  return negative ? -scaled : scaled;
}

export function sellAmountFrom(priceUsd, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null;
  const s = priceToDecimalString(priceUsd);
  if (s == null) return null;
  const scaled = parsePriceToScaled(s);
  if (scaled == null || scaled <= 0n) return null;

  const numerator = BigInt(VD_NOTIONAL_USD) * 10n ** BigInt(decimals) * 10n ** BigInt(PRICE_PREC);
  const amount = numerator / scaled; // تقسیمِ صحیح؛ کف می‌گیرد، سرریز نمی‌کند
  return amount > 0n ? amount : null;
}

/* ---------------------------------------------------------------------
   buildProbe / canaryCall
   --------------------------------------------------------------------- */
const V4_ROW = VD_VENUES.find((r) => r.id === "uniswap-v4");

/* فقط ردیف‌های کلیدِ *واقعیِ* v4 برای این مرحله — جدا از buildProbe، چون دو
   جا لازمش داریم و قاعده‌ی «کدام ضدجفت مجاز است» باید فقط یک‌بار نوشته شود:
   یکی داخلِ خودِ buildProbe (ته جدول)، و یکی در گذرِ اثباتِ مثبتِ
   fetchVerdict وقتی مرحله‌ی WETH مبهم مانده.
   ⚠️ خالی‌بودنِ v4Keys باید دقیقاً آرایه‌ی خالی بدهد، نه چیزِ دیگر — همین
   است که «بدونِ کلیدِ واقعی، رفتار بایت‌به‌بایت همان دیروز است» را تضمین
   می‌کند. */
export function buildRealV4Probe(tokenAddr, outAddr, amountIn, v4Keys) {
  const out = [];
  const keys = Array.isArray(v4Keys) ? v4Keys : [];
  if (keys.length === 0 || !V4_ROW) return out;

  const allowed = VD_V4_STAGE_COUNTERS[String(outAddr).toLowerCase()];
  if (!allowed) return out;
  const allowedSet = new Set(allowed.map((a) => String(a).toLowerCase()));

  let appended = 0;
  for (const key of keys) {
    if (appended >= VD_V4_REAL_MAX) break;
    const counter = keyUsableFor(key, tokenAddr);
    if (!counter) continue; // این کلید اصلاً این توکن را ندارد
    if (!allowedSet.has(String(counter).toLowerCase())) continue; // ضدجفتِ این مرحله نیست
    const data = encodeV4QuoteExactInputSingleKey(key, tokenAddr, amountIn);
    if (data == null) continue; // بیش از ظرفیتِ uint128 — ردیف حذف می‌شود، بریده نمی‌شود
    /* poolId فقط روی همین ردیف‌ها می‌نشیند — ردیف‌های حدسیِ v4 هرگز آن را
       ندارند، و همان تفاوت است که شرطِ اولِ v4NoLiquidityProof را بی‌صدا
       نگه می‌دارد: یک حدس هیچ‌وقت نمی‌تواند شاهدِ منفی بسازد. */
    const poolId = typeof key.poolId === "string" && /^0x[0-9a-fA-F]{64}$/.test(key.poolId)
      ? key.poolId : null;
    out.push({
      id: "uniswap-v4", // positive-only؛ تنها استثنا v4NoLiquidityProof است
      key: "real:" + key.fee + ":" + key.tickSpacing,
      to: V4_ROW.to,
      data,
      poolId,
    });
    appended++;
  }
  return out;
}

/* هستهٔ ساختِ ردیف‌های حدسی — دقیقاً همان چیزی که buildProbe همیشه ساخته،
   فقط این‌بار فیلترشده به venueIds (فهرستی از id های VD_VENUES). بدونِ این
   جداسازی، fetchCounterSell (پایین‌تر همین فایل) مجبور بود همین منطقِ
   رمزگذاری را یک‌بارِ دیگر خودش بنویسد — دقیقاً همان کلاسِ «دو مسیرِ
   رمزگذاریِ جدا» که این فایل جای دیگر هم رویش هشدار داده (بالای فایل).
   ⚠️ کلیدهای واقعیِ v4 (buildRealV4Probe) عمداً اینجا نیستند — آن‌ها همیشه
   بیرون از این هسته، فقط داخلِ خودِ buildProbe اضافه می‌شوند؛ fetchCounterSell
   هرگز به کلیدِ واقعیِ v4 نیاز ندارد (venueId اش هرگز uniswap-v4 نیست). */
export function buildProbeFor(tokenAddr, outAddr, amountIn, venueIds) {
  const allow = new Set(Array.isArray(venueIds) ? venueIds : []);
  const out = [];
  for (const row of VD_VENUES) {
    if (!allow.has(row.id)) continue;
    if (row.kind === "CL_UINT24" || row.kind === "CL_INT24") {
      const sel = row.kind === "CL_UINT24" ? SEL_CL_UINT24 : SEL_CL_INT24;
      for (const key of row.keys) {
        out.push({
          id: row.id, key, to: row.to,
          data: encodeQuoteSingle(sel, tokenAddr, outAddr, amountIn, key),
        });
      }
    } else if (row.kind === "CL_META") {
      // quoteExactInputSingleV3(pool, tokenIn, amountIn, 0) — خروجِ توکن همان جهتِ
      // استخر است و نیازی به tokenOut نیست؛ استخر از رویِ (توکن، ضدجفت، کلید) ساخته می‌شود
      for (const key of row.keys) {
        const pool = clMetaPoolAddr(row.factory, row.poolImpl, tokenAddr, outAddr, key);
        out.push({
          id: row.id, key, to: row.to,
          data: "0x" + SEL_CL_META.slice(2) + wordAddr(pool) + wordAddr(tokenAddr) +
            wordUint(amountIn) + wordUint(0), // sqrtPriceLimitX96 = بدون محدودیت
        });
      }
    } else if (row.kind === "SOLIDLY") {
      for (const stable of row.keys) {
        out.push({
          id: row.id, key: stable, to: row.to,
          data: encodeSolidlyGetAmountsOut(amountIn, [
            { from: tokenAddr, to: outAddr, stable, factory: row.factory },
          ]),
        });
      }
    } else if (row.kind === "V2") {
      out.push({
        id: row.id, key: null, to: row.to,
        data: encodeV2GetAmountsOut(amountIn, [tokenAddr, outAddr]),
      });
    } else if (row.kind === "V4_SINGLE") {
      const counter = VD_V4_COUNTER[String(outAddr).toLowerCase()] || outAddr;
      for (const [fee, tickSpacing] of row.keys) {
        const data = encodeV4QuoteExactInputSingle(tokenAddr, counter, amountIn, fee, tickSpacing);
        if (data == null) continue;   // بیش از ظرفیتِ uint128 — ردیف حذف می‌شود، بریده نمی‌شود
        out.push({ id: row.id, key: fee + ":" + tickSpacing, to: row.to, data });
      }
    }
  }
  return out;
}

// همه‌ی idهای VD_VENUES، به همان ترتیبِ جدول — buildProbe از همین برای
// «همه‌ی صرافی‌ها» استفاده می‌کند، تا فقط یک فهرستِ id جایی نوشته شود.
const ALL_VENUE_IDS = VD_VENUES.map((row) => row.id);

export function buildProbe(tokenAddr, outAddr, amountIn, opts) {
  const out = buildProbeFor(tokenAddr, outAddr, amountIn, ALL_VENUE_IDS);

  /* --- کلیدهای واقعیِ v4، پس از همه‌ی حدس‌ها ---
     ⚠️ opts غایب یا opts.v4Keys خالی یعنی خروجی باید بایت‌به‌بایت همان چیزی
     بماند که امروز است — همین شرط دقیقاً همان چیزی است که «۲۱ تای امروز
     دست‌نخورده می‌ماند» را تضمین می‌کند، نه یک قرارداد.
     هر کلید فقط وقتی پروب می‌شود که ضدجفتش (keyUsableFor) یکی از
     ضدجفت‌های مجازِ همین مرحله در VD_V4_STAGE_COUNTERS باشد — این تابع
     خودش هرگز روی «کدام ضدجفت» تصمیم نمی‌گیرد، فقط همان جدول را می‌خواند. */
  for (const item of buildRealV4Probe(tokenAddr, outAddr, amountIn, opts && opts.v4Keys)) {
    out.push(item);
  }

  return out;
}

/* پروبِ زنده‌بودنِ اندپوینت: یک کوتِ WETH→USDC روی uniswap-v3، همیشه همان
   مقدار. اگر این یکی هم جواب نداد، اندپوینت را «مرده» می‌دانیم — نه توکن را
   «غیرقابل‌فروش». */
export function canaryCall() {
  const amountIn = 10000000000000000n; // ۰٫۰۱ WETH
  return {
    to: VD_VENUES[0].to, // آدرسِ کوترِ uniswap-v3، همان ردیفِ اول جدول
    data: encodeQuoteSingle(SEL_CL_UINT24, WETH_ADDR, USDC_ADDR, amountIn, 500),
  };
}

/* ---------------------------------------------------------------------
   رمزگشایی
   --------------------------------------------------------------------- */
function isHexData(hex) {
  return typeof hex === "string" && /^0x([0-9a-fA-F]{2})*$/.test(hex);
}

function hexWordAt(bodyNoPrefix, wordIndex) {
  const start = wordIndex * 64;
  if (bodyNoPrefix.length < start + 64) return null;
  return bodyNoPrefix.slice(start, start + 64);
}

/* بازگشتِ (uint256 amountOut,uint160,uint32,uint256) — تاپلِ ایستا، ۴ کلمه.
   فقط کلمه‌ی *اول* لازم است؛ کلمه‌ی آخر چیزِ دیگری‌ست (نه amountOut) — پس
   اینجا هرگز نباید «آخرین کلمه» گرفت، برخلافِ شکلِ آرایه‌ای زیر. */
function decodeStatic4(hex) {
  if (!isHexData(hex) || hex === "0x") return null;
  const body = hex.slice(2);
  if (body.length < 256) return null; // کوتاه‌تر از ۴ کلمه → ناقص برای این شکل
  return BigInt("0x" + hexWordAt(body, 0));
}

/* بازگشتِ (uint256 amountOut,uint160,uint32) — متاکوترِ کارخانه‌ی سومِ Slipstream فقط
   سه کلمه برمی‌گرداند، نه چهار. decodeStatic4 این را (چون کوتاه‌تر از ۴ کلمه است)
   ناقص می‌دانست و هر کوتِ زنده «رمزگشایی‌نشده» می‌شد. مثلِ بقیه فقط کلمه‌ی *اول*
   amountOut است. */
function decodeStatic3(hex) {
  if (!isHexData(hex) || hex === "0x") return null;
  const body = hex.slice(2);
  if (body.length < 192) return null; // کوتاه‌تر از ۳ کلمه → ناقص برای این شکل
  return BigInt("0x" + hexWordAt(body, 0));
}

/* بازگشتِ یک مقدارِ ایستایِ تک‌کلمه‌ای — balanceOf(address)، fee()، tickSpacing().
   هرسه دقیقاً یک uint256/uint24/int24 در یک کلمه برمی‌گردانند؛ decodeStatic4
   این‌ها را رد می‌کرد چون کوتاه‌تر از ظرفیتِ آن (۴ کلمه) است. tickSpacing در
   واقع int24 امضادار است، ولی مقادیرِ واقعیِ آن (۱، ۵۰، ۱۰۰، ۲۰۰، ۲۰۰۰) همیشه
   مثبت‌اند، پس خواندنِ بی‌علامت همیشه درست است — دقیقاً همان فرضِ
   encodeQuoteSingle بالاتر برای همین میدان. */
function decodeStatic1(hex) {
  if (!isHexData(hex) || hex === "0x") return null;
  const body = hex.slice(2);
  if (body.length < 64) return null; // کوتاه‌تر از ۱ کلمه → ناقص
  return BigInt("0x" + hexWordAt(body, 0));
}

/* بازگشتِ (uint256 amountOut,uint256 gasEstimate) — v4 فقط دو کلمه برمی‌گرداند،
   نه چهار. decodeStatic4 این را رد می‌کرد چون کوتاه‌تر از ظرفیتِ آن است، در
   حالی که یک بازگشتِ v4 معتبر است. کلمه‌ی *اول* amountOut است؛ کلمه‌ی آخر
   gasEstimate است و اینجا هرگز نباید گرفته شود. */
function decodeStatic2(hex) {
  if (!isHexData(hex) || hex === "0x") return null;
  const body = hex.slice(2);
  if (body.length < 128) return null; // کوتاه‌تر از ۲ کلمه → ناقص برای این شکل
  return BigInt("0x" + hexWordAt(body, 0));
}

/* بازگشتِ uint256[] — طول متغیر است، پس برخلافِ static4 این‌جا *آخرین* عضو
   درست است، نه دومی و نه اولی. آفست و طول را واقعی می‌خوانیم، فرض نمی‌کنیم
   آرایه دقیقاً دو عضو دارد. */
function decodeDynamicUintArray(hex) {
  if (!isHexData(hex) || hex === "0x") return null;
  const body = hex.slice(2);
  const offW = hexWordAt(body, 0);
  if (offW == null) return null;
  const offsetBytes = BigInt("0x" + offW);
  if (offsetBytes < 0n || offsetBytes % 32n !== 0n) return null;
  if (offsetBytes > BigInt(body.length / 2)) return null; // آفست بیرون از بدنه
  const offsetWordIdx = Number(offsetBytes / 32n);
  const lenW = hexWordAt(body, offsetWordIdx);
  if (lenW == null) return null;
  const len = BigInt("0x" + lenW);
  if (len <= 0n || len > 100000n) return null; // طولِ نامعقول → زباله، نه یک آرایه‌ی واقعی
  const lastWordIdx = offsetWordIdx + 1 + Number(len) - 1;
  const lastW = hexWordAt(body, lastWordIdx);
  if (lastW == null) return null; // ادعای طول از چیزی که واقعاً رسیده بزرگ‌تر است
  return BigInt("0x" + lastW);
}

export function decodeQuote(kind, hex) {
  if (kind === "CL_UINT24" || kind === "CL_INT24") return decodeStatic4(hex);
  if (kind === "CL_META") return decodeStatic3(hex);
  if (kind === "SOLIDLY" || kind === "V2") return decodeDynamicUintArray(hex);
  if (kind === "V4_SINGLE") return decodeStatic2(hex);
  return null; // نوعِ ناشناخته → نمی‌دانیم، نه صفر
}

/* ---------------------------------------------------------------------
   verdictFrom — قلبِ تصمیم. هرگز از رویِ error.message تصمیم نمی‌گیریم،
   فقط از رویِ کد و شکل.
   canary: { result?, error?:{code} } — همیشه شکلِ CL_UINT24.
   items: هرکدام { kind, result?, error?:{code} }.
   --------------------------------------------------------------------- */
const PROVEN_NEGATIVE_CODES = new Set([3, -32000]); // بازگشتِ ریوِرت JSON-RPC

/* آیا یک صفر (رمزگشایی‌شده یا "0x" خالی) برای این kind اثباتِ «هیچ استخری
   نیست» است؟ برای کوترهای شکلِ CL_UINT24/CL_INT24 و روترهای V2، عدم‌وجودِ
   استخر همیشه ریوِرت می‌کند، پس یک بازگشتِ *موفق* با مقدارِ صفر یا "0x"
   خودش یعنی «این مسیر امتحان شد و صفر داد» — اثباتی.
   ولی getAmountsOut به‌سبکِ Solidly (Aerodrome) وقتی استخر وجود ندارد
   ریوِرت *نمی‌کند*؛ آرامآرام صفر برمی‌گرداند. یعنی «صفر» اینجا با «هیچ‌کاری
   نکردم» از بیرون یک شکل است — دقیقاً همان تله‌ای که یک توکنِ واقعاً
   قابلِ‌فروش را روی مسیرِ زنده‌ی سایت «nosell» کرد: هر پروبِ aerodrome
   (چه key:false چه key:true) روی آن توکن صفرِ رمزگشایی‌شده داد، و کدِ قدیم
   هر دو را «اثباتِ منفی» می‌شمرد. برای SOLIDLY، صفر/​"0x" هرگز به‌تنهایی
   اثبات نیست — فقط یک ریوِرتِ کدِ اثباتی (که برای این قرارداد اصلاً معمول
   نیست، ولی اگر پیش بیاید هنوز اثبات است) کل نتیجه را منفی می‌کند.
   نگاشت بسته است تا هم این قاعده جایی جز اینجا حدس زده نشود، هم
   worker/test.mjs بتواند خودِ همین شیء را پین کند. */
export const VD_ZERO_IS_PROOF = Object.freeze({
  CL_UINT24: true, CL_INT24: true, V2: true, SOLIDLY: false, V4_SINGLE: false,
  /* CL_META مثلِ CL_INT24: متاکوتر روی آدرسی که استخر ندارد (آدرسِ CREATE2ی که
     هرگز ساخته نشده) ریوِرت می‌کند، نه صفر — پس صفرِ *موفق* هم «امتحان شد و
     صفر داد» است. ولی عملاً همیشه ریوِرتِ کد ۳ می‌رسد که خودش اثبات است. */
  CL_META: true,
});

/* v4 را حدس می‌زنیم: چهار PoolKeyِ استاندارد را امتحان می‌کنیم، نه استخرِ
   واقعیِ توکن را. یک کوتِ مثبت اثباتِ واقعیِ فروش است، ولی یک ریوِرت یا
   صفر فقط یعنی حدسِ ما غلط بود یا استخر هوک دارد — هیچ‌چیزی درباره‌ی نبودِ
   فروش اثبات نمی‌کند. پس v4 (و هر venueِ positive-only دیگری) هرگز نباید
   در حلقه‌ی منفیِ verdictFrom شمرده شود؛ فقط رد می‌شود (continue)، نه رد
   می‌شود و اثبات هم می‌کند. جدول بسته است تا این قاعده هم فقط همین‌جا
   نوشته شود، هم worker/test.mjs بتواند خودش را پین کند. */
export const VD_POSITIVE_ONLY = Object.freeze({
  CL_UINT24: false, CL_INT24: false, V2: false, SOLIDLY: false, V4_SINGLE: true,
  // CL_META حدسی نیست: آدرسِ استخر قطعی است (نه حدسِ PoolKey مثلِ v4)، پس ریوِرتش
  // اثباتِ «استخری نیست» است — مثلِ CL_INT24، نه positive-only
  CL_META: false,
});

/* کمترین تعدادِ شاهدِ واقعیِ منفی برای یک حکمِ "nosell".
   ۱۹ شهریور، اندازه‌گیریِ زنده روی یک توکنِ Base: نوزده ریوِرتِ کدِ ۳ و دو
   صفرِ aerodrome. کدِ قبلی آن دو صفر را «باطل‌کننده‌ی کل» می‌شمرد، پس نوزده
   شاهدِ تمیز پاک می‌شد — و چون روترِ سالیدیتی وقتی استخر ندارد صفر می‌دهد نه
   ریوِرت، آن دو صفر تقریباً روی هر توکنِ تازه هست. نتیجه: شاخه‌ی nosell عملاً
   غیرقابلِ‌رسیدن بود (صفر مورد در ۳۱۹ توکنِ زنده).
   حالا صفرِ یک kindِ zero-is-not-proof «رأیِ ممتنع» است: نه اثبات می‌کند، نه
   اثباتِ دیگران را پاک می‌کند. سقفِ پایین همان یک شاهدِ واقعی می‌ماند —
   دقیقاً همان چیزی که پیش از این هم لازم بود — و گاردِ پوششِ
   worker/index.js (baseVenueCovered) سرِ جایش است. */
export const VD_MIN_NEGATIVE_PROOF = 1;

/* ---------------------------------------------------------------------
   شاهدِ «این استخر هیچ اندازه‌ای را پر نمی‌کند» — تنها راهی که یک ردیفِ v4
   می‌تواند منفی اثبات کند
   ---------------------------------------------------------------------
   اندازه‌گیریِ ۱۹ شهریور روی شش توکنِ زنده‌ی v4 (اسکریپتِ v4_pool_truth.py):
   پنج‌تا با هر دو اندازه (۱ واحدِ خام و یک توکنِ کامل) همین را برگرداندند و
   ششمی کوتِ سالم داد — یعنی کوت‌گرفتنِ ما از v4 سالم است، حتی با هوک.
   کوترِ v4 خطای داخلیِ استخر را در UnexpectedRevertBytes(bytes) می‌پیچد؛
   چهار بایتِ *درونی* اسمِ خطا را می‌دهد و NotEnoughLiquidity شناسه‌ی خودِ
   استخر را هم با خودش می‌آورد.
   🔴 این تنها حالتی است که یک ردیفِ positive-only اجازه‌ی اثباتِ منفی دارد، و
   چهار شرط با هم لازم است (تصمیمِ صریحِ حسام، ۱۹ شهریور):
     ۱. کلید از لاگِ Initialize زنجیره ایندکس شده باشد، نه حدسی (یعنی ردیف
        poolId دارد؛ ردیف‌های حدسی هرگز poolId ندارند).
     ۲. خطای درونی دقیقاً NotEnoughLiquidity باشد — از رویِ چهار بایت، نه متن.
     ۳. شناسه‌ی داخلِ خطا با همان کلیدی که فرستادیم یکی باشد.
     ۴. کاناری زنده باشد (همان گاردِ همیشگیِ verdictFrom، بالاتر).
   هر چیزِ دیگر — از جمله PoolNotInitialized که یعنی کلیدِ ما اشتباه بوده —
   هیچ‌چیز اثبات نمی‌کند. */
export const VD_REVERT_WRAPPER = "0x6190b2b0";      // UnexpectedRevertBytes(bytes)
export const VD_NO_LIQUIDITY_SELECTOR = "0x7a5ed734"; // NotEnoughLiquidity(bytes32)

/* بایت‌های ریوِرتِ درونی را از دلِ پوشش بیرون می‌کشد، یا null.
   هرگز پرتاب نمی‌کند و هیچ‌وقت از متن چیزی نمی‌خواند. */
export function innerRevertData(data) {
  if (typeof data !== "string" || !data.startsWith(VD_REVERT_WRAPPER)) return null;
  const body = data.slice(10);
  if (body.length < 128) return null;
  let len;
  try { len = Number(BigInt("0x" + body.slice(64, 128))); } catch (e) { return null; }
  if (!Number.isInteger(len) || len <= 0 || len > 4096) return null;
  const inner = body.slice(128, 128 + len * 2);
  if (inner.length !== len * 2) return null;
  return "0x" + inner;
}

/* آیا این ردیف اثباتِ «استخرِ واقعیِ خودش هیچ اندازه‌ای را پر نمی‌کند» است؟ */
export function v4NoLiquidityProof(item) {
  if (!item || item.kind !== "V4_SINGLE") return false;
  const poolId = typeof item.poolId === "string" ? item.poolId.toLowerCase() : null;
  if (!poolId || !/^0x[0-9a-f]{64}$/.test(poolId)) return false; // شرطِ ۱ — فقط کلیدِ واقعی
  const err = item.error;
  const data = err && typeof err.data === "string" ? err.data : null;
  const inner = innerRevertData(data);
  if (!inner || !inner.toLowerCase().startsWith(VD_NO_LIQUIDITY_SELECTOR)) return false; // شرطِ ۲
  const idInError = "0x" + inner.slice(10, 74).toLowerCase();
  return idInError.length === 66 && idInError === poolId; // شرطِ ۳
}

function decodeItemValue(item) {
  if (!item || item.error || typeof item.result !== "string") return null;
  return decodeQuote(item.kind, item.result);
}

/* ---------------------------------------------------------------------
   bestPositive / canaryUsdPerEth / retPctFrom — «چقدر برگشت»، نه فقط «آیا
   برگشت». هرسه خالص‌اند، هرگز پرتاب نمی‌کنند؛ فقط opts.retOut در
   fetchVerdict آن‌ها را صدا می‌زند، دقیقاً به همان سبکِ observer که
   whyOut/collect پایین‌تر دارند — هیچ‌کدام روی خودِ verdict اثر نمی‌گذارد.
   --------------------------------------------------------------------- */

// بزرگ‌ترین مقدارِ مثبتِ رمزگشایی‌شده در کلِ batch، یا null — از همان
// decodeItemValue بالا که verdictFrom خودش هم استفاده می‌کند (غیرمستقیم)،
// تا قاعده‌ی رمزگشایی جایی جز اینجا دوباره نوشته نشود.
export function bestPositive(batch) {
  try {
    const list = batch && Array.isArray(batch.items) ? batch.items : [];
    let best = null;
    for (const it of list) {
      const v = decodeItemValue(it);
      if (v != null && v > 0n && (best == null || v > best)) best = v;
    }
    return best;
  } catch (e) {
    return null; // هرگز پرتاب نمی‌کند
  }
}

/* قیمتِ دلاریِ ۱ اتر، از رویِ همان کاناریِ همین batch (WETH→USDC،
   uniswap-v3، دقیقاً ۰٫۰۱ WETH). این قیمت هرگز یک منبعِ مستقلِ دیگر نیست —
   همان کوتی است که کاناری برای اثباتِ زنده‌بودنِ اندپوینت گرفته، حالا فقط
   دوباره برای قیمت‌گذاری خوانده می‌شود؛ پس هیچ fetch اضافه‌ای لازم نیست و
   قیمت دقیقاً همان لحظه‌ای است که خودِ کوت گرفته شده.
   باندِ ۵۰ تا ۱۰۰۰۰۰ فقط عقل‌سنجی است: یک عددِ پرت (کاناریِ خراب یا
   رمزگشاییِ غلط) هرگز به‌عنوانِ قیمت پذیرفته نمی‌شود — کاناریِ یک batch هم
   هرگز نباید برای batchِ دیگری خوانده شود، هرکدام قیمتِ لحظه‌ی خودشان‌اند. */
export function canaryUsdPerEth(batch) {
  try {
    const canary = batch && batch.canary;
    if (!canary || canary.error || typeof canary.result !== "string") return null;
    const v = decodeQuote("CL_UINT24", canary.result);
    if (v == null || v <= 0n) return null;
    const price = Number(v) / 1e6 / 0.01;
    if (!Number.isFinite(price) || price < 50 || price > 100000) return null;
    return price;
  } catch (e) {
    return null;
  }
}

// سقفِ بالای یک درصدِ معقول — بالاتر از این یعنی جایی رمزگشایی/قیمت‌گذاری
// غلط شده، نه اینکه واقعاً هزار درصد برگشته؛ retPctFrom چنین چیزی را دور
// می‌ریزد، هرگز کلمپ نمی‌کند.
export const VD_RET_MAX_PCT = 1000;

/* درصدِ برگشتِ یک کوتِ فروش، در برابرِ VD_NOTIONAL_USD ($۱۰۰) — یعنی دقیقاً
   همین سوال: «برای صد دلار خرید، صرافی الان چقدر پس می‌دهد؟»، نه چیزِ
   بیشتر.
   🔴 این عدد قیمتِ «واقعیِ» توکن را اثبات نمی‌کند و نمی‌گوید توکن ارزشش
   چقدر است — فقط می‌گوید استخرها در برابرِ همان صد دلارِ لیست‌شده‌ی بالادست
   چه کوتی می‌دهند؛ پس این تابع همیشه کوت را با قیمتِ لیست‌شده‌ی بالادست
   می‌سنجد، هرگز یک حقیقتِ مستقل درباره‌ی توکن. اسپرد/اسلیپیج/نقدینگیِ کم
   همه‌شان همین‌جا افتاده‌اند.
   یک عددِ غایب («نتوانستیم قیمت‌گذاری کنیم») هرگز صفر نیست — دو معنیِ
   کاملاً متفاوت‌اند، دقیقاً همان قاعده‌ای که why/cause هم رعایت می‌کنند. */
export function retPctFrom(batch, stage) {
  try {
    const best = bestPositive(batch);
    if (best == null) return null;

    let recoveredUsd;
    if (stage === "usdc") {
      recoveredUsd = Number(best) / 1e6; // USDC، ۶ رقم اعشار
    } else if (stage === "weth") {
      const price = canaryUsdPerEth(batch);
      if (price == null) return null;
      recoveredUsd = (Number(best) / 1e18) * price; // WETH، ۱۸ رقم اعشار
    } else {
      return null; // stageِ ناشناخته → هرگز حدس نزن
    }
    if (!Number.isFinite(recoveredUsd)) return null;

    const pct = Math.round((recoveredUsd / VD_NOTIONAL_USD) * 100 * 10) / 10;
    if (!Number.isFinite(pct) || pct <= 0 || pct > VD_RET_MAX_PCT) return null; // پرت → دورریخته، هرگز کلمپ‌شده
    return pct;
  } catch (e) {
    return null;
  }
}

/* ---------------------------------------------------------------------
   برچسبِ «pool: near-empty» — ۲۰ نوامبر ۲۰۲۶ (تصمیمِ مالک: گزینه‌ی الف)
   =========================================================================
   یازده توکنِ تقلبیِ «ANTHROPIC» روی Base استخرِ WETH با کمتر از ۰٫۰۰۰۰۰۲ WETH
   دارند؛ کوتِ فروشِ گرد-و-غبار فنی موفق می‌شود پس /vd می‌گوید "sell". تصمیمِ
   ثابتِ مالک: هیچ آستانه‌ی ret هرگز "sell" را "nosell" نمی‌کند. پس حکم همان
   "sell" می‌ماند و فقط یک برچسبِ *اندازه‌گیری‌شده* کنارش می‌نشیند.
   قواعد:
   - فقط وقتی v==="sell" و ret یا زیرِ VD_NEAR_EMPTY_RET_PCT است یا اصلاً نیست.
     ۲۳ دسامبر: برگشتِ زیرِ ۵ سنت در retPctFrom به ۰٫۰ گرد و null می‌شد، پس خالی‌ترین استخرها
     (HEX، PATOSHI: ۰ تا ۰٫۰۸ دلار) سنجیده نمی‌شدند و سبز می‌ماندند. نبودِ ret دیگر مانعِ خواندن
     نیست؛ برچسب همچنان فقط از خودِ ذخیره‌ی خوانده‌شده می‌آید، نه از نبودِ عدد.
   - فقط استخرِ همان صرافی که کوتِ برنده را داد (V2 یا SOLIDLY)؛ CL/V4 → هیچ
     برچسبی (نامعلوم نامعلوم می‌ماند).
   - ضدجفتِ استخر (WETH/USDC) از رویِ getReserves()+token0() خوانده می‌شود و
     اگر ارزشش زیرِ VD_NEAR_EMPTY_USD بود برچسب می‌نشیند. قیمتِ اتر همان
     canaryUsdPerEthِ همان batchی است که ret را ساخت؛ USDC = یک دلار.
   - هر چیزِ نامشخص (استخر پیدا نشد، خواندن شکست خورد، قیمتِ اتر نبود، مهلت
     یا بودجه کم بود) → null: هرگز استنباط نمی‌شود، هرگز v را عوض نمی‌کند.
   - تصمیم فقط از رویِ شکلِ پاسخ (آدرس/عدد)، هرگز از متنِ خطا. */
export const VD_NEAR_EMPTY_RET_PCT = 5;   // درصدِ برگشتِ صد دلار
export const VD_NEAR_EMPTY_USD = 10;      // ارزشِ سمتِ ضدجفت، دلار
export const SEL_GET_RESERVES = "0x0902f1ac";       // getReserves()
export const SEL_TOKEN0 = "0x0dfe1681";             // token0()
export const SEL_ROUTER_FACTORY = "0xc45a0155";     // factory() روی روترِ V2
export const SEL_V2_GET_PAIR = "0xe6a43905";        // getPair(address,address)
export const SEL_SOLIDLY_GET_POOL = "0x79bc57d5";   // getPool(address,address,bool)

// اندیسِ بزرگ‌ترین کوتِ مثبتِ batch (اولی در تساوی) یا -1 — هم‌قاعده با bestPositive
export function bestPositiveIndex(batch) {
  try {
    const list = batch && Array.isArray(batch.items) ? batch.items : [];
    let best = null, idx = -1;
    for (let i = 0; i < list.length; i++) {
      const v = decodeItemValue(list[i]);
      if (v != null && v > 0n && (best == null || v > best)) { best = v; idx = i; }
    }
    return idx;
  } catch (e) {
    return -1;
  }
}

// یک کلمه‌ی ABI → آدرسِ غیرصفر، یا null
function addrFromWord(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) return null;
  if (!/^0{24}$/.test(hex.slice(2, 26))) return null;
  const a = "0x" + hex.slice(26).toLowerCase();
  return /^0x0{40}$/.test(a) ? null : a;
}

// یک batchِ eth_call (یک ساب‌ریکوئست) → آرایه‌ی نتیجه‌ها (رشته یا null) هم‌ترتیبِ calls، یا null
async function ethCallsOnce(fetchImpl, rpcUrl, calls, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(calls.map((c, i) => ({
        jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ to: c.to, data: c.data }, "latest"] }))),
      signal: ac.signal,
    });
    if (!res || res.status !== 200) return null;
    const body = await res.json();
    if (!Array.isArray(body)) return null;
    const byId = new Map();
    for (const e of body) {
      if (!e || typeof e !== "object" || e.id === undefined || e.id === null) return null;
      byId.set(e.id, e);
    }
    return calls.map((c, i) => {
      const e = byId.get(i + 1);
      return e && !e.error && typeof e.result === "string" ? e.result : null;
    });
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* src: { id, key, stage, rpc, ethUsd } از retOut.src (fetchVerdict). برمی‌گرداند
   "near-empty" یا null. هرگز پرتاب نمی‌کند. V2: ۳ ساب‌ریکوئست (factory، getPair،
   ذخایر)؛ SOLIDLY: ۲ (getPool، ذخایر). */
export async function measureNearEmpty(tokenAddr, src, ret, opts) {
  try {
    if (ret != null && (typeof ret !== "number" || !Number.isFinite(ret) || ret <= 0 || ret >= VD_NEAR_EMPTY_RET_PCT)) return null;
    if (!src || typeof src.id !== "string" || typeof src.rpc !== "string" || !src.rpc) return null;
    const kind = VENUE_KIND_BY_ID.get(src.id);
    if (kind !== "SOLIDLY" && kind !== "V2") return null; // CL/V4/ناشناخته → هیچ برچسبی
    const row = VD_VENUES.find((r) => r.id === src.id);
    if (!row) return null;
    const tok = String(tokenAddr).toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(tok)) return null;

    let counter, usdPer, dec;
    if (src.stage === "weth") {
      counter = WETH_ADDR.toLowerCase(); dec = 18; usdPer = src.ethUsd;
      if (typeof usdPer !== "number" || !Number.isFinite(usdPer) || usdPer <= 0) return null; // قیمتِ اتر نبود → هیچ
    } else if (src.stage === "usdc") {
      counter = USDC_ADDR.toLowerCase(); dec = 6; usdPer = 1;
    } else {
      return null;
    }

    const o = opts || {};
    const fetchImpl = o.fetchImpl || fetch;
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const timeoutMs = o.timeoutMs || 900;
    const noTime = () => deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400);

    let pool = null;
    if (kind === "SOLIDLY") {
      if (typeof src.key !== "boolean" || typeof row.factory !== "string") return null;
      if (noTime()) return null;
      const r = await ethCallsOnce(fetchImpl, src.rpc, [{ to: row.factory,
        data: SEL_SOLIDLY_GET_POOL + wordAddr(tok) + wordAddr(counter) + wordBool(src.key) }], timeoutMs);
      pool = r ? addrFromWord(r[0]) : null;
    } else {
      if (noTime()) return null;
      const r1 = await ethCallsOnce(fetchImpl, src.rpc, [{ to: row.to, data: SEL_ROUTER_FACTORY }], timeoutMs);
      const factory = r1 ? addrFromWord(r1[0]) : null;
      if (!factory || noTime()) return null;
      const r2 = await ethCallsOnce(fetchImpl, src.rpc, [{ to: factory,
        data: SEL_V2_GET_PAIR + wordAddr(tok) + wordAddr(counter) }], timeoutMs);
      pool = r2 ? addrFromWord(r2[0]) : null;
    }
    if (!pool || noTime()) return null;

    const r3 = await ethCallsOnce(fetchImpl, src.rpc, [
      { to: pool, data: SEL_GET_RESERVES }, { to: pool, data: SEL_TOKEN0 }], timeoutMs);
    if (!r3 || typeof r3[0] !== "string" || !/^0x[0-9a-fA-F]{128,}$/.test(r3[0])) return null;
    const token0 = addrFromWord(r3[1]);
    if (!token0) return null;
    const res0 = BigInt("0x" + r3[0].slice(2, 66)), res1 = BigInt("0x" + r3[0].slice(66, 130));
    let counterRes;
    if (token0 === counter) counterRes = res0;
    else if (token0 === tok) counterRes = res1;
    else return null; // استخر جفتِ ما نیست → استنباط نمی‌کنیم
    const usd = (Number(counterRes) / 10 ** dec) * usdPer;
    if (!Number.isFinite(usd) || usd < 0) return null;
    return usd < VD_NEAR_EMPTY_USD ? "near-empty" : null;
  } catch (e) {
    return null;
  }
}

export function verdictFrom({ canary, items }) {
  const list = items || [];

  // مثبت همیشه برنده است — مستقل از وضعیتِ کاناری یا هر چیزِ دیگر.
  for (const it of list) {
    const v = decodeItemValue(it);
    if (v != null && v > 0n) return "sell";
  }

  // کاناری باید ثابت کند اندپوینت زنده است؛ وگرنه هیچ ردی معنا ندارد —
  // یک توکن هرگز روی اندپوینتی که حتی WETH→USDC را قیمت نداد «غیرقابل‌فروش» نیست.
  const canaryVal =
    canary && !canary.error && typeof canary.result === "string"
      ? decodeQuote("CL_UINT24", canary.result)
      : null;
  if (canaryVal == null || canaryVal <= 0n) return null;

  // فهرستِ پروبِ خالی هیچ چیزی را اثبات نمی‌کند — نه اینکه فروشی هست، نه
  // اینکه نیست. اگر اینجا "nosell" برمی‌گرداندیم، «هیچ صرافی‌ای پرسیده
  // نشد» با «همه‌ی صرافی‌ها رد کردند» یکی می‌شد؛ اولی نامعلوم است.
  if (list.length === 0) return null;

  /* با کاناریِ زنده و بدون هیچ مثبتی، هر ردیف یکی از سه چیز است:
       اثبات   — ریوِرتِ کدِ ۳ یا -۳۲۰۰۰، یا (فقط وقتی VD_ZERO_IS_PROOF[kind]
                 راست باشد) "0x" خالی یا رمزگشاییِ صفر.
       ممتنع   — صفر/"0x" از kindی که zero-is-proof نیست (امروز SOLIDLY).
                 🔴 این ردیف هیچ‌چیز نمی‌گوید: روترِ سالیدیتی وقتی استخر ندارد
                 صفر می‌دهد. پس نه اثبات می‌شود (همان رفعِ ۷ سپتامبر —
                 VD_ZERO_IS_PROOF.SOLIDLY هنوز false است) و نه — این تغییرِ
                 ۱۹ شهریور — اثباتِ بقیه را پاک می‌کند.
       نامعلوم — کدِ خطای دیگر، رمزگشاییِ ناموفق، شکلِ نامعتبر، یا kindِ
                 ناشناخته: «نتوانستیم بپرسیم» با «پرسیدیم و رد شد» یکی نیست،
                 پس کلِ حکم null می‌شود.
     ردیف‌های positive-only (v4) پیش از همه‌ی این‌ها کنار گذاشته می‌شوند. */
  let proofCount = 0;
  for (const it of list) {
    const kind = it && it.kind;
    const zeroIsProof = Object.prototype.hasOwnProperty.call(VD_ZERO_IS_PROOF, kind)
      ? VD_ZERO_IS_PROOF[kind] : null;
    if (zeroIsProof === null) return null; // kindِ نامعتبر → هرگز حدس نزن

    const positiveOnly = Object.prototype.hasOwnProperty.call(VD_POSITIVE_ONLY, kind)
      ? VD_POSITIVE_ONLY[kind] : null;
    if (positiveOnly === null) return null; // kindِ نامعتبر → هرگز حدس نزن
    if (positiveOnly) {
      // تنها استثنا: استخرِ واقعیِ خودِ توکن می‌گوید هیچ اندازه‌ای را پر
      // نمی‌کند، و شناسه‌اش با کلیدی که فرستادیم یکی است.
      if (v4NoLiquidityProof(it)) proofCount++;
      continue;                             // در هر حالتِ دیگر: نه اثبات، نه مانع
    }

    if (it && it.error) {
      if (PROVEN_NEGATIVE_CODES.has(it.error.code)) { proofCount++; continue; }
      return null;
    }
    if (!it || typeof it.result !== "string") return null; // نه نتیجه نه خطا → شکلِ نامعتبر
    if (it.result === "0x") {
      if (zeroIsProof) { proofCount++; continue; }
      continue; // ممتنع — "0x" از SOLIDLY می‌تواند یعنی «هیچ استخری نیست» باشد
    }
    const v = decodeQuote(it.kind, it.result);
    if (v === 0n) {
      if (zeroIsProof) { proofCount++; continue; }
      continue; // ممتنع — صفرِ بی‌صدای SOLIDLY اثباتِ «فروش نمی‌رود» نیست
    }
    if (v == null) return null; // رمزگشایی نشد → اثبات نشده
    // v>0 این‌جا دیگر ممکن نیست؛ حلقه‌ی بالا قبلاً بازگشته بود
  }
  // 🔴 گاردِ کوروم: حکمِ منفی شاهدِ *واقعی* می‌خواهد. ردیف‌های ممتنع و
  // positive-only (v4) هیچ‌کدام شاهد نیستند، پس شمرده نمی‌شوند — بدون این
  // گارد، فهرستی که فقط از صفرهای aerodrome یا فقط از حدس‌های v4 ساخته شده
  // از هر continue رد می‌شد و بی‌صدا "nosell" می‌گرفت: همان باگِ ۷ سپتامبر.
  if (proofCount < VD_MIN_NEGATIVE_PROOF) return null;
  return "nosell";
}

/* ---------------------------------------------------------------------
   لاگِ پروب — فقط برای تشخیص (`opts.collect` در fetchVerdict)، اثری روی
   verdict ندارد. واژه‌نامه بسته است و از رویِ status/شکل تعیین می‌شود، هرگز
   از رویِ error.message؛ دقیقاً همان قاعده‌ای که verdictFrom خودش رعایت
   می‌کند. اگر روزی از رویِ متن تصمیم بگیریم، یک تغییرِ متنِ خطا در سمتِ RPC
   بی‌آنکه هیچ کدی عوض شود می‌تواند خروجیِ این ابزار را خراب کند — دقیقاً
   همان تله‌ای که verdictFrom را هم مجبور به «فقط کد، نه متن» کرده.
   --------------------------------------------------------------------- */
export const VD_PROBE_OUT = Object.freeze([
  "quoted", "zero", "empty", "undecodable", "revert", "no-answer", "batch-failed", "deadline",
  // ریوِرتِ کوترِ v4 که درونش NotEnoughLiquidity با شناسه‌ی همین استخر است —
  // از "revert:<کد>" جدا نگه داشته می‌شود چون معنایش فرق دارد: این یکی شاهد است.
  "no-liquidity",
]);

/* ---------------------------------------------------------------------
   واژه‌نامه‌ی بسته‌ی why — چرا یک verdict به null رسید؟ فقط برای سنجش
   (worker/report.js، worker/index.js)، اثری روی خودِ verdict ندارد.
   دقیقاً همان قاعده‌ی VD_PROBE_OUT بالا: هرگز از رویِ error.message، فقط از
   رویِ شکل/کدِ عددی. جدول بسته است تا هم یک why دستیِ حدسی جایی جز اینجا
   نوشته نشود، هم worker/test.mjs بتواند خودش را پین کند. */
export const VD_BASE_WHY = Object.freeze([
  "meta:timeout", "meta:shape", "no-amount", "deadline", "rpc-down", "canary-dead",
  "no-quote", "proof-rpc", "proof-no-quote", "usdc-rpc", "usdc-no-proof",
  "cover:false", "cover:timeout", "cover:shape", "internal",
  // ۲۳ سپتامبر — دو دلیلِ تازه برای «نامعلوم» به‌جای یک nosellِ اثبات‌نشده:
  // v4:unproven — حکمِ منفی فقط از استخرِ v4 آمده و خالی‌بودنِ استخر ثابت نشده؛
  // sells:recent — زنجیره در ساعتِ گذشته از چند فروشنده‌ی مختلف فروش دیده.
  // sells:elsewhere — استخرِ زنده با ضدجفتی که نمی‌پرسیم (SN80/TAO) در ۲۴ ساعت فروشنده داشته.
  "v4:unproven", "sells:recent", "sells:elsewhere",
  // ۲۷ سپتامبر — گاردِ انتشار (publishGuardRow در worker/report.js) وقتی یک
  // ردیفِ Baseِ غیرِv4 با nosellِ بدونِ cause می‌بیند، دقیقاً همان‌طور که
  // v4:unproven برای v4 عمل می‌کند: نمایشِ بیرونی به نامعلوم تنزل می‌کند.
  "cause:unproven",
]);
// این دو پیشوند به‌جای یک عضوِ ثابت، با یک کدِ عددیِ ۱ تا ۳ رقمی می‌آیند
// ("meta:429"، "cover:503") — isBaseWhy پایین‌تر همین قاعده را می‌سنجد.
export const VD_BASE_WHY_STATUS = Object.freeze(["meta", "cover"]);

// آیا s یک whyِ معتبرِ Base است؟ هرگز پرتاب نمی‌کند.
export function isBaseWhy(s) {
  if (typeof s !== "string") return false;
  if (VD_BASE_WHY.includes(s)) return true;
  for (const prefix of VD_BASE_WHY_STATUS) {
    if (s.startsWith(prefix + ":") && /^\d{1,3}$/.test(s.slice(prefix.length + 1))) return true;
  }
  return false;
}

/* entry همان چیزی است که pick(id) در callBatch برمی‌گرداند: {result} یا
   {error}. code === -1 یعنی «هیچ ورودی‌ای برای این id نیامد» (شکلِ ساختگیِ
   خودِ pick، نه یک کدِ واقعیِ JSON-RPC) — این یکی «no-answer» است، نه
   "revert:-1"؛ آن دو معنیِ کاملاً متفاوتی دارند و قاطی‌کردنشان یعنی «اندپوینت
   اصلاً جواب نداد» با «اندپوینت جواب داد و رد کرد» یکی شود. */
function classifyProbeOut(kind, entry) {
  if (entry && entry.error) {
    if (v4NoLiquidityProof(Object.assign({ kind }, entry))) return "no-liquidity";
    const code = entry.error.code;
    if (code === -1) return "no-answer";
    return "revert:" + (Number.isInteger(code) ? code : "unknown");
  }
  if (!entry || typeof entry.result !== "string") return "revert:unknown"; // شکلی که pick هرگز نمی‌دهد؛ فقط احتیاط
  if (entry.result === "0x") return "empty";
  const v = decodeQuote(kind, entry.result);
  if (v == null) return "undecodable";
  return v > 0n ? "quoted" : "zero";
}

/* ---------------------------------------------------------------------
   fetchVerdict — ارکستراسیون. همه‌چیز تزریق‌شدنی، هیچ‌وقت پرتاب نمی‌کند.
   --------------------------------------------------------------------- */
export async function callBatch(fetchImpl, rpcUrl, canary, probeItems, timeoutMs, collect, stage) {
  const requests = [
    { jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: canary.to, data: canary.data }, "latest"] },
    ...probeItems.map((p, i) => ({
      jsonrpc: "2.0", id: i + 1, method: "eth_call", params: p.override ? [{ to: p.to, data: p.data }, "latest", p.override] : [{ to: p.to, data: p.data }, "latest"],
    })),
  ];

  // شکستِ کلِ batch (نه یک آیتم) — یک ردِ تک‌شیءِ "batch-failed:<status>"، نه
  // یک ردیف به‌ازای هر آیتمی که هرگز واقعاً پرسیده نشد؛ چون در این حالت‌ها
  // اصلاً معلوم نیست کدام آیتم پرسیده شد و کدام نه.
  // ⚠️ status همیشه از کدِ HTTP واقعی می‌آید (یا صفر وقتی خودِ fetch پرتاب
  // کرد)، دقیقاً همان قراردادِ "rpc:<method>:<status>" در worker/verdict_sol.js
  // — هرگز از رویِ error.message: یک تغییرِ متنِ خطا در سمتِ RPC بی‌آنکه هیچ
  // کدی عوض شود نباید این خروجی را خراب کند. قبلاً "batch-failed" بی‌هیچ
  // عددی ثبت می‌شد و همین چیزی بود که این باگ را یک روزِ تمام مخفی نگه
  // داشت: نمی‌شد فهمید یک ۴۰۰ (batch رد شد) با یک تایم‌اوت (پرتابِ شبکه‌ای)
  // یکی نیستند.
  function failed(status) {
    if (collect) collect.push({ venue: null, key: null, out: "batch-failed:" + status, stage });
    return null;
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requests),
      signal: ac.signal,
    });
  } catch {
    return failed(0); // پرتابِ شبکه‌ای → این اندپوینت نامعلوم، وضعیتِ ۰ یعنی خودِ fetch پرتاب کرد
  } finally {
    clearTimeout(timer);
  }
  // ⚠️ status یک‌بار همین‌جا محاسبه می‌شود و از این به بعد برای هر شکستِ
  // پایین‌تر (بدنه‌ی غیرقابل‌پارس، شکلِ غیرآرایه، ورودیِ بدونِ id) هم به کار
  // می‌رود — همان‌ها همه زیرِ همان res.status===200 هستند، پس status همیشه
  // ۲۰۰ می‌ماند، ولی از رویِ همان res واقعی خوانده می‌شود، نه فرض.
  const status = res ? res.status : 0;
  if (!res || status !== 200) return failed(status); // غیر ۲۰۰ → نامعلوم

  let body;
  try {
    body = await res.json();
  } catch {
    return failed(status); // بدنه‌ی غیرقابل‌پارس → نامعلوم
  }
  if (!Array.isArray(body)) return failed(status); // شکلِ غیرآرایه → کلِ تلاش نامعلوم

  // تطبیق با id، نه با موقعیتِ آرایه — یک batch می‌تواند جابه‌جا برگردد.
  const byId = new Map();
  for (const entry of body) {
    if (!entry || typeof entry !== "object" || entry.id === undefined || entry.id === null) {
      return failed(status); // یک ورودیِ بدونِ id → کلِ پاسخ نامعتبر است
    }
    byId.set(entry.id, entry);
  }

  function pick(id) {
    const e = byId.get(id);
    if (!e) return { error: { code: -1 } }; // پاسخی برای این id نیامد؛ نه اثباتی نه مثبت
    return e.error ? { error: e.error } : { result: e.result };
  }

  const pickedCanary = pick(0);
  // poolId (فقط ردیف‌های کلیدِ واقعیِ v4) باید تا verdictFrom برسد، وگرنه
  // شرطِ «شناسه‌ی داخلِ خطا با کلیدِ ما یکی است» اصلاً قابلِ سنجش نیست.
  const pickedItems = probeItems.map((p, i) =>
    Object.assign({ kind: VENUE_KIND_BY_ID.get(p.id), poolId: p.poolId || null }, pick(i + 1)));

  // این batch واقعاً اجرا شد؛ کاناری اول (همان ترتیبِ id=0)، بعد هر آیتم
  // به همان ترتیبی که buildProbe ساخته — نه ترتیبِ برگشتیِ RPC.
  if (collect) {
    collect.push({ venue: "canary", key: null, out: classifyProbeOut("CL_UINT24", pickedCanary), stage });
    for (let i = 0; i < probeItems.length; i++) {
      collect.push({ venue: probeItems[i].id, key: probeItems[i].key,
        out: typeof probeItems[i].classify === "function" ? probeItems[i].classify(pickedItems[i]) : classifyProbeOut(pickedItems[i].kind, pickedItems[i]), stage });
    }
  }

  return {
    canary: pickedCanary,
    items: pickedItems,
  };
}

/* ---------------------------------------------------------------------
   گذرِ سبک — همه‌ی پرسش‌های یک مرحله در یک eth_call (Multicall3)
   =========================================================================
   ۲۹ دسامبر — هر مرحله ۳۲ تا ۳۶ eth_callِ جداست و اندپوینت‌ها تک‌تک می‌شمارند، پس کلِ سایت حدودِ یک
   چک در دو ثانیه جا داشت. همان پرسش‌ها در یک تماس، زنده روی publicnode، tenderly، drpc و
   mainnet.base.org سنجیده شد (شش توکن، هر دو مرحله): هیچ کوتی گم یا اضافه نشد، اختلاف ≤۰٫۰۹٪.
   🔴 فقط مثبت. یک استخرِ بی‌نقدینگیِ Slipstream کلِ گسِ تماسش را می‌سوزاند و پرسش‌های بعدی بی‌گس می‌مانند، پس
   «این‌جا کوتی نیامد» شاهدِ هیچ‌چیز نیست: ردیفِ ناموفق {error:{code:-1}} می‌شود (نه کدِ ریوِرت، تا هرگز اثباتِ
   منفی نباشد) و همه‌ی حکم‌های منفی و نامعلوم همچنان از مسیرِ کاملِ پایین می‌آیند.
   دو کاناری: اولی مثلِ همیشه (اندپوینت زنده است؛ قیمتِ اتر)، آخری یعنی گس تا ته رسید (whole). ردیف‌های
   Slipstream آخرِ صف‌اند تا اگر سوزاندند، فقط خودشان آسیب ببینند. */
export const VD_LIGHT_TIMEOUT_MS = 700;
export const VD_LIGHT_MIN_LEFT_MS = 1200; // کمتر از این مانده باشد، وقتِ مسیرِ کامل را نمی‌خوریم
const quoted = (e) => { const v = e && !e.error && typeof e.result === "string" ? decodeQuote("CL_UINT24", e.result) : null; return v != null && v > 0n; };
export async function callLight(fetchImpl, rpcUrl, canary, probeItems, timeoutMs) { // {batch, whole} | {out} چرا نشد
  if (probeItems.length === 0 || probeItems.some((p) => p.override)) return { out: "skip" }; // aggregate3 جای stateOverride ندارد
  const kinds = probeItems.map((p) => VENUE_KIND_BY_ID.get(p.id)), late = (i) => (kinds[i] === "CL_INT24" ? 1 : 0);
  const order = probeItems.map((_, i) => i).sort((a, b) => late(a) - late(b) || a - b);
  const calls = [canary, ...order.map((i) => probeItems[i]), canary];
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
  let status = 0, rows = null;
  try {
    const res = await fetchImpl(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, signal: ac.signal,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: MULTICALL3, data: encodeAggregate3(calls) }, "latest"] }) });
    status = res ? res.status : 0;
    const body = status === 200 ? await res.json() : null;
    rows = body && !body.error ? decodeAggregate3(body.result, calls.length) : null;
  } catch (e) { /* شبکه، مهلت یا بدنه‌ی خراب: پایین‌تر همان «نشد» */ } finally { clearTimeout(timer); }
  if (!rows) return { out: "rpc:" + status };
  const pick = (r) => (r.ok ? { result: r.data } : { error: { code: -1 } });
  const items = new Array(probeItems.length), first = pick(rows[0]);
  order.forEach((i, n) => { items[i] = Object.assign({ kind: kinds[i], poolId: probeItems[i].poolId || null }, pick(rows[n + 1])); });
  if (!quoted(first)) return { out: "canary-dead" };
  return { batch: { canary: first, items }, whole: quoted(pick(rows[rows.length - 1])) };
}

/* هر دو مرحله هم‌زمان، هر کدام از یک اندپوینت: مثبت به مرحله‌ی دیگر یا اندپوینتِ دیگر وابسته نیست، پس یک اندپوینتِ
   محدودشده نیمی از شانس را می‌گیرد نه همه را. اگر هر دو جواب دادند، عددِ برگشت از بهترشان است (HOODc: ۱۰٪ با WETH،
   ۹۹٫۹٪ با USDC). خروجی: {hit:{ret, src}|null, usdc: مرحله‌ی دلاری کامل پرسیده شد؟, out: برچسبِ تشخیصی}. */
export async function lightSell(tokenAddr, amt, o) {
  const canary = canaryCall(), rpcs = o.rpcs, timeoutMs = Math.min(o.timeoutMs || VD_LIGHT_TIMEOUT_MS, VD_LIGHT_TIMEOUT_MS);
  const ask = async (stage, outAddr, rpc) => {
    const items = buildProbe(tokenAddr, outAddr, amt, { v4Keys: o.v4Keys });
    const r = await callLight(o.fetchImpl, rpc, canary, items, timeoutMs);
    if (!r.batch) return { stage, out: r.out };
    if (verdictFrom(r.batch) !== "sell") return { stage, out: r.whole ? "none" : "short", whole: r.whole };
    const it = items[bestPositiveIndex(r.batch)];
    return { stage, out: "sell", whole: r.whole, ret: retPctFrom(r.batch, stage),
      src: { id: it.id, key: it.key, stage, rpc, ethUsd: stage === "weth" ? canaryUsdPerEth(r.batch) : null } };
  };
  const [w, u] = await Promise.all([ask("weth", WETH_ADDR, rpcs[0]), ask("usdc", USDC_ADDR, rpcs[1] || rpcs[0])]);
  const hits = [w, u].filter((x) => x.out === "sell").sort((a, b) => (b.ret || 0) - (a.ret || 0));
  return { hit: hits[0] ? { ret: hits[0].ret, src: hits[0].src } : null, usdc: u.out === "sell" || u.whole === true, out: w.out + "/" + u.out };
}

/* یک مرحله برای جایی که فقط کوتِ مثبت به کارش می‌آید (برگشتِ بهتر، دو جهش): اول سبک؛ اگر مثبتی نداد و گس هم تا ته
   نرسیده بود، یا اصلاً جوابی نیامد، همان batchِ همیشگی. */
async function positiveBatch(light, fetchImpl, rpcUrl, canary, items, timeoutMs, collect, stage) {
  if (light) {
    const r = await callLight(fetchImpl, rpcUrl, canary, items, Math.min(timeoutMs, VD_LIGHT_TIMEOUT_MS));
    if (r.batch && (r.whole || bestPositiveIndex(r.batch) >= 0)) return r.batch;
  }
  return callBatch(fetchImpl, rpcUrl, canary, items, timeoutMs, collect, stage);
}

export async function fetchVerdict(tokenAddr, meta, opts) {
  const o = opts || {};
  // opts.whyOut فقط وقتی شیء است فعال می‌شود — دقیقاً همان الگوی
  // opts.collect: نبودنش رفتار و هزینه را بایت‌به‌بایت همان چیزی نگه
  // می‌دارد که امروز است؛ این هم یک «مشاهده‌گر» محض است، هرگز خودش
  // تصمیمی از رویِ همین شیء نمی‌گیرد (قاعده‌ی observer، بالای این ماژول).
  const whyOut = o.whyOut && typeof o.whyOut === "object" ? o.whyOut : null;
  function setWhy(why) {
    if (whyOut) whyOut.why = why; // هرگز روی "sell"/"nosell" صدا زده نمی‌شود
  }
  /* 🔴 وقتی یک "nosell" از شاهدِ استخرِ واقعیِ v4 آمده، کالر باید بداند —
     گاردِ پوششِ worker/index.js فقط با همین می‌تواند بفهمد که ما واقعاً از
     استخرِ خودِ توکن پرسیده‌ایم، حتی اگر بالادست هیچ استخری روی صرافی‌های
     پروب‌شونده نشان ندهد. مشاهده‌گرِ محض است، مثلِ collect و why. */
  function markV4Proof(batch) {
    if (!whyOut || !batch || !Array.isArray(batch.items)) return;
    if (batch.items.some((it) => v4NoLiquidityProof(it))) whyOut.v4Proof = true;
  }

  // opts.retOut هم دقیقاً همان الگوی opts.whyOut است — نبودنش رفتار و
  // هزینه را بایت‌به‌بایت همان چیزی نگه می‌دارد که امروز است. فقط درست
  // پیش از هر "sell" صدا زده می‌شود، با batch و stageِ همان لحظه — هرگز
  // روی nosell/null، و هرگز با batchِ یک مرحله‌ی دیگر.
  const retOut = o.retOut && typeof o.retOut === "object" ? o.retOut : null;
  function setRet(batch, stage, items, rpcUrl) {
    if (!retOut) return;
    retOut.ret = retPctFrom(batch, stage);
    // منبعِ کوتِ برنده (صرافی/کلید/مرحله/اندپوینت/قیمتِ اتر) — فقط برای
    // برچسبِ «pool»؛ مشاهده‌گرِ محض، هرگز روی verdict اثر ندارد.
    try {
      const idx = bestPositiveIndex(batch);
      const it = idx >= 0 && Array.isArray(items) ? items[idx] : null;
      retOut.src = it ? { id: it.id, key: it.key, stage, rpc: rpcUrl,
        ethUsd: stage === "weth" ? canaryUsdPerEth(batch) : null } : null;
    } catch (e) { retOut.src = null; }
  }

  try {
    const amt = sellAmountFrom(meta && meta.priceUsd, meta && meta.decimals);
    if (amt == null) { setWhy("no-amount"); return null; } // بدونِ مقدار معنادار حتی یک fetch هم لازم نیست

    const fetchImpl = o.fetchImpl || fetch;
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const rpcs = o.rpcs || VD_RPCS;
    const timeoutMs = o.timeoutMs || 900;
    // opts.collect فقط وقتی آرایه است فعال می‌شود — نبودنش رفتار و هزینه
    // را دقیقاً همان چیزی نگه می‌دارد که امروز است؛ این تابع «مشاهده‌گر»
    // است، هرگز خودش تصمیمی از رویِ همین آرایه نمی‌گیرد.
    const collect = Array.isArray(o.collect) ? o.collect : null;

    // یک چکِ مهلت که پیش از مرحله‌ای که هنوز اجرا نشده رد می‌شود؛ اگر بزند
    // خودش یک رکوردِ "deadline" برای همان مرحله ثبت می‌کند — نه اینکه پروب
    // بی‌صدا از خروجیِ collect بیفتد.
    function deadlineHit(stage) {
      if (deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400)) {
        if (collect) collect.push({ venue: null, key: null, out: "deadline", stage });
        setWhy("deadline");
        return true;
      }
      return false;
    }

    // گذرِ سبک (فقط opts.light === true؛ گذرِ ساعتی و پروبِ تشخیصی همان مسیرِ کامل‌اند). بی‌نتیجه = انگار نبوده
    if (o.light === true && rpcs.length > 0 && (deadlineAt == null || deadlineAt - now() >= VD_LIGHT_MIN_LEFT_MS)) {
      const L = await lightSell(tokenAddr, amt, { fetchImpl, rpcs, timeoutMs, v4Keys: o.v4Keys });
      if (retOut) { retOut.light = L.out; retOut.usdcAsked = L.usdc; }
      if (L.hit) {
        if (retOut) { retOut.ret = L.hit.ret; retOut.src = L.hit.src; }
        return "sell";
      }
    }

    const canary = canaryCall();
    let endpointsTried = 0;
    // چند اندپوینت واقعاً batch را جواب دادند (نامعلومِ سطحِ اتصال نبودند)
    // ولی کاناری‌شان مرده بود — فقط برای انتخابِ why بعد از حلقه، هیچ‌جا
    // روی کنترلِ حلقه اثر نمی‌گذارد (قاعده‌ی observer).
    let canaryDeadCount = 0;

    for (const rpc of rpcs) {
      if (endpointsTried >= VD_MAX_ENDPOINTS) break;
      if (deadlineHit("weth")) return null;
      endpointsTried++;

      const itemsWeth = buildProbe(tokenAddr, WETH_ADDR, amt, { v4Keys: o.v4Keys });
      const batchA = await callBatch(fetchImpl, rpc, canary, itemsWeth, timeoutMs, collect, "weth");
      if (batchA == null) continue; // نامعلومِ سطحِ اتصال (پرتاب/غیر۲۰۰/ناپارس) → اندپوینتِ بعدی

      const canaryAlive =
        batchA.canary && !batchA.canary.error && typeof batchA.canary.result === "string" &&
        (() => { const v = decodeQuote("CL_UINT24", batchA.canary.result); return v != null && v > 0n; })();
      if (!canaryAlive) { canaryDeadCount++; continue; } // کاناریِ مرده → این اندپوینت هم قابلِ‌اعتماد نیست، بعدی

      const verdictA = verdictFrom(batchA);
      if (verdictA === "sell") { setRet(batchA, "weth", itemsWeth, rpc); return "sell"; }
      if (verdictA !== "nosell") {
        /* ابهامِ ردیف‌ها با کاناریِ زنده — دلیلِ عوض‌کردنِ اندپوینت نیست، و
           تا امروز همین‌جا با null تمام می‌شد.

           🔴 چرا حالا یک گذرِ دیگر هست: مرحله‌ی USDC فقط پشتِ یک «nosell»ِ
           تمیزِ مرحله‌ی WETH اجرا می‌شود، چون کلِ هدفش *تأییدِ یک منفی* بود.
           ولی یک کلیدِ واقعیِ v4 که ضدجفتش USDC است می‌تواند یک **مثبت**
           اثبات کند، و مثبت به ابهامِ مرحله‌ی قبل هیچ ربطی ندارد. اندازه‌گیریِ
           زنده‌ی ۱۴ سپتامبر یک نمونه‌ی واقعی داد: توکنی با استخرِ USDCِ نسخه ۴
           که معادلِ صد دلار را با ۹۹٫۷۵ دلار خروجی کوت می‌دهد، و ما هرگز
           نمی‌پرسیدیم چون صفرِ aerodrome مرحله‌ی WETH را مبهم کرده بود.

           این گذر فقط و فقط می‌تواند null را به "sell" تبدیل کند:
           - فقط ردیف‌های کلیدِ واقعی فرستاده می‌شوند (buildRealV4Probe)، که
             همگی positive-only‌اند، پس verdictFrom از این دسته هرگز
             نمی‌تواند "nosell" بسازد؛
           - و هر نتیجه‌ای جز "sell" همان null می‌شود.
           بدونِ کلیدِ واقعیِ USDC حتی یک فراخوانی هم اضافه نمی‌شود. */
        const proofItems = buildRealV4Probe(tokenAddr, USDC_ADDR, amt, o.v4Keys);
        if (proofItems.length === 0) { setWhy("no-quote"); return null; }
        if (deadlineHit("usdc-proof")) return null;
        const batchP = await callBatch(fetchImpl, rpc, canary, proofItems, timeoutMs, collect, "usdc-proof");
        if (batchP == null) { setWhy("proof-rpc"); return null; }
        if (verdictFrom(batchP) === "sell") { setRet(batchP, "usdc", proofItems, rpc); return "sell"; }
        setWhy("proof-no-quote");
        return null;
      }

      if (deadlineHit("usdc")) return null;
      const itemsUsdc = buildProbe(tokenAddr, USDC_ADDR, amt, { v4Keys: o.v4Keys });
      const batchB = await callBatch(fetchImpl, rpc, canary, itemsUsdc, timeoutMs, collect, "usdc");
      if (batchB == null) { setWhy("usdc-rpc"); return null; } // ابهامِ مرحله‌ی B هم اندپوینتِ بعدی را صدا نمی‌زند

      const verdictB = verdictFrom(batchB);
      if (verdictB === "sell") { setRet(batchB, "usdc", itemsUsdc, rpc); return "sell"; }
      if (verdictB === "nosell") { markV4Proof(batchA); markV4Proof(batchB); return "nosell"; }
      setWhy("usdc-no-proof");
      return null;
    }
    setWhy(canaryDeadCount > 0 ? "canary-dead" : "rpc-down");
    return null;
  } catch (e) {
    setWhy("internal");
    // فقط مشاهده‌گر: نامِ خودِ خطا برای تشخیص (diagVerdict/?probe=1)، هرگز
    // بخشی از واژگانِ بسته‌ی VD_BASE_WHY نمی‌شود و why همچنان دقیقاً
    // "internal" می‌ماند.
    if (whyOut) whyOut.errName = (e && e.name) || "Error";
    return null; // این تابع هرگز نباید پرتاب کند
  }
}

/* ---------------------------------------------------------------------
   fetchCounterSell — اثباتِ مثبتِ دوجهشی، فقط برای «sells:elsewhere»
   =========================================================================
   ۲۴ سپتامبر — SN80: نقدینگیِ واقعی‌اش رویِ استخرِ SN80/TAO نشسته، نه
   WETH/USDC؛ finalizeBaseNosell (worker/index.js) این حالت را با قاعده‌ی ۰
   به "sells:elsewhere" تنزل می‌دهد چون ما هرگز از TAO نمی‌پرسیم. این تابع
   دقیقاً همان یک ضدجفتِ اصلی را می‌پرسد: توکن→ضدجفت (فقط رویِ همان venueای
   که آن استخر رویش زنده است)، بعد ضدجفت→WETH (همه‌ی venueها، بدونِ کلیدِ
   واقعیِ v4). اگر هر دو جهش کوتِ مثبت بدهند، یک sellِ واقعی است.
   🔴 positive-only محض: هر شکستی — ابهام، ریوِرت، کاناریِ مرده، مهلت، حتی
   پرتاب — دقیقاً {v:null} می‌دهد، یعنی کالر همان "sells:elsewhere"ی امروز
   را نگه می‌دارد. این تابع هرگز، تحتِ هیچ شرایطی، "nosell" نمی‌سازد — خودش
   هیچ صرافیِ منفی‌ای را پروب نمی‌کند تا اثباتی برایش بسازد. */
export async function fetchCounterSell(tokenAddr, counterAddr, venueId, meta, opts) {
  try {
    // venueId باید یکی از idهای VD_VENUES باشد و positive-only (uniswap-v4)
    // نباشد — یک کوتِ حدسیِ v4 هیچ‌چیزی درباره‌ی این ضدجفتِ خاص اثبات نمی‌کند.
    // venueId === null (فقط fetchBetterRet): نمی‌دانیم کدام صرافی، پس همه پرسیده می‌شوند.
    const kind = typeof venueId === "string" ? VENUE_KIND_BY_ID.get(venueId) : null;
    if (venueId !== null && (!kind || VD_POSITIVE_ONLY[kind])) return { v: null };

    const amt = sellAmountFrom(meta && meta.priceUsd, meta && meta.decimals);
    if (amt == null) return { v: null };

    const o = opts || {};
    const fetchImpl = o.fetchImpl || fetch;
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const rpcs = o.rpcs || VD_RPCS;
    const timeoutMs = o.timeoutMs || 900;
    const collect = Array.isArray(o.collect) ? o.collect : null;

    function deadlineHit() {
      return deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400);
    }

    const canary = canaryCall();
    let endpointsTried = 0;

    for (const rpc of rpcs) {
      if (endpointsTried >= VD_MAX_ENDPOINTS) break;
      if (deadlineHit()) return { v: null };
      endpointsTried++;

      // جهشِ اول — فقط همان یک venue ای که استخرِ ضدجفت رویش زنده است.
      const leg1Items = venueId === null ? buildProbe(tokenAddr, counterAddr, amt) : buildProbeFor(tokenAddr, counterAddr, amt, [venueId]);
      const batch1 = await positiveBatch(o.light === true, fetchImpl, rpc, canary, leg1Items, timeoutMs, collect, "counter1");
      if (batch1 == null) continue; // نامعلومِ سطحِ اتصال → اندپوینتِ بعدی

      const canaryAlive =
        batch1.canary && !batch1.canary.error && typeof batch1.canary.result === "string" &&
        (() => { const v = decodeQuote("CL_UINT24", batch1.canary.result); return v != null && v > 0n; })();
      if (!canaryAlive) continue; // کاناریِ مرده → اندپوینتِ بعدی

      const best1 = bestPositive(batch1);
      if (best1 == null || best1 <= 0n) return { v: null }; // جهشِ اول مثبت نداد → هرگز حدس نزن

      if (deadlineHit()) return { v: null };
      // جهشِ دوم — همان اندپوینت، همه‌ی venueها (بدونِ کلیدِ واقعیِ v4).
      const leg2Items = buildProbe(counterAddr, WETH_ADDR, best1);
      const batch2 = await positiveBatch(o.light === true, fetchImpl, rpc, canary, leg2Items, timeoutMs, collect, "counter2");
      if (batch2 == null) return { v: null }; // شکستِ جهشِ دوم چیزی اثبات نمی‌کند، نه یک اندپوینتِ دیگر

      const best2 = bestPositive(batch2);
      if (best2 == null || best2 <= 0n) return { v: null };

      // همان فرمولِ retPctFrom (stage="weth")، بدونِ نوشتنِ دوبارهٔ قاعده.
      const ret = retPctFrom(batch2, "weth");
      return { v: "sell", ret: typeof ret === "number" ? ret : undefined };
    }
    return { v: null };
  } catch (e) {
    return { v: null }; // این تابع هم هرگز نباید پرتاب کند
  }
}

/* ---------------------------------------------------------------------
   fetchBetterRet — عددِ برگشت از بهترین استخر، نه از اولین مرحله‌ای که جواب داد
   =========================================================================
   ۲۹ دسامبر — fetchVerdict با اولین کوتِ مثبت تمام می‌شود و این برای خودِ حکم درست
   است، ولی ret را هم از همان استخر می‌گرفت. زنده: HOODc ۱۰٪ (استخرِ دلاری ۹۹٫۹٪)،
   LBTC ۰٫۱٪ (با cbBTC ۹۹٫۹٪)، LUNA ۱۹٪ با ۶۶۶ هزار دلار در استخرِ VIRTUAL؛ CPHY با
   ۱۰۱ هزار دلار «near-empty» شد و GAME، PRXVT، DEUS، SIBYL زیرِ ۴۲۹ِ GT نامعلوم.
   پس برگشتِ کم (یا بی‌عدد) یک بار دیگر از جاهای نپرسیده پرسیده می‌شود: USDC، و دو
   ضدجفتِ رایجِ Base با یک جهشِ اضافه. همه از خودِ زنجیره، بی GeckoTerminal، روی همان
   اندپوینتی که تازه جواب داد: حداکثر ۵ ساب‌ریکوئست، هم‌زمان. از مهلت هرگز رد نمی‌شود؛
   هرچه تا آن لحظه رسیده باشد به حساب می‌آید.
   🔴 فقط عدد را بهتر می‌کند: حکم "sell" می‌ماند، هرگز nosell نمی‌سازد، و هر شکست یا
   نتیجه‌ی نه‌بهتر یعنی null = همان عددِ قبلی. src فقط برای مرحله‌ی USDC برمی‌گردد
   (برچسبِ near-empty همان را می‌خواند)؛ برای دوجهشی null است. */
export const VD_RET_RECHECK_PCT = 90;
export const VD_COUNTERS = Object.freeze([
  "0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b", // VIRTUAL — ضدجفتِ همه‌ی توکن‌های Virtuals
  "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", // cbBTC
]);
export async function fetchBetterRet(tokenAddr, meta, first, opts) {
  try {
    const src = first && first.src, o = opts || {}, now = o.now || Date.now;
    const amt = sellAmountFrom(meta && meta.priceUsd, meta && meta.decimals);
    if (amt == null || !src || typeof src.rpc !== "string" || !src.rpc) return null;
    const timeoutMs = o.timeoutMs || 900, left = o.deadlineAt == null ? 2 * timeoutMs : o.deadlineAt - now();
    if (left < 400) return null;

    let best = null;
    const take = (g) => { if (g && g.ret > ((best || first).ret || 0)) best = g; };
    const viaUsdc = async () => {
      if (first.usdcAsked === true) return null; // گذرِ سبک همین را پرسیده و بهترش را برداشته
      const items = buildProbe(tokenAddr, USDC_ADDR, amt, { v4Keys: o.v4Keys });
      const batch = await positiveBatch(o.light === true, o.fetchImpl || fetch, src.rpc, canaryCall(), items, timeoutMs, null, "usdc");
      const ret = batch ? retPctFrom(batch, "usdc") : null;
      if (ret == null) return null;
      const it = items[bestPositiveIndex(batch)];
      return { ret, src: { id: it.id, key: it.key, stage: "usdc", rpc: src.rpc, ethUsd: null } };
    };
    const viaCounter = async (c) => {
      const r = await fetchCounterSell(tokenAddr, c, null, meta, { ...o, rpcs: [src.rpc] });
      return r.v === "sell" && typeof r.ret === "number" ? { ret: r.ret, src: null } : null;
    };
    const tok = String(tokenAddr).toLowerCase();
    const jobs = [viaUsdc(), ...VD_COUNTERS.filter((c) => c.toLowerCase() !== tok).map(viaCounter)].map((p) => p.then(take, () => {}));
    let timer;
    await Promise.race([Promise.all(jobs), new Promise((r) => { timer = setTimeout(r, left); })]);
    clearTimeout(timer);
    return best;
  } catch (e) {
    return null;
  }
}

/* ---------------------------------------------------------------------
   fetchDrainedPool — «استخر خالی شده»، وقتی هیچ منبعی قیمتِ توکن را نمی‌داند
   =========================================================================
   ۲۹ دسامبر — مبلغِ «صد دلار» قیمت می‌خواهد. وقتی سهمیه‌ی GeckoTerminal پر است،
   توکنِ تخلیه‌شده هیچ‌جا قیمت ندارد: DexScreener یا نمی‌شناسدش (HEX، PATOSHI) یا
   نقدینگی‌اش را صفر می‌نویسد. پس درست همان توکن‌هایی که باید هشدار می‌گرفتند
   «نامعلوم» می‌شدند (زنده: ۱۸ از ۲۰). این‌جا مبلغ ۱٪ِ کلِ عرضه است و قیمت لازم ندارد:
     ۱. از V2 و Solidly (تنها استخرهایی که ذخیره‌شان را می‌خوانیم)، آن‌که بیشترین پول
        را می‌دهد باید همان برچسبِ اندازه‌گیری‌شده را بگیرد (measureNearEmpty: زیرِ
        ۱۰ دلار در سمتِ WETH یا USDC)؛
     ۲. هیچ صرافیِ دیگری، با WETH یا USDC، برای همین ۱٪ به ده سنت نرسد. هیچ استخری
        فروشِ بزرگ‌تر را گران‌تر نمی‌خرد، پس کلِ عرضه هم آن‌جا به ۱۰ دلار نمی‌رسد. (زنده:
        LUNA و GAME استخرِ V2ِ خالی دارند، ولی استخرِ v3شان ۲۳ و ۴۲ دلار می‌دهد → بی‌برچسب.)
   ضدجفت‌های دیگر (VIRTUAL، USDT، …) را کالر از فهرستِ DexScreener می‌بندد (dsDry در og.js).
   🔴 خروجی فقط "near-empty" یا null است: هرگز nosell، هرگز عددِ برگشت. هر پرسشی که
   بی‌جواب بماند یعنی null؛ «نتوانستیم بپرسیم» هرگز «پولی نیست» نمی‌شود. */
export const SEL_TOTAL_SUPPLY = "0x18160ddd"; // totalSupply()
export const VD_DRY_SHARE = 100;              // یک‌صدمِ عرضه
const READABLE_IDS = VD_VENUES.filter((v) => v.kind === "V2" || v.kind === "SOLIDLY").map((v) => v.id);
const OTHER_IDS = ALL_VENUE_IDS.filter((id) => !READABLE_IDS.includes(id));
export async function fetchDrainedPool(tokenAddr, opts) {
  try {
    const o = opts || {}, now = o.now || Date.now, fetchImpl = o.fetchImpl || fetch;
    const left = () => (o.deadlineAt == null ? Infinity : o.deadlineAt - now());
    const wait = () => Math.min(o.timeoutMs || 900, left()); // این مسیر هرگز از مهلتِ درخواست رد نمی‌شود
    for (const rpc of (o.rpcs || VD_RPCS).slice(0, VD_MAX_ENDPOINTS)) {
      if (left() < 400) return null;
      const s = await ethCallsOnce(fetchImpl, rpc, [{ to: tokenAddr, data: SEL_TOTAL_SUPPLY }], wait());
      if (!s || s[0] == null) continue;                    // این اندپوینت جواب نداد → بعدی
      if (!/^0x[0-9a-fA-F]{64}$/.test(s[0])) return null;  // توکن نیست
      const amt = BigInt(s[0]) / BigInt(VD_DRY_SHARE);
      if (amt <= 0n) return null;

      // کوت‌های مثبت به دلار، از زیاد به کم؛ null = اندپوینت یا دست‌کم یکی از ردیف‌ها بی‌جواب ماند
      const ask = async (outs, ids) => {
        const items = outs.flatMap((out) => buildProbeFor(tokenAddr, out, amt, ids).map((p) => ({ ...p, stage: out === WETH_ADDR ? "weth" : "usdc" })));
        const batch = await callBatch(fetchImpl, rpc, canaryCall(), items, wait(), null, "drained");
        const ethUsd = canaryUsdPerEth(batch);
        if (ethUsd == null) return null;
        const quotes = [];
        for (let i = 0; i < items.length; i++) {
          const e = batch.items[i], v = decodeItemValue(e), { id, key, stage } = items[i];
          if (e.error ? !PROVEN_NEGATIVE_CODES.has(e.error.code) : v == null && e.result !== "0x") return null;
          if (v > 0n) quotes.push({ usd: stage === "weth" ? Number(v) / 1e18 * ethUsd : Number(v) / 1e6, src: { id, key, stage, rpc, ethUsd } });
        }
        return quotes.sort((a, b) => b.usd - a.usd);
      };

      if (left() < 400) return null;
      const near = await ask([WETH_ADDR, USDC_ADDR], READABLE_IDS);
      if (!near) continue;
      if (!near.length || left() < 400) return null;       // استخری که ذخیره‌اش خواندنی باشد کوت نداد → نمی‌دانیم
      if (await measureNearEmpty(tokenAddr, near[0].src, null, { ...o, timeoutMs: wait() }) !== "near-empty" || left() < 400) return null;
      const rest = await Promise.all([ask([WETH_ADDR], OTHER_IDS), ask([USDC_ADDR], OTHER_IDS)]);
      if (rest.some((r) => !r)) return null;
      return near.slice(1).concat(...rest).some((q) => q.usd * VD_DRY_SHARE >= VD_NEAR_EMPTY_USD) ? null : "near-empty";
    }
    return null;
  } catch (e) {
    return null;
  }
}

/* ---------------------------------------------------------------------
   poolDirectedProof — اثباتِ کلید-واقعیِ استخر، فقط رویِ nosellِ خامِ Base
   =========================================================================
   ۲۷ سپتامبر — سه توکن («PAID»، «YAP»، «UCHI») بدونِ هیچ دلیلی «nosell»
   منتشر شدند: کوترهای ما فقط کارمزدهای ایستای VD_VENUES (۵۰۰/۳۰۰۰/۱۰۰۰۰ برای
   uniswap-v3) را می‌پرسند، ولی استخرِ *واقعیِ* PAID رویِ کارمزدِ ۱۰۰ نشسته و
   استخرِ YAP رویِ ۳۰۰ — هیچ‌کدام جزوِ حدس‌های ایستای ما نبودند، پس هر پروب
   ریوِرت کرد و ما هرگز از کلیدِ واقعی نپرسیدیم. UCHI برعکس بود: استخرش واقعاً
   خالی است (liquidity=۰، WETH=۲wei) — یک nosellِ درست، ولی بدونِ هیچ اثباتی.

   این تابع دقیقاً همان استخرهایی را که GeckoTerminal برای این توکن برمی‌گرداند
   می‌خواند (بدونِ هیچ فراخوانیِ جدید — کالر همان بدنه‌ای را می‌دهد که
   fetchBaseTokenPoolsRaw قبلاً برای گاردِ پوشش گرفته)، fee()/tickSpacing()ی
   *واقعیِ* هر استخر را از رویِ خودِ زنجیره می‌خواند، و اگر آن کلید از قبل جزوِ
   حدس‌های ایستا نبود، دقیقاً همان کلید را کوت می‌گیرد.

   🔴 خالص نیست به همان معنایی که fetchVerdict خالص نیست: هیچ چیزی را خودش
   fetch نمی‌کند مگر آنچه تزریق شده (opts.fetchImpl/rpcs/…)، و هرگز پرتاب
   نمی‌کند — هر شکستی دقیقاً {v:"nosell", cause:undefined} می‌دهد، یعنی
   رفتارِ امروز، بدونِ کم‌وکاست.

   وصل‌شدنش (worker/index.js/ogFetchVerdictDetail) کارِ همین اسپک است؛ آن‌جا
   GT_DEX_TO_VENUE را به‌عنوانِ opts.dexToVenue تزریق می‌کند — این ماژول خودش
   هرگز آن جدول را نمی‌شناسد (drift همیشه یک‌جا نوشته می‌شود، این‌جا نه).
   --------------------------------------------------------------------- */
const SEL_ERC20_BALANCE_OF = "0x70a08231"; // balanceOf(address)
const SEL_POOL_FEE = "0xddca3f43";         // fee() — استخرهای CL_UINT24
const SEL_POOL_TICK_SPACING = "0xd0c93a7c"; // tickSpacing() — استخرهای CL_INT24

function encodeCallNoArgs(selector) {
  return "0x" + selector.slice(2);
}

function encodeBalanceOf(holder) {
  return "0x" + SEL_ERC20_BALANCE_OF.slice(2) + wordAddr(holder);
}

// حداکثر چند استخرِ کاندید بررسی شود — بزرگ‌ترینِ reserve_in_usd اول.
export const VD_POOL_PROOF_MAX_POOLS = 4;

// «خاک» — موجودیِ ضدجفت که عملاً به‌معنیِ استخرِ خالی است.
export const VD_POOL_PROOF_DUST_WETH_WEI = 1000000000000n; // ۱e12 wei
export const VD_POOL_PROOF_DUST_USDC_UNITS = 10000n;       // $0.01 (۶ رقمِ اعشار)

// «پرشده» — موجودیِ ضدجفتی که دیگر نمی‌شود آن را خالی دانست.
export const VD_POOL_PROOF_FUNDED_USD = 50;
const VD_POOL_PROOF_FUNDED_USDC_UNITS = BigInt(VD_POOL_PROOF_FUNDED_USD) * 1000000n;

// شناسه‌ی رابطه‌ی GeckoTerminal («base_0x…»/«solana_…») → فقط بخشِ آدرس، هم‌شکل
// با baseCounterTopOf در worker/index.js — این‌جا دوباره نوشته شده چون آن تابع
// در worker/index.js است و این ماژول هرگز از آن‌جا ایمپورت نمی‌کند (خالص‌بودن).
function poolSideAddr(rel) {
  const id = rel && rel.data && rel.data.id;
  if (typeof id !== "string") return null;
  const i = id.indexOf("_");
  const a = i === -1 ? null : id.slice(i + 1).toLowerCase();
  return a && /^0x[0-9a-f]{40}$/.test(a) ? a : null;
}

export async function poolDirectedProof(tokenAddr, pools, opts) {
  try {
    const o = opts || {};
    const causeless = { v: "nosell", cause: undefined };
    if (!Array.isArray(pools) || pools.length === 0) return causeless;

    const dexToVenue = (o.dexToVenue && typeof o.dexToVenue === "object") ? o.dexToVenue : {};
    const t = String(tokenAddr).toLowerCase();
    const weth = WETH_ADDR.toLowerCase();
    const usdc = USDC_ADDR.toLowerCase();

    // ۱. کاندیدها: فقط CL_UINT24/CL_INT24/V2، فقط ضدجفتِ WETH یا USDC —
    // SOLIDLY و ردیف‌های positive-only (v4) هرگز کاندید نمی‌شوند.
    // CL_META عمداً بیرون است: این گذر کلیدِ واقعیِ استخر را با tickSpacing()
    // از خودِ استخر می‌خواند و با کوترِ شکلِ قدیمی کوت می‌گیرد؛ نه آن خواندن
    // برای استخرهای این کارخانه اندازه‌گیری شده، نه کوترش آن ABI را دارد.
    // «کاندیدِ نشدن» دقیقاً رفتارِ امروز است (causeless)، نه اتهام.
    const candidates = [];
    for (const pool of pools) {
      try {
        const dexId = pool && pool.relationships && pool.relationships.dex &&
          pool.relationships.dex.data && pool.relationships.dex.data.id;
        if (typeof dexId !== "string") continue;
        const venueId = dexToVenue[dexId];
        if (typeof venueId !== "string") continue;
        const row = VD_VENUES.find((r) => r.id === venueId);
        if (!row) continue;
        if (row.kind !== "CL_UINT24" && row.kind !== "CL_INT24" && row.kind !== "V2") continue;

        const rel = pool.relationships;
        const b = poolSideAddr(rel && rel.base_token), q = poolSideAddr(rel && rel.quote_token);
        if (!b || !q) continue;
        const counter = b === t ? q : q === t ? b : null;
        if (!counter || (counter !== weth && counter !== usdc)) continue;

        const poolAddr = pool.attributes && pool.attributes.address;
        if (typeof poolAddr !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(poolAddr)) continue;

        const reserve = Number(pool.attributes && pool.attributes.reserve_in_usd);
        candidates.push({
          addr: poolAddr, venueId, kind: row.kind, to: row.to, staticKeys: row.keys,
          counter, counterIsWeth: counter === weth,
          reserve: Number.isFinite(reserve) ? reserve : 0,
        });
      } catch (e) { continue; } // یک استخرِ بدشکل فقط خودش رد می‌شود
    }
    if (candidates.length === 0) return causeless;

    candidates.sort((a, b) => b.reserve - a.reserve);
    const picked = candidates.slice(0, VD_POOL_PROOF_MAX_POOLS);

    const amt = sellAmountFrom(o.meta && o.meta.priceUsd, o.meta && o.meta.decimals);
    if (amt == null) return causeless;

    const fetchImpl = o.fetchImpl || fetch;
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const rpcs = o.rpcs || VD_RPCS;
    const timeoutMs = o.timeoutMs || 900;
    const collect = Array.isArray(o.collect) ? o.collect : null;

    function deadlineHit() {
      return deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400);
    }
    if (deadlineHit()) return causeless;

    const canary = canaryCall();

    // ۲. مرحله‌ی «pool-meta» — یک batch: به‌ازای هر استخر یک balanceOf، و
    // برای CL یک fee()/tickSpacing(). ترتیب و شناسه‌ی هر ردیف با آدرسِ
    // خودِ استخر ساخته می‌شود تا رمزگشاییِ برگشتی گم نشود.
    const metaItems = [];
    for (const p of picked) {
      metaItems.push({ id: "bal:" + p.addr, key: "balanceOf", to: p.counter, data: encodeBalanceOf(p.addr) });
      if (p.kind === "CL_UINT24") {
        metaItems.push({ id: "fee:" + p.addr, key: "fee", to: p.addr, data: encodeCallNoArgs(SEL_POOL_FEE) });
      } else if (p.kind === "CL_INT24") {
        metaItems.push({ id: "tick:" + p.addr, key: "tickSpacing", to: p.addr, data: encodeCallNoArgs(SEL_POOL_TICK_SPACING) });
      }
    }

    let rpc = null;
    let batchMeta = null;
    for (const url of rpcs) {
      if (deadlineHit()) return causeless;
      const b = await callBatch(fetchImpl, url, canary, metaItems, timeoutMs, collect, "pool-meta");
      if (b != null) { rpc = url; batchMeta = b; break; }
    }
    if (batchMeta == null) return causeless; // شکستِ RPC مرحله‌ی ۱ → دقیقاً رفتارِ امروز

    const metaById = new Map();
    for (let i = 0; i < metaItems.length; i++) metaById.set(metaItems[i].id, batchMeta.items[i]);

    // ۳. موجودی و (برای CL) کلیدِ هر استخرِ انتخاب‌شده باید با موفقیت رمزگشایی
    // شود. 🔴 «نخواندیم» هرگز «خاک» نیست: یک استخرِ ناخوانا کنار گذاشته نمی‌شود
    // (وگرنه بقیه‌ی استخرهای خاک می‌شدند empty-pool) — کلِ اثبات بی‌علت می‌ماند.
    const usable = [];
    for (const p of picked) {
      const balEntry = metaById.get("bal:" + p.addr);
      const balVal = balEntry && !balEntry.error && typeof balEntry.result === "string"
        ? decodeStatic1(balEntry.result) : null;
      if (balVal == null) return causeless;

      let realKey = null;
      if (p.kind === "CL_UINT24" || p.kind === "CL_INT24") {
        const keyEntry = metaById.get((p.kind === "CL_UINT24" ? "fee:" : "tick:") + p.addr);
        const keyVal = keyEntry && !keyEntry.error && typeof keyEntry.result === "string"
          ? decodeStatic1(keyEntry.result) : null;
        if (keyVal == null) return causeless;
        realKey = Number(keyVal);
        if (!Number.isInteger(realKey) || realKey < 0) return causeless;
      }
      usable.push({ ...p, balance: balVal, realKey });
    }
    if (usable.length === 0) return causeless;

    // ۴. مرحله‌ی «pool-quote» — فقط CLهایی که کلیدِ واقعی‌شان از قبل جزوِ
    // حدس‌های ایستای VD_VENUES نبود. V2 چیزِ تازه‌ای برای پرسیدن ندارد
    // (روترش قبلاً در گذرِ خامِ fetchVerdict همین توکن را پرسیده بود).
    const quoteItems = [];
    for (const p of usable) {
      if (p.kind === "V2") continue;
      if (p.staticKeys.includes(p.realKey)) continue;
      const sel = p.kind === "CL_UINT24" ? SEL_CL_UINT24 : SEL_CL_INT24;
      quoteItems.push({
        id: p.addr, key: p.realKey, to: p.to,
        data: encodeQuoteSingle(sel, tokenAddr, p.counter, amt, p.realKey),
      });
    }

    let batchQuote = { canary: batchMeta.canary, items: [] };
    if (quoteItems.length > 0) {
      if (deadlineHit()) return causeless;
      const b2 = await callBatch(fetchImpl, rpc, canary, quoteItems, timeoutMs, collect, "pool-quote");
      if (b2 == null) return causeless; // شکستِ RPC مرحله‌ی ۲ → دقیقاً رفتارِ امروز
      batchQuote = b2;
    }

    const quoteById = new Map();
    for (let i = 0; i < quoteItems.length; i++) quoteById.set(quoteItems[i].id, batchQuote.items[i]);

    /* ۴٫۵ — ۲۲ نوامبر (ممیزیِ فیبل، بند ۴): کدِ -32000 فقط ریوِرت نیست؛ مهلتِ اجرای گره و «بلاک
       پیدا نشد» هم همین کد را می‌گیرند. «sell-reverts» تنها مسیری است که این کد به حکمِ منتشرشده
       می‌رسد، پس هر ردیفِ -32000 یک بار دیگر از زنجیره پرسیده می‌شود (قاعده‌ی اول: دوباره بپرس، از
       متنِ خطا تصمیم نگیر). فقط وقتی دوباره -32000 یا ریوِرتِ کدِ ۳ آمد و کاناریِ همان دسته زنده بود
       اثبات می‌ماند؛ کوتِ مثبت برنده است (پایین‌تر)؛ هر چیزِ دیگر — شکستِ دسته، مهلت، خطای دیگر،
       کاناریِ مرده — «نمی‌دانیم» است. کدِ ۳ (ریوِرت با داده) تک‌رأی می‌ماند. هزینه: یک تماس، فقط
       وقتی دست‌کم یک ردیفِ -32000 هست. */
    const reaskItems = quoteItems.filter((q) => {
      const it = quoteById.get(q.id);
      return it && it.error && it.error.code === -32000;
    });
    if (reaskItems.length > 0) {
      const unknown = { error: { code: "reask-unknown" } }; // نه در PROVEN_NEGATIVE_CODES، نه کوت → هرگز اثبات
      let b3 = null;
      if (!deadlineHit()) b3 = await callBatch(fetchImpl, rpc, canary, reaskItems, timeoutMs, collect, "pool-reask");
      const b3Alive = b3 != null && b3.canary && !b3.canary.error && typeof b3.canary.result === "string" &&
        (() => { const v = decodeQuote("CL_UINT24", b3.canary.result); return v != null && v > 0n; })();
      for (let i = 0; i < reaskItems.length; i++) {
        const again = b3Alive && Array.isArray(b3.items) ? b3.items[i] : null;
        quoteById.set(reaskItems[i].id, again && typeof again === "object" ? again : unknown);
      }
    }

    // ۵. هر کوتِ مثبتی در همین مرحله برنده است — تصمیمِ صریحِ حسام (۱۶ شهریور):
    // یک کوتِ مثبت با کلیدِ واقعیِ خودِ استخر خودش اثباتِ «قابلِ‌فروش» است.
    let anyPositive = false;
    let bestRet = null;
    for (const p of usable) {
      if (p.kind === "V2") continue;
      const item = quoteById.get(p.addr);
      if (!item || item.error || typeof item.result !== "string") continue;
      const val = decodeQuote(p.kind, item.result);
      if (val == null || val <= 0n) continue;
      anyPositive = true;

      let recoveredUsd = null;
      if (p.counterIsWeth) {
        const price = canaryUsdPerEth(batchQuote) || canaryUsdPerEth(batchMeta);
        if (price != null) recoveredUsd = (Number(val) / 1e18) * price;
      } else {
        recoveredUsd = Number(val) / 1e6;
      }
      if (recoveredUsd != null && Number.isFinite(recoveredUsd)) {
        const pct = Math.round((recoveredUsd / VD_NOTIONAL_USD) * 100 * 10) / 10;
        if (Number.isFinite(pct) && pct > 0 && pct <= VD_RET_MAX_PCT && (bestRet == null || pct > bestRet)) {
          bestRet = pct;
        }
      }
    }
    if (anyPositive) return { v: "sell", ret: bestRet == null ? undefined : bestRet, via: "pool-key" };

    // ۶. بدونِ هیچ مثبتی: آیا همه‌ی استخرهای قابلِ‌استفاده «خاک»‌اند، یا
    // دست‌کم یکی‌شان پرشده است و *خودِ کوتِ همان استخر* واقعاً ریوِرت کرده؟
    const ethUsd = canaryUsdPerEth(batchMeta) || canaryUsdPerEth(batchQuote);
    let allDust = true;
    let fundedReverted = false;
    for (const p of usable) {
      const dust = p.counterIsWeth
        ? p.balance < VD_POOL_PROOF_DUST_WETH_WEI
        : p.balance < VD_POOL_PROOF_DUST_USDC_UNITS;
      if (!dust) allDust = false;

      let funded = false;
      if (p.counterIsWeth) {
        if (ethUsd != null && ethUsd > 0) {
          const fundedWei = BigInt(Math.floor((VD_POOL_PROOF_FUNDED_USD / ethUsd) * 1e18));
          funded = p.balance >= fundedWei;
        }
      } else {
        funded = p.balance >= VD_POOL_PROOF_FUNDED_USDC_UNITS;
      }
      // 🔴 «sell-reverts» فقط با ریوِرتِ واقعیِ همین استخر در همین مرحله، با
      // همان طبقه‌بندیِ verdictFrom (PROVEN_NEGATIVE_CODES). خطای دیگرِ RPC،
      // آیتمِ گم‌شده، رمزگشاییِ ناموفق، یا استخری که این‌جا کوت نشد (V2 / کلیدِ
      // واقعی از قبل ایستا) = نمی‌دانیم، نه ریوِرت.
      if (funded && p.kind !== "V2" && !p.staticKeys.includes(p.realKey)) {
        const item = quoteById.get(p.addr);
        if (item && item.error && PROVEN_NEGATIVE_CODES.has(item.error.code)) fundedReverted = true;
      }
    }
    if (allDust) {
      /* 🔴 «خالی» فقط وقتی ادعای «همه‌ی استخرهای توکن» است: هر استخرِ دیگرِ
         فهرستِ GT (غیر از چهار استخرِ سنجیده) که ممکن است زنده باشد — رویِ
         دکسِ خارج از dexToVenue (مثلاً uniswap-v4-base پیش از ایندکسِ کلید)،
         یا ذخیره‌ی ≥ حد، یا ذخیره‌ی نامعلوم — ادعا را باطل می‌کند. */
      const checked = new Set(picked.map((p) => p.addr.toLowerCase()));
      const minReserve = Number.isFinite(o.minReserveUsd) ? o.minReserveUsd : 0; // نداشتن حد = سخت‌گیرانه‌ترین
      for (const pool of pools) {
        const a = pool && pool.attributes && pool.attributes.address;
        if (typeof a === "string" && checked.has(a.toLowerCase())) continue;
        const dexId = pool && pool.relationships && pool.relationships.dex &&
          pool.relationships.dex.data && pool.relationships.dex.data.id;
        if (typeof dexId !== "string" || typeof dexToVenue[dexId] !== "string") return causeless;
        const rv = pool && pool.attributes ? pool.attributes.reserve_in_usd : undefined;
        const reserve = typeof rv === "number" ? rv
          : typeof rv === "string" && rv.trim() !== "" ? Number(rv) : NaN;
        if (!Number.isFinite(reserve) || reserve >= minReserve) return causeless;
      }
      return { v: "nosell", cause: "empty-pool" };
    }
    if (fundedReverted) return { v: "nosell", cause: "sell-reverts" };
    return causeless;
  } catch (e) {
    return { v: "nosell", cause: undefined }; // این تابع هم هرگز نباید پرتاب کند
  }
}

/* ---------------------------------------------------------------------
   v4OneWayProof — علتِ «one-way-pool»، فقط رویِ nosellِ v4-onlyِ Base
   =========================================================================
   ۶ نوامبر — بازنویسی. نسخه‌ی ۲۶ اکتبر خرید و فروش را دو کوتِ جدا (V4Quoter) روی
   وضعِ *پیش از* خرید می‌گرفت؛ اترِ خریدار هنوز در استخر نبود، پس هر استخرِ تازه‌ی
   تک‌سمتی (کلانکر v4) «یک‌طرفه» دیده می‌شد در حالی که خریدار می‌توانست بفروشد
   (XTO، ۴ نوامبر). حالا خرید ← فروشِ پشت‌سرهم در *یک* eth_call انجام می‌شود:
   contracts/src/V4RoundTrip.sol با stateOverride (کد + موجودیِ اتر) روی یک
   آدرسِ بی‌کد می‌نشیند و داخلِ unlockِ PoolManager اول می‌خرد، بعد دقیقاً
   همان مقدارِ رسیده را می‌فروشد.
   چهار شرطِ با هم (تصمیمِ مالک؛ پیش‌شرط‌های ۱ و ۴ و vetoها در کالر):
     ۱. کلید واقعی و ایندکس‌شده است (poolId دارد) — کالر complete و «یک کلید» را می‌سنجد.
     ۲. نتیجه SellFailed(bytes) است — یعنی پای خرید پر شده بود، ساختارِ قرارداد
        SellFailed را فقط پس از موفقیتِ خرید می‌اندازد.
     ۳. bytes داخلی دقیقاً NotEnoughLiquidity(poolId) با شناسه‌ی *همین* کلید است
        (۳۶ بایت، از رویِ چهار بایت، هرگز متن). خطای هوک و هر چیزِ دیگر اثبات نیست.
     ۴. کاناریِ زنده در همان batch.
   BuyFailed، ریوِرتِ دیگر، خطای RPC، مهلت، داده‌ی عجیب → false (v4:unproven)،
   هرگز یک منفی. سمتِ USDC در v1 پشتیبانی نمی‌شود (false، بدونِ تماس).
   قیمتِ اتر از کاناریِ یک batchِ جدا می‌آید (canaryUsdPerEth)؛ همان اندپوینت
   برای تماسِ round trip. هرگز پرتاب نمی‌کند و جز true/false چیزی برنمی‌گرداند. */
const V4_ONE_WAY_COUNTERS = new Set(
  Object.values(VD_V4_STAGE_COUNTERS).flat().map((a) => String(a).toLowerCase()));

export function oneWayCounterFor(key, tokenAddr) {
  if (!key || typeof key.poolId !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(key.poolId)) return null;
  const counter = keyUsableFor(key, tokenAddr);
  if (typeof counter !== "string" || !V4_ONE_WAY_COUNTERS.has(counter.toLowerCase())) return null;
  return counter;
}

// roundTrip((address,address,uint24,int24,address),bool,uint256) و دو خطای پوشاننده — با cast sig تأیید شده؛ worker/test.mjs با ethers.id بازمحاسبه می‌کند
export const SEL_V4_ROUNDTRIP = "0xe31b3cb1";
export const VD_RT_BUY_FAILED = "0xbd608e71";  // BuyFailed(bytes)
export const VD_RT_SELL_FAILED = "0x3c42935a"; // SellFailed(bytes)
// حاشیه‌ی موجودیِ اترِ آدرسِ override: خودِ خرید ethIn می‌خواهد؛ این فقط جای نفس است
const V4_RT_BALANCE_MARGIN = 10n ** 16n;

export function encodeV4RoundTrip(key, quoteIsCurrency0, ethIn) {
  if (!key || BigInt(ethIn) <= 0n) return null;
  return "0x" + SEL_V4_ROUNDTRIP.slice(2) +
    wordAddr(key.currency0) + wordAddr(key.currency1) + wordUint(key.fee) +
    wordUint(key.tickSpacing) + wordAddr(key.hooks) +
    wordBool(quoteIsCurrency0) + wordUint(ethIn);
}

/* نتیجه‌ی یک آیتمِ round trip، از یک واژه‌نامه‌ی بسته:
     "filled"       هر دو پا پر شد (result = دو کلمه، هر دو > ۰)
     "sell-nel"     SellFailed(NotEnoughLiquidity(poolId همین کلید)) — تنها حالتِ اثبات
     "sell-other"   SellFailed با هر دلیلِ دیگر
     "buy-failed"   BuyFailed(هر چیز)
     "no-answer" / "revert" / "odd"  هر چیزِ دیگر */
export function v4RoundTripOutcome(item, poolId) {
  try {
    if (!item) return "odd";
    if (item.error) {
      const e = item.error;
      if (e.code === -1) return "no-answer";
      const d = typeof e.data === "string" ? e.data.toLowerCase() : null;
      if (!d || !/^0x([0-9a-f]{2})*$/.test(d) || d.length < 10) return "revert";
      const sel = d.slice(0, 10);
      if (sel !== VD_RT_SELL_FAILED && sel !== VD_RT_BUY_FAILED) return "revert";
      const body = d.slice(10);
      if (body.length < 128) return "odd";
      if (BigInt("0x" + body.slice(0, 64)) !== 32n) return "odd"; // آفستِ bytes
      const len = BigInt("0x" + body.slice(64, 128));
      if (len > 4096n) return "odd";
      const inner = body.slice(128, 128 + Number(len) * 2);
      if (inner.length !== Number(len) * 2) return "odd";
      if (sel === VD_RT_BUY_FAILED) return "buy-failed";
      const id = typeof poolId === "string" ? poolId.toLowerCase() : "";
      if (len === 36n && inner === VD_NO_LIQUIDITY_SELECTOR.slice(2) + id.slice(2) && /^0x[0-9a-f]{64}$/.test(id)) return "sell-nel";
      return "sell-other";
    }
    const r = typeof item.result === "string" ? item.result.toLowerCase() : null;
    if (!r || !/^0x[0-9a-f]{128}$/.test(r)) return "odd";
    return BigInt("0x" + r.slice(2, 66)) > 0n && BigInt("0x" + r.slice(66)) > 0n ? "filled" : "odd";
  } catch (e) {
    return "odd";
  }
}

export async function v4OneWayProof(tokenAddr, key, opts) {
  try {
    const o = opts || {};
    const counter = oneWayCounterFor(key, tokenAddr);
    if (counter == null) return false;
    if (counter.toLowerCase() === USDC_ADDR.toLowerCase()) return false; // v1: USDC پشتیبانی نمی‌شود (V4RoundTrip.sol)
    const quoteIsCurrency0 = counter.toLowerCase() === String(key.currency0).toLowerCase();

    const fetchImpl = o.fetchImpl || fetch;
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const rpcs = o.rpcs || VD_RPCS;
    const timeoutMs = o.timeoutMs || 900;
    const collect = Array.isArray(o.collect) ? o.collect : null;
    const deadlineHit = () => deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400);
    const canary = canaryCall();
    const alive = (b) => !!b && !!b.canary && !b.canary.error && typeof b.canary.result === "string" &&
      (() => { const v = decodeQuote("CL_UINT24", b.canary.result); return v != null && v > 0n; })();

    // قیمتِ اتر فقط از کاناریِ یک batchِ جدا؛ همان اندپوینت برای تماسِ round trip
    let rpc = null;
    let ethIn = null;
    for (const url of rpcs.slice(0, VD_MAX_ENDPOINTS)) {
      if (deadlineHit()) return false;
      const b0 = await callBatch(fetchImpl, url, canary, [], timeoutMs, collect, "oneway-price");
      if (b0 == null || !alive(b0)) continue;
      const price = canaryUsdPerEth(b0);
      if (price == null) return false;
      const cents = BigInt(Math.round(price * 100));
      if (cents <= 0n) return false;
      ethIn = (BigInt(VD_NOTIONAL_USD) * 10n ** 18n * 100n) / cents;
      rpc = url;
      break;
    }
    if (ethIn == null || rpc == null || ethIn <= 0n) return false;

    const data = encodeV4RoundTrip(key, quoteIsCurrency0, ethIn);
    if (data == null) return false;
    const row = {
      id: "v4-roundtrip", key: "oneway", to: V4RT_ADDRESS, data, poolId: key.poolId,
      override: { [V4RT_ADDRESS]: { code: V4RT_CODE, balance: "0x" + (ethIn + V4_RT_BALANCE_MARGIN).toString(16) } },
      classify: (it) => { const r = v4RoundTripOutcome(it, key.poolId); return r === "revert" && it && it.error && Number.isInteger(it.error.code) ? "revert:" + it.error.code : "rt-" + r; },
    };
    if (deadlineHit()) return false;
    const b = await callBatch(fetchImpl, rpc, canary, [row], timeoutMs, collect, "oneway-trip");
    if (b == null || !alive(b)) return false;
    return v4RoundTripOutcome(b.items[0], key.poolId) === "sell-nel";
  } catch (e) {
    return false;
  }
}
