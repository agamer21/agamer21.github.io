"use strict";
const $ = id => document.getElementById(id);
const starts = {easy:500, medium:200, hard:100};
const games = [
  ["Blackjack","♠","Get closer to 21 than the dealer without going over. Aces count as 1 or 11. The dealer stands on all 17s. A natural pays 3:2. A tie returns your bet. Double takes one more card and ends your turn."],
  ["Plinko","∴","Click Drop again while balls are falling. Choose 1–20 balls per click. Your total bet is divided across the balls. Combined winnings round to cents. Pick 8, 12 or 16 rows and low, medium or high risk: more rows and higher risk make the edge pockets pay far more. Each bounce goes left or right with equal odds. The multiplier on the landing pocket includes your original bet."],
  ["Slots","7","One payline. All five symbols are equally likely. Three 7s return 40×, any other triple returns 12×, and any pair returns 1×. All other spins lose the bet."],
  ["Poker","♦","Five-card draw. Hold the cards you want, then draw once. Returns include the bet.\nRoyal flush 250× · Straight flush 50×\nFour of a kind 25× · Full house 9×\nFlush 6× · Straight 4× · Three of a kind 3×\nTwo pair 2× · Pair of jacks or higher 1×"],
  ["Roulette","◎","Click the table to stack chips on as many bets as you like: single numbers pay 36×, dozens and columns 3×, red/black, odd/even and 1–18/19–36 pay 2×. Right-click removes your last chip. Press Spin, then click the wheel to speed it up. Each of the 37 pockets is equally likely. Returns include the bet."]
];
const key="agArcade.casino.v1";
let state={level:"easy",sound:true,banks:{}};
try {
  const saved=JSON.parse(localStorage.getItem(key));
  if(saved && Object.hasOwn(starts,saved.level) && saved.banks) state=saved;
} catch {}
function save(){
  try{localStorage.setItem(key,JSON.stringify(state))}
  catch{$("storage").textContent="Saving unavailable"}
}
function bank(){
  return state.banks[state.level] ??= {cash:starts[state.level],history:[],bet:10,round:null};
}
const requestedGame=games.findIndex(([name])=>name.toLowerCase()===location.hash.slice(1));
let game=bank().round?.game??Math.max(0,requestedGame), busy=false, audio;
const money=n=>"$"+n.toLocaleString("en-US",{minimumFractionDigits:Number.isInteger(n)?0:2, maximumFractionDigits:2});
const random=n=>{
  const data=new Uint32Array(1);
  do{crypto.getRandomValues(data)}while(data[0]>=4294967296-4294967296%n);
  return data[0]%n;
};
function sound(high=false){
  if(!state.sound || !window.AudioContext)return;
  audio??=new AudioContext();
  const source=audio.createBufferSource(), buffer=audio.createBuffer(1,2400,audio.sampleRate);
  const wave=buffer.getChannelData(0);
  for(let i=0;i<wave.length;i++)wave[i]=(Math.random()-.5)*.25*Math.exp(-i/(high?480:175));
  source.buffer=buffer;source.connect(audio.destination);source.start();
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches?0:ms));
function button(parent,text,action,primary=false){
  const b=document.createElement("button");
  b.textContent=text;b.onclick=action;
  if(primary)b.className="gold";
  $(parent).append(b);
  return b;
}
games.forEach(([name,icon],i)=>{
  const b=button("tabs",name,()=>{game=i;history.replaceState(null,"","#"+name.toLowerCase());show()});
  b.innerHTML="<b>"+icon+"</b>"+name;
});
const cents=value=>Math.round(value*100)/100;
function setStake(value){
  if(busy || bank().round || !Number.isFinite(value) || value<.01 || value>bank().cash)return;
  bank().bet=cents(value);
  save();sound();ui();
}
$("custom").onsubmit=event=>{
  event.preventDefault();
  setStake($("amount").valueAsNumber);
};
$("allIn").onclick=()=>setStake(bank().cash);
function ui(){
  const {cash,round,history}=bank();
  const locked=busy||!!round;
  const inFlight=flights.length>0;
  const editing=document.activeElement===$("amount") && game===1;
  if(!locked && !inFlight && cash<bank().bet)bank().bet=cash||1;
  $("amount").max=cash;
  if(!editing)$("amount").value=round?.bet??bank().bet;
  for(const field of $("custom").elements)field.disabled=locked||cash<.01;
  $("allIn").setAttribute("aria-pressed",String(bank().bet===cash));
  $("balance").textContent=money(cash);
  $("level").value=state.level;
  $("level").disabled=locked||inFlight;
  $("restart").disabled=busy||inFlight;
  $("audio").textContent=state.sound?"Sound on":"Sound off";
  $("bet").textContent=money(round?.bet??bank().bet);
  [...$("tabs").children].forEach((tab,i)=>{
    tab.disabled=locked||inFlight;tab.setAttribute("aria-pressed",game===i);
  });
  $("chips").replaceChildren();
  [1,5,10,25,50,100,250,500,1000].forEach((n,i)=>{
    const b=button("chips",n,()=>setStake(n));
    b.style.setProperty("--chip",["#46505b","#a7353a","#215693","#2b7656","#6f458e","#18191c","#954923","#31437e","#813463"][i]);
    b.setAttribute("aria-pressed",bank().bet===n);
    b.disabled=locked||cash<n;
  });
  $("log").innerHTML=history.map(({name,net})=>'<div class="entry">'+games.find(([title])=>title===name)?.[0]+'<b class="'+(net>0?'win':net<0?'loss':'')+'">'+(net<0?'−':net>0?'+':'')+money(Math.abs(net))+'</b></div>').join("")||'<p class="empty">Your first result will appear here.</p>';
  if(game===1 && (cash>=.01 || inFlight)){
    renderDropControls();
    return;
  }
  $("actions").replaceChildren();
  if(busy)return;
  if(round){
    if(game===0){
      button("actions","Hit",()=>hit(false),true);
      button("actions","Stand",stand);
      if(round.player.length===2 && cash>=round.bet)button("actions","Double",()=>hit(true));
    }else button("actions","Draw",draw,true);
  }else if(cash<.01){
    $("message").textContent="Below the minimum bet. Start over for a fresh balance.";
    button("actions","Start over",restart,true);
  }else if(game===4){
    button("actions","Spin",spinWheel,true);button("actions","Undo",undoBet);if(lastBets)button("actions","Rebet",rebet);button("actions","Clear",clearBets);
  }else button("actions",["Deal","Drop ball","Spin","Deal"][game],start,true);
}
function settle(label,multiple,returnAmount){
  const account=bank(),bet=account.round.bet,net=cents((returnAmount??bet*multiple)-bet);
  account.cash=cents(account.cash+net+bet);
  account.history.unshift({name:games[game][0],net});
  account.history.length=Math.min(6,account.history.length);
  account.round=null;save();
  return label+" · "+(net===0?"Bet returned":(net>0?"+":"−")+money(Math.abs(net)));
}
function finish(message){
  busy=false;
  $("message").textContent=message;
  ui();
  showResult();
  sound(true);
}
function begin(){
  const account=bank();
  if($("amount").valueAsNumber!==account.bet){
    if(!$("amount").reportValidity())return false;
    account.bet=cents($("amount").valueAsNumber);
    ballCount=Math.min(ballCount,Math.round(account.bet*100));
  }
  const bet=account.bet;
  if(busy||account.round||bet>account.cash||bet<.01)return false;
  account.cash=cents(account.cash-bet);
  account.round={game,bet};
  $("message").textContent="";
  sound();return true;
}
function deck(){
  const cards=Array.from({length:52},(_,i)=>i);
  for(let i=51;i>0;i--){const j=random(i+1);[cards[i],cards[j]]=[cards[j],cards[i]]}
  return cards;
}
const rank=c=>c%13+2;
function card(c,holdable=false){
  if(c==null)return '<div class="card back"><i>AG</i></div>';
  const suit="♠♥♦♣"[Math.floor(c/13)];
  const value=["J","Q","K","A"][rank(c)-11]||rank(c);
  const corner="<small>"+value+"<br>"+suit+"</small>";
  const tag=holdable?"button":"div";
  return "<"+tag+' class="card '+("♥♦".includes(suit)?"red":"")+'" aria-label="'+value+suit+'">'+corner+"<i>"+suit+"</i>"+corner+"</"+tag+">";
}
function score(cards){
  let total=0,aces=0;
  for(const c of cards){
    if(rank(c)===14){aces++;total+=11}else total+=Math.min(rank(c),10);
  }
  while(total>21&&aces-->0)total-=10;
  return total;
}
function blackjack(round,reveal=false){
  const row=(name,cards)=>'<div><div class="seat">'+name+' <span>'+score(cards.filter(c=>c!=null))+'</span></div><div class="hand">'+cards.map(c=>card(c)).join("")+'</div></div>';
  $("scene").innerHTML=row("DEALER",reveal?round.dealer:[round.dealer[0],null])+'<div class="rule">Blackjack pays 3 to 2</div>'+row("YOU",round.player);
}
function hit(double){
  const r=bank().round;
  if(double){bank().cash=cents(bank().cash-r.bet);r.bet=cents(r.bet*2)}
  r.player.push(r.deck.pop());
  if(double||score(r.player)>=21)return stand();
  blackjack(r);save();ui();sound();
}
function stand(){
  const r=bank().round, player=score(r.player);
  const natural=player===21&&r.player.length===2;
  const dealerNatural=score(r.dealer)===21&&r.dealer.length===2;
  if(!natural&&player<=21)while(score(r.dealer)<17)r.dealer.push(r.deck.pop());
  const dealer=score(r.dealer);
  blackjack(r,true);
  if(player>21)finish(settle("Bust",0));
  else if(natural&&!dealerNatural)finish(settle("Blackjack",2.5));
  else if(dealerNatural&&!natural)finish(settle("Dealer blackjack",0));
  else if(player===dealer)finish(settle("Push",1));
  else if(dealer>21||player>dealer)finish(settle("You win",2));
  else finish(settle("Dealer wins",0));
}
function poker(r,holdable){
  $("scene").innerHTML='<div class="rule">Jacks or better</div><div class="hand poker">'+r.player.map(c=>card(c,holdable)).join("")+"</div>";
  if(holdable)document.querySelectorAll(".poker button").forEach((b,i)=>{
    b.setAttribute("aria-pressed",r.hold[i]);
    b.onclick=()=>{r.hold[i]=!r.hold[i];b.setAttribute("aria-pressed",r.hold[i]);sound();save()};
  });
}
function evaluate(cards){
  const ranks=cards.map(rank).sort((a,b)=>a-b);
  const counts=new Map();
  for(const n of ranks)counts.set(n,(counts.get(n)||0)+1);
  const groups=[...counts.values()].sort((a,b)=>b-a);
  const flush=cards.every(c=>Math.floor(c/13)===Math.floor(cards[0]/13));
  const straight=counts.size===5&&(ranks[4]-ranks[0]===4||ranks.join()==="2,3,4,5,14");
  if(flush&&straight)return ranks[0]===10?["Royal flush",250]:["Straight flush",50];
  if(groups[0]===4)return ["Four of a kind",25];
  if(groups[0]===3&&groups[1]===2)return ["Full house",9];
  if(flush)return ["Flush",6];
  if(straight)return ["Straight",4];
  if(groups[0]===3)return ["Three of a kind",3];
  if(groups[1]===2)return ["Two pair",2];
  if([...counts].some(([n,count])=>n>=11&&count===2))return ["High pair",1];
  return ["No paying hand",0];
}
function draw(){
  const r=bank().round;
  r.player=r.player.map((c,i)=>r.hold[i]?c:r.deck.pop());
  poker(r,false);finish(settle(...evaluate(r.player)));
}
function reels(values){
  $("scene").innerHTML='<div class="rule">Triple sevens pay 40×</div><div class="reels">'+values.map(n=>"<span>"+"7★♣♦♥"[n]+"</span>").join("")+"</div>";
}
async function spin(){
  const result=[random(5),random(5),random(5)],unique=new Set(result).size;
  const payout=unique===1?(result[0]===0?40:12):unique===2?1:0;
  const message=settle(unique===1?"Triple":unique===2?"Pair":"No match",payout);
  reels(result);
  const faces=document.querySelectorAll(".reels span");
  for(let i=0;i<20;i++){
    faces.forEach((face,j)=>{
      const stop=9+j*5;
      if(i>stop)return;
      face.textContent="7★♣♦♥"[i===stop?result[j]:random(5)];
      if(i===stop)animate(face,[{transform:"translateY(-8px)"},{transform:"translateY(4px)"},{transform:"none"}],260);
      else animate(face,[{filter:"blur(2px)",transform:"translateY(-3px)"},{transform:"translateY(3px)"}],55);
    });
    if(i%3===0)sound();
    await pause(55);
  }
  finish(message);
}
const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
let ballCount=state.ballCount||1;
let flights=[];
let frameId=0;
let lastClickSound=0;
const pocketGlow=Array(17).fill(0);
const pegGlow=new Float64Array(153);
const PT={8:{low:[5.6,2.1,1.1,1,.5],medium:[13,3,1.3,.7,.4],high:[29,4,1.5,.3,.2]},
12:{low:[10,3,1.6,1.4,1.1,1,.5],medium:[33,11,4,2,1.1,.6,.3],high:[170,24,8.1,2,.7,.2,.2]},
16:{low:[16,9,2,1.4,1.4,1.2,1.1,1,.5],medium:[110,41,10,5,3,1.5,1,.5,.3],high:[1000,130,26,9,4,2,.2,.2,.2]}};
const pBins=(n,k)=>{const h=PT[n][k];return h.concat(h.slice(0,-1).reverse());};
const cfg={n:PT[state.prow]?state.prow:8,risk:["low","medium","high"].includes(state.prisk)?state.prisk:"medium"};
let nextColor=0;

