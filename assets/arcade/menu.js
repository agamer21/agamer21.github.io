/* Shared navigation lives outside the games' own keyboard and stylesheet rules. */
const home = document.getElementById("games")?.classList.contains("library");
const casino = document.getElementById("club-menu");
const player = document.querySelector(".arcade-game-controls");
const custom = document.querySelector(".ago-bar");
const mount = casino || player || custom || document.querySelector(".arcade-header .header-actions");
if (window.top === window && mount) installMenu();

function installMenu() {
  const host = document.createElement("ag-navigation");
  host.style.cssText = "display:inline-flex;align-items:center;flex:none;pointer-events:auto;order:95";
  if (home) mount.prepend(host);
  else mount.append(host);
  const root = host.attachShadow({mode:"open"});
  root.innerHTML = `
    <style>
      *{box-sizing:border-box}
      button,input,a{font:600 14px/1.35 system-ui,sans-serif;color:inherit}
      button,a{cursor:pointer;text-decoration:none}
      button{border:1px solid #ffffff36;background:#21302f;color:#fff;border-radius:9px;padding:9px 13px}
      button:hover,a:hover{background:#31413e}
      button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #eecf83;outline-offset:2px}
      dialog{margin:0 0 0 auto;inset:0;width:min(408px,100vw);height:100dvh;max-width:100vw;max-height:100dvh;padding:24px;border:0;border-left:1px solid #ffffff27;background:#111c1c;color:#f2f6ef;box-shadow:-15px 0 60px #0006;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;color-scheme:dark}
      dialog::backdrop{background:#03080998;backdrop-filter:blur(4px)}
      .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px;font:750 23px system-ui}
      input{padding:13px 14px;background:#0b1314;border-radius:10px;border:1px solid #ffffff38;width:100%}
      .links{display:grid;gap:4px;margin:16px 0}
      a{display:flex;align-items:center;gap:14px;padding:13px;border-radius:9px}
      a span{font-size:19px;width:22px;color:#eac47d;text-align:center}
      a small{margin-left:auto;color:#abc1bf;font-size:12px}
      .group{font:700 11px system-ui;text-transform:uppercase;letter-spacing:1.6px;color:#abc1bf;border-top:1px solid #ffffff21;padding:18px 12px 8px;margin-top:8px}
      .active{background:#223834;color:#ffdfa0}
      @media(prefers-reduced-motion:no-preference){
        dialog[open]{animation:slide .23s cubic-bezier(.2,.75,.3,1)}
        @keyframes slide{from{opacity:0;transform:translateX(60px)}}
        a,button{transition:background .16s,transform .16s}a:hover{transform:translateX(3px)}
      }
      @media(max-width:700px){#toggle{padding:7px 9px}#toggle b{display:none}}
    </style>
    <button id="toggle" aria-label="Arcade menu" aria-haspopup="dialog" aria-expanded="false">☰ <b>Menu</b></button>
    <dialog aria-label="Arcade menu">
      <div class="head">AG Arcade<button id="close" aria-label="Close menu">✕</button></div>
      <input type="search" aria-label="Find a game" placeholder="Find a game" autocomplete="off">
      <div class="links"></div>
    </dialog>`;
  const toggle = root.querySelector("#toggle");
  const panel = root.querySelector("dialog");
  const links = root.querySelector(".links");
  const query = root.querySelector("input");
  let games;
  function link(label,icon,url,detail=""){
    const a=document.createElement("a");
    a.href=url;
    const glyph=document.createElement("span"), note=document.createElement("small");
    glyph.textContent=icon;
    note.textContent=detail;
    a.append(glyph,label,note);
    links.append(a);
    return a;
  }
  function heading(text){
    const row=document.createElement("div");
    row.className="group";
    row.textContent=text;
    links.append(row);
  }
  function mainLinks(){
    links.replaceChildren();
    const all=link("All games","▦","/#games");
    if(home)all.className="active";
    link("Favorites","☆","/?view=favorites#games");
    link("Recently played","◷","/?view=recent#games");
    const club=link("Casino","♠","/assets/arcade/casino/","Play money");
    if(casino)club.className="active";
    if(!casino)link("Plinko","∴","/assets/arcade/casino/#plinko");
    link("Arcade classics","♟","/assets/arcade/casino/#classics");
    heading("Library tools");
    link("Experimental","⚗","/?view=experimental#games");
    link("Color theme","◐","/?settings=1#games");
    link("Save backups","⇩","/?backups=1#games");
    link("Web search","⌕","/assets/arcade/web/");
  }
  async function search(){
    const term=query.value.trim().toLowerCase();
    if(!term)return mainLinks();
    links.replaceChildren();
    if(!games){
      heading("Loading games…");
      try{
        let source=document;
        if(!home){
          const response=await fetch("/index.html");
          if(!response.ok)throw new Error("Library unavailable");
          const template=document.createElement("template");
          template.innerHTML=await response.text();
          source=template.content;
        }
        games=[...source.querySelectorAll(".games-grid .game-card")].map(card=>({
          name:card.querySelector("h3").textContent.trim(),
          genre:card.querySelector(".genre").textContent.trim(),
          url:card.getAttribute("href")
        })).filter(item=>item.genre!=="Experimental" && item.url?.startsWith("/") && !item.url.startsWith("//"));
      }catch{
        links.replaceChildren();
        link("Open game library","→","/#games");
        return;
      }
    }
    if(term!==query.value.trim().toLowerCase())return;
    links.replaceChildren();
    const matches=games.filter(g=>g.name.toLowerCase().includes(term));
    for(const name of ["Blackjack","Plinko","Slots","Poker","Roulette"]){
      if(name.toLowerCase().includes(term))matches.push({name,genre:"Casino",url:"/assets/arcade/casino/#"+name.toLowerCase()});
    }
    heading(matches.length?matches.length+" results":"No games found");
    for(const g of matches)link(g.name,"↗",g.url,g.genre);
  }
  toggle.onclick=()=>{
    query.value="";
    mainLinks();
    panel.showModal();
    toggle.setAttribute("aria-expanded","true");
    if(innerWidth>700)query.focus();
  };
  panel.onclose=()=>{
    toggle.setAttribute("aria-expanded","false");
    if(!document.querySelector("dialog[open]"))toggle.focus({preventScroll:true});
  };
  root.querySelector("#close").onclick=()=>panel.close();
  panel.onclick=e=>{if(e.clientX<panel.getBoundingClientRect().left)panel.close()};
  links.onclick=e=>{
    const a=e.target.closest("a");
    if(!a)return;
    panel.close();
    if(casino && a.pathname===location.pathname && a.hash!=="#classics"){
      e.preventDefault();
      const tab=[...document.querySelectorAll("#tabs button")].find(b=>b.textContent.toLowerCase().endsWith(a.hash.slice(1)));
      if(tab?.disabled) document.getElementById("message").textContent="Finish your current round to switch tables.";
      else tab?.click();
    }
    if(home && a.pathname==="/" && a.hash==="#games" && !a.search){
      e.preventDefault();
      document.querySelector("#clear-filters").click();
      document.querySelector('[data-view="all"]').click();
      history.replaceState(null,"","/#games");
      document.getElementById("games").scrollIntoView();
    }
  };
  let searching;
  query.oninput=()=>{searching=search()};
  query.onkeydown=async e=>{
    if(e.key==="Escape"){
      e.preventDefault();
      panel.close();
    }else if(e.key==="Enter"&&query.value.trim()){
      e.preventDefault();
      await searching;
      if(panel.open && query.value.trim())links.querySelector("a")?.click();
    }
  };
  for(const event of ["keydown","keyup","pointerdown","pointerup","click"])root.addEventListener(event,e=>e.stopPropagation());
}
