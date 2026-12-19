const assert=require("node:assert/strict");
const {project,occurrences}=require("../../src/frontend/planning.js");
const entity=(id,kind,payload)=>({id,kind,payload});
const range=(min,typical,max)=>({min,typical,max});
const data={today:"2026-12-01",rows:[],s:{bankSnapshot:{asof:"2026-12-01",accounts:[{name:"Banco",balance:50000}]}, "plan:old":{name:"Conta",cat:"Casa",lo:80000,hi:80000,day:5,start:"2026-12"}}};
const expense=entity("expense","commitment",{label:"Conta",dueDate:"2026-12-05",amountRange:range(70000,80000,90000),paymentMethod:"cash",legacyPlanKey:"plan:old"});
const income=entity("income","income",{category:"variable",expectedDate:"2026-12-10",amountRange:range(0,100000,150000),certainty:"uncertain"});
const state={entities:[expense,income],links:[]};
const p=project(data,state,{horizon:1}).periods[0];
assert.equal(p.obligations,80000);assert.equal(p.minimumCash,-30000);assert.equal(p.closingCash,70000);
assert.equal(project(data,state,{horizon:1,mode:"conservative"}).periods[0].closingCash,-40000);
assert.equal(project({...data,s:{}},state,{horizon:1}).periods[0].closingCash,null);
assert.equal(project(data,{entities:[{...expense,payload:{...expense.payload,paymentMethod:"card"}}]},{horizon:1}).periods[0].closingCash,null);
assert.deepEqual(occurrences(entity("r","income",{recurrence:{startDate:"2026-12-31",day:31,intervalMonths:1}}),"2026-12-01","2027-04-01").map(x=>x.date),["2026-12-31","2027-01-31","2027-02-28","2027-03-31"]);
assert.equal(project({...data,s:{...data.s,bankSnapshot:{...data.s.bankSnapshot,asof:"2026-11-30"}}},state,{horizon:1}).periods[0].closingCash,null);
assert.equal(project(data,state,{horizon:12}).periods.length,12);
console.log("Planning foundation OK");
const {splitAmount}=require("../../src/frontend/planning.js");
const participants=[{id:"a",weightBps:3700},{id:"b",weightBps:6300}];
assert.deepEqual(splitAmount(200000,[{id:"a",weightBps:4000},{id:"b",weightBps:6000}]),{a:80000,b:120000});
assert.deepEqual(splitAmount(1,[{id:"b",weightBps:5000},{id:"a",weightBps:5000}]),{a:1,b:0});
const share=entity("share","sharedExpense",{commitmentRef:"expense",participants,selfId:"a",payerId:"a",refundDelayDays:2});
const alloc=entity("alloc","allocation",{sourceRef:"income",targetRef:"expense",amount:120000,priority:1});
const sharedState={entities:[expense,income,share,alloc],links:[]};
const result=project(data,sharedState,{horizon:1});
assert.equal(result.splits[0].personal,29600);
assert.equal(result.periods[0].obligations,80000);
assert.equal(result.periods[0].expectedInflows,150400);
assert.equal(result.allocations[0].assigned,100000);
assert.equal(result.allocations[0].shortfall,20000);
assert.equal(result.periods[0].closingCash,120400);
const third=project(data,{entities:[expense,income,{...share,payload:{...share.payload,payerId:"b"}}],links:[]},{horizon:1});
assert.equal(third.periods[0].obligations,29600);
assert.equal(third.periods[0].expectedInflows,100000);
assert.equal(project(data,sharedState,{horizon:1,mode:"conservative"}).periods[0].expectedInflows,0);
console.log("Shared expenses and allocations OK");
const received={id:"bank-income",date:"2026-12-01",a:100000,kind:"Salário",status:"confirmado",account:"Banco",name:"Empresa",cat:"Trabalho"};
const linked={id:"link",entityId:"income",occurrenceId:"income:2026-12-10",movementId:received.id,amount:100000,role:"income",status:"confirmed"};
const reconciled=project({...data,rows:[received]}, {entities:[expense,income],links:[linked]}, {horizon:1});
assert.equal(reconciled.periods[0].expectedInflows,0);
assert.equal(reconciled.periods[0].confirmedFlows.length,1);
assert.equal(reconciled.periods[0].closingCash,-30000);
const partial=project({...data,rows:[received]}, {entities:[expense,income],links:[{...linked,amount:40000}]}, {horizon:1});
assert.equal(partial.periods[0].expectedInflows,60000);
assert.equal(project(data,{entities:[expense,income],links:[linked]},{horizon:1}).periods[0].closingCash,null);
const scenario=entity("scenario","scenario",{baseRevisionRefs:{expense:1},horizonMonths:1,overrides:[{targetRef:"expense",field:"amountRange",value:range(10000,10000,10000)}],assumptions:[]});
const scenarioState={entities:[{...expense,revision:1},income,scenario],links:[]};
assert.equal(project(data,scenarioState,{scenarioId:"scenario"}).periods[0].obligations,10000);
assert.equal(project(data,scenarioState,{horizon:1}).periods[0].obligations,80000);
console.log("Reconciliation and scenario foundation OK");
const refundRow={...received,id:"refund-bank",a:50400,kind:"Pix",date:"2026-12-01"};
const refundLink={...linked,id:"refund-link",entityId:"expense",occurrenceId:"expense:2026-12-05",movementId:refundRow.id,amount:50400,role:"refund"};
const refunded=project({...data,rows:[refundRow]}, {...sharedState,links:[refundLink]}, {horizon:1});
assert.equal(refunded.periods[0].expectedInflows,100000);
assert.equal(refunded.periods[0].confirmedFlows[0].direction,"in");
const candidate={...received,date:"2026-12-01"};
const near={...income,payload:{...income.payload,expectedDate:"2026-12-02"}};
assert.equal(project({...data,rows:[candidate]},{entities:[near],links:[]},{horizon:1}).suggestions[0].ambiguous,false);
assert.equal(project({...data,rows:[candidate,{...candidate,id:"second"}]},{entities:[near],links:[]},{horizon:1}).suggestions[0].ambiguous,true);
console.log("Refund and candidate review OK");
const cardData={...data,s:{bankSnapshot:{asof:data.today,accounts:[{name:"Banco",balance:50000},{name:"Cartão",card:true,bills:[{id:"b",close:"2026-12-10",due:"2026-12-17",remaining:0}]}]}}};
const cardExpense=entity("card-expense","commitment",{dueDate:"2026-12-05",paymentMethod:"card",cardRef:"Cartão",amountRange:range(10000,10000,10000)});
assert.equal(project(cardData,{entities:[cardExpense],links:[]},{horizon:1}).periods[0].events[0].date,"2026-12-17");
const purchase={id:"purchase",a:-10000,card:true,account:"Cartão",kind:"Compra",date:"2026-12-01",status:"confirmado",billId:"b"};
const cardLink={id:"card-link",entityId:"card-expense",occurrenceId:"card-expense:2026-12-05",movementId:"purchase",amount:10000,role:"payment",status:"confirmed"};
const billedData={...cardData,rows:[purchase],s:{bankSnapshot:{...cardData.s.bankSnapshot,accounts:[cardData.s.bankSnapshot.accounts[0],{...cardData.s.bankSnapshot.accounts[1],bills:[{id:"b",close:"2026-12-10",due:"2026-12-17",remaining:10000}]}]}}};
assert.equal(project(billedData,{entities:[cardExpense],links:[cardLink]},{horizon:1}).periods[0].obligations,10000);
const partialCandidate=project({...data,rows:[{...candidate,a:40000}]},{entities:[near],links:[]},{horizon:1}).suggestions[0];
assert.equal(partialCandidate.candidateAmounts[candidate.id],40000);
assert.equal(partialCandidate.ambiguous,true);
console.log("Card projection and partial candidates OK");
assert.equal(project(data,state,{horizon:1}).actions.find(a=>a.kind==="cash_shortfall").amount,30000);
assert.equal(result.actions.find(a=>a.kind==="allocation_shortfall").amount,20000);
assert.ok(project({...data,s:{}},state,{horizon:1}).actions.some(a=>a.kind==="unknown_cash"));
const lateData={...data,today:"2026-12-09",s:{...data.s,bankSnapshot:{...data.s.bankSnapshot,asof:"2026-12-09"}}};
assert.equal(project(lateData,sharedState,{horizon:1}).actions.find(a=>a.kind==="late_refund").amount,50400);
const {incomeWeight}=require("../../src/frontend/planning.js");
assert.equal(incomeWeight(200000,300000),4000);
assert.equal(incomeWeight(0,300000),0);
assert.throws(()=>incomeWeight(0,0));
const {salaryBasis,splitSuggestion}=require("../../src/frontend/planning.js");
const salaryRows=[{...received,id:"oct",date:"2026-10-05",a:250000},{...received,id:"nov",date:"2026-11-05",a:250000}];
const salaryData={...data,rows:salaryRows};
assert.equal(salaryBasis(salaryData),250000);
assert.equal(salaryBasis({...salaryData,rows:salaryRows.slice(1)}),null);
const basisShare={...share.payload,mode:"proportional",incomeBasis:{source:"bank",self:200000,other:300000},participants:[{id:"a",weightBps:4000},{id:"b",weightBps:6000}]};
assert.deepEqual(splitSuggestion(salaryData,basisShare),{salary:250000,weight:4545});
assert.equal(splitSuggestion(salaryData,{...basisShare,incomeBasis:{...basisShare.incomeBasis,source:"declared"}}),null);
const limited={...data,s:{...data.s,"cap:Casa:2026-12":50000}};
assert.equal(project(limited,state,{horizon:1}).actions.find(a=>a.kind==="budget_exceeded").amount,30000);
const installmentData={...cardData,rows:[{...purchase,id:"pluggy:c:1",source:"pluggy",kind:"Parcela",cat:"Shopping",name:"Loja teste",description:"Loja teste",date:"2026-10-15",part:"1/3",billId:undefined}]};
const ending=project(installmentData,{entities:[],links:[]},{horizon:2}).actions.find(a=>a.kind==="installment_ending");
assert.equal(ending.month,"2026-12");
assert.equal(ending.amount,10000);
assert.equal(ending.estimated,true);
assert.equal(ending.purchaseName,"Loja teste");
assert.equal(ending.part,3);
assert.equal(ending.totalParts,3);
assert.equal(project({...data,rows:[received]},{entities:[expense,income],links:[{...linked,occurrenceId:"income:2026-12-11"}]},{horizon:1}).periods[0].closingCash,null);
const cardShare={...share,payload:{...share.payload,commitmentRef:cardExpense.id}};
assert.equal(project(cardData,{entities:[cardExpense,cardShare],links:[]},{horizon:1}).periods[0].obligations,10000);
const sharedCardResult=project(billedData,{entities:[cardExpense,cardShare],links:[cardLink]},{horizon:1});
assert.equal(sharedCardResult.periods[0].obligations,10000);
assert.equal(sharedCardResult.periods[0].expectedInflows,6300);
assert.equal(project(cardData,{entities:[cardExpense,{...cardShare,payload:{...cardShare.payload,payerId:"b"}}],links:[]},{horizon:1}).periods[0].closingCash,null);
assert.equal(project({...billedData,rows:[{...purchase,billId:"missing"}]},{entities:[cardExpense,cardShare],links:[cardLink]},{horizon:1}).periods[0].closingCash,null);
const engineCheck=require("../../src/frontend/engine.js");
const preparedCheck=engineCheck.model(data,"2026-12");
for(const month of ["2027-01","2027-02"]){
 const normal=engineCheck.model(data,month), fast=engineCheck.model(data,month,preparedCheck.all);
 assert.deepEqual(fast.open,normal.open);
 assert.deepEqual(fast.pending,normal.pending);
 assert.equal(fast.left,normal.left);
}

