// スーパー麻雀wiki: データの読み込み・ページの切り替え（?card=カード名 / ?page=ページ名 / ?list=版。history.pushState で移動）・
// トップ・カード一覧と検索・横のメニュー。記事の中身は smw_page.js。
// データは wiki/index.json（全記事の名前・読み・版・カードの文。サーバーの tools/build-wiki.mjs が作る）を最初に1つ読み、
// 記事の解説などは開いた時に wiki/pages/<記事ID>.json を読む
(function () {
  const SM = window.SuperMahjong;
  const W = (SM.Wiki = SM.Wiki || {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => W.Markup.esc(s);
  const ED_NAME = { kihon: '基本ルール', casual: 'かじゅある', online: 'オンライン' };
  const ED_SHORT = { kihon: '基', casual: 'か', online: 'オ' };
  const ED_ORDER = ['kihon', 'casual', 'online'];
  // 旧wikiの一覧のページは、この wiki ではカード一覧で出す
  const SPECIAL = { カード一覧: '?list=kihon', 'カード一覧(かじゅある)': '?list=casual' };
  // 旧wikiの横のメニュー・ひな形のページは出さない
  const HIDDEN_PAGES = /^(MenuBar\d|テンプレート\/)/;
  const SEEN_KEY = 'super_mahjong_wiki_seen';

  W.ED_NAME = ED_NAME;
  W.ED_ORDER = ED_ORDER;

  // ---------- 名前と記事 ----------
  /** 名前の照らし合わせ（build-wiki.mjs の normName と同じ） */
  const normName = (s) => String(s ?? '').normalize('NFKC').replace(/[《》\s･・·]/g, '').toLowerCase();
  /** 検索（全角半角・ひらがなカタカナ・大文字小文字・空白・中黒の違いを無視。ゲームのカード一覧と同じ） */
  const normQ = (s) => String(s).normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/[\s･・·]/g, '');
  W.normName = normName;

  let INDEX = { articles: [], alias: {} };
  const byId = new Map();
  const byName = new Map();   // 'c:名前' / 'p:名前' -> 記事
  const CARD_BY_KEY = new Map((window.SM_CARDS || []).map((c) => [c.key, c]));
  const CARD_BY_ID = new Map((window.SM_CARDS || []).map((c) => [c.id, c]));

  /** 名前を囲む《》を外す（両端がそろっている時だけ。「アーティファクター《翻》」の最後の》は名前の一部） */
  const stripBr = (s) => { const m = /^《([\s\S]*)》$/.exec(s); return m ? m[1] : s; };
  /**
   * 名前から記事を探す（カード → カード以外のページ → 別名の順）。
   * prefer 'p' はページを先に探す（?page= と [[ページ名]]。カードとページが同じ名前の「ドラゴン」など）。
   * 《》で囲んだ名前はいつもカードを先に探す。
   */
  W.find = (name, prefer) => {
    const raw = String(name).trim();
    if (SPECIAL[stripBr(raw)]) return { special: SPECIAL[stripBr(raw)] };
    const k = normName(raw);
    const order = prefer === 'p' && stripBr(raw) === raw ? ['p', 'c'] : ['c', 'p'];
    return byName.get(`${order[0]}:${k}`) || byName.get(`${order[1]}:${k}`) || (INDEX.alias[k] && byId.get(INDEX.alias[k])) || null;
  };
  /** 同じ名前の、もう一方の種類の記事（カード「ドラゴン」とページ「ドラゴン」） */
  W.twinOf = (a) => byName.get(`${a.k === 'c' ? 'p' : 'c'}:${normName(a.n)}`) || null;
  W.href = (a, ed) => (a.special ? a.special
    : `?${a.k === 'p' ? 'page' : 'card'}=${encodeURIComponent(a.u || a.n)}${ed ? `#ed-${ed}` : ''}`);   // 名前がとても長いカードの URL は短いページ名（u）
  W.byId = (id) => byId.get(id);
  W.cardOfKey = (key) => CARD_BY_KEY.get(key) || null;
  W.cardOfId = (cid) => CARD_BY_ID.get(cid) || null;

  // ---------- C カード ----------
  let unlocked = null;
  const unlockedSet = () => {
    if (!unlocked) { try { unlocked = new Set(SM.Missions.unlockedCIds()); } catch { unlocked = new Set(); } }
    return unlocked;
  };
  /** 記事のオンライン版に、まだ解放していない C カードがあるか */
  W.lockedCards = (a) => ((a.eds && a.eds.online && a.eds.online.keys) || [])
    .map((k) => CARD_BY_KEY.get(k)).filter((d) => d && d.c && !unlockedSet().has(d.id));
  const seen = () => { try { return new Set(JSON.parse(SM.Net.store.get(SEEN_KEY) || '[]')); } catch { return new Set(); } };
  /** 未解放の C カードの記事で、確認して閲覧したもの（次から確認を出さない） */
  W.isSeen = (a) => seen().has(a.id);
  W.markSeen = (a) => { const s = seen(); s.add(a.id); SM.Net.store.set(SEEN_KEY, JSON.stringify([...s])); };
  /** 一覧・検索で伏せるか（未解放で、まだ確認して閲覧していない） */
  const hidden = (a) => W.lockedCards(a).length > 0 && !W.isSeen(a);

  // ---------- 記事の情報 ----------
  const edsOf = (a) => ED_ORDER.filter((e) => a.eds && a.eds[e]);
  W.edsOf = edsOf;
  /** 版の表のカード（同じなら基本ルールのもの） */
  W.cardsOf = (a, ed) => {
    const e = a.eds[ed];
    if (!e) return [];
    if (e.same && a.eds.kihon) return a.eds.kihon.cards || [];
    return e.cards || [];
  };
  /** 一覧に出すタイプ（版ごと） */
  function typesOf(a, ed) {
    if (ed === 'online') return (a.eds.online.keys || []).map((k) => CARD_BY_KEY.get(k)).filter(Boolean).map((d) => d.type);
    return W.cardsOf(a, ed).map((c) => c.t).filter(Boolean);
  }
  /** 一覧の小さい画像（only で版を決めると、その版の画像だけ） */
  function thumbOf(a, only) {
    for (const ed of only ? [only] : edsOf(a)) {
      if (ed === 'online') {
        const d = CARD_BY_KEY.get(a.eds.online.keys[0]);
        if (!d) continue;
        if (hidden(a)) return 'data/card_img/locked.webp';
        if (d.img) return `data/card_img/${encodeURIComponent(d.img)}`;
        continue;
      }
      const c = W.cardsOf(a, ed).find((x) => x.img);
      if (c) return `wiki/img/${c.img}`;
    }
    return null;
  }
  W.thumbOf = thumbOf;
  /** 読み（並べ替え用。カタカナ） */
  const readingOf = (a) => normQ(a.r || (a.eds.casual && a.eds.casual.r) || a.n);
  /** 検索の対象の文 */
  const hay = new Map();
  function hayOf(a) {
    const lock = hidden(a);
    const key = `${a.id}:${lock ? 1 : 0}`;
    if (hay.has(key)) return hay.get(key);
    const parts = [a.n, a.r || ''];
    for (const ed of edsOf(a)) {
      const e = a.eds[ed];
      if (e.n) parts.push(e.n);
      if (e.r) parts.push(e.r);
      if (ed === 'online') {
        for (const k of e.keys || []) { const d = CARD_BY_KEY.get(k); if (d) parts.push(d.name, d.type, lock ? '' : d.text); }
      } else for (const c of [...W.cardsOf(a, ed), ...(e.old || [])]) parts.push(c.n || '', c.t || '', c.x || '', c.inv || '');   // 畳んだ旧版・名称変更後のカードも探せる
    }
    if (!lock) parts.push(...(a.tags || []));
    const h = normQ(parts.join('\n'));
    hay.set(key, h);
    return h;
  }

  // ---------- 評価とコメントの数（サーバーの wikiTop） ----------
  let TOP = null;
  W.Net.on('wikiTop', (m) => {
    TOP = m;
    if (current.view === 'top') { renderRecent(); paintTodayRate(); }
    if (current.view === 'list') renderListBody();
  });
  const ratingOf = (a, ed) => {
    const r = TOP && TOP.ratings[a.id];
    if (!r) return null;
    if (ed && ed !== 'all') return r[ed] || null;
    // すべての版: 人数で重みを付けた平均
    let sum = 0;
    let n = 0;
    for (const [avg, cnt] of Object.values(r)) { sum += avg * cnt; n += cnt; }
    return n ? [Math.round((sum / n) * 100) / 100, n] : null;
  };
  const commentCount = (a) => ((TOP && TOP.commentCounts[a.id]) || 0);

  // ---------- 画面 ----------
  const current = { view: null };
  W.current = current;
  const main = () => $('w-main');
  function setTitle(t) { document.title = t ? `${t} - スーパー麻雀wiki` : 'スーパー麻雀wiki'; }
  W.setTitle = setTitle;

  /** 移動（記事の中のリンク・メニュー） */
  function go(href, { replace = false } = {}) {
    const url = new URL(href, location.href);
    if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
    route();
    if (!url.hash) window.scrollTo(0, 0);
  }
  W.go = go;

  function route() {
    const q = new URLSearchParams(location.search);
    closeMenu();
    if (q.has('card')) { current.view = 'card'; W.Page.showCard(q.get('card')); } else if (q.has('page')) {
      const name = q.get('page');
      if (SPECIAL[name]) { go(SPECIAL[name], { replace: true }); return; }
      current.view = 'page';
      W.Page.showPage(name);
    } else if (q.has('list')) { current.view = 'list'; showList(q); } else { current.view = 'top'; showTop(); }
    // 版などの見出しへ
    if (location.hash) {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (el) requestAnimationFrame(() => el.scrollIntoView());
    }
    const s = $('w-q');
    if (s && current.view !== 'list') s.value = '';
  }
  W.route = route;

  // ---------- 今日の一枚 ----------
  // wiki に載っているすべてのカードの記事から、日付ごとに1枚（日本時間の0時で切り替わる。誰が開いても同じ日は同じカード）。
  // 日付と記事IDのハッシュがいちばん小さい記事にするので、カードの記事が増えても、その日の1枚はまず変わらない。
  // 版（基本ルール・かじゅある・オンライン）は、その記事にある版から日付でランダムに1つ選ぶ
  const hash32 = (s) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
  };
  const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  function cardOfTheDay(day) {
    let best = null;
    let bh = Infinity;
    for (const a of INDEX.articles) {
      if (a.k !== 'c') continue;
      const h = hash32(`${day}:${a.id}`);
      if (h < bh) { bh = h; best = a; }
    }
    if (!best) return null;
    const eds = edsOf(best);
    return { a: best, ed: eds[hash32(`${day}:ed`) % eds.length] };
  }
  W.cardOfTheDay = cardOfTheDay;
  /** 今日の一枚の「カード解説」: { aid, pf（元データの記事）, sv（サーバーの記事。編集した解説はこちらが先） }。出さない時は null */
  let todayNote = null;
  let todayPick = null;   // { a, ed }（評価を出すため）
  function todayHtml() {
    todayNote = null;
    todayPick = null;
    const day = todayJst();
    const pick = cardOfTheDay(day);
    if (!pick) return '';
    const { a, ed } = pick;
    const e = a.eds[ed];
    const lock = hidden(a);
    const name = e.n || a.n;
    let type = '';
    let text = '';
    if (ed === 'online') {
      const d = CARD_BY_KEY.get((e.keys || [])[0]);
      if (d) { type = d.type; text = d.text; }
    } else {
      const c = W.cardsOf(a, ed)[0];
      if (c) { type = c.t || ''; text = c.x || ''; }
    }
    if (lock) text = SM.Cards.LOCKED_TEXT;
    const img = thumbOf(a, ed) || thumbOf(a);
    todayPick = pick;
    if (!lock) todayNote = { aid: a.id, pf: null, sv: null };   // 未解放の C カードは解説も伏せる
    return `<section class="w-box w-today" data-ed="${ed}">
        <h2>今日の一枚 <small class="w-muted">${day.replace(/-/g, '/')}</small></h2>
        <a class="w-today__card" href="${esc(W.href(a, ed))}" data-nav>
          <span class="w-today__img">${img ? `<img src="${esc(img)}" alt="">` : '<span class="w-noimg">NO IMAGE</span>'}</span>
          <span class="w-today__body">
            <span class="w-today__name">${lock ? '<span class="w-lock" title="ミッションで解放していないカード">🔒</span>' : ''}${esc(name)}</span>
            <span class="w-today__meta"><span class="w-today__ed">${ED_NAME[ed]}</span>${type && !lock ? ` ${esc(type)}` : ''}</span>
            <span id="w-today-rate" class="w-today__rate"></span>
            <span class="w-today__text">${esc(text)}</span>
          </span>
        </a>
        <div id="w-today-note" class="w-today__note" hidden></div>
      </section>`;
  }
  /** 評価（その版の★の平均と人数。サーバーの wikiTop が届いてから） */
  function paintTodayRate() {
    const el = $('w-today-rate');
    if (!el || !todayPick || !TOP || current.view !== 'top') return;
    const r = ratingOf(todayPick.a, todayPick.ed);
    el.innerHTML = r
      ? `<span class="w-star">★${r[0].toFixed(2)}</span> <span class="w-muted">（${r[1]}人が評価）</span>`
      : '<span class="w-muted">まだ評価がありません</span>';
  }
  /** カード解説があれば出す（記事の「カード解説」の欄と同じ文。サーバーで編集されていればその文） */
  function paintTodayNote() {
    const el = $('w-today-note');
    if (!el || !todayNote || current.view !== 'top') return;
    const s = todayNote.sv && todayNote.sv.secs && todayNote.sv.secs.note;
    const p = todayNote.pf && todayNote.pf.secs && todayNote.pf.secs.note;
    const text = s ? s.text : (p ? p.text : '');
    const ai = !s && Boolean(p && p.ai);
    if (!text) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = `<h3>カード解説</h3><div class="w-text">${W.Markup.render(text)}</div>`
      + (ai ? '<p class="w-ai" title="空いていた欄を AI（Claude）が埋めた文です。編集して保存すると、この印は消えます">AIが書いた文です</p>' : '');
  }
  W.Net.on('wikiPage', (m) => {
    if (!todayNote || m.aid !== todayNote.aid) return;
    todayNote.sv = m;
    paintTodayNote();
  });

  // ---------- トップ ----------
  function showTop() {
    setTitle('');
    const topPage = INDEX.articles.find((a) => a.k === 'p' && a.n === 'トップページ');
    main().innerHTML = `
      <h1 class="w-title">スーパー麻雀wiki</h1>
      <p class="w-lead">オンライン対戦麻雀「<a href="super_mahjong.html" target="_blank" rel="noopener">スーパー麻雀</a>」と、その前身の紙のカードゲームのカードをまとめた wiki です。
        紙の版の記事は、以前の <a href="https://seesaawiki.jp/super-mahjong-wiki/" target="_blank" rel="noopener noreferrer">スーパー麻雀wiki（seesaawiki）</a> から写したものです。</p>
      ${todayHtml()}
      <section class="w-box w-about">
        <h2>この wiki について</h2>
        <ul>
          <li>カードのテキスト・画像は編集できません。解説・元ネタ・関連項目は、編集用のパスワードを知っている人が編集できます。</li>
          <li>コメントと★評価は、ゲームを一度開いた人ができます。名前とアイコンはゲームで設定しているものが出ます。</li>
          <li>「AIが書いた文です」の印がある文は、空いていた欄を AI（Claude）が埋めたものです。誤りがあるかもしれません。</li>
          <li>ミッションで解放していない C カードの記事を開く時は、確かめてから表示します。</li>
        </ul>
      </section>
      ${topPage ? '<div id="w-topimg" class="w-topimg"></div>' : ''}
      <div class="w-topgrid">
        <section class="w-box"><h2>最近の更新</h2><div id="w-recent-edits" class="w-recent"><p class="w-muted">読み込んでいます…</p></div></section>
        <section class="w-box"><h2>最近のコメント</h2><div id="w-recent-comments" class="w-recent"><p class="w-muted">読み込んでいます…</p></div></section>
      </div>`;
    // 旧wikiのトップページの文は出さず、そこにあった画像だけを置く
    if (topPage) {
      const tmp = document.createElement('div');
      W.Page.loadPageHtml(topPage, tmp).then(() => {
        const a = tmp.querySelector('a:has(> img)');
        const box = $('w-topimg');
        if (!a || !box || box.firstChild || current.view !== 'top') return;
        a.querySelector('img').alt = '『ココヤマ ～闇に降り立った天才～』（漫画の下書き）';
        box.appendChild(a);
      });
    }
    renderRecent();
    paintTodayRate();
    W.Net.request({ type: 'wikiTop' });
    if (todayNote) {
      const mine = todayNote;
      W.Page.loadPageFile(mine.aid).then((pf) => { if (todayNote === mine) { mine.pf = pf; paintTodayNote(); } }).catch(() => {});
      W.Net.request({ type: 'wikiGet', aid: mine.aid });
    }
  }
  const setNo = (s) => {
    const m = String(s).match(/第(.+)弾/);
    if (!m) return 999;
    const k = '〇一二三四五六七八九';
    let n = 0;
    for (const ch of m[1]) { if (ch === '十') n = (n || 1) * 10; else if (k.includes(ch)) n = n - (n % 10) + k.indexOf(ch); }
    return n || 998;
  };
  W.setNo = setNo;

  const when = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  W.when = when;
  const SEC_NAME = { note: 'カード解説', origin: '元ネタ', related: '関連項目', tags: 'タグ', 'ed:casual': '「かじゅある」では', 'ed:online': '「オンライン」では' };
  W.SEC_NAME = SEC_NAME;

  function renderRecent() {
    const ed = $('w-recent-edits');
    const cm = $('w-recent-comments');
    if (!ed || !cm) return;
    if (!TOP) {
      if (!W.Net.isOpen()) {
        ed.innerHTML = '<p class="w-muted">サーバーにつながると出ます</p>';
        cm.innerHTML = ed.innerHTML;
      }
      return;
    }
    const link = (aid, hash) => { const a = byId.get(aid); return a ? `<a href="${esc(W.href(a))}${hash || ''}" data-nav>${esc(hidden(a) ? `🔒${a.n}` : a.n)}</a>` : '（消えた記事）'; };
    ed.innerHTML = TOP.edits.length
      ? `<ul class="w-feed">${TOP.edits.map((e) => `<li>${link(e.aid, `#sec-${e.sec.replace(':', '-')}`)} <span class="w-muted">${esc(SEC_NAME[e.sec] || e.sec)}・${when(e.at)}</span></li>`).join('')}</ul>`
      : '<p class="w-muted">まだありません</p>';
    cm.innerHTML = TOP.comments.length
      ? `<ul class="w-feed">${TOP.comments.map((c) => `<li>${link(c.aid, '#comments')} <span class="w-muted">${esc(c.name)}・${when(c.at)}</span><br><span class="w-feed__text">${esc(c.text)}</span></li>`).join('')}</ul>`
      : '<p class="w-muted">まだありません</p>';
  }

  // ---------- カード一覧・検索 ----------
  const LIST_KEY = 'super_mahjong_wiki_listview';
  let listState = null;
  function showList(q) {
    const ed = ['kihon', 'casual', 'online'].includes(q.get('list')) ? q.get('list') : 'all';
    listState = { ed, set: q.get('set') || '', type: q.get('type') || '', q: q.get('q') || '', sort: q.get('sort') || 'name', view: SM.Net.store.get(LIST_KEY) === 'grid' ? 'grid' : 'table' };
    setTitle(listState.q ? `「${listState.q}」の検索` : `カード一覧（${ed === 'all' ? 'すべて' : ED_NAME[ed]}）`);
    const sets = [];
    for (const a of INDEX.articles) for (const s of (a.k === 'c' && a.eds.kihon && a.eds.kihon.sets) || []) if (!sets.includes(s)) sets.push(s);
    sets.sort((x, y) => setNo(x) - setNo(y));
    main().innerHTML = `
      <h1 class="w-title">カード一覧</h1>
      <div class="w-filter">
        <div class="w-tabs" role="tablist">${['all', ...ED_ORDER].map((e) => `<button type="button" role="tab" data-ed="${e}" class="${e === ed ? 'is-on' : ''}" aria-selected="${e === ed}">${e === 'all' ? 'すべて' : ED_NAME[e]}</button>`).join('')}</div>
        <div class="w-filter__row">
          <input id="w-list-q" type="search" placeholder="名前・読み・テキストで絞り込み" value="${esc(listState.q)}" aria-label="絞り込み">
          <select id="w-list-set" aria-label="弾" ${ed === 'kihon' ? '' : 'hidden'}><option value="">すべての弾</option>${sets.map((s) => `<option${s === listState.set ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
          <select id="w-list-type" aria-label="タイプ"></select>
          <select id="w-list-sort" aria-label="並べ替え">
            <option value="name">読みの順</option><option value="rating">評価の高い順</option><option value="comments">コメントの多い順</option>
          </select>
          <button type="button" id="w-list-view" class="w-btn">${listState.view === 'grid' ? '表で見る' : '画像で見る'}</button>
        </div>
      </div>
      <p id="w-list-count" class="w-muted"></p>
      <div id="w-list-body"></div>`;
    $('w-list-sort').value = listState.sort;
    fillTypes();
    for (const b of main().querySelectorAll('.w-tabs button')) {
      b.addEventListener('click', () => go(listUrl({ ed: b.dataset.ed, set: '', type: '' }), { replace: true }));
    }
    let timer = null;
    $('w-list-q').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { listState.q = $('w-list-q').value; history.replaceState(null, '', listUrl({})); renderListBody(); }, 150);
    });
    $('w-list-set').addEventListener('change', () => { listState.set = $('w-list-set').value; history.replaceState(null, '', listUrl({})); renderListBody(); });
    $('w-list-type').addEventListener('change', () => { listState.type = $('w-list-type').value; history.replaceState(null, '', listUrl({})); renderListBody(); });
    $('w-list-sort').addEventListener('change', () => { listState.sort = $('w-list-sort').value; history.replaceState(null, '', listUrl({})); renderListBody(); });
    $('w-list-view').addEventListener('click', () => {
      listState.view = listState.view === 'grid' ? 'table' : 'grid';
      SM.Net.store.set(LIST_KEY, listState.view);
      $('w-list-view').textContent = listState.view === 'grid' ? '表で見る' : '画像で見る';
      renderListBody();
    });
    renderListBody();
    if (!TOP) W.Net.request({ type: 'wikiTop' });
  }
  function listUrl(o) {
    const s = { ...listState, ...o };
    const p = new URLSearchParams();
    p.set('list', s.ed);
    if (s.set && s.ed === 'kihon') p.set('set', s.set);
    if (s.type) p.set('type', s.type);
    if (s.q) p.set('q', s.q);
    if (s.sort && s.sort !== 'name') p.set('sort', s.sort);
    return `?${p.toString()}`;
  }
  function fillTypes() {
    const types = new Map();
    for (const a of INDEX.articles) {
      if (a.k !== 'c') continue;
      for (const ed of listState.ed === 'all' ? edsOf(a) : [listState.ed]) {
        if (!a.eds[ed]) continue;
        for (const t of typesOf(a, ed)) types.set(t, (types.get(t) || 0) + 1);
      }
    }
    const list = [...types].sort((x, y) => y[1] - x[1]);
    $('w-list-type').innerHTML = `<option value="">すべてのタイプ</option>${list.map(([t, n]) => `<option value="${esc(t)}"${t === listState.type ? ' selected' : ''}>${esc(t)}（${n}）</option>`).join('')}`;
  }
  function listed() {
    const s = listState;
    const terms = String(s.q).split(/\s+/).map(normQ).filter(Boolean);
    let list = INDEX.articles.filter((a) => {
      if (a.k !== 'c') return false;
      if (s.ed !== 'all' && !a.eds[s.ed]) return false;
      if (s.set && !(a.eds.kihon && (a.eds.kihon.sets || []).includes(s.set))) return false;
      if (s.type && !(s.ed === 'all' ? edsOf(a) : [s.ed]).some((ed) => typesOf(a, ed).includes(s.type))) return false;
      if (terms.length) { const h = hayOf(a); if (!terms.every((t) => h.includes(t))) return false; }
      return true;
    });
    const byReading = (x, y) => readingOf(x).localeCompare(readingOf(y), 'ja');
    if (s.sort === 'rating') {
      list = list.sort((x, y) => {
        const rx = ratingOf(x, s.ed);
        const ry = ratingOf(y, s.ed);
        return (ry ? ry[0] : -1) - (rx ? rx[0] : -1) || (ry ? ry[1] : 0) - (rx ? rx[1] : 0) || byReading(x, y);
      });
    } else if (s.sort === 'comments') list = list.sort((x, y) => commentCount(y) + (y.oc || 0) - commentCount(x) - (x.oc || 0) || byReading(x, y));
    else list = list.sort(byReading);
    return list;
  }
  function renderListBody() {
    const body = $('w-list-body');
    if (!body || !listState) return;
    const list = listed();
    $('w-list-count').textContent = `${list.length}件`;
    if (!list.length) { body.innerHTML = '<p class="w-muted">見つかりませんでした</p>'; return; }
    const s = listState;
    const star = (a) => { const r = ratingOf(a, s.ed); return r ? `<span class="w-star" title="${r[1]}人">★${r[0].toFixed(1)}</span>` : ''; };
    const nameOf = (a) => {
      const shown = s.ed !== 'all' && s.ed !== 'kihon' && a.eds[s.ed].n ? a.eds[s.ed].n : a.n;
      // 名前がとても長いカードは、一覧では3行までにして（全文は title に）レイアウトを崩さない。記事のページでは全文を出す
      const text = shown.length > 40 ? `<span class="w-clip" title="${esc(shown)}">${esc(shown)}</span>` : esc(shown);
      return `${hidden(a) ? '<span class="w-lock" title="ミッションで解放していないカード">🔒</span>' : ''}${text}`;
    };
    if (s.view === 'grid') {
      body.innerHTML = `<div class="w-grid">${list.map((a) => {
        const img = thumbOf(a);
        return `<a class="w-grid__item" href="${esc(W.href(a, s.ed !== 'all' ? s.ed : null))}" data-nav>`
          + `<span class="w-grid__img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<span class="w-noimg">NO IMAGE</span>'}</span>`
          + `<span class="w-grid__name">${nameOf(a)}</span>${star(a)}</a>`;
      }).join('')}</div>`;
      return;
    }
    body.innerHTML = `<div class="w-tablewrap"><table class="w-list"><thead><tr><th>名前</th><th class="w-hide-sm">読み</th><th>版</th><th>タイプ</th><th>評価</th></tr></thead><tbody>${list.map((a) => {
      const eds = edsOf(a);
      const types = [...new Set((s.ed === 'all' ? eds : [s.ed]).flatMap((ed) => typesOf(a, ed)))];
      const cc = commentCount(a);
      return `<tr><td><a href="${esc(W.href(a, s.ed !== 'all' ? s.ed : null))}" data-nav>${nameOf(a)}</a>${cc ? ` <span class="w-cc" title="コメント">💬${cc}</span>` : ''}</td>`
        + `<td class="w-hide-sm w-muted">${esc(a.r || (a.eds.casual && a.eds.casual.r) || '')}</td>`
        + `<td class="w-eds">${ED_ORDER.map((e) => `<span class="w-edb w-edb--${e}${a.eds[e] ? '' : ' is-off'}" title="${ED_NAME[e]}">${ED_SHORT[e]}</span>`).join('')}</td>`
        + `<td class="w-types">${esc(types.join('・'))}</td><td>${star(a)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  // ---------- 横のメニュー ----------
  // 「ルール・用語など」の並び（2026-12-10 ユーザー指定）: グループごとに間を空け、配列の入れ子は1段下げて出す。
  // ここに無いページ（これから増えたもの）は最後のグループの後ろに足す
  const SIDE_PAGES = [
    ['遊び方', 'デッキ構築戦', 'ドラフト戦', '没案', '投票結果'],
    ['アーティファクト', ['進化アーティファクト', 'サモン・アーティファクト', 'サモン・進化アーティファクト', 'スーパー・サモン・アーティファクト'],
      'インスタント', 'エンチャント', 'キャラクター', 'スペルカード', 'メテオバーン', ['メガメテオバーン6'], 'スペースチャージ', 'ドラゴン'],
    ['四字熟語', 'ストーンヘンジ', '【大魔法退化】', 'パンドラの箱ルーレット', '「バトル」のルール'],
  ];
  function sidePages() {
    const all = INDEX.articles.filter((a) => a.k === 'p' && !HIDDEN_PAGES.test(a.n) && !SPECIAL[a.n] && a.n !== 'トップページ');
    const byName = new Map(all.map((a) => [a.n, a]));
    const used = new Set();
    const link = (n) => { const p = byName.get(n); if (!p) return null; used.add(n); return `<a href="${esc(W.href(p))}" data-nav>${esc(p.n)}</a>`; };
    const groups = SIDE_PAGES.map((g) => {
      let html = '';
      let open = false;     // 直前の項目の <li> を開いたまま（子を入れるため）
      for (const it of g) {
        if (Array.isArray(it)) {
          const kids = it.map(link).filter(Boolean).map((l) => `<li>${l}</li>`).join('');
          if (kids && open) html += `<ul>${kids}</ul>`;
          else html += kids;   // 親が無ければ同じ高さに並べる
          continue;
        }
        if (open) html += '</li>';
        const l = link(it);
        open = !!l;
        if (l) html += `<li>${l}`;
      }
      if (open) html += '</li>';
      return `<ul class="w-sidegrp">${html}</ul>`;
    });
    const rest = all.filter((a) => !used.has(a.n));
    if (rest.length) groups.push(`<ul class="w-sidegrp">${rest.map((p) => `<li><a href="${esc(W.href(p))}" data-nav>${esc(p.n)}</a></li>`).join('')}</ul>`);
    return groups.join('');
  }
  function renderSide() {
    $('w-side').innerHTML = `
      <nav aria-label="メニュー">
        <h2>メニュー</h2>
        <ul>
          <li><a href="super_mahjong_wiki.html" data-nav>トップ</a></li>
          <li><a href="?list=all" data-nav>カード一覧</a>
            <ul>${['online', 'casual', 'kihon'].map((e) => `<li data-ed="${e}"><a href="?list=${e}" data-nav>${ED_NAME[e]}</a></li>`).join('')}</ul></li>
          <li><a href="?list=all&amp;sort=rating" data-nav>評価の高いカード</a></li>
        </ul>
        <h2>ルール・用語など</h2>
        ${sidePages()}
        <h2>ゲーム</h2>
        <ul><li><a href="super_mahjong.html" target="_blank" rel="noopener">スーパー麻雀を遊ぶ</a></li></ul>
      </nav>`;
  }
  function closeMenu() { document.body.classList.remove('is-menu'); }

  // ---------- はじめ ----------
  function init() {
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[data-nav]');
      if (a && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button)) { e.preventDefault(); go(a.getAttribute('href')); return; }
      // オンライン版のカードのテキストの《カード名》: そのカードの記事へ
      const link = e.target.closest && e.target.closest('.card-link');
      if (link) {
        const d = CARD_BY_ID.get(link.dataset.cid);
        const art = d && (W.find(d.name) || W.find(d.key));
        if (art) { e.preventDefault(); go(W.href(art)); }
      }
    });
    window.addEventListener('popstate', route);
    $('w-search').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('w-q').value.trim();
      // 名前がちょうど合う記事があればそこへ
      const hit = q && W.find(q);
      if (hit && !hit.special && !hidden(hit)) { go(W.href(hit)); return; }
      go(`?list=all${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    });
    $('w-menu-btn').addEventListener('click', () => document.body.classList.toggle('is-menu'));
    $('w-side').addEventListener('click', (e) => { if (e.target === $('w-side')) closeMenu(); });
    W.Net.onStatus((s) => {
      const el = $('w-status');
      el.hidden = s === 'open' || s === 'connecting';
      el.textContent = s === 'offline' ? 'ファイルを直接開いているため、コメント・評価は使えません' : 'サーバーにつながっていません（コメント・評価・編集した解説は、つながると出ます）';
      if (s === 'open' && W.Page) W.Page.onOpen();
      if (current.view === 'top') renderRecent();
    });

    fetch('wiki/index.json', { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then((idx) => {
      INDEX = idx;
      INDEX.alias = INDEX.alias || {};
      for (const a of INDEX.articles) {
        byId.set(a.id, a);
        const k = `${a.k}:${normName(a.n)}`;
        if (!byName.has(k)) byName.set(k, a);
      }
      // カードの記事は、かじゅある・オンラインの名前でも探せる
      for (const a of INDEX.articles) {
        if (a.k !== 'c') continue;
        for (const e of Object.values(a.eds)) if (e.n && !byName.has(`c:${normName(e.n)}`)) byName.set(`c:${normName(e.n)}`, a);
      }
      renderSide();
      route();
      W.Net.connect();
    }).catch(() => {
      main().innerHTML = '<p class="w-error">wiki のデータを読み込めませんでした。時間をおいて開き直してください。</p>';
    });
  }

  W.hidden = hidden;
  W.hayOf = hayOf;
  document.addEventListener('DOMContentLoaded', init);
})();
