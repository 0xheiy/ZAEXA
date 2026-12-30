/* =====================================================================
   web/limit.<hash>.js — سفارشِ لیمیت در همان کارتِ سواپ (Base و Robinhood Chain)
   =====================================================================
   از کجا می‌آید: CoW Protocol. کاربر یک سفارش را امضا می‌کند (EIP-712، بی‌گس)؛ پول در کیفِ خودش می‌ماند و
   رقابتِ حل‌کننده‌های CoW وقتی قیمت برسد آن را پر می‌کند. نه قراردادِ ما درگیر است، نه سرورِ ما.
   صفحه فقط با اولین کلیک روی Limit این فایل را می‌خواند؛ متغیرهای صفحه (tokenIn، account، CHAIN، …) همان‌اند.
   قاعده‌ها:
     • «نمی‌دانم» هرگز «نه» یا صفر نیست: قیمتِ بازارِ نامعلوم یعنی سفارش قفل است، نه آزاد.
     • قیمتی که بیش از ۳٪ به ضررِ کاربر باشد ثبت نمی‌شود — تقریباً همیشه یک رقمِ اشتباه است.
     • ارسالِ دوباره‌ی همان سفارشِ امضاشده بی‌خطر است (CoW با DuplicatedOrder ردش می‌کند)؛ ولی هیچ امضای دومی خودکار گرفته نمی‌شود.
     • approve برای Vault Relayerِ CoW است و فقط به‌اندازه‌ی سفارش‌های بازِ همین توکن. */
