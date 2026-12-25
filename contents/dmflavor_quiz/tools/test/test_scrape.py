"""scrape.py のページの読み取りのテスト（通信しない）。実行: python -m unittest discover -s test"""
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import scrape  # noqa: E402


def faces(name):
    return scrape.parse_card_page((HERE / 'fixtures' / f'{name}.html').read_text(encoding='utf-8'))


class CardPage(unittest.TestCase):
    def test_面が3つあるカードは面ごとに分ける(self):
        got = faces('psychic_3faces')  # dm25ex4-PR4
        self.assertEqual([f['name'] for f in got], ['勝首領龍 カツドン', '勝首領将軍 カツキング', '最終勝首領 カツマスター'])
        self.assertEqual([f['image'] for f in got], ['dm25ex4-PR4a', 'dm25ex4-PR4b', 'dm25ex4-PR4c'])
        self.assertEqual([f['number'] for f in got], ['DM25EX4 PR4/PR5'] * 3)
        self.assertEqual([(f['civils'], f['power'], f['mana']) for f in got],
                         [(['火'], '4000', '-'), (['火'], '7000', '-'), (['火'], '11000', '-')])
        self.assertEqual([f['flavors'] for f in got],
                         [['ワイは今でもブイブイブイやで！ — 勝首領龍 カツドン'], ['正義は絶対カツキング！ — 勝首領将軍 カツキング'], []])

    def test_ツインパクトは1つの面にまとめ同じフレーバーは1つにする(self):
        got = faces('twinpact_same_flavor')  # dm26sd1-u011。両方のブロックに同じフレーバーがある
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]['name'], '配球の超人 / 記録的剛球')
        self.assertEqual(got[0]['image'], 'dm26sd1-u011a')
        self.assertEqual((got[0]['types'], got[0]['civils']), (['クリーチャー', '呪文'], ['自然', '自然']))
        self.assertEqual((got[0]['power'], got[0]['mana']), ('14000', '1'))  # 上のカードのもの
        self.assertEqual(len(got[0]['flavors']), 1)

    def test_ツインパクトの片方だけにフレーバーがある(self):
        got = faces('twinpact_one_flavor')  # dm23rp4-004
        self.assertEqual([f['flavors'] for f in got], [['その力は、枠には到底収まらない。']])

    def test_2人分のせりふは改行で分かれたまま(self):
        self.assertEqual(faces('two_speakers')[0]['flavors'], ['いただきぃっ！ — 地封院ギャイ\nぎゃびーん！ — 真久間メガ'])

    def test_プロモカード(self):
        got = faces('promo')  # promoy14-001
        self.assertEqual((got[0]['name'], got[0]['number'], got[0]['flavors']),
                         ('ムテキ・バトラゴン', 'DMPROMOY14 P1/Y14', ['世界に革命がおきる!!']))

    def test_プラスを含むID(self):
        self.assertEqual(faces('plus_in_id')[0]['image'], 'dm34+1s-001')

    def test_無いIDのページは空(self):
        self.assertEqual(faces('unknown_id'), [])


class FakeSite:
    """公式サイトの代わり。1商品に、普通のカード・3面のカード（3面目だけフレーバーが無い）・中身の無いページが1枚ずつある。"""

    def __init__(self):
        self.asked = []

    def page(self, path, form=None):
        self.asked.append(path)
        if form:
            text = ''.join(f"<tr data-href='/card/detail/?id={i}'></tr>" for i in ('promoy14-001', 'dm25ex4-PR4', 'dmex08-022'))
        elif path == '/card/':
            text = '<select name="products"><option value="x1">商品</option></select>'
        else:
            page = {'promoy14-001': 'promo', 'dm25ex4-PR4': 'psychic_3faces'}.get(path.split('=')[-1])
            text = '<section class="sectionMargin01">' + (HERE / 'fixtures' / f'{page}.html').read_text(encoding='utf-8') if page else ''
        return SimpleNamespace(text=text, ok=bool(text))

    def image(self, name):
        self.asked.append(name)
        return SimpleNamespace(status_code=200, content=b'\xff\xd8picture')


