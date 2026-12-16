const {model}=require("../../src/frontend/engine"),assert=require("node:assert/strict");
const rows=["N. Silva","Nome Silva","N. Silva"].map((name,i)=>({
 id:String(i),a:i?-100:100,name,contact:i===2?"b":"a",kind:"Pix",date:"2026-12-01",status:"confirmado"
}));
const s={"nickname:id:a":"Nina","edit:0":{note:"teste",cat:"Casa"}};
const read=()=>model({rows,s},"2026-12").all;
assert.deepEqual(read().map(x=>x.person),["Nina","Nina","N. Silva"]);
rows.push({...rows[0],id:"4",date:"2027-01-01",name:"N SILVA"});
assert.equal(read()[3].person,"Nina");
assert.equal(read()[0].cat,"Casa");
assert.equal(read()[0].note,"teste");
s["nickname:id:a"]=null;
assert.equal(read()[0].person,"N. Silva");
console.log("Apelidos OK");
