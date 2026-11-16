// 対局の初めの演出（2026-11-16）: 全員の名前・アイコンと、使うフルパワーを順に見せる。サーバーは部屋の情報の intro（{ fps: 席ごとの
// フルパワーのIDの並び }）を送っている間、最初の局を始めない（room.js・engine/game.js の INTRO_MS）。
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

  function show(intro, room) {
    preload();
    const key = `${room.code}:${room.gameNo}`;
    if (shownKey === key) return;
    shownKey = key;
    const box = $('intro-seats');
    box.innerHTML = '';
    // 自分から手番の順に並べる
    const n = room.seats.length;
    const me = room.you >= 0 ? room.you : 0;
    for (let i = 0; i < n; i++) {
      const s = (me + i) % n;
      const seat = room.seats[s];
      if (!seat) continue;
      const row = document.createElement('div');
      row.className = `intro__seat${s === room.you ? ' is-you' : ''}`;
      row.style.animationDelay = `${i * 0.45}s`;
      const who = document.createElement('div');
      who.className = 'intro__who';
      const name = span('intro__name', '');
      // 人のプレイヤー名は中国語の表示でも訳さない（CPU の名前は辞書で訳す）
      name.dataset.i18nNames = '';
      name.append(seat.name, s === room.you ? '（あなた）' : '');
      who.append(SM.Icons.el(seat.icon), name);
      const fps = document.createElement('div');
      fps.className = 'intro__fps';
      for (const cid of (intro.fps && intro.fps[s]) || []) fps.appendChild(SM.Cards.el(cid, { size: 'mini', onClick: () => SM.Cards.showDetail(cid) }));
      row.append(who, fps);
      box.appendChild(row);
    }
  }

  SM.Intro = { show };
})();
