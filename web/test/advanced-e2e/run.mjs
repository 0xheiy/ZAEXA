/* =====================================================================
   web/test/advanced-e2e/run.mjs — حدِ ضرر و حدِ سود، سرتاسر: سفارشی که صفحه‌ی ما می‌سازد روی خودِ قراردادهای Orbs Spot
   =====================================================================
   چرا: امضا، ماشه، کف و لغو را باید قراردادِ واقعی قضاوت کند، نه ماکِ ما. سورسِ رسمی کامپایل و روی همان آدرس‌های ثابتِ
   صفحه گذاشته می‌شود (anvil_setCode، شناسه‌ی زنجیره ۸۴۵۳)؛ قیمت را کلیدِ آزمون به‌جای Orbs امضا می‌کند.
   پیش‌نیاز: anvil (متغیرِ ANVIL) و یک کلونِ https://github.com/orbs-network/spot (متغیرِ ORBS_SPOT؛ سنجیده با 4291eec، نسخه‌ی ۲٫۱۸٫۰).
     cd web/test/advanced-e2e && npm ci && ORBS_SPOT=/path/to/spot ANVIL=/path/to/anvil node run.mjs
   هیچ درخواستی از این کامپیوتر بیرون نمی‌رود. */
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import {spawn} from "node:child_process"; import {createRequire} from "node:module"; import {fileURLToPath} from "node:url";
const require=createRequire(import.meta.url),solc=require("solc"),{ethers}=require("ethers");
const here=path.dirname(fileURLToPath(import.meta.url)),SPOT=process.env.ORBS_SPOT,WEB=path.resolve(here,"../..");
if(!SPOT||!fs.existsSync(SPOT+"/src/RePermit.sol")){console.log("set ORBS_SPOT to a clone of https://github.com/orbs-network/spot");process.exit(2);}
const read=p=>{for(const [a,b] of [["src/",SPOT+"/src/"],["@openzeppelin/",here+"/node_modules/@openzeppelin/"]])if(p.startsWith(a))return fs.readFileSync(b+p.slice(a.length),"utf8");throw new Error("no "+p)};
const entry=["src/RePermit.sol","src/OrderReactor.sol","src/Executor.sol","src/ops/WM.sol","src/ops/Cosigner.sol"];
const input={language:"Solidity",sources:{"Mocks.sol":{content:fs.readFileSync(here+"/Mocks.sol","utf8")},...Object.fromEntries(entry.map(e=>[e,{content:read(e)}]))},settings:{optimizer:{enabled:true,runs:200},evmVersion:"cancun",viaIR:true,outputSelection:{"*":{"*":["abi","evm.bytecode.object"]}}}};
const out=JSON.parse(solc.compile(JSON.stringify(input),{import:p=>{try{return{contents:read(p)}}catch(e){return{error:String(e)}}}}));
const errs=(out.errors||[]).filter(e=>e.severity==="error");if(errs.length){console.log(errs.map(e=>e.formattedMessage).join("\n"));process.exit(1);}
const C=(f,n)=>out.contracts[f][n];
const an=spawn(process.env.ANVIL||"anvil",["--chain-id","8453","--port","8599","--silent","--hardfork","prague"],{stdio:"ignore"});
process.on("exit",()=>an.kill());
const P=new ethers.JsonRpcProvider("http://127.0.0.1:8599",8453,{staticNetwork:true,cacheTimeout:-1});
for(let i=0;i<60;i++){try{await P.send("eth_chainId",[]);break;}catch{await new Promise(r=>setTimeout(r,200));}}
const dep=await P.getSigner(0),user=new ethers.Wallet("0x"+"42".repeat(32),P),cos=new ethers.Wallet("0x"+"77".repeat(32));
await P.send("anvil_setBalance",[user.address,"0x3635c9adc5dea00000"]);
const deploy=async(f,n,...a)=>{const c=await new ethers.ContractFactory(C(f,n).abi,C(f,n).evm.bytecode.object,dep).deploy(...a);await c.waitForDeployment();return c;};

