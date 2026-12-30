/* worker/multicall3.js — چند eth_call در یک eth_call (Multicall3.aggregate3، همان قراردادِ همه‌ی زنجیره‌ها).
   ۲۹ دسامبر از worker/exit.js جدا شد تا worker/verdict.js هم بی‌چرخه‌ی import از آن استفاده کند؛ کد همان است. */
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const SEL_AGGREGATE3 = "0x82ad56cb";    // aggregate3((address,bool,bytes)[])

const W = (h) => String(h).padStart(64, "0");
const wAddr = (a) => W(String(a).toLowerCase().replace(/^0x/, ""));
const wNum = (n) => W(BigInt(n).toString(16));
const padData = (hex) => hex + "0".repeat((64 - (hex.length % 64)) % 64);

// calls: [{ to, data }] → کالدیتای aggregate3 با allowFailure=true برای همه
export function encodeAggregate3(calls) {
  const n = calls.length;
  const tuples = calls.map((c) => {
    const d = String(c.data).replace(/^0x/, "");
    return wAddr(c.to) + wNum(1) + wNum(0x60) + wNum(d.length / 2) + padData(d);
  });
  let off = n * 32;
  const offs = tuples.map((t) => { const o = off; off += t.length / 2; return wNum(o); });
  return SEL_AGGREGATE3 + wNum(0x20) + wNum(n) + offs.join("") + tuples.join("");
}

// خروجیِ aggregate3 → [{ ok, data }] یا null (هر ناجوری = null، نه آرایه‌ی نصفه)
export function decodeAggregate3(hex, expectN) {
  try {
    if (typeof hex !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(hex)) return null;
    const body = hex.slice(2);
    const total = body.length / 2;
    const u = (o) => {
      if (o < 0 || o + 32 > total) throw new Error("oob");
      const v = BigInt("0x" + body.slice(o * 2, o * 2 + 64));
      if (v > 0xffffffffn) throw new Error("big");
      return Number(v);
    };
    const arr = u(0);
    const n = u(arr);
    if (n > 5000 || (expectN != null && n !== expectN)) return null;
    const base = arr + 32;
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = base + u(base + 32 * i);
      const ok = u(t) === 1;
      const b = t + u(t + 32);
      const len = u(b);
      if (b + 32 + len > total) return null;
      out.push({ ok, data: "0x" + body.slice((b + 32) * 2, (b + 32 + len) * 2) });
    }
    return out;
  } catch (e) {
    return null;
  }
}
