function partyKey(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pt-BR");
}
const genericParty = new Set(["não identificado","não identificada","não informada","não informado",
  "pix","transferência","transferência recebida","transferência enviada","transferência enviada pelo pix",
  "transferência recebida pelo pix","compra","compra no débito","compra no crédito",
  "pagamento","pagamento de fatura","pagamento da fatura","tarifa","estorno","outros",
  "supermercados","supermercado","groceries","transfers","transfer","unknown","-"]);
function partyText(value) {
  const text=String(value || "").normalize("NFC").trim().replace(/\s+/gu," ");
  return !text || genericParty.has(partyKey(text)) ? "" : text;
}
const sum = (list, f = (x) => x.cost) => list.reduce((v, x) => v + f(x), 0);
function shift(m, n) {
  let [y, b] = m.split("-").map(Number);
  return new Date(Date.UTC(y, b - 1 + n, 1)).toISOString().slice(0, 7);
}
function fromBank(r) {
  return r.source === "pluggy" || String(r.id).startsWith("pluggy:");
}
function validIsoMonth(v) {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim())
    ? v.trim()
    : "";
}
function validIsoDate(v) {
  return typeof v === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v.trim())
    ? v.trim()
    : "";
}
function daysInMonth(ym) {
  const [y, b] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, b, 0)).getUTCDate();
}
function addMonthsClamped(isoDate, deltaMonths) {
  const [y, b, d] = isoDate.split("-").map(Number);
  const targetYm = shift(
    String(y).padStart(4, "0") + "-" + String(b).padStart(2, "0"),
    deltaMonths,
  );
  const clampedDay = Math.min(d, daysInMonth(targetYm));
  return targetYm + "-" + String(clampedDay).padStart(2, "0");
}
function daysBetweenIso(dateA, dateB) {
  return Math.round(
    (Date.parse(dateB + "T00:00:00Z") - Date.parse(dateA + "T00:00:00Z")) /
      86400000,
  );
}
function extractOrderToken(x) {
  const raw = String(x.description || x.name || "");
  if (!raw) return "";
  const cleaned = raw
    .replace(/\b0*\d{1,3}\s*\/\s*0*\d{1,3}\b/gu, " ")
    .replace(/\b\d{2}[/-]\d{2}(?:[/-]\d{2,4})?\b/gu, " ");
  const starOrHash = /(?:[*#]\s*)([a-z0-9]{4,14})\b/i.exec(cleaned);
  if (starOrHash && /\d{4,}/.test(starOrHash[1])) {
    return starOrHash[1].toLowerCase();
  }
  const digits = /\b(\d{4,12})\b/.exec(cleaned);
  return digits ? digits[1] : "";
}
const genericBrandTokens = new Set([
  "compra",
  "compras",
  "parcela",
  "parcelado",
  "credito",
  "crédito",
  "debito",
  "débito",
  "estorno",
  "reembolso",
  "cancelamento",
  "cancelado",
  "cancelada",
  "devolucao",
  "devolução",
  "fatura",
  "pagamento",
  "pagamentos",
  "loja",
  "online",
  "brasil",
  "ltda",
  "eireli",
  "comercio",
  "comércio",
  "servicos",
  "serviços",
  "mercado",
  "cartao",
  "cartão",
]);
function merchantTokens(text) {
  const cleaned = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b0*\d{1,3}\s*\/\s*0*\d{1,3}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!cleaned) return [];
  return [
    ...new Set(
      cleaned
        .split(" ")
        .filter((t) => t.length >= 4 && !/^\d+$/.test(t) && !genericBrandTokens.has(t)),
    ),
  ];
}
const ownTransferExcludedKinds = new Set([
  "Salário",
  "Fatura",
  "Interna",
  "Estorno",
  "Resgate",
  "Tarifa",
  "Compra",
  "Parcela",
]);
const ownTransferExcludedOps = new Set([
  "FOLHA_PAGAMENTO",
  "PAGAMENTO_FATURA",
  "ESTORNO",
  "RESGATE_APLIC_FINANCEIRA",
  "TARIFA",
  "TARIFA_SERVIÇOS_AVULSOS",
  "PACOTE_TARIFA_SERVIÇOS",
  "CARTAO",
  "BOLETO",
  "RENDIMENTO_APLIC_FINANCEIRA",
  "TRANSFERENCIA_SALDO_RESERVADO",
]);
const ownTransferExcludedCats = new Set([
  "salary",
  "salário",
  "credit card payment",
  "pagamento de fatura",
  "cashback",
  "dinheiro de volta",
  "investments",
  "investimentos",
  "refund",
  "refunds",
  "estorno",
  "estornos",
]);
const ownTransferSptCats = new Set([
  "same person transfer",
  "transfer - internal",
  "entre contas próprias",
]);
const ownTransferCats = new Set([
  ...ownTransferSptCats,
  "transfers",
  "transfer",
  "bank transfer",
  "bank transfers",
  "transferências",
  "transferência",
  "transferência bancária",
  "transferências bancárias",
]);
function isOwnTransferCandidate(x) {
  if (x.card || !Number.isSafeInteger(x.a) || x.a === 0) return false;
  if (!validIsoDate(x.date) || !String(x.account || "").trim()) return false;
  if (ownTransferExcludedKinds.has(x.kind)) return false;
  if (x.operation && ownTransferExcludedOps.has(x.operation)) return false;
  const catLower = String(x.cat || "").trim().toLowerCase();
  if (ownTransferExcludedCats.has(catLower)) return false;
  if (x.kind === "Pix") return true;
  if (
    ["PIX", "TED", "DOC", "TRANSFERENCIA_MESMA_INSTITUICAO"].includes(
      x.operation,
    )
  ) {
    return true;
  }
  if (ownTransferCats.has(catLower)) return true;
  return /\b(pix|ted|doc|transfer[êe]ncia)\b/i.test(String(x.description || ""));
}
function ownTransferEvidence(outRow, inRow) {
  const outCat = String(outRow.cat || "").trim().toLowerCase();
  const inCat = String(inRow.cat || "").trim().toLowerCase();
  const outSpt = ownTransferSptCats.has(outCat);
  const inSpt = ownTransferSptCats.has(inCat);
  const hasBothContact = !!(outRow.contact && inRow.contact);
  const sameContact = hasBothContact && outRow.contact === inRow.contact;
  if (hasBothContact && !sameContact) return { level: "conflict", bothSpt: false, sameContact: false };
  const outName = partyText(outRow.name);
  const inName = partyText(inRow.name);
  const sameName = !!(outName && inName && partyKey(outName) === partyKey(inName));
  if (outName && inName && !sameName && !sameContact) {
    return { level: "conflict", bothSpt: false, sameContact: false };
  }
  if ((outSpt && inSpt) || sameContact) {
    return { level: "strong", bothSpt: outSpt && inSpt, sameContact };
  }
  if ((outSpt || inSpt) && (sameName || !hasBothContact)) {
    return { level: "strong", bothSpt: false, sameContact: false };
  }
  if (sameName) {
    return { level: "strong", bothSpt: false, sameContact: false };
  }
  return { level: "weak", bothSpt: false, sameContact: false };
}
function detectOwnTransfers(all) {
  const candidates = all.filter(isOwnTransferCandidate);
  const byAbs = new Map();
  for (const x of candidates) {
    const abs = Math.abs(x.a);
    if (!byAbs.has(abs)) byAbs.set(abs, []);
    byAbs.get(abs).push(x);
  }
  const matchedIds = new Set();
  for (const bucket of byAbs.values()) {
    const outs = bucket
      .filter((x) => x.a < 0)
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    const ins = bucket
      .filter((x) => x.a > 0)
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    if (!outs.length || !ins.length) continue;

    for (const maxDd of [0, 1, 2]) {
      const edges = [];
      for (const o of outs) {
        if (matchedIds.has(o.id)) continue;
        for (const i of ins) {
          if (matchedIds.has(i.id)) continue;
          if (o.account === i.account) continue;
          const dd = Math.abs(daysBetweenIso(o.date, i.date));
          if (dd !== maxDd) continue;
          const ev = ownTransferEvidence(o, i);
          if (ev.level !== "strong") continue;
          if (maxDd > 1 && !ev.bothSpt && !ev.sameContact) continue;
          edges.push({ o, i, ev });
        }
      }
      if (!edges.length) continue;
      // Group connected components of candidate strong edges at this date delta
      const adjO = new Map();
      const adjI = new Map();
      for (const e of edges) {
        if (!adjO.has(e.o.id)) adjO.set(e.o.id, []);
        adjO.get(e.o.id).push(e.i);
        if (!adjI.has(e.i.id)) adjI.set(e.i.id, []);
        adjI.get(e.i.id).push(e.o);
      }
      const seenO = new Set();
      const seenI = new Set();
      const byIdO = new Map(outs.map((o) => [o.id, o]));
      const byIdI = new Map(ins.map((i) => [i.id, i]));
      for (const oid of adjO.keys()) {
        if (seenO.has(oid)) continue;
        const compO = [];
        const compI = [];
        const q = [{ type: "o", id: oid }];
        seenO.add(oid);
        while (q.length) {
          const cur = q.shift();
          if (cur.type === "o") {
            compO.push(byIdO.get(cur.id));
            for (const nxt of adjO.get(cur.id) || []) {
              if (!seenI.has(nxt.id)) {
                seenI.add(nxt.id);
                q.push({ type: "i", id: nxt.id });
              }
            }
          } else {
            compI.push(byIdI.get(cur.id));
            for (const nxt of adjI.get(cur.id) || []) {
              if (!seenO.has(nxt.id)) {
                seenO.add(nxt.id);
                q.push({ type: "o", id: nxt.id });
              }
            }
          }
        }
        const pairOneToOne = (o, i) => {
          matchedIds.add(o.id);
          matchedIds.add(i.id);
          o.ownTransfer = true;
          o.ownTransferPairId = i.id;
          o.ownTransferPeerAccount = i.account;
          o.cost = 0;
          o.income = 0;
          o.flow = 0;
          if (o.kind === "Revisar") o.review = false;
          i.ownTransfer = true;
          i.ownTransferPairId = o.id;
          i.ownTransferPeerAccount = o.account;
          i.cost = 0;
          i.income = 0;
          i.flow = 0;
          if (i.kind === "Revisar") i.review = false;
        };
        if (compO.length === 1 && compI.length === 1) {
          pairOneToOne(compO[0], compI[0]);
        } else if (compO.length === compI.length) {
          const sigO = new Set(compO.map((x) => x.account + "|" + x.date + "|" + (x.contact || "")));
          const sigI = new Set(compI.map((x) => x.account + "|" + x.date + "|" + (x.contact || "")));
          if (sigO.size === 1 && sigI.size === 1) {
            compO.sort((a, b) => String(a.id).localeCompare(String(b.id)));
            compI.sort((a, b) => String(a.id).localeCompare(String(b.id)));
            for (let k = 0; k < compO.length; k++) {
              pairOneToOne(compO[k], compI[k]);
            }
          } else {
            for (const x of [...compO, ...compI]) {
              x.ownTransferReview = true;
              x.ownTransferReviewReason = "ambiguous_pair";
            }
          }
        } else {
          // Asymmetric tie (e.g. 2 outgoing vs 1 incoming): never guess
          for (const x of [...compO, ...compI]) {
            x.ownTransferReview = true;
            x.ownTransferReviewReason = "ambiguous_pair";
          }
        }
      }
    }

    // Flag weak opposite-account pairs (<=1 day) for manual review without neutralizing
    for (const o of outs) {
      if (matchedIds.has(o.id) || o.ownTransferReview) continue;
      for (const i of ins) {
        if (matchedIds.has(i.id) || o.account === i.account) continue;
        if (Math.abs(daysBetweenIso(o.date, i.date)) <= 1 && ownTransferEvidence(o, i).level === "weak") {
          o.ownTransferReview = true;
          o.ownTransferReviewReason = "insufficient_evidence";
          if (!i.ownTransferReview) {
            i.ownTransferReview = true;
            i.ownTransferReviewReason = "insufficient_evidence";
          }
        }
      }
    }
  }

  // Flag unpaired explicit "Same person transfer" bank Pix rows (par ausente) for review
  for (const x of candidates) {
    if (matchedIds.has(x.id) || x.ownTransferReview) continue;
    const catLower = String(x.cat || "").trim().toLowerCase();
    if (ownTransferSptCats.has(catLower) && x.kind === "Pix") {
      x.ownTransferReview = true;
      x.ownTransferReviewReason = "missing_pair";
    }
  }
}
function parsePart(value) {
  const match = /^(\d+)\/(\d+)$/.exec(String(value || "").trim());
  if (!match) return null;
  const number = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isSafeInteger(number) || !Number.isSafeInteger(total)) return null;
  if (number < 1 || total < 2 || number > total || total > 240) return null;
  return { number, total, part: number + "/" + total };
}
const genericInstallmentMerchant = new Set([
  "parcela",
  "parcelado",
  "compra parcelada",
  "compra no cartao",
  "compra no cartão",
  "compra credito",
  "compra crédito",
]);
function installmentMerchantKey(x) {
  const base = partyText(x.name) || partyText(x.description);
  if (!base) return "";
  const cleaned = base
    .replace(/\s*(?:[-–—·|]\s*)?(?:parcela\s*)?\b0*\d{1,3}\s*\/\s*0*\d{1,3}\b\s*/giu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const text = partyText(cleaned);
  const key = text ? partyKey(text) : "";
  return !key || genericInstallmentMerchant.has(key) ? "" : key;
}
function installmentMonthOf(x) {
  const billMonth = validIsoMonth(x.billMonth);
  if (billMonth) return billMonth;
  const billDue = validIsoDate(x.billDueDate);
  if (billDue) return billDue.slice(0, 7);
  const d = validIsoDate(x.date);
  return d ? d.slice(0, 7) : validIsoMonth(x.date);
}
function installmentCostTolerance(unitCost, total) {
  if (unitCost < 100) return 0;
  return Math.min(10, total);
}
function installmentStateLabel(status) {
  if (status === "confirmado") return "confirmada";
  if (status === "estimado") return "estimada";
  return "pendente";
}
function dayDiffWithClamp(dayA, monthA, dayB, monthB) {
  if (dayA == null || dayB == null) return 0;
  const expA = Math.min(dayB, daysInMonth(monthA));
  const expB = Math.min(dayA, daysInMonth(monthB));
  return Math.min(Math.abs(dayA - expA), Math.abs(dayB - expB));
}
const cardRefundCats = new Set([
  "refund",
  "refunds",
  "estorno",
  "estornos",
]);
const cardRefundDescRe =
  /(?:^|\b)(estorn\w*|reembols\w*|cancelament\w*|cancelad[oa]\w*|devolu[cç][aã]o|chargeback|cr[eé]dito(?:\s+(?:de|da|do|em|na|no|fatura|parcial|total|estorno|compra))?)\b/iu;
function isCardRefundCandidate(r) {
  if (!r.card || !Number.isSafeInteger(r.a) || r.a <= 0) return false;
  if (r.link) return false;
  if (["Fatura", "Interna", "Salário", "Resgate"].includes(r.kind)) return false;
  const catLower = String(r.cat || "").trim().toLowerCase();
  if (catLower === "cashback" || catLower === "dinheiro de volta") return false;
  const desc = String(r.description || "");
  if (/\bcashback\b/i.test(desc)) return false;
  if (r.kind === "Estorno" || r.operation === "ESTORNO") return true;
  if (cardRefundCats.has(catLower)) return true;
  return cardRefundDescRe.test(desc);
}
function refundMatchesGroupMerchant(refundRow, group) {
  const gTokens = group.merchantTokens;
  if (!gTokens.length) return false;
  const rText =
    String(refundRow.name || "") + " " + String(refundRow.description || "");
  const rTokens = merchantTokens(rText);
  if (!rTokens.length) return false;
  const rSet = new Set(rTokens);
  if (gTokens.some((t) => rSet.has(t))) return true;
  const gKey = group.merchantKey;
  const rKey = partyKey(rText);
  return !!(gKey && gKey.length >= 4 && rKey.includes(gKey));
}
function canonicalGroupOriginMonth(realEntries) {
  const counts = new Map();
  for (const e of realEntries) {
    counts.set(e.originMonth, (counts.get(e.originMonth) || 0) + 1);
  }
  let bestMonth = realEntries[realEntries.length - 1].originMonth;
  let bestCount = -1;
  for (const [ym, cnt] of counts.entries()) {
    if (cnt > bestCount || (cnt === bestCount && ym > bestMonth)) {
      bestCount = cnt;
      bestMonth = ym;
    }
  }
  return bestMonth;
}
function buildInstallments(all, m, bankSnapshot) {
  const uniqueById = new Map();
  for (const row of all) {
    const key = row.id != null ? String(row.id) : null;
    if (key == null) continue;
    const prev = uniqueById.get(key);
    if (!prev || (prev.status !== "confirmado" && row.status === "confirmado")) {
      uniqueById.set(key, row);
    }
  }
  const rawCandidates = [];
  for (const row of uniqueById.values()) {
    const parsed = parsePart(row.part);
    const instMonth = installmentMonthOf(row);
    if (!parsed || !instMonth || !Number.isSafeInteger(row.cost) || row.cost <= 0) {
      continue;
    }
    const txDate = validIsoDate(row.date);
    const purchaseDate = validIsoDate(row.purchaseDate);
    const billDueDate = validIsoDate(row.billDueDate);
    const hasExplicitBillCycle = !!(validIsoMonth(row.billMonth) || billDueDate);
    const purchaseId =
      typeof row.purchaseId === "string" && row.purchaseId.trim()
        ? row.purchaseId.trim()
        : "";
    const totalAmount =
      Number.isSafeInteger(row.totalAmount) && row.totalAmount > 0
        ? row.totalAmount
        : null;
    rawCandidates.push({
      row,
      number: parsed.number,
      total: parsed.total,
      part: parsed.part,
      instMonth,
      originMonth: shift(instMonth, -(parsed.number - 1)),
      hasExplicitBillCycle,
      account: String(row.account || ""),
      merchantKey: installmentMerchantKey(row),
      orderToken: extractOrderToken(row),
      purchaseId,
      purchaseDate,
      billDueDate,
      txDate,
      txDay: txDate ? Number(txDate.slice(8, 10)) : null,
      cost: row.cost,
      totalAmount,
    });
  }

  // Conservatively suppress orphan pending duplicate superseded by a confirmed
  // row with exact same account, part, centavos, merchant, date (+-1d) and orderToken.
  const confirmedCands = rawCandidates.filter((c) => c.row.status === "confirmado" && c.orderToken);
  const usedConfirmedForSupersede = new Set();
  const candidates = [];
  for (const c of rawCandidates) {
    if (c.row.status !== "confirmado" && c.orderToken && c.txDate && c.merchantKey) {
      const superseding = confirmedCands.find(
        (conf) =>
          !usedConfirmedForSupersede.has(conf.row.id) &&
          conf.account === c.account &&
          conf.part === c.part &&
          conf.cost === c.cost &&
          conf.merchantKey === c.merchantKey &&
          conf.orderToken === c.orderToken &&
          conf.txDate &&
          Math.abs(daysBetweenIso(c.txDate, conf.txDate)) <= 1,
      );
      if (superseding) {
        usedConfirmedForSupersede.add(superseding.row.id);
        c.row.supersededBy = superseding.row.id;
        continue;
      }
    }
    candidates.push(c);
  }

  candidates.sort(
    (a, b) =>
      a.number - b.number ||
      (a.txDate || a.instMonth).localeCompare(b.txDate || b.instMonth) ||
      String(a.row.id).localeCompare(String(b.row.id)),
  );

  const rawGroups = [];
  for (const e of candidates) {
    if (!e.purchaseId && !e.merchantKey) {
      rawGroups.push({
        purchaseId: "",
        genericOnly: true,
        account: e.account,
        merchantKey: "",
        orderToken: e.orderToken,
        total: e.total,
        originMonth: e.originMonth,
        hasExplicitBillCycle: e.hasExplicitBillCycle,
        purchaseDate: e.purchaseDate,
        totalAmount: e.totalAmount,
        unitCost: e.cost,
        refDay: e.txDay,
        refMonth: e.instMonth,
        ambiguous: true,
        ambiguousReason: "generic",
        realByNum: new Map([[e.number, e]]),
      });
      continue;
    }
    const eligible = [];
    for (const g of rawGroups) {
      if (g.realByNum.has(e.number)) continue;
      if (g.account !== e.account || g.total !== e.total) continue;
      if (e.purchaseId) {
        if (g.purchaseId !== e.purchaseId) continue;
        eligible.push({ g, score: [0, 0, 0, 0, 0] });
        continue;
      }
      if (g.purchaseId || g.genericOnly) continue;
      if (g.merchantKey !== e.merchantKey) continue;
      if (e.orderToken && g.orderToken && e.orderToken !== g.orderToken) continue;
      if (e.purchaseDate && g.purchaseDate && e.purchaseDate !== g.purchaseDate) continue;
      if (e.totalAmount != null && g.totalAmount != null && e.totalAmount !== g.totalAmount) continue;
      const costDiff = Math.abs(e.cost - g.unitCost);
      if (costDiff > installmentCostTolerance(g.unitCost, e.total)) continue;

      let calDiff = 0;
      if (e.hasExplicitBillCycle && g.hasExplicitBillCycle) {
        if (g.originMonth !== e.originMonth) continue;
      } else if (e.purchaseDate && g.purchaseDate) {
        if (Math.abs(daysBetweenIso(g.originMonth + "-15", e.originMonth + "-15")) > 35) continue;
      } else {
        // Find nearest real entry in group to compute true calendar distance (handles month-boundary drift 28/29 <-> 01)
        let nearest = null;
        let minStep = Infinity;
        for (const r of g.realByNum.values()) {
          const step = Math.abs(e.number - r.number);
          if (step < minStep) {
            minStep = step;
            nearest = r;
          }
        }
        if (e.txDate && nearest?.txDate) {
          const expectedDate = addMonthsClamped(nearest.txDate, e.number - nearest.number);
          calDiff = Math.abs(daysBetweenIso(expectedDate, e.txDate));
          if (calDiff > 5) continue;
        } else {
          if (g.originMonth !== e.originMonth) continue;
        }
      }
      eligible.push({
        g,
        score: [
          e.purchaseDate && g.purchaseDate ? 0 : 1,
          e.orderToken && g.orderToken ? 0 : 1,
          e.totalAmount != null && g.totalAmount != null ? 0 : 1,
          calDiff,
          costDiff,
        ],
      });
    }
    if (!eligible.length) {
      rawGroups.push({
        purchaseId: e.purchaseId,
        genericOnly: false,
        account: e.account,
        merchantKey: e.merchantKey,
        orderToken: e.orderToken,
        total: e.total,
        originMonth: e.originMonth,
        hasExplicitBillCycle: e.hasExplicitBillCycle,
        purchaseDate: e.purchaseDate,
        totalAmount: e.totalAmount,
        unitCost: e.cost,
        refDay: e.txDay,
        refMonth: e.instMonth,
        ambiguous: false,
        ambiguousReason: "",
        realByNum: new Map([[e.number, e]]),
      });
      continue;
    }
    eligible.sort((a, b) => {
      for (let i = 0; i < 5; i++) {
        if (a.score[i] !== b.score[i]) return a.score[i] - b.score[i];
      }
      return 0;
    });
    const best = eligible[0];
    const tied = eligible.filter((c) =>
      c.score.every((v, idx) => v === best.score[idx]),
    );
    if (tied.length > 1) {
      for (const c of tied) {
        c.g.ambiguous = true;
        c.g.ambiguousReason = c.g.ambiguousReason || "similar";
      }
    }
    const target = best.g;
    target.realByNum.set(e.number, e);
    if (!target.orderToken && e.orderToken) target.orderToken = e.orderToken;
    if (!target.purchaseDate && e.purchaseDate) target.purchaseDate = e.purchaseDate;
    if (target.totalAmount == null && e.totalAmount != null) target.totalAmount = e.totalAmount;
    if (e.hasExplicitBillCycle) target.hasExplicitBillCycle = true;
    if (e.txDay != null && (target.refDay == null || e.txDay > target.refDay)) {
      target.refDay = e.txDay;
      target.refMonth = e.instMonth;
    }
  }

  const snapAccounts = Array.isArray(bankSnapshot?.accounts) ? bankSnapshot.accounts : [];
  const allGroups = [];
  const installmentGroupMap = new Map();
  const installmentByRow = new Map();

  for (let idx = 0; idx < rawGroups.length; idx++) {
    const g = rawGroups[idx];
    const realEntries = [...g.realByNum.values()].sort((a, b) => a.number - b.number);
    const firstEntry = realEntries[0];
    const anchorEntry = realEntries[realEntries.length - 1];
    const anchor = anchorEntry.row;
    const minRealNum = firstEntry.number;
    const canonicalOrigin = canonicalGroupOriginMonth(realEntries);
    const groupId = "inst:" + anchor.id + ":" + idx;
    const unitCost = anchorEntry.cost;
    const items = [];
    for (let i = 1; i <= g.total; i++) {
      const real = g.realByNum.get(i);
      if (real) {
        const status = real.row.status === "confirmado" ? "confirmado" : "pendente";
        const item = {
          groupId,
          id: real.row.id,
          sourceId: real.row.id,
          row: real.row,
          person: real.row.person,
          displayOrigin: real.row.displayOrigin,
          account: real.row.account,
          cat: real.row.cat,
          card: real.row.card,
          month: real.instMonth,
          date: real.txDate || null,
          dueDate: real.billDueDate || null,
          billId: real.row.billId || null,
          number: i,
          total: g.total,
          part: i + "/" + g.total,
          cost: real.cost,
          status,
          state: installmentStateLabel(status),
          estimated: false,
          beforeImported: false,
          ambiguous: g.ambiguous,
          groupLabel: "",
        };
        items.push(item);
        installmentByRow.set(real.row.id, item);
      } else {
        const month = shift(canonicalOrigin, i - 1);
        items.push({
          groupId,
          id: null,
          sourceId: anchor.id,
          row: null,
          person: anchor.person,
          displayOrigin: anchor.displayOrigin,
          account: anchor.account,
          cat: anchor.cat,
          card: anchor.card,
          month,
          date: null,
          dueDate: null,
          billId: null,
          number: i,
          total: g.total,
          part: i + "/" + g.total,
          cost: unitCost,
          status: "estimado",
          state: "estimada",
          estimated: true,
          beforeImported: i < minRealNum,
          ambiguous: g.ambiguous,
          groupLabel: "",
        });
      }
    }
    const confirmedItems = items.filter((it) => it.status === "confirmado");
    const pendingItems = items.filter((it) => it.status === "pendente");
    const estimatedItems = items.filter((it) => it.estimated);
    const confirmedTotal = sum(confirmedItems, (it) => it.cost);
    const pendingTotal = sum(pendingItems, (it) => it.cost);
    const estimatedTotal = sum(estimatedItems, (it) => it.cost);
    const realSum = confirmedTotal + pendingTotal;
    const sumItems = realSum + estimatedTotal;
    const hasExactBankTotal =
      g.totalAmount != null && g.totalAmount >= realSum && estimatedItems.length > 0;
    const totalCost =
      estimatedItems.length === 0
        ? realSum
        : hasExactBankTotal
          ? g.totalAmount
          : sumItems;
    const totalEstimated = estimatedItems.length > 0 && !hasExactBankTotal;
    const snapCard = snapAccounts.find(
      (a) => a.card && a.name === anchor.account && (a.closeDate || a.dueDate),
    );
    const mTokens = merchantTokens(
      (anchor.name || "") + " " + (anchor.description || ""),
    );
    const group = {
      id: groupId,
      person: anchor.person,
      displayOrigin: anchor.displayOrigin,
      nickname: anchor.nickname,
      account: anchor.account,
      cat: anchor.cat,
      card: anchor.card,
      merchantKey: g.merchantKey,
      merchantTokens: mTokens,
      orderToken: g.orderToken || "",
      originMonth: canonicalOrigin,
      firstRealDate: firstEntry.txDate || null,
      purchaseDate: g.purchaseDate || null,
      total: g.total,
      items,
      confirmedCount: confirmedItems.length,
      pendingCount: pendingItems.length,
      estimatedCount: estimatedItems.length,
      confirmedTotal,
      pendingTotal,
      estimatedTotal,
      totalCost,
      totalEstimated,
      totalFromBank: estimatedItems.length === 0 || hasExactBankTotal,
      ambiguous: g.ambiguous,
      ambiguousReason: g.ambiguousReason,
      groupLabel: "",
      cancelled: false,
      cancelRefundId: null,
      cancelDate: null,
      cancelStatus: null,
      cancelAmbiguousTwin: false,
      cancelReview: false,
      cycle: snapCard
        ? { closeDate: snapCard.closeDate || null, dueDate: snapCard.dueDate || null }
        : null,
    };
    allGroups.push(group);
    installmentGroupMap.set(groupId, group);
  }

  // Reconcile full credit-card cancellations/refunds against matching installment purchases
  const refundCandidates = [...uniqueById.values()]
    .filter(isCardRefundCandidate)
    .sort(
      (a, b) =>
        String(a.date || "").localeCompare(String(b.date || "")) ||
        String(a.id).localeCompare(String(b.id)),
    );

  for (const r of refundCandidates) {
    const rDate = validIsoDate(r.date);
    if (!rDate) continue;
    const fullMatches = [];
    const partialMatches = [];
    for (const g of allGroups) {
      if (g.cancelled || !g.card || g.account !== r.account) continue;
      if (!refundMatchesGroupMerchant(r, g)) continue;
      const startDate = g.purchaseDate || g.firstRealDate;
      if (!startDate) continue;
      const deltaDays = daysBetweenIso(startDate, rDate);
      if (deltaDays < -1 || deltaDays > 120) continue;
      const tol = g.totalEstimated ? Math.min(10, g.total) : 2;
      const diff = Math.abs(r.a - g.totalCost);
      if (diff <= tol) {
        fullMatches.push({ g, deltaDays: Math.abs(deltaDays), diff });
      } else if (r.a < g.totalCost - tol) {
        partialMatches.push(g);
      }
    }
    if (!fullMatches.length) {
      if (partialMatches.length) {
        r.partialRefundReview = true;
      }
      continue;
    }
    fullMatches.sort(
      (a, b) =>
        a.deltaDays - b.deltaDays ||
        a.diff - b.diff ||
        a.g.id.localeCompare(b.g.id),
    );
    const best = fullMatches[0];
    const tied = fullMatches.filter(
      (x) => x.deltaDays === best.deltaDays && x.diff === best.diff,
    );
    let chosen = null;
    if (tied.length === 1) {
      chosen = best.g;
    } else {
      // Allow reconciling ONE twin ONLY when tied groups are genuinely indistinguishable twins
      const refG = tied[0].g;
      const allTwins = tied.every(
        ({ g }) =>
          g.merchantKey === refG.merchantKey &&
          g.total === refG.total &&
          g.totalCost === refG.totalCost &&
          (g.purchaseDate || g.firstRealDate) ===
            (refG.purchaseDate || refG.firstRealDate),
      );
      if (allTwins) {
        chosen = refG;
        chosen.cancelAmbiguousTwin = true;
      } else {
        r.cancelReview = true;
        for (const { g } of tied) g.cancelReview = true;
      }
    }
    if (chosen) {
      chosen.cancelled = true;
      chosen.cancelRefundId = r.id;
      chosen.cancelDate = rDate;
      chosen.cancelStatus = r.status;
      r.cancelRefundFor = chosen.id;
      r.review = false;
      for (const it of chosen.items) {
        it.cancelled = true;
        if (it.row) {
          it.row.cancelledInstallment = true;
          it.row.cancelRefundId = r.id;
        }
      }
    }
  }

  const installmentGroups = allGroups.filter((g) => !g.cancelled);
  const cancelledInstallmentGroups = allGroups.filter((g) => g.cancelled);
  const installments = [];
  const cancelledInstallments = [];
  const future = [];

  for (const group of installmentGroups) {
    const anchor =
      group.items.filter((it) => it.row).slice(-1)[0]?.row || null;
    for (const it of group.items) {
      if (it.month === m) installments.push(it);
      if (it.estimated && !it.beforeImported && it.month >= m && anchor) {
        future.push({
          ...anchor,
          id: anchor.id,
          groupId: group.id,
          date: it.month,
          month: it.month,
          part: it.part,
          number: it.number,
          total: it.total,
          cost: it.cost,
          status: "estimado",
          state: "estimada",
          estimated: true,
        });
      }
    }
  }
  for (const group of cancelledInstallmentGroups) {
    for (const it of group.items) {
      if (it.month === m) cancelledInstallments.push(it);
    }
  }

  // Assign concise disambiguating labels when multiple active installments share person & cost in month m
  const peerBuckets = new Map();
  for (const it of installments) {
    const key = partyKey(it.person) + "|" + it.cost;
    if (!peerBuckets.has(key)) peerBuckets.set(key, []);
    peerBuckets.get(key).push(it);
  }
  for (const bucket of peerBuckets.values()) {
    if (bucket.length < 2) continue;
    const tokens = bucket.map((it) => installmentGroupMap.get(it.groupId)?.orderToken || "");
    const uniqueTokens = new Set(tokens.filter(Boolean));
    const dates = bucket.map((it) => {
      const g = installmentGroupMap.get(it.groupId);
      return g?.purchaseDate || g?.firstRealDate || "";
    });
    const uniqueDates = new Set(dates.filter(Boolean));
    bucket.forEach((it, idx) => {
      const g = installmentGroupMap.get(it.groupId);
      let label = "";
      if (uniqueTokens.size === bucket.length && g?.orderToken) {
        label = "#" + g.orderToken;
      } else if (uniqueDates.size === bucket.length && dates[idx]) {
        label = "compra " + dates[idx].slice(8, 10) + "/" + dates[idx].slice(5, 7);
      } else {
        label = "Compra " + (idx + 1) + " de " + bucket.length;
      }
      it.groupLabel = label;
      if (g && !g.groupLabel) g.groupLabel = label;
    });
  }

  const statusRank = { confirmado: 0, pendente: 1, estimado: 2 };
  installments.sort(
    (a, b) =>
      statusRank[a.status] - statusRank[b.status] ||
      b.cost - a.cost ||
      a.person.localeCompare(b.person, "pt-BR") ||
      a.number - b.number,
  );
  future.sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      a.person.localeCompare(b.person, "pt-BR") ||
      a.number - b.number,
  );

  const confirmed = sum(installments.filter((it) => it.status === "confirmado"), (it) => it.cost);
  const pending = sum(installments.filter((it) => it.status === "pendente"), (it) => it.cost);
  const estimated = sum(installments.filter((it) => it.status === "estimado"), (it) => it.cost);
  const installmentSummary = {
    month: m,
    count: installments.length,
    confirmedCount: installments.filter((it) => it.status === "confirmado").length,
    pendingCount: installments.filter((it) => it.status === "pendente").length,
    estimatedCount: installments.filter((it) => it.status === "estimado").length,
    confirmed,
    pending,
    estimated,
    realTotal: confirmed + pending,
    total: confirmed + pending + estimated,
  };

  return {
    future,
    installments,
    cancelledInstallments,
    installmentSummary,
    installmentGroups,
    cancelledInstallmentGroups,
    installmentGroupMap,
    installmentByRow,
  };
}
// Every goal has its own monthly history. The original goal keeps its old keys.
function monthGoals(s, keys, latest, m) {
  const ids = new Set([""]);
  for (const key of keys) {
    const match = /^(?:goal|override):([a-z0-9-]+:)\d{4}-\d{2}$/.exec(key);
    if (match) ids.add(match[1]);
  }
  const items = [];
  for (const id of ids) {
    const base = latest("goal:" + id);
    const override = s["override:" + id + m];
    const active = override || base;
    if (!active || active.archived) continue;
    const data = active.pause ? (active.previous || base || {}) : active;
    items.push({id, base, override, name:data.name || "Economia", tag:data.tag || "",
      pause:!!active.pause, min:data.min ?? null, ideal:data.ideal ?? null});
  }
  return items;
}
function totalGoals(items) {
  const live = items.filter(x => !x.pause);
  return {pause:!!items.length && !live.length, min:sum(live,x=>x.min||0),
    ideal:sum(live,x=>x.ideal ?? x.min ?? 0)};
}
// Book just the checking side of matched transfers, never a Pix inferred from free text.
function reserveFlows(all, done) {
  const byId = new Map(all.map(x=>[x.id,x]));
  const movements = done.filter(x=>{
    if (!fromBank(x) || x.card || !x.a || x.accountSubtype==="SAVINGS_ACCOUNT") return false;
    const peer = byId.get(x.ownTransferPairId);
    const savings = x.ownTransfer && x.accountSubtype==="CHECKING_ACCOUNT" &&
      peer?.accountSubtype==="SAVINGS_ACCOUNT" && peer.status==="confirmado";
    const reserved = x.operation==="TRANSFERENCIA_SALDO_RESERVADO" && x.kind==="Revisar";
    if (!savings && !reserved) return false;
    x.reserve = savings ? "Poupança" : "Saldo reservado";
    x.review = false;
    return true;
  });
  const deposits = sum(movements.filter(x=>x.a<0),x=>-x.a);
  const withdrawals = sum(movements.filter(x=>x.a>0),x=>x.a);
  return {movements,deposits,withdrawals,net:deposits-withdrawals};
}
function budgetStatus(M,cat) {
  const spent = M.done.filter(x=>x.cat===cat && x.cost);
  const planned = [...M.pending,...M.open].filter(x=>x.cat===cat && x.cost);
  const used = sum(spent), held = sum(planned);
  return {spent,planned,used,held,total:used+held};
}
// Funding is a local annotation. Never subtract it from the actual expense.
function canFund(x){
  return x.a>0 && x.status==="confirmado" && !x.ownTransfer && isOwnTransferCandidate(x);
}
function funding(all,s){
  const byId=new Map(all.map(x=>[x.id,x]));
  for(const x of all){
    const choice=s["fund:"+x.id];
    if(!choice || !canFund(x)) continue;
    x.external=true;
    x.review=x.ownTransferReview=false;
    x.ownTransferReviewReason="";
    x.income=0;
    const y=byId.get(choice.payment);
    if(!y || y.status!=="confirmado" || y.card || y.a>=0 ||
       y.date.slice(0,7)!==x.date.slice(0,7) || y.cost<=(y.covered||0))continue;
    x.applied=Math.min(x.a,y.cost-(y.covered||0),choice.amount??x.a);
    x.payment=y.id;
    y.covered=(y.covered||0)+x.applied;
  }
}

