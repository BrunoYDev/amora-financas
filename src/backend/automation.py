"""Local scheduler, isolated worker and minimal push delivery."""
import secrets, json, time, subprocess, sys, re
from pathlib import Path
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent
INTERVAL=21600
HOSTS={"fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"}
def endpoint(value):
    url=urlsplit(value)
    if (url.scheme!='https' or url.netloc not in HOSTS or len(value)>4096
        or not url.path.startswith('/') or len(url.path)<10 or url.fragment
        or not value.isascii() or re.search(r'[\s\\]',value)):
        raise ValueError()
    return value

def node(home, targets=None):
    args=["node",str(ROOT/"notify.cjs"),str(home)]
    if targets is not None: args.append("send")
    result=subprocess.run(args,input=json.dumps(targets),text=True,capture_output=True,
                          timeout=20,check=True)
    return json.loads(result.stdout) if targets is not None else []

def setup(db,home):
    db.execute("create table if not exists subscriptions(endpoint text primary key, status integer default 0)")
    if not (home/'push-public').exists() or not (home/'push-private.pem').exists():
        try:node(home)
        except Exception:return None
    return (home/'push-public').read_text().strip()

def subscribe(db,value):
    url=endpoint(value)
    exists=db.execute('select status from subscriptions where endpoint=?',(url,)).fetchone()
    if not exists:
        if db.execute('select count(*) from subscriptions').fetchone()[0]>=12:
            raise ValueError()
        db.execute('insert into subscriptions(endpoint) values (?)',(url,))
    return dict(status=exists[0] if exists else 0)

_last_test = 0
def test_push(home,url):
    global _last_test
    if time.time()-_last_test < 30:return False
    _last_test=time.time()
    import threading
    def run():
        import sqlite3
        try:code=node(home,[url])[0] or -1
        except Exception:code=-1
        db=sqlite3.connect(home/"casa.sqlite")
        try:
            with db:
                db.execute("update subscriptions set status=? where endpoint=?", (code,url))
        finally:db.close()
    threading.Thread(target=run,daemon=True).start()
    return True

def deliver(db,home):
    urls=[r[0] for r in db.execute('select endpoint from subscriptions')]
    if not urls:return
    try: codes=node(home,urls)
    except Exception:codes=[-1]*len(urls)
    with db:
        for url,code in zip(urls,codes):
            if code in (404,410):
                db.execute('delete from subscriptions where endpoint=?',(url,))
            else:
                db.execute('update subscriptions set status=? where endpoint=?',(code or -1,url))

def delta(db,rows,snapshot,previous):
    old={k:json.loads(raw) for k,raw in db.execute("select id,raw from movement where source='pluggy'")}
    fields=("date","a","status","kind","cat","part","operation","description","name")
    new={r['id']:r for r in rows}
    added=len(new.keys()-old.keys())
    revised=sum(any(old[k].get(f)!=new[k].get(f) for f in fields)
                for k in old.keys() & new.keys())
    def balances(s):
        return sorted((a['name'],a['card'],str(a['balance'])) for a in s.get('accounts',[]))
    changed=bool(previous) and balances(previous)!=balances(snapshot)
    return dict(new=added,updated=revised,balance=changed)

def due(state,now):
    return now-state.get("checked",0)>=INTERVAL and now-state.get("attempt",0)>=900

class Schedule:
    def __init__(self,home,settings):
        self.home=home
        self.settings=settings
        self.job=None
        self.again=0
    def running(self):
        if self.job is None:return False
        if self.job.poll() is not None:
            self.job=None
            return False
        return True
    def configured(self):
        return (self.home/'pluggy.json').is_file()
    def start(self,manual=False):
        if self.running() or not self.configured():return
        if not manual and not due(self.settings(),time.time()):return
        ticket=secrets.token_hex(12) if manual else ""
        self.job=subprocess.Popen([sys.executable,"-B",str(ROOT/"app.py"),str(self.home),"refresh",ticket],
            stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        return ticket
    def tick(self):
        if time.monotonic()>=self.again:
            self.again=time.monotonic()+60
            try:self.start()
            except Exception:pass
