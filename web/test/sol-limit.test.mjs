/* =====================================================================
   web/test/sol-limit.test.mjs — سفارشِ لیمیتِ سولانا: بایت‌هایی که امضا می‌شود، آدرس‌ها، و خواندنِ حساب‌ها
   =====================================================================
   عددهای طلایی از بیرونِ این مخزن آمده‌اند تا کد خودش را تأیید نکند (۲۹ دسامبر ۲۰۲۶): شناسه‌ی سفارش، آدرس‌ها و خلاصه‌ی sha256 ِ کلِ هر تراکنش
   از ‎@cowprotocol/sdk-trading-solana 3.2.1 ، ‎@solana/web3.js 1 و ‎@solana/spl-token.
   رفتارِ خودِ برنامه‌ی CoW (ساخت، لغو، پس‌گرفتنِ ودیعه) در web/test/sol-limit-e2e روی یک نودِ محلی سنجیده می‌شود. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const web = new URL("../", import.meta.url), all = readdirSync(web), named = (b) => all.filter((n) => new RegExp("^" + b + "\\..*\\.js$").test(n)), read = (n) => readFileSync(new URL(n, web), "utf8");
const files = named("sol-limit"), src = read(files[0]), html = read("index.html"), cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const ctx = { window: {}, WETH_ADDR: "0x4200000000000000000000000000000000000006", SOL_MINT_ADDR: "So11111111111111111111111111111111111111112", TextEncoder, atob, btoa }; vm.createContext(ctx);
vm.runInContext(read(named("ethers\\.umd\\.min")[0]) + ";var E=globalThis.ethers;", ctx); vm.runInContext(cut("const SOL_B58_ALPHABET=", "/* ---- چکِ پیش‌امضا"), ctx);
vm.runInContext(read(named("limit")[0]), ctx); ctx.ZxLimit = ctx.window.ZxLimit; vm.runInContext(src, ctx);
const T = ctx.window.ZxSolLimit.test, sha = (h) => createHash("sha256").update(Buffer.from(h.slice(2), "hex")).digest("hex").slice(0, 24), inside = (js, x) => { ctx.__x = x; return vm.runInContext(js, ctx); };
const ME = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", BLOCK = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N", SYSTEM = "1".repeat(32), SOL = ctx.SOL_MINT_ADDR;
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
// نام، توکنِ فروش و برنامه‌اش، توکنِ خرید و برنامه‌اش، مقدارها، شناسه، حسابِ سفارش، حسابِ فروش، حسابِ خرید؛ بعد خلاصه‌ی دستورِ ساخت، تراکنشِ ثبت، لغو+بستنِ wSOL، لغو+پس‌گرفتنِ اجازه، لغو+کنارگذاشتنِ دوباره‌ی ۷۷۷ واحد
const KIT = [
  ["USDC to SOL", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "1000000", "10000000", "0x5d74135cd938c5252c570e9f0c98d412d4e852b8748813cc223340ffe091734d", "4xihcimSepmpXqcxPGfSpDhHqRZ8tqnk6HhmW7fHH1mZ", "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B", "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "135b373a5fcb0fd726946399", "1d1c327e5c4da1bae839c9c6", "18f167fea47a687e0473e191", "9ea5a81d6dff5cf737a74154", "56572f3a1d79310e1e840b16"],
  ["SOL to USDC", "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "10000000", "900000", "0xc9e32f11015677d39b55a0ece12efc57adad9310f62930a8910bf838f4a1497d", "BhqJPwB9UWvmwzpsU5R7iKQ7voerukYXdjYi89rTRWJ6", "8LjUgMjzZuHj8VdyxzkmLLQVmW4C3gd56md1nLd76TNW", "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B", "c4e32dbb45241d3a6c715e7f", "8b99ab8b522b74adcde437a4", "3e7e749f27c91e7b9335b7ca", "69f2339b71d4130b3098f75c", "5c6064f896b33cdc1012e43b"],
  ["SOL to Token-2022", "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "123456789", "987654321012345", "0xbe85c6932666a5bb866e89c494d2a3c5dc3b89d5fa3718d136264b07e8b1f2b0", "DFY7RSaYkb7PwLcKNmHkQGrNWwGYvp6ck9W2q2NBZ6yQ", "8LjUgMjzZuHj8VdyxzkmLLQVmW4C3gd56md1nLd76TNW", "897krAvWH3RbymaCYE3o9emopUwocieHuKTUk9nySpq6", "be1374a900a5d314db97a17d", "00b49111396f8bf39066e51e", "61f51109aeb00b77dce767d7", "4038dd520d3b27b114576f42", "1cd5a99ec06439484486d1fe"],
  ["Token-2022 to USDC", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "18446744073709551615", "1", "0x81789742ea210d9b8669690911dda0e70e5b3eeb57313082a37286da274ac5d2", "CMj1MeDxMCJTcKBQptM8hokJK5Vc361ZsqU5uGqwqFS5", "897krAvWH3RbymaCYE3o9emopUwocieHuKTUk9nySpq6", "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B", "af31001f679088ccf8762388", "b9f80eb71dc9e14cecfe4223", "e6db14a3d6d2734031f5f462", "fb6e2f427840f722a8acfd4e", "93aede5696b94bc1d313dc0a"]];

test("one Solana limit file, its name is its own hash, and the page asks for it on Solana only", () => {
  assert.equal(files.length, 1); assert.equal(files[0], `sol-limit.${createHash("sha256").update(src).digest("hex").slice(0, 8)}.js`);
  assert.ok(html.includes(`SOL_LIMIT_SRC="/${files[0]}";`)); assert.ok(html.includes("sol:{files:[LIMIT_SRC,SOL_LIMIT_SRC]"), "after the shared file, under the Solana entry");
});
test("every byte the wallet signs is the byte CoW's own kit writes", () => {
  for (const [name, sell, sp, buy, bp, sa, ba, uid, pda, ata, buyAcc, ix, place, close, revoke, rewrap] of KIT) {
    const sol = sell === SYSTEM, mint = sol ? SOL : sell, I = T.IX, b = I.budget(), acc = T.ataOf(ME, mint, sp); assert.equal(acc, ata, name + ": sell account");
    const to = buy === SYSTEM ? ME : T.ataOf(ME, buy, bp); assert.equal(to, buyAcc, name + ": the tokens come back to the signer");
    const o = { owner: ME, sellAcc: acc, sellMint: mint, buyAcc: to, buyMint: buy, sell: BigInt(sa), buy: BigInt(ba), validTo: 1799999999 }, bytes = T.intentBytes(o), id = T.uidOf(o);
    assert.equal(id, uid, name + ": order id"); assert.equal(T.orderPda(id), pda, name + ": order account"); assert.equal(sha("0x02" + T.hexOf(bytes).slice(2)), ix, name + ": order bytes");
    const tx = (...i) => sha(T.hexOf(T.pack(ME, [...b, ...i], BLOCK))), off = [I.cancel(ME, id), I.reclaim(ME, id)];
    assert.equal(tx(...(sol ? I.wrap(ME, acc, o.sell) : []), I.approve(ME, acc, sp, o.sell), I.create(ME, id, bytes)), place, name + ": placing");
    assert.equal(tx(...off, I.revoke(ME, acc, sp)), revoke, name + ": cancel and take the approval back");
    if (sp === TOKEN) assert.equal(tx(...off, I.close(ME, acc)), close, name + ": cancel and unwrap");
    if (sol) assert.equal(tx(...off, I.close(ME, acc), ...I.wrap(ME, acc, 777n), I.approve(ME, acc, sp, 777n)), rewrap, name + ": cancel one of two");
  }
});
test("the approval goes to CoW's own address, and the order carries the same document as on Base", () => {
  assert.equal(T.pda([T.SEED], T.PROGRAM), T.STATE); assert.equal(T.STATE, "943UYo6pSao4ogyeWtj8evhPUu1skvDP3ukp5iS5L4Yo"); assert.equal(T.PROGRAM, "Moook87DzJ25dELx3LXJ3dnu5a4ERVFwKo1PWWF4p7Y");
  assert.equal(ctx.window.ZxLimit.test.APP_HASH, "0x9efb237f6fa67a3f1738480a7f7ba2396f592e84c626d63f06ac75c74c9a3d82"); assert.equal(T.FEE, 10000n, "one signature and 5,000 lamports of priority");
});
test("addresses: a wallet is on the curve, a program address is not, and a broken one is refused", () => {
  assert.equal(T.onCurve(T.dec(ME)), true); for (const a of [T.STATE, ...KIT.map((v) => v[8]), ...KIT.map((v) => v[9])]) assert.equal(T.onCurve(T.dec(a)), false, a);
  assert.equal(T.enc(T.dec(SYSTEM)), SYSTEM); assert.equal(T.enc(T.dec(SOL)), SOL);
  for (const x of ["", "0x12", ME.slice(3), ME + "1", ME.replace("W", "0"), "So1111111111111111111111111111111111111111"]) assert.throws(() => T.dec(x), undefined, x);
  assert.throws(() => T.intentBytes({ owner: ME, sellAcc: ME, sellMint: ME, buyAcc: ME, buyMint: ME, sell: 2n ** 64n, buy: 1n, validTo: 1 }), /too large/);
});
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }, row = (owner, data, lamports = 1) => inside("__x", { owner, lamports, data: [Buffer.from(data).toString("base64"), "base64"] });
const mint = (tlv = null, dec = 6) => { const b = Buffer.alloc(tlv ? 166 : 82); b[44] = dec; b[45] = 1; if (!tlv) return b; b[165] = 1; return Buffer.concat([b, ...tlv.map(([t, d]) => Buffer.concat([u16(t), u16(d.length), d]))]); };
test("tokens whose own rules would stop a fill are named before anything is signed", () => {
  const look = (p, d) => { const x = T.mintInfo(row(p, d)); return x && [x.program === T22 ? 22 : 1, x.dec, x.block].join("/"); }, z = (n) => Buffer.alloc(n), fee = (a, b) => { const d = z(108); d.writeUInt16LE(a, 88); d.writeUInt16LE(b, 106); return d; }, at = (n, i, v) => { const d = z(n); d[i] = v; return d; };
  assert.equal(look(TOKEN, mint()), "1/6/"); assert.equal(look(T22, mint(null, 9)), "22/9/"); assert.equal(look(T22, mint([[14, z(64)], [6, at(1, 0, 1)], [12, z(32)], [25, z(56)], [26, z(33)]], 8)), "22/8/", "the shape of an xStock");
  assert.equal(look(T22, mint([[1, fee(0, 0)]])), "22/6/"); for (const f of [fee(1, 0), fee(0, 1), z(20)]) assert.equal(look(T22, mint([[18, z(4)], [1, f]])), "22/6/takes a fee on transfers");
  assert.equal(look(T22, mint([[14, at(64, 40, 7)]])), "22/6/has its own transfer rules"); for (const x of [[9, z(0)], [6, at(1, 0, 2)], [26, at(33, 32, 1)]]) assert.equal(look(T22, mint([x])), "22/6/cannot be moved right now", String(x[0]));
  assert.equal(look(SYSTEM, mint()), null, "not a token"); assert.equal(look(TOKEN, z(82)), null, "not set up"); assert.equal(look(T22, mint([[1, fee(0, 0)]]).subarray(0, 200)), null, "cut short is unknown, not fine"); assert.equal(T.mintInfo(null), null);
});
test("token accounts: none is a real zero, an unknown shape is an error", () => {
  const d = Buffer.alloc(165); Buffer.from(T.dec(SOL)).copy(d); d.writeBigUInt64LE(900n, 64); d[108] = 1; let x = T.tokenAcc(row(TOKEN, d)); assert.deepEqual([x.exists, x.mint, x.amount, x.delegate, x.delegated, x.frozen], [true, SOL, 900n, null, 0n, false]);
  d[72] = 1; Buffer.from(T.dec(T.STATE)).copy(d, 76); d.writeBigUInt64LE(700n, 121); d[108] = 2; x = T.tokenAcc(row(TOKEN, d)); assert.deepEqual([x.delegate, x.delegated, x.frozen], [T.STATE, 700n, true]);
  x = T.tokenAcc(null); assert.deepEqual([x.exists, x.amount, x.delegate], [false, 0n, null]); for (const v of [row(SYSTEM, d), row(TOKEN, d.subarray(0, 100)), row(TOKEN, Buffer.alloc(165))]) assert.throws(() => T.tokenAcc(v));
});
test("deposits follow the chain's own rate, and only the missing SOL is set aside", () => {
  const rate = (n, k) => { const b = Buffer.alloc(17); b.writeBigUInt64LE(BigInt(n)); b.writeDoubleLE(k, 8); return row(SYSTEM, b); };
  assert.equal(T.perByte(rate(3480, 2)), 6960n); assert.equal(T.deposit(264, T.perByte(rate(2575, 1))), 1009400n, "mainnet, 29 December 2026"); for (const v of [rate(0, 2), rate(10, 0), rate(1e9, 2), rate(10, NaN)]) assert.throws(() => T.perByte(v));
  for (const [amt, have, open, want] of [[5, 0, 0, 5], [5, 3, 0, 2], [5, 9, 0, 0], [5, 9, 9, 5], [5, 9, 6, 2], [5, 2, 6, 5]]) assert.equal(T.gapOf(BigInt(amt), BigInt(have), BigInt(open)), BigInt(want), `${amt} with ${have} set aside, ${open} already promised`);
});
