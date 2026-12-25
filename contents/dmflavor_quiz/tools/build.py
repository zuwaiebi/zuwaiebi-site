#!/usr/bin/env python3
"""scrape.py が cache/ に取ってきたものから、クイズのデータ (data/cards.js) と画像 (img/) を作る。

    python build.py            作る（前と変わらない画像は作り直さない）
    python build.py --partial  全部取り終わる前に、取れた分だけで作る（試す時用）
    python build.py --sheets   切る位置を目で確かめる一覧画像を cache/sheets/ に出す（ほかは何も作らない）

問題の単位は「カード名＋フレーバー」。再録で同じフレーバーのものは、最初に出た弾のカード1枚にまとめる。
画像はイラストの下端で切る。その下（種別の帯・能力・フレーバー）は答えになってしまうので残さない。

手で直すもの
    release_dates.csv      公式の商品一覧に発売日が無い商品の発売日（2017年より前の商品・付録デッキなど）
    picture_overrides.csv  別の画像に替えるもの（漫画のコマを使ったカードなどで、絵の中の文字がフレーバーと同じで答えに
                           なってしまう時や、2〜3枚で1体の絵の「スーパー・クリーチャー」で頭と名前のある1枚を使う時）と、
                           切る位置を SHAPES から変えるもの。代わりの画像を「なし」にすると、その画像を使う問題は出さない。
                           書き足したら、代わりの画像を取るために先に scrape.py を動かす
    flavor_fixes.csv       公式の文で、文字が「?」に化けている所（「い?やっほ」→「い～やっほ」）と、署名の後の改行が抜けている所。
                           元の文字は「～」「♡」「—」などいろいろなので、カードの画像の印字を見て書く。改行は ⏎ と書く
"""
import argparse
import calendar
import csv
import json
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta
from functools import lru_cache
from itertools import groupby
from pathlib import Path

from PIL import Image, ImageDraw

import scrape

TOOLS = Path(__file__).resolve().parent
OUT_IMG = TOOLS.parent / 'img'
OUT_DATA = TOOLS.parent / 'data' / 'cards.js'
MANIFEST = scrape.CACHE / 'built.json'   # どの画像を、どの設定で作ったか
SHEETS = scrape.CACHE / 'sheets'
WORKERS = max(1, (os.cpu_count() or 2) - 2)

# カードの形ごとの (呼び名, 上から残す割合, できあがりの幅px)。割合はイラストの下端で、種別の帯のすぐ上。
# ツインパクトは上のカードの文章も入るが、フレーバーが付くのは必ず下のカードなので、ほかの縦向きと同じでよい
PORTRAIT, LANDSCAPE, TWINPACT = 0, 1, 2
SHAPES = (('縦向き', 0.62, 400), ('横向き', 0.52, 560), ('ツインパクト', 0.62, 400))
# 横向きに印刷されている種別。縦の画像の中に倒れて入っていることがある（DMR-21 など）。数字は、起こすために左へ回す角度
SIDEWAYS = {'フィールド': 90, 'フォートレス': 90, 'オーラ': 90, 'スーパー・クリーチャー': 270}
WHITE_EDGE = 'dm06-'   # この弾（DM-06）の画像だけは、カードの外に白いふちが写っているので、切り落とす
QUALITY = 34   # AVIF の画質
SMALL = 400    # 元の画像の幅がこれより小さいもの（DMR-05）は、再録の画像があればそちらを使う
CIVILS = ('光', '水', '闇', '火', '自然')
KATAKANA = re.compile(r'[ァ-ヺー]')


# ---------------------------------------------------------------- 発売日

def product_number(name):
    """商品名の頭の型番を、書き方の違いをならして返す（「DM26-RP4 逆札篇…」→ DM26RP4）。"""
    found = re.match(r'\s*DM[A-Z0-9]*[極絆]?-?[A-Z]*\d+[A-Z]*', unicodedata.normalize('NFKC', name or ''))
    return found.group(0).strip().replace('-', '') if found else ''


def parse_date(text):
    """発売日の書き方を (最初の日, 最後の日) にする。読めなければ None。"""
    found = re.match(r'(\d{4})[年-](\d{1,2})(?:[月-](?:(\d{1,2})|([上初中下]))?)?', text or '')
    if not found:
        return None
    year, month = int(found[1]), int(found[2])
    end = calendar.monthrange(year, month)[1]
    if found[3]:
        first = last = int(found[3])
    else:
        first, last = {'上': (1, 10), '初': (1, 10), '中': (11, 20), '下': (21, end)}.get(found[4], (1, end))
    return f'{year}-{month:02}-{first:02}', f'{year}-{month:02}-{last:02}'


