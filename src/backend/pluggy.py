"""Leitura explícita. Nenhuma rota de atualização ou movimentação."""

import json, re, http.client
from datetime import datetime
from urllib.parse import urlencode
from app import TZ, cents


def stamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(TZ)


def parse_date(value):
    if not isinstance(value, str):
        return None
    s = value.strip()
    if not s:
        return None
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return s
    try:
        return stamp(s).date().isoformat()
    except Exception:
        return None


def parse_int(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def normalize(account, t):
    card = account["type"] == "CREDIT"
    amount = t["amount"] if t["currencyCode"] == "BRL" else t["amountInAccountCurrency"]
    a = cents(amount) * (-1 if card else 1)
    op = t.get("operationType")
    kind = {
        "PIX": "Pix",
        "PAGAMENTO_FATURA": "Fatura",
        "FOLHA_PAGAMENTO": "Salário",
        "RESGATE_APLIC_FINANCEIRA": "Resgate",
        "TARIFA": "Tarifa",
        "ESTORNO": "Estorno",
        "TARIFA_SERVIÇOS_AVULSOS": "Tarifa",
        "PACOTE_TARIFA_SERVIÇOS": "Tarifa",
        "PAGAMENTO": "Compra" if card and a < 0 else "Revisar",
    }.get(op, "Revisar")
    meta = t.get("creditCardMetadata") or {}
    if not isinstance(meta, dict):
        meta = {}
    part = ""
    inst_num = parse_int(meta.get("installmentNumber"))
    inst_tot = parse_int(meta.get("totalInstallments"))
    if inst_num and inst_tot and 1 <= inst_num <= inst_tot <= 240 and inst_tot > 1:
        part = str(inst_num) + "/" + str(inst_tot)
        if a < 0:
            kind = "Parcela"
    party = (t.get("paymentData") or {}).get("receiver" if a < 0 else "payer") or {}
    name = party.get("name") or (t.get("merchant") or {}).get("name") or ""
    description = t.get("descriptionRaw") or t.get("description") or ""
    label, separator, data = description.partition("|")
    if not card and a < 0 and kind == "Revisar" and re.match(r"^compra no débito(?:[ |]|$)",description,re.I):
        kind = "Compra"
    if not name and separator and (label.strip().casefold(),kind) in {
        ("transferência enviada pelo pix","Pix"),("transferência recebida pelo pix","Pix"),
        ("compra no débito","Compra"),("compra no crédito","Compra")
    }:
        candidate=data.split("|")[0].strip()
        if re.search("[a-zA-ZÀ-ÿ]",candidate) and not re.search(r"@|(?:[0-9][. /-]*){11}|[•*]{3}",candidate):
            name=candidate
    day = t["date"]
    row = dict(
        id="pluggy:" + account["id"] + ":" + t["id"],
        a=a,
        card=card,
        account=(account.get("name") or account["type"]) + " · " + account["id"][-6:],
        kind=kind,
        cat=t.get("category") or "Outros",
        name=name,
        part=part,
        date=day if len(day) == 10 else stamp(day).date().isoformat(),
        status="confirmado" if t["status"] == "POSTED" else "pendente",
        description=t.get("descriptionRaw") or t.get("description"),
        operation=op,
    )
    if not card and account.get("subtype") in ("SAVINGS_ACCOUNT", "CHECKING_ACCOUNT"):
        row["accountSubtype"] = account["subtype"]
    if card and meta:
        purchase_date = parse_date(meta.get("purchaseDate"))
        if purchase_date:
            row["purchaseDate"] = purchase_date
        bill_id = meta.get("billId")
        if isinstance(bill_id, str) and bill_id.strip():
            row["billId"] = bill_id.strip()
        if t.get("currencyCode") == "BRL" and meta.get("totalAmount") is not None:
            try:
                total_cents = abs(cents(meta["totalAmount"]))
            except Exception:
                total_cents = 0
            if total_cents > 0:
                row["totalAmount"] = total_cents
    return row


def request(path, key=None, body=None):
    conn = http.client.HTTPSConnection("api.pluggy.ai", timeout=15)
    try:
        headers = {"Content-Type": "application/json"}
        if key:
            headers["X-API-KEY"] = key
        conn.request(
            "POST" if body else "GET", path, json.dumps(body) if body else None, headers
        )
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError()
        return json.loads(response.read())
    finally:
        conn.close()


def pages(path, key, **params):
    for page in range(1, 1001):
        r = request(path + "?" + urlencode(dict(params, page=page)), key)
        yield from r["results"]
        if page >= r["totalPages"]:
            return
    raise ValueError()


def transactions(key,accountId):
    from urllib.parse import urlsplit, urljoin
    base = "https://api.pluggy.ai/v2/transactions"
    path = "/v2/transactions?" + urlencode({"accountId":accountId})
    seen = set()
    while path not in seen and len(seen)<1000:
        seen.add(path)
        response = request(path,key)
        for t in response["results"]:
            if t["accountId"] != accountId:
                raise ValueError()
            yield t
        link = response["next"]
        if link is None:
            return
        target = urlsplit(urljoin(base,link))
        if (target.scheme,target.netloc,target.path)!=("https","api.pluggy.ai","/v2/transactions") or not target.query:
            raise ValueError()
        path = target.path+"?"+target.query
    raise ValueError()


def contact_id(t, amount, secret):
    import hmac
    party = (t.get("paymentData") or {}).get("receiver" if amount < 0 else "payer") or {}
    doc = party.get("documentNumber") or {}
    value = doc.get("value") if isinstance(doc, dict) else doc
    digits = re.sub(r"[. /-]", "", str(value or ""))
    if not re.fullmatch(r"[0-9]{11}|[0-9]{14}", digits) or len(set(digits)) < 2:
        return None
    return hmac.digest(secret, ("party:" + digits).encode(), "sha256").hex()


def contact_secret(home):
    import os, secrets
    path = home / "contacts.key"
    if not path.exists():
        with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as f:
            f.write(secrets.token_bytes(32))
    key = path.read_bytes()
    if len(key) != 32:
        raise ValueError()
    return key


def bill_summary(account,key):
    from investments import amount
    # Dates in this endpoint are civil dates encoded at midnight UTC.
    bills=[]
    for b in pages("/bills",key,accountId=account["id"]):
        if b.get("totalAmountCurrencyCode","BRL")!="BRL" or b.get("totalAmount") is None:
            continue
        paid=sum(amount(y["amount"]) for y in b.get("payments") or []
                 if y.get("currencyCode","BRL")=="BRL")
        bills.append(dict(id=b["id"],due=b["dueDate"][:10],
                          close=(b.get("billClosingDate") or "")[:10],
                          remaining=max(0,amount(b["totalAmount"])-paid)))
    return sorted(bills,key=lambda b:b["due"])


def fetch(home, previous=None):
    cfg = home / "pluggy.json"
    if cfg.stat().st_mode & 0o077:
        raise ValueError()
    data = json.loads(cfg.read_text())
    key = request("/auth", body={k: data[k] for k in ("clientId", "clientSecret")})[
        "apiKey"
    ]
    secret = contact_secret(home)
    rows = []
    balances = {}
    now = datetime.now(TZ)
    info = ["Consulta local " + now.strftime("%d/%m/%Y %H:%M")]
    if not data["items"]:
        raise ValueError()
    for item in data["items"]:
        if not re.fullmatch("[a-zA-Z0-9-]+", item):
            raise ValueError()
        state = request("/items/" + item, key)
        exp = state.get("consentExpiresAt")
        if (
            (exp and stamp(exp) <= now)
            or state.get("executionStatus") == "USER_AUTHORIZATION_EXPIRED"
            or (state.get("error") or {}).get("code") == "USER_AUTHORIZATION_EXPIRED"
        ):
            raise PermissionError()
        if state["status"] != "UPDATED":
            raise ValueError()
        if exp:
            info.append("consentimento até " + stamp(exp).strftime("%d/%m/%Y %H:%M"))
        last = state.get("lastUpdatedAt")
        info.append("Última atualização na origem " + (stamp(last).strftime("%d/%m/%Y %H:%M") if last else "não informada"))
        for account in pages("/accounts", key, itemId=item):
            if (
                account["type"] not in ("BANK", "CREDIT")
                or account.get("currencyCode") != "BRL"
            ):
                continue
            amount = account.get("balance")
            entry = dict(
                card=account["type"]=="CREDIT",
                name=(account.get("name") or account["type"])+" · "+account["id"][-6:],
                balance=cents(amount) if amount is not None else None)
            if account.get("subtype") == "SAVINGS_ACCOUNT":
                entry["savings"] = True
            if account["type"] == "CREDIT" and isinstance(account.get("creditData"), dict):
                close_date = parse_date(account["creditData"].get("balanceCloseDate"))
                due_date = parse_date(account["creditData"].get("balanceDueDate"))
                if close_date:
                    entry["closeDate"] = close_date
                if due_date:
                    entry["dueDate"] = due_date
            if entry["card"] and previous is not None:
                try:
                    entry["bills"]=bill_summary(account,key)
                except Exception:
                    entry["bills"]=[]
            connector = state.get("connector")
            if isinstance(connector, dict) and isinstance(connector.get("name"), str) and connector["name"].strip():
                bank = connector["name"].strip()
                if re.sub(r"[\W_]+", "", bank.casefold()) not in ("pluggy", "meupluggy"):
                    entry["bank"] = bank
            balances[account["id"]] = entry
            for t in transactions(key, accountId=account["id"]):
                row = normalize(account, t)
                if not row["card"]:
                    row["contact"] = contact_id(t, row["a"], secret)
                rows.append(row)
    if not rows:
        raise ValueError()
    snapshot=dict(asof=now.date().isoformat(),accounts=list(balances.values()))
    if previous is not None:
        from investments import collect
        try:
            snapshot["portfolio"]=collect(data["items"],key,pages,previous,snapshot["asof"])
        except Exception:
            snapshot["portfolio"]=dict(previous,stale=True)
    return rows, " · ".join(info), snapshot
