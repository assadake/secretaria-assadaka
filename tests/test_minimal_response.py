import unittest
import server

class FakeStore:
    def upsert(self, kind, data):
        self.received = data
        return dict(data, id=data.get('id') or 'new'), 12

class FakeHandler:
    def __init__(self, request): self.request=request
    def _authed(self): return True
    def _read_json(self): return self.request
    def _json(self, value, code=200, headers=None): return value

class TestDocResponse(unittest.TestCase):
    def setUp(self):
        self.old=server.STORE
        server.STORE=FakeStore()
    def tearDown(self): server.STORE=self.old
    def test_minimal_and_old_clients(self):
        payload={'title':'file','fileData':'x'*10000}
        req={'kind':'group_doc','data':payload,'minimal':True}
        result=server.Handler.api_post(FakeHandler(req),'/api/doc')
        self.assertEqual(result['data'],{'id':'new'})
        self.assertEqual(server.STORE.received,payload)
        req.pop('minimal')
        result=server.Handler.api_post(FakeHandler(req),'/api/doc')
        self.assertEqual(result['data']['fileData'],payload['fileData'])
        self.assertEqual(result['rev'],12)
if __name__ == '__main__': unittest.main()
