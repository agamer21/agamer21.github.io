"use strict";

const $ = id => document.getElementById(id);
const ctx = $("board").getContext("2d");
const size = 48, columns = 12, rows = 13, width = columns * size;
const moves = {left:[-1,0], right:[1,0], up:[0,-1], down:[0,1]};
const keys = {ArrowLeft:"left",a:"left",ArrowRight:"right",d:"right",ArrowUp:"up",w:"up",ArrowDown:"down",s:"down"};
const layouts = [
  ["relay","drone","drone","rest","gate","gate","rest","wire","rest","drone","gate","rest","start"],
  ["relay","wire","gate","rest","drone","wire","rest","gate","drone","rest","wire","drone","start"],
  ["relay","gate","wire","rest","drone","drone","wire","rest","gate","gate","rest","wire","start"]
];
const palette = {relay:"#144b45",start:"#153e39",rest:"#19363a",drone:"#262337",gate:"#142c48",wire:"#373025"};
let best = 0;
try { best = Number(localStorage.getItem("signalCrossing.best")) || 0; } catch {}
let level, score, lanes, bot, state, time, last, nextMove, audio, sound = false;
const held = new Set();
const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;

function setup() {
  time = 0;
  nextMove = 0;
  bot = {x:6,y:12,fromX:6,fromY:12,moved:-1};
  const layout = layouts[(level - 1) % layouts.length];
  lanes = layout.map((type, row) => ({
    type, phase:(row * 67 + level * 29) % 311,
    speed:(65 + row * 5 + Math.min(level,12) * 9) * (row % 2 ? 1 : -1),
    chip:type === "rest" ? (row * 3 + level * 5) % columns : -1
  }));
}

function hud() {
  $("district").textContent = level;
  $("signals").textContent = score;
  $("best").textContent = best;
}

function award(amount) {
  score += amount;
  if (score > best) {
    best = score;
    try { localStorage.setItem("signalCrossing.best", String(best)); } catch {}
  }
  hud();
}

function tone(freq, length = .12) {
  if (!sound) return;
  try {
    audio ||= new AudioContext();
    audio.resume().catch(() => {});
    const osc = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(.12, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + length);
  } catch {}
}

function start() {
  level = 1;
  score = 0;
  state = "playing";
  setup();
  hud();
  $("overlay").hidden = true;
  $("status").textContent = "District 1";
  tone(520);
}

function end(reason) {
  if (state !== "playing") return;
  state = "ended";
  tone(145,.35);
  $("headline").textContent = reason;
  $("message").textContent = score + " signals · District " + level + " · Best " + best;
  $("play").textContent = "Try again";
  $("overlay").hidden = false;
  $("status").textContent = reason;
}

function move(direction) {
  if (state !== "playing" || time < nextMove) return;
  const [dx,dy] = moves[direction];
  const x = Math.max(0,Math.min(columns-1,bot.x+dx));
  const y = Math.max(0,Math.min(rows-1,bot.y+dy));
  if (x === bot.x && y === bot.y) return;
  bot = {x,y,fromX:bot.x,fromY:bot.y,moved:time};
  nextMove = time + .14;
  const lane = lanes[y];
  if (lane.chip === x) {
    lane.chip = -1;
    award(10);
    tone(850);
  } else tone(280,.055);
  if (y === 0 && x >= 4 && x <= 7) {
    award(40);
    level++;
    setup();
    hud();
    $("status").textContent = "Relay lit. District " + level;
    tone(650,.25);
  }
}

function gateOpen(lane, column, clock = time) {
  return mod(clock + lane.phase / 125 + (column % 3) * .24,2.65) < 1.46;
}

function wirePhase(lane,clock = time) {
  return mod(clock + lane.phase / 128,3.65);
}

function drones(lane, callback) {
  const spacing = 164 + (lane.phase % 42);
  const offset = mod(lane.phase + time * lane.speed, spacing);
  for (let x = offset - spacing; x < width + 72; x += spacing) callback(x);
}

function check() {
  const lane = lanes[bot.y];
  if (lane.type === "drone") {
    drones(lane,x => { if (Math.abs(x-(bot.x+.5)*size)<35) end("Drone collision"); });
  } else if (lane.type === "gate" && !gateOpen(lane,bot.x)) {
    end("Floodgate closed");
  } else if (lane.type === "wire" && wirePhase(lane)>2.7) end("Live wire");
}

function rect(x,y,w,h,color,r=4) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  ctx.fill();
}

function diamond(x,y,r,color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x,y-r);
  ctx.lineTo(x+r,y);
  ctx.lineTo(x,y+r);
  ctx.lineTo(x-r,y);
  ctx.closePath();
  ctx.fill();
}

