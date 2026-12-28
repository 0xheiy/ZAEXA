/* =====================================================================
   web/advanced.<hash>.js — سفارشِ پیشرفته: حدِ ضرر و حدِ سود در همان کارتِ سواپ (Base و Robinhood Chain)
   =====================================================================
   از کجا می‌آید: Orbs Spot. کاربر یک سفارش را امضا می‌کند (EIP-712، بی‌گس)؛ پول در کیفِ خودش می‌ماند. شبکه‌ی Orbs قیمت را
   می‌پاید و وقتی به ماشه رسید سفارش را روی زنجیره اجرا می‌کند. هر دو ماشه در *یک* سفارش‌اند: هر کدام زودتر برسد، دیگری تمام است.
   بعد از web/limit.<hash>.js خوانده می‌شود و ابزارهای مشترکش را می‌گیرد (ZxLimit.kit).
   قاعده‌ها:
     • هر سفارش یک کفِ امضاشده دارد (output.limit). حتی اگر قیمتِ Orbs غلط یا دستکاری‌شده باشد، قرارداد زیرِ آن کف نمی‌فروشد.
     • ماشه با قیمتِ Orbs کشیده می‌شود؛ اگر آن قیمت با کوتِ خودمان برای همین مبلغ بیش از ۵٪ فرق کند سفارش قفل است
       (استخرِ کم‌عمق یا قیمتِ غلط = ماشه‌ای که بی‌جا کشیده می‌شود).
     • آدرسِ قراردادها این‌جا ثابت است و با پیکربندیِ زنده‌ی Orbs مقایسه می‌شود؛ یکی نبود → قفل. هرگز به آدرسی که از شبکه آمده approve نمی‌دهیم.
     • سفارش از /orbs/new خودمان رد می‌شود، نه مستقیم: Orbs آی‌پیِ فرستنده را در فهرستِ عمومیِ سفارش‌ها کنارِ آدرسِ کیف نشان می‌دهد.
     • وضعیتِ هر سفارش اول از زنجیره می‌آید (RePermit.spent)، بعد از سرویس. «نمی‌دانم» هرگز «نه» نیست. */
