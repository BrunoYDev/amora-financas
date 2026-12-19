import automation, planning, time, fcntl, hmac
from http.cookies import SimpleCookie
scheduler = None
push_key = None
import os, sqlite3, json, secrets, sys, re
from pathlib import Path
from datetime import date, datetime
from zoneinfo import ZoneInfo
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = Path(__file__).resolve().parent
WEB = (ROOT.parent / "frontend") if (ROOT.parent / "frontend" / "index.html").exists() else ROOT
TZ = ZoneInfo("America/Sao_Paulo")


def today():
    return datetime.now(TZ).date().isoformat()


def init(folder):
    global db, key, home
    home = Path(folder).expanduser().resolve()
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    if home.stat().st_mode & 0o077:
        raise ValueError("Use diretório privado, modo 700")
    auth = home / "access"
    if not auth.exists():
        auth.write_text(secrets.token_urlsafe(32))
    key = auth.read_text().strip()
    if len(key) < 32:
        raise ValueError("Chave inválida")
    db = sqlite3.connect(home / "casa.sqlite")
    db.executescript("""
    create table if not exists movement(id text primary key,raw text,source text);
    create table if not exists settings(id text primary key,value text);
    """)

    planning.migrate(db)


def put(k, v):
    db.execute("replace into settings values(?,?)", (k, json.dumps(v)))


def settings():
    return {k: json.loads(v) for k, v in db.execute("select * from settings")}


def save(rows, source):
    for row in rows:
        if source == "pluggy" and not row.get("contact"):
            prior = db.execute("select raw from movement where id=?", (row["id"],)).fetchone()
            if prior and (contact := json.loads(prior[0]).get("contact")):
                row["contact"] = contact
        db.execute(
            "replace into movement values(?,?,?)", (row["id"], json.dumps(row), source)
        )


def cents(s):
    s = str(s).replace("R$", "").replace(" ", "").strip()
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    n = Decimal(s) * 100
    if abs(n) > 10**13 or n != int(n):
        raise ValueError()
    return int(n)


def demo():
    m = today()[:7]
    rows = []
    for i, (name, a, kind, cat, card) in enumerate(
        [
            ("Estúdio Ipê", 520000, "Salário", "Trabalho", 0),
            ("Moradia", -145000, "Pix", "Casa", 0),
            ("Mercado da Vila", -48530, "Compra", "Mercado", 1),
            ("Café Aurora", -3800, "Compra", "Delivery", 1),
            ("Clínica veterinária", -35000, "Pix", "Pets", 0),
            ("Fatura anterior", -62000, "Fatura", "Outros", 0),
            ("Café Aurora", -6200, "Compra", "Delivery", 1),
            ("Livraria", -8000, "Parcela", "Lazer", 1),
            ("Transporte local", -3900, "Pix", "Transporte", 0),
            ("Mercado da Vila", -7900, "Compra", "Mercado", 0),
        ]
    ):
        rows.append(
            dict(
                id=str(i),
                name=name,
                a=a,
                kind=kind,
                cat=cat,
                card=bool(card),
                account="Roxo" if card else "Principal",
                date=m + "-01",
                status="pendente" if i == 8 else "confirmado",
                part="1/3" if i == 7 else "",
            )
        )
    save(rows, "demo")
    for k, v in {
        "demo": True,
        "edit:4": {"extra": True, "note": "Consulta do veterinário"},
        "goal:" + m: {"min": 20000, "ideal": 50000},
        "limit:Delivery:" + m: 18000,
        "cash:"
        + m: {
            "balance": 265100,
            "bill": 66530,
            "saved": 10000,
            "reserve": 0,
            "expected": 0,
            "asof": today(),
        },
    }.items():
        put(k, v)
    for i, (name, cat, lo, hi, d) in enumerate(
        [
            ("Ração", "Pets", 16000, 16000, 18),
            ("Luz", "Casa", 9000, 15000, 22),
            ("Água", "Casa", 6500, 9000, 25),
        ]
    ):
        put("plan:" + str(i), dict(name=name, cat=cat, lo=lo, hi=hi, day=d, start=m))


