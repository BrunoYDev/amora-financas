import unittest
from investments import collect
from app import validate_choice

class Portfolio(unittest.TestCase):
    def test_lots(self):
        lot=dict(currencyCode="BRL",issuer="Banco",name="Reserva",balance=12.51,
                 amountOriginal=12,purchaseDate="2026-02-01",owner="private")
        def pages(path,key,**params):
            if path=="/investments":
                return [dict(lot,id="a"),dict(lot,id="b",amountProfit=1)]
            return [dict(type="BUY",date="2026-02-01",amount=12)]
        result=collect(["fake"],None,pages,{},"2026-02-02")
        self.assertNotIn("private",str(result))
        self.assertEqual(sorted(x["profit"] for x in result["lots"].values()),[51,100])
        missing=collect(["fake"],None,pages,{},"2026-02-02",0)
        self.assertIn(None,[x["profit"] for x in missing["lots"].values()])
    def test_invalid(self):
        for k,s,v in [("fund","x",dict(amount=-1,payment="y")),("bucket","a"*24," "*2),
                      ("outlook","2026-13",dict(bill=1,other=2,income=3))]:
            with self.assertRaises(ValueError):
                validate_choice(k,s,v)
    def test_invoice(self):
        import pluggy
        from unittest.mock import patch
        bill=dict(id="bill",dueDate="2027-02-01T00:00:00Z",billClosingDate="2027-01-24",
                  totalAmount=16.60000000000001,payments=[dict(amount=10),dict(amount=1.60)])
        with patch.object(pluggy,"pages",return_value=[bill]):
            self.assertEqual(pluggy.bill_summary({"id":"card"},"fake")[0],
                dict(id="bill",due="2027-02-01",close="2027-01-24",remaining=500))
        for field in ["reserve","outlook"]:
            with self.assertRaises(ValueError):
                validate_choice(field,"2026-12",{})
    def test_series(self):
        from investments import identify
        def key(rate,item="fake",tag="one"):
            lot=dict(product="CDB",bank="Banco",name="Produto")
            identify(item,dict(rate=rate,rateType="CDI"),lot,tag)
            return lot["series"]
        self.assertEqual(key(90),key(90.0,tag="two"))
        self.assertNotEqual(key(90),key(105))
        self.assertNotEqual(key(90),key(90,item="another"))
        self.assertNotEqual(key(None),key(None,tag="two"))