function animate(el,frames,duration){
  if(el && !reducedMotion.matches)el.animate(frames,{duration,easing:"cubic-bezier(.18,.75,.32,1)"});
}
function showResult(){
  const profit=bank().history[0]?.net>0;
  const tint=profit?"#92efbf":"#ffe4ab";
  animate($("balance"),[{color:tint,transform:"translateY(-3px)"},{transform:"none"}],520);
  animate($("log").firstElementChild,[{opacity:.3,transform:"translateX(12px)"},{opacity:1,transform:"none"}],300);
  animate($("message"),[{opacity:.4,transform:"translateY(6px)"},{opacity:1,transform:"none"}],270);
}
function renderDropControls(){
  let dropButton=$("dropButton");
  if(!dropButton){
    $("actions").innerHTML='<select id="plRisk" aria-label="Risk"><option value="low">Low risk</option><option value="medium">Medium risk</option><option value="high">High risk</option></select><select id="plRows" aria-label="Rows"><option value="8">8 rows</option><option value="12">12 rows</option><option value="16">16 rows</option></select><select id="batchSize" aria-label="Balls per drop"></select>';
    $("plRisk").value=cfg.risk;$("plRows").value=cfg.n;
    $("plRisk").onchange=()=>{cfg.risk=$("plRisk").value;state.prisk=cfg.risk;save();board({x:285,y:14});};
    $("plRows").onchange=()=>{cfg.n=+$("plRows").value;state.prow=cfg.n;save();board({x:285,y:14});};
    dropButton=button("actions","Drop",start,true);
    dropButton.id="dropButton";
    $("batchSize").onchange=()=>{
      ballCount=Number($("batchSize").value);
      state.ballCount=ballCount;
      save();
      renderDropControls();
    };
  }
  $("plRisk").disabled=$("plRows").disabled=flights.length>0;
  const count=$("batchSize");
  const max=Math.min(20,Math.round(bank().bet*100));
  if(count.options.length!==max){
    count.replaceChildren();
    for(let n=1;n<=max;n++)count.add(new Option(n+(n===1?" ball":" balls"),n));
  }
  ballCount=Math.min(state.ballCount||1,max);
  count.value=ballCount;
  dropButton.disabled=bank().cash<bank().bet;
  dropButton.textContent="Drop · "+money(bank().bet);
  if(flights.length){
    $("message").textContent=flights.length+" drop"+(flights.length===1?"":"s")+" in play · "+
      (dropButton.disabled?"Waiting for payout":"Click Drop again");
  }
}

