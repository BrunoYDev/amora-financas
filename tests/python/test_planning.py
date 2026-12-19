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