(function(){
"use strict";
const NET={8453:"base",4663:"robinhood"},API="https://api.cow.fi/",EXPLORER="https://explorer.cow.fi/";
const SETTLEMENT="0x9008D19f58AAbD9eD0D60971565AA8510560ab41",RELAYER="0xC92E8bdf79f0507f65a392b0ab4667716BFE0110";
const BUY_ETH="0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"; // خریدِ اترِ بومی؛ فروشِ بومی را CoW نمی‌پذیرد (WETH لازم است)
const APP_DATA='{"appCode":"Zaexa","metadata":{"orderClass":{"orderClass":"limit"}},"version":"1.16.0"}';
const APP_HASH="0x9efb237f6fa67a3f1738480a7f7ba2396f592e84c626d63f06ac75c74c9a3d82"; // keccak256(APP_DATA)
const ONE=10n**30n,DAY=86400,WORSE_MAX=0.03,MID_TTL=45000,RATE_TTL=300000,POLL=20000;
const ORDER_TYPES=[["sellToken","address"],["buyToken","address"],["receiver","address"],["sellAmount","uint256"],["buyAmount","uint256"],["validTo","uint32"],
  ["appData","bytes32"],["feeAmount","uint256"],["kind","string"],["partiallyFillable","bool"],["sellTokenBalance","string"],["buyTokenBalance","string"]];
const DOMAIN_TYPES=[["name","string"],["version","string"],["chainId","uint256"],["verifyingContract","address"]];
const low=a=>String(a||"").toLowerCase(),fields=a=>a.map(([name,type])=>({name,type}));

/* ---------- حسابِ قیمت؛ همه BigInt، قیمت با ۳۰ رقمِ اعشار ---------- */
function parsePx(s){
  s=String(s==null?"":s).trim();
  if(!/^(\d+\.?\d*|\.\d+)$/.test(s))return null;
  const [i,f=""]=s.split(".");
  const v=BigInt(i||"0")*ONE+BigInt((f+"0".repeat(30)).slice(0,30));
  return v>0n?v:null;
}
// عددِ ساده، بی‌نماد علمی و بی‌جداکننده، با حداقل شش رقمِ معنی‌دار
function plain(x,sig){
  if(!Number.isFinite(x)||x<=0)return "";
  const d=Math.min(30,Math.max(0,(sig||6)-1-Math.floor(Math.log10(x))));
  const s=x.toFixed(d);
  return s.includes(".")?s.replace(/\.?0+$/,""):s;
}
const show=x=>{const s=plain(x);return s?s.replace(/^\d+/,m=>m.replace(/\B(?=(\d{3})+$)/g,",")):"—";};
/* cost = قیمت یعنی «چند واحدِ پرداختی برای یک واحدِ دریافتی» (خریدن)؛ وگرنه «چند واحدِ دریافتی برای یک واحدِ پرداختی» (فروختن) */
function outFor(inAtoms,px,cost,dIn,dOut){
  const a=10n**BigInt(dIn),b=10n**BigInt(dOut);
  return cost?(inAtoms*b*ONE)/(px*a):(inAtoms*px*b)/(ONE*a);
}
// وارونِ همان: برای رسیدن به این مقدار چقدر باید پرداخت؛ رو به بالا، تا سفارش کمتر از خواسته‌ی کاربر نشود
function inFor(outAtoms,px,cost,dIn,dOut){
  const a=10n**BigInt(dIn),b=10n**BigInt(dOut),up=(n,d)=>(n+d-1n)/d;
  return cost?up(outAtoms*px*a,ONE*b):up(outAtoms*ONE*a,px*b);
}
function pxFor(inAtoms,outAtoms,cost,dIn,dOut){
  const a=10n**BigInt(dIn),b=10n**BigInt(dOut);
  if(inAtoms<=0n||outAtoms<=0n)return null;
  return cost?(inAtoms*b*ONE)/(outAtoms*a):(outAtoms*a*ONE)/(inAtoms*b);
}
const px2num=p=>Number(p)/1e30;
// پول‌تر = واحدِ قیمت: استیبل، بعد اتر، بعد بقیه. پرداختِ توکنِ پول‌تر یعنی خریدن
const rank=t=>t.stable?2:(t.native||low(t.address)===low(WETH_ADDR))?1:0;
const isBuy=(a,b)=>rank(a)>=rank(b);
// نسبتِ کاربر به بازار، از دیدِ خودش: مثبت = بهتر از بازار می‌خواهد (باید صبر کند)، منفی = به ضررش
const edge=(outAtoms,inAtoms,rate)=>Number(outAtoms)/Number(inAtoms)/rate-1;

/* ---------- پیام‌های EIP-712 ---------- */
const domain=chainId=>({name:"Gnosis Protocol",version:"v2",chainId,verifyingContract:SETTLEMENT});
function orderOf(o){
  return {sellToken:o.sellToken,buyToken:o.buyToken,receiver:o.owner,sellAmount:String(o.sellAmount),buyAmount:String(o.buyAmount),validTo:o.validTo,
    appData:APP_HASH,feeAmount:"0",kind:"sell",partiallyFillable:false,sellTokenBalance:"erc20",buyTokenBalance:"erc20"};
}
const typedOrder=(chainId,order)=>({types:{EIP712Domain:fields(DOMAIN_TYPES),Order:fields(ORDER_TYPES)},primaryType:"Order",domain:domain(chainId),message:order});
const typedCancel=(chainId,uids)=>({types:{EIP712Domain:fields(DOMAIN_TYPES),OrderCancellations:fields([["orderUids","bytes[]"]])},primaryType:"OrderCancellations",domain:domain(chainId),message:{orderUids:uids}});
// بعضی کیف‌ها v را ۰/۱ می‌دهند؛ هر چیزی جز ۶۵ بایت امضای کیفِ قراردادی است
function normSig(s){
  if(!/^0x[0-9a-fA-F]{130}$/.test(String(s)))return null;
  const v=parseInt(s.slice(130),16);
  return v>=27?s:s.slice(0,130)+(v+27).toString(16);
}

/* ---------- سرویسِ CoW ---------- */
async function cow(path,init,ms){
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),ms||12000);
  try{
    const r=await fetch(API+NET[CHAIN.id]+"/api/v1/"+path,{...init,signal:ac.signal,credentials:"omit",referrerPolicy:"no-referrer",
      headers:init&&init.body?{"content-type":"application/json"}:undefined});
    let body=null;try{body=await r.json();}catch{}
    return {ok:r.ok,status:r.status,body,type:body&&body.errorType||""};
  }catch{return {ok:false,status:0,body:null,type:""};} // ۰ = جوابی نیامد
  finally{clearTimeout(t);}
}
/* قیمتِ هر توکن به wei بر واحدِ خامِ توکن. {p} | {no:true} = CoW مسیری ندارد | null = نامعلوم */
const mids=new Map();
async function mid(t){
  const a=low(routable(t).address);
  if(a===low(WETH_ADDR))return {p:1};
  const k=CHAIN.id+a,h=mids.get(k);
  if(h&&Date.now()-h.at<MID_TTL)return h.v;
  const r=await cow("token/"+routable(t).address+"/native_price");
  const v=r.ok&&r.body&&r.body.price>0?{p:Number(r.body.price)}:(r.type==="NoLiquidity"||r.type==="UnsupportedToken")?{no:true}:null;
  if(v)mids.set(k,{at:Date.now(),v});
  return v;
}
const REFUSED={
  InsufficientBalance:s=>`There is not enough ${s} in your wallet for this order.`,
  InsufficientAllowance:s=>`CoW has not seen your ${s} approval yet. Wait a few seconds and press again.`,
  UnsupportedToken:s=>`CoW does not support this token.`,
  TransferSimulationFailed:s=>`A test transfer of ${s} failed. The token may block or tax transfers.`,
  TooManyLimitOrders:()=>"You have the most open orders CoW allows. Cancel one first.",
  InsufficientValidTo:()=>"The expiry was refused. Check the clock on this device.",
  ExcessiveValidTo:()=>"The expiry was refused. Check the clock on this device.",
};
for(const k of ["InvalidSignature","WrongOwner","InvalidEip1271Signature"])REFUSED[k]=()=>"CoW could not match the signature to your wallet. Smart contract wallets are not supported here yet.";

/* ---------- وضعیت ---------- */
const S={on:false,built:false,key:"",px:"",chip:0,days:7,seq:0,timer:null,mid:null,sup:null,live:null,funds:null,orders:null,ordersErr:false,acct:null,code:{},tick:null,at:0,midAt:0,oseq:0};
const cost=()=>isBuy(tokenIn,tokenOut);
const ready=()=>tokenIn&&tokenOut&&low(routable(tokenIn).address)!==low(routable(tokenOut).address);
// واحدِ خامِ دریافتی بر واحدِ خامِ پرداختی. قیمتی که پنج دقیقه تازه نشده (شبکه قطع، تبِ خواب) دیگر «بازار» نیست
const rateNow=()=>{const a=parsedAmountIn();return Date.now()-S.at>RATE_TTL?null:S.live&&a!==null&&S.live.amt===a?S.live.rate:S.mid;};
function outNow(){
  const a=parsedAmountIn(),p=parsePx(S.px);
  if(a===null||!p||!ready())return null;
  const o=outFor(a,p,cost(),tokenIn.decimals,tokenOut.decimals);
  return o>0n?o:null;
}
const pxOfRate=r=>{const u=r*10**(tokenIn.decimals-tokenOut.decimals);return cost()?1/u:u;};
function chipPx(pct){const r=rateNow();return r?plain(pxOfRate(r)*(cost()?1-pct/100:1+pct/100)):"";}
const openOf=t=>(S.orders||[]).filter(o=>o.status==="open"&&low(o.sellToken)===low(routable(t).address));
const openSum=()=>openOf(tokenIn).reduce((s,o)=>s+BigInt(o.sellAmount)-BigInt(o.executedSellAmount||0),0n);
const need=a=>a+openSum();

