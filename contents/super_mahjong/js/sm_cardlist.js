// カード一覧: すべてのカード（イベント・パワー・フルパワー・＋カード・ハプニング・クエスト）を見る。
// カード名・テキストで検索し（空白で区切るとすべてを含むもの）、カードタイプで絞り込む。カードを押すと詳細。
// ミッションで解放していないCカードは、イラストを鍵の絵、テキストを「ミッションを進めることで明かされる…」にして出す（検索もその文で）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const CARDS = window.SM_CARDS || [];
  // 絞り込み（ハプニングなパワーは「パワー」と「ハプニング」のどちらにも入る。
  // ＋カード（パワー＋・イベント＋・フルパワー＋）は「＋カード」だけに入り、イベント・フルパワーには入らない。
  // 超・フルパワー（2026-12-23 まではフルパワー＋）は「フルパワー」に入る。C超・フルパワーの《過大強化咲夜》（2026-12-24 まではCフルパワー＋）は
  // 「フルパワー」と「Cカード」）
  const TYPES = [
    { key: 'all', label: 'すべて', has: () => true },
    { key: 'event', label: 'イベント', has: (c) => c.typeKey === 'event' && !c.plus },
    { key: 'power', label: 'パワー', has: (c) => c.typeKey === 'power' || c.typeKey === 'happeningPower' },
    { key: 'full', label: 'フルパワー', has: (c) => c.typeKey === 'full' && !c.plus },
    { key: 'plus', label: '＋カード', has: (c) => c.plus === true },
    { key: 'happening', label: 'ハプニング', has: (c) => c.typeKey === 'happening' || c.typeKey === 'happeningPower' },
    { key: 'quest', label: 'クエスト', has: (c) => c.typeKey === 'quest' },
    // Cカード（Cイベント・Cパワー・Cフルパワー。ミッションモード用）
    { key: 'c', label: 'Cカード', has: (c) => c.c === true },
  ];
  // 検索では表記ゆれ（全角半角・ひらがなカタカナ・大文字小文字・空白・中黒）を無視する
  const norm = (s) => String(s).normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/[\s･・·]/g, '');
  // 中国語の表示では、中国語の名前・テキストでも探せる（日本語でも探せる）。名前のルビ（《世界》の「ザ・ワールド」など）でも探せる
  const HAY = new Map(CARDS.map((c) => [c.id, norm(`${c.name}\n${c.ruby || ''}\n${c.text}\n${SM.I18n.cardSearchText(c)}`)]));
  const LOCKED_HAY = new Map(CARDS.map((c) => [c.id, norm(`${c.name}\n${c.ruby || ''}\n${SM.I18n.card(c).name}\n${SM.Cards.LOCKED_TEXT}\n${SM.I18n.t(SM.Cards.LOCKED_TEXT)}`)]));

  let type = 'all';
  let built = false;
  let timer = null;
  let lockedKey = '';   // 一覧を作った時の、解放していないCカード（解放したら作り直す）

  /** ミッションで解放していないCカードのID */
  function lockedIds() {
    const unlocked = SM.Missions ? SM.Missions.unlockedCIds() : [];
    return new Set(CARDS.filter((c) => c.c === true && !unlocked.includes(c.id)).map((c) => c.id));
  }

  function render() {
    built = true;
    const locked = lockedIds();
    lockedKey = [...locked].join(',');
    const hay = (c) => (locked.has(c.id) ? LOCKED_HAY : HAY).get(c.id);
    const terms = $('cardlist-q').value.split(/\s+/).map(norm).filter(Boolean);
    const hit = CARDS.filter((c) => terms.every((t) => hay(c).includes(t)));
    // 絞り込みのボタンには、検索に合うカードの種類ごとの枚数
    for (const b of $('cardlist-types').children) {
      const t = TYPES.find((x) => x.key === b.dataset.type);
      b.classList.toggle('is-on', t.key === type);
      b.setAttribute('aria-pressed', String(t.key === type));
      b.querySelector('.cardlist-type__n').textContent = hit.filter(t.has).length;
    }
    const shown = hit.filter(TYPES.find((x) => x.key === type).has);
    $('cardlist-count').textContent = shown.length === CARDS.length ? `${shown.length}枚` : `${shown.length} / ${CARDS.length}枚`;
    const grid = $('cardlist-grid');
    grid.innerHTML = '';
    for (const c of shown) grid.appendChild(SM.Cards.el(c.id, { size: 'mini', locked: locked.has(c.id) }));
    if (!shown.length) {
      const p = document.createElement('p');
      p.className = 'cardlist-empty';
      p.textContent = '見つかりません';
      grid.appendChild(p);
    }
  }

  /** タブを開いた時（初めて開くまでは一覧を作らない。ミッションでCカードを解放していたら作り直す） */
  function show() {
    if (!built || [...lockedIds()].join(',') !== lockedKey) render();
  }

  function init() {
    const box = $('cardlist-types');
    for (const t of TYPES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cardlist-type';
      b.dataset.type = t.key;
      if (SM.Cards.TYPE_COLOR[t.key]) b.style.setProperty('--tc', SM.Cards.TYPE_COLOR[t.key]);
      const n = document.createElement('span');
      n.className = 'cardlist-type__n';
      b.append(t.label, n);
      b.addEventListener('click', () => { type = t.key; render(); });
      box.appendChild(b);
    }
    // 入力のたびに作り直すと重いので、打ち終わるのを少し待つ
    $('cardlist-q').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(render, 150);
    });
  }

  /**
   * カード cid が検索の文字 q に合うか（一覧の検索と同じく、表記ゆれを無視し、空白で区切るとすべてを含むもの。
   * 対局の初めにカードを選ぶ画面（オールフォーワン）の絞り込みで使う）
   */
  function matches(cid, q) {
    const terms = String(q || '').split(/\s+/).map(norm).filter(Boolean);
    const hay = HAY.get(cid) || '';
    return terms.every((t) => hay.includes(t));
  }

  SM.CardList = { init, show, render, matches };
})();
