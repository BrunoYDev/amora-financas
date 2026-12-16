const assert=require("node:assert/strict");
const {model,room,shift}=require("../../src/frontend/engine");
const key="2026-12",today=key+"-10";
const base={source:"pluggy",date:today,status:"confirmado",account:"A",card:false};
const rows=[{...base,id:"in",kind:"Pix",a:3000,operation:"PIX",cat:"Same person transfer"},
  {...base,id:"out",kind:"Compra",cat:"Casa",a:-9000},
  {...base,id:"pay",kind:"Salário",a:20000}];
const s={bankSnapshot:{asof:today,accounts:[{balance:12000},{savings:true,balance:80000},{card:true}]}};
const data={rows,s,today};
const raw=JSON.stringify(rows);
const calc=()=>room(data,model(data,key));
assert.equal(calc().debit,12000);
assert.equal(calc().external,0);
s["fund:in"]={payment:"out"};
assert.equal(calc().income,20000);
assert.equal(calc().expenses,9000);
assert.equal(calc().covered,3000);
assert.equal(model(data,key).ownTransferReviews.length,0);
s["fund:in"]=null;
assert.equal(calc().external,0);
s["outlook:2026-12"]={income:900000,bill:900000,other:900000};
assert.equal(calc().credit,12000);
assert.equal(raw,JSON.stringify(rows));
const card=s.bankSnapshot.accounts[2];
card.name="Card";
card.bills=[{id:"paid",close:"2026-11-28",due:"2026-12-06",remaining:0}];
rows.push({...base,card:true,account:"Card",id:"old",kind:"Compra",billId:"paid",date:"2026-11-20",a:-9000},
  {...base,card:true,account:"Card",id:"next",part:"1/2",kind:"Parcela",date:"2027-01-10",a:-2500,name:"Loja",status:"pendente"});
assert.deepEqual(calc().periods.map(x=>x.total),[0,0,2500,2500]);
assert.equal(calc().credit,7000);
s.bankSnapshot.accounts[0].balance=0;
assert.equal(calc().debit,0);
assert.equal(calc().credit,0);
for(const i of [1,2,3])rows.push({...base,id:"w"+i,kind:"Salário",date:shift(key,-i)+"-02",a:5000});
assert.equal(calc().credit,5000);
card.bills[0].remaining=120;
assert.equal(calc().credit,0);
console.log("AMORA-010 vencimento, origem e previsão automática OK");
