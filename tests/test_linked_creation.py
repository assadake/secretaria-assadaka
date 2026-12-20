import os, tempfile, unittest
from concurrent.futures import ThreadPoolExecutor
import server

class LinkedCreation(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.store=server.SQLiteStore(os.path.join(self.tmp.name,'data.db'))
        self.store.upsert('tracker',{'id':'t','rows':[{'id':'old','value':'keep'}]})
        self.row={'id':'r','groupDocId':'d','name':'New'}
        self.doc={'id':'d','trackerId':'t','trackerRowId':'r','fileData':''}
    def tearDown(self): self.tmp.cleanup()
    def test_atomic_creation_and_duplicate(self):
        before=self.store.rev()
        tracker,rev=self.store.create_linked_row('t',self.row,self.doc)
        self.assertEqual(rev,before+1)
        self.assertEqual([r['id'] for r in tracker['rows']],['old','r'])
        state=self.store.state()
        self.assertEqual(state['groupDocs'][0]['trackerRowId'],'r')
        _,retry_rev=self.store.create_linked_row('t',self.row,self.doc)
        self.assertEqual(retry_rev,rev)
        with self.assertRaises(ValueError): self.store.create_linked_row('t',dict(self.row,name='changed'),self.doc)
        self.assertEqual(self.store.rev(),rev)
        self.assertEqual(len(self.store.state()['groupDocs']),1)
    def test_failure_keeps_state_unchanged(self):
        before=self.store.state()
        with self.assertRaises(ValueError): self.store.create_linked_row('missing',self.row,self.doc)
        with self.assertRaises(ValueError): self.store.create_linked_row('t',dict(self.row,groupDocId='bad'),self.doc)
        self.assertEqual(self.store.state(),before)
    def test_updates_and_deletes_are_atomic(self):
        self.doc['updatedAt']=1
        self.doc['trackingRequired']=True
        self.store.create_linked_row('t',self.row,self.doc)
        updated_row=dict(self.row,name='Changed')
        updated_doc=dict(self.doc,title='Changed',updatedAt=2)
        before=self.store.state()
        with self.assertRaises(ValueError):
            self.store.update_linked_row('t',updated_row,updated_doc,dict(self.row,name='stale'),1)
        self.assertEqual(self.store.state(),before)
        tracker,rev=self.store.update_linked_row('t',updated_row,updated_doc,self.row,1)
        self.assertEqual(tracker['rows'][1]['name'],'Changed')
        state=self.store.state()
        self.assertEqual(state['groupDocs'][0]['title'],'Changed')
        with self.assertRaises(ValueError): self.store.delete_linked_row('t',updated_row,updated_doc,1)
        self.assertEqual(self.store.state(),state)
        tracker,rev2=self.store.delete_linked_row('t',updated_row,updated_doc,2)
        self.assertEqual(rev2,rev+1)
        self.assertEqual([r['id'] for r in tracker['rows']],['old'])
        self.assertEqual(self.store.state()['groupDocs'],[])

    def test_concurrent_document_update_is_not_overwritten(self):
        self.doc['updatedAt']=10
        self.store.create_linked_row('t',self.row,self.doc)
        self.store.upsert('group_doc',dict(self.doc,updatedAt=11,title='other user'))
        before=self.store.state()
        with self.assertRaises(ValueError):
            self.store.update_linked_row('t',dict(self.row,name='changed'),dict(self.doc,updatedAt=12),self.row,10)
        self.assertEqual(self.store.state(),before)

    def test_concurrent_creations_preserve_all_rows(self):
        def create(i):
            row={'id':f'r{i}','groupDocId':f'd{i}'}
            doc={'id':f'd{i}','trackerId':'t','trackerRowId':f'r{i}'}
            self.store.create_linked_row('t',row,doc)
        with ThreadPoolExecutor(max_workers=5) as pool:
            list(pool.map(create,range(12)))
        state=self.store.state()
        self.assertEqual(len(state['groupDocs']),12)
        self.assertEqual(len(state['trackers'][0]['rows']),13)

    def test_preserves_other_users_rows(self):
        self.store.upsert('tracker',{'id':'t','rows':[{'id':'old'},{'id':'other'}]})
        tracker,_=self.store.create_linked_row('t',self.row,self.doc)
        self.assertEqual([r['id'] for r in tracker['rows']],['old','other','r'])

if __name__=='__main__':unittest.main()
