# -*- coding: utf-8 -*-
"""سفارشِ لیمیتِ سولانا، سرتاسر: صفحه‌ی واقعی، تونلِ واقعیِ ورکر، و خودِ برنامه‌ی تسویه‌ی CoW روی یک نودِ محلی.

چه چیزی واقعی است: web/index.html با ethersِ خودش، web/sol-limit.<hash>.js، worker/index.js (‎/sol/rpc با همه‌ی قفل‌هایش)،
برنامه‌ی SPL Token و Token-2022، و فایلِ باینریِ برنامه‌ی CoW (settlement/interface/program-binary/cow_settlement-prod.so در
github.com/cowprotocol/solana-programs، برچسبِ v0.5.4). چه چیزی ساختگی است: قیمت، کیف (کلیدِ آزمایشی)، و دفترِ سفارشِ CoW که وضعیت را از
خودِ زنجیره می‌خواند (server.mjs). پر شدنِ سفارش این‌جا آزموده نمی‌شود.

اجرا (جزوِ سوییتِ همیشگی نیست):
  1. solana-test-validator از github.com/anza-xyz/agave/releases ، و مخزنِ solana-programsِ CoW
  2. AGAVE=<پوشه‌ی bin> COW_SO=<cow_settlement-prod.so> python3 run.py
"""
import asyncio, base64, glob, hashlib, json, os, shutil, struct, subprocess, sys, tempfile, time, urllib.request
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
RPC, PORT = "http://127.0.0.1:8899", 8787
PROGRAM, STATE = "Moook87DzJ25dELx3LXJ3dnu5a4ERVFwKo1PWWF4p7Y", "943UYo6pSao4ogyeWtj8evhPUu1skvDP3ukp5iS5L4Yo"
TOKEN, TOKEN22, ATAP = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
SOL, USDC, SYSTEM = "So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "1" * 32
XT = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"      # Token-2022 با قلابِ انتقالِ خالی، مثلِ سهام‌های xStocks
FEE = "2" + "b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXp"   # Token-2022 با کارمزدِ انتقال
A58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
PRICE = {SOL: (150.0, 9), USDC: (1.0, 6), XT: (20.0, 8), FEE: (2.0, 6)}


def b58(b):
    n, o = int.from_bytes(b, "big"), ""
    while n:
        n, r = divmod(n, 58); o = A58[r] + o
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + o


def un58(s):
    n = 0
    for c in s:
        n = n * 58 + A58.index(c)
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return b"\0" * (len(s) - len(s.lstrip("1"))) + b


def rpc(method, params=()):
    r = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": list(params)}).encode(), {"content-type": "application/json"})
    j = json.load(urllib.request.urlopen(r, timeout=20))
    if "error" in j:
        raise RuntimeError(json.dumps(j["error"])[:600])
    return j["result"]


KEY = Ed25519PrivateKey.from_private_bytes(bytes((i * 7 + 1) & 255 for i in range(32)))
PUB = KEY.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
ME = b58(PUB)
P = 2**255 - 19
D = -121665 * pow(121666, P - 2, P) % P