def release_range(code, name, by_hand, official, published):
    """商品の発売日を (最初の日, 最後の日) で返す。日まで分からないものは幅になり、全く分からなければ None。"""
    if code in by_hand:
        return parse_date(by_hand[code])
    promo = re.fullmatch(r'promoy(\d+)', code)
    if promo:  # プロモの N 期は、(2001+N)年4月から翌年3月までに配られたもの
        year = 2001 + int(promo[1])
        return f'{year}-04-01', f'{year + 1}-03-31'
    number = product_number(name)
    if number in official:
        return official[number]
    art = re.fullmatch(r'(DMART[極絆]?)(\d+)', number)
    if art:  # 神アートは同時に出た何種類かが1つの商品ページにまとまっていて、題に付くのは最初の番号だけ
        family = {int(n[len(art[1]):]): n for n in official if re.fullmatch(art[1] + r'\d+', n)}
        first = max((n for n in family if n <= int(art[2])), default=None)
        if first is not None:
            return official[family[first]]
    if published.get(code):  # 商品ページの公開日。日までは当てにならないので月だけ使う
        day = datetime.fromisoformat(published[code].replace('Z', '+00:00')) + timedelta(hours=9)
        return parse_date(f'{day.year}-{day.month}')
    return None


def load_releases(db):
    """全商品の発売日を {コード: (最初の日, 最後の日) か None} で返す。"""
    with open(TOOLS / 'release_dates.csv', encoding='utf-8') as f:
        by_hand = {row['商品コード']: row['発売日'] for row in csv.DictReader(f)}
    official, pages = {}, {}
    for slug, title, sale_date, published in db.execute('SELECT slug, title, sale_date, published FROM releases'):
        if sale_date and product_number(title):
            official[product_number(title)] = parse_date(sale_date)
        pages[slug] = published
    products = db.execute('SELECT code, name FROM products').fetchall()
    published = {code: next((pages[s] for s in scrape.slug_guesses(code) if pages.get(s)), None) for code, _ in products}
    return {code: release_range(code, name, by_hand, official, published) for code, name in products}


# ---------------------------------------------------------------- 文を整える

# 台詞の後の署名を区切る線。公式の文では「---名前」「— 名前」「ー名前」などばらばらで、「?」に化けたものもある。
# 1本だけの線は、長音やマイナスと見分けるために、文の終わりか空白の後にあるものだけを見る
DASH = re.compile(r'-{2,}[-‐]?|[—―─]{2,}|－{2,}|−{2,}'
                  r'|(?<![^\s。．.！!？?…、」』）)｣”"♪♡～〜~])(?:[—―─－−‐-]-?|ー+|\?{1,2})')
SIGN = '— '   # 整えた後の、署名の行の頭。ページはこれを見て、実物のカードのように右に寄せる


def name_key(name):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', name))


def is_signature(who, names):
    """線の後ろの文が、署名（人物・カード・出典の名前）らしいか。names は知っている名前の集まり。"""
    if name_key(who) in names:
        return True
    pairs = all(who.count(left) == who.count(right) for left, right in ('「」', '『』', '《》', '（）', '()'))
    plain = re.sub('「.*?」|『.*?』', '', who)
    return pairs and 1 < len(who) <= 45 and not re.search(r'[。！!？?]|--|[—―─]{2}', plain)


def split_talk(line, names):
    """署名の後で改行されずに、次の台詞が続いている所を分ける（「…ねぇぜ！ ---マット なに、触れられ…」）。"""
    for dash in DASH.finditer(line):
        rest = line[dash.end():].lstrip()
        if len(dash[0]) == 1 and not re.search(r'\s$', line[:dash.start()]):
            continue   # 1本だけの線は、間違えないように、前が空いている時だけ
        for end in range(min(40, len(rest) - 1), 2, -1):
            word = re.fullmatch('[ァ-ヺー]+', rest[:end]) and KATAKANA.match(rest[end])   # 長いカタカナ語の一部
            if name_key(rest[:end]) in names and not word:
                head = line[:dash.start()].rstrip()
                end += bool(re.match('[A-Z](?![A-Za-z])', rest[end:]))   # 「プレプレA」の A
                return [*([head] if head else []), SIGN + rest[:end].strip(), *split_talk(rest[end:].strip(), names)]
    return [line]


