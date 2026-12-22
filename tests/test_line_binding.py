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
    user = Obj(company_ids=Obj(ids=[1]))
    company = Obj(id=1)
    conflict = False

    def __getitem__(self, key):
        return self

    def with_context(self, **kwargs):
        return self

    def sudo(self):
        return self

    def search(self, domain, limit):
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
        code = source.replace("'unconfigured'", repr(op)).replace('REVIEWERS = []','REVIEWERS = [2]').replace('SERVICE = 0','SERVICE = 3')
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
