/* Pure planning projection. No writes, network or browser dependencies. */
(function(root){
"use strict";
const engine=typeof module!=="undefined"?require("./engine.js"):root.AmoraEngine;
const {model,shift,cardPayments,projectedCardDue,budgetStatus}=engine;
const sumList=(list,fn=x=>x)=>list.reduce((n,x)=>n+fn(x),0);
function checked(n){if(!Number.isSafeInteger(n))throw new RangeError("Valor fora do intervalo");return n;}
function addSafe(a,b){return a===null||b===null?null:checked(a+b);}
function civil(month,day){
  const last=new Date(Date.parse(shift(month,1)+"-01T00:00:00Z")-86400000).getUTCDate();
  return month+"-"+String(Math.min(day,last)).padStart(2,"0");
}
function plusDays(date,days){
  return new Date(Date.parse(date+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
}
function daysBetween(a,b){
  return Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);
}
function circularDayDiff(a,b){
  const d=Math.abs(a-b);
  return Math.min(d,30-d);
}
function medianInt(list){
  if(!list.length)return 0;
  const sorted=list.slice().sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:Math.round((sorted[mid-1]+sorted[mid])/2);
}
function normKey(text){
  return String(text||"").normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pt-BR");
}
function occurrences(entity,start,end){
  const p=entity.payload, single=p.expectedDate||p.dueDate, r=p.recurrence;
  const dates=[];
  if(single){if(single>=start&&single<end&&(!p.endDate||single<=p.endDate))dates.push(single);}
  else if(r){
    const first=r.startDate.slice(0,7);
    for(let m=start.slice(0,7);m<end.slice(0,7);m=shift(m,1)){
      const delta=(+m.slice(0,4)-+first.slice(0,4))*12+(+m.slice(5,7)-+first.slice(5,7));
      if(delta<0||delta%r.intervalMonths)continue;
      const d=civil(m,r.day);
      if(d>=start&&d>=r.startDate&&(!r.endDate||d<=r.endDate)&&(!p.endDate||d<=p.endDate))dates.push(d);
    }
  }
  return dates.map(date=>({id:entity.id+":"+date,date,entity}));
}
function splitAmount(amount,participants){
  checked(amount);
  if(amount<0||participants.reduce((n,p)=>n+p.weightBps,0)!==10000)throw new RangeError("Divisão inválida");
  const parts=participants.map(p=>{
    const product=BigInt(amount)*BigInt(p.weightBps);
    return {id:p.id,amount:Number(product/10000n),remainder:Number(product%10000n)};
  });
  let left=amount-parts.reduce((n,p)=>n+p.amount,0);
  parts.sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id));
  for(let i=0;i<left;i++)parts[i].amount++;
  return Object.fromEntries(parts.map(p=>[p.id,p.amount]));
}
function incomeWeight(a,b){
  checked(a);checked(b);
  if(a<0||b<0||a+b<=0)throw new RangeError("Rendas inválidas");
  const total=BigInt(a)+BigInt(b);
  return Number((BigInt(a)*10000n+total/2n)/total);
}
function dedupePortability(rows){
  const sorted=rows.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
  const kept=[];
  for(const r of sorted){
    const dup=kept.some(k=>k.income===r.income&&k.account!==r.account&&Math.abs(daysBetween(k.date,r.date))<=1);
    if(!dup)kept.push(r);
  }
  return kept;
}
function incomeSourceKey(x){
  return ("src:"+(x.contact||normKey(x.person||x.name||x.cat||"outros")||"outros")).slice(0,120);
}
function analyzeSalary(all,today,rules=null){
  if(rules?.mode==="variable")return {pattern:null,reason:"user_variable_mode",extraordinary:[]};
  const sourceTags=rules?.sources||{};
  const month=today.slice(0,7);
  const rows=all.filter(x=>x.status==="confirmado"&&!x.card&&!x.ownTransfer&&!x.ownTransferReview&&!x.review&&x.income>0&&x.date<=today);
  const cutoff=shift(month,-9)+"-01";
  const recentCutoff=shift(month,-3);
  const explicitRaw=dedupePortability(rows.filter(x=>x.kind==="Salário"&&x.date>=cutoff&&sourceTags[incomeSourceKey(x)]!=="help"&&sourceTags[incomeSourceKey(x)]!=="recurring"));
  const extraordinary=[];
  if(explicitRaw.length){
    const monthStartCount=explicitRaw.filter(x=>Number(x.date.slice(-2))<=6).length;
    const isMonthBoundary=monthStartCount>=2||(monthStartCount>=1&&explicitRaw.some(x=>Number(x.date.slice(-2))>=27));
    const hasEarlyInMonth=new Set(explicitRaw.filter(x=>Number(x.date.slice(-2))<=6).map(x=>x.date.slice(0,7)));
    const items=explicitRaw.map(r=>{
      const d=Number(r.date.slice(-2)), ym=r.date.slice(0,7), nextYm=shift(ym,1);
      const wrapped=isMonthBoundary&&d>=27&&(hasEarlyInMonth.has(ym)||!hasEarlyInMonth.has(nextYm));
      return {row:r,cycle:wrapped?nextYm:ym,nominalDay:wrapped?1:d,actualDay:d,wrapped};
    });
    // Check biweekly (quinzenal) regular salary: two recurring bands per cycle
    const byCycle=new Map();
    for(const it of items){
      if(!byCycle.has(it.cycle))byCycle.set(it.cycle,[]);
      byCycle.get(it.cycle).push(it);
    }
    const biCycles=[];
    for(const [cyc,list] of byCycle){
      const mid=list.filter(x=>x.nominalDay>=10&&x.nominalDay<=20);
      const edge=list.filter(x=>x.nominalDay<=6||x.nominalDay>=25);
      if(mid.length===1&&edge.length===1)biCycles.push({cycle:cyc,total:mid[0].row.income+edge[0].row.income,mid:mid[0],edge:edge[0]});
    }
    biCycles.sort((a,b)=>b.cycle.localeCompare(a.cycle));
    let bestBi=null;
    if(biCycles.length>=2&&biCycles[0].cycle>=recentCutoff){
      const seed=biCycles[0];
      const matched=biCycles.filter(c=>
        Math.max(c.mid.row.income,seed.mid.row.income)<=Math.min(c.mid.row.income,seed.mid.row.income)*1.15&&
        Math.max(c.edge.row.income,seed.edge.row.income)<=Math.min(c.edge.row.income,seed.edge.row.income)*1.15
      );
      if(matched.length>=2){
        const recent=matched.slice(0,3);
        const matchedRows=recent.flatMap(c=>[c.edge.row,c.mid.row]);
        bestBi={
          day:medianInt(recent.map(c=>c.edge.nominalDay)),
          wage:Math.min(...recent.map(c=>c.total)),
          typical:medianInt(recent.map(c=>c.total)),
          explicit:true,
          cadence:"biweekly",
          origin:matchedRows[0].person||matchedRows[0].name||"Folha de pagamento",
          refs:matchedRows.map(r=>r.id),
          dates:matchedRows.map(r=>r.date).sort((a,b)=>b.localeCompare(a)),
          cycles:matched.map(c=>c.cycle)
        };
      }
    }
    // Single-payment dominant regular salary cluster across logical cycles
    const clusters=[];
    for(const seed of items){
      const chosen=new Map();
      for(const it of items){
        const ratio=Math.max(seed.row.income,it.row.income)/Math.min(seed.row.income,it.row.income);
        if(ratio>1.15)continue;
        if(circularDayDiff(seed.nominalDay,it.nominalDay)>6)continue;
        const prev=chosen.get(it.cycle);
        if(!prev||Math.abs(it.row.income-seed.row.income)<Math.abs(prev.row.income-seed.row.income))chosen.set(it.cycle,it);
      }
      const list=[...chosen.values()].sort((a,b)=>b.cycle.localeCompare(a.cycle));
      if(list.length<2||list[0].cycle<recentCutoff)continue;
      const recent=list.slice(0,3);
      const spread=Math.max(...recent.map(x=>x.row.income))/Math.min(...recent.map(x=>x.row.income));
      clusters.push({
        list,recent,spread,
        latestCycle:list[0].cycle,
        count:list.length,
        medianWage:medianInt(recent.map(x=>x.row.income)),
        pattern:{
          day:medianInt(list.map(x=>x.nominalDay)),
          wage:Math.min(...recent.map(x=>x.row.income)),
          typical:medianInt(recent.map(x=>x.row.income)),
          explicit:true,
          cadence:"monthly",
          origin:list[0].row.person||list[0].row.name||"Folha de pagamento",
          refs:list.map(x=>x.row.id),
          dates:list.map(x=>x.row.date),
          cycles:list.map(x=>x.cycle)
        }
      });
    }
    clusters.sort((a,b)=>b.count-a.count||b.latestCycle.localeCompare(a.latestCycle)||b.medianWage-a.medianWage||a.spread-b.spread);
    const chosen=bestBi&&(!clusters.length||bestBi.cycles.length>=clusters[0].count)?bestBi:(clusters[0]?.pattern||null);
    if(chosen){
      const matchedIds=new Set(chosen.refs);
      const extraWindow=shift(month,-1)+"-01";
      for(const it of items){
        if(matchedIds.has(it.row.id)||it.row.date<extraWindow)continue;
        extraordinary.push({
          id:it.row.id,date:it.row.date,amount:it.row.income,
          label:it.row.person||it.row.name||"Entrada extra na folha",
          kind:"bonus_or_13th",provenance:"bank",status:"received"
        });
      }
      return {pattern:chosen,reason:null,extraordinary};
    }
    const distinctCycles=new Set(items.map(x=>x.cycle)).size;
    return {pattern:null,reason:distinctCycles<2?"only_one_month":"irregular_amounts",extraordinary};
  }
  // Recurring Pix fallback (strict: >=3 consecutive recent months, same origin, unambiguous)
  const candidates=[];
  for(const a of rows){
    const origin=a.contact||a.name;
    const sk=incomeSourceKey(a);
    if(!origin||a.kind!=="Pix")continue;
    if(sourceTags[sk]==="help"||sourceTags[sk]==="recurring")continue;
    const age=[0,1,2].find(i=>a.date.startsWith(shift(month,-i)));
    if(age===undefined)continue;
    const matches=[a];
    for(let i=age+1;i<=age+3;i++){
      const found=rows.filter(b=>b.date.startsWith(shift(month,-i))&&b.kind==="Pix"&&(b.contact||b.name)===origin&&
        circularDayDiff(Number(a.date.slice(-2)),Number(b.date.slice(-2)))<=4&&
        Math.max(a.income,b.income)<=Math.min(a.income,b.income)*1.10);
      if(found.length!==1)break;
      matches.push(found[0]);
    }
    if(matches.length>=3){
      candidates.push({
        day:Number(a.date.slice(-2)),
        wage:Math.min(...matches.map(x=>x.income)),
        typical:medianInt(matches.map(x=>x.income)),
        explicit:false,
        cadence:"monthly",
        origin:a.person||a.name||"Pix recorrente",
        sourceKey:sk,
        age,
        refs:matches.map(x=>x.id),
        dates:matches.map(x=>x.date),
        cycles:matches.map(x=>x.date.slice(0,7))
      });
    }
  }
  candidates.sort((a,b)=>a.age-b.age||b.refs.length-a.refs.length||b.wage-a.wage);
  const best=candidates[0];
  if(best&&candidates.some(x=>x.age===best.age&&!x.refs.some(id=>best.refs.includes(id)))){
    return {pattern:null,reason:"ambiguous_pix",extraordinary:[]};
  }
  return {pattern:best||null,reason:best?null:"no_history",extraordinary:[]};
}
function salaryPattern(all,today,rules=null){
  return analyzeSalary(all,today,rules).pattern;
}
function salaryBasis(data,preparedView=null){
  const view=preparedView||model(data,data.today.slice(0,7));
  return salaryPattern(view.all,data.today,data.s?.["income:rules"]||null)?.wage??null;
}
function analyzeIncomeProfile(data,currentView=null){
  const month=data.today.slice(0,7);
  const current=currentView||model(data,month);
  const rules=data.s?.["income:rules"]||null;
  const sourceTags=rules?.sources||{};
  const closedMonths=[];
  for(let i=1;i<=6;i++){
    const ym=shift(month,-i);
    if(current.all.some(x=>x.date.startsWith(ym)&&x.status==="confirmado"))closedMonths.push(ym);
  }
  const closedSet=new Set(closedMonths);
  const monthsAnalyzed=closedMonths.length;
  const salaryInfo=analyzeSalary(current.all,data.today,rules);
  const fixedRefs=new Set(salaryInfo.pattern?.refs||[]);
  const extraRefs=new Set((salaryInfo.extraordinary||[]).map(e=>e.id));
  const fixedSourceKey=salaryInfo.pattern?.sourceKey||null;
  const nonSalaryByMonth=new Map();
  const bySource=new Map();
  for(const x of current.all){
    if(x.status!=="confirmado"||x.card||!(x.income>0)||x.ownTransfer||x.ownTransferReview||x.review||x.external)continue;
    const ym=x.date.slice(0,7);
    if(!closedSet.has(ym))continue;
    if(fixedRefs.has(x.id)||extraRefs.has(x.id))continue;
    if(salaryInfo.pattern?.explicit&&x.kind==="Salário")continue;
    const sk=incomeSourceKey(x);
    if(fixedSourceKey&&sk===fixedSourceKey&&salaryInfo.pattern&&!salaryInfo.pattern.explicit)continue;
    if(sourceTags[sk]!=="help")nonSalaryByMonth.set(ym,checked((nonSalaryByMonth.get(ym)||0)+x.income));
    if(!bySource.has(sk))bySource.set(sk,{sourceKey:sk,label:x.person||x.name||"Entrada",months:new Map(),visits:0,total:0});
    const g=bySource.get(sk);
    g.months.set(ym,checked((g.months.get(ym)||0)+x.income));
    g.visits++;
    g.total=checked(g.total+x.income);
  }
  const frequentSources=[], occasionalSources=[];
  for(const g of bySource.values()){
    const vals=[...g.months.values()];
    const userTag=sourceTags[g.sourceKey]||null;
    const item={
      sourceKey:g.sourceKey,
      label:g.label,
      monthsCount:g.months.size,
      visits:g.visits,
      total:g.total,
      avgMonthly:checked(Math.round(g.total/Math.max(1,g.months.size))),
      minMonthly:checked(Math.min(...vals)),
      maxMonthly:checked(Math.max(...vals)),
      userTag
    };
    if(userTag==="help")occasionalSources.push(item);
    else if(userTag==="recurring"||g.months.size>=2)frequentSources.push(item);
    else occasionalSources.push(item);
  }
  frequentSources.sort((a,b)=>b.total-a.total);
  occasionalSources.sort((a,b)=>b.total-a.total);
  const monthTotals=[...nonSalaryByMonth.values()];
  const variableActiveMonths=monthTotals.length;
  const variableAvgMonthly=monthsAnalyzed>0&&monthTotals.length?checked(Math.round(sumList(monthTotals)/monthsAnalyzed)):0;
  const variableMinMonthly=monthTotals.length?checked(Math.min(...monthTotals)):0;
  const variableMaxMonthly=monthTotals.length?checked(Math.max(...monthTotals)):0;
  return {
    mode:rules?.mode||"auto",
    monthsAnalyzed,
    fixed:salaryInfo.pattern,
    fixedReason:salaryInfo.reason,
    extraordinary:salaryInfo.extraordinary||[],
    variableAvgMonthly,
    variableMinMonthly,
    variableMaxMonthly,
    variableActiveMonths,
    frequentSources:frequentSources.slice(0,6),
    occasionalSources:occasionalSources.slice(0,6),
    hasAnyNonSalary:variableActiveMonths>0||occasionalSources.length>0
  };
}
function splitSuggestion(data,p){
  if(p.mode!=="proportional"||p.incomeBasis?.source!=="bank")return null;
  const salary=salaryBasis(data);
  if(salary===null)return null;
  const weight=incomeWeight(salary,p.incomeBasis.other);
  return weight===p.participants.find(x=>x.id===p.selfId).weightBps?null:{salary,weight};
}
function project(data,state={entities:[],links:[]},options={}){
  const horizon=options.horizon??state.entities.find(e=>e.id===options.scenarioId&&e.kind==="scenario")?.payload.horizonMonths??4, mode=options.mode??"central";
  if(!Number.isInteger(horizon)||horizon<1||horizon>12||!["central","conservative","favorable"].includes(mode))throw new RangeError("Cenário inválido");
  const month=data.today.slice(0,7), end=shift(month,horizon)+"-01", current=options.preparedView||model(data,month);
  let entities=state.entities.filter(e=>!e.archived);
  const warnings=[], assumptions=[], events=[], confirmedFlows=[];
  if(options.scenarioId){
    const scenario=entities.find(e=>e.id===options.scenarioId&&e.kind==="scenario");
    if(!scenario)throw new RangeError("Cenário inexistente");
    const q=scenario.payload;
    for(const [id,rev] of Object.entries(q.baseRevisionRefs))
      if(!entities.some(e=>e.id===id&&e.revision===rev))throw new RangeError("Cenário desatualizado");
    entities=entities.map(e=>{
      const override=q.overrides.find(x=>x.targetRef===e.id);
      return override?{...e,payload:{...e.payload,amountRange:override.value}}:e;
    });
    assumptions.push(...q.assumptions);
  }
  const asof=data.s.bankSnapshot?.asof??current.cash.asof??null;
  let balance=current.cash.balance??null;
  if(!asof||asof.slice(0,10)!==data.today){warnings.push("snapshot_not_current");balance=null;}
  if(balance===null)warnings.push("balance_unknown");
  const add=(id,date,amount,direction,provenance,sourceRefs,certainty,status="open",label="",meta=null)=>{
    if(date>=end)return;
    const ev={id,nominalDate:date,date:date<data.today?data.today:date,amount:amount===null?null:checked(amount),direction,provenance,sourceRefs,certainty,status,label};
    if(meta)ev.meta=meta;
    events.push(ev);
  };
  const range=(p,dir)=>p.amountRange?.[mode==="central"?"typical":mode==="conservative"?(dir==="in"?"min":"max"):(dir==="in"?"max":"min")]??null;
  const charges=cardPayments(data,current);
  const settled=new Map(), used=new Map(), groupAnchors=new Map(), groupOwners=new Map();
  for(const l of state.links||[]){
    const row=current.all.find(x=>x.id===l.movementId);
    const entity=entities.find(x=>x.id===l.entityId);
    const total=(used.get(l.movementId)||0)+l.amount;
    const share=entities.find(x=>x.kind==="sharedExpense"&&x.payload.commitmentRef===l.entityId);
    const nominal=l.occurrenceId?.slice(-10);
    const validOccurrence=entity&&nominal&&occurrences(entity,nominal.slice(0,7)+"-01",shift(nominal.slice(0,7),1)+"-01").some(o=>o.id===l.occurrenceId);
    const validRole=entity&&(entity.kind==="income"?l.role==="income":entity.kind==="commitment"&&(l.role==="payment"||(l.role==="refund"&&share?.payload.payerId===share?.payload.selfId&&!!share)));
    const cardKnown=!row?.card||(data.s.bankSnapshot?.accounts||[]).some(a=>a.card&&a.name===row.account&&row.billId&&a.bills?.some(b=>b.id===row.billId&&Number.isSafeInteger(b.remaining)&&b.remaining>=0));
    const cardShareValid=!row?.card||!share||share.payload.payerId===share.payload.selfId;

    if(!row||!entity||!validOccurrence||!validRole||!cardKnown||!cardShareValid||row.status!=="confirmado"||(row.card&&(l.role!=="payment"||entity.payload.paymentMethod!=="card"||entity.payload.cardRef!==row.account||row.cancelledInstallment||row.cancelReview||row.supersededBy))||(!row.card&&l.role==="payment"&&entity.payload.paymentMethod==="card")||row.ownTransfer||row.ownTransferReview||row.neutral||["Estorno","Interna","Resgate","Revisar","Fatura"].includes(row.kind)||row.date>data.today||
      (l.role!=="payment"?row.a<=0:row.a>=0)||total>Math.abs(row.a)||l.status!=="confirmed"){
      warnings.push("link_requires_review:"+l.id);balance=null;continue;
    }
    used.set(l.movementId,total);
    const occurrence=l.occurrenceId+(l.role==="refund"?":refund":"");
    settled.set(occurrence,checked((settled.get(occurrence)||0)+l.amount));
    const item=current.installmentByRow.get(row.id);
    if(row.card&&item&&l.amount===Math.abs(row.a)){
      const group=current.installmentGroupMap.get(item.groupId);
      if(group&&!group.cancelReview&&!item.ambiguous){
        if(!groupAnchors.has(entity.id))groupAnchors.set(entity.id,[]);
        groupAnchors.get(entity.id).push({group,item,nominal});
        if(!groupOwners.has(group.id))groupOwners.set(group.id,new Set());
        groupOwners.get(group.id).add(entity.id);
      }
    }
    if(!row.card)confirmedFlows.push({id:l.id,date:row.date,amount:l.amount,direction:l.role==="payment"?"out":"in",sourceRefs:[l.entityId,l.movementId]});
  }
  for(const e of entities.filter(e=>e.payload.purchaseRef)){
    const p=e.payload,item=current.installmentByRow.get(p.purchaseRef);
    const group=item&&current.installmentGroupMap.get(item.groupId);
    if(!group||group.ambiguous||group.cancelReview||group.cancelled||group.totalCost!==p.amountRange.typical||group.account!==p.cardRef||(group.purchaseDate||group.firstRealDate)!==p.dueDate)continue;
    if(!groupOwners.has(group.id))groupOwners.set(group.id,new Set());
    groupOwners.get(group.id).add(e.id);
    if(!groupAnchors.has(e.id))groupAnchors.set(e.id,[{group,item,nominal:p.dueDate}]);
  }
  const replaced=new Set(), shared=new Map(), splits=[];
  for(const e of entities.filter(e=>e.kind==="sharedExpense")){
    if(!entities.some(x=>x.id===e.payload.commitmentRef&&x.kind==="commitment")){warnings.push("shared_target_missing:"+e.id);continue;}
    shared.set(e.payload.commitmentRef,e);
  }
  for(const e of entities){
    if(["sharedExpense","allocation","scenario"].includes(e.kind))continue;
    if(!["income","commitment"].includes(e.kind)){warnings.push("unsupported_entity:"+e.id);continue;}
    const p=e.payload, dir=e.kind==="income"?"in":"out";
    if(p.purchaseRef){
      const item=current.installmentByRow.get(p.purchaseRef);
      const group=item&&current.installmentGroupMap.get(item.groupId);
      if(!group||group.ambiguous||group.cancelReview||group.cancelled||group.totalCost!==p.amountRange.typical||group.account!==p.cardRef||(group.purchaseDate||group.firstRealDate)!==p.dueDate){
        warnings.push("imported_purchase_requires_review:"+e.id);balance=null;continue;
      }
    }
    const singleDate=p.expectedDate||p.dueDate;
    const historicalGroup=e.kind==="commitment"&&p.paymentMethod==="card"&&!p.recurrence&&singleDate<month+"-01"&&groupAnchors.has(e.id);
    for(const o of occurrences(e,historicalGroup?singleDate:month+"-01",end)){
      if(p.legacyPlanKey){
        const k=p.legacyPlanKey+":"+o.date.slice(0,7);
        if(replaced.has(k)){warnings.push("duplicate_legacy_reference:"+k);balance=null;continue;}
        replaced.add(k);
        const legacy=data.s["occ:"+p.legacyPlanKey.slice(5)+":"+o.date.slice(0,7)];
        if(legacy?.skip)continue;
        if(legacy?.link){warnings.push("legacy_payment_requires_reconciliation:"+k);balance=null;continue;}
      }
      let amount=range(p,dir);
      let cashDate=o.date;
      if(p.paymentMethod==="card"){
        const card=(data.s.bankSnapshot?.accounts||[]).find(a=>a.card&&a.name===p.cardRef);
        const due=card&&projectedCardDue(card,o.date);
        if(due?.length===10)cashDate=due;
        else if((settled.get(o.id)||0)<(amount??Infinity)){amount=null;warnings.push("payment_date_unknown:"+o.id);}
      }else if(p.paymentMethod==="unknown"){amount=null;warnings.push("payment_date_unknown:"+o.id);}
      const share=shared.get(e.id);
      if(share&&p.paymentMethod==="card"&&share.payload.payerId!==share.payload.selfId){warnings.push("shared_card_requires_review:"+o.id);amount=null;}
      if(share&&amount!==null){
        const q=share.payload, parts=splitAmount(amount,q.participants), personal=parts[q.selfId], paidBySelf=q.payerId===q.selfId;
        const refund=paidBySelf?amount-personal:0;
        splits.push({occurrenceId:o.id,date:o.date,total:amount,personal,disbursement:paidBySelf?amount:personal,refund,parts});
        amount=paidBySelf?amount:personal;
        const remainingRefund=Math.max(0,refund-(settled.get(o.id+":refund")||0));
        if(remainingRefund){
          if(q.refundDelayDays===undefined)warnings.push("refund_date_unknown:"+o.id);
          else if(mode!=="conservative")add(o.id+":refund",plusDays(o.date,q.refundDelayDays),remainingRefund,"in","user",[e.id,share.id],"uncertain","open","Reembolso · "+p.label);
        }
      }
      let paid=settled.get(o.id)||0;
      const anchors=groupAnchors.get(e.id)||[];
      if(!paid&&amount!==null&&p.recurrence?.intervalMonths===1&&anchors.length){
        const groups=new Set(anchors.map(a=>a.group.id));
        if(groups.size===1&&groupOwners.get(anchors[0].group.id).size===1){
          const matches=anchors.map(a=>a.group.items.find(it=>it.month===shift(o.date.slice(0,7),
            (Number(a.item.month.slice(0,4))-Number(a.nominal.slice(0,4)))*12+Number(a.item.month.slice(5,7))-Number(a.nominal.slice(5,7))))).filter(Boolean);
          const it=matches[0];
          if(it&&matches.every(x=>x===it)&&!it.ambiguous&&!it.beforeImported&&it.cost===amount&&
             (!it.row||!used.has(it.row.id))&&charges.some(c=>c.sourceId===it.sourceId&&c.part===it.part||it.billId&&c.billId===it.billId)){
            paid=amount;
            assumptions.push("installment_group_coverage:"+o.id);
          }
        }
      }
      if(amount!==null&&!p.recurrence&&p.paymentMethod==="card"&&anchors.length){
        const group=anchors[0].group;
        const unique=anchors.every(a=>a.group.id===group.id)&&groupOwners.get(group.id).size===1;
        const covered=it=>!it.ambiguous&&!it.beforeImported&&(
          charges.some(c=>(c.sourceId===it.sourceId&&c.part===it.part)||(it.billId&&c.billId===it.billId))||
          (it.row&&it.billId&&(data.s.bankSnapshot?.accounts||[]).some(a=>a.card&&a.name===it.account&&a.bills?.some(b=>b.id===it.billId&&b.remaining===0))));
        if(unique&&group.totalCost===amount&&group.items.every(covered)&&
           group.items.every(it=>!it.row||!used.has(it.row.id)||anchors.some(a=>a.item.id===it.row.id))){
          paid=amount;
          assumptions.push("installment_group_coverage:"+o.id);
        }
      }
      if(amount!==null)amount=Math.max(0,amount-paid);
      if(amount===0)continue;
      if(o.date<data.today){warnings.push("past_occurrence_unreconciled:"+o.id);balance=null;if(historicalGroup)amount=null;}
      add(o.id,cashDate,amount,dir,"user",[e.id],p.certainty||"expected",paid?"partial":"open",p.label);
    }
    if(!historicalGroup&&(p.expectedDate||p.dueDate)<month+"-01" && (settled.get(e.id+":"+(p.expectedDate||p.dueDate))||0)<range(p,dir)){
      warnings.push("past_occurrence_unreconciled:"+e.id);balance=null;
    }
  }
  for(const [i,c] of charges.entries()){
    const date=c.date.length===7?c.date+"-01":c.date;
    if(c.date.length===7)assumptions.push("card_due_day_unknown:"+c.account);
    add("card:"+i,date,c.cost,"out",c.estimated?"estimate":"bank",[c.account],c.estimated?"expected":"known","open",c.name+" · "+c.account,{kind:"card",account:c.account,estimated:!!c.estimated,billId:c.billId||null});
  }
  const salaryInfo=analyzeSalary(current.all,data.today,data.s?.["income:rules"]||null);
  const pattern=salaryInfo.pattern;
  const prevMonth=shift(month,-1);
  const prevMonthTailStart=civil(prevMonth,27);
  const salaryAlreadyLandedCurrent=pattern&&(
    (pattern.cycles||[]).includes(month)||
    pattern.dates.some(d=>d.startsWith(month))||
    (pattern.day<=5&&pattern.explicit&&current.all.some(x=>x.kind==="Salário"&&x.status==="confirmado"&&x.date>=prevMonthTailStart&&x.date<=prevMonth+"-31"&&Math.max(x.income,pattern.wage)<=Math.min(x.income,pattern.wage)*1.15))
  );
  for(let i=0;i<horizon;i++){
    const key=shift(month,i), view=i?model(data,key,current.all):current;
    for(const x of view.open){
      if(replaced.has("plan:"+x.key.slice(4,-8)+":"+key))continue;
      add(x.key,x.due,x.cost,"out","user",[x.key],"expected","open",x.name,{kind:"plan"});
    }
    for(const x of view.pending.filter(x=>!x.card&&x.a<0&&!x.ownTransfer))
      add("pending:"+x.id,x.date,-x.a,"out","bank",[x.id],"expected","open",x.person||x.name,{kind:"pending"});
    if(view.left)add("goal:"+key,civil(key,31),view.left,"out","user",[],"expected","open","Reserva para metas",{kind:"goal"});
    const explicit=entities.some(e=>e.kind==="income"&&e.payload.category==="salary"&&occurrences(e,key+"-01",shift(key,1)+"-01").length);
    if(pattern&&!explicit&&(i||(civil(key,pattern.day)>data.today&&!salaryAlreadyLandedCurrent))){
      add("salary:"+key,civil(key,pattern.day),pattern.wage,"in","estimate",pattern.refs,"expected","open","Salário estimado (dia "+pattern.day+" pelo histórico)",{kind:"salary"});
      assumptions.push("salary_historical_day:"+key);
    }
  }
  events.sort((a,b)=>a.date.localeCompare(b.date)||(a.direction===b.direction?a.id.localeCompare(b.id):a.direction==="out"?-1:1));
  const allocations=[], available=new Map();
  for(const e of events.filter(e=>e.direction==="in"&&e.amount!==null)){
    const ref=e.sourceRefs[0];
    if(ref&&entities.some(x=>x.id===ref&&x.kind==="income"))available.set(ref,checked((available.get(ref)||0)+e.amount));
  }
  for(const e of entities.filter(e=>e.kind==="allocation").sort((a,b)=>a.payload.priority-b.payload.priority||a.id.localeCompare(b.id))){
    const p=e.payload, source=available.get(p.sourceRef)||0;
    const target=entities.some(x=>x.id===p.targetRef&&x.kind==="commitment");
    const assigned=target?Math.min(source,p.amount):0;
    available.set(p.sourceRef,source-assigned);
    allocations.push({id:e.id,sourceRef:p.sourceRef,targetRef:p.targetRef,requested:p.amount,assigned,shortfall:p.amount-assigned});
    if(assigned<p.amount)warnings.push("allocation_insufficient:"+e.id);
  }
  const periods=[];
  for(let i=0;i<horizon;i++){
    const key=shift(month,i), openingCash=balance, list=events.filter(e=>e.date.startsWith(key));
    let minimumCash=balance, expectedInflows=0, obligations=0;
    const unknownReasons=[];
    const cardMap=new Map();
    let debitObligations=0, goalObligations=0;
    for(const e of list){
      if(e.amount===null){unknownReasons.push(e.id);balance=null;}
      if(e.direction==="in")expectedInflows=expectedInflows===null||e.amount===null?null:checked(expectedInflows+e.amount);
      else{
        obligations=obligations===null||e.amount===null?null:checked(obligations+e.amount);
        if(e.amount!==null){
          if(e.meta?.kind==="card"){
            const acc=e.meta.account;
            if(!cardMap.has(acc))cardMap.set(acc,{account:acc,known:0,estimated:0,total:0});
            const b=cardMap.get(acc);
            if(e.meta.estimated)b.estimated=checked(b.estimated+e.amount);
            else b.known=checked(b.known+e.amount);
            b.total=checked(b.total+e.amount);
          }else if(e.meta?.kind==="goal"){
            goalObligations=checked(goalObligations+e.amount);
          }else{
            debitObligations=checked(debitObligations+e.amount);
          }
        }
      }
      if(balance!==null){balance=checked(balance+(e.direction==="in"?e.amount:-e.amount));minimumCash=Math.min(minimumCash,balance);}
      else minimumCash=null;
    }
    const budgetDiff=expectedInflows===null||obligations===null?null:checked(expectedInflows-obligations);
    periods.push({
      key,openingCash,confirmedFlows:confirmedFlows.filter(e=>e.date.startsWith(key)),
      expectedInflows,obligations,budgetDiff,
      cardBreakdown:[...cardMap.values()].sort((a,b)=>b.total-a.total),
      debitObligations,goalObligations,
      allocations:[],closingCash:balance,minimumCash,
      shortfall:minimumCash===null?null:Math.max(0,-minimumCash),
      events:list,unknownReasons
    });
  }
  const suggestions=[];
  for(const event of events.filter(e=>e.provenance==="user"&&e.amount>0&&entities.some(x=>x.id===e.sourceRefs[0]&&["income","commitment"].includes(x.kind)))){
    const candidates=current.all.filter(row=>row.status==="confirmado"&&(!(!row.card&&event.direction==="out"&&entities.some(e=>e.id===event.sourceRefs[0]&&e.payload.paymentMethod==="card")))&&(!row.card||(event.direction==="out"&&entities.some(e=>e.id===event.sourceRefs[0]&&e.payload.paymentMethod==="card"&&e.payload.cardRef===row.account)&&!row.cancelledInstallment&&!row.cancelReview&&!row.supersededBy&&row.billId&&(data.s.bankSnapshot?.accounts||[]).some(a=>a.card&&a.name===row.account&&a.bills?.some(b=>b.id===row.billId&&Number.isSafeInteger(b.remaining)&&b.remaining>=0))))&&!row.ownTransfer&&!row.ownTransferReview&&!["Estorno","Interna","Resgate","Revisar","Fatura"].includes(row.kind)&&row.date<=data.today&&
      (event.direction==="in"?row.a>0:row.a<0)&&Math.abs(row.a)-(used.get(row.id)||0)>0&&(Math.abs(Date.parse(row.date)-Date.parse(row.card?event.id.slice(-10):event.nominalDate))<=3*86400000||(!row.card&&Math.abs(row.a)-(used.get(row.id)||0)===event.amount&&Math.abs(Date.parse(row.date)-Date.parse(event.nominalDate))<=30*86400000)||(!row.card&&options.extendedMatching===true&&Math.abs(row.a)-(used.get(row.id)||0)===event.amount)));
    const candidateGroups={};
    const target=entities.find(e=>e.id===event.sourceRefs[0]);
    if(event.direction==="out"&&target?.payload.paymentMethod==="card"&&!target.payload.recurrence){
      for(const group of current.installmentGroups){
        if(group.ambiguous||group.cancelReview||group.account!==target.payload.cardRef||group.totalCost!==event.amount||groupOwners.has(group.id))continue;
        if(Math.abs(Date.parse(group.purchaseDate||group.firstRealDate)-Date.parse(event.id.slice(-10)))>3*86400000)continue;
        if(group.items.some(it=>it.row&&used.has(it.row.id)))continue;
        const anchor=group.items.find(it=>it.row?.status==="confirmado"&&it.billId&&
          (data.s.bankSnapshot?.accounts||[]).some(a=>a.card&&a.name===it.account&&a.bills?.some(b=>b.id===it.billId&&Number.isSafeInteger(b.remaining)&&b.remaining>=0)));
        if(!anchor)continue;
        for(let i=candidates.length-1;i>=0;i--)if(current.installmentByRow.get(candidates[i].id)?.groupId===group.id)candidates.splice(i,1);
        candidates.push(anchor.row);
        candidateGroups[anchor.row.id]={label:group.person,total:group.totalCost,count:group.total};
      }
    }
    if(candidates.length)suggestions.push({occurrenceId:event.id.replace(/:refund$/,""),entityId:event.sourceRefs[0],role:event.id.endsWith(":refund")?"refund":event.direction==="in"?"income":"payment",amount:event.amount,candidateGroups,candidates:candidates.map(x=>x.id),candidateAmounts:Object.fromEntries(candidates.map(x=>[x.id,Math.min(event.amount,Math.abs(x.a)-(used.get(x.id)||0))])),ambiguous:candidates.length!==1||Math.abs(Date.parse(candidates[0].date)-Date.parse(event.nominalDate))>3*86400000||Math.abs(candidates[0].a)-(used.get(candidates[0].id)||0)!==event.amount});
  }
  for(const suggestion of suggestions)if(suggestions.some(other=>other!==suggestion&&other.candidates.some(id=>suggestion.candidates.includes(id))))suggestion.ambiguous=true;
  const actions=[];
  for(const [category,limit] of Object.entries(current.caps)){
    if(!Number.isSafeInteger(limit)||limit<0)continue;
    const budget=budgetStatus(current,category);
    if(budget.total>limit)actions.push({kind:"budget_exceeded",category,amount:budget.total-limit,used:budget.used,limit,sourceRefs:[...budget.spent,...budget.planned].map(x=>x.id||x.key).filter(Boolean)});
  }
  const cards=(data.s.bankSnapshot?.accounts||[]).filter(a=>a.card);
  for(const group of current.installmentGroups){
    if(group.cancelReview||group.cancelled)continue;
    const last=group.items.find(x=>x.number===x.total);
    if(!last||last.beforeImported||!Number.isSafeInteger(last.cost)||last.cost<=0||last.month<month||last.month>=shift(month,horizon))continue;
    const cardObj=cards.find(a=>a.name===group.account);
    const dueMonth=(last.dueDate||"").slice(0,7)||(last.row?.billDueDate||"").slice(0,7)||(cardObj&&last.date?projectedCardDue(cardObj,last.date).slice(0,7):last.month);
    const reliefMonth=shift(dueMonth>=last.month?dueMonth:last.month,1);
    actions.push({kind:"installment_ending",month:last.month,dueMonth,reliefMonth,amount:last.cost,sourceRefs:[group.id],estimated:!!last.estimated,purchaseName:group.person,account:group.account,part:last.number,totalParts:last.total});
  }
  for(const split of splits){
    const ref=split.occurrenceId.slice(0,-11), share=shared.get(ref);
    if(share?.payload.refundDelayDays!==undefined&&plusDays(split.date,share.payload.refundDelayDays)<data.today){
      const remaining=Math.max(0,split.refund-(settled.get(split.occurrenceId+":refund")||0));
      if(remaining)actions.push({kind:"late_refund",amount:remaining,sourceRefs:[ref,share.id]});
    }
  }
  for(const p of periods){
    if(p.shortfall>0)actions.push({kind:"cash_shortfall",month:p.key,amount:p.shortfall,sourceRefs:[...new Set(p.events.flatMap(e=>e.sourceRefs))]});
  }
  if(periods.some(p=>p.minimumCash===null))actions.push({kind:"unknown_cash",amount:null,sourceRefs:[]});
  for(const a of allocations)if(a.shortfall>0)actions.push({kind:"allocation_shortfall",amount:a.shortfall,sourceRefs:[a.sourceRef,a.targetRef]});
  for(const s of suggestions)actions.push({kind:"review_match",amount:s.amount,sourceRefs:[s.entityId]});
  return {
    salary:pattern,salaryReason:salaryInfo.reason,extraordinaryIncomes:salaryInfo.extraordinary,
    asof,horizon,warnings,assumptions,periods,splits,allocations,suggestions,actions
  };
}

// --- Part 1 & Part 2: Automatic Regular Monthly Budget & Household Split ---
const STRONG_HOUSE_CATS=new Set(["rent","aluguel","electricity","energia elétrica","water","água","internet","utilities","serviços essenciais","housing","moradia"]);
const OPTIONAL_HOUSE_CATS=new Set(["transfers","transferências","bank transfer","services","serviços","home","casa","telecommunications","telecomunicações"]);
const EXCLUDED_BUDGET_KINDS=new Set(["Fatura","Interna","Resgate","Estorno"]);

function isUtilityBoletoOrConvenio(x){
  if(x.card||x.a>=0||x.kind!=="Revisar")return false;
  if(x.operation!=="CONVENIO_ARRECADACAO"&&x.operation!=="BOLETO")return false;
  const cat=String(x.cat||"").toLowerCase(), desc=String(x.description||"").toLowerCase();
  if(/credit card payment|pagamento de fatura/.test(cat)||/\bfatura\b/.test(desc))return false;
  return true;
}

function budgetProfile(data,currentView=null,state={entities:[],links:[]},splitConfig=null){
  const month=data.today.slice(0,7);
  const current=currentView||model(data,month);
  const closedMonths=[];
  for(let i=1;i<=6;i++){
    const ym=shift(month,-i);
    if(current.all.some(x=>x.date.startsWith(ym)&&x.status==="confirmado"))closedMonths.push(ym);
  }
  const closedSet=new Set(closedMonths);
  const monthsAnalyzed=closedMonths.length;
  const salaryInfo=analyzeSalary(current.all,data.today,data.s?.["income:rules"]||null);
  const salaryBase=salaryInfo.pattern?.wage??null;
  const eligible=[];
  for(const x of current.all){
    if(x.status!=="confirmado"||x.a>=0)continue;
    if(!closedSet.has(x.date.slice(0,7)))continue;
    if(x.ownTransfer||x.ownTransferReview||x.cancelledInstallment||x.cancelRefundFor||x.supersededBy)continue;
    if(!x.card&&/credit card payment|pagamento de fatura/i.test(String(x.cat||"")))continue;
    if(EXCLUDED_BUDGET_KINDS.has(x.kind))continue;
    if(x.kind==="Parcela"||x.part||current.installmentByRow?.has(x.id))continue;
    const utilityBill=isUtilityBoletoOrConvenio(x);
    if(x.kind==="Revisar"&&!utilityBill)continue;
    eligible.push({row:x,cost:-x.a,ym:x.date.slice(0,7),utilityBill});
  }
  const usedInRecurring=new Set();
  const debitGroups=new Map();
  for(const item of eligible){
    const x=item.row;
    if(x.card)continue;
    const catLower=String(x.cat||"").trim().toLowerCase();
    const isStrongHouse=STRONG_HOUSE_CATS.has(catLower);
    const key=(isStrongHouse?("cat:"+catLower):("deb:"+(x.contact||normKey(x.person||x.name||x.cat||x.id)))).slice(0,120);
    if(!debitGroups.has(key))debitGroups.set(key,{key,label:isStrongHouse?(x.cat||"Casa"):(x.person||x.name||x.cat||"Conta"),cat:x.cat||"Outros",isStrongHouse,items:[],months:new Map(),utilityBill:item.utilityBill});
    const g=debitGroups.get(key);
    g.items.push(item);
    g.utilityBill=g.utilityBill||item.utilityBill;
    g.months.set(item.ym,(g.months.get(item.ym)||0)+item.cost);
  }
  const debitItems=[];
  const minMonthsForRecurrence=monthsAnalyzed>=3?2:Math.max(1,monthsAnalyzed);
  for(const g of debitGroups.values()){
    const mCount=g.months.size;
    if(mCount<minMonthsForRecurrence&&!g.isStrongHouse)continue;
    if(g.isStrongHouse&&mCount<1)continue;
    const vals=[...g.months.values()];
    const avgAmount=Math.round(sumList(vals)/vals.length);
    const minAmount=Math.min(...vals), maxAmount=Math.max(...vals);
    const sortedByDate=g.items.slice().sort((a,b)=>b.row.date.localeCompare(a.row.date));
    const latestMonth=sortedByDate[0].ym;
    const latestAmount=g.months.get(latestMonth);
    const days=g.items.map(i=>Number(i.row.date.slice(-2)));
    const isFixed=minAmount>0&&maxAmount<=Math.round(minAmount*1.15);
    const semiStable=minAmount>0&&maxAmount<=Math.round(minAmount*1.55);
    const catLower=String(g.cat||"").trim().toLowerCase();
    const isOptionalHouse=!g.isStrongHouse&&OPTIONAL_HOUSE_CATS.has(catLower)&&(isFixed||semiStable)&&mCount>=2;
    if(!g.isStrongHouse&&!semiStable&&mCount<Math.min(3,monthsAnalyzed))continue;
    for(const it of g.items)usedInRecurring.add(it.row.id);
    debitItems.push({
      key:g.key,
      label:g.label,
      cat:g.cat,
      paymentMethod:"debit",
      monthsCount:mCount,
      latestAmount:checked(latestAmount),
      avgAmount:checked(avgAmount),
      minAmount:checked(minAmount),
      maxAmount:checked(maxAmount),
      isFixed,
      typicalDay:medianInt(days),
      householdCandidate:g.isStrongHouse||isOptionalHouse,
      candidateStrength:g.isStrongHouse?"strong":isOptionalHouse?"optional":"none",
      unclassifiedBill:g.utilityBill,
      provenance:"bank"
    });
  }
  debitItems.sort((a,b)=>Number(b.candidateStrength==="strong")-Number(a.candidateStrength==="strong")||b.avgAmount-a.avgAmount);

  // Credit fixed/subscriptions: same merchant in >=2 of last 4 closed months, 1 charge/month typical, stable <=20%
  const last4=new Set(closedMonths.slice(0,4));
  const cardMerchants=new Map();
  for(const item of eligible){
    const x=item.row;
    if(!x.card||!last4.has(item.ym))continue;
    const pk=normKey(x.person||x.name||"");
    if(!pk||pk==="não identificado")continue;
    const key="sub:"+pk;
    if(!cardMerchants.has(key))cardMerchants.set(key,{key,label:x.person||x.name,cat:x.cat||"Outros",items:[],months:new Map()});
    const g=cardMerchants.get(key);
    g.items.push(item);
    if(!g.months.has(item.ym))g.months.set(item.ym,[]);
    g.months.get(item.ym).push(item.cost);
  }
  const creditFixedItems=[];
  for(const g of cardMerchants.values()){
    if(g.months.size<2)continue;
    const perMonthCounts=[...g.months.values()].map(a=>a.length);
    if(Math.max(...perMonthCounts)>2)continue;
    const orderedMonths=[...g.months.entries()].sort(([a],[b])=>b.localeCompare(a));
    const totals=orderedMonths.map(([,a])=>sumList(a));
    const minAmount=Math.min(...totals), maxAmount=Math.max(...totals);
    if(minAmount<=0||maxAmount>Math.round(minAmount*1.20))continue;
    const avgAmount=Math.round(sumList(totals)/totals.length);
    for(const it of g.items)usedInRecurring.add(it.row.id);
    // Mark older months of same merchant as used too
    const pk=normKey(g.label);
    for(const it of eligible)if(it.row.card&&normKey(it.row.person||it.row.name||"")===pk)usedInRecurring.add(it.row.id);
    creditFixedItems.push({
      key:g.key,label:g.label,cat:g.cat,paymentMethod:"credit",recurrenceType:"subscription",
      monthsCount:g.months.size,avgAmount:checked(avgAmount),minAmount:checked(minAmount),maxAmount:checked(maxAmount),
      latestAmount:checked(totals[0]),provenance:"bank"
    });
  }
  creditFixedItems.sort((a,b)=>b.avgAmount-a.avgAmount);

  // Habitual variable spending by category (remaining eligible rows across closed months)
  const varCats=new Map();
  const freqMerchants=new Map();
  for(const item of eligible){
    if(usedInRecurring.has(item.row.id))continue;
    const cat=item.row.cat||"Outros";
    const key="var:"+cat;
    if(!varCats.has(key))varCats.set(key,{key,cat,months:new Map(),visits:0,cardCount:0,debitCount:0,total:0});
    const g=varCats.get(key);
    g.months.set(item.ym,(g.months.get(item.ym)||0)+item.cost);
    g.visits++;
    g.total=checked(g.total+item.cost);
    if(item.row.card)g.cardCount++;else g.debitCount++;
    // Track frequent small merchants for Padaria/Café/Uber simulator
    const mk=normKey(item.row.person||item.row.name||"");
    if(mk&&mk!=="não identificado"){
      if(!freqMerchants.has(mk))freqMerchants.set(mk,{label:item.row.person||item.row.name,cat,months:new Set(),visits:0,total:0});
      const fm=freqMerchants.get(mk);
      fm.months.add(item.ym);fm.visits++;fm.total=checked(fm.total+item.cost);
    }
  }
  const variableCategories=[];
  for(const g of varCats.values()){
    if(g.months.size<Math.min(2,Math.max(1,monthsAnalyzed)))continue;
    const vals=[...g.months.values()];
    const avgMonthly=Math.round(sumList(vals)/Math.max(1,monthsAnalyzed));
    const avgActiveMonth=Math.round(sumList(vals)/vals.length);
    variableCategories.push({
      key:g.key,cat:g.cat,
      paymentMethod:g.cardCount>=g.debitCount?"credit":"debit",
      recurrenceType:"variable",
      monthsCount:g.months.size,
      avgMonthly:checked(avgMonthly),
      avgActiveMonth:checked(avgActiveMonth),
      minMonthly:checked(Math.min(...vals)),
      maxMonthly:checked(Math.max(...vals)),
      avgVisitsPerMonth:Math.max(1,Math.round(g.visits/Math.max(1,g.months.size))),
      avgTicket:checked(Math.round(g.total/Math.max(1,g.visits))),
      provenance:"bank"
    });
  }
  variableCategories.sort((a,b)=>b.avgMonthly-a.avgMonthly);

  const frequentMerchants=[...freqMerchants.values()]
    .filter(f=>f.months.size>=Math.min(2,Math.max(1,monthsAnalyzed))&&f.visits>=Math.max(3,f.months.size*2))
    .map(f=>({
      label:f.label,cat:f.cat,
      avgVisitsPerMonth:Math.max(1,Math.round(f.visits/f.months.size)),
      avgTicket:checked(Math.round(f.total/f.visits)),
      avgMonthly:checked(Math.round(f.total/f.months.size))
    }))
    .sort((a,b)=>b.avgVisitsPerMonth-a.avgVisitsPerMonth||b.avgMonthly-a.avgMonthly)
    .slice(0,6);

  // Active temporary installments (never mixed into subscriptions)
  const cards=(data.s.bankSnapshot?.accounts||[]).filter(a=>a.card);
  const nextMonth=shift(month,1);
  const activeInstallments=[];
  for(const group of current.installmentGroups){
    if(group.cancelled||group.cancelReview)continue;
    const curItem=group.items.find(x=>x.month===month)||group.items.find(x=>x.month===nextMonth);
    const last=group.items.find(x=>x.number===x.total);
    if(!curItem||!last||last.beforeImported)continue;
    const cardObj=cards.find(a=>a.name===group.account);
    const dueMonth=(last.dueDate||"").slice(0,7)||(last.row?.billDueDate||"").slice(0,7)||(cardObj&&last.date?projectedCardDue(cardObj,last.date).slice(0,7):last.month);
    const reliefMonth=shift(dueMonth>=last.month?dueMonth:last.month,1);
    activeInstallments.push({
      groupId:group.id,purchaseName:group.person,account:group.account,cat:group.cat,
      currentPart:curItem.part,totalParts:group.total,monthlyCost:checked(curItem.cost),
      lastMonth:last.month,reliefMonth,estimated:!!curItem.estimated
    });
  }
  activeInstallments.sort((a,b)=>b.monthlyCost-a.monthlyCost);

  // Household split impact (optional saved config)
  const houseSplit=splitConfig?householdSplitPreview(buildHouseholdItems(debitItems,data,state,splitConfig),{
    mode:splitConfig.mode||"equal",
    selfBps:splitConfig.selfBps??5000,
    selfIncome:salaryBase??splitConfig.selfIncomeEstimate??null,
    otherIncome:splitConfig.otherIncome??null,
    otherLabel:splitConfig.otherLabel||"Outra pessoa"
  }):null;
  const splitByKey=new Map((houseSplit?.items||[]).map(i=>[i.key,i]));

  let debitSubtotal=0;
  for(const d of debitItems){
    const sp=splitByKey.get(d.key);
    debitSubtotal=checked(debitSubtotal+(sp?sp.personal:d.avgAmount));
  }
  // Include extra user-added household bills from splitConfig that aren't in bank debitItems
  for(const sp of (houseSplit?.items||[])){
    if(!debitItems.some(d=>d.key===sp.key))debitSubtotal=checked(debitSubtotal+sp.personal);
  }
  const creditFixedSubtotal=checked(sumList(creditFixedItems,x=>x.avgAmount));
  const variableSubtotal=checked(sumList(variableCategories,x=>x.avgMonthly));
  const creditRegularSubtotal=checked(creditFixedSubtotal+variableSubtotal);
  const installmentsSubtotal=checked(sumList(activeInstallments,x=>x.monthlyCost));
  const totalWithoutInstallments=checked(debitSubtotal+creditRegularSubtotal);
  const totalWithInstallments=checked(totalWithoutInstallments+installmentsSubtotal);
  const freeWithoutInstallments=salaryBase===null?null:checked(salaryBase-totalWithoutInstallments);
  const freeWithInstallments=salaryBase===null?null:checked(salaryBase-totalWithInstallments);
  const manualPlansCount=Object.keys(data.s||{}).filter(k=>k.startsWith("plan:")).length;
  const manualCommitmentsCount=(state.entities||[]).filter(e=>!e.archived&&e.kind==="commitment").length;

  return {
    monthsAnalyzed,closedMonths,salaryBase,salaryExplicit:salaryInfo.pattern?.explicit??null,
    debitItems,creditFixedItems,variableCategories,frequentMerchants,activeInstallments,
    debitSubtotal,creditFixedSubtotal,variableSubtotal,creditRegularSubtotal,installmentsSubtotal,
    totalWithoutInstallments,totalWithInstallments,freeWithoutInstallments,freeWithInstallments,
    houseSplit,manualPlansCount,manualCommitmentsCount
  };
}

function buildHouseholdItems(debitItems,data,state,splitConfig=null){
  const overrides=splitConfig?.overrides||{};
  const defaultPayer=splitConfig?.payer||"self";
  const items=[];
  for(const d of debitItems){
    const ov=overrides[d.key]||{};
    const included=ov.included!==undefined?ov.included:(d.candidateStrength==="strong");
    items.push({
      key:d.key,label:d.label,cat:d.cat,amount:d.latestAmount||d.avgAmount,avgAmount:d.avgAmount,
      included,
      candidateStrength:d.candidateStrength,
      mode:ov.mode||"full",
      payer:ov.payer||defaultPayer,
      customSelfBps:ov.selfBps??null,
      fullAmount:ov.fullAmount??null,
      unclassifiedBill:!!d.unclassifiedBill,
      source:"bank"
    });
  }
  for(const extra of (splitConfig?.extraItems||[])){
    const key="extra:"+extra.id;
    const ov=overrides[key]||{};
    items.push({
      key,id:extra.id,label:extra.label,cat:"Casa",amount:extra.amount,avgAmount:extra.amount,
      included:ov.included!==undefined?ov.included:true,
      candidateStrength:"manual",
      mode:ov.mode||extra.mode||"full",
      payer:ov.payer||extra.payer||defaultPayer,
      customSelfBps:ov.selfBps??extra.selfBps??null,
      fullAmount:ov.fullAmount??extra.fullAmount??null,
      source:"manual"
    });
  }
  return items;
}

function householdSplitPreview(allItems,config={}){
  const mode=config.mode||"equal";
  const selfIncome=config.selfIncome??null;
  const otherIncome=config.otherIncome??null;
  const otherLabel=config.otherLabel||"Outra pessoa";
  const proportionalAvailable=selfIncome!==null&&otherIncome!==null&&selfIncome+otherIncome>0;
  const proportionalBps=proportionalAvailable?incomeWeight(selfIncome,otherIncome):null;
  const proportionalReason=proportionalAvailable?null:(otherIncome===null?"other_income_missing":selfIncome===null?"self_income_missing":"zero_total_income");
  const targetSelfBps=mode==="equal"?5000:mode==="proportional"?(proportionalBps??5000):Math.max(0,Math.min(10000,Math.round(config.selfBps??5000)));
  const active=allItems.filter(it=>it.included!==false);

  function evaluateAt(globalBps,useExceptions=true){
    let totalFull=0,selfTotal=0,otherTotal=0,disbursementTotal=0,refundTotal=0,hasPartialUnknown=false;
    const rows=active.map(it=>{
      const amt=checked(it.amount);
      if(it.mode==="already_partial"){
        if(it.fullAmount!=null&&it.fullAmount>=amt){
          const bps=useExceptions&&it.customSelfBps!=null?it.customSelfBps:globalBps;
          const parts=splitAmount(it.fullAmount,[{id:"self",weightBps:bps},{id:"other",weightBps:10000-bps}]);
          totalFull=checked(totalFull+it.fullAmount);
          selfTotal=checked(selfTotal+parts.self);
          otherTotal=checked(otherTotal+parts.other);
          disbursementTotal=checked(disbursementTotal+parts.self);
          return {...it,total:it.fullAmount,totalKnown:true,appliedBps:bps,personal:parts.self,otherPart:parts.other,disbursement:parts.self,refund:0,redivided:false,note:"Total informado voluntariamente"};
        }
        hasPartialUnknown=true;
        selfTotal=checked(selfTotal+amt);
        disbursementTotal=checked(disbursementTotal+amt);
        return {...it,total:null,totalKnown:false,appliedBps:null,personal:amt,otherPart:null,disbursement:amt,refund:0,redivided:false,note:"Já pago apenas sua parte — não redividido"};
      }
      const bps=useExceptions&&it.customSelfBps!=null?it.customSelfBps:globalBps;
      const parts=splitAmount(amt,[{id:"self",weightBps:bps},{id:"other",weightBps:10000-bps}]);
      const paidBySelf=it.payer==="self";
      const disbursement=paidBySelf?amt:parts.self;
      const refund=paidBySelf?parts.other:0;
      totalFull=checked(totalFull+amt);
      selfTotal=checked(selfTotal+parts.self);
      otherTotal=checked(otherTotal+parts.other);
      disbursementTotal=checked(disbursementTotal+disbursement);
      refundTotal=checked(refundTotal+refund);
      return {...it,total:amt,totalKnown:true,appliedBps:bps,personal:parts.self,otherPart:parts.other,disbursement,refund,redivided:true,note:paidBySelf?"Você paga o total e recebe reembolso":"Outra pessoa paga e você transfere sua parte"};
    });
    const pct=(part,inc)=>inc&&inc>0?Number(((part*100)/inc).toFixed(1)):null;
    const otherFreeBalance=otherIncome!==null&&!hasPartialUnknown?checked(otherIncome-otherTotal):null;
    return {
      bps:globalBps,rows,totalFull,selfTotal,otherTotal,disbursementTotal,refundTotal,hasPartialUnknown,
      selfPctOfIncome:pct(selfTotal,selfIncome),
      otherPctOfIncome:hasPartialUnknown?null:pct(otherTotal,otherIncome),
      otherFreeBalance
    };
  }
  const equal=evaluateAt(5000,false);
  const proportional=proportionalAvailable?evaluateAt(proportionalBps,false):null;
  const selected=evaluateAt(targetSelfBps,true);
  const items=selected.rows.map((r,idx)=>({...r,baseline50Self:equal.rows[idx].personal}));
  return {
    mode,targetSelfBps,otherLabel,selfIncome,otherIncome,
    proportionalAvailable,proportionalBps,proportionalReason,
    items,
    allItemsCount:allItems.length,
    models:{
      equal:{...equal,label:"Igual (50% / 50%)",savingsVs50:0},
      proportional:proportional?{...proportional,label:"Proporcional exato ("+(proportionalBps/100).toFixed(1)+"% / "+((10000-proportionalBps)/100).toFixed(1)+"%)",savingsVs50:checked(equal.selfTotal-proportional.selfTotal)}:null,
      selected:{...selected,label:"Escolhido ("+(targetSelfBps/100).toFixed(1)+"% / "+((10000-targetSelfBps)/100).toFixed(1)+"%)",savingsVs50:checked(equal.selfTotal-selected.selfTotal)}
    },
    totalFull:selected.totalFull,
    selfTotal:selected.selfTotal,
    otherTotal:selected.otherTotal,
    disbursementTotal:selected.disbursementTotal,
    refundTotal:selected.refundTotal,
    monthlySavingsVs50:checked(equal.selfTotal-selected.selfTotal),
    hasPartialUnknown:selected.hasPartialUnknown
  };
}

// --- Part 4: Instant What-If Simulator (strict null-safety, zero state mutation) ---
function simulateWhatIf(projection,spec={}){
  const periods=projection?.periods||[];
  if(!periods.length)return {kind:spec.kind||"unknown",known:false,periods:[]};
  if(spec.kind==="frequent_expense"){
    const remainingThisMonth=Math.max(0,Math.min(60,Math.round(spec.remainingVisitsThisMonth??0)));
    const nextMonthVisits=Math.max(0,Math.min(120,Math.round(spec.monthlyVisitsNext??0)));
    const tickets=(spec.ticketOptions||[]).map(t=>checked(Math.max(0,t)));
    const p0=periods[0], p1=periods[1]||null;
    const baseClose0=p0.closingCash, baseClose1=p1?p1.closingCash:baseClose0;
    const tiers=tickets.map(ticket=>{
      const cost0=checked(ticket*remainingThisMonth);
      const cost1=checked(ticket*nextMonthVisits);
      const total2m=checked(cost0+cost1);
      const closing0=addSafe(baseClose0,-cost0);
      const closing1=p1?addSafe(baseClose1,-total2m):closing0;
      const minCash=closing0===null||closing1===null?null:Math.min(closing0,closing1);
      return {ticket,costMonth0:cost0,costMonth1:cost1,totalCost2Months:total2m,closingMonth0:closing0,closingMonth1:closing1,minCash};
    });
    const known=baseClose0!==null&&(!p1||baseClose1!==null);
    return {kind:"frequent_expense",label:spec.label||"Gasto frequente",remainingVisitsThisMonth:remainingThisMonth,monthlyVisitsNext:nextMonthVisits,known,tiers};
  }
  if(spec.kind==="one_time_purchase"){
    const amount=checked(Math.max(0,spec.amount||0));
    const method=spec.method==="credit"?"credit":"debit";
    const installments=method==="credit"?Math.max(1,Math.min(24,Math.round(spec.installments||1))):1;
    const startOffset=method==="credit"?(spec.cardDueMonthOffset??1):0;
    if(startOffset>=periods.length){
      return {kind:"one_time_purchase",amount,method,installments,known:false,verdict:"unknown",reason:"horizon_too_short",newMinCash:null,impactByMonth:[],uncoveredInstallments:installments};
    }
    const basePart=Math.floor(amount/installments), rem=amount-basePart*installments;
    const deltas=new Array(periods.length).fill(0);
    let uncoveredInstallments=0;
    for(let k=0;k<installments;k++){
      const idx=startOffset+k;
      if(idx<deltas.length)deltas[idx]=checked(deltas[idx]-(basePart+(k===0?rem:0)));
      else uncoveredInstallments++;
    }
    let cum=0, minCash=Infinity, known=true;
    const impact=periods.map((p,idx)=>{
      const openDelta=cum;
      cum=checked(cum+deltas[idx]);
      const openingCash=addSafe(p.openingCash,openDelta);
      const closingCash=addSafe(p.closingCash,cum);
      const minimumCash=addSafe(p.minimumCash,cum);
      if(closingCash===null||minimumCash===null)known=false;
      else minCash=Math.min(minCash,minimumCash);
      return {key:p.key,delta:deltas[idx],openingCash,closingCash,minimumCash,shortfall:minimumCash===null?null:Math.max(0,-minimumCash)};
    });
    const verdict=!known?"unknown":minCash<0?"shortfall":minCash<20000?"tight":"ok";
    return {kind:"one_time_purchase",amount,method,installments,known,verdict,newMinCash:known?minCash:null,impactByMonth:impact,uncoveredInstallments};
  }
  if(spec.kind==="extra_income"){
    const extraAmount=checked(Math.max(0,spec.extraAmount||0));
    const alreadyInBalance=!!spec.alreadyInBalance;
    const deductPurchase=checked(Math.max(0,spec.deductPurchase||0));
    const delta=checked((alreadyInBalance?0:extraAmount)-deductPurchase);
    const p0=periods[0], p1=periods[1]||null;
    const baseNext=p1?p1.closingCash:p0.closingCash;
    const nextShortfall=p1&&p1.budgetDiff!==null&&p1.budgetDiff<0?-p1.budgetDiff:0;
    const reserveNeeded=checked(deductPurchase+nextShortfall);
    const consolidatedClosing=addSafe(baseNext,delta);
    const netAfterReserve=checked(extraAmount-reserveNeeded);
    return {
      kind:"extra_income",extraAmount,alreadyInBalance,deductPurchase,nextShortfall,reserveNeeded,
      netAfterReserve,consolidatedClosing,known:consolidatedClosing!==null,
      verdict:consolidatedClosing===null?"unknown":consolidatedClosing<0?"shortfall":consolidatedClosing<20000?"tight":"ok"
    };
  }
  return {kind:spec.kind||"unknown",known:false};
}

// --- Part 5: Explainable Next Steps & Savings Opportunities ---
function buildInsights(data,currentView,projection,budget,split=null){
  const current=currentView||model(data,data.today.slice(0,7));
  const reliefMap=new Map();
  for(const a of (projection.actions||[]).filter(x=>x.kind==="installment_ending")){
    const rm=a.reliefMonth||shift(a.month,1);
    if(!reliefMap.has(rm))reliefMap.set(rm,{reliefMonth:rm,lastMonth:a.month,totalRelief:0,items:[]});
    const bucket=reliefMap.get(rm);
    bucket.totalRelief=checked(bucket.totalRelief+a.amount);
    bucket.items.push({purchaseName:a.purchaseName,account:a.account,part:a.part,totalParts:a.totalParts,amount:a.amount,estimated:a.estimated,lastMonth:a.month});
  }
  const installmentRelief=[...reliefMap.values()].sort((a,b)=>a.reliefMonth.localeCompare(b.reliefMonth));

  const nextPeriod=projection.periods[1]||projection.periods[0];
  const extraDetected=sumList(projection.extraordinaryIncomes||[],x=>x.amount);
  const nextDeficit=nextPeriod&&nextPeriod.budgetDiff!==null&&nextPeriod.budgetDiff<0?-nextPeriod.budgetDiff:0;
  const extraReserve=(extraDetected>0&&nextDeficit>0)?{
    extraAmount:extraDetected,
    nextMonth:nextPeriod.key,
    coverDeficit:Math.min(extraDetected,nextDeficit),
    remainingExtra:Math.max(0,extraDetected-nextDeficit)
  }:null;

  let cardPressure=null;
  if(nextPeriod&&nextPeriod.cardBreakdown?.length){
    const topCard=nextPeriod.cardBreakdown[0];
    if(topCard.total>0&&(nextPeriod.shortfall>0||(budget.creditRegularSubtotal>0&&topCard.total>Math.round(budget.creditRegularSubtotal*1.25)))){
      cardPressure={account:topCard.account,month:nextPeriod.key,projectedBill:topCard.total,known:topCard.known,estimated:topCard.estimated,closingCash:nextPeriod.closingCash};
    }
  }

  const savingsOpportunities=[];
  if(budget.monthsAnalyzed>=2){
    const optCats=new Set(["taxi and ride-hailing","food delivery","eating out","pet supplies and vet","telecommunications","digital services"]);
    for(const v of budget.variableCategories){
      const cl=String(v.cat||"").toLowerCase();
      if(!optCats.has(cl)||v.avgMonthly<5000)continue;
      const lowSave=Math.round(v.avgMonthly*0.10), highSave=Math.round(v.avgMonthly*0.20);
      savingsOpportunities.push({
        kind:"variable_category",cat:v.cat,avgMonthly:v.avgMonthly,monthsCount:v.monthsCount,
        lowSave,highSave,
        hint:cl==="taxi and ride-hailing"?"Alternar dias ou aproveitar descontos/cashback pode reduzir este gasto sem cortar deslocamentos essenciais.":
             cl==="pet supplies and vet"?"Compra recorrente programada costuma oferecer 10% a 15% de desconto em itens habituais.":
             cl==="food delivery"||cl==="eating out"?"Definir um teto mensal ajuda a segurar pequenos excessos recorrentes.":
             "Revise se o plano ou frequência atual continua fazendo sentido para sua rotina."
      });
    }
    if(budget.creditFixedItems.length>=2){
      const subTotal=sumList(budget.creditFixedItems,x=>x.avgAmount);
      if(subTotal>=2000){
        savingsOpportunities.push({
          kind:"subscriptions",cat:"Assinaturas",count:budget.creditFixedItems.length,avgMonthly:subTotal,
          monthsCount:budget.monthsAnalyzed,lowSave:Math.round(subTotal*0.15),highSave:Math.round(subTotal*0.35),
          hint:"Confira se cada assinatura recorrente no cartão está se pagando em uso ou descontos reais."
        });
      }
    }
  }
  const splitSavings=split&&split.monthlySavingsVs50>0?split.monthlySavingsVs50:0;
  return {installmentRelief,extraReserve,cardPressure,savingsOpportunities,splitSavings};
}

// --- Future AI Assistant Seam (Strict PII Allowlist, Deterministic Local Evaluator) ---
function buildAssistantContext(data,state={entities:[],links:[]},options={}){
  const month=data.today.slice(0,7);
  const current=options.preparedView||model(data,month);
  const proj=options.projection||project(data,state,{horizon:options.horizon||4,mode:options.mode||"central",preparedView:current});
  const splitCfg=data.s?.["split:house"]||null;
  const budget=options.budget||budgetProfile(data,current,state,splitCfg);
  const insights=options.insights||buildInsights(data,current,proj,budget,budget.houseSplit);
  const safeRoom=engine.room?engine.room(data,current):{debit:null,credit:null};
  const incProf=options.incomeProfile||analyzeIncomeProfile(data,current);
  // Strict allowlist: NO raw rows, NO pluggy IDs, NO contact hashes, NO raw descriptions, NO account IDs.
  return {
    schemaVersion:1,
    asof:proj.asof,
    today:data.today,
    horizon:proj.horizon,
    currency:"BRL",
    salary:{
      detected:!!proj.salary,
      explicit:proj.salary?.explicit??null,
      wage:proj.salary?.wage??null,
      day:proj.salary?.day??null,
      reason:proj.salaryReason
    },
    incomeProfile:{
      mode:incProf.mode,
      hasFixed:!!incProf.fixed,
      variableAvgMonthly:incProf.variableAvgMonthly,
      variableMinMonthly:incProf.variableMinMonthly,
      variableMaxMonthly:incProf.variableMaxMonthly,
      variableActiveMonths:incProf.variableActiveMonths
    },
    balance:{
      checking:current.cash.balance??null,
      known:current.cash.balance!=null&&proj.asof?.slice(0,10)===data.today
    },
    regularBudget:{
      monthsAnalyzed:budget.monthsAnalyzed,
      debitSubtotal:budget.debitSubtotal,
      creditFixedSubtotal:budget.creditFixedSubtotal,
      variableSubtotal:budget.variableSubtotal,
      creditRegularSubtotal:budget.creditRegularSubtotal,
      installmentsSubtotal:budget.installmentsSubtotal,
      totalWithoutInstallments:budget.totalWithoutInstallments,
      totalWithInstallments:budget.totalWithInstallments,
      freeWithoutInstallments:budget.freeWithoutInstallments,
      freeWithInstallments:budget.freeWithInstallments,
      categories:budget.variableCategories.slice(0,10).map(v=>({cat:v.cat,avgMonthly:v.avgMonthly,minMonthly:v.minMonthly,maxMonthly:v.maxMonthly}))
    },
    split:budget.houseSplit?{
      configured:true,
      mode:budget.houseSplit.mode,
      selfBps:budget.houseSplit.targetSelfBps,
      totalFull:budget.houseSplit.totalFull,
      selfTotal:budget.houseSplit.selfTotal,
      otherTotal:budget.houseSplit.otherTotal,
      monthlySavingsVs50:budget.houseSplit.monthlySavingsVs50
    }:{configured:false},
    periods:proj.periods.map(p=>({
      key:p.key,openingCash:p.openingCash,expectedInflows:p.expectedInflows,
      obligations:p.obligations,budgetDiff:p.budgetDiff,closingCash:p.closingCash,
      minimumCash:p.minimumCash,shortfall:p.shortfall
    })),
    endingInstallments:insights.installmentRelief.map(r=>({reliefMonth:r.reliefMonth,totalRelief:r.totalRelief,count:r.items.length})),
    safeRoom:{debit:safeRoom.debit??null,credit:safeRoom.credit??null},
    alerts:proj.actions.map(a=>({kind:a.kind,month:a.month||null,amount:a.amount??null}))
  };
}

function evaluateQuickQuestion(spec,context){
  if(!context||!Array.isArray(context.periods)||!context.periods.length){
    return {verdict:"unknown",answerSummary:"Sem projeção suficiente para responder com segurança.",numbers:{},caveats:["Atualize os dados bancários primeiro."]};
  }
  const pseudoProj={periods:context.periods};
  if(spec.kind==="can_i_spend"||spec.kind==="installment_purchase"){
    const sim=simulateWhatIf(pseudoProj,{
      kind:"one_time_purchase",
      amount:spec.amount||0,
      method:spec.kind==="installment_purchase"?"credit":(spec.method||"debit"),
      installments:spec.installments||1,
      cardDueMonthOffset:spec.cardDueMonthOffset??1
    });
    const summary=sim.reason==="horizon_too_short"?"Aumente os meses de projeção para pelo menos 2 meses para simular compras no cartão.":
      sim.verdict==="unknown"?"Faltam dados atualizados de saldo para responder com segurança.":
      sim.verdict==="shortfall"?"Essa compra deixaria o saldo projetado negativo nos próximos meses.":
      sim.verdict==="tight"?"Cabe no plano, mas deixa a margem de segurança apertada.":
      "Cabe no plano mantendo o saldo positivo nos próximos meses.";
    const caveats=["Estimativa determinística sobre o plano atual; não considera novas compras não previstas."];
    if(sim.uncoveredInstallments>0)caveats.push(sim.uncoveredInstallments+(sim.uncoveredInstallments===1?" parcela fica":" parcelas ficam")+" além do horizonte exibido.");
    return {verdict:sim.verdict,answerSummary:summary,numbers:{amount:sim.amount,newMinCash:sim.newMinCash,installments:sim.installments,uncoveredInstallments:sim.uncoveredInstallments||0},impactByMonth:sim.impactByMonth,caveats};
  }
  if(spec.kind==="extra_income"){
    const sim=simulateWhatIf(pseudoProj,{kind:"extra_income",extraAmount:spec.extraAmount||0,alreadyInBalance:!!spec.alreadyInBalance,deductPurchase:spec.deductPurchase||0});
    const summary=sim.verdict==="unknown"?"Saldo atual indisponível para calcular o efeito final.":
      sim.verdict==="shortfall"?"Mesmo com a entrada extra, ainda faltaria margem após cobrir as contas projetadas.":
      "A entrada extra cobre o valor simulado e mantém saldo positivo ao final do período.";
    return {verdict:sim.verdict,answerSummary:summary,numbers:{extraAmount:sim.extraAmount,deductPurchase:sim.deductPurchase,reserveNeeded:sim.reserveNeeded,consolidatedClosing:sim.consolidatedClosing},caveats:["Considera a entrada extra como valor ainda não presente no saldo, salvo se marcada como já recebida."]};
  }
  if(spec.kind==="frequent_expense"){
    const sim=simulateWhatIf(pseudoProj,spec);
    return {verdict:sim.known?"ok":"unknown",answerSummary:sim.known?"Simulação em três faixas de gasto médio calculada sobre o saldo projetado.":"Saldo atual indisponível para calcular os saldos finais.",numbers:{tiers:sim.tiers},caveats:["Considera apenas idas restantes no mês atual, sem duplicar o que já saiu do saldo."]};
  }
  return {verdict:"unknown",answerSummary:"Tipo de simulação não suportado.",numbers:{},caveats:[]};
}

const api={
  occurrences,project,splitAmount,incomeWeight,salaryBasis,splitSuggestion,
  analyzeSalary,analyzeIncomeProfile,budgetProfile,buildHouseholdItems,householdSplitPreview,
  simulateWhatIf,buildInsights,buildAssistantContext,evaluateQuickQuestion
};
if(typeof module!=="undefined")module.exports=api;else root.AmoraPlanning=api;
})(typeof globalThis!=="undefined"?globalThis:this);
