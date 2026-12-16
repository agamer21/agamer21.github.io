"use strict";
const $ = id => document.getElementById(id);
const starts = {easy:500, medium:200, hard:100};
const games = [
  ["Blackjack","♠","Get closer to 21 than the dealer without going over. Aces count as 1 or 11. The dealer stands on all 17s. A natural pays 3:2. A tie returns your bet. Double takes one more card and ends your turn."],
  ["Plinko","∴","Click Drop again while balls are falling. Choose 1–20 balls per click. Your total bet is divided across the balls. Combined winnings round to cents. Each ball takes its own path through eight rows. Each bounce goes left or right with equal odds. The multiplier on the landing pocket includes your original bet."],
  ["Slots","7","One payline. All five symbols are equally likely. Three 7s return 40×, any other triple returns 12×, and any pair returns 1×. All other spins lose the bet."],
  ["Poker","♦","Five-card draw. Hold the cards you want, then draw once. Returns include the bet.\nRoyal flush 250× · Straight flush 50×\nFour of a kind 25× · Full house 9×\nFlush 6× · Straight 4× · Three of a kind 3×\nTwo pair 2× · Pair of jacks or higher 1×"],
  ["Roulette","◎","Click the table to bet on red or black (2×) or any single number 0–36 (36×), then press Spin. Each of the 37 pockets is equally likely. Returns include the bet."]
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
    button("actions","Spin",spinWheel,true);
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
const pocketGlow=Array(9).fill(0);
const pegGlow=new Float64Array(36);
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
    $("actions").innerHTML='<select id="batchSize" aria-label="Balls per drop"></select>';
    dropButton=button("actions","Drop",start,true);
    dropButton.id="dropButton";
    $("batchSize").onchange=()=>{
      ballCount=Number($("batchSize").value);
      state.ballCount=ballCount;
      save();
      renderDropControls();
    };
  }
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

