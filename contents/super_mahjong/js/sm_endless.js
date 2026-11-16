// エンドレスモード（β版。2026-11-16）: ミッションタブの中のタブ（ミッション・デイリー・エンドレス）、「エンドレス」の欄、
// 局の間の「追加」「削除」の画面（部屋の state 'shop'）、終局画面の記録。流れはサーバー（src/game/endless.js・room.js）が決める。
// 中断データはサーバーがプレイヤーIDごとに持つ（'getEndless' で問い合わせ、'endless' で { save } が届く）。
// 記録は ENDLESS_KEY に { best: { rounds, at, proof, ranked }, last: 同じ形 }（best はいちばん多く終えた局の数、last は最後の対局）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const ENDLESS_KEY = 'super_mahjong_endless';
  const MTAB_KEY = 'super_mahjong_mission_tab';
  const MTABS = ['missions', 'daily', 'endless'];
  let save;            // サーバーの中断データ（undefined はまだ届いていない、null は無い）
  let sel = null;      // 局の間の選択 { key, add: Set(offer の番号), swap: 手放すフルパワーの番号 | null, remove: カードID | null, tab, sent }

  const span = (cls, text) => {
    const e = document.createElement('span');
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const button = (cls, text, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };
  const myName = () => ($('lobby-name').value.trim() || SM.Net.getName() || '名無し').slice(0, 12);
  const dateText = (t) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  // ---- ミッションタブの中のタブ ----
  const currentMTab = () => {
    const v = SM.Net.store.get(MTAB_KEY);
    return MTABS.includes(v) ? v : 'missions';
  };
  function showMTab(name) {
    const open = MTABS.includes(name) ? name : 'missions';
    SM.Net.store.set(MTAB_KEY, open);
    for (const b of document.querySelectorAll('.subtab[data-mtab]')) {
      b.classList.toggle('is-active', b.dataset.mtab === open);
      b.setAttribute('aria-selected', String(b.dataset.mtab === open));
    }
    for (const p of document.querySelectorAll('[data-mpanel]')) p.hidden = p.dataset.mpanel !== open;
    if (open === 'endless') {
      paint();
      SM.Net.send({ type: 'getEndless' });
    }
  }
  /** ロビーのミッションタブを開いた時（開いていた中のタブを出す） */
  const render = () => showMTab(currentMTab());
  const shown = () => {
    const box = $('endless-box');
    return Boolean(box && !box.closest('[data-mpanel]').hidden && !box.closest('.tab-panel').hidden && $('screen-lobby').classList.contains('active'));
  };

  // ---- 記録 ----
  function records() {
    try {
      const r = JSON.parse(SM.Net.store.get(ENDLESS_KEY) || 'null');
      return r && typeof r === 'object' ? r : {};
    } catch { return {}; }
  }
  const saveRecords = (r) => SM.Net.store.set(ENDLESS_KEY, JSON.stringify(r));

  /** 終局した部屋の知らせ（終局画面より先に届く）: 最後の記録にし、いちばん多ければ best にも（同じ対局は1回だけ） */
  function track(m) {
    const room = m.room;
    const res = room && room.endless && room.state === 'finished' ? room.endless.result : null;
    if (!res || !res.proof) return;
    const r = records();
    if (r.last && r.last.proof === res.proof) return;
    const rec = { rounds: res.rounds, at: Date.now(), proof: res.proof };
    r.last = rec;
    if (!r.best || rec.rounds > r.best.rounds) r.best = { ...rec };
    saveRecords(r);
  }

  /** 記録 which（'best' | 'last'）のランキングに登録した印（同じ証明書の時だけ） */
  function markRanked(proof) {
    const r = records();
    for (const k of ['best', 'last']) if (r[k] && r[k].proof === proof) r[k].ranked = true;
    saveRecords(r);
  }

  function share(rounds) {
    SM.Stats.postToX(`スーパー麻雀のエンドレスモード（β版）で${rounds}局を終えました！\n#スーパー麻雀`);
  }

  /** 記録 which の「Xで共有」「ランキングに登録」 */
  function recordButtons(which) {
    const rec = records()[which];
    const buttons = span('share-buttons', '');
    buttons.appendChild(button('main-button stats-share', 'Xで共有', () => share(rec.rounds)));
    const rank = SM.Ranking.button('endless', () => records()[which] || null, markRanked, 'この記録は証明書が無いため、ランキングに登録できません。');
    buttons.appendChild(rank.btn);
    const box = document.createElement('div');
    box.className = 'stats-best__foot';
    box.append(buttons, rank.note);
    return box;
  }

  // ---- ミッションタブの「エンドレス」の欄 ----
  function paint() {
    const box = $('endless-box');
    if (!box) return;
    box.innerHTML = '';
    const r = records();
    if (r.best) {
      const rec = document.createElement('div');
      rec.className = 'daily__record endless__record';
      rec.appendChild(span('daily__record-title', 'これまでの記録'));
      rec.appendChild(span('endless__rounds', `${r.best.rounds}局`));
      rec.appendChild(span('stats-best__date', `${dateText(r.best.at)} に終局`));
      rec.appendChild(recordButtons('best'));
      box.appendChild(rec);
    }
    const go = document.createElement('div');
    go.className = 'mission__go endless__go';
    if (save === undefined) {
      go.appendChild(span('daily__loading', 'サーバーから中断データを読み込んでいます…'));
    } else if (save) {
      go.appendChild(span('endless__save', `中断データ: ${save.roundsDone}局を終えて、次は${save.label}（持ち点 ${SM.Main.points(save.score)}点）`));
      go.appendChild(button('main-button', '続きから', () => start(true)));
      go.appendChild(button('sub-button', '中断データを破棄してはじめから', discard));
    } else {
      go.appendChild(button('main-button', 'はじめる', () => start(false)));
      go.appendChild(span('mission__hint', '始めるとすぐにドラフトになります。'));
    }
    box.appendChild(go);
  }

  function start(resume) {
    SM.Net.setName(myName());
    SM.Net.send({ type: 'startEndless', resume });
  }

  function discard() {
    if (!window.confirm(SM.I18n.t('中断データを破棄して、はじめからにしますか？（元には戻せません）'))) return;
    SM.Net.send({ type: 'discardEndless' });
    SM.Net.send({ type: 'startEndless', resume: false });
  }

  // ---- 局の間の「追加」「削除」 ----
  const shopKey = (room) => `${room.code}:${room.endless.roundsDone}`;

  function showShop(room) {
    const shop = room.endless && room.endless.shop;
    if (!shop) return;
    const key = shopKey(room);
    if (!sel || sel.key !== key) sel = { key, add: new Set(), swap: null, remove: null, tab: 'add', sent: false };
    paintInfo(room, shop);
    paintTabs();
    paintOffer(shop);
    paintDeck(shop);
    paintDeckList(shop);
    paintSummary(shop);
  }

  function paintInfo(room, shop) {
    const box = $('shop-info');
    box.innerHTML = '';
    box.appendChild(span('shop__done', `${room.endless.roundsDone}局を終えました`));
    const p = shop.penalty;
    if (p) {
      const me = room.you;
      const text = p.wind
        ? `場風が変わるので、あなたは${SM.Main.points(p.minus[me])}点、CPUは${SM.Main.points(p.minus[(me + 1) % p.minus.length])}点減りました。`
        : `局が進むので、全員の持ち点が${SM.Main.points(p.minus[me])}点減りました。`;
      box.appendChild(span('shop__penalty', text));
    }
    for (const x of shop.replaced || []) {
      // CPU の名前は辞書で訳す
      box.appendChild(span('shop__replaced', `${x.from}が飛んだので、${x.to}が入りました（持ち点は配給原点）。`));
    }
    // 点数の移動（和了の結果の画面と同じく、前の点数・増減・今の点数）。入れ替わった席は「参戦」
    const table = document.createElement('table');
    table.className = 'score-table shop__scores';
    const pt = SM.Main.points;
    const joined = new Set((shop.replaced || []).map((x) => x.seat));
    room.seats.forEach((s, i) => {
      if (!s) return;
      const tr = document.createElement('tr');
      if (i === room.you) tr.classList.add('is-you');
      const after = shop.scores ? shop.scores[i] : 0;
      const minus = p ? p.minus[i] : 0;
      const name = document.createElement('td');
      name.className = 'name';
      name.dataset.i18nNames = '';
      name.append(SM.Icons.el(s.icon), s.name, i === room.you ? '（あなた）' : '');
      const cell = (cls, text) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; return td; };
      if (joined.has(i)) tr.append(name, cell('', '—'), cell('plus', '参戦'), cell('', pt(after)));
      else tr.append(name, cell('', pt(after + minus)), cell(minus ? 'minus' : '', minus ? `-${pt(minus)}` : ''), cell('', pt(after)));
      table.appendChild(tr);
    });
    box.appendChild(table);
  }

  /** 「デッキ」のタブ: 今のデッキの中身（フルパワーと、カードの種類ごとの枚数） */
  const TYPE_ORDER = ['event', 'power', 'happeningPower', 'happening', 'quest'];
  function paintDeckList(shop) {
    const counts = shop.deck.counts;
    const ids = Object.keys(counts).filter((id) => id !== 'random' && SM.Cards.def(id));
    const total = ids.reduce((a, id) => a + counts[id], 0);
    $('shop-deck-title').textContent = `デッキの中身（${total}枚）`;
    const grid = $('shop-decklist');
    grid.innerHTML = '';
    const fps = document.createElement('div');
    fps.className = 'shop__fps';
    fps.appendChild(span('shop__label', 'フルパワー'));
    for (const cid of shop.deck.fps) fps.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
    grid.appendChild(fps);
    const rank = (id) => { const i = TYPE_ORDER.indexOf(SM.Cards.def(id).typeKey); return i < 0 ? TYPE_ORDER.length : i; };
    ids.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    for (const cid of ids) {
      const box = document.createElement('div');
      box.className = 'card-count deck-card shop__item';
      box.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
      box.appendChild(span('card-count__n', `${counts[cid]}枚`));
      grid.appendChild(box);
    }
  }

  // ---- 局の初めの「〇〇参戦！」 ----
  let cutinKey = null;
  function showCutin(room) {
    const list = room.endless.cutin || [];
    const key = `${room.code}:${room.endless.roundsDone}:${list.map((x) => x.name).join(',')}`;
    if (cutinKey === key) return;
    cutinKey = key;
    const box = $('cutin-list');
    box.innerHTML = '';
    list.forEach((x, i) => {
      const row = document.createElement('div');
      row.className = 'cutin__item';
      row.style.animationDelay = `${i * 0.9}s`;
      row.appendChild(SM.Icons.el(x.icon, 'cutin__icon'));
      // CPU の名前は辞書で訳す（「{0}参戦！」の型）
      row.appendChild(span('cutin__text', `${x.name}参戦！`));
      box.appendChild(row);
    });
  }

  function paintTabs() {
    for (const b of document.querySelectorAll('.subtab[data-stab]')) b.classList.toggle('is-active', b.dataset.stab === sel.tab);
    for (const p of document.querySelectorAll('[data-spanel]')) p.hidden = p.dataset.spanel !== sel.tab;
  }

  /** カード1枚（押すと詳細）と、その下の選ぶボタン */
  function pickItem(cid, label, on, onToggle, tag) {
    const box = document.createElement('div');
    box.className = `card-count deck-card shop__item${on ? ' is-picked' : ''}`;
    box.dataset.cid = cid;
    box.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
    if (tag) box.appendChild(span('deck-card__tag is-limit', tag));
    box.appendChild(button(`small-button shop__pick${on ? ' is-on' : ''}`, label, onToggle));
    return box;
  }

  function paintOffer(shop) {
    const grid = $('shop-offer');
    grid.innerHTML = '';
    shop.offer.forEach((o, i) => {
      const on = sel.add.has(i);
      grid.appendChild(pickItem(o.cid, on ? '足す ✓' : '足す', on, () => {
        if (sel.add.has(i)) sel.add.delete(i);
        else sel.add.add(i);
        if (![...sel.add].some((k) => shop.offer[k].fp)) sel.swap = null;
        paintOffer(shop);
        paintSummary(shop);
      }, o.fp ? 'フルパワー' : ''));
    });
    // フルパワーを足す時、もう上限まで持っていれば手放すものを選ぶ
    const swap = $('shop-swap');
    swap.innerHTML = '';
    const fpPicked = [...sel.add].some((k) => shop.offer[k].fp);
    const full = shop.deck.fps.length >= shop.fpMax;
    swap.hidden = !(fpPicked && full);
    if (swap.hidden) return;
    swap.appendChild(span('shop__swap-title', `フルパワーは${shop.fpMax}つまでです。手放すフルパワーを選んでください。`));
    const row = document.createElement('div');
    row.className = 'shop__grid';
    shop.deck.fps.forEach((cid, i) => {
      const on = sel.swap === i;
      row.appendChild(pickItem(cid, on ? '手放す ✓' : '手放す', on, () => {
        sel.swap = on ? null : i;
        paintOffer(shop);
        paintSummary(shop);
      }));
    });
    swap.appendChild(row);
  }

  function paintDeck(shop) {
    const grid = $('shop-deck');
    grid.innerHTML = '';
    // フルパワー（抜けない）を先に、その後にデッキのカード
    const fps = document.createElement('div');
    fps.className = 'shop__fps';
    fps.appendChild(span('shop__label', 'フルパワー（抜けません）'));
    for (const cid of shop.deck.fps) fps.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
    grid.appendChild(fps);
    const ids = Object.keys(shop.deck.counts).filter((id) => id !== 'random' && SM.Cards.def(id));
    ids.sort((a, b) => a.localeCompare(b));
    for (const cid of ids) {
      const on = sel.remove === cid;
      const item = pickItem(cid, on ? '抜く ✓' : '抜く', on, () => {
        sel.remove = on ? null : cid;
        paintDeck(shop);
        paintSummary(shop);
      });
      item.insertBefore(span('card-count__n', `${shop.deck.counts[cid]}枚`), item.lastChild);
      grid.appendChild(item);
    }
  }

  /** 選んでいるもの（足す枚数・抜くカード）と「次の局へ」を押せるか */
  function paintSummary(shop) {
    const total = Object.values(shop.deck.counts).reduce((a, n) => a + n, 0);
    const adds = [...sel.add].filter((i) => !shop.offer[i].fp).length;
    const fp = [...sel.add].some((i) => shop.offer[i].fp);
    const needSwap = fp && shop.deck.fps.length >= shop.fpMax && sel.swap === null;
    // 区切りごとに別の文字の塊にする（中国語の表示で、それぞれを型で訳せるように）
    const p = $('shop-summary');
    p.innerHTML = '';
    p.append(span('', `デッキ ${total}枚`), span('', ' / '), span('', `足す: ${adds}枚`));
    if (fp) p.append(span('', '・フルパワー1つ'));
    if (sel.remove) {
      p.append(span('', ' / '), span('', '抜く: '));
      const name = span('', '');
      SM.Cards.linkify(name, `《${SM.Cards.def(sel.remove).name}》`);
      p.append(name);
    }
    if (needSwap) p.appendChild(span('shop__warn', '（手放すフルパワーを選んでください）'));
    $('shop-next').disabled = needSwap || sel.sent;
    $('shop-suspend').disabled = sel.sent;
  }

  function next() {
    const room = SM.Main.state.room;
    if (!room || !room.endless || !room.endless.shop || !sel || sel.sent) return;
    sel.sent = true;
    SM.Net.send({ type: 'endlessShop', add: [...sel.add], swap: sel.swap, remove: sel.remove });
    $('shop-next').disabled = true;
    $('shop-suspend').disabled = true;
  }

  function suspend() {
    if (!window.confirm(SM.I18n.t('中断してロビーに戻りますか？（ミッションタブの「エンドレス」から、この局の間の所から続きを遊べます）'))) return;
    sel = null;
    SM.Net.send({ type: 'endlessSuspend' });
    SM.Lobby.showTab('missions');
    showMTab('endless');
  }

  // ---- 終局画面 ----
  function finalBlock(room) {
    const res = room.endless && room.endless.result;
    const box = document.createElement('div');
    box.className = 'mission-final is-daily';
    box.appendChild(span('mission-final__title', 'エンドレスモード（β版）'));
    box.appendChild(span('mission-final__name', res ? `終えた局の数: ${res.rounds}局` : '終局しました'));
    const r = records();
    if (res && r.last && r.last.proof === res.proof) {
      if (r.best && r.best.proof === res.proof) box.appendChild(span('mission-final__note', 'これまでの記録を更新しました！'));
      box.appendChild(recordButtons('last'));
    }
    return box;
  }

  function init() {
    for (const b of document.querySelectorAll('.subtab[data-mtab]')) b.addEventListener('click', () => showMTab(b.dataset.mtab));
    for (const b of document.querySelectorAll('.subtab[data-stab]')) {
      b.addEventListener('click', () => {
        if (!sel) return;
        sel.tab = b.dataset.stab;
        paintTabs();
      });
    }
    $('shop-next').addEventListener('click', next);
    $('shop-suspend').addEventListener('click', suspend);
    SM.Net.on('endless', (m) => {
      save = m.save || null;
      if (shown()) paint();
    });
    SM.Net.on('room', track);
    // つなぎ直した時、開いていれば問い合わせ直す
    SM.Net.on('welcome', () => { if (shown()) SM.Net.send({ type: 'getEndless' }); });
  }

  SM.Endless = { init, render, showMTab, showShop, showCutin, finalBlock, start: () => start(false) };
})();