def on_curve(b):
    y = int.from_bytes(b, "little") & (2**255 - 1); w = (y * y - 1) * (D * y * y + 1) % P
    return w == 0 or pow(w, (P - 1) // 2, P) == 1


def pda(seeds, program):
    for bump in range(255, -1, -1):
        h = hashlib.sha256(b"".join(seeds) + bytes([bump]) + un58(program) + b"ProgramDerivedAddress").digest()
        if not on_curve(h):
            return b58(h)


ata = lambda mint, prog=TOKEN, owner=ME: pda([un58(owner), un58(prog), un58(mint)], ATAP)


def acct(a):
    v = rpc("getAccountInfo", [a, {"encoding": "base64", "commitment": "confirmed"}])["value"]
    return None if v is None else {"lamports": v["lamports"], "owner": v["owner"], "data": base64.b64decode(v["data"][0])}


def tok(a):
    v = acct(a)
    if not v:
        return None
    d = v["data"]; has = struct.unpack_from("<I", d, 72)[0]
    return {"amount": struct.unpack_from("<Q", d, 64)[0], "delegate": b58(d[76:108]) if has else None, "allow": struct.unpack_from("<Q", d, 121)[0]}


def orders():
    out = []
    for r in rpc("getProgramAccounts", [PROGRAM, {"encoding": "base64", "commitment": "confirmed", "filters": [{"dataSize": 264}]}]):
        d = base64.b64decode(r["account"]["data"][0]); i = d[51:]
        out.append({"pda": r["pubkey"], "cancelled": d[2], "by": b58(d[19:51]), "owner": b58(i[:32]), "sellAcc": b58(i[32:64]), "sell": b58(i[64:96]), "buyAcc": b58(i[96:128]), "buy": b58(i[128:160]),
                    "sellAmt": struct.unpack_from("<Q", i, 160)[0], "buyAmt": struct.unpack_from("<Q", i, 168)[0], "validTo": struct.unpack_from("<I", i, 176)[0], "flags": i[180], "app": i[181:].hex(), "uid": "0x" + hashlib.sha256(i).hexdigest()})
    return out


def lam():
    return (acct(ME) or {"lamports": 0})["lamports"]


# ---- پیامِ ساده‌ی قدیمی برای کارهای خودِ آزمون (بستنِ wSOL مثلِ ژوپیتر، اجازه‌ی یک برنامه‌ی دیگر)
def send_raw(ixs):
    keys = {ME: [True, True]}
    for prog, metas, _ in ixs:
        for k, s, w in metas:
            x = keys.setdefault(k, [False, False]); x[0] |= s; x[1] |= w
        keys.setdefault(prog, [False, False])
    order = sorted(keys, key=lambda k: (not keys[k][0], not keys[k][1], list(keys).index(k)))
    ro = sum(1 for k in order if not keys[k][0] and not keys[k][1])
    bh = rpc("getLatestBlockhash", [{"commitment": "confirmed"}])["value"]["blockhash"]
    m = bytes([1, 0, ro, len(order)]) + b"".join(un58(k) for k in order) + un58(bh) + bytes([len(ixs)])
    for prog, metas, data in ixs:
        m += bytes([order.index(prog), len(metas)]) + bytes(order.index(k) for k, _, _ in metas) + bytes([len(data)]) + data
    s = rpc("sendTransaction", [base64.b64encode(bytes([1]) + KEY.sign(m) + m).decode(), {"encoding": "base64", "preflightCommitment": "confirmed"}])
    done(s)


def done(sig, t=30):
    end = time.time() + t
    while time.time() < end:
        x = rpc("getSignatureStatuses", [[sig]])["value"][0]
        if x and x.get("confirmationStatus") in ("confirmed", "finalized"):
            assert not x["err"], x
            return
        time.sleep(0.25)
    raise AssertionError("transaction not confirmed: " + sig)


WALLET = """(() => { const PK = new Uint8Array(__PK__), addr = '__ME__'; window.__asked = 0; window.__mode = window.__mode || 'send';
  const run = async (input) => { window.__asked++; if (window.__mode === 'reject') throw Object.assign(new Error('User rejected the request.'), {code: 4001});
    const r = await window.__sign(Array.from(input.transaction), window.__mode); return r; };
  const f = { 'standard:connect': { connect: async () => ({ accounts: [{ address: addr, publicKey: PK }] }) }, 'standard:disconnect': { disconnect: async () => {} }, 'standard:events': { on: () => () => {} } };
  if ('__KIND__' === 'send') f['solana:signAndSendTransaction'] = { signAndSendTransaction: async (i) => { const r = await run(i); return [{ signature: new Uint8Array(r.sig) }]; } };
  else f['solana:signTransaction'] = { signTransaction: async (i) => { const r = await run(i); return [{ signedTransaction: new Uint8Array(r.tx) }]; } };
  const w = { name: 'Fake Wallet', icon: '', chains: ['solana:mainnet'], features: f };
  addEventListener('wallet-standard:app-ready', (e) => { try { e.detail.register(w); } catch (_) {} });
  try { sessionStorage.setItem('zaexa.solsession.v1', JSON.stringify({ name: 'Fake Wallet', address: addr, t: Date.now() })); localStorage.setItem('zaexa.chain.v1', 'solana'); localStorage.setItem('zaexa.tour.v1', 'done'); } catch (_) {} })();"""


async def sign(tx, mode):
    tx = bytes(tx); assert tx[0] == 1 and tx[1:65] == bytes(64), "one empty signature"
    msg = tx[65:]
    if mode == "alter":
        return {"tx": list(bytes([1]) + KEY.sign(msg) + msg[:-3] + bytes([msg[-3] ^ 1]) + msg[-2:]), "sig": []}
    raw = bytes([1]) + KEY.sign(msg) + msg
    if mode != "sign":
        rpc("sendTransaction", [base64.b64encode(raw).decode(), {"encoding": "base64", "preflightCommitment": "confirmed"}])
    return {"tx": list(raw), "sig": list(raw[1:65])}


async def page(b, kind="send", errs=None):
    ctx = await b.new_context(viewport={"width": 1280, "height": 1000}); pg = await ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)) if errs is not None else None)
    await pg.expose_function("__sign", sign)
    await pg.add_init_script(WALLET.replace("__PK__", str(list(PUB))).replace("__ME__", ME).replace("__KIND__", kind))
    base = "http://127.0.0.1:%d" % PORT

    async def route(r):
        u = r.request.url
        if u.startswith("https://api.cow.fi/solana/api/v1/"):
            try:
                x = await r.fetch(url=base + "/cow/" + u.split("/api/v1/")[1]); return await r.fulfill(response=x)
            except Exception:
                return   # صفحه وسطِ یک خواندنِ پس‌زمینه بسته شد
        if not u.startswith(base):
            return await r.abort()
        p = u[len(base):]
        if p.startswith("/sol/quote"):
            q = {k: v for k, v in (x.split("=") for x in p.split("?")[1].split("&"))}; a, z = PRICE[q["inputMint"]], PRICE[q["outputMint"]]
            out = int(int(q["amount"]) / 10 ** a[1] * a[0] / z[0] * 10 ** z[1])
            return await r.fulfill(json={"inputMint": q["inputMint"], "outputMint": q["outputMint"], "inAmount": q["amount"], "outAmount": str(out), "otherAmountThreshold": str(out), "swapMode": "ExactIn", "priceImpactPct": "0", "routePlan": []})
        if p.startswith("/vd/"):
            return await r.fulfill(json={"v": "sell", "ms": 5})
        if p.startswith("/ev"):
            return await r.fulfill(status=204, body="")
        if p.startswith(("/gt/", "/pairs.json", "/cg/", "/cmc/")):
            return await r.fulfill(json={"data": []})
        await r.continue_()
    await pg.route("**/*", route)
    await pg.goto(base + "/app#swap?chain=solana")
    await pg.wait_for_function("() => typeof activeChain !== 'undefined' && activeChain === 'solana' && !!solAccount && solMintCur && solTokenDecimals != null", timeout=40000)
    return pg


