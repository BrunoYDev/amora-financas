const $ = (x) => document.querySelector(x),
  main = $("main"),
  dlg = $("dialog");
let D,
  M,
  m,
  page = 0,
  handlers = [],
  token = sessionStorage.getItem("access") || "",
  filter = {},
  preview;
const E = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const money = (n) =>
  n == null
    ? "A conferir"
    : (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const val = (n) => (n == null ? "" : (n / 100).toFixed(2).replace(".", ","));
function cents(v) {
  if (!v.trim()) return null;
  if (
    !/^-?\d+([.,]\d{1,2})?$/.test(v) ||
    Math.abs(Number(v.replace(",", "."))) > 1e11
  )
    throw Error("Use valores como 350,00, sem separador de milhar.");
  const [whole,fraction=""]=v.replace("-","").split(/[.,]/);
  return (v.startsWith("-")?-1:1)*(Number(whole)*100+Number(fraction.padEnd(2,"0")));
}
function pos(v) {
  let n = cents(v);
  if (n < 0) throw Error("Informe um valor positivo.");
  return n;
}
function theme(toggle = true) {
  let dark = localStorage.theme
    ? localStorage.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  if (toggle) dark = !dark;
  document.body.classList.toggle("dark", dark);
  $("#theme").innerHTML=glyph(dark?art.sun:art.moon,20);
  $("#data-tab").innerHTML=glyph(art.settings,21);
  if(toggle)play($("#theme svg"),[{transform:"rotate(-65deg) scale(.65)"},{transform:"none"}],290);
  if (toggle) localStorage.theme = dark ? "dark" : "light";
}

let device = localStorage.getItem("amora-device");
let retryTimer, retryDelay = 1500, restoring = false, locked = false;
function deviceId() {
  if (!device) {
    device = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      b=>b.toString(16).padStart(2,"0")).join("");
    localStorage.setItem("amora-device",device);
  }
  return device;
}
function headersForSession() {
  const headers = {"X-Amora-Device":deviceId()};
  if (token) headers.Authorization="Bearer "+token;
  return headers;
}
function loginForm(message="") {
  D=undefined;M=undefined;handlers=[];firstWake=true;
  clearTimeout(pollRefresh);
  document.querySelectorAll("dialog[open]:not(#install)").forEach(d=>d.close());
  $("nav").innerHTML="";
  $("#connection").hidden=true;
  $("#auto-status").hidden=true;
  main.innerHTML=sec("Sua casa financeira",
    (message?"<p>"+E(message)+"</p>":"")+
    '<form id="login">'+field("key","Chave de acesso","",
      'type="password" required autocomplete="off"')+
    '<button class="primary">Entrar</button></form>');
  $("#login").onsubmit=e=>{
    e.preventDefault();
    token=e.target.elements.key.value.trim();
    e.target.elements.key.value="";
    locked=false;
    restore();
  };
}
function dropLocal() {
  token="";
  sessionStorage.removeItem("access");
  localStorage.removeItem("amora-device");
  device=null;
  clearTimeout(retryTimer);
  clearTimeout(pollRefresh);
}
function blockApp() {
  if(locked)return;
  const headers=headersForSession();
  locked=true;
  dropLocal();
  loginForm();
  fetch("/api",{method:"POST",credentials:"same-origin",headers,
    body:JSON.stringify({op:"logout"}),keepalive:true}).catch(()=>{});
}
window.addEventListener("storage",e=>{
  if(e.key==="amora-device" && e.newValue!==device) location.reload();
});
async function restore() {
  if(restoring || locked)return;
  restoring=true;
  clearTimeout(retryTimer);
  if (!D) main.innerHTML="<p>Conectando ao Amora…</p>";
  try {await load();retryDelay=1500;}
  catch(err) {
    if (!locked && err.message!=="auth") {
      $("#connection").hidden=false;
      retryTimer=setTimeout(restore,retryDelay);
      retryDelay=Math.min(retryDelay*2,30000);
    }
  } finally {restoring=false;}
}
async function api(op,data={}) {
  if(locked)throw Error("auth");
  let r;
  try {
    r=await fetch("/api",{method:"POST",credentials:"same-origin",
      headers:headersForSession(),body:JSON.stringify({op,...data}),
      signal:AbortSignal.timeout(15000)});
    if(r.status>=500)throw Error();
  } catch {
    $("#connection").hidden=false;
    throw Error("Sem resposta do servidor. Confira o Tailscale e o PC.");
  }
  if(locked)throw Error("auth");
  if(r.status===401 && (await r.json()).error==="auth") {
    const invalid=!!token;
    token="";
    sessionStorage.removeItem("access");
    locked=true;
    loginForm(invalid?"Confira a chave da instalação.":"Sua sessão expirou. Entre novamente.");
    throw Error("auth");
  }
  if(!r.ok)throw Error("Não foi possível concluir. Confira os campos ou tente de novo.");
  const result=await r.json();
  $("#connection").hidden=true;
  return result;
}
window.onunhandledrejection = (e) => {if(e.reason.message!=="auth") alert(e.reason.message);};
const btn = (label, fn, cl = "") =>
  '<button class="' +
  cl +
  '" onclick="handlers[' +
  (handlers.push(fn) - 1) +
  ']()">' +
  label +
  "</button>";
const sec = (title, body) =>
  "<section><h2>" + title + "</h2>" + body + "</section>";
const row = (a, b) =>
  '<div class="row"><span>' + a + "</span><b>" + b + "</b></div>";
const field = (name, label, v = "", extra = "") =>
  "<label>" +
  label +
  '<input name="' +
  name +
  '" value="' +
  E(v) +
  '" ' +
  extra +
  "></label>";
const num = (k, l, n, extra = "") =>
  field(k, l, val(n), 'inputmode="decimal" ' + extra);
const sel = (k, l, list, v) =>
  "<label>" +
  l +
  '<select name="' +
  k +
  '">' +
  list
    .map((a) => {
      let [x, t] = Array.isArray(a) ? a : [a, a];
      return (
        '<option value="' +
        E(x) +
        '" ' +
        (x === v ? "selected" : "") +
        ">" +
        E(t) +
        "</option>"
      );
    })
    .join("") +
  "</select></label>";
const check = (k, l, v) =>
  '<label><input type="checkbox" name="' +
  k +
  '" ' +
  (v ? "checked" : "") +
  "> " +
  l +
  "</label>";
const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)");
const easeOut="cubic-bezier(.19,.78,.24,1)";
function play(el,frames,duration=260,delay=0) {
  if (!el?.animate || reduceMotion.matches) return;
  el.animate(frames,{duration,easing:easeOut,delay,fill:"backwards"});
}
function reveal(direction=0,monthChange=false) {
  if (reduceMotion.matches) return;
  const dx=direction*(monthChange?9:14);
  const dy=direction?0:10;
  const blocks=[...main.children].filter(el=>!el.matches(".month,.demo,.planning")).slice(0,6);
  blocks.forEach((el,i)=>play(el,[
    {opacity:.22,transform:"translate3d("+dx+"px,"+dy+"px,0)"},
    {opacity:1,transform:"translate3d(0,0,0)"}
  ],monthChange?215:270,i*22));
  if(monthChange) play($(".month span"),[
    {opacity:0,transform:"translateX("+dx+"px)"},{opacity:1,transform:"translateX(0)"}
  ],190);
  if(page===0) play($(".strip"),[
    {clipPath:"inset(0 100% 0 0 round 8px)"},{clipPath:"inset(0 0 0 0 round 8px)"}
  ],440,80);
}
function glide(previous,element){
  if(!element || !previous || reduceMotion.matches)return;
  const distance=previous.left-element.getBoundingClientRect().left;
  if(Math.abs(distance)<1)return;
  const pill=document.createElement("span");
  pill.className="glide";
  pill.setAttribute("aria-hidden","true");
  element.append(pill);
  const anim=pill.animate([
    {transform:"translateX("+distance+"px)"},
    {transform:"translateX("+distance*.35+"px) scaleX(1.12)",offset:.46},
    {transform:"translateX(0)"}
  ],{duration:280,easing:easeOut});
  anim.onfinish=anim.oncancel=()=>pill.remove();
}
let feedbackTimer;
function saved(values) {
  const id=Object.keys(values)[0],kind=id.split(":")[0],value=values[id];
  const text=({plan:"Previsão adicionada",occ:"Previsão atualizada",
    nickname:value?"Apelido salvo":"Apelido removido",
    goal:"Meta salva",override:value?.pause?"Meta pausada":value?"Meta atualizada":"Meta retomada",
    cap:"Orçamento atualizado",limit:"Orçamento salvo",split:value?"Rateio salvo":"Rateio removido",income:"Preferência de renda salva"})[kind]||"Alterações salvas";
  feedback(text);
  highlightSaved(kind,id,value);
}
function feedback(text,ok=true,duration=1550){
  const toast=$("#saved-note");
  clearTimeout(feedbackTimer);
  toast.getAnimations().forEach(a=>a.cancel());
  toast.hidden=false;
  toast.innerHTML=glyph(ok?"M5 12l5 5L20 6":"M12 4v10 M12 19v1",19);
  toast.append(document.createTextNode(text));
  play(toast,[{opacity:0,transform:"translateY(14px) scale(.94)"},{opacity:1,transform:"translateY(0) scale(1)"}],240);
  play(toast.querySelector("path"),[{strokeDasharray:"24",strokeDashoffset:"24"},{strokeDasharray:"24",strokeDashoffset:"0"}],320,70);
  feedbackTimer=setTimeout(()=>{
    if(reduceMotion.matches || !toast.animate){toast.hidden=true;return;}
    toast.animate([{opacity:1},{opacity:0,transform:"translateY(7px)"}],{duration:160}).onfinish=()=>toast.hidden=true;
  },duration);
}
function highlightSaved(kind,id,value){
  let target;
  if(kind==="plan"||kind==="occ"){
    const idx=M.plans.findIndex(x=>x.key===id||x.key.startsWith("occ:"+id.slice(5)+":"));
    if(page===2 && idx>=0) target=main.querySelectorAll("section:first-of-type .line")[idx];
  } else if(kind==="goal"||kind==="override")target=page===3&&main.querySelector("section");
  else if(kind==="cap"||kind==="limit")target=main.querySelector("section:nth-of-type(3)");
  else if(kind==="nickname"&&value)target=[...main.querySelectorAll(".party-line")].find(el=>el.querySelector(".line span")?.firstChild?.textContent===value);
  if(target)play(target,[
    {opacity:.45,transform:"translateY(9px) scale(.985)",backgroundColor:"var(--chip)"},
    {opacity:1,transform:"translateY(0) scale(1)",backgroundColor:getComputedStyle(target).backgroundColor}
  ],400);
}

