const { model, sum } = require("../../src/frontend/engine");
const assert = require("node:assert/strict");

function bankRow(id, overrides = {}) {
  return {
    id,
    source: "pluggy",
    account: "Santander · 1111",
    card: false,
    kind: "Pix",
    operation: "PIX",
    cat: "Same person transfer",
    name: "",
    description: "Transferência",
    contact: "self-hmac-1",
    a: -100000,
    date: "2026-12-05",
    status: "confirmado",
    part: "",
    ...overrides,
  };
}

function cardRow(id, overrides = {}) {
  return {
    id,
    source: "pluggy",
    account: "Cartão · 9999",
    card: true,
    kind: "Parcela",
    operation: "PAGAMENTO",
    cat: "Shopping",
    name: "Loja Exemplo",
    description: "Loja Exemplo",
    a: -10000,
    date: "2026-12-09",
    status: "confirmado",
    part: "1/2",
    ...overrides,
  };
}

// =========================================================================
// 1. TRANSFERÊNCIAS PRÓPRIAS (Santander <-> Nubank, salário, terceiros, ambiguidade)
// =========================================================================
{
  const rows = [
    // Salário recebido no Santander (NUNCA confundir com transferência própria)
    bankRow("pluggy:s:sal", {
      account: "Santander · 1111",
      kind: "Salário",
      operation: "FOLHA_PAGAMENTO",
      cat: "Salary",
      name: "Empresa Empregadora",
      contact: "emp-hmac",
      a: 500000,
      date: "2026-12-05",
    }),
    // Transferência própria Santander -> Nubank (mesmo dia, mesmo contact, Same person transfer)
    bankRow("pluggy:s:out1", {
      account: "Santander · 1111",
      a: -400000,
      date: "2026-12-05",
    }),
    bankRow("pluggy:n:in1", {
      account: "Nubank · 2222",
      a: 400000,
      date: "2026-12-05",
    }),
    // Transferências repetidas idênticas no mesmo dia (2x R$ 500 -> 2x R$ 500)
    bankRow("pluggy:s:rep1", { account: "Santander · 1111", a: -50000, date: "2026-12-06" }),
    bankRow("pluggy:s:rep2", { account: "Santander · 1111", a: -50000, date: "2026-12-06" }),
    bankRow("pluggy:n:rep1", { account: "Nubank · 2222", a: 50000, date: "2026-12-06" }),
    bankRow("pluggy:n:rep2", { account: "Nubank · 2222", a: 50000, date: "2026-12-06" }),
    // Transferência em virada de dia (+1 dia)
    bankRow("pluggy:s:d1", { account: "Santander · 1111", a: -30000, date: "2026-12-07" }),
    bankRow("pluggy:n:d1", { account: "Nubank · 2222", a: 30000, date: "2026-12-08" }),
    // Par ausente (Same person transfer sem contraparte conectada -> revisar, NÃO neutralizar)
    bankRow("pluggy:n:orphan", { account: "Nubank · 2222", a: 25000, date: "2026-12-10" }),
    // Terceiros (Namorado: envia R$ 200 e recebe R$ 40 de troco -> preservar bruto!)
    bankRow("pluggy:n:nam1", {
      account: "Nubank · 2222",
      cat: "Transfers",
      name: "Namorado",
      contact: "namorado-hmac",
      a: -20000,
      date: "2026-12-11",
    }),
    bankRow("pluggy:n:nam2", {
      account: "Nubank · 2222",
      cat: "Transfers",
      name: "Namorado",
      contact: "namorado-hmac",
      a: 4000,
      date: "2026-12-11",
    }),
    // Pagamento de fatura (nunca confundir com transferência própria)
    bankRow("pluggy:n:fat", {
      account: "Nubank · 2222",
      kind: "Fatura",
      operation: "PAGAMENTO_FATURA",
      cat: "Credit card payment",
      contact: null,
      a: -120000,
      date: "2026-12-12",
    }),
  ];

  const dec = model({ s: {}, rows }, "2026-12");
  const byId = new Map(dec.all.map((r) => [r.id, r]));

  // Salário preservado intacto
  assert.equal(byId.get("pluggy:s:sal").ownTransfer, false);
  assert.equal(byId.get("pluggy:s:sal").income, 500000);

  // 4 pares próprios neutralizados (out1/in1, rep1/rep1, rep2/rep2, d1/d1 = 8 registros)
  assert.equal(dec.ownTransfers.length, 8);
  for (const id of ["pluggy:s:out1", "pluggy:n:in1", "pluggy:s:rep1", "pluggy:n:rep1", "pluggy:s:rep2", "pluggy:n:rep2", "pluggy:s:d1", "pluggy:n:d1"]) {
    const r = byId.get(id);
    assert.equal(r.ownTransfer, true, id + " deve ser transferência própria");
    assert.equal(r.cost, 0);
    assert.equal(r.income, 0);
    assert.equal(r.flow, 0);
  }
  // Fluxo por conta preservado (accountFlow)
  assert.equal(byId.get("pluggy:s:out1").accountFlow, -400000);
  assert.equal(byId.get("pluggy:n:in1").accountFlow, 400000);

  // Par ausente sinalizado para revisão e NÃO neutralizado
  assert.equal(byId.get("pluggy:n:orphan").ownTransfer, false);
  assert.equal(byId.get("pluggy:n:orphan").ownTransferReview, true);
  assert.equal(byId.get("pluggy:n:orphan").ownTransferReviewReason, "missing_pair");
  assert.equal(byId.get("pluggy:n:orphan").income, 25000);

  // Pix terceiros (Namorado): valores brutos preservados sem abater troco automaticamente
  assert.equal(byId.get("pluggy:n:nam1").ownTransfer, false);
  assert.equal(byId.get("pluggy:n:nam1").cost, 20000);
  assert.equal(byId.get("pluggy:n:nam2").ownTransfer, false);
  assert.equal(byId.get("pluggy:n:nam2").income, 4000);

  // Renda total confirmada = salário (500000) + órfão não neutralizado (25000) + troco bruto (4000) = 529000 (SEM os 530000 de transferências próprias!)
  assert.equal(sum(dec.done, (x) => x.income), 529000);
  // Gasto confirmado = apenas Pix Namorado (20000) (SEM os 530000 de transferências próprias nem fatura!)
  assert.equal(sum(dec.done), 20000);
}