def split_lines(line, names):
    """1行を、台詞と署名の行に分ける。"""
    for dash in reversed([*DASH.finditer(line)]):
        head, rest = line[:dash.start()].rstrip(), line[dash.end():]
        clear = head or len(dash[0]) > 1 or dash[0] in '—―' or rest[:1].isspace()   # 行の頭の「-」や「ー」は、これだけでは署名と言えない
        if clear and is_signature(rest.strip(), names):
            head = re.sub(r'(?<=[。！!？?…])[-—]$|\s+[-—]$', '', head)   # 線が二重に入っているもの
            return [*(split_talk(head, names) if head else []), SIGN + rest.strip()]
    return split_talk(line, names)


def fix_long_marks(text):
    """長音の「ー」のつもりで打たれた、よく似た線（「ゲンムエンペラ―」の ― や、全角のマイナス）を直す。"""
    return re.sub('(?<=[ァ-ヺ])[―－](?![―－])', 'ー', text)


def tidy(flavor, names):
    """公式の文に残っている書き方の乱れを直す。署名は、実物のカードと同じように行を分けて「— 名前」にそろえる。"""
    text = re.sub(r'(?:\\+(["\']))+', r'\1', flavor)      # \" や \' になっているもの
    text = re.sub('｢([^｢｣]*)｣', r'「\1」', text)
    text = re.sub('(?<=[A-Z])ゼロ(?=[A-Z])', 'C', text)           # 「C」が全部「ゼロ」に置き換わっている（PEAゼロE）
    lines = [part for line in text.split('\n') for part in split_lines(line.strip(), names)]
    return fix_long_marks(re.sub(r'(?<=[。！!？?…])-(?=\n' + SIGN + ')', '', '\n'.join(lines)))   # 署名の線と間違えないように、分けた後で


def known_names(faces):
    """署名を見分けるための名前。全部のカード名と、はっきり分かる署名から集める。"""
    names = {name_key(part) for name in {face['name'] for face in faces} for part in (name, *name.split('/'))}
    for face in faces:
        for line in face['flavor'].split('\n'):
            found = re.search(r'(?:---|\s[—―]\s)\s*([^。！!？?—―-]{2,20})$', line)
            if found:
                names.add(name_key(found[1]))
    return names


# ---------------------------------------------------------------- 伏せ字

PARTICLES = 'のをがはにへとでも'


def fold(text):
    """全角と半角などの違いをならす。文字の位置がずれないよう、1文字が1文字になるものだけを変える。"""
    normal = ((char, unicodedata.normalize('NFKC', char)) for char in text)
    return ''.join(new if len(new) == 1 else old for old, new in normal)


def is_whole_word(word, text):
    """text の中の word が、もっと長いカタカナ語の一部ではないか（「クリス」と「クリスタル」など）。"""
    for found in re.finditer(re.escape(word), text):
        before, after = text[found.start() - 1:found.start()], text[found.end():found.end() + 1]
        if not (KATAKANA.match(word[0]) and KATAKANA.match(before)) and not (KATAKANA.match(word[-1]) and KATAKANA.match(after)):
            return True
    return False


def name_pieces(name, text, spread):
    """text に出てくるカード名と、その一部を集める。

    spread(語) は、その語を名前に含むカードの種類の数。ほかの語の切れ端がたまたま重なっただけのものや、
    どのカードにも出てくる短い語（「精霊」「悪魔」など）を除くために使う。
    """
    words = {part for part in (name, name.replace(' ', ''), *re.split(r'\s*/\s*', name)) if part and part in text}
    reached = 0
    for start in range(len(name)):
        end = start
        while end < len(name) and name[start:end + 1] in text:
            end += 1
        if end <= reached:
            continue
        reached = end
        word = re.sub(r'^[\W_]+|[\W_]+$', '', name[start:end])
        # 名前の途中で切れた「の」などは落とす。ひらがなだけの語は、言葉の一部かもしれないので「の」だけ
        plain = re.fullmatch('[ぁ-んー]*', word)
        loose = r'[\W_の]+' if plain else rf'[\W_{PARTICLES}]+'
        word = re.sub('^' + loose, '', word) if start > 0 else word
        word = re.sub(loose + '$', '', word) if end < len(name) else word
        if plain:
            hide = len(word) >= 4
        elif len(word) == 2:  # 「満点」「天災」など。ほかの名前であまり使わない漢字かカタカナの語だけ
            hide = re.fullmatch('[一-龥々]{2}|[ァ-ヺー]{2}', word) and spread(word) <= 20 and is_whole_word(word, text)
        else:
            hide = len(word) > 2 and (spread(word) <= 20 or is_whole_word(word, text))
        if hide:
            words.add(word)
    return words


