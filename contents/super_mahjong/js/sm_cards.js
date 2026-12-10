// カードの表示（上からカード名・イラスト・カードタイプ・テキスト）と詳細表示
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);

  const DEFS = new Map((window.SM_CARDS || []).map((c) => [c.id, c]));
  const TYPE_COLOR = {
    power: '#0070C0', full: '#FF0000', plus: '#00B050', event: '#FFC000', happening: '#7030A0', random: '#5f6b7a', deleted: '#8a8f98', quest: '#8C6A3F',
  };
  const IMG_DIR = 'data/card_img/';
  // wiki に記事があるカードのタイプ（デッキの「ランダム」「削除されたカード」は除く）
  const WIKI_TYPES = new Set(['power', 'full', 'event', 'happening', 'happeningPower', 'quest', 'plus']);
  // ミッションで解放していないCカード（カード一覧の locked）: イラストは鍵の絵、テキストはこの文にする
  const LOCKED_IMG = 'locked.webp';
  const LOCKED_TEXT = 'このカードはミッションを進めることで明かされる…';

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // 《》で囲ったカード名は押すとそのカードの詳細を出す。名前の表記ゆれ（空白・中黒）は無視して探す
  const norm = (s) => String(s).normalize('NFKC').replace(/[\s･・·]/g, '');
  const BY_NAME = new Map();
  for (const c of window.SM_CARDS || []) if (!BY_NAME.has(norm(c.name))) BY_NAME.set(norm(c.name), c.id);
  // 中国語の表示: 中国語のカード名でも探せるように（中国語のテキスト・ログの《》）
  for (const c of window.SM_CARDS || []) {
    const v = SM.I18n.card(c);
    if (v.name !== c.name && !BY_NAME.has(norm(v.name))) BY_NAME.set(norm(v.name), c.id);
  }
  const cidOfName = (name) => BY_NAME.get(norm(name)) || null;
  const LINK_RE = /《([^《》]+)》/g;

  /**
   * 文の中の《カード名》を、押せる印を付けた HTML にする（text はエスケープしていない文）。
   * 中国語の表示では先に文を訳す（raw: もう表示する言語の文（カードの訳のテキスト）なので訳さない）
   */
  function linkHtml(text, raw = false) {
    if (!raw) text = SM.I18n.t(String(text));
    let out = '';
    let last = 0;
    for (const m of String(text).matchAll(LINK_RE)) {
      const cid = cidOfName(m[1]);
      if (!cid) continue;
      out += esc(text.slice(last, m.index)) + `<span class="card-link" data-cid="${esc(cid)}">${esc(m[0])}</span>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  /** 要素の中身を文にする（《カード名》は押せる印を付ける） */
  function linkify(node, text) {
    node.innerHTML = linkHtml(text == null ? '' : text);
    return node;
  }

  // フルパワー共通のルールの注釈（テキストの最後に灰色の小さい文字で足す）
  const FULL_NOTE = '（フルパワーをプレイした手番の間は捨牌以外の一切の行動を行えない。）';

  /**
   * テキストの {3} は、カードごとに変わる数（クエストの残り回数・《超神星アポロヌス・ドラゲリオン》の回数）。
   * count があればその数、無ければ書いてある数で出す
   */
  const withCount = (text, count) => text.replace(/\{(\d+)\}/g, (m, n) => String(count ?? n));

  function formatText(def, count) {
    const lines = withCount(SM.I18n.card(def).text, count).split('\n').map((line) => {
      const t = line.trim();
      if (/^\*.*\*$/.test(t)) return `<p class="card__flavor">${esc(t.slice(1, -1))}</p>`;
      return `<p>${linkHtml(t, true)}</p>`;
    });
    // フルパワー＋（《過大強化咲夜》）はプレイしない（変化して出てくる）ので注釈を付けない
    if (def.typeKey === 'full' && !def.plus) lines.push(`<p class="card__note">${esc(SM.I18n.t(FULL_NOTE))}</p>`);
    return lines.join('');
  }

  /** カードタイプの色（＋カード（パワー＋・イベント＋・フルパワー＋）はどれも緑。ハプニングなパワーはパワーの色） */
  const colorOf = (def) => TYPE_COLOR[def.plus ? 'plus' : def.typeKey === 'happeningPower' ? 'power' : def.typeKey];

  function typeBadge(def) {
    if (def.typeKey === 'happeningPower') {
      return `<span class="card__badge card__badge--split" style="background:linear-gradient(90deg, ${TYPE_COLOR.happening} 50%, ${TYPE_COLOR.power} 50%)">${esc(SM.I18n.t(def.type))}</span>`;
    }
    return `<span class="card__badge" style="background:${colorOf(def) || '#555'}">${esc(SM.I18n.t(def.type))}</span>`;
  }

  /**
   * カード要素を作る
   * @param {string|null} cid カードID（null なら裏向き）
   * @param {object} o { size: 'full'|'mini'|'tiny', onClick, cls, locked: 解放していないCカードとして出す（イラストとテキストを伏せる。詳細も同じ）,
   *                    count: テキストの {3} の所に出す数（クエストの残り回数など。詳細も同じ）、
   *                    unit: 小さい表示の「あと〇」の数に付ける単位（《光の護封剣》《はめつのねがい》の起きるまでの残りの巡は「巡」） }
   */
  function el(cid, o = {}) {
    const size = o.size || 'mini';
    const d = document.createElement('div');
    d.className = `card card--${size}${o.cls ? ` ${o.cls}` : ''}`;
    const def = cid ? DEFS.get(cid) : null;
    if (!def) {
      d.classList.add('card--back');
      d.innerHTML = '<div class="card__backlogo">SUPER<br>麻雀</div>';
    } else {
      d.dataset.type = def.typeKey;
      d.dataset.cid = cid; // チュートリアルが光らせるカードを探す
      // 名前・テキストは表示する言語で（中国語の時は、名前の下に日本語の名前と、カードの効果が数える日本語の名前の文字数）
      const v = SM.I18n.card(def);
      const nameLen = [...v.name].length;
      const nameScale = nameLen <= 6 ? 1 : Math.max(0.38, 6 / nameLen);
      const img = o.locked ? LOCKED_IMG : def.img;
      d.innerHTML = `<div class="card__name notranslate" style="--ns:${nameScale}">${esc(v.name)}</div>`
        // 長い名前は名前だけを「…」で切り、文字数はいつも見せる
        + (v.jname ? `<div class="card__jname notranslate" lang="ja"><span class="card__jname-name">${esc(v.jname)}</span><span class="card__jname-n">(${v.jlen}字)</span></div>` : '')
        // イラストがまだ無いカード（新カードなど）は仮の絵（NO IMAGE）。画像を data/card_img/ に置いて build-cards を実行すると差し替わる
        + `<div class="card__art${img || def.typeKey === 'random' || def.typeKey === 'deleted' ? '' : ' card__art--empty'}">${img ? `<img src="${IMG_DIR}${encodeURIComponent(img)}" alt="" loading="lazy" draggable="false">` : ''}</div>`
        + `<div class="card__type">${typeBadge(def)}</div>`
        + (size === 'full' ? `<div class="card__text notranslate">${o.locked ? `<p>${esc(SM.I18n.t(LOCKED_TEXT))}</p>` : formatText(def, o.count)}</div>` : '');
      // カードごとに変わる数（クエストの残り回数など）は、小さい表示でも右上に出す
      if (o.count !== undefined && o.count !== null && size !== 'full') {
        const badge = document.createElement('span');
        badge.className = 'card__count';
        badge.textContent = `あと${o.count}${o.unit || ''}`;
        d.appendChild(badge);
      }
    }
    if (o.onClick) {
      d.classList.add('is-clickable');
      d.addEventListener('click', (e) => { e.stopPropagation(); o.onClick(cid, d); });
    } else if (def && o.detail !== false) {
      d.classList.add('is-clickable');
      d.addEventListener('click', (e) => { e.stopPropagation(); showDetail(cid, o.locked ? { locked: true } : { count: o.count }); });
    }
    return d;
  }

  /**
   * カードの詳細を大きく表示する。actions: [{label, cls, onClick}]、extra: カードの下に出す要素（枚数の増減など）、
   * locked: 解放していないCカードとして出す（カード一覧）、count: テキストの {3} の所に出す数（クエストの残り回数など）
   */
  let shownDetail = null;  // 表示中の詳細（《》のカード名から別のカードを開いた時に「戻る」で戻すため）
  function showDetail(cid, o = {}) {
    shownDetail = { cid, o };
    const box = $('card-detail');
    const body = $('card-detail-body');
    body.innerHTML = '';
    body.appendChild(el(cid, { size: 'full', detail: false, locked: o.locked, count: o.count }));
    // 場のパワーのメモ（唯我独尊で宣言した種類・タイルフォースで選んだ牌など）
    if (o.note) {
      const note = document.createElement('p');
      note.className = 'card-detail__note';
      linkify(note, o.note);
      body.appendChild(note);
    }
    if (o.extra) body.appendChild(o.extra);
    const acts = document.createElement('div');
    acts.className = 'card-detail__actions';
    for (const a of o.actions || []) {
      const b = document.createElement('button');
      b.className = `main-button ${a.cls || ''}`;
      b.textContent = a.label;
      b.addEventListener('click', () => { hideDetail(); a.onClick(); });
      acts.appendChild(b);
    }
    // スーパー麻雀wiki のそのカードの記事（新しいタブ）。解放していない C カード・カードでないもの（デッキの「ランダム」など）には出さない
    const def = DEFS.get(cid);
    if (def && !o.locked && WIKI_TYPES.has(def.typeKey) && def.key) {
      const wiki = document.createElement('a');
      wiki.className = 'sub-button card-detail__wiki';
      wiki.href = `super_mahjong_wiki.html?card=${encodeURIComponent(def.name)}`;
      wiki.target = '_blank';
      wiki.rel = 'noopener';
      wiki.textContent = 'wikiで見る';
      acts.appendChild(wiki);
    }
    const close = document.createElement('button');
    close.className = 'sub-button';
    close.textContent = '閉じる';
    close.addEventListener('click', hideDetail);
    acts.appendChild(close);
    body.appendChild(acts);
    box.hidden = false;
  }

  function hideDetail() { $('card-detail').hidden = true; }

  // カードをプレイした時の大きな表示。targetLine: 「使用者 >>> 選んだもの」の行（無ければ null）
  let overlayTimer = null;
  function showPlayed(cid, caption, targetLine) {
    const box = $('card-play');
    box.innerHTML = '';
    box.classList.remove('is-trigger');
    const cap = document.createElement('div');
    cap.className = 'card-play__caption';
    cap.textContent = caption;
    box.appendChild(cap);
    if (targetLine) {
      targetLine.classList.add('card-play__target');
      box.appendChild(targetLine);
    }
    // カードの要素は毎回新しく作るので、is-anim を付けておけば入れた時に飛び出す動きが始まる
    // （以前は is-anim を付け直すために offsetWidth を読んでいたが、卓を描き直した直後だと画面全体の配置の計算をその場でさせて重かった）
    box.appendChild(el(cid, { size: 'full', detail: false }));
    box.hidden = false;
    box.classList.add('is-anim');
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => { box.hidden = true; }, 1700);
  }

  // 盤面のパワーが発動した時の表示: カードから波紋が広がる（カードのプレイとは別の見た目）
  function showTriggered(cid, caption) {
    const box = $('card-play');
    box.innerHTML = '';
    box.classList.remove('is-anim');
    box.classList.add('is-trigger');
    const cap = document.createElement('div');
    cap.className = 'card-play__caption';
    cap.textContent = caption;
    box.appendChild(cap);
    const wrap = document.createElement('div');
    wrap.className = 'trigger-wrap';
    const def = DEFS.get(cid);
    wrap.style.setProperty('--rc', (def && colorOf(def)) || '#ffd34d');
    for (let i = 0; i < 3; i++) {
      const ring = document.createElement('span');
      ring.className = 'trigger-ripple';
      ring.style.animationDelay = `${i * 0.22}s`;
      wrap.appendChild(ring);
    }
    wrap.appendChild(el(cid, { size: 'full', detail: false, cls: 'card--trigger' }));
    box.appendChild(wrap);
    box.hidden = false;
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => { box.hidden = true; box.classList.remove('is-trigger'); }, 1150);
  }

  /** 《カード名》を押した時: そのカードの詳細を出す。詳細を見ている途中なら「戻る」で元の詳細に戻れる */
  function openLinked(cid) {
    const prev = !$('card-detail').hidden && shownDetail ? shownDetail : null;
    if (prev && prev.cid === cid) return;
    showDetail(cid, prev ? { actions: [{ label: '戻る', onClick: () => showDetail(prev.cid, prev.o) }] } : {});
  }

  function init() {
    // どの画面の《カード名》でも押せるように、文書全体で受け取る（親の要素の「押したら選ぶ・閉じる」より先に）
    document.addEventListener('click', (e) => {
      const link = e.target && e.target.closest ? e.target.closest('.card-link') : null;
      if (!link) return;
      e.stopPropagation();
      e.preventDefault();
      openLinked(link.dataset.cid);
    }, true);
    $('card-detail').addEventListener('click', (e) => { if (e.target.id === 'card-detail') hideDetail(); });
    $('card-play').addEventListener('click', () => { $('card-play').hidden = true; });
  }

  /** カードではないが、カードと同じ見た目・詳細で出すもの（デッキの「ランダム」）を足す。カード一覧・《》のリンクには出ない */
  function register(def) { DEFS.set(def.id, def); }

  SM.Cards = { el, def: (cid) => DEFS.get(cid), showDetail, hideDetail, showPlayed, showTriggered, init, TYPE_COLOR, LOCKED_TEXT, linkify, linkHtml, register };
})();