// A confirmed installment settles only its own amount, never the purchase total.
const installmentPurchase={...purchase,kind:"Parcela",part:"1/3",name:"Loja teste",purchaseDate:"2026-12-01"};
const installmentShared=project({...billedData,rows:[installmentPurchase]},{entities:[cardExpense,cardShare],links:[cardLink]},{horizon:1});
assert.equal(installmentShared.periods[0].obligations,10000);
assert.equal(installmentShared.periods[0].expectedInflows,6300);
const largerCommitment={...cardExpense,payload:{...cardExpense.payload,amountRange:range(30000,30000,30000)}};
const partialInstallment=project({...billedData,rows:[installmentPurchase]},{entities:[largerCommitment,cardShare],links:[cardLink]},{horizon:1});
assert.equal(partialInstallment.periods[0].obligations,10000);
const recurringCard={...cardExpense,payload:{...cardExpense.payload,dueDate:undefined,recurrence:{startDate:"2026-12-05",day:5,intervalMonths:1,endDate:"2027-02-05"}}};
const recurringGroup=project({...billedData,rows:[installmentPurchase]},{entities:[recurringCard,cardShare],links:[cardLink]},{horizon:3});
assert.deepEqual(recurringGroup.periods.map(p=>p.obligations),[10000,10000,10000]);
assert.equal(recurringGroup.assumptions.filter(a=>a.startsWith("installment_group_coverage:")).length,2);
assert.equal(recurringGroup.periods[1].expectedInflows,6300);

