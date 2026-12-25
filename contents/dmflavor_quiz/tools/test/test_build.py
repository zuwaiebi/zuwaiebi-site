"""build.py のテスト（公式サイトから取ってきたものは使わない）。実行: python -m unittest discover -s test"""
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402


class Dates(unittest.TestCase):
    def test_発売日の書き方(self):
        self.assertEqual(build.parse_date('2026年12月19日（土）'), ('2026-12-19', '2026-12-19'))
        self.assertEqual(build.parse_date('2022年8月上旬'), ('2022-08-01', '2022-08-10'))
        self.assertEqual(build.parse_date('2025年12月初旬'), ('2025-12-01', '2025-12-10'))
        self.assertEqual(build.parse_date('2024年2月下旬'), ('2024-02-21', '2024-02-29'))
        self.assertEqual(build.parse_date('2008-10'), ('2008-10-01', '2008-10-31'))
        self.assertEqual(build.parse_date('2002-05-30'), ('2002-05-30', '2002-05-30'))
        self.assertIsNone(build.parse_date('未定'))

    def test_商品名の型番(self):
        for name, number in (('DM26-RP4 逆札篇 第4弾', 'DM26RP4'), ('DMPCD-01デュエマプレイス・コラボデッキ', 'DMPCD01'),
                             ('DMART極-03 神アート極', 'DMART極03'), ('DM-01', 'DM01'), ('プロモ限定カード 25期', '')):
            self.assertEqual(build.product_number(name), number)

    def test_商品の発売日(self):
        official = {'DM26RP4': ('2026-12-19', '2026-12-19'), 'DMART04': ('2022-10-01', '2022-10-10'),
                    'DMART06': ('2023-04-21', '2023-04-30'), 'DMART極01': ('2026-07-11', '2026-07-20')}

        def release(code, name, by_hand=(), published=()):
            return build.release_range(code, name, dict(by_hand), official, dict(published))

        self.assertEqual(release('26rp4', 'DM26-RP4 逆札篇'), ('2026-12-19', '2026-12-19'))
        self.assertEqual(release('1', 'DM-01', by_hand={'1': '2002-05-30'}), ('2002-05-30', '2002-05-30'))
        self.assertEqual(release('promoy25', 'プロモ限定カード 25期'), ('2026-04-01', '2027-03-31'))
        # 商品ページの題に無い番号の神アートは、すぐ前の番号の商品と同じ日。公開日より優先する
        self.assertEqual(release('art05', 'DMART-05 神アート', published={'art05': '2022-06-20T11:07:45Z'}), official['DMART04'])
        self.assertEqual(release('art極02', 'DMART極-02 神アート極'), official['DMART極01'])
        # 公開日は世界標準時で書かれている（日本では翌日＝翌月になる）
        self.assertEqual(release('x', 'DM-99', published={'x': '2008-03-31T15:00:00Z'}), ('2008-04-01', '2008-04-30'))
        self.assertIsNone(release('si', '特別商品限定カード'))


class Cards(unittest.TestCase):
    def test_ツインパクトの種別は下のカードのもので文明は上下を合わせる(self):
        def block(img, kind, civil, power, flavor):
            return (f'<div class="card-itself"><h3 class="card-name">音奏 / 音奏曲<span class="packname">(RP09 1/102)</span></h3>'
                    f'<div class="card-img"><img src="{img}"></div><table><td class="type">{kind}</td><td class="civil">{civil}</td>'
                    f'<td class="power">{power}</td><td class="mana">1</td><td class="flavor">{flavor}</td></table></div>')
        page = (block('/wp-content/card/cardimage/x-001a.jpg', 'クリーチャー', '光', '4000', '')
                + block('', '呪文', '水/闇', '', 'この音を捧げます。'))
        got, = build.read_card(('rp09', 0, 'x-001', zlib.compress(page.encode('utf-8'))))
        self.assertEqual((got['name'], got['flavor']), ('音奏 / 音奏曲', 'この音を捧げます。'))
        self.assertEqual((got['type'], got['power'], got['civils']), ('呪文', '4000', {'光', '水', '闇'}))

    def test_フレーバーの無い面も空のまま返す(self):
        page = (Path(__file__).parent / 'fixtures' / 'psychic_3faces.html').read_bytes()
        got = build.read_card(('25ex4', 0, 'dm25ex4-PR4', zlib.compress(page)))
        self.assertEqual([(face['image'], face['flavor'][:4]) for face in got],
                         [('dm25ex4-PR4a', 'ワイは今'), ('dm25ex4-PR4b', '正義は絶'), ('dm25ex4-PR4c', '')])