def find_masks(name, flavor, spread):
    """フレーバーに出てくるカード名と、その一部を、長い順に返す。問題文ではここを伏せる。"""
    name, text = fold(name), fold(flavor)
    words, rest = set(), text
    while found := name_pieces(name, rest, spread):   # 伏せた残りにも、名前の一部が残っていることがある
        words |= found
        rest = re.sub('|'.join(re.escape(word) for word in sorted(words, key=len, reverse=True)), '\n', rest)
    shown = {flavor[found.start():found.end()] for word in words for found in re.finditer(re.escape(word), text)}
    return sorted(shown, key=lambda word: (-len(word), word))


# ---------------------------------------------------------------- 問題をまとめる

def question_key(name, flavor):
    """再録をまとめるための鍵。空白・全角半角・ダッシュと、フレーバーは句読点や記号の書き方の違いも、同じとみなす。"""
    name, flavor = (re.sub(r'[-‐‑‒–—―−─ー]+', '-', name_key(text)) for text in (name, flavor))
    return name, re.sub(r'[\W_]+', '', flavor) or flavor


def read_card(row):
    """1枚のページから全部の面を取り出す（並列で動かす）。フレーバーの無い面は、flavor を空にする。"""
    product, pos, card_id, body = row
    faces = []
    for face in scrape.parse_card_page(scrape.unpack(body)):
        # ツインパクトのフレーバーがある下半分は、種別の帯が下のカードのもので、パワーとマナの丸の文明は1枚全体のもの
        kind = next((kind for kind in reversed(face['types']) if kind), '')
        civils = {civil for text in face['civils'] for civil in text.split('/')}
        for flavor in face['flavors'] or ['']:
            faces.append({**face, 'product': product, 'pos': pos, 'id': card_id, 'type': kind, 'civils': civils, 'flavor': flavor})
    return faces


def add_picture(face):
    """元の画像を見て、カードの形・起こす角度・大きさを書き足す。画像が無ければ None。"""
    path = scrape.IMG_DIR / f'{face["image"]}.jpg'
    if not face['image'] or not path.exists():
        return None
    with Image.open(path) as picture:
        width, height = picture.size
    turn = 0 if width > height else next((turn for word, turn in SIDEWAYS.items() if any(word in kind for kind in face['types'])), 0)
    shape = LANDSCAPE if width > height or turn else TWINPACT if len(face['types']) > 1 else PORTRAIT
    return {**face, 'shape': shape, 'turn': turn, 'small': min(width, height) < SMALL}


def load_faces(db):
    """全部のカードの面を読んで、名前とフレーバーの文を整える。"""
    with open(TOOLS / 'flavor_fixes.csv', encoding='utf-8') as f:
        fixes = [(row['公式の文'], row['直した文'].replace('⏎', '\n')) for row in csv.DictReader(f)]
    rows = db.execute('SELECT c.product, c.pos, c.id, p.body FROM cards c JOIN pages p ON p.id = c.id '
                      'WHERE p.body IS NOT NULL').fetchall()
    with ProcessPoolExecutor(WORKERS) as pool:
        faces = [face for found in pool.map(read_card, rows, chunksize=100) for face in found]
    for face in faces:
        face['name'] = fix_long_marks(face['name'])
        for wrong, right in fixes:
            face['flavor'] = face['flavor'].replace(wrong, right)
    names = known_names(faces)
    for face in faces:
        face['flavor'] = tidy(face['flavor'], names)
    return faces