/* ---------- پرداخت با خودِ اتر ----------
   CoW و Orbs فقط توکنِ ERC-20 می‌فروشند. کاربر «ETH» را انتخاب می‌کند و همان را می‌بیند؛ پیش از امضا همان مقدار یک‌به‌یک WETH می‌شود و در
   کیفِ خودش می‌ماند. WETHِ آزادش (آن‌چه سفارشِ بازِ دیگری لازم ندارد) اول به کار می‌رود و هرگز بیشتر از مبلغِ همین سفارش تبدیل نمی‌شود. */
const GAS_KEEP=3n*10n**14n;
function ethGap(amt,open){ // چقدر اتر باید WETH شود؛ null = موجودی هنوز خوانده نشده
  const w=balances[low(WETH_ADDR)];if(w===undefined)return null;
  const free=w>open?w-open:0n;return free>=amt?0n:amt-free;
}
function ethNote(who,open){
  if(!tokenIn||!tokenIn.native)return "";
  const a=parsedAmountIn();
  return account&&a!==null&&ethGap(a,open)===0n?"You already have the WETH for this order. ":`${who} takes WETH, so your ETH is turned into WETH first, one to one. `;
}
/* «قدمِ ۲ از ۳» فقط برای سفارشِ با اتر: تا سه بار کیف باز می‌شود و کاربر باید بداند کجای راه است. مبلغ یا حساب عوض شود، از نو. */
let walk={k:"",n:0};
const walkKey=()=>[CHAIN.id,account,$("amtIn").value].join();
const walked=done=>{const k=walkKey();walk=done?{k:"",n:0}:{k,n:(walk.k===k?walk.n:0)+1};}; // done = سفارش ثبت شد: سفارشِ بعدی از نو می‌شمارد
const stepTxt=(left,t)=>{const n=walk.k===walkKey()?walk.n:0;return n+left>1?`Step ${n+1} of ${n+left}: ${t}`:t;};
/* قدمِ پول و اجازه، مشترکِ لیمیت و سفارشِ پیشرفته. true = دکمه پر شد؛ وگرنه say متنِ دکمه‌ی آخر را (با شماره‌ی قدم، اگر لازم بود) می‌سازد */
function fund(set,amt,o){ // o={allow,open,known,approve,say}
  const wait=()=>{set("Checking your wallet…",false);return true;},want=amt+o.open;
  if(tokenIn.native){
    const gap=ethGap(amt,o.open),nat=balances.native;
    if(gap===null||nat===undefined||!o.known)return wait();
    const ap=o.allow<want,left=(gap?1:0)+(ap?1:0)+1;
    if(gap&&nat<gap+GAS_KEEP)set("Insufficient ETH",false);
    else if(gap)set(stepTxt(left,`Wrap ${fmt(gap,18,6)} ETH`),true,()=>wrap(gap));
    else if(ap)set(stepTxt(left,"Approve WETH"),true,o.approve);
    else return set(stepTxt(1,o.say),true,o.place),true;
    return true;
  }
  const bal=balances[balKey(tokenIn)];
  if(bal!==undefined&&bal<amt){
    const nat=balances.native,miss=amt-bal;
    if(low(tokenIn.address)===low(WETH_ADDR)&&nat!==undefined&&nat>=miss+GAS_KEEP)set(`Wrap ${fmt(miss,18,6)} ETH first`,true,()=>wrap(miss));
    else set(`Insufficient ${tokenIn.symbol}`,false);
    return true;
  }
  if(!o.known)return wait();
  if(o.allow<want){set(`Approve ${tokenIn.symbol}`,true,o.approve);return true;}
  set(o.say,true,o.place);return true;
}

