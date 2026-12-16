import unittest
from pluggy import normalize

class ReserveTest(unittest.TestCase):
    def test_account_type(self):
        tx = dict(id="one", amount=-50, currencyCode="BRL", date="2026-12-02",
                  status="POSTED", operationType="TRANSFERENCIA_SALDO_RESERVADO")
        for subtype in ["SAVINGS_ACCOUNT", "CHECKING_ACCOUNT", None]:
            row = normalize(dict(type="BANK",id="acct",subtype=subtype),tx)
            self.assertEqual(row.get("accountSubtype"),subtype)
            self.assertEqual(row["operation"],tx["operationType"])
            self.assertEqual(row["a"],-5000)
