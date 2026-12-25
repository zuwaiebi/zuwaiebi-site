#!/usr/bin/env python3
"""公式カード検索 (https://dm.takaratomy.co.jp/card/) から、フレーバークイズの材料を取ってくる。

    python scrape.py                      全部の商品を取る（途中で止めても、もう一度実行すれば続きから）
    python scrape.py --product 25ex4,r13  その商品だけ取る（コードは --status で見られる）
    python scrape.py --pages-only         画像は取らず、ページだけ取る（画像は、後で普通に実行すれば取れる）
    python scrape.py --status             どこまで取れたかを見る

新しい弾が出た時も、そのまま実行すれば増えたカードだけを取る。

取ったものは cache/ に置く（git では追跡しない）。ここから data/cards.js と img/ を作るのは build.py。
    cache/scrape.sqlite  商品・発売日・カードID・カードのページ（カードの部分だけを圧縮したもの）
    cache/img/           フレーバーのある面と、picture_overrides.csv で代わりに使うと決めた画像（原寸）

相手のサーバーに負担をかけないよう、1つの接続で間隔を空けて順に取る。並列にしたり間隔を詰めたりしないこと。
"""
import argparse
import csv
import html as htmllib
import re
import sqlite3
import sys
import time
import zlib
from datetime import datetime
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE = 'https://dm.takaratomy.co.jp'
TOOLS = Path(__file__).resolve().parent
CACHE = TOOLS / 'cache'
DB_PATH = CACHE / 'scrape.sqlite'
IMG_DIR = CACHE / 'img'

