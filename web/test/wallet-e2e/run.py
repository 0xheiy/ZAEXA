#!/usr/bin/env python3
"""کیفِ گوشی از اول تا آخر، با کتابخانه‌ی واقعیِ WalletConnect (همان بسته‌ی سایت)، رله‌ی محلی و یک کیفِ آزمایشی.
سوییتِ اصلی (web/test/run.py) کتابخانه را بدل می‌زند؛ این یکی همان چیزی را می‌سنجد که فیلمِ ۲۸ دسامبر نشان داد:
آدرس در هر صفحه از لحظه‌ی اول، یک تأیید برای هر دو شبکه، و خبرِ شبکه‌ی خودِ کیف که اتصال را به هم می‌ریخت.

  cd web/test/wallet-e2e && npm install && python3 run.py [--site <_site>]

به کیفِ واقعی و به رله‌ی واقعیِ WalletConnect دست نمی‌زند: نتیجه‌اش «کدِ ما با کتابخانه درست کار می‌کند» است، نه «با هر کیفی»."""
import asyncio, http.server, json, os, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SHORT, FULL = "0x2271…c2Cb", "0x2271aabBCcDDeeFf00112233445566778899c2Cb"
TOKEN = "0x532f27101965dd16442E59d40670FaF5eBB142E4"

def site():
    if "--site" in sys.argv:
        return os.path.abspath(sys.argv[sys.argv.index("--site") + 1])
    subprocess.run(["node", "scripts/build_site.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    return os.path.join(ROOT, "_site")

def report_html():
    js = ('import { renderReportPage } from "./report_page.js";'
          'process.stdout.write(renderReportPage({ date: "2026-12-27", rows: [], generatedAt: "2026-12-27T23:00:00Z", dates: ["2026-12-27"] }));')
    r = subprocess.run(["node", "--input-type=module", "-e", js], cwd=os.path.join(ROOT, "worker"), capture_output=True, text=True)
    assert r.returncode == 0, "report page did not render: " + r.stderr[:400]
    return r.stdout.encode()

def serve(root, report):
    pages = {"/app": "/app.html", "/pairs": "/pairs.html", "/exit": "/app.html"}
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory=root, **k)
        def log_message(s, *a): pass
        def do_GET(s):
            p = s.path.split("?")[0]
            if p == "/report":
                s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.send_header("Content-Length", str(len(report))); s.end_headers(); s.wfile.write(report); return
            if p.startswith(("/gt/", "/cg/", "/cmc/", "/vd", "/sol/", "/base/", "/badges", "/ev", "/pairs.json", "/report/", "/orbs")):
                s.send_response(429); s.send_header("Content-Length", "0"); s.end_headers(); return
            s.path = "/app.html" if p.startswith("/t/") else pages.get(p, s.path)
            super().do_GET()
        def do_POST(s): s.send_response(204); s.end_headers()
    sv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=sv.serve_forever, daemon=True).start()
    return "http://127.0.0.1:%d" % sv.server_port

class Relay:
    def __init__(s):
        s.p = subprocess.Popen(["node", "relay.mjs"], cwd=HERE, stdout=subprocess.PIPE, text=True)
        s.port = json.loads(s.p.stdout.readline())
    def __call__(s, path, **q):
        u = "http://127.0.0.1:%d%s?%s" % (s.port["ctl"], path, urllib.parse.urlencode(q))
        try: r = json.loads(urllib.request.urlopen(u, timeout=30).read())
        except urllib.error.HTTPError as e: r = json.loads(e.read())
        assert r["ok"], "wallet command %s failed: %s" % (path, r)
        return r

INIT = """(()=>{const W=window.WebSocket;window.WebSocket=class extends W{constructor(u,p){u=String(u);if(/walletconnect|reown/.test(u))u='ws://127.0.0.1:%d/';super(u,p)}};
 try{localStorage.setItem('zaexa.tour.v1','done')}catch(e){}
 // متنِ دکمه‌ی کیف در هر فریمی که رنگ می‌شود (نه وسطِ خواندنِ HTML، که کسی نمی‌بیند)
 window.__chip=[];(function raf(){const b=document.getElementById('connectBtn');if(b){const t=b.textContent.trim(),z=window.__chip.at(-1);if(!z||z[1]!==t)window.__chip.push([Math.round(performance.now()),t])}requestAnimationFrame(raf)})();
 let V;const patch=v=>{const P=v&&v.EthereumProvider;if(!P||P.__h)return;const i=P.init.bind(P);P.init=async o=>{const p=await i(o);p.on('display_uri',u=>{(window.__uris=window.__uris||[]).push(u)});return p};P.__h=1};
 Object.defineProperty(window,'WCProvider',{configurable:true,get(){return V},set(v){V=v;patch(v)}});
})()"""

async def main():
    root, report = site(), report_html()
    O, relay = serve(root, report), Relay()
    try: ok = await scenarios(O, relay)
    finally: relay.p.kill()
    print("%d of %d passed" % (sum(ok), len(ok))); sys.exit(0 if all(ok) else 1)

