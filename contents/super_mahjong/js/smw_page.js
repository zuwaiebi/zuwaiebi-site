// スーパー麻雀wiki: 記事（カードの記事・カード以外のページ）。
// カードの記事: 版ごとに古い順（基本ルール → かじゅある → オンライン）にカード（画像と表。オンライン版はゲームと同じカードの見た目）と★評価と解説、
// その後に元ネタ・原案・関連項目・コメント。解説などの欄は、サーバーで編集されたものがあればそれ、無ければ元データ（旧wikiの文か AI の文）。
// 未解放の C カードの記事は、開く前に確かめる（「閲覧する」を押した記事は覚えて、次から確かめない）
(function () {
  const SM = window.SuperMahjong;
  const W = (SM.Wiki = SM.Wiki || {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => W.Markup.esc(s);
  const PASS_KEY = 'super_mahjong_wiki_pass';   // 編集用のパスワード（sessionStorage。タブを閉じるまで覚える）
  const SECTION_MAX = 2000;
  const TAG_MAX_CHARS = 24;   // タグの長さ・数の上限（サーバーの src/wiki.js と同じ）
  const TAG_MAX_COUNT = 24;
  const COMMENT_MAX = 400;
  const COMMENT_LINES = 12;

  const pageCache = new Map();   // 記事ID -> wiki/pages/<ID>.json の中身
  /** 今出している記事: { a, pf: 元データ, sv: サーバーの記事（wikiPage）, editing: 編集中の欄 -> 欄の要素 } */
  let cur = null;

  const pass = {
    get() { try { return sessionStorage.getItem(PASS_KEY); } catch { return null; } },
    set(v) { try { if (v) sessionStorage.setItem(PASS_KEY, v); else sessionStorage.removeItem(PASS_KEY); } catch { /* 覚えられない */ } },
  };

  function loadPageFile(id) {
    if (pageCache.has(id)) return Promise.resolve(pageCache.get(id));
    return fetch(`wiki/pages/${id}.json`, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then((pf) => { pageCache.set(id, pf); return pf; });
  }

  function toast(text) {
    const t = $('w-toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  W.toast = toast;

  // ---------- 開く ----------
  function notFound(name) {
    W.setTitle('記事が見つかりません');
    $('w-main').innerHTML = `<h1 class="w-title">記事が見つかりません</h1>
      <p>「${esc(name)}」の記事はありません。</p>
      <p><a href="?list=all&amp;q=${encodeURIComponent(name)}" data-nav>「${esc(name)}」で検索する</a></p>`;
  }

  function showCard(name) {
    const a = W.find(name);
    if (a && a.special) { W.go(a.special, { replace: true }); return; }
    // カードの記事が無く、同じ名前のページがある時はそのページへ
    if (a && a.k === 'p') { W.go(W.href(a) + location.hash, { replace: true }); return; }
    if (!a) { cur = null; notFound(name); return; }
    // 別名（かじゅある・オンラインの名前など）で開いた時は、記事の名前の URL にする
    if (name !== (a.u || a.n)) history.replaceState(null, '', W.href(a) + location.hash);
    cur = { a, pf: pageCache.get(a.id) || null, sv: null, editing: new Map() };
    if (W.lockedCards(a).length && !W.isSeen(a)) { gate(a); return; }
    renderCard();
  }

  /** 未解放の C カードの記事を開く前の確かめ */
  function gate(a) {
    W.setTitle('確認');
    $('w-main').innerHTML = '<p class="w-muted">　</p>';
    const box = $('w-gate');
    box.hidden = false;
    const ok = $('w-gate-ok');
    const back = $('w-gate-back');
    const done = () => { box.hidden = true; ok.onclick = null; back.onclick = null; };
    ok.onclick = () => { done(); W.markSeen(a); if (cur && cur.a === a) renderCard(); };
    back.onclick = () => {
      done();
      if (history.length > 1) history.back(); else W.go('super_mahjong_wiki.html', { replace: true });
    };
    ok.focus();
  }

  // ---------- カードの記事 ----------
  function renderCard() {
    const { a } = cur;
    W.setTitle(a.n);
    const eds = W.edsOf(a);
    const ruby = a.r || (a.eds.casual && a.eds.casual.r) || '';
    $('w-main').innerHTML = `<article class="w-article">
      ${ruby ? `<p class="w-ruby">${esc(ruby)}</p>` : ''}
      <h1 class="w-title">《${esc(a.n)}》</h1>
      ${eds.length > 1 ? `<nav class="w-jump" aria-label="版">${eds.map((e) => `<a href="#ed-${e}" data-ed="${e}">${W.ED_NAME[e]}</a>`).join('')}</nav>` : ''}
      ${twinNote(a)}
      ${eds.map((ed, i) => edBlock(a, ed, i === 0)).join('')}
      <section class="w-part">${secBox('origin')}</section>
      <section class="w-part" id="w-gen" hidden><h2 class="w-part__h">原案</h2><div class="w-text" id="w-gen-text"></div><p class="w-note">原案は編集できません。</p></section>
      <section class="w-part">${secBox('related')}</section>
      ${commentsBox()}
      <section class="w-part w-tagpart">${secBox('tags')}</section>
    </article>`;
    for (const ed of eds) {
      const box = $(`w-cards-${ed}`);
      if (ed === 'online') for (const k of a.eds.online.keys || []) box.appendChild(onlineCard(k));
    }
    for (const box of document.querySelectorAll('#w-main [data-slides]')) initSlides(box);
    bindArticle();
    renderDynamic();
    loadPageFile(a.id).then((pf) => { if (cur && cur.a === a) { cur.pf = pf; renderDynamic(); } }).catch(() => {
      if (cur && cur.a === a) toast('解説を読み込めませんでした');
    });
    W.Net.request({ type: 'wikiGet', aid: a.id });
  }

  function edBlock(a, ed, first) {
    const e = a.eds[ed];
    const sets = ed === 'kihon' && e.sets && e.sets.length ? `<small class="w-sets-inline">${e.sets.map(esc).join('・')}</small>` : '';
    const head = first ? W.ED_NAME[ed] : `「${W.ED_NAME[ed]}」では`;
    let cards = '';
    if (ed !== 'online') {
      const list = W.cardsOf(a, ed);
      cards = list.map((c, i) => cardBox(a, ed, c, i)).join('');
      if (e.same) cards = `<p class="w-note">カードのテキストは基本ルールと同じです${e.n ? `（名前は《${esc(e.n)}》）` : ''}${e.t ? `。タイプは「${esc(e.t)}」` : ''}。</p>${cards}`;
    }
    return `<section class="w-part w-ed" id="ed-${ed}" data-ed="${ed}">
      <h2 class="w-part__h">${head} ${sets}</h2>
      <div class="w-ed__cards${ed === 'online' ? ' w-ed__cards--online' : ''}" id="w-cards-${ed}">${cards}</div>
      <div class="w-rate" data-ed="${ed}"></div>
      ${secBox(first ? 'note' : `ed:${ed}`)}
      ${oldVersions(a, ed, e)}
    </section>`;
  }

  /** エラッタ前の旧版のカード: 解説の欄の下に、畳んで載せる */
  function oldVersions(a, ed, e) {
    return (e.old || []).map((c) => `<details class="w-oldver"><summary>${esc(c.lbl || '旧版のカード')}</summary><div class="w-oldver__body">${cardBox(a, ed, c, 1)}</div></details>`).join('');
  }

  /** 紙の版のカード（作り直した画像と表） */
  function cardBox(a, ed, c, i) {
    const name = c.n || (a.eds[ed] && a.eds[ed].n) || a.n;
    // 版の読みは版の名前のもの（名前の違うカード（かじゅあるで名前を変えたものなど）には使わない）
    const ruby = c.r || (!c.n && a.eds[ed] && a.eds[ed].r) || '';
    const img = c.noimg ? '' : !c.img ? '<div class="w-card__img w-card__img--none"><span class="w-noimg">NO IMAGE</span></div>'
      : c.more && c.more.length ? slides([c.img, ...c.more], name)
        : `<a class="w-card__img" href="wiki/img/${esc(c.img)}" target="_blank" rel="noopener"><img src="wiki/img/${esc(c.img)}" alt="《${esc(name)}》のカード画像" loading="${i ? 'lazy' : 'eager'}"></a>`;
    // 注釈（解放前⇒…・※デッキ構築戦制限カードなど）は、表のテキストから分けて、表の下に帯で出す
    const { body, notes } = splitNotes(c.x);
    // 発案者の欄: 1行目が発案者、あとの行（エラッタの経緯など）は備考
    const inv = String(c.inv || '').split('\n').map((s) => s.trim()).filter(Boolean);
    return `<div class="w-card">${img}
      <div class="w-card__info">
        <table class="w-cardtable">
          <tr><th>カード名</th><td>${esc(name)}${ruby ? `<br><small class="w-muted">${esc(ruby)}</small>` : ''}</td></tr>
          <tr><th>タイプ</th><td>${esc(c.t || (a.eds[ed] && a.eds[ed].t) || '')}</td></tr>
          ${c.sz ? `<tr><th>SIZE</th><td class="w-cardsize">${esc(c.sz)}</td></tr>` : ''}
          <tr><th>テキスト</th><td class="w-cardtext">${textHtml(body)}</td></tr>
          ${inv[0] ? `<tr><th>発案者</th><td>${esc(inv[0])}</td></tr>` : ''}
          ${inv.length > 1 ? `<tr><th>備考</th><td>${inv.slice(1).map(esc).join('<br>')}</td></tr>` : ''}
        </table>
        ${notesHtml(notes)}
      </div></div>`;
  }

  // ---------- カードの文の注釈 ----------
  // カードの文のうち注釈にあたる行は、カード情報の表の下に帯（バナー）で分けて出す:
  //   「解放前⇒《…》」「覚醒後⇒《…》」など前後の行（版の色の薄いベタ塗り）・
  //   「※デッキ構築戦制限カード」など「※」で始まる行（版の色の濃いベタ塗り）
  //   括弧だけの行（ゲーム開始時の置き方などのルールの補足）は、ユーザー指定で今までどおりテキストの中に残す
  const NOTE_CHANGE = /^(.{1,6}[前後])\s*[⇒→]/;
  const NOTE_MARK = /^\*{0,2}※/;
  function splitNotes(text) {
    const body = [];
    const notes = [];
    for (const l of String(text ?? '').split('\n')) {
      if (NOTE_CHANGE.test(l.trim()) || NOTE_MARK.test(l.trim())) notes.push(l.trim());
      else body.push(l);
    }
    while (body.length && !body[body.length - 1].trim()) body.pop();
    return { body, notes };
  }
  /** カードの文の行 → 表のマスの中身（行は <br> でつなぐ。*…* だけの行はフレーバーテキスト） */
  const textHtml = (lines) => lines.map((l) => {
    const t = l.trim();
    return /^\*[^*].*\*$/.test(t) ? `<span class="w-flavor">${esc(t.slice(1, -1))}</span>` : W.Markup.inline(l);
  }).join('<br>');
  /** 注釈の帯（notes: 行の文字列。extra: { t: 文, cls } を足す）。「※」の行は濃いベタ塗り、「解放前⇒」などは薄いベタ塗り */
  function notesHtml(notes, extra = []) {
    const items = [
      ...notes.map((l) => ({ t: l.replace(/^\*\*(.*)\*\*$/, '$1'), cls: NOTE_MARK.test(l) ? ' w-cardnote--rule' : ' w-cardnote--change' })),
      ...extra,
    ];
    return items.length ? `<div class="w-cardnotes">${items.map((n) => `<div class="w-cardnote${n.cls || ''}">${W.Markup.inline(n.t)}</div>`).join('')}</div>` : '';
  }

  // ---------- 別のイラストがあるカードの画像（スライドショー） ----------
  // 横に並べた画像をスクロール（スワイプ・トラックパッド）で切り替え、1枚ずつ止める（scroll-snap）。
  // ‹ › のボタン・下の点・左右の矢印キー、マウスはドラッグでも切り替える。画像を押すと大きな画像（新しいタブ）
  function slides(imgs, name) {
    const n = imgs.length;
    return `<div class="w-card__img w-slides" data-slides>
      <div class="w-slides__view">
        <div class="w-slides__track" tabindex="0" role="group" aria-roledescription="スライドショー" aria-label="《${esc(name)}》のイラスト（${n}枚。左右にスライドして切り替え）">
          ${imgs.map((src, k) => `<a class="w-slides__item" href="wiki/img/${esc(src)}" target="_blank" rel="noopener" draggable="false"><img src="wiki/img/${esc(src)}" alt="《${esc(name)}》のカード画像（${k + 1}/${n}）" draggable="false"></a>`).join('')}
        </div>
        <button type="button" class="w-slides__btn w-slides__btn--prev" data-slide="-1" aria-label="前のイラスト">‹</button>
        <button type="button" class="w-slides__btn w-slides__btn--next" data-slide="1" aria-label="次のイラスト">›</button>
      </div>
      <div class="w-slides__bar">
        <span class="w-slides__dots">${imgs.map((_, k) => `<button type="button" class="w-slides__dot" data-slide-to="${k}" aria-label="${k + 1}枚目のイラスト"></button>`).join('')}</span>
        <span class="w-slides__count" aria-live="polite"></span>
      </div>
    </div>`;
  }
  function initSlides(box) {
    const track = box.querySelector('.w-slides__track');
    const n = track.children.length;
    const width = () => Math.max(1, track.clientWidth);
    const at = () => Math.min(n - 1, Math.max(0, Math.round(track.scrollLeft / width())));
    const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
    const show = () => {
      const k = at();
      box.querySelector('[data-slide="-1"]').disabled = k === 0;
      box.querySelector('[data-slide="1"]').disabled = k === n - 1;
      box.querySelectorAll('[data-slide-to]').forEach((d, j) => { if (j === k) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
      box.querySelector('.w-slides__count').textContent = `${k + 1} / ${n}`;
    };
    const go = (k) => track.scrollTo({ left: Math.min(n - 1, Math.max(0, k)) * width(), behavior: smooth() });
    let frame = 0;
    let drag = null;   // マウスのドラッグ { x, left, from, moved, id }
    track.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; show(); }); }, { passive: true });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-slide], [data-slide-to]');
      if (b) { go(b.dataset.slideTo != null ? Number(b.dataset.slideTo) : at() + Number(b.dataset.slide)); return; }
      // ドラッグした後の離した所は画像を開かない
      if (drag && drag.moved) { e.preventDefault(); drag = null; }
    });
    track.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      go(at() + (e.key === 'ArrowRight' ? 1 : -1));
    });
    // マウスのドラッグ（タッチ・ペンはブラウザのスクロールのまま）
    track.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, left: track.scrollLeft, from: at(), moved: false, id: e.pointerId };
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.moved) { drag.moved = true; track.classList.add('is-drag'); track.setPointerCapture(e.pointerId); }
      track.scrollLeft = drag.left - dx;
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) { drag = null; return; }
      track.classList.remove('is-drag');
      const dx = e.clientX - drag.x;
      // 少し動かしただけでも、動かした向きの隣へ
      go(Math.abs(dx) > width() * 0.15 ? drag.from + (dx < 0 ? 1 : -1) : drag.from);
      // click は離した後に来る（来なければ次に押した時に消す）
      setTimeout(() => { drag = null; }, 0);
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    show();
  }

  /** オンライン版のカード（ゲームと同じ見た目） */
  function onlineCard(key) {
    const d = W.cardOfKey(key);
    const wrap = document.createElement('div');
    wrap.className = 'w-card w-card--online';
    if (!d) { wrap.textContent = `（${key}）`; return wrap; }
    const art = document.createElement('div');
    art.className = 'w-online';
    art.appendChild(SM.Cards.el(d.id, { size: 'full', detail: false }));
    wrap.appendChild(art);
    // 右にカード情報の表（旧wikiの版と同じ形）。文のカードごとに変わる数 {3} は書いてある数で出す（クエストの残り回数など）
    const { body, notes } = splitNotes(String(d.text || '').replace(/\{(\d+)\}/g, '$1'));
    const info = document.createElement('div');
    info.className = 'w-card__info';
    info.innerHTML = `<table class="w-cardtable">
        <tr><th>カード名</th><td>${esc(d.name)}</td></tr>
        <tr><th>タイプ</th><td>${esc(d.type)}</td></tr>
        <tr><th>テキスト</th><td class="w-cardtext">${textHtml(body)}</td></tr>
      </table>${notesHtml(notes, d.c ? [{ t: 'C カード（ミッションを進めると使えるようになるカード）' }] : [])}`;
    wrap.appendChild(info);
    return wrap;
  }

  // ---------- 解説などの欄 ----------
  const SEC_TITLE = { note: 'カード解説', origin: '元ネタ', related: '関連項目', tags: 'タグ', 'ed:casual': '解説', 'ed:online': '解説' };
  /** タグの欄の文 → タグの一覧（改行・空白・読点区切り。先頭の # は除く。同じものは1つに） */
  const parseTags = (text) => [...new Set(String(text || '').split(/[\s　,、，]+/).map((t) => t.replace(/^[#＃]+/, '')).filter(Boolean))];
  const tagsHtml = (tags) => `<p class="w-tags">${tags.map((t) => `<a href="?list=all&amp;q=${encodeURIComponent(t)}" data-nav>${esc(t)}</a>`).join('')}</p>`;
  function secBox(sec) {
    const big = sec === 'origin' || sec === 'related';
    const h = big ? 'h2' : 'h3';
    return `<div class="w-sec" data-sec="${sec}" id="sec-${sec.replace(':', '-')}">
      <div class="w-sec__head"><${h} class="${big ? 'w-part__h' : 'w-sec__h'}">${SEC_TITLE[sec]}</${h}><button type="button" class="w-editbtn" data-edit="${sec}">編集</button></div>
      <div class="w-sec__body"></div></div>`;
  }

  /** 欄の今の文: { text, at（サーバーの版。まだ編集されていなければ 0）, ai, from } */
  function secText(sec) {
    const s = cur.sv && cur.sv.secs[sec];
    if (s) return { text: s.text, at: s.at, ai: false, from: 'server' };
    const p = cur.pf && cur.pf.secs && cur.pf.secs[sec];
    return { text: p ? p.text : '', at: 0, ai: Boolean(p && p.ai), from: p ? 'source' : null };
  }

  function renderSec(el) {
    const sec = el.dataset.sec;
    if (cur.editing.has(sec)) return;
    const body = el.querySelector('.w-sec__body');
    const t = secText(sec);
    if (!cur.pf && !cur.sv) { body.innerHTML = '<p class="w-muted">読み込んでいます…</p>'; return; }
    if (sec === 'tags') {
      const tags = parseTags(t.text);
      body.innerHTML = tags.length ? tagsHtml(tags) : '<p class="w-muted w-empty">タグはありません</p>';
      return;
    }
    body.innerHTML = (t.text ? `<div class="w-text">${W.Markup.render(t.text)}</div>` : '<p class="w-muted w-empty">まだ書かれていません</p>')
      + (t.ai ? '<p class="w-ai" title="空いていた欄を AI（Claude）が埋めた文です。編集して保存すると、この印は消えます">AIが書いた文です</p>' : '');
  }

  function renderDynamic() {
    if (!cur) return;
    for (const el of document.querySelectorAll('.w-sec')) renderSec(el);
    const gen = $('w-gen');
    if (gen && cur.pf && cur.pf.gen) { gen.hidden = false; $('w-gen-text').innerHTML = W.Markup.render(cur.pf.gen); }
    for (const el of document.querySelectorAll('.w-rate')) renderRate(el);
    renderComments();
    twinShown();
  }

  // ---------- ★評価 ----------
  function renderRate(el) {
    const ed = el.dataset.ed;
    const r = cur.sv && cur.sv.ratings[ed];
    const avg = r && r.count ? `<span class="w-rate__avg">★${r.avg.toFixed(2)}<small>（${r.count}人）</small></span>` : '<span class="w-rate__avg w-muted">まだ評価がありません</span>';
    let mine = '';
    if (!W.Net.isOpen()) mine = '';
    else if (!W.Net.registered()) mine = '<span class="w-muted w-small">評価するには、先に<a href="super_mahjong.html" target="_blank" rel="noopener">ゲーム</a>を一度開いてください</span>';
    else {
      const m = r ? r.mine : 0;
      mine = `<span class="w-stars" role="group" aria-label="${W.ED_NAME[ed]}の評価をつける">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="w-starbtn${n <= m ? ' is-on' : ''}" data-stars="${n}" aria-label="★${n}" aria-pressed="${n === m}">★</button>`).join('')}</span>`
        + (m ? '<button type="button" class="w-linkbtn" data-stars="0">取り消す</button>' : '<span class="w-muted w-small">押して評価</span>');
    }
    el.innerHTML = `<span class="w-rate__label">${W.ED_NAME[ed]}の評価</span>${avg}${mine}`;
  }

  // ---------- コメント ----------
  function commentsBox() {
    return `<section class="w-part w-comments" id="comments">
      <h2 class="w-part__h">コメント</h2>
      <div id="w-comment-list"></div>
      <div id="w-comment-form-wrap"></div>
      <details class="w-oldc" id="w-oldc" hidden><summary>旧wikiのコメント（過去ログ）</summary><div id="w-oldc-list"></div></details>
    </section>`;
  }

  const commentHtml = (text) => String(text).split('\n').map((l) => W.Markup.inline(l)).join('<br>');

  function renderComments() {
    const list = $('w-comment-list');
    if (!list || !cur) return;
    const sv = cur.sv;
    const authed = Boolean(pass.get());
    if (!sv) list.innerHTML = W.Net.isOpen() ? '<p class="w-muted">読み込んでいます…</p>' : '<p class="w-muted">サーバーにつながると出ます</p>';
    else if (!sv.comments.length) list.innerHTML = '<p class="w-muted">まだコメントはありません</p>';
    else {
      list.innerHTML = '';
      const ul = document.createElement('ul');
      ul.className = 'w-clist';
      for (const c of sv.comments) {
        const li = document.createElement('li');
        li.className = `w-c${c.mine ? ' is-mine' : ''}`;
        li.appendChild(SM.Icons.el(c.icon, 'w-c__icon'));
        const box = document.createElement('div');
        box.className = 'w-c__box';
        box.innerHTML = `<div class="w-c__meta"><b class="w-c__name">${esc(c.name)}</b><span class="w-muted">${W.when(c.at)}</span>`
          + `${c.mine || authed ? `<button type="button" class="w-linkbtn" data-del="${c.id}">削除</button>` : ''}</div>`
          + `<div class="w-c__text">${commentHtml(c.text)}</div>`;
        li.appendChild(box);
        ul.appendChild(li);
      }
      list.appendChild(ul);
    }
    // 書く欄（書いている途中の文は消さない）
    const wrap = $('w-comment-form-wrap');
    const state = W.Net.isOpen() ? (W.Net.registered() ? 'form' : 'noid') : 'off';
    if (wrap.dataset.state !== state) {
      wrap.dataset.state = state;
      if (state === 'form') {
        wrap.innerHTML = `<form class="w-cform" id="w-cform">
          <div class="w-cform__me"><span id="w-me-icon"></span><span><b>${esc(W.Net.myName())}</b> として書きます <span class="w-muted w-small">（ゲームで設定している名前とアイコン）</span></span></div>
          <textarea id="w-ctext" rows="3" maxlength="${COMMENT_MAX}" placeholder="コメントを書く（${COMMENT_MAX}文字まで）"></textarea>
          <div class="w-cform__foot"><span class="w-muted w-small" id="w-ccount">0/${COMMENT_MAX}</span><button type="submit" class="main-button w-btn-main">書き込む</button></div>
        </form>`;
        $('w-me-icon').appendChild(SM.Icons.el(W.Net.myIcon(), 'w-c__icon'));
        $('w-ctext').addEventListener('input', () => { $('w-ccount').textContent = `${[...$('w-ctext').value].length}/${COMMENT_MAX}`; });
        $('w-cform').addEventListener('submit', (e) => { e.preventDefault(); postComment(); });
      } else if (state === 'noid') {
        wrap.innerHTML = '<p class="w-muted">コメントするには、先に<a href="super_mahjong.html" target="_blank" rel="noopener">ゲーム</a>を一度開いてください（名前とアイコンはゲームのものが出ます）。</p>';
      } else wrap.innerHTML = '';
    }
    // 旧wikiのコメント
    const old = (cur.pf && cur.pf.old) || [];
    const oc = $('w-oldc');
    if (old.length && oc.hidden) {
      oc.hidden = false;
      oc.querySelector('summary').textContent = `旧wikiのコメント（過去ログ・${old.length}件）`;
      $('w-oldc-list').innerHTML = `<ul class="w-clist w-clist--old">${old.map((c) => `<li class="w-c"><div class="w-c__box"><div class="w-c__meta"><b class="w-c__name">${esc(c.name || '名無し')}</b><span class="w-muted">${esc(c.at || c.date || '')}</span></div><div class="w-c__text">${commentHtml(c.text || '')}</div></div></li>`).join('')}</ul>`;
    }
  }

  let posting = false;
  function postComment() {
    const ta = $('w-ctext');
    const text = ta.value.trim();
    if (!text) return;
    if ([...text].length > COMMENT_MAX || text.split('\n').length > COMMENT_LINES) { toast(`コメントは${COMMENT_MAX}文字・${COMMENT_LINES}行までです`); return; }
    if (posting) return;
    const ok = W.Net.send({ type: 'wikiComment', aid: cur.a.id, text });
    if (!ok) { toast('サーバーにつながっていないため、書き込めませんでした'); return; }
    posting = true;
    ta.disabled = true;
  }

  // ---------- 編集 ----------
  /** パスワードを確かめてから cb（覚えているものがあればそのまま） */
  let authCb = null;
  function withPassword(cb) {
    const p = pass.get();
    if (p) { cb(p); return; }
    const box = $('w-auth');
    box.hidden = false;
    $('w-auth-msg').textContent = '';
    $('w-auth-pass').value = '';
    $('w-auth-pass').focus();
    authCb = cb;
  }
  function submitAuth() {
    const p = $('w-auth-pass').value;
    if (!p) return;
    if (!W.Net.send({ type: 'wikiAuth', password: p })) { $('w-auth-msg').textContent = 'サーバーにつながっていません'; return; }
    $('w-auth-msg').textContent = '確かめています…';
    submitAuth.pending = p;
  }

  function openEditor(sec) {
    const el = document.querySelector(`.w-sec[data-sec="${CSS.escape(sec)}"]`);
    if (!el || cur.editing.has(sec)) return;
    const t = secText(sec);
    const st = { base: t.at, saving: false };
    cur.editing.set(sec, st);
    el.classList.add('is-editing');
    const body = el.querySelector('.w-sec__body');
    const isTags = sec === 'tags';
    body.innerHTML = `<div class="w-editor">
      <div class="w-editor__conflict" hidden></div>
      <textarea class="w-editor__text" rows="${isTags ? 4 : 10}" maxlength="${SECTION_MAX * 2}"${isTags ? ' placeholder="タグを1行に1つ書きます（空白や読点で区切ってもよい）"' : ''}></textarea>
      <div class="w-editor__foot">
        <span class="w-muted w-small w-editor__count"></span>
        <span class="w-editor__btns"><button type="button" class="sub-button w-btn" data-act="cancel">やめる</button><button type="button" class="main-button w-btn-main" data-act="save">保存する</button></span>
      </div>
      <details class="w-editor__help"><summary>書き方</summary>
        ${isTags ? `<ul class="w-small">
          <li>タグは1行に1つ書きます（空白・読点で区切ってもかまいません。同じタグは1つにまとまります）。</li>
          <li>1つ${TAG_MAX_CHARS}文字・${TAG_MAX_COUNT}個までです。タグを押すと、そのタグを含む記事を検索します。</li>
        </ul>` : `<ul class="w-small">
          <li>空行で段落を分けます。行の始めに「・」を付けると箇条書きになります。</li>
          <li>《カード名》はそのカードの記事へのリンクになります。[[ページ名]]・[[表示する文>ページ名]]・[[表示する文>https://…]] もリンクになります。</li>
          <li>**太字**・~~取り消し線~~・行の始めの「## 」で小見出し・「> 」で引用・「----」だけの行で区切り線・|マス|マス| で表。</li>
          <li>${SECTION_MAX}文字まで。カードのテキスト・画像・原案は編集できません。</li>
        </ul>`}</details>
      <div class="w-editor__preview-h w-small w-muted">プレビュー</div>
      <div class="w-editor__preview w-text"></div>
    </div>`;
    const ta = body.querySelector('textarea');
    const count = body.querySelector('.w-editor__count');
    const preview = body.querySelector('.w-editor__preview');
    ta.value = t.text;
    const update = () => {
      if (isTags) {
        const tags = parseTags(ta.value);
        count.textContent = `${tags.length}/${TAG_MAX_COUNT}`;
        count.classList.toggle('is-over', tags.length > TAG_MAX_COUNT || tags.some((x) => [...x].length > TAG_MAX_CHARS));
        preview.innerHTML = tags.length ? tagsHtml(tags) : '<p class="w-muted">（タグなし）</p>';
        return;
      }
      const n = [...ta.value].length;
      count.textContent = `${n}/${SECTION_MAX}`;
      count.classList.toggle('is-over', n > SECTION_MAX);
      preview.innerHTML = W.Markup.render(ta.value) || '<p class="w-muted">（空）</p>';
    };
    ta.addEventListener('input', update);
    update();
    ta.focus();
    body.querySelector('[data-act="cancel"]').addEventListener('click', () => {
      if (ta.value !== t.text && !confirm('編集した文を捨てますか？')) return;
      closeEditor(sec);
    });
    body.querySelector('[data-act="save"]').addEventListener('click', () => saveSec(sec, ta.value));
  }
  function closeEditor(sec) {
    cur.editing.delete(sec);
    const el = document.querySelector(`.w-sec[data-sec="${CSS.escape(sec)}"]`);
    if (el) { el.classList.remove('is-editing'); renderSec(el); }
  }
  function saveSec(sec, text) {
    const st = cur.editing.get(sec);
    if (!st || st.saving) return;
    if ([...text.trim()].length > SECTION_MAX) { toast(`${SECTION_MAX}文字までです`); return; }
    if (sec === 'tags') {
      const tags = parseTags(text);
      if (tags.length > TAG_MAX_COUNT || tags.some((x) => [...x].length > TAG_MAX_CHARS)) { toast(`タグは1つ${TAG_MAX_CHARS}文字・${TAG_MAX_COUNT}個までです`); return; }
    }
    const password = pass.get();
    if (!password) { withPassword(() => saveSec(sec, text)); return; }
    const r = W.Net.send({ type: 'wikiEdit', aid: cur.a.id, sec, text, base: st.base, password });
    if (r === null) { toast('長すぎて送れません（絵文字などは1文字でも大きく数えます）'); return; }
    if (!r) { toast('サーバーにつながっていないため、保存できませんでした'); return; }
    st.saving = sec;
    saveSec.pending = sec;
  }

  // ---------- サーバーからの返事 ----------
  W.Net.on('wikiPage', (m) => {
    if (!cur || m.aid !== cur.a.id) return;
    cur.sv = m;
    renderDynamic();
  });
  W.Net.on('wikiResult', (m) => {
    if (m.op === 'auth') {
      const p = submitAuth.pending;
      submitAuth.pending = null;
      if (m.ok && p) {
        pass.set(p);
        $('w-auth').hidden = true;
        const cb = authCb;
        authCb = null;
        if (cb) cb(p);
        renderComments();
      } else $('w-auth-msg').textContent = m.message || 'パスワードが違います';
      return;
    }
    if (!cur) return;
    if (m.op === 'comment') {
      posting = false;
      const ta = $('w-ctext');
      if (ta) ta.disabled = false;
      if (m.ok) { if (ta) { ta.value = ''; $('w-ccount').textContent = `0/${COMMENT_MAX}`; } toast('書き込みました'); } else toast(m.message || '書き込めませんでした');
      return;
    }
    if (m.op === 'rate' || m.op === 'deleteComment' || m.op === 'get') {
      if (!m.ok) toast(m.message || 'できませんでした');
      if (m.op === 'deleteComment' && m.message && /パスワード/.test(m.message)) { pass.set(null); renderComments(); }
      return;
    }
    if (m.op === 'edit') {
      const sec = saveSec.pending;
      saveSec.pending = null;
      const st = sec && cur.editing.get(sec);
      if (st) st.saving = false;
      if (m.ok) { toast('保存しました'); if (sec) closeEditor(sec); return; }
      if (m.conflict && st) {
        st.base = m.current ? m.current.at : 0;
        const el = document.querySelector(`.w-sec[data-sec="${CSS.escape(sec)}"] .w-editor__conflict`);
        if (el) {
          el.hidden = false;
          el.innerHTML = `<p><b>ほかの人が先にこの欄を編集しました。</b>今の文は下のとおりです。必要なら書き直してから、もう一度保存してください（このまま保存すると下の文を置き換えます）。</p><div class="w-text w-editor__cur">${(sec === 'tags' ? tagsHtml(parseTags(m.current ? m.current.text : '')) : W.Markup.render(m.current ? m.current.text : '')) || '<p class="w-muted">（空）</p>'}</div>`;
        }
        return;
      }
      if (/パスワード/.test(m.message || '') && !/しばらく|決まって/.test(m.message || '')) pass.set(null);
      toast(m.message || '保存できませんでした');
    }
  });

  function bindArticle() {
    const main = $('w-main');
    main.onclick = (e) => {
      const ed = e.target.closest('[data-edit]');
      if (ed) { withPassword(() => openEditor(ed.dataset.edit)); return; }
      const star = e.target.closest('[data-stars]');
      if (star) {
        const ed2 = star.closest('.w-rate').dataset.ed;
        const n = Number(star.dataset.stars);
        if (!W.Net.send({ type: 'wikiRate', aid: cur.a.id, ed: ed2, stars: n })) toast('サーバーにつながっていません');
        return;
      }
      const del = e.target.closest('[data-del]');
      if (del) {
        const c = cur.sv && cur.sv.comments.find((x) => String(x.id) === del.dataset.del);
        if (!c || !confirm(c.mine ? 'このコメントを削除しますか？' : `${c.name} さんのコメントを削除しますか？`)) return;
        const msg = { type: 'wikiDeleteComment', aid: cur.a.id, id: c.id };
        if (!c.mine) msg.password = pass.get();
        if (!W.Net.send(msg)) toast('サーバーにつながっていません');
      }
    };
  }

  // ---------- カード以外のページ ----------
  /** ページの本文を入れる（旧wikiのリンクをこの wiki の記事へ） */
  function loadPageHtml(a, el) {
    return loadPageFile(a.id).then((pf) => {
      el.innerHTML = pf.html || '';
      for (const link of el.querySelectorAll('a[data-wiki]')) {
        // 旧wikiのリンク先はページ名（カードの記事は《カード名》）なので、ページを先に探す
        const t = W.find(link.dataset.wiki, 'p');
        if (t) { link.setAttribute('href', W.href(t)); link.setAttribute('data-nav', ''); } else {
          const span = document.createElement('span');
          span.className = 'w-nolink';
          span.textContent = link.textContent;
          link.replaceWith(span);
        }
      }
      // 旧wikiの「タグの付いたページの一覧」: タグで探したカード一覧へ
      for (const link of el.querySelectorAll('a[data-tag]')) {
        link.setAttribute('href', `?list=all&q=${encodeURIComponent(link.dataset.tag)}`);
        link.setAttribute('data-nav', '');
      }
      for (const link of el.querySelectorAll('a[href^="http"]')) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      return pf;
    }).catch(() => { el.innerHTML = '<p class="w-error">ページを読み込めませんでした</p>'; return null; });
  }

  /** カードとページが同じ名前の時（「ドラゴン」）、もう一方への案内 */
  function twinNote(a) {
    const t = W.twinOf(a);
    if (!t) return '';
    return t.k === 'p'
      ? `<p class="w-note w-twin">同じ名前のページ「<a href="${esc(W.href(t))}" data-nav>${esc(t.n)}</a>」もあります。</p>`
      : `<p class="w-note w-twin">同じ名前のカード<a href="${esc(W.href(t))}" data-nav>《${esc(W.hidden(t) ? `🔒${t.n}` : t.n)}》</a>の記事もあります。</p>`;
  }

  /**
   * 本文の先頭（旧wikiの「このページでは、…について説明しています」。ページの本文・最初の解説の欄の最初の段落や表）に
   * もう一方へのリンクがあれば、足した案内は出さない（関連項目などのリンクは数えない）
   */
  function twinShown() {
    const note = document.querySelector('.w-twin');
    if (!note) return;
    const href = note.querySelector('a').getAttribute('href');
    const tops = [document.querySelector('#w-page-html > *'), document.querySelector('.w-sec .w-text > *')].filter(Boolean);
    note.hidden = tops.some((el) => [...el.querySelectorAll('a[data-nav]')].some((l) => l.getAttribute('href') === href));
  }

  function showPage(name) {
    // ページを先に探す（カード「ドラゴン」とページ「ドラゴン」）
    const a = W.find(name, 'p');
    if (a && a.k === 'c') { W.go(W.href(a) + location.hash, { replace: true }); return; }
    if (!a) { cur = null; notFound(name); return; }
    cur = { a, pf: null, sv: null, editing: new Map() };
    W.setTitle(a.n);
    $('w-main').innerHTML = `<article class="w-article">
      <h1 class="w-title">${esc(a.n)}</h1>
      ${twinNote(a)}
      <div class="w-html" id="w-page-html"><p class="w-muted">読み込んでいます…</p></div>
      <p class="w-note">このページは旧wikiから写したもので、編集できません。</p>
      ${commentsBox()}
    </article>`;
    bindArticle();
    loadPageHtml(a, $('w-page-html')).then((pf) => { if (pf && cur && cur.a === a) { cur.pf = pf; renderComments(); twinShown(); } });
    renderComments();
    W.Net.request({ type: 'wikiGet', aid: a.id });
  }

  function init() {
    $('w-auth-form').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(); });
    $('w-auth-cancel').addEventListener('click', () => { $('w-auth').hidden = true; authCb = null; });
  }
  document.addEventListener('DOMContentLoaded', init);

  W.Page = {
    showCard, showPage, loadPageHtml, loadPageFile,
    /** つながった（つながり直した）時: 開いている記事を読み直す */
    onOpen() {
      if (cur) W.Net.request({ type: 'wikiGet', aid: cur.a.id });
      if (cur) renderDynamic();
    },
  };
})();