let deckCleanup = null;
function clearDeck() {
  if (deckCleanup) {
    deckCleanup();
    deckCleanup = null;
  }
  dlg.classList.remove("deck-dialog");
}
dlg.addEventListener("close", () => {
  if (!dlg.open) clearDeck();
});
// Close only a deliberate press and release on the backdrop, not a swipe.
let backdropPress=null, backdropClick=null;
function onBackdrop(e){
  const d=e.target;
  if(!(d instanceof HTMLDialogElement)||!d.open)return false;
  const r=d.getBoundingClientRect();
  return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;
}
document.addEventListener("pointerdown",e=>{
  backdropClick=null;
  backdropPress=e.isPrimary&&e.button===0&&onBackdrop(e)?{dialog:e.target,id:e.pointerId,x:e.clientX,y:e.clientY}:null;
},true);
document.addEventListener("pointercancel",()=>{backdropPress=null;backdropClick=null},true);
document.addEventListener("pointerup",e=>{
  const press=backdropPress;backdropPress=null;
  if(!press||press.id!==e.pointerId||press.dialog!==e.target||!onBackdrop(e)||Math.hypot(e.clientX-press.x,e.clientY-press.y)>12)return;
  backdropClick=press.dialog;
},true);
document.addEventListener("click",e=>{
  const d=backdropClick;backdropClick=null;
  if(d!==e.target||!onBackdrop(e))return;
  e.preventDefault();e.stopPropagation();
  if(d.id==="notice")noticeDismissed=true;
  d.close();
},true);
function modal(title, html, fn, ok = "Salvar") {
  clearDeck();
  dlg.innerHTML =
    row(
      "<h2>" + title + "</h2>",
      btn("✕", () => dlg.close()).replace("<button", '<button aria-label="Fechar"'),
    ) +
    (fn
      ? "<form>" + html + '<button class="primary">' + ok + "</button></form>"
      : html);
  if (fn)
    $("dialog form").onsubmit = async (e) => {
      e.preventDefault();
      const submit=e.submitter;
      if(submit)submit.disabled=true;
      try {await fn(Object.fromEntries(new FormData(e.target)));}
      finally {if(submit)submit.disabled=false;}
    };
  if (!dlg.open) dlg.showModal();
  else play(dlg,[{opacity:.5,transform:"translateY(8px) scale(.985)"},{opacity:1,transform:"none"}],180);
  dlg.scrollTop = 0;
}
async function load() {
  D = await api("state");
  token="";
  sessionStorage.removeItem("access");
  if (locked) return;
  m ??= D.today.slice(0, 7);
  render();
  if (firstWake) {
    reveal();
    firstWake=false;
    setTimeout(()=>{refresh();checkNotice();},550);
  }
}
async function set(values) {
  await api("set", { values });
  await load();
  if(!locked)saved(values);
}
function go(n) {
  const direction=Math.sign(n-page);
  const previous=$("nav .active")?.getBoundingClientRect();
  const tab=$(".planning .selected")?.getBoundingClientRect();
  if(n===7&&page!==7)advancedSection="overview";
  page = n;
  filter = {};
  render();
  scrollTo(0, 0);
  if(direction){
    reveal(direction);
    glide(previous,$("nav .active"));
    glide(tab,$(".planning .selected"));
    play($("nav .active svg"),[{transform:"scale(.86)"},{transform:"scale(1.1)"},{transform:"none"}],290);
  }
}
const names = ["Início", "Extrato", "Contas", "Metas", "Simular", "Dados"];
const icons = [
  "M3 10L12 3L21 10V21H15V14H9V21H3Z",
  "M5 3H19V21L15 18L12 21L9 18L5 21ZM9 8H15M9 12H14",
  "M3 6H21V21H3ZM3 11H21M8 3V8M16 3V8",
  "M12 3A9 9 0 1 0 21 12M12 8A4 4 0 1 0 16 12M12 12L21 3M17 3V7H21",
  "M3 7H8M12 7H21M3 17H13M17 17H21M8 4V10H12V4ZM13 14V20H17V14Z",
];
function render() {
  dlg.close();
  handlers = [];
  M = model(D, m);
  document.body.dataset.page=page;
  $("nav").innerHTML = icons.slice(0,4)
    .map((d, i) =>
      btn(
        '<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"><path d="' +
          d +
          '"/></svg>' +
          names[i],
        () => go(i),
        (page===4||page===6||page===7?3:page) === i ? "active" : "",
      ),
    )
    .join("");
  let title = new Date(m + "-01T12:00Z").toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
  main.innerHTML =
    '<div class="row month">' +
    btn(glyph("M15 5l-7 7 7 7",17), () => move(-1)).replace("<button",'<button aria-label="Mês anterior"') +
    '<span>'+title+'</span>' +
    btn(glyph(art.next,17), () => move(1)).replace("<button",'<button aria-label="Próximo mês"') +
    "</div>" +
    (!D.allowDemo && !D.rows.length && !D.s.sync && page===0 ?
      sec("Conecte seu banco","<p>As movimentações vão aparecer aqui após a primeira atualização.</p>"+btn("Ver conexão",()=>go(5))) : "") +
    (D.s.demo ? '<small class="demo">Demonstração</small>' : "") +

    (D.s.error ? "<p>" + E(D.s.error) + "</p>" : "") +
    (D.allowDemo && !D.rows.length && !Object.keys(D.s).length
      ? sec(
          "Bem-vindo à Amora",
          "<p>Use uma instalação separada para testar com dados fictícios.</p>" +
            btn(
              "Explorar demonstração",
              async () => {
                await api("demo");
                await load();
              },
              "primary",
            ),
        )
      : "") +
    [home, ledger, bills, goals, simulate, dataPage, spending, advancedPlanning][page]();
  if(page===6)bindPayments();
  if(page===7)loadAdvanced();
}
function move(i) {
  m = shift(m, i);
  render();
  reveal(i,true);
}
function renameParty(x) {
  const linked = M.all.filter(y => y.nickKey === x.nickKey);
  const examples = [...new Set(linked.map(y => y.displayOrigin).filter(Boolean))];
  const scope = x.contact
    ? "Mesmo identificador em pagamentos enviados e recebidos, inclusive com abreviações diferentes."
    : x.nickKey.startsWith("nickname:name:")
      ? "Vale para o mesmo nome ou descrição nos lançamentos sem identificador."
      : "Descrição genérica. Vale só para este lançamento.";
  async function saveNick(value) {
    const values = {[x.nickKey]:value || null};
    if (filter.person === x.person) delete filter.person;
    await set(values);
  }
  modal("Editar apelido",
    "<b>" + E(x.person) + "</b><p>" + E(examples.slice(0,4).join(" · ")) + "</p>" +
    field("nick", "Como quer chamar?", x.nickname || x.alias || "", 'required maxlength="70" autocomplete="off"') +
    (x.nicknameConflict ? "<p>Há apelidos diferentes neste grupo. Salvar vai unificá-los.</p>" : "") +
    "<p>" + scope + "</p><p>" + linked.length + (linked.length===1?" lançamento no histórico":" lançamentos no histórico") +
    (x.nickKey.startsWith("nickname:single:") ? "." : " e novas ocorrências.") + "</p>" +
    (x.nickname ? btn("Remover apelido", () => saveNick(null)).replace("<button",'<button type="button"') : ""),
    v => {
      if (!v.nick.trim()) throw Error("Digite um apelido.");
      return saveNick(v.nick.trim());
    }, "Salvar apelido");
  const input = dlg.querySelector("[name=nick]");
  input.focus();
  input.select();
}
function withPencil(line, x, action=()=>renameParty(x)) {
  const icon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 16L17 3Q18 2 19 3L21 5Q22 6 21 7L8 20L3 21Z M14 6L18 10 M13 21H21"/></svg>';
  return '<div class="party-line">' + line +
    btn(icon, action, "pencil").replace("<button", '<button type="button" aria-label="Editar apelido de '+E(x.person)+'"') + '</div>';
}
function rowStatusLabel(status) {
  return status === "confirmado" ? "Lançado" : "Em processamento";
}
function list(rows) {
  return (
    rows
      .map((x) =>
        withPencil(btn(
          "<span>" +
            E(x.person) +
            "<small>" +
            E(
              [
                x.date.slice(5).split("-").reverse().join("/"),
                x.reserve ? (x.a<0?"Depósito · ":"Retirada · ")+x.reserve : x.kind,
                catPT(x.cat),
                x.part,
                x.status === "confirmado" ? "" : "Em processamento",
                x.external ? "Outra conta minha" : x.covered ? money(x.covered)+" de outra conta" : "",
                x.ownTransfer ? "Entre contas próprias" : "",
                x.ownTransferReview ? "Revisar transf. própria" : "",
                x.cancelledInstallment ? "Cancelada (estorno)" : "",
                x.cancelRefundFor ? "Estorno de parcela" : "",
                x.partialRefundReview ? "Estorno parcial · revisar" : "",
                x.supersededBy ? "Substituída por lançada" : "",
                x.extra ? "Imprevisto" : "",
                x.review && x.kind !== "Revisar" ? "Revisar" : "",
              ]
                .filter(Boolean)
                .join(" · "),
            ) +
            "</small></span><b>" +
            money(x.a) +
            "</b>",
          () => edit(x),
          "line",
        ), x),
      )
      .join("") || "<p>Sem lançamentos.</p>"
  );
}
function detail(t, rs) {
  modal(t, list(rs));
}
function groups(rows, key = "cat", metric = (x) => x.cost, repeat = false) {
  let map = new Map();
  for (let x of rows) {
    let k = key === "person" ? JSON.stringify([x.nicknameConflict ? x[key] : "", x.nickKey]) : x[key];
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  let a = [...map]
    .filter(([k, v]) => !repeat || v.length > 1)
    .map(([k, v]) => [v[0][key], v, sum(v, metric)])
    .sort((a, b) => b[2] - a[2]);
  return (
    a
      .map(([k, v, n], i) => {
        const line = btn(
          '<span style="flex:1">' +
            E(key==="cat"?catPT(k):k) +
            " · " +
            v.length +
            '<i style="width:' +
            Math.max(1, (100 * n) / Math.max(1, a[0][2])) +
            "%;background:" +
            palette[i % palette.length] +
            '"></i></span><b>' +
            money(n) +
            "</b>",
          () => detail(E(key==="cat"?catPT(k):k), v),
          "line",
        );
        return key === "person" ? withPencil(line, v[0]) : line;
      })
      .join("") || "<p>Sem registros.</p>"
  );
}
function calc() {
  let c = M.cash;
  return (
    row("Saldo livre em conta", money(c.balance)) +
    row("− Faturas em aberto", money(c.bill)) +
    row("− Contas previstas", money(M.due)) +
    row("− Outros pagamentos previstos", money(M.hold)) +
    row("− Falta guardar", money(M.left)) +
    row("Sobra estimada", money(M.free)) +
    "<p>Se o resultado for negativo, esse é o valor que pode faltar. Criar uma meta não move dinheiro.</p>" +
    btn("Ver pendências", () => detail("Pendências", M.pending)) +
    " " +
    btn("Ver contas", () => go(2))
  );
}
function hasTarget(goal) {
  return !goal.pause && (goal.ideal > 0 || goal.min > 0);
}
function goalText(goal) {
  if (goal.pause) return "Pausada";
  return [goal.min > 0 && "Mín. " + money(goal.min), goal.ideal > 0 && "Ideal " + money(goal.ideal)].filter(Boolean).join(" · ") || "Sem meta";
}
function bankLabel(text){
  const clean=String(text||"").split(" · ")[0].trim();
  if (/^(meu)?pluggy$/i.test(clean.replace(/[\W_]+/g,""))) return "";
  if (/^(nu pagamentos\b|nubank\b|nu financeira\b)/i.test(clean)) return "Nubank";
  if (/\bsantander\b/i.test(clean)) return "Santander";
  return clean.replace(/\s+[-–]\s+(instituição|pessoa|conta|open finance).*/i,"").replace(/\s+(pessoa física|s\.?a\.?)$/i,"").trim();
}
const bankCache=new WeakMap();
function bankCatalog(){
  if(bankCache.has(M))return bankCache.get(M);
  const sources=(D?.s?.bankSnapshot?.accounts||[]).map(a=>({...a,bank:bankLabel(a.bank)}));
  const all=new Map(sources.map(a=>[a.name,a]));
  for(const x of [...(M?.month||[]),...(M?.installments||[]),...(M?.cancelledInstallments||[])])
    if(x.account&&!all.has(x.account)) all.set(x.account,{name:x.account,card:x.card||!!x.groupId});
  const banks=new Set(sources.filter(a=>!a.card).map(a=>bankLabel(a.bank||a.name)));
  const result=new Map(), seen=new Map();
  for(const [key,a] of all){
    const name=String(key).split(" · ")[0].trim();
    let bank=bankLabel(a.bank||(!a.card?name:""));
    if(!bank&&a.card&&!a.bank){
      if(/^gold$/i.test(name)&&banks.has("Nubank"))bank="Nubank";
      if(/^free visa$/i.test(name)&&banks.has("Santander"))bank="Santander";
    }
    const product=/^gold$/i.test(name)?"Gold":/^free visa$/i.test(name)?"Free Visa":name;
    const title=a.card?(!product||/^(credit|credit card|cartão|cartão de crédito)$/i.test(product)||product===bank?"Cartão":product):a.savings?"Poupança":"Conta";
    const id=JSON.stringify([bank,title,a.card]);
    const item={bank,title,card:a.card,id};
    result.set(key,item);
    seen.set(id,(seen.get(id)||0)+1);
  }
  const counts=new Map();
  for(const item of result.values())if(seen.get(item.id)>1){
    counts.set(item.id,(counts.get(item.id)||0)+1);
    item.title+=" "+counts.get(item.id);
  }
  if(M)bankCache.set(M,result);
  return result;
}
function accountPT(k){
  const a=bankCatalog().get(k);
  if(!a)return bankLabel(k);
  return [a.bank,a.title].filter(Boolean).join(" · ");
}
function sourceOptions(items){
  const catalog=bankCatalog(), keys=[...new Set(items.map(x=>x.account).filter(Boolean))];
  const options=[["","Todos"]];
  const groups=[...new Set(keys.map(k=>catalog.get(k)?.bank||""))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  for(const bank of groups){
    const list=keys.filter(k=>(catalog.get(k)?.bank||"")===bank).sort((a,b)=>Number(!!catalog.get(a)?.card)-Number(!!catalog.get(b)?.card));
    if(bank&&list.length>1)options.push(["bank:"+bank,bank+" · Tudo"]);
    for(const k of list)options.push([k,accountPT(k)]);
  }
  return options;
}
function matchesSource(key,v,catalog){
  return !v||key===v||(v.startsWith("bank:")&&catalog.get(key)?.bank===v.slice(5));
}
function explain(title,body){
  return btn("?",()=>modal(title,body),"help-pill").replace("<button",'<button type="button" aria-label="'+E(title)+'"');
}
function bankPosition(){
  const snap=D.s.bankSnapshot;
  if(!snap||!snap.asof.startsWith(m)||!D.today.startsWith(m))return "";
  const catalog=bankCatalog(), groups=new Map();
  for(const a of snap.accounts){
    const item=catalog.get(a.name), bank=item.bank||"Outros cartões";
    if(!groups.has(bank))groups.set(bank,[]);
    groups.get(bank).push({...a,title:item.title});
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,"pt-BR")).map(([bank,items])=>
    '<article class="bank-group"><h3 class="'+(bank==="Nubank"?"bank-nu":bank==="Santander"?"bank-san":"")+'">'+E(bank)+'</h3>'+
    items.sort((a,b)=>Number(a.card)-Number(b.card)).map(a=>row(E(a.card?(/^cartão/i.test(a.title)?a.title:"Cartão "+a.title):a.title==="Conta"?"Saldo em conta":a.title),a.balance==null?"Indisponível":privateMoney(a.balance))).join("")+"</article>").join("")+
    (snap.accounts.some(a=>a.card)?'<details class="bank-info"><summary><span>?</span> O que significa o valor do cartão?</summary><p>É o valor informado pelo banco. Pode incluir parcelas dos próximos meses. Confira a fatura para saber quanto pagar agora.</p></details>':'');
}
// As chaves de origem continuam intactas para filtros, metas e conciliação.
const labelsPT = {
  "Cashback":"Dinheiro de volta","Cinema, theater and concerts":"Cinema, teatro e shows",
  "Clothing":"Vestuário","Credit card payment":"Pagamento de fatura","Digital services":"Serviços digitais",
  "Eating out":"Refeições fora de casa","Education":"Educação","Food delivery":"Entrega de comida",
  "Gaming":"Jogos","Gas stations":"Postos de combustível","Groceries":"Supermercado",
  "Hospital clinics and labs":"Hospitais, clínicas e laboratórios","Houseware":"Utensílios domésticos",
  "Leisure":"Lazer","Online shopping":"Compras pela internet","Pharmacy":"Farmácia","Rent":"Aluguel",
  "Same person transfer":"Entre contas próprias","School":"Escola","Services":"Serviços",
  "Shopping":"Compras","Tax on financial operations":"Imposto sobre operações financeiras",
  "Taxi and ride-hailing":"Táxi e transporte por aplicativo","Telecommunications":"Telecomunicações",
  "Tickets":"Ingressos","Transfers":"Transferências","Transfer":"Transferência","University":"Universidade",
  "Wellness and fitness":"Bem-estar e atividade física","Pets":"Animais de estimação","Delivery":"Entrega de comida",
  "Salary":"Salário","Income":"Renda","Other":"Outros","Others":"Outros","Transportation":"Transporte",
  "Transport":"Transporte","Entertainment":"Entretenimento","Home":"Casa","Housing":"Moradia",
  "Restaurants":"Restaurantes","Food":"Alimentação","Food and drinks":"Alimentos e bebidas",
  "Health":"Saúde","Healthcare":"Saúde","Personal care":"Cuidados pessoais","Insurance":"Seguros",
  "Travel":"Viagens","Investments":"Investimentos","Refund":"Estorno","Refunds":"Estornos",
  "Loans":"Empréstimos","Interest":"Juros","Taxes":"Impostos","Fees":"Tarifas","Bank fees":"Tarifas bancárias",
  "Bank transfer":"Transferência bancária","Bank transfers":"Transferências bancárias","Savings":"Poupança",
  "Credit card":"Cartão de crédito","Payment":"Pagamento","Payments":"Pagamentos","Utilities":"Serviços essenciais",
  "Water":"Água","Electricity":"Energia elétrica","Internet":"Internet","Subscriptions":"Assinaturas","Uncategorized":"Sem categoria",
  "Pet supplies and vet":"Animais e veterinário","Proceeds interests and dividends":"Rendimentos e dividendos","Transfer - Internal":"Transferência interna",
  "Personal expenses":"Despesas pessoais","Books":"Livros","Public transportation":"Transporte público",
  "Electronics":"Eletrônicos","Hotels":"Hotéis","Parking":"Estacionamento","Beauty":"Beleza",
  "Donations":"Doações","Education and culture":"Educação e cultura","Maintenance":"Manutenção",
  "Gifts":"Presentes","Withdrawal":"Saque","Cash withdrawal":"Saque","Deposit":"Depósito",
  "Account":"Conta","Checking account":"Conta corrente","Savings account":"Poupança"
};
const foldedPT = new Map(Object.entries(labelsPT).map(([k,v])=>[k.toLowerCase(),v]));
function catPT(k) {
  return foldedPT.get(String(k).trim().toLowerCase()) || k || "Outros";
}
function operationPT(k) {
  return ({BOLETO:"Boleto",CARTAO:"Cartão",CONVENIO_ARRECADACAO:"Convênio / conta",ESTORNO:"Estorno",OPERACOES_CREDITO_CONTRATADAS_CARTAO:"Operação de crédito no cartão",OUTROS:"Outros",PAGAMENTO:"Pagamento",PAGAMENTO_FATURA:"Pagamento de fatura",PIX:"Pix",TARIFA:"Tarifa",FOLHA_PAGAMENTO:"Folha de pagamento",TED:"TED",DOC:"DOC"})[k] || "";
}
function categoryOptions(value) {
  const items=new Set([...M.all.map(x=>x.cat),...M.plans.map(x=>x.cat),...Object.keys(M.caps)]);
  if(value)items.add(value);
  if(!items.has("Food delivery"))items.add("Delivery");
  return [...items].filter(Boolean).sort((a,b)=>catPT(a).localeCompare(catPT(b),"pt-BR")).map(k=>[k,catPT(k)]);
}
function glyph(path,size=23) {
  return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
}
const art={
  next:"M9 5l7 7-7 7",up:"M6 18L18 6M7 6H18V17",down:"M18 6L6 18M6 7V18H17",
  store:"M3 10l2-6h14l2 6M3 10q2 5 6 0 3 5 6 0 4 5 6 0M5 13v7h14v-7M10 20v-5h4v5",
  repeat:"M19 7H7a4 4 0 0 0-4 4M16 3l4 4-4 4M5 17h12a4 4 0 0 0 4-4M8 13l-4 4 4 4",
  eye:"M2 12Q12 -3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  off:"M3 3l18 18M9 5q8-1 13 7l-3 4M5 8l-3 4q6 9 13 6",
  wallet:"M20 9V6H5a2 2 0 0 1 0-4h12v4M3 4v14a2 2 0 0 0 2 2h15v-5M21 10h-5a2.5 2.5 0 0 0 0 5h5z",
  flow:"M3 18l6-7 4 3 8-10M15 4h6v6",card:"M3 5h18v14H3zM3 10h18M7 15h3",
  moon:"M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12",
  sun:"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0",
  settings:"M4 6h8m4 0h4M4 12h2m4 0h10M4 18h10m4 0h2M16 6a2 2 0 1 0-4 0 2 2 0 1 0 4 0M10 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0M18 18a2 2 0 1 0-4 0 2 2 0 1 0 4 0"
};
const palette=["#8b35ee","#d070d9","#605de0","#48adbb","#efa540","#a387ce"];
let hiddenAmounts=false;
function privateMoney(n) {return hiddenAmounts?"••••••":money(n)}
function shortcut(label,icon,action){
  return btn('<span>'+glyph(icon)+'</span>'+label,action,"shortcut");
}
function route(label,icon,caption,action) {
  return btn('<span class="mini">'+glyph(icon,20)+'</span><span>'+label+(caption?'<small>'+E(caption)+'</small>':'')+'</span>'+glyph(art.next,16),action,"route");
}
function home(){
  const {done,open,cash,free}=M;
  const spent=done.filter(x=>x.cost), income=done.filter(x=>x.income);
  const incoming=done.filter(x=>x.kind==="Pix"&&x.a>0&&!x.ownTransfer);
  const outgoing=done.filter(x=>x.kind==="Pix"&&x.a<0&&!x.ownTransfer);
  const merchants=spent.filter(x=>["Compra","Parcela","Estorno"].includes(x.kind));
  const uncertain=M.month.filter(x=>x.review);
  const next=open.slice().sort((a,b)=>a.due.localeCompare(b.due))[0];
  const totals=new Map();
  for(const x of spent)totals.set(x.cat,(totals.get(x.cat)||0)+x.cost);
  const top=[...totals].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  const active=m===D.today.slice(0,7);
  const showBalance=active && cash.balance!=null;
  const net=sum(done,x=>x.flow);
  const position=()=>modal("Contas e cartões",bankPosition() || row("Saldo em conta",money(cash.balance)));
  const flow=()=>detail("Entradas e saídas",done.filter(x=>x.flow));
  const card=D.s.bankSnapshot?.accounts?.some(x=>x.card) && active;
  const summary=btn('<span>'+(showBalance?"Saldo em conta":"Diferença entre entradas e saídas")+'</span>'+glyph(art.next,15)+
    '<b>'+privateMoney(showBalance?cash.balance:net)+'</b>',showBalance?position:flow,"balance");
  const showByPerson=(title,items,metric,repeat=false)=>modal(title,groups(items,"person",metric,repeat));
  const chart=top.length?'<div class="strip" aria-hidden="true">'+top.map(([,n],i)=>'<span style="flex:'+n+';background:'+palette[Math.min(i,5)]+'"></span>').join("")+'</div>'+
    top.slice(0,3).map(([k,n],i)=>btn('<span class="dot" style="background:'+palette[i]+'"></span><span>'+E(catPT(k))+'</span><b>'+privateMoney(n)+'</b>'+glyph(art.next,14),()=>detail(E(catPT(k)),spent.filter(x=>x.cat===k)),"category")).join(""):'<p>Sem gastos confirmados neste mês.</p>';
  return '<section class="overview"><div class="orb"></div><div class="balancehead">'+summary+
    btn(glyph(hiddenAmounts?art.off:art.eye,21),()=>{hiddenAmounts=!hiddenAmounts;render()},"eye").replace("<button",'<button aria-label="'+(hiddenAmounts?"Mostrar valores":"Ocultar valores")+'"')+'</div>'+
    '<div class="totals">'+btn('<span>'+glyph(art.down,15)+'Entradas</span><b>'+privateMoney(sum(income,x=>x.income))+'</b>',()=>detail("Entradas",income)).replace("<button",'<button aria-label="Ver entradas"')+
    btn('<span>'+glyph(art.up,15)+'Gastos</span><b>'+privateMoney(sum(spent))+'</b>',()=>detail("Gastos confirmados",spent))+'</div></section>'+
    '<div class="shortcuts">'+shortcut("Pix enviados",art.up,()=>showByPerson("Pix enviados",outgoing))+
    shortcut("Pix recebidos",art.down,()=>showByPerson("Pix recebidos",incoming,x=>x.a))+
    shortcut("Compras",art.store,()=>showByPerson("Por estabelecimento",merchants))+
    shortcut("Repetidos",art.repeat,()=>showByPerson("Gastos repetidos",spent.filter(x=>x.cost>0),x=>x.cost,true))+'</div>'+
    '<section class="analysis"><div class="caption"><h2>Onde mais gastei</h2>'+btn("Ver tudo",()=>modal("Por categoria",groups(spent)),"link")+'</div>'+chart+'</section>'+
    '<section class="routes">'+
    (card&&!showBalance?route("Cartões",art.card,"",position):"")+
    route("Quanto posso gastar?",art.wallet,"Débito e crédito",()=>{m=D.today.slice(0,7);go(6)})+
    route("Planejamento financeiro",art.flow,"Orçamento, projeção e rateio",()=>{m=D.today.slice(0,7);go(7)})+
    route("Contas previstas",icons[2],next?"Dia "+next.due.slice(-2)+" · "+privateMoney(M.due):"Sem vencimentos",()=>go(2))+
    (hasTarget(M.goal)&&free!=null?route("Quanto pode sobrar",icons[3],privateMoney(free),()=>modal("Quanto pode sobrar",calc())):"")+
    (showBalance?route("Diferença entre entradas e saídas",art.flow,privateMoney(net),flow):"")+
    (M.ownTransferReviews?.length?route("Transferências a revisar",art.repeat,M.ownTransferReviews.length+" no mês",()=>detail("Transferências a revisar",M.ownTransferReviews)):"")+
    (uncertain.length?route("Sem classificação",icons[1],uncertain.length+" no mês",()=>detail("A conferir",uncertain)):"")+
    (done.some(x=>x.a>0&&x.review)?route("Entradas para conferir",art.wallet,"",()=>detail("Créditos",done.filter(x=>x.a>0&&x.review))):"")+
    done.filter(x=>x.extra&&x.cost>0).map(x=>route(E(x.note||x.person),art.up,"Imprevisto · reduziu a sobra em "+privateMoney(x.cost),()=>edit(x))).join("")+'</section>';
}
function ledgerGlossary() {
  modal("Entenda o extrato",
    '<div class="glossary-list">' +
    '<div class="glossary-item"><p><b>Gastos lançados</b> são os que o banco já registrou. Valores em processamento ainda podem mudar.</p></div>'+
    '<div class="glossary-item"><p><b>Diferença nas transferências</b> é o que você recebeu menos o que enviou. Se enviou R$ 100 e recebeu R$ 30, saíram R$ 70 a mais do que entraram.</p></div>'+
    '<div class="glossary-item"><p><b>Compras e outros gastos</b> aparecem separados das transferências. Um Pix recebido não reduz automaticamente o valor de uma compra.</p></div>'+
    '<div class="glossary-item"><p><b>Devoluções de compras</b> mostram o dinheiro que voltou por uma compra identificada.</p></div>'+
    '<div class="glossary-item"><p><b>Entre minhas contas</b> mostra dinheiro que só mudou de lugar. Não conta como gasto nem como renda.</p></div></div>');
}
function ledgerSummary(rows) {
  const isTransfer = (x) =>
    !x.ownTransfer &&
    (x.kind === "Pix" || ["PIX", "TED", "DOC"].includes(x.operation));
  const ownRows = rows.filter((x) => x.ownTransfer);
  const ownOut = sum(ownRows.filter((x) => x.a < 0), (x) => -x.a);
  const ownIn = sum(ownRows.filter((x) => x.a > 0), (x) => x.a);
  const ownMoved = ownOut || ownIn;
  const hasOwnReview = rows.some((x) => x.ownTransferReview);
  if (filter.person) {
    const txSent = sum(
      rows.filter((x) => isTransfer(x) && x.a < 0),
      (x) => -x.a,
    );
    const txReceived = sum(
      rows.filter((x) => isTransfer(x) && x.a > 0),
      (x) => x.a,
    );
    const directPurchases = sum(
      rows.filter((x) => !x.ownTransfer && !isTransfer(x) && x.cost > 0),
      (x) => x.cost,
    );
    const linkedRefunds = sum(
      rows.filter((x) => (x.kind === "Estorno" && x.cost < 0) || x.cancelRefundFor),
      (x) => Math.abs(x.a),
    );
    const processingCount = rows.filter((x) => x.status !== "confirmado").length;
    const hasTransfers = txSent > 0 || txReceived > 0;
    return (
      '<div class="ledger-summary">' +
      (hasTransfers
        ? row("Transferências enviadas", money(txSent)) +
          row("Transferências recebidas", money(txReceived)) +
          row("Diferença nas transferências", money(txReceived - txSent))
        : "") +
      (directPurchases > 0
        ? row("Compras e outros gastos", money(directPurchases))
        : "") +
      (linkedRefunds > 0
        ? row("Devoluções de compras", money(linkedRefunds))
        : "") +
      (ownMoved > 0
        ? row("Entre minhas contas", money(ownMoved))
        : "") +
      (processingCount > 0
        ? row(
            "Em processamento",
            processingCount +
              (processingCount === 1 ? " lançamento" : " lançamentos"),
          )
        : "") +
      (hasOwnReview
        ? '<p class="ledger-note">Confira estas transferências. Ainda não sabemos se o dinheiro passou entre duas contas suas.</p>'
        : "") +
      "</div>"
    );
  }
  const confirmedSpent = sum(rows.filter((x) => x.status === "confirmado"));
  const processingSpent = sum(rows.filter((x) => x.status !== "confirmado"));
  return (
    '<div class="ledger-summary">' +
    row("Gastos lançados", money(confirmedSpent)) +
    row("Em processamento", money(processingSpent)) +
    (ownMoved > 0
      ? row("Entre minhas contas", money(ownMoved))
      : "") +
    (hasOwnReview
      ? '<p class="ledger-note">Confira estas transferências. Ainda não sabemos se o dinheiro passou entre duas contas suas.</p>'
      : "") +
    "</div>"
  );
}
function ledger() {
  let suggestions = M.open.filter((x) =>
    M.done.some(
      (y) =>
        y.cost > 0 &&
        y.cat === x.cat &&
        y.cost >= x.lo &&
        y.cost <= x.hi &&
        !M.plans.some((z) => z.paid?.id === y.id),
    ),
  );
  const sources=bankCatalog();
  let a = M.month.filter((x) =>
    Object.entries(filter).every(([k,v])=>k==="account"?matchesSource(x.account,v,sources):!v||x[k]===v),
  );
  return (
    row(
      "<h1>Extrato do mês</h1>",
      btn("Filtrar", () =>
        modal(
          "Filtros",
          ["account", "cat", "person", "status", "kind"]
            .map((k, i) =>
              sel(
                k,
                [
                  "Banco, conta ou cartão",
                  "Categoria",
                  "Pessoa ou estabelecimento",
                  "Estado",
                  "Operação",
                ][i],
                k==="account"?sourceOptions(M.month):[
                  ["", "Todos"],
                  ...[...new Set(M.month.map((x) => x[k]))].map((v) => [
                    v,
                    k === "cat"
                      ? catPT(v)
                      : k === "account"
                        ? accountPT(v)
                        : k === "status"
                          ? rowStatusLabel(v)
                          : v,
                  ]),
                ],
                filter[k],
              ),
            )
            .join(""),
          (v) => {
            filter = v;
            render();
          },
          "Aplicar",
        ),
      ),
    ) +
    (Object.values(filter).some(Boolean)?btn("Limpar filtros", () => go(1)):"") +
    suggestions
      .map((x) =>
        btn(
          "Possível pagamento de " + E(x.name) + " · conferir",
          () => planForm(x),
          "line",
        ),
      )
      .join("") +
    '<section><div class="sec-head"><h2>' +
      a.length +
      " registros</h2>" +
      btn("?", () => ledgerGlossary(), "help-pill").replace(
        "<button",
        '<button type="button" aria-label="Entender os valores do extrato"',
      ) +
      "</div>" +
      ledgerSummary(a) +
      list(a) +
      "</section>"
  );
}
function monthLabel(ym) {
  if (!ym) return "";
  const text = new Date(ym + "-01T12:00Z").toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
  return text ? text[0].toUpperCase() + text.slice(1) : ym;
}
function shortMonth(ym) {
  return ym ? ym.slice(5, 7) + "/" + ym.slice(0, 4) : "";
}
function isoDateBR(d) {
  return d ? d.split("-").reverse().join("/") : "";
}
function installmentBadge(state, cancelled = false) {
  if (cancelled) {
    return '<span class="inst-badge is-cancelled">Cancelada</span>';
  }
  const meta =
    {
      confirmada: ["is-confirmed", "Lançada"],
      pendente: ["is-pending", "Em processamento"],
      estimada: ["is-estimated", "Prevista"],
    }[state] || ["is-pending", "Em processamento"];
  return '<span class="inst-badge ' + meta[0] + '">' + meta[1] + "</span>";
}
function installmentStateWord(state) {
  return (
    {
      confirmada: "lançada",
      pendente: "em processamento",
      estimada: "prevista",
    }[state] || "em processamento"
  );
}
function installmentGlossary() {
  modal(
    "Estados das parcelas",
    '<div class="glossary-list">' +
      '<div class="glossary-item">' +
      installmentBadge("confirmada") +
      "<p><b>Lançadas:</b> o banco já registrou a parcela. Isso não significa que a fatura foi fechada nem paga.</p>" +
      "</div>" +
      '<div class="glossary-item">' +
      installmentBadge("pendente") +
      "<p><b>Em processamento:</b> o banco ainda está conferindo a compra. A data e o valor podem mudar.</p>" +
      "</div>" +
      '<div class="glossary-item">' +
      installmentBadge("estimada") +
      "<p><b>Previstas:</b> o Amora calcula quando as próximas parcelas devem chegar. Elas ainda não contam como gastos no extrato.</p>" +
      "</div>" +
      "</div>",
  );
}
function installmentDeck(groupId, initialNumber) {
  const group = M.installmentGroupMap?.get(groupId);
  if (!group || !group.items.length) return;
  let index = group.items.findIndex((it) => it.number === initialNumber);
  if (index < 0) index = 0;
  const counts = [
    group.confirmedCount
      ? group.confirmedCount +
        (group.confirmedCount === 1 ? " lançada" : " lançadas")
      : "",
    group.pendingCount
      ? group.pendingCount + " em processamento"
      : "",
    group.estimatedCount
      ? group.estimatedCount +
        (group.estimatedCount === 1 ? " prevista" : " previstas")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const subInfo = [
    accountPT(group.account),
    catPT(group.cat),
    group.orderToken ? "Ref. #" + group.orderToken : "",
    group.groupLabel && group.groupLabel !== "#" + group.orderToken
      ? group.groupLabel
      : "",
    group.purchaseDate ? "Compra em " + isoDateBR(group.purchaseDate) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const cancelNote = group.cancelled
    ? "Compra cancelada com estorno integral" +
      (group.cancelDate ? " em " + isoDateBR(group.cancelDate) : "") +
      ". Projeções futuras interrompidas e fora dos totais de Contas."
    : "";
  const warnText =
    group.ambiguousReason === "generic"
      ? "Descrição genérica no banco; mantida isolada para não misturar compras."
      : group.cancelReview
        ? "Há possível estorno integral com mais de uma compra compatível; revise manualmente no extrato."
        : group.ambiguous
          ? "Há compras semelhantes no mesmo período; a associação entre parcelas pode ser aproximada."
          : "";
  const dotsHtml =
    group.items.length <= 12
      ? '<div class="deck-dots" role="tablist" aria-label="Escolher parcela">' +
        group.items
          .map(
            (it, idx) =>
              '<button type="button" class="deck-dot is-' +
              (group.cancelled
                ? "cancelled"
                : it.status === "confirmado"
                  ? "confirmed"
                  : it.estimated
                    ? "estimated"
                    : "pending") +
              (it.month === m ? " is-selected-month" : "") +
              '" data-idx="' +
              idx +
              '" aria-label="Parcela ' +
              it.number +
              " de " +
              it.total +
              " (" +
              (group.cancelled ? "cancelada" : installmentStateWord(it.state)) +
              ')"></button>',
          )
          .join("") +
        "</div>"
      : '<div class="deck-progress" aria-hidden="true"><span class="deck-progress-fill"></span></div>';

  modal(
    E(group.person),
    '<div class="deck-meta">' +
      '<small class="deck-sub">' +
      E(subInfo) +
      "</small>" +
      '<div class="deck-total"><span>' +
      (group.totalEstimated ? "Total da compra (previsto)" : "Total da compra") +
      "</span><b>" +
      money(group.totalCost) +
      "</b></div>" +
      (counts ? '<small class="deck-counts">' + E(counts) + "</small>" : "") +
      (cancelNote ? '<p class="deck-cancel-note">' + E(cancelNote) + "</p>" : "") +
      (warnText ? '<p class="deck-warn">' + E(warnText) + "</p>" : "") +
      "</div>" +
      '<div class="deck-stage" role="region" aria-roledescription="carrossel" aria-label="Parcelas de ' +
      E(group.person) +
      '">' +
      '<div class="deck-controls">' +
      '<button type="button" class="deck-nav deck-prev" aria-label="Parcela anterior">' +
      glyph("M15 5l-7 7 7 7", 18) +
      "</button>" +
      '<span class="deck-counter" aria-live="polite" aria-atomic="true"></span>' +
      '<button type="button" class="deck-nav deck-next" aria-label="Próxima parcela">' +
      glyph(art.next, 18) +
      "</button>" +
      "</div>" +
      '<div class="deck-viewport">' +
      '<div class="deck-peek deck-peek-prev" aria-hidden="true"></div>' +
      '<div class="deck-peek deck-peek-next" aria-hidden="true"></div>' +
      '<article class="deck-card" tabindex="0"></article>' +
      "</div>" +
      dotsHtml +
      '<p class="deck-scope-note"></p>' +
      "</div>",
  );
  dlg.classList.add("deck-dialog");

  const prevBtn = dlg.querySelector(".deck-prev");
  const nextBtn = dlg.querySelector(".deck-next");
  const counterEl = dlg.querySelector(".deck-counter");
  const viewport = dlg.querySelector(".deck-viewport");
  const peekPrev = dlg.querySelector(".deck-peek-prev");
  const peekNext = dlg.querySelector(".deck-peek-next");
  const card = dlg.querySelector(".deck-card");
  const scopeNote = dlg.querySelector(".deck-scope-note");
  const dotBtns = [...dlg.querySelectorAll(".deck-dot")];
  const progressFill = dlg.querySelector(".deck-progress-fill");

  function renderCard(direction = 0) {
    const item = group.items[index];
    counterEl.textContent = item.number + "/" + item.total;
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === group.items.length - 1;
    peekPrev.hidden = index === 0;
    peekNext.hidden = index === group.items.length - 1;
    card.className =
      "deck-card " +
      (group.cancelled
        ? "is-cancelled"
        : item.status === "confirmado"
          ? "is-confirmed"
          : item.estimated
            ? "is-estimated"
            : "is-pending") +
      (item.month === m ? " is-selected-month" : "");
    const detailsHtml = item.estimated
      ? row(
          "Situação",
          item.beforeImported
            ? "Prevista (anterior ao extrato importado)"
            : "Prevista (ainda não recebida do banco)",
        ) +
        row("Vencimento", "Confira na fatura") +
        '<p class="deck-est-note">O banco ainda não confirmou esta parcela.</p>'
      : row(
          "Situação",
          group.cancelled
            ? "Cancelada e devolvida por inteiro"
            : item.status === "confirmado"
              ? "Registrada pelo banco. A fatura pode estar em aberto."
              : "O banco ainda está conferindo",
        ) +
        (item.date ? row("Data", isoDateBR(item.date)) : "") +
        (item.dueDate ? row("Vencimento da fatura", isoDateBR(item.dueDate)) : "") +
        row(
          "Origem",
          D.s.demo ? "Demonstração · leitura" : "Banco",
        ) +
        '<button type="button" class="deck-detail-btn">Ver detalhes do lançamento</button>';
    card.innerHTML =
      '<div class="deck-card-head"><span class="deck-part">Parcela ' +
      E(item.part) +
      "</span>" +
      installmentBadge(item.state, group.cancelled) +
      "</div>" +
      '<div class="deck-month">' +
      E(monthLabel(item.month)) +
      (item.month === m
        ? '<span class="deck-now">Mês selecionado</span>'
        : "") +
      "</div>" +
      '<div class="deck-amount">' +
      money(item.cost) +
      "</div>" +
      '<div class="deck-details">' +
      detailsHtml +
      "</div>";
    const detailBtn = card.querySelector(".deck-detail-btn");
    if (detailBtn && item.row) {
      detailBtn.onclick = () => edit(item.row);
    }
    if (dotBtns.length) {
      dotBtns.forEach((b, i) => {
        b.classList.toggle("is-active", i === index);
        b.setAttribute("aria-selected", i === index ? "true" : "false");
      });
    } else if (progressFill) {
      progressFill.style.width =
        ((index + 1) / group.items.length) * 100 + "%";
    }
    scopeNote.textContent = group.cancelled
      ? "Compra cancelada por estorno integral — não entra nos totais de " +
        monthLabel(m) +
        "."
      : item.month === m
        ? "Parcela contabilizada nos totais de " + monthLabel(m) + "."
        : "Consultando " +
          monthLabel(item.month) +
          ". Os totais de " +
          monthLabel(m) +
          " não mudam.";
    card.getAnimations?.().forEach((a) => a.cancel());
    if (direction && !reduceMotion.matches) {
      play(
        card,
        [
          {
            opacity: 0.35,
            transform: "translate3d(" + direction * 34 + "px,0,0) scale(.965)",
          },
          { opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
        ],
        235,
      );
    }
  }

  function goTo(nextIndex, direction) {
    const clamped = Math.max(0, Math.min(group.items.length - 1, nextIndex));
    if (clamped === index) return;
    const dir = direction ?? Math.sign(clamped - index);
    index = clamped;
    renderCard(dir);
  }

  prevBtn.onclick = () => goTo(index - 1, -1);
  nextBtn.onclick = () => goTo(index + 1, 1);
  dotBtns.forEach((b) => {
    b.onclick = () => goTo(Number(b.dataset.idx));
  });

  function onKey(e) {
    if (!dlg.open) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(index - 1, -1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(index + 1, 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0, -1);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(group.items.length - 1, 1);
    }
  }
  dlg.addEventListener("keydown", onKey);

  let dragging = false,
    startX = 0,
    startY = 0,
    startT = 0,
    axis = "",
    lastDx = 0,
    activePointer = null;

  function onPointerDown(e) {
    if (e.button > 0 || e.target.closest("button, a, summary")) return;
    dragging = true;
    activePointer = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startT = Date.now();
    axis = "";
    lastDx = 0;
  }
  function onPointerMove(e) {
    if (!dragging || (activePointer != null && e.pointerId !== activePointer)) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axis) {
      if (Math.hypot(dx, dy) < 8) return;
      axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      if (axis === "y") {
        dragging = false;
        return;
      }
      try {
        viewport.setPointerCapture?.(e.pointerId);
      } catch {}
    }
    lastDx = dx;
    if (!reduceMotion.matches) {
      const atEdge =
        (index === 0 && dx > 0) ||
        (index === group.items.length - 1 && dx < 0);
      const visualDx = atEdge
        ? dx * 0.28
        : Math.max(-140, Math.min(140, dx));
      card.style.transform =
        "translate3d(" +
        visualDx +
        "px,0,0) rotate(" +
        (visualDx * 0.015).toFixed(2) +
        "deg)";
    }
  }
  function onPointerEnd(e) {
    if (!dragging || (activePointer != null && e.pointerId !== activePointer)) return;
    dragging = false;
    activePointer = null;
    card.style.transform = "";
    if (e.type === "pointerup" && axis === "x") {
      const velocity = Math.abs(lastDx) / Math.max(1, Date.now() - startT);
      const threshold = velocity > 0.35 ? 24 : 46;
      if (lastDx <= -threshold && index < group.items.length - 1) {
        goTo(index + 1, 1);
      } else if (lastDx >= threshold && index > 0) {
        goTo(index - 1, -1);
      } else if (!reduceMotion.matches && Math.abs(lastDx) > 4) {
        play(
          card,
          [
            { transform: "translate3d(" + lastDx * 0.3 + "px,0,0)" },
            { transform: "translate3d(0,0,0)" },
          ],
          185,
        );
      }
    }
    axis = "";
    lastDx = 0;
  }

  viewport.addEventListener("pointerdown", onPointerDown);
  viewport.addEventListener("pointermove", onPointerMove);
  viewport.addEventListener("pointerup", onPointerEnd);
  viewport.addEventListener("pointercancel", onPointerEnd);

  deckCleanup = () => {
    dlg.removeEventListener("keydown", onKey);
    viewport.removeEventListener("pointerdown", onPointerDown);
    viewport.removeEventListener("pointermove", onPointerMove);
    viewport.removeEventListener("pointerup", onPointerEnd);
    viewport.removeEventListener("pointercancel", onPointerEnd);
  };

  renderCard(0);
}
function edit(x) {
  const raw = D.rows.find((r) => r.id === x.id);
  if (!raw) return;
  {
    const info = (label,value) => value ? row(label, E(value)) : "";
    const instItem = M.installmentByRow?.get(raw.id);
    const ownReviewText =
      x.ownTransferReviewReason === "missing_pair"
        ? "Não encontramos o mesmo valor na sua outra conta"
        : x.ownTransferReviewReason === "ambiguous_pair"
          ? "Há mais de uma transferência parecida no mesmo dia"
          : x.ownTransferReview
            ? "Não sabemos se a outra conta também é sua"
            : "";
    return modal("Detalhes do lançamento",
    (D.s.demo ? "<small>Demonstração · Somente leitura</small>" : "<small>Informado pelo banco · Não pode ser editado</small>") +
      '<div class="big">' + money(raw.a) + '</div>' +
      info("Data",raw.date.split("-").reverse().join("/")) +
      info("Conta",accountPT(raw.account)) +
      info("Estado",rowStatusLabel(raw.status)) +
      info("Operação",raw.kind) +
      (operationPT(raw.operation)===raw.kind?"":info("Tipo no banco",operationPT(raw.operation))) +
      (x.reserve?info("Reserva",x.reserve):"") + info("Categoria",catPT(raw.cat)) + info("Parcela",raw.part) +
      (raw.purchaseDate ? info("Data da compra", isoDateBR(raw.purchaseDate)) : "") +
      (x.ownTransfer ? info("Classificação", "Entre minhas contas. Não conta como gasto nem como renda.") : "") +
      (ownReviewText ? info("Revisão", ownReviewText) : "") +
      (x.cancelledInstallment ? info("Cancelamento", "Compra parcelada cancelada com estorno integral identificado") : "") +
      (x.cancelRefundFor ? info("Devolução", "O valor da compra cancelada voltou por inteiro") : "") +
      (x.partialRefundReview ? info("Estorno parcial", "Só parte do valor voltou. As parcelas continuam no plano.") : "") +
      (x.supersededBy ? info("Observação", "O banco já confirmou esta movimentação.") : "") +
      fundingDetail(x)+info("Apelido",x.nickname) +
      info(raw.nameFromDescription || x.fromDescription ? "Nome na descrição" : "Nome no banco",x.displayOrigin) +
      (raw.description ? "<details><summary>Descrição original</summary>"+E(raw.description)+"</details>" : "") +
      (instItem ? btn("Ver parcelas da compra (" + E(instItem.part) + ")", () => installmentDeck(instItem.groupId, instItem.number), "inst-open-deck") : ""));
  }
}
function bills() {
  const allRows=M.installments||[], allCancelled=M.cancelledInstallments||[];
  const choices=sourceOptions([...allRows,...allCancelled]), sources=bankCatalog();
  const pick=choices.some(([key])=>key===filter.cardPick)?filter.cardPick:"";
  const matchCard=x=>matchesSource(x.account,pick,sources);
  const instRows=allRows.filter(matchCard),cancelledRows=allCancelled.filter(matchCard);
  const hasInstSection=allRows.length||allCancelled.length;
  const instSummary={total:sum(instRows)};
  for(const [key,state] of [["confirmed","confirmado"],["pending","pendente"],["estimated","estimado"]]){
    const rows=instRows.filter(x=>x.status===state);
    instSummary[key+"Count"]=rows.length;
    instSummary[key]=sum(rows);
  }
  const pickCard=choices.length>2?btn(E(pick?choices.find(([k])=>k===pick)[1]:"Filtrar parcelas"),()=>
    modal("Filtrar parcelas",sel("cardPick","Banco ou cartão",choices,pick),v=>{filter.cardPick=v.cardPick;render()},"Aplicar"),"pick-card"):"";
  const helpBtn = btn("?", () => installmentGlossary(), "help-pill").replace(
    "<button",
    '<button type="button" aria-label="Entender os estados das parcelas"',
  );
  return (
    row(
      "<h1>Contas</h1>",
      btn("+ Previsão", () => planForm(), "primary"),
    ) +
    sec(
      "Previsões do orçamento",
      M.plans
        .map((x) =>
          btn(
            "<span>" +
              E(x.name) +
              " · dia " +
              x.due.slice(-2) +
              "<small>" +
              E(catPT(x.cat)) +
              " · " +
              (x.skip
                ? "Pulada"
                : x.paid
                  ? "Pagamento identificado"
                  : x.lo === x.hi
                    ? "Fixa"
                    : "Desde " + money(x.lo)) +
              "</small></span><b>" +
              money(x.paid?.cost ?? x.cost) +
              "</b>",
            () => planForm(x),
            "line",
          ),
        )
        .join("") || "<p>Cadastre a primeira conta.</p>",
    ) +
    (hasInstSection
      ? '<section class="inst-section"><div class="sec-head"><h2>Parcelas do mês</h2>' +
        helpBtn +
        "</div>" +
        pickCard + (pick?btn("Limpar filtro",()=>{delete filter.cardPick;render()}):"") +
        (instRows.length
          ? '<div class="inst-summary">' +
            (instSummary.confirmedCount
              ? row("Lançadas (" + instSummary.confirmedCount + ")", money(instSummary.confirmed))
              : "") +
            (instSummary.pendingCount
              ? row("Em processamento (" + instSummary.pendingCount + ")", money(instSummary.pending))
              : "") +
            (instSummary.estimatedCount
              ? row("Previstas (" + instSummary.estimatedCount + ")", money(instSummary.estimated))
              : "") +
            row("Total de parcelas em " + shortMonth(m), money(instSummary.total)) +
            "</div>" +
            instRows
              .map((x) => {
                const group = M.installmentGroupMap?.get(x.groupId);
                const refTag =
                  x.groupLabel ||
                  (group?.orderToken && x.ambiguous ? "#" + group.orderToken : "");
                return btn(
                  '<span class="inst-info"><span class="inst-title">' +
                    E(x.person) +
                    installmentBadge(x.state) +
                    (x.ambiguous
                      ? '<span class="inst-tag">Aproximada</span>'
                      : "") +
                    "</span><small>" +
                    E(
                      [
                        "Parcela " + x.part,
                        refTag,
                        accountPT(x.account),
                        x.date ? isoDateBR(x.date).slice(0, 5) : shortMonth(x.month),
                        x.dueDate ? "vence " + isoDateBR(x.dueDate).slice(0, 5) : "",
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    ) +
                    "</small></span><b>" +
                    money(x.cost) +
                    "</b>" +
                    glyph(art.next, 14),
                  () => installmentDeck(x.groupId, x.number),
                  "line inst-line",
                );
              })
              .join("")
          : "<p>Nenhuma parcela ativa neste mês.</p>") +
        (cancelledRows.length
          ? '<details class="inst-cancelled"><summary>' +
            cancelledRows.length +
            (cancelledRows.length === 1
              ? " parcela cancelada com estorno (fora dos totais)"
              : " parcelas canceladas com estorno (fora dos totais)") +
            "</summary>" +
            cancelledRows
              .map((x) =>
                btn(
                  '<span class="inst-info"><span class="inst-title">' +
                    E(x.person) +
                    installmentBadge(x.state, true) +
                    "</span><small>" +
                    E(["Parcela " + x.part, accountPT(x.account)].filter(Boolean).join(" · ")) +
                    "</small></span><b>" +
                    money(x.cost) +
                    "</b>" +
                    glyph(art.next, 14),
                  () => installmentDeck(x.groupId, x.number),
                  "line inst-line is-cancelled-line",
                ),
              )
              .join("") +
            "</details>"
          : "") +
        "</section>"
      : "")
  );
}
function planForm(x = {}) {
  let options = M.done.filter(
    (y) =>
      y.cost > 0 &&
      !M.plans.some((z) => z.key !== x.key && z.paid?.id === y.id),
  );
  let match = (y) => y.cat === x.cat && y.cost >= x.lo && y.cost <= x.hi;
  options.sort((a, b) => match(b) - match(a));
  modal(
    x.key ? "Só neste mês" : "Nova conta mensal",
    "<p>Esta previsão não muda seu extrato.</p>" + field("name", "Conta", x.name, "required") +
      sel("cat","Categoria",categoryOptions(x.cat),x.cat) +
      field(
        "day",
        "Dia de vencimento",
        x.day,
        'type="number" min="1" max="31" required',
      ) +
      num("lo", "Valor fixo ou mínimo", x.lo, "required") +
      num("hi", "Valor máximo, se variar", x.hi) +
      (x.key
        ? check("skip", "Pular neste mês", x.skip) +
          sel(
            "link",
            "Qual pagamento corresponde a esta conta?",
            [
              ["", "Em aberto"],
              ...options.map((y) => [
                y.id,
                (match(y) ? "Sugestão · " : "") +
                  y.person +
                  " " +
                  money(y.cost),
              ]),
            ],
            x.link,
          )
        : ""),
    (v) => {
      v.lo = pos(v.lo);
      v.hi = pos(v.hi) ?? v.lo;
      if (v.hi < v.lo) throw Error("Confira a faixa.");
      v.skip = !!v.skip;
      if (v.skip) v.link = "";
      return set({
        [x.key || "plan:" + crypto.randomUUID()]: { ...v, start: m },
      });
    },
  );
}
function scope() {
  return sel("scope","Validade",[["one","Só este mês"],["next","A partir deste mês"]]);
}
function goalData(g) {
  return {name:g.name,tag:g.tag,min:g.min,ideal:g.ideal};
}
function goalForm(g) {
  const id=g?.id ?? (crypto.randomUUID()+":");
  modal(g?"Editar meta":"Nova meta",
    field("name","Para que você quer guardar?",g?.name,"required maxlength=45 placeholder='Ex.: Viagem de férias'")+
    field("tag","Etiqueta (opcional)",g?.tag,"maxlength=24 placeholder='Ex.: Lazer'")+
    num("min","Mínimo mensal",g?.min)+num("ideal","Ideal mensal",g?.ideal)+scope(),
    v=>{
      const name=v.name.trim(),tag=v.tag.trim().replace(/^#+/,""),min=pos(v.min),ideal=pos(v.ideal);
      if(!name || !(ideal||min))throw Error("Informe o nome e um valor maior que zero.");
      if(ideal!=null && ideal<min)throw Error("O valor ideal precisa ser igual ou maior que o mínimo.");
      if(!Number.isSafeInteger(M.goal.ideal+(ideal??min)-(g&&!g.pause?(g.ideal??g.min??0):0)))
        throw Error("A soma das metas ultrapassa o intervalo aceito.");
      const data={name,tag,min,ideal},key="override:"+id+m;
      return set(v.scope==="one"?{[key]:data}:{["goal:"+id+m]:data,[key]:null});
    });
}
function capForm(cat) {
  modal("Orçamento de gastos",
    sel("cat","Categoria",categoryOptions(),cat)+
    num("amount","Quanto quer gastar no máximo por mês?",M.caps[cat],"required")+scope(),
    v=>set(v.scope==="one"?{["cap:"+v.cat+":"+m]:pos(v.amount)}:
      {["limit:"+v.cat+":"+m]:pos(v.amount),["cap:"+v.cat+":"+m]:null}));
}
function fundingForm(x){
  const choices=M.done.filter(y=>!y.card && y.cost>0 && y.a<0).map(y=>{
    const left=y.cost-(y.covered||0)+(x.payment===y.id?x.applied:0);
    return {...y,left};
  }).filter(y=>y.left>0);
  modal("Dinheiro de outra conta",
    '<p>Use só se esse dinheiro já era seu e veio de uma conta fora do Amora. Ele sai da renda, mas continua no saldo.</p>'+
    row(E(x.person),money(x.a))+
    sel("payment","Qual gasto ele ajudou a pagar?",[["","Escolher depois"],
      ...choices.map(y=>[y.id,isoDateBR(y.date)+" · "+y.person+" · "+money(y.left)])],x.payment)+
    "<p>Usamos até o valor que falta pagar. O restante continua no saldo.</p>",
    v=>set({["fund:"+x.id]:{payment:v.payment}}),"Confirmar origem");
}
function fundingDetail(x){
  const payment=M.done.find(y=>y.id===x.payment);
  return (x.covered?row("Da outra conta",money(x.covered))+row("Do saldo daqui",money(x.cost-x.covered))+
    M.done.filter(y=>y.payment===x.id).map(y=>btn(E(y.person)+" · "+money(y.applied),()=>edit(y))).join(""):"")+
    (canFund(x)?(x.external?row("Origem","Outra conta minha")+
      (payment?row(E(payment.person),money(x.applied)):"<p>Sem gasto vinculado.</p>")+
      btn("Desfazer origem",()=>set({["fund:"+x.id]:null})):"")+
      btn(x.external?"Escolher gasto":"Veio de outra conta minha",()=>fundingForm(x)):"");
}
function helpText(terms){
  return terms.map(([title,body])=>'<div class="glossary-item"><p><b>'+E(title)+'.</b> '+E(body)+'</p></div>').join("");
}
function helpHead(title,terms){
  return '<div class="sec-head"><h2>'+title+'</h2>'+
    btn("?",()=>modal(title,helpText(terms)),"help-pill")
      .replace("<button",'<button aria-label="Entender '+title+'"')+'</div>';
}
function pagesModal(title,items,draw,index=0){
  const pages=Math.ceil(items.length/5);
  const move=n=>pagesModal(title,items,draw,index+n);
  modal(title,(items.slice(index*5,index*5+5).map(draw).join("")||"<p>Sem movimentos informados.</p>")+
    (pages>1?'<div class="row">'+(index?btn("Anterior",()=>move(-1)):"<span></span>")+
      (index+1)+" / "+pages+(index+1<pages?btn("Próximo",()=>move(1)):"<span></span>")+'</div>':""));
}
function lastReturn(x){
  const last=shift(D.today.slice(0,7),-1),prev=shift(last,-1);
  const end=x.history?.[last],start=x.history?.[prev];
  if(!x.events||!end||!start||end.day!==last+"-"+daysInMonth(last)||start.day!==prev+"-"+daysInMonth(prev))return null;
  const flows=x.events.filter(e=>e.date.startsWith(last));
  if(flows.some(e=>!["BUY","SELL"].includes(e.type)))return null;
  return end.balance-start.balance-sum(flows,e=>e.type==="BUY"?e.a:-e.a);
}
function renameReserve(id,name,alias){
  modal("Apelido da reserva",row("Nome do banco",E(name))+
    field("alias","Como você chama essa reserva?",alias||"",'maxlength="48"')+
    "<p>Vale para este grupo de aplicações. Deixe em branco para voltar ao nome original.</p>",
    v=>set({["bucket:"+id]:v.alias.trim()||null}));
}
function reserveCards(){
  const snap=D.s.bankSnapshot||{},p=snap.portfolio||{};
  const groups=new Map();
  function group(bank,type,name,series=""){
    const key=JSON.stringify([bank,type,series||name]);
    if(!groups.has(key))groups.set(key,{bank,type,name,series,lots:[]});
    return groups.get(key);
  }
  for(const [id,x] of Object.entries(p.lots||{})){
    if(!x.active&&!x.events?.some(e=>e.date.startsWith(m)))continue;
    const type=x.product==="Caixinha"?"Caixinha":"Investimento";
    const product=type==="Investimento"&&x.product?x.product:x.name;
    const label=product+(x.rateLabel?" · "+x.rateLabel:"");
    group(x.bank,type,label,x.series||id).lots.push({...x,id});
  }
  for(const a of (snap.accounts||[]).filter(a=>a.savings)){
    const rows=M.done.filter(x=>x.account===a.name);
    const yields=rows.filter(x=>x.operation==="RENDIMENTO_APLIC_FINANCEIRA");
    group(bankLabel(a.bank||a.name),"Poupança",accountPT(a.name)).lots.push({
      active:true,balance:a.balance,profit:yields.length?sum(yields,x=>x.a):null,
      events:rows.map(x=>({date:x.date,a:Math.abs(x.a),type:x.a<0?"SELL":yields.includes(x)?"YIELD":"BUY"}))});
  }
  let html=p.stale?"<p>Aplicações desatualizadas. Tente atualizar os dados.</p>":"";
  for(const {bank,type,name,lots,series} of groups.values()){
    const savings=type==="Poupança",active=lots.filter(x=>x.active);
    const total=(xs,fn)=>xs.length&&xs.every(x=>fn(x)!=null)?sum(xs,fn):null;
    const profit=total(active,x=>x.profit),previous=total(lots,lastReturn);
    const events=lots.flatMap(x=>x.events||[]).filter(e=>e.date.startsWith(m)).sort((a,b)=>b.date.localeCompare(a.date));
    const moves=()=>pagesModal("Entradas e saídas · "+shortMonth(m),events,e=>row(isoDateBR(e.date)+" · "+
      ({BUY:"Entrada",SELL:"Saída",YIELD:"Rendimento"}[e.type]||"Movimento"),money(e.a)));
    const value=n=>n==null?"Não informado":money(n);
    const alias=series&&D.s["bucket:"+series];
    const label=savings?name:bank+" · "+(alias||name);
    const title=btn('<span>'+E(label)+'</span>',()=>opening(),"reserve-open");
    const heading=savings?title:withPencil(title,{person:label},()=>renameReserve(series,name,alias));
    const status=profit==null?"":profit>0?"Rendeu "+money(profit):profit<0?"Perdeu "+money(-profit):"Sem variação";
    const opening=()=>modal(E(label),
      (alias?row("Produto",E(name)):"")+row("Saldo em "+isoDateBR(savings?snap.asof:p.asof),value(active.length?total(active,x=>x.balance):0))+
      row(savings?"Rendimento no mês":active.some(x=>x.estimate)?"Ganho estimado desde a aplicação":"Ganho acumulado",value(profit))+
      (savings?"":row("Rendimento no mês passado",previous==null?"Sem histórico suficiente":money(previous)))+
      (lots.every(x=>x.events)?row("Entrou no mês",money(sum(events.filter(e=>e.type==="BUY"),e=>e.a)))+
        row("Saiu no mês",money(sum(events.filter(e=>e.type==="SELL"),e=>e.a))):"<p>Histórico incompleto.</p>")+
      (lots.some(x=>x.product==="CDB")?helpText([["CDB","Dinheiro aplicado no banco para render juros. O saldo pode mudar até o resgate."]]):"")+
      '<div class="reserve-actions">'+(savings?"":btn("Ver aplicações",()=>pagesModal(E(label),lots,x=>
        row(isoDateBR(x.start)||"Aplicação",x.active?value(x.balance):"Resgatada"))))+
      btn("Entradas e saídas",moves)+'</div>');
    html+='<article class="plan-piece reserve-piece">'+heading+
      btn(value(active.length?total(active,x=>x.balance):0),opening,"reserve-amount")+
      '<small>'+type+(status?" · "+status+(active.some(x=>x.estimate)?" (estimativa)":""):"")+'</small>'+
      '<div class="goal-actions">'+btn("Detalhes",opening)+btn("Entradas e saídas",moves)+'</div></article>';
  }
  return html;
}
function paymentSummary(p){
  if(p.running==null)return row("Saldo no fim do mês","Indisponível");
  return row(p.running<0?"Quanto pode faltar":"Quanto pode sobrar",money(Math.abs(p.running)));
}
function paymentSection(periods){
  const explainMonth=()=>{
    const index=Math.max(0,[...document.querySelectorAll(".pay-dots button")].findIndex(b=>b.getAttribute("aria-pressed")==="true"));
    const p=periods[index],start=index?periods[index-1].running:M.cash.balance;
    modal("Previsão de "+periodName(p.key),
      row(index?"Saldo do mês anterior":"Saldo de hoje",start==null?"Indisponível":money(start))+
      (index?row("Quanto pode entrar",money(p.incoming)):"")+
      row("Contas e metas",money(p.total))+paymentSummary(p)+
      helpText([
        ["Contas e metas","Somamos todos os pagamentos do mês e o que falta guardar para suas metas. O card mostra só os dois primeiros itens."],
        ["Quanto pode sobrar","É o que deve restar no fim do mês depois de pagar as contas e separar o dinheiro das metas."],
        ["Quanto pode faltar","É quanto você precisaria a mais para cobrir tudo. Se tiver R$ 100 e precisar de R$ 130, faltam R$ 30."],
        ["De um mês para o outro","A sobra ou a falta passa para o mês seguinte. Somamos o salário previsto, se houver. Renda incerta fica de fora."]
      ]));
  };
  return '<section><div class="sec-head"><h2>Próximos pagamentos</h2>'+
    btn("?",explainMonth,"help-pill").replace("<button",'<button aria-label="Entender próximos pagamentos"')+
    '</div>'+paymentDeck(periods)+'</section>';
}
function paymentDeck(periods){
  return '<div id="payment-card"><div class="pay-track" tabindex="0" aria-label="Pagamentos por mês">'+
    periods.map(p=>'<div class="pay-slide">'+paymentCard(p)+'</div>').join("")+'</div>'+
    '<div class="pay-dots">'+periods.map((p,i)=>'<button type="button" aria-label="'+
      E(periodName(p.key))+'" aria-pressed="'+(i===0)+'"></button>').join("")+'</div></div>';
}
function bindPayments(id="payment-card"){
  const track=$("#"+id+" .pay-track");
  if(!track)return;
  const dots=[...document.querySelectorAll("#"+id+" .pay-dots button")];
  let active=0;
  const select=i=>{
    active=Math.max(0,Math.min(i,dots.length-1));
    dots.forEach((b,j)=>b.setAttribute("aria-pressed",String(active===j)));
    [...track.children].forEach((el,j)=>el.inert=j!==active);
  };
  const move=i=>{
    const j=Math.max(0,Math.min(i,dots.length-1));
    track.scrollTo({left:j*track.clientWidth,behavior:reduceMotion.matches?"instant":"smooth"});
  };
  select(0);
  dots.forEach((b,i)=>b.onclick=()=>move(i));
  track.onscroll=()=>{if(track.clientWidth)select(Math.round(track.scrollLeft/track.clientWidth));};
  $("#"+id).onkeydown=e=>{
    const i=({ArrowLeft:active-1,ArrowRight:active+1,Home:0,End:dots.length-1})[e.key];
    if(i==null)return;
    e.preventDefault();
    if(dots.includes(e.target))dots[Math.max(0,Math.min(i,dots.length-1))].focus();
    move(i);
  };
}
function paymentCard(p){
  const draw=x=>'<article class="plan-piece"><strong>'+E(x.name)+'</strong>'+
    row(x.estimated?"Previsto":"A pagar",money(x.cost))+
    (x.date.length===10&&x.name!=="Para suas metas"?row(x.estimated?"Data estimada":"Vencimento",isoDateBR(x.date)):"")+
    (x.account?'<small>'+E(accountPT(x.account))+'</small>':"")+
    (x.details?.length?btn("Ver compras",()=>pagesModal("Compras da fatura",x.details,y=>row(E(y.person),money(-y.a)))):"")+'</article>';
  return '<strong>'+periodName(p.key)+'</strong>'+
    p.payments.slice(0,2).map(x=>row(E(x.name),money(x.cost))).join("")+
    (p.payments.length?btn("Ver pagamentos ("+p.payments.length+")",()=>pagesModal("Pagamentos · "+periodName(p.key),p.payments,draw)):"<p>Sem pagamentos conhecidos.</p>")+
    (p.incoming?row("Quanto pode entrar",money(p.incoming)):"")+
    row("Contas e metas",money(p.total))+paymentSummary(p);
}
function periodName(key){
  return new Date(key+"-01T12:00Z").toLocaleDateString("pt-BR",{month:"long",year:"numeric"});
}
function spending(){
  if(!D.today.startsWith(m))return planningTabs()+sec("Quanto posso gastar?",
    btn("Voltar ao mês atual",()=>{m=D.today.slice(0,7);render();}));
  const r=room(D,M),incoming=M.done.filter(x=>x.income);
  const value=n=>n==null?"Saldo indisponível":money(n);
  const terms=[
    ["Débito hoje","Usamos o saldo disponível e reservamos contas, faturas, parcelas e metas até o fim dos próximos três meses."],
    ["Crédito à vista","Simulamos pagar a compra no mês que vem. Confira o limite e a data da fatura. Escolha débito ou crédito, sem somar os dois."],
    ["Renda prevista","Só projetamos salários parecidos nos três meses anteriores. Usamos o menor total mensal. O que já entrou faz parte do saldo."],
    ["Fatura","Descontamos os pagamentos informados pelo banco. Para compras ainda sem fatura, estimamos o vencimento pelo último fechamento."],
    ["Estimativa","Os valores consideram os compromissos conhecidos por mês. Despesas novas e a ordem dos vencimentos podem mudar a sobra."]];
  const warn=r.debit==null?"Atualize os dados bancários para consultar o saldo.":
    D.s.bankSnapshot?.accounts?.some(a=>a.card&&!a.bills?.length)?"Fatura indisponível. Estimativa pelas compras do cartão.":
    !r.steady?"Renda irregular ou pouco histórico. Só contamos o dinheiro disponível.":
    "Estimativa com base nos últimos salários.";
  return planningTabs()+'<section>'+helpHead("Quanto posso gastar?",terms)+
    row("Débito hoje",value(r.debit))+row("Crédito à vista",value(r.credit))+
    '<p>'+warn+'</p></section>'+
    paymentSection(r.periods)+
    '<section>'+helpHead("Entradas e gastos",[
      ["Dinheiro de outra conta","Se recebeu dinheiro de uma conta sua fora do Amora, abra o Pix no extrato e marque a origem. Isso evita contar o valor como renda."],
      ["Gasto vinculado","Escolha o pagamento que esse dinheiro ajudou a cobrir. O Amora calcula a parte usada e mantém o gasto inteiro no extrato."]])+
    row("Entradas",btn(money(r.income),()=>detail("Entradas",incoming)))+
    row("Gastos",btn(money(r.expenses),()=>detail("Gastos",M.done.filter(x=>x.cost))))+
    (r.external?row("De outras contas suas",btn(money(r.external),()=>detail("De outras contas",M.done.filter(x=>x.external))))+
    row("Usado nos gastos",money(r.covered))+row("Gastos do seu orçamento",money(r.expenses-r.covered)):"")+
    row("Saldo em conta",value(M.cash.balance))+'</section>';
}
function planningTabs(){
  return '<div class="planning">'+btn("Planejar",()=>go(3),page===3?"selected":"")+
    btn("Simular",()=>go(4),page===4?"selected":"")+btn("Posso gastar?",()=>go(6),page===6?"selected":"")+'</div>';
}
function meter(value,total,label){
  return '<progress class="budget-meter" aria-label="'+E(label)+'" max="'+Math.max(1,total)+'" value="'+
    Math.max(0,Math.min(value,Math.max(1,total)))+'"></progress>';
}
function goalCard(g){
  const key="override:"+g.id+m;
  const pause=()=>set({[key]:g.pause?(g.override.previous||null):
    {pause:true,previous:g.override?goalData(g):null}});
  const archive=()=>modal("Encerrar meta?",'<p>'+E(g.name)+' sai do plano a partir deste mês. Meses anteriores e exceções futuras ficam preservados.</p>',
    ()=>set({["goal:"+g.id+m]:{archived:true},[key]:null}),"Encerrar meta");
  return '<article class="plan-piece"><strong>'+E(g.name)+'</strong>'+
    (g.tag?' <span class="purpose">#'+E(g.tag)+'</span>':"")+
    '<p>'+E(goalText(g))+(g.override?" · Só este mês":" · Mensal")+'</p>'+
    (g.override&&g.base&&!g.base.archived?row("Padrão",goalText(g.base)):"")+
    '<div class="goal-actions">'+btn("Editar meta",()=>goalForm(g))+
    btn(g.pause?"Retomar meta":"Pausar mês",pause)+
    (!g.pause&&g.override?btn(g.base&&!g.base.archived?"Retomar padrão":"Remover deste mês",()=>set({[key]:null})):"")+
    (g.base&&!g.base.archived?btn("Encerrar meta",archive,"link"):"")+'</div></article>';
}
function budgetCard([cat,limit]){
  const {used,held,total,spent,planned}=budgetStatus(M,cat);
  const rest=limit-total, key="cap:"+cat+":"+m;
  return '<article class="plan-piece"><strong>'+E(catPT(cat))+'</strong>'+
    row("Orçamento mensal",money(limit))+meter(total,limit,"Uso do orçamento de "+catPT(cat))+
    row("Gastos lançados",btn(money(used),()=>detail(E(catPT(cat)),spent)))+
    row("Pendentes e previstos",money(held))+
    row(rest<0?"Acima do orçamento":"Ainda cabe",money(Math.abs(rest)))+
    '<div class="goal-actions">'+btn("Ajustar",()=>capForm(cat))+
    (planned.length?btn("Ver previsões",()=>modal(E(catPT(cat)),list(planned.filter(x=>x.id))+
      planned.filter(x=>x.key).map(x=>row(E(x.name),money(x.cost))).join(""))):"")+
    (D.s[key]!=null?btn("Desfazer ajuste mensal",()=>set({[key]:null})):"")+'</div></article>';
}
function reserveSection(html){
  const help=btn("?",()=>modal("Como contamos as reservas",
    '<div class="glossary-item"><p><b>Caixinhas.</b> O banco pode informar que você guardou dinheiro sem dizer em qual caixinha.</p></div>'+
    '<div class="glossary-item"><p><b>Poupança.</b> Contamos o depósito quando vemos o dinheiro sair da conta e entrar na poupança. Ele fica fora do valor disponível para gastar.</p></div>'+
    '<div class="glossary-item"><p><b>Metas.</b> Se você guardar R$ 100 e retirar R$ 30, R$ 70 contam para todas as metas juntas. Se retirar mais do que guardou no mês, o progresso fica em zero.</p></div>'),"help-pill")
    .replace("<button",'<button type="button" aria-label="Entender caixinhas e poupança"');
  return '<section><div class="sec-head"><h2>Caixinhas, investimentos e poupança</h2>'+help+'</div>'+html+'</section>';
}
function goals(){
  const {goal,reserves:r,cash}=M, saved=cash.saved||0;
  return planningTabs()+sec("Planejamento financeiro",'<p>Organize receitas e compromissos futuros em um plano separado.</p>'+btn("Abrir planejamento avançado",()=>go(7),"primary"))+sec("Economia do mês",
    (hasTarget(goal)?(goal.min?row("Mínimo total",money(goal.min)):"")+row("Objetivo do mês",money(goal.ideal))+
      (r.movements.length||D.s.demo?meter(saved,goal.ideal,"Progresso das metas")+row("Falta guardar",money(M.left)):
        '<p>Sem depósitos identificados para medir o progresso.</p>')+
      (M.free!=null?row("Quanto pode sobrar",money(M.free)):""):
      '<p>'+(goal.pause?"Metas pausadas neste mês.":"Escolha um objetivo e quanto pretende guardar por mês.")+'</p>')+
    M.goals.map(goalCard).join("")+btn(M.goals.length?"+ Nova meta":"Definir meta",()=>goalForm(),"primary"))+
    reserveSection(reserveCards()+(r.movements.length?
      "<details><summary>Movimentos na conta</summary>"+
      row("Guardado",money(r.deposits))+row("Retirado",money(r.withdrawals))+row("Variação no mês",money(r.net))+
      '<p>Estes movimentos podem aparecer nas aplicações acima. Não some os dois.</p>'+
      btn("Ver movimentações",()=>detail("Reservas do mês",r.movements))+"</details>":
      (D.s.bankSnapshot?.accounts?.some(a=>a.savings)||Object.keys(D.s.bankSnapshot?.portfolio?.lots||{}).length?"":"<p>O banco ainda não informou reservas.</p>")))+
    sec("Orçamento por categoria",'<p>Escolha quanto quer gastar por mês em cada categoria. O aviso não bloqueia compras.</p>'+
      Object.entries(M.caps).map(budgetCard).join("")+btn("+ Definir orçamento",()=>capForm()))+
    (hasTarget(goal)&&M.free!=null?sec("Como calculamos",calc()):"");
}
function simGoals(){
  const live=M.goals.filter(g=>!g.pause);
  return live.length?live:[{id:crypto.randomUUID()+":",name:"Economia",ideal:0}];
}
function simulate(){
  const items=simGoals();
  return planningTabs()+sec("Simular o mês",
    '<p>Teste quanto guardar e quanto gastar. Você decide se quer aplicar o plano.</p><form id="sim">'+
    items.map((g,i)=>num(i?"ideal"+i:"ideal","Guardar · "+E(g.name),g.ideal??g.min,"required")).join("")+
    '<h3>Gastos por categoria</h3><div id="scenarios"></div>'+
    sel("pick","Adicionar categoria",[["","Escolha uma categoria"],...categoryOptions()])+
    '<button class="primary">Ver cenário</button></form>');
}
document.addEventListener("change",e=>{
  if(!e.target.matches("#sim select[name=pick]"))return;
  const cat=e.target.value;
  if(!cat)return;
  e.target.value="";
  const box=$("#scenarios"),current=[...box.children].find(x=>x.dataset.cat===cat);
  if(current){current.querySelector("input").focus();return;}
  const card=document.createElement("article"),{used,held}=budgetStatus(M,cat);
  card.className="plan-piece";card.dataset.cat=cat;
  card.innerHTML="<strong>"+E(catPT(cat))+"</strong>"+row("Já lançado",money(used))+row("Comprometido",money(held))+
    row("Orçamento atual",M.caps[cat]==null?"Sem limite definido":money(M.caps[cat]))+
    num("limit","Novo máximo mensal (opcional)",null)+num("extra","Quanto a mais você gastaria?",0)+
    '<button type="button">Remover categoria</button>';
  card.querySelector("button").onclick=()=>card.remove();
  box.append(card);card.querySelector("input").focus();
});
document.addEventListener("submit",e=>{
  if(e.target.id!=="sim")return;
  e.preventDefault();
  try{
    const values={},items=simGoals(),v=new FormData(e.target);
    let target=0,extra=0,body="";
    items.forEach((g,i)=>{
      const ideal=pos(v.get(i?"ideal"+i:"ideal"));
      target+=ideal;
      if(ideal!==(g.ideal??g.min)){
        values["override:"+g.id+m]={...goalData(g),ideal,min:g.min==null?null:Math.min(ideal,g.min)};
        body+=row(E(g.name),money(g.ideal??g.min)+" → "+money(ideal));
        if(g.min>ideal)body+=row("Novo mínimo",money(ideal));
      }
    });
    for(const card of $("#scenarios").children){
      const cat=card.dataset.cat,n=pos(card.querySelector("[name=limit]").value),
        more=pos(card.querySelector("[name=extra]").value)||0,cap=n??M.caps[cat];
      const {total}=budgetStatus(M,cat),projected=total+more;
      const remaining=cap==null?0:Math.max(0,cap-projected);
      const reduction=M.caps[cat]==null?0:Math.max(0,M.caps[cat]-projected)-remaining;
      extra+=more;
      if(n!=null && n!==M.caps[cat])values["cap:"+cat+":"+m]=n;
      body+="<hr><strong>"+E(catPT(cat))+"</strong>"+row("Gasto projetado",money(projected))+
        (cap==null?row("Orçamento","Sem limite definido"):row("Máximo mensal",money(cap))+
          row(cap<projected?"Acima do orçamento":"Ainda cabe",money(Math.abs(cap-projected))))+
        (reduction>0?row("Redução possível no gasto restante",money(reduction)):"");
    }
    if(!Number.isSafeInteger(target+extra))throw Error("O total ultrapassa o intervalo aceito.");
    const next=M.potential==null?null:M.potential-Math.max(0,target-(M.cash.saved||0))-extra;
    const change=Object.keys(values).length;
    modal("Prévia do mês",row("Objetivo total",money(target))+row("Gastos adicionais",money(extra))+
      (next==null?row("Mudança na sobra",money(M.left-Math.max(0,target-(M.cash.saved||0))-extra))+
        "<p>Faltam dados do saldo ou da fatura para saber quanto pode sobrar.</p>":
        row("Sobra estimada hoje",money(M.free))+row("Sobra na simulação",money(next)))+body+
      "<p>Você só salva metas e limites deste mês. Os gastos de teste não vão para o extrato. Mudar um limite não muda seu saldo.</p>"+
      btn("Voltar",()=>dlg.close()).replace("<button",'<button type="button"'),
      change?()=>set(values).then(()=>go(3)):null,"Confirmar alteração");
  }catch(err){alert(err.message);}
});


function exportSummary() {
  let safe = [
    "Pets",
    "Casa",
    "Mercado",
    "Transporte",
    "Delivery",
    "Lazer",
    "Saúde",
    "Educação",
    "Trabalho",
    "Outros",
  ];
  let data = {};
  for (let x of M.done.filter((x) => x.cost)) {
    let k = safe.includes(x.cat)||foldedPT.has(x.cat?.toLowerCase()) ? catPT(x.cat) : "Outros";
    data[k] = (data[k] || 0) + x.cost;
  }
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ periodo: m, consumo_centavos: data }, null, 2)],
      { type: "application/json" },
    ),
  );
  a.download = "amora-" + m + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function dataPage(){
  const help=(title,body,content)=>'<section><div class="sec-head"><h2>'+title+'</h2>'+explain("Sobre "+title.toLowerCase(),body)+'</div>'+content+'</section>';
  const sync=String(D.s.sync||"").split(" · ");
  const when=sync[0].replace(/^Consulta local /,"");
  const details=sync.slice(1).map(s=>"<p>"+E(s.replace("consentimento até","Acesso autorizado até").replace("Última atualização na origem","Última atualização do banco"))+"</p>").join("");
  return "<h1>Configurações</h1>"+
    help("Atualização dos bancos","<p>O Amora busca novidades pela Pluggy a cada 6 horas. O banco pode demorar para enviar uma compra. Atualizar agora busca o que já está disponível.</p>"+details,
      (D.s.demo?"Indisponível na demonstração.":"<p>"+(when?"Última consulta em "+E(when):"Nenhuma consulta concluída.")+"</p>"+btn("Atualizar agora",()=>refresh("sync"))))+
    (D.allowDemo?"":help("Notificações","<p>Você recebe um aviso quando o saldo ou o extrato muda. O aviso não mostra nomes nem valores.</p><p>Se os avisos estiverem bloqueados, permita notificações para este site no navegador e confira a permissão do navegador no celular.</p>",
      '<p id="push-status">'+E(pushStatus)+'</p>'+btn("Verificar permissão",()=>checkNotice(true))+" "+btn("Testar aviso",testNotice)))+
    help("Resumo do mês","<p>O arquivo mostra os gastos por categoria em centavos, sem nomes. O formato JSON serve para abrir os dados em outros programas.</p>",btn("Baixar resumo",exportSummary))+
    help("Acesso ao Amora","<p>Ao sair, você precisará da chave para entrar de novo neste aparelho. Seus dados continuam salvos.</p>",installationButton()+" "+btn("Sair neste aparelho",blockApp));
}

theme(false);
let firstWake = true, refreshBusy = false, reminderBusy = false, hideTime = 0;
let noticeAttempt = false, noticeDismissed = false;
function noticeDeadline(task, ms=12000) {
  let timer;
  return Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("timeout")),ms)})]).finally(()=>clearTimeout(timer));
}
let pushStatus = "Verificando permissão…", pollRefresh;
function showProgress(text, reload=false) {
  const target = $("#auto-status");
  target.hidden = !text;
  target.textContent = text;
  if (reload) {
    const button = document.createElement("button");
    button.textContent = "Ver atualização";
    button.onclick = () => {showProgress("");load()};
    target.append(" ",button);
  }
}
let manualTicket="";
function bankNotice(text,ok=false){
  feedback(text,ok,ok?4000:6500);
}
async function refresh(op="wake") {
  const manual=op==="sync";
  if (!D || D.allowDemo) return;
  if (!navigator.onLine) {
    if (manual||manualTicket) bankNotice("Sem internet. Confira a conexão e tente de novo.");
    manualTicket="";
    showProgress("");
    return;
  }
  if (refreshBusy || (manual && manualTicket)) {
    if (manual) bankNotice("Já estamos consultando o banco. Aguarde um pouco.");
    return;
  }
  refreshBusy=true;
  clearTimeout(pollRefresh);
  try {
    const result=await api(op);
    if (!result.configured) {
      if (manual||manualTicket) bankNotice("Conecte seu banco ao Amora primeiro.");
      manualTicket="";
      showProgress("");
      return;
    }
    if (manual) {
      manualTicket=result.ticket||"";
      if (!manualTicket) bankNotice(result.running?"Já estamos consultando o banco. Aguarde um pouco.":"Não conseguimos iniciar a consulta. Tente novamente.");
    }
    if (manualTicket && result.manual?.ticket===manualTicket) {
      const {error,changed}=result.manual;
      bankNotice(error || (changed?"Dados do banco atualizados.":"Consulta concluída. Nenhuma novidade no banco."),!error);
      manualTicket="";
    } else if (manualTicket && !result.running) {
      bankNotice("A consulta foi interrompida. Tente novamente.");
      manualTicket="";
    }
    if (result.running) {
      showProgress("Buscando novidades do banco…");
      pollRefresh=setTimeout(()=>refresh("progress"),1800);
      return;
    }
    const changed = result.checked !== (D.s.checked||0) || result.attempt !== (D.s.attempt||0);
    if (changed || op==="progress") {
      if (document.querySelector("dialog[open], #sim, #house-split")) {
        showProgress(result.error?"A consulta falhou. Histórico preservado.":"Consulta concluída.",true);
      } else {
        await load();
        showProgress("");
      }
    }
  } catch {
    if (manual||manualTicket) bankNotice("O Amora não respondeu. Confira a conexão e tente novamente.");
    manualTicket="";
    showProgress("A consulta não respondeu. Tente de novo em Dados.");
  } finally {refreshBusy=false;}
}
function noticeStatus(text) {
  pushStatus=text;
  const label=$("#push-status");
  if (label) label.textContent=text;
}
async function testNotice() {
  if (window.Notification?.permission!=="granted") return checkNotice(true);
  try {
    const endpoint=await registerPhone();
    const result=await api("testPush",{endpoint});
    noticeStatus(result.accepted ? "Teste solicitado. Você receberá o mesmo aviso de dados atualizados." : "Aguarde 30 segundos antes de testar de novo.");
  } catch {noticeStatus("Não foi possível enviar o teste. Confira as permissões.");}
}
async function registerPhone() {
  const reg=await Promise.race([navigator.serviceWorker.ready,
    new Promise((_,reject)=>setTimeout(()=>reject(Error()),12000))]);
  let sub=await noticeDeadline(reg.pushManager.getSubscription());
  const expected=D.pushKey;
  if (sub?.options?.applicationServerKey) {
    const old=btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey)))
      .replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
    if (old!==expected) {await noticeDeadline(sub.unsubscribe()); sub=null;}
  }
  if (!sub) {
    const bytes=Uint8Array.from(atob(expected.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
    sub=await noticeDeadline(reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes}));
  }
  const result=await noticeDeadline(api("subscribe",{endpoint:sub.endpoint}));
  noticeStatus(result.status && (result.status<200 || result.status>=300)
    ? "Permissão ativa. O último envio falhou." : "Ativadas neste aparelho");
  return sub.endpoint;
}
function notificationDialog(message="") {
  const blocked=Notification.permission==="denied";
  const dialog=$("#notice");
  $("#notice-message").textContent=message || (blocked
    ? "O navegador bloqueou os avisos. Nas configurações do site no navegador, permita as notificações. Confira também a permissão do Amora no Android e volte aqui."
    : "Receba um aviso quando os lançamentos ou saldos mudarem, mesmo com o app fechado. O aviso não mostra nomes nem valores.");
  $("#enable-notice").textContent=blocked?"Verificar novamente":"Ativar notificações";
  if (!dialog.open) dialog.showModal();
}
async function checkNotice(force=false) {
  if (!D || D.allowDemo || reminderBusy || noticeAttempt || (!force && noticeDismissed)) return;
  if (!D.pushKey || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    noticeStatus("Este navegador não permite avisos aqui.");
    return;
  }
  reminderBusy=true;
  try {
    if (Notification.permission==="granted") {
      await registerPhone();
      $("#notice").close();
      return;
    }
    noticeStatus(Notification.permission==="denied"?"Bloqueadas pelo navegador":"Avisos ainda não ativados");
    if (!force && notice.open) return;
    if (!force && document.querySelector("dialog[open]")) {
      document.querySelector("dialog[open]").addEventListener("close",()=>checkNotice(),{once:true});
    } else notificationDialog();
  } catch {
    noticeStatus("Não conseguimos ativar os avisos. Tente de novo.");
    noticeDismissed=true;
    if (notice.open) notice.close();
  } finally {reminderBusy=false;}
}
const savedNote=document.createElement("aside");
savedNote.id="saved-note";
savedNote.hidden=true;
savedNote.setAttribute("role","status");
document.body.append(savedNote);
const progressBox=document.createElement("aside");
progressBox.id="auto-status";
progressBox.hidden=true;
main.before(progressBox);
const notice=document.createElement("dialog");
notice.id="notice";
notice.innerHTML='<img src="/amora-glass-192.png" alt="" width="64" height="64" style="border-radius:20px"><h2>Quer receber avisos?</h2><p id="notice-message"></p><button class="primary" id="enable-notice">Ativar notificações</button><button id="notice-later">Agora não</button>';
notice.setAttribute("aria-label","Notificações do Amora");
document.body.append(notice);
$("#notice-later").onclick=()=>{noticeDismissed=true;notice.close();};
notice.addEventListener("cancel",()=>{noticeDismissed=true;});
$("#enable-notice").onclick=async ()=>{
  if (noticeAttempt) return;
  noticeAttempt=true;
  noticeDismissed=true;
  notice.close();
  noticeStatus("Aguardando resposta do navegador…");
  try {
    const result=Notification.permission==="default"
      ? await noticeDeadline(Notification.requestPermission(),20000)
      : Notification.permission;
    if (result==="granted") await registerPhone();
    else noticeStatus("Notificações não ativadas. Você pode tentar novamente em Dados.");
  } catch {
    noticeStatus("Não foi possível ativar os avisos. Tente de novo ou use outro navegador.");
  } finally {noticeAttempt=false;}
};
document.addEventListener("visibilitychange",()=>{
  if (document.hidden) hideTime=Date.now();
  else if (D) {
    refresh();
    if (Date.now()-hideTime>60000 && !notice.open) checkNotice();
  }
});
window.addEventListener("online",()=>refresh());
navigator.serviceWorker?.addEventListener("message",event=>{
  if (event.data?.type==="amora-update") refresh("progress");
});