/* ---------- نما ---------- */
const CSS=`
.limLeg{margin-top:8px}
.swapCard:not(.lim) .limOnly,.swapCard.lim .swapOnly{display:none!important}
.swapCard.lim #routeBar,.swapCard.lim #revNote{display:none!important}
.swapCard.lim #statusSlot{min-height:0}
#statusSlot:has(#notices:not(:empty)) .limInfo{display:none}
.limMkt{font-size:12.5px;color:var(--tx3);padding:0;white-space:nowrap}
.limMkt .mono{color:var(--acc);font-weight:560}
.limLeg .legTop{gap:10px}
.limLeg .legTop>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.limUnit{flex:none;max-width:46%;font-size:13px;color:var(--tx2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.limChips{display:flex;gap:6px;margin-top:11px}
.limChips button{flex:1;padding:7px 0;border-radius:999px;background:var(--card);color:var(--tx2);font-size:12px;font-weight:600;box-shadow:var(--shs);transition:.14s}
.limChips button:hover,.limDays button:hover{color:var(--acc)}
.limChips button[aria-pressed=true]{background:var(--acc);color:var(--on-acc)}
.limDays{display:inline-flex;gap:4px;margin:-4px -4px -4px 0}
.limDays button{padding:4px 9px;border-radius:999px;font-size:12.5px;color:var(--tx3)}
.limDays button[aria-pressed=true]{background:var(--card2);color:var(--tx);font-weight:620}
.limInfo{margin:0 20px;font-size:12px;line-height:1.55;color:var(--tx3)}
.swapPoolsCard .limBox{display:none}
.swapPoolsCard.lim>:not(.limBox){display:none!important}
.swapPoolsCard.lim .limBox{display:block}
.limHd{display:flex;align-items:center;gap:10px;padding:17px 20px 10px}
.limRow{display:flex;gap:14px;align-items:flex-start;justify-content:space-between;padding:14px 20px;border-top:1px solid var(--line)}
.limRow:first-child{border-top:0}
.limL{min-width:0}
.limT{font-size:14px;font-weight:620;color:var(--tx);overflow-wrap:anywhere}
.limS{margin-top:3px;font-size:12.3px;line-height:1.5;color:var(--tx3);overflow-wrap:anywhere}
.limS.warn{color:var(--warn)}
.limR{flex:none;display:flex;align-items:center;gap:8px}
.limSt{padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:var(--card2);color:var(--tx2)}
.limSt.done{color:var(--acc);background:color-mix(in srgb,var(--acc) 13%,transparent)}
.limX{padding:5px 12px;border-radius:999px;background:var(--card2);color:var(--tx);font-size:12px;font-weight:600}
.limX:disabled{opacity:.5}
.limT a{color:inherit;text-decoration:none}.limT a:hover{color:var(--acc)}
@media(max-width:720px){.limR{flex-direction:column;align-items:flex-end}.limChips button{padding:8px 0}.limDays button{padding:6px 9px}.limHd{padding:15px 16px 8px}.limRow{padding:13px 16px}.limInfo{margin:0 16px}}
`;
function build(){
  if(S.built)return;S.built=true;
  const st=document.createElement("style");st.id="limCss";st.textContent=CSS;document.head.appendChild(st);
  const card=$("amtOut").closest(".swapCard"),leg=$("amtOut").closest(".leg");
  leg.insertAdjacentHTML("afterend",`<div class="leg limLeg limOnly" id="limLeg">
    <div class="legTop"><span id="limLbl"></span><button type="button" class="limMkt" id="limMkt" title="Use the market price">Market <span class="mono" id="limMktPx">—</span></button></div>
    <div class="legRow"><input class="amt mono" id="limPx" placeholder="0" inputmode="decimal" autocomplete="off" aria-labelledby="limLbl"><span class="limUnit" id="limUnit"></span></div>
    <div class="limChips" id="limChips" role="group" aria-label="Distance from the market price">${[0,1,5,10].map(p=>`<button type="button" data-p="${p}"></button>`).join("")}</div></div>
   <div class="facts limOnly" id="limFacts">
    <div class="fact"><span class="k">Expires in</span><span class="v limDays" id="limDays" role="group" aria-label="Expires in">${[1,7,30].map(d=>`<button type="button" data-d="${d}">${d} day${d>1?"s":""}</button>`).join("")}</span></div>
    <div class="fact"><span class="k">Your price</span><span class="v mono" id="limEdge">—</span></div></div>`);
  $("kRate").closest(".facts").classList.add("swapOnly");
  $("statusSlot").insertAdjacentHTML("afterbegin",'<div class="limInfo limOnly" id="limInfo"></div>');
  document.querySelector("#baseHeroRow .swapPoolsCard, #baseSubRow>.card:first-child").insertAdjacentHTML("beforeend",
    '<div class="limBox" id="limBox"><div class="limHd"><span class="ttl">Your limit orders</span><span class="grow"></span><span class="ttl mono" id="limCount"></span></div><div id="limList"></div></div>');
  $("limPx").oninput=()=>{S.px=ungroup($("limPx").value.trim());S.chip=null;paint();refreshButton();};
  $("limChips").onclick=e=>{const b=e.target.closest("button");if(b)useChip(Number(b.dataset.p));};
  $("limMkt").onclick=()=>useChip(0);
  $("limDays").onclick=e=>{const b=e.target.closest("button");if(b){S.days=Number(b.dataset.d);paint();}};
  $("limList").onclick=e=>{const b=e.target.closest(".limX");if(b)cancel(b.dataset.uid);};
  S.card=card;
}
function useChip(p){S.chip=p;S.px=chipPx(p);paint(true);refreshButton();} // بازار هنوز نرسیده: خالی می‌ماند و settle پرش می‌کند
const pctTxt=x=>{const a=Math.abs(x)*100;return (a>=100?a.toFixed(0):a.toFixed(1))+"%";};
function paint(force){
  if(!S.on||!S.built)return;
  const ok=ready(),c=ok&&cost();
  $("limLbl").textContent=!ok?"Price":c?"Buy at this price or lower":"Sell at this price or higher";
  $("limUnit").textContent=ok?`${c?tokenIn.symbol:tokenOut.symbol} per ${c?tokenOut.symbol:tokenIn.symbol}`:"";
  const r=ok?rateNow():null;$("limMktPx").textContent=r?show(pxOfRate(r)):"—";
  if(force||document.activeElement!==$("limPx"))$("limPx").value=S.px;
  $("limChips").querySelectorAll("button").forEach(b=>{const p=Number(b.dataset.p);b.textContent=p?(c?"−":"+")+p+"%":"Market";b.setAttribute("aria-pressed",String(S.chip===p));});
  $("limDays").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.d)===S.days)));
  const o=outNow();if(document.activeElement!==$("amtOut"))$("amtOut").value=o?fmt(o,tokenOut.decimals):"";
  /* از قیمت، نه از مقدار: کاربر قیمت می‌بیند. پایین‌تر از بازار برای خریدار یعنی بهتر */
  const p=parsePx(S.px),d=p&&r?px2num(p)/pxOfRate(r)-1:null;
  $("limEdge").textContent=d===null?"—":Math.abs(d)<0.0005?"at the market price":`${pctTxt(d)} ${d<0?"below":"above"} market`;
  const s=tokenIn?esc(routable(tokenIn).symbol):"tokens";
  $("limInfo").innerHTML=ethNote("CoW",openSum())+`Filled by CoW Protocol, not guaranteed. Your ${s} stays in your wallet until then.`;
}