BTN = "() => ({t: $('solSwapBtn').textContent, on: !$('solSwapBtn').disabled, n: $('solNotices').innerText.trim(), px: $('slmPx') && $('slmPx').value, out: $('solOutRead').value})"


async def until(pg, js, what, ms=30000):
    try:
        await pg.wait_for_function(js, timeout=ms)
    except Exception:
        raise AssertionError("%s — now %s" % (what, await pg.evaluate(BTN)))


async def limit(pg):
    await pg.click("#modeLimit"); await until(pg, "() => window.ZxSolLimit && ZxSolLimit.on()", "limit mode opens")


async def press(pg, want="Place limit order"):
    await until(pg, "() => $('solSwapBtn').textContent === %s && !$('solSwapBtn').disabled" % json.dumps(want), "the button must read " + want); await pg.click("#solSwapBtn")


ROWS = "() => [...document.querySelectorAll('#slmList .limRow')].map(r => ({t: r.querySelector('.limT') && r.querySelector('.limT').textContent, s: r.querySelector('.limS').textContent, st: r.querySelector('.limSt') && r.querySelector('.limSt').textContent, warn: r.querySelector('.limS.warn') ? r.querySelector('.limS.warn').textContent : '', btn: [...r.querySelectorAll('button')].map(b => b.textContent)}))"


