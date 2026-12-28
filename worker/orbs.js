/* ۲۷ دسامبر — POST /orbs/new : رله‌ی سفارشِ پیشرفته (حدِ ضرر و حدِ سود) به Orbs.
   چرا اصلاً رله: سرویسِ Orbs آی‌پیِ فرستنده‌ی هر سفارش را در فهرستِ عمومی‌اش کنارِ آدرسِ کیف می‌گذارد
   (metadata.submitClientIP، روی سرویسِ زنده دیده شد). اگر مرورگر مستقیم بفرستد، هر کسی می‌تواند از روی آدرسِ کیف
   آی‌پیِ صاحبش را بخواند. از این‌جا که رد شود فقط آی‌پیِ کلادفلر دیده می‌شود.
   • هیچ هدری از مرورگر جلو نمی‌رود، چیزی ذخیره یا لاگ نمی‌شود.
   • ⚠️ Orbs پشتِ کلادفلر نیست و کلادفلر به چنین مقصدی خودش CF-Connecting-IP (همان آی‌پیِ کاربر) می‌چسباند، مگر این‌که
     Worker بازنویسی‌اش کند (cloudflare-docs، http-headers، «CF-Connecting-IP in Worker subrequests»). پس هر سه هدر را
     صریحاً آدرسِ خودِ Workerها می‌کنیم؛ همان مقداری که کلادفلر برای مقصدهای داخلِ شبکه‌ی خودش می‌گذارد.
   • فقط شکلِ دقیقِ سفارشِ خودمان رد می‌شود و از نو ساخته می‌شود: این مسیر پراکسیِ آزادِ Orbs نیست.
   • جواب سه‌حالته است: {ok:true,hash} ثبت شد | {ok:false,message} ثبت نشد | {ok:null} نمی‌دانیم (صفحه در فهرست دنبالش می‌گردد؛ دوباره نمی‌فرستیم). */
export const ORBS_NEW = "https://order-sink-v2.orbs.network/orders/new";
export const ORBS_FIXED = {
  reactor: "0x000000b33fE4fB9d999Dd684F79b110731c3d000",
  executor: "0x000642A0966d9bd49870D9519f76b5cf823f3000",
  adapter: "0xada00982E8a888a6aa9BFb270591cb54cE7190d0",
};
export const WORKER_IP = "2a06:98c0:3600::103";
const CHAINS = [8453, 4663], ZERO = "0x" + "0".repeat(40);
const BODY_MAX = 4096, TIMEOUT_MS = 20000, MAX_SECONDS = 31 * 86400, MAX_UINT = 2n ** 256n;
const low = (x) => String(x).toLowerCase();
const isAddr = (x) => typeof x === "string" && /^0x[0-9a-fA-F]{40}$/.test(x);
const isUint = (x) => typeof x === "string" && /^(0|[1-9][0-9]{0,77})$/.test(x) && BigInt(x) < MAX_UINT;
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/* بدنه‌ی مرورگر → همان سفارش با فیلدهای بسته، یا null. هر چیزِ اضافه دور ریخته می‌شود. */
export function orbsOrder(body, nowS) {
  if (!isObj(body) || !isObj(body.order) || !isObj(body.order.witness) || !isObj(body.order.permitted)) return null;
  const o = body.order, w = o.witness, x = w.exchange, i = w.input, u = w.output, F = ORBS_FIXED;
  if (typeof body.signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(body.signature)) return null;
  if (!isObj(x) || !isObj(i) || !isObj(u)) return null;
  const same = (a, b) => isAddr(a) && low(a) === low(b);
  if (!same(o.spender, F.reactor) || !same(w.reactor, F.reactor) || !same(w.executor, F.executor) || !same(x.adapter, F.adapter)) return null;
  if (!same(x.ref, ZERO) || x.share !== 0 || x.data !== "0x" || w.exclusivity !== 0 || w.epoch !== 0) return null;
  if (!CHAINS.includes(w.chainid) || !isAddr(w.swapper) || same(w.swapper, ZERO) || !same(u.recipient, w.swapper)) return null;
  if (![o.nonce, o.deadline, w.start, i.amount, u.limit, u.triggerLower, u.triggerUpper].every(isUint)) return null;
  if (w.nonce !== o.nonce || w.deadline !== o.deadline || i.maxAmount !== i.amount || o.permitted.amount !== i.amount) return null;
  if (!isAddr(i.token) || same(i.token, ZERO) || !same(o.permitted.token, i.token) || !isAddr(u.token) || same(u.token, i.token)) return null;
  if (!Number.isInteger(w.slippage) || w.slippage < 1 || w.slippage > 5000 || !Number.isInteger(w.freshness) || w.freshness < 1 || w.freshness > 3600) return null;
  const lo = BigInt(u.triggerLower), hi = BigInt(u.triggerUpper);
  if (BigInt(i.amount) === 0n || BigInt(u.limit) === 0n) return null;          // بی‌کف = فروش به هر قیمتی؛ ردش می‌کنیم
  if ((lo === 0n && hi === 0n) || (hi !== 0n && lo >= hi)) return null;
  const end = Number(o.deadline), from = Number(w.start);
  if (!(end > nowS && end <= nowS + MAX_SECONDS) || Math.abs(from - nowS) > 3600) return null;
  return {
    signature: body.signature, status: "pending",
    order: {
      permitted: { token: i.token, amount: i.amount }, spender: F.reactor, nonce: o.nonce, deadline: o.deadline,
      witness: {
        reactor: F.reactor, executor: F.executor, exchange: { adapter: F.adapter, ref: ZERO, share: 0, data: "0x" },
        swapper: w.swapper, nonce: o.nonce, start: w.start, deadline: o.deadline, chainid: w.chainid,
        exclusivity: 0, epoch: 0, slippage: w.slippage, freshness: w.freshness,
        input: { token: i.token, amount: i.amount, maxAmount: i.amount },
        output: { token: u.token, limit: u.limit, triggerLower: u.triggerLower, triggerUpper: u.triggerUpper, recipient: w.swapper },
      },
    },
  };
}

