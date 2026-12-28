import os, tempfile, unittest
import server


class ArticlesStore(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = server.SQLiteStore(os.path.join(self.tmp.name, 'data.db'))

    def tearDown(self):
        self.tmp.cleanup()

    def test_article_kind_mapping(self):
        self.assertEqual(server.DOC_KIND_MAP.get('article'), 'articles')

    def test_article_lifecycle_in_state(self):
        article = {
            'id': 'art_chips_big_mashawi', 'companyId': 'ais', 'active': True,
            'sku': 'AIS-CHIP-BIG-01', 'barcode': '624000362027',
            'name': 'كرتون شيبس الأبطال حجم كبير', 'flavor': 'مشاوي',
            'unit': 'كرتون', 'dimLength': '60', 'dimWidth': '40',
            'dimHeight': '30', 'dimUnit': 'cm', 'weight': '5', 'weightUnit': 'kg',
            'imageImg': 'data:image/jpeg;base64,AAAA',
        }
        saved, rev = self.store.upsert('article', article)
        self.assertEqual(saved['id'], article['id'])
        self.assertGreater(rev, 0)

        state = self.store.state()
        self.assertEqual(len(state['articles']), 1)
        self.assertEqual(state['articles'][0]['flavor'], 'مشاوي')
        self.assertEqual(state['articles'][0]['dimLength'], '60')

        # Mise à jour (même id) : pas de doublon
        article['weight'] = '6'
        self.store.upsert('article', article)
        state = self.store.state()
        self.assertEqual(len(state['articles']), 1)
        self.assertEqual(state['articles'][0]['weight'], '6')

        self.store.delete('article', article['id'])
        self.assertEqual(self.store.state()['articles'], [])


if __name__ == '__main__':
    unittest.main()