/* ---------- قیمتِ بازار و آزمونِ خروج ---------- */
function schedule(){
  clearTimeout(S.timer);const seq=++S.seq;
  setNotice("");
  const key=[CHAIN.id,tokenIn&&tokenIn.address,tokenOut&&tokenOut.address].join();
  if(key!==S.key){S.key=key;S.px="";S.chip=0;S.mid=null;S.sup=null;S.funds=null;}
  S.live=null;exitSeq++;renderExit(null);
  paint();refreshButton();
  S.timer=setTimeout(()=>run(seq),420);
}
async function run(seq){
  if(!ready())return;
  const a=tokenIn,b=tokenOut;
  readFunds();
  const [x,y]=await Promise.all([mid(a),mid(b)]);
  if(seq!==S.seq||!S.on)return;
  S.sup=x&&x.no?a.symbol:y&&y.no?b.symbol:null;
  if(x&&y&&x.p&&y.p){S.mid=x.p/y.p;S.at=Date.now();}
  settle();
  const amt=parsedAmountIn();if(amt===null)return;
  try{
    // همان موتورِ سواپِ خودمان: قیمت برای همین مبلغ، و آزمونِ خروجِ توکنی که قرار است خریده شود
    const st=newStats(),{routes}=await findRoutes(routable(a),routable(b),amt,st);
    if(seq!==S.seq||!S.on||!routes.length)return;
    const plan=await findBestSplit(routes,amt,st);
    if(seq!==S.seq||!S.on)return;
    S.live={amt,rate:Number(netOfFee(plan.totalOut))/Number(amt)};S.at=Date.now();settle();
    renderExit(rememberExit2(await runExitCheck(plan,amt)));
  }catch{/* قیمتِ خودمان نیامد: قیمتِ CoW می‌ماند، یا قفل */}
}
function settle(){ // قیمتی که با دکمه گذاشته شده با رسیدنِ بازار پر می‌شود؛ عددی که کاربر نوشته (chip=null) هرگز
  if(S.chip!==null){const v=chipPx(S.chip);if(v)S.px=v;}
  paint();refreshButton();
}
async function readFunds(){
  if(!account||!tokenIn)return;
  const acc=account,t=routable(tokenIn),id=low(acc+t.address);
  try{
    const r=await multicall([{target:t.address,data:iErc.encodeFunctionData("allowance",[acc,RELAYER])}]);
    if(r[0].ok&&acc===account&&id===low(account+routable(tokenIn).address)){S.funds={id,allow:iErc.decodeFunctionResult("allowance",r[0].data)[0]};refreshButton();}
  }catch{}
  if(S.code[acc]===undefined)try{const c=await rpcSend(p=>p.getCode(acc));S.code[acc]=c==="0x"||/^0xef0100/i.test(c)?"eoa":"contract";refreshButton();}catch{}
}
const allowNow=()=>S.funds&&account&&tokenIn&&S.funds.id===low(account+routable(tokenIn).address)?S.funds.allow:null;

/* ---------- دکمه ---------- */
function sync(){ // حساب عوض شد (وصل، قطع، تعویض)
  if(account===S.acct)return;
  S.acct=account;S.orders=null;S.ordersErr=false;S.funds=null;renderOrders();
  if(account){loadOrders();readFunds();}
}
function button(set){
  if(!tokenIn||!tokenOut)return set("Select tokens",false);
  if(!ready())return set("Pick two different tokens",false);
  const amt=parsedAmountIn();if(amt===null)return set("Enter an amount",false);
  if(S.sup)return set(`CoW cannot trade ${S.sup} yet`,false);
  if(S.code[account]==="contract")return set("Smart wallets are not supported yet",false);
  const r=rateNow(),out=outNow();
  if(!r)return set("Checking the market price…",false);
  if(!out)return set("Enter a price",false);
  if(edge(out,amt,r)<-WORSE_MAX)return set(`Price is ${pctTxt(edge(out,amt,r))} worse than the market`,false);
  const allow=allowNow();
  fund(set,amt,{allow,open:openSum(),known:allow!==null&&(S.orders!==null||S.ordersErr),approve,say:"Place limit order",place});
}