// 1b. Ambiguidade assimétrica (2 saídas vs 1 entrada mesmo dia/valor) -> NÃO adivinhar!
{
  const rows = [
    bankRow("pluggy:s:a1", { account: "Santander · 1111", a: -50000, date: "2026-12-10" }),
    bankRow("pluggy:s:a2", { account: "Santander · 1111", a: -50000, date: "2026-12-10" }),
    bankRow("pluggy:n:a1", { account: "Nubank · 2222", a: 50000, date: "2026-12-10" }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.ownTransfers.length, 0, "Empate assimétrico não deve ser pareado automaticamente");
  assert.equal(dec.ownTransferReviews.length, 3);
  assert.equal(dec.all.every((x) => x.ownTransferReviewReason === "ambiguous_pair"), true);
}

// 1c. Evidência insuficiente (Transfers sem contact/nome em contas diferentes) vs valores diferentes vs datas >2d
{
  const rows = [
    // Evidência fraca (sem contact, sem Same person transfer) -> revisar sem neutralizar
    bankRow("pluggy:s:w1", { account: "Santander · 1111", cat: "Transfers", contact: null, a: -12345, date: "2026-12-02" }),
    bankRow("pluggy:n:w1", { account: "Nubank · 2222", cat: "Transfers", contact: null, a: 12345, date: "2026-12-02" }),
    // Valores diferentes por 1 centavo -> não parear
    bankRow("pluggy:s:v1", { account: "Santander · 1111", a: -10000, date: "2026-12-03" }),
    bankRow("pluggy:n:v1", { account: "Nubank · 2222", a: 9999, date: "2026-12-03" }),
    // Data > 2 dias -> não parear
    bankRow("pluggy:s:t1", { account: "Santander · 1111", a: -77700, date: "2026-12-01" }),
    bankRow("pluggy:n:t1", { account: "Nubank · 2222", a: 77700, date: "2026-12-05" }),
    // Contatos conflitantes (terceiros) -> NUNCA parear
    bankRow("pluggy:s:c1", { account: "Santander · 1111", cat: "Transfers", contact: "terceiro-1", a: -88800, date: "2026-12-04" }),
    bankRow("pluggy:n:c1", { account: "Nubank · 2222", cat: "Transfers", contact: "terceiro-2", a: 88800, date: "2026-12-04" }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.ownTransfers.length, 0);
  const byId = new Map(dec.all.map((r) => [r.id, r]));
  assert.equal(byId.get("pluggy:s:w1").ownTransferReviewReason, "insufficient_evidence");
  assert.equal(byId.get("pluggy:n:w1").ownTransferReviewReason, "insufficient_evidence");
  assert.equal(byId.get("pluggy:s:c1").ownTransferReview, false, "Contatos conflitantes não são transferência própria");
}

// =========================================================================
// 2. PETLOVE — Deriva de data na virada de mês (dia 01 <-> dia 28/29) + duplicata pendente/confirmada
// =========================================================================
{
  const pet12Dates = [
    ["1/12", "2026-06-01", "confirmado"],
    ["2/12", "2026-06-28", "confirmado"],
    ["3/12", "2026-07-29", "confirmado"],
    ["4/12", "2026-08-29", "confirmado"],
    ["5/12", "2026-09-28", "confirmado"],
    ["6/12", "2026-10-29", "confirmado"],
    ["7/12", "2026-11-28", "pendente"],
    ["8/12", "2027-01-01", "pendente"],
    ["9/12", "2027-02-01", "pendente"],
    ["10/12", "2027-03-01", "pendente"],
    ["11/12", "2027-04-01", "pendente"],
    ["12/12", "2027-05-01", "pendente"],
  ];
  const rows = pet12Dates.map(([part, date, status], idx) =>
    cardRow("pluggy:pet12:" + idx, {
      name: "",
      description: "Petlove*4321 " + part,
      cat: "Pet supplies and vet",
      part,
      date,
      status,
      a: -15000,
    }),
  );
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installmentGroups.length, 1, "12 parcelas com deriva 28/29<->01 devem formar 1 único grupo");
  assert.equal(dec.installments.length, 0, "Sem duplicatas fantasmas 7/12 e 8/12 em dez/2026");
  assert.equal(dec.future.length, 0, "Todas as 12 parcelas já existem, zero projeção futura");
  assert.equal(model({ s: {}, rows }, "2026-11").installments[0].part, "7/12");
  assert.equal(model({ s: {}, rows }, "2027-01").installments[0].part, "8/12");
}

// 2b. Duplicata pendente substituída por confirmada com mesmo identificador de pedido vs compras distintas
{
  const rows = [
    // Mesma compra (mesmo código #654321, mesmo dia, mesmo valor, confirmada + pendente)
    cardRow("pluggy:pet2:conf", {
      name: "Petlove",
      description: "Petlove Pedido 654321",
      part: "1/2",
      date: "2026-11-05",
      status: "confirmado",
      a: -9900,
    }),
    cardRow("pluggy:pet2:pend", {
      name: "Petlove",
      description: "Petlove Pedido 654321",
      part: "1/2",
      date: "2026-11-05",
      status: "pendente",
      a: -9900,
    }),
    // Compra genuinamente distinta no mesmo dia e valor com OUTRO código (#777888)
    cardRow("pluggy:pet2:other", {
      name: "Petlove",
      description: "Petlove Pedido 777888",
      part: "1/2",
      date: "2026-11-05",
      status: "confirmado",
      a: -9900,
    }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  // Registro pendente NÃO foi apagado de all, mas foi marcado supersededBy
  assert.equal(dec.all.length, 3);
  assert.equal(dec.all.find((r) => r.id === "pluggy:pet2:pend").supersededBy, "pluggy:pet2:conf");
  // Apenas 2 grupos ativos (#654321 e #777888), não 3!
  assert.equal(dec.installmentGroups.length, 2);
  assert.equal(dec.installments.length, 2);
  assert.equal(dec.installmentSummary.total, 19800);
  assert.deepEqual(
    dec.installments.map((x) => x.groupLabel).sort(),
    ["#654321", "#777888"],
  );
}

// =========================================================================
// 3. SHOPEE — Compra duplicada + cancelamento com estorno integral vs parcial vs ambíguo
// =========================================================================
{
  const rows = [
    // Duas compras idênticas 2x de R$ 150 (= R$ 300 cada) em 09/12/2026
    cardRow("pluggy:sh:a1", { name: "Shopee", description: "Shopee *Loja", part: "1/2", date: "2026-12-09", status: "pendente", a: -15000 }),
    cardRow("pluggy:sh:b1", { name: "Shopee", description: "Shopee *Loja", part: "1/2", date: "2026-12-09", status: "pendente", a: -15000 }),
    cardRow("pluggy:sh:a2", { name: "Shopee", description: "Shopee *Loja", part: "2/2", date: "2027-01-09", status: "pendente", a: -15000 }),
    cardRow("pluggy:sh:b2", { name: "Shopee", description: "Shopee *Loja", part: "2/2", date: "2027-01-09", status: "pendente", a: -15000 }),
    // Crédito/estorno integral de UMA compra (R$ 300) em 11/12/2026
    cardRow("pluggy:sh:ref", {
      kind: "Revisar",
      operation: "OUTROS",
      cat: "Online shopping",
      name: "",
      description: "Crédito de Shopee *Loja",
      part: "",
      date: "2026-12-11",
      status: "pendente",
      a: 30000,
    }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installmentGroups.length, 1, "Apenas a compra válida permanece ativa");
  assert.equal(dec.cancelledInstallmentGroups.length, 1, "A compra cancelada é reconciliada separadamente");
  assert.equal(dec.installments.length, 1);
  assert.equal(dec.installments[0].part, "1/2");
  assert.equal(dec.installmentSummary.total, 15000);
  assert.equal(dec.cancelledInstallments.length, 1);
  // Todos os registros originais preservados no histórico
  assert.equal(dec.all.length, 5);
  assert.equal(dec.all.find((r) => r.id === "pluggy:sh:ref").review, false);
  assert.ok(dec.all.find((r) => r.id === "pluggy:sh:ref").cancelRefundFor);

  // Virada de ano (jan/2027): apenas 1 compra ativa (2/2), projeções da cancelada interrompidas
  const jan = model({ s: {}, rows }, "2027-01");
  assert.equal(jan.installments.length, 1);
  assert.equal(jan.installmentSummary.total, 15000);
  assert.equal(jan.future.length, 0);
}

// 3b. Compra cancelada COM parcelas futuras projetadas -> deve interromper projeções futuras!
{
  const rows = [
    cardRow("pluggy:shf:1", { name: "Shopee", description: "Shopee *Pedido", part: "1/4", date: "2026-10-10", status: "confirmado", a: -10000 }),
    cardRow("pluggy:shf:ref", {
      kind: "Estorno",
      operation: "ESTORNO",
      cat: "Refund",
      name: "Shopee",
      description: "Estorno Shopee *Pedido",
      part: "",
      date: "2026-10-15",
      status: "confirmado",
      a: 40000,
    }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installmentGroups.length, 0);
  assert.equal(dec.installments.length, 0, "Parcela 3/4 não deve aparecer em dezembro após cancelamento integral");
  assert.equal(dec.future.length, 0, "Projeções futuras interrompidas");
}

// 3c. Estorno parcial, cashback, data anterior e empate heterogêneo ambíguo -> NÃO cancelar automaticamente!
{
  // Estorno parcial (R$ 100 de uma compra de R$ 300)
  const partialRows = [
    cardRow("pluggy:p:1", { name: "Shopee", description: "Shopee", part: "1/3", date: "2026-12-01", a: -10000 }),
    cardRow("pluggy:p:ref", { kind: "Estorno", operation: "ESTORNO", name: "Shopee", description: "Estorno parcial Shopee", part: "", date: "2026-12-05", a: 10000 }),
  ];
  const mPartial = model({ s: {}, rows: partialRows }, "2026-12");
  assert.equal(mPartial.installmentGroups.length, 1, "Estorno parcial nunca cancela compra");
  assert.equal(mPartial.all.find((r) => r.id === "pluggy:p:ref").partialRefundReview, true);

  // Cashback (mesmo valor, mas Cashback nunca cancela)
  const cbRows = [
    cardRow("pluggy:cb:1", { name: "Shopee", description: "Shopee", part: "1/2", date: "2026-12-01", a: -5000 }),
    cardRow("pluggy:cb:ref", { kind: "Revisar", operation: "OUTROS", cat: "Cashback", name: "Shopee", description: "Cashback Shopee", part: "", date: "2026-12-03", a: 10000 }),
  ];
  assert.equal(model({ s: {}, rows: cbRows }, "2026-12").installmentGroups.length, 1);

  // Estorno com data anterior à compra -> nunca cancela
  const earlyRows = [
    cardRow("pluggy:er:1", { name: "Shopee", description: "Shopee", part: "1/2", date: "2026-12-10", a: -10000 }),
    cardRow("pluggy:er:ref", { kind: "Estorno", operation: "ESTORNO", name: "Shopee", description: "Estorno Shopee", part: "", date: "2026-11-20", a: 20000 }),
  ];
  assert.equal(model({ s: {}, rows: earlyRows }, "2026-12").installmentGroups.length, 1);

  // Empate heterogêneo ambíguo (2x R$ 150 = R$ 300 E 3x R$ 100 = R$ 300 no mesmo dia + 1 estorno de R$ 300)
  const ambRows = [
    cardRow("pluggy:am:1", { name: "Shopee", description: "Shopee", part: "1/2", date: "2026-12-09", a: -15000 }),
    cardRow("pluggy:am:2", { name: "Shopee", description: "Shopee", part: "1/3", date: "2026-12-09", a: -10000 }),
    cardRow("pluggy:am:ref", { kind: "Estorno", operation: "ESTORNO", name: "Shopee", description: "Estorno Shopee", part: "", date: "2026-12-11", a: 30000 }),
  ];
  const mAmb = model({ s: {}, rows: ambRows }, "2026-12");
  assert.equal(mAmb.installmentGroups.length, 2, "Empate heterogêneo não deve adivinhar qual compra cancelar");
  assert.equal(mAmb.all.find((r) => r.id === "pluggy:am:ref").cancelReview, true);
  assert.equal(mAmb.installmentGroups.every((g) => g.cancelReview), true);
}

console.log("AMORA-002 (transferências próprias, Petlove, Shopee, casos de borda) OK");
