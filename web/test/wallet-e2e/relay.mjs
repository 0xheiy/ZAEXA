/* رله‌ی کوچکِ محلی + یک کیفِ گوشیِ آزمایشی، هر دو با کتابخانه‌ی واقعیِ WalletConnect. هیچ درخواستی بیرون نمی‌رود.
   run.py آن را بالا می‌آورد و با HTTPِ ساده فرمان می‌دهد: چه شبکه‌هایی بلد باشد، چه جوابی بدهد، کِی نشست را ببندد.
   پورت‌ها را سیستم می‌دهد و خطِ اولِ خروجی {ws,ctl} است. */
import { createRequire } from "node:module";
import http from "node:http";
import { WebSocketServer } from "ws";
const { SignClient } = createRequire(import.meta.url)("@walletconnect/sign-client");

const ACC = "0x2271aabbccddeeff00112233445566778899c2cb";
let seq = 0;
const nid = () => Date.now() * 1000 + (seq++ % 1000);

// ---------- رله
const subs = new Map(), box = new Map();
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const push = (ws, id, m) => send(ws, { id: nid(), jsonrpc: "2.0", method: "irn_subscription", params: { id, data: m } });
function deliver(topic, message, tag, from) {
  const m = { topic, message, publishedAt: Date.now(), tag };
  let sent = false;
  for (const s of subs.get(topic) || []) if (s.ws !== from && s.ws.readyState === 1) { push(s.ws, s.id, m); sent = true; }
  if (!sent) { if (!box.has(topic)) box.set(topic, []); box.get(topic).push({ m, from }); }   // صندوقِ پستی: گیرنده هنوز نیامده
}
function sub(ws, topic) {
  const id = "s" + nid();
  if (!subs.has(topic)) subs.set(topic, new Set());
  subs.get(topic).add({ ws, id });
  setTimeout(() => {
    const q = box.get(topic) || [];
    box.set(topic, q.filter((x) => x.from === ws));
    for (const x of q) if (x.from !== ws) push(ws, id, x.m);
  }, 20);
  return id;
}
const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
await new Promise((r) => wss.on("listening", r));
wss.on("connection", (ws) => ws.on("message", (d) => {
  let r;
  try { r = JSON.parse(String(d)); } catch { return; }
  if (!r.method) return;
  const p = r.params || {};
  let out = true;
  if (r.method === "irn_publish") deliver(p.topic, p.message, p.tag, ws);
  else if (r.method === "irn_batchPublish") for (const m of p.messages) deliver(m.topic, m.message, m.tag, ws);
  else if (r.method === "irn_subscribe") out = sub(ws, p.topic);
  else if (r.method === "irn_batchSubscribe") out = p.topics.map((t) => sub(ws, t));
  else if (r.method === "irn_batchFetchMessages") out = { messages: [], hasMore: false };
  else if (r.method === "wc_proposeSession") { sub(ws, p.pairingTopic); deliver(p.pairingTopic, p.sessionProposal, 1100, ws); }
  else if (r.method === "wc_approveSession") {
    sub(ws, p.sessionTopic);
    deliver(p.pairingTopic, p.sessionProposalResponse, 1101, ws);
    deliver(p.sessionTopic, p.sessionSettlementRequest, 1102, ws);
  }
  send(ws, { id: r.id, jsonrpc: "2.0", result: out });
}));

// ---------- کیف
const wallet = await SignClient.init({
  projectId: "c1fcdd7d857fb7f0c54788295dfd09fc", relayUrl: "ws://127.0.0.1:" + wss.address().port,
  metadata: { name: "Test wallet", description: "t", url: "https://wallet.test", icons: [] },
  storageOptions: { database: ":memory:" }, logger: "silent",
});
let know = [], emitOnApprove = [], addUpdates = false, asked = [], log = [], answer = {};
const last = () => wallet.session.getAll().at(-1);
const eip = (chains, o) => ({ eip155: { chains, accounts: chains.map((c) => c + ":" + ACC), methods: o.methods, events: o.events } });
const emit = (topic, chains, id) => wallet.emit({
  topic, event: { name: "chainChanged", data: Number(id) }, chainId: chains.includes("eip155:" + id) ? "eip155:" + id : chains[0],
}).catch((e) => log.push(["emit-fail", String(e.message).slice(0, 160)]));
wallet.on("session_proposal", async ({ id, params }) => {
  const o = params.optionalNamespaces.eip155 || params.requiredNamespaces.eip155;
  asked.push(o.chains.map((c) => c.split(":")[1]));
  const chains = o.chains.filter((c) => know.includes(c.split(":")[1]));
  const { acknowledged, topic } = await wallet.approve({ id, namespaces: eip(chains, o) });
  for (const c of emitOnApprove) emit(topic, chains, c);   // متامسک: شبکه‌ی خودش را همان لحظه خبر می‌دهد
  acknowledged().catch(() => {});
});
wallet.on("session_request", async ({ id, topic, params: { request: q, chainId } }) => {
  log.push([q.method, chainId, JSON.stringify(q.params).slice(0, 200)]);
  if (q.method === "wallet_addEthereumChain" && addUpdates) {   // کیفی که شبکه‌ی تازه را به همان نشست اضافه می‌کند
    const S = last(), c = "eip155:" + Number(q.params[0].chainId);
    const chains = [...new Set([...S.namespaces.eip155.chains, c])];
    const u = await wallet.update({ topic, namespaces: eip(chains, S.namespaces.eip155) });
    await u.acknowledged().catch(() => {});
    emit(topic, chains, c.split(":")[1]);
  }
  const a = answer[q.method];
  await wallet.respond({ topic, response: { id, jsonrpc: "2.0", ...(a && a.error ? { error: a.error } : { result: a === undefined ? null : a }) } }).catch(() => {});
});
process.on("unhandledRejection", (e) => log.push(["wallet-unhandled", String((e && e.message) || e).slice(0, 200)]));

const ctl = http.createServer(async (q, s) => {
  const u = new URL(q.url, "http://x"), g = (k) => u.searchParams.get(k), list = (k) => (g(k) ? g(k).split(",") : []);
  let out = {};
  try {
    if (u.pathname === "/pair") { know = list("know"); emitOnApprove = list("emit"); addUpdates = g("add") === "1"; await wallet.pair({ uri: g("uri") }); }
    else if (u.pathname === "/emit") await emit(last().topic, last().namespaces.eip155.chains, g("chain"));
    else if (u.pathname === "/kill") await wallet.disconnect({ topic: last().topic, reason: { code: 6000, message: "User disconnected." } });
    else if (u.pathname === "/answer") answer[g("method")] = JSON.parse(g("json"));
    else if (u.pathname === "/state") out = { log, asked, sessions: wallet.session.getAll().map((x) => x.namespaces.eip155.chains) };
    else if (u.pathname === "/reset") {
      for (const x of wallet.session.getAll()) await wallet.disconnect({ topic: x.topic, reason: { code: 6000, message: "bye" } }).catch(() => {});
      log = []; asked = []; answer = {};
    }
    s.end(JSON.stringify({ ok: true, ...out }));
  } catch (e) { s.statusCode = 500; s.end(JSON.stringify({ ok: false, error: String((e && e.message) || e).slice(0, 300) })); }
});
ctl.listen(0, "127.0.0.1", () => console.log(JSON.stringify({ ws: wss.address().port, ctl: ctl.address().port })));