function board(points){
  let canvas=$("board");
  if(!canvas){
    $("scene").innerHTML='<canvas id="board" width="1140" height="760" aria-label="Plinko board"></canvas>';
    canvas=$("board");
  }
  const n=cfg.n,bins=pBins(n,cfg.risk),sp=464/n,vs=296/n,pr=Math.max(2.4,5*Math.sqrt(8/n)),br=Math.max(5.5,10*Math.sqrt(8/n));
  const c=canvas.getContext("2d");c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,570,380);
  function circle(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
  const now=performance.now();
  for(let row=0;row<n;row++)for(let i=0;i<=row;i++){
    const x=285+(i-row/2)*sp,y=39+row*vs;
    const glow=Math.max(0,(pegGlow[row*(row+1)/2+i]-now)/220);
    if(glow>0)circle(x,y,pr+(pr*2)*(1-glow),"rgba(255,223,148,"+glow*.58+")");
    circle(x,y+pr*.6,pr,"#002b26");
    circle(x,y,pr+glow,glow?"#ffffff":"#ffebbb");
  }
  const fs=n>12?8.5:n>8?11:15,w=sp-4;
  bins.forEach((m,i)=>{
    const x=285+(i-n/2)*sp;
    const glow=pocketGlow[i]-now;
    if(glow>0){c.shadowBlur=18;c.shadowColor="#fff09d"}
    c.fillStyle=glow>0?"#fff4a4":m>=10?"#e58a4a":m>=4?"#efb960":m>=2?"#ffe5ae":"#103a31";
    c.beginPath();c.roundRect(x-w/2,330,w,36,Math.min(7,w/4));c.fill();
    c.shadowBlur=0;
    c.fillStyle=glow>0||m>=2?"#252016":"#ffefcf";c.font="bold "+fs+"px Arial";c.textAlign="center";c.fillText(m+"×",x,353);
  });
  for(const ball of Array.isArray(points)?points:[points]){
    const {x,y}=ball;
    circle(x+1,y+3,br,"#07251f80");
    circle(x,y,br,ball.color||"#ff8055");
    circle(x-br*.3,y-br*.3,br*.3,"#fffbdb");
  }
}
function payDrop(ticket){
  const account=bank();
  account.cash=cents(account.cash+ticket.prize);
  const net=cents(ticket.prize-ticket.bet);
  account.history.unshift({name:"Plinko",net});
  account.history.length=Math.min(6,account.history.length);
  return ticket.label+" · "+(net===0?"Bet returned":(net>0?"+":"−")+money(Math.abs(net)));
}
function saveFlights(){
  bank().pending=flights.map(f=>f.ticket);
  save();
}
function drop(){
  const account=bank();
  const bet=account.round.bet;
  const n=cfg.n,bins=pBins(n,cfg.risk);
  const balls=Array.from({length:ballCount},()=>{
    const steps=[0];
    for(let row=0;row<n;row++)steps.push(steps[row]+random(2));
    return steps;
  });
  const prize=cents(balls.reduce((total,path)=>total+bet*bins[path[n]],0)/balls.length);
  const label=balls.length===1?bins[balls[0][n]]+"× pocket":balls.length+" balls · Returned "+money(prize);
  const color=["#ff8055","#ffd05b","#9ce0ff","#efa9ef"][nextColor++%4];
  flights.push({n,bins,balls,color,start:performance.now(),ticket:{bet,prize,label},landed:0,rows:Array(balls.length).fill(-1)});
  account.round=null;
  saveFlights();
  ui();
  animate($("dropButton"),[{transform:"scale(.95)"},{transform:"scale(1)"}],160);
  if(!frameId)frameId=requestAnimationFrame(tickPlinko);
}
function tickPlinko(now){
  frameId=0;
  const points=[];
  let result="";
  flights=flights.filter(flight=>{
    for(let i=flight.landed;i<flight.balls.length;i++){
      const path=flight.balls[i];
      const fn=flight.n,sp=464/fn,vs=296/fn;
      const progress=reducedMotion.matches?fn:(now-flight.start-i*90)/(fn>8?Math.max(95,1440/fn):180);
      if(progress<0)break;
      if(progress>=fn){
        flight.landed++;
        pocketGlow[path[fn]]=now+340;
        if(now-lastClickSound>75){sound(true);lastClickSound=now}
        continue;
      }
      const row=Math.floor(progress),t=progress-row;
      if(row!==flight.rows[i]){
        flight.rows[i]=row;
        pegGlow[row*(row+1)/2+path[row]]=now+220;
        if(now-lastClickSound>105){sound();lastClickSound=now}
      }
      const x=285+(path[row]-row/2)*sp+(path[row+1]-path[row]-.5)*sp*t;
      const y=24+progress*vs-1.75*vs*t*(1-t);
      points.push({x,y,color:flight.color});
    }
    if(flight.landed<flight.balls.length)return true;
    result=payDrop(flight.ticket);
    return false;
  });
  board(points);
  if(result){
    saveFlights();
    $("message").textContent=result;
    ui();
    showResult();
  }
  if(flights.length || pocketGlow.some(t=>t>now))frameId=requestAnimationFrame(tickPlinko);
  else board({x:285,y:14});
}
const pockets=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const REDS=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const hue=n=>n===0?"green":REDS.has(n)?"red":"black";
const BETS={red:[2,n=>hue(n)==="red"],black:[2,n=>hue(n)==="black"],odd:[2,n=>n>0&&n%2===1],even:[2,n=>n>0&&n%2===0],low:[2,n=>n>=1&&n<=18],high:[2,n=>n>=19],
  d1:[3,n=>n>=1&&n<=12],d2:[3,n=>n>=13&&n<=24],d3:[3,n=>n>=25],c1:[3,n=>n>0&&n%3===1],c2:[3,n=>n>0&&n%3===2],c3:[3,n=>n>0&&n%3===0]};