(function(){
"use strict";
const K=window.ZxLimit.kit;
const {low,fields,parsePx,plain,show,outFor,pxFor,px2num,rank,normSig,pctTxt,left,link,sendTx,until,walletStep,wrap,sign,meta,tokensFor}=K;
const NETS={8453:1,4663:1},SINK="https://order-sink-v2.orbs.network/",RELAY="/orbs/new",PARTNER="external",ZERO="0x"+"0".repeat(40),MAX=2n**256n-1n;
const REPERMIT="0x00002a9C4D9497df5Bd31768eC5d30eEf5405000",REACTOR="0x000000b33fE4fB9d999Dd684F79b110731c3d000",
  EXECUTOR="0x000642A0966d9bd49870D9519f76b5cf823f3000",ADAPTER="0xada00982E8a888a6aa9BFb270591cb54cE7190d0";
const DAY=86400,FEE_BPS=25,FRESH=60,MID_TTL=45000,RATE_TTL=300000,CFG_TTL=600000,POLL=20000,AGREE=0.05,NEAR=0.005;
const TYPES={
  EIP712Domain:fields([["name","string"],["version","string"],["chainId","uint256"],["verifyingContract","address"]]),
  RePermitWitnessTransferFrom:fields([["permitted","TokenPermissions"],["spender","address"],["nonce","uint256"],["deadline","uint256"],["witness","Order"]]),
  TokenPermissions:fields([["token","address"],["amount","uint256"]]),
  Order:fields([["reactor","address"],["executor","address"],["exchange","Exchange"],["swapper","address"],["nonce","uint256"],["start","uint256"],["deadline","uint256"],
    ["chainid","uint256"],["exclusivity","uint32"],["epoch","uint32"],["slippage","uint32"],["freshness","uint32"],["input","Input"],["output","Output"]]),
  Exchange:fields([["adapter","address"],["ref","address"],["share","uint32"],["data","bytes"]]),
  Input:fields([["token","address"],["amount","uint256"],["maxAmount","uint256"]]),
  Output:fields([["token","address"],["limit","uint256"],["triggerLower","uint256"],["triggerUpper","uint256"],["recipient","address"]])};
const ABI="function spent(address,bytes32) view returns (uint256)|function cancel(bytes32[])|function isValidSignature(bytes32,bytes) view returns (bytes4)".split("|");

/* ---------- پیامِ EIP-712 ---------- */
const domain=chainId=>({name:"RePermit",version:"1",chainId,verifyingContract:REPERMIT});
// ماشه‌ها و کف به واحدِ خامِ توکنِ دریافتی برای *کلِ* مبلغ‌اند؛ slippage نسبت به قیمتِ لحظه‌ی فروش هم جداگانه روی زنجیره اعمال می‌شود
function orderOf(o){
  const n=String(o.nonce),d=String(o.deadline),a=String(o.sellAmount);
  return {permitted:{token:o.sellToken,amount:a},spender:REACTOR,nonce:n,deadline:d,witness:{reactor:REACTOR,executor:EXECUTOR,
    exchange:{adapter:ADAPTER,ref:ZERO,share:0,data:"0x"},swapper:o.owner,nonce:n,start:String(o.start),deadline:d,chainid:o.chainId,
    exclusivity:0,epoch:0,slippage:o.slip,freshness:FRESH,input:{token:o.sellToken,amount:a,maxAmount:a},
    output:{token:o.buyToken,limit:String(o.limit),triggerLower:String(o.lower),triggerUpper:String(o.upper),recipient:o.owner}}};
}
const typedOrder=(chainId,message)=>({types:TYPES,primaryType:"RePermitWitnessTransferFrom",domain:domain(chainId),message});
function digestOf(chainId,message){const {EIP712Domain,...t}=TYPES;return E.TypedDataEncoder.hash(domain(chainId),t,message);}
// حدِ ضرر اگر هست مبنای کف است؛ وگرنه حدِ سود
function triggersOf(amt,lo,hi,slip,dIn,dOut){
  const at=p=>p?outFor(amt,p,false,dIn,dOut):0n,lower=at(lo),upper=at(hi),base=lower||upper;
  const limit=base*BigInt(10000-slip)/10000n;
  return limit>1n?{lower,upper,limit}:null;
}

/* ---------- سرویسِ Orbs ---------- */
async function net(url,init,ms){
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),ms||12000);
  try{
    const r=await fetch(url,{...init,signal:ac.signal,credentials:"omit",referrerPolicy:"no-referrer",headers:init&&init.body?{"content-type":"application/json"}:undefined});
    let body=null;try{body=await r.json();}catch{}
    return {ok:r.ok,status:r.status,body};
  }catch{return {ok:false,status:0,body:null};} // ۰ = جوابی نیامد
  finally{clearTimeout(t);}
}
/* قیمتِ دلاریِ یک واحدِ کاملِ توکن، از همان سرویسی که ماشه را می‌کشد. null = جواب نیامد، ۰ = سرویس برای این توکن قیمتی ندارد */
async function prices(list){
  const ks=list.map(a=>low(a)===low(K.BUY_ETH)?low(WETH_ADDR):low(a));
  const r=await net(SINK+"prices",{method:"POST",body:JSON.stringify({chainId:CHAIN.id,tokenAddresses:[...new Set(ks)]})});
  return ks.map(k=>{const p=r.ok&&r.body?r.body[k]:null,v=p&&/^\d+$/.test(p.priceUsd)?Number(p.priceUsd)/1e18:0;return !r.ok||!r.body?null:v>0?v:0;});
}
function sameConfig(c){
  try{const o=c.order,w=o.witness,d=c.domain,eq=(a,b)=>low(a)===low(b);
    return c.primaryType==="RePermitWitnessTransferFrom"&&d.name==="RePermit"&&d.version==="1"&&Number(d.chainId)===CHAIN.id&&eq(d.verifyingContract,REPERMIT)
      &&eq(o.spender,REACTOR)&&eq(w.reactor,REACTOR)&&eq(w.executor,EXECUTOR)&&eq(w.exchange.adapter,ADAPTER);}
  catch{return false;}
}
async function checkConfig(){ // true = همان قراردادها | false = عوض شده | نامعلوم → ننویس
  const id=CHAIN.id,h=S.cfg[id];if(h&&Date.now()-h.at<CFG_TTL)return;
  const r=await net(SINK+`config?partner=${PARTNER}&chain=${id}`);
  if(r.ok&&r.body){S.cfg[id]={ok:sameConfig(r.body),at:Date.now()};refreshButton();}
}
const cfgOk=()=>{const h=S.cfg[CHAIN.id];return h?h.ok:null;};

/* ---------- وضعیت ---------- */
const S={on:false,built:false,key:"",lo:"",hi:"",chipLo:10,chipHi:null,slip:1000,days:7,seq:0,timer:null,mid:null,at:0,noPx:null,live:null,blind:false,
  cfg:{},funds:null,orders:null,ordersErr:false,acct:null,code:{},ethIn:false,tick:null,midAt:0,oseq:0,html:null};
const ready=()=>tokenIn&&tokenOut&&low(routable(tokenIn).address)!==low(routable(tokenOut).address);
const selling=()=>rank(tokenIn)<=rank(tokenOut); // فروختنِ توکن به پول؛ برعکسش «حدِ ضرر» معنی ندارد
const market=()=>S.mid&&Date.now()-S.at<=RATE_TTL?S.mid:null; // واحدِ خامِ دریافتی بر واحدِ خامِ پرداختی
const pxOfRate=r=>r*10**(tokenIn.decimals-tokenOut.decimals);
const chipPx=(pct,up)=>{const r=market();return r?plain(pxOfRate(r)*(1+(up?pct:-pct)/100)):"";};
const off=p=>{const r=market();return p&&r?px2num(p)/pxOfRate(r)-1:null;}; // فاصله از بازار
function plan(){
  const amt=parsedAmountIn();if(amt===null||!ready())return null;
  const t=triggersOf(amt,parsePx(S.lo),parsePx(S.hi),S.slip,tokenIn.decimals,tokenOut.decimals);
  return t&&{amt,...t};
}
const isOpen=o=>stateOf(o)==="open";
const need=a=>a+(S.orders||[]).filter(o=>isOpen(o)&&low(o.sellToken)===low(routable(tokenIn).address)).reduce((s,o)=>s+BigInt(o.sellAmount),0n);

