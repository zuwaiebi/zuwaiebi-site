// 操作: 打牌選択・行動ボタン・鳴き方の選択・カードのプレイ・持ち時間表示
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const ONECLICK_KEY = 'super_mahjong_oneclick';
  const NOCALL_KEY = 'super_mahjong_nocall';

  let game = null;
  let prompt = null;       // 自分への手番・鳴きの問い合わせ
  let actions = [];
  let discardSet = new Set();
  let riichiSet = new Set();
  let riichiMode = false;
  let faceDown = false;
  let selected = null;
  let sentId = null;       // 同じ問い合わせに二重送信しない
  let deadline = null;
  // 切ったけれど、まだサーバーの返事（次の卓の情報）が届いていない牌 { promptId, tile, entry: 河に置く形 }。
  // 卓はこの牌を手牌から出して河の最後に置いて描く（sm_table の withOut）。本番はサーバーまでの往復が数百msかかるので、
  // 返事を待ってから動かすと押してから牌が動くまで遅れる。問い合わせが変わった（サーバーが受け付けた）・拒否された時に消す
  let out = null;
  let outSoundAt = 0;      // 打牌の音を押した時に鳴らした時刻（サーバーから届く自分の打牌の音は鳴らさない）

  const sent = () => !prompt || prompt.id === sentId;

  // 選んでいる牌を変える（スマホでは同じ牌を光らせる。手牌が？の時は光らせない）
  function select(t) {
    if (selected === t) return;
    selected = t;
    const masked = game && game.players[game.you] && game.players[game.you].masked;
    SM.Tiles.highlightSelected(masked ? null : t);
  }

  function sendAction(action) {
    if (sent()) return;
    // 接続が切れていて送れなかった時は送っていない扱いにする（つながり直すと同じ問い合わせが届くので、押し直せる）
    if (!SM.Net.send({ type: 'answer', promptId: prompt.id, answer: action })) return;
    sentId = prompt.id;
    // 切った牌は返事を待たずに手牌から出し、河に置き、音を鳴らす（手牌から出る演出は、選んで持ち上げていた高さから始まる）
    if ((action.type === 'discard' || action.type === 'riichi') && Number.isInteger(action.tile)) {
      const me = game.players[game.you];
      out = {
        promptId: prompt.id,
        tile: action.tile,
        entry: { tile: action.tile, tsumogiri: action.tile === me.drawn, riichi: action.type === 'riichi', called: false, faceDown: Boolean(action.faceDown) },
      };
      outSoundAt = performance.now();
      SM.Audio.se('打牌');
    }
    select(null);
    riichiMode = false;
    closeChooser();
    SM.Cards.hideDetail();
    renderButtons();
    SM.Table.rerender();
  }

  function oneClick() { return $('opt-oneclick').checked; }

  function update(g) {
    game = g;
    const p = g.prompt && (g.prompt.kind === 'turn' || g.prompt.kind === 'call') ? g.prompt : null;
    if (!p || !prompt || p.id !== prompt.id) { riichiMode = false; faceDown = false; select(null); }
    // 切った牌の返事が届いた（問い合わせが変わった）ら、ここからは届いた卓の情報のとおりに描く
    // （時間切れで別の牌が切られた・カードの効果で切る牌が変わった時も、届いた情報で直る）
    if (out && (!p || p.id !== out.promptId)) out = null;
    prompt = p;
    actions = p ? p.actions : [];
    const d = actions.find((a) => a.type === 'discard');
    discardSet = new Set(d ? d.tiles : []);
    const r = actions.find((a) => a.type === 'riichi');
    riichiSet = new Set(r ? r.tiles : []);
    if (!r) riichiMode = false;
    if (selected !== null && !discardSet.has(selected) && !riichiSet.has(selected)) select(null);
    deadline = p && g.timeLeft !== null && g.timeLeft !== undefined ? performance.now() + g.timeLeft : null;
    closeChooser();

    // 鳴かない設定: ロン以外の応答は自動でスキップ（チュートリアルでは確認を見せるので飛ばさない）
    if ($('opt-nocall').checked && !(SM.Tutorial && SM.Tutorial.active()) && p && p.kind === 'call' && !sent() && !actions.some((a) => a.type === 'ron')) {
      setTimeout(() => sendAction({ type: 'pass' }), 150);
    }
    renderButtons();
    renderMyCards();
  }

  function decorateHandTile(el, t) {
    // カードの効果で手牌から選んでいる最中（選び方は sm_prompt）
    if (SM.Prompt.decorateHandPick(el, t)) return;
    el.dataset.tile = t; // チュートリアルが光らせる牌を探す
    const can = riichiMode ? riichiSet.has(t) : discardSet.has(t);
    if (!sent() && (discardSet.size || riichiSet.size)) el.classList.toggle('is-disabled', !can);
    if (t === selected) el.classList.add('is-selected');
    if (riichiMode && riichiSet.has(t)) el.classList.add('is-riichi-cand');
    el.addEventListener('click', () => onTileClick(t));
    el.addEventListener('mouseenter', () => showRiichiWaits(t));
    el.addEventListener('mouseleave', () => showRiichiWaits(null));
  }

  function showRiichiWaits(t) {
    const box = $('riichi-waits');
    if (!riichiMode || t === null || !game || !game.riichiWaits) { box.textContent = ''; return; }
    const w = game.riichiWaits[t];
    box.textContent = w ? `この牌を切ると待ち: ${w.map((k) => SM.Tiles.kindLabel(k)).join(' ')}` : '';
  }

  function onTileClick(t) {
    if (sent()) return;
    const set = riichiMode ? riichiSet : discardSet;
    if (!set.has(t)) return;
    if (oneClick() || selected === t) {
      sendAction({ type: riichiMode ? 'riichi' : 'discard', tile: t, faceDown });
      return;
    }
    select(t);
    SM.Table.rerender();
    showRiichiWaits(t);
  }

  function button(label, cls, onClick) {
    const b = document.createElement('button');
    b.className = `action-button ${cls || ''}`;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  function chooser(title, rows, onPick) {
    const box = $('chooser');
    box.innerHTML = '';
    const h = document.createElement('div');
    h.className = 'chooser__title';
    h.textContent = title;
    box.appendChild(h);
    rows.forEach((row, i) => {
      const b = document.createElement('button');
      b.className = 'chooser__item';
      if (row.label) b.append(row.label);
      (row.tiles || []).forEach((t) => b.appendChild(SM.Tiles.el(t, { red: game.red, size: 'sm', mask: SM.Tiles.maskedIn(game, t) })));
      b.addEventListener('click', () => onPick(i));
      box.appendChild(b);
    });
    box.appendChild(button('やめる', 'is-sub', closeChooser));
    box.hidden = false;
  }
  function closeChooser() { const b = $('chooser'); if (b) b.hidden = true; }

  const kindTile = (k) => k * 4 + 1;

  function renderButtons() {
    const box = $('actions');
    // 鳴き・和了・リーチ・スキップは自分の領域の上にはみ出して出す
    const top = $('call-actions');
    box.innerHTML = '';
    top.innerHTML = '';
    const hint = $('action-hint');
    hint.textContent = '';
    if (sent() || !game) return;
    const has = (type) => actions.filter((a) => a.type === type);
    const tile = prompt.tile;
    const name = (s) => SM.Main.seatName(s);

    // 色: ロン・ツモ＝赤、リーチ＝オレンジ、ポン＝青、チー＝緑、カン（亜空槓も）＝紫、抜き＝黄
    if (has('tsumo').length) top.appendChild(button('ツモ', 'is-win', () => sendAction({ type: 'tsumo' })));
    if (has('ron').length) top.appendChild(button('ロン', 'is-win', () => sendAction({ type: 'ron' })));
    if (has('riichi').length) {
      top.appendChild(button(riichiMode ? 'リーチ取消' : 'リーチ', 'is-riichi', () => {
        riichiMode = !riichiMode;
        select(null);
        renderButtons();
        SM.Table.rerender();
      }));
    }
    const pon = has('pon')[0];
    if (pon) {
      top.appendChild(button('ポン', 'is-pon', () => {
        if (pon.options.length === 1) sendAction({ type: 'pon', option: 0 });
        else chooser('どの牌でポンしますか', pon.options.map((o) => ({ tiles: [...o, tile] })), (i) => sendAction({ type: 'pon', option: i }));
      }));
    }
    const chi = has('chi')[0];
    if (chi) {
      top.appendChild(button('チー', 'is-chi', () => {
        if (chi.options.length === 1) sendAction({ type: 'chi', option: 0 });
        else chooser('どの形でチーしますか', chi.options.map((o) => ({ tiles: [...o, tile] })), (i) => sendAction({ type: 'chi', option: i }));
      }));
    }
    // 《リーフドラゴン》: 手牌2枚を捨牌と同じ牌に変えてポン（変える2枚は次に手牌から選ぶ）
    if (has('leafPon').length) top.appendChild(button('リーフドラゴンでポン', 'is-pon', () => sendAction({ type: 'leafPon' })));
    if (has('minkan').length) top.appendChild(button('カン', 'is-kan', () => sendAction({ type: 'minkan' })));
    if (has('akan').length) top.appendChild(button('亜空槓', 'is-kan', () => sendAction({ type: 'akan' })));
    const kans = [...has('ankan'), ...has('kakan')];
    if (kans.length) {
      top.appendChild(button('カン', 'is-kan', () => {
        if (kans.length === 1) sendAction({ ...kans[0] });
        else {
          chooser('どの牌でカンしますか', kans.map((k) => ({ tiles: [kindTile(k.kind)], label: k.target !== undefined ? `${name(k.target)}のポンに` : '' })), (i) => sendAction({ ...kans[i] }));
        }
      }));
    }
    const kitas = has('kita');
    if (kitas.length) {
      top.appendChild(button('抜き', 'is-kita', () => {
        if (kitas.length === 1) sendAction({ ...kitas[0] });
        else chooser('どの牌を抜きますか', kitas.map((k) => ({ tiles: [kindTile(k.kind)] })), (i) => sendAction({ ...kitas[i] }));
      }));
    }
    if (has('kyuushu').length) box.appendChild(button('九種九牌', '', () => sendAction({ type: 'kyuushu' })));
    // フルパワーはボタンではなく、手札の横のフルパワーの画像を押してプレイする（renderMyCards）
    for (const a of has('ability')) box.appendChild(button(a.label, 'is-ability', () => sendAction({ type: 'ability', iid: a.iid })));
    if (has('endTurn').length) box.appendChild(button('手番を終える', 'is-sub', () => sendAction({ type: 'endTurn' })));
    // 《アヌビス神》: カードを使わなければ、打牌などの麻雀の行動はCPU（アヌビス神）に任せる
    if (has('anubis').length) box.appendChild(button('アヌビス神に任せる', 'is-sub', () => sendAction({ type: 'anubis' })));
    // 《TACO雀士》: 同じく、カードを使わなければタコに任せる
    if (has('taco').length) box.appendChild(button('タコに任せる', 'is-sub', () => sendAction({ type: 'taco' })));
    const d = has('discard')[0];
    if (d && d.faceDown) {
      box.appendChild(button(faceDown ? '裏向き: ON' : '裏向き: OFF', 'is-sub', () => { faceDown = !faceDown; renderButtons(); }));
    }
    if (has('pass').length) top.appendChild(button('スキップ', 'is-sub', () => sendAction({ type: 'pass' })));

    if (riichiMode) hint.textContent = 'リーチ宣言牌を選んでください';
    else if (has('anubis').length) hint.textContent = 'カードを使うか、アヌビス神に任せてください';
    else if (has('taco').length) hint.textContent = 'カードを使うか、タコに任せてください';
    else if (prompt.kind === 'call') hint.textContent = `${SM.Tiles.label(tile, game.red)} に対して`;
    else if (discardSet.size && !actions.some((a) => a.type === 'tsumo')) hint.textContent = oneClick() ? '切る牌をクリック' : '切る牌を選んでもう一度タップ';
  }

  // 前に描いた手札・フルパワーの目印（中身と押せるかが同じなら作り直さない。届く卓の情報の多くでは変わらない）
  let myCardsKey = '';

  function renderMyCards() {
    const box = $('my-cards');
    if (!box || !game) return;
    const playable = new Set();
    const cardAct = actions.find((a) => a.type === 'card');
    if (cardAct && !sent()) for (const iid of cardAct.iids) playable.add(iid);
    const me = game.players[game.you];
    // フルパワー（カスタムモードの文殊の知恵では3つ。idx でどれかを送る）。前の形（fp だけ）の記録でも出せるように
    const fps = me.fps || (me.fp ? [{ ...me.fp, idx: 0 }] : []);
    const canFps = fps.map((fp) => !sent() && actions.some((a) => a.type === 'fullPower' && (a.idx ?? 0) === fp.idx));
    const key = JSON.stringify([game.cardsEnabled, game.myCards, game.handLimit, fps, [...playable], canFps]);
    if (key === myCardsKey) return;
    myCardsKey = key;
    box.innerHTML = '';
    box.hidden = !game.cardsEnabled;
    if (!game.cardsEnabled) return;
    const label = document.createElement('div');
    label.className = 'my-cards__label';
    // 手札の上限（カスタムモードのリミットブレイクで8）
    label.textContent = `手札 ${game.myCards.length}/${game.handLimit || 5}`;
    box.appendChild(label);
    for (const c of game.myCards) {
      const can = playable.has(c.iid);
      // c.n: カードごとに変わる数（クエストの残り回数など。c.unit はその単位）
      const e = SM.Cards.el(c.cid, {
        size: 'mini',
        count: c.n,
        unit: c.unit,
        fmt: c.fmt,
        cls: can ? 'is-playable' : '',
        onClick: () => SM.Cards.showDetail(c.cid, {
          count: c.n, ...(can ? { actions: [{ label: 'このカードをプレイする', onClick: () => sendAction({ type: 'card', iid: c.iid }) }] } : {}),
        }),
      });
      e.dataset.iid = c.iid; // チュートリアルが光らせるカードを探す
      box.appendChild(e);
    }
    // 手札とフルパワーが多い時（リミットブレイク・文殊の知恵）は、スマホでは少し小さくする
    box.classList.toggle('is-many', game.myCards.length + fps.length > 6);
    if (fps.length) {
      // 他のカードと同じく、画像を押して詳しく見てからプレイする
      const wrap = document.createElement('div');
      wrap.className = 'my-cards__fp';
      const cap = document.createElement('div');
      cap.className = 'my-cards__label';
      const one = fps[0];
      cap.textContent = fps.length > 1 ? 'フルパワー'
        : one.playable ? 'フルパワー（使える）' : (one.cooldown ? `フルパワー（あと${one.cooldown}ツモ番）` : 'フルパワー');
      wrap.appendChild(cap);
      fps.forEach((fp, i) => {
        const canFp = canFps[i];
        // fp.n: フルパワーに出す数（《D4C》の聖人の遺体の数「1/9」）
        const e = SM.Cards.el(fp.cid, {
          size: 'mini',
          count: fp.n,
          unit: fp.unit,
          fmt: fp.fmt,
          cls: canFp ? 'is-playable' : fp.playable ? '' : 'is-dim',
          onClick: () => SM.Cards.showDetail(fp.cid, {
            count: fp.n, ...(canFp ? { actions: [{ label: 'このフルパワーをプレイする', onClick: () => sendAction({ type: 'fullPower', idx: fp.idx }) }] } : {}),
          }),
        });
        // 2つ以上ある時は、クールタイムをカードの下に出す
        if (fps.length > 1 && fp.cooldown) {
          const holder = document.createElement('div');
          holder.className = 'my-cards__fp-item';
          const cd = document.createElement('span');
          cd.className = 'my-cards__cd';
          cd.textContent = `あと${fp.cooldown}`;
          holder.append(e, cd);
          wrap.appendChild(holder);
        } else wrap.appendChild(e);
      });
      box.appendChild(wrap);
    }
  }

  // 0.25秒ごとに呼ぶので、文が変わる時だけ書き換える（同じ文を書いても、画面の配置の計算がやり直しになる）
  function tickTimer() {
    const el = $('my-timer');
    const set = (text) => { const v = SM.I18n.t(text); if (el.textContent !== v) el.textContent = v; };
    if (deadline === null || sent()) { set(''); return; }
    const sec = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    set(`残り ${sec}秒`);
    el.classList.toggle('is-urgent', sec <= 5);
  }

  function init() {
    const st = SM.Net.store;
    $('opt-oneclick').checked = st.get(ONECLICK_KEY) === '1' || (st.get(ONECLICK_KEY) === null && matchMedia('(pointer: fine)').matches);
    $('opt-nocall').checked = st.get(NOCALL_KEY) === '1';
    $('opt-oneclick').addEventListener('change', (e) => { st.set(ONECLICK_KEY, e.target.checked ? '1' : '0'); renderButtons(); });
    $('opt-nocall').addEventListener('change', (e) => st.set(NOCALL_KEY, e.target.checked ? '1' : '0'));
    setInterval(tickTimer, 250);
  }

  // サーバーが行動を拒否したら選び直せるようにする
  function onRejected() {
    if (!game) return;
    sentId = null;
    // 先に手牌から出した牌は手牌に戻す
    out = null;
    outSoundAt = 0;
    renderButtons();
    SM.Table.rerender();
  }

  /** 新しい対局が始まった時: 前の対局で送った問い合わせの覚えを消す */
  function reset() { sentId = null; prompt = null; myCardsKey = ''; out = null; outSoundAt = 0; }

  /** 手牌の飾りに使う状態（卓の手牌を作り直すかの目印。sm_table） */
  const handState = () => [sent(), riichiMode, selected, [...discardSet], [...riichiSet], out && out.tile];

  /** 切ったけれど返事がまだの牌（無ければ null。sm_table が手牌から出して河に置いて描く） */
  const outTile = () => out;

  /** サーバーから届いた自分の打牌の音を鳴らさないか（押した時に鳴らしていれば true。1回だけ） */
  function takeOutSound() {
    const played = outSoundAt && performance.now() - outSoundAt < 5000;
    outSoundAt = 0;
    return Boolean(played);
  }

  SM.Input = { init, update, reset, decorateHandTile, handState, onRejected, oneClick, outTile, takeOutSound };
})();
