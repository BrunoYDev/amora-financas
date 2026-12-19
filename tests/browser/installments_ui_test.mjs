import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const backend = fileURLToPath(new URL("../../src/backend/", import.meta.url));

const CHROME =
  process.env.CHROME ||
  "/usr/bin/chromium";

if (!fs.existsSync(CHROME)) {
  console.error("Chromium não encontrado em:", CHROME);
  process.exit(1);
}

const APP_PORT = 18691;
const CDP_PORT = 19222;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amora-ui-test-"));
const dataDir = path.join(tmpDir, "pessoal");
fs.mkdirSync(dataDir, { mode: 0o700 });

// Seed isolated synthetic SQLite DB (never touches real data)
execFileSync("python3", [
  "-c",
  `
import app, sys
app.init(sys.argv[1])
rows = [
  # Compra R$ 600 em 6x (out/2026 a mar/2027) -> dez = 3/6 prevista
  dict(id="pluggy:c1:1", a=-10000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Loja Teste", part="1/6", date="2026-10-15", status="confirmado", description="Loja Teste 1/6", operation="PAGAMENTO", purchaseDate="2026-10-15"),
  dict(id="pluggy:c1:2", a=-10000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Loja Teste", part="2/6", date="2026-11-15", status="confirmado", description="Loja Teste 2/6", operation="PAGAMENTO", purchaseDate="2026-10-15"),
  # Compra lançada em dez/2026 (2/3)
  dict(id="pluggy:c1:3", a=-8000, card=True, account="Cartão · 1111", kind="Parcela", cat="Leisure", name="Livraria Real", part="1/3", date="2026-11-05", status="confirmado", description="Livraria Real 1/3", operation="PAGAMENTO"),
  dict(id="pluggy:c1:4", a=-8000, card=True, account="Cartão · 1111", kind="Parcela", cat="Leisure", name="Livraria Real", part="2/3", date="2026-12-05", status="confirmado", description="Livraria Real 2/3", operation="PAGAMENTO"),
  # Compra em processamento em dez/2026 (2/4)
  dict(id="pluggy:c1:5", a=-5000, card=True, account="Cartão · 1111", kind="Parcela", cat="Pharmacy", name="Farmácia Sol", part="1/4", date="2026-11-10", status="confirmado", description="Farmácia Sol 1/4", operation="PAGAMENTO"),
  dict(id="pluggy:c1:6", a=-5000, card=True, account="Cartão · 1111", kind="Parcela", cat="Pharmacy", name="Farmácia Sol", part="2/4", date="2026-12-10", status="pendente", description="Farmácia Sol 2/4", operation="PAGAMENTO"),
  # Compra parcelada Shopee duplicada + estorno integral de uma delas
  dict(id="pluggy:c1:s1", a=-15000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Shopee", part="1/2", date="2026-12-09", status="pendente", description="Shopee *Pedido", operation="PAGAMENTO"),
  dict(id="pluggy:c1:s2", a=-15000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Shopee", part="1/2", date="2026-12-09", status="pendente", description="Shopee *Pedido", operation="PAGAMENTO"),
  dict(id="pluggy:c1:s3", a=-15000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Shopee", part="2/2", date="2027-01-09", status="pendente", description="Shopee *Pedido", operation="PAGAMENTO"),
  dict(id="pluggy:c1:s4", a=-15000, card=True, account="Cartão · 1111", kind="Parcela", cat="Shopping", name="Shopee", part="2/2", date="2027-01-09", status="pendente", description="Shopee *Pedido", operation="PAGAMENTO"),
  dict(id="pluggy:c1:sref", a=30000, card=True, account="Cartão · 1111", kind="Revisar", cat="Online shopping", name="", part="", date="2026-12-11", status="pendente", description="Crédito de Shopee *Pedido", operation="OUTROS"),
  # Salário + transferência própria Santander -> Nubank (neutralizada)
  dict(id="pluggy:b1:sal", a=500000, card=False, account="Santander · 2222", kind="Salário", cat="Salary", name="Empresa", part="", date="2026-12-01", status="confirmado", description="Salário", operation="FOLHA_PAGAMENTO", contact="emp-1"),
  dict(id="pluggy:b1:own1", a=-400000, card=False, account="Santander · 2222", kind="Pix", cat="Same person transfer", name="", part="", date="2026-12-01", status="confirmado", description="Transferência enviada pelo Pix", operation="PIX", contact="self-1"),
  dict(id="pluggy:b2:own2", a=400000, card=False, account="Nubank · 3333", kind="Pix", cat="Same person transfer", name="", part="", date="2026-12-01", status="confirmado", description="Transferência recebida", operation="PIX", contact="self-1"),
  # Pix terceiros: envia R$ 200 ao Namorado e recebe R$ 40 de troco
  dict(id="pluggy:b2:nam1", a=-20000, card=False, account="Nubank · 3333", kind="Pix", cat="Transfers", name="Namorado", part="", date="2026-12-12", status="confirmado", description="Pix enviado", operation="PIX", contact="nam-1"),
  dict(id="pluggy:b2:nam2", a=4000, card=False, account="Nubank · 3333", kind="Pix", cat="Transfers", name="Namorado", part="", date="2026-12-12", status="confirmado", description="Pix recebido", operation="PIX", contact="nam-1"),
]
with app.db:
  app.save(rows, "pluggy")
  app.put("plan:luz", dict(name="Luz", cat="Home", lo=12000, hi=15000, day=20, start="2026-12"))
app.db.close()
`,
  dataDir,
], {cwd: backend});

