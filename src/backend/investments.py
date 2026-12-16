"""Read-only investment summary. No account numbers, owner data or credentials in output."""
import hashlib
import re
from decimal import Decimal
from datetime import date


def amount(n):
    if n is None:
        return None
    value = Decimal(str(n))
    if not value.is_finite() or abs(value)>10**11:
        raise ValueError()
    return int(round(value*100))


def day(raw):
    return date.fromisoformat(str(raw)[:10]).isoformat()


def summarize(x, events):
    issuer = str(x.get("issuer") or "Banco não informado")[:90]
    bank = "Nubank" if re.match(r"nu (financeira|pagamentos|invest)",issuer,re.I) else issuer
    if "santander" in issuer.lower():
        bank = "Santander"
    active = x.get("status") != "TOTAL_WITHDRAWAL"
    start = day(x["purchaseDate"]) if x.get("purchaseDate") else None
    lot = dict(name=str(x.get("name") or "Aplicação")[:90],bank=bank,
               balance=amount(x.get("balance")) if active else 0,
               profit=amount(x.get("amountProfit")),start=start,active=active,events=events)
    if lot["profit"] is None and active and start and lot["balance"] is not None:
        # Only infer a gain for untouched principal with verified purchases.
        if (events and all(e["type"]=="BUY" for e in events)
                and min(e["date"] for e in events)==start
                and sum(e["a"] for e in events)==amount(x.get("amountOriginal"))
                and amount(x.get("amountOriginal"))>0):
            lot.update(profit=lot["balance"]-amount(x["amountOriginal"]),estimate=True)
    subtype=str(x.get("subtype") or "").upper()
    lot["product"]=subtype if subtype in ("CDB","RDB","LCI","LCA") else ""
    if not lot["product"] and re.search(r"\bCDB\b",lot["name"],re.I):
        lot["product"]="CDB"
    if re.search(r"\bcaixinha\b",lot["name"],re.I):
        lot["product"]="Caixinha"
    return lot


def identify(item,x,lot,tag):
    # A subscription can contain many lots. A rate identifies a series, not a named pocket.
    import json
    rate=x.get("rate")
    index=str(x.get("rateType") or "").upper()
    numeric=type(rate) in (int,float) and Decimal(str(rate)).is_finite()
    if numeric and index=="CDI":
        lot["rateLabel"]=f"{rate:g}% do CDI".replace(".",",")
    parts=[item,lot["bank"],lot["product"],lot["name"],index,
           str(Decimal(str(rate)).normalize()) if numeric else None,
           x.get("ratePeriodicity"),x.get("fixedAnnualRate"),x.get("indexerAdditionalInfo")]
    # Without any series information avoid merging unrelated anonymous lots.
    if not numeric and not lot.get("product")=="Caixinha":
        parts.append(tag)
    raw=json.dumps(parts,sort_keys=True,ensure_ascii=False)
    lot["series"]=hashlib.sha256(("series:"+raw).encode()).hexdigest()[:24]


def collect(items, key, pages, previous, today, budget=10):
    old = previous.get("lots",{})
    lots = {}
    for item in items:
        for x in pages("/investments",key,itemId=item):
            if x.get("currencyCode")!="BRL":
                continue
            uid=x["id"]
            if not re.fullmatch(r"[a-zA-Z0-9-]+",uid):
                continue
            tag=hashlib.sha256((item+":"+uid).encode()).hexdigest()[:24]
            lots[tag]=(uid,x,item)
    result={}
    for tag,(uid,x,item) in sorted(lots.items(),key=lambda pair:old.get(pair[0],{}).get("checked","")):
        prior=old.get(tag,{})
        events=prior.get("events")
        checked=prior.get("checked","")
        needs_update = (events is None or prior.get("active",True) and
                        (checked!=today or prior.get("balance")!=amount(x.get("balance"))
                         or x.get("status")=="TOTAL_WITHDRAWAL"))
        if needs_update:
            events=None
        if budget and needs_update:
            budget-=1
            try:
                events=[dict(type=e["type"],date=day(e.get("tradeDate") or e["date"]),
                             a=abs(amount(e["amount"])))
                        for e in pages("/investments/"+uid+"/transactions",key)]
                checked=today
            except Exception:
                pass
        lot=summarize(x,events)
        identify(item,x,lot,tag)
        history=dict(prior.get("history",{}))
        if lot["balance"] is not None:
            history[today[:7]]=dict(day=today,balance=lot["balance"])
        lot.update(history={k:history[k] for k in sorted(history)[-14:]},
                   checked=checked if events is not None else "")
        result[tag]=lot
    return dict(asof=today,lots=result)