/* ---------- نما ---------- */
const CSS=`
.swapCard:not(.adv) .advOnly,.swapCard.adv .swapOnly{display:none!important}
.swapCard.adv #routeBar,.swapCard.adv #revNote{display:none!important}
.swapCard.adv #statusSlot{min-height:0}
.advLeg{margin-top:8px}
.advLeg .legTop{gap:10px;margin-bottom:6px}
.advLeg .legTop>span:first-child{flex:1 1 0;width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.advRow{display:grid;grid-template-columns:1fr auto;align-items:center;gap:6px 10px;padding:9px 0 3px}
.advRow+.advRow{margin-top:8px;padding-top:13px;border-top:1px solid var(--line)}
.advRow label{font-size:13.5px;font-weight:600;color:var(--tx)}
.advRow .limChips{margin:0;gap:5px}
.advRow .limChips button{flex:none;padding:5px 10px}
.advRow .amt{font-size:22px;letter-spacing:-.4px}
.advPct{justify-self:end;font-size:12.5px;color:var(--tx3);white-space:nowrap}
.advBox .limS a{color:var(--acc);text-decoration:none}
.swapPoolsCard .advBox{display:none}
.swapPoolsCard.adv>:not(.advBox){display:none!important}
.swapPoolsCard.adv .advBox{display:block}
@media(max-width:374px){.advRow .limChips button{padding:5px 8px}}
`;
const chips=(id,label,list,sign)=>`<div class="limChips" id="${id}" role="group" aria-label="${label}">${list.map(p=>`<button type="button" data-p="${p}">${sign}${p}%</button>`).join("")}</div>`;
const days=(id,label,list,txt)=>`<span class="v limDays" id="${id}" role="group" aria-label="${label}">${list.map(d=>`<button type="button" data-v="${d}">${txt(d)}</button>`).join("")}</span>`;
function build(){
  K.build();if(S.built)return;S.built=true;
  const st=document.createElement("style");st.id="advCss";st.textContent=CSS;document.head.appendChild(st);
  $("limFacts").insertAdjacentHTML("afterend",`<div class="leg advLeg advOnly" id="advLeg">
    <div class="legTop"><span id="advLbl"></span><span class="limMkt">Market <span class="mono" id="advMkt">—</span></span></div>
    <div class="advRow"><label for="advLo">Stop-loss</label>${chips("advLoChips","Stop-loss distance from the market price",[5,10,20],"−")}
      <input class="amt mono" id="advLo" placeholder="Off" inputmode="decimal" autocomplete="off"><span class="advPct" id="advLoPct"></span></div>
    <div class="advRow"><label for="advHi">Take-profit</label>${chips("advHiChips","Take-profit distance from the market price",[10,25,50],"+")}
      <input class="amt mono" id="advHi" placeholder="Off" inputmode="decimal" autocomplete="off"><span class="advPct" id="advHiPct"></span></div></div>
   <div class="facts advOnly" id="advFacts">
    <div class="fact" id="advTgtRow" hidden><span class="k">At the take-profit</span><span class="v mono" id="advTgt">—</span></div>
    <div class="fact"><span class="k">Expires in</span>${days("advDays","Expires in",[1,7,30],d=>d+" day"+(d>1?"s":""))}</div>
    <div class="fact"><span class="k">Max slippage</span>${days("advSlip","Max slippage",[500,1000,2500],d=>d/100+"%")}</div>
    <div class="fact"><span class="k">Never sells below</span><span class="v mono" id="advFloor">—</span></div>
    <div class="fact"><span class="k">Orbs fee</span><span class="v mono">${FEE_BPS/100}%</span></div></div>`);
  $("statusSlot").insertAdjacentHTML("afterbegin",'<div class="limInfo advOnly" id="advInfo"></div>');
  $("limBox").insertAdjacentHTML("afterend",'<div class="advBox" id="advBox"><div class="limHd"><span class="ttl">Your stop orders</span><span class="grow"></span><span class="ttl mono" id="advCount"></span></div><div id="advList"></div></div>');
  const typed=(id,k,chip)=>$(id).oninput=()=>{S[k]=ungroup($(id).value.trim());S[chip]=null;paint();refreshButton();};
  typed("advLo","lo","chipLo");typed("advHi","hi","chipHi");
  // دکمه‌ی روشن را دوباره بزنی، همان ماشه خاموش می‌شود
  const press=(id,k,chip,up)=>$(id).onclick=e=>{const b=e.target.closest("button");if(!b)return;const p=Number(b.dataset.p);S[chip]=S[chip]===p?null:p;S[k]=S[chip]===null?"":chipPx(p,up);paint(true);refreshButton();};
  press("advLoChips","lo","chipLo",false);press("advHiChips","hi","chipHi",true);
  const pick=(id,k)=>$(id).onclick=e=>{const b=e.target.closest("button");if(b){S[k]=Number(b.dataset.v);paint();refreshButton();}};
  pick("advDays","days");pick("advSlip","slip");
  $("advList").onclick=e=>{const b=e.target.closest(".limX");if(b)cancel(b.dataset.uid);};
  S.card=$("amtOut").closest(".swapCard");
}
function paint(force){
  if(!S.on||!S.built)return;
  const ok=ready(),lo=parsePx(S.lo),hi=parsePx(S.hi),r=ok?market():null,q=ok?tokenOut.symbol:"",p=plan();
  $("advLbl").textContent=ok?`Sell if 1 ${tokenIn.symbol} is worth`:"Sell if the price reaches";
  $("advMkt").textContent=r?show(pxOfRate(r)):"—";
  for(const [id,k] of [["advLo","lo"],["advHi","hi"]])if(force||document.activeElement!==$(id))$(id).value=S[k];
  for(const [id,x] of [["advLoPct",lo],["advHiPct",hi]]){const d=ok?off(x):null;$(id).textContent=d===null?(ok&&x?q:""):`${q} · ${pctTxt(d)} ${d<0?"below":"above"}`;}
  for(const [id,v] of [["advLoChips",S.chipLo],["advHiChips",S.chipHi]])$(id).querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.p)===v)));
  for(const [id,v] of [["advDays",S.days],["advSlip",S.slip]])$(id).querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.v)===v)));
  const net=x=>show(Number(x)/10**tokenOut.decimals*(1-FEE_BPS/10000)),first=p?p.lower||p.upper:0n; // «حدودِ»: شش رقمِ معنی‌دار بس است
  $("amtOut").value=first?net(first):"";
  $("amtOut").closest(".leg").querySelector(".legTop span").textContent="You receive about"+(lo?", at the stop-loss":hi?", at the take-profit":"");
  $("advTgtRow").hidden=!(p&&p.lower&&p.upper);$("advTgt").textContent=p&&p.lower&&p.upper?`about ${net(p.upper)} ${q}`:"—";
  const base=lo||hi;$("advFloor").textContent=ok&&base?`${show(px2num(base)*(1-S.slip/10000))} ${q}`:"—";
  const s=tokenIn?esc(tokenIn.symbol):"tokens";
  $("advInfo").innerHTML=`Orbs, a separate service, watches the price and sells for you. It cannot help if the pool is emptied or sales are blocked. Your ${s} stays in your wallet until then.`;
}