/* متنِ Orbs به صفحه می‌رسد، پس کوتاه و بی‌نویسه‌ی کنترلی */
const say = (x) => typeof x === "string" ? x.replace(/[^\x20-\x7e]/g, " ").trim().slice(0, 160) : "";

/* deps: { rateOk, foreignSite, readJsonBody, fetchImpl?, nowS? } — کمک‌های مشترکِ worker/index.js */
export async function orbsNewRoute(request, deps) {
  const done = (status, body, extra) => new Response(JSON.stringify(body), {
    status, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, extra) });
  if (request.method !== "POST") return done(405, { ok: false, message: "only POST" }, { allow: "POST" });
  if (!deps.rateOk(request)) return done(429, { ok: false, message: "Too many requests. Try again in a minute." }, { "retry-after": "60" });
  if (deps.foreignSite(request)) return done(403, { ok: false, message: "origin not allowed" });
  const parsed = await deps.readJsonBody(request, BODY_MAX);
  if (parsed.error) return done(parsed.error === "body-too-large" ? 413 : 400, { ok: false, message: "bad order" });
  const clean = orbsOrder(parsed.body, deps.nowS || Math.floor(Date.now() / 1000));
  if (!clean) return done(400, { ok: false, message: "bad order" });

  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  let r = null, j = null;
  try {
    r = await (deps.fetchImpl || fetch)(ORBS_NEW, {
      method: "POST", body: JSON.stringify(clean), signal: ac.signal,
      headers: { "content-type": "application/json", accept: "application/json", "cf-connecting-ip": WORKER_IP, "x-real-ip": WORKER_IP, "x-forwarded-for": WORKER_IP } });
    j = await r.json();
  } catch { /* r یا j خالی می‌ماند */ } finally { clearTimeout(timer); }

  if (r && r.ok && isObj(j) && j.success === true) {
    const h = j.orderHash || (isObj(j.signedOrder) ? j.signedOrder.hash : "");
    return done(200, { ok: true, hash: /^0x[0-9a-fA-F]{64}$/.test(h) ? h : null });
  }
  // فقط «نه»ی صریحِ خودِ سرویس یعنی ثبت نشده؛ ۵xx، مهلت و بدنه‌ی ناخوانا یعنی نمی‌دانیم
  if (r && isObj(j) && j.success === false && r.status < 500) return done(200, { ok: false, message: say(j.message) || "Orbs refused the order." });
  if (r && r.status === 429) return done(200, { ok: false, message: "Orbs is busy. Try again in a minute." });
  return done(502, { ok: null });
}