class Run(unittest.TestCase):
    def crawl(self, *runs):
        """同じ保存先に続けて取る。runs は (run の引数, 手で選んだ画像) の並び。戻り値は、それぞれの時に取りに行ったもの。"""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cache = Path(folder.name) / 'cache'
        places = {'CACHE': self.cache, 'DB_PATH': self.cache / 'scrape.sqlite', 'IMG_DIR': self.cache / 'img', 'log': lambda message: None}
        asked, databases = [], []
        with mock.patch.multiple(scrape, **places):
            real_open = scrape.open_db
            with mock.patch.object(scrape, 'open_db', lambda: databases.append(real_open()) or databases[-1]):
                for options, picked in runs:
                    site = FakeSite()
                    with mock.patch.multiple(scrape, Site=lambda: site, hand_picked=lambda: picked):
                        scrape.run([], **options)
                    asked.append(site.asked)
        for db in databases:
            db.close()
        return asked

    def test_ページだけ取った後に普通に実行すると画像だけを取る(self):
        first, second, third = self.crawl(({'with_images': False}, set()), ({}, set()), ({}, set()))
        self.assertIn('/card/detail/?id=promoy14-001', first)
        self.assertNotIn('promoy14-001', first)
        self.assertNotIn('/card/detail/?id=promoy14-001', second)
        self.assertIn('promoy14-001', second)
        self.assertIn('/card/detail/?id=dmex08-022', third)   # 中身の無かったページは毎回見直す
        self.assertNotIn('promoy14-001', third)
        self.assertTrue((self.cache / 'img' / 'promoy14-001.jpg').exists())

    def test_フレーバーの無い面の画像は手で選んだものだけを取る(self):
        first, second = self.crawl(({}, set()), ({}, {'dm25ex4-PR4c'}))
        self.assertEqual([name for name in first if name.startswith('dm25ex4')], ['dm25ex4-PR4a', 'dm25ex4-PR4b'])
        self.assertEqual([name for name in second if name.startswith('dm25ex4')], ['dm25ex4-PR4c'])


class Lists(unittest.TestCase):
    def test_商品の選択肢(self):
        page = ('<select name="products" class="x"><option value="">指定なし</option>'
                '<option value="25rp2">DM25-RP2  王道W&amp;第2弾 </option><option value="art極01">DMART極-01 神アート極</option></select>')
        self.assertEqual(scrape.parse_products(page), [('25rp2', 'DM25-RP2 王道W&第2弾'), ('art極01', 'DMART極-01 神アート極')])

    def test_選択肢が無ければ止まる(self):
        with self.assertRaises(ValueError):
            scrape.parse_products('<html></html>')

    def test_カードの一覧は重なりを除きページ数も返す(self):
        page = ("<a data-href='/card/detail/?id=dm34+1s-001'><img data-href='/card/detail/?id=dm34+1s-001'></a>"
                "<a data-href='/card/detail/?id=dm25ex4-PR4'></a><a data-page=\"2\">2</a><a data-page='4'>4</a>")
        self.assertEqual(scrape.parse_card_list(page), (['dm34+1s-001', 'dm25ex4-PR4'], 4))
        self.assertEqual(scrape.parse_card_list(''), ([], 1))

    def test_商品情報の発売日(self):
        page = ('<div class="itemList01_item expansion"><h2 class="title">DM26-RP4 逆札篇</h2>'
                '<dl><dt>発売日</dt><dd>2026年12月19日（土）</dd></dl><a href="/product/dm26rp4/#cardlist">x</a></div>')
        self.assertEqual(scrape.parse_release_list(page), [('dm26rp4', 'DM26-RP4 逆札篇', '2026年12月19日（土）')])

    def test_商品ページのアドレス(self):
        self.assertEqual([scrape.slug_guesses(c) for c in ('1', '39', 'r01', '34+1s')], [['dm01'], ['dm39'], ['dmr01'], ['dm34+1s']])


if __name__ == '__main__':
    unittest.main()