/* ---------- قیمتِ بازار ---------- */
function normalize(){ // قرارداد اترِ بومی برنمی‌دارد: پرداخت با WETH است؛ دریافت اترِ واقعی می‌ماند
  if(tokenIn&&tokenIn.native){S.ethIn=true;tokenIn=WETH_TOKEN();paintToken("in",tokenIn);paintBalances();}
  const nat=allTokens().find(t=>t.native);
  if(S.ethIn&&nat&&tokenOut&&!tokenOut.native&&low(tokenOut.address)===low(WETH_ADDR)){tokenOut=nat;S.ethIn=false;paintToken("out",tokenOut);paintBalances();}
}
function schedule(){
  clearTimeout(S.timer);const seq=++S.seq;
  setNotice("");normalize();
  const key=[CHAIN.id,tokenIn&&tokenIn.address,tokenOut&&tokenOut.address].join();
  if(key!==S.key){S.key=key;S.lo=S.hi="";S.chipLo=10;S.chipHi=null;S.mid=null;S.noPx=null;S.funds=null;}
  S.live=null;S.blind=false;exitSeq++;renderExit(null);
  paint();refreshButton();
  S.timer=setTimeout(()=>run(seq),420);
}
function setMid(a,b,x,y){
  S.noPx=x===0?a.symbol:y===0?b.symbol:null;
  if(x&&y){S.mid=x/y*10**(b.decimals-a.decimals);S.at=Date.now();}
}
async function run(seq){
  if(!ready())return;
  const a=tokenIn,b=tokenOut;readFunds();checkConfig();
  const [x,y]=await prices([routable(a).address,routable(b).address]);
  if(seq!==S.seq||!S.on)return;
  setMid(a,b,x,y);settle();
  const amt=parsedAmountIn();if(amt===null||!S.mid||!selling())return;
  let rate=null;
  try{ // کوتِ خودمان برای همین مبلغ؛ اختلافش با قیمتِ Orbs هم عمقِ استخر را نشان می‌دهد هم قیمتِ غلط را
    const st=newStats(),{routes}=await findRoutes(routable(a),routable(b),amt,st);
    if(routes.length)rate=Number(netOfFee((await findBestSplit(routes,amt,st)).totalOut))/Number(amt);
  }catch{}
  if(seq!==S.seq||!S.on)return;
  if(rate)S.live={amt,dev:rate/S.mid-1};else S.blind=true;
  settle();
}
function settle(){ // عددی که با دکمه گذاشته شده با بازار تازه می‌شود؛ عددی که کاربر نوشته هرگز
  if(S.chipLo!==null){const v=chipPx(S.chipLo,false);if(v)S.lo=v;}
  if(S.chipHi!==null){const v=chipPx(S.chipHi,true);if(v)S.hi=v;}
  paint();refreshButton();
}
async function readFunds(){
  if(!account||!tokenIn)return;
  const acc=account,t=routable(tokenIn),id=low(acc+t.address);
  try{
    const r=await multicall([{target:t.address,data:iErc.encodeFunctionData("allowance",[acc,REPERMIT])}]);
    if(r[0].ok&&acc===account&&id===low(account+routable(tokenIn).address)){S.funds={id,allow:iErc.decodeFunctionResult("allowance",r[0].data)[0]};refreshButton();}
  }catch{}
  if(S.code[acc]===undefined)try{const c=await rpcSend(p=>p.getCode(acc));S.code[acc]=c==="0x"?"eoa":/^0xef0100/i.test(c)?"7702":"contract";refreshButton();}catch{}
}
const allowNow=()=>S.funds&&account&&tokenIn&&S.funds.id===low(account+routable(tokenIn).address)?S.funds.allow:null;

