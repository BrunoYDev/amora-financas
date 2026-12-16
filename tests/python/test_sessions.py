import app, unittest, sqlite3
class Sessions(unittest.TestCase):
 def test_isolation(self):
  app.sessions=sqlite3.connect(':memory:')
  app.sessions.execute('create table login(id blob primary key,expires integer)')
  app.port=8766
  app.key=app.secrets.token_urlsafe(32)
  origin='https://example.invalid:9444'
  h={'X-Amora-Device':'a'*64,'Authorization':'Bearer '+app.key}
  valid,ident,cookie=app.authorize(h,origin,100)
  self.assertTrue(valid)
  self.assertIn("Secure",cookie)
  self.assertIn("HttpOnly",cookie)
  self.assertIn("SameSite=Strict",cookie)
  del h['Authorization']
  self.assertFalse(app.authorize(h,origin,101)[0])
  h['Cookie']=cookie.split(';')[0]
  self.assertTrue(app.authorize(h,origin,101)[0])
  self.assertFalse(app.authorize(h,origin+'1',101)[0])
  self.assertFalse(app.authorize({**h,'X-Amora-Device':'b'*64},origin,101)[0])
  self.assertIsNotNone(app.authorize(h,origin,100000)[2])
  self.assertFalse(app.authorize(h,origin,100001+app.SESSION_AGE)[0])
  app.sessions.close()
