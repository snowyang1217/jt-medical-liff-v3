import datetime
import unittest
from pathlib import Path
from types import SimpleNamespace as Obj

source = (Path(__file__).resolve().parents[1] / 'integrations/odoo/line_binding.py').read_text()
line = 'U' + 'a'*32
digest = 'b'*64

class Person(Obj):
    def __len__(self):
        return 1

    def write(self, values):
        vars(self).update(values)

class Env:
    def __init__(self):
        self.user = Obj(company_ids=Obj(ids=[1]), active=True, has_group=lambda g: g == 'base.group_user')
        self.staff = [(2,1,True,'office'), (4,1,True,'owner'), (5,1,True,'sales'),
                      (6,1,True,'manager'), (7,2,True,'owner'), (8,1,False,'office'),
                      (3,1,True,'office')]
    company = Obj(id=1)
    conflict = False

    def __getitem__(self, key):
        return self

    def with_context(self, **kwargs):
        return self

    def sudo(self):
        return self

    def search(self, domain, limit):
        if domain and domain[0][0] == 'user_id':
            found = [Person(x_studio_selection_2=r) for u,c,a,r in self.staff
                     if domain == [('user_id','=',u),('company_id','=',c),('active','=',a)]]
            return found[0] if len(found)==1 else found
        if not domain:
            return Person()
        return self.p if self.p.x_jt_digest == domain[0][2] else []

    def search_count(self, domain):
        return self.conflict

class Binding(unittest.TestCase):
    def setUp(self):
        self.e = Env()
        self.p = self.e.p = Person(id=4, active=True, name='測試', company_id=self.e.company,
            x_studio_boolean_1=False, x_studio_char_2=False, x_studio_selection_2='業務',
            x_jt_input=line, x_jt_pending=False, x_jt_digest=False, x_jt_until=False, sales=88)

    def call(self, op, actor=2, uid=line):
        self.e.uid = actor
        self.e.context = dict(line_invite_digest=digest, line_verified_user_id=uid, OP='approve')
        code = source.replace("'unconfigured'", repr(op)).replace("OFFICE_KEY = ''","OFFICE_KEY = 'office'").replace("OWNER_KEY = ''","OWNER_KEY = 'owner'").replace('SERVICE = 0','SERVICE = 3')
        scope = dict(env=self.e, records=self.p, datetime=datetime, UserError=ValueError, log=lambda msg: None)
        exec(code, scope)
        return scope['action']

    def test_flow(self):
        self.call('issue',3)
        self.assertEqual(self.call('preview',3)['employeeName'],self.p.name)
        self.call('apply',3)
        self.assertFalse(self.p.x_studio_boolean_1)
        self.assertFalse(self.p.x_studio_char_2)
        self.assertRaises(ValueError,self.call,'apply',3)
        self.assertRaises(ValueError,self.call,'approve',3)
        self.call('approve')
        self.assertEqual(self.p.x_studio_char_2,line)
        self.assertTrue(self.p.x_studio_boolean_1)
        self.assertRaises(ValueError,self.call,'issue',3)
        self.call('disable')
        self.assertFalse(self.p.x_studio_boolean_1)
        self.call('rebind')
        self.assertFalse(self.p.x_studio_char_2)
        self.assertEqual(self.p.sales,88)

    def test_expiry(self):
        self.call('issue',3)
        self.p.x_jt_until = datetime.datetime(2000,1,1)
        self.assertRaises(ValueError,self.call,'apply',3)

    def test_manual(self):
        self.call('manual')
        self.e.conflict = True
        self.assertRaises(ValueError,self.call,'approve')
        self.call('cancel')
        self.assertRaises(ValueError,self.call,'approve')
        self.p.x_jt_input = 'nickname'
        self.assertRaises(ValueError,self.call,'manual')

    def test_boundaries(self):
        self.assertRaises(ValueError,self.call,'manual',9)
        self.assertRaises(ValueError,self.call,'issue',2)
        self.p.company_id=Obj(id=2)
        self.assertRaises(ValueError,self.call,'manual')
        self.p.company_id=self.e.company
        self.p.active=False
        self.assertRaises(ValueError,self.call,'manual')

    def test_owner_and_new_staff(self):
        self.e.staff.append((10,1,True,'office'))
        self.call('manual',10)
        self.call('approve',4)
        self.assertTrue(self.p.x_studio_boolean_1)

    def test_denied_roles(self):
        for actor in (3,5,6,7,8,9):
            for op in ('manual','cancel','disable','rebind','approve'):
                with self.subTest(actor=actor,op=op):
                    self.assertRaises(ValueError,self.call,op,actor)
        self.assertFalse(self.p.x_jt_pending)
        self.assertEqual(self.p.x_jt_input,line)

    def test_internal_access_required(self):
        self.e.user.has_group=lambda g: False
        self.assertRaises(ValueError,self.call,'manual',4)
        self.e.user.has_group=lambda g: True
        self.e.user.active=False
        self.assertRaises(ValueError,self.call,'manual',2)
        self.e.user.active=True
        self.e.staff.append((2,1,True,'owner'))
        self.assertRaises(ValueError,self.call,'manual',2)
