// 対局の初めの演出（2026-11-16）: 全員の名前・アイコンと、使うフルパワーを順に見せる。サーバーは部屋の情報の intro（{ fps: 席ごとの
// フルパワーのIDの並び }）を送っている間、最初の局を始めない（room.js・engine/game.js の INTRO_MS）。
// 2026-12-25 から、席ごとの斜めの板（帯）が左右から交互に斜めにすっと入り、最後に真ん中へ「対局開始」を押す形（動きは CSS の .intro__band）。
// 見せている間に、牌（すべての牌種・赤ドラ・裏）を見えない所に描いて画像を読み込んでおく（対局が始まった時に重くならないように）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  let shownKey = null;   // 出している演出（部屋コード:対局の番号。同じ知らせが何度届いても始めから出し直さない）
  let preloaded = false;

  const span = (cls, text) => {
    const e = document.createElement('span');
    e.className = cls;
    e.textContent = text;
    return e;
  };

  /** 牌の画像を読み込んでおく（1回だけ。見えない所に1枚ずつ描く） */
  function preload() {
    if (preloaded) return;
    preloaded = true;
    const box = $('intro-preload');
    for (let k = 0; k < 39; k++) box.appendChild(SM.Tiles.kindEl(k, { size: 'hand' }));
    for (const k of [4, 13, 22]) box.appendChild(SM.Tiles.kindEl(k, { size: 'hand', red: true }));
    box.appendChild(SM.Tiles.el(null, { size: 'hand' }));
  }

  const img = (cls, src) => {
    const e = document.createElement('img');
    e.className = cls;
    e.src = src;
    e.alt = '';
    e.draggable = false;
    return e;
  };
  // 自分から見た席（自分から手番の順に 0, 1, 2…）
  const POS = { 4: ['あなた', '下家', '対面', '上家'], 3: ['あなた', '下家', '上家'] };
  // 板の色（上から順に。色相）
  const HUES = [215, 275, 160, 350];

  /**
   * 席ごとの板を作る。上から下家・対面・上家と並べ、一番下が自分（卓の画面で自分の手牌が下にあるのに合わせる）。
   * 入ってくるのも上から順で、最後が自分。板は左右から交互に入り、席と名前・アイコンは入ってくる側、フルパワーは反対の側に
   * 大きく置く。一番下の自分の板はいつも右から（板は右上がりなので、一番上の板は左、一番下の板は右の方が画面の中に広く見えていて、
   * そこに長い名前を置く。フルパワーは狭くなる側なので、板の真ん中寄りに置く。三麻は真ん中の板も右から）
   */
  function show(intro, room) {
    preload();
    const key = `${room.code}:${room.gameNo}`;
    if (shownKey === key) return;
    shownKey = key;
    const box = $('intro-seats');
    box.innerHTML = '';
    const n = room.seats.length;
    const me = room.you >= 0 ? room.you : 0;
    const list = [];
    for (let i = 1; i <= n; i++) {
      const off = i % n;
      const s = (me + off) % n;
      if (room.seats[s]) list.push({ off, s, seat: room.seats[s] });
    }
    // 「対局開始」を置く板の間: 真ん中に近い所（四麻は真ん中、三麻は一番上と2番目の板の間）。その下の板の上を広く空ける
    const chan = Math.floor(list.length / 2);
    list.forEach(({ off, s, seat }, k) => {
      const right = k === list.length - 1 || k % 2 === 1;
      const band = document.createElement('div');
      band.className = `intro__band intro__band--${right ? 'r' : 'l'}${s === room.you ? ' is-you' : ''}${k === chan ? ' is-chan' : ''}`;
      band.style.setProperty('--k', String(k));
      band.style.setProperty('--hue', String(HUES[k % HUES.length]));
      // アイコン: 名前の横（縦長の画面は下）に、ほかの画面と同じ四角で小さく出し（フルパワーの方を目立たせる）、
      // 板の入ってくる側に絵をぼかして敷く
      const art = document.createElement('div');
      art.className = 'intro__art';
      const src = SM.Icons.srcOf(seat.icon);
      if (src) art.appendChild(img('intro__art-bg', src));
      const face = document.createElement('div');
      face.className = 'intro__face';
      // 画像がまだ無い報酬のアイコンは名前の1文字目。アイコンが無ければ何も出さない（空の枠を出さない）
      const pic = SM.Icons.el(seat.icon);
      if (pic.childNodes.length) face.appendChild(pic);
      const info = document.createElement('div');
      info.className = 'intro__info';
      const who = document.createElement('div');
      who.className = 'intro__who';
      const pos = span('intro__pos', (POS[n] || POS[4])[off] || '');
      // 人のプレイヤー名は中国語の表示でも訳さない（CPU の名前は辞書で訳す）
      const name = span('intro__name', seat.name);
      name.dataset.i18nNames = '';
      who.append(pos, name);
      info.appendChild(who);
      if (face.childNodes.length) info.appendChild(face);
      // フルパワー: 板の反対の側（枚数で、名前などの欄の幅を決める。CSS の --fpg）
      const fps = document.createElement('div');
      fps.className = 'intro__fps';
      const ids = (intro.fps && intro.fps[s]) || [];
      for (const cid of ids) fps.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
      band.style.setProperty('--nfp', String(ids.length));
      // 3 枚以上（文殊の知恵）は、縦長の画面では 2 枚ずつ折り返す
      if (ids.length > 2) band.classList.add('is-many');
      band.append(art, info, fps);
      box.appendChild(band);
    });
    // 板の数（帯の高さ・「対局開始」を出す時）と、「対局開始」を置く板の間（--t 番目の板の上）
    const screen = $('screen-intro');
    screen.style.setProperty('--n', String(list.length));
    screen.style.setProperty('--t', String(chan));
  }

  SM.Intro = { show };
})();
