import tempfile, unittest, uuid
import app

class Planning(unittest.TestCase):
    def test_foundation(self):
        with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
            app.init(a)
            app.save([dict(id="synthetic",a=100)],"pluggy")
            app.put("plan:old",dict(name="Luz"))
            app.db.commit()
            app.db.close()
            app.init(a)
            key=str(uuid.uuid4())
            payload=dict(label="Renda",category="variable",certainty="uncertain",amountRange=dict(min=0,typical=100,max=200),expectedDate="2027-01-10")
            req=dict(op="planningSave",id=key,expectedRevision=0,kind="income",payload=payload)
            first=app.action(req)
            self.assertEqual(first["entity"]["revision"],1)
            self.assertEqual(app.action(req),first)
            self.assertTrue(app.action(dict(req,payload=dict(payload,label="Outro")))["conflict"])
            with self.assertRaises(ValueError):
                app.action(dict(req,expectedRevision=1,payload=dict(payload,amountRange=dict(min=0,typical=True,max=200))))
            second=app.action(dict(req,expectedRevision=1,payload=dict(payload,label="Novo")))
            self.assertEqual(second["entity"]["revision"],2)
            app.action(dict(op="planningArchive",id=key,expectedRevision=2))
            self.assertTrue(app.action(dict(op="planningState"))["entities"][0]["archived"])
            self.assertEqual(app.db.execute("SELECT count(*) FROM planning_revision").fetchone()[0],3)
            self.assertEqual(app.action(dict(op="state"))["rows"][0]["a"],100)
            self.assertIn("plan:old",app.settings())
            app.db.close()
            app.init(b)
            self.assertEqual(app.action(dict(op="planningState"))["entities"],[])
            app.db.close()

    def test_shared_and_allocation_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            def save(kind,payload):
                key=str(uuid.uuid4())
                app.action(dict(op="planningSave",id=key,expectedRevision=0,kind=kind,payload=payload))
                return key
            amounts=dict(min=100,typical=100,max=100)
            cost=save("commitment",dict(label="Conta",category="Casa",amountRange=amounts,paymentMethod="cash",dueDate="2027-01-05"))
            income=save("income",dict(label="Extra",category="bonus",amountRange=amounts,certainty="expected",expectedDate="2027-01-01"))
            a,b=str(uuid.uuid4()),str(uuid.uuid4())
            share=dict(commitmentRef=cost,participants=[dict(id=a,label="A",weightBps=3700),dict(id=b,label="B",weightBps=6300)],selfId=a,payerId=b,mode="custom")
            save("sharedExpense",share)
            with self.assertRaises(ValueError): save("sharedExpense",share)
            save("allocation",dict(sourceRef=income,targetRef=cost,amount=100,priority=1))
            with self.assertRaises(ValueError): save("allocation",dict(sourceRef=cost,targetRef=income,amount=100,priority=1))
            self.assertEqual(len(app.action(dict(op="planningState"))["entities"]),4)
            app.db.close()

    def test_link_and_scenario_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            key=str(uuid.uuid4())
            amounts=dict(min=100,typical=100,max=100)
            payload=dict(label="Extra",category="bonus",amountRange=amounts,certainty="expected",expectedDate="2027-01-01")
            app.action(dict(op="planningSave",id=key,expectedRevision=0,kind="income",payload=payload))
            app.save([dict(id="bank",a=100,status="confirmado",kind="Salário",date="2027-01-01")],"pluggy")
            app.db.commit()
            link=dict(op="planningLink",id=str(uuid.uuid4()),entityId=key,expectedRevision=1,occurrenceId=key+":2027-01-01",movementId="bank",amount=60,role="income")
            self.assertEqual(app.action(link)["entity"]["revision"],2)
            with self.assertRaises(ValueError):
                app.action(dict(link,id=str(uuid.uuid4()),expectedRevision=2,amount=50))
            self.assertEqual(app.action(dict(link,id=str(uuid.uuid4()),expectedRevision=2,amount=40))["entity"]["revision"],3)
            scenario=dict(label="Alternativa",baseRevisionRefs={key:3},horizonMonths=2,overrides=[dict(targetRef=key,field="amountRange",value=amounts)],assumptions=[])
            app.action(dict(op="planningSave",id=str(uuid.uuid4()),expectedRevision=0,kind="scenario",payload=scenario))
            app.action(dict(op="planningUnlink",id=link["id"],entityId=key,expectedRevision=3))
            self.assertEqual(len(app.action(dict(op="planningState"))["links"]),1)
            with self.assertRaises(ValueError):
                app.action(dict(op="planningArchive",id=key,expectedRevision=4))
            self.assertEqual(app.action(dict(op="state"))["rows"][0]["a"],100)
            app.db.close()

    def test_evidence_and_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            key=str(uuid.uuid4()); scenario_id=str(uuid.uuid4())
            amounts=dict(min=100,typical=100,max=100)
            payload=dict(label="Extra",category="bonus",amountRange=amounts,certainty="expected",expectedDate="2027-01-01")
            app.action(dict(op="planningSave",id=key,expectedRevision=0,kind="income",payload=payload))
            scenario=dict(label="Alternativa",baseRevisionRefs={key:1},horizonMonths=1,overrides=[dict(targetRef=key,field="amountRange",value=dict(min=200,typical=200,max=200))],assumptions=[])
            app.action(dict(op="planningSave",id=scenario_id,expectedRevision=0,kind="scenario",payload=scenario))
            req=dict(op="planningApplyScenario",id=scenario_id,expectedRevision=1,confirm=True)
            self.assertEqual(app.action(req)["entities"][0]["revision"],2)
            self.assertTrue(app.action(req)["conflict"])
            row=dict(id="bank",a=200,status="confirmado",kind="Salário",date="2027-01-01")
            app.save([row],"pluggy"); app.db.commit()
            link=dict(op="planningLink",id=str(uuid.uuid4()),entityId=key,expectedRevision=2,occurrenceId=key+":2027-01-01",movementId="bank",amount=200,role="income")
            app.action(link)
            self.assertEqual(app.action(dict(op="planningState"))["links"][0]["status"],"confirmed")
            app.save([dict(row,name="Descrição atualizada")],"pluggy"); app.db.commit()
            self.assertEqual(app.action(dict(op="planningState"))["links"][0]["status"],"confirmed")
            app.save([dict(row,a=201)],"pluggy"); app.db.commit()
            self.assertEqual(app.action(dict(op="planningState"))["links"][0]["status"],"review")
            app.db.close()

    def test_bank_salary_provenance_and_transfer(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp, patch.object(app,"today",return_value="2026-12-01"):
            app.init(tmp)
            def save(kind,payload):
                return app.action(dict(op="planningSave",id=str(uuid.uuid4()),expectedRevision=0,kind=kind,payload=payload))["entity"]
            amounts=dict(min=100,typical=100,max=100)
            cost=save("commitment",dict(label="Conta",category="Casa",amountRange=amounts,paymentMethod="cash",dueDate="2026-12-01"))
            app.save([dict(id="salary"+m,a=200000,status="confirmado",kind="Salário",date="2026-"+m+"-05",account="A") for m in ("10","11")],"pluggy")
            app.db.commit()
            a,b=str(uuid.uuid4()),str(uuid.uuid4())
            share=dict(commitmentRef=cost["id"],participants=[dict(id=a,label="A",weightBps=4000),dict(id=b,label="B",weightBps=6000)],selfId=a,payerId=b,mode="proportional",incomeBasis=dict(source="bank",self=200000,other=300000))
            with self.assertRaises(ValueError): save("sharedExpense",dict(share,incomeBasis=dict(source="declared",self=200000,other=300000)))
            with self.assertRaises(ValueError): save("sharedExpense",dict(share,incomeBasis=dict(source="bank",self=400000,other=600000)))
            save("sharedExpense",share)
            inc=save("income",dict(label="Extra",category="other",amountRange=amounts,certainty="expected",expectedDate="2026-12-01"))
            app.save([dict(id="out",a=-100,status="confirmado",kind="Pix",date="2026-12-01",account="A",name="Pessoa"),dict(id="in",a=100,status="confirmado",kind="Pix",date="2026-12-01",account="B",name="Pessoa")],"pluggy")
            app.db.commit()
            with self.assertRaises(ValueError):
                app.action(dict(op="planningLink",id=str(uuid.uuid4()),entityId=inc["id"],expectedRevision=1,occurrenceId=inc["id"]+":2026-12-01",movementId="in",amount=100,role="income"))
            app.db.close()

    def test_legacy_backup_restore(self):
        import sqlite3
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            live=root/"live"
            live.mkdir(mode=0o700)
            db=sqlite3.connect(live/"casa.sqlite")
            db.executescript("CREATE TABLE movement(id text primary key,raw text,source text); CREATE TABLE settings(id text primary key,value text); INSERT INTO movement VALUES('synthetic','{\"id\":\"synthetic\",\"a\":123}','pluggy'); INSERT INTO settings VALUES('nickname:single:synthetic','\"Teste\"');")
            backup=sqlite3.connect(root/"backup.sqlite")
            db.backup(backup)
            backup.close()
            db.close()
            app.init(live)
            self.assertEqual(app.db.execute("SELECT count(*) FROM planning_entity").fetchone()[0],0)
            self.assertEqual(app.db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
            self.assertEqual(app.action(dict(op="state"))["rows"][0]["a"],123)
            app.db.close()
            restored=sqlite3.connect(root/"restored.sqlite")
            with sqlite3.connect(root/"backup.sqlite") as backup:
                backup.backup(restored)
            self.assertEqual(restored.execute("PRAGMA integrity_check").fetchone()[0],"ok")
            self.assertEqual(restored.execute("SELECT id,source FROM movement").fetchone(),("synthetic","pluggy"))
            self.assertEqual(restored.execute("SELECT value FROM settings").fetchone()[0],'"Teste"')
            self.assertIsNone(restored.execute("SELECT name FROM sqlite_master WHERE name='planning_entity'").fetchone())
            restored.close()

    def test_import_purchase(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            try:
                tx=dict(id="pluggy:c:1",a=-10000,card=True,account="Cartao",kind="Parcela",cat="Shopping",name="Loja teste",part="1/3",date="2026-12-01",purchaseDate="2026-12-01",status="confirmado",billId="b")
                with app.db:
                    app.save([tx],"pluggy")
                    app.put("bankSnapshot",dict(asof="2026-12-19",accounts=[dict(name="Cartao",card=True,bills=[dict(id="b",close="2026-12-10",due="2026-12-17",remaining=10000)])]))
                req=dict(op="planningImportPurchase",id=str(uuid.uuid4()),linkId=str(uuid.uuid4()),movementId=tx["id"])
                result=app.action(req)
                self.assertEqual(result["entity"]["payload"]["amountRange"]["typical"],30000)
                self.assertEqual(app.action(dict(op="planningState"))["links"][0]["amount"],10000)
                with self.assertRaises(ValueError):
                    app.action(dict(req,id=str(uuid.uuid4()),linkId=str(uuid.uuid4())))
                self.assertEqual(len(app.action(dict(op="planningState"))["entities"]),1)
                with app.db:
                    app.save([dict(tx,a=-11000)],"pluggy")
                refreshed=app.action(dict(op="planningState"))
                e=refreshed["entities"][0]
                self.assertEqual(e["payload"]["amountRange"]["typical"],33000)
                self.assertEqual(e["revision"],result["entity"]["revision"]+1)
                self.assertEqual(refreshed["links"][0]["status"],"review")
                self.assertEqual(refreshed["links"][0]["amount"],10000)
                self.assertEqual(app.action(dict(op="planningState"))["entities"][0]["revision"],e["revision"])
                app.action(dict(op="planningUnlink",id=req["linkId"],entityId=e["id"],expectedRevision=e["revision"]))
                with self.assertRaises(ValueError):
                    app.action(dict(op="planningSave",id=e["id"],expectedRevision=e["revision"]+1,kind="commitment",payload=dict(e["payload"],amountRange=dict(min=1,typical=1,max=1))))
                with self.assertRaises(ValueError):
                    app.action(dict(req,id=str(uuid.uuid4()),linkId=str(uuid.uuid4())))
            finally: app.db.close()

    def test_reconciliation_fingerprint(self):
        import planning
        row=dict(a=-100,card=True,billId="b",part="1/3",name="Loja")
        self.assertEqual(planning.fingerprint(row),planning.fingerprint(dict(row,name="Loja atualizada")))
        for key,value in (("billId","c"),("part","2/3"),("a",-101),("status","pendente")):
            self.assertNotEqual(planning.fingerprint(row),planning.fingerprint(dict(row,**{key:value})))

    def test_house_split_setting_validation_and_persistence(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            try:
                valid=dict(
                    mode="proportional",
                    selfBps=4200,
                    payer="self",
                    otherLabel="Parceiro",
                    otherIncome=500000,
                    selfIncomeEstimate=None,
                    overrides={"cat:electricity":dict(included=True,mode="full",payer="self")},
                    extraItems=[dict(id="rent1",label="Aluguel",amount=180000,mode="already_partial",payer="other")],
                )
                app.action(dict(op="set",values={"split:house":valid}))
                state=app.action(dict(op="state"))
                self.assertEqual(state["s"]["split:house"]["mode"],"proportional")
                self.assertEqual(state["s"]["split:house"]["selfBps"],4200)
                self.assertEqual(state["s"]["split:house"]["extraItems"][0]["mode"],"already_partial")
                # Reject invalid payloads
                for bad in (
                    dict(valid,mode="invalid"),
                    dict(valid,selfBps=10001),
                    dict(valid,otherIncome=-100),
                    dict(valid,extra="unexpected_field"),
                    dict(valid,overrides={"k":dict(mode="bad_mode")}),
                    dict(valid,overrides={"badkey":dict(included=True)}),
                    dict(valid,otherLabel=" " * 61),
                ):
                    with self.assertRaises(ValueError):
                        app.action(dict(op="set",values={"split:house":bad}))
                # Reject arbitrary split:* keys even with None value
                with self.assertRaises(ValueError):
                    app.action(dict(op="set",values={"split:arbitrary":None}))
                # Clear persisted rule
                app.action(dict(op="set",values={"split:house":None}))
                self.assertIsNone(app.action(dict(op="state"))["s"].get("split:house"))
            finally:
                app.db.close()

    def test_income_rules_validation_and_persistence(self):
        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            try:
                valid=dict(mode="variable",sources={"src:family-help":"help","src:client-a":"recurring"})
                app.action(dict(op="set",values={"income:rules":valid}))
                state=app.action(dict(op="state"))
                self.assertEqual(state["s"]["income:rules"]["mode"],"variable")
                self.assertEqual(state["s"]["income:rules"]["sources"]["src:family-help"],"help")
                for bad in (
                    "variable",
                    dict(mode="bad_mode"),
                    dict(mode="auto",extra=1),
                    dict(mode="auto",sources=[]),
                    dict(mode="auto",sources={"no-prefix":"help"}),
                    dict(mode="auto",sources={"src:x":"unknown_tag"}),
                    dict(mode="auto",sources={f"src:k{i}":"help" for i in range(51)}),
                ):
                    with self.assertRaises(ValueError):
                        app.action(dict(op="set",values={"income:rules":bad}))
                with self.assertRaises(ValueError):
                    app.action(dict(op="set",values={"income:other":None}))
                app.action(dict(op="set",values={"income:rules":None}))
                self.assertIsNone(app.action(dict(op="state"))["s"].get("income:rules"))
            finally:
                app.db.close()