class Text(unittest.TestCase):
    NAMES = {build.name_key(name) for name in ('特攻人形ジェニー', '汽車男', '遊撃師団 プレプレ', 'アイラ', '絶王 ゼル', '心機一転！云鬼バケル')}

    def lines(self, flavor):
        return build.tidy(flavor, self.NAMES).split('\n')

    def test_署名の線をそろえて行を分ける(self):
        for flavor in ('燃えろ！ ---喧嘩屋タイラー', '燃えろ！\n— 喧嘩屋タイラー', '燃えろ！ー喧嘩屋タイラー', '燃えろ！?喧嘩屋タイラー',
                       '燃えろ！ ? 喧嘩屋タイラー', '燃えろ！-⏎— 喧嘩屋タイラー'.replace('⏎', '\n'), '燃えろ！\n---喧嘩屋タイラー', '燃えろ！ —- 喧嘩屋タイラー'):
            self.assertEqual(self.lines(flavor), ['燃えろ！', '— 喧嘩屋タイラー'], flavor)
        self.assertEqual(self.lines('どれが真実か!? ?心機一転！云鬼バケル'), ['どれが真実か!?', '— 心機一転！云鬼バケル'])
        self.assertEqual(self.lines('立て!!!\n— ザキラ\n—『デュエル・マスターズSX』７巻より'), ['立て!!!', '— ザキラ', '— 『デュエル・マスターズSX』７巻より'])

    def test_署名の後に台詞が続く時(self):
        self.assertEqual(self.lines('ヤッチマイナー！ ---特攻人形ジェニーアラホラサッサー！ ---汽車男'),
                         ['ヤッチマイナー！', '— 特攻人形ジェニー', 'アラホラサッサー！', '— 汽車男'])
        self.assertEqual(self.lines('先に行くぜ！ ---遊撃師団 プレプレAいやいや、オレが！ ---遊撃師団 プレプレB'),
                         ['先に行くぜ！', '— 遊撃師団 プレプレA', 'いやいや、オレが！', '— 遊撃師団 プレプレB'])
        self.assertEqual(self.lines('なんという力だ」 ? 絶王 ゼル「確かに」 ? 戒王 ガデス'), ['なんという力だ」', '— 絶王 ゼル', '「確かに」', '— 戒王 ガデス'])

    def test_署名ではない線はそのまま(self):
        for flavor in ('最終決戦だって!? アイラ！リュウセイ！誰が勝つのか！', '--シデンはシーザーに負けた--',
                       '人は彼をこう呼んだ--黒い死神と--', '長い長い時が流れた――。', 'モモキング -始丸- と組み合わせよう！', '「逃げろーーーー！」',
                       '表現できていないデス。-666点。', 'なぜこんなとこに!? ホワーイ!!!!', '勝利目前!?マナを伸ばして、高コストのドラゴンにつなげるのがこのデッキの王道だ！'):
            self.assertEqual(self.lines(flavor), [flavor])

    def test_公式の文の化けた文字を戻す(self):
        self.assertEqual(self.lines(r'それが私、\"\"逆悪襲\"\"ブランドだ！'), ['それが私、"逆悪襲"ブランドだ！'])
        self.assertEqual(self.lines("What\\'s!?"), ["What's!?"])
        self.assertEqual(self.lines('｢踊れ！｣ LOVE＆PEAゼロE！'), ['「踊れ！」 LOVE＆PEACE！'])

    def test_長音のつもりの線を直す(self):
        self.assertEqual(self.lines('ゲンムエンペラ―は、ゾルネ―ドシヴァを倒したッピ－！！'), ['ゲンムエンペラーは、ゾルネードシヴァを倒したッピー！！'])
        self.assertEqual(self.lines('なんてことだッピ――。'), ['なんてことだッピ――。'])
        self.assertEqual(self.lines('なんてことだッピ ―ジェニー\n— アイラ'), ['なんてことだッピ', '— ジェニー', '— アイラ'])
        self.assertEqual(build.fix_long_marks('ポットパイハット小僧/シチュ―引き回し'), 'ポットパイハット小僧/シチュー引き回し')


