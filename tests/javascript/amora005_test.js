const assert=require("node:assert/strict"), source=require("fs").readFileSync(require("node:path").join(__dirname,"../../src/frontend/ui.js"),"utf8");
const D={s:{bankSnapshot:{accounts:[]}}};let M={month:[],installments:[],cancelledInstallments:[]};
const funcs=eval(source.slice(source.indexOf("function bankLabel"),source.indexOf("function explain("))+";({accountPT,sourceOptions,matchesSource,bankCatalog})");
const accounts=D.s.bankSnapshot.accounts;
for(const [name,card,bank] of [["Nu Pagamentos S.A. - Instituição de Pagamento · abc123",false],["gold · 123abc",true],["Banco Santander Pessoa Física · abc234",false],["FREE VISA     · abc345",true],["gold · abc456",true,"Outro Banco"],["Conta · abc567",false,"Outro Banco"],["Conta · abc678",false,"Outro Banco"],["Platinum · abc789",true]])accounts.push({name,card,bank});
const items=accounts.map(a=>({account:a.name})), original=JSON.stringify(accounts);
const labels=accounts.map(a=>funcs.accountPT(a.name));
assert.deepEqual(labels.slice(0,5),["Nubank · Conta","Nubank · Gold","Santander · Conta","Santander · Free Visa","Outro Banco · Gold"]);
assert.notEqual(labels[5],labels[6]);assert.equal(labels[7],"Platinum");
for(const [value,n] of [["bank:Nubank",2],["bank:Santander",2],["",8],[accounts[1].name,1]])assert.equal(items.filter(x=>funcs.matchesSource(x.account,value,funcs.bankCatalog())).length,n);
assert.ok(funcs.sourceOptions(items).some(x=>x[0]==="bank:Santander"));
assert.equal(original,JSON.stringify(accounts));console.log("AMORA-005 nomes, duplicatas, filtros e dados preservados OK");
for(const intermediary of ["MeuPluggy","MEU Pluggy","Pluggy","meu-pluggy"]){
  M={month:items};
  D.s.bankSnapshot.accounts=accounts.map(a=>({...a,bank:a.bank||intermediary}));
  const before=JSON.stringify(D.s.bankSnapshot);
  assert.deepEqual(accounts.map(a=>funcs.accountPT(a.name)),labels);
  assert.equal(JSON.stringify(D.s.bankSnapshot),before);
  assert.equal(items.filter(x=>funcs.matchesSource(x.account,"bank:Nubank",funcs.bankCatalog())).length,2);
}
