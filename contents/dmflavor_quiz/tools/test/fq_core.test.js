// 出題 (js/fq_core.js) のテスト。実行: node --test "contents/dmflavor_quiz/tools/test/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../js/fq_core.js');

const LEVELS = ['easy', 'normal', 'hard'];

/** 決まった並びの乱数（テストが毎回同じになるように）。 */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const card = (id, name, set, flavor, masks) => [id, '', name, `${id}/110`, set, 0, 0, 8, '5000', '1', flavor, ...(masks ? [masks] : [])];

/** 弾ごとに30枚ずつ。最後の2つの弾は、カードが少ない弾と発売日が不明の弾。 */
function sampleData() {
  const sets = [['A', '2002-05-30', '2002-05-30'], ['B', '2002-12-26', '2002-12-26'], ['C', '2004-06-26', '2004-06-26'],
    ['プロモ 1期', '2002-04-01', '2003-03-31'], ['少ない弾', '2004-07-01', '2004-07-31'], ['不明']];
  const cards = [];
  sets.forEach(([name], set) => {
    for (let i = 0; i < (name === '少ない弾' ? 2 : 30); i += 1) cards.push(card(`s${set}-${i}`, `${name}の${i}番`, set, `${name}の${i}番の言葉`));
  });
  return { updated: '2026-12-25', types: ['クリーチャー'], sets, cards };
}

/** 10問のクイズ。 */
const quizOf = (deck, level, seed) => [...core.makeQuiz(deck, level, core.QUESTIONS, seeded(seed))];

test('カードと弾がつながる', () => {
  const deck = core.openDeck({ updated: '', types: ['呪文', 'クリーチャー'], sets: [['X', '2020-01-01', '2020-01-31']],
    cards: [['dmx01-001', 'dmx01-001a', 'ア / イ', 'DMX01 1/9', 0, 1, 1, 17, '', '1', 'うた', ['う']]] });
  const [only] = deck.cards;
  assert.equal(only.image, 'dmx01-001a');
  assert.equal(only.type, 'クリーチャー');
  assert.equal(only.set.name, 'X');
  assert.deepEqual(only.set.cards, [only]);
  assert.deepEqual(only.masks, ['う']);
});

for (const level of LEVELS) {
  test(`${level}: 10問とも、正解を1つ含む4択で、名前の重なりが無い`, () => {
    const deck = core.openDeck(sampleData());
    for (let seed = 0; seed < 300; seed += 1) {
      const quiz = quizOf(deck, level, seed);
      assert.equal(quiz.length, 10);
      assert.equal(new Set(quiz.map((q) => q.answer.name)).size, 10);
      for (const { answer, choices } of quiz) {
        assert.equal(choices.length, 4);
        assert.equal(choices.filter((c) => c === answer).length, 1);
        assert.equal(new Set(choices.map((c) => c.name)).size, 4);
      }
    }
  });
}

test('normal: 不正解は発売日が前後1年のカード。正解の発売日が不明なら全カードから', () => {
  const deck = core.openDeck(sampleData());
  const seen = new Set();
  for (let seed = 0; seed < 300; seed += 1) {
    for (const { answer, choices } of quizOf(deck, 'normal', seed)) {
      for (const c of choices) {
        if (answer.set.day === null) seen.add(c.set.name);
        else assert.ok(c.set.day !== null && Math.abs(c.set.day - answer.set.day) <= core.NEAR, `${answer.set.name} に ${c.set.name}`);
      }
    }
  }
  assert.ok(seen.has('A') && seen.has('C'));
});

test('hard: 不正解は同じ弾から。足りなければ発売日の近い弾から', () => {
  const deck = core.openDeck(sampleData());
  for (let seed = 0; seed < 300; seed += 1) {
    for (const { answer, choices } of quizOf(deck, 'hard', seed)) {
      const sets = new Set(choices.map((c) => c.set.name));
      if (answer.set.name === '少ない弾') assert.deepEqual([...sets].sort(), ['C', '少ない弾']);
      else assert.deepEqual([...sets], [answer.set.name]);
    }
  }
});

test('問題の数に限りが無い時は、同じ名前を繰り返さずに、カードが尽きるまで続く（エンドレス）', () => {
  const data = sampleData();
  data.cards.push(card('again', 'Aの0番', 1, '同じ名前で別の言葉'));
  const deck = core.openDeck(data);
  const names = new Set(deck.cards.map((c) => c.name));
  for (let seed = 0; seed < 20; seed += 1) {
    const source = core.makeQuiz(deck, 'hard', Infinity, seeded(seed));
    const quiz = [...source];
    assert.equal(quiz.length, names.size);
    assert.equal(new Set(quiz.map((q) => q.answer.name)).size, names.size);
    for (const { answer, choices } of quiz) {
      assert.equal(choices.length, 4);
      assert.ok(choices.includes(answer));
    }
    assert.equal(source.next().value, undefined);
  }
});