window.addEventListener("online",()=>{ if(!locked && !$("#connection").hidden) restore(); });
window.addEventListener("pageshow",e=>{
  if(e.persisted && localStorage.getItem("amora-device")!==device) location.reload();
});
if (token || device) restore();
else loginForm();

let advancedExtendedMatching=false;
let advancedSection="overview";
let advancedMode="central", advancedHorizon=4, advancedRequest=0, advancedScenario="";
let advancedSimMode="can_i_spend";
let houseDraft=null;
function advancedPlanning(){
  return planningTabs()+sec("Planejamento financeiro",btn("Voltar às metas",()=>go(3))+
    '<div id="advanced-content" aria-live="polite">Carregando planejamento…</div>');
}
function salaryReasonPT(reason){
  return ({
    user_variable_mode:"Você marcou que sua renda é variável. Nenhuma entrada entra como salário garantido.",
    only_one_month:"Só encontramos 1 mês de salário até agora. Com 2 meses confirmamos o valor fixo.",
    irregular_amounts:"Os valores recebidos variam muito entre meses; por isso não assumimos salário fixo.",
    ambiguous_pix:"Há Pix recorrentes parecidos sem padrão único. Você pode conferir nos detalhes.",
    no_history:"Sem salário fixo detectado no banco."
  })[reason]||"Sem salário fixo detectado no banco.";
}
function pctLabel(part,base){
  if(part==null||!base||base<=0)return "";
  return ((part*100)/base).toFixed(0)+"% do salário";
}
async function saveIncomeRules(nextRules){
  try{
    await api("set",{values:{"income:rules":nextRules}});
    if(nextRules)D.s["income:rules"]=nextRules;
    else delete D.s["income:rules"];
    dlg.close();
    feedback("Preferência de renda salva");
    await loadAdvanced();
  }catch(err){alert(err.message);}
}
function openIncomeModal(incProf){
  const curRules=D.s["income:rules"]||{mode:"auto",sources:{}};
  const setMode=mode=>saveIncomeRules({mode,sources:{...(curRules.sources||{})}});
  const tagSource=(sourceKey,tag)=>{
    const sources={...(curRules.sources||{})};
    if(tag)sources[sourceKey]=tag;else delete sources[sourceKey];
    return saveIncomeRules({mode:curRules.mode||"auto",sources});
  };
  const sal=incProf.fixed;
  const fixedHtml=sal
    ? '<article class="plan-piece"><strong>'+(sal.explicit?"Salário fixo (folha do banco)":"Possível renda fixa (Pix)")+'</strong>'+
        row("Valor usado na projeção",money(sal.wage))+
        row("Dia habitual",String(sal.day))+
        row("Últimas datas",E(sal.dates.map(isoDateBR).join(" · ")))+
        (!sal.explicit&&sal.sourceKey
          ? '<p class="advanced-note">Esse Pix cai todo mês com valor parecido. Se for ajuda ou reembolso, toque abaixo para não contar como salário.</p>'+
            btn("Não é salário (é ajuda / reembolso)",()=>tagSource(sal.sourceKey,"help"))
          : '')+
      '</article>'
    : '<article class="plan-piece"><strong>Sem salário fixo ativo</strong><p class="advanced-note">'+E(salaryReasonPT(incProf.fixedReason))+'</p></article>';

  const modeToggle='<div class="goal-actions">'+
    (incProf.mode==="variable"
      ? btn("Voltar à detecção automática",()=>setMode("auto"),"primary")
      : btn("Minha renda é variável (sem salário fixo)",()=>setMode("variable")))+
    '</div>';

  const freqHtml=incProf.frequentSources.length
    ? '<h4>Entradas frequentes fora do salário</h4><p class="advanced-note">Aparecem em 2 ou mais meses, mas com valores ou datas variáveis. Não entram como salário garantido.</p>'+
      incProf.frequentSources.map(s=>
        '<article class="plan-piece">'+
          row(E(s.label),'Média '+money(s.avgMonthly)+'/mês')+
          '<p class="advanced-note">Em '+s.monthsCount+' de '+incProf.monthsAnalyzed+' meses · faixa de '+money(s.minMonthly)+' a '+money(s.maxMonthly)+'</p>'+
          '<div class="goal-actions">'+
            (s.userTag==="help"
              ? btn("Desfazer marcação",()=>tagSource(s.sourceKey,null))
              : btn("Marcar como ajuda / extra",()=>tagSource(s.sourceKey,"help")))+
          '</div></article>'
      ).join("")
    : '';

  const extraItems=[
    ...(incProf.extraordinary||[]).map(e=>({label:e.label,detail:isoDateBR(e.date)+" · folha extra / 13º",amount:e.amount,sourceKey:null})),
    ...incProf.occasionalSources.map(s=>({label:s.label,detail:s.monthsCount===1?"Entrada pontual no histórico":s.monthsCount+" meses · marcado como ajuda",amount:s.avgMonthly,sourceKey:s.sourceKey,userTag:s.userTag}))
  ];
  const occHtml=extraItems.length
    ? '<h4>Ajudas, bicos e entradas pontuais</h4>'+
      extraItems.map(x=>
        '<article class="plan-piece">'+
          row(E(x.label),money(x.amount))+
          '<p class="advanced-note">'+E(x.detail)+'</p>'+
          (x.sourceKey&&x.userTag==="help"?btn("Voltar para detecção automática",()=>tagSource(x.sourceKey,null)):"")+
        '</article>'
      ).join("")
    : '';

  modal("Suas entradas",
    helpText([
      ["Salário fixo","Entra automaticamente na projeção dos próximos meses."],
      ["Entradas variáveis ou bicos","Mostramos a média e a faixa só como referência. Nunca contamos como dinheiro garantido."],
      ["Ajudas e extras","Pix da família, reembolsos, 13º e bicos isolados ficam separados para não enganar seu orçamento."]
    ])+
    fixedHtml+modeToggle+
    (incProf.variableActiveMonths>0
      ? '<article class="plan-piece"><strong>Resumo das entradas variáveis</strong>'+
          row("Média mensal ("+incProf.monthsAnalyzed+" meses)",money(incProf.variableAvgMonthly))+
          row("Faixa nos meses com entrada",money(incProf.variableMinMonthly)+' a '+money(incProf.variableMaxMonthly))+
        '</article>'
      : '')+
    freqHtml+occHtml);
}
function openBudgetModal(budget,incProf){
  const sal=incProf.fixed?.wage??null;
  const extraHouse=(budget.houseSplit?.items||[]).filter(sp=>!budget.debitItems.some(d=>d.key===sp.key));
  const debitCount=budget.debitItems.length+extraHouse.length;
  const debitDetails=debitCount
    ? budget.debitItems.map(d=>{
        const sp=budget.houseSplit?.items?.find(x=>x.key===d.key);
        const valShow=sp?sp.personal:d.avgAmount;
        const tag=sp?(sp.mode==="already_partial"?" · só sua parte":" · com rateio"):"";
        return row(E(d.label)+'<small class="sub-meta"> · '+E(catPT(d.cat))+(d.typicalDay?' · dia '+d.typicalDay:'')+E(tag)+'</small>',money(valShow));
      }).join("")+extraHouse.map(sp=>
        row(E(sp.label)+'<small class="sub-meta"> · Conta da casa (rateio)</small>',money(sp.personal))
      ).join("")
    : '<p class="advanced-note">Nenhuma conta fixa recorrente detectada no débito.</p>';
  const subDetails=budget.creditFixedItems.length
    ? budget.creditFixedItems.map(s=>row(E(s.label)+'<small class="sub-meta"> · '+s.monthsCount+' meses</small>',money(s.avgAmount))).join("")
    : '<p class="advanced-note">Nenhuma assinatura fixa identificada.</p>';
  const varDetails=budget.variableCategories.length
    ? budget.variableCategories.map(v=>row(E(catPT(v.cat))+'<small class="sub-meta"> · de '+money(v.minMonthly)+' a '+money(v.maxMonthly)+'</small>',money(v.avgMonthly))).join("")
    : '<p class="advanced-note">Sem histórico variável suficiente.</p>';
  const instDetails=budget.activeInstallments.length
    ? budget.activeInstallments.map(x=>row(E(x.purchaseName)+'<small class="sub-meta"> · '+E(x.currentPart)+' · termina '+E(advancedMonthLabel(x.lastMonth))+'</small>',money(x.monthlyCost))).join("")
    : '<p class="advanced-note">Nenhuma parcela ativa no cartão.</p>';
  modal("De onde vem o gasto médio",
    '<p class="advanced-note">Média automática dos últimos '+budget.monthsAnalyzed+(budget.monthsAnalyzed===1?" mês fechado":" meses fechados")+(budget.houseSplit?' já considerando seu rateio salvo':"")+'.</p>'+
    '<article class="plan-piece">'+
      row("Contas fixas e débito",money(budget.debitSubtotal))+
      row("Assinaturas no cartão",money(budget.creditFixedSubtotal))+
      row("Gastos do dia a dia (média)",money(budget.variableSubtotal))+
      row("Parcelas ativas no cartão",money(budget.installmentsSubtotal))+
      '<div class="advanced-subtotal">'+
        row("Total com parcelas",money(budget.totalWithInstallments)+(sal?' <small class="sub-meta">('+E(pctLabel(budget.totalWithInstallments,sal))+')</small>':''))+
        row("Total sem parcelas",money(budget.totalWithoutInstallments)+(sal?' <small class="sub-meta">('+E(pctLabel(budget.totalWithoutInstallments,sal))+')</small>':''))+
      '</div>'+
    '</article>'+
    '<details class="advanced-range"><summary>Contas fixas e débito ('+debitCount+')</summary>'+debitDetails+'</details>'+
    '<details class="advanced-range"><summary>Assinaturas no cartão ('+budget.creditFixedItems.length+')</summary>'+subDetails+'</details>'+
    '<details class="advanced-range"><summary>Dia a dia variável ('+budget.variableCategories.length+')</summary>'+varDetails+'</details>'+
    '<details class="advanced-range"><summary>Parcelas ativas ('+budget.activeInstallments.length+')</summary>'+instDetails+'</details>');
}
function openInsightsModal(insights){
  const parts=[];
  if(insights.installmentRelief.length){
    parts.push('<article class="plan-piece"><strong>Parcelas que terminam em breve</strong>'+
      insights.installmentRelief.map(r=>
        '<details class="advanced-range"><summary>A partir de '+E(advancedMonthLabel(r.reliefMonth))+' · <b>+'+money(r.totalRelief)+'/mês</b></summary>'+
        r.items.map(it=>row(E(it.purchaseName)+' · '+E(it.part+'/'+it.totalParts),money(it.amount))).join("")+
        '</details>'
      ).join("")+'<p class="advanced-note">Esse valor deixa de vir na fatura no mês seguinte à última parcela.</p></article>');
  }
  if(insights.extraReserve){
    const er=insights.extraReserve;
    parts.push('<article class="plan-piece"><strong>Reserva sugerida de entrada extra</strong>'+
      row("Entrada extra recente",money(er.extraAmount))+
      row("Guardar para "+E(advancedMonthLabel(er.nextMonth)),money(er.coverDeficit))+
      row("Livre da entrada extra",money(er.remainingExtra))+
      '</article>');
  }
  if(insights.cardPressure){
    const cp=insights.cardPressure;
    parts.push('<article class="plan-piece"><strong>Atenção no cartão · '+E(advancedMonthLabel(cp.month))+'</strong>'+
      row(E(accountPT(cp.account)),money(cp.projectedBill))+
      '<p class="advanced-note">A fatura prevista está acima da sua média habitual. Vale conferir antes de parcelar novas compras.</p></article>');
  }
  if(insights.savingsOpportunities.length||insights.splitSavings>0){
    parts.push('<article class="plan-piece"><strong>Onde dá para economizar</strong>'+
      (insights.splitSavings>0?row("Rateio da casa salvo vs 50/50","+"+money(insights.splitSavings)+"/mês"):"")+
      insights.savingsOpportunities.map(o=>
        '<div class="opp-item">'+row(E(o.kind==="subscriptions"?"Assinaturas ("+o.count+")":catPT(o.cat)),'Média '+money(o.avgMonthly)+'/mês')+
        '<p class="advanced-note">Economia possível: '+money(o.lowSave)+' a '+money(o.highSave)+'/mês. '+E(o.hint)+'</p></div>'
      ).join("")+'</article>');
  }
  modal("Alívio e dicas",parts.length?parts.join(""):'<p class="advanced-note">Tudo tranquilo por aqui. Assim que houver parcelas encerrando ou sugestões claras no histórico, elas aparecem aqui.</p>');
}
function renderSummaryDeck(currentView,result,budget,incProf,insights){
  const sal=incProf.fixed;
  const extraTotal=(incProf.extraordinary||[]).reduce((a,x)=>a+x.amount,0);
  const bal=currentView.cash.balance;
  const firstRelief=insights.installmentRelief[0]||null;

  // Slide 1: Entradas (clear distinction: fixed salary vs possible Pix vs variable/help)
  const slide1Head=helpHead("Suas entradas",[
    ["Salário fixo","Valor regular identificado no banco. Só ele entra automaticamente na projeção dos próximos meses."],
    ["Entradas variáveis","Bicos, vendas ou valores quebrados que mudam todo mês. Mostramos a média só como referência."],
    ["Ajudas e extras","Transferências da família, reembolsos e 13º ficam separados. Toque em Ver entradas para ajustar com 1 toque."]]);
  let slide1Main="";
  if(sal){
    slide1Main='<div class="advanced-balance"><span>'+(sal.explicit?"Salário fixo identificado":"Possível renda fixa (Pix)")+'</span><b>'+money(sal.wage)+'</b></div>'+
      row("Dia habitual","Dia "+sal.day)+
      (incProf.variableActiveMonths>0?row("Outras entradas (média)",money(incProf.variableAvgMonthly)+"/mês"):"")+
      (extraTotal>0?row("Extras recentes (13º/bônus)",money(extraTotal)):"")+
      (!sal.explicit?'<p class="advanced-note">Confirme nos detalhes se esse Pix é salário ou ajuda.</p>':"");
  }else if(incProf.variableActiveMonths>0){
    slide1Main='<div class="advanced-balance"><span>Entradas variáveis (média mensal)</span><b>'+money(incProf.variableAvgMonthly)+'</b></div>'+
      row("Faixa por mês",money(incProf.variableMinMonthly)+" a "+money(incProf.variableMaxMonthly))+
      '<p class="advanced-note">Valores variam por mês — não entram como salário garantido.</p>';
  }else{
    slide1Main='<p class="advanced-note">'+E(salaryReasonPT(incProf.fixedReason))+'</p>';
  }
  const slide1='<div class="pay-slide"><article class="deck-card summary-slide"><div class="deck-card-head"><span class="deck-part">1 / 3 · Entradas</span></div>'+
    slide1Head+slide1Main+btn("Ver entradas e ajustar",()=>openIncomeModal(incProf))+'</article></div>';

  // Slide 2: Gasto médio do mês (clean, zero raw percentages on the face)
  const slide2Head=helpHead("Gasto médio do mês",[
    ["Como calculamos","Usamos apenas meses fechados anteriores do banco para mostrar quanto você costuma gastar por mês."],
    ["Com e sem parcelas","Separamos as compras parceladas para você ver seu custo real quando elas acabarem."],
    ["Ver detalhes","Toque no botão abaixo para ver contas fixas, assinaturas, dia a dia e parcelas separadamente."]]);
  const slide2Main=budget.monthsAnalyzed||budget.activeInstallments.length
    ? '<div class="advanced-balance"><span>Custo médio mensal</span><b>'+money(budget.totalWithInstallments)+'</b></div>'+
      row("Sem parcelas do cartão",money(budget.totalWithoutInstallments))+
      (budget.freeWithInstallments!=null
        ? row(budget.freeWithInstallments<0?"Costuma faltar no mês":"Costuma sobrar no mês",money(Math.abs(budget.freeWithInstallments)))
        : row("Parcelas ativas hoje",money(budget.installmentsSubtotal)))
    : '<p class="advanced-note">Assim que houver meses fechados sincronizados, seu gasto médio aparece aqui.</p>';
  const slide2='<div class="pay-slide"><article class="deck-card summary-slide"><div class="deck-card-head"><span class="deck-part">2 / 3 · Gastos</span></div>'+
    slide2Head+slide2Main+btn("Ver detalhes dos gastos",()=>openBudgetModal(budget,incProf))+'</article></div>';

  // Slide 3: Caixa de hoje e alívio próximo
  const slide3Head=helpHead("Caixa e alívio",[
    ["Saldo livre hoje","Quanto está disponível agora na sua conta corrente."],
    ["Alívio de parcelas","Mostra quanto volta a ficar livre por mês quando suas compras parceladas terminarem."],
    ["Dicas","Toque em Ver alívio e dicas para ver onde dá para economizar com base no seu histórico."]]);
  const slide3Main='<div class="advanced-balance"><span>Saldo livre em conta</span><b>'+(bal==null?"A conferir":money(bal))+'</b></div>'+
    (result.periods[0]?row("Previsão fim de "+E(advancedMonthLabel(result.periods[0].key)),money(result.periods[0].closingCash)):"")+
    (firstRelief
      ? row("Alívio a partir de "+E(advancedMonthLabel(firstRelief.reliefMonth)),"+"+money(firstRelief.totalRelief)+"/mês")
      : (result.periods[1]?row("Previsão fim de "+E(advancedMonthLabel(result.periods[1].key)),money(result.periods[1].closingCash)):""));
  const slide3='<div class="pay-slide"><article class="deck-card summary-slide"><div class="deck-card-head"><span class="deck-part">3 / 3 · Caixa</span></div>'+
    slide3Head+slide3Main+btn("Ver alívio e dicas",()=>openInsightsModal(insights))+'</article></div>';

  return '<div id="planning-summary-deck" class="summary-deck"><div class="pay-track" tabindex="0" aria-label="Resumo do planejamento">'+
    slide1+slide2+slide3+'</div>'+
    '<div class="pay-dots">'+
      [["Entradas",true],["Gasto médio",false],["Caixa e alívio",false]].map(([lbl,on])=>
        '<button type="button" aria-label="'+lbl+'" aria-pressed="'+on+'"></button>'
      ).join("")+
    '</div><p class="deck-hint">Deslize para ver Entradas · Gastos · Caixa</p></div>';
}
function renderSimulatorCard(budget,assistantCtx){
  const topMerchant=budget.frequentMerchants[0]||null;
  const baseTicket=topMerchant?Math.max(500,Math.round(topMerchant.avgTicket/500)*500):2500;
  const t1=Math.max(500,Math.round((baseTicket*0.8)/500)*500);
  const t2=baseTicket;
  const t3=Math.max(t2+500,Math.round((baseTicket*1.25)/500)*500);
  const todayDay=Number(D.today.slice(-2));
  const remVisits=topMerchant?Math.max(1,Math.round(topMerchant.avgVisitsPerMonth*Math.max(0.15,(30-todayDay)/30))):8;
  const nextVisits=topMerchant?topMerchant.avgVisitsPerMonth:20;
  return '<article class="plan-piece" id="advanced-sim">'+
    helpHead("Simulador rápido",[
      ["Sem mexer no extrato","É só um teste rápido para ajudar na decisão. Nada fica salvo nem altera seu banco."],
      ["Posso gastar?","Veja se uma compra à vista ou parcelada cabe sem deixar seu saldo negativo."],
      ["Gasto frequente","Teste pequenos gastos repetidos (café, padaria, Uber) no resto do mês e no próximo."],
      ["Recebi extra","Simule receber um bico, ajuda ou 13º e veja quanto sobra ou convém guardar."]])+
    '<div class="sim-tabs">'+
      [["can_i_spend","Posso gastar?"],["frequent_expense","Gasto frequente"],["extra_income","Recebi extra"]].map(([id,label])=>
        '<button type="button" class="'+(advancedSimMode===id?"primary":"")+'" data-sim-mode="'+id+'">'+label+'</button>'
      ).join("")+
    '</div>'+
    '<div data-sim-panel="can_i_spend"'+(advancedSimMode==="can_i_spend"?"":" hidden")+'>'+
      '<div class="sim-grid-2">'+
        num("simAmount","Valor (R$)",15000)+
        sel("simMethod","Pagamento",[["debit","Débito / Pix"],["credit","Cartão"]],"debit")+
      '</div>'+
      '<div id="sim-inst-wrap" hidden>'+field("simInstallments","Parcelas (1 a 24)","1",'type="number" min="1" max="24"')+'</div>'+
    '</div>'+
    '<div data-sim-panel="frequent_expense"'+(advancedSimMode==="frequent_expense"?"":" hidden")+'>'+
      (budget.frequentMerchants.length
        ? '<div class="sim-chips">'+budget.frequentMerchants.slice(0,3).map((fm,idx)=>
            '<button type="button" class="sim-chip" data-fm-idx="'+idx+'">'+E(fm.label)+' · '+money(fm.avgTicket)+'</button>'
          ).join("")+'</div>'
        : '')+
      field("simFreqLabel","Qual gasto?",topMerchant?.label||"Café / padaria / Uber",'maxlength="60"')+
      '<div class="sim-grid-2">'+
        field("simRemVisits","Idas neste mês",String(remVisits),'type="number" min="0" max="60"')+
        field("simNextVisits","Idas próximo mês",String(nextVisits),'type="number" min="0" max="120"')+
      '</div>'+
      '<div class="sim-grid-3">'+
        num("simT1","Valor 1",t1)+
        num("simT2","Valor 2",t2)+
        num("simT3","Valor 3",t3)+
      '</div>'+
    '</div>'+
    '<div data-sim-panel="extra_income"'+(advancedSimMode==="extra_income"?"":" hidden")+'>'+
      '<div class="sim-grid-2">'+
        num("simExtraAmount","Valor extra (R$)",50000)+
        num("simDeduct","Gasto opcional (R$)",0)+
      '</div>'+
      check("simAlreadyIn","Esse valor já caiu na conta",false)+
    '</div>'+
    '<div id="advanced-sim-out" class="sim-output" aria-live="polite"></div>'+
  '</article>';
}
function bindSimulator(budget,assistantCtx){
  const root=$("#advanced-sim");
  if(!root)return;
  const out=$("#advanced-sim-out");
  const parsePos=selStr=>{
    const raw=root.querySelector(selStr)?.value||"";
    if(!raw.trim())return 0;
    try{return Math.max(0,pos(raw)||0);}catch{return 0;}
  };
  const renderOut=()=>{
    if(advancedSimMode==="can_i_spend"){
      const amount=parsePos('[name="simAmount"]');
      const method=root.querySelector('[name="simMethod"]').value;
      const instWrap=root.querySelector("#sim-inst-wrap");
      instWrap.hidden=method!=="credit";
      const installments=method==="credit"?Math.max(1,Math.min(24,Number(root.querySelector('[name="simInstallments"]').value)||1)):1;
      const ans=AmoraPlanning.evaluateQuickQuestion({kind:"can_i_spend",amount,method,installments},assistantCtx);
      const badge=ans.verdict==="ok"?"Cabe no plano":ans.verdict==="tight"?"Fica apertado":ans.verdict==="shortfall"?"Pode faltar saldo":"Saldo a conferir";
      out.innerHTML='<div class="sim-verdict is-'+ans.verdict+'"><strong>'+E(badge)+'</strong><p>'+E(ans.answerSummary)+'</p></div>'+
        row("Menor saldo após compra",money(ans.numbers.newMinCash))+
        (ans.impactByMonth?.length?'<button type="button" id="sim-impact-btn">Ver impacto mês a mês</button>':"");
      const impBtn=out.querySelector("#sim-impact-btn");
      if(impBtn)impBtn.onclick=()=>modal("Impacto mês a mês",
        ans.impactByMonth.map(p=>row(E(advancedMonthLabel(p.key))+(p.delta?' ('+money(p.delta)+')':''),money(p.closingCash))).join("")+
        (ans.caveats?.length?'<p class="advanced-note">'+E(ans.caveats.join(" "))+'</p>':""));
      return;
    }
    if(advancedSimMode==="frequent_expense"){
      const label=root.querySelector('[name="simFreqLabel"]').value.trim()||"Gasto frequente";
      const rem=Math.max(0,Math.min(60,Number(root.querySelector('[name="simRemVisits"]').value)||0));
      const next=Math.max(0,Math.min(120,Number(root.querySelector('[name="simNextVisits"]').value)||0));
      const tickets=[parsePos('[name="simT1"]'),parsePos('[name="simT2"]'),parsePos('[name="simT3"]')].filter(n=>n>0);
      if(!tickets.length){out.innerHTML='<p class="advanced-note">Informe pelo menos um valor por ida.</p>';return;}
      const ans=AmoraPlanning.evaluateQuickQuestion({kind:"frequent_expense",label,remainingVisitsThisMonth:rem,monthlyVisitsNext:next,ticketOptions:tickets},assistantCtx);
      const tiers=ans.numbers.tiers||[];
      const m0=assistantCtx.periods[0]?advancedMonthLabel(assistantCtx.periods[0].key):"Mês atual";
      const m1=assistantCtx.periods[1]?advancedMonthLabel(assistantCtx.periods[1].key):"Próximo mês";
      out.innerHTML='<div class="sim-tiers">'+tiers.map(t=>
        '<div class="sim-tier"><strong>'+money(t.ticket)+'/ida</strong>'+
        row("Custo 2 meses",money(t.totalCost2Months))+
        row("Fim de "+E(m0),money(t.closingMonth0))+
        (assistantCtx.periods[1]?row("Fim de "+E(m1),money(t.closingMonth1)):"")+
        '</div>'
      ).join("")+'</div>';
      return;
    }
    if(advancedSimMode==="extra_income"){
      const extraAmount=parsePos('[name="simExtraAmount"]');
      const alreadyInBalance=!!root.querySelector('[name="simAlreadyIn"]').checked;
      const deductPurchase=parsePos('[name="simDeduct"]');
      const ans=AmoraPlanning.evaluateQuickQuestion({kind:"extra_income",extraAmount,alreadyInBalance,deductPurchase},assistantCtx);
      const badge=ans.verdict==="ok"?"Saldo positivo":ans.verdict==="tight"?"Fica apertado":ans.verdict==="shortfall"?"Ainda falta margem":"Saldo a conferir";
      out.innerHTML='<div class="sim-verdict is-'+ans.verdict+'"><strong>'+E(badge)+'</strong><p>'+E(ans.answerSummary)+'</p></div>'+
        row("Reserva sugerida",money(ans.numbers.reserveNeeded))+
        row("Saldo final previsto",money(ans.numbers.consolidatedClosing));
    }
  };
  root.querySelectorAll("[data-sim-mode]").forEach(b=>b.onclick=()=>{
    advancedSimMode=b.dataset.simMode;
    root.querySelectorAll("[data-sim-mode]").forEach(x=>x.classList.toggle("primary",x.dataset.simMode===advancedSimMode));
    root.querySelectorAll("[data-sim-panel]").forEach(p=>p.hidden=p.dataset.simPanel!==advancedSimMode);
    renderOut();
  });
  root.querySelectorAll("[data-fm-idx]").forEach(b=>b.onclick=()=>{
    const fm=budget.frequentMerchants[Number(b.dataset.fmIdx)];
    if(!fm)return;
    const base=Math.max(500,Math.round(fm.avgTicket/500)*500);
    root.querySelector('[name="simFreqLabel"]').value=fm.label;
    root.querySelector('[name="simNextVisits"]').value=String(fm.avgVisitsPerMonth);
    root.querySelector('[name="simT1"]').value=val(Math.max(500,Math.round((base*0.8)/500)*500));
    root.querySelector('[name="simT2"]').value=val(base);
    root.querySelector('[name="simT3"]').value=val(Math.max(base+500,Math.round((base*1.25)/500)*500));
    renderOut();
  });
  root.querySelectorAll("input,select").forEach(el=>{
    el.addEventListener("input",renderOut);
    el.addEventListener("change",renderOut);
  });
  renderOut();
}
function initHouseDraft(budget,state){
  const savedCfg=D.s["split:house"]||null;
  const overrides={};
  for(const [k,v] of Object.entries(savedCfg?.overrides||{}))overrides[k]={...v};
  const extraItems=(savedCfg?.extraItems||[]).map(x=>({...x}));
  houseDraft={
    mode:savedCfg?.mode||"equal",
    selfBps:savedCfg?.selfBps??5000,
    payer:savedCfg?.payer||"self",
    otherLabel:savedCfg?.otherLabel||"Outra pessoa",
    otherIncome:savedCfg?.otherIncome??null,
    selfIncomeEstimate:savedCfg?.selfIncomeEstimate??null,
    overrides,
    extraItems,
    saved:!!savedCfg
  };
}
function openHouseItemsModal(budget,state,onChanged){
  const renderModalBody=()=>{
    const items=AmoraPlanning.buildHouseholdItems(budget.debitItems,D,state,houseDraft);
    const listHtml=items.length
      ? items.map((it,idx)=>
        '<div class="house-item">'+
          '<div class="house-item-head">'+
            '<label class="house-check"><input type="checkbox" data-mhi-inc="'+idx+'"'+(it.included?" checked":"")+'> <span>'+E(it.label)+'</span></label>'+
            '<b>'+money(it.amount)+'</b>'+
          '</div>'+
          '<div class="house-item-opts">'+
            '<select aria-label="Tipo de valor de '+E(it.label)+'" data-mhi-mode="'+idx+'">'+
              '<option value="full"'+(it.mode==="full"?" selected":"")+'>Valor integral</option>'+
              '<option value="already_partial"'+(it.mode==="already_partial"?" selected":"")+'>Já pago só minha parte</option>'+
            '</select>'+
            '<select aria-label="Quem paga '+E(it.label)+'" data-mhi-payer="'+idx+'"'+(it.mode==="already_partial"?" disabled":"")+'>'+
              '<option value="self"'+(it.payer==="self"?" selected":"")+'>Eu pago</option>'+
              '<option value="other"'+(it.payer==="other"?" selected":"")+'>'+E(houseDraft.otherLabel)+' paga</option>'+
            '</select>'+
            (it.source==="manual"?'<button type="button" class="link" data-mhi-remove="'+E(it.id)+'">Remover</button>':"")+
          '</div>'+
        '</div>'
      ).join("")
      : '<p class="advanced-note">Nenhuma conta fixa da casa foi detectada no débito. Toque abaixo para adicionar.</p>';
    modal("Contas da casa",
      '<p class="advanced-note">Marque o que entra no rateio. Se o valor no extrato já for só a sua metade, escolha "Já pago só minha parte".</p>'+
      listHtml+
      '<div class="goal-actions">'+
        '<button type="button" id="modal-house-add">+ Adicionar conta da casa</button>'+
        '<button type="button" class="primary" id="modal-house-done">Concluir</button>'+
      '</div>');
    dlg.querySelectorAll("[data-mhi-inc]").forEach(cb=>cb.onchange=()=>{
      const it=items[Number(cb.dataset.mhiInc)];
      if(!it)return;
      houseDraft.overrides[it.key]={...(houseDraft.overrides[it.key]||{}),included:cb.checked};
      onChanged();
    });
    dlg.querySelectorAll("[data-mhi-mode]").forEach(sl=>sl.onchange=()=>{
      const idx=Number(sl.dataset.mhiMode), it=items[idx];
      if(!it)return;
      houseDraft.overrides[it.key]={...(houseDraft.overrides[it.key]||{}),mode:sl.value};
      const payerSel=dlg.querySelector('[data-mhi-payer="'+idx+'"]');
      if(payerSel)payerSel.disabled=sl.value==="already_partial";
      onChanged();
    });
    dlg.querySelectorAll("[data-mhi-payer]").forEach(sl=>sl.onchange=()=>{
      const it=items[Number(sl.dataset.mhiPayer)];
      if(!it)return;
      houseDraft.overrides[it.key]={...(houseDraft.overrides[it.key]||{}),payer:sl.value};
      onChanged();
    });
    dlg.querySelectorAll("[data-mhi-remove]").forEach(b=>b.onclick=()=>{
      const rid=b.dataset.mhiRemove;
      houseDraft.extraItems=houseDraft.extraItems.filter(x=>x.id!==rid);
      delete houseDraft.overrides["extra:"+rid];
      onChanged();
      renderModalBody();
    });
    const addB=dlg.querySelector("#modal-house-add");
    if(addB)addB.onclick=()=>{
      modal("Adicionar conta da casa",
        field("label","Nome da conta","","required maxlength=80")+
        num("amount","Valor mensal (R$)",null,"required")+
        sel("mode","Tipo de valor",[["full","Valor integral"],["already_partial","Já pago só minha parte"]],"full")+
        sel("payer","Quem paga?",[["self","Eu pago"],["other",(houseDraft.otherLabel||"Outra pessoa")+" paga"]],"self"),
        async f=>{
          try{
            const label=f.label.trim();
            if(!label)throw Error("Informe o nome da conta.");
            if(houseDraft.extraItems.length>=30)throw Error("Limite de 30 contas adicionais atingido.");
            const amount=pos(f.amount);
            if(!amount)throw Error("Informe um valor positivo.");
            const id=crypto.randomUUID().replaceAll("-","").slice(0,16);
            houseDraft.extraItems.push({id,label:label.slice(0,80),amount,mode:f.mode,payer:f.payer});
            onChanged();
            renderModalBody();
          }catch(err){alert(err.message);}
        },"Adicionar");
    };
    const doneB=dlg.querySelector("#modal-house-done");
    if(doneB)doneB.onclick=()=>dlg.close();
  };
  renderModalBody();
}
function openHouseCompareModal(prev){
  const cards=[prev.models.equal,prev.models.proportional,prev.mode==="custom"?prev.models.selected:null].filter(Boolean);
  const compareHtml='<div class="house-compare">'+cards.map(m=>
    '<div class="house-col'+(m.bps===prev.targetSelfBps?' is-active':'')+'">'+
      '<strong>'+E(m.label)+'</strong>'+
      row("Sua parte",money(m.selfTotal)+(m.selfPctOfIncome!=null?' ('+String(m.selfPctOfIncome).replace(".",",")+'% da renda)':''))+
      row(E(prev.otherLabel),m.hasPartialUnknown?"Parcial · ver contas":money(m.otherTotal)+(m.otherPctOfIncome!=null?' ('+String(m.otherPctOfIncome).replace(".",",")+'% da renda)':''))+
      (m.otherFreeBalance!=null?row("Sobra de "+E(prev.otherLabel),money(m.otherFreeBalance)):"")+
      (m.savingsVs50!==0?row(m.savingsVs50>0?"Sua economia vs 50/50":"Diferença vs 50/50",(m.savingsVs50>0?"+":"−")+money(Math.abs(m.savingsVs50))+"/mês"):"")+
    '</div>'
  ).join("")+'</div>';
  const itemsHtml=prev.items.length
    ? '<h4>Conta a conta</h4>'+prev.items.map(it=>
        '<div class="opp-item">'+
          row(E(it.label),money(it.personal)+' <small class="sub-meta">(sua parte)</small>')+
          '<p class="advanced-note">'+E(it.note)+(it.otherPart!=null?' · '+E(prev.otherLabel)+': '+money(it.otherPart):'')+'</p>'+
        '</div>'
      ).join("")
    : '';
  modal("Comparação do rateio",compareHtml+itemsHtml);
}
function renderHouseholdSplitSection(budget,state){
  if(!houseDraft)initHouseDraft(budget,state);
  const detectedSalary=budget.salaryBase;
  return '<article class="plan-piece" id="house-split">'+
    helpHead("Rateio da casa",[
      ["Simples e sem formulários","As contas recorrentes vêm do banco. Toque em Escolher contas para marcar ou incluir novas."],
      ["Já pago só minha parte","Se o valor no seu extrato já é só a sua parte, marque essa opção para nunca dividir duas vezes."],
      ["Proporcional à renda","Divide de forma justa usando seu salário e a renda informada da outra pessoa."],
      ["Salvar regra","Teste livremente. O plano só muda quando você tocar em Salvar regra de rateio."]])+
    '<div class="house-modes">'+
      [["equal","Igual 50/50"],["proportional","Proporcional"],["custom","Personalizado"]].map(([id,label])=>
        '<button type="button" class="'+(houseDraft.mode===id?"primary":"")+'" data-house-mode="'+id+'">'+label+'</button>'
      ).join("")+
    '</div>'+
    '<div id="house-slider-box"'+(houseDraft.mode==="custom"?"":" hidden")+'>'+
      '<label>Sua parte: <b id="house-pct-label">'+(houseDraft.selfBps/100).toFixed(1).replace(".",",")+'%</b> · '+E(houseDraft.otherLabel)+': <b id="house-other-pct">'+((10000-houseDraft.selfBps)/100).toFixed(1).replace(".",",")+'%</b>'+
      '<input id="house-bps-slider" type="range" min="0" max="100" step="0.5" value="'+(houseDraft.selfBps/100)+'"></label>'+
    '</div>'+
    '<div id="house-income-box"'+(houseDraft.mode==="proportional"?"":" hidden")+'>'+
      (detectedSalary!=null
        ? row("Seu salário (banco)",money(detectedSalary))
        : num("houseSelfIncome","Sua renda estimada (R$)",houseDraft.selfIncomeEstimate))+
      '<div class="sim-grid-2">'+
        field("houseOtherLabel","Outra pessoa",houseDraft.otherLabel,'maxlength="40"')+
        num("houseOtherIncome","Renda dela (R$)",houseDraft.otherIncome)+
      '</div>'+
    '</div>'+
    '<div id="house-split-preview" aria-live="polite"></div>'+
    '<div class="goal-actions">'+
      '<button type="button" id="house-pick-items">Escolher contas</button>'+
      '<button type="button" id="house-compare-btn">Comparar modelos</button>'+
    '</div>'+
    '<div class="goal-actions">'+
      '<button type="button" class="primary" id="house-save-btn">Salvar regra de rateio</button>'+
      (houseDraft.saved?'<button type="button" id="house-clear-btn">Limpar regra</button>':"")+
    '</div>'+
  '</article>';
}
function bindHouseholdSplit(budget,state){
  const root=$("#house-split");
  if(!root||!houseDraft)return;
  const previewBox=$("#house-split-preview");
  let lastPrev=null;
  const computePreview=()=>{
    const items=AmoraPlanning.buildHouseholdItems(budget.debitItems,D,state,houseDraft);
    const selfIncome=budget.salaryBase??houseDraft.selfIncomeEstimate??null;
    const prev=AmoraPlanning.householdSplitPreview(items,{
      mode:houseDraft.mode,
      selfBps:houseDraft.selfBps,
      selfIncome,
      otherIncome:houseDraft.otherIncome,
      otherLabel:houseDraft.otherLabel||"Outra pessoa"
    });
    lastPrev=prev;
    const propWarn=houseDraft.mode==="proportional"&&!prev.proportionalAvailable
      ? '<p class="advanced-note">Informe a renda da outra pessoa'+(selfIncome==null?' e sua renda estimada':'')+' acima para calcular a proporção exata.</p>'
      : '';
    const countLabel=prev.items.length===1?"1 conta incluída":prev.items.length+" contas incluídas";
    previewBox.innerHTML=propWarn+
      (prev.items.length
        ? '<div class="advanced-subtotal">'+
            row("Contas no rateio",countLabel)+
            row("Sua parte no mês",money(prev.selfTotal))+
            row("Parte de "+E(prev.otherLabel),prev.hasPartialUnknown?"Parcial (ver contas)":money(prev.otherTotal))+
            (prev.refundTotal>0?row("Reembolso esperado",money(prev.refundTotal)):"")+
            (prev.monthlySavingsVs50>0?row("Economia vs 50/50","+"+money(prev.monthlySavingsVs50)+"/mês"):"")+
          '</div>'
        : '<p class="advanced-note">Nenhuma conta marcada no rateio. Toque em Escolher contas para incluir.</p>');
  };
  root.querySelectorAll("[data-house-mode]").forEach(b=>b.onclick=()=>{
    houseDraft.mode=b.dataset.houseMode;
    root.querySelectorAll("[data-house-mode]").forEach(x=>x.classList.toggle("primary",x.dataset.houseMode===houseDraft.mode));
    root.querySelector("#house-slider-box").hidden=houseDraft.mode!=="custom";
    root.querySelector("#house-income-box").hidden=houseDraft.mode!=="proportional";
    computePreview();
  });
  const slider=root.querySelector("#house-bps-slider");
  if(slider)slider.oninput=()=>{
    houseDraft.selfBps=Math.round(Number(slider.value)*100);
    root.querySelector("#house-pct-label").textContent=(houseDraft.selfBps/100).toFixed(1).replace(".",",")+"%";
    root.querySelector("#house-other-pct").textContent=((10000-houseDraft.selfBps)/100).toFixed(1).replace(".",",")+"%";
    computePreview();
  };
  const otherLabelInput=root.querySelector('[name="houseOtherLabel"]');
  if(otherLabelInput)otherLabelInput.oninput=()=>{
    houseDraft.otherLabel=otherLabelInput.value.trim()||"Outra pessoa";
    computePreview();
  };
  const parseOptIncome=el=>{
    const raw=(el?.value||"").trim();
    if(!raw)return null;
    try{return pos(raw);}catch{return null;}
  };
  const otherInc=root.querySelector('[name="houseOtherIncome"]');
  if(otherInc)otherInc.oninput=()=>{houseDraft.otherIncome=parseOptIncome(otherInc);computePreview();};
  const selfInc=root.querySelector('[name="houseSelfIncome"]');
  if(selfInc)selfInc.oninput=()=>{houseDraft.selfIncomeEstimate=parseOptIncome(selfInc);computePreview();};

  const pickBtn=root.querySelector("#house-pick-items");
  if(pickBtn)pickBtn.onclick=()=>openHouseItemsModal(budget,state,computePreview);
  const cmpBtn=root.querySelector("#house-compare-btn");
  if(cmpBtn)cmpBtn.onclick=()=>{if(lastPrev)openHouseCompareModal(lastPrev);};

  const saveBtn=root.querySelector("#house-save-btn");
  if(saveBtn)saveBtn.onclick=async()=>{
    try{
      const payload={
        mode:houseDraft.mode,
        selfBps:houseDraft.selfBps,
        payer:houseDraft.payer,
        otherLabel:(houseDraft.otherLabel||"Outra pessoa").trim().slice(0,60)||"Outra pessoa",
        otherIncome:houseDraft.otherIncome,
        selfIncomeEstimate:houseDraft.selfIncomeEstimate,
        overrides:houseDraft.overrides,
        extraItems:houseDraft.extraItems
      };
      await api("set",{values:{"split:house":payload}});
      D.s["split:house"]=payload;
      houseDraft.saved=true;
      feedback("Rateio salvo");
      await loadAdvanced();
    }catch(err){alert(err.message);}
  };
  const clearBtn=root.querySelector("#house-clear-btn");
  if(clearBtn)clearBtn.onclick=async()=>{
    try{
      await api("set",{values:{"split:house":null}});
      delete D.s["split:house"];
      houseDraft=null;
      feedback("Rateio removido");
      await loadAdvanced();
    }catch(err){alert(err.message);}
  };
  computePreview();
}
let lastAdvancedState=null, lastAdvancedInsights=null;
async function loadAdvanced(){
  const request=++advancedRequest;
  try{
    const state=await api("planningState");
    if(page!==7||request!==advancedRequest)return;
    const live=state.entities.filter(e=>!e.archived);
    const scenario=live.find(e=>e.id===advancedScenario&&e.kind==="scenario");
    const valid=scenario&&Object.entries(scenario.payload.baseRevisionRefs).every(([id,rev])=>live.some(e=>e.id===id&&e.revision===rev));
    if(!valid)advancedScenario="";
    const currentView=AmoraEngine.model(D,D.today.slice(0,7));
    const result=AmoraPlanning.project(D,state,{mode:advancedMode,horizon:advancedHorizon,scenarioId:advancedScenario||undefined,extendedMatching:advancedExtendedMatching,preparedView:currentView});
    const splitCfg=D.s["split:house"]||null;
    const incProf=AmoraPlanning.analyzeIncomeProfile(D,currentView);
    const budget=AmoraPlanning.budgetProfile(D,currentView,state,splitCfg);
    const insights=AmoraPlanning.buildInsights(D,currentView,result,budget,budget.houseSplit);
    const assistantCtx=AmoraPlanning.buildAssistantContext(D,state,{preparedView:currentView,projection:result,budget,insights,incomeProfile:incProf,horizon:advancedHorizon,mode:advancedMode});
    lastAdvancedState=state;
    lastAdvancedInsights=insights;
    initHouseDraft(budget,state);
    const entities=state.entities.filter(e=>!e.archived&&["income","commitment"].includes(e.kind));
    const content=$("#advanced-content");
    content.innerHTML='<div class="advanced-nav" role="navigation" aria-label="Seções do planejamento">'+[["overview","Resumo"],["entries","Previsões"],["details","Rateio e plano"]].map(([id,label])=>btn(label,()=>{advancedSection=id;showAdvancedSection();scrollTo(0,0);},advancedSection===id?"primary":"")).join("")+'</div>'+
      '<section data-advanced-section="overview">'+
        renderSummaryDeck(currentView,result,budget,incProf,insights)+
        '<div class="goal-actions quick-bar">'+
          btn("Divisão de despesas",()=>{advancedSection="details";showAdvancedSection();scrollTo(0,0);})+
          btn("Exportar relatório / PDF",()=>advancedReport(state,result,budget,insights))+
        '</div>'+
        helpHead("Projeção mês a mês",[
          ["Saldo no fim do mês","Quanto deve restar na conta após as receitas fixas e os pagamentos previstos do mês."],
          ["Menor saldo","O ponto mais baixo durante o mês, útil para evitar ficar negativo antes de receber."],
          ["Cauteloso, Provável e Favorável","Troca entre uma conta mais conservadora, normal ou otimista. Nada altera o extrato."],
          ["A conferir","Falta algum dado atualizado do banco ou uma previsão antiga sem conciliar."]])+
        '<div class="sim-tabs">'+
          [["conservative","Cauteloso"],["central","Provável"],["favorable","Favorável"]].map(([id,label])=>btn(label,()=>{advancedMode=id;loadAdvanced();},advancedMode===id?"primary":"")).join("")+
        '</div>'+
        '<div class="horizon-row"><label for="advanced-horizon">Meses</label><select id="advanced-horizon">'+[1,3,4,6,12].map(n=>'<option value="'+n+'" '+(n===advancedHorizon?"selected":"")+'>'+n+' '+(n===1?"mês":"meses")+'</option>').join("")+'</select></div>'+
        (result.warnings.length?'<p class="advanced-note">Há dados a conferir nos alertas abaixo.</p>':"")+
        advancedProjectionDeck(result.periods)+
        renderSimulatorCard(budget,assistantCtx)+
        advancedActions(result,state)+
      '</section>'+
      '<section data-advanced-section="entries">'+
        helpHead("Receitas e compromissos",[
          ["Opcional","O banco já traz salário, faturas e parcelas. Cadastre aqui só o que o banco ainda não sabe."],
          ["Exemplos","Um bico combinado, um pagamento futuro fora do banco ou uma conta nova."]])+
        entities.map(e=>'<article class="plan-piece"><strong>'+E(e.payload.label)+'</strong>'+row(e.kind==="income"?"Receita":"Compromisso",money(e.payload.amountRange?.typical))+(e.payload.purchaseRef?"":btn("Editar",()=>advancedForm(e.kind,e)))+btn("Arquivar",()=>modal("Arquivar previsão?",'<p>'+E(e.payload.label)+'</p>',()=>advancedSave("planningArchive",{id:e.id,expectedRevision:e.revision}),"Arquivar"))+'</article>').join("")+
        '<div class="goal-actions">'+btn("+ Receita",()=>advancedForm("income"),"primary")+btn("+ Compromisso",()=>advancedForm("commitment"))+btn("Usar compra parcelada",()=>importPurchase(state))+'</div>'+
      '</section>'+
      '<section data-advanced-section="details">'+
        renderHouseholdSplitSection(budget,state)+
        advancedExtras(state,result)+
      '</section>';
    showAdvancedSection();
    bindPayments("planning-summary-deck");
    bindPayments("advanced-projection");
    bindSimulator(budget,assistantCtx);
    bindHouseholdSplit(budget,state);
    $("#advanced-horizon").onchange=e=>{advancedHorizon=Number(e.target.value);loadAdvanced();};
  }catch(err){if(page===7&&request===advancedRequest)$("#advanced-content").textContent="Não foi possível carregar o planejamento. Tente abrir novamente.";}
}
function openPeriodBreakdown(p){
  const cardsHtml=(p.cardBreakdown||[]).length
    ? '<h4>Cartões no mês</h4>'+p.cardBreakdown.map(c=>
        '<article class="plan-piece"><strong>'+E(accountPT(c.account))+'</strong>'+
          row("Total previsto",money(c.total))+
          (c.known>0?row("Já lançado / faturado",money(c.known)):"")+
          (c.estimated>0?row("Estimado (parcelas/compras)",money(c.estimated)):"")+
        '</article>'
      ).join("")
    : '';
  const eventsHtml=p.events.length
    ? '<details class="advanced-range"><summary>Ver movimentações previstas ('+p.events.length+')</summary>'+
        p.events.map(e=>row(E(isoDateBR(e.date))+' · '+E(e.label||"Previsão"),(e.direction==="in"?"+":"−")+money(e.amount))).join("")+
      '</details>'
    : '<p class="advanced-note">Sem movimentações previstas neste mês.</p>';
  modal("Composição · "+periodName(p.key),
    row("Saldo inicial",money(p.openingCash))+
    row("Receitas previstas",money(p.expectedInflows))+
    row("Pagamentos no débito / contas",money(p.debitObligations||0))+
    (p.goalObligations?row("Metas do mês",money(p.goalObligations)):"")+
    row("Total de pagamentos",money(p.obligations))+
    (p.budgetDiff!=null?row("Resultado do mês",money(p.budgetDiff)):"")+
    row("Saldo previsto no fim do mês",money(p.closingCash))+
    row("Menor saldo durante o mês",money(p.minimumCash))+
    cardsHtml+eventsHtml);
}
function advancedProjectionDeck(periods){
  return '<div id="advanced-projection"><div class="pay-track" tabindex="0" aria-label="Projeções mensais">'+periods.map((p,i)=>'<div class="pay-slide"><article class="deck-card advanced-month"><div class="deck-card-head"><strong class="deck-month">'+E(periodName(p.key))+'</strong><span class="deck-part">'+(i+1)+' / '+periods.length+'</span></div><div class="advanced-balance"><span>Saldo previsto no fim do mês</span><b>'+E(money(p.closingCash))+'</b></div>'+row("Entra",money(p.expectedInflows))+row("Sai",money(p.obligations))+row("Menor saldo",money(p.minimumCash))+btn("Ver composição do mês",()=>openPeriodBreakdown(p))+'</article></div>').join("")+'</div><div class="pay-dots">'+periods.map((p,i)=>'<button type="button" aria-label="'+E(periodName(p.key))+'" aria-pressed="'+(i===0)+'"></button>').join("")+'</div></div>';
}
function showAdvancedSection(){
  document.querySelectorAll("[data-advanced-section]").forEach(el=>{el.hidden=el.dataset.advancedSection!==advancedSection;});
  document.querySelectorAll(".advanced-nav button").forEach((el,i)=>{
    const active=["overview","entries","details"][i]===advancedSection;
    el.classList.toggle("primary",active);el.setAttribute("aria-pressed",String(active));
  });
}
async function advancedSave(op,payload){
  try{
    const result=await api(op,payload);
    if(result.conflict)throw Error("O planejamento mudou. Abra novamente.");
    dlg.close();await loadAdvanced();
  }catch(err){alert(err.message);}
}
function importPurchase(state){
  const view=AmoraEngine.model(D,D.today.slice(0,7));
  const used=new Set([...state.links.map(l=>l.movementId),...state.entities.filter(e=>!e.archived).map(e=>e.payload.purchaseRef).filter(Boolean)]);
  const groups=view.installmentGroups.filter(g=>!g.ambiguous&&!g.cancelReview&&!g.items.some(it=>used.has(it.id))).map(g=>{
    const anchor=g.items.find(it=>it.row?.status==="confirmado"&&it.billId&&(D.s.bankSnapshot?.accounts||[]).some(a=>a.card&&a.name===it.account&&a.bills?.some(b=>b.id===it.billId&&Number.isSafeInteger(b.remaining)&&b.remaining>=0)));
    return {g,anchor};
  }).filter(x=>x.anchor);
  if(!groups.length)return alert("Nenhuma compra parcelada disponível.");
  modal("Usar compra parcelada",sel("movement","Compra",groups.map(({g,anchor})=>[anchor.id,g.person+" · "+g.total+"x · "+money(g.totalCost)])),f=>advancedSave("planningImportPurchase",{id:crypto.randomUUID(),linkId:crypto.randomUUID(),movementId:f.movement}),"Adicionar");
}
function advancedForm(kind,entity){
  const p=entity?.payload||{}, income=kind==="income", r=p.recurrence;
  modal(income?"Receita prevista":"Compromisso previsto",
    '<label>Nome<input name="label" required maxlength="120" value="'+E(p.label||"")+'"></label>'+
    (income?sel("category","Tipo", [["salary","Salário"],["variable","Renda variável"],["bonus","Extra"],["refund","Reembolso"],["other","Outra"]],p.category||"variable"):
      '<label>Categoria<input name="category" required maxlength="120" value="'+E(p.category||"Outros")+'"></label>')+
    num("typical","Valor previsto",p.amountRange?.typical,"required")+
    '<details class="advanced-range" '+(p.amountRange&&p.amountRange.min!==p.amountRange.max?"open":"")+'><summary>Variação do valor (opcional)</summary>'+num("min","Valor mínimo",p.amountRange?.min)+num("max","Valor máximo",p.amountRange?.max)+'</details>'+
    '<label>Data prevista<input type="date" name="date" required value="'+E(p.expectedDate||p.dueDate||r?.startDate||D.today)+'"></label>'+
    sel("repeat","Frequência",[["once","Uma vez"],["monthly","Mensal"]],r?"monthly":"once")+
    (income?sel("certainty","Certeza",[["expected","Esperada"],["uncertain","Incerta"]],p.certainty||"uncertain"):
      sel("paymentMethod","Pagamento",[["cash","Conta / Pix / débito"],["unknown","Ainda não sei"],["card","Meu cartão"],["externalCard","Cartão de outra pessoa"]],p.paymentMethod||"cash")+
      '<div id="advanced-card-field">'+sel("cardRef","Qual cartão?",[["","Escolha"],...(D.s.bankSnapshot?.accounts||[]).filter(a=>a.card).map(a=>[a.name,a.name])],p.cardRef||"")+'</div>'),
    async f=>{
      try{
        const amountRange={min:f.min===""?pos(f.typical):pos(f.min),typical:pos(f.typical),max:f.max===""?pos(f.typical):pos(f.max)};
        if(Object.values(amountRange).some(n=>n===null)||amountRange.min>amountRange.typical||amountRange.typical>amountRange.max)throw Error("Confira a ordem dos valores.");
        const payload={...p,label:f.label.trim(),category:f.category,amountRange};
        delete payload.expectedDate;delete payload.dueDate;delete payload.recurrence;
        if(f.repeat==="monthly")payload.recurrence={...r,startDate:f.date,day:f.date===r?.startDate?r.day:Number(f.date.slice(-2)),intervalMonths:r?.intervalMonths||1};
        else payload[income?"expectedDate":"dueDate"]=f.date;
        if(income)payload.certainty=f.certainty;
        else{payload.paymentMethod=f.paymentMethod;delete payload.cardRef;if(f.paymentMethod==="card"){if(!f.cardRef)throw Error("Escolha o cartão.");payload.cardRef=f.cardRef;}}
        await advancedSave("planningSave",{id:entity?.id||crypto.randomUUID(),kind,expectedRevision:entity?.revision||0,payload});
      }catch(err){alert(err.message);}
    });
  if(!income){
    const method=dlg.querySelector('[name="paymentMethod"]'), card=dlg.querySelector("#advanced-card-field");
    const update=()=>{card.hidden=method.value!=="card";};
    method.addEventListener("change",update);update();
  }
}