class Masks(unittest.TestCase):
    def masks(self, name, flavor, spread=0):
        return build.find_masks(name, flavor, lambda word: spread)

    def test_名前の全体と一部(self):
        self.assertEqual(self.masks('ボルシャック・ドラゴン', '燃えろ、ボルシャック・ドラゴン！'), ['ボルシャック・ドラゴン'])
        self.assertEqual(self.masks('龍覇 グレンモルト', '--- グレンモルト'), ['グレンモルト'])
        self.assertEqual(self.masks('エクストリーム・キリコ', 'キリコの究極（エクストリーム）！'), ['エクストリーム', 'キリコ'])
        self.assertEqual(self.masks('龍装者 バルチュリス / 松苔ラジカル・マウンテン', 'バルチュリスが笑った'), ['バルチュリス'])
        self.assertEqual(self.masks('運 命', 'お前の運命だ！', spread=99), ['運命'])

    def test_2文字の語はほかの名前であまり使わないものだけ(self):
        self.assertEqual(self.masks('満点ゼミナール', '満点を取るコツ？ ― 満点ゼミナール', spread=1), ['満点ゼミナール', '満点'])
        self.assertEqual(self.masks('深淵の覚醒者', '深淵の底から', spread=20), ['深淵'])
        self.assertEqual(self.masks('ゴル・ゲルス', 'ゴルファー', spread=3), [])   # 別の語の切れ端

    def test_全角半角の違い(self):
        self.assertEqual(self.masks('Ｄ２Ｍ マクスカップ', 'D2Mが来る'), ['D2M'])

    def test_短い語や関係のない切れ端は伏せない(self):
        self.assertEqual(self.masks('光の精霊', '精霊の声', spread=100), [])      # 多くの名前にある2文字の語
        self.assertEqual(self.masks('龍の鍵', '鍵を探せ'), [])                    # 1文字
        self.assertEqual(self.masks('光のために戦う者', '皆のために祈る'), [])    # ひらがなだけの短い語
        self.assertEqual(self.masks('クリスタル・ランサー', 'クリス様！', spread=23), ['クリス'])   # 語として独立している
        self.assertEqual(self.masks('ボルシャック・クリス', 'クリスタルの塔', spread=23), [])       # 別の語の切れ端

    def test_伏せる語はフレーバーの書き方のまま(self):
        for word in self.masks('時空の賢者ランブル', '時空の賢者ランブル、参上'):
            self.assertIn(word, '時空の賢者ランブル、参上')


class Questions(unittest.TestCase):
    RELEASES = {'r01': ('2011-06-25', '2011-06-25'), 'r05': ('2012-06-23', '2012-06-23'), 'x14': ('2013-05-25', '2013-05-25'),
                'promoy10': ('2011-04-01', '2012-03-31'), 'promoy8': ('2009-04-01', '2010-03-31'), 'si': None}

    def face(self, product, card_id, name='勝利宣言 鬼丸「覇」', flavor='勝つのは俺だ！', small=False, pos=0, type='クリーチャー', civils=('火',)):
        return {'product': product, 'pos': pos, 'id': card_id, 'name': name, 'number': card_id, 'image': card_id,
                'flavor': flavor, 'shape': 0, 'turn': 0, 'small': small, 'type': type, 'civils': set(civils)}

    def pick(self, *faces, swaps={}):
        return [(q['id'], q['image']) for q in build.make_questions(list(faces), self.RELEASES, swaps)]

    def test_再録は1つの問題にまとめる(self):
        self.assertEqual(self.pick(self.face('x14', 'dmx14-001'), self.face('r01', 'dmr01-001', flavor='勝つのは 俺だ!')),
                         [('dmr01-001', 'dmr01-001')])
        self.assertEqual(len(self.pick(self.face('r01', 'a-001', flavor='勝つのは、俺だ…。'), self.face('x14', 'b-001'))), 1)
        self.assertEqual(len(self.pick(self.face('r01', 'a-001'), self.face('x14', 'b-001', flavor='別の言葉'))), 2)
        self.assertEqual(len(self.pick(self.face('r01', 'a-001', flavor='！？'), self.face('x14', 'b-001', flavor='……'))), 2)

    def test_抜けている種別と文明は同じ名前のカードから補う(self):
        got, _ = build.make_questions([self.face('r01', 'a-001', type='', civils=['C']), self.face('x14', 'b-001', flavor='別の言葉')], self.RELEASES, {})
        self.assertEqual((got['type'], got['civils']), ('クリーチャー', {'火'}))

    def test_どの弾のカードを使うか(self):
        # 同じころのプロモより日がはっきりした弾、前の年のプロモはそのまま、発売日不明は最後
        self.assertEqual(self.pick(self.face('promoy10', 'promoy10-001'), self.face('r01', 'dmr01-001')), [('dmr01-001', 'dmr01-001')])
        self.assertEqual(self.pick(self.face('promoy8', 'promoy8-001'), self.face('r01', 'dmr01-001')), [('promoy8-001', 'promoy8-001')])
        self.assertEqual(self.pick(self.face('si', 'sp-001'), self.face('x14', 'dmx14-001')), [('dmx14-001', 'dmx14-001')])
        # 同じ弾では普通の番号のもの
        self.assertEqual(self.pick(self.face('r01', 'dmr01-s01'), self.face('r01', 'dmr01-050', pos=60)), [('dmr01-050', 'dmr01-050')])

    def test_小さな画像は再録の画像に替える(self):
        self.assertEqual(self.pick(self.face('r05', 'dmr05-010', small=True), self.face('x14', 'dmx14-001')), [('dmr05-010', 'dmx14-001')])
        self.assertEqual(self.pick(self.face('r05', 'dmr05-010', small=True), self.face('x14', 'dmx14-001', flavor='別の言葉')),
                         [('dmr05-010', 'dmx14-001'), ('dmx14-001', 'dmx14-001')])
        self.assertEqual(self.pick(self.face('r05', 'dmr05-010', small=True)), [('dmr05-010', 'dmr05-010')])

    def test_手で決めた画像に替える(self):
        cells = [self.face('r01', f'dmr01-00{n}', pos=n) for n in (1, 2, 3)]
        self.assertEqual(self.pick(*cells, swaps={'dmr01-001': 'dmr01-003'}), [('dmr01-001', 'dmr01-003')])
        # 替える先は、フレーバーが違うカードや、フレーバーの無い面のものでもよい。替えるのはその画像を使う問題だけ
        manga, normal = self.face('x14', 'dmx14-001', flavor='勝つのはボクだ！'), self.face('r01', 'dmr01-009', flavor='')
        self.assertEqual(self.pick(self.face('r01', 'dmr01-001'), manga, normal, swaps={'dmx14-001': 'dmr01-009'}),
                         [('dmr01-001', 'dmr01-001'), ('dmx14-001', 'dmr01-009')])
        self.assertEqual(self.pick(self.face('r01', 'dmr01-001'), manga, swaps={'dmx14-001': 'なし'}), [('dmr01-001', 'dmr01-001')])

    def test_フレーバーの無い面は問題にしない(self):
        self.assertEqual(self.pick(self.face('r01', 'dmr01-001'), self.face('r01', 'dmr01-002', flavor='')), [('dmr01-001', 'dmr01-001')])



