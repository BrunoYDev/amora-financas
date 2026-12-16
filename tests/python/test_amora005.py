import unittest,tempfile,json
from pathlib import Path
from unittest.mock import patch
import pluggy,automation
class BankTest(unittest.TestCase):
 def test_source(self):
  for bank in ('Outro Banco','MeuPluggy','Meu Pluggy','PLUGGY','meu-pluggy'):
   with self.subTest(bank=bank):self.check_bank(bank)
 def check_bank(self,bank):
  with tempfile.TemporaryDirectory() as directory:
   home=Path(directory)
   p=home/'pluggy.json'
   p.write_text(json.dumps(dict(items=['fake'],clientId='fake',clientSecret='fake')))
   p.chmod(0o600)
   with patch.object(pluggy,'request',side_effect=[dict(apiKey='fake'),dict(status='UPDATED',connector=dict(name=bank))]),patch.object(pluggy,'pages',return_value=[dict(type='CREDIT',name='Gold',id='abc123',currencyCode='BRL',balance=0)]),patch.object(pluggy,'transactions',return_value=[dict(id='fake',currencyCode='BRL',amount=1,date='2026-10-01',description='Loja',status='POSTED')]):
    _,_,snap=pluggy.fetch(home)
   a=snap['accounts'][0]
   self.assertEqual(a.get('bank'),bank if bank=='Outro Banco' else None)
   self.assertEqual(a['name'],'Gold · abc123')
   self.assertEqual(a['balance'],0)