/* ---------- کارهای کیف ---------- */
const link=h=>`<a href="${CHAIN.explorer}/tx/${esc(h)}" target="_blank" rel="noopener">${shortAddr(h)}</a>`;
async function sendTx(to,data,value){
  const tx=walletIsRemote?walletEip1193.request({method:"eth_sendTransaction",params:[{from:account,to,data,...(value?{value:"0x"+value.toString(16)}:{})}]}).then(hash=>({hash}))
    :signer.sendTransaction({to,data,...(value?{value}:{})});
  return sendOrLoseTrack(tx,90000);
}
async function until(test,ms){const end=Date.now()+ms;for(;;){if(await test())return true;if(Date.now()>=end)return false;await new Promise(r=>setTimeout(r,3000));}}
async function walletStep(title,fn){
  setBusy(true,"Confirm in wallet…");
  try{await fn();}
  catch(e){if(isUserRejection(e))setNotice(note("warn","<b>Cancelled in your wallet.</b> Nothing changed."));else showError(title,e);}
  finally{setBusy(false);refreshButton();}
}
const wrap=miss=>walletStep("Wrap failed",async()=>{
  const before=balances[low(WETH_ADDR)]||0n,tx=await sendTx(WETH_ADDR,new E.Interface(ABI.weth).encodeFunctionData("deposit",[]),miss);
  setBusy(true,"Wrapping…");if(tx)setNotice(note("ok",`Sent — ${link(tx.hash)}`));
  const ok=await until(async()=>{await refreshBalances();return (balances[low(WETH_ADDR)]||0n)>before;},90000);
  if(ok)walked();
  setNotice(ok?note("ok","<b>Wrapped.</b> Your WETH is ready."):note("warn","<b>Still unknown.</b> Check your wallet before trying again."));
});
const approve=()=>walletStep("Approval failed",async()=>{
  const t=tokenIn,want=need(parsedAmountIn()),cap=unlimitedApprove?E.MaxUint256:want;
  const tx=await sendTx(routable(t).address,iErc.encodeFunctionData("approve",[RELAYER,cap]));
  setBusy(true,"Approving…");if(tx)setNotice(note("ok",`Approval sent — ${link(tx.hash)}`));
  const ok=await until(async()=>{await readFunds();const a=allowNow();return tokenIn!==t||a!==null&&a>=want;},90000);
  if(ok)walked();
  setNotice(ok?note("ok",`<b>${esc(routable(t).symbol)} approved.</b> Now place the order.`):note("warn","<b>Approval not confirmed yet.</b> Check your wallet, then press again."));
});
const sign=typed=>withTimeout(walletEip1193.request({method:"eth_signTypedData_v4",params:[account,JSON.stringify(typed)]}),180000);
async function place(){
  await walletStep("The order was not placed",async()=>{
    const acc=account,wallet=walletEip1193,chain=CHAIN.id,a=tokenIn,b=tokenOut,amt=parsedAmountIn(),out=outNow(),px=S.px,days=S.days;
    const order=orderOf({owner:acc,sellToken:E.getAddress(routable(a).address),buyToken:b.native?BUY_ETH:E.getAddress(b.address),sellAmount:amt,buyAmount:out,validTo:Math.floor(Date.now()/1000)+days*DAY});
    setBusy(true,"Sign in your wallet…");
    let raw;try{raw=await sign(typedOrder(chain,order));}
    catch(e){if(/^timeout$/.test((e&&e.message)||""))return setNotice(note("warn","<b>Your wallet did not answer.</b> Nothing was placed. If a request is still open there, reject it."));throw e;}
    if(acc!==account||wallet!==walletEip1193||chain!==CHAIN.id)return setNotice(note("warn","<b>The wallet changed.</b> Nothing was placed."));
    const signature=normSig(raw);
    if(!signature)return setNotice(note("err","<b>Nothing was placed.</b> "+REFUSED.InvalidSignature()));
    setBusy(true,"Placing the order…");
    const body=JSON.stringify({...order,from:acc,signature,signingScheme:"eip712",appData:APP_DATA,appDataHash:APP_HASH});
    let r;
    for(let i=0;i<6;i++){ // همان سفارشِ امضاشده؛ تکرارش سفارشِ دوم نمی‌سازد
      r=await cow("orders",{method:"POST",body},15000);
      if(!(r.status===0||r.status===429||r.status>=500||r.type==="InsufficientAllowance"||r.type==="InsufficientBalance"))break;
      await new Promise(z=>setTimeout(z,2500));
    }
    if(r.ok||r.type==="DuplicatedOrder"){
      walked(true);
      $("amtIn").value="";$("amtOut").value="";paintAmtClear();
      setNotice(note("ok",`<b>Order placed.</b> ${isBuy(a,b)?"Buy":"Sell"} ${esc((isBuy(a,b)?b:a).symbol)} at ${esc(px)}. It fills if the market gets there in ${days} day${days>1?"s":""}.`));
      await loadOrders();
      /* فهرستِ CoW ممکن است چند ثانیه عقب باشد؛ سفارشی که همین حالا پذیرفته شد باید دیده شود و تازه‌سازی ادامه یابد */
      const uid=typeof r.body==="string"?r.body:null;
      if(uid&&acc===account&&!(S.orders||[]).some(o=>o.uid===uid)){
        try{await tokensFor([order]);}catch{}
        S.orders=[{...order,uid,status:"open",executedSellAmount:"0",executedBuyAmount:"0"},...(S.orders||[])];renderOrders();
      }
      paint();
    }else if(r.type||r.status===400||r.status===403||r.status===404){
      const say=REFUSED[r.type];
      setNotice(note("err","<b>Nothing was placed.</b> "+esc(say?say(routable(a).symbol):String((r.body&&r.body.description)||"CoW refused the order.").slice(0,160))));
    }else{
      setNotice(note("warn","<b>CoW did not answer.</b> We do not know if the order was placed. Look at your orders below before you try again."));
      await loadOrders();
    }
  });
}
async function cancel(uid){
  const btn=[...document.querySelectorAll(".limX")].find(b=>b.dataset.uid===uid);if(!btn||btn.disabled)return;
  if(walletChainId!==CHAIN.id)return void switchNetwork();
  btn.disabled=true;btn.textContent="Sign…";
  try{
    const signature=normSig(await sign(typedCancel(CHAIN.id,[uid])));
    if(!signature)throw new Error("Smart contract wallets are not supported here yet.");
    const r=await cow("orders",{method:"DELETE",body:JSON.stringify({orderUids:[uid],signature,signingScheme:"eip712"})},15000);
    const o=(S.orders||[]).find(x=>x.uid===uid),weth=o&&low(o.sellToken)===low(WETH_ADDR);
    setNotice(r.ok?note("ok","<b>Order cancelled.</b>"+(weth?" Your WETH stays in your wallet. Swap turns it back into ETH, one to one.":"")):note("warn",r.status===0?"<b>CoW did not answer.</b> The list below shows what happened.":"<b>Not cancelled.</b> "+esc(String((r.body&&r.body.description)||"It may already be filled or expired.").slice(0,160))));
  }catch(e){setNotice(isUserRejection(e)?note("warn","<b>Cancelled in your wallet.</b> The order is still open."):note("warn",/^timeout$/.test((e&&e.message)||"")?"<b>Your wallet did not answer.</b> The order is still open.":"<b>Not cancelled.</b> "+esc(String((e&&e.message)||e).slice(0,160))));}
  S.html=null; // دکمه‌ی «Sign…» به حالتِ اول برگردد
  await loadOrders();
}

