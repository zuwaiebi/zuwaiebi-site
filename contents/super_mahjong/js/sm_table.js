// 卓の描画（各家の河・副露・抜き北・場のパワー・中央情報・自分の手牌）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const T = () => SM.Tiles;
  // 謎ジャム: 卓に見えている牌すべてが？になる（render の間だけ。和了画面などの牌には効かない）。
  // 《壊れた王冠》（maskOut）: 自分の手牌（ownHand）以外の牌が？になる
  let maskAll = false;
  let maskOut = false;
  let ownHand = new Set();
  const masked = (id) => id !== null && id !== undefined && (maskAll || (maskOut && !ownHand.has(id)));
  const tileEl = (id, o) => (masked(id) ? T().el(id, { ...o, mask: true }) : T().el(id, o));

  const WIND = ['東', '南', '西', '北'];
  const POS4 = ['bottom', 'right', 'top', 'left'];
  const POS3 = ['bottom', 'right', 'left'];

  let lastGame = null;
  let lastRoom = null;
  // 各家の表示は、前に描いた時と同じ内容なら作り直さない（届く卓の情報の多くは1人分しか変わらないので、スマホでの描き直しを軽くする）。
  // panelKeys: 位置ごとに前に描いた内容の目印。viewKey: 牌の見え方・並べ方を変える卓全体の情報（render の初めに作る）
  const panelKeys = new Map();
  let viewKey = '';
  // 中央（ドラ表示牌・捨て場・効果の一覧）と自分の手牌の所も同じく、部分ごとに前に描いた内容の目印
  let partKeys = {};
  const partChanged = (part, data) => {
    const k = JSON.stringify([viewKey, data]);
    if (partKeys[part] === k) return false;
    partKeys[part] = k;
    return true;
  };
  // 文字だけの所は、同じ文なら書き換えない（書き換えると配置の計算がやり直しになる）
  // 比べるのは表示する言語の文（中国語の表示では訳した文。訳す前の文と比べると毎回書き換えてしまう）
  const setText = (el, text) => { const v = SM.I18n.t(text); if (el.textContent !== v) el.textContent = v; };
  // 出す・隠すも、変わる時だけ（同じでも hidden を書くと、その中の要素すべての見た目の計算がやり直しになる）
  const setHidden = (el, hidden) => { if (el.hidden !== hidden) el.hidden = hidden; };

  function posOf(game, seat) {
    const rel = (seat - game.you + game.n) % game.n;
    return (game.n === 4 ? POS4 : POS3)[rel];
  }

  // 自分から見た関係（スマホ縦画面では位置で分からないので文字で出す）。逆回り中は上家・下家が入れ替わる
  function relName(game, seat) {
    const rel = (seat - game.you + game.n) % game.n;
    if (rel === 0) return '';
    if (game.n === 4 && rel === 2) return '対面';
    const next = rel === 1;
    return next === (game.dir !== -1) ? '下家' : '上家';
  }

  // tileOpts: 牌ごとに足す表示の指定（和了画面の treat など）
  function meldEl(m, seat, n, red, size, tileOpts) {
    const wrap = document.createElement('div');
    wrap.className = `meld${m.type === 'akan' ? ' meld--akan' : ''}`;
    const tiles = m.tiles.slice();
    const opt = (t, o) => (tileOpts && t !== null ? { ...o, ...tileOpts(t) } : o);
    if (m.type === 'ankan' || m.from === null || m.from === undefined) {
      tiles.forEach((t, i) => {
        const id = m.type === 'ankan' && (i === 0 || i === 3) ? null : t;
        wrap.appendChild(tileEl(id, opt(id, { red, size })));
      });
      return wrap;
    }
    // 鳴いた牌を横向きにし、鳴いた相手の方向に置く（上家=左, 対面=中, 下家=右）
    const called = m.called;
    const others = tiles.filter((t) => t !== called && t !== m.added);
    const rel = (m.from - seat + n) % n;
    let order;
    if (rel === n - 1) order = [called, ...others];
    else if (rel === 1) order = [...others, called];
    else order = [others[0], called, ...others.slice(1)];
    order.forEach((t) => {
      if (t === called) {
        const holder = document.createElement('div');
        holder.className = 'meld__called';
        holder.appendChild(tileEl(t, opt(t, { red, size, sideways: true })));
        if (m.added !== null && m.added !== undefined) holder.appendChild(tileEl(m.added, opt(m.added, { red, size, sideways: true })));
        wrap.appendChild(holder);
      } else if (t !== undefined) wrap.appendChild(tileEl(t, opt(t, { red, size })));
    });
    return wrap;
  }

  function renderPanel(game, room, p) {
    const pos = posOf(game, p.seat);
    const panel = $(`seat-${pos}`);
    const self = p.seat === game.you;
    const seatInfo = room.seats[p.seat] || {};
    const size = self ? 'river' : 'sm';

    panel.classList.toggle('is-turn', game.phase === 'play' && game.turn === p.seat);
    panel.classList.toggle('is-dealer', p.dealer);
    panel.classList.toggle('is-thinking', game.waitingFor.includes(p.seat) && !self);
    // 《Independence Day》でこの局を離脱している
    panel.classList.toggle('is-out', Boolean(p.out));
    // 中身は部分（名前の行・場のパワー・河・手牌と副露）ごとに、使う情報が前に描いた時と同じなら作り直さない
    // （ツモ・打牌で変わるのは、多くは1人の河と手牌の枚数だけ）。viewKey は牌の見え方・並べ方を変える卓全体の情報。
    // **描く内容に新しい情報を使う時は、その部分の changed() に渡す情報にも足す**（足さないと、変わっても描き直されない）
    let keys = panelKeys.get(pos);
    if (!keys) panelKeys.set(pos, (keys = {}));
    const changed = (part, data) => {
      const k = JSON.stringify([viewKey, data]);
      if (keys[part] === k) return false;
      keys[part] = k;
      return true;
    };
    if (changed('head', [seatInfo, p.wind, p.score, p.riichi, p.out, p.cards.handCount])) renderHead(game, panel, p, seatInfo, self);
    if (changed('field', [p.cards.field, p.cards.hand, p.cards.slots, p.cards.field.map((c) => clocks.has(c.iid))])) renderField(game, panel, p, self);
    if (changed('river', [p.discards, Boolean(game.lastDiscard && game.lastDiscard.seat === p.seat)])) renderRiver(game, panel, p, size);
    if (changed('melds', [p.hand, p.shown, p.handCount, p.kita, p.melds, p.held, p.altCount, p.glued])) renderMelds(game, panel, p, self);
  }

  /** 名前の行（上家などの関係・風・アイコン・名前・点数・リーチ・離脱・手札の枚数） */
  function renderHead(game, panel, p, seatInfo, self) {
    const head = panel.querySelector('.seat__head');
    head.innerHTML = '';
    if (!self) {
      const rel = document.createElement('span');
      rel.className = 'seat__rel';
      rel.textContent = relName(game, p.seat);
      head.appendChild(rel);
    }
    const wind = document.createElement('span');
    wind.className = 'seat__wind';
    wind.textContent = WIND[p.wind - 27];
    head.appendChild(wind);
    head.appendChild(SM.Icons.el(seatInfo.icon));
    const name = document.createElement('span');
    name.className = 'seat__name';
    // 人のプレイヤー名は中国語の表示でも訳さない（sm_i18n.js の data-i18n-names）
    name.dataset.i18nNames = '';
    const away = seatInfo.left ? ' [退出・CPU代打ち]' : seatInfo.connected === false ? ' [切断・CPU代打ち]' : '';
    // 名前に足す印は先に訳す（つなげた後の文は辞書に無い）
    // 名前と印は別の文字の塊にする（中国語の表示で、人の名前は訳さない）
    name.append(seatInfo.name || '?', `${seatInfo.kind === 'cpu' ? '(CPU)' : ''}${SM.I18n.t(away)}`);
    head.appendChild(name);
    const score = document.createElement('span');
    score.className = 'seat__score';
    score.textContent = SM.Main.points(p.score);
    head.appendChild(score);
    if (p.riichi) {
      const r = document.createElement('span');
      r.className = 'seat__riichi';
      r.textContent = 'リーチ';
      head.appendChild(r);
    }
    if (p.out) {
      const o = document.createElement('span');
      o.className = 'seat__out';
      o.textContent = '離脱';
      head.appendChild(o);
    }
    if (game.cardsEnabled && !self) {
      const hc = document.createElement('span');
      hc.className = 'seat__cards';
      hc.textContent = `🂠${p.cards.handCount}`;
      hc.title = `手札 ${p.cards.handCount}枚`;
      head.appendChild(hc);
    }
  }

  /** 場のパワー（5スロット。カスタムモードのリミットブレイクで8）と、見えている他家の手札 */
  function renderField(game, panel, p, self) {
    let field = panel.querySelector('.seat__field');
    if (!field) {
      field = document.createElement('div');
      field.className = 'seat__field';
      panel.insertBefore(field, panel.querySelector('.seat__melds'));
    }
    field.innerHTML = '';
    field.hidden = !game.cardsEnabled;
    // 席ごとのスロットの数（《肉体改造》で失った分を除く。前の版のサーバーは送らないので卓全体の数）
    const slots = Math.max(p.cards.slots ?? game.slots ?? 5, p.cards.field.length);
    field.classList.toggle('is-wide', slots > 5);
    for (let i = 0; i < slots; i++) {
      const c = p.cards.field[i];
      // タイルフォースが有効なパワーは緑の縁。詳細にはメモ（唯我独尊の宣言・《光の護封剣》の「あと〇巡で破壊される」など）と、
      // カードごとに変わる数（残り回数など。c.unit はその単位で、《光の護封剣》《はめつのねがい》の残りの巡は「巡」）も出す
      if (c) {
        const clock = clocks.has(c.iid) ? { clock: c.iid } : {};
        field.appendChild(SM.Cards.el(c.cid, {
          size: 'tiny', ...clock, count: c.n, unit: c.unit, fmt: c.fmt, cls: c.force ? 'is-force' : '', onClick: () => SM.Cards.showDetail(c.cid, { note: c.note, count: c.n, ...clock }),
        }));
      } else {
        const e = document.createElement('div');
        e.className = 'card card--tiny card--empty';
        field.appendChild(e);
      }
    }
    // 他家の手札が見えている時（《リーフバード》・《陰陽師》で操作している手番）は、場のパワーの下に並べる
    let seen = panel.querySelector('.seat__hand-cards');
    if (p.cards.hand && !self) {
      if (!seen) {
        seen = document.createElement('div');
        seen.className = 'seat__hand-cards';
        field.after(seen);
      }
      seen.innerHTML = '';
      const label = document.createElement('span');
      label.className = 'seat__hand-cards-label';
      label.textContent = '手札';
      seen.appendChild(label);
      for (const c of p.cards.hand) {
        seen.appendChild(SM.Cards.el(c.cid, { size: 'tiny', count: c.n, unit: c.unit, fmt: c.fmt, onClick: () => SM.Cards.showDetail(c.cid, { count: c.n }) }));
      }
    } else if (seen) seen.remove();
  }

  function renderRiver(game, panel, p, size) {
    const river = panel.querySelector('.seat__river');
    river.innerHTML = '';
    p.discards.forEach((d, i) => {
      const last = game.lastDiscard && game.lastDiscard.seat === p.seat && i === p.discards.length - 1;
      const cls = [d.called ? 'is-called' : '', d.tsumogiri ? 'is-tsumogiri' : '', last ? 'is-last' : '', d.faceDown ? 'is-facedown' : ''].join(' ');
      river.appendChild(tileEl(d.tile, { red: game.red, size, sideways: d.riichi, cls }));
    });
  }

  /** 他家の手牌（裏向き・見えている牌）・抜き北・副露・握り込みなどの枚数 */
  function renderMelds(game, panel, p, self) {
    const melds = panel.querySelector('.seat__melds');
    melds.innerHTML = '';
    if (!self) {
      const hidden = document.createElement('div');
      hidden.className = 'hidden-hand';
      // 《アロンアルフア》で固められた牌（見えている手牌だけ）は接着剤の汚れ
      const glued = new Set(p.glued || []);
      const gc = (t) => (glued.has(t) ? 'is-glued' : '');
      if (p.hand) {
        p.hand.forEach((t) => hidden.appendChild(tileEl(t, { size: 'sm', red: game.red, cls: gc(t) })));
      } else {
        const shown = p.shown || [];
        shown.forEach((t) => hidden.appendChild(tileEl(t, { size: 'xs', red: game.red, cls: gc(t) })));
        for (let i = shown.length; i < p.handCount; i++) hidden.appendChild(tileEl(null, { size: 'xs' }));
      }
      melds.appendChild(hidden);
    }
    if (p.kita.length) {
      const k = document.createElement('div');
      k.className = 'kita';
      p.kita.forEach((t) => k.appendChild(tileEl(t, { size: 'sm' })));
      melds.appendChild(k);
    }
    if (!self) p.melds.forEach((m) => melds.appendChild(meldEl(m, p.seat, game.n, game.red, 'sm')));
    if (p.held) {
      const h = document.createElement('span');
      h.className = 'seat__note';
      h.textContent = `握り込み${p.held}枚`;
      melds.appendChild(h);
    }
    if (p.altCount) {
      const h = document.createElement('span');
      h.className = 'seat__note';
      h.textContent = `2つ目の手牌${p.altCount}枚`;
      melds.appendChild(h);
    }
  }

  function renderCenter(game) {
    setText($('center-label'), game.label);
    setText($('center-sticks'), `${game.honba}本場 / 供託${SM.Main.points(game.pot)}点`);
    setText($('center-wall'), `残り ${game.wallRemaining}枚`);
    if (partChanged('dora', game.doraIndicators)) {
      const dora = $('center-dora');
      dora.innerHTML = '';
      // 6枚目以降（カードの効果で増えたドラ表示牌）は省略して「+残りの枚数」にし、押すとすべてを見せる（2026-12-26 ユーザー指定）
      for (let i = 0; i < DORA_SHOWN; i++) {
        const t = game.doraIndicators[i];
        dora.appendChild(tileEl(t === undefined ? null : t, { red: game.red, size: 'sm', plain: true }));
      }
      const more = game.doraIndicators.length - DORA_SHOWN;
      if (more > 0) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dora-more';
        b.textContent = `+${more}`;
        b.title = 'ドラ表示牌をすべて見る';
        b.setAttribute('aria-label', b.title);
        // 作り直さなかった時も、押した時の最新のドラ表示牌を見せる
        b.addEventListener('click', () => showDora(lastGame));
        dora.appendChild(b);
      }
      // 開いている間に増えたら描き直す（局が変わって5枚以下に戻ったら閉じる）
      if (!$('dora-box').hidden) { if (more > 0) showDora(game); else $('dora-box').hidden = true; }
    }
    const cards = $('center-cards');
    setHidden(cards, !game.cardsEnabled);
    if (game.cardsEnabled && partChanged('cards', [game.discardPile.length, game.dir])) {
      // 山札の残り枚数は対局中は非公開（サーバーも送らない）
      cards.innerHTML = '';
      const pile = document.createElement('button');
      pile.className = 'small-button';
      pile.textContent = `捨て場 ${game.discardPile.length}枚`;
      // 作り直さなかった時も、押した時の最新の捨て場を見せる
      pile.addEventListener('click', () => showPile(lastGame));
      cards.appendChild(pile);
      if (game.dir === -1) {
        const d = document.createElement('span');
        d.textContent = '⟲ 逆回り';
        cards.appendChild(d);
      }
    }
    // 効果の一覧（席の名前も出すので、名前が変わった時も作り直す）
    if (!partChanged('effects', [game.control, game.effects, lastRoom && lastRoom.seats.map((x) => x && x.name)])) return;
    const eff = $('center-effects');
    eff.innerHTML = '';
    // 《陰陽師》: 自分が他家の手番を代わりに行っている／自分の手番を他家が行っている
    if (game.control) {
      const li = document.createElement('div');
      li.className = 'effect-chip is-control';
      const c = game.control;
      const name = SM.Main.seatName;
      SM.Cards.linkify(li, c.by === game.you ? `《陰陽師》: ${name(c.seat)}の手番を代わりに行っています`
        : c.seat === game.you ? `《陰陽師》: ${name(c.by)}があなたの手番を代わりに行っています`
          : `《陰陽師》: ${name(c.by)}が${name(c.seat)}の手番を代わりに行っています`);
      eff.appendChild(li);
    }
    for (const e of game.effects) {
      const li = document.createElement('div');
      li.className = 'effect-chip';
      // 効果の名前と説明は別々に訳す（つなげた後の文は辞書に無い）
      SM.Cards.linkify(li, `${e.owner !== null && e.owner !== undefined ? `${SM.I18n.name(SM.Main.seatName(e.owner))}: ` : ''}${SM.I18n.t(e.name)}${e.desc ? `（${SM.I18n.t(e.desc)}）` : ''}`);
      eff.appendChild(li);
    }
  }

  /** 中央の枠に出すドラ表示牌の数（槓で増える分まで。6枚目以降はカードの効果で増えたもので、#dora-box で見せる） */
  const DORA_SHOWN = 5;
  /** ドラ表示牌をすべて見せる */
  function showDora(game) {
    const body = $('dora-body');
    body.innerHTML = '';
    for (const t of game.doraIndicators) body.appendChild(tileEl(t, { red: game.red, plain: true }));
    $('dora-box').hidden = false;
  }

  function showPile(game) {
    const box = $('pile-box');
    const body = $('pile-body');
    body.innerHTML = '';
    const list = game.discardPile.slice().reverse();
    if (!list.length) body.textContent = '捨て場にカードはありません';
    for (const cid of list) body.appendChild(SM.Cards.el(cid, { size: 'mini' }));
    box.hidden = false;
  }

  function renderHand(game) {
    const me = game.players[game.you];
    // 手牌は、選んでいる牌・切れる牌など操作の状態（sm_input・手牌から選ぶ sm_prompt）も比べて、同じなら作り直さない
    if (partChanged('hand', [me.hand, me.drawn, me.forceTiles, me.maskTiles, me.masked, me.heldTiles, me.glued, SM.Input.handState(), SM.Prompt.handPickState()])) {
      renderHandTiles(game, me);
    }
    if (partChanged('next', me.next)) renderNext(me.next);
    if (partChanged('melds', [me.seat, me.melds])) {
      const melds = $('my-melds');
      melds.innerHTML = '';
      me.melds.slice().reverse().forEach((m) => melds.appendChild(meldEl(m, me.seat, game.n, game.red, 'hand-sm')));
    }
    if (partChanged('alt', [me.seat, me.altHand, me.altMelds, me.masked])) renderAlt(game, me);
    if (partChanged('info', [me.deckLeft, me.masked, me.waits, me.furiten, me.noWin])) renderInfo(me);
  }

  // 手牌の出入りの演出: 手牌に加わった牌は上からフェードイン（.is-enter）、手牌から出た牌は元の位置で上へフェードアウト（.is-leave）。
  // 前に描いた手牌と牌IDで比べる（局が変わった時は比べず、配牌はすべて上から入る）。届く情報ごとに手牌を作り直すので、演出の途中で
  // 描き直した時は、経った時間の分だけ進めた所から続ける（ツモの直後に切れる牌の情報が届いても途切れない）。
  // round: 局の目印、ids: 前に描いた牌IDの並び（ツモった牌も）、els: 牌ID → 前に描いた要素、enter: 牌ID → 加わった時刻、
  // leave: 出ていく途中の牌 { t: 牌ID, el: 前の要素, idx: 前に描いた手牌の何枚目にあったか, at: 出た時刻, lift: 出た時の持ち上げ(px) }
  const HAND_FX_MS = 260;
  let handFx = { round: null, ids: [], els: new Map(), enter: new Map(), leave: [], timer: null };
  // 出た時に持ち上がっていた分（選んだ牌・立直で切れる牌・パソコンでマウスを乗せた牌。CSS の .my-hand .tile の transform と同じ）。
  // 消える演出はその高さから始める（下がってから上がらないように）
  const HOVER = window.matchMedia('(hover: hover)');
  const liftOf = (el) => (el.classList.contains('is-selected') ? -12 : el.classList.contains('is-riichi-cand') ? -5
    : HOVER.matches && !el.classList.contains('is-disabled') && el.matches(':hover') ? -8 : 0);

  /** 出ていく演出の終わった牌を取り除き、まだ残っていれば次に終わる時にもう一度呼ぶ */
  function sweepLeaving() {
    clearTimeout(handFx.timer);
    handFx.timer = null;
    const now = performance.now();
    handFx.leave = handFx.leave.filter((g) => {
      if (now - g.at < HAND_FX_MS) return true;
      g.el.remove();
      return false;
    });
    if (handFx.leave.length) {
      const next = Math.min(...handFx.leave.map((g) => g.at)) + HAND_FX_MS - now;
      handFx.timer = setTimeout(sweepLeaving, Math.max(0, next) + 10);
    }
  }

  function renderHandTiles(game, me) {
    const hand = $('my-hand');
    const now = performance.now();
    const round = JSON.stringify([lastRoom && lastRoom.code, lastRoom && lastRoom.gameNo, game.label, game.honba]);
    if (handFx.round !== round) {
      clearTimeout(handFx.timer);
      handFx = { round, ids: [], els: new Map(), enter: new Map(), leave: [], timer: null };
    }
    const fx = handFx;
    const drawn = me.drawn !== null && me.drawn !== undefined ? me.drawn : null;
    const ids = drawn !== null ? [...me.hand, drawn] : me.hand.slice();
    const nowSet = new Set(ids);
    const before = new Set(fx.ids);
    for (const t of ids) if (!before.has(t)) fx.enter.set(t, now);
    // 出ていく牌の位置は、前に描いた手牌（出ていく途中の牌も含む）の何枚目か。同じ枚目に置けば、ツモった牌が手牌の中へ
    // 並び替わっても、押した所で消えていく（牌の幅はどれも同じ）
    const shown = [...hand.querySelectorAll(':scope > .tile')];
    for (const g of fx.leave) g.idx = shown.indexOf(g.el);
    for (const t of fx.ids) {
      const el = fx.els.get(t);
      if (!nowSet.has(t) && el) fx.leave.push({ t, el, idx: shown.indexOf(el), at: now, lift: liftOf(el) });
    }
    for (const [t, at] of fx.enter) if (!nowSet.has(t) || now - at >= HAND_FX_MS) fx.enter.delete(t);
    fx.leave = fx.leave.filter((g) => now - g.at < HAND_FX_MS && !nowSet.has(g.t) && g.idx >= 0);

    hand.innerHTML = '';
    const input = SM.Input;
    // タイルフォースが有効なパワーで選んでいる牌は緑の縁
    const forced = new Set(me.forceTiles || []);
    // 《ダウジング》: ツモった手番の間だけ？で見せる牌
    const masked = new Set(me.maskTiles || []);
    // 《アロンアルフア》で固められて動かせない牌は接着剤の汚れ
    const glued = new Set(me.glued || []);
    const els = new Map();
    const make = (t, extraCls) => {
      const e = tileEl(t, { red: game.red, size: 'hand', cls: `${extraCls}${forced.has(t) ? ' is-force' : ''}${glued.has(t) ? ' is-glued' : ''}`, mask: me.masked || masked.has(t) });
      input.decorateHandTile(e, t);
      const at = fx.enter.get(t);
      if (at !== undefined) {
        e.classList.add('is-enter');
        e.style.animationDelay = `${at - now}ms`;
      }
      els.set(t, e);
      return e;
    };
    me.hand.forEach((t) => hand.appendChild(make(t, '')));
    if (drawn !== null) hand.appendChild(make(drawn, 'is-drawn'));
    if (me.heldTiles && me.heldTiles.length) {
      const h = document.createElement('div');
      h.className = 'held-tiles';
      me.heldTiles.forEach((t) => h.appendChild(tileEl(t, { size: 'sm', red: game.red })));
      hand.appendChild(h);
    }
    // 出ていく牌は、前に描いた要素を前と同じ枚目に置いて消していく（押せない）。前の方から置くので、置いた後の枚目も前と同じ
    fx.leave.sort((a, b) => a.idx - b.idx);
    for (const g of fx.leave) {
      g.el.classList.remove('is-enter', 'is-selected', 'is-riichi-cand');
      g.el.classList.add('is-leave');
      g.el.style.animationDelay = `${g.at - now}ms`;
      g.el.style.setProperty('--lift', `${g.lift}px`);
      const ref = hand.querySelectorAll(':scope > .tile')[g.idx] || hand.querySelector(':scope > .held-tiles');
      hand.insertBefore(g.el, ref || null);
    }
    fx.ids = ids;
    fx.els = els;
    sweepLeaving();
  }

  // 二足の草鞋: 今使っていない方の手牌を、普通の手牌の下にいつも出す
  function renderAlt(game, me) {
    const alt = $('my-alt');
    setHidden(alt, !me.altHand);
    if (me.altHand) {
      const ah = $('my-alt-hand');
      ah.innerHTML = '';
      me.altHand.forEach((t) => ah.appendChild(tileEl(t, { red: game.red, size: 'hand-sm', mask: me.masked })));
      const am = $('my-alt-melds');
      am.innerHTML = '';
      (me.altMelds || []).slice().reverse().forEach((m) => am.appendChild(meldEl(m, me.seat, game.n, game.red, 'hand-sm')));
    }
  }

  /** 手牌の上の情報（山札の残り・待ち・フリテン・和了れない） */
  function renderInfo(me) {
    const info = $('my-info');
    info.innerHTML = '';
    const addInfo = (text, cls) => {
      if (info.childNodes.length) info.append('　');
      const span = document.createElement('span');
      if (cls) span.className = cls;
      SM.Cards.linkify(span, text);
      info.appendChild(span);
    };
    // デッキ構築戦: 自分の山札の残り枚数（尽きたら次に引く時に作り直す）
    if (me.deckLeft !== undefined) addInfo(`山札 残り${me.deckLeft}枚`, 'deck-left');
    if (!me.masked && me.waits && me.waits.length) addInfo(`待ち: ${me.waits.map((k) => T().kindLabel(k)).join(' ')}`);
    if (me.furiten) addInfo('フリテン', 'furiten');
    // カードの効果で和了れない時（ヤギ・他家の光の護封剣など）も、フリテンと同じように出す
    if (me.noWin && me.noWin.length) addInfo(`和了れない（${me.noWin.map((n) => `《${n}》`).join('')}）`, 'furiten');
  }

  /**
   * 予見: 次に自分が普通にツモる牌を、手牌の左の NEXT の枠に出す（予見が無ければ枠を出さない）。
   * next: { kind, red } / { unknown: true }（決まっていない。？） / { none: true }（山が尽きるなどで、もう普通にツモらない）
   */
  function renderNext(next) {
    const box = $('my-next');
    setHidden(box, !next);
    // 枠の分だけ手牌を小さくする（CSS の .my-area.has-next）
    box.closest('.my-area').classList.toggle('has-next', Boolean(next));
    const slot = box.querySelector('.my-next__tile');
    slot.innerHTML = '';
    if (!next) return;
    if (next.none) {
      const e = document.createElement('div');
      e.className = 'my-next__none';
      e.textContent = '－';
      slot.appendChild(e);
      return;
    }
    slot.appendChild(T().kindEl(next.kind || 0, { size: 'hand', red: Boolean(next.red), mask: maskAll || maskOut || Boolean(next.unknown), shine: true }));
  }

  // 《タイムアタック》（世界・星の白金も）の残り時間。サーバーの timeAttack.left を受け取った時から数え下げる
  let taEnd = 0;
  let taTimer = null;
  function renderTimeAttack(ta) {
    const box = $('time-attack');
    if (!ta) {
      setHidden(box, true);
      clearInterval(taTimer);
      taTimer = null;
      return;
    }
    const end = performance.now() + ta.left;
    // 情報が届くたびに通信の遅れの分だけずれるので、少しのずれなら前の数え方のまま（数字が戻って見えないように）
    if (!taTimer || Math.abs(end - taEnd) > 300) taEnd = end;
    setText(box.querySelector('.time-attack__label'), ta.seat === lastGame.you ? ta.label :`${SM.Main.seatName(ta.seat)}の${ta.label}`);
    const sec = box.querySelector('.time-attack__sec');
    const tick = () => setText(sec, (Math.max(0, taEnd - performance.now()) / 1000).toFixed(1));
    tick();
    if (!taTimer) taTimer = setInterval(tick, 100);
    setHidden(box, false);
  }

  // 場のカードの経過秒数（《夜神月》）。サーバーの cardClocks を受け取った時から、数えている間（run）だけ数え上げる。
  // 数字を入れる所は data-clock（カードの番号）の付いた要素（場のカードの右上と、カードの詳細）
  const clocks = new Map();   // iid → { ms, at: 受け取った時刻, run, max }
  let clockTimer = null;
  const clockMs = (c) => (c.run ? c.ms + performance.now() - c.at : c.ms);
  function setClocks(list) {
    const now = performance.now();
    const next = new Map((list || []).map((c) => {
      const old = clocks.get(c.iid);
      // 通信の遅れの分の少しのずれなら前の数え方のまま（数字が戻って見えないように）
      const keep = old && old.run && c.run && Math.abs(clockMs(old) - c.ms) < 300;
      return [c.iid, keep ? old : { ms: c.ms, at: now, run: c.run, max: c.max }];
    }));
    clocks.clear();
    next.forEach((c, iid) => clocks.set(iid, c));
    const run = [...clocks.values()].some((c) => c.run);
    // 対局の画面を離れたら止める（戻った時は、次に届いた情報でまた動く）
    if (run && !clockTimer) clockTimer = setInterval(() => ($('screen-game').classList.contains('active') ? tickClocks() : stopClocks()), 100);
    if (!run) stopClocks();
  }
  function stopClocks() { clearInterval(clockTimer); clockTimer = null; }
  function tickClocks() {
    if (!clocks.size) return;
    document.querySelectorAll('[data-clock]').forEach((el) => {
      const c = clocks.get(Number(el.dataset.clock));
      if (!c) return;
      const ms = clockMs(c);
      const text = el.classList.contains('card__clock') ? `${Math.floor(ms / 1000)}秒` : `${(Math.floor(ms / 100) / 10).toFixed(1)}秒 / ${c.max / 1000}秒`;
      if (el.textContent !== text) el.textContent = text;
    });
  }

  /**
   * 切ったけれどサーバーの返事がまだの牌（sm_input の outTile）を、手牌から除いて自分の河の最後に置いた卓の情報にする。
   * 返事が届けば同じ形になるので、手牌から出る演出は押した時に始まり、届いた時には何も変わらない（返事を待たずに動いて見える）
   */
  function withOut(game) {
    const o = SM.Input.outTile();
    const me = o && game.players[game.you];
    if (!me || !Array.isArray(me.hand) || !(me.hand.includes(o.tile) || me.drawn === o.tile)) return game;
    const mine = {
      ...me,
      hand: me.hand.filter((t) => t !== o.tile),
      drawn: me.drawn === o.tile ? null : me.drawn,
      discards: [...me.discards, o.entry],
    };
    return { ...game, players: game.players.map((p) => (p === me ? mine : p)), lastDiscard: { seat: game.you, tile: o.tile } };
  }

  function render(serverGame, room) {
    // 覚えておくのは届いた情報のまま（描き直す時に、その時の切った牌でもう一度作る）
    lastGame = serverGame;
    lastRoom = room;
    const game = withOut(serverGame);
    renderTimeAttack(game.timeAttack);
    setClocks(game.cardClocks);
    T().setView(game);
    viewKey = JSON.stringify([game.you, game.n, game.dir, game.red, game.cardsEnabled, game.slots, game.maskAll, game.maskOutside,
      game.tiles, game.reds, game.blues, game.allDora, game.doraKinds, game.doraTiles, game.asKinds, game.sps]);
    // 他の人が割り込み・鳴きを考えている間（自分は何も聞かれていない時）は、画面の中央に「他プレイヤーが思考中…」
    setHidden($('thinking'), !(game.othersThinking && !game.prompt));
    const table = $('table');
    if (table.dataset.players !== String(game.n)) table.dataset.players = game.n;
    // 席のいない位置（三麻の上）は隠す
    const used = new Set(game.players.map((p) => posOf(game, p.seat)));
    ['bottom', 'right', 'top', 'left'].forEach((pos) => setHidden($(`seat-${pos}`), !used.has(pos)));
    maskAll = Boolean(game.maskAll);
    maskOut = !maskAll && Boolean(game.maskOutside);
    const me = game.players[game.you];
    ownHand = new Set(maskOut && me ? [...(me.hand || []), me.drawn].filter((t) => t !== null && t !== undefined) : []);
    try {
      game.players.forEach((p) => renderPanel(game, room, p));
      renderCenter(game);
      renderHand(game);
      tickClocks();
    } finally {
      maskAll = false;
      maskOut = false;
      ownHand = new Set();
    }
  }

  // 発声の吹き出し（演出は sm_fx_act.js。kind は色と強さの種類）
  const SHOUT = { pon: 'ポン', chi: 'チー', minkan: 'カン', ankan: 'カン', kakan: 'カン', akan: '亜空槓' };
  const panelOf = (game, seat) => $(`seat-${posOf(game, seat)}`);
  const shout = (game, seat, text, kind) => SM.FxAct.shout(panelOf(game, seat), kind, text);

  // 効果音: 出来事ごとの音（ツモ・カードを引く音も全員分鳴らす）
  function soundOf(e) {
    switch (e.type) {
      case 'deal': return '洗牌';
      case 'draw': return 'ツモる';
      case 'discard': return '打牌';
      case 'cardDraw': return 'ドロー';
      case 'cardPlay': {
        const d = e.cid ? SM.Cards.def(e.cid) : null;
        return d && d.typeKey !== 'event' ? 'パワー使用' : 'イベント発動';
      }
      case 'happening': return 'イベント発動';
      case 'powerTrigger': return 'パワー使用';
      case 'powerDestroyed': return '破壊';
      case 'dice': return 'サイコロ';
      case 'end': return e.result && e.result.type === 'agari' ? (e.result.han >= 13 ? '役満和了' : '和了') : null;
      default: return null;
    }
  }

  function showEvents(game, events) {
    if (!game || !events) return;
    const sounds = new Set();  // 一度に届いた出来事では、同じ音は1回だけ
    const broken = [];         // 一度に破壊されたパワー（まとめて演出にする）
    for (const e of events) {
      if (e.type === 'riichi') SM.FxAct.riichi(e.seat, panelOf(game, e.seat));
      else if (e.type === 'call') shout(game, e.seat, SHOUT[e.call], e.call === 'pon' || e.call === 'chi' ? e.call : 'kan');
      else if (e.type === 'kita') shout(game, e.seat, '抜き', 'kita');
      else if (e.type === 'end' && e.result.type === 'agari') {
        // 結果の画面の前に見せる演出（sm_main.js は、これが終わるまで結果の画面を出さない）。出さない時（チュートリアルなど）は発声だけ。
        // 同時に和了した人（勝利宣言鬼丸「覇」）にも発声を出す
        if (!SM.FxWin.play(game, e.result)) {
          for (const m of [e.result, ...(e.result.more || [])]) shout(game, m.winner, m.isTsumo ? 'ツモ' : 'ロン', 'win');
        }
      }
      else if (e.type === 'cardPlay') {
        const who = SM.Main.seatName(e.seat);
        const verb = e.replay ? 'がプレイし直した' : e.reaction ? 'の割り込み' : 'がプレイ';
        SM.Cards.showPlayed(e.cid, [who, verb], SM.Icons.targetLine(e.seat, e.shown, e.reactTo));
      } else if (e.type === 'happening') {
        SM.Cards.showPlayed(e.cid, `${SM.Main.seatName(e.seat)}のハプニング！`);
      } else if (e.type === 'powerTrigger') {
        const d = SM.Cards.def(e.cid);
        const who = SM.Main.seatName(e.seat);
        SM.Cards.showTriggered(e.cid, e.ability ? `${who}が能力を使った` : `${who}の《${d ? d.name : 'パワー'}》が発動`);
      } else if (e.type === 'dice') {
        SM.Fx.dice(e.seat, e.values, e.label, e.sides);
      } else if (e.type === 'waka') {
        SM.Fx.waka(e);
      } else if (e.type === 'withdraw') {
        shout(game, e.seat, '離脱', 'other');
      } else if (e.type === 'powerDestroyed') {
        if (e.cid) broken.push({ panel: panelOf(game, e.seat), cid: e.cid });
      } else if (e.type === 'cardCountered') {
        if (e.cid) SM.FxAct.countered(e.cid);
      } else if (e.type === 'rps') {
        SM.Fx.rps(e.a, e.b, e.ha, e.hb);
      } else if (e.type === 'compare') {
        SM.Fx.compare(e, game.red);
      } else if (e.type === 'roulette') {
        SM.Fx.roulette(e);
      }
      // 和了したら次の局が始まるまでBGMを止める
      if (e.type === 'end' && e.result && e.result.type === 'agari') SM.Audio.holdBgm(true);
      else if (e.type === 'deal') {
        SM.Audio.holdBgm(false);
        SM.FxWin.cancel();
      }
      // 自分の打牌の音は押した時に鳴らしている（sm_input）ので、届いた時には鳴らさない
      const snd = e.type === 'discard' && e.seat === game.you && SM.Input.takeOutSound() ? null : soundOf(e);
      if (snd) sounds.add(snd);
      SM.Log.add(game, e);
    }
    for (const snd of sounds) SM.Audio.se(snd);
    // 和了の演出の間は、その下の破壊・点数の演出を出さない
    if (SM.FxWin.playing()) return;
    if (broken.length) SM.FxAct.destroyed(broken);
    const pay = SM.FxCore.sumPayments(events);
    if (pay.length) SM.FxAct.payments(pay.map((p) => ({ panel: panelOf(game, p.seat), delta: p.delta })));
  }

  /** 最後に届いた卓の情報で描き直す。force: 各家の表示も必ず作り直す（牌の画像が使えると分かった時など、牌の描き方が変わった時） */
  function rerender(force) {
    if (force) {
      panelKeys.clear();
      partKeys = {};
    }
    if (lastGame) render(lastGame, lastRoom);
  }

  /** 言語が入れ替わった時（《バイリンガル》）: 対局の画面なら描き直し、そうでなければ次に描く時に作り直す */
  function relang() {
    panelKeys.clear();
    partKeys = {};
    if ($('screen-game').classList.contains('active')) rerender();
  }

  SM.Table = { render, showEvents, meldEl, posOf, rerender, WIND, relName, tickClocks, relang };
})();
