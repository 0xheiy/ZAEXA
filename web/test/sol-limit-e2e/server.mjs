/* صفحه‌ی واقعی + تونلِ واقعیِ ورکر (/sol/rpc) روی نودِ محلیِ سولانا + دفترِ سفارشِ ساختگیِ CoW که وضعیت را از خودِ زنجیره می‌خواند.
   node server.mjs <port> <rpc> */
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extname } from "node:path";
import worker from "../../../worker/index.js";
const [port, RPC] = [Number(process.argv[2]), process.argv[3]], web = fileURLToPath(new URL("../../", import.meta.url));
const TYPE = { ".js": "text/javascript", ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", PROGRAM = "Moook87DzJ25dELx3LXJ3dnu5a4ERVFwKo1PWWF4p7Y";
const b58 = (b) => { let n = BigInt("0x" + (Buffer.from(b).toString("hex") || "0")), o = ""; while (n) { o = A[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = "1" + o; } return o; };
const rpc = async (method, params) => (await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const seen = new Map(), docs = new Map(), log = []; let down = false, lag = 0;
/* سفارش‌ها از روی حساب‌های برنامه: چیدمانِ ۵۱ بایت سر + ۲۱۳ بایت سفارش (settlement/interface در مخزنِ CoW) */
async function orders(owner) {
  const rows = await rpc("getProgramAccounts", [PROGRAM, { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: 264 }] }]);
  const live = new Set();
  for (const { pubkey, account } of rows) {
    const d = Buffer.from(account.data[0], "base64"), i = d.subarray(51), k = (n) => b58(i.subarray(n * 32, n * 32 + 32));
    const uid = "0x" + Buffer.from(await crypto.subtle.digest("SHA-256", i)).toString("hex"), appData = "0x" + i.subarray(181).toString("hex");
    live.add(uid);
    seen.set(uid, { uid, owner: k(0), receiver: null, sellTokenAccount: k(1), sellToken: k(2), buyTokenAccount: k(3), buyToken: k(4), sellAmount: String(i.readBigUInt64LE(160)), buyAmount: String(i.readBigUInt64LE(168)), validTo: i.readUInt32LE(176), kind: "sell", partiallyFillable: !!(i[180] & 4),
      appData, fullAppData: docs.get(appData) || null, orderPda: pubkey, executedSellAmount: "0", executedBuyAmount: "0", status: d[2] ? "cancelled" : "open", at: seen.get(uid)?.at || Date.now() });
  }
  for (const [uid, o] of seen) if (!live.has(uid) && o.status === "open") o.status = "cancelled";
  return [...seen.values()].filter((o) => o.owner === owner && o.fullAppData && Date.now() - o.at >= lag).reverse(); // سندِ ثبت‌نشده = سفارشی که CoW نمی‌پذیرد
}
http.createServer(async (q, s) => {
  const u = new URL(q.url, "http://x"), chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks).toString();
  const send = (st, b, type = "application/json") => { s.writeHead(st, { "content-type": type, "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }); s.end(b); };
  try {
    if (q.method === "OPTIONS") return send(204, "");
    if (u.pathname === "/__ctl") { const j = JSON.parse(body || "{}"); if ("down" in j) down = j.down; if ("lag" in j) lag = j.lag; return send(200, JSON.stringify(log.splice(0))); }
    if (u.pathname === "/sol/rpc") {
      const m = JSON.parse(body); log.push(m.method); // آزمون در دو دقیقه کارِ یک ساعتِ کاربر را می‌کند؛ آی‌پی می‌چرخد تا سقفِ ۱۲۰ در دقیقه جلویش را نگیرد
      const r = await worker.fetch(new Request("https://zaexa.com/sol/rpc", { method: "POST", headers: { "content-type": "application/json", origin: "https://zaexa.com", "cf-connecting-ip": "10.0.0." + (log.length % 9) }, body }), { SOL_RPC: RPC }, { waitUntil() {} });
      return send(r.status, await r.text());
    }
    if (u.pathname.startsWith("/cow/")) {
      if (down) return send(503, "{}");
      const p = u.pathname.slice(5); let m;
      if ((m = /^app_data\/(0x[0-9a-f]{64})$/.exec(p)) && q.method === "PUT") { log.push("doc"); docs.set(m[1], JSON.parse(body).fullAppData); return send(200, "{}"); }
      if ((m = /^account\/([^/]+)\/orders$/.exec(p))) return send(200, JSON.stringify(await orders(m[1])));
      return send(404, "{}");
    }
    let f = u.pathname === "/app" || u.pathname === "/" ? "index.html" : u.pathname.slice(1);
    if (!existsSync(web + f)) return send(404, "{}");
    return send(200, readFileSync(web + f), TYPE[extname(f)] || "application/octet-stream");
  } catch (e) { send(500, JSON.stringify({ error: String(e) })); }
}).listen(port, "127.0.0.1", () => console.log("ready"));
