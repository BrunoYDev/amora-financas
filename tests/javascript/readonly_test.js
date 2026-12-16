const {model}=require('../../src/frontend/engine'),assert=require('node:assert/strict');
const base={name:'Exemplo',a:100,date:'2026-12-01',kind:'Pix',status:'confirmado',cat:'Outros'};
const rows=[{...base,id:'pluggy:1'},{...base,source:'pluggy',id:'b'},{...base,id:'csv:1'}];
const s={'rule:Exemplo':{salary:true,cat:'Casa'},'edit:pluggy:1':{a:777,kind:'Interna'},'nickname:name:exemplo':'Teste'};
const [a,b,c]=model({s,rows},'2026-12').all;
for(const x of [a,b])assert.deepEqual([x.kind,x.a,x.cat,x.person],['Pix',100,'Outros','Teste']);
assert.equal(c.kind,'Salário');
console.log('Somente leitura OK');
