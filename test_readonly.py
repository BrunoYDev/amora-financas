import app, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
class Origin(unittest.TestCase):
 def test_guard(self):
  with tempfile.TemporaryDirectory() as tmp:
   app.init(Path(tmp)/"pessoal")
   key=app.key
   with app.db:
    app.save([dict(id='pluggy:1',kind='Pix',a=10)],'pluggy')
    app.save([dict(id='csv:2',kind='Pix',a=10)],'csv')
    app.put("cash:2026-12",{"balance":9999})
   for op in ('demo','csv','add','import'):
    with self.assertRaises(ValueError):app.action(dict(op=op,confirm=True))
   for k in ('edit:pluggy:1','edit:csv:2','rule:a','cash:2026-12','bankSnapshot'):
    with self.assertRaises(ValueError):
     app.action(dict(op='set',values={'goal:2026-12':{'ideal':100},k:{}}))
   state=app.action({'op':'state'})
   self.assertEqual(state['s'],{})
   self.assertEqual([r['id'] for r in state['rows']],['pluggy:1'])
   app.action(dict(op='set',values={'goal:2026-12':{'ideal':100},'nickname:name:a':'B'}))
   for status in ['pendente','confirmado','confirmado']:
    with patch('pluggy.fetch',return_value=([dict(id='pluggy:1',kind='Pix',a=10,status=status)],'ok',dict(accounts=[]))):
     app.action(dict(op='sync'))
   state=app.action({'op':'state'})
   self.assertEqual(len(state['rows']),1)
   self.assertEqual(state['rows'][0]['status'],'confirmado')
   self.assertEqual(state['s']['goal:2026-12']['ideal'],100)
   app.db.close()
   app.init(Path(tmp)/"parceira")
   self.assertNotEqual(key,app.key)
   self.assertFalse(app.action(dict(op='state'))['rows'])
   app.db.close()
