/* حکمِ فروشِ سمتِ سرور برای Robinhood Chain — فقط «sell» یا نامعلوم.

   🔴 قاعده‌ی این مرحله: Robinhood هرگز "nosell" نمی‌دهد. خروجیِ ممکنِ
   fetchVerdictRh فقط "sell" | null است و null همیشه یک why از واژگانِ بسته‌ی
   RH_VD_WHY دارد. ماشینِ منفیِ Base (گاردِ پوشش، اثباتِ استخرِ تقریباً خالی،
   اثباتِ یک‌طرفه‌ی v4، فروشِ متقابل) عمداً به اینجا منتقل نشده: یک منفیِ غلط
   روی یک زنجیره‌ی تازه اعتبارِ گزارش را از بین می‌برد.

   ثابت‌ها ۲۳ نوامبر ۲۰۲۶ روی زنجیره اندازه‌گیری شده‌اند؛ بدونِ اندازه‌گیریِ
   تازه تغییر نکنند. PONS عمداً نیست: آدرسِ روترش هنوز تأیید نشده.
   uniswap-v2: روتر روی Blockscout تأیید و factory()/WETH() آن اندازه‌گیری شده.

   همه‌چیز تزریق‌شدنی است و تابع هرگز پرتاب نمی‌کند. رازِ RH_RPC هرگز در
   خروجی، لاگ یا کلیدِ کش نمی‌آید؛ فقط برچسبِ "env"/"public" برمی‌گردد. */
import {
  encodeQuoteSingle, encodeV4QuoteExactInputSingle, clMetaPoolAddr, decodeQuote,
  sellAmountFrom, callBatch, wordAddr, wordUint, encodeV2GetAmountsOut,
  SEL_CL_UINT24, SEL_CL_META, NATIVE_ADDR, VD_NOTIONAL_USD,
} from "./verdict.js";

export const RH_VD = Object.freeze({
  chainId: 4663,
  weth: "0x0bd7d308f8e1639fab988df18a8011f41eacad73",
  usdg: "0x5fc5360d0400a0fd4f2af552add042d716f1d168",
  publicRpc: "https://rpc.mainnet.chain.robinhood.com",
  maxEndpoints: 2,
  // کانتریِ زنده‌بودن: استخرِ WETH/USDG روی Slipstream با tickSpacing ۵۰
  canaryPool: "0x7615926023bb149f36095645c2a81dc367d39750",
  canaryAmountIn: 10000000000000000n, // ۰٫۰۱ WETH
  minRetPct: 5,
  maxRetPct: 1000,
  venues: Object.freeze([
    Object.freeze({ id: "uniswap-v3", gt: "uniswap-v3-robinhood", kind: "CL_UINT24",
      to: "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7", keys: Object.freeze([100, 500, 3000, 10000]) }),
    Object.freeze({ id: "aerodrome-cl-3", gt: "aero-slipstream-robinhood", kind: "CL_META",
      to: "0x1dDfeC5058180C207F55BB77D95AcDd0d8227868",
      factory: "0xc63d7338c178e805c544b8f897066bd3bbcbe136",
      poolImpl: "0x1642634C8CB1C9f1B84c9a1a08534F8c3F4E89f8",
      keys: Object.freeze([1, 10, 50, 100, 200]) }),
    Object.freeze({ id: "uniswap-v4", gt: "uniswap-v4-robinhood", kind: "V4_SINGLE",
      to: "0x8dc178efb8111bb0973dd9d722ebeff267c98f94",
      keys: Object.freeze([Object.freeze([100, 1]), Object.freeze([500, 10]), Object.freeze([3000, 60]), Object.freeze([10000, 200])]) }),
    // Uniswap V2 (فقط فروش؛ هرگز nosell). عمداً آخرین ردیف تا اندیس‌های قبلی (مثلاً venues[1] در rhCanaryCall) عوض نشوند.
    Object.freeze({ id: "uniswap-v2", gt: "uniswap-v2-robinhood", kind: "V2",
      to: "0x89e5DB8B5aA49aA85AC63f691524311AEB649eba", keys: Object.freeze([null]) }),
  ]),
  coveredGtDex: Object.freeze(["uniswap-v3-robinhood", "aero-slipstream-robinhood", "uniswap-v4-robinhood", "uniswap-v2-robinhood"]),
});

export const RH_VD_WHY = Object.freeze([
  "rh:no-amount", "rh:no-quote", "rh:uncovered", "rh:near-empty", "rh:ret-implausible",
  "rh:canary-dead", "rh:rpc-down", "rh:deadline", "rh:internal",
]);

// کانتریِ v4 مثلِ Base: سمتِ اتر در v4 اترِ بومی (address(0)) است، نه WETH پوشیده
function counterFor(outAddr) {
  return String(outAddr).toLowerCase() === RH_VD.weth ? NATIVE_ADDR : outAddr;
}

export function buildRhItems(tokenAddr, outAddr, amountIn) {
  const out = [];
  for (const row of RH_VD.venues) {
    if (row.kind === "CL_UINT24") {
      for (const key of row.keys) {
        out.push({ id: row.id, key, to: row.to,
          data: encodeQuoteSingle(SEL_CL_UINT24, tokenAddr, outAddr, amountIn, key) });
      }
    } else if (row.kind === "CL_META") {
      for (const key of row.keys) {
        const pool = clMetaPoolAddr(row.factory, row.poolImpl, tokenAddr, outAddr, key);
        out.push({ id: row.id, key, to: row.to,
          data: "0x" + SEL_CL_META.slice(2) + wordAddr(pool) + wordAddr(tokenAddr) +
            wordUint(amountIn) + wordUint(0) });
      }
    } else if (row.kind === "V4_SINGLE") {
      for (const [fee, tickSpacing] of row.keys) {
        const data = encodeV4QuoteExactInputSingle(tokenAddr, counterFor(outAddr), amountIn, fee, tickSpacing);
        if (data == null) continue;
        out.push({ id: row.id, key: fee + ":" + tickSpacing, to: row.to, data });
      }
    } else if (row.kind === "V2") {
      out.push({ id: row.id, key: null, to: row.to,
        data: encodeV2GetAmountsOut(amountIn, [tokenAddr, outAddr]) });
    }
  }
  return out;
}

