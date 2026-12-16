import tempfile, unittest, app
from pathlib import Path


class Pluggy(unittest.TestCase):
    def test_pages(self):
        import pluggy
        from unittest.mock import patch

        a = dict(type="CREDIT", id="abc", currencyCode="BRL")
        t = dict(
            id="1",
            amount=15.54,
            currencyCode="BRL",
            operationType="PAGAMENTO",
            date="2026-11-01T02:00:00Z",
            status="PENDING",
        )
        x = pluggy.normalize(a, t)
        self.assertEqual(
            (x["a"], x["date"], x["status"]), (-1554, "2026-10-31", "pendente")
        )
        with patch(
            "pluggy.request",
            side_effect=[
                dict(results=[1], totalPages=2),
                dict(results=[2], totalPages=2),
            ],
        ):
            self.assertEqual(list(pluggy.pages("/transactions", "")), [1, 2])

    def test_expired(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            app.init(tmp)
            app.save([dict(id="keep")], "pluggy")
            with patch("pluggy.fetch", side_effect=PermissionError):
                app.action(dict(op="sync"))
            self.assertIn("vencido", app.settings()["error"])
            self.assertEqual(len(app.action(dict(op="state"))["rows"]), 1)
            app.db.close()

class Cursor(unittest.TestCase):
 def test_next(self):
  import pluggy
  from unittest.mock import patch
  page=dict(results=[dict(accountId="A")],next="?accountId=A&after=x")
  with patch('pluggy.request',side_effect=[page,dict(results=[],next=None)]) as req:
   self.assertEqual(len(list(pluggy.transactions("","A"))),1)
   self.assertEqual(req.call_args.args[0],"/v2/transactions?accountId=A&after=x")
  with patch('pluggy.request',return_value=page):
   with self.assertRaises(ValueError):list(pluggy.transactions("","A"))

class Debit(unittest.TestCase):
 def test_debit(self):
  import pluggy
  a=dict(id='a',type='BANK')
  t=dict(amount=-5,currencyCode='BRL',date='2026-12-15',status='POSTED',id='t',operationType='CARTAO',descriptionRaw='Compra no débito|Loja fictícia|dados')
  r=pluggy.normalize(a,t)
  self.assertEqual((r['kind'],r['name']),('Compra','Loja fictícia'))
  t['descriptionRaw']='Operação sem detalhes'
  self.assertEqual(pluggy.normalize(a,t)['kind'],'Revisar')

class Recebidos(unittest.TestCase):
 def test_nome(self):
  row=dict(id='pluggy:a',a=10,kind='Pix',name='',description='Transferência recebida|Nome fictício')
  self.assertEqual(app.display_row(row)['name'],'Nome fictício')
  self.assertEqual(row['name'],'')
  for change in [dict(a=-1),dict(description='Transferência recebida|123456789'),dict(id='csv:a')]:
   self.assertFalse(app.display_row(dict(row,**change))['name'])
  self.assertEqual(app.display_row(dict(row,name='Original'))['name'],'Original')