async def main():
    agave, so = os.environ.get("AGAVE", ""), os.environ.get("COW_SO", "")
    val = None; tmp = tempfile.mkdtemp()
    if not os.environ.get("ZX_RUNNING"):
        assert os.path.exists(so), "COW_SO must name cow_settlement-prod.so"
        args = accounts(tmp)
        val = subprocess.Popen([os.path.join(agave, "solana-test-validator"), "--reset", "--quiet", "--ledger", os.path.join(tmp, "ledger"), "--rpc-port", "8899", "--faucet-port", "9977", "--bpf-program", PROGRAM, so] + args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    srv = subprocess.Popen(["node", os.path.join(HERE, "server.mjs"), str(PORT), RPC], stdout=subprocess.PIPE)
    try:
        for _ in range(120):
            try:
                if rpc("getHealth") == "ok" and rpc("getBlockHeight", [{"commitment": "confirmed"}]) > 2: break
            except Exception: pass
            time.sleep(0.5)
        srv.stdout.readline()
        async with async_playwright() as p:
            b = await p.chromium.launch()
            try:
                await flows(b)
            finally:
                await b.close()
    finally:
        srv.kill()
        if val: val.kill()
        shutil.rmtree(tmp, ignore_errors=True)


def accounts(tmp):
    """مینت‌ها و حساب‌های آماده در آدرسِ واقعی؛ مقدارها همان ساختارِ ۸۲ و ۱۶۵ بایتیِ SPL"""
    out = []
    def put(a, owner, data, lamports=10**9):
        f = os.path.join(tmp, a + ".json"); json.dump({"pubkey": a, "account": {"lamports": lamports, "data": [base64.b64encode(data).decode(), "base64"], "owner": owner, "executable": False, "rentEpoch": 0, "space": len(data)}}, open(f, "w")); out.extend(["--account", a, f])
    mint = lambda dec: struct.pack("<I32sQBBI32s", 1, PUB, 10**15, dec, 1, 0, bytes(32))
    hold = lambda m, n: un58(m) + PUB + struct.pack("<QI32sBIQQI32s", n, 0, bytes(32), 1, 0, 0, 0, 0, bytes(32))
    ext = lambda base, kind, tlv: base + bytes(165 - len(base)) + bytes([kind]) + b"".join(struct.pack("<HH", t, len(d)) + d for t, d in tlv)
    put(USDC, TOKEN, mint(6)); put(ata(USDC), TOKEN, hold(USDC, 2500 * 10**6))
    put(XT, TOKEN22, ext(mint(8), 1, [(14, bytes(64))])); put(ata(XT, TOKEN22), TOKEN22, ext(hold(XT, 50 * 10**8), 2, [(15, b"\0")]))
    put(FEE, TOKEN22, ext(mint(6), 1, [(1, bytes(32 + 32 + 8) + struct.pack("<QQH", 0, 10**9, 100) * 2)]))
    put(ME, SYSTEM, b"", 20 * 10**9)
    return out


async def flows(b):
    errs = []; F = 10000   # کارمزدِ شبکه: ۵۰۰۰ امضا + ۵۰۰۰ اولویت
    per = struct.unpack("<Qd", acct("SysvarRent111111111111111111111111111111111")["data"][:16]); per = int(per[0] * per[1]); dep = lambda n: (128 + n) * per
    pg = await page(b, errs=errs); w = ata(SOL)
    assert orders() == [] and tok(w) is None
    # ---------- پرداخت با SOL: یک تراکنش، همه‌چیز
    await limit(pg); await pg.fill("#solAmt", "0.5")
    await until(pg, "() => $('solSwapBtn').textContent === 'Place limit order'", "ready")
    g = await pg.evaluate(BTN); assert g["px"] == "150" and g["out"] == "75", g
    await pg.click('#slmChips [data-p="10"]'); g = await pg.evaluate(BTN); assert g["px"] == "165" and g["out"] == "82.5", g
    before = lam(); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "the SOL order lands", 60000)
    o, = orders(); t = tok(w)
    assert (o["owner"], o["by"], o["sellAcc"], o["sell"], o["buyAcc"], o["buy"], o["sellAmt"], o["buyAmt"], o["flags"], o["cancelled"]) == (ME, ME, w, SOL, ata(USDC), USDC, 5 * 10**8, 82500000, 0, 0), o
    assert o["app"] == "9efb237f6fa67a3f1738480a7f7ba2396f592e84c626d63f06ac75c74c9a3d82" and 6.9 * 86400 < o["validTo"] - time.time() < 7.1 * 86400, o
    assert t == {"amount": 5 * 10**8, "delegate": STATE, "allow": 5 * 10**8}, t
    assert before - lam() == 5 * 10**8 + dep(264) + dep(165) + F, "the wallet pays the amount, two deposits and the fee: %s" % (before - lam() - 5 * 10**8)
    assert await pg.evaluate("() => window.__asked") == 1, "one signature for everything"
    r = await pg.evaluate(ROWS); assert len(r) == 1 and r[0]["t"] == "Sell SOL at 165 USDC" and r[0]["st"] == "Open" and "0.5 SOL → at least 82.5 USDC" in r[0]["s"] and r[0]["btn"] == ["Cancel"] and not r[0]["warn"], r
    # ---------- سفارشِ دوم: فقط پولِ خودش، اجازه = جمعِ هر دو
    await pg.fill("#solAmt", "0.25"); before = lam(); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText) && document.querySelectorAll('#slmList .limRow').length === 2", "the second order lands", 60000)
    assert tok(w) == {"amount": 75 * 10**7, "delegate": STATE, "allow": 75 * 10**7} and len(orders()) == 2 and before - lam() == 25 * 10**7 + dep(264) + F, (tok(w), before - lam())
    # ---------- لغوِ یکی: سهمش همان‌جا SOL می‌شود، دیگری دست نمی‌خورد
    before = lam(); await pg.click("#slmList .limRow:last-child .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "cancel lands", 60000)
    left = orders(); assert len(left) == 1 and left[0]["sellAmt"] == 25 * 10**7 and tok(w) == {"amount": 25 * 10**7, "delegate": STATE, "allow": 25 * 10**7}, (left, tok(w))
    assert lam() - before == 5 * 10**8 + dep(264) - F, "its SOL and its deposit come back: %s" % (lam() - before)
    assert "Its SOL is back in your wallet." in (await pg.evaluate(BTN))["n"]
    # ---------- سواپِ SOL حسابِ wSOL را می‌بندد (کارِ ژوپیتر): صفحه می‌گوید و «Fund again» همه را برمی‌گرداند
    send_raw([(TOKEN, [(w, False, True), (ME, False, True), (ME, True, False)], bytes([9]))]); assert tok(w) is None
    await pg.evaluate("() => ZxSolLimit.test.poll()"); await until(pg, "() => /no longer set aside/.test($('slmCard') ? $('slmCard').innerText : document.querySelector('#slmList').innerText)", "the row says its SOL is gone")
    r = await pg.evaluate(ROWS); assert r[0]["btn"] == ["Fund again", "Cancel"], r
    before = lam(); await pg.click(".limFix"); await until(pg, "() => /The order can fill again/.test($('solNotices').innerText)", "fund again lands", 60000)
    assert tok(w) == {"amount": 25 * 10**7, "delegate": STATE, "allow": 25 * 10**7} and before - lam() == 25 * 10**7 + dep(165) + F, (tok(w), before - lam())
    # ---------- نشانِ سواپ: فرمِ سواپ پیش از کلیک می‌گوید
    await pg.click("#modeSwap"); await pg.fill("#solAmt", "0.1"); await until(pg, "() => !$('solLimWarn').hidden", "the swap form warns"); await limit(pg)
    # ---------- لغوِ آخری: حساب بسته، چیزی جا نمی‌ماند
    await until(pg, "() => document.querySelectorAll('#slmList .limX').length === 1", "the open order is listed")
    before = lam(); await pg.click("#slmList .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "the last cancel lands", 60000)
    assert orders() == [] and tok(w) is None and lam() - before == 25 * 10**7 + dep(264) + dep(165) - F, (orders(), tok(w), lam() - before)
    await pg.click("#modeSwap"); await pg.fill("#solAmt", "0.2"); await pg.wait_for_timeout(300); assert await pg.evaluate("() => $('solLimWarn').hidden"), "no open SOL order, no warning"
    # ---------- سفارش بیرون از صفحه بسته شد (کارِ خودِ CoW بعد از انقضا): SOLِ کنارگذاشته با «Unwrap» برمی‌گردد
    await limit(pg); await pg.fill("#solAmt", "0.3"); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "one more SOL order", 60000); slot = orders()[0]["pda"]
    send_raw([(PROGRAM, [(ME, True, False), (ME, False, False), (slot, False, True), (SYSTEM, False, False)], b"\x0b"), (PROGRAM, [(slot, False, True), (ME, False, True), (ME, True, False)], b"\5")]); assert orders() == [] and tok(w)["amount"] == 3 * 10**8
    await pg.evaluate("() => ZxSolLimit.test.poll()"); await until(pg, "() => /SOL to take back/.test(document.querySelector('#slmList').innerText)", "the leftover SOL is named"); before = lam(); await pg.click(".limFix"); await until(pg, "() => /Unwrapped/.test($('solNotices').innerText)", "unwrap lands", 60000)
    assert tok(w) is None and lam() - before == 3 * 10**8 + dep(165) - F, lam() - before
    # ---------- پرداخت با USDC، خریدِ SOL: پول جابه‌جا نمی‌شود، فقط اجازه
    await pg.click("#solFlipBtn"); await pg.fill("#solAmt", "300"); await pg.click('#slmChips [data-p="5"]'); before = lam(); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "the USDC order lands", 60000)
    o, = orders(); u = ata(USDC)
    assert (o["sellAcc"], o["sell"], o["buyAcc"], o["buy"], o["sellAmt"], o["buyAmt"]) == (u, USDC, ME, SYSTEM, 3 * 10**8, 2105263157), o
    assert tok(u) == {"amount": 2500 * 10**6, "delegate": STATE, "allow": 3 * 10**8} and before - lam() == dep(264) + F, (tok(u), before - lam())
    r = await pg.evaluate(ROWS); assert r[0]["t"] == "Buy SOL at 142.5 USDC", r
    # ---------- برنامه‌ی دیگری اجازه را می‌گیرد: «Approve again»
    other = b58(hashlib.sha256(b"other app").digest()); send_raw([(TOKEN, [(u, False, True), (other, False, False), (ME, True, False)], bytes([4]) + struct.pack("<Q", 7))])
    await pg.evaluate("() => ZxSolLimit.test.poll()"); await until(pg, "() => /Another approval replaced/.test(document.querySelector('#slmList').innerText)", "the row says the approval is gone")
    await pg.click(".limFix"); await until(pg, "() => /The order can fill again/.test($('solNotices').innerText)", "approve again lands", 60000); assert tok(u)["delegate"] == STATE and tok(u)["allow"] == 3 * 10**8, tok(u)
    await pg.click("#slmList .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "cancel lands", 60000); assert orders() == [] and tok(u) == {"amount": 2500 * 10**6, "delegate": None, "allow": 0}, tok(u)
    # ---------- رد در کیف: هیچ
    await pg.evaluate("() => { window.__mode = 'reject'; }"); await pg.fill("#solAmt", "10"); before = lam(); await press(pg); await until(pg, "() => /Cancelled in your wallet/.test($('solNotices').innerText)", "a refusal is a refusal"); assert orders() == [] and lam() == before
    # ---------- دفترِ CoW ساکت است: پیش از هر امضا می‌ایستد
    await pg.evaluate("() => { window.__mode = 'send'; }"); urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d/__ctl" % PORT, b'{"down":true}')); n = await pg.evaluate("() => window.__asked"); await pg.evaluate("() => { ZxSolLimit.test.state.doc = false; }")
    await pg.click("#solSwapBtn"); await until(pg, "() => /CoW did not answer/.test($('solNotices').innerText)", "a silent order book stops it"); assert await pg.evaluate("() => window.__asked") == n and orders() == []
    urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d/__ctl" % PORT, b'{"down":false,"lag":4000}'))
    # ---------- دفترِ CoW عقب است: سفارشِ روی زنجیره دیده می‌شود، بعد از رفرش هم
    await pg.evaluate("() => ZxSolLimit.test.poll()"); await pg.fill("#solAmt", "20"); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "placed while CoW lags", 60000)
    assert len([x for x in await pg.evaluate(ROWS) if "Cancel" in x["btn"]]) == 1 and await pg.evaluate("() => JSON.parse(localStorage.getItem('zaexa.solorders.v1')).length") == 1
    await pg.reload(); await pg.wait_for_function("() => typeof solAccount !== 'undefined' && !!solAccount && window.ZxSolLimit && ZxSolLimit.on() && document.querySelectorAll('#slmList .limX').length === 1", timeout=40000)
    await pg.click("#slmList .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "and it can be cancelled", 60000); assert orders() == []
    await pg.context.close()
    # ---------- کیفی که فقط امضا می‌کند، و کیفی که تراکنش را دست‌کاری می‌کند
    urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d/__ctl" % PORT, b'{"lag":0}'))
    pg = await page(b, "sign", errs); await limit(pg); await pg.evaluate("() => { window.__mode = 'alter'; }"); await pg.fill("#solAmt", "0.05"); await press(pg)
    await until(pg, "() => /Your wallet changed the transaction/.test($('solNotices').innerText)", "an altered transaction is refused"); assert orders() == [] and tok(w) is None
    await pg.evaluate("() => { window.__mode = 'sign'; }"); await pg.fill("#solAmt", "0.06"); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "sign-only wallet", 60000); assert orders()[0]["sellAmt"] == 6 * 10**7
    await pg.click("#slmList .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "cancel with a sign-only wallet", 60000); assert orders() == [] and tok(w) is None
    # ---------- Token-2022: فروشِ سهمِ توکنی؛ توکنِ کارمزددار قفل است
    await pg.evaluate("(m) => solSelectToken(m)", XT); await pg.wait_for_function("(m) => solMintCur === m && solTokenDecimals === 8", arg=XT, timeout=20000)
    if await pg.evaluate("() => solInputMint()") != XT:
        await pg.click("#solFlipBtn")
    await pg.wait_for_function("(m) => solInputMint() === m", arg=XT); await pg.fill("#solAmt", "3"); await press(pg); await until(pg, "() => /Order placed/.test($('solNotices').innerText)", "a Token-2022 order lands", 60000)
    o, = orders(); x = ata(XT, TOKEN22); assert (o["sellAcc"], o["sell"], o["sellAmt"], o["buy"]) == (x, XT, 3 * 10**8, SYSTEM) and tok(x) == {"amount": 50 * 10**8, "delegate": STATE, "allow": 3 * 10**8}, (o, tok(x))
    await pg.click("#slmList .limX"); await until(pg, "() => /Order cancelled/.test($('solNotices').innerText)", "cancel a Token-2022 order", 60000); assert orders() == [] and tok(x)["delegate"] is None
    await pg.evaluate("(m) => solSelectToken(m)", FEE); await pg.wait_for_function("(m) => solMintCur === m && solTokenDecimals === 6", arg=FEE, timeout=20000); await pg.fill("#solAmt", "1"); await until(pg, "() => /takes a fee on transfers/.test($('solSwapBtn').textContent) && $('solSwapBtn').disabled", "a token with a transfer fee is locked")
    assert not errs, errs
    print("[sol-limit-e2e] with CoW's own program on a local chain: a SOL order, a second one, cancel, a swap that takes the SOL away and Fund again, the swap form's warning, an order closed elsewhere and Unwrap, a USDC order, a replaced approval, a refusal, a silent and a late order book, a reload, a sign-only wallet, a tampered transaction, Token-2022; every lamport accounted for")


if __name__ == "__main__":
    asyncio.run(main())
