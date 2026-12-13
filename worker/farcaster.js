/* Farcaster Mini App — manifest و ابزارِ قاب.
   (۱۳ دسامبر ۲۰۲۶) مرجع: docs.farcaster.xyz — manifest در /.well-known/farcaster.json به شکلِ
   { accountAssociation?, miniapp: {...} }. فایلِ ثابتی در _site نیست، پس درخواست به Worker می‌رسد
   (wrangler.toml: بدونِ run_worker_first؛ فقط وقتی Worker اجرا می‌شود که هیچ asset با آدرس جور نباشد). */

/* پرِ‌کردنش با خودِ Claude است، بعد از امضای دامنه در Farcaster. تا آن موقع باید دقیقاً null بماند؛
   با null کلیدِ accountAssociation اصلاً در JSON نمی‌آید (نه null، نه {}). */
// ۱۳ دسامبر ۲۰۲۶ — امضای مالکیتِ دامنه با حسابِ فارکسترِ zaexa (fid 3360493، custody)؛ payload = {"domain":"zaexa.com"}. عمومی است، راز نیست.
export const FC_ACCOUNT_ASSOCIATION = Object.freeze({
  header: "eyJmaWQiOjMzNjA0OTMsInR5cGUiOiJjdXN0b2R5Iiwia2V5IjoiMHgwOTcxOTEzMjYzMTE1Mjc1MThjNDVBMDg3MGVEMjI3NTUxZDdiNmVmIn0",
  payload: "eyJkb21haW4iOiJ6YWV4YS5jb20ifQ",
  signature: "OKWeRq0cXqTUyQeDbKnSAyBs2MLq15Vc9K7T1gIoi6AqxdurNVgdA4YyqIZzdn52SVFBuShBOtxufsgKm9T7oRs=",
});

const D = "https://zaexa.com";
const SPLASH_BG = "#0a0810";
const TAGLINE = "Know your exit before you buy";

export const FC_MINIAPP = Object.freeze({
  version: "1",
  name: "Zaexa",
  homeUrl: D + "/app",
  iconUrl: D + "/fc/icon.png",
  splashImageUrl: D + "/fc/splash.png",
  splashBackgroundColor: SPLASH_BG,
  subtitle: TAGLINE,
  description: "Best price swaps on Base and Robinhood Chain, with an exit check that shows whether a token can actually be sold before you buy it",
  primaryCategory: "finance",
  tags: Object.freeze(["dex", "swap", "base", "defi", "trading"]),
  heroImageUrl: D + "/og.png",
  tagline: TAGLINE,
  ogTitle: "Zaexa",
  ogDescription: "Check if you can sell before you buy. Best price swaps on Base and Robinhood Chain.",
  ogImageUrl: D + "/og.png",
  canonicalDomain: "zaexa.com",
});

/* association: شیء {header,payload,signature} یا null. پیش‌فرض همان ثابتِ بالا. */
export function fcManifest({ association = FC_ACCOUNT_ASSOCIATION } = {}) {
  const miniapp = { ...FC_MINIAPP, tags: [...FC_MINIAPP.tags] };
  const out = {};
  if (association) out.accountAssociation = association;
  out.miniapp = miniapp;
  return out;
}

const TEXT_OK = /^[A-Za-z0-9 .,']*$/;                 // subtitle/description/tagline/ogTitle/ogDescription: بدونِ emoji و نویسه‌ی ویژه
const HTTPS_ZAEXA = /^https:\/\/zaexa\.com\/[A-Za-z0-9._\/-]*$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/* فهرستِ مشکلات؛ خالی یعنی سالم. حدها از مستندِ رسمی (دسامبر ۲۰۲۶). */
export function validateFcManifest(m) {
  const bad = [];
  const mini = m && m.miniapp;
  if (!mini || typeof mini !== "object") return ["miniapp missing"];
  const str = (k, max, text) => {
    const v = mini[k];
    if (typeof v !== "string" || !v) return bad.push(k + " missing");
    if (v.length > max) bad.push(k + " longer than " + max);
    if (text && !TEXT_OK.test(v)) bad.push(k + " has characters outside [A-Za-z0-9 .,']");
  };
  if (mini.version !== "1") bad.push("version must be \"1\"");
  str("name", 32, false);
  str("subtitle", 30, true);
  str("description", 170, true);
  str("tagline", 30, true);
  str("ogTitle", 30, true);
  str("ogDescription", 100, true);
  for (const k of ["homeUrl", "iconUrl", "splashImageUrl", "heroImageUrl", "ogImageUrl"]) {
    if (typeof mini[k] !== "string" || !HTTPS_ZAEXA.test(mini[k])) bad.push(k + " must be https://zaexa.com/…");
  }
  if (typeof mini.splashBackgroundColor !== "string" || !HEX.test(mini.splashBackgroundColor)) bad.push("splashBackgroundColor must be #rrggbb");
  if (typeof mini.primaryCategory !== "string" || !mini.primaryCategory) bad.push("primaryCategory missing");
  const t = mini.tags;
  if (!Array.isArray(t) || t.length > 5) bad.push("tags must be an array of at most 5");
  else for (const x of t) if (typeof x !== "string" || x.length > 20 || x !== x.toLowerCase() || /\s/.test(x) || !x) bad.push("tag invalid: " + x);
  if (typeof mini.canonicalDomain !== "string" || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(mini.canonicalDomain)) bad.push("canonicalDomain must be a bare domain");
  const aa = m.accountAssociation;
  if (aa !== undefined && !(aa && typeof aa.header === "string" && typeof aa.payload === "string" && typeof aa.signature === "string")) bad.push("accountAssociation malformed");
  return bad;
}

export function fcManifestRoute(request, opts) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const body = JSON.stringify(fcManifest(opts));
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300",
      "access-control-allow-origin": "*",
    },
  });
}

/* Worker برای /t/*، /exit* و پاسخِ ۴۰۴ همان فایلِ /app را از ASSETS می‌خواند، و _headers برای آن
   درخواستِ داخلی هم قاعده‌ی /app (فریمِ مجازِ Farcaster) را اعمال می‌کند. آن مسیرها نباید قاب شوند:
   اینجا frame-ancestors دوباره 'none' می‌شود. اگر CSP نباشد یا از قبل 'none' باشد، پاسخ دست‌نخورده برمی‌گردد. */
export function denyFraming(res) {
  const csp = res.headers.get("content-security-policy");
  if (!csp || !/frame-ancestors/i.test(csp) || /frame-ancestors\s+'none'\s*(;|$)/i.test(csp)) return res;
  const h = new Headers(res.headers);
  h.set("content-security-policy", csp.replace(/frame-ancestors[^;]*/i, "frame-ancestors 'none'"));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