// ---- همان فایل‌های صفحه، با ethersِ واقعی ----
const g={E:ethers,window:{},WETH_ADDR:"0x4200000000000000000000000000000000000006",CHAIN:{id:8453},account:user.address,console,setTimeout,clearTimeout,AbortController};
vm.createContext(g);
for(const b of ["limit","advanced"]){const f=fs.readdirSync(WEB).find(x=>new RegExp("^"+b+"\\.[0-9a-f]{8}\\.js$").test(x));vm.runInContext(fs.readFileSync(path.join(WEB,f),"utf8"),g,{filename:f});if(b==="limit")g.ZxLimit=g.window.ZxLimit;}
const A=g.window.ZxAdv.test,LK=g.window.ZxLimit.kit;

// ---- قراردادها روی همان آدرس‌های ثابتِ صفحه ----
const wm=await deploy("src/ops/WM.sol","WM",await dep.getAddress()),cosigner=await deploy("src/ops/Cosigner.sol","Cosigner",cos.address);
const put=async(at,c)=>P.send("anvil_setCode",[at,await P.getCode(await c.getAddress())]);
await put(A.REPERMIT,await deploy("src/RePermit.sol","RePermit"));
await put(A.REACTOR,await deploy("src/OrderReactor.sol","OrderReactor",A.REPERMIT,await cosigner.getAddress(),await wm.getAddress()));
await put(A.EXECUTOR,await deploy("src/Executor.sol","Executor",A.REACTOR,await wm.getAddress()));
await put(A.ADAPTER,await deploy("Mocks.sol","MockAdapter"));
const RP=new ethers.Contract(A.REPERMIT,C("src/RePermit.sol","RePermit").abi,P),EX=new ethers.Contract(A.EXECUTOR,C("src/Executor.sol","Executor").abi,dep);
const hasher=await deploy("Mocks.sol","Hasher"),bank=await deploy("Mocks.sol","Bank");await (await dep.sendTransaction({to:await bank.getAddress(),value:ethers.parseEther("500")})).wait();
const weth=await deploy("Mocks.sol","Tok","WETH",18),usdc=await deploy("Mocks.sol","Tok","USDC",6),W=await weth.getAddress(),U=await usdc.getAddress(),ZERO=ethers.ZeroAddress;
await (await weth.mint(user.address,ethers.parseEther("100"))).wait();
const ALL=[...new ethers.Interface(C("src/OrderReactor.sol","OrderReactor").abi).fragments,...new ethers.Interface(C("src/Executor.sol","Executor").abi).fragments,...new ethers.Interface(C("src/RePermit.sol","RePermit").abi).fragments].filter(f=>f.type==="error");
const errI=new ethers.Interface([...ALL,"error InvalidOrderDeadlineExpired()","error InvalidOrderStartInFuture()","error NotTriggered()","error InvalidEpoch()","error InsufficientPostSwapBalance(uint256,uint256,uint256,uint256)","error Canceled()","error TriggerBeforeStart()"].filter((x,i,a)=>typeof x!=="string"||!ALL.some(f=>x.includes(" "+f.name+"("))));
const why=e=>{const d=e.data||e.info?.error?.data||e.error?.data;try{return errI.parseError(d).name;}catch{return String(d||e.shortMessage||e.message).slice(0,90);}};

