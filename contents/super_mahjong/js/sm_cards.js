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
  // 名前を変えたカードは前の名前（key。《世界》の key「ザ・ワールド」など）とルビでも探す（《星の白金》のテキストの《ザ・ワールド》）
  for (const c of window.SM_CARDS || []) {
    for (const alt of [c.key, c.ruby]) if (alt && !alt.includes('#') && !BY_NAME.has(norm(alt))) BY_NAME.set(norm(alt), c.id);
  }
  // 中国語の表示: 中国語のカード名でも探せるように（中国語のテキスト・ログの《》）
  function addShownNames() {
    for (const c of window.SM_CARDS || []) {
      const v = SM.I18n.card(c);
      if (v.name !== c.name && !BY_NAME.has(norm(v.name))) BY_NAME.set(norm(v.name), c.id);
    }
  }
  addShownNames();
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

  /** 要素の中身を文にする（《カード名》は押せる印を付ける）。元の文は、言語が入れ替わった時に作り直せるように覚えておく */
  const linkText = new WeakMap();
  function linkify(node, text) {
    node.innerHTML = linkHtml(text == null ? '' : text);
    linkText.set(node, { text, lang: SM.I18n.lang });
    node.dataset.linked = '';
    return node;
  }

  // フルパワー共通のルールの注釈（テキストの最後に灰色の小さい文字で足す）
  const FULL_NOTE = '（フルパワーをプレイした手番の間は捨牌以外の一切の行動を行えない。）';
  // 「超化」の説明（《オロバスの指先》。テキストに「超化」があるカードの最後に足す）。文はユーザーが書いたもの（2026-12-24。それまではカードの
  // 備考の文）。注釈の文だけで、処理（《咲夜》は《過大強化咲夜》になる・場のフルパワーはプレイし直す）は変わらない
  const SUPER_NOTE = '（超化：フルパワーを、フルパワーを超越したフルパワー『超・フルパワー』へ置き換える。Cフルパワーなど一部の特殊なフルパワーは超化できない。）';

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
    // ＋のフルパワーはプレイしない（変化して出てくる）ので注釈を付けない（今は無い。《過大強化咲夜》は 2026-12-24 から C超・フルパワー）。
    // 超・フルパワー（sup）はフルパワーと同じ（2026-12-23）なので付ける
    if (def.typeKey === 'full' && !def.plus) lines.push(`<p class="card__note">${esc(SM.I18n.t(FULL_NOTE))}</p>`);
    if ((def.text || '').includes('超化')) lines.push(`<p class="card__note">${esc(SM.I18n.t(SUPER_NOTE))}</p>`);
    return lines.join('');
  }

  /**
   * カードタイプの色（＋カード（パワー＋・イベント＋・フルパワー＋）はどれも緑。ハプニングなパワーはパワーの色。
   * 超・フルパワーはフルパワーと同じ赤）
   */
  const colorOf = (def) => TYPE_COLOR[def.plus ? 'plus' : def.typeKey === 'happeningPower' ? 'power' : def.typeKey];

  function typeBadge(def) {
    if (def.typeKey === 'happeningPower') {
      return `<span class="card__badge card__badge--split" style="background:linear-gradient(90deg, ${TYPE_COLOR.happening} 50%, ${TYPE_COLOR.power} 50%)">${esc(SM.I18n.t(def.type))}</span>`;
    }
    return `<span class="card__badge" style="background:${colorOf(def) || '#555'}">${esc(SM.I18n.t(def.type))}</span>`;
  }

  /** カードの絵より上（名前）と下（タイプ・テキスト）の HTML。名前・テキストは表示する言語で */
  function wordsHtml(def, o) {
    // 中国語の時は、名前の下に日本語の名前と、カードの効果が数える日本語の名前の文字数
    const v = SM.I18n.card(def);
    const nameLen = [...v.name].length;
    const nameScale = nameLen <= 6 ? 1 : Math.max(0.38, 6 / nameLen);
    // ルビのあるカード（7777777{{セブンス・セブン}} など）は名前の上に読みを小さく出す
    const nameHtml = v.ruby ? `<ruby>${esc(v.name)}<rt>${esc(v.ruby)}</rt></ruby>` : esc(v.name);
    return {
      head: `<div class="card__name notranslate${v.ruby ? ' card__name--ruby' : ''}" style="--ns:${nameScale}">${nameHtml}</div>`
        // 長い名前は名前だけを「…」で切り、文字数はいつも見せる
        + (v.jname ? `<div class="card__jname notranslate" lang="ja"><span class="card__jname-name">${esc(v.jname)}</span><span class="card__jname-n">(${v.jlen}字)</span></div>` : ''),
      foot: `<div class="card__type">${typeBadge(def)}</div>`
        + (o.size === 'full' ? `<div class="card__text notranslate">${o.locked ? `<p>${esc(SM.I18n.t(LOCKED_TEXT))}</p>` : formatText(def, o.count)}</div>` : ''),
    };
  }

  const made = new WeakMap();   // 作ったカード要素 → { def, o, lang }（言語が入れ替わった時に文だけ作り直す）

  /** 言語が入れ替わった時（《バイリンガル》）: roots の中のカードの名前・テキストと、《カード名》のリンクを付けた文を、その言語で作り直す */
  function relang(roots) {
    addShownNames();
    const { lang } = SM.I18n;
    const all = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);
    all('.card[data-cid]').forEach((d) => {
      const m = made.get(d);
      const art = m && m.lang !== lang && d.querySelector(':scope > .card__art');
      if (!art) return;
      m.lang = lang;
      // 絵と、後から足した印（枚数・選んだ順など）は残す
      d.querySelectorAll(':scope > .card__name, :scope > .card__jname, :scope > .card__type, :scope > .card__text').forEach((e) => e.remove());
      const { head, foot } = wordsHtml(m.def, m.o);
      art.insertAdjacentHTML('beforebegin', head);
      art.insertAdjacentHTML('afterend', foot);
    });
    all('[data-linked]').forEach((n) => {
      const t = linkText.get(n);
      if (t && t.lang !== lang) linkify(n, t.text);
    });
  }

  /**
   * カード要素を作る
   * @param {string|null} cid カードID（null なら裏向き）
   * @param {object} o { size: 'full'|'mini'|'tiny', onClick, cls, locked: 解放していないCカードとして出す（イラストとテキストを伏せる。詳細も同じ）,
   *                    count: テキストの {3} の所に出す数（クエストの残り回数など。詳細も同じ）、
   *                    unit: 小さい表示の「あと〇」の数に付ける単位（《光の護封剣》《はめつのねがい》の起きるまでの残りの巡は「巡」）、
   *                    fmt: 小さい表示を「あと〇」でない形で出す時の形（{0} に数が入る。《封印された剣》の閾値は「出目≤{0}」）、
   *                    clock: 経過秒数を出すカードの番号（iid。《夜神月》。数字は SM.Table.tickClocks が入れる。showDetail も同じ） }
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
      // 超・フルパワーは枠の周りに赤いオーラ（2026-12-23 ユーザー指定。CSS の .card--sup）
      if (def.sup) d.classList.add('card--sup');
      // 全面イラスト（2026-12-24 ユーザー指定）: 縦長の絵を置いた超・フルパワー（build-cards の fullArt）は、絵をカード全体に広げて
      // 名前・テキストを絵の上に乗せる（CSS の .card--fullart）。解放していないCカード（鍵の絵）は今までの形
      if (def.fullArt && !o.locked) d.classList.add('card--fullart');
      // フルパワーのカード（フルパワー・超・フルパワー・Cフルパワー・C超・フルパワー）はカード名を赤（2026-12-23 ユーザー指定。CSS の .card--redname）
      if (def.typeKey === 'full') d.classList.add('card--redname');
      const img = o.locked ? LOCKED_IMG : def.img;
      const { head, foot } = wordsHtml(def, { ...o, size });
      made.set(d, { def, o: { ...o, size }, lang: SM.I18n.lang });
      d.innerHTML = head
        // イラストがまだ無いカード（新カードなど）は仮の絵（NO IMAGE）。画像を data/card_img/ に置いて build-cards を実行すると差し替わる
        + `<div class="card__art${img || def.typeKey === 'random' || def.typeKey === 'deleted' ? '' : ' card__art--empty'}">${img ? `<img src="${IMG_DIR}${encodeURIComponent(img)}" alt="" loading="lazy" draggable="false">` : ''}</div>`
        + foot;
      // カードごとに変わる数（クエストの残り回数など）は、小さい表示でも右上に出す
      if (o.count !== undefined && o.count !== null && size !== 'full') {
        const badge = document.createElement('span');
        badge.className = 'card__count';
        badge.textContent = o.fmt ? o.fmt.replace('{0}', o.count) : `あと${o.count}${o.unit || ''}`;
        d.appendChild(badge);
      }
      if (o.clock !== undefined && size !== 'full') {
        const badge = document.createElement('span');
        badge.className = 'card__count card__clock notranslate';
        badge.dataset.clock = o.clock;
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
    const big = el(cid, { size: 'full', detail: false, locked: o.locked, count: o.count });
    // 《D4C》で聖人の遺体を1つ以上獲得していたら、カードの横に人体図（獲得した部位を赤）
    const d4c = DEFS.get(cid);
    if (d4c && d4c.key === 'D4C' && !o.locked && o.count >= 1) {
      const row = document.createElement('div');
      row.className = 'card-detail__row';
      row.appendChild(big);
      row.appendChild(corpseFigure(o.count));
      body.appendChild(row);
    } else body.appendChild(big);
    // 場のパワーのメモ（唯我独尊で宣言した種類・タイルフォースで選んだ牌など）
    if (o.note) {
      const note = document.createElement('p');
      note.className = 'card-detail__note';
      linkify(note, o.note);
      body.appendChild(note);
    }
    // 場の《夜神月》の経過時間（開いている間も動く）
    if (o.clock !== undefined) {
      const p = document.createElement('p');
      p.className = 'card-detail__note';
      const sec = document.createElement('b');
      sec.className = 'card-detail__clock notranslate';
      sec.dataset.clock = o.clock;
      const label = document.createElement('span');
      label.textContent = '経過時間';
      p.append(label, sec);
      body.appendChild(p);
      SM.Table.tickClocks();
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
    // スーパー麻雀wiki のそのカードの記事（新しいタブ）。解放していない C カード・カードでないもの（デッキの「ランダム」など）・ゲーム中には出さない
    const def = DEFS.get(cid);
    if (def && !o.locked && WIKI_TYPES.has(def.typeKey) && def.key && !inGame()) {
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

  // 《D4C》の聖人の遺体の人体図。部位は獲得する順（サーバーの impl_1226b.js の CORPSE_PARTS と同じ）。
  // 獲得した部位を赤、まだの部位を灰色で描く（向かって左が右腕・右耳）
  const CORPSE_PARTS = ['心臓', '左腕', '両眼', '脊椎', '両耳', '右腕', '両脚', '胴体', '頭部'];
  const CORPSE_SHAPES = {
    右腕: ['<rect x="18" y="56" width="16" height="70" rx="8"/>'],
    左腕: ['<rect x="86" y="56" width="16" height="70" rx="8"/>'],
    両脚: ['<rect x="40" y="130" width="17" height="80" rx="8"/>', '<rect x="63" y="130" width="17" height="80" rx="8"/>'],
    胴体: ['<rect x="38" y="54" width="44" height="72" rx="10"/>'],
    脊椎: ['<rect x="57" y="58" width="6" height="64" rx="3"/>'],
    心臓: ['<path d="M70,72 c-3,-5 -10,-3 -9,2 c1,4 6,7 9,10 c3,-3 8,-6 9,-10 c1,-5 -6,-7 -9,-2 z"/>'],
    両耳: ['<ellipse cx="38" cy="31" rx="5" ry="8"/>', '<ellipse cx="82" cy="31" rx="5" ry="8"/>'],
    頭部: ['<circle cx="60" cy="30" r="20"/>'],
    両眼: ['<circle cx="52" cy="28" r="3.5"/>', '<circle cx="68" cy="28" r="3.5"/>'],
  };
  // 重ねる順（下から）。耳は頭の後ろ、脊椎・心臓は胴体の上、眼は頭の上
  const CORPSE_ORDER = ['右腕', '左腕', '両脚', '胴体', '脊椎', '心臓', '両耳', '頭部', '両眼'];
  function corpseFigure(count) {
    const n = Math.min(CORPSE_PARTS.length, Math.max(0, count | 0));
    const got = new Set(CORPSE_PARTS.slice(0, n));
    const wrap = document.createElement('figure');
    wrap.className = 'corpse-fig';
    // SVG の title（部位の名前）は画面の訳の対象にならないので、ここで表示の言語にする
    const tr = (s) => (SM.I18n && SM.I18n.t ? SM.I18n.t(s) : s);
    const parts = CORPSE_ORDER.map((p) => `<g class="corpse-fig__part${got.has(p) ? ' is-got' : ''}"><title>${tr(p)}</title>${CORPSE_SHAPES[p].join('')}</g>`);
    wrap.innerHTML = `<svg viewBox="0 0 120 220" role="img" aria-label="${tr('聖人の遺体')}">${parts.join('')}</svg>`;
    const cap = document.createElement('figcaption');
    cap.textContent = `聖人の遺体 ${n}/${CORPSE_PARTS.length}`;
    wrap.appendChild(cap);
    return wrap;
  }

  // ゲーム中（フルパワー選択から局の間の画面まで。チュートリアルも卓の画面）か。ロビー・待機室・終局画面はゲーム中でない
  const GAME_SCREENS = new Set(['screen-pregame', 'screen-intro', 'screen-cutin', 'screen-game', 'screen-shop', 'screen-interlude']);
  function inGame() {
    const s = document.querySelector('.screen.active');
    return !!s && GAME_SCREENS.has(s.id);
  }

  // カードをプレイした時の大きな表示。caption: 見出しの文（名前と続きの言葉に分けた並びでもよい。別の文字の塊にして、人の名前は訳さない）、
  // targetLine: 「使用者 >>> 選んだもの」の行（無ければ null）
  let overlayTimer = null;
  // カードタイプの色（--rc）と、フルパワー・超・フルパワーの印を付け、光を足す（sm_fx_act.js。wiki には無い）
  function decoratePlay(box, cid, trigger) {
    const def = DEFS.get(cid);
    const color = (def && colorOf(def)) || '#ffd34d';
    const full = Boolean(def && def.typeKey === 'full');
    const sup = Boolean(def && def.sup);
    box.style.setProperty('--rc', color);
    box.classList.toggle('is-full', full);
    box.classList.toggle('is-super', sup);
    if (SM.FxAct) SM.FxAct.cardPlay(box, { color, full, sup, trigger });
  }

  function showPlayed(cid, caption, targetLine) {
    const box = $('card-play');
    box.innerHTML = '';
    box.classList.remove('is-trigger');
    const cap = document.createElement('div');
    cap.className = 'card-play__caption';
    if (Array.isArray(caption)) cap.dataset.i18nNames = '';
    cap.append(...[caption].flat());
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
    decoratePlay(box, cid, false);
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
    decoratePlay(box, cid, true);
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

  SM.Cards = { el, def: (cid) => DEFS.get(cid), showDetail, hideDetail, showPlayed, showTriggered, init, TYPE_COLOR, LOCKED_TEXT, linkify, linkHtml, register, relang };
})();