const wholeGroup=project({...billedData,rows:[installmentPurchase]},{entities:[largerCommitment,cardShare],links:[cardLink]},{horizon:3});
assert.deepEqual(wholeGroup.periods.map(p=>p.obligations),[10000,10000,10000]);
assert.equal(wholeGroup.periods[0].expectedInflows,18900);
assert.ok(wholeGroup.assumptions.includes("installment_group_coverage:"+cardLink.occurrenceId));

const groupCandidate=project({...billedData,rows:[installmentPurchase]},{entities:[{...largerCommitment,payload:{...largerCommitment.payload,dueDate:"2026-12-02"}}],links:[]},{horizon:3}).suggestions[0];
assert.equal(groupCandidate.candidateGroups.purchase.total,30000);
assert.equal(groupCandidate.candidateGroups.purchase.count,3);
assert.equal(groupCandidate.candidateAmounts.purchase,10000);

const oldPurchase={...installmentPurchase,date:"2026-11-01",purchaseDate:"2026-11-01"};
const oldData={...billedData,rows:[oldPurchase],s:{...billedData.s,bankSnapshot:{...billedData.s.bankSnapshot,accounts:billedData.s.bankSnapshot.accounts.map(a=>a.card?{...a,bills:[{id:"b",close:"2026-11-10",due:"2026-11-17",remaining:0}]}:a)}}};
const oldCommitment={...largerCommitment,payload:{...largerCommitment.payload,dueDate:"2026-11-01"}};
const oldLink={...cardLink,occurrenceId:oldCommitment.id+":2026-11-01"};
const oldResult=project(oldData,{entities:[oldCommitment],links:[oldLink]},{horizon:3});
assert.deepEqual(oldResult.periods.map(p=>p.obligations),[10000,10000,0]);
assert.ok(!oldResult.warnings.some(w=>w.startsWith("past_occurrence_unreconciled")));