/* ---------- فهرستِ سفارش‌ها ---------- */
const meta=new Map();
async function tokensFor(list){
  const all=allTokens(),miss=[];
  for(const o of list)for(const a of [o.sellToken,o.buyToken]){
    const k=low(a);if(meta.has(k))continue;
    const t=k===low(BUY_ETH)?all.find(x=>x.native):all.find(x=>low(x.address)===k);
    if(t)meta.set(k,t);else miss.push(E.getAddress(k));
  }
  if(!miss.length)return;
  const r=await multicall(miss.flatMap(a=>[{target:a,data:iErc.encodeFunctionData("symbol",[])},{target:a,data:iErc.encodeFunctionData("decimals",[])}]));
  miss.forEach((a,i)=>{try{meta.set(low(a),{symbol:String(iErc.decodeFunctionResult("symbol",r[2*i].data)[0]).slice(0,16),decimals:Number(iErc.decodeFunctionResult("decimals",r[2*i+1].data)[0]),address:a});}catch{}});
}
async function loadOrders(){
  if(!account||!NET[CHAIN.id])return;
  const acc=account,q=++S.oseq,r=await cow(`account/${acc}/orders?offset=0&limit=100`);
  if(acc!==account||q!==S.oseq)return; // دو خواندنِ هم‌زمان: جوابِ کهنه روی تازه ننشیند
  if(!r.ok||!Array.isArray(r.body)){S.ordersErr=true;renderOrders();refreshButton();return;}
  const list=r.body.filter(o=>o&&low(o.appData)===APP_HASH); // فقط سفارش‌هایی که از همین صفحه ثبت شده‌اند
  try{await tokensFor(list);await fundsFor(list);}catch{}
  if(acc!==account||q!==S.oseq)return;
  const was=S.orders;S.orders=list;S.ordersErr=false;
  if(was)for(const o of list){const p=was.find(x=>x.uid===o.uid);if(p&&p.status==="open"&&o.status==="fulfilled"){
    const t=meta.get(low(o.buyToken));setNotice(note("ok",`<b>Limit order filled.</b> You received ${t?`${esc(fmt(BigInt(o.executedBuyAmount),t.decimals))} ${esc(t.symbol)}`:"your tokens"}.`));refreshBalances();}}
  renderOrders();refreshButton();
}
const held=new Map(); // برای سفارش‌های باز: موجودی و اجازه‌ی هر توکنِ فروشی
async function fundsFor(list){
  const toks=[...new Set(list.filter(o=>o.status==="open").map(o=>low(o.sellToken)))];if(!toks.length)return;
  const r=await multicall(toks.flatMap(a=>[{target:E.getAddress(a),data:iErc.encodeFunctionData("balanceOf",[account])},{target:E.getAddress(a),data:iErc.encodeFunctionData("allowance",[account,RELAYER])}]));
  toks.forEach((a,i)=>{try{held.set(low(account)+a,{bal:iErc.decodeFunctionResult("balanceOf",r[2*i].data)[0],allow:iErc.decodeFunctionResult("allowance",r[2*i+1].data)[0]});}catch{held.delete(low(account)+a);}});
}
const left=s=>{s=Math.max(0,s);return s>=2*DAY?Math.floor(s/DAY)+" days left":s>=7200?Math.floor(s/3600)+" hours left":Math.max(1,Math.floor(s/60))+" min left";};
const STATE={fulfilled:["Filled","done"],cancelled:["Cancelled",""],expired:["Expired",""],open:["Open",""],presignaturePending:["Pending",""]};
function row(o){
  const a=meta.get(low(o.sellToken)),b=meta.get(low(o.buyToken)),url=EXPLORER+NET[CHAIN.id]+"/orders/"+esc(o.uid);
  const [txt,cls]=STATE[o.status]||[String(o.status),""],side=`<div class="limR"><span class="limSt ${cls}">${esc(txt)}</span>${o.status==="open"?`<button type="button" class="limX" data-uid="${esc(o.uid)}">Cancel</button>`:""}</div>`;
  const head=t=>`<div class="limT"><a href="${url}" target="_blank" rel="noopener" title="Open on CoW Explorer">${t}</a></div>`;
  // نام و رقمِ اعشارِ توکن خوانده نشد: سفارش پنهان نمی‌شود، چون باید بشود لغوش کرد
  if(!a||!b)return `<div class="limRow"><div class="limL">${head("Limit order")}<div class="limS">The token details could not be read just now.</div></div>${side}</div>`;
  const c=isBuy(a,b),sell=BigInt(o.sellAmount),buy=BigInt(o.buyAmount),done=o.status==="fulfilled",es=BigInt(o.executedSellAmount||0),eb=BigInt(o.executedBuyAmount||0);
  const p=pxFor(done&&es>0n?es:sell,done&&eb>0n?eb:buy,c,a.decimals,b.decimals);
  const title=`${c?"Buy":"Sell"} ${esc((c?b:a).symbol)} at ${p?show(px2num(p)):"—"} ${esc((c?a:b).symbol)}`;
  const h=held.get(low(account)+low(o.sellToken));
  const warn=o.status!=="open"||!h?"":h.bal<sell?`Your wallet has less than ${esc(fmt(sell,a.decimals))} ${esc(a.symbol)}, so it cannot fill now.`:h.allow<sell?`The ${esc(a.symbol)} approval is too small, so it cannot fill now.`:"";
  return `<div class="limRow"><div class="limL">${head(title)}
    <div class="limS">${esc(fmt(done?es:sell,a.decimals))} ${esc(a.symbol)} → ${done?"":"at least "}${esc(fmt(done?eb:buy,b.decimals))} ${esc(b.symbol)}${o.status==="open"?" · "+left(o.validTo-Date.now()/1000):""}</div>
    ${warn?`<div class="limS warn">${warn}</div>`:""}</div>
    ${side}</div>`;
}
function renderOrders(){
  if(!S.built)return;
  const el=$("limList"),open=(S.orders||[]).filter(o=>o.status==="open"),rest=(S.orders||[]).filter(o=>o.status!=="open");
  $("limCount").textContent=S.orders?open.length+" open":"";
  const h=!account?'<div class="empty">Connect your wallet to see your limit orders.</div>'
    :S.orders===null?`<div class="empty">${S.ordersErr?"Your orders could not be loaded. Trying again…":'<span class="spin"></span>Loading your orders…'}</div>`
    :!S.orders.length?'<div class="empty">No limit orders yet.</div>'
    :open.concat(rest.slice(0,8)).map(row).join("")+(S.ordersErr?'<div class="limRow"><div class="limS warn">Could not refresh just now. This list may be out of date.</div></div>':"");
  if(S.html!==h)el.innerHTML=S.html=h; // هر ۲۰ ثانیه تازه می‌شود؛ بی‌تغییر، زیرِ انگشت یا فوکوسِ کاربر دوباره ساخته نشود
  try{poolsFitSoon();}catch{}
}
function tick(){
  if(!S.on||document.hidden||view!=="swap"||busy)return;
  if(account&&(S.orders===null||S.orders.some(o=>o.status==="open")))loadOrders();
  if(ready()&&Date.now()-S.midAt>MID_TTL){S.midAt=Date.now();const s=S.seq;Promise.all([mid(tokenIn),mid(tokenOut)]).then(([x,y])=>{if(s===S.seq&&S.on&&x&&y&&x.p&&y.p){
    const m=x.p/y.p;if(S.live&&S.mid)S.live.rate*=m/S.mid; // قیمتِ همین مبلغ (با اثرِ قیمتش) با حرکتِ بازار جابه‌جا می‌شود
    S.mid=m;S.at=Date.now();paint();}refreshButton();});}
}