async def scenarios(O, relay):
    ok = []
    def check(name, cond, detail=""):
        print("%s %s%s" % ("PASS" if cond else "FAIL", name, "" if cond else "  →  %s" % (detail,)), flush=True); ok.append(bool(cond))
    async with async_playwright() as p:
        b = await p.chromium.launch()
        async def ctx():
            relay("/reset")
            c = await b.new_context(viewport={"width": 393, "height": 830}, is_mobile=True, has_touch=True)
            await c.add_init_script(INIT % relay.port["ws"])
            await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith((O, "data:", "blob:")) else r.abort())
            return c
        chips = lambda pg: pg.evaluate("()=>window.__chip.map(x=>x[1])")
        banner = lambda pg: pg.evaluate("()=>{const e=document.getElementById('errBanner');return e?!e.hidden:false}")
        async def open_(c, path):
            pg = await c.new_page(); await pg.goto(O + path); return pg
        async def pair(pg, **k):
            n = await pg.evaluate("()=>(window.__uris||[]).length")
            await pg.click("#connectBtn"); await pg.click("#walList .walRow:has-text('WalletConnect')")
            await pg.wait_for_function("n=>(window.__uris||[]).length>n", arg=n, timeout=30000)
            relay("/pair", uri=await pg.evaluate("()=>window.__uris.at(-1)"), **k)
        # بزرگی و کوچکیِ حروف مهم نیست: /pairs و /report تابعِ checksum ندارند و آدرس را همان‌طور که کیف داده نشان می‌دهند
        async def settled(pg, text=SHORT, t=15000):
            try: await pg.wait_for_function("t=>{const b=document.getElementById('connectBtn');return b.textContent.trim().toLowerCase()===t&&!b.hasAttribute('aria-busy')}", arg=text.lower(), timeout=t); return True
            except Exception: return False
        async def walk(c, name, path, text=SHORT):
            """یک صفحه‌ی تازه در همان مرورگر: از اولین لحظه آدرس، هیچ‌وقت «Connect wallet»، و آخرش وصلِ واقعی"""
            pg = await open_(c, path); good = await settled(pg, text); s = await chips(pg)
            check("%s: the address from the first frame to the last, never 'Connect wallet'" % name, good and {x.lower() for x in s} == {text.lower()}, s)
            check("%s: no error banner" % name, not await banner(pg)); await pg.close()

        async def asks(pg, name, chain):
            """تراکنش و امضا از همان راهِ اپ: باید با شبکه‌ی همین صفحه به کیف برسد، هرچند کیف گفته روی اتریوم است"""
            relay("/answer", method="eth_sendTransaction", json=json.dumps("0x" + "ab" * 32)); relay("/answer", method="eth_signTypedData_v4", json=json.dumps("0x" + "cd" * 65))
            n = len(relay("/state")["log"])
            got = await pg.evaluate("""async()=>{try{return [await walletProvider.send('eth_sendTransaction',[{from:account,to:CHAIN.executor,value:'0x0',data:'0x'}]),
                await signer.signTypedData({name:'t',chainId:CHAIN.id},{M:[{name:'a',type:'uint256'}]},{a:1})]}catch(e){return String(e&&e.message||e).slice(0,200)}}""")
            sent = [x[:2] for x in relay("/state")["log"][n:]]
            check("%s: a transaction and a signature reach the wallet on this network" % name, got == ["0x" + "ab" * 32, "0x" + "cd" * 65] and sent == [["eth_sendTransaction", "eip155:%d" % chain], ["eth_signTypedData_v4", "eip155:%d" % chain]], [got, sent])

        # ۱) کیفی که هر دو شبکه را می‌شناسد و شبکه‌ی خودش (اتریوم) را همان لحظه‌ی تأیید خبر می‌دهد
        c = await ctx(); pg = await open_(c, "/app#swap"); await pair(pg, know="1,8453,4663", emit="1")
        check("connect: the short address shows", await settled(pg), await chips(pg)); await pg.wait_for_timeout(1500)
        st = relay("/state")
        check("connect: one approval asks for Base and Robinhood", st["asked"] == [["8453", "4663"]], st["asked"])
        check("connect: right network, no error banner, no notice", [await pg.evaluate("()=>[account,walletChainId,$('notices').textContent.trim()]"), await banner(pg)] == [[FULL, 8453, ""], False],
              [await pg.evaluate("()=>[account,walletChainId,$('notices').textContent]"), await banner(pg), await pg.evaluate("()=>window.__zxErrLast")])
        await asks(pg, "Base", 8453); await pg.close()
        for name, path in (("swap", "/app#swap"), ("markets", "/app#flow"), ("stocks", "/app#stocks"), ("token page", "/t/" + TOKEN), ("New pairs", "/pairs"), ("Exit Report", "/report"), ("exit value", "/exit"), ("Robinhood swap", "/app#swap?chain=robinhood"), ("Robinhood token page", "/t/%s?chain=robinhood" % TOKEN)):
            await walk(c, name, path)
        pg = await open_(c, "/app#swap?chain=robinhood"); await settled(pg)
        check("Robinhood: connected on Robinhood without a second approval", await pg.evaluate("()=>[CHAIN.id,walletChainId,account]") == [4663, 4663, FULL] and len(relay("/state")["asked"]) == 1, await pg.evaluate("()=>[CHAIN.id,walletChainId]"))
        await asks(pg, "Robinhood", 4663); relay("/emit", chain="1"); await pg.wait_for_timeout(1200); await asks(pg, "Robinhood, after the wallet moves to Ethereum", 4663)
        log = relay("/state")["log"]; check("no switch request ever reached the phone", all(x[0] in ("eth_sendTransaction", "eth_signTypedData_v4") for x in log), log)
        # ۲) کیف نشست را وقتی می‌بندد که صفحه باز است
        relay("/kill"); check("ended on the phone while the page is open: back to 'Connect wallet'", await settled(pg, "Connect wallet"), await chips(pg))
        check("ended on the phone: the record is gone", await pg.evaluate("()=>localStorage.getItem('zaexa.wc.v1')") is None); await pg.close(); await c.close()

        # ۳) کیف نشست را وقتی می‌بندد که هیچ صفحه‌ای باز نیست
        c = await ctx(); pg = await open_(c, "/app#swap"); await pair(pg, know="8453"); await settled(pg); await pg.close()
        await asyncio.sleep(1); relay("/kill"); pg = await open_(c, "/app#swap"); done = await settled(pg, "Connect wallet", 25000)
        check("ended while no page was open: ends at 'Connect wallet', nothing pretends to be connected", done and await pg.evaluate("()=>[account,localStorage.getItem('zaexa.wc.v1')]") == [None, None], await chips(pg)); await pg.close(); await c.close()

        # ۴) کیفی که Robinhood را بلد نیست: اول «Switch to»، با پذیرفتن در کیف وصل می‌شود
        c = await ctx(); pg = await open_(c, "/app#swap"); await pair(pg, know="8453", add="1"); await settled(pg)
        await pg.goto("about:blank"); await pg.goto(O + "/app#swap?chain=robinhood")
        check("wallet without Robinhood: says 'Switch to Robinhood Chain'", await settled(pg, "Switch to Robinhood Chain"), await chips(pg))
        relay("/answer", method="wallet_switchEthereumChain", json=json.dumps({"error": {"code": 4902, "message": "Unrecognized chain ID"}}))
        await pg.click("#connectBtn"); await pg.wait_for_timeout(1500)
        check("accepting it in the wallet connects without a new pairing", await settled(pg) and await pg.evaluate("()=>[walletChainId,CHAIN.id]") == [4663, 4663] and len(relay("/state")["asked"]) == 1, [await chips(pg), relay("/state")]); await pg.close(); await c.close()

        # ۵) کیفی که «باشه» می‌گوید ولی شبکه را به نشست اضافه نمی‌کند: حلقه نمی‌شود، اتصالِ تازه باز می‌شود
        c = await ctx(); pg = await open_(c, "/app#swap"); await pair(pg, know="8453"); await settled(pg)
        await pg.goto("about:blank"); await pg.goto(O + "/app#swap?chain=robinhood"); await settled(pg, "Switch to Robinhood Chain")
        await pg.click("#connectBtn")
        try: await pg.wait_for_function("()=>(window.__uris||[]).length>0", timeout=25000); again = True
        except Exception: again = False
        check("a wallet that says yes but adds nothing gets a new pairing, not an endless button", again, [await chips(pg), await pg.evaluate("()=>$('notices').textContent")])
        if again:
            relay("/pair", uri=await pg.evaluate("()=>window.__uris.at(-1)"), know="8453,4663")
            check("the new pairing works on Robinhood", await settled(pg) and await pg.evaluate("()=>walletChainId") == 4663, await chips(pg))
        # ۶) قطع از منو، بعد اتصالِ دوباره: صفحه‌ی بعد باز هم برمی‌گردد
        await pg.click("#connectBtn"); await pg.click("#disconnectBtn"); await settled(pg, "Connect wallet")
        check("disconnect forgets the phone wallet", await pg.evaluate("()=>[localStorage.getItem('zaexa.wc.v1'),localStorage.getItem('zaexa.disconnected')]") == [None, "1"])
        await pg.reload(); await pg.wait_for_timeout(2500)
        check("after disconnect nothing reconnects by itself", await chips(pg) == ["Connect wallet"], await chips(pg))
        await pair(pg, know="8453,4663"); await settled(pg); await pg.close(); await walk(c, "connected again after a disconnect", "/app#swap"); await c.close()

        # ۷) همان‌ها از /pairs و /report شروع می‌شود
        for name, path in (("New pairs", "/pairs"), ("Exit Report", "/report")):
            c = await ctx(); pg = await open_(c, path); await pair(pg, know="1,4663,8453", emit="1"); check("%s: connecting there works" % name, await settled(pg), await chips(pg)); await pg.close()
            await walk(c, "app after connecting on " + name, "/app#swap"); await c.close()
        await b.close()
    return ok

asyncio.run(main())