const external={...cardExpense,payload:{...cardExpense.payload,paymentMethod:"externalCard",cardRef:undefined,dueDate:"2026-12-20",amountRange:range(20000,20000,20000)}};
const externalData={...billedData,rows:[]};
const externalResult=project(externalData,{entities:[external],links:[]},{horizon:1});
assert.equal(externalResult.periods[0].events.find(e=>e.id===external.id+":2026-12-20").amount,20000);
const externalPix={id:"external-pix",a:-20000,kind:"Pix",date:"2026-12-01",status:"confirmado",account:"Conta",name:"Pessoa"};
const externalLink={...cardLink,occurrenceId:external.id+":2026-12-20",movementId:externalPix.id,amount:20000};
const externalPaid=project({...externalData,rows:[externalPix]},{entities:[external],links:[externalLink]},{horizon:1});
assert.ok(!externalPaid.periods[0].events.some(e=>e.id===externalLink.occurrenceId));

const partialPix1={...externalPix,id:"pix1",a:-7000};
const partialPix2={...externalPix,id:"pix2",a:-13000};
const partialLinks=[{...externalLink,id:"l1",movementId:"pix1",amount:7000},{...externalLink,id:"l2",movementId:"pix2",amount:13000}];
const multiPaid=project({...externalData,rows:[partialPix1,partialPix2]},{entities:[external],links:partialLinks},{horizon:1});
assert.ok(!multiPaid.periods[0].events.some(e=>e.id===externalLink.occurrenceId));
const nearExternal={...external,payload:{...external.payload,dueDate:"2026-12-02"}};
const bigPix={...externalPix,a:-30000};
const bigSuggestion=project({...externalData,rows:[bigPix]},{entities:[nearExternal],links:[]},{horizon:1}).suggestions[0];
assert.equal(bigSuggestion.candidateAmounts[bigPix.id],20000);
assert.equal(bigSuggestion.ambiguous,true);
const refundA={...externalPix,id:"refund-a",a:2000};
const refundB={...externalPix,id:"refund-b",a:4300};
const refundLinks=[{...cardLink,id:"r1",movementId:refundA.id,role:"refund",amount:2000},{...cardLink,id:"r2",movementId:refundB.id,role:"refund",amount:4300}];
const multiRefund=project({...billedData,rows:[purchase,refundA,refundB]},{entities:[cardExpense,cardShare],links:[cardLink,...refundLinks]},{horizon:1});
assert.equal(multiRefund.periods[0].expectedInflows,0);