/* ---------- دکمه ---------- */
function sync(){
  if(account===S.acct)return;
  S.acct=account;S.orders=null;S.ordersErr=false;S.funds=null;renderOrders();
  if(account){loadOrders();readFunds();}
}
// پرداخت با استیبل حدِ ضرر ندارد. این پیش از «Connect wallet» گفته می‌شود: جفتِ پیش‌فرضِ سایت همین جهت است (زنده دیده شد، ۲۸ دسامبر)
const hint=set=>{if(!tokenIn||!tokenOut||!ready()||selling())return false;set(`Switch to sell ${tokenOut.symbol}`,true,()=>$("flipBtn").click());return true;};
function button(set){
  if(!tokenIn||!tokenOut)return set("Select tokens",false);
  if(!ready())return set("Pick two different tokens",false);
  if(hint(set))return;
  const amt=parsedAmountIn();if(amt===null)return set("Enter an amount",false);
  if(S.code[account]==="contract")return set("Smart wallets are not supported yet",false);
  const cfg=cfgOk();if(cfg===false)return set("Paused: Orbs changed its contracts",false);
  if(S.noPx)return set(`No trigger price for ${S.noPx} yet`,false);
  const r=market();if(!r||cfg===null)return set("Checking the market price…",false);
  if(S.blind)return set("We could not check this price ourselves",false);
  if(!S.live||S.live.amt!==amt)return set("Checking the market price…",false);
  if(Math.abs(S.live.dev)>AGREE)return set(`Prices differ by ${pctTxt(S.live.dev)}: too risky for a stop`,false);
  const lo=parsePx(S.lo),hi=parsePx(S.hi);
  if(S.lo&&!lo||S.hi&&!hi)return set("Enter a valid price",false);
  if(!lo&&!hi)return set("Set a stop-loss or a take-profit",false);
  if(lo&&off(lo)>-NEAR)return set("The stop-loss must be below the market",false);
  if(hi&&off(hi)<NEAR)return set("The take-profit must be above the market",false);
  if(!plan())return set("Enter a larger amount",false);
  const bal=balances[balKey(tokenIn)];
  if(bal!==undefined&&bal<amt){
    const nat=balances.native,miss=amt-bal;
    if(low(tokenIn.address)===low(WETH_ADDR)&&nat!==undefined&&nat>=miss+3n*10n**14n)return set(`Wrap ${fmt(miss,18,6)} ETH first`,true,()=>wrap(miss));
    return set(`Insufficient ${tokenIn.symbol}`,false);
  }
  const al=allowNow();
  if(al===null||S.code[account]===undefined||S.orders===null&&!S.ordersErr)return set("Checking your wallet…",false);
  if(al<need(amt))return set(`Approve ${tokenIn.symbol}`,true,approve);
  return set(lo&&hi?"Place both in one order":lo?"Place stop-loss":"Place take-profit",true,place);
}

/* ---------- کارهای کیف ---------- */
const approve=()=>walletStep("Approval failed",async()=>{
  const t=tokenIn,want=need(parsedAmountIn()),cap=unlimitedApprove?E.MaxUint256:want;
  const tx=await sendTx(routable(t).address,iErc.encodeFunctionData("approve",[REPERMIT,cap]));
  setBusy(true,"Approving…");if(tx)setNotice(note("ok",`Approval sent — ${link(tx.hash)}`));
  const ok=await until(async()=>{await readFunds();const a=allowNow();return tokenIn!==t||a!==null&&a>=want;},90000);
  setNotice(ok?note("ok",`<b>${esc(t.symbol)} approved.</b> Now place the order.`):note("warn","<b>Approval not confirmed yet.</b> Check your wallet, then press again."));
});
/* کیفِ ۷۷۰۲ کد دارد؛ قراردادِ Orbs امضایش را از خودِ همان کد می‌پرسد. اگر همین حالا قبول نمی‌کند، روزِ فروش هم قبول نمی‌کند —
   یعنی حدِ ضرری که هیچ‌وقت کار نمی‌کند. پس پیش از ثبت همان پرسش را خودمان می‌کنیم؛ جوابِ نامعلوم هم یعنی ثبت نشود. */
