/* Pure planning projection. No writes, network or browser dependencies. */
(function(root){
"use strict";
const engine=typeof module!=="undefined"?require("./engine.js"):root.AmoraEngine;
const {model,shift,cardPayments,projectedCardDue,budgetStatus}=engine;
function checked(n){if(!Number.isSafeInteger(n))throw new RangeError("Valor fora do intervalo");return n;}
function civil(month,day){
  const last=new Date(Date.parse(shift(month,1)+"-01T00:00:00Z")-86400000).getUTCDate();
  return month+"-"+String(Math.min(day,last)).padStart(2,"0");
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
function salaryPattern(all,today){
  const month=today.slice(0,7), rows=all.filter(x=>x.status==="confirmado"&&!x.ownTransfer&&!x.ownTransferReview&&!x.review&&x.income>0&&x.date<=today);
  const candidates=[];
  for(const a of rows){
    const explicit=a.kind==="Salário", origin=a.contact||a.name;
    if(!explicit&&(!origin||a.kind!=="Pix"))continue;
    const age=[0,1,2].find(i=>a.date.startsWith(shift(month,-i)));
    if(age===undefined)continue;
    const matches=[a];
    for(let i=age+1;i<=age+3;i++){
      const found=rows.filter(b=>b.date.startsWith(shift(month,-i))&&(explicit?b.kind==="Salário":b.kind==="Pix"&&(b.contact||b.name)===origin)&&Math.abs(Number(a.date.slice(-2))-Number(b.date.slice(-2)))<=3&&Math.max(a.income,b.income)<=Math.min(a.income,b.income)*1.10);
      if(found.length!==1)break;
      matches.push(found[0]);
    }
    if(matches.length>=(explicit?2:3))candidates.push({day:Number(a.date.slice(-2)),wage:Math.min(...matches.map(x=>x.income)),explicit,age,refs:matches.map(x=>x.id),dates:matches.map(x=>x.date)});
  }
  candidates.sort((a,b)=>Number(b.explicit)-Number(a.explicit)||a.age-b.age||b.refs.length-a.refs.length||b.wage-a.wage);
  const best=candidates[0];
  if(best&&!best.explicit&&candidates.some(x=>!x.explicit&&x.age===best.age&&!x.refs.some(id=>best.refs.includes(id))))return null;
  return best||null;
}
function salaryBasis(data){return salaryPattern(model(data,data.today.slice(0,7)).all,data.today)?.wage??null;}
function splitSuggestion(data,p){
  if(p.mode!=="proportional"||p.incomeBasis?.source!=="bank")return null;
  const salary=salaryBasis(data);
  if(salary===null)return null;
  const weight=incomeWeight(salary,p.incomeBasis.other);
  return weight===p.participants.find(x=>x.id===p.selfId).weightBps?null:{salary,weight};
}
function plusDays(date,days){
  return new Date(Date.parse(date+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
}
function project(data,state={entities:[],links:[]},options={}){
  const horizon=options.horizon??state.entities.find(e=>e.id===options.scenarioId&&e.kind==="scenario")?.payload.horizonMonths??4, mode=options.mode??"central";
  if(!Number.isInteger(horizon)||horizon<1||horizon>12||!["central","conservative","favorable"].includes(mode))throw new RangeError("Cenário inválido");
  const month=data.today.slice(0,7), end=shift(month,horizon)+"-01", current=model(data,month);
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
  const add=(id,date,amount,direction,provenance,sourceRefs,certainty,status="open",label="")=>{
    if(date>=end)return;
    events.push({id,nominalDate:date,date:date<data.today?data.today:date,amount:amount===null?null:checked(amount),direction,provenance,sourceRefs,certainty,status,label});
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
  // Imported provenance survives unlinking; it is not a new confirmed payment.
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
          else if(mode!=="conservative")add(o.id+":refund",plusDays(o.date,q.refundDelayDays),remainingRefund,"in","user",[e.id,share.id],"uncertain","Reembolso · "+p.label);
        }
      }
      let paid=settled.get(o.id)||0;
      // Derived coverage is not a confirmed bank link. Only a unique, full
      // installment anchor with an aligned monthly schedule can cover future cash.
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
    add("card:"+i,date,c.cost,"out",c.estimated?"estimate":"bank",[c.account],c.estimated?"expected":"known",c.name+" · "+c.account);
  }
  const pattern=salaryPattern(current.all,data.today);
  for(let i=0;i<horizon;i++){
    const key=shift(month,i), view=i?model(data,key,current.all):current;
    for(const x of view.open){
      if(replaced.has("plan:"+x.key.slice(4,-8)+":"+key))continue;
      add(x.key,x.due,x.cost,"out","user",[x.key],"expected",x.name);
    }
    for(const x of view.pending.filter(x=>!x.card&&x.a<0&&!x.ownTransfer))
      add("pending:"+x.id,x.date,-x.a,"out","bank",[x.id],"expected",x.person||x.name);
    if(view.left)add("goal:"+key,civil(key,31),view.left,"out","user",[],"expected","Reserva para metas");
    const explicit=entities.some(e=>e.kind==="income"&&e.payload.category==="salary"&&occurrences(e,key+"-01",shift(key,1)+"-01").length);
    if(pattern&&!explicit&&(i||civil(key,pattern.day)>data.today&&!pattern.dates.some(d=>d.startsWith(key)))){
      add("salary:"+key,civil(key,pattern.day),pattern.wage,"in","estimate",pattern.refs,"expected","Salário estimado (dia "+pattern.day+" pelo histórico)");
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
    for(const e of list){
      if(e.amount===null){unknownReasons.push(e.id);balance=null;}
      if(e.direction==="in")expectedInflows=expectedInflows===null||e.amount===null?null:checked(expectedInflows+e.amount);
      else obligations=obligations===null||e.amount===null?null:checked(obligations+e.amount);
      if(balance!==null){balance=checked(balance+(e.direction==="in"?e.amount:-e.amount));minimumCash=Math.min(minimumCash,balance);}
      else minimumCash=null;
    }
    periods.push({key,openingCash,confirmedFlows:confirmedFlows.filter(e=>e.date.startsWith(key)),expectedInflows,obligations,allocations:[],closingCash:balance,minimumCash,shortfall:minimumCash===null?null:Math.max(0,-minimumCash),events:list,unknownReasons});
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
  for(const group of current.installmentGroups){
    if(group.cancelReview)continue;
    const last=group.items.find(x=>x.number===x.total);
    if(!last||last.beforeImported||!Number.isSafeInteger(last.cost)||last.cost<=0||last.month<month||last.month>=shift(month,horizon))continue;
    actions.push({kind:"installment_ending",month:last.month,amount:last.cost,sourceRefs:[group.id],estimated:!!last.estimated,purchaseName:group.person,account:group.account,part:last.number,totalParts:last.total});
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
  return {salary:pattern,asof,horizon,warnings,assumptions,periods,splits,allocations,suggestions,actions};
}
const api={occurrences,project,splitAmount,incomeWeight,salaryBasis,splitSuggestion};
if(typeof module!=="undefined")module.exports=api;else root.AmoraPlanning=api;
})(typeof globalThis!=="undefined"?globalThis:this);