// Assign the cash outflow to the invoice, independently of the ledger month.
function projectedCardDue(card,date){
  const cycle=[...(card.bills||[])].reverse().find(b=>b.close&&b.due);
  if(!cycle)return shift(date.slice(0,7),1);
  const diff=(Number(date.slice(0,4))-Number(cycle.close.slice(0,4)))*12+
    Number(date.slice(5,7))-Number(cycle.close.slice(5,7));
  return addMonthsClamped(cycle.due,diff+(date>addMonthsClamped(cycle.close,diff)?1:0));
}
function cardPayments(data,current){
  const month=data.today.slice(0,7), charges=[];
  const cards=(data.s.bankSnapshot?.accounts||[]).filter(a=>a.card);
  for(const card of cards){
    const bills=card.bills||[], last=bills.at(-1);
    const rows=current.all.filter(x=>x.card&&x.account===card.name);
    const items=current.installmentGroups.flatMap(g=>g.items).filter(x=>x.account===card.name);
    const billed=new Set(bills.map(b=>b.id));
    // Earlier unpaid amounts can already be rolled into the latest invoice.
    for(const b of bills){
      if(b.remaining>0 && (b===last||b.due>=data.today))
        charges.push({key:b.due<month?month:b.due.slice(0,7),date:b.due,cost:b.remaining,
          account:card.name,name:"Fatura",billId:b.id,details:rows.filter(x=>x.billId===b.id&&x.a<0)});
    }
    function due(date){return projectedCardDue(card,date);}
    function add(x,date,cost,part){
      if(!date||cost<=0||date.slice(0,7)<month||billed.has(x.billId))return;
      if(bills.some(b=>b.due.slice(0,7)===date.slice(0,7)))return;
      charges.push({key:date.slice(0,7),date,cost,account:card.name,
        name:(x.person||"Compra")+(part?" · "+part:""),sourceId:x.sourceId||x.id,part,estimated:true});
    }
    for(const x of rows){
      if(x.a>=0||x.kind==="Fatura"||x.cancelledInstallment||x.supersededBy)continue;
      add(x,x.billDueDate||due(x.date),-x.a,x.part);
    }
    for(const x of items.filter(x=>x.estimated&&!x.beforeImported)){
      const anchor=current.installmentGroupMap.get(x.groupId).items.find(it=>it.row);
      if(!anchor)continue;
      const base=bills.find(b=>b.id===anchor.billId)?.due||anchor.dueDate||due(anchor.row.date);
      const n=x.number-anchor.number;
      add(x,base.length===10?addMonthsClamped(base,n):shift(base,n),x.cost,x.part);
    }
  }
  return charges;
}
function room(data,current){
  const month=data.today.slice(0,7);
  const income=sum(current.done,x=>x.income);
  const external=sum(current.done.filter(x=>x.external),x=>x.a);
  const covered=sum(current.done,x=>x.covered||0);
  const expenses=sum(current.done);
  const cards=cardPayments(data,current);
  const wages=[1,2,3].map(i=>sum(current.all.filter(x=>x.kind==="Salário"&&
    x.status==="confirmado"&&x.date.startsWith(shift(month,-i))),x=>x.income));
  const wage=Math.min(...wages);
  const steady=wage>0&&Math.max(...wages)<=wage*1.25;
  let running=current.cash.balance, floor=Infinity, credit=Infinity;
  const periods=[];
  for(let i=0;i<4;i++){
    const key=shift(month,i),view=i?model(data,key):current;
    const incoming=i&&steady?wage:0;
    const payments=[...cards.filter(x=>x.key===key),
      ...view.open.map(x=>({name:x.name,cost:x.cost,date:x.due,estimated:true})),
      ...view.pending.filter(x=>!x.card&&x.a<0&&!x.ownTransfer)
        .map(x=>({name:x.person,cost:-x.a,date:x.date,estimated:true}))];
    if(view.left)payments.push({name:"Para suas metas",cost:view.left,date:key+"-31"});
    payments.sort((a,b)=>a.date.localeCompare(b.date));
    const total=sum(payments);
    if(running!=null){
      running+=incoming-total;
      floor=Math.min(floor,running);
      if(i)credit=Math.min(credit,running);
    }
    periods.push({key,incoming,payments,total,running});
  }
  return {income,external,covered,expenses,periods,steady,
    debit:running==null?null:Math.max(0,floor),
    credit:running==null?null:floor<0?0:Math.max(0,credit)};
}
function model({ s, rows, today }, m, prepared = null) {
  const keys = Object.keys(s);
  function latest(prefix) {
    let k = keys
      .filter(
        (k) =>
          k.startsWith(prefix) &&
          k.length === prefix.length + 7 &&
          k.slice(-7) <= m,
      )
      .sort()
      .pop();
    return s[k];
  }
  let all = prepared || rows.map((r) => {
    const locked = fromBank(r);
    let x = locked ? {...r} : {
      ...r,
      ...(r.name ? s["rule:" + r.name] : {}),
      ...s["edit:" + r.id],
    };
    if (!locked && x.salary && x.a > 0 && x.kind === "Pix" && !s["edit:" + r.id]?.kind)
      x.kind = "Salário";
    const name = partyText(r.name);
    const description = partyText(r.description);
    const origin = name || description;
    x.fromDescription = !name && !!description;
    x.displayOrigin = origin || String(r.description || "").trim() || "Não identificado";
    x.nickKey = r.contact ? "nickname:id:" + r.contact :
      origin ? "nickname:name:" + partyKey(origin) : "nickname:single:" + r.id;
    return x;
  });
  if (!prepared) {
  // Preserve old per-entry nicknames. Never guess between conflicting aliases.
  const inherited = new Map();
  for (const x of all) {
    const old = s["nickname:single:" + x.id];
    if (!old || Object.hasOwn(s,x.nickKey)) continue;
    if (!inherited.has(x.nickKey)) inherited.set(x.nickKey,new Map());
    const names = inherited.get(x.nickKey);
    if (!names.has(partyKey(old))) names.set(partyKey(old),old);
  }
  for (const x of all) {
    const old = inherited.get(x.nickKey);
    x.nicknameConflict = old?.size > 1;
    x.nickname = Object.hasOwn(s,x.nickKey) ? s[x.nickKey] || "" :
      (old?.size === 1 ? old.values().next().value : s["nickname:single:" + x.id]) || "";
    x.person = x.nickname || x.alias || x.displayOrigin;
  }
  for (let x of all) {
    let refund = x.kind === "Estorno" && x.a > 0;
    let orig =
      refund &&
      all.find(
        (y) =>
          y.id === x.link &&
          y.a < 0 &&
          y.status === "confirmado" &&
          !["Interna", "Fatura", "Revisar"].includes(y.kind),
      );
    let neutral = ["Fatura", "Interna", "Resgate", "Revisar"].includes(x.kind);
    x.cost = orig ? -x.a : x.a < 0 && !neutral ? -x.a : 0;
    if (orig) x.cat = orig.cat;
    x.income = x.a > 0 && !neutral && !refund && !x.card ? x.a : 0;
    x.flow = x.card || x.kind === "Interna" ? 0 : x.a;
    x.accountFlow = x.card ? 0 : x.a;
    x.review = x.kind === "Revisar" || (refund && !orig);
    x.ownTransfer = false;
    x.ownTransferPairId = null;
    x.ownTransferPeerAccount = null;
    x.ownTransferReview = false;
    x.ownTransferReviewReason = "";
    x.cancelledInstallment = false;
    x.cancelRefundId = null;
    x.cancelRefundFor = null;
    x.cancelReview = false;
    x.partialRefundReview = false;
    x.supersededBy = null;
  }
  detectOwnTransfers(all);
  funding(all,s);
  }
  let month = all
    .filter((x) => x.date.startsWith(m))
    .sort((a, b) => b.date.localeCompare(a.date));
  let done = month.filter((x) => x.status === "confirmado"),
    pending = month.filter((x) => x.status !== "confirmado");
  let ownTransfers = month.filter((x) => x.ownTransfer);
  let ownTransferReviews = month.filter((x) => x.ownTransferReview);
  let plans = keys
    .filter((k) => k.startsWith("plan:") && s[k].start <= m)
    .map((k) => {
      let id = k.slice(5),
        key = "occ:" + id + ":" + m;
      let x = { ...s[k], ...s[key], key };
      x.paid = done.find((r) => r.id === x.link && r.cost > 0);
      x.due =
        m +
        "-" +
        String(
          Math.min(
            x.day,
            new Date(
              Date.parse(shift(m, 1) + "-01T00:00:00Z") - 86400000,
            ).getUTCDate(),
          ),
        ).padStart(2, "0");
      x.cost = x.skip || x.paid ? 0 : x.hi;
      return x;
    });
  let open = plans.filter((x) => x.cost);
  const goals = monthGoals(s,keys,latest,m);
  const goal = totalGoals(goals), target = goal.ideal;
  const original = latest("goal:") || {};
  const reserves = reserveFlows(all,done);
  let cash = s.demo ? {...s["cash:" + m]} : {};
  const snap=s.bankSnapshot;
  if (!s.demo && snap && snap.asof.slice(0,7)===m && today?.startsWith(m)) {
    const banks=snap.accounts.filter(a=>!a.card && !a.savings);
    if (banks.length && banks.every(a=>Number.isSafeInteger(a.balance))) {
      cash={balance:sum(banks,a=>a.balance),asof:snap.asof,
            bill:snap.accounts.some(a=>a.card) ? null : 0};
    }
  }
  if (!s.demo) cash.saved = Math.max(0,reserves.net);
  let left = Math.max(0, target - (cash.saved || 0));
  let due = sum(open),
    hold = sum(
      pending.filter((x) => !x.card && x.a < 0 && !x.ownTransfer),
      (x) => -x.a,
    );
  let potential =
    cash.balance == null || cash.bill == null
      ? null
      : cash.balance - cash.bill - due - hold;
  let free = potential == null ? null : potential - left;
  let caps = Object.create(null);
  for (let k of keys.filter((k) => /^(limit|cap):/.test(k))) {
    let c = k.slice(k.indexOf(":")+1,-8),
      v = s["cap:" + c + ":" + m] ?? latest("limit:" + c + ":");
    if (v != null) caps[c] = v;
  }
  const {
    future,
    installments,
    cancelledInstallments,
    installmentSummary,
    installmentGroups,
    cancelledInstallmentGroups,
    installmentGroupMap,
    installmentByRow,
  } = prepared ? {} : buildInstallments(all, m, s.bankSnapshot);
  return {
    all,
    month,
    done,
    pending,
    ownTransfers,
    ownTransferReviews,
    plans,
    open,
    original, goals, reserves,
    goal,
    cash,
    left,
    due,
    hold,
    potential,
    free,
    caps,
    future,
    installments,
    cancelledInstallments,
    installmentSummary,
    installmentGroups,
    cancelledInstallmentGroups,
    installmentGroupMap,
    installmentByRow,
  };
}
if (typeof module !== "undefined") module.exports = { model, sum, shift, budgetStatus, room, cardPayments, projectedCardDue };
else globalThis.AmoraEngine = { model, sum, shift, cardPayments, projectedCardDue, budgetStatus, room };