const accessKey = fs.readFileSync(path.join(dataDir, "access"), "utf8").trim();

const server = spawn("python3", ["-B", "app.py", dataDir, String(APP_PORT)], {
  cwd: backend, stdio: "ignore",
});

const chromeProfile = path.join(tmpDir, "chrome-profile");
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${chromeProfile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

async function waitForHttp(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error("Timeout aguardando " + url);
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params.exceptionDetails?.text || "Runtime exception");
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("Eval error: " + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  async waitFor(expr, timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.eval(expr)) return;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw new Error("Timeout waitFor: " + expr);
  }
}

try {
  await waitForHttp(`http://127.0.0.1:${APP_PORT}/`);
  const targetsRes = await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === "page");
  assert.ok(pageTarget, "Aba CDP não encontrada");

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 360,
    height: 800,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });

  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${APP_PORT}/` });
  await cdp.waitFor('!!document.querySelector("#login")');

  await cdp.eval(`
    localStorage.setItem("amora-installed", "yes");
    document.querySelector("#install")?.close();
    document.querySelector("#login [name=key]").value = ${JSON.stringify(accessKey)};
    document.querySelector("#login").requestSubmit();
  `);
  await cdp.waitFor('typeof D !== "undefined" && !!D && !!M');

  // Aguardar lembrete de notificações (dispara em 550ms no primeiro wake) e dispensar
  // para validar que o lembrete segue ativo e evitar interceptação de toques pelo top-layer.
  await cdp.waitFor('!!document.querySelector("#notice[open]")', 6000);
  await cdp.eval('document.querySelector("#notice-later").click()');
  await cdp.waitFor('!document.querySelector("#notice[open]")');

  await cdp.waitFor("!refreshBusy");
  const messages = await cdp.eval(`(async()=>{
    const original=api, messages=[];
    try {
      for(const error of ["","Acesso ao banco vencido ou negado."]){
        api=async()=>({configured:true,ticket:"test",running:false,
          checked:D.s.checked||0,attempt:D.s.attempt||0,
          manual:{ticket:"test",changed:true,error}});
        await refresh("sync");
        messages.push(document.querySelector("#saved-note:not([hidden])").textContent);
      }
    } finally {api=original;}
    return messages;
  })()`);
  assert.match(messages[0],/Dados do banco atualizados/);
  assert.match(messages[1],/vencido/);
  console.log("AMORA-008 avisos em 360px OK");

  // Fixar mês em dez/2026 e verificar Início (transferência própria neutralizada!)
  await cdp.eval('m = "2026-12"; go(0);');
  const homeCheck = await cdp.eval(`({
    incomeSum: sum(M.done, x => x.income),
    spentSum: sum(M.done),
    ownCount: M.ownTransfers.length,
  })`);
  assert.equal(homeCheck.incomeSum, 504000, "Entradas = salário 5000 + troco bruto 40 (SEM transf. própria 4000)");
  assert.equal(homeCheck.spentSum, 28000, "Gastos = Livraria 80 + Pix Namorado 200 (SEM transf. própria 4000)");
  assert.equal(homeCheck.ownCount, 2);

  // Ir para Contas (page 2)
  await cdp.eval("go(2)");
  await cdp.waitFor('document.querySelectorAll(".inst-section > .inst-line").length === 4');

  const billsState = await cdp.eval(`({
    activeCount: document.querySelectorAll(".inst-section > .inst-line").length,
    cancelledSummary: document.querySelector(".inst-cancelled summary")?.textContent || "",
    hasPermanentNote: !!document.querySelector(".inst-note"),
    hasHelpBtn: !!document.querySelector(".help-pill"),
    summaryText: document.querySelector(".inst-summary")?.innerText || "",
    overflow: document.documentElement.scrollWidth > innerWidth,
    modelTotal: M.installmentSummary.total,
  })`);
  assert.equal(billsState.activeCount, 4, "Livraria (lançada) + Farmácia + Shopee válida (em processamento) + Loja Teste (prevista)");
  assert.equal(billsState.modelTotal, 38000, "80 + 50 + 150 + 100 = 380 (Shopee cancelada excluída)");
  assert.equal(billsState.hasPermanentNote, false, "Texto permanente sobre estimativas removido");
  assert.equal(billsState.hasHelpBtn, true, "Botão circular ? presente");
  assert.match(billsState.summaryText, /Lançadas \(1\)/);
  assert.match(billsState.summaryText, /Em processamento \(2\)/);
  assert.match(billsState.summaryText, /Previstas \(1\)/);
  assert.match(billsState.cancelledSummary, /1 parcela cancelada com estorno/);
  assert.equal(billsState.overflow, false, "Sem overflow em 360px");

  // Abrir modal glossário pelo botão ? Liquid Glass
  await cdp.eval('document.querySelector(".help-pill").click()');
  await cdp.waitFor('!!document.querySelector("dialog[open] .glossary-list")');
  const glossaryText = await cdp.eval('document.querySelector("dialog[open]").innerText');
  assert.match(glossaryText, /Lançadas/);
  assert.match(glossaryText, /fatura foi fechada nem paga/i);
  assert.match(glossaryText, /Em processamento/);
  assert.match(glossaryText, /Previstas/);
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.waitFor('!document.querySelector("dialog[open]")');

  // Abrir deck da compra Loja Teste (3/6 prevista em dez/2026)
  await cdp.eval(`
    [...document.querySelectorAll(".inst-section > .inst-line")].find(el => el.innerText.includes("Loja Teste")).click();
  `);
  await cdp.waitFor('!!document.querySelector("dialog[open].deck-dialog .deck-card")');

  const initialDeck = await cdp.eval(`({
    counter: document.querySelector(".deck-counter")?.textContent,
    month: document.querySelector(".deck-month")?.textContent,
    amount: document.querySelector(".deck-amount")?.textContent,
    badge: document.querySelector(".deck-card .inst-badge")?.textContent,
    totalLabel: document.querySelector(".deck-total")?.innerText,
    counts: document.querySelector(".deck-counts")?.textContent,
    dialogOverflow: document.querySelector("dialog[open]").scrollWidth > document.querySelector("dialog[open]").clientWidth,
  })`);
  assert.equal(initialDeck.counter, "3/6");
  assert.match(initialDeck.month, /Dezembro de 2026/i);
  assert.match(initialDeck.amount, /100,00/);
  assert.equal(initialDeck.badge, "Prevista");
  assert.match(initialDeck.totalLabel, /Total da compra \(previsto\)/);
  assert.match(initialDeck.totalLabel, /600,00/);
  assert.match(initialDeck.counts, /2 lançadas · 4 previstas/);
  assert.equal(initialDeck.dialogOverflow, false);

  // Seta direita -> 4/6 (Janeiro de 2027) sem mudar totais do mês
  await cdp.eval('document.querySelector(".deck-next").click()');
  const afterNext = await cdp.eval(`({
    counter: document.querySelector(".deck-counter")?.textContent,
    month: document.querySelector(".deck-month")?.textContent,
    selectedM: m,
    monthTotal: M.installmentSummary.total,
  })`);
  assert.equal(afterNext.counter, "4/6");
  assert.match(afterNext.month, /Janeiro de 2027/i);
  assert.equal(afterNext.selectedM, "2026-12");
  assert.equal(afterNext.monthTotal, 38000);

  // Swipe horizontal mobile real via CDP touch (trajeto multi-passo)
  const rect = await cdp.eval(`(() => {
    const r = document.querySelector(".deck-viewport").getBoundingClientRect();
    return { x1: Math.round(r.left + r.width * 0.8), x2: Math.round(r.left + r.width * 0.2), y: Math.round(r.top + r.height * 0.5) };
  })()`);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: rect.x1, y: rect.y, id: 1 }] });
  for (const frac of [0.33, 0.66, 1]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: Math.round(rect.x1 + (rect.x2 - rect.x1) * frac), y: rect.y, id: 1 }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await cdp.eval('document.querySelector(".deck-counter")?.textContent'), "5/6");

  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: rect.x2, y: rect.y, id: 2 }] });
  for (const frac of [0.33, 0.66, 1]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: Math.round(rect.x2 + (rect.x1 - rect.x2) * frac), y: rect.y, id: 2 }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await cdp.eval('document.querySelector(".deck-counter")?.textContent'), "4/6");

  // Teclado Home -> 1/6 (Lançada), End -> 6/6, ArrowLeft -> 5/6
  await cdp.eval('document.querySelector(".deck-card").focus()');
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Home", code: "Home" });
  assert.equal(await cdp.eval('document.querySelector(".deck-card .inst-badge")?.textContent'), "Lançada");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End" });
  assert.equal(await cdp.eval('document.querySelector(".deck-counter")?.textContent'), "6/6");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft" });
  assert.equal(await cdp.eval('document.querySelector(".deck-counter")?.textContent'), "5/6");

  // Reduced motion: zero animações ativas
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await cdp.eval('document.querySelector(".deck-prev").click()');
  assert.equal(await cdp.eval('document.querySelector(".deck-card").getAnimations().length'), 0);
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });

  // Responsividade claro/escuro
  for (const width of [360, 384, 412, 960]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 820,
      deviceScaleFactor: width < 600 ? 2 : 1,
      mobile: width < 600,
    });
    for (const dark of [false, true]) {
      await cdp.eval(`document.body.classList.toggle("dark", ${dark})`);
      const ok = await cdp.eval(`
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector("dialog[open]").scrollWidth <= document.querySelector("dialog[open]").clientWidth
      `);
      assert.equal(ok, true, `Sem overflow em width=${width}, dark=${dark}`);
    }
  }
  await cdp.eval("dlg.close()");

  // Verificar deck da Shopee cancelada (via details colapsado)
  await cdp.eval('document.querySelector(".inst-cancelled summary").click(); document.querySelector(".inst-cancelled .inst-line").click();');
  await cdp.waitFor('!!document.querySelector("dialog[open] .deck-cancel-note")');
  assert.equal(await cdp.eval('document.querySelector(".deck-card .inst-badge")?.textContent'), "Cancelada");
  await cdp.eval("dlg.close()");

  // Verificar Extrato: layout do botão ? no cabeçalho (.sec-head), nomenclatura clara e filtragem por pessoa
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
  await cdp.eval("go(1)");
  const ledgerHeader = await cdp.eval(`(() => {
    const head = document.querySelector("main .sec-head");
    const h2 = head?.querySelector("h2");
    const help = head?.querySelector(":scope > .help-pill");
    const hr = h2?.getBoundingClientRect();
    const br = help?.getBoundingClientRect();
    return {
      hasSecHead: !!head,
      nestedInH2: !!h2?.querySelector("button"),
      ariaLabel: help?.getAttribute("aria-label") || "",
      btnType: help?.getAttribute("type") || "",
      sizeOk: !!br && br.width >= 40 && br.height >= 40,
      sameRow: !!hr && !!br && Math.abs((hr.top + hr.height / 2) - (br.top + br.height / 2)) <= 8 && br.left > hr.right - 2,
      noOverflow: document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);
  assert.equal(ledgerHeader.hasSecHead, true, "Extrato deve usar .sec-head igual Contas");
  assert.equal(ledgerHeader.nestedInH2, false, "Botão ? não deve ficar aninhado dentro de h2");
  assert.equal(ledgerHeader.ariaLabel, "Entender os valores do extrato");
  assert.equal(ledgerHeader.btnType, "button");
  assert.equal(ledgerHeader.sizeOk, true, "Alvo de toque >= 40px");
  assert.equal(ledgerHeader.sameRow, true, "Título e botão ? alinhados na mesma linha em 360px");
  assert.equal(ledgerHeader.noOverflow, true);

  const ledgerDefault = await cdp.eval('document.querySelector(".ledger-summary")?.innerText || ""');
  assert.match(ledgerDefault, /Gastos lançados/);
  assert.match(ledgerDefault, /Em processamento/);
  assert.match(ledgerDefault, /Entre minhas contas/);

  // Filtrar pessoa = Namorado (sem texto permanente de valores brutos; glossário acessível via ?)
  await cdp.eval('filter = { person: "Namorado" }; render();');
  const ledgerPerson = await cdp.eval('document.querySelector(".ledger-summary")?.innerText || ""');
  assert.match(ledgerPerson, /Transferências enviadas/);
  assert.match(ledgerPerson, /200,00/);
  assert.match(ledgerPerson, /Transferências recebidas/);
  assert.match(ledgerPerson, /40,00/);
  assert.match(ledgerPerson, /Diferença nas transferências/);
  assert.match(ledgerPerson, /160,00/);
  assert.doesNotMatch(ledgerPerson, /Um Pix recebido não reduz automaticamente/i);
  await cdp.eval('document.querySelector("main .sec-head .help-pill").click()');
  await cdp.waitFor('!!document.querySelector("dialog[open] .glossary-list")');
  assert.ok(await cdp.eval(`(()=>{
    const items=[...dlg.querySelectorAll(".glossary-item")],old=document.body.className;
    try{return items.length===5 && [false,true].every(dark=>{
      document.body.classList.toggle("dark",dark);
      return items.every((item,i)=>getComputedStyle(item.querySelector("b")).color===(dark?"rgb(209, 161, 255)":"rgb(113, 0, 184)")&&(!i||item.offsetTop-items[i-1].offsetTop-items[i-1].offsetHeight>=11));
    })}finally{document.body.className=old}
  })()`),"Cores e espaçamento do glossário 5");
  const ledgerGlossaryState = await cdp.eval(`({
    title: document.querySelector("dialog[open] h2")?.textContent || "",
    text: document.querySelector("dialog[open]")?.innerText || "",
    overflow: document.querySelector("dialog[open]").scrollWidth > document.querySelector("dialog[open]").clientWidth,
  })`);
  assert.equal(ledgerGlossaryState.title, "Entenda o extrato");
  assert.match(ledgerGlossaryState.text, /Um Pix recebido não reduz automaticamente/i);
  assert.match(ledgerGlossaryState.text, /Entre minhas contas/);
  assert.equal(ledgerGlossaryState.overflow, false, "Modal glossário do extrato sem overflow em 360px");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.waitFor('!document.querySelector("dialog[open]")');

  // Verificar preservação do aviso de transferências próprias a revisar no Extrato
  await cdp.eval(`(() => {
    D.rows.push({
      id: "pluggy:b2:orphan-ui", a: 12300, card: false, account: "Nubank · 3333",
      kind: "Pix", cat: "Same person transfer", name: "", part: "",
      date: "2026-12-14", status: "confirmado", description: "Transferência recebida",
      operation: "PIX", contact: "self-1", source: "pluggy"
    });
    go(1);
  })()`);
  const withOwnReview = await cdp.eval('document.querySelector(".ledger-summary")?.innerText || ""');
  assert.match(withOwnReview, /Ainda não sabemos se o dinheiro passou entre duas contas suas/i, "Aviso de transferências próprias a revisar preservado");
  await cdp.eval('D.rows.pop(); go(1);');

  // Limpar filtro e abrir detalhe de parcela real e lançamento comum
  await cdp.eval("go(1)");
  await cdp.eval('[...document.querySelectorAll(".party-line .line")].find(el => el.innerText.includes("Livraria Real")).click();');
  await cdp.waitFor('!!document.querySelector("dialog[open] .inst-open-deck")');
  assert.equal(await cdp.eval('document.querySelectorAll("dialog[open] input, dialog[open] select, dialog[open] form").length'), 0);
  await cdp.eval("dlg.close()");

  // 6 telas sem overflow + criação de recorrência
  for (let p = 0; p < 6; p++) {
    await cdp.eval(`go(${p})`);
    assert.equal(await cdp.eval("document.documentElement.scrollWidth <= innerWidth"), true, `Tela ${p} sem overflow`);
  }
  await cdp.eval("go(2)");
  await cdp.eval('[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "+ Previsão").click()');
  await cdp.waitFor('!!document.querySelector("dialog[open] form")');
  await cdp.eval(`
    const f = document.querySelector("dialog[open] form");
    f.elements.name.value = "Internet";
    f.elements.day.value = "12";
    f.elements.lo.value = "99,90";
    f.requestSubmit();
  `);
  await cdp.waitFor("M.plans.length === 2 && M.due === 24990");

  // Validar sw.js atualizado para amora-shell-24
  await cdp.eval('go(3)');
  for (const name of ["Férias","Emergência"]) {
    await cdp.eval(`(()=>{
      [...main.querySelectorAll("button")].find(b=>["Definir meta","+ Nova meta"].includes(b.textContent)).click();
      const form=dlg.querySelector("form");
      form.elements.name.value="${name}";
      form.elements.tag.value="Família";
      form.elements.ideal.value="150,25";
      form.elements.min.value="40";
      form.elements.scope.value="next";
      form.requestSubmit();
    })()`);
    await cdp.waitFor(`!dlg.open && M.goals.some(g=>g.name==="${name}" && g.tag==="Família")`);
  }
  await cdp.eval('main.querySelector(".goal-actions button:nth-child(2)").click()');
  await cdp.waitFor("M.goals[0].pause && M.goal.ideal===15025");
  await cdp.eval('main.querySelector(".goal-actions button:nth-child(2)").click()');
  await cdp.waitFor("!M.goals[0].pause && M.goal.ideal===30050");
  await cdp.eval(`go(4);
    for(const cat of ["Pharmacy","Leisure"]){
      const pick=document.querySelector("#sim select");
      pick.value=cat;
      pick.dispatchEvent(new Event("change",{bubbles:true}));
    }
    document.querySelector("#sim [name=ideal]").value="100";
    for(const c of document.querySelectorAll("#scenarios article")){
      c.querySelector("[name=limit]").value="90";
      c.querySelector("[name=extra]").value="25";
    }`);
  for(const width of [360,384,412,1100]){
    await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:820,deviceScaleFactor:1,mobile:true});
    for(const dark of [true,false]){
      assert.ok(await cdp.eval('document.body.classList.toggle("dark",'+dark+');document.documentElement.scrollWidth<=innerWidth'));
    }
  }
  await cdp.eval('document.querySelector("#sim").requestSubmit()');
  assert.ok(await cdp.eval('dlg.open && dlg.textContent.includes("Acima do orçamento") && dlg.textContent.includes("Ainda cabe")'));
  await cdp.eval('[...dlg.querySelectorAll("button")].find(b=>b.textContent==="Voltar").click()');
  assert.ok(await cdp.eval('M.goal.ideal===30050 && M.caps.Pharmacy==null'));
  await cdp.eval('document.querySelector("#sim").requestSubmit();dlg.querySelector("form").requestSubmit()');
  await cdp.waitFor("page===3 && M.goal.ideal===25025 && M.caps.Pharmacy===9000 && M.caps.Leisure===9000");
  assert.ok(await cdp.eval('sum(M.done)===28000 && model(D,"2027-01").goal.ideal===30050 && model(D,"2027-01").caps.Pharmacy==null'));
  await cdp.send("Emulation.setDeviceMetricsOverride",{width:360,height:820,deviceScaleFactor:1,mobile:true});
  assert.ok(await cdp.eval('document.documentElement.scrollWidth<=innerWidth'));
  await cdp.eval('main.querySelector(".sec-head .help-pill").click()');
  assert.ok(await cdp.eval('dlg.open && dlg.textContent.includes("Caixinhas.") && dlg.scrollWidth<=dlg.clientWidth'));
  assert.ok(await cdp.eval(`(()=>{
    const items=[...dlg.querySelectorAll(".glossary-item")],old=document.body.className;
    try{return items.length===3 && [false,true].every(dark=>{
      document.body.classList.toggle("dark",dark);
      return items.every((item,i)=>getComputedStyle(item.querySelector("b")).color===(dark?"rgb(209, 161, 255)":"rgb(113, 0, 184)")&&(!i||item.offsetTop-items[i-1].offsetTop-items[i-1].offsetHeight>=11));
    })}finally{document.body.className=old}
  })()`),"Cores e espaçamento do glossário 3");
  await cdp.eval("dlg.close()");
  console.log("AMORA-003 UI OK");
  const bankCheck=await cdp.eval(`(()=>{
    go(0);
    D.today=m+"-10";
    const accounts=["Nu Pagamentos S.A. - Instituição de Pagamento · 111111","gold · 222222","Banco Santander Pessoa Física · 333333","FREE VISA     · 444444"].map((name,i)=>({name,card:!!(i%2),balance:10000}));
    D.s.bankSnapshot={asof:D.today,accounts};
    M={...M,month:accounts.map(a=>({account:a.name,card:a.card})),installments:[],cancelledInstallments:[]};
    modal("Contas e cartões",bankPosition());
    const names=[...dlg.querySelectorAll(".bank-group")].map(x=>x.innerText);
    const ok=dlg.scrollWidth<=dlg.clientWidth;
    const opts=sourceOptions(M.month);
    const matches=M.month.filter(x=>matchesSource(x.account,"bank:Nubank",bankCatalog())).length;
    dlg.close();
    M={...M,installments:[1,3].map((i)=>({account:accounts[i].name,person:"Loja",status:"confirmado",state:"confirmada",cost:i*10000,month:m,part:"1/2"})),cancelledInstallments:[]};
    filter={cardPick:accounts[1].name};
    main.innerHTML=bills();
    const total=main.querySelector(".inst-summary").textContent;
    const lines=main.querySelectorAll(".inst-line").length;
    main.querySelector(".pick-card").click();
    const selected=dlg.querySelector("select").selectedOptions[0].text;
    dlg.close();go(5);
    const help=main.querySelectorAll(".help-pill").length;
    main.querySelector(".help-pill").click();
    return {total,lines,selected,names,ok,opts:opts.map(x=>x[1]),matches,help,open:dlg.open};
  })()`);
  assert.equal(bankCheck.lines,1);assert.match(bankCheck.total,/100,00/);assert.doesNotMatch(bankCheck.total,/400,00/);
  assert.equal(bankCheck.selected,"Nubank · Gold");
  assert.equal(bankCheck.names.length,2);
  assert.match(bankCheck.names[0],/Nubank[\s\S]*Saldo em conta[\s\S]*Gold/i);
  assert.match(bankCheck.names[1],/Santander[\s\S]*Free Visa/i);
  assert.doesNotMatch(bankCheck.names.join(" ")+bankCheck.opts.join(" "),/Pagamentos|Pessoa Física|111111|Consulta de/);
  assert.equal(bankCheck.matches,2);assert.ok(bankCheck.ok&&bankCheck.help===4&&bankCheck.open);
  console.log("AMORA-005 bancos e ajuda em 360px OK");
  await cdp.eval('dlg.close();modal("Teste","<p>Conteúdo</p>")');
  await cdp.waitFor('dlg.open');
  const bounds=await cdp.eval('(()=>{const r=dlg.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
  for(const [type,buttons] of [["mousePressed",1],["mouseReleased",0]])await cdp.send("Input.dispatchMouseEvent",{type,x:bounds.x,y:bounds.y,button:"left",buttons,clickCount:1});
  assert.ok(await cdp.eval("dlg.open"));
  for(const [type,buttons] of [["mousePressed",1],["mouseReleased",0]])await cdp.send("Input.dispatchMouseEvent",{type,x:2,y:2,button:"left",buttons,clickCount:1});
  await cdp.waitFor("!dlg.open");
  console.log("AMORA-007 clique interno e externo OK");
  await cdp.eval(`(()=>{
    m=D.today.slice(0,7);
    const lot={name:"Produto",product:"CDB",bank:"Banco",active:true,
      events:[],balance:10200,profit:200,checked:D.today};
    window.fixture={asof:D.today,accounts:[{name:"Banco",balance:0}],portfolio:{
      asof:D.today,lots:{a:{...lot,series:"a".repeat(24),rateLabel:"90% do CDI"},
        b:{...lot,series:"b".repeat(24),rateLabel:"105% do CDI",events:[{date:D.today,type:"SELL",a:500}]}}}};
    D.s.bankSnapshot=window.fixture;
    go(3);
    main.querySelector(".reserve-open").click();
  })()`);
  assert.ok(await cdp.eval('dlg.textContent.includes("90% do CDI")&&!dlg.textContent.includes("105%")&&main.querySelectorAll(".reserve-open").length===2'));
  assert.ok(await cdp.eval('(()=>{const [a,b]=dlg.querySelectorAll(".reserve-actions button");return b.getBoundingClientRect().top-a.getBoundingClientRect().bottom>=10})()'));
  await cdp.eval(`(()=>{
    dlg.close();
    main.querySelector(".reserve-piece .pencil").click();
    dlg.querySelector("input").value="Viagem";
    dlg.querySelector("form").requestSubmit();
  })()`);
  await cdp.waitFor('!dlg.open && D.s["bucket:"+"a".repeat(24)]==="Viagem"');
  await cdp.eval('D.s.bankSnapshot=window.fixture;go(3)');
  assert.ok(await cdp.eval('main.querySelector(".reserve-open").textContent.includes("Viagem")&&!main.querySelectorAll(".reserve-open")[1].textContent.includes("Viagem")'));
  await cdp.eval('go(6)');
  assert.ok(await cdp.eval('!main.textContent.match(/A conferir|Ajustar previsões|Identificar dinheiro/) && main.textContent.includes("Débito hoje")'));
  await cdp.eval('document.querySelectorAll(".pay-dots button")[1].click()');
  await cdp.waitFor('document.querySelectorAll(".pay-dots button")[1].getAttribute("aria-pressed")==="true"');
  await cdp.eval('document.querySelector("#payment-card").previousElementSibling.querySelector("button").click()');
  assert.ok(await cdp.eval('dlg.open && dlg.textContent.includes(periodName(shift(m,1))) && dlg.querySelectorAll(".glossary-item b").length===4 && dlg.scrollWidth<=dlg.clientWidth'));
  assert.ok(await cdp.eval('paymentSummary({running:0}).includes("Quanto pode sobrar") && paymentSummary({running:-3000}).includes("Quanto pode faltar") && paymentSummary({running:null}).includes("Indisponível")'));
  await cdp.eval('dlg.close()');
  const slide=await cdp.eval('(()=>{const t=document.querySelector(".pay-track");t.scrollIntoView({block:"center",behavior:"instant"});const r=t.getBoundingClientRect();return {x:r.left+24,y:r.top+30,w:r.width}})()');
  for(let i=0;i<=8;i++){
    await cdp.send("Input.dispatchTouchEvent",{type:i?"touchMove":"touchStart",touchPoints:[{x:slide.x+i*(slide.w-48)/8,y:slide.y,id:7}]});
    await new Promise(r=>setTimeout(r,20));
  }
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await cdp.waitFor('document.querySelector(".pay-dots button").getAttribute("aria-pressed")==="true"');
  console.log("AMORA-011 swipe mensal, apelidos, produtos e espaçamento OK");
  for(const width of [360,384,412,1024]){
    await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:800,deviceScaleFactor:2,mobile:true});
    for(const page of [3,6])assert.ok(await cdp.eval("go("+page+");document.documentElement.scrollWidth<=innerWidth"));
  }
  console.log("AMORA-010 CDB, navegação mensal e previsão sem formulário OK");
  await cdp.eval(`(()=>{
    const base={source:"pluggy",date:D.today,status:"confirmado",account:"A",card:false};
    D.rows=[{...base,id:"entrada",kind:"Pix",a:1200,operation:"PIX",cat:"Same person transfer"},
      {...base,id:"pagamento",kind:"Compra",cat:"Casa",a:-3500}];
    go(6);
    edit(M.done.find(x=>x.id==="entrada"));
    [...dlg.querySelectorAll("button")].find(b=>b.textContent.includes("Veio de outra")).click();
    const form=dlg.querySelector("form");
    form.elements.payment.value="pagamento";
    form.requestSubmit();
  })()`);
  await cdp.waitFor('!dlg.open && D.s["fund:entrada"]?.payment==="pagamento"');
  await cdp.eval('go(7)');
  await cdp.waitFor('document.querySelector("#advanced-content")?.textContent.includes("Receitas e compromissos")');
  await cdp.eval('document.querySelector("#advanced-horizon").value="12";document.querySelector("#advanced-horizon").dispatchEvent(new Event("change"))');
  await cdp.waitFor('document.querySelectorAll("#advanced-projection .pay-slide").length===12');
  assert.ok(await cdp.eval('document.querySelector("#advanced-projection .pay-track").scrollWidth>document.querySelector("#advanced-projection .pay-track").clientWidth'));
  await cdp.eval('document.querySelectorAll("#advanced-projection .pay-dots button")[11].click()');
  await cdp.waitFor('document.querySelectorAll("#advanced-projection .pay-dots button")[11].getAttribute("aria-pressed")==="true"');
  await cdp.eval('document.querySelector("#advanced-horizon").value="4";document.querySelector("#advanced-horizon").dispatchEvent(new Event("change"))');
  await cdp.waitFor('document.querySelectorAll("#advanced-projection .pay-slide").length===4');

  await cdp.eval('[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="Divisão de despesas").click()');
  assert.ok(await cdp.eval('!document.querySelector("[data-advanced-section=details]").hidden && getComputedStyle(document.querySelector(".advanced-nav")).position==="sticky"'));
  await cdp.eval('document.querySelector(".advanced-nav button").click()');
  assert.ok(await cdp.eval('!document.querySelector("[data-advanced-section=overview]").hidden'));
  await cdp.eval('document.querySelectorAll(".advanced-nav button")[2].click();go(3);go(7)');
  await cdp.waitFor('document.querySelector("[data-advanced-section=overview]")?.hidden===false');
  await cdp.eval('[...document.querySelectorAll(".advanced-nav button")][1].click()');
  assert.ok(await cdp.eval('!document.querySelector("[data-advanced-section=entries]").hidden && document.querySelector("[data-advanced-section=overview]").hidden'));
  await cdp.eval(`[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="+ Receita").click();
    const form=dlg.querySelector("form");
    form.elements.label.value="Receita teste";
    for(const key of ["min","typical","max"])form.elements[key].value="100";
    form.requestSubmit();`);
  await cdp.waitFor('!dlg.open && document.querySelector("#advanced-content")?.textContent.includes("Receita teste")');
  await cdp.eval(`(()=>{[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="+ Compromisso").click();
    const f=dlg.querySelector("form");f.elements.label.value="Despesa teste";for(const k of ["min","typical","max"])f.elements[k].value="80";f.requestSubmit();})()`);
  await cdp.waitFor('!dlg.open && document.querySelector("#advanced-content")?.textContent.includes("Despesa teste")');
  await cdp.eval('[...document.querySelectorAll(".advanced-nav button")][2].click()');
  await cdp.eval(`(()=>{[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="+ Dividir despesa").click();const f=dlg.querySelector("form");f.elements.other.value="Pessoa teste";f.elements.splitMode.value="proportional";f.elements.splitMode.dispatchEvent(new Event("change"));f.elements.selfIncome.value="2000";f.elements.otherIncome.value="3000";f.requestSubmit();})()`);
  await cdp.waitFor('!dlg.open && document.querySelector("#advanced-content")?.textContent.includes("Sua parte")');
  await cdp.eval(`(()=>{[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="+ Destinar receita").click();const f=dlg.querySelector("form");f.elements.amount.value="20";f.requestSubmit();})()`);
  await cdp.waitFor('!dlg.open && document.querySelector("#advanced-content")?.textContent.includes("Reservado no plano")');
  await cdp.eval(`(()=>{[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="+ Salvar cenário").click();const f=dlg.querySelector("form");f.elements.label.value="Cenário teste";for(const k of ["min","typical","max"])f.elements[k].value="120";f.requestSubmit();})()`);
  await cdp.waitFor('!dlg.open && document.querySelector("#advanced-content")?.textContent.includes("Cenário teste")');
  await cdp.eval('[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="Visualizar").click()');
  await cdp.waitFor('document.querySelector("#advanced-content")?.textContent.includes("Em visualização")');
  assert.ok(await cdp.eval('document.querySelector("#advanced-content").textContent.includes("O que merece atenção")'));
  const report=await cdp.eval(`(()=>{let html="";const original=window.open;window.open=()=>({document:{open(){},write(s){html=s},close(){},getElementById(){return {}}}});try{[...document.querySelectorAll("#advanced-content button")].find(b=>b.textContent==="Exportar relatório / PDF").click();return html;}finally{window.open=original;}})()`);
  assert.match(report,/Projeção mensal/);
  assert.match(report,/Resumo executivo/);
  assert.match(report,/Cenário teste/);
  assert.match(report,/Divisão de despesas/);
  assert.doesNotMatch(report,/pluggy:b1:sal/);
  // AMORA-014: Summary slide deck, income modal, interactive simulator, and modal-based household split on 360px + dark mode
  await cdp.eval('document.querySelector(".advanced-nav button").click()');
  await cdp.waitFor('document.querySelectorAll("#planning-summary-deck .pay-slide").length===3');
  assert.ok(await cdp.eval('document.querySelectorAll("#planning-summary-deck .help-pill").length===3'));
  await cdp.eval('document.querySelectorAll("#planning-summary-deck .pay-dots button")[1].click()');
  await cdp.waitFor('document.querySelectorAll("#planning-summary-deck .pay-dots button")[1].getAttribute("aria-pressed")==="true"');
  await cdp.eval('document.querySelectorAll("#planning-summary-deck .pay-dots button")[0].click()');
  await cdp.waitFor('document.querySelectorAll("#planning-summary-deck .pay-dots button")[0].getAttribute("aria-pressed")==="true"');
  await cdp.eval('[...document.querySelectorAll("#planning-summary-deck button")].find(b=>b.textContent==="Ver entradas e ajustar").click()');
  await cdp.waitFor('dlg.open && dlg.textContent.includes("Suas entradas")');
  assert.ok(await cdp.eval('dlg.scrollWidth<=dlg.clientWidth'));
  await cdp.eval('[...dlg.querySelectorAll("button")].find(b=>b.textContent.includes("renda é variável")).click()');
  await cdp.waitFor('!dlg.open && D.s["income:rules"]?.mode==="variable"');
  await cdp.waitFor('document.querySelector("#advanced-sim-out")?.textContent.length>0');
  await cdp.eval('document.querySelector(\'[data-sim-mode="frequent_expense"]\').click()');
  await cdp.waitFor('document.querySelector("#advanced-sim-out")?.textContent.includes("Custo 2 meses")');
  await cdp.eval('document.querySelector(\'[data-sim-mode="extra_income"]\').click()');
  await cdp.waitFor('document.querySelector("#advanced-sim-out")?.textContent.includes("Reserva sugerida")');
  await cdp.eval('document.querySelectorAll(".advanced-nav button")[2].click()');
  await cdp.waitFor('document.querySelector("#house-split")!==null');
  await cdp.eval('document.querySelector("#house-pick-items").click()');
  await cdp.waitFor('dlg.open && dlg.textContent.includes("Contas da casa")');
  assert.ok(await cdp.eval('dlg.scrollWidth<=dlg.clientWidth'));
  await cdp.eval('dlg.close()');
  await cdp.eval('document.querySelector("#house-compare-btn").click()');
  await cdp.waitFor('dlg.open && dlg.textContent.includes("Comparação do rateio")');
  assert.ok(await cdp.eval('dlg.scrollWidth<=dlg.clientWidth'));
  await cdp.eval('dlg.close()');
  await cdp.eval('document.querySelector(\'[data-house-mode="custom"]\').click();const sl=document.querySelector("#house-bps-slider");sl.value="40";sl.dispatchEvent(new Event("input"));');
  await cdp.waitFor('document.querySelector("#house-pct-label")?.textContent==="40,0%"');
  await cdp.eval('document.querySelector("#house-save-btn").click()');
  await cdp.waitFor('D.s["split:house"]?.mode==="custom" && D.s["split:house"]?.selfBps===4000');
  for(const width of [360,384,412]){
    await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:820,deviceScaleFactor:1,mobile:true});
    for(const tabIdx of [0,2]){
      await cdp.eval('document.querySelectorAll(".advanced-nav button")['+tabIdx+'].click()');
      for(const dark of [true,false]){
        assert.ok(await cdp.eval('document.body.classList.toggle("dark",'+dark+');document.documentElement.scrollWidth<=innerWidth'));
      }
    }
  }
  await cdp.eval('document.body.classList.toggle("dark",false)');
  // Render the exact generated report and print an actual PDF via Chromium.
  await cdp.eval(`document.open();document.write(${JSON.stringify(report)});document.close();true`);
  const pdf=await cdp.send("Page.printToPDF",{printBackground:true,paperWidth:8.27,paperHeight:11.69});
  const pdfPath=path.join(tmpDir,"planning.pdf");
  fs.writeFileSync(pdfPath,Buffer.from(pdf.data,"base64"));
  assert.ok(fs.statSync(pdfPath).size>1000);
  const pdfText=execFileSync("pdftotext",[pdfPath,"-"],{encoding:"utf8"});
  assert.match(pdfText,/Projeção mensal/);
  assert.match(pdfText,/Cenário teste/);
  assert.doesNotMatch(pdfText,/pluggy:b1:sal/);
  const swText = await (await fetch(`http://127.0.0.1:${APP_PORT}/sw.js`)).text();
  assert.match(swText, /amora-shell-59/);

  assert.deepEqual(cdp.exceptions, [], "Zero erros JS em runtime");
  ws.close();
  console.log("UI mobile, glossário ?, swipe, teclado, reduced-motion, filtragem pessoa, estorno Shopee, transf. própria e recorrências OK");
} finally {
  chrome.kill();
  server.kill();
  await Promise.all([
    new Promise((r) => chrome.once("exit", r)),
    new Promise((r) => server.once("exit", r)),
  ]);
  await new Promise((r) => setTimeout(r, 150));
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
  } catch {}
}