async function accepts(acc,digest,sig){
  if(S.code[acc]==="eoa")return true;
  const i=new E.Interface(ABI);
  try{return /^0x1626ba7e/i.test(await rpcSend(p=>p.call({to:acc,data:i.encodeFunctionData("isValidSignature",[digest,sig])})));}catch{return false;}
}
// ساعتِ زنجیره، نه دستگاه: با ساعتِ جلو سفارش تا مدتی «شروع‌نشده» می‌ماند و کاربر خیال می‌کند محافظت می‌شود
async function chainNow(){try{const b=await rpcSend(p=>p.getBlock("latest"));if(b&&b.timestamp>0)return Number(b.timestamp);}catch{}return Math.floor(Date.now()/1000);}
async function place(){
  await walletStep("The order was not placed",async()=>{
    const p=plan(),acc=account,wallet=walletEip1193,chain=CHAIN.id,a=tokenIn,b=tokenOut,lo=S.lo,hi=S.hi,n=S.days,slip=S.slip;
    if(!p)return;
    setBusy(true,"Sign in your wallet…");
    const now=await chainNow();
    const message=orderOf({owner:acc,chainId:chain,sellToken:E.getAddress(routable(a).address),sellAmount:p.amt,buyToken:b.native?ZERO:E.getAddress(b.address),
      lower:p.lower,upper:p.upper,limit:p.limit,slip,nonce:Date.now(),start:now,deadline:now+n*DAY});
    let raw;try{raw=await sign(typedOrder(chain,message));}
    catch(e){if(/^timeout$/.test((e&&e.message)||""))return setNotice(note("warn","<b>Your wallet did not answer.</b> Nothing was placed. If a request is still open there, reject it."));throw e;}
    if(acc!==account||wallet!==walletEip1193||chain!==CHAIN.id)return setNotice(note("warn","<b>The wallet changed.</b> Nothing was placed."));
    const signature=normSig(raw);
    setBusy(true,"Placing the order…");
    if(!signature||!await accepts(acc,digestOf(chain,message),signature))return setNotice(note("err","<b>Nothing was placed.</b> Orbs could not use a signature from this wallet, so the order would never sell."));
    const r=await net(RELAY,{method:"POST",body:JSON.stringify({order:message,signature})},30000);
    let done=r.body&&typeof r.body.ok==="boolean"?r.body.ok:null; // null = جوابی نیامد؛ شاید ثبت شده باشد
    for(let i=0;done===null&&i<3;i++){ // دوباره نمی‌فرستیم؛ در فهرست دنبالِ همین سفارش می‌گردیم
      await new Promise(z=>setTimeout(z,2500));await loadOrders();
      if((S.orders||[]).some(o=>o.nonce===message.nonce))done=true;
    }
    if(done){
      $("amtIn").value="";$("amtOut").value="";paintAmtClear();
      const when=[lo&&`falls to ${esc(lo)}`,hi&&`rises to ${esc(hi)}`].filter(Boolean).join(" or ");
      setNotice(note("ok",`<b>Order placed.</b> Orbs sells your ${esc(a.symbol)} if it ${when} ${esc(b.symbol)}. It stops watching in ${n} day${n>1?"s":""}.`));
      await loadOrders();
      const o=norm({order:message,metadata:{status:"pending"}});
      if(o&&acc===account&&!(S.orders||[]).some(x=>x.nonce===o.nonce)){try{await tokensFor([o]);}catch{}S.orders=[o,...(S.orders||[])];renderOrders();}
      paint();
    }else if(done===false)setNotice(note("err","<b>Nothing was placed.</b> "+esc(String(r.body.message||"Orbs refused the order.").slice(0,160))));
    else setNotice(note("warn","<b>Orbs did not answer.</b> We do not know if the order was placed. Look at your orders below before you try again."));
  });
}
async function cancel(uid){
  const o=(S.orders||[]).find(x=>x.uid===uid);if(!o||busy)return;
  if(walletChainId!==CHAIN.id)return void switchNetwork();
  await walletStep("Cancel failed",async()=>{
    const i=new E.Interface(ABI),tx=await sendTx(REPERMIT,i.encodeFunctionData("cancel",[[uid]]));
    setBusy(true,"Cancelling…");if(tx)setNotice(note("ok",`Cancel sent — ${link(tx.hash)}`));
    const ok=await until(async()=>{await readSpent([o]);return o.spent===MAX;},90000);
    setNotice(ok?note("ok","<b>Order cancelled.</b>"):note("warn","<b>Not confirmed yet.</b> The order may still be open. Check your wallet, then look at the list."));
    await loadOrders();
  });
}