PAGE_INTERVAL = 1.0    # ページを取りに行く間隔（秒）
IMAGE_INTERVAL = 0.4   # 画像を取りに行く間隔（秒）
RETRY_WAITS = (5, 20, 60, 180)  # うまく取れなかった時に待つ秒数。使い切ったら止まる
FRESH_PRODUCTS = 6     # 一覧の先頭（新しい順）からこの数の商品は、カードが後から足されるので毎回見直す
UNUSED = 'なし'        # picture_overrides.csv で、代わりの画像の代わりに書く「この画像を使う問題は出さない」の印

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (code TEXT PRIMARY KEY, name TEXT, pos INTEGER, listed_at TEXT);
CREATE TABLE IF NOT EXISTS releases (slug TEXT PRIMARY KEY, title TEXT, sale_date TEXT, published TEXT, checked_at TEXT);
CREATE TABLE IF NOT EXISTS cards (product TEXT, id TEXT, pos INTEGER, PRIMARY KEY (product, id));
CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, body BLOB, fetched_at TEXT); -- body が NULL = 見たが中身が無かった
CREATE TABLE IF NOT EXISTS images (name TEXT PRIMARY KEY, bytes INTEGER, fetched_at TEXT);
"""


class SiteDown(Exception):
    """待っても取れなかった。"""


# ---------------------------------------------------------------- ページの読み取り（通信しない）

def _text(node):
    """要素の文字を取り出す。<br> は改行にし、続いた空白は1つにする。"""
    if node is None:
        return ''
    for br in node.select('br'):
        br.replace_with('\n')
    lines = (re.sub(r'[^\S\n]+', ' ', line).strip() for line in node.get_text().split('\n'))
    return '\n'.join(line for line in lines if line)


def parse_card_page(body):
    """カードのページから、画像のある面ごとの情報を順に返す。

    1ページに面が2つ以上あるカードは、.card-itself が面ごとに1つずつ並んでいる。
      サイキックなど    面ごとに名前・画像・フレーバーがある → 別々の面として返す
      ツインパクトなど  2つ目の画像が空 → 1枚の画像の続きなので、直前の面にまとめる（種別と文明は上下の順に並べる。
                        両方に同じフレーバーが入っていることがあるので、同じものは1つにする）
    カードが見つからないページ（無いIDでも HTTP 200 で返ってくる）なら空のリストを返す。
    """
    faces = []
    for block in BeautifulSoup(body, 'lxml').select('.card-itself'):
        heading = block.select_one('h3.card-name')
        pack = heading.select_one('.packname')
        number = re.sub(r'^\((.*)\)$', r'\1', _text(pack.extract())) if pack else ''
        img = block.select_one('.card-img img')
        image = re.search(r'/cardimage/([^/]+)\.jpg$', (img.get('src') or '') if img else '')
        flavor = _text(block.select_one('td.flavor'))
        if image or not faces:
            faces.append({'name': _text(heading), 'number': number, 'image': image.group(1) if image else '',
                          'power': _text(block.select_one('td.power')), 'mana': _text(block.select_one('td.mana')),
                          'types': [], 'civils': [], 'flavors': []})
        face = faces[-1]
        face['types'].append(_text(block.select_one('td.type')))
        face['civils'].append(_text(block.select_one('td.civil')))
        if flavor and flavor not in face['flavors']:
            face['flavors'].append(flavor)
    return faces


def parse_products(page):
    """検索フォームの「商品」の選択肢から、[(コード, 商品名)] を新しい順に返す。"""
    select = re.search(r'<select name="products"[\s\S]*?</select>', page)
    if not select:
        raise ValueError('検索フォームに商品の選択肢が見つからない（サイトの作りが変わったかもしれない）')
    options = re.findall(r'<option value="([^"]+)"[^>]*>([^<]*)', select.group(0))
    return [(htmllib.unescape(code), re.sub(r'\s+', ' ', htmllib.unescape(name)).strip()) for code, name in options]


def parse_card_list(page):
    """検索結果の1ページから、(カードIDのリスト, 最後のページ番号) を返す。"""
    ids = list(dict.fromkeys(re.findall(r"data-href='/card/detail/\?id=([^']+)'", page)))
    pages = [int(n) for n in re.findall(r'data-page=["\']?(\d+)', page)]
    return ids, max(pages, default=1)


def parse_release_list(page):
    """商品情報の一覧から [(slug, 商品名, 発売日)] を返す。"""
    found = []
    for item in page.split('class="itemList01_item')[1:]:
        slug = re.search(r'href="/product/([^"/#]+)/', item)
        title = re.search(r'<h2 class="title">([^<]*)', item)
        day = re.search(r'<dt>発売日</dt>\s*<dd>([^<]*)', item)
        if slug and day:
            found.append((slug.group(1), htmllib.unescape(title.group(1)).strip() if title else '', day.group(1).strip()))
    return found


def slug_guesses(code):
    """商品コード（r01・1・34+1s など）から、商品ページのアドレスの候補を作る。"""
    code = code.lower().replace('極', 'kiwami')
    return ['dm' + code.zfill(2)] if code.isdigit() else ['dm' + code]


# ---------------------------------------------------------------- 通信と保存

def log(message):
    line = f'{datetime.now():%m/%d %H:%M:%S} {message}'
    print(line, flush=True)
    with open(CACHE / 'scrape.log', 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def now():
    return datetime.now().isoformat(timespec='seconds')


def open_db():
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=30)
    db.execute('PRAGMA journal_mode = WAL')  # 取っている最中でも build.py から読めるように
    db.executescript(SCHEMA)
    return db


def unpack(body):
    """pages.body（圧縮したもの）を HTML に戻す。"""
    return zlib.decompress(body).decode('utf-8')


def load_page(db, card_id):
    row = db.execute('SELECT body FROM pages WHERE id = ?', (card_id,)).fetchone()
    return unpack(row[0]) if row and row[0] else None


class Site:
    def __init__(self):
        self.session = requests.Session()
        self.session.headers['User-Agent'] = 'Mozilla/5.0'
        self.last = 0.0

    def _fetch(self, method, path, interval, **options):
        for wait in (*RETRY_WAITS, None):
            time.sleep(max(0.0, self.last + interval - time.monotonic()))
            self.last = time.monotonic()
            try:
                res = self.session.request(method, BASE + path, timeout=40, **options)
                if res.status_code < 500 and res.status_code not in (403, 429):
                    return res
                reason = f'HTTP {res.status_code}'
            except requests.RequestException as error:
                reason = type(error).__name__
            if wait is None:
                raise SiteDown(f'{path}: {reason}')
            log(f'  取れなかった（{reason}）。{wait}秒待ってやり直す: {path}')
            time.sleep(wait)

    def page(self, path, form=None):
        res = self._fetch('POST' if form else 'GET', path, PAGE_INTERVAL, data=form)
        res.encoding = 'utf-8'
        return res

    def image(self, name):
        return self._fetch('GET', f'/wp-content/card/cardimage/{name}.jpg', IMAGE_INTERVAL)


def update_products(site, db):
    """商品の一覧を取り直す。戻り値は [(コード, 商品名)]（新しい順）。"""
    products = parse_products(site.page('/card/').text)
    for pos, (code, name) in enumerate(products):
        db.execute('INSERT INTO products (code, name, pos) VALUES (?, ?, ?) '
                   'ON CONFLICT (code) DO UPDATE SET name = excluded.name, pos = excluded.pos', (code, name, pos))
    db.commit()
    return products


def update_releases(site, db, codes):
    """発売日を取る。2017年からの商品は一覧に日付があり、それより前は商品ページの公開日を使う。"""
    known = {slug for slug, in db.execute('SELECT slug FROM releases')}
    if any(guess not in known for code in codes for guess in slug_guesses(code)):
        for category in ('expansion', 'deck', 'kamiart', 'others'):
            number, last = 1, 1
            while number <= last:
                page = site.page(f'/product/{category}/' + (f'page/{number}/' if number > 1 else '')).text
                for slug, title, day in parse_release_list(page):
                    db.execute('INSERT OR REPLACE INTO releases (slug, title, sale_date, checked_at) VALUES (?, ?, ?, ?)',
                               (slug, title, day, now()))
                last = max([last] + [int(n) for n in re.findall(rf'/product/{category}/page/(\d+)', page)])
                number += 1
            db.commit()
        known = {slug for slug, in db.execute('SELECT slug FROM releases')}
    for code in codes:
        for slug in slug_guesses(code):
            if slug in known:
                continue
            res = site.page(f'/product/{slug}/')
            published = re.search(r'article:published_time" content="([^"]+)', res.text) if res.ok else None
            title = re.search(r'<title>([^<|]*)', res.text) if res.ok else None
            db.execute('INSERT OR REPLACE INTO releases (slug, title, published, checked_at) VALUES (?, ?, ?, ?)',
                       (slug, htmllib.unescape(title.group(1)).strip() if title else None,
                        published.group(1) if published else None, now()))
            db.commit()


def update_card_list(site, db, code):
    """その商品のカードIDを全部取る。"""
    ids, number, last = [], 1, 1
    while number <= last:
        page = site.page('/card/', form={'products': code, 'samename': 'show', 'sort': 'release_new', 'pagenum': str(number)}).text
        found, pages = parse_card_list(page)
        if pages > 100:
            raise ValueError(f'{code}: 絞り込みが効いていない（{pages}ページある）。サイトの作りが変わったかもしれない')
        ids += found
        last = max(last, pages)
        number += 1
    ids = list(dict.fromkeys(ids))
    db.executemany('INSERT OR REPLACE INTO cards (product, id, pos) VALUES (?, ?, ?)',
                   [(code, card_id, pos) for pos, card_id in enumerate(ids)])
    db.execute('UPDATE products SET listed_at = ? WHERE code = ?', (now(), code))
    db.commit()


def fetch_card_page(site, db, card_id):
    """カードのページを取って、カードの部分だけを保存する。戻り値は面のリスト。"""
    for attempt in range(2):
        # IDの「+」は %2B にすると空のページになるので、そのまま渡す（dm34+1s-001 など）
        page = site.page(f'/card/detail/?id={card_id}').text
        start = page.find('<section class="sectionMargin01">')
        body = page[start:] if start >= 0 else ''
        faces = parse_card_page(body)
        if faces:
            db.execute('INSERT OR REPLACE INTO pages (id, body, fetched_at) VALUES (?, ?, ?)',
                       (card_id, zlib.compress(body.encode('utf-8'), 9), now()))
            db.commit()
            return faces
    # 一覧にはあるのに、公式のページにカードの中身が無いもの（dmex08-022〜027 など）。次に実行した時にまた見る
    log(f'  公式のページにカードの中身が無い: {card_id}')
    db.execute('INSERT OR REPLACE INTO pages (id, body, fetched_at) VALUES (?, NULL, ?)', (card_id, now()))
    db.commit()
    return []


def fetch_image(site, db, name):
    res = site.image(name)
    if res.status_code == 200 and res.content[:2] == b'\xff\xd8':
        (IMG_DIR / f'{name}.jpg').write_bytes(res.content)
        size = len(res.content)
    else:
        log(f'  画像が無い（HTTP {res.status_code}）: {name}')
        size = 0  # 0 は「公式サイトに無い」。毎回取りに行かないように記録しておく
    db.execute('INSERT OR REPLACE INTO images (name, bytes, fetched_at) VALUES (?, ?, ?)', (name, size, now()))
    db.commit()


def hand_picked():
    """picture_overrides.csv で代わりに使うと決めた画像。フレーバーの無い面のものでも取ってくる。"""
    with open(TOOLS / 'picture_overrides.csv', encoding='utf-8') as f:
        return {row['代わりの画像'] for row in csv.DictReader(f)} - {UNUSED}


def run(only, with_images=True):
    CACHE.mkdir(exist_ok=True)
    db, site = open_db(), Site()
    products = update_products(site, db)
    codes = [code for code, _ in products]
    unknown = [code for code in only if code not in codes]
    if unknown:
        sys.exit(f'そのコードの商品は無い: {", ".join(unknown)}')
    fresh = set(codes[:FRESH_PRODUCTS]) | set([c for c in codes if c.startswith('promoy')][:1])
    targets = only or codes
    log(f'商品 {len(products)} 件のうち {len(targets)} 件を取る')
    update_releases(site, db, targets)

    listed = {code for code, in db.execute('SELECT code FROM products WHERE listed_at IS NOT NULL')}
    for code in targets:
        if code not in listed or code in fresh:
            update_card_list(site, db, code)
    have_pages = {i for i, in db.execute('SELECT id FROM pages WHERE body IS NOT NULL')}
    have_images = {n for n, in db.execute('SELECT name FROM images')}
    picked = hand_picked()
    todo = {code: [i for i, in db.execute('SELECT id FROM cards WHERE product = ? ORDER BY pos', (code,))] for code in targets}
    left = sum(1 for ids in todo.values() for i in ids if i not in have_pages)
    log(f'カードのページはあと {left} 枚')

    for code, ids in todo.items():
        pages = images = 0
        for card_id in ids:
            if card_id in have_pages:
                faces = parse_card_page(load_page(db, card_id))
            else:
                faces = fetch_card_page(site, db, card_id)
                have_pages.add(card_id)
                pages += 1
            for face in faces:
                name = face['image']
                if with_images and name and name not in have_images and (face['flavors'] or name in picked):
                    fetch_image(site, db, name)
                    have_images.add(name)
                    images += 1
        left -= pages
        if pages or images:
            log(f'{code}: ページ {pages} 枚・画像 {images} 枚（残り {left} 枚）')
    log('終わり')


def show_status():
    if not DB_PATH.exists():
        sys.exit('まだ何も取っていない')
    db = open_db()
    have = {i for i, in db.execute('SELECT id FROM pages')}
    total = done = 0
    for code, name, listed in db.execute('SELECT code, name, listed_at FROM products ORDER BY pos').fetchall():
        ids = [i for i, in db.execute('SELECT id FROM cards WHERE product = ?', (code,))]
        got = sum(i in have for i in ids)
        total, done = total + len(ids), done + got
        print(f'{code:12s} {got:4d}/{len(ids):4d} {"" if listed else "（一覧がまだ）"} {name}')
    count, size = db.execute('SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM images WHERE bytes > 0').fetchone()
    print(f'ページ {done}/{total}、画像 {count} 枚（{size / 1e6:.0f}MB）')


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description='公式カード検索からフレーバークイズの材料を取ってくる')
    parser.add_argument('--product', default='', help='取る商品のコード（カンマ区切り）')
    parser.add_argument('--pages-only', action='store_true', help='画像は取らず、ページだけ取る')
    parser.add_argument('--status', action='store_true', help='どこまで取れたかを見る')
    args = parser.parse_args()
    if args.status:
        show_status()
        return
    try:
        run([code for code in args.product.split(',') if code], with_images=not args.pages_only)
    except SiteDown as error:
        sys.exit(f'公式サイトから取れなくなったので止めた。時間を置いて、もう一度実行すれば続きから取れる。\n  {error}')
    except KeyboardInterrupt:
        sys.exit('止めた。もう一度実行すれば続きから取れる。')


if __name__ == '__main__':
    main()
