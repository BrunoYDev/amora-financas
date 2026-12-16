const { model, sum } = require("../../src/frontend/engine"),
  assert = require("node:assert/strict");
const m = "2026-12",
  s = {
    "goal:2026-12": { ideal: 50000 },
    "cash:2026-12": { balance: 100000, bill: 0 },
    "plan:a": { start: m, hi: 10000, day: 15, cat: "Pets" },
  };
let rows = [];
function add(kind, a, card = false, extra = {}) {
  rows.push({
    id: String(rows.length),
    date: m + "-01",
    kind,
    a,
    card,
    status: "confirmado",
    cat: "Pets",
    ...extra,
  });
}
const read = (month = m) => model({ s, rows }, month);
add("Compra", -10000, true);
add("Fatura", -10000);
add("Interna", -9000);
add("Interna", 9000);
assert.equal(sum(read().done), 10000);
assert.equal(
  sum(read().done, (x) => x.flow),
  -10000,
);
assert.equal(
  sum(read().done, (x) => x.income),
  0,
);
add("Estorno", 3000, true, { link: "0" });
assert.equal(sum(read().done), 7000);
add("Parcela", -5000, true, { part: "1/3" });
assert.equal(read().future.length, 2);
assert.equal(sum(read().done), 12000);
s["occ:a:" + m] = { link: "0" };
assert.equal(read().due, 0);
assert.equal(read("2027-01").due, 10000);
s["override:" + m] = { ideal: 30000 };
assert.equal(read().goal.ideal, 30000);
assert.equal(read("2027-01").goal.ideal, 50000);
console.log("Cálculos OK");
assert.equal(read().plans[0].due, "2026-12-15");
const config = {"cash:2026-12":{balance:999,bill:0},bankSnapshot:{asof:"2026-12-15",accounts:[{card:false,balance:10000},{card:true,balance:20}]}};
const position = () => model({s:config,rows:[],today:"2026-12-15"},m);
assert.equal(position().cash.balance,10000);
assert.equal(position().free,null);
config.bankSnapshot.accounts.pop();
assert.equal(position().free,10000);
delete config.bankSnapshot;
assert.equal(position().free,null);