/* ---------- فهرستِ سفارش‌ها ---------- */
function norm(x){ // شکلِ یکسان با ردیف‌های لیمیت (sellToken/buyToken) تا tokensFor همان بماند؛ uid = همان خلاصه‌ای که قرارداد می‌شناسد
  try{
    const w=x.order.witness,m=x.metadata||{},f=(m.chunks||[]).find(c=>c.status==="success"&&c.outAmount);
    if(Number(w.chainid)!==CHAIN.id||low(w.exchange.adapter)!==low(ADAPTER)||low(w.swapper)!==low(account))return null;
    return {uid:digestOf(CHAIN.id,x.order),nonce:String(w.nonce),sellToken:w.input.token,buyToken:low(w.output.token)===ZERO?K.BUY_ETH:w.output.token,sellAmount:String(w.input.maxAmount),
      lower:BigInt(w.output.triggerLower),upper:BigInt(w.output.triggerUpper),limit:BigInt(w.output.limit),validTo:Number(w.deadline),start:Number(w.start),
      svc:low(m.status||x.status),got:f?String(f.outAmount):null,tx:f&&/^0x[0-9a-fA-F]{64}$/.test(f.txHash)?f.txHash:null,spent:null};
  }catch{return null;}
}
function stateOf(o){ // اول زنجیره، بعد سرویس
  if(o.spent===MAX||o.spent===null&&/^cancell?ed$/.test(o.svc))return "cancelled";
  if(o.got||o.spent!==null&&o.spent>=BigInt(o.sellAmount)||/^(completed|filled)$/.test(o.svc))return "filled";
  return o.validTo<=Date.now()/1000?"expired":"open";
}
async function readSpent(list){
  if(!list.length)return;
  const i=new E.Interface(ABI),r=await multicall(list.map(o=>({target:REPERMIT,data:i.encodeFunctionData("spent",[account,o.uid])})));
  list.forEach((o,n)=>{try{if(r[n].ok)o.spent=i.decodeFunctionResult("spent",r[n].data)[0];}catch{}});
}
const held=new Map(); // برای سفارش‌های باز: موجودی، اجازه و قیمتِ همین حالا
async function openFacts(list){
  const toks=[...new Set(list.map(o=>low(o.sellToken)))];if(!toks.length)return;
  const r=await multicall(toks.flatMap(a=>[{target:E.getAddress(a),data:iErc.encodeFunctionData("balanceOf",[account])},{target:E.getAddress(a),data:iErc.encodeFunctionData("allowance",[account,REPERMIT])}]));
  toks.forEach((a,i)=>{try{held.set(low(account)+a,{bal:iErc.decodeFunctionResult("balanceOf",r[2*i].data)[0],allow:iErc.decodeFunctionResult("allowance",r[2*i+1].data)[0]});}catch{held.delete(low(account)+a);}});
  const all=[...new Set(list.flatMap(o=>[low(o.sellToken),low(o.buyToken)]))],px=await prices(all);
  for(const o of list){const x=px[all.indexOf(low(o.sellToken))],y=px[all.indexOf(low(o.buyToken))],a=meta.get(low(o.sellToken)),b=meta.get(low(o.buyToken));
    o.now=x&&y&&a&&b?Number(o.sellAmount)*(x/y)*10**(b.decimals-a.decimals):null;}
}
async function loadOrders(){
  if(!account||!NETS[CHAIN.id])return;
  const acc=account,id=CHAIN.id,q=++S.oseq,r=await net(SINK+`orders?swapper=${acc}&chainId=${id}&exchange=${PARTNER}`),stale=()=>acc!==account||id!==CHAIN.id||q!==S.oseq;
  if(stale())return;
  if(!r.ok||!r.body||!Array.isArray(r.body.orders)){S.ordersErr=true;renderOrders();refreshButton();return;}
  const list=r.body.orders.map(norm).filter(Boolean).sort((a,b)=>b.start-a.start).slice(0,50);
  for(const f of [()=>tokensFor(list),()=>readSpent(list),()=>openFacts(list.filter(isOpen))])try{await f();}catch{}
  if(stale())return;
  const was=S.orders;S.orders=list;S.ordersErr=false;
  if(was)for(const o of list){const p=was.find(x=>x.uid===o.uid);if(p&&isOpen(p)&&stateOf(o)==="filled"){
    const t=meta.get(low(o.buyToken));setNotice(note("ok",`<b>Your stop order was filled.</b> You received ${t&&o.got?`${esc(fmt(BigInt(o.got),t.decimals))} ${esc(t.symbol)}`:"your tokens"}.`));refreshBalances();}}
  renderOrders();refreshButton();
}
const STATE={open:["Open",""],filled:["Filled","done"],cancelled:["Cancelled",""],expired:["Expired",""]};
function row(o){
  const a=meta.get(low(o.sellToken)),b=meta.get(low(o.buyToken)),st=stateOf(o),[txt,cls]=STATE[st];
  const side=`<div class="limR"><span class="limSt ${cls}">${txt}</span>${st==="open"?`<button type="button" class="limX" data-uid="${esc(o.uid)}">Cancel</button>`:""}</div>`;
  const wrapRow=(t,s,w)=>`<div class="limRow"><div class="limL"><div class="limT">${t}</div><div class="limS">${s}</div>${w?`<div class="limS warn">${w}</div>`:""}</div>${side}</div>`;
  if(!a||!b)return wrapRow("Stop order","The token details could not be read just now."); // پنهان نمی‌شود: باید بشود لغوش کرد
  const sell=BigInt(o.sellAmount),px=x=>{const p=pxFor(sell,x,false,a.decimals,b.decimals);return p?show(px2num(p)):"—";};
  const title=`Sell ${esc(a.symbol)} if it ${[o.lower&&`falls to ${px(o.lower)}`,o.upper&&`rises to ${px(o.upper)}`].filter(Boolean).join(" or ")} ${esc(b.symbol)}`;
  const amt=`${esc(fmt(sell,a.decimals))} ${esc(a.symbol)}`,h=held.get(low(account)+low(o.sellToken));
  const sub=st==="filled"?`${amt} → ${o.got?esc(fmt(BigInt(o.got),b.decimals))+" ":""}${esc(b.symbol)}${o.tx?" · "+link(o.tx):""}`
    :`${amt} → at least ${esc(fmt(o.limit,b.decimals))} ${esc(b.symbol)}${st==="open"?" · "+left(o.validTo-Date.now()/1000):""}`;
  const warn=st!=="open"?"":/^(failed|rejected)$/.test(o.svc)?"Orbs reports a problem with this order. Cancel it and place a new one."
    :h&&h.bal<sell?`Your wallet has less than ${amt}, so it cannot sell now.`:h&&h.allow<sell?`The ${esc(a.symbol)} approval is too small, so it cannot sell now.`
    :o.now&&o.now<Number(o.limit)?"The price is already below your lowest price, so it cannot sell now.":"";
  return wrapRow(title,sub,warn);
}
function renderOrders(){
  if(!S.built)return;
  const list=S.orders||[],open=list.filter(isOpen),rest=list.filter(o=>!isOpen(o));
  $("advCount").textContent=S.orders?open.length+" open":"";
  const h=!account?'<div class="empty">Connect your wallet to see your stop orders.</div>'
    :S.orders===null?`<div class="empty">${S.ordersErr?"Your orders could not be loaded. Trying again…":'<span class="spin"></span>Loading your orders…'}</div>`
    :!list.length?'<div class="empty">No stop orders yet.</div>'
    :open.concat(rest.slice(0,8)).map(row).join("")+(S.ordersErr?'<div class="limRow"><div class="limS warn">Could not refresh just now. This list may be out of date.</div></div>':"");
  if(S.html!==h)$("advList").innerHTML=S.html=h;
  try{poolsFitSoon();}catch{}
}
function tick(){
  if(!S.on||document.hidden||view!=="swap"||busy)return;
  if(account&&(S.orders===null||S.orders.some(isOpen)))loadOrders();
  if(account&&(allowNow()===null||S.code[account]===undefined))readFunds();
  if(ready()&&Date.now()-S.midAt>MID_TTL){
    S.midAt=Date.now();const s=S.seq,a=tokenIn,b=tokenOut;checkConfig();
    prices([routable(a).address,routable(b).address]).then(([x,y])=>{if(s===S.seq&&S.on){setMid(a,b,x,y);settle();}});
  }
}

