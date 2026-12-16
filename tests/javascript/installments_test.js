const { model, sum } = require("../../src/frontend/engine");
const assert = require("node:assert/strict");

function row(id, overrides = {}) {
  return {
    id,
    source: "pluggy",
    account: "Cartão · 0001",
    card: true,
    kind: "Parcela",
    cat: "Shopping",
    name: "Loja Exemplo",
    description: "Loja Exemplo",
    a: -10000,
    date: "2026-10-15",
    status: "confirmado",
    part: "1/6",
    ...overrides,
  };
}

// 1. Compra R$ 600 em 6 parcelas (out/2026 a mar/2027), dezembro = 3/6, virada de ano
{
  const rows = [
    row("pluggy:c:1", { date: "2026-10-15", part: "1/6" }),
    row("pluggy:c:2", { date: "2026-11-15", part: "2/6" }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installments.length, 1, "Dezembro deve listar somente 3/6");
  assert.equal(dec.installments[0].part, "3/6");
  assert.equal(dec.installments[0].month, "2026-12");
  assert.equal(dec.installments[0].cost, 10000);
  assert.equal(dec.installments[0].status, "estimado");
  assert.equal(dec.installments[0].state, "estimada");
  assert.equal(dec.installments[0].date, null, "Estimada não deve inventar data");
  assert.equal(dec.installments[0].dueDate, null, "Estimada não deve inventar vencimento");
  assert.equal(dec.installmentSummary.confirmed, 0);
  assert.equal(dec.installmentSummary.pending, 0);
  assert.equal(dec.installmentSummary.estimated, 10000);
  assert.equal(dec.installmentSummary.total, 10000);
  assert.equal(sum(dec.done), 0, "Estimada não pode entrar em gastos confirmados");

  // Deduplicação em future: 3/6, 4/6, 5/6, 6/6 uma única vez (não duplicadas por 1/6 e 2/6)
  assert.deepEqual(
    dec.future.map((x) => [x.month, x.part]),
    [
      ["2026-12", "3/6"],
      ["2027-01", "4/6"],
      ["2027-02", "5/6"],
      ["2027-03", "6/6"],
    ],
  );

  // Grupo completo para o deck: 6 itens out/2026..mar/2027, total R$ 600 estimado
  assert.equal(dec.installmentGroups.length, 1);
  const g = dec.installmentGroups[0];
  assert.equal(g.totalCost, 60000);
  assert.equal(g.totalEstimated, true);
  assert.equal(g.confirmedCount, 2);
  assert.equal(g.estimatedCount, 4);
  assert.deepEqual(
    g.items.map((x) => [x.month, x.part, x.state]),
    [
      ["2026-10", "1/6", "confirmada"],
      ["2026-11", "2/6", "confirmada"],
      ["2026-12", "3/6", "estimada"],
      ["2027-01", "4/6", "estimada"],
      ["2027-02", "5/6", "estimada"],
      ["2027-03", "6/6", "estimada"],
    ],
  );

  // Virada de ano: jan, fev, mar 2027 e nada em abr 2027
  assert.equal(model({ s: {}, rows }, "2027-01").installments[0].part, "4/6");
  assert.equal(model({ s: {}, rows }, "2027-02").installments[0].part, "5/6");
  assert.equal(model({ s: {}, rows }, "2027-03").installments[0].part, "6/6");
  assert.equal(model({ s: {}, rows }, "2027-04").installments.length, 0);
}

// 2. Importada vs estimada + pendente (sem dupla contagem)
{
  const rows = [
    row("pluggy:c:a1", { name: "Compra A", date: "2026-10-10", part: "1/6", a: -10000 }),
    row("pluggy:c:a2", { name: "Compra A", date: "2026-11-10", part: "2/6", a: -10000 }),
    row("pluggy:c:a3", { name: "Compra A", date: "2026-12-10", part: "3/6", a: -10000, status: "confirmado" }),
    row("pluggy:c:b1", { name: "Compra B", date: "2026-11-12", part: "1/4", a: -7500 }),
    row("pluggy:c:b2", { name: "Compra B", date: "2026-12-12", part: "2/4", a: -7500, status: "pendente" }),
    row("pluggy:c:c1", { name: "Compra C", date: "2026-11-20", part: "1/3", a: -5000 }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installments.length, 3);
  assert.equal(dec.installmentSummary.confirmedCount, 1);
  assert.equal(dec.installmentSummary.pendingCount, 1);
  assert.equal(dec.installmentSummary.estimatedCount, 1);
  assert.equal(dec.installmentSummary.confirmed, 10000);
  assert.equal(dec.installmentSummary.pending, 7500);
  assert.equal(dec.installmentSummary.estimated, 5000);
  assert.equal(dec.installmentSummary.realTotal, 17500);
  assert.equal(dec.installmentSummary.total, 22500);
  assert.equal(sum(dec.done), 10000, "Apenas confirmada real entra em done");
  // Compra A já tem 3/6 importada -> future começa em 4/6 (2027-01)
  assert.equal(dec.future.filter((x) => x.name === "Compra A").length, 3);
  assert.equal(dec.future.filter((x) => x.name === "Compra A")[0].part, "4/6");
  // Compra B já tem 2/4 pendente -> future começa em 3/4 (2027-01)
  assert.equal(dec.future.filter((x) => x.name === "Compra B").length, 2);
  assert.equal(dec.future.filter((x) => x.name === "Compra B")[0].part, "3/4");
}

// 3. Duplicação de fontes: mesmo id repetido e descrição sem name com sufixo n/total
{
  const rows = [
    row("pluggy:c:d1", { name: "", description: "Livraria Central - Parcela 01/04", date: "2026-10-08", part: "1/4", a: -8000, status: "pendente" }),
    row("pluggy:c:d1", { name: "", description: "Livraria Central - Parcela 01/04", date: "2026-10-08", part: "1/4", a: -8000, status: "confirmado" }),
    row("pluggy:c:d2", { name: "", description: "Livraria Central - Parcela 02/04", date: "2026-11-08", part: "2/4", a: -8000, status: "confirmado" }),
  ];
  const dec = model({ s: {}, rows }, "2026-12");
  assert.equal(dec.installmentGroups.length, 1, "Descrições com 01/04 e 02/04 devem agrupar sem duplicar");
  assert.equal(dec.installments.length, 1);
  assert.equal(dec.installments[0].part, "3/4");
  assert.equal(dec.installmentGroups[0].items[0].state, "confirmada");
}

// 4. Compras semelhantes distintas: mesmo estabelecimento e valor NÃO devem colapsar
{
  // 4a. Mesmo estabelecimento e valor, dias diferentes no mesmo mês (dia 05 e dia 20)
  const rowsDiffDay = [
    row("pluggy:c:s1", { date: "2026-10-05", part: "1/6", a: -10000 }),
    row("pluggy:c:s2", { date: "2026-10-20", part: "1/6", a: -10000 }),
    row("pluggy:c:s3", { date: "2026-11-05", part: "2/6", a: -10000 }),
    row("pluggy:c:s4", { date: "2026-11-20", part: "2/6", a: -10000 }),
  ];
  const decDiffDay = model({ s: {}, rows: rowsDiffDay }, "2026-12");
  assert.equal(decDiffDay.installmentGroups.length, 2);
  assert.equal(decDiffDay.installments.length, 2);
  assert.equal(decDiffDay.installmentSummary.total, 20000);
  assert.equal(decDiffDay.installmentGroups.every((g) => !g.ambiguous), true);

  // 4b. Mesmo estabelecimento, valor, total e MESMO DIA (duas compras idênticas no dia 05)
  const rowsSameDay = [
    row("pluggy:c:m1", { date: "2026-10-05", part: "1/6", a: -10000 }),
    row("pluggy:c:m2", { date: "2026-10-05", part: "1/6", a: -10000 }),
    row("pluggy:c:m3", { date: "2026-11-05", part: "2/6", a: -10000 }),
    row("pluggy:c:m4", { date: "2026-11-05", part: "2/6", a: -10000 }),
  ];
  const decSameDay = model({ s: {}, rows: rowsSameDay }, "2026-12");
  assert.equal(decSameDay.installmentGroups.length, 2, "Nunca colapsar 2 compras idênticas");
  assert.equal(decSameDay.installments.length, 2);
  assert.equal(decSameDay.installmentSummary.total, 20000);
  assert.equal(decSameDay.installmentGroups.every((g) => g.ambiguous && g.ambiguousReason === "similar"), true);

  // 4c. Mesmo estabelecimento e valor, purchaseDate diferente por 1 dia -> distintas e sem ambiguidade
  const rowsPurchaseDate = [
    row("pluggy:c:p1", { date: "2026-10-15", purchaseDate: "2026-10-15", part: "1/6" }),
    row("pluggy:c:p2", { date: "2026-10-16", purchaseDate: "2026-10-16", part: "1/6" }),
    row("pluggy:c:p3", { date: "2026-11-15", purchaseDate: "2026-10-15", part: "2/6" }),
    row("pluggy:c:p4", { date: "2026-11-16", purchaseDate: "2026-10-16", part: "2/6" }),
  ];
  const decPD = model({ s: {}, rows: rowsPurchaseDate }, "2026-12");
  assert.equal(decPD.installmentGroups.length, 2);
  assert.equal(decPD.installmentGroups.every((g) => !g.ambiguous), true);

  // 4d. Mesmo estabelecimento e valor, meses de início diferentes (out e nov)
  const rowsDiffOrigin = [
    row("pluggy:c:o1", { date: "2026-10-15", part: "1/6" }),
    row("pluggy:c:o2", { date: "2026-11-15", part: "1/6" }),
  ];
  const decOrigin = model({ s: {}, rows: rowsDiffOrigin }, "2026-12");
  assert.equal(decOrigin.installmentGroups.length, 2);
  assert.deepEqual(decOrigin.installments.map((x) => x.part).sort(), ["2/6", "3/6"]);
  assert.equal(decOrigin.installmentSummary.total, 20000);

  // 4e. Mesmo estabelecimento, mesmo dia, contas/cartões diferentes
  const rowsDiffCard = [
    row("pluggy:c:k1", { account: "Cartão A · 1111", date: "2026-10-15", part: "1/3" }),
    row("pluggy:c:k2", { account: "Cartão B · 2222", date: "2026-10-15", part: "1/3" }),
  ];
  assert.equal(model({ s: {}, rows: rowsDiffCard }, "2026-12").installmentGroups.length, 2);
}

// 5. Ciclo de fatura conhecido, totalAmount da Pluggy e arredondamento de centavos
{
  const rowsCycle = [
    row("pluggy:c:cy1", {
      date: "2026-09-28",
      purchaseDate: "2026-09-28",
      billMonth: "2026-10",
      billDueDate: "2026-10-10",
      totalAmount: 10000,
      part: "1/3",
      a: -3334,
    }),
    row("pluggy:c:cy2", {
      date: "2026-10-28",
      purchaseDate: "2026-09-28",
      billMonth: "2026-11",
      billDueDate: "2026-11-10",
      totalAmount: 10000,
      part: "2/3",
      a: -3333,
    }),
  ];
  const oct = model({ s: {}, rows: rowsCycle }, "2026-10");
  assert.equal(oct.installments.length, 1);
  assert.equal(oct.installments[0].part, "1/3");
  assert.equal(oct.installments[0].dueDate, "2026-10-10");
  assert.equal(oct.installmentGroups.length, 1, "Diferença de 1 centavo deve agrupar");
  assert.equal(oct.installmentGroups[0].totalCost, 10000);
  assert.equal(oct.installmentGroups[0].totalEstimated, false, "totalAmount confirmado do banco");
  const dec = model({ s: {}, rows: rowsCycle }, "2026-12");
  assert.equal(dec.installments.length, 1);
  assert.equal(dec.installments[0].part, "3/3");
  assert.equal(dec.installments[0].dueDate, null, "Parcela estimada não inventa vencimento");
}

// 6. Fim de mês (31 -> 28 -> 31) na virada de ano
{
  const rowsMonthEnd = [
    row("pluggy:c:e1", { date: "2026-12-31", part: "1/4", a: -12500 }),
    row("pluggy:c:e2", { date: "2027-01-31", part: "2/4", a: -12500 }),
    row("pluggy:c:e3", { date: "2027-02-28", part: "3/4", a: -12500 }),
  ];
  const mar = model({ s: {}, rows: rowsMonthEnd }, "2027-03");
  assert.equal(mar.installmentGroups.length, 1);
  assert.equal(mar.installments.length, 1);
  assert.equal(mar.installments[0].part, "4/4");
  assert.equal(mar.installments[0].state, "estimada");
}

// 7. Limites, estornos, entradas inválidas e casos ambíguos genéricos
{
  const rowsEdge = [
    row("pluggy:c:bad1", { part: "0/6" }),
    row("pluggy:c:bad2", { part: "7/6" }),
    row("pluggy:c:bad3", { part: "1/1" }),
    row("pluggy:c:bad4", { part: "1/241" }),
    row("pluggy:c:bad5", { part: "abc" }),
    row("pluggy:c:refund", { kind: "Estorno", a: 10000, part: "1/6" }),
    row("pluggy:c:max", { name: "Limite 240", date: "2026-12-01", part: "1/240", a: -1000 }),
    row("pluggy:c:gen1", { name: "", description: "Compra no crédito", date: "2026-10-15", part: "1/3", a: -4000 }),
    row("pluggy:c:gen2", { name: "", description: "Parcela 02/03", date: "2026-11-15", part: "2/3", a: -4000 }),
  ];
  const dec = model({ s: {}, rows: rowsEdge }, "2026-12");
  // Apenas max (1/240) + gen1 (3/3 isolado) + gen2 (3/3 isolado)
  assert.equal(dec.installmentGroups.length, 3);
  const genericGroups = dec.installmentGroups.filter((g) => g.ambiguousReason === "generic");
  assert.equal(genericGroups.length, 2, "Descrições genéricas não podem ser mescladas");
  assert.equal(dec.installments.filter((x) => x.total === 240).length, 1);
  assert.equal(dec.future.filter((x) => x.total === 240).length, 239);
}

// 8. Parcela inicial ausente (somente 2/6 importada em nov)
{
  const rowsMid = [row("pluggy:c:mid", { date: "2026-11-15", part: "2/6", a: -10000 })];
  const oct = model({ s: {}, rows: rowsMid }, "2026-10");
  assert.equal(oct.installments.length, 1);
  assert.equal(oct.installments[0].part, "1/6");
  assert.equal(oct.installments[0].beforeImported, true);
  assert.equal(oct.future.some((x) => x.part === "1/6"), false, "Parcela anterior não entra em future");
  const dec = model({ s: {}, rows: rowsMid }, "2026-12");
  assert.equal(dec.installments[0].part, "3/6");
  assert.equal(dec.installments[0].beforeImported, false);
}

// 9. Apelidos preservados nas parcelas
{
  const rowsNick = [row("pluggy:c:n1", { name: "LOJA TESTE LTDA", date: "2026-11-10", part: "1/3" })];
  const s = { "nickname:name:loja teste ltda": "Minha Loja" };
  const dec = model({ s, rows: rowsNick }, "2026-12");
  assert.equal(dec.installments[0].person, "Minha Loja");
  assert.equal(dec.installmentGroups[0].person, "Minha Loja");
}

console.log("Parcelas (engine) OK");