const J=x=>JSON.stringify(x,(k,v)=>typeof v==="bigint"?String(v):v);
let ok=0,bad=0;const t=(n,c,x="")=>{c?ok++:bad++;console.log((c?"ok   ":"FAIL ")+n+(c?"":"  → "+x));};
const e18=ethers.parseEther;let nonce=Date.now();
const now=async()=>(await P.getBlock("latest")).timestamp;
// سفارش با همان تابع‌های صفحه: قیمتِ متنی → ماشه و کف → پیام → امضای eth_signTypedData_v4
async function make({amt="1",lo="",hi="",slip=1000,buy=U,dOut=6,days=7,start,signer=user}){
  const a=e18(amt),T=A.triggersOf(a,LK.parsePx(lo),LK.parsePx(hi),slip,18,dOut),n=start??await now();
  const m=A.orderOf({owner:signer.address,chainId:8453,sellToken:W,sellAmount:a,buyToken:buy,...T,slip,nonce:++nonce,start:n,deadline:n+days*86400});
  const ty=JSON.parse(JSON.stringify(A.typedOrder(8453,m))),{EIP712Domain,...types}=ty.types;
  return {m:JSON.parse(JSON.stringify(m)),T,sig:await signer.signTypedData(ty.domain,types,ty.message),digest:A.digestOf(8453,m)};
}
async function price(px,buy,dOut,ts){ // قیمتِ امضاشده‌ی Orbs: دلارِ هر طرف با ۱۸ رقم
  const c={cosigner:await cosigner.getAddress(),reactor:A.REACTOR,chainid:8453,timestamp:ts,input:{token:W,value:ethers.parseUnits(String(px),18),decimals:18},output:{token:buy,value:10n**18n,decimals:dOut}};
  const h=await RP.hashTypedData(await hasher.cos(c));return {c,s:cos.signingKey.sign(h).serialized};
}
async function fill(o,{trig,cur=trig,market,fee=25}){ // market = خروجیِ واقعیِ بازار برای کلِ مبلغ
  const w=o.m.witness,buy=w.output.token,dOut=buy===U?6:18,ts=await now(),a=await price(trig,buy,dOut,ts),b=await price(cur,buy,dOut,ts);
  const gross=ethers.parseUnits(String(market),dOut),f=gross*BigInt(fee)/10000n,co={order:w,signature:o.sig,trigger:a.c,current:b.c,triggerCosignature:a.s,currentCosignature:b.s};
  const x={minAmountOut:0n,fees:[{token:buy,limit:f,triggerLower:0,triggerUpper:0,recipient:"0x000000000000000000000000000000000000fee1"}],target:await bank.getAddress(),data:ethers.AbiCoder.defaultAbiCoder().encode(["uint256"],[gross])};
  try{await EX.execute.staticCall(co,x);const r=await (await EX.execute(co,x)).wait();return {ok:r.status===1,net:gross-f};}catch(e){return {ok:false,why:why(e)};}
}
const bal=async(tk,a=user.address)=>tk===ZERO?P.getBalance(a):new ethers.Contract(tk,["function balanceOf(address) view returns(uint)"],P).balanceOf(a);
const allow=async a=>(await weth.connect(user).approve(A.REPERMIT,a)).wait();

