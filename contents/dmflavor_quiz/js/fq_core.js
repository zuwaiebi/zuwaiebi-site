/* フレーバークイズの出題。画面には触らないので、Node のテスト (tools/test/fq_core.test.js) からも読む。
   カードのデータ (data/cards.js) の形は、そのファイルの先頭の説明を参照。 */
(function (root) {
  'use strict';

  const QUESTIONS = 10;
  const CHOICES = 4;
  const NEAR = 365;                       // 「ふつう」で選択肢に入れる、発売日の差（日）
  const DAY = 24 * 60 * 60 * 1000;
  const OFFICIAL = 'https://dm.takaratomy.co.jp/card/detail/?id=';

  /** 名前やフレーバーを比べるために、空白と全角半角の違いをならす。 */
  const plain = (text) => text.normalize('NFKC').replace(/\s+/g, '');

  /** data/cards.js の中身を使いやすい形にする。sets は発売日の順（不明は最後）。 */
  function openDeck(data) {
    const sets = data.sets.map(([name, from, to]) => ({
      name,
      from,
      to,
      day: from ? (Date.parse(from) + Date.parse(to)) / 2 / DAY : null,   // 発売日（幅があれば真ん中）を日数で
      cards: [],
    }));
    const cards = data.cards.map(([id, image, name, number, set, shape, type, civil, power, mana, flavor, masks]) => {
      const card = {
        id, name, number, shape, civil, power, mana, flavor,   // shape: 0=縦 1=横 2=ツインパクト
        image: image || id,
        set: sets[set],
        type: data.types[type],
        masks: masks || [],
      };
      sets[set].cards.push(card);
      return card;
    });
    return { cards, sets, updated: data.updated };
  }

  /** 配列の中身を、ばらばらの順に1つずつ取り出す。 */
  function* draw(list, random) {
    const rest = list.slice();
    while (rest.length) {
      const i = Math.floor(random() * rest.length);
      yield rest[i];
      rest[i] = rest[rest.length - 1];
      rest.pop();
    }
  }

  /** 不正解の候補を、難易度に合ったものから順に出す。足りない時のために、最後は全カードまで広げる。 */
  function* candidates(deck, answer, level, random) {
    const { set } = answer;
    const gap = (other) => Math.abs(other.day - set.day);
    const dated = set.day === null ? [] : deck.sets.filter((other) => other.day !== null);
    if (level === 'hard') {
      yield* draw(set.cards, random);
      for (const other of dated.sort((a, b) => gap(a) - gap(b))) yield* draw(other.cards, random);
    } else if (level === 'normal') {
      yield* draw(dated.filter((other) => gap(other) <= NEAR).flatMap((other) => other.cards), random);
    }
    yield* draw(deck.cards, random);
  }

  /** 正解を含む4択。同じ名前のカードや、正解と同じフレーバーのカードは入れない。 */
  function makeChoices(deck, answer, level, random) {
    const choices = [answer];
    const names = new Set([plain(answer.name)]);
    const flavor = plain(answer.flavor);
    for (const card of candidates(deck, answer, level, random)) {
      if (choices.length === CHOICES) break;
      const name = plain(card.name);
      if (names.has(name) || plain(card.flavor) === flavor) continue;
      names.add(name);
      choices.push(card);
    }
    return [...draw(choices, random)];
  }

  /** 問題 { answer, choices } を、count 問まで1つずつ作る（Infinity なら、カードが尽きるまで）。同じ名前のカードは2度出さない。 */
  function* makeQuiz(deck, level, count = QUESTIONS, random = Math.random) {
    const asked = new Set();
    for (const answer of draw(deck.cards, random)) {
      if (asked.size === count) return;
      const name = plain(answer.name);
      if (asked.has(name)) continue;
      asked.add(name);
      yield { answer, choices: makeChoices(deck, answer, level, random) };
    }
  }

  /** 日本時間での日付（2026-12-25 の形）。 */
  const dateInJapan = (now = Date.now()) => new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

  /** 文字列を、偏りのない32ビットの数にする。 */
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }

  /** その日の1枚。日付とカードの組に番号を振っていちばん小さいものを選ぶので、カードが増えてもほとんどの日は変わらない。 */
  function cardOfDay(deck, date) {
    let chosen = null;
    let lowest = Infinity;
    for (const card of deck.cards) {
      const number = hash(`${date}/${card.id}/${card.name}/${card.flavor}`);
      if (number < lowest) [chosen, lowest] = [card, number];
    }
    return chosen;
  }

  /** フレーバーを行ごとに分ける。isSign は署名の行（tools/build.py が「— 名前」にそろえている）。
      parts はその行を、カード名が出てくる所（hidden）とそれ以外に分けたもの。 */
  function flavorLines(card) {
    const words = card.masks.map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
    const mask = words.length ? new RegExp(`(${words.join('|')})`) : null;
    return card.flavor.split('\n').map((line) => ({
      isSign: line.startsWith('— '),
      parts: (mask ? line.split(mask) : [line])
        .map((text, i) => ({ text, hidden: i % 2 === 1 }))
        .filter((part) => part.text),
    }));
  }

  /** 弾の発売日の書き方。日まで分からないものは、分かる所まで。 */
  function releaseText({ from, to }) {
    if (!from) return '発売日不明';
    const [year, month, day] = from.split('-').map(Number);
    const [lastYear, lastMonth, lastDay] = to.split('-').map(Number);
    if (from === to) return `${year}年${month}月${day}日発売`;
    if (year !== lastYear || month !== lastMonth) return `${year}年${month}月〜${lastYear}年${lastMonth}月に配布`;
    const part = lastDay === 10 ? '上旬' : { 11: '中旬', 21: '下旬' }[day] || '';
    return `${year}年${month}月${part}発売`;
  }

  /** 公式カード検索のページ。IDの「+」は変換するとページが開けないので、そのまま付ける。 */
  const officialUrl = (card) => OFFICIAL + card.id;

  const api = { QUESTIONS, CHOICES, NEAR, plain, openDeck, makeQuiz, makeChoices, dateInJapan, cardOfDay, flavorLines, releaseText, officialUrl };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FlavorCore = api;
})(globalThis);