function advancedExtras(state,result){
  const live=state.entities.filter(e=>!e.archived), incomes=live.filter(e=>e.kind==="income"), expenses=live.filter(e=>e.kind==="commitment");
  const name=id=>live.find(e=>e.id===id)?.payload.label||"Previsão arquivada";
  const archive=e=>modal("Arquivar item?","<p>O item deixa de participar do planejamento.</p>",()=>advancedSave("planningArchive",{id:e.id,expectedRevision:e.revision}),"Arquivar");
  const card=(title,body,e,edit)=>'<article class="plan-piece"><strong>'+E(title)+'</strong>'+body+(edit?btn("Editar",edit):"")+btn("Arquivar",()=>archive(e))+'</article>';
  let html=helpHead('Divisão de despesas', [['Sua parte','Valor de sua responsabilidade.'],['Pagamento por você','Saída prevista da sua conta.'],['Reembolso','Valor esperado da outra pessoa.']])+live.filter(e=>e.kind==="sharedExpense").map(e=>{
    const p=e.payload, split=result.splits.find(x=>x.occurrenceId.startsWith(p.commitmentRef+":"));
    const suggestion=AmoraPlanning.splitSuggestion(D,p);
    const adjust=suggestion?btn("Revisar nova proporção",()=>modal("Atualizar divisão?",'<p>'+E((suggestion.weight/100).toFixed(2))+'% para você · '+E(money(suggestion.salary))+' de salário identificado.</p>',()=>advancedSave("planningSave",{id:e.id,kind:e.kind,expectedRevision:e.revision,payload:{...p,incomeBasis:{...p.incomeBasis,self:suggestion.salary},participants:p.participants.map(x=>({...x,weightBps:x.id===p.selfId?suggestion.weight:10000-suggestion.weight}))}}),"Confirmar")):"";
    return card(name(p.commitmentRef),adjust+row("Sua parte",money(split?.personal))+row("Pagamento por você",money(split?.disbursement))+row("Reembolso previsto",money(split?.refund)),e,()=>sharedForm(expenses,e));
  }).join("")+btn("+ Dividir despesa",()=>sharedForm(expenses))+btn("Usar conta prevista",()=>importSharedPlan(expenses));
  html+=helpHead('Destinação de receitas',[['Destinação','Reserva virtual para um compromisso, sem movimentar dinheiro.'],['Prioridade','Menor número recebe primeiro.']])+live.filter(e=>e.kind==="allocation").map(e=>{
    const a=result.allocations.find(x=>x.id===e.id);
    return card(name(e.payload.sourceRef)+" → "+name(e.payload.targetRef),row("Reservado no plano",money(a?.assigned))+row("Falta destinar",money(a?.shortfall)),e,()=>allocationForm(incomes,expenses,e));
  }).join("")+btn("+ Destinar receita",()=>allocationForm(incomes,expenses));
  html+=helpHead('Conciliação',[['Conciliação','Associa uma previsão a uma movimentação real para evitar contar o mesmo valor duas vezes.'],['Revisão necessária','Confira a data, o valor e a origem antes de confirmar.'],['Busca ampliada','Procura valores correspondentes no extrato já sincronizado.'],['Desvincular','Remove a associação sem alterar o extrato.']]);
  if(!advancedScenario)html+=btn(advancedExtendedMatching?"Voltar à busca próxima":"Buscar em todo o extrato",()=>{advancedExtendedMatching=!advancedExtendedMatching;loadAdvanced();});
  if(!advancedScenario&&!result.suggestions.length&&!state.links.length)html+='<p class="advanced-empty">Nenhuma correspondência encontrada.</p>';
  if(!advancedScenario)html+=result.suggestions.map(s=>'<article class="plan-piece"><strong>'+E(name(s.entityId))+'</strong><p>'+E(s.occurrenceId.slice(-10))+' · '+(s.ambiguous?"Revisão necessária":"Possível correspondência")+'</p>'+s.candidates.map(id=>{
    const tx=D.rows.find(x=>x.id===id), e=live.find(x=>x.id===s.entityId);
    const group=s.candidateGroups?.[id];
    return row(E(group?group.label+" · "+group.count+" parcelas":(tx?.name||tx?.kind||"Movimentação")+" · "+(tx?.date||"")),btn("Conferir "+money(group?.total??s.candidateAmounts[id]),()=>modal("Confirmar conciliação?",'<p>'+E(name(e.id))+' · '+money(group?.total??s.candidateAmounts[id])+'</p>'+(!group&&Math.abs(tx?.a||0)>s.candidateAmounts[id]?row("Movimentação original",money(Math.abs(tx.a)))+row("Parte a conciliar",money(s.candidateAmounts[id])):"") ,()=>advancedSave("planningLink",{id:crypto.randomUUID(),entityId:e.id,expectedRevision:e.revision,occurrenceId:s.occurrenceId,movementId:id,amount:s.candidateAmounts[id],role:s.role}),"Confirmar")));
  }).join("")+'</article>').join("");
  html+=state.links.map(l=>'<article class="plan-piece">'+row(E(name(l.entityId)),money(l.amount))+row("Movimentação",E(D.rows.find(x=>x.id===l.movementId)?.name||"Não disponível"))+row("Data",E(D.rows.find(x=>x.id===l.movementId)?.date||"A conferir"))+'<p>'+ (l.status==="confirmed"&&!result.warnings.includes("link_requires_review:"+l.id)?"Vínculo confirmado":"Revisão necessária")+'</p>'+btn("Desvincular",()=>{const e=live.find(x=>x.id===l.entityId);if(e)modal("Desvincular movimentação?","<p>O extrato não será alterado.</p>",()=>advancedSave("planningUnlink",{id:l.id,entityId:e.id,expectedRevision:e.revision}),"Desvincular");})+'</article>').join("");
  html+=helpHead('Cenários salvos',[['Visualizar','Simula sem alterar o plano atual.'],['Aplicar','Altera o plano somente após confirmação.'],['Desatualizado','A previsão original mudou.']])+btn("Ver plano atual",()=>{advancedScenario="";loadAdvanced();})+live.filter(e=>e.kind==="scenario").map(e=>{
    const valid=Object.entries(e.payload.baseRevisionRefs).every(([id,rev])=>live.some(x=>x.id===id&&x.revision===rev));
    return card(e.payload.label,'<p>'+(valid?"Disponível":"Desatualizado")+(advancedScenario===e.id?" · Em visualização":"")+'</p>'+(valid?btn("Visualizar",()=>{advancedScenario=e.id;loadAdvanced();})+btn("Aplicar",()=>modal("Aplicar cenário?","<p>Os valores do plano atual serão alterados.</p>",async()=>{advancedScenario="";await advancedSave("planningApplyScenario",{id:e.id,expectedRevision:e.revision,confirm:true});},"Aplicar")):""),e);
  }).join("")+btn("+ Salvar cenário",()=>scenarioForm([...incomes,...expenses]));
  return html;
}
function importSharedPlan(expenses){
  const existing=new Set(expenses.map(e=>e.payload.legacyPlanKey));
  const plans=Object.entries(D.s).filter(([k,p])=>k.startsWith("plan:")&&!existing.has(k)&&p&&Number.isSafeInteger(p.lo)&&Number.isSafeInteger(p.hi)&&p.lo>=0&&p.hi>=p.lo&&/^\d{4}-\d{2}$/.test(p.start||"")&&Number.isInteger(p.day)&&p.day>=1&&p.day<=31);
  if(!plans.length)return alert("Não há outras contas previstas para usar. Você pode criar um compromisso em Previsões.");
  modal("Usar conta prevista",sel("target","Conta",plans.map(([k,p])=>[k,p.name]))+'<p>A conta existente será usada no planejamento avançado sem contar o valor duas vezes. Depois, escolha Dividir despesa.</p>',async f=>{
    const [key,p]=plans.find(([k])=>k===f.target);
    const start=p.start+"-01";
    await advancedSave("planningSave",{id:crypto.randomUUID(),kind:"commitment",expectedRevision:0,payload:{label:p.name,category:p.cat||"Outros",amountRange:{min:p.lo,typical:p.hi,max:p.hi},paymentMethod:"cash",legacyPlanKey:key,recurrence:{startDate:start,day:p.day,intervalMonths:1}}});
  },"Usar conta");
}
function sharedForm(expenses,e){
  if(!expenses.length)return importSharedPlan(expenses);
  const p=e?.payload||{}, salary=AmoraPlanning.salaryBasis(D), self=p.participants?.find(x=>x.id===p.selfId), other=p.participants?.find(x=>x.id!==p.selfId);
  modal("Dividir despesa",sel("target","Compromisso",expenses.map(x=>[x.id,x.payload.label]),p.commitmentRef)+
    field("other","Outra pessoa",other?.label||"","required maxlength=120")+
    sel("splitMode","Divisão",[["custom","Personalizada"],["equal","Igual"],["proportional","Proporcional à renda"]],p.mode||"custom")+
    '<div id="split-custom">'+'<label>Sua parte (%)<input name="weight" type="range" min="0" max="100" step="0.01" value="'+(self?self.weightBps/100:50)+'"></label><div id="split-preview"></div>'+'</div>'+
    '<div id="split-income" hidden>'+(salary!==null?row("Salário identificado",money(salary)):p.incomeBasis?.source==="bank"?row("Última referência salarial",money(p.incomeBasis.self)):num("selfIncome","Renda estimada (opcional)",p.incomeBasis?.self))+num("otherIncome","Renda da outra pessoa",p.incomeBasis?.other)+'</div>'+
    sel("payer","Quem paga?",[["self","Eu"],["other","Outra pessoa"]],p.payerId===other?.id?"other":"self")+
    field("delay","Dias até o reembolso (opcional)",p.refundDelayDays??"","type=number min=0 max=365"),
    async f=>{try{
      let basis;
      let weight=f.splitMode==="equal"?5000:cents(f.weight);
      if(f.splitMode==="proportional"){
        const source=salary!==null||p.incomeBasis?.source==="bank"?"bank":"declared";
        const a=source==="bank"?(salary??p.incomeBasis?.self):pos(f.selfIncome),b=pos(f.otherIncome);
        if(f.selfIncome===""&&f.otherIncome===""&&p.mode==="proportional"&&!p.incomeBasis)weight=self.weightBps;
        else{
          if(a===null||b===null||a+b<=0)throw Error("Informe as duas rendas.");
          weight=AmoraPlanning.incomeWeight(a,b);basis={source,self:a,other:b};
        }
      }
      if(weight===null||weight<0||weight>10000)throw Error("Informe uma porcentagem de 0 a 100.");
      const selfId=self?.id||crypto.randomUUID(), otherId=other?.id||crypto.randomUUID();
      const payload={commitmentRef:f.target,participants:[{id:selfId,label:"Eu",weightBps:weight},{id:otherId,label:f.other.trim(),weightBps:10000-weight}],selfId,mode:f.splitMode,payerId:f.payer==="self"?selfId:otherId};
      if(basis)payload.incomeBasis=basis;
      if(f.delay!=="")payload.refundDelayDays=Number(f.delay);
      await advancedSave("planningSave",{id:e?.id||crypto.randomUUID(),kind:"sharedExpense",expectedRevision:e?.revision||0,payload});
    }catch(err){alert(err.message);}});
  const mode=dlg.querySelector('[name="splitMode"]');
  const toggle=()=>{dlg.querySelector("#split-custom").hidden=mode.value!=="custom";dlg.querySelector("#split-income").hidden=mode.value!=="proportional";};
  const slider=dlg.querySelector('[name="weight"]'), target=dlg.querySelector('[name="target"]');
  const preview=()=>{const amount=expenses.find(x=>x.id===target.value)?.payload.amountRange.typical??0,w=Math.round(Number(slider.value)*100),part=Math.round(amount*w/10000);dlg.querySelector("#split-preview").innerHTML=row("Sua parte · "+slider.value+"%",money(part))+row("Outra pessoa · "+(100-Number(slider.value)).toFixed(2)+"%",money(amount-part));};
  slider.oninput=preview;target.onchange=preview;preview();
  mode.onchange=toggle;toggle();
}
function allocationForm(incomes,expenses,e){
  if(!incomes.length||!expenses.length)return alert("Cadastre uma receita e um compromisso primeiro.");
  const p=e?.payload||{};
  modal("Destinar receita",sel("source","Receita",incomes.map(x=>[x.id,x.payload.label]),p.sourceRef)+sel("target","Compromisso",expenses.map(x=>[x.id,x.payload.label]),p.targetRef)+num("amount","Valor",p.amount,"required")+field("priority","Prioridade (menor número primeiro)",p.priority??1,"type=number min=0 max=10000 required"),
    async f=>{try{const amount=pos(f.amount);if(!amount)throw Error("Informe um valor positivo.");await advancedSave("planningSave",{id:e?.id||crypto.randomUUID(),kind:"allocation",expectedRevision:e?.revision||0,payload:{sourceRef:f.source,targetRef:f.target,amount,priority:Number(f.priority)}});}catch(err){alert(err.message);}});
}
function scenarioForm(entities){
  if(!entities.length)return alert("Cadastre uma previsão primeiro.");
  modal("Salvar cenário",field("label","Nome","","required maxlength=120")+sel("target","Previsão a alterar",entities.map(x=>[x.id,x.payload.label]))+num("min","Mínimo",null,"required")+num("typical","Provável",null,"required")+num("max","Máximo",null,"required"),
    async f=>{try{const value={min:pos(f.min),typical:pos(f.typical),max:pos(f.max)};if(Object.values(value).some(n=>n===null)||value.min>value.typical||value.typical>value.max)throw Error("Confira os valores.");const target=entities.find(x=>x.id===f.target);await advancedSave("planningSave",{id:crypto.randomUUID(),kind:"scenario",expectedRevision:0,payload:{label:f.label.trim(),baseRevisionRefs:{[target.id]:target.revision},horizonMonths:advancedHorizon,overrides:[{targetRef:target.id,field:"amountRange",value}],assumptions:[]}});}catch(err){alert(err.message);}});
}