const imported={...largerCommitment,payload:{...largerCommitment.payload,purchaseRef:"purchase",dueDate:"2026-12-01"}};
const importedLink={...cardLink,occurrenceId:imported.id+":2026-12-01"};
const changedImport=project({...billedData,rows:[{...installmentPurchase,a:-11000}]},{entities:[imported],links:[importedLink]},{horizon:3});
assert.ok(changedImport.warnings.includes("imported_purchase_requires_review:"+imported.id));
assert.equal(changedImport.periods[0].closingCash,null);
const lateSuggestion=project({...externalData,rows:[externalPix]},{entities:[external],links:[]},{horizon:1}).suggestions[0];
assert.equal(lateSuggestion.candidateAmounts[externalPix.id],20000);
assert.equal(lateSuggestion.ambiguous,true);

const distantPix={...externalPix,id:"distant-pix",date:"2026-10-01"};
const distantData={...externalData,rows:[distantPix]};
assert.ok(!project(distantData,{entities:[external],links:[]},{horizon:1}).suggestions.some(s=>s.candidates.includes(distantPix.id)));
const extended=project(distantData,{entities:[external],links:[]},{horizon:1,extendedMatching:true}).suggestions.find(s=>s.candidates.includes(distantPix.id));
assert.equal(extended.candidateAmounts[distantPix.id],20000);
assert.equal(extended.ambiguous,true);
assert.ok(!project(distantData,{entities:[external],links:[{...externalLink,movementId:distantPix.id}]},{horizon:1,extendedMatching:true}).suggestions.some(s=>s.candidates.includes(distantPix.id)));

const unlinkedImport=project({...billedData,rows:[installmentPurchase]},{entities:[imported],links:[]},{horizon:3});
assert.deepEqual(unlinkedImport.periods.map(p=>p.obligations),[10000,10000,10000]);

const dayOneData={...data,rows:[{...received,id:"nov1",date:"2026-11-01",a:250000},{...received,id:"dec1",date:"2026-12-01",a:250000}]};
const janSalary=project(dayOneData,{entities:[],links:[]},{horizon:2}).periods[1].events.find(e=>e.id==="salary:2027-01");
assert.equal(janSalary.date,"2027-01-01");assert.equal(janSalary.amount,250000);

const pixSalary={...dayOneData,rows:[0,1,2].map((i)=>({...received,id:"pix"+i,date:["2026-12-01","2026-11-03","2026-10-01"][i],kind:"Pix",a:250000,name:"Empresa"}))};
assert.equal(project(pixSalary,{entities:[],links:[]},{horizon:2}).salary.wage,250000);
assert.equal(project(pixSalary,{entities:[],links:[]},{horizon:2}).periods[1].events.find(e=>e.id==="salary:2027-01").date,"2027-01-01");

// AMORA-014: Month-boundary payroll + 13th salary separation + no duplicate phantom salary
const {
  analyzeSalary, budgetProfile, buildHouseholdItems, householdSplitPreview,
  simulateWhatIf, buildInsights, buildAssistantContext, evaluateQuickQuestion
} = require("../../src/frontend/planning.js");