/* ---------- روشن و خاموش ---------- */
function toggle(on){
  if(on&&(!NET[CHAIN.id]||activeChain==="solana"))on=false;
  if(on===S.on)return;
  build();S.on=on;
  S.card.classList.toggle("lim",on);
  document.querySelector("#limBox").parentElement.classList.toggle("lim",on);
  document.querySelectorAll('.mTabs [data-mtab="pools"]').forEach(b=>{if(b.closest("#baseHeroRow"))b.textContent=on?"Orders":"Every pool";});
  $("amtOut").closest(".leg").querySelector(".legTop span").textContent=on?"You receive at least":"You receive";
  clearInterval(S.tick);setNotice("");mode="exactIn";
  if(on){S.key="";S.acct=undefined;S.tick=setInterval(tick,POLL);renderOrders();}
  else{
    clearTimeout(S.timer);++S.seq;S.live=null;
  }
  try{sessionStorage.setItem("zaexa.mode.v1",on?"limit":"swap");}catch{}
  if(activeChain!=="solana")scheduleQuote();
  try{poolsFitSoon();}catch{}
}
/* کاربر «چقدر می‌خواهم بگیرم» را نوشت: قیمت همان می‌ماند و مبلغِ پرداختی از آن درمی‌آید (مثلِ فرمِ صرافی‌ها).
   قیمت فقط در کادرِ خودش عوض می‌شود؛ وگرنه با هر رقمِ تایپ‌شده قیمتِ سفارش می‌پرید. */
function fromOut(){
  mode="exactIn";
  const o=parsedTargetOut(),p=parsePx(S.px);
  if(!ready()||!p)return void refreshButton();
  let v="";
  if(o!==null){
    const dec=tokenIn.decimals,step=10n**BigInt(Math.max(0,dec-8)),i=inFor(o,p,cost(),dec,tokenOut.decimals);
    v=E.formatUnits((i+step-1n)/step*step,dec).replace(/\.0$/,"");
  }
  $("amtIn").value=v;schedule();
}
/* ابزارهای مشترک با web/advanced.<hash>.js (حدِ ضرر و حدِ سود): همان حسابِ قیمت، همان قدم‌های کیف، همان ظاهر */
const kit={low,fields,parsePx,plain,show,outFor,pxFor,px2num,rank,normSig,pctTxt,left,link,sendTx,until,walletStep,sign,meta,tokensFor,build,BUY_ETH,ethNote,walked,fund};
window.ZxLimit={on:()=>S.on,toggle,schedule,sync,button,fromOut,kit,
  test:{parsePx,plain,show,outFor,inFor,pxFor,isBuy,edge,orderOf,typedOrder,typedCancel,normSig,APP_DATA,APP_HASH,RELAYER,SETTLEMENT,state:S,poll:()=>loadOrders()}};
})();