function drawLane(lane,row) {
  const y = row * size;
  rect(0,y,width,size,palette[lane.type],0);
  rect(0,y+47,width,1,"#a5efdb21",0);
  for (let col=0; col<columns; col++) {
    const x = col*size;
    if (lane.type === "gate") {
      const open = gateOpen(lane,col);
      rect(x+3,y+4,42,39,open?"#16534f":"#4d2839",5);
      for(let bar=0;bar<4;bar++)rect(x+8+bar*9,y+8,3,30,open?"#49b7a0":"#eb7a78",1);
      rect(x+5,y+39,38,3,open?"#69e6cb":"#fca486",1);
    } else if (lane.type === "wire") {
      const phase=wirePhase(lane);
      const active=phase>2.7, warning=phase>2.2;
      const color=active?"#fff7ac":warning?"#ff935d":"#98714b";
      for(let line=0;line<2;line++)rect(x+3,y+14+line*18,42,active?4:2,color,1);
      diamond(x+24,y+24,active?7:4,color);
    } else if (lane.type === "drone") {
      rect(x+8,y+23,25,2,"#aa8caa44",0);
    } else {
      rect(x+2,y+3,44,41,"#62ead30b",4);
      for(let corner=0;corner<2;corner++)rect(x+7+corner*32,y+36,3,3,"#66b39e",1);
    }
  }
  if (lane.type === "drone") drones(lane,x=>{
    rect(x-33,y+10,66,31,"#111729",8);
    rect(x-31,y+7,62,29,"#7455a6",7);
    rect(x-12,y+11,24,21,"#283557");
    rect(x-24,y+17,8,5,"#f5a8ff",2);
    rect(x+16,y+17,8,5,"#f5a8ff",2);
    rect(x-8,y+14,16,4,"#ad94eb",1);
  });
  if (lane.chip>=0) {
    const x=(lane.chip+.5)*size, cy=y+24+Math.sin(time*6)*3;
    diamond(x,cy,13,"#75562d");
    diamond(x,cy,10,"#ffd287");
    diamond(x,cy,4,"#fff3ae");
  }
}

function draw() {
  lanes.forEach(drawLane);
  rect(size*4+4,5,size*4-8,37,"#1a7367",8);
  ctx.font="800 15px system-ui";
  ctx.textAlign="center";
  ctx.fillStyle="#c7ffec";
  ctx.fillText("↑   RELAY   ↑",width/2,29);

  const step=Math.min(1,(time-bot.moved)/.12);
  const x=(bot.fromX+(bot.x-bot.fromX)*step+.5)*size;
  const y=(bot.fromY+(bot.y-bot.fromY)*step+.5)*size;
  const hop=Math.sin(step*Math.PI)*6;
  rect(x-18,y+10,36,11,"#0007",5);
  rect(x-16,y-13-hop,32,29,"#102428",8);
  rect(x-13,y-16-hop,26,26,"#f2ab67",6);
  rect(x-10,y-12-hop,20,13,"#233740",4);
  rect(x-6,y-9-hop,4,5,"#96ffdd",1);
  rect(x+2,y-9-hop,4,5,"#96ffdd",1);
  rect(x-2,y-22-hop,4,8,"#d87d55",1);
  diamond(x,y-22-hop,4,"#fce1a2");
}

function frame(now) {
  if (state === "playing") {
    time += Math.min(.05, (now-(last || now))/1000);
    for (const direction of held) move(direction);
    check();
  }
  last = now;
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener("keydown",event=>{
  const direction = keys[event.key] || keys[event.key.toLowerCase()];
  if (!direction || state !== "playing" || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  held.add(direction);
});
window.addEventListener("keyup",event=>held.delete(keys[event.key] || keys[event.key.toLowerCase()]));
window.addEventListener("blur",()=>held.clear());
let touch;
$("board").addEventListener("pointerdown",event=>{ if(state==="playing")touch=[event.clientX,event.clientY]; });
$("board").addEventListener("pointercancel",()=>{touch=null;});
$("board").addEventListener("pointerup",event=>{
  if (!touch) return;
  const dx=event.clientX-touch[0],dy=event.clientY-touch[1];
  touch=null;
  if (Math.hypot(dx,dy)<18) return;
  move(Math.abs(dx)>Math.abs(dy)?(dx>0?"right":"left"):(dy>0?"down":"up"));
});
document.querySelectorAll("[data-move]").forEach(button=>button.addEventListener("click",()=>move(button.dataset.move)));
$("mute").addEventListener("click",()=>{
  sound=!sound;
  $("mute").textContent=sound?"Sound on":"Sound off";
  $("mute").setAttribute("aria-pressed",String(!sound));
  tone(540);
});
$("play").addEventListener("click",start);
state="ready";
level=1;
score=0;
setup();
hud();
requestAnimationFrame(frame);