export function rhCanaryCall() {
  return {
    to: RH_VD.venues[1].to,
    data: "0x" + SEL_CL_META.slice(2) + wordAddr(RH_VD.canaryPool) + wordAddr(RH_VD.weth) +
      wordUint(RH_VD.canaryAmountIn) + wordUint(0),
  };
}

function canaryOut(batch) {
  const c = batch && batch.canary;
  if (!c || c.error || typeof c.result !== "string") return null;
  const v = decodeQuote("CL_META", c.result);
  return v != null && v > 0n ? v : null;
}

function bestItem(batch) {
  let best = null;
  for (const it of (batch && Array.isArray(batch.items) ? batch.items : [])) {
    if (!it || it.error || typeof it.result !== "string") continue;
    const v = decodeQuote(it.kind, it.result);
    if (v != null && v > 0n && (best == null || v > best)) best = v;
  }
  return best;
}

function rhRpcList(env) {
  const list = [];
  const s = env && typeof env.RH_RPC === "string" ? env.RH_RPC.trim() : "";
  if (s.startsWith("https://")) list.push({ url: s, label: "env" });
  list.push({ url: RH_VD.publicRpc, label: "public" });
  return list.slice(0, RH_VD.maxEndpoints);
}

export async function fetchVerdictRh(tokenAddr, meta, opts) {
  const res = { v: null, why: null, ret: null, stage: null, rpc: null, calls: 0 };
  // تنها راهِ ساختنِ خروجی؛ نوعِ v ساختاراً فقط "sell" | null است
  const done = (sell, why) => {
    res.v = sell ? "sell" : null;
    res.why = sell ? null : why;
    return res;
  };
  try {
    const o = opts || {};
    const addr = String(tokenAddr || "").toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(addr)) return done(false, "rh:internal");

    const amt = sellAmountFrom(meta && meta.priceUsd, meta && meta.decimals);
    if (amt == null) return done(false, "rh:no-amount");

    const baseFetch = o.fetchImpl || fetch;
    const fetchImpl = (u, i) => { res.calls++; return baseFetch(u, i); };
    const now = o.now || Date.now;
    const deadlineAt = o.deadlineAt;
    const timeoutMs = o.timeoutMs || 900;
    const deadlineHit = () => deadlineAt != null && (now() >= deadlineAt || deadlineAt - now() < 400);

    const canary = rhCanaryCall();
    const isWeth = addr === RH_VD.weth;
    const isUsdg = addr === RH_VD.usdg;
    let canaryDead = false;
    let sawLiveCanary = false;

    // ret از روی دلارِ برگشتی؛ سه نتیجه: sell / near-empty / implausible
    function judge(outUsd, stage, label) {
      const ret = Math.round((outUsd / VD_NOTIONAL_USD) * 100 * 10) / 10;
      res.ret = Number.isFinite(ret) ? ret : null;
      res.stage = stage;
      res.rpc = label;
      if (!Number.isFinite(ret)) return done(false, "rh:internal");
      if (ret > RH_VD.maxRetPct) return done(false, "rh:ret-implausible");
      if (ret < RH_VD.minRetPct) return done(false, "rh:near-empty");
      return done(true, null);
    }

    for (const ep of rhRpcList(o.env)) {
      // مرحله‌ی WETH (اگر خودِ توکن WETH است، مستقیم USDG)
      if (!isWeth) {
        if (deadlineHit()) return done(false, "rh:deadline");
        const items = buildRhItems(addr, RH_VD.weth, amt);
        const b = await callBatch(fetchImpl, ep.url, canary, items, timeoutMs, null, "weth");
        if (b == null) continue;
        const co = canaryOut(b);
        if (co == null) { canaryDead = true; continue; }
        sawLiveCanary = true;
        const best = bestItem(b);
        if (best != null) {
          const usdPerEth = (Number(co) / 1e6) / 0.01;
          return judge((Number(best) / 1e18) * usdPerEth, "weth", ep.label);
        }
        if (isUsdg) break; // مرحله‌ی USDG برای خودِ USDG معنا ندارد
      }
      if (!isUsdg) {
        if (deadlineHit()) return done(false, "rh:deadline");
        const items = buildRhItems(addr, RH_VD.usdg, amt);
        const b = await callBatch(fetchImpl, ep.url, canary, items, timeoutMs, null, "usdg");
        if (b == null) continue;
        if (canaryOut(b) == null) { canaryDead = true; continue; }
        sawLiveCanary = true;
        const best = bestItem(b);
        if (best != null) return judge(Number(best) / 1e6, "usdg", ep.label);
      }
      break; // کاناریِ زنده و هیچ کوتِ مثبتی — اندپوینتِ دوم چیزی عوض نمی‌کند
    }

    if (sawLiveCanary) {
      const td = o.topDex;
      if (typeof td === "string" && !RH_VD.coveredGtDex.includes(td)) return done(false, "rh:uncovered");
      return done(false, "rh:no-quote");
    }
    return done(false, canaryDead ? "rh:canary-dead" : "rh:rpc-down");
  } catch (e) {
    return done(false, "rh:internal");
  }
}