/* ---------- روشن و خاموش ---------- */
function toggle(on){
  if(on&&(!NETS[CHAIN.id]||activeChain==="solana"))on=false;
  if(on===S.on)return;
  build();S.on=on;
  S.card.classList.toggle("adv",on);$("advBox").parentElement.classList.toggle("adv",on);
  document.querySelectorAll('.mTabs [data-mtab="pools"]').forEach(b=>{if(b.closest("#baseHeroRow"))b.textContent=on?"Orders":"Every pool";});
  $("amtOut").readOnly=on;$("amtOut").closest(".leg").querySelector(".legTop span").textContent="You receive";
  clearInterval(S.tick);setNotice("");mode="exactIn";
  if(on){S.key="";S.acct=undefined;S.tick=setInterval(tick,POLL);renderOrders();}
  else{
    clearTimeout(S.timer);++S.seq;S.live=null;
    if(S.ethIn&&tokenIn&&low(tokenIn.address)===low(WETH_ADDR)){const n=allTokens().find(t=>t.native);if(n){tokenIn=n;paintToken("in",tokenIn);paintBalances();}}
    S.ethIn=false;
  }
  try{sessionStorage.setItem("zaexa.mode.v1",on?"adv":"swap");}catch{}
  if(activeChain!=="solana")scheduleQuote();
  try{poolsFitSoon();}catch{}
}
window.ZxAdv={on:()=>S.on,toggle,schedule,sync,button,hint,fromOut:()=>paint(),
  test:{orderOf,typedOrder,digestOf,triggersOf,sameConfig,norm,stateOf,prices,plan,TYPES,REPERMIT,REACTOR,EXECUTOR,ADAPTER,state:S,poll:()=>loadOrders()}};
})();