function advancedMonthLabel(month){return /^\d{4}-\d{2}$/.test(month||"")?month.slice(5)+"/"+month.slice(0,4):month||"";}
function advancedActionText(a){
  const amount=a.amount===null?"":money(a.amount);
  switch(a.kind){
    case "cash_shortfall":return "Em "+advancedMonthLabel(a.month)+", pode faltar "+amount+" em algum momento. Confira vencimentos e receitas antes de assumir novos gastos.";
    case "unknown_cash":return "Não há dados suficientes para calcular todo o saldo. Confira o saldo bancário e as previsões pendentes.";
    case "allocation_shortfall":return "Faltam "+amount+" para completar uma destinação. Revise a receita prevista ou o valor reservado.";
    case "budget_exceeded":return "Os gastos confirmados e previstos de "+catPT(a.category)+" superam o limite em "+amount+". Confira o orçamento antes de novos gastos.";
    case "installment_ending":return (a.purchaseName||"Compra parcelada")+" · "+accountPT(a.account||"")+" · Parcela "+a.part+"/"+a.totalParts+". Última parcela "+(a.estimated?"estimada":"identificada")+" em "+advancedMonthLabel(a.month)+". O valor de "+amount+" pode deixar de comprometer os meses seguintes; não representa dinheiro já disponível.";
    case "late_refund":return "Reembolso previsto de "+amount+" ainda não conciliado. Confira se foi recebido.";
    case "review_match":return "Confira uma possível correspondência de "+amount+" na seção Conciliação.";
    default:return "Revise os dados do planejamento.";
  }
}
function advancedActionDetails(a,result,state){
  if(a.kind==="installment_ending")return '<article class="plan-piece">'+row("Compra",E(a.purchaseName||"Compra parcelada"))+row("Cartão / conta",E(accountPT(a.account||"")))+row("Parcela",E(a.part+"/"+a.totalParts))+row("Última parcela",E(advancedMonthLabel(a.month)))+(a.reliefMonth?row("Alívio a partir de",E(advancedMonthLabel(a.reliefMonth))):"")+row("Valor",money(a.amount))+row("Origem",a.estimated?"Estimada":"Identificada")+'</article><p>Esse valor pode deixar de comprometer os próximos meses. Não é dinheiro já disponível.</p>';
  if(a.kind==="unknown_cash"){
    const hasPast=(result.warnings||[]).includes("past_occurrence_unreconciled");
    return '<p>'+E(advancedActionText(a))+'</p>'+
      (hasPast?'<p>Existe uma previsão manual com data anterior a hoje ainda sem conciliação. Revise ou arquive o item em Previsões para liberar o saldo projetado.</p>'+
        btn("Revisar previsões antigas",()=>{dlg.close();advancedSection="entries";showAdvancedSection();scrollTo(0,0);},"primary"):'');
  }
  if(a.kind!=="cash_shortfall")return '<p>'+E(advancedActionText(a))+'</p>';
  const p=result.periods.find(x=>x.key===a.month);
  if(!p)return '<p>'+E(advancedActionText(a))+'</p>';
  let balance=p.openingCash,lowest=balance,lowDate=null;
  const lines=p.events.map(e=>{
    balance+=e.direction==="in"?e.amount:-e.amount;
    if(balance<lowest){lowest=balance;lowDate=e.date;}
    return '<article class="plan-piece">'+row(E(e.label||"Previsão"),(e.direction==="in"?"+":"−")+money(e.amount))+row("Data",E(isoDateBR(e.date)))+row("Saldo após",money(balance))+'<small>'+E(e.provenance==="estimate"?"Estimativa":e.provenance==="bank"?"Dados bancários":"Planejamento")+'</small></article>';
  });
  return '<article class="plan-piece">'+row("Saldo inicial do mês",money(p.openingCash))+row("Receitas previstas",money(p.expectedInflows))+row("Pagamentos previstos",money(p.obligations))+row("Saldo final previsto",money(p.closingCash))+row("Menor saldo",money(p.minimumCash))+row("Possível falta",money(a.amount))+row("Quando",lowDate?E(isoDateBR(lowDate)):"Já no início do mês")+'</article><p>O saldo inicial inclui os meses anteriores. A falta cobre o menor saldo negativo, não necessariamente o saldo final. Salário automático previsto pela data habitual identificada no histórico; pagamentos no mesmo dia são considerados primeiro.</p><details class="advanced-range"><summary>Ver cálculo por movimentação ('+lines.length+')</summary>'+lines.join("")+'</details>';
}
function advancedActions(result,state){
  return '<h3>O que merece atenção</h3>'+(result.actions.length?result.actions.map(a=>{
    const label=({cash_shortfall:"Possível falta · "+advancedMonthLabel(a.month),unknown_cash:"Saldo a conferir",allocation_shortfall:"Destinação incompleta",review_match:"Conciliação pendente",late_refund:"Reembolso atrasado",budget_exceeded:"Limite · "+(a.category?catPT(a.category):""),installment_ending:"Última parcela · "+advancedMonthLabel(a.month)})[a.kind]||"Revisar previsão";
    return btn(E(label),()=>modal(E(label),advancedActionDetails(a,result,state)),"advanced-alert").replace('</button>','<b>'+E(a.amount==null?"":money(a.amount))+'</b><span aria-hidden="true">›</span></button>');
  }).join(""):'<p>Sem alertas</p>');
}
function advancedReport(state,result,budget,insights){
  const labels=new Map(state.entities.map(e=>[e.id,e.payload.label||""]));
  const fmt=n=>n==null?"A conferir":money(n);
  const cell=x=>'<td>'+E(x)+'</td>';
  const table=(headers,rows)=>'<table><thead><tr>'+headers.map(x=>'<th>'+E(x)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(cell).join("")+'</tr>').join("")+'</tbody></table>';
  const title=advancedScenario?labels.get(advancedScenario):"Plano atual";
  const b=budget||AmoraPlanning.budgetProfile(D,null,state,D.s["split:house"]||null);
  const ins=insights||AmoraPlanning.buildInsights(D,null,result,b,b.houseSplit);
  const execHtml='<h2>Resumo executivo</h2>'+table(["Indicador","Valor"],[
    ["Salário identificado",result.salary?fmt(result.salary.wage)+" (dia "+result.salary.day+")":"Não identificado"],
    ["Custo mensal regular (com parcelas)",fmt(b.totalWithInstallments)],
    ["Custo mensal regular (sem parcelas)",fmt(b.totalWithoutInstallments)],
    ["Sobra regular estimada",fmt(b.freeWithInstallments)]
  ]);
  const houseHtml=b.houseSplit&&b.houseSplit.items.length
    ? '<h2>Rateio da casa</h2>'+table(["Conta","Modo","Sua parte","Outra parte","Observação"],
        b.houseSplit.items.map(it=>[it.label,it.mode==="already_partial"?"Só sua parte":"Integral",fmt(it.personal),it.otherPart==null?"—":fmt(it.otherPart),it.note]))
    : '';
  const budgetHtml=b.monthsAnalyzed
    ? '<h2>Orçamento mensal regular ('+b.monthsAnalyzed+' meses fechados)</h2>'+table(["Bloco","Média mensal"],[
        ["Débito e contas fixas",fmt(b.debitSubtotal)],
        ["Crédito fixo e assinaturas",fmt(b.creditFixedSubtotal)],
        ["Variáveis habituais",fmt(b.variableSubtotal)],
        ["Parcelas temporárias ativas",fmt(b.installmentsSubtotal)],
        ["Total com parcelas",fmt(b.totalWithInstallments)],
        ["Total sem parcelas",fmt(b.totalWithoutInstallments)]
      ])
    : '';
  const reliefHtml=ins.installmentRelief.length
    ? '<h2>Alívio automático de parcelas</h2>'+table(["Alívio a partir de","Compras","Valor liberado/mês"],
        ins.installmentRelief.map(r=>[advancedMonthLabel(r.reliefMonth),String(r.items.length),fmt(r.totalRelief)]))
    : '';
  const body='<h1>Amora · Planejamento financeiro</h1><p>'+E(title)+' · '+E(advancedMode==='central'?'Provável':advancedMode==='conservative'?'Cauteloso':'Favorável')+' · '+result.horizon+' meses</p><p>Gerado em '+E(D.today)+' · Saldo de referência: '+E(result.asof||"Não disponível")+'</p>'+
    execHtml+houseHtml+budgetHtml+
    '<h2>Projeção mensal</h2>'+table(["Mês","Saldo inicial","Receitas","Pagamentos","Saldo final","Menor saldo"],result.periods.map(p=>[p.key,fmt(p.openingCash),fmt(p.expectedInflows),fmt(p.obligations),fmt(p.closingCash),fmt(p.minimumCash)]))+
    '<h2>Receitas e compromissos previstos</h2>'+table(["Data","Descrição","Tipo","Valor"],result.periods.flatMap(p=>p.events.map(e=>[e.date,labels.get(e.sourceRefs[0])|| (e.provenance==="bank"?"Movimentação bancária prevista":"Previsão automática"),e.direction==="in"?"Receita":"Pagamento",fmt(e.amount)])))+
    '<h2>Divisão de despesas</h2>'+table(["Compromisso","Sua parte","Pagamento","Reembolso"],result.splits.map(s=>[labels.get(s.occurrenceId.slice(0,-11))||"Despesa compartilhada",fmt(s.personal),fmt(s.disbursement),fmt(s.refund)]))+
    '<h2>Destinações</h2>'+table(["Receita","Compromisso","Reservado","Falta"],result.allocations.map(a=>[labels.get(a.sourceRef)||"Receita",labels.get(a.targetRef)||"Compromisso",fmt(a.assigned),fmt(a.shortfall)]))+
    reliefHtml+
    '<h2>O que merece atenção</h2>'+result.actions.map(a=>'<p>'+E(advancedActionText(a))+'</p>').join('')+'<h2>Limitações</h2><p>Valores estimados, não garantidos. Destinações são virtuais. Movimentações já refletidas no saldo não são somadas novamente. '+(result.warnings.length?"Existem dados pendentes de revisão.":"")+'</p>';
  const w=window.open("","_blank");
  if(!w)return alert("Permita abrir uma nova janela para imprimir o relatório.");
  w.opener=null;
  w.document.open();w.document.write('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Amora - Planejamento financeiro</title><style>body{font:14px system-ui,sans-serif;color:#222;max-width:900px;margin:24px auto;padding:16px}h1,h2,h3{color:#7026a8}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:7px;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}@media print{button{display:none}body{margin:0;padding:0}}</style><button id="print">Imprimir / Salvar como PDF</button>'+body+'</html>');w.document.close();
  w.document.getElementById("print").onclick=()=>w.print();
}