def display_row(row):
    """Enrich a copy without changing imported data or manual corrections."""
    if (row.get("name") or row.get("kind") != "Pix" or row["a"] <= 0
            or not row["id"].startswith("pluggy:")):
        return row
    label, sep, name = (row.get("description") or "").partition("|")
    name = name.strip()
    if (sep and label.strip().casefold() == "transferência recebida"
            and 2 <= len(name) <= 120 and any(c.isalpha() for c in name)
            and not re.search(r"[@|*•0-9]",name)
            and name.casefold() not in {"não informado","não identificada","não identificado","pix"}):
        return dict(row, name=name, nameFromDescription=True)
    return row


def is_demo():
    return home.name == "demo" or (home.name == "private" and home.parent.name == "demo")


def validate_split(v):
    if not isinstance(v, dict):
        raise ValueError()
    allowed = {"mode", "selfBps", "otherLabel", "otherIncome", "selfIncomeEstimate", "payer", "overrides", "extraItems"}
    if not set(v) <= allowed:
        raise ValueError()
    if v.get("mode") not in ("equal", "proportional", "custom"):
        raise ValueError()
    bps = v.get("selfBps")
    if type(bps) is not int or not 0 <= bps <= 10000:
        raise ValueError()
    label = v.get("otherLabel", "Outra pessoa")
    if not isinstance(label, str) or len(label) > 60 or not 1 <= len(label.strip()) <= 60:
        raise ValueError()
    for field in ("otherIncome", "selfIncomeEstimate"):
        amt = v.get(field)
        if amt is not None and (type(amt) is not int or not 0 <= amt <= 10**13):
            raise ValueError()
    if v.get("payer", "self") not in ("self", "other", "already_partial"):
        raise ValueError()
    overrides = v.get("overrides", {})
    if not isinstance(overrides, dict) or len(overrides) > 80:
        raise ValueError()
    for key, item in overrides.items():
        if not isinstance(key, str) or not 1 <= len(key) <= 120 or not key.startswith(("cat:", "deb:", "extra:")) or not isinstance(item, dict):
            raise ValueError()
        if not set(item) <= {"included", "mode", "payer", "selfBps", "fullAmount"}:
            raise ValueError()
        if "included" in item and type(item["included"]) is not bool:
            raise ValueError()
        if "mode" in item and item["mode"] not in ("full", "already_partial"):
            raise ValueError()
        if "payer" in item and item["payer"] not in ("self", "other", "already_partial"):
            raise ValueError()
        if "selfBps" in item and item["selfBps"] is not None and (type(item["selfBps"]) is not int or not 0 <= item["selfBps"] <= 10000):
            raise ValueError()
        if "fullAmount" in item and item["fullAmount"] is not None and (type(item["fullAmount"]) is not int or not 0 <= item["fullAmount"] <= 10**13):
            raise ValueError()
    extra = v.get("extraItems", [])
    if not isinstance(extra, list) or len(extra) > 30:
        raise ValueError()
    seen_ids = set()
    for item in extra:
        if not isinstance(item, dict) or not set(item) <= {"id", "label", "amount", "mode", "payer", "selfBps", "fullAmount"}:
            raise ValueError()
        if not isinstance(item.get("id"), str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", item["id"]) or item["id"] in seen_ids:
            raise ValueError()
        seen_ids.add(item["id"])
        if not isinstance(item.get("label"), str) or len(item["label"]) > 80 or not 1 <= len(item["label"].strip()) <= 80:
            raise ValueError()
        if type(item.get("amount")) is not int or not 1 <= item["amount"] <= 10**13:
            raise ValueError()
        if item.get("mode", "full") not in ("full", "already_partial"):
            raise ValueError()
        if item.get("payer", "self") not in ("self", "other", "already_partial"):
            raise ValueError()
        if "selfBps" in item and item["selfBps"] is not None and (type(item["selfBps"]) is not int or not 0 <= item["selfBps"] <= 10000):
            raise ValueError()
        if "fullAmount" in item and item["fullAmount"] is not None and (type(item["fullAmount"]) is not int or not 0 <= item["fullAmount"] <= 10**13):
            raise ValueError()


def validate_income_rules(v):
    if not isinstance(v, dict):
        raise ValueError()
    if not set(v) <= {"mode", "sources"}:
        raise ValueError()
    if v.get("mode", "auto") not in ("auto", "fixed", "variable"):
        raise ValueError()
    sources = v.get("sources", {})
    if not isinstance(sources, dict) or len(sources) > 50:
        raise ValueError()
    for key, tag in sources.items():
        if not isinstance(key, str) or not 1 <= len(key) <= 120 or not key.startswith("src:"):
            raise ValueError()
        if tag not in ("salary", "recurring", "help"):
            raise ValueError()


def validate_choice(prefix,suffix,v):
    if prefix not in ("fund","bucket","split","income"):
        raise ValueError()
    if len(suffix)>200:
        raise ValueError()
    if prefix=="split" and suffix!="house":
        raise ValueError()
    if prefix=="income" and suffix!="rules":
        raise ValueError()
    if prefix=="bucket" and not re.fullmatch("[a-f0-9]{24}",suffix):
        raise ValueError()
    if v is None:
        return
    if prefix=="split":
        validate_split(v)
    elif prefix=="income":
        validate_income_rules(v)
    elif prefix=="bucket":
        if not isinstance(v,str) or not 1<=len(v.strip())<=48:
            raise ValueError()
    elif prefix=="fund":
        if (not isinstance(v,dict) or set(v)!={"payment"}
                or not isinstance(v["payment"],str) or len(v["payment"])>200):
            raise ValueError()


def bank_state():
    sandbox = is_demo()
    source = "demo" if sandbox else "pluggy"
    config = {k:v for k,v in settings().items()
              if k.split(":")[0] in {"fund","bucket","split","income","nickname","goal","override","limit","cap","plan","occ","sync","error","bankSnapshot","checked","attempt","delta"}
              or (sandbox and k.split(":")[0] in {"demo","edit","cash"})}
    return dict(allowDemo=sandbox, today=today(), pushKey=push_key, s=config,
        rows=[dict(display_row(json.loads(raw)),source=source)
              for raw, in db.execute("select raw from movement where source=?", (source,))])

def action(p):
    op = p["op"]
    if scheduler and op in ("sync","wake","progress","subscribe","testPush"):
        if op=="testPush":
            url=automation.endpoint(p["endpoint"])
            if not push_key or not db.execute("select 1 from subscriptions where endpoint=?",(url,)).fetchone():
                raise ValueError()
            return dict(accepted=automation.test_push(home,url))
        if op=="subscribe":
            if not push_key: raise ValueError()
            with db:return automation.subscribe(db,p["endpoint"])
        ticket=scheduler.start(manual=op=="sync") if op in ("sync","wake") else None
        running=scheduler.running()
        state=settings()
        return dict(running=running,ticket=ticket,manual=state.get("manualResult"),checked=state.get("checked",0),attempt=state.get("attempt",0),
                    error=bool(state.get("error")),configured=scheduler.configured())
    with db:
        if op.startswith("planning"):
            return planning.action(db,p,bank_state,WEB)
        if op == "state":
            return bank_state()
        if op == "demo":
            if not is_demo() or settings() or db.execute("select 1 from movement").fetchone():
                raise ValueError()
            demo()
        elif op == "set":
            for k,v in p["values"].items():
                prefix,sep,suffix = k.partition(":")
                if not sep or not suffix or prefix not in {"fund","bucket","split","income","nickname","goal","override","limit","cap","plan","occ"}:
                    raise ValueError("Somente planejamento e apelidos")
                if prefix in ("fund","bucket","split","income"):
                    validate_choice(prefix,suffix,v)
                if prefix=="nickname" and v is not None and (not isinstance(v,str) or len(v)>70):
                    raise ValueError()
                if prefix in ("plan","occ"):
                    if not isinstance(v,dict) or set(v)-{"start","name","cat","day","lo","hi","skip","link"}:
                        raise ValueError()
                    if v.get("link") and not db.execute("select 1 from movement where id=? and source=?",
                         (v["link"],"demo" if home.name=="demo" else "pluggy")).fetchone():
                        raise ValueError()
                put(k,v)
        elif op == "sync":
            if is_demo() or settings().get("demo"):
                raise ValueError()
            try:
                from pluggy import fetch

                rows, info, snapshot = fetch(home, settings().get("bankSnapshot",{}).get("portfolio",{}))
            except PermissionError:
                put(
                    "error",
                    "Acesso ao banco vencido ou negado. Confira a autorização no Meu Pluggy.",
                )
            except TimeoutError:
                put("error", "O banco demorou para responder. Tente de novo em alguns minutos.")
            except ConnectionError:
                put("error", "A conexão com o banco falhou. Tente novamente em alguns minutos.")
            except Exception:
                put("error", "Não foi possível confirmar os dados do banco. Tente novamente mais tarde.")
            else:
                changes=automation.delta(db,rows,snapshot,settings().get("bankSnapshot"))
                put("delta",changes)
                put("checked",int(time.time()))
                save(rows, "pluggy")
                put("bankSnapshot",snapshot)
                put("sync", info)
                put("error", "")
        else:
            raise ValueError()
    return {}


# A cookie can cross ports on one host. Require an independent per-origin
# browser secret as well. Persist only the verifier, never the access key.
SESSION_AGE = 180 * 86400

def authorize(headers, origin, now):
    secure = origin.startswith("https://")
    name = ("__Host-" if secure else "") + "amora_" + str(port)
    suffix = "; HttpOnly; SameSite=Strict; Path=/" + ("; Secure" if secure else "")
    device = headers.get("X-Amora-Device", "")
    bearer = headers.get("Authorization", "")
    master = secrets.compare_digest(bearer.encode(), ("Bearer " + key).encode())
    if not re.fullmatch(r"[0-9a-f]{64}", device):
        return master, None, None
    cookies = SimpleCookie()
    cookies.load(headers.get("Cookie", ""))
    token = cookies[name].value if name in cookies else ""
    if master:
        token = secrets.token_urlsafe(32)
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}",token):
        return False,None,None
    ident = hmac.digest(key.encode(), f"{origin}|{device}|{token}".encode(), "sha256")
    with sessions:
        sessions.execute("delete from login where expires<=?",(now,))
        found = sessions.execute("select expires from login where id=?", (ident,)).fetchone()
        if not master and not found:
            return False,None,None
        if master or found[0]-now <= SESSION_AGE-86400:
            sessions.execute("replace into login values (?,?)",(ident,now+SESSION_AGE))
            cookie=f"{name}={token}; Max-Age={SESSION_AGE}"+suffix
        else:
            cookie=None
    return True,ident,cookie


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, mime, status=200):
        self.send_response(status)
        if getattr(self, "new_cookie", None):
            self.send_header("Set-Cookie", self.new_cookie)
        self.send_header("Content-Type", mime if mime == "image/png" else mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.partition("?")[0]
        if path == "/manifest.webmanifest":
            name = {8765:"Amora Demo",8766:"Amora",8767:"Amora Pessoal"}.get(port,"Amora")
            manifest = dict(id="/", start_url="/", scope="/", display="standalone",
                name=name+" • Finanças", short_name=name, lang="pt-BR",
                description="Acompanhe seus gastos, contas e metas de economia.",
                background_color="#f5f2fa", theme_color="#6400a8",categories=["finance"],
                related_applications=[dict(platform="webapp",url="/manifest.webmanifest")],
                icons=[dict(src=f"/amora-glass-{size}.png",sizes=f"{size}x{size}",type="image/png",
                    purpose="any maskable") for size in (192,512)])
            return self.send(json.dumps(manifest).encode(),"application/manifest+json")
        if path in ("/amora-192.png","/amora-512.png","/amora-glass-192.png","/amora-glass-512.png","/amora-badge.png"):
            return self.send((WEB/"assets"/path[1:].replace("amora-glass-","amora-")).read_bytes(),"image/png")
        if path not in ("/", "/style.css", "/ui.js", "/engine.js", "/planning.js", "/pwa.js", "/sw.js"):
            return self.send_error(404)
        self.send(
            (WEB / ("index.html" if path == "/" else path[1:])).read_bytes(),
            (
                "text/html"
                if path == "/"
                else "text/css" if path.endswith("css") else "text/javascript"
            ),
        )

    def do_POST(self):
        host = self.headers.get("Host")
        allowed = {"http://localhost:" + str(port), "http://127.0.0.1:" + str(port)}
        remote = os.environ.get("AMORA_HOST")
        if remote:
            allowed.add("https://" + remote)
        origin = self.headers.get("Origin", "")
        if (
            self.path != "/api"
            or origin not in allowed
            or host != origin.split("://", 1)[1]
        ):
            return self.send(b"{}", "application/json", 403)
        try:
            valid,ident,self.new_cookie=authorize(self.headers,origin,int(time.time()))
            if not valid:
                return self.send(b'{"error":"auth"}',"application/json",401 if self.headers.get("X-Amora-Device") else 403)
            n = int(self.headers["Content-Length"])
            if not 0 < n <= 3000000:
                raise ValueError()
            payload = json.loads(self.rfile.read(n))
            if payload.get("op")=="logout" and ident:
                with sessions:
                    sessions.execute("delete from login where id=?", (ident,))
                secure=origin.startswith("https://")
                name=("__Host-" if secure else "")+"amora_"+str(port)
                self.new_cookie=name+"=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/"+("; Secure" if secure else "")
                data={}
            else:
                data=action(payload)
        except Exception:
            return self.send(b"{}", "application/json", 400)
        self.send(json.dumps(data).encode(), "application/json")


if __name__ == "__main__":
    os.umask(0o077)
    init(sys.argv[1])
    if sys.argv[2] == "refresh":
        with (home/"refresh.lock").open("a") as lock:
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:sys.exit(0)
            with db:put("attempt",int(time.time()))
            try:
                action(dict(op="sync"))
            except Exception:
                with db:put("error","Falha ao atualizar. O histórico anterior foi preservado.")
            state=settings()
            changed=any(state.get("delta",{}).values())
            if len(sys.argv)>3 and sys.argv[3]:
                with db:
                    put("manualResult",dict(ticket=sys.argv[3],error=state.get("error",""),changed=changed))
            if not state.get("error") and changed:
                automation.deliver(db,home)
    elif sys.argv[2] == "backup":
        with sqlite3.connect(
            home / ("backup-" + datetime.now(TZ).strftime("%Y%m%d-%H%M%S") + ".sqlite")
        ) as out:
            db.backup(out)
    else:
        port = int(sys.argv[2])
        sessions=sqlite3.connect(home/"sessions.sqlite")
        sessions.execute("create table if not exists login(id blob primary key, expires integer not null)")
        if not is_demo():
            scheduler=automation.Schedule(home,settings)
            push_key=automation.setup(db,home)

        class Server(HTTPServer):
            def service_actions(self):
                if scheduler:scheduler.tick()

            def get_request(self):
                sock, addr = super().get_request()
                sock.settimeout(10)
                return sock, addr

        Server(("127.0.0.1", port), Handler).serve_forever()
