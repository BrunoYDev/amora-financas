import unittest
from unittest.mock import patch
import tempfile, json
from pathlib import Path
import pluggy


class PluggyInstallments(unittest.TestCase):
    def test_metadata_extracted_safely(self):
        account = dict(type="CREDIT", id="acc123456", name="Cartão", currencyCode="BRL")
        tx = dict(
            id="tx1",
            amount=100.00,
            currencyCode="BRL",
            operationType="PAGAMENTO",
            date="2026-10-15T15:00:00Z",
            status="POSTED",
            description="Loja Exemplo 1/6",
            creditCardMetadata=dict(
                installmentNumber=1,
                totalInstallments=6,
                purchaseDate="2026-10-15T12:00:00Z",
                totalAmount=600.00,
                billId="bill-2026-10",
            ),
        )
        row = pluggy.normalize(account, tx)
        self.assertEqual(row["kind"], "Parcela")
        self.assertEqual(row["part"], "1/6")
        self.assertEqual(row["a"], -10000)
        self.assertEqual(row["purchaseDate"], "2026-10-15")
        self.assertEqual(row["totalAmount"], 60000)
        self.assertEqual(row["billId"], "bill-2026-10")

    def test_invalid_or_foreign_metadata_ignored(self):
        account = dict(type="CREDIT", id="acc123456", name="Cartão", currencyCode="BRL")
        tx_bad = dict(
            id="tx2",
            amount=50.00,
            amountInAccountCurrency=250.00,
            currencyCode="USD",
            operationType="PAGAMENTO",
            date="2026-12-01",
            status="PENDING",
            creditCardMetadata=dict(
                installmentNumber=7,
                totalInstallments=6,
                totalAmount=300.00,
                purchaseDate="invalid-date",
                billId="   ",
            ),
        )
        row = pluggy.normalize(account, tx_bad)
        self.assertEqual(row["part"], "")
        self.assertEqual(row["kind"], "Compra")
        self.assertEqual(row["a"], -25000)
        self.assertNotIn("totalAmount", row)
        self.assertNotIn("purchaseDate", row)
        self.assertNotIn("billId", row)

    def test_foreign_currency_does_not_mix_total_amount(self):
        account = dict(type="CREDIT", id="acc123456", name="Cartão", currencyCode="BRL")
        tx_fx = dict(
            id="tx3",
            amount=20.00,
            amountInAccountCurrency=100.00,
            currencyCode="USD",
            operationType="PAGAMENTO",
            date="2026-12-01",
            status="POSTED",
            creditCardMetadata=dict(
                installmentNumber=1,
                totalInstallments=3,
                totalAmount=60.00,
            ),
        )
        row = pluggy.normalize(account, tx_fx)
        self.assertEqual(row["part"], "1/3")
        self.assertEqual(row["a"], -10000)
        self.assertNotIn("totalAmount", row)

    def test_credit_data_cycle_preserved_in_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            cfg = home / "pluggy.json"
            cfg.write_text(json.dumps(dict(clientId="id", clientSecret="sec", items=["item-1"])))
            cfg.chmod(0o600)

            def fake_request(path, key=None, body=None):
                if path == "/auth":
                    return dict(apiKey="k")
                if path == "/items/item-1":
                    return dict(status="UPDATED", lastUpdatedAt="2026-12-15T12:00:00Z")
                if path.startswith("/accounts"):
                    return dict(
                        totalPages=1,
                        results=[
                            dict(
                                id="acc999999",
                                type="CREDIT",
                                currencyCode="BRL",
                                name="Roxo",
                                balance=300.00,
                                creditData=dict(
                                    balanceCloseDate="2026-12-03T00:00:00Z",
                                    balanceDueDate="2026-12-10T00:00:00Z",
                                ),
                            )
                        ],
                    )
                if path.startswith("/v2/transactions"):
                    return dict(
                        next=None,
                        results=[
                            dict(
                                id="t1",
                                accountId="acc999999",
                                amount=100.00,
                                currencyCode="BRL",
                                operationType="PAGAMENTO",
                                date="2026-12-05T15:00:00Z",
                                status="POSTED",
                                creditCardMetadata=dict(installmentNumber=3, totalInstallments=6),
                            )
                        ],
                    )
                raise AssertionError(path)

            with patch("pluggy.request", side_effect=fake_request):
                rows, info, snap = pluggy.fetch(home)
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["part"], "3/6")
            self.assertEqual(snap["accounts"][0]["closeDate"], "2026-12-02")
            self.assertEqual(snap["accounts"][0]["dueDate"], "2026-12-09")


if __name__ == "__main__":
    unittest.main()