const boundaryRows = [
  {id:"s1",a:400000,kind:"Salário",operation:"FOLHA_PAGAMENTO",date:"2026-08-31",status:"confirmado",account:"Conta",name:"Folha"},
  {id:"s2",a:400000,kind:"Salário",operation:"FOLHA_PAGAMENTO",date:"2026-10-01",status:"confirmado",account:"Conta",name:"Folha"},
  {id:"s3",a:400000,kind:"Salário",operation:"FOLHA_PAGAMENTO",date:"2026-10-30",status:"confirmado",account:"Conta",name:"Folha"},
  {id:"s4",a:400000,kind:"Salário",operation:"FOLHA_PAGAMENTO",date:"2026-11-30",status:"confirmado",account:"Conta",name:"Folha"},
  {id:"s13",a:200000,kind:"Salário",operation:"FOLHA_PAGAMENTO",date:"2026-11-28",status:"confirmado",account:"Conta",name:"Adiantamento 13"}
];
const boundaryData = {today:"2026-12-02",rows:boundaryRows,s:{bankSnapshot:{asof:"2026-12-02",accounts:[{name:"Conta",balance:500000}]}}};
const boundaryProj = project(boundaryData,{entities:[],links:[]},{horizon:3});
assert.equal(boundaryProj.salary.wage,400000);
assert.equal(boundaryProj.salary.explicit,true);
assert.equal(boundaryProj.extraordinaryIncomes.length,1);
assert.equal(boundaryProj.extraordinaryIncomes[0].amount,200000);
// Salary for Dec already landed on 2026-11-30; must NOT inject a duplicate salary in Dec!
assert.ok(!boundaryProj.periods[0].events.some(e=>e.id==="salary:2026-12"));
assert.equal(boundaryProj.periods[1].events.find(e=>e.id==="salary:2027-01").amount,400000);
assert.equal(boundaryProj.periods[1].events.find(e=>e.id==="salary:2027-01").date,"2027-01-01");