const bins=[10,3,1.5,.75,.25,.75,1.5,3,10];
function board(points){
  let canvas=$("board");
  if(!canvas){
    $("scene").innerHTML='<canvas id="board" width="1140" height="760" aria-label="Plinko board"></canvas>';
    canvas=$("board");
  }
  const c=canvas.getContext("2d");c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,570,380);
  function circle(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
  const now=performance.now();
  for(let row=0;row<8;row++)for(let i=0;i<=row;i++){
    const x=285+(i-row/2)*58,y=39+row*37;
    const glow=Math.max(0,(pegGlow[row*(row+1)/2+i]-now)/220);
    if(glow>0)circle(x,y,6+10*(1-glow),"rgba(255,223,148,"+glow*.58+")");
    circle(x,y+3,5,"#002b26");
    circle(x,y,5+glow,glow?"#ffffff":"#ffebbb");
  }
  bins.forEach((n,i)=>{
    const x=285+(i-4)*58;
    const glow=pocketGlow[i]-performance.now();
    if(glow>0){c.shadowBlur=18;c.shadowColor="#fff09d"}
    c.fillStyle=glow>0?"#fff4a4":n>=4?"#efb960":n>=2?"#ffe5ae":"#103a31";
    c.beginPath();c.roundRect(x-27,330,54,36,7);c.fill();
    c.shadowBlur=0;
    c.fillStyle=glow>0||n>=2?"#252016":"#ffefcf";c.font="bold 15px Arial";c.textAlign="center";c.fillText(n+"×",x,353);
  });
  for(const ball of Array.isArray(points)?points:[points]){
    const {x,y}=ball;
    circle(x+1,y+3,10,"#07251f80");
    circle(x,y,10,ball.color||"#ff8055");
    circle(x-3,y-3,3,"#fffbdb");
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
  const balls=Array.from({length:ballCount},()=>{
    const steps=[0];
    for(let row=0;row<8;row++)steps.push(steps[row]+random(2));
    return steps;
  });
  const prize=cents(balls.reduce((total,path)=>total+bet*bins[path[8]],0)/balls.length);
  const label=balls.length===1?bins[balls[0][8]]+"× pocket":balls.length+" balls · Returned "+money(prize);
  const color=["#ff8055","#ffd05b","#9ce0ff","#efa9ef"][nextColor++%4];
  flights.push({balls,color,start:performance.now(),ticket:{bet,prize,label},landed:0,rows:Array(balls.length).fill(-1)});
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
      const progress=reducedMotion.matches?8:(now-flight.start-i*90)/180;
      if(progress<0)break;
      if(progress>=8){
        flight.landed++;
        pocketGlow[path[8]]=now+340;
        if(now-lastClickSound>75){sound(true);lastClickSound=now}
        continue;
      }
      const row=Math.floor(progress),t=progress-row;
      if(row!==flight.rows[i]){
        flight.rows[i]=row;
        pegGlow[row*(row+1)/2+path[row]]=now+220;
        if(now-lastClickSound>105){sound();lastClickSound=now}
      }
      const x=285+(path[row]-row/2)*58+(path[row+1]-path[row]-.5)*58*t;
      const y=24+progress*37-65*t*(1-t);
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
let rBet={kind:"red"},rLast=0;
const betName=b=>b.kind==="num"?"number "+b.n:b.kind;
function rouletteScene(index){
  const step=360/37, hex={green:"#1f7a52",red:"#b3202c",black:"#17181a"};
  const cone=pockets.map((n,i)=>hex[hue(n)]+" "+i*step+"deg "+(i+1)*step+"deg").join(",");
  let cells="";
  for(let r=0;r<3;r++)for(let c=0;c<12;c++){const n=c*3+3-r;cells+='<button class="rc '+hue(n)+'" data-n="'+n+'" style="grid-row:'+(r+1)+';grid-column:'+(c+2)+'">'+n+'</button>';}
  $("scene").innerHTML='<div class="rwrap"><div class="rw"><div class="rtrack"></div><div class="rotor2" style="background:conic-gradient(from '+(-(index+.5)*step)+'deg,'+cone+')"></div><div class="rmark"></div><div class="ballw"><i class="ball" style="opacity:0"></i></div></div>'
   +'<div class="felt"><button class="rc green" data-n="0" style="grid-row:1/4;grid-column:1">0</button>'+cells
   +'<button class="rb red" data-k="red" style="grid-row:4;grid-column:2/8">RED · 2×</button><button class="rb black" data-k="black" style="grid-row:4;grid-column:8/14">BLACK · 2×</button></div></div>';
  const rot=$("scene").querySelector(".rotor2");
  pockets.forEach((n,i)=>{const b=document.createElement("b");b.textContent=n;b.style.setProperty("--a",(i-index)*step+"deg");rot.append(b);});
  const hub=document.createElement("div");hub.className="hub";hub.innerHTML="<span></span>";rot.append(hub);
  hub.firstChild.textContent=pockets[index];
  $("scene").querySelectorAll(".felt button").forEach(btn=>{
    const mine=btn.dataset.k?rBet.kind===btn.dataset.k:rBet.kind==="num"&&rBet.n===+btn.dataset.n;
    if(mine)btn.classList.add("sel");
    btn.onclick=()=>{if(busy)return;rBet=btn.dataset.k?{kind:btn.dataset.k}:{kind:"num",n:+btn.dataset.n};
      $("scene").querySelectorAll(".felt .sel").forEach(e=>e.classList.remove("sel"));btn.classList.add("sel");
      $("message").textContent="Betting on "+betName(rBet)+". Press Spin.";sound();};
  });
  return rot;
}
function wheel(index){rouletteScene(index);}
async function spinWheel(){
  if(!begin())return;
  busy=true;ui();
  const index=random(37),n=pockets[index],color=hue(n),bet={...rBet};
  const won=bet.kind==="num"?n===bet.n:bet.kind===color;
  const message=settle(n+" "+color+" · bet "+betName(bet),won?(bet.kind==="num"?36:2):0);
  rouletteScene(index);rLast=index;
  const sc=$("scene"),rot=sc.querySelector(".rotor2"),hub=sc.querySelector(".hub span"),bw=sc.querySelector(".ballw"),ball=sc.querySelector(".ball");
  if(!reducedMotion.matches){
    hub.textContent="•";ball.style.opacity=1;
    const D=4600;
    rot.animate([{transform:"rotate(-1080deg)"},{transform:"rotate(0)"}],{duration:D,easing:"cubic-bezier(.12,.6,.19,1)"});
    bw.animate([{transform:"rotate(2160deg)"},{transform:"rotate(0)"}],{duration:D,easing:"cubic-bezier(.25,.55,.3,1)"});
    const spinDone=ball.animate([{top:"8.5%",offset:0},{top:"8.5%",offset:.62},{top:"12%",offset:.76},{top:"17%",offset:.86},{top:"14.5%",offset:.92},{top:"16.5%",offset:1}],{duration:D,easing:"linear"});
    const tick=setInterval(()=>sound(),230);
    await spinDone.finished;clearInterval(tick);
  }
  ball.style.opacity=1;ball.style.top="16.5%";
  hub.textContent=n;sc.querySelector(".hub").className="hub "+color;
  const win=[...sc.querySelectorAll(".felt button")].find(e=>+e.dataset.n===n&&e.dataset.n!==undefined);
  if(win)win.classList.add("hit");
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
  if(game===4)wheel(rLast);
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
