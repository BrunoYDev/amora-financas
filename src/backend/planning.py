"""Local planning persistence. Bank movements remain read-only."""
import json
import uuid
import hashlib
import subprocess
from datetime import date, datetime, timezone

LIMIT = 10**13

def migrate(db):
    db.execute("PRAGMA foreign_keys=ON")
    with db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS planning_entity(
            id TEXT PRIMARY KEY, kind TEXT NOT NULL, revision INTEGER NOT NULL,
            payload TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0)""")
        db.execute("""CREATE TABLE IF NOT EXISTS planning_revision(
            entity_id TEXT NOT NULL REFERENCES planning_entity(id),
            revision INTEGER NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL,
            PRIMARY KEY(entity_id,revision))""")
        db.execute("""CREATE TABLE IF NOT EXISTS planning_link(
            id TEXT PRIMARY KEY, entity_id TEXT NOT NULL REFERENCES planning_entity(id),
            occurrence_id TEXT NOT NULL, movement_id TEXT NOT NULL REFERENCES movement(id),
            amount INTEGER NOT NULL CHECK(amount>0), role TEXT NOT NULL, status TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS planning_link_evidence(
            id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS planning_link_history(
            seq INTEGER PRIMARY KEY, link_id TEXT NOT NULL, operation TEXT NOT NULL,
            payload TEXT NOT NULL, created_at TEXT NOT NULL)""")
        db.execute("CREATE INDEX IF NOT EXISTS planning_link_entity ON planning_link(entity_id)")
        db.execute("CREATE INDEX IF NOT EXISTS planning_link_movement ON planning_link(movement_id)")

def require(ok):
    if not ok:
        raise ValueError("Planejamento inválido")

def ident(v):
    require(isinstance(v,str) and len(v)==36)
    require(str(uuid.UUID(v))==v)
    return v

def integer(v, low=0, high=LIMIT):
    require(type(v) is int and low<=v<=high)
    return v

def fields(v, required, optional=()):
    require(isinstance(v,dict) and set(required)<=set(v)<=set(required)|set(optional))

def label(v):
    require(isinstance(v,str) and 0<len(v.strip())<=120)

def day(v):
    require(isinstance(v,str) and len(v)==10)
    require(date.fromisoformat(v).isoformat()==v)

def amount_range(v):
    fields(v,("min","typical","max"))
    for n in v.values(): integer(n)
    require(v["min"]<=v["typical"]<=v["max"])

def schedule(p, key):
    require((key in p)!=("recurrence" in p))
    if key in p: day(p[key])
    else:
        r=p["recurrence"]
        fields(r,("startDate","intervalMonths","day"),("endDate",))
        day(r["startDate"]); integer(r["intervalMonths"],1,120); integer(r["day"],1,31)
        if "endDate" in r:
            day(r["endDate"]); require(r["endDate"]>=r["startDate"])

def validate(kind,p):
    # Foundation supports income and commitment; remaining kinds are enabled
    # with their domain rules in subsequent modules, not as arbitrary JSON.
    if kind=="income":
        fields(p,("label","category","amountRange","certainty"),("expectedDate","recurrence","endDate"))
        require(p["category"] in ("salary","variable","bonus","refund","other"))
        require(p["certainty"] in ("expected","uncertain"))
        schedule(p,"expectedDate")
        if "endDate" in p:
            day(p["endDate"])
            require(p["endDate"]>= (p.get("expectedDate") or p["recurrence"]["startDate"]))
    elif kind=="commitment":
        fields(p,("label","category","amountRange","paymentMethod"),("dueDate","recurrence","legacyPlanKey","cardRef","purchaseRef"))
        label(p["category"])
        require(p["paymentMethod"] in ("cash","card","unknown","externalCard"))
        schedule(p,"dueDate")
        for k in ("legacyPlanKey","cardRef"):
            if k in p: label(p[k])
        if "legacyPlanKey" in p: require(p["legacyPlanKey"].startswith("plan:"))
        if "cardRef" in p: require(p["paymentMethod"]=="card")
        if "purchaseRef" in p: require(isinstance(p["purchaseRef"],str) and 0<len(p["purchaseRef"])<=512 and p["paymentMethod"]=="card")
    elif kind=="sharedExpense":
        fields(p,("commitmentRef","participants","selfId","mode","payerId"),("refundDelayDays","incomeBasis"))
        ident(p["commitmentRef"])
        require(p["mode"] in ("equal","proportional","custom"))
        require(isinstance(p["participants"],list) and 2<=len(p["participants"])<=50)
        ids=set(); weights=[]
        for person in p["participants"]:
            fields(person,("id","label","weightBps"))
            ident(person["id"]); label(person["label"])
            require(person["id"] not in ids); ids.add(person["id"])
            weights.append(integer(person["weightBps"],0,10000))
        require(sum(weights)==10000 and p["selfId"] in ids and p["payerId"] in ids)
        if p["mode"]=="equal": require(max(weights)-min(weights)<=1)
        if "refundDelayDays" in p: integer(p["refundDelayDays"],0,365)
        if "incomeBasis" in p:
            q=p["incomeBasis"]
            fields(q,("source","self","other"))
            require(p["mode"]=="proportional" and len(weights)==2 and q["source"] in ("bank","declared"))
            a=integer(q["self"],0); b=integer(q["other"],0)
            require(a+b>0)
            require(next(x["weightBps"] for x in p["participants"] if x["id"]==p["selfId"])==(a*10000+(a+b)//2)//(a+b))
        return
    elif kind=="allocation":
        fields(p,("sourceRef","targetRef","amount","priority"))
        ident(p["sourceRef"]); ident(p["targetRef"])
        integer(p["amount"],1); integer(p["priority"],0,10000)
        return
    elif kind=="scenario":
        fields(p,("label","baseRevisionRefs","horizonMonths","overrides","assumptions"))
        label(p["label"]); integer(p["horizonMonths"],1,12)
        require(isinstance(p["baseRevisionRefs"],dict) and len(p["baseRevisionRefs"])<=200)
        for ref,rev in p["baseRevisionRefs"].items(): ident(ref); integer(rev,1,2**31-1)
        require(isinstance(p["overrides"],list) and len(p["overrides"])<=200)
        seen=set()
        for item in p["overrides"]:
            fields(item,("targetRef","field","value"))
            ref=ident(item["targetRef"]); require(ref in p["baseRevisionRefs"])
            require(item["field"]=="amountRange" and ref not in seen)
            seen.add(ref); amount_range(item["value"])
        require(isinstance(p["assumptions"],list) and len(p["assumptions"])<=50)
        for note in p["assumptions"]: label(note)
        return
    else:
        raise ValueError("Tipo de planejamento ainda indisponível")
    label(p["label"]); amount_range(p["amountRange"])

def entity(row):
    return dict(id=row[0],kind=row[1],revision=row[2],payload=json.loads(row[3]),archived=bool(row[4]))

def fingerprint(tx, legacy=False):
    fields=("a","date","status","kind","card","account","accountId","operation","cat","name","contact") if legacy else ("a","date","status","kind","card","account","accountId","operation","cat","billId","part","purchaseDate","totalAmount","accountSubtype")
    digest=hashlib.sha256(json.dumps([tx.get(k) for k in fields],sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    return digest if legacy else "v2:"+digest

def state(db):
    return dict(schemaVersion=1,entities=[entity(r) for r in db.execute(
        "SELECT id,kind,revision,payload,archived FROM planning_entity ORDER BY id")],
        links=read_links(db))

def read_links(db):
    result=[]
    for r in db.execute("SELECT id,entity_id,occurrence_id,movement_id,amount,role,status FROM planning_link ORDER BY id"):
        link=dict(zip(("id","entityId","occurrenceId","movementId","amount","role","status"),r))
        evidence=db.execute("SELECT fingerprint FROM planning_link_evidence WHERE id=?",(link["id"],)).fetchone()
        raw=db.execute("SELECT raw FROM movement WHERE id=?",(link["movementId"],)).fetchone()
        if not evidence or not raw or evidence[0]!=fingerprint(json.loads(raw[0]),legacy=not evidence[0].startswith("v2:")):
            link["status"]="review"
        result.append(link)
    return result

def classify(bank_state,web,movement=None):
    # Same pure engine as the UI, no network, no shell, no private data in arguments.
    script = """
const fs=require('node:fs'), path=require('node:path');
const {data,movement}=JSON.parse(fs.readFileSync(0,'utf8'));
const engine=require(path.join(process.argv[1],'engine.js'));
const planning=require(path.join(process.argv[1],'planning.js'));
const view=engine.model(data,data.today.slice(0,7));
const row=movement?view.all.find(x=>x.id===movement):null;
const item=row&&view.installmentByRow.get(row.id);
const group=item&&view.installmentGroupMap.get(item.groupId);
process.stdout.write(JSON.stringify({salary:planning.salaryBasis(data,view),group:group&&!group.ambiguous&&!group.cancelled&&!group.cancelReview?{total:group.totalCost,label:group.person,date:group.purchaseDate||group.firstRealDate,category:row.cat,account:row.account,ids:group.items.filter(i=>i.row).map(i=>i.row.id)}:null,row:row?{ownTransfer:!!row.ownTransfer,ownTransferReview:!!row.ownTransferReview,invalidCard:!!(row.cancelledInstallment||row.cancelReview||row.supersededBy)}:null}));
"""
    try:
        result=subprocess.run(["node","-e",script,str(web)],input=json.dumps(dict(data=bank_state(),movement=movement)),text=True,capture_output=True,timeout=10,check=True)
        return json.loads(result.stdout)
    except (OSError,subprocess.SubprocessError,ValueError):
        raise ValueError("Classificação bancária indisponível") from None

def refresh_imported_totals(db,bank_state,web):
    # Only bank-derived totals may change; never rewrite movement evidence.
    for e in state(db)["entities"]:
        p=e["payload"]
        if e["archived"] or not p.get("purchaseRef"): continue
        try:
            group=classify(bank_state,web,p["purchaseRef"])["group"]
        except ValueError:
            continue
        if not group or group["account"]!=p["cardRef"] or group["date"]!=p["dueDate"]: continue
        total=group["total"]
        if type(total) is not int or not 0<total<=10**13 or total==p["amountRange"]["typical"]: continue
        p["amountRange"]=dict(min=total,typical=total,max=total)
        e["revision"]+=1
        db.execute("UPDATE planning_entity SET revision=?,payload=? WHERE id=?",(e["revision"],json.dumps(p,ensure_ascii=False),e["id"]))
        db.execute("INSERT INTO planning_revision VALUES(?,?,?,?)",(e["id"],e["revision"],json.dumps(e,ensure_ascii=False),datetime.now(timezone.utc).isoformat()))

def action(db,p,bank_state,web, nested=False):
    op=p["op"]
    if op=="planningImportPurchase":
        fields(p,("op","id","movementId","linkId"))
        key=ident(p["id"]); link=ident(p["linkId"]); movement=p["movementId"]
        require(isinstance(movement,str) and 0<len(movement)<=512)
        db.execute("BEGIN IMMEDIATE")
        group=classify(bank_state,web,movement)["group"]
        require(group is not None)
        require(not any(e["payload"].get("purchaseRef") in group["ids"] for e in state(db)["entities"] if not e["archived"]))
        require(not any(db.execute("SELECT 1 FROM planning_link WHERE movement_id=?",(mid,)).fetchone() for mid in group["ids"]))
        raw=db.execute("SELECT raw FROM movement WHERE id=? AND source='pluggy'",(movement,)).fetchone()
        require(raw is not None)
        tx=json.loads(raw[0]); total=integer(group["total"],1)
        payload=dict(label=group["label"][:120],category=group["category"] or "Outros",amountRange=dict(min=total,typical=total,max=total),paymentMethod="card",cardRef=group["account"],dueDate=group["date"],purchaseRef=movement)
        action(db,dict(op="planningSave",id=key,expectedRevision=0,kind="commitment",payload=payload),bank_state,web,True)
        return link_action(db,dict(op="planningLink",id=link,entityId=key,expectedRevision=1,occurrenceId=key+":"+group["date"],movementId=movement,amount=abs(tx["a"]),role="payment"),bank_state,web,True)
    if op=="planningState":
        fields(p,("op",)); db.execute("BEGIN IMMEDIATE"); refresh_imported_totals(db,bank_state,web); return state(db)
    if op=="planningApplyScenario":
        return apply_scenario(db,p)
    if op in ("planningLink","planningUnlink"):
        return link_action(db,p,bank_state,web)
    if op not in ("planningSave","planningArchive"):
        raise ValueError("Operação de planejamento ainda indisponível")
    fields(p,("op","id","expectedRevision","kind","payload") if op=="planningSave" else ("op","id","expectedRevision"))
    key=ident(p["id"]); expected=integer(p["expectedRevision"],0,2**31-2)
    if not nested: db.execute("BEGIN IMMEDIATE")
    old=db.execute("SELECT id,kind,revision,payload,archived FROM planning_entity WHERE id=?",(key,)).fetchone()
    previous=entity(old) if old else None
    if op=="planningSave":
        kind=p["kind"]; payload=p["payload"]; validate(kind,payload)
        if kind=="commitment":
            prior=previous["payload"] if previous else {}
            if prior.get("purchaseRef"): require(payload==prior)
            elif "purchaseRef" in payload: require(nested)
        if kind=="commitment" and "legacyPlanKey" in payload:
            require(db.execute("SELECT 1 FROM settings WHERE id=?",(payload["legacyPlanKey"],)).fetchone() is not None)
        def active(ref, expected_kind):
            row=db.execute("SELECT kind FROM planning_entity WHERE id=? AND archived=0",(ref,)).fetchone()
            require(row is not None and row[0]==expected_kind)
        if kind=="sharedExpense":
            active(payload["commitmentRef"],"commitment")
            for other in state(db)["entities"]:
                if other["id"]!=key and not other["archived"] and other["kind"]==kind:
                    require(other["payload"]["commitmentRef"]!=payload["commitmentRef"])
        if kind=="allocation":
            active(payload["sourceRef"],"income"); active(payload["targetRef"],"commitment")
        if kind=="scenario":
            for ref,rev in payload["baseRevisionRefs"].items():
                row=db.execute("SELECT kind,revision FROM planning_entity WHERE id=? AND archived=0",(ref,)).fetchone()
                require(row is not None and row[0] in ("income","commitment") and row[1]==rev)
        archived=False
        if previous: require(previous["kind"]==kind)
    else:
        require(previous is not None)
        kind=previous["kind"]; payload=previous["payload"]; archived=True
    actual=previous["revision"] if previous else 0
    if previous and actual==expected+1 and previous["payload"]==payload and previous["archived"]==archived:
        return dict(entity=previous)
    if actual!=expected:
        return dict(conflict=True,current=previous)
    require(not previous or not previous["archived"])
    if op=="planningSave" and kind=="sharedExpense" and payload.get("mode")=="proportional":
        basis=payload.get("incomeBasis")
        prior=previous["payload"].get("incomeBasis") if previous else None
        salary=classify(bank_state,web)["salary"]
        if salary is not None:
            require(basis is not None and basis["source"]=="bank" and basis["self"]==salary)
        elif basis and basis["source"]=="bank":
            require(prior is not None and prior["source"]=="bank" and prior["self"]==basis["self"])
        elif prior and prior["source"]=="bank":
            require(False)

    if archived or not previous or previous["payload"]!=payload:
        require(not db.execute("SELECT 1 FROM planning_link WHERE entity_id=?",(key,)).fetchone())
        if kind=="sharedExpense":
            refs={payload["commitmentRef"]}
            if previous: refs.add(previous["payload"]["commitmentRef"])
            for ref in refs:
                links=db.execute("SELECT role FROM planning_link WHERE entity_id=?",(ref,)).fetchall()
                require(not links or (not previous and payload["payerId"]==payload["selfId"] and all(x[0]=="payment" for x in links)))
        if archived and kind in ("income","commitment"):
            for other in state(db)["entities"]:
                if not other["archived"] and other["kind"] in ("sharedExpense","allocation"):
                    require(key not in [other["payload"].get(k) for k in ("commitmentRef","sourceRef","targetRef")])
    revision=actual+1
    raw=json.dumps(payload,ensure_ascii=False,sort_keys=True,allow_nan=False)
    if previous:
        db.execute("UPDATE planning_entity SET revision=?,payload=?,archived=? WHERE id=?",(revision,raw,int(archived),key))
    else:
        db.execute("INSERT INTO planning_entity VALUES(?,?,?,?,?)",(key,kind,revision,raw,int(archived)))
    result=dict(id=key,kind=kind,revision=revision,payload=payload,archived=archived)
    db.execute("INSERT INTO planning_revision VALUES(?,?,?,?)",(key,revision,json.dumps(result,ensure_ascii=False),datetime.now(timezone.utc).isoformat()))
    return dict(entity=result)

def link_action(db,p,bank_state,web,nested=False):
    op=p["op"]
    fields(p,("op","id","entityId","expectedRevision","occurrenceId","movementId","amount","role") if op=="planningLink" else ("op","id","entityId","expectedRevision"))
    key=ident(p["id"]); ref=ident(p["entityId"]); expected=integer(p["expectedRevision"],1,2**31-2)
    if not nested: db.execute("BEGIN IMMEDIATE")
    row=db.execute("SELECT id,kind,revision,payload,archived FROM planning_entity WHERE id=?",(ref,)).fetchone()
    require(row is not None)
    e=entity(row); require(not e["archived"] and e["kind"] in ("income","commitment"))
    if e["revision"]!=expected: return dict(conflict=True,current=e)
    if op=="planningUnlink":
        prior=next((x for x in read_links(db) if x["id"]==key and x["entityId"]==ref),None)
        require(prior is not None)
        db.execute("DELETE FROM planning_link WHERE id=?",(key,))
        db.execute("DELETE FROM planning_link_evidence WHERE id=?",(key,))
        audit=prior
    else:
        amount=integer(p["amount"],1); role=p["role"]
        require(role in (("income",) if e["kind"]=="income" else ("payment","refund")))
        occurrence=p["occurrenceId"]; require(isinstance(occurrence,str) and occurrence.startswith(ref+":"))
        d=occurrence[len(ref)+1:]; day(d)
        share=next((x["payload"] for x in state(db)["entities"] if x["kind"]=="sharedExpense" and not x["archived"] and x["payload"]["commitmentRef"]==ref),None)
        require(role!="refund" or (share and share["payerId"]==share["selfId"]))
        payload=e["payload"]; single=payload.get("expectedDate") or payload.get("dueDate")
        if single: require(d==single)
        else:
            import calendar
            r=payload["recurrence"]; dt=date.fromisoformat(d); start=date.fromisoformat(r["startDate"])
            delta=(dt.year-start.year)*12+dt.month-start.month
            require(dt>=start and delta%r["intervalMonths"]==0 and dt.day==min(r["day"],calendar.monthrange(dt.year,dt.month)[1]))
            require(not r.get("endDate") or d<=r["endDate"])
        require(not payload.get("endDate") or d<=payload["endDate"])
        movement=p["movementId"]; require(isinstance(movement,str) and 0<len(movement)<=512)
        raw=db.execute("SELECT raw,source FROM movement WHERE id=?",(movement,)).fetchone()
        require(raw is not None and raw[1]=="pluggy")
        tx=json.loads(raw[0]); require(tx.get("status")=="confirmado")
        if tx.get("card"):
            require(role=="payment" and payload.get("paymentMethod")=="card" and payload.get("cardRef")==tx.get("account") and (not share or share["payerId"]==share["selfId"]))
            cards=bank_state()["s"].get("bankSnapshot",{}).get("accounts",[])
            require(bool(tx.get("billId")) and any(a.get("card") and a.get("name")==tx.get("account") and any(b.get("id")==tx["billId"] and type(b.get("remaining")) is int and b["remaining"]>=0 for b in a.get("bills",[])) for a in cards))
        elif role=="payment": require(payload.get("paymentMethod")!="card")
        classified=classify(bank_state,web,movement)["row"]
        require(classified is not None and not classified["ownTransfer"] and not classified["ownTransferReview"] and not classified["invalidCard"])
        value=tx.get("a"); require(type(value) is int and (value>0 if role in ("income","refund") else value<0))
        require(tx.get("kind") not in ("Fatura","Estorno","Transferência","Interna","Resgate","Revisar"))
        # Raw transfer classifications are not sufficient to prove external ownership.
        # Explicit own-account hints are rejected here; full pairing is rechecked in JS.
        require(not tx.get("ownTransfer") and not tx.get("ownTransferReview"))
        require(str(tx.get("cat","")).lower() not in ("transferência entre contas","transferências entre contas","transferência própria"))
        used=db.execute("SELECT coalesce(sum(amount),0) FROM planning_link WHERE movement_id=?",(movement,)).fetchone()[0]
        allocated=db.execute("SELECT coalesce(sum(amount),0) FROM planning_link WHERE occurrence_id=? AND role=?",(occurrence,role)).fetchone()[0]
        maximum=payload["amountRange"]["max"]
        if share:
            parts=[]
            for person in share["participants"]:
                quotient,remainder=divmod(maximum*person["weightBps"],10000)
                parts.append([person["id"],quotient,remainder])
            parts.sort(key=lambda x:(-x[2],x[0]))
            for part in parts[:maximum-sum(x[1] for x in parts)]: part[1]+=1
            personal=next(x[1] for x in parts if x[0]==share["selfId"])
            if role=="refund": maximum-=personal
            elif share["payerId"]!=share["selfId"]: maximum=personal
        require(used+amount<=abs(value) and allocated+amount<=maximum)
        db.execute("INSERT INTO planning_link VALUES(?,?,?,?,?,?,?)",(key,ref,occurrence,movement,amount,role,"confirmed"))
        db.execute("INSERT INTO planning_link_evidence VALUES(?,?)",(key,fingerprint(tx)))
        audit=p
    db.execute("INSERT INTO planning_link_history(link_id,operation,payload,created_at) VALUES(?,?,?,?)",(key,op,json.dumps(audit,ensure_ascii=False),datetime.now(timezone.utc).isoformat()))
    e["revision"]+=1
    db.execute("UPDATE planning_entity SET revision=? WHERE id=?",(e["revision"],ref))
    db.execute("INSERT INTO planning_revision VALUES(?,?,?,?)",(ref,e["revision"],json.dumps(e,ensure_ascii=False),datetime.now(timezone.utc).isoformat()))
    return dict(entity=e)

def apply_scenario(db,p):
    fields(p,("op","id","expectedRevision","confirm"))
    require(p["confirm"] is True)
    key=ident(p["id"]); expected=integer(p["expectedRevision"],1,2**31-2)
    db.execute("BEGIN IMMEDIATE")
    entities={e["id"]:e for e in state(db)["entities"] if not e["archived"]}
    scenario=entities.get(key)
    require(scenario is not None and scenario["kind"]=="scenario")
    if scenario["revision"]!=expected: return dict(conflict=True,current=scenario)
    q=scenario["payload"]
    for ref,rev in q["baseRevisionRefs"].items():
        if ref not in entities or entities[ref]["revision"]!=rev: return dict(conflict=True,current=entities.get(ref))
    changed=[]
    for override in q["overrides"]:
        e=entities[override["targetRef"]]
        require(not e["payload"].get("purchaseRef"))
        e["payload"]["amountRange"]=override["value"]
        validate(e["kind"],e["payload"])
        require(not db.execute("SELECT 1 FROM planning_link WHERE entity_id=?",(e["id"],)).fetchone())
        e["revision"]+=1
        db.execute("UPDATE planning_entity SET revision=?,payload=? WHERE id=?",(e["revision"],json.dumps(e["payload"],ensure_ascii=False),e["id"]))
        db.execute("INSERT INTO planning_revision VALUES(?,?,?,?)",(e["id"],e["revision"],json.dumps(e,ensure_ascii=False),datetime.now(timezone.utc).isoformat()))
        changed.append(e)
    return dict(entities=changed)
