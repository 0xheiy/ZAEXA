/* =====================================================================
   web/sol-limit.<hash>.js — سفارشِ لیمیت روی سولانا، در همان کارتِ سواپِ سولانا
   =====================================================================
   از کجا می‌آید: CoW Protocol، برنامه‌ی تسویه‌ی نسخه‌ی ۰٫۵ روی سولانا (کلیدِ ارتقا ندارد؛ ۲۹ دسامبر ۲۰۲۶ روی زنجیره سنجیده شد).
   فرق با Base و Robinhood: این‌جا امضای بی‌گس نیست. سفارش یک حسابِ کوچک روی خودِ زنجیره است و کاربر با یک تراکنش می‌سازدش: اگر SOL
   می‌پردازد همان مقدار در حسابِ wSOLِ خودش کنار می‌رود، برنامه‌ی CoW فقط به‌اندازه‌ی سفارش‌های باز اجازه می‌گیرد، و سفارش نوشته می‌شود.
   پول در حسابِ خودِ کاربر می‌ماند؛ نه قراردادِ ما درگیر است، نه سرورِ ما (سرور فقط همان تونلِ /sol/rpc است).
   صفحه فقط با اولین کلیک روی Limit در سولانا این فایل را می‌خواند؛ حسابِ قیمت و ظاهر از ZxLimit.kit می‌آید (web/limit.<hash>.js).
   قاعده‌ها:
     • «نمی‌دانم» هرگز «نه» یا صفر نیست: قیمت، موجودی یا فهرستِ نخوانده یعنی دکمه قفل است.
     • پیش از هر امضا همان بایت‌ها شبیه‌سازی می‌شوند و نتیجه با وعده‌ی صفحه سنجیده می‌شود (حسابِ سفارش، اجازه، موجودی)؛ یک تفاوت = امضا نمی‌خواهیم.
     • سولانا برای هر حسابِ توکن فقط یک نماینده دارد: اجازه‌ی تازه جای قبلی را می‌گیرد، پس همیشه جمعِ همه‌ی سفارش‌های بازِ همان توکن را می‌دهیم.
     • هیچ امضای دومی خودکار گرفته نمی‌شود. */