const betTest=(k,n)=>k[0]==="n"?n===+k.slice(1):BETS[k][1](n);
const betMult=k=>k[0]==="n"?36:BETS[k][0];
const betLabel=k=>k[0]==="n"?"number "+k.slice(1):({low:"1–18",high:"19–36",d1:"1st 12",d2:"2nd 12",d3:"3rd 12",c1:"column 1",c2:"column 2",c3:"column 3"}[k]||k);
let tb={},tbOrder=[],lastBets=null,rHist=[],rw=null,rLast=0;
const tbTotal=()=>cents(Object.values(tb).reduce((a,b)=>a+b,0));
const chipTxt=v=>v>=1000?(v/1000)+"k":v%1?v.toFixed(2):""+v;
function chipColor(v){return v>=500?"#813463":v>=100?"#18191c":v>=25?"#2b7656":v>=5?"#a7353a":"#215693";}
function renderChips(){
  document.querySelectorAll(".felt [data-k]").forEach(c=>{
    c.querySelector(".chip")?.remove();
    const v=tb[c.dataset.k];
    if(v){const i=document.createElement("i");i.className="chip";i.textContent=chipTxt(v);i.style.setProperty("--chip",chipColor(v));c.append(i);}
  });
  const total=tbTotal();
  if(!busy&&$("message")&&game===4)$("message").textContent=total?"On the table: "+money(total)+" across "+Object.keys(tb).length+" bet"+(Object.keys(tb).length>1?"s":"")+". Press Spin.":"Click the table to place chips, then press Spin.";
}
function placeBet(k){
  if(busy||bank().round)return;
  const chip=bank().bet;
  if(cents(tbTotal()+chip)>bank().cash){$("message").textContent="Not enough balance for another "+money(chip)+" chip.";return;}
  $("scene").querySelectorAll(".felt .hit").forEach(e=>e.classList.remove("hit"));
  tb[k]=cents((tb[k]||0)+chip);tbOrder.push([k,chip]);sound();renderChips();
}
function undoBet(){
  const last=tbOrder.pop();if(!last||busy)return;
  tb[last[0]]=cents(tb[last[0]]-last[1]);if(tb[last[0]]<.005)delete tb[last[0]];renderChips();sound();
}
function rebet(){
  if(busy||!lastBets)return;const total=cents(Object.values(lastBets).reduce((a,b)=>a+b,0));
  if(total>bank().cash){$("message").textContent="Not enough balance to repeat "+money(total)+".";return;}
  $("scene").querySelectorAll(".felt .hit").forEach(e=>e.classList.remove("hit"));
  tb={...lastBets};tbOrder=Object.entries(tb);renderChips();sound();
}
function clearBets(){if(busy)return;tb={};tbOrder=[];renderChips();}
function feltHTML(){
  let h='<button class="rc green" data-k="n0" style="grid-row:1/4;grid-column:1">0</button>';
  for(let r=0;r<3;r++)for(let c=0;c<12;c++){const n=c*3+3-r;h+='<button class="rc '+hue(n)+'" data-k="n'+n+'" style="grid-row:'+(r+1)+';grid-column:'+(c+2)+'">'+n+'</button>';}
  h+='<button class="rb" data-k="c3" style="grid-row:1;grid-column:14">2:1</button><button class="rb" data-k="c2" style="grid-row:2;grid-column:14">2:1</button><button class="rb" data-k="c1" style="grid-row:3;grid-column:14">2:1</button>';
  [["d1","1st 12"],["d2","2nd 12"],["d3","3rd 12"]].forEach(([k,l],i)=>h+='<button class="rb" data-k="'+k+'" style="grid-row:4;grid-column:'+(2+i*4)+'/'+(6+i*4)+'">'+l+'</button>');
  [["low","1–18"],["even","EVEN"],["red",'<s class="dm red"></s>'],["black",'<s class="dm black"></s>'],["odd","ODD"],["high","19–36"]].forEach(([k,l],i)=>h+='<button class="rb" data-k="'+k+'" aria-label="'+k+'" style="grid-row:5;grid-column:'+(2+i*2)+'/'+(4+i*2)+'">'+l+'</button>');
  return h;
}
/* ---------- canvas wheel ---------- */
const S=720,R=S/2,STEP=Math.PI*2/37,TAU=Math.PI*2;
function conic(c,a,stops){const g=c.createConicGradient?c.createConicGradient(a,R,R):c.createRadialGradient(R,R,0,R,R,R);stops.forEach(([o,col])=>g.addColorStop(o,col));return g;}
function circle(c,r,fill,stroke,lw){c.beginPath();c.arc(R,R,r*R,0,TAU);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.lineWidth=lw;c.strokeStyle=stroke;c.stroke();}}
function radial(c,r0,r1,stops){const g=c.createRadialGradient(R,R,r0*R,R,R,r1*R);stops.forEach(([o,col])=>g.addColorStop(o,col));return g;}
function makeBowl(){
  const cv=document.createElement("canvas");cv.width=cv.height=S;const c=cv.getContext("2d");
  circle(c,1,"#000a");
  circle(c,.995,conic(c,-.6,[[0,"#8a5a2c"],[.15,"#4a2a12"],[.35,"#9a6a36"],[.55,"#3a200d"],[.75,"#8a5a2c"],[1,"#8a5a2c"]]));
  circle(c,.94,conic(c,.4,[[0,"#f4f4f4"],[.12,"#8c9094"],[.3,"#e8eaec"],[.5,"#6e7276"],[.7,"#f1f3f5"],[.88,"#8a8e92"],[1,"#f4f4f4"]]));
  circle(c,.925,radial(c,.62,.925,[[0,"#1c1008"],[.35,"#3b2210"],[.75,"#6b3f1c"],[1,"#8a5a2c"]]));
  c.globalAlpha=.35;circle(c,.925,conic(c,0,[[0,"#fff0"],[.1,"#ffe9c0"],[.2,"#fff0"],[.6,"#fff0"],[.7,"#ffe9c0"],[.8,"#fff0"],[1,"#fff0"]]));c.globalAlpha=1;
  circle(c,.80,null,"#00000033",3);circle(c,.805,null,"#ffffff1a",1.5);
  for(let k=0;k<8;k++){const a=k*TAU/8+TAU/16;c.save();c.translate(R+Math.cos(a)*.765*R,R+Math.sin(a)*.765*R);c.rotate(a);
    c.shadowColor="#000b";c.shadowBlur=8;c.shadowOffsetY=3;
    const g=c.createLinearGradient(-9,-9,9,9);g.addColorStop(0,"#fff0b8");g.addColorStop(.5,"#d9a93f");g.addColorStop(1,"#7a5418");c.fillStyle=g;
    c.beginPath();c.moveTo(-13,0);c.lineTo(0,-8);c.lineTo(13,0);c.lineTo(0,8);c.closePath();c.fill();c.restore();}
  return cv;
}
function makeRotor(){
  const cv=document.createElement("canvas");cv.width=cv.height=S;const c=cv.getContext("2d");
  const col={green:["#26a06c","#0d4a30"],red:["#d8303c","#7a1019"],black:["#34383c","#050607"]};
  pockets.forEach((n,i)=>{
    const a0=-Math.PI/2+(i-.5)*STEP,a1=a0+STEP,[hi,lo]=col[hue(n)];
    c.beginPath();c.arc(R,R,.665*R,a0,a1);c.arc(R,R,.44*R,a1,a0,true);c.closePath();
    c.fillStyle=radial(c,.44,.665,[[0,hi],[.7,lo],[1,hi]]);c.fill();
  });
  circle(c,.665,null,radial(c,.6,.7,[[0,"#d8ac55"],[1,"#8c6420"]]),6);
  for(let i=0;i<37;i++){const a=-Math.PI/2+(i-.5)*STEP,x0=R+Math.cos(a)*.44*R,y0=R+Math.sin(a)*.44*R,x1=R+Math.cos(a)*.665*R,y1=R+Math.sin(a)*.665*R;
    c.lineCap="round";c.strokeStyle="#7a5418";c.lineWidth=5;c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.stroke();
    c.strokeStyle="#f3d487";c.lineWidth=2.4;c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.stroke();}
  c.textAlign="center";c.textBaseline="middle";c.font="700 23px Georgia";
  pockets.forEach((n,i)=>{const a=-Math.PI/2+i*STEP;c.save();c.translate(R+Math.cos(a)*.555*R,R+Math.sin(a)*.555*R);c.rotate(a+Math.PI/2);
    c.fillStyle="#0007";c.fillText(n,1,2);c.fillStyle="#fff";c.fillText(n,0,0);c.restore();});
  circle(c,.44,radial(c,.36,.44,[[0,"#f6dd96"],[.5,"#b8893a"],[1,"#6b4a18"]]));
  circle(c,.40,conic(c,0,[[0,"#7a4a1e"],[.125,"#a66a2c"],[.25,"#5b3417"],[.375,"#a66a2c"],[.5,"#7a4a1e"],[.625,"#a66a2c"],[.75,"#5b3417"],[.875,"#a66a2c"],[1,"#7a4a1e"]]));
  circle(c,.40,radial(c,.05,.40,[[0,"#fff3"],[.6,"#0000"],[1,"#0007"]]),"#e2bd6a",4);
  for(let k=0;k<4;k++){c.save();c.translate(R,R);c.rotate(k*Math.PI/2+Math.PI/4);
    const g=c.createLinearGradient(0,-10,0,10);g.addColorStop(0,"#fff0b8");g.addColorStop(.5,"#c99a3a");g.addColorStop(1,"#6b4a18");
    c.fillStyle=g;c.shadowColor="#0008";c.shadowBlur=6;c.shadowOffsetY=3;c.fillRect(.1*R,-8,.2*R,16);
    c.beginPath();c.arc(.32*R,0,13,0,TAU);c.fill();c.restore();}
  circle(c,.105,radial(c,0,.105,[[0,"#fff7d0"],[.5,"#d9a93f"],[1,"#6b4a18"]]),"#5a3d12",2);
  return cv;
}
let bowlCv,rotorCv;
function drawWheel(ctx,thR,ball){
  bowlCv??=makeBowl();rotorCv??=makeRotor();
  ctx.clearRect(0,0,S,S);ctx.drawImage(bowlCv,0,0);
  ctx.save();ctx.translate(R,R);ctx.rotate(thR);ctx.translate(-R,-R);ctx.drawImage(rotorCv,0,0);ctx.restore();
  circle(ctx,.665,null,"#0006",2);
  if(ball){
    const bx=R+Math.cos(ball.a)*ball.r*R,by=R+Math.sin(ball.a)*ball.r*R,br=.034*R;
    if(ball.v)for(let k=3;k>=1;k--){const a=ball.a-Math.sign(ball.v)*Math.min(.5,Math.abs(ball.v)*.012)*k;ctx.globalAlpha=.16;ctx.beginPath();ctx.arc(R+Math.cos(a)*ball.r*R,R+Math.sin(a)*ball.r*R,br,0,TAU);ctx.fillStyle="#fff";ctx.fill();}
    ctx.globalAlpha=1;
    ctx.beginPath();ctx.ellipse(bx+5,by+8,br*1.05,br*.8,0,0,TAU);ctx.fillStyle="#0009";ctx.fill();
    const g=ctx.createRadialGradient(bx-br*.4,by-br*.45,br*.1,bx,by,br);g.addColorStop(0,"#fff");g.addColorStop(.5,"#dfe5e8");g.addColorStop(1,"#7b858a");
    ctx.beginPath();ctx.arc(bx,by,br,0,TAU);ctx.fillStyle=g;ctx.fill();
  }
  const gl=ctx.createRadialGradient(R*.62,R*.5,0,R*.62,R*.5,R*.9);gl.addColorStop(0,"rgba(255,255,255,.2)");gl.addColorStop(.5,"rgba(255,255,255,.04)");gl.addColorStop(1,"rgba(255,255,255,0)");
  ctx.save();ctx.beginPath();ctx.arc(R,R,.925*R,0,TAU);ctx.clip();ctx.fillStyle=gl;ctx.fillRect(0,0,S,S);ctx.restore();
}
const wrap=x=>{x%=TAU;return x>Math.PI?x-TAU:x<-Math.PI?x+TAU:x;};
const WC=4.2,TAUB=4.4,SPIRAL=1.5,TAILD=2.6;
function planSpin(index){
  const th0=rw.thR,tauR=4.5,ang=t=>th0+.25*t+2.2*tauR*(1-Math.exp(-t/tauR));
  const bounce=(Math.random()<.5?-1:1)*(.22+Math.random()*.3),b0=Math.random()*TAU;
  const target=-Math.PI/2+index*STEP+bounce;let best=1e9,w0=12;
  for(let w=11;w<16;w+=.0002){const td=TAUB*Math.log(w/WC)+SPIRAL,th=b0-w*TAUB*(1-Math.exp(-td/TAUB));
    const e=Math.abs(wrap(th-(ang(td)+target)));if(e<best){best=e;w0=w;}}
  const ts=TAUB*Math.log(w0/WC);
  return {th0,ang,bounce,b0,w0,ts,td:ts+SPIRAL,end:ts+SPIRAL+TAILD,tgt:-Math.PI/2+index*STEP,index,kick:0,lastDef:-1,lastPocket:null};
}
function stepSpin(p,t){
  const thR=p.ang(t);let a,r,v=0;
  if(t<p.td){
    const w=p.w0*Math.exp(-t/TAUB);a=p.b0-p.w0*TAUB*(1-Math.exp(-t/TAUB));v=-w;
    const u=Math.max(0,(t-p.ts)/SPIRAL),e=u*u*(3-2*u);
    r=(t<.35?.6+.2*Math.min(1,t/.35):.8)-(.8-.665)*e;
    const k=Math.floor((a-Math.PI/16)/(TAU/8));if(p.lastDef!==k){if(p.lastDef!==-1&&r>.68&&r<.82){p.kick=.03*(.4+Math.random());sound();}p.lastDef=k;}
    p.kick*=.93;r+=p.kick*(u>0?1:.3);
  }else{
    const u=t-p.td,phi=p.tgt+p.bounce*Math.exp(-2.1*u)*Math.cos(9*u);
    a=thR+phi;r=.6+.062*Math.exp(-2.7*u)*Math.abs(Math.cos(6.6*u));
    const pk=Math.round(phi/STEP);if(p.lastPocket!==null&&pk!==p.lastPocket)sound();p.lastPocket=pk;
    v=(-9*p.bounce*Math.exp(-2.1*u)*Math.sin(9*u))*.5;
  }
  return {thR,ball:{a,r,v}};
}
function buildScene(){
  $("scene").innerHTML='<div class="rwrap"><div class="wheelbox"><canvas width="'+S+'" height="'+S+'" aria-label="Roulette wheel"></canvas><div class="rres" aria-live="polite"></div><div class="hist"></div></div><div class="felt">'+feltHTML()+'</div></div>';
  const cv=$("scene").querySelector("canvas"),ctx=cv.getContext("2d");
  rw={cv,ctx,thR:rw?.thR||0,rest:rw?rw.rest:-Math.PI/2+rLast*STEP,plan:null,t0:0,speed:1,last:performance.now()};
  cv.onclick=()=>{if(rw.plan)rw.speed=4;};
  $("scene").querySelectorAll(".felt [data-k]").forEach(b=>{b.onclick=()=>placeBet(b.dataset.k);b.oncontextmenu=e=>{e.preventDefault();undoBet();};});
  histUI();renderChips();loop();
}
function histUI(){const h=$("scene").querySelector(".hist");if(h)h.innerHTML=rHist.slice(0,12).map(n=>'<b class="'+hue(n)+'">'+n+'</b>').join("");}
function loop(){
  const me=rw;if(!me||!me.cv.isConnected)return;
  const now=performance.now(),dt=Math.min(.05,(now-me.last)/1000);me.last=now;
  if(me.plan){
    me.t0+=dt*me.speed;const p=me.plan,t=Math.min(me.t0,p.end),s=stepSpin(p,t);
    me.thR=s.thR;drawWheel(me.ctx,me.thR,s.ball);
    if(me.t0>=p.end){me.rest=p.tgt;me.plan=null;me.speed=1;me.done&&me.done();return requestAnimationFrame(loop);}
  }else{me.thR+=.25*dt;drawWheel(me.ctx,me.thR,{a:me.thR+me.rest,r:.6,v:0});}
  requestAnimationFrame(loop);
}
function wheel(){buildScene();}
async function spinWheel(){
  const account=bank(),keys=Object.keys(tb),total=tbTotal();
  if(busy||account.round)return;
  if(!total){$("message").textContent="Place a chip on the table first.";return;}
  if(total>account.cash){$("message").textContent="Your bets total "+money(total)+" — more than your balance. Undo or clear some.";return;}
  account.cash=cents(account.cash-total);account.round={game,bet:total};save();
  busy=true;ui();$("message").textContent="No more bets…";
  const index=random(37),n=pockets[index];
  const reduced=reducedMotion.matches;
  $("scene").querySelectorAll(".felt .hit").forEach(e=>e.classList.remove("hit"));
  $("scene").querySelector(".rres").textContent="";
  if(!reduced){
    rw.plan=planSpin(index);rw.t0=0;rw.speed=1;
    await new Promise(res=>rw.done=res);
  }else{rw.rest=-Math.PI/2+index*STEP;}
  rLast=index;
  let payout=0;const wins=[];
  keys.forEach(k=>{if(betTest(k,n)){payout+=tb[k]*betMult(k);wins.push(k);}});
  payout=cents(payout);
  rHist.unshift(n);rHist.length=Math.min(12,rHist.length);
  const res=$("scene").querySelector(".rres");if(res){res.textContent=n;res.className="rres show "+hue(n);}
  $("scene").querySelectorAll(".felt [data-k]").forEach(b=>{if(betTest(b.dataset.k,n)&&(b.dataset.k[0]==="n"||tb[b.dataset.k]))b.classList.add("hit");});
  histUI();
  lastBets={...tb};tb={};tbOrder=[];renderChips();
  const message=settle(n+" "+hue(n)+(wins.length?" · "+wins.length+" winning bet"+(wins.length>1?"s":""):" · no winning bets"),0,payout);
  finish(message);
}
function start(){
  if(!begin())return;
  const r=bank().round;
  if(game===1)return drop();
  if(game===2){busy=true;ui();return spin()}
  r.deck=deck();r.player=r.deck.splice(0,game===0?2:5);
  if(game===0){
    r.dealer=r.deck.splice(0,2);
    if(score(r.player)===21||score(r.dealer)===21)return stand();
  }else r.hold=Array(5).fill(false);
  save();show();
}
function show(){
  cancelAnimationFrame(frameId);
  frameId=0;
  $("scene").replaceChildren();
  animate($("scene"),[{opacity:.35,transform:"translateY(9px)"},{opacity:1,transform:"none"}],320);
  const r=bank().round;
  $("title").textContent=games[game][0];
  $("message").textContent=["Choose your bet and deal a hand.","Click Drop as often as you like. Each click places one total bet.","Choose a chip to set your bet.","Deal five cards, then hold your favorites.","Choose a color or zero."][game];
  if(game===0){
    if(r){blackjack(r);$("message").textContent="Hit, stand or double down."}
    else $("scene").innerHTML='<div class="hand">'+card(null)+card(null)+'</div><div class="rule">Blackjack pays 3 to 2</div><div class="hand">'+card(12)+card(22)+'</div>';
  }
  if(game===1)board({x:285,y:14});
  if(game===2)reels([3,0,2]);
  if(game===3){
    poker(r||{player:Array(5).fill(null)},!!r);
    if(r)$("message").textContent="Select cards to hold, then draw.";
  }
  if(game===4)wheel();
  ui();
}
$("level").onchange=e=>{state.level=e.target.value;game=bank().round?.game??game;save();show()};
$("audio").onclick=()=>{state.sound=!state.sound;save();ui()};
$("help").onclick=()=>{
  $("heading").textContent=games[game][0];
  $("copy").textContent=games[game][2];
  $("confirm").hidden=true;$("dismiss").textContent="Close";$("info").showModal();
};
function restart(){
  $("heading").textContent="Start over?";
  $("copy").textContent="This resets your "+state.level+" balance to "+money(starts[state.level])+" and clears its round history.";
  $("confirm").hidden=false;$("dismiss").textContent="Cancel";$("info").showModal();
}
$("restart").onclick=restart;
$("info").onclose=()=>{
  if($("info").returnValue==="yes"&&!$("confirm").hidden){
    delete state.banks[state.level];bank();save();show();
  }
  $("info").returnValue="";
};

// Recover already paid-for drops atomically if the page closed during the animation.
if(bank().pending?.length){
  for(const ticket of bank().pending)payDrop(ticket);
  bank().pending=[];
  save();
}
show();