t("domain separator of the page equals the contract's",ethers.TypedDataEncoder.hashDomain(A.typedOrder(8453,{}).domain)===await RP.DOMAIN_SEPARATOR());
{ const o=await make({lo:"1500"});const w=o.m.witness;
  t("order hash: contract accepts the page's message as is",(await hasher.ord(w)).length===66);
  await allow(o.T.lower*0n+e18("1"));
  let r=await fill(o,{trig:1600,market:1600});t("price above the stop: nothing can be sold",!r.ok&&r.why==="NotTriggered",J(r));
  t("spent is 0 while open",await RP.spent(user.address,o.digest)===0n);
  const u0=await bal(U),w0=await bal(W);r=await fill(o,{trig:1499,market:1495});
  t("price at the stop: sold, and the user gets the market minus 0.25%",r.ok&&await bal(U)-u0===r.net&&w0-await bal(W)===e18("1"),J(r));
  t("spent equals the amount after the sale",await RP.spent(user.address,o.digest)===e18("1"));
  t("the exact approval is used up",await new ethers.Contract(W,["function allowance(address,address) view returns(uint)"],P).allowance(user.address,A.REPERMIT)===0n);
  await allow(e18("5"));r=await fill(o,{trig:1499,market:1495});t("the same order cannot sell twice",!r.ok&&r.why==="InvalidEpoch",J(r)); }
{ const o=await make({lo:"1500",slip:1000}); // کف = ۱۳۵۰
  t("floor of a 1500 stop with 10% slippage is 1350",o.T.limit===1350000000n,String(o.T.limit));
  let r=await fill(o,{trig:1300,market:1300});t("price already below the floor: refused",!r.ok&&r.why==="InsufficientPostSwapBalance",J(r));
  r=await fill(o,{trig:1,cur:1,market:1});t("a false price from the price service cannot sell below the floor",!r.ok&&r.why==="InsufficientPostSwapBalance",J(r));
  const u0=await bal(U);r=await fill(o,{trig:1300,cur:1360,market:1360});t("price recovers above the floor: sold at or above it",r.ok&&await bal(U)-u0>=1350000000n,J(r)); }
{ const o=await make({lo:"1500"});await (await RP.connect(user).cancel([o.digest])).wait();
  t("cancel with the page's digest marks it",await RP.spent(user.address,o.digest)===ethers.MaxUint256);
  const r=await fill(o,{trig:1400,market:1400});t("a cancelled order cannot sell",!r.ok&&r.why==="Canceled",J(r)); }
{ const o=await make({hi:"2000",slip:500});
  t("take-profit alone: floor is 5% under the target",o.T.lower===0n&&o.T.limit===1900000000n,String(o.T.limit));
  let r=await fill(o,{trig:1990,market:1990});t("price under the target: not sold",!r.ok&&r.why==="NotTriggered",J(r));
  const u0=await bal(U);r=await fill(o,{trig:2001,market:2001});t("price at the target: sold",r.ok&&await bal(U)-u0===r.net,J(r)); }
{ const o=await make({lo:"1500",hi:"2000"});let r=await fill(o,{trig:1750,market:1750});t("both set, price in between: not sold",!r.ok&&r.why==="NotTriggered",J(r));
  r=await fill(o,{trig:2100,market:2100});t("both set: the target sells it",r.ok,J(r));r=await fill(o,{trig:1400,market:1400});t("both set: after one side the other is over",!r.ok&&r.why==="InvalidEpoch",J(r)); }
{ const o=await make({amt:"0.5",lo:"0.9",buy:ZERO,dOut:18});const b0=await bal(ZERO);const r=await fill(o,{trig:0.89,market:0.44});t("selling into native ETH pays ETH",r.ok&&await bal(ZERO)-b0===r.net,J(r)); }
{ const o=await make({lo:"1500",days:1});await P.send("evm_increaseTime",[86500]);await P.send("evm_mine",[]);const r=await fill(o,{trig:1400,market:1400});t("an expired order cannot sell",!r.ok&&r.why==="InvalidOrderDeadlineExpired",J(r)); }
{ const o=await make({lo:"1500",start:await now()+3600});const r=await fill(o,{trig:1400,market:1400});t("a start in the future (fast clock) would leave the user unprotected: the contract refuses",!r.ok&&r.why==="InvalidOrderStartInFuture",J(r)); }
{ const other=ethers.Wallet.createRandom(),o=await make({lo:"1500"});o.sig=await (async()=>{const {EIP712Domain,...ty}=A.TYPES;return other.signTypedData(A.typedOrder(8453,o.m).domain,JSON.parse(JSON.stringify(ty)),o.m);})();
  const r=await fill(o,{trig:1400,market:1400});t("someone else's signature is refused",!r.ok&&r.why==="InvalidSignature",J(r)); }
{ const o=await make({lo:"1500"}),probe=async()=>{try{return (await P.call({to:user.address,data:new ethers.Interface(["function isValidSignature(bytes32,bytes) view returns(bytes4)"]).encodeFunctionData("isValidSignature",[o.digest,o.sig])})).startsWith("0x1626ba7e");}catch{return false;}};
  for(const [n,want] of [["Bad7702",false],["Good7702",true]]){const d=await deploy("Mocks.sol",n);await P.send("anvil_setCode",[user.address,"0xef0100"+(await d.getAddress()).slice(2)]);
    const p=await probe(),r=await fill(o,{trig:1400,market:1400});t(`EIP-7702 wallet, ${want?"accepting":"not accepting"} code: our check before placing agrees with the contract`,p===want&&r.ok===want,p+" "+J(r));}
  await P.send("anvil_setCode",[user.address,"0x"]); }
{ const o=await make({lo:"1500"});o.m.witness={...o.m.witness,output:{...o.m.witness.output,limit:"1"}};const r=await fill(o,{trig:1400,market:1400});t("nobody can lower the floor after signing",!r.ok&&r.why==="InvalidSignature",J(r)); }
{ const o=await make({lo:"1500"});o.m.witness={...o.m.witness,output:{...o.m.witness.output,recipient:"0x000000000000000000000000000000000000dEaD"}};const r=await fill(o,{trig:1400,market:1400});t("nobody can change the receiver after signing",!r.ok&&r.why==="InvalidSignature",J(r)); }
console.log(`${ok} ok, ${bad} failed`);process.exit(bad?1:0);