test('正解と同じ名前・同じフレーバーのカードは選択肢に入らない', () => {
  const data = sampleData();
  data.cards = [card('a-1', 'ボルシャック・ドラゴン', 0, '燃えろ！'), card('a-2', 'ボルシャック･ドラゴン', 0, '別の言葉'), card('a-3', 'ほかのカード', 0, '燃えろ!'),
    ...['い', 'ろ', 'は', 'に'].map((name, i) => card(`b-${i}`, name, 0, `${name}の言葉`))];
  const deck = core.openDeck(data);
  for (const level of LEVELS) {
    for (let seed = 0; seed < 100; seed += 1) {
      const ids = core.makeChoices(deck, deck.cards[0], level, seeded(seed)).map((c) => c.id);
      assert.ok(ids.includes('a-1') && !ids.includes('a-2') && !ids.includes('a-3'), ids.join());
    }
  }
});

test('正解の位置と、選ばれるカードに偏りが無い', () => {
  const deck = core.openDeck(sampleData());
  const place = [0, 0, 0, 0];
  const count = new Map();
  for (let seed = 0; seed < 2000; seed += 1) {
    for (const { answer, choices } of quizOf(deck, 'easy', seed)) {
      place[choices.indexOf(answer)] += 1;
      count.set(answer.id, (count.get(answer.id) || 0) + 1);
    }
  }
  for (const n of place) assert.ok(n > 4600 && n < 5400, place.join());
  assert.equal(count.size, deck.cards.length);
  const expected = 20000 / deck.cards.length;
  for (const [id, n] of count) assert.ok(n > expected * 0.5 && n < expected * 1.6, `${id}: ${n}`);
});

test('今日の1枚: 同じ日は同じ。カードを足しても、ほとんどの日は変わらない', () => {
  const data = sampleData();
  const before = core.openDeck(data);
  const more = core.openDeck({ ...data, cards: [card('new-1', '新しいカード', 0, '新しい言葉'), ...data.cards, card('new-2', '新しいカード2', 0, '新しい言葉2')] });
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
  const picks = days.map((day) => core.cardOfDay(before, day).id);
  assert.deepEqual(days.map((day) => core.cardOfDay(before, day).id), picks);
  assert.ok(new Set(picks).size > 80, `365日で ${new Set(picks).size} 種類`);
  const changed = days.filter((day, i) => core.cardOfDay(more, day).id !== picks[i]).length;
  assert.ok(changed < 20, `${changed} 日変わった`);
});

test('日付は日本時間で変わる', () => {
  assert.equal(core.dateInJapan(Date.parse('2026-12-25T14:59:59Z')), '2026-12-25');
  assert.equal(core.dateInJapan(Date.parse('2026-12-25T15:00:00Z')), '2026-12-26');
});

test('伏せ字: 名前の出てくる所だけを分け、つなげると元に戻る', () => {
  const parts = (flavor, masks) => core.flavorLines({ flavor, masks })[0].parts;
  assert.deepEqual(parts('燃えろ', []), [{ text: '燃えろ', hidden: false }]);
  assert.deepEqual(parts('キリコは*キリコ+*だ', ['キリコ+', 'キリコ']),
    [{ text: 'キリコ', hidden: true }, { text: 'は*', hidden: false }, { text: 'キリコ+', hidden: true }, { text: '*だ', hidden: false }]);
  assert.equal(parts('a.b(c)[d]ア・イ', ['(c)', 'ア・イ']).map((p) => p.text).join(''), 'a.b(c)[d]ア・イ');
});

test('署名の行を見分ける', () => {
  assert.deepEqual(core.flavorLines({ flavor: '行くぜ — と彼は言った。\n— 消男', masks: ['消男'] }), [
    { isSign: false, parts: [{ text: '行くぜ — と彼は言った。', hidden: false }] },
    { isSign: true, parts: [{ text: '— ', hidden: false }, { text: '消男', hidden: true }] },
  ]);
});

test('発売日の書き方', () => {
  const text = (from, to) => core.releaseText({ from, to });
  assert.equal(text('2002-05-30', '2002-05-30'), '2002年5月30日発売');
  assert.equal(text('2008-04-01', '2008-04-30'), '2008年4月発売');
  assert.equal(text('2022-10-01', '2022-10-10'), '2022年10月上旬発売');
  assert.equal(text('2024-04-21', '2024-04-30'), '2024年4月下旬発売');
  assert.equal(text('2026-04-01', '2027-03-31'), '2026年4月〜2027年3月に配布');
  assert.equal(text(undefined, undefined), '発売日不明');
});

test('公式ページのアドレスは「+」をそのまま付ける', () => {
  assert.equal(core.officialUrl({ id: 'dm34+1s-001' }), 'https://dm.takaratomy.co.jp/card/detail/?id=dm34+1s-001');
});
