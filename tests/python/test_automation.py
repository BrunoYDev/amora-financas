import app,automation as auto,tempfile, unittest
from unittest.mock import patch
class Jobs(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory()
  app.init(self.tmp.name)
  self.pub=auto.setup(app.db,app.home)
 def tearDown(self):
  app.db.close()
  self.tmp.cleanup()
 def test_intervals(self):
  self.assertFalse(auto.due({'checked':100000},121599))
  self.assertTrue(auto.due({'checked':100000},121600))
  self.assertFalse(auto.due({'checked':100000,'attempt':121599},121600))
  job=auto.Schedule(app.home,lambda:{})
  with patch('automation.subprocess.Popen') as spawn:
   job.tick()
   spawn.assert_not_called()
   (app.home/'pluggy.json').touch()
   spawn.return_value.poll.return_value=None
   job.start()
   job.start(manual=True)
   self.assertEqual(spawn.call_count,1)
 def test_changes(self):
  row=dict(id='pluggy:test',status='pendente',a=-10)
  old=dict(asof='a',accounts=[dict(name='A',card=False,balance=100)])
  snap=dict(old,asof='b')
  self.assertEqual(auto.delta(app.db,[row],snap,old)['new'],1)
  app.save([row],'pluggy')
  self.assertFalse(any(auto.delta(app.db,[row],snap,old).values()))
  self.assertEqual(auto.delta(app.db,[dict(row,status='confirmado')],snap,old)['updated'],1)
  self.assertTrue(auto.delta(app.db,[row],dict(accounts=[dict(name='A',card=False,balance=200)]),old)['balance'])
 def test_push(self):
  self.assertEqual(len(self.pub),87)
  url='https://fcm.googleapis.com/fcm/send/test-only'
  for bad in ['https://localhost:443/fcm/send/bad','https://fcm.googleapis.com.bad.invalid/fcm/send/bad']:
   with self.assertRaises(ValueError):auto.subscribe(app.db,bad)
  auto.subscribe(app.db,url)
  auto.subscribe(app.db,url)
  with patch('automation.node',return_value=[201]) as send:
   auto.deliver(app.db,app.home)
   send.assert_called_once_with(app.home,[url])
   self.assertEqual(auto.subscribe(app.db,url)['status'],201)
  with patch('automation.node',return_value=[410]):
   auto.deliver(app.db,app.home)
   self.assertEqual(app.db.execute('select count(*) from subscriptions').fetchone()[0],0)