def make_questions(faces, releases, swaps):
    """画像のある面のリストから、問題のリストを作る。並びは発売日の順。swaps は {画像名: 代わりの画像名か 'なし'}。"""
    unknown = ('9999', '9999')

    def order(face):
        # 日付の幅があるもの（プロモ）は最後の日で比べ、日がはっきりしている弾を優先する。
        # 同じ弾の中では、特別な加工のもの（S1・TR1 など）より普通の番号のものを選ぶ
        first, last = releases.get(face['product']) or unknown
        return last, first, not re.fullmatch(r'[a-z0-9+]+-\d{3}', face['id']), face['product'], face['pos']

    groups, by_name = defaultdict(list), defaultdict(list)
    for face in sorted(faces, key=order):
        if face['flavor']:
            groups[question_key(face['name'], face['flavor'])].append(face)
        if not face['small']:
            by_name[question_key(face['name'], '')].append(face)
    pictures = {face['image']: face for face in faces}
    questions = []
    for group in groups.values():
        # 小さな画像しか無ければ、同じ名前でフレーバーが違うカードのものを使う
        same = by_name[question_key(group[0]['name'], '')]
        picture = next((face for face in (*group, *same) if not face['small']), group[0])
        swap = swaps.get(picture['image'])
        if swap == scrape.UNUSED:
            continue
        picture = pictures.get(swap, picture)
        question = {**group[0], **{key: picture[key] for key in ('image', 'shape', 'turn', 'small')}}
        # 公式の欄が抜けているもの（種別が空、文明が「C」など）は、同じ名前のカードの値を使う
        question['type'] = next((face['type'] for face in (question, *same) if face['type']), '')
        question['civils'] = next((face['civils'] for face in (question, *same) if face['civils'] & {*CIVILS, 'ゼロ'}), question['civils'])
        questions.append(question)

    names = {fold(q['name']) for q in questions}
    spread = lru_cache(None)(lambda word: sum(word in name for name in names))
    for question in questions:
        question['masks'] = find_masks(question['name'], question['flavor'], spread)
    return questions


# ---------------------------------------------------------------- 画像