(function(){
"use strict";
if(!window.ZxLimit)return;
const {parsePx,plain,show,outFor,pxFor,px2num,pctTxt,left}=ZxLimit.kit,{inFor,edge,APP_DATA,APP_HASH}=ZxLimit.test; // APP_*: همان سندِ Base و Robinhood
const API="https://api.cow.fi/solana/api/v1/",EXPLORER="https://explorer.cow.fi/solana/orders/";
const PROGRAM="Moook87DzJ25dELx3LXJ3dnu5a4ERVFwKo1PWWF4p7Y",STATE="943UYo6pSao4ogyeWtj8evhPUu1skvDP3ukp5iS5L4Yo"; // STATE = PDAِ همان برنامه؛ آزمون می‌سنجد
const SYSTEM="11111111111111111111111111111111",TOKEN="TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",TOKEN22="TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ATAP="ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",BUDGET="ComputeBudget111111111111111111111111111111",RENT="SysvarRent111111111111111111111111111111111",CLOCK="SysvarC1ock11111111111111111111111111111111";
const DAY=86400,WORSE_MAX=0.03,RATE_TTL=300000,MID_TTL=60000,POLL=20000;
const ORDER_SIZE=264,ATA_SIZE=165,CU=100000,CU_PRICE=50000; // کارمزدِ اولویت: ۵٬۰۰۰ لامپورت
const FEE=5000n+BigInt(CU)*BigInt(CU_PRICE)/1000000n;
const FLAG="zaexa.solwrap.v1"; // نشانِ سبک برای فرمِ سواپ: سفارشِ بازی هست که SOLِ کنارگذاشته لازم دارد
const KEEP="zaexa.solorders.v1"; // سفارشی که روی زنجیره نشسته ولی CoW هنوز در فهرستش ندارد؛ بعد از رفرش هم باید لغوشدنی بماند
const isSol=m=>m===SOL_MINT_ADDR;

/* ---------- بایت‌ها ---------- */
const te=new TextEncoder(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function cat(...a){const o=new Uint8Array(a.reduce((s,x)=>s+x.length,0));let i=0;for(const x of a){o.set(x,i);i+=x.length;}return o;}
function le(n,len){const o=new Uint8Array(len);let v=BigInt(n);for(let i=0;i<len;i++){o[i]=Number(v&255n);v>>=8n;}if(v)throw new Error("number too large");return o;}
function rd(b,at,len){let v=0n;for(let i=len-1;i>=0;i--)v=(v<<8n)|BigInt(b[at+i]);return v;}
const hexOf=b=>"0x"+[...b].map(x=>x.toString(16).padStart(2,"0")).join(""),same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const sha=b=>E.getBytes(E.sha256(b)),enc=b=>b.some(x=>x)?solBs58Encode(b):"1".repeat(b.length); // تابعِ صفحه برای بایت‌های تمام‌صفر (برنامه‌ی System) یک «1» اضافه می‌دهد
function dec(s){ // base58 → دقیقاً ۳۲ بایت
  let n=0n;for(const c of String(s)){const i=SOL_B58_ALPHABET.indexOf(c);if(i<0)throw new Error("bad key");n=n*58n+BigInt(i);}
  const o=[];while(n>0n){o.unshift(Number(n&255n));n>>=8n;}
  for(const c of String(s)){if(c!=="1")break;o.unshift(0);}
  if(o.length!==32)throw new Error("bad key");
  return Uint8Array.from(o);
}
/* آدرسِ برنامه‌ساخته (PDA) باید روی منحنیِ ed25519 نباشد؛ x² = (y²−۱)/(d·y²+۱) جواب نداشته باشد */
const P=2n**255n-19n,D=37095705934669439343138083508754565189542113879843219016388785533085940283555n;
function onCurve(k){
  const y=rd(cat(k.slice(0,31),Uint8Array.of(k[31]&127)),0,32),y2=y*y%P,w=(y2-1n+P)%P*((D*y2+1n)%P)%P;
  if(w===0n)return true;
  let r=1n,b=w,e=(P-1n)/2n;while(e>0n){if(e&1n)r=r*b%P;b=b*b%P;e>>=1n;}
  return r===1n;
}
const pdas=new Map();
function pda(seeds,program){
  const key=seeds.map(hexOf).join()+program;if(pdas.has(key))return pdas.get(key);
  for(let bump=255;bump>=0;bump--){
    const h=sha(cat(...seeds,Uint8Array.of(bump),dec(program),te.encode("ProgramDerivedAddress")));
    if(!onCurve(h)){const a=enc(h);pdas.set(key,a);return a;}
  }
  throw new Error("no address");
}
const SEED=te.encode("settlement v"+"0.5".padEnd(7," "));
const ataOf=(owner,mint,program)=>pda([dec(owner),dec(program),dec(mint)],ATAP);
const orderPda=uid=>pda([SEED,E.getBytes(uid),te.encode("order")],PROGRAM);

/* ---------- سفارش و دستورها ----------
   چیدمانِ ۲۱۳ بایتیِ سفارش و شماره‌ی دستورها (۲ ساخت، ۱۱ لغو، ۵ پس‌گرفتنِ ودیعه) با خروجیِ کتابخانه‌ی رسمیِ CoW بایت‌به‌بایت سنجیده شده: web/test/sol-limit.test.mjs */
function intentBytes(o){
  return cat(dec(o.owner),dec(o.sellAcc),dec(o.sellMint),dec(o.buyAcc),dec(o.buyMint),le(o.sell,8),le(o.buy,8),le(o.validTo,4),Uint8Array.of(0),E.getBytes(APP_HASH)); // ۰ = فروش، همه یا هیچ
}
const uidOf=o=>hexOf(sha(intentBytes(o)));
const w=(k,s)=>({k,s:!!s,w:true}),r=(k,s)=>({k,s:!!s,w:false}),ix=(p,keys,...data)=>({p,keys,data:cat(...data)}),op=n=>Uint8Array.of(n);
const IX={
  budget:()=>[ix(BUDGET,[],op(2),le(CU,4)),ix(BUDGET,[],op(3),le(CU_PRICE,8))],
  wrap:(owner,ata,lamports)=>[
    ix(ATAP,[w(owner,1),w(ata),r(owner),r(SOL_MINT_ADDR),r(SYSTEM),r(TOKEN)],op(1)),   // حساب اگر نیست ساخته شود، اگر هست هیچ
    ix(SYSTEM,[w(owner,1),w(ata)],le(2,4),le(lamports,8)),
    ix(TOKEN,[w(ata)],op(17))],
  approve:(owner,ata,program,amount)=>ix(program,[w(ata),r(STATE),r(owner,1)],op(4),le(amount,8)),
  revoke:(owner,ata,program)=>ix(program,[w(ata),r(owner,1)],op(5)),
  close:(owner,ata)=>ix(TOKEN,[w(ata),w(owner),r(owner,1)],op(9)),
  create:(owner,uid,intent)=>ix(PROGRAM,[r(owner,1),w(owner,1),w(orderPda(uid)),r(SYSTEM)],op(2),intent),
  cancel:(owner,uid)=>ix(PROGRAM,[r(owner,1),r(owner),w(orderPda(uid)),r(SYSTEM)],op(11)),
  reclaim:(owner,uid)=>ix(PROGRAM,[w(orderPda(uid)),w(owner),r(owner,1)],op(5)),
};
/* تراکنشِ نسخه‌ی ۰، بی‌جدولِ آدرس، با جای خالیِ یک امضا؛ ترتیبِ کلیدها همان ترتیبِ کتابخانه‌ی رسمیِ سولانا */
function pack(payer,ixs,blockhash){
  const m=new Map();const put=(k,s,wr)=>{const x=m.get(k)||{s:false,w:false};x.s=x.s||s;x.w=x.w||wr;m.set(k,x);};
  put(payer,true,true);
  for(const i of ixs){put(i.p,false,false);for(const a of i.keys)put(a.k,a.s,a.w);}
  const all=[...m],pick=(s,wr)=>all.filter(([,x])=>x.s===s&&x.w===wr).map(([k])=>k);
  const sw=pick(true,true),sr=pick(true,false),nw=pick(false,true),nr=pick(false,false),keys=[...sw,...sr,...nw,...nr],at=k=>keys.indexOf(k);
  if(sw[0]!==payer||sw.length+sr.length!==1||keys.length>64)throw new Error("bad transaction");
  const n16=n=>{const o=[];do{let b=n&127;n>>=7;if(n)b|=128;o.push(b);}while(n);return Uint8Array.from(o);};
  const msg=cat(Uint8Array.of(0x80,1,0,nr.length),n16(keys.length),...keys.map(dec),dec(blockhash),n16(ixs.length),
    ...ixs.flatMap(i=>[Uint8Array.of(at(i.p)),n16(i.keys.length),Uint8Array.from(i.keys.map(a=>at(a.k))),n16(i.data.length),i.data]),Uint8Array.of(0));
  const tx=cat(Uint8Array.of(1),new Uint8Array(64),msg);
  if(tx.length>1232)throw new Error("transaction too large");
  return tx;
}

/* ---------- خواندنِ حساب‌ها ---------- */
const bytesOf=v=>{const d=v&&v.data;if(!Array.isArray(d)||d[1]!=="base64")throw new Error("unreadable account");return solB64ToBytes(d[0]);};
async function accounts(list){
  const j=await solRpcCall("getMultipleAccounts",[list,{encoding:"base64"}]);
  if(!j||!Array.isArray(j.value)||j.value.length!==list.length)throw new Error("unreadable accounts");
  return j.value;
}
/* توکنی که قاعده‌ی انتقالش جلوی تسویه را می‌گیرد: کارمزدِ انتقال، قلابِ انتقال، قفل، توقف. block = جمله‌ی دکمه؛ null = سالم */
function mintInfo(v){
  if(!v||(v.owner!==TOKEN&&v.owner!==TOKEN22))return null;
  const b=bytesOf(v);if(b.length<82||b[45]!==1)return null;
  const o={program:v.owner,dec:b[44],block:null};
  if(v.owner===TOKEN22&&b.length>166){
    if(b[165]!==1)return null;
    for(let i=166;i+4<=b.length;){
      const t=Number(rd(b,i,2)),n=Number(rd(b,i+2,2)),d=i+4;if(t===0)break;if(d+n>b.length)return null;
      if(t===1&&(n<108||rd(b,d+88,2)>0n||rd(b,d+106,2)>0n))o.block="takes a fee on transfers";
      else if(t===9||t===6&&b[d]!==1||t===26&&b[d+32]!==0)o.block="cannot be moved right now";
      else if(t===14&&b.slice(d+32,d+64).some(x=>x))o.block="has its own transfer rules";
      i=d+n;
    }
  }
  return o;
}
const mints=new Map([[SOL_MINT_ADDR,{program:TOKEN,dec:9,block:null}]]);
async function mintsOf(list){
  const miss=[...new Set(list)].filter(m=>!mints.has(m));
  if(miss.length)(await accounts(miss)).forEach((v,i)=>{const o=mintInfo(v);if(o)mints.set(miss[i],o);});
  return list.map(m=>mints.get(m)||null);
}
// حسابِ توکن: موجودی، نماینده و سقفِ او. نبودنِ حساب = صفرِ واقعی؛ شکلِ ناآشنا = خطا
function tokenAcc(v){
  if(v===null)return {exists:false,amount:0n,delegate:null,delegated:0n,frozen:false};
  if(v.owner!==TOKEN&&v.owner!==TOKEN22)throw new Error("unreadable account");
  const b=bytesOf(v);if(b.length<165||b[108]===0)throw new Error("unreadable account");
  const has=rd(b,72,4)===1n;
  return {exists:true,mint:enc(b.slice(0,32)),amount:rd(b,64,8),delegate:has?enc(b.slice(76,108)):null,delegated:has?rd(b,121,8):0n,frozen:b[108]===2};
}
// ودیعه‌ی هر حساب از خودِ زنجیره، نه از ثابتِ داخلِ کد (سولانا این نرخ را عوض کرده و باز هم می‌کند)
function perByte(v){const b=bytesOf(v),y=rd(b,0,8),k=new DataView(b.buffer,b.byteOffset+8,8).getFloat64(0,true);const p=Math.ceil(Number(y)*k);if(!(p>0&&p<1e6))throw new Error("unreadable rent");return BigInt(p);}
const deposit=(size,per)=>BigInt(128+size)*per;
// پایانِ سفارش با ساعتِ خودِ زنجیره حساب می‌شود: ساعتِ غلطِ کامپیوتر سفارشِ ازپیش‌منقضی می‌ساخت و برنامه‌ی CoW موقعِ ساخت این را رد نمی‌کند
function chainTime(v){const n=Number(rd(bytesOf(v),32,8));if(!(n>17e8&&n<42e8))throw new Error("unreadable clock");return n;}

/* ---------- وضعیت ---------- */
const S={on:false,built:false,key:"",px:"",chip:0,days:7,seq:0,timer:null,live:null,mid:null,noRoute:false,at:0,midAt:0,funds:null,all:null,ordersErr:false,acct:null,busy:false,act:null,tick:null,oseq:0,fseq:0,html:null,fresh:[]};
const me=()=>solAccount?solAccount.address:null;
const tin=()=>({mint:solInputMint(),dec:solInputDecimals(),sym:solInputSymbol()||"—"}),tout=()=>({mint:solOutputMint(),dec:solOutputDecimals(),sym:solOutputSymbol()||"—"});
const rank=m=>m===SOL_APP_TOKENS.USDC||m===SOL_APP_TOKENS.USDT?2:isSol(m)?1:0,isBuy=(a,b)=>rank(a)>=rank(b);
const cost=()=>isBuy(tin().mint,tout().mint);
const ready=()=>{const a=tin(),b=tout();return !!a.mint&&!!b.mint&&a.mint!==b.mint&&Number.isInteger(a.dec)&&Number.isInteger(b.dec);};
function amtIn(){const a=solAmountRaw(ungroup($("solAmt").value.trim()),tin().dec);return a!==null&&a>0n&&a<2n**64n?a:null;}
const rateNow=()=>{const a=amtIn();return Date.now()-S.at>RATE_TTL?null:S.live&&a!==null&&S.live.amt===a?S.live.rate:S.mid;};
function outNow(){
  const a=amtIn(),p=parsePx(S.px);if(a===null||!p||!ready())return null;
  const o=outFor(a,p,cost(),tin().dec,tout().dec);return o>0n&&o<2n**64n?o:null;
}
const pxOfRate=x=>{const u=x*10**(tin().dec-tout().dec);return cost()?1/u:u;};
const chipPx=pct=>{const x=rateNow();return x?plain(pxOfRate(x)*(cost()?1-pct/100:1+pct/100)):"";};
const rest=o=>{const n=BigInt(o.sellAmount)-BigInt(o.executedSellAmount||0);return n>0n?n:0n;};
/* همه‌ی سفارش‌های بازِ این کیف در CoW، حتی آن‌ها که جای دیگری ثبت شده (نماینده‌ی حساب یکی است و اجازه‌ی کمتر، آن‌ها را هم می‌خواباند)،
   به‌علاوه‌ی سفارشِ تازه‌ای که روی زنجیره نشسته و CoW هنوز در فهرستش ندارد (S.fresh هرگز با فهرست هم‌پوشانی ندارد) */
const openOf=mint=>[...S.fresh,...(S.all||[])].filter(o=>o.status==="open"&&o.sellToken===mint),openSum=mint=>openOf(mint).reduce((s,o)=>s+rest(o),0n);
const mine=()=>(S.all||[]).filter(o=>String(o.appData).toLowerCase()===APP_HASH);
const fundsNow=()=>S.funds&&S.funds.id===me()+tin().mint?S.funds:null;
const gapOf=(amt,have,open)=>{const free=have>open?have-open:0n;return free>=amt?0n:amt-free;};
const sol=n=>{const x=Number(n)/1e9;return x.toFixed(5).replace(/\.?0+$/,"")||"0";};

/* ---------- سرویس‌ها ---------- */
async function cow(path,init){
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),12000);
  try{
    const x=await fetch(API+path,{...init,signal:ac.signal,credentials:"omit",referrerPolicy:"no-referrer",headers:init&&init.body?{"content-type":"application/json"}:undefined});
    let body=null;try{body=await x.json();}catch{}
    return {ok:x.ok,status:x.status,body};
  }catch{return {ok:false,status:0,body:null};} // ۰ = جوابی نیامد
  finally{clearTimeout(t);}
}
/* قیمتِ بازار از همان کوتِ سواپِ سولانا. {rate} | {no:true} = مسیری نیست | null = نامعلوم */
async function quote(a,b,amount){
  try{
    const x=await withTimeout(fetch(location.origin+"/sol/quote?"+new URLSearchParams({inputMint:a,outputMint:b,amount:String(amount),slippageBps:"50"}),{headers:{accept:"application/json"}}),9000);
    const j=await x.json().catch(()=>null);
    if(!x.ok||!j||j.error)return j&&(j.reason==="no-route"||j.reason==="not-tradable")?{no:true}:null;
    if(j.inputMint!==a||j.outputMint!==b||String(j.inAmount)!==String(amount)||!/^[1-9]\d*$/.test(String(j.outAmount)))return null;
    return {rate:Number(j.outAmount)/Number(j.inAmount)};
  }catch{return null;}
}
// بی‌مبلغ: قیمتِ یک SOL یا صد دلار. جفتی که هیچ‌کدامش پول نیست تا نوشتنِ مبلغ قیمت ندارد
async function midQuote(a,b){
  const ref=m=>isSol(m)?10n**9n:rank(m)===2?10n**8n:null;
  if(ref(a))return quote(a,b,ref(a));
  if(!ref(b))return null;
  const x=await quote(b,a,ref(b));return x&&x.rate?{rate:1/x.rate}:x;
}

/* ---------- نما ---------- */
const CSS=`
.swapCard.lim #solStatusSlot{min-height:0}
#solStatusSlot:has(#solNotices:not(:empty)) .limInfo{display:none}
#appSolPoolsSlot.slm>#solPools{display:none!important}
.limFix{padding:5px 12px;border-radius:999px;background:var(--acc);color:var(--on-acc);font-size:12px;font-weight:600}
.limFix:disabled{opacity:.5}
`;
function build(){
  if(S.built)return;S.built=true;
  ZxLimit.kit.build(); // همان ظاهرِ فرمِ Base
  const st=document.createElement("style");st.id="slmCss";st.textContent=CSS;document.head.appendChild(st);
  const card=$("solSwap"),leg=$("solOutRead").closest(".leg");
  leg.insertAdjacentHTML("afterend",`<div class="leg limLeg limOnly" id="slmLeg">
    <div class="legTop"><span id="slmLbl"></span><button type="button" class="limMkt" id="slmMkt" title="Use the market price">Market <span class="mono" id="slmMktPx">—</span></button></div>
    <div class="legRow"><input class="amt mono" id="slmPx" placeholder="0" inputmode="decimal" autocomplete="off" aria-labelledby="slmLbl"><span class="limUnit" id="slmUnit"></span></div>
    <div class="limChips" id="slmChips" role="group" aria-label="Distance from the market price">${[0,1,5,10].map(p=>`<button type="button" data-p="${p}"></button>`).join("")}</div></div>
   <div class="facts limOnly" id="slmFacts">
    <div class="fact"><span class="k">Expires in</span><span class="v limDays" id="slmDays" role="group" aria-label="Expires in">${[1,7,30].map(d=>`<button type="button" data-d="${d}">${d} day${d>1?"s":""}</button>`).join("")}</span></div>
    <div class="fact"><span class="k">Your price</span><span class="v mono" id="slmEdge">—</span></div>
    <div class="fact" title="It pays for the order's own account on Solana, and for your wrapped SOL account when you pay with SOL. The first part returns when the order fills, expires or is cancelled, the second when that SOL is unwrapped."><span class="k">Deposit</span><span class="v mono" id="slmDep">—</span></div>
    <div class="fact"><span class="k">Network fee</span><span class="v mono">≈ ${sol(FEE)} SOL</span></div></div>`);
  $("solRate").closest(".facts").classList.add("swapOnly");
  for(const id of ["solImpactWarn","solRouteBar","solLimWarn"])if($(id))$(id).classList.add("swapOnly");
  $("solStatusSlot").insertAdjacentHTML("afterbegin",'<div class="limInfo limOnly" id="slmInfo"></div>');
  const box=document.createElement("section");box.className="card swapPoolsCard lim";box.id="slmCard";
  box.innerHTML='<div class="limBox"><div class="limHd"><span class="ttl">Your limit orders</span><span class="grow"></span><span class="ttl mono" id="slmCount"></span></div><div id="slmList"></div></div>';
  S.box=box;S.card=card;
  $("slmPx").oninput=()=>{S.px=ungroup($("slmPx").value.trim());S.chip=null;paint();solUpdateSwapBtn();};
  $("slmChips").onclick=e=>{const b=e.target.closest("button");if(b)useChip(Number(b.dataset.p));};
  $("slmMkt").onclick=()=>useChip(0);
  $("slmDays").onclick=e=>{const b=e.target.closest("button");if(b){S.days=Number(b.dataset.d);paint();}};
  box.querySelector("#slmList").onclick=e=>{const b=e.target.closest(".limX,.limFix");if(b)(b.classList.contains("limX")?cancel:b.dataset.uid==="wsol"?unwrap:refund)(b.dataset.uid);};
}
const list=()=>S.box.querySelector("#slmList");
function useChip(p){S.chip=p;S.px=chipPx(p);paint(true);solUpdateSwapBtn();}
function paint(force){
  if(!S.on||!S.built)return;
  const ok=ready(),c=ok&&cost(),a=tin(),b=tout();
  $("solBotLabel").textContent="You receive at least";
  $("slmLbl").textContent=!ok?"Price":c?"Buy at this price or lower":"Sell at this price or higher";
  $("slmUnit").textContent=ok?`${c?a.sym:b.sym} per ${c?b.sym:a.sym}`:"";
  const x=ok?rateNow():null;$("slmMktPx").textContent=x?show(pxOfRate(x)):"—";
  if(force||document.activeElement!==$("slmPx"))$("slmPx").value=S.px;
  $("slmChips").querySelectorAll("button").forEach(e=>{const p=Number(e.dataset.p);e.textContent=p?(c?"−":"+")+p+"%":"Market";e.setAttribute("aria-pressed",String(S.chip===p));});
  $("slmDays").querySelectorAll("button").forEach(e=>e.setAttribute("aria-pressed",String(Number(e.dataset.d)===S.days)));
  const o=outNow();if(document.activeElement!==$("solOutRead"))$("solOutRead").value=o?solFormatUnits(o.toString(),b.dec):"";
  const p=parsePx(S.px),d=p&&x?px2num(p)/pxOfRate(x)-1:null;
  $("slmEdge").textContent=d===null?"—":Math.abs(d)<0.0005?"at the market price":`${pctTxt(d)} ${d<0?"below":"above"} market`;
  const f=fundsNow();$("slmDep").textContent=f?`${sol(deposit(ORDER_SIZE,f.per)+(isSol(a.mint)&&!f.acc.exists?deposit(ATA_SIZE,f.per):0n))} SOL · refunded`:"refunded";
  $("slmInfo").innerHTML=`Filled by CoW Protocol, not guaranteed. ${isSol(a.mint)?"Your SOL is set aside as wrapped SOL in your own wallet":`Your ${esc(a.sym)} stays in your wallet`} until then.${f&&f.acc.delegate&&f.acc.delegate!==STATE&&f.acc.delegated>0n?` Another app has an approval on this ${isSol(a.mint)?"wrapped SOL":esc(a.sym)}. This order replaces it.`:""}`;
}

/* ---------- قیمت و موجودی ---------- */
function schedule(){
  clearTimeout(S.timer);const seq=++S.seq;
  const key=tin().mint+","+tout().mint;
  if(key!==S.key){S.key=key;S.px="";S.chip=0;S.mid=null;}
  S.live=null;S.noRoute=false;
  if(!S.busy&&$("solAmt").value)solSetNotice(""); // کاربر سفارشِ تازه‌ای می‌نویسد؛ پیامِ سفارشِ قبلی تا آن‌وقت می‌ماند
  paint();solUpdateSwapBtn();
  S.timer=setTimeout(()=>run(seq),420);
}
async function run(seq){
  if(!ready())return;
  readFunds();
  const a=tin().mint,b=tout().mint,amt=amtIn(),x=amt!==null?await quote(a,b,amt):await midQuote(a,b);
  if(seq!==S.seq||!S.on)return;
  if(x&&x.rate){S.mid=x.rate;S.at=Date.now();if(amt!==null)S.live={amt,rate:x.rate};}
  S.noRoute=!!(x&&x.no);
  if(S.chip!==null){const v=chipPx(S.chip);if(v)S.px=v;} // دکمه با بازار پر می‌شود؛ عددی که کاربر نوشته (chip=null) هرگز
  paint();solUpdateSwapBtn();
}
async function wallet(owner,mint,program){
  const ata=ataOf(owner,mint,program),[a,t,n,c]=await accounts([owner,ata,RENT,CLOCK]);
  return {id:owner+mint,ata,acc:tokenAcc(t),lamports:a?BigInt(a.lamports):0n,plain:!a||a.owner===SYSTEM,per:perByte(n),now:chainTime(c)};
}
async function readFunds(){
  const owner=me();if(!owner||!ready())return;
  const seq=++S.fseq,a=tin().mint,b=tout().mint;
  try{
    const [x]=await mintsOf([a,b]);if(!x)throw new Error("unreadable token");
    const f=await wallet(owner,a,x.program);
    if(seq===S.fseq&&owner===me())S.funds=f;
  }catch{if(seq===S.fseq&&S.funds&&S.funds.id!==owner+a)S.funds=null;}
  paint();solUpdateSwapBtn();
}

/* ---------- دکمه ---------- */
function sync(){ // حساب عوض شد (وصل، قطع، تعویض)
  if(!S.on||me()===S.acct)return;
  S.acct=me();S.all=null;S.fresh=kept().filter(o=>o.owner===S.acct);S.ordersErr=false;S.funds=null;held.clear();renderOrders();
  if(S.acct){loadOrders();readFunds();}
}
function button(){
  const el=$("solSwapBtn"),set=(t,on,fn)=>{el.textContent=t;el.disabled=!on;S.act=on?fn:null;};
  if(!ready())return set("Choose a token",false);
  if((solSide==="buy"?solVerdictV:solRefVerdict)==="nosell")return set("Buying is blocked: this token failed the sell-back check.",false);
  if(!me())return set(solConnectionBusy?"Approve in wallet…":"Connect wallet",!solConnectionBusy,solOpenWalletPicker);
  const amt=amtIn();if(amt===null)return set("Enter an amount",false);
  const a=tin(),b=tout(),ma=mints.get(a.mint),mb=mints.get(b.mint);
  if(ma&&ma.block)return set(`${a.sym} ${ma.block}`,false);
  if(mb&&mb.block)return set(`${b.sym} ${mb.block}`,false);
  const x=rateNow(),out=outNow();
  if(!x)return set(S.noRoute?"No market price for this pair":"Checking the market price…",false);
  if(!out)return set("Enter a price",false);
  if(edge(out,amt,x)<-WORSE_MAX)return set(`Price is ${pctTxt(edge(out,amt,x))} worse than the market`,false);
  const f=fundsNow();
  if(!f||!ma||!mb)return set("Checking your wallet…",false);
  if(S.all===null)return set(S.ordersErr?"CoW is not answering. Trying again…":"Checking your wallet…",false);
  if(!f.plain)return set("Smart wallets are not supported yet",false);
  if(f.acc.frozen)return set(`Your ${a.sym} account is frozen`,false);
  if(!isSol(a.mint)&&f.acc.amount<amt)return set(`Insufficient ${a.sym}`,false);
  if(f.lamports<needSol(f,a.mint,amt))return set(isSol(a.mint)?"Insufficient SOL":`Not enough SOL. Keep about ${sol(needSol(f,a.mint,amt))} SOL for the deposit and fee`,false);
  if(solNeedsArm())return set("Place anyway (sell-back unconfirmed)",true,()=>{solArmedMints.add(b.mint);solUpdateSwapBtn();});
  set("Place limit order",true,place);
}
// لامپورتی که باید همین حالا در کیف باشد: ودیعه‌ی سفارش، کارمزد، حداقلِ خودِ کیف، و برای SOL خودِ مبلغ و ودیعه‌ی حسابِ wSOL
function needSol(f,mint,amt){
  const base=deposit(ORDER_SIZE,f.per)+deposit(0,f.per)+FEE;
  return isSol(mint)?base+gapOf(amt,f.acc.amount,openSum(mint))+(f.acc.exists?0n:deposit(ATA_SIZE,f.per)):base;
}
function click(){const f=S.act;if(f&&!S.busy)f();}

/* ---------- تراکنش: ساخت، شبیه‌سازی، امضا، پیگیری ---------- */
const link=s=>!s?"":`<a href="https://solscan.io/tx/${esc(s)}" target="_blank" rel="noopener">View on Solscan</a>`;
const stop=(msg,kind)=>Object.assign(new Error(msg),{say:msg,kind:kind||"err"});
/* check(pre,post): حساب‌های پیش و پس از شبیه‌سازی، به ترتیبِ watch؛ فقط true یعنی همان است که صفحه گفته. جوابِ نیامده هم یعنی امضا نمی‌خواهیم.
   proof(): کار روی خودِ زنجیره انجام شده؟ کیف‌ها گاهی نمی‌گویند فرستادند یا نه، و گاهی بلاک‌هشِ تازه می‌گذارند؛ حرفِ آخر با زنجیره است. */
async function run1(owner,ixs,watch,check,proof,label){
  const api=solWalletApi,acc=solAccount;
  const bh=await solRpcCall("getLatestBlockhash",[{commitment:"confirmed"}]),v=bh&&bh.value;
  if(!v||typeof v.blockhash!=="string"||!Number.isSafeInteger(v.lastValidBlockHeight))throw stop("Solana did not answer. Nothing was sent.","warn");
  const tx=pack(owner,[...IX.budget(),...ixs],v.blockhash);
  const pre=await accounts(watch);
  let sim;
  try{sim=await solRpcCall("simulateTransaction",[solBytesToB64(tx),{encoding:"base64",sigVerify:false,replaceRecentBlockhash:true,commitment:"processed",accounts:{encoding:"base64",addresses:watch}}]);}
  catch{throw stop("The test run did not answer, so nothing was sent. Try again.","warn");}
  const s=sim&&sim.value;if(!s||s.err===undefined)throw stop("The test run did not answer, so nothing was sent. Try again.","warn");
  if(s.err){const c=solClassifySimFail(s.err,s.logs);throw stop(c.reason==="insufficient-sol"?"Not enough SOL for the deposit and network fee. Nothing was sent.":"This would fail on Solana, so nothing was sent."+(c.code?" Code: "+c.code:""));}
  let good=false;try{good=Array.isArray(s.accounts)&&s.accounts.length===watch.length&&check(pre,s.accounts)===true;}catch{}
  if(!good)throw stop("The test run did not do what this page expected, so nothing was sent.");
  if(solAccount!==acc||solWalletApi!==api||me()!==owner)throw stop("The wallet changed. Nothing was sent.","warn");
  $("solSwapBtn").textContent="Confirm in wallet…";
  const f=api.features,arg={account:acc,transaction:tx,chain:"solana:mainnet"},late=()=>{loadOrders();solRefreshBalances();};
  let sig=null;
  if(f["solana:signAndSendTransaction"]){
    let row=null;
    try{row=(await solWatchWallet(f["solana:signAndSendTransaction"].signAndSendTransaction(arg),late)||[])[0];}
    catch(e){if(isUserRejection(e)||e&&e.walletHung)throw e;} // شاید پخش شده؛ هرگز امضای جایگزین نمی‌گیریم، از زنجیره می‌پرسیم
    if(row&&row.signature)sig=enc(row.signature);
  }else{
    const row=(await solWatchWallet(f["solana:signTransaction"].signTransaction(arg),()=>{})||[])[0],signed=row&&row.signedTransaction;
    if(!signed)throw stop("Your wallet returned nothing. Nothing was sent.","warn");
    if(signed.length!==tx.length||!same([...signed.slice(65)],[...tx.slice(65)]))throw stop("Your wallet changed the transaction, so nothing was sent.");
    try{await solRpcCall("sendTransaction",[solBytesToB64(signed),{encoding:"base64",skipPreflight:false,maxRetries:5,preflightCommitment:"confirmed"}]);}
    catch(e){if(!solSendUnknown(e))throw stop(/blockhash/i.test(e&&e.rpcDetail&&e.rpcDetail.err||"")?"This took too long to confirm. Nothing was sent. Press again.":"Solana refused the transaction. Nothing was sent.","warn");}
    sig=enc(signed.slice(1,65));
  }
  $("solSwapBtn").textContent=label;
  solSetNotice(sig?note("ok",`Sent. Waiting for Solana to confirm. ${link(sig)}`):note("warn","<b>Your wallet did not say if it sent this.</b> Checking on Solana, up to a minute…"));
  const out=await settled(sig,v.lastValidBlockHeight,proof);
  held.delete(watch[1]); // موجودیِ خوانده‌شده مالِ پیش از این تراکنش است؛ تا خواندنِ بعدی «نمی‌دانیم»، نه «پولش نیست»
  return {sig,out};
}
// "ok" | "failed" | "expired" = دیگر هرگز نمی‌نشیند | null = هنوز معلوم نیست
async function settled(sig,lastValid,proof){
  const t0=Date.now(),one=async()=>{
    if(!sig)return await proof()?"ok":null;
    const st=await solRpcCall("getSignatureStatuses",[[sig],{searchTransactionHistory:true}]),x=st&&st.value&&st.value[0];
    return x&&x.err?"failed":x&&(x.confirmationStatus==="confirmed"||x.confirmationStatus==="finalized")?"ok":null;
  };
  while(Date.now()-t0<T.wait){
    await sleep(T.step);
    try{
      const x=await one();if(x)return x;
      if(Date.now()-t0>T.expire){
        const ep=await solRpcCall("getEpochInfo",[]);
        if(ep&&Number(ep.blockHeight)>lastValid)return await one()||(await proof()?"ok":"expired");
      }
    }catch{/* یک خواندنِ ناموفق شکستِ تراکنش نیست */}
  }
  try{return await proof()?"ok":null;}catch{return null;}
}
const T={wait:120000,step:2000,expire:25000};
async function step(fn){
  if(S.busy||solSwapBusy||!solAccount||!solWalletApi)return;
  S.busy=true;solSwapBusy=true;$("solSwapBtn").disabled=true;renderOrders();
  try{await fn();}
  catch(e){
    solSetNotice(isUserRejection(e)?note("warn","<b>Cancelled in your wallet.</b> Nothing changed.")
      :e&&e.walletHung?note("warn","<b>Your wallet did not answer.</b> If a request is still open there, reject it. Then look at your orders below.")
      :note(e&&e.kind||"warn","<b>"+esc(e&&e.say||"Something did not answer. Nothing was sent.")+"</b>"));
  }finally{S.busy=false;solSwapBusy=false;renderOrders();solUpdateSwapBtn();solRefreshBalances();readFunds();loadOrders();}
}
/* چکِ مشترکِ پول: کیف (لامپورت) بیش از سقفِ گفته‌شده کم نشود و حسابِ توکن دقیقاً همان مقدار و نماینده را داشته باشد */
function fair(pre,post,maxDrop,want){
  const l=v=>v?BigInt(v.lamports):0n;
  if(l(pre[0])-l(post[0])>maxDrop)return false;
  if(!want)return true;
  const t=tokenAcc(post[1]);
  return t.amount>=want.min&&t.delegate===STATE&&t.delegated===want.allow;
}
const place=()=>step(async()=>{
  const owner=me(),a=tin(),b=tout(),amt=amtIn(),out=outNow(),px=S.px,days=S.days,buy=cost();
  $("solSwapBtn").textContent="Preparing the order…";
  /* سند باید پیش از سفارش ثبت باشد: CoW سفارشی را که سندش را نمی‌شناسد رد می‌کند، آن هم بعد از پرداختِ کارمزد */
  if(!S.doc){
    const x=await cow("app_data/"+APP_HASH,{method:"PUT",body:JSON.stringify({fullAppData:APP_DATA})});
    if(!x.ok)throw stop("CoW did not answer. Nothing was sent. Try again in a moment.","warn");
    S.doc=true;
  }
  if(!await loadOrders())throw stop("CoW did not answer. Nothing was sent. Try again in a moment.","warn"); // جمعِ سفارش‌های باز باید تازه باشد
  const [ma,mb]=await mintsOf([a.mint,b.mint]);if(!ma||!mb||ma.block||mb.block)throw stop("The token could not be checked. Nothing was sent.","warn");
  const f=await wallet(owner,a.mint,ma.program),open=openSum(a.mint),allow=amt+open,gap=isSol(a.mint)?gapOf(amt,f.acc.amount,open):0n;
  if(f.lamports<needSol(f,a.mint,amt)||!isSol(a.mint)&&f.acc.amount<amt)throw stop("Your balance changed. Nothing was sent.","warn");
  const o={owner,sellAcc:f.ata,sellMint:a.mint,buyAcc:isSol(b.mint)?owner:ataOf(owner,b.mint,mb.program),buyMint:isSol(b.mint)?SYSTEM:b.mint,sell:amt,buy:out,validTo:f.now+days*DAY};
  const intent=intentBytes(o),uid=uidOf(o),slot=orderPda(uid);
  const ixs=[...(gap?IX.wrap(owner,f.ata,gap):[]),...(f.acc.delegate===STATE&&f.acc.delegated===allow?[]:[IX.approve(owner,f.ata,ma.program,allow)]),IX.create(owner,uid,intent)];
  const drop=gap+deposit(ORDER_SIZE,f.per)+(gap&&!f.acc.exists?deposit(ATA_SIZE,f.per):0n)+FEE;
  const t=await run1(owner,ixs,[owner,f.ata,slot],(pre,post)=>{
    const p=post[2],d=p&&p.owner===PROGRAM?bytesOf(p):null;
    return pre[2]===null&&!!d&&d.length===ORDER_SIZE&&d[2]===0&&same(d.slice(51),intent)&&fair(pre,post,drop,{min:f.acc.amount+gap,allow});
  },async()=>(await accounts([slot]))[0]!==null,"Placing the order…"),done=t.out;
  const row={uid,owner,sellToken:a.mint,buyToken:o.buyMint,sellTokenAccount:f.ata,sellAmount:String(amt),buyAmount:String(out),validTo:o.validTo,appData:APP_HASH,status:"open",executedSellAmount:"0",executedBuyAmount:"0",at:Date.now()};
  if(done==="ok"){
    learn(a.mint,a.sym,a.dec);learn(b.mint,b.sym,b.dec);
    S.fresh=[row,...S.fresh.filter(x=>x.uid!==uid)];keep();flag();
    $("solAmt").value="";$("solOutRead").value="";const c=$("solAmtClear");if(c)c.hidden=true;
    solSetNotice(note("ok",`<b>Order placed.</b> ${buy?"Buy":"Sell"} ${esc((buy?b:a).sym)} at ${esc(px)}. It fills if the market gets there in ${days} day${days>1?"s":""}. ${link(t.sig)}`));
    paint();
  }else if(done==="failed")solSetNotice(note("err",`<b>The order was not placed.</b> The transaction failed on Solana and only the network fee was paid. ${link(t.sig)}`));
  else if(done==="expired")solSetNotice(note("warn","<b>The order was not placed.</b> The transaction expired before it landed. Nothing moved. Press again."));
  else solSetNotice(note("warn",`<b>Still unknown.</b> Look at your orders below before you try again. ${link(t.sig)}`));
});
const byUid=uid=>rows().find(o=>o.uid===uid);
/* SOLِ کنارگذاشته که سفارشِ بازی لازمش ندارد دوباره SOL شود. سولانا «بخشی از wSOL» را پس نمی‌دهد، پس حساب بسته و فقط سهمِ سفارش‌های باز
   دوباره کنار گذاشته می‌شود؛ freed همان قول را در نتیجه‌ی شبیه‌سازی می‌سنجد. */
const release=(owner,ata,keep)=>[IX.close(owner,ata),...(keep?[...IX.wrap(owner,ata,keep),IX.approve(owner,ata,TOKEN,keep)]:[])];
function freed(v,keep){if(!keep)return v===null||BigInt(v.lamports)===0n;const x=tokenAcc(v);return x.amount===keep&&x.delegate===STATE&&x.delegated===keep;}
const dead=v=>v===null||BigInt(v.lamports)===0n||v.owner===PROGRAM&&bytesOf(v)[2]===1; // حسابِ سفارش بسته یا لغوشده
const cancel=uid=>step(async()=>{
  const o=byUid(uid),owner=me();if(!o)return;
  const mint=o.sellToken,slot=orderPda(uid);
  const [m]=await mintsOf([mint]);if(!m)throw stop("The token could not be read. Nothing was sent.","warn");
  if(!await loadOrders())throw stop("CoW did not answer, so your other orders are unknown. Nothing was sent. Try again in a moment.","warn");
  const f=await wallet(owner,mint,m.program),[v]=await accounts([slot]);
  if(v===null)throw stop("This order is no longer open on Solana. The list will catch up.","warn");
  const d=v.owner===PROGRAM?bytesOf(v):[];if(d.length!==ORDER_SIZE)throw stop("The order could not be read. Nothing was sent.","warn");
  // پولِ همین سفارش همان‌جا آزاد می‌شود؛ برای توکن‌های دیگر، اجازه به جمعِ سفارش‌های بازِ دیگر برمی‌گردد
  const paidByMe=enc(d.slice(19,51))===owner,keepFor=openOf(mint).filter(x=>x.uid!==uid).reduce((s,x)=>s+rest(x),0n);
  const free=isSol(mint)&&f.acc.exists&&f.acc.amount>keepFor,ours=f.acc.delegate===STATE;
  const ixs=[IX.cancel(owner,uid),...(paidByMe?[IX.reclaim(owner,uid)]:[]),
    ...(free?release(owner,f.ata,keepFor):ours&&f.acc.delegated!==keepFor?[keepFor?IX.approve(owner,f.ata,m.program,keepFor):IX.revoke(owner,f.ata,m.program)]:[])];
  const t=await run1(owner,ixs,[owner,f.ata,slot],(pre,post)=>{
    if(!dead(post[2])||!fair(pre,post,FEE))return false;
    if(free)return freed(post[1],keepFor);
    const x=tokenAcc(post[1]);return x.amount===f.acc.amount&&(!ours||(keepFor?x.delegate===STATE&&x.delegated===keepFor:x.delegate===null));
  },async()=>dead((await accounts([slot]))[0]),"Cancelling…");
  if(t.out==="ok"){
    S.fresh=S.fresh.filter(x=>x.uid!==uid);keep();if(S.all)S.all=S.all.map(x=>x.uid===uid?{...x,status:"cancelled"}:x);S.gone.add(uid);flag();
    solSetNotice(note("ok",`<b>Order cancelled.</b>${free?" Its SOL is back in your wallet.":""} ${link(t.sig)}`));
  }else solSetNotice(note("warn",(t.out===null?"<b>Still unknown.</b> The list below shows what happened. ":"<b>Not cancelled.</b> The order is still open. ")+link(t.sig)));
});
S.gone=new Set(); // لغوشده روی زنجیره که فهرستِ CoW هنوز «open» می‌گوید
/* سواپِ SOL حسابِ wSOL را می‌بندد و اجازه‌ی تازه‌ی یک برنامه‌ی دیگر جای اجازه‌ی CoW را می‌گیرد؛ سفارش می‌ماند ولی پر نمی‌شود. این هر دو را برمی‌گرداند */
const refund=uid=>step(async()=>{
  const o=byUid(uid),owner=me();if(!o)return;
  const mint=o.sellToken,[m]=await mintsOf([mint]);if(!m)throw stop("The token could not be read. Nothing was sent.","warn");
  if(!await loadOrders())throw stop("CoW did not answer. Nothing was sent. Try again in a moment.","warn");
  const f=await wallet(owner,mint,m.program),allow=openSum(mint);
  if(!allow)throw stop("This order is no longer open.","warn");
  const gap=isSol(mint)&&f.acc.amount<allow?allow-f.acc.amount:0n;
  if(!isSol(mint)&&!f.acc.exists)throw stop("Your wallet no longer holds this token.","warn");
  if(f.lamports<gap+(f.acc.exists?0n:deposit(ATA_SIZE,f.per))+deposit(0,f.per)+FEE)throw stop(`Not enough SOL. This needs ${sol(gap)} SOL again.`,"warn");
  const drop=gap+(gap&&!f.acc.exists?deposit(ATA_SIZE,f.per):0n)+FEE;
  const t=await run1(owner,[...(gap?IX.wrap(owner,f.ata,gap):[]),IX.approve(owner,f.ata,m.program,allow)],[owner,f.ata],(pre,post)=>fair(pre,post,drop,{min:f.acc.amount+gap,allow}),
    async()=>{const x=(await wallet(owner,mint,m.program)).acc;return x.delegate===STATE&&x.delegated===allow&&x.amount>=f.acc.amount+gap;},"Funding the order…");
  solSetNotice(t.out==="ok"?note("ok",(f.acc.amount+gap<allow?"<b>Approved again.</b> Your wallet still has less than your open orders need. ":"<b>Done.</b> The order can fill again. ")+link(t.sig)):note("warn",(t.out===null?"<b>Still unknown.</b> The list below shows what happened. ":"<b>Nothing changed.</b> ")+link(t.sig)));
});

/* سفارشی که منقضی یا پر شده SOLِ کنارگذاشته‌اش را خودش پس نمی‌دهد؛ فهرست این را می‌گوید و یک دکمه دارد */
function spare(){ // لامپورتِ پس‌گرفتنی: مازادِ سفارش‌های باز؛ و اگر هیچ سفارشی حساب را لازم ندارد، همه با ودیعه‌اش
  const h=held.get(wsolOf()),keep=openSum(SOL_MINT_ADDR);if(!h||!h.exists||S.all===null)return 0n;
  if(keep)return h.amount>keep?h.amount-keep:0n;
  return h.amount||rows().some(o=>isSol(o.sellToken))?h.lamports:0n;
}
const unwrap=()=>step(async()=>{
  const owner=me();if(!await loadOrders())throw stop("CoW did not answer, so your open orders are unknown. Nothing was sent. Try again in a moment.","warn");
  const f=await wallet(owner,SOL_MINT_ADDR,TOKEN),keep=openSum(SOL_MINT_ADDR);if(!f.acc.exists||keep&&f.acc.amount<=keep)throw stop("There is nothing left to unwrap.","warn");
  const t=await run1(owner,release(owner,f.ata,keep),[owner,f.ata],(pre,post)=>fair(pre,post,FEE)&&freed(post[1],keep),async()=>freed((await accounts([f.ata]))[0],keep),"Unwrapping…");
  solSetNotice(t.out==="ok"?note("ok","<b>Unwrapped.</b> The SOL is back in your wallet. "+link(t.sig)):note("warn",(t.out===null?"<b>Still unknown.</b> The list below shows what happened. ":"<b>Nothing changed.</b> ")+link(t.sig)));
});

/* ---------- فهرستِ سفارش‌ها ---------- */
const meta=new Map(),SYM="zaexa.solsym.v1";
function learn(mint,sym,d){ // نامِ توکن را همین مرورگر به خاطر می‌سپارد تا فهرست بعداً بی‌درخواست خوانده شود
  if(!mint||!sym||sym==="—"||sym==="Unknown"||isSol(mint)||mint===SYSTEM||!Number.isInteger(d))return;
  meta.set(mint,{sym:String(sym).slice(0,16),dec:d});
  try{const j=JSON.parse(localStorage.getItem(SYM)||"{}");j[mint]=[String(sym).slice(0,16),d];const k=Object.keys(j);while(k.length>40)delete j[k.shift()];localStorage.setItem(SYM,JSON.stringify(j));}catch{}
}
const tok=m=>isSol(m)||m===SYSTEM?{sym:"SOL",dec:9}:meta.get(m)||null;
async function tokensFor(list){
  const need=[...new Set(list.flatMap(o=>[o.sellToken,o.buyToken]))].filter(m=>!tok(m));if(!need.length)return;
  let saved={};try{saved=JSON.parse(localStorage.getItem(SYM)||"{}")||{};}catch{}
  const info=await mintsOf(need),blank=[];
  need.forEach((m,i)=>{
    if(!info[i])return;
    const k=solKnownToken(m),s=k&&k.symbol||(Array.isArray(saved[m])&&typeof saved[m][0]==="string"?saved[m][0].slice(0,16):"");
    if(s)meta.set(m,{sym:s,dec:info[i].dec});else blank.push([m,info[i].dec]);
  });
  if(!blank.length)return;
  let g={};try{g=await fetchSolMetaMulti(blank.map(x=>x[0]));}catch{}
  for(const [m,d] of blank){const s=g[m]&&typeof g[m].symbol==="string"?g[m].symbol:"";if(s)learn(m,s,d);else meta.set(m,{sym:shortAddr(m),dec:d,tmp:true});}
}
const held=new Map(); // حسابِ فروش → موجودی و نماینده، برای سفارش‌های باز؛ و همیشه حسابِ wSOL
const wsolOf=()=>ataOf(me(),SOL_MINT_ADDR,TOKEN);
async function heldFor(list){
  const k=[...new Set([wsolOf(),...list.filter(o=>o.status==="open").map(o=>o.sellTokenAccount)])].filter(Boolean).slice(0,32);
  const v=await accounts(k);k.forEach((a,i)=>{try{held.set(a,{...tokenAcc(v[i]),lamports:v[i]?BigInt(v[i].lamports):0n});}catch{held.delete(a);}});
}
// فهرستِ CoW، به‌علاوه‌ی سفارشی که همین حالا روی زنجیره نشسته و CoW هنوز نمی‌گوید
const rows=()=>{const l=mine();return [...S.fresh.filter(o=>!l.some(x=>x.uid===o.uid)),...l];};
const kept=()=>{try{const j=JSON.parse(localStorage.getItem(KEEP)||"[]");return Array.isArray(j)?j.filter(o=>o&&/^0x[0-9a-f]{64}$/.test(o.uid)&&/^\d+$/.test(o.sellAmount)&&/^\d+$/.test(o.buyAmount)&&o.validTo*1000>Date.now()):[];}catch{return [];}};
function keep(){try{localStorage.setItem(KEEP,JSON.stringify([...S.fresh,...kept().filter(o=>o.owner!==me())].slice(0,20)));}catch{}}
function flag(){ // until = پایانِ آخرین سفارشِ باز؛ ۱ = سفارشِ بازی نیست ولی SOL هنوز کنار است
  const o=rows().filter(x=>x.status==="open"&&isSol(x.sellToken)),until=o.length?Math.max(...o.map(x=>x.validTo)):(held.get(wsolOf())||{}).amount&&rows().some(x=>isSol(x.sellToken))?1:0;
  try{if(until)localStorage.setItem(FLAG,JSON.stringify({a:me(),until}));else if(S.all!==null){const j=JSON.parse(localStorage.getItem(FLAG)||"null");if(j&&j.a===me())localStorage.removeItem(FLAG);}}catch{}
}
async function loadOrders(){ // true = فهرست تازه است
  const owner=me();if(!owner)return false;
  const q=++S.oseq,x=await cow(`account/${owner}/orders?offset=0&limit=1000`); // ۱۰۰۰ = سقفِ خودِ CoW؛ سفارشِ بازی که از فهرست جا بماند در جمعِ اجازه هم نمی‌آید
  if(owner!==me())return false;
  if(!x.ok||!Array.isArray(x.body)){if(q===S.oseq){S.ordersErr=true;renderOrders();solUpdateSwapBtn();}return false;}
  const l=x.body.filter(o=>o&&typeof o.uid==="string"&&/^\d+$/.test(String(o.sellAmount))&&/^\d+$/.test(String(o.buyAmount))).map(o=>o.status==="open"&&S.gone.has(o.uid)?{...o,status:"cancelled"}:o);
  if(q!==S.oseq)return true; // خواندنِ تازه‌تری در راه است؛ آن می‌نویسد
  const was=S.all;S.all=l;S.ordersErr=false;const n=S.fresh.length;S.fresh=S.fresh.filter(o=>!l.some(y=>y.uid===o.uid)&&o.validTo*1000>Date.now());if(S.fresh.length!==n)keep();
  const shown=rows();
  try{await tokensFor(shown);}catch{}try{await heldFor(shown);}catch{held.clear();}
  if(owner!==me())return false;
  if(was)for(const o of mine()){const p=was.find(y=>y.uid===o.uid);if(p&&p.status==="open"&&o.status==="fulfilled"&&S.on){
    const t=tok(o.buyToken);solSetNotice(note("ok",`<b>Limit order filled.</b> You received ${t?`${esc(solFmtAmount(o.executedBuyAmount,t.dec))} ${esc(t.sym)}`:"your tokens"}.`));solRefreshBalances();}}
  flag();renderOrders();solUpdateSwapBtn();
  return true;
}
const STATUS={fulfilled:["Filled","done"],cancelled:["Cancelled",""],expired:["Expired",""],open:["Open",""]};
function row(o){
  const a=tok(o.sellToken),b=tok(o.buyToken),open=o.status==="open",[txt,cls]=STATUS[o.status]||[String(o.status),""];
  const h=open?held.get(o.sellTokenAccount):null,n=rest(o),short=h&&h.amount<n,lost=h&&(h.delegate!==STATE||h.delegated<n),dis=S.busy?" disabled":"";
  const fix=lost||short&&isSol(o.sellToken);
  const side=`<div class="limR"><span class="limSt ${cls}">${esc(txt)}</span>${fix?`<button type="button" class="limFix" data-uid="${esc(o.uid)}"${dis}>${isSol(o.sellToken)?"Fund again":"Approve again"}</button>`:""}${open?`<button type="button" class="limX" data-uid="${esc(o.uid)}"${dis}>Cancel</button>`:""}</div>`;
  const head=t=>`<div class="limT"><a href="${EXPLORER+esc(o.uid)}" target="_blank" rel="noopener" title="Open on CoW Explorer">${t}</a></div>`;
  if(!a||!b)return `<div class="limRow"><div class="limL">${head("Limit order")}<div class="limS">The token details could not be read just now.</div></div>${side}</div>`;
  const c=isBuy(o.sellToken,o.buyToken===SYSTEM?SOL_MINT_ADDR:o.buyToken),done=o.status==="fulfilled",es=BigInt(o.executedSellAmount||0),eb=BigInt(o.executedBuyAmount||0);
  const s=done&&es>0n?es:BigInt(o.sellAmount),g=done&&eb>0n?eb:BigInt(o.buyAmount),p=pxFor(s,g,c,a.dec,b.dec);
  const warn=!h?"":short?isSol(o.sellToken)?"Its SOL is no longer set aside, so it cannot fill now. A swap with SOL does that.":`Your wallet has less than ${esc(solFmtAmount(n.toString(),a.dec))} ${esc(a.sym)}, so it cannot fill now.`
    :lost?"Another approval replaced this one, so it cannot fill now.":"",late=open&&o.at&&Date.now()-o.at>90000?"CoW has not listed this order yet. You can still cancel it.":"";
  return `<div class="limRow"><div class="limL">${head(`${c?"Buy":"Sell"} ${esc((c?b:a).sym)} at ${p?show(px2num(p)):"—"} ${esc((c?a:b).sym)}`)}
    <div class="limS">${esc(solFmtAmount(s.toString(),a.dec))} ${esc(a.sym)} → ${done?"":"at least "}${esc(solFmtAmount(g.toString(),b.dec))} ${esc(b.sym)}${open?" · "+left(o.validTo-Date.now()/1000):""}</div>
    ${warn||late?`<div class="limS warn">${warn||late}</div>`:""}</div>${side}</div>`;
}
function renderOrders(){
  if(!S.built)return;
  const l=rows(),open=l.filter(o=>o.status==="open"),old=l.filter(o=>o.status!=="open"),n=me()?spare():0n;
  const back=!n?"":`<div class="limRow"><div class="limL"><div class="limT">${sol(n)} SOL to take back</div><div class="limS">It is set aside as wrapped SOL in your own wallet, and no open order needs it.</div></div><div class="limR"><button type="button" class="limFix" data-uid="wsol"${S.busy?" disabled":""}>Unwrap</button></div></div>`;
  S.box.querySelector("#slmCount").textContent=S.all?open.length+" open":"";
  const h=!me()?'<div class="empty">Connect your wallet to see your limit orders.</div>'
    :(S.all===null||S.ordersErr)&&!l.length?`<div class="empty">${S.ordersErr?"Your orders could not be loaded. Trying again…":'<span class="spin"></span>Loading your orders…'}</div>`
    :!l.length?back||'<div class="empty">No limit orders yet.</div>'
    :back+open.concat(old.slice(0,8)).map(row).join("")+(S.ordersErr?'<div class="limRow"><div class="limS warn">Could not refresh just now. This list may be out of date.</div></div>':"");
  if(S.html!==h)list().innerHTML=S.html=h;
  try{poolsFitSoon();}catch{}
}
function tick(){
  if(!S.on||document.hidden||view!=="swap"||S.busy)return;
  if(me()&&(S.all===null||S.ordersErr||rows().some(o=>o.status==="open")))loadOrders();
  if(me()&&!fundsNow())readFunds();
  if(ready()&&Date.now()-S.midAt>MID_TTL){S.midAt=Date.now();run(S.seq);}
}

/* ---------- روشن و خاموش ---------- */
function toggle(on){
  if(on&&(activeChain!=="solana"||tokenPage))on=false;
  if(on===S.on)return;
  build();S.on=on;
  S.card.classList.toggle("lim",on);
  const slot=$("appSolPoolsSlot");slot.classList.toggle("slm",on); // نه «lim»: خودِ جایگاه هم کلاسِ swapPoolsCard دارد
  if(on)slot.insertBefore(S.box,slot.firstChild);else S.box.remove();
  document.querySelectorAll('#appSolHero .mTabs [data-mtab="pools"]').forEach(b=>{b.textContent=on?"Orders":"Every pool";});
  clearInterval(S.tick);clearTimeout(S.timer);++S.seq;solSetNotice("");solMode="exactIn";
  if(on){S.key="";S.acct=undefined;S.midAt=Date.now();S.tick=setInterval(tick,POLL);renderOrders();sync();}
  else{$("solBotLabel").textContent="You receive";S.live=null;}
  try{sessionStorage.setItem("zaexa.mode.v1",on?"limit":"swap");}catch{}
  solScheduleQuote();
}
// کاربر «چقدر می‌خواهم بگیرم» را نوشت: قیمت می‌ماند و مبلغِ پرداختی از آن درمی‌آید
function fromOut(){
  solMode="exactIn";
  const b=tout(),a=tin(),o=ready()?solAmountRaw(ungroup($("solOutRead").value.trim()),b.dec):null,p=parsePx(S.px);
  if(!ready()||!p)return void solUpdateSwapBtn();
  let v="";
  if(o){const st=10n**BigInt(Math.max(0,a.dec-8)),i=inFor(o,p,cost(),a.dec,b.dec);v=solFormatUnits(((i+st-1n)/st*st).toString(),a.dec);}
  $("solAmt").value=v;const c=$("solAmtClear");if(c)c.hidden=!v;
  solScheduleQuote();
}
window.ZxSolLimit={on:()=>S.on,toggle,schedule,sync,paint,button,click,fromOut,
  test:{dec,enc,onCurve,ataOf,orderPda,pda,intentBytes,uidOf,pack,IX,mintInfo,tokenAcc,perByte,deposit,gapOf,hexOf,SEED,PROGRAM,STATE,FEE,state:S,times:T,poll:loadOrders}};
})();