class Pictures(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        for target in ((build.scrape, 'IMG_DIR'), (build, 'OUT_IMG')):
            patcher = mock.patch.object(*target, Path(self.folder.name))
            patcher.start()
            self.addCleanup(patcher.stop)

    def cut(self, types, size, top):
        """top 側の半分だけが赤いカードの画像を作って、できあがりの (形, 大きさ, 左上と右下の色が赤か) を返す。"""
        width, height = size
        picture = Image.new('RGB', size, 'blue')
        picture.paste('red', {'up': (0, 0, width, height // 2), 'right': (width // 2, 0, width, height), 'left': (0, 0, width // 2, height)}[top])
        picture.save(Path(self.folder.name) / 'x-001.jpg', quality=95)
        face = build.add_picture({'image': 'x-001', 'types': types})
        shape = face['shape']
        build.convert(('x-001', face['turn'], 0.5, build.SHAPES[shape][2]))
        with Image.open(Path(self.folder.name) / 'x-001.avif') as made:
            made = made.convert('RGB')
            corners = [red > blue for red, _, blue in (made.getpixel((9, 9)), made.getpixel((made.width - 9, made.height - 9)))]
            return shape, made.size, corners

    def test_カードの上の側だけを残す(self):
        self.assertEqual(self.cut(['クリーチャー'], (650, 908), 'up'), (build.PORTRAIT, (400, 279), [True, True]))
        self.assertEqual(self.cut(['クリーチャー', '呪文'], (650, 908), 'up'), (build.TWINPACT, (400, 279), [True, True]))
        self.assertEqual(self.cut(['D2フィールド'], (908, 650), 'up'), (build.LANDSCAPE, (560, 200), [True, True]))

    def test_倒れて入っている横向きのカードは起こして切る(self):
        for kind in ('D2フィールド', 'ドラグハート・フォートレス', 'オレガ・オーラ'):
            self.assertEqual(self.cut([kind], (650, 908), 'right'), (build.LANDSCAPE, (560, 200), [True, True]))
        self.assertEqual(self.cut(['サイキック・スーパー・クリーチャー'], (650, 908), 'left'), (build.LANDSCAPE, (560, 200), [True, True]))

    def test_カードの外の白いふちは落とす(self):
        picture = Image.new('RGB', (650, 908), 'white')
        picture.paste('black', (20, 9, 640, 900))    # 左20・上9・右10・下8 のふち
        picture.paste('white', (50, 39, 610, 870))   # 黒枠の中の白い所は残す
        picture.paste('black', (0, 0, 650, 2))       # ふちの外に、となりの線が写っているもの
        for name, size in ((build.WHITE_EDGE + '001', (620, 891)), ('dm07-001', (650, 908))):
            picture.save(Path(self.folder.name) / f'{name}.jpg', quality=100, subsampling=0)
            self.assertEqual(build.open_picture(name, 0).size, size)


if __name__ == '__main__':
    unittest.main()