// AMORA-014: budgetProfile (closed months only, excludes installments from recurring credit, reads CONVENIO/BOLETO safely)
const profileRows = [
  ...boundaryRows,
  {id:"en1",a:-18000,kind:"Revisar",operation:"CONVENIO_ARRECADACAO",cat:"Electricity",date:"2026-09-10",status:"confirmado",account:"Conta",name:"Energia"},
  {id:"en2",a:-19000,kind:"Revisar",operation:"CONVENIO_ARRECADACAO",cat:"Electricity",date:"2026-10-10",status:"confirmado",account:"Conta",name:"Energia"},
  {id:"en3",a:-20000,kind:"Revisar",operation:"CONVENIO_ARRECADACAO",cat:"Electricity",date:"2026-11-10",status:"confirmado",account:"Conta",name:"Energia"},
  {id:"bol-fat1",a:-150000,kind:"Revisar",operation:"BOLETO",cat:"Credit card payment",date:"2026-10-15",status:"confirmado",account:"Conta",name:"Pagamento fatura"},
  {id:"bol-fat2",a:-155000,kind:"Pagamento",operation:"BOLETO",cat:"Credit card payment",date:"2026-11-15",status:"confirmado",account:"Conta",name:"Pagamento fatura"},
  {id:"sub1",a:-5000,card:true,kind:"Compra",cat:"Digital services",date:"2026-09-05",status:"confirmado",account:"Cartao",name:"StreamApp"},
  {id:"sub2",a:-5000,card:true,kind:"Compra",cat:"Digital services",date:"2026-10-05",status:"confirmado",account:"Cartao",name:"StreamApp"},
  {id:"sub3",a:-5000,card:true,kind:"Compra",cat:"Digital services",date:"2026-11-05",status:"confirmado",account:"Cartao",name:"StreamApp"},
  {id:"inst1",a:-30000,card:true,kind:"Parcela",part:"2/3",cat:"Shopping",date:"2026-11-08",purchaseDate:"2026-10-08",status:"confirmado",account:"Cartao",name:"Loja Teste"},
  {id:"inst2",a:-30000,card:true,kind:"Parcela",part:"3/3",cat:"Shopping",date:"2026-12-08",purchaseDate:"2026-10-08",status:"confirmado",account:"Cartao",name:"Loja Teste",billId:"b1"},
  {id:"caf1",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-10-04",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  {id:"caf2",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-10-14",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  {id:"caf3",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-10-24",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  {id:"caf4",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-11-04",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  {id:"caf5",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-11-14",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  {id:"caf6",a:-2000,card:true,kind:"Compra",cat:"Eating out",date:"2026-11-24",status:"confirmado",account:"Cartao",name:"Padaria Central"},
  // Partial current month row must NOT distort closed-month averages
  {id:"cur-big",a:-99900,card:true,kind:"Compra",cat:"Eating out",date:"2026-12-01",status:"confirmado",account:"Cartao",name:"Jantar Pontual"}
];
const profileData = {
  today:"2026-12-02",
  rows:profileRows,
  s:{bankSnapshot:{asof:"2026-12-02",accounts:[
    {name:"Conta",balance:500000},
    {name:"Cartao",card:true,bills:[{id:"b1",close:"2026-12-10",due:"2026-12-20",remaining:30000}]}
  ]}}
};
const profile = budgetProfile(profileData, null, {entities:[],links:[]}, null);
assert.ok(profile.monthsAnalyzed >= 3);
assert.ok(profile.debitItems.some(d=>d.cat==="Electricity"));
assert.ok(!profile.debitItems.some(d=>d.cat==="Credit card payment"));
assert.ok(profile.creditFixedItems.some(s=>s.label==="StreamApp"));
assert.ok(!profile.creditFixedItems.some(s=>s.label==="Loja Teste"));
assert.ok(profile.activeInstallments.some(x=>x.purchaseName==="Loja Teste" && x.reliefMonth==="2027-01"));
assert.ok(profile.totalWithInstallments > profile.totalWithoutInstallments);
assert.equal(profile.frequentMerchants[0].label, "Padaria Central");
assert.equal(profile.frequentMerchants[0].avgTicket, 2000);

// AMORA-014: householdSplitPreview (exact centavos, already_partial never redivided, proportional gating)
const hItems = [
  {key:"a",label:"Aluguel",amount:100001,included:true,mode:"full",payer:"self"},
  {key:"b",label:"Luz",amount:25000,included:true,mode:"already_partial",payer:"self"}
];
const hNoOther = householdSplitPreview(hItems,{mode:"proportional",selfIncome:400000,otherIncome:null});
assert.equal(hNoOther.proportionalAvailable,false);
assert.equal(hNoOther.proportionalReason,"other_income_missing");
const hProp = householdSplitPreview(hItems,{mode:"proportional",selfIncome:400000,otherIncome:600000});
assert.equal(hProp.proportionalAvailable,true);
assert.equal(hProp.targetSelfBps,4000);
assert.equal(hProp.items[0].personal + hProp.items[0].otherPart, 100001);
assert.equal(hProp.items[1].personal, 25000);
assert.equal(hProp.items[1].otherPart, null);
assert.equal(hProp.items[1].redivided, false);
assert.ok(hProp.monthlySavingsVs50 > 0);

// AMORA-014: simulateWhatIf strict null-safety + 3 modes
const unknownProj = {periods:[{key:"2026-12",openingCash:null,closingCash:null,minimumCash:null,budgetDiff:null}]};
const simNull = simulateWhatIf(unknownProj,{kind:"one_time_purchase",amount:10000,method:"debit"});
assert.equal(simNull.known,false);
assert.equal(simNull.verdict,"unknown");
assert.equal(simNull.impactByMonth[0].closingCash,null);
const simShortHorizon = simulateWhatIf({periods:[{key:"2026-12",openingCash:500000,closingCash:400000,minimumCash:400000,budgetDiff:0}]},{kind:"one_time_purchase",amount:10000,method:"credit",installments:3});
assert.equal(simShortHorizon.verdict,"unknown");
assert.equal(simShortHorizon.reason,"horizon_too_short");

const okProj = project(profileData,{entities:[],links:[]},{horizon:3});
const simFreq = simulateWhatIf(okProj,{kind:"frequent_expense",label:"Padaria",remainingVisitsThisMonth:5,monthlyVisitsNext:10,ticketOptions:[1500,2000,2500]});
assert.equal(simFreq.known,true);
assert.equal(simFreq.tiers.length,3);
assert.equal(simFreq.tiers[1].totalCost2Months,30000);

const simExtra = simulateWhatIf(okProj,{kind:"extra_income",extraAmount:100000,alreadyInBalance:false,deductPurchase:30000});
assert.equal(simExtra.known,true);
assert.equal(simExtra.verdict,"ok");

// AMORA-014: buildInsights + buildAssistantContext PII allowlist + evaluateQuickQuestion
const insights = buildInsights(profileData, null, okProj, profile, null);
assert.ok(insights.installmentRelief.some(r=>r.reliefMonth==="2027-01" && r.totalRelief===30000));

const piiData = {
  ...profileData,
  rows:[...profileData.rows,{id:"pluggy:secret-acc:999",a:-1200,kind:"Pix",date:"2026-11-12",status:"confirmado",account:"Conta",name:"NOME PRIVADO REAL",contact:"cpf-hash-secret",description:"DESCRICAO PRIVADA"}]
};
const ctx = buildAssistantContext(piiData,{entities:[],links:[]},{horizon:3});
const ctxStr = JSON.stringify(ctx);
assert.ok(!ctxStr.includes("pluggy:"));
assert.ok(!ctxStr.includes("NOME PRIVADO REAL"));
assert.ok(!ctxStr.includes("cpf-hash-secret"));
assert.ok(!ctxStr.includes("DESCRICAO PRIVADA"));
const qAns = evaluateQuickQuestion({kind:"can_i_spend",amount:50000,method:"debit"},ctx);
assert.equal(qAns.verdict,"ok");

// AMORA-014 UX/Income: analyzeIncomeProfile + income:rules (variable mode & help source tagging)
const {analyzeIncomeProfile} = require("../../src/frontend/planning.js");
const mixedIncomeData = {
  today:"2026-12-05",
  rows:[
    // Recurring Pix sender (could be mistaken for salary if not tagged as help)
    {id:"px1",a:80000,kind:"Pix",date:"2026-09-10",status:"confirmado",account:"Conta",name:"Familia A",contact:"c-fam"},
    {id:"px2",a:80000,kind:"Pix",date:"2026-10-10",status:"confirmado",account:"Conta",name:"Familia A",contact:"c-fam"},
    {id:"px3",a:80000,kind:"Pix",date:"2026-11-10",status:"confirmado",account:"Conta",name:"Familia A",contact:"c-fam"},
    // Variable gig inflows across 2 months
    {id:"gig1",a:45000,kind:"Pix",date:"2026-10-18",status:"confirmado",account:"Conta",name:"Cliente Freela",contact:"c-gig"},
    {id:"gig2",a:120000,kind:"Pix",date:"2026-11-22",status:"confirmado",account:"Conta",name:"Cliente Freela",contact:"c-gig"},
    // One-off help
    {id:"one1",a:15000,kind:"Pix",date:"2026-11-25",status:"confirmado",account:"Conta",name:"Bico Pontual",contact:"c-one"}
  ],
  s:{bankSnapshot:{asof:"2026-12-05",accounts:[{name:"Conta",balance:100000}]}}
};
// Without user rules, recurring Pix is detected as non-explicit fixed salary with sourceKey
const incAuto = analyzeIncomeProfile(mixedIncomeData);
assert.ok(incAuto.fixed && !incAuto.fixed.explicit && incAuto.fixed.sourceKey === "src:c-fam");
assert.equal(incAuto.frequentSources.length, 1);
assert.equal(incAuto.frequentSources[0].sourceKey, "src:c-gig");
assert.equal(incAuto.occasionalSources.length, 1);

// Tagging the recurring Pix as "help" removes it from fixed salary AND from variable average
const incHelpTagged = analyzeIncomeProfile({
  ...mixedIncomeData,
  s:{...mixedIncomeData.s,"income:rules":{mode:"auto",sources:{"src:c-fam":"help"}}}
});
assert.equal(incHelpTagged.fixed, null);
assert.ok(incHelpTagged.occasionalSources.some(s=>s.sourceKey==="src:c-fam" && s.userTag==="help"));
assert.equal(incHelpTagged.variableActiveMonths, 2);
assert.equal(incHelpTagged.variableMinMonthly, 45000);
assert.equal(incHelpTagged.variableMaxMonthly, 135000);

// Explicit variable mode disables automatic salary projection even when FOLHA_PAGAMENTO exists
const varModeData = {
  ...profileData,
  s:{...profileData.s,"income:rules":{mode:"variable",sources:{}}}
};
const incVarMode = analyzeIncomeProfile(varModeData);
assert.equal(incVarMode.fixed, null);
assert.equal(incVarMode.fixedReason, "user_variable_mode");
const projVarMode = project(varModeData,{entities:[],links:[]},{horizon:2});
assert.equal(projVarMode.salary, null);
assert.equal(projVarMode.salaryReason, "user_variable_mode");
assert.ok(ctx.incomeProfile && typeof ctx.incomeProfile.hasFixed === "boolean");
console.log("AMORA-014 automatic planning, split, simulator and AI seam OK");
