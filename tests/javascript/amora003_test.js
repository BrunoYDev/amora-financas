const assert=require("node:assert/strict");
const {model,budgetStatus}=require("../../src/frontend/engine");
const m="2026-12",today=m+"-10";
const s={"goal:2026-11":{min:5000,ideal:10000},
  "goal:trip:2026-12":{name:"Viagem",tag:"Lazer",min:20000},
  "override:trip:2027-01":{pause:true},"override:2026-12":{ideal:7500},
  "limit:Pets:2026-11":5000,"cap:Pets:2026-12":0,
  bankSnapshot:{asof:today,accounts:[{balance:50000},{balance:40000,savings:true}]}};
const base={date:today,status:"confirmado",account:"A",kind:"Revisar",operation:"TRANSFERENCIA_SALDO_RESERVADO",a:-4000,cat:"Outros"};
const pix={operation:"PIX",kind:"Pix",contact:"self",cat:"Same person transfer"};
const rows=[{}, {a:1100},{status:"pendente"},{card:true},{...pix,accountSubtype:"CHECKING_ACCOUNT",a:-8000},
  {...pix,accountSubtype:"SAVINGS_ACCOUNT",account:"B",a:8000},
  {kind:"Compra",operation:"PAGAMENTO",cat:"Pets",description:"Caixinha",a:-900},
  {operation:"RESGATE_APLIC_FINANCEIRA",kind:"Resgate",a:700},
  {operation:"PIX",kind:"Pix",name:"Caixinha",cat:"Pets",a:-300,status:"pendente"}]
  .map((x,i)=>({...base,...x,id:"pluggy:"+i}));
const read=(month=m,items=rows)=>model({s,rows:items,today},month);
const M=read();
assert.equal(M.goal.ideal,27500);
assert.equal(M.goals[1].tag,"Lazer");
assert.equal(read("2027-01").goal.ideal,10000);
assert.equal(read("2027-02").goal.ideal,30000);
assert.equal(read("2026-11").goals.length,1);
assert.equal(M.reserves.deposits,12000);
assert.equal(M.reserves.withdrawals,1100);
assert.equal(M.reserves.net,10900);
assert.equal(M.cash.balance,50000);
assert.equal(M.left,16600);
assert.equal(M.free,50000-16600-4300);
assert.equal(M.all[0].cost,0);
assert.equal(M.all[1].income,0);
assert.equal(M.all[4].accountFlow,-8000);
assert.equal(M.caps.Pets,0);
assert.equal(read("2027-01").caps.Pets,5000);
assert.equal(budgetStatus(M,"Pets").total,1200);
assert.equal(read(m,[rows[4]]).reserves.net,0);
assert.equal(read(m,[rows[1]]).left,27500);
assert.equal(read(m,rows.map(x=>({...x,accountSubtype:undefined}))).reserves.net,2900);
s["goal:trip:2027-02"]={archived:true};
assert.equal(read("2027-03").goals.length,1);
console.log("AMORA-003 metas, reservas, orçamentos OK");
