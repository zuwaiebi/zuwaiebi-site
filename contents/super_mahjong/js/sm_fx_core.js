// 演出の共通の部品（2026-12-28。ver 2.03）: 「演出を控えめにする」の設定・卓の上に重ねる要素の出し入れ・粒を飛ばす canvas・点数の合計。
// 使うのは sm_fx_act.js（リーチ・鳴き・破壊・点数・カードの光）と sm_fx_win.js（和了・役満）。見た目は super_mahjong_fx.css。
// 決まり: 対局の進みを待たせない（操作は下に通す）・動かすのは transform と opacity だけ・粒は canvas 1枚で数に上限・
// 演出が無い間は描画を止める。演出だけを見るには、サーバーのフォルダで node tools/fx-preview.mjs
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const LITE_KEY = 'super_mahjong_fxlite';
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  const COARSE = window.matchMedia('(pointer: coarse)');

  // ---- 演出を控えめにする（揺れ・閃光・粒を出さない。決めていなければ、端末の「動きを減らす」設定に合わせる） ----
  function lite() {
    const v = SM.Net.store.get(LITE_KEY);
    return v === null ? REDUCED.matches : v === '1';
  }

  // ---- 卓の上に重ねる要素（#fx-act。操作は下に通す） ----
  const timers = new Set();
  let gen = 0;   // clear のたびに増やす（位置を待っている間に消されたら出さない）
  /** ms 後に呼ぶ（clear で取り消す） */
  function later(fn, ms) {
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
    timers.add(t);
    return t;
  }
  /** 要素を #fx-act に置き、ms 後に取り除く */
  function add(node, ms) {
    $('fx-act').appendChild(node);
    later(() => node.remove(), ms);
    return node;
  }

  /**
   * 要素の画面上の位置を、配置の計算が終わった後に渡す（卓を描き直した直後にその場で読むと、画面全体の配置の計算を
   * 余分にさせて重い）。見えない所（スクロールの先）なら画面の中へ寄せる。席が手牌の欄（.my-area）の下に隠れている時
   * （横向きのスマホなど）は、手牌やボタンに重ねないよう、欄のすぐ上（自分の席は欄の上の端）へ。cb({ x, y: 真ん中, w, h })
   */
  function placeOf(el, cb) {
    const at = gen;
    requestAnimationFrame(() => at === gen && later(() => {
      if (!el || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      const pad = 40;
      const clamp = (v, max) => Math.max(pad, Math.min(max - pad, v));
      const area = document.querySelector('.my-area').getBoundingClientRect();
      let y = r.top + r.height / 2;
      if (area.height && y > area.top - 20) y = area.top + (el.id === 'seat-bottom' ? 20 : -20);
      cb({ x: clamp(r.left + r.width / 2, innerWidth), y: clamp(y, innerHeight), w: r.width, h: r.height });
    }, 0));
  }

  // ---- 粒（#fx-canvas。画面いっぱいの canvas 1枚を等倍で使い、飛んでいる粒が無くなったら止める） ----
  const maxParticles = () => (COARSE.matches || innerWidth < 700 ? 60 : 120);
  let parts = [];
  let raf = 0;
  let lastAt = 0;
  // 色ごとの光の玉（毎回ぼかしを描かず、作っておいた絵を置く）
  const sprites = new Map();
  function sprite(color) {
    let c = sprites.get(color);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.25, color);
    grad.addColorStop(1, 'transparent');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    sprites.set(color, c);
    return c;
  }
  const between = (v) => (Array.isArray(v) ? v[0] + Math.random() * (v[1] - v[0]) : v);

  /**
   * 粒を飛ばす。o: {
   *   x, y: 出る所（px）。w, h: 出る所の広がり（px。無ければ1点）
   *   behind: true なら、x, y を真ん中とする w × h の四角（カード）の縁から外へ向かって出し、四角の上には描かない（カードの後ろから出たように見せる）
   *   n: 数（上限を超える分は出さない）, colors: ['#ffd34d', …]
   *   shape: 'spark'（飛ぶ向きに伸びる火花）| 'glow'（光の玉）| 'flake'（ひらひら回る金箔）
   *   speed: [最小, 最大]（px/秒）, angle: [から, まで]（ラジアン。0 が右、-Math.PI/2 が上。無ければ全方向）
   *   gravity: px/秒²（正で下へ）, drag: 1秒あたりの減速（0〜。大きいほどすぐ止まる）
   *   life: [最小, 最大]（ms）, size: [最小, 最大]（px）, delay: 出すまでの ms }
   * 「演出を控えめにする」の時は何も出さない
   */
  function burst(o) {
    if (lite() || document.hidden) return;
    if (o.delay) { later(() => burst({ ...o, delay: 0 }), o.delay); return; }
    const n = Math.min(o.n || 0, maxParticles() - parts.length);
    const card = o.behind ? { x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h } : null;
    for (let i = 0; i < n; i++) {
      let dx = (Math.random() - 0.5) * (o.w || 0);
      let dy = (Math.random() - 0.5) * (o.h || 0);
      let a = o.angle ? between(o.angle) : Math.random() * Math.PI * 2;
      if (card) {
        // 縁の上の1点（辺の長さに合わせてどの辺かを選ぶ）から、真ん中と反対の向きへ
        if (Math.random() * (o.w + o.h) < o.w) dy = (Math.random() < 0.5 ? -0.5 : 0.5) * o.h;
        else dx = (Math.random() < 0.5 ? -0.5 : 0.5) * o.w;
        a = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.9;
      }
      const v = between(o.speed || [100, 400]);
      const life = between(o.life || [500, 900]) / 1000;
      parts.push({
        x: o.x + dx, y: o.y + dy, card,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: o.gravity || 0, drag: o.drag || 0,
        t: 0, life, size: between(o.size || [3, 6]), color: o.colors[Math.floor(Math.random() * o.colors.length)],
        shape: o.shape || 'spark', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12,
      });
    }
    if (parts.length && !raf) start();
  }

  function start() {
    const cv = $('fx-canvas');
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    cv.hidden = false;
    lastAt = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function draw(g, p) {
    const left = 1 - p.t / p.life;
    g.globalAlpha = Math.min(1, left * 2);
    if (p.shape === 'glow') {
      g.globalCompositeOperation = 'lighter';
      const s = p.size * (0.5 + left / 2);
      g.setTransform(1, 0, 0, 1, p.x, p.y);
      g.drawImage(sprite(p.color), -s, -s, s * 2, s * 2);
    } else if (p.shape === 'flake') {
      g.globalCompositeOperation = 'source-over';
      // ひらひら: 回りながら幅が細くなったり広がったりする
      const c = Math.cos(p.rot);
      const s = Math.sin(p.rot);
      const w = Math.abs(Math.cos(p.rot * 1.7)) * 0.9 + 0.1;
      g.setTransform(c * w, s * w, -s, c, p.x, p.y);
      g.fillStyle = p.color;
      g.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
    } else {
      g.globalCompositeOperation = 'lighter';
      const v = Math.hypot(p.vx, p.vy) || 1;
      const len = Math.min(46, v * 0.05 + p.size * 2);
      g.setTransform(p.vx / v, p.vy / v, -p.vy / v, p.vx / v, p.x, p.y);
      g.drawImage(sprite(p.color), -len, -p.size * 0.6, len * 1.4, p.size * 1.2);
    }
  }

  function frame() {
    const cv = $('fx-canvas');
    const g = cv.getContext('2d');
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastAt) / 1000);
    lastAt = now;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    parts = parts.filter((p) => (p.t += dt) < p.life && p.y < cv.height + 40);
    if (!parts.length) { raf = 0; cv.hidden = true; return; }
    for (const p of parts) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    // カードの後ろの粒を先に描き、カードの所を消してから、ほかの粒を重ねる
    const cards = new Set();
    for (const p of parts) if (p.card) { cards.add(p.card); draw(g, p); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const c of cards) g.clearRect(c.x, c.y, c.w, c.h);
    for (const p of parts) if (!p.card) draw(g, p);
    raf = requestAnimationFrame(frame);
  }

  /** 出ている演出と、これから出す分をすべて消す（画面を離れた時・次の局が始まった時） */
  function clear() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    gen++;
    $('fx-act').innerHTML = '';
    parts = [];
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    $('fx-canvas').hidden = true;
  }

  /**
   * 一度に届いた出来事の点数の移動を、席ごとに合計する（[{ seat, delta }]。増減が無い席は入れない）。
   * 和了の支払いは結果の画面の表で見せるので数えない
   */
  function sumPayments(events) {
    const sum = new Map();
    const put = (seat, v) => { if (typeof seat === 'number') sum.set(seat, (sum.get(seat) || 0) + v); };
    for (const e of events) {
      if (e.type !== 'payment' || e.kind === 'agari') continue;
      put(e.from, -e.amount);
      put(e.to, e.amount);
    }
    return [...sum].filter(([, v]) => v).map(([seat, delta]) => ({ seat, delta }));
  }

  function init() {
    const box = $('opt-fxlite');
    box.checked = lite();
    box.addEventListener('change', () => {
      SM.Net.store.set(LITE_KEY, box.checked ? '1' : '0');
      if (box.checked) clear();
    });
  }

  SM.FxCore = { init, lite, later, add, placeOf, burst, clear, sumPayments };
})();
