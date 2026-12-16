import unittest,pluggy
class Nickname(unittest.TestCase):
 def test_contact(self):
  p={'documentNumber':{'value':'12345678901'}}
  def token(role,amount,key):
   return pluggy.contact_id({'paymentData':{role:p}},amount,key)
  self.assertEqual(token('payer',100,b'a'),token('receiver',-100,b'a'))
  self.assertNotEqual(token('payer',100,b'a'),token('payer',100,b'b'))
  self.assertIsNone(token('receiver',100,b'a'))
  p['documentNumber']['value']='***456789**'
  self.assertIsNone(token('payer',100,b'a'))