def load_overrides():
    """picture_overrides.csv から、{画像名: 代わりの画像名か 'なし'} と {画像名: 上から残す割合} を作る。"""
    with open(TOOLS / 'picture_overrides.csv', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    swaps = {row['画像名']: row['代わりの画像'] for row in rows if row['代わりの画像']}
    keeps = {row['代わりの画像'] or row['画像名']: float(row['残す割合']) for row in rows if row['残す割合']}
    return swaps, keeps


def card_box(picture):
    """画像の外側の白いふちを除いた、カードの範囲。"""
    width, height = picture.size
    gray = picture.convert('L')
    across = gray.crop((0, height // 6, width, height * 3 // 5)).resize((width, 1), Image.BOX).tobytes()   # 列ごとの明るさ
    down = gray.crop((width // 6, 0, width * 5 // 6, height)).resize((1, height), Image.BOX).tobytes()     # 行ごとの明るさ

    def edge(line):
        """端から黒枠までの幅。いちばん端に、となりのカードの黒い線が少し写っていることがある（1%まで）。"""
        start = next((i for i in range(len(line) // 100 + 1) if line[i] > 60), None)
        return 0 if start is None else next((i for i in range(start, len(line)) if line[i] <= 60), 0)

    return edge(across), edge(down), width - edge(across[::-1]), height - edge(down[::-1])


def open_picture(name, turn):
    """元の画像を開いて、倒れて入っているものは起こす。"""
    with Image.open(scrape.IMG_DIR / f'{name}.jpg') as picture:
        picture = picture.convert('RGB').rotate(turn, expand=True)
    return picture.crop(card_box(picture)) if name.startswith(WHITE_EDGE) else picture


def convert(job):
    """元の画像からイラストまでを切り取って、小さな AVIF にする（並列で動かす）。"""
    name, turn, keep, width = job
    picture = open_picture(name, turn)
    cut = picture.crop((0, 0, picture.width, round(picture.height * keep)))
    cut = cut.resize((width, round(cut.height * width / cut.width)), Image.LANCZOS, reducing_gap=3.0)
    cut.save(OUT_IMG / f'{name}.avif', quality=QUALITY)


def build_images(questions, keeps):
    """img/ を今の問題に合わせる。戻り値は (作った数, 消した数)。"""
    jobs = {}
    for q in questions:
        _, keep, width = SHAPES[q['shape']]
        jobs[q['image']] = (q['image'], q['turn'], keeps.get(q['image'], keep), width)
    same = Counter(name.lower() for name in jobs)
    clash = sorted(name for name in jobs if same[name.lower()] > 1)
    if clash:
        sys.exit(f'大文字と小文字だけが違う画像名がある。Windows では片方が消えてしまうので、名前を変える仕組みが要る: {clash}')

    OUT_IMG.mkdir(exist_ok=True)
    built = json.loads(MANIFEST.read_text('utf-8')) if MANIFEST.exists() else {}
    wanted = {name: [*job[1:], QUALITY, (scrape.IMG_DIR / f'{name}.jpg').stat().st_size, *([WHITE_EDGE] if name.startswith(WHITE_EDGE) else [])]
              for name, job in jobs.items()}
    here = {path.stem for path in OUT_IMG.glob('*.avif')}
    todo = [job for name, job in jobs.items() if name not in here or built.get(name) != wanted[name]]
    with ProcessPoolExecutor(WORKERS) as pool:
        for _ in pool.map(convert, todo, chunksize=20):
            pass
    old = here - set(jobs)
    for name in old:
        (OUT_IMG / f'{name}.avif').unlink()
    MANIFEST.write_text(json.dumps(wanted), 'utf-8')
    return len(todo), len(old)


def make_sheets(questions, keeps):
    """商品と形ごとに2枚ずつ、元の画像に切る位置の線を引いて並べる。新しい枠のカードが出たら見て確かめる。

    文章がどこにあるか決まっていない「スーパー・クリーチャー」と、切る位置を手で決めたものは全部並べる。
    """
    size, columns, rows = 170, 10, 5

    def kind(q):
        return q['product'], q['shape']

    picks = []
    for _, group in groupby(sorted(questions, key=kind), key=kind):
        group = list(group)
        picks += [group[0], group[len(group) // 2]] if len(group) > 1 else group
    picks += [q for q in questions if q not in picks and (q['image'] in keeps or 'スーパー・クリーチャー' in q['type'])]
    picks.sort(key=lambda q: q['shape'])
    SHEETS.mkdir(exist_ok=True)
    for old in SHEETS.glob('*.jpg'):
        old.unlink()
    for page, start in enumerate(range(0, len(picks), columns * rows)):
        sheet = Image.new('RGB', (columns * (size + 6), rows * (size * 14 // 10 + 18)), 'white')
        draw = ImageDraw.Draw(sheet)
        for i, q in enumerate(picks[start:start + columns * rows]):
            x, y = i % columns * (size + 6), i // columns * (size * 14 // 10 + 18)
            picture = open_picture(q['image'], q['turn'])
            small = picture.resize((size, round(picture.height * size / picture.width)))
            sheet.paste(small, (x, y + 14))
            line = y + 14 + small.height * keeps.get(q['image'], SHAPES[q['shape']][1])
            draw.line((x, line, x + size, line), fill='red', width=2)
            draw.text((x + 2, y + 1), q['image'], fill='black')
        sheet.save(SHEETS / f'{page:03}.jpg', quality=88)
    return len(picks)


# ---------------------------------------------------------------- 書き出し

def write_data(questions, products, releases, updated):
    """data/cards.js を書く。1行に1枚。"""
    codes = sorted({q['product'] for q in questions}, key=lambda c: (releases[c] or ('9999', ''), -products[c][1]))
    index = {code: i for i, code in enumerate(codes)}
    sets = [[products[code][0], *(releases[code] or ())] for code in codes]
    types = [name for name, _ in Counter(q['type'] for q in questions).most_common()]
    cards = []
    for q in sorted(questions, key=lambda q: (index[q['product']], q['pos'])):
        image = '' if q['image'] == q['id'] else q['image']
        civil = sum(1 << i for i, civil in enumerate(CIVILS) if civil in q['civils'])
        power, mana = ('' if value == '-' else value for value in (q['power'], q['mana']))
        cards.append([q['id'], image, q['name'], q['number'], index[q['product']], q['shape'],
                      types.index(q['type']), civil, power, mana, q['flavor'], *([q['masks']] if q['masks'] else [])])

    def lines(rows):
        return ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows)

    OUT_DATA.parent.mkdir(exist_ok=True)
    OUT_DATA.write_text(
        '// tools/build.py が作ったファイル。手で直さないこと\n'
        '// sets: [商品名, 発売日の最初の日, 最後の日]（分からなければ商品名だけ）\n'
        '// cards: [公式のカードID, 画像名（IDと同じなら空）, 名前, 型番, sets の番号, 形（0=縦 1=横 2=ツインパクト）, types の番号,\n'
        '//         文明（光1 水2 闇4 火8 自然16 の合計）, パワー, マナの数字, フレーバー, 伏せる語（無ければ省く）]\n'
        f'window.FLAVOR_DATA = {{"updated":"{updated}","types":{json.dumps(types, ensure_ascii=False)},'
        f'"sets":[\n{lines(sets)}\n],"cards":[\n{lines(cards)}\n]}};\n',
        'utf-8', newline='\n')


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description='cache/ からクイズのデータと画像を作る')
    parser.add_argument('--partial', action='store_true', help='全部取り終わっていなくても、取れた分だけで作る')
    parser.add_argument('--sheets', action='store_true', help='切る位置を確かめる一覧画像だけを作る')
    args = parser.parse_args()
    db = scrape.open_db()

    products = {code: (name, pos) for code, name, pos in db.execute('SELECT code, name, pos FROM products')}
    unlisted, = db.execute('SELECT COUNT(*) FROM products WHERE listed_at IS NULL').fetchone()
    missing, = db.execute('SELECT COUNT(*) FROM cards WHERE id NOT IN (SELECT id FROM pages)').fetchone()
    faces, (swaps, keeps) = load_faces(db), load_overrides()
    flavored = [face for face in faces if face['flavor']]
    waiting = {*(face['image'] for face in flavored), *swaps.values()} - {name for name, in db.execute('SELECT name FROM images')} - {'', scrape.UNUSED}
    if (unlisted or missing or waiting) and not args.partial and not args.sheets:
        sys.exit(f'まだ全部取れていない（一覧がまだの商品 {unlisted} 件、ページがまだのカード {missing} 枚、まだの画像 {len(waiting)} 枚）。\n'
                 'このまま作ると今あるカードが消えるので、先に scrape.py を最後まで動かす。')

    releases = load_releases(db)
    with_picture = [face for face in map(add_picture, faces) if face]
    questions = make_questions(with_picture, releases, swaps)
    if args.sheets:
        print(f'{make_sheets(questions, keeps)} 枚を {SHEETS} に並べた')
        return

    made, removed = build_images(questions, keeps)
    updated, = db.execute('SELECT MAX(fetched_at) FROM pages').fetchone()
    write_data(questions, products, releases, updated[:10])

    size = sum(path.stat().st_size for path in OUT_IMG.glob('*.avif'))
    shapes = Counter(SHAPES[q['shape']][0] for q in questions)
    print(f'フレーバーのある面 {len(flavored)} → 問題 {len(questions)}（{"・".join(f"{k} {v}" for k, v in shapes.items())}）')
    print(f'画像 {len({q["image"] for q in questions})} 枚・{size / 1e6:.0f}MB（作った {made}、消した {removed}）、データ {OUT_DATA.stat().st_size / 1e6:.2f}MB')
    print(f'カード名を伏せる問題 {sum(bool(q["masks"]) for q in questions)}')
    warn('公式のページにカードの中身が無い', [i for i, in db.execute('SELECT id FROM pages WHERE body IS NULL ORDER BY id')])
    warn('公式サイトに画像が無くて使えない面', [f'{f["id"]} {f["name"]}' for f in flavored if not (scrape.IMG_DIR / f'{f["image"]}.jpg').exists()])
    warn('発売日が分からない商品', sorted({products[q['product']][0] for q in questions if not releases[q['product']]}))
    warn('小さな画像しか無い問題', [f'{q["id"]} {q["name"]}' for q in questions if q['small']])
    shared = defaultdict(set)
    for q in questions:
        shared[q['image']].add(q['name'])
    warn('picture_overrides.csv にあるのに使っていない画像', sorted({*swaps.values(), *keeps} - {*shared, scrape.UNUSED}))
    warn('違う名前で同じ画像を使っている', [f'{image}: {"、".join(sorted(names))}' for image, names in shared.items() if len(names) > 1])


def warn(title, items):
    if items:
        print(f'! {title}: {len(items)} 件 — {" / ".join(items[:8])}{" …" if len(items) > 8 else ""}')


if __name__ == '__main__':
    main()
