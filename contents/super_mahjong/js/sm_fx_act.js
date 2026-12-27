// アクションの演出（2026-12-28。ver 2.03）: リーチ・鳴き・カン・抜き・破壊・打ち消し・点数の増減・カードのプレイの光。
// どれも操作に重ねて流し（クリックは下に通す）、対局の進みを待たせない。見た目は super_mahjong_fx.css の fxa- で始まるもの
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const Core = () => SM.FxCore;

  const el = (cls, text) => {
    const e = document.createElement('div');
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // インライン SVG を作る（ひび割れなど）
  const svgEl = (cls, vb, body) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('viewBox', vb);
    s.setAttribute('preserveAspectRatio', 'none');
    s.innerHTML = body;
    return s;
  };

  // 端の席でも画面外へはみ出さないよう横位置を収める
  const clampX = (x, pad) => {
    const p = Math.min(innerWidth * 0.48, pad);
    return Math.max(p, Math.min(innerWidth - p, x));
  };

  // 発声の色（鳴きのボタンの色とそろえる）
  const COLOR = { win: '#ff4a3d', riichi: '#ff9a2e', pon: '#4d8dff', chi: '#3fc46a', kan: '#b768e8', kita: '#ffe04a', other: '#ffffff' };

  /** 席の上の発声（ポン・チー・カン・抜きなど）。panel: 席の要素、kind: COLOR の名前、text: 文 */
  function shout(panel, kind, text) {
    Core().placeOf(panel, ({ x, y }) => {
      const lite = Core().lite();
      const c = COLOR[kind] || COLOR.other;
      const box = el(`fxa-shout fxa-shout--${kind}${lite ? ' fxa-lite' : ''}`);
      box.style.setProperty('--c', c);
      box.style.left = `${clampX(x, 76)}px`;
      box.style.top = `${y}px`;
      const band = el('fxa-shout__band');
      const txt = el('fxa-shout__text', text);
      if (lite) {
        box.append(band, txt);
      } else {
        box.append(el('fxa-shout__ring'), band, txt);
        if (kind === 'kan' || kind === 'win') box.append(el('fxa-shout__ring fxa-shout__ring--2'));
        Core().burst({
          x: clampX(x, 76), y,
          n: kind === 'win' ? 28 : kind === 'kan' ? 24 : 14,
          colors: kind === 'kan' || kind === 'win' || kind === 'kita' ? [c, '#ffffff', '#ffd34d'] : [c, '#ffffff'],
          speed: [140, 390], drag: 3.2, life: [320, 620], size: [3, 6],
        });
      }
      Core().add(box, 900);
    });
  }

  /** リーチ: 斜めの光の帯が画面を横切り、文字と名前・アイコン（控えめの時は、席 panel の上の発声だけ） */
  function riichi(seat, panel) {
    if (Core().lite()) { shout(panel, 'riichi', 'リーチ'); return; }
    const box = el('fxa-riichi');
    const stage = el('fxa-riichi__stage');
    const band = el('fxa-riichi__band');
    const beam = el('fxa-riichi__beam');
    const gleam = el('fxa-riichi__gleam');
    const inner = el('fxa-riichi__inner');
    const who = el('fxa-riichi__who');
    who.appendChild(SM.Icons.nameTag(seat));
    inner.append(el('fxa-riichi__text', 'リーチ'), who);
    stage.append(band, beam, gleam, inner);
    box.appendChild(stage);
    Core().add(box, 1100);
    // 帯の傾き（右上がり8度 ≒ -0.14 rad）に沿って火花を流す（名前の上に太く重ならないよう細めで上下縁寄りに）
    const y0 = innerHeight * 0.35;
    const slope = -0.1405;
    for (const [fx, delay, n] of [[0.2, 0, 12], [0.5, 40, 12], [0.78, 90, 12]]) {
      const bx = innerWidth * fx;
      const by = y0 + (bx - innerWidth / 2) * slope;
      Core().burst({
        x: bx, y: by, w: innerWidth * 0.24, h: 48, n,
        colors: ['#ffffff', '#ffd34d', '#ff9a2e', '#ff4a1f'],
        shape: 'spark', angle: [-0.21, -0.07], speed: [380, 860], drag: 1.6, life: [380, 720], size: [2, 4.5], delay,
      });
    }
  }

  // 割れる片のひび割れ線（CSS の固定 clip-path と同じ頂点。白発光の上に赤の亀裂を重ねる）
  const CRACK_4 = '<path class="fxa-break__cg" d="M64 0 L48 46 L0 56 M48 46 L100 42 M48 46 L56 100"/><path class="fxa-break__cc" d="M64 0 L48 46 L0 56 M48 46 L100 42 M48 46 L56 100"/>';
  const CRACK_3 = '<path class="fxa-break__cg" d="M0 40 L50 48 L100 34 M50 48 L46 100"/><path class="fxa-break__cc" d="M0 40 L50 48 L100 34 M50 48 L46 100"/>';

  /** 破壊されたパワー: 席の場の上でカードが割れて砕ける。list: [{ panel, cid }]（一度に6枚まで） */
  function destroyed(list) {
    const items = list.slice(0, 6);
    const lite = Core().lite();
    // 4枚以上は3片に減らし、同時に動く要素を25個以内に収める
    const shards = items.length > 3 ? 3 : 4;
    // 同じ席に複数枚ある時は少し横に広げて重なりすぎを防ぐ
    const byPanel = new Map();
    for (const it of items) {
      if (!byPanel.has(it.panel)) byPanel.set(it.panel, []);
      byPanel.get(it.panel).push(it);
    }
    byPanel.forEach((group, panel) => {
      Core().placeOf(panel, ({ x, y }) => {
        const step = group.length > 3 ? 28 : 38;
        const half = ((group.length - 1) * step) / 2;
        group.forEach(({ cid }, idx) => {
          const cx = clampX(x - half + idx * step, 46);
          const cy = y + (idx % 2 ? -6 : 6);
          const box = el(`fxa-break${lite ? ' fxa-lite' : ''}`);
          box.style.left = `${cx}px`;
          box.style.top = `${cy}px`;
          box.style.setProperty('--d', `${idx * 24}ms`);
          if (lite) {
            box.appendChild(SM.Cards.el(cid, { size: 'mini', detail: false }));
          } else {
            for (let s = 1; s <= shards; s++) {
              const part = el(`fxa-break__shard fxa-break__s${shards}-${s}`);
              part.appendChild(SM.Cards.el(cid, { size: 'mini', detail: false }));
              box.appendChild(part);
            }
            const flash = el('fxa-break__flash');
            flash.appendChild(svgEl('fxa-break__crack', '0 0 100 100', shards === 4 ? CRACK_4 : CRACK_3));
            box.appendChild(flash);
            Core().burst({
              x: cx, y: cy, w: 48, h: 68,
              n: items.length > 3 ? 6 : 12,
              colors: ['#ffffff', '#ffd34d', '#ff6a3d', '#e8dfd0'],
              shape: 'flake', speed: [90, 260], gravity: 480, drag: 1.2,
              life: [420, 700], size: [3, 6], delay: 140 + idx * 24,
            });
          }
          Core().add(box, 900);
        });
      });
    });
  }

  /** 打ち消されたカード: 画面の真ん中で灰色になり、赤い×で消える */
  function countered(cid) {
    const lite = Core().lite();
    const box = el(`fxa-counter${lite ? ' fxa-lite' : ''}`);
    const wrap = el('fxa-counter__wrap');
    wrap.append(SM.Cards.el(cid, { size: 'mini', detail: false }), el('fxa-counter__veil'));
    box.append(wrap, el('fxa-counter__slash fxa-counter__slash--1'), el('fxa-counter__slash fxa-counter__slash--2'));
    Core().add(box, 900);
    if (!lite) {
      const cx = innerWidth / 2;
      const cy = innerHeight / 2;
      Core().burst({
        x: cx, y: cy, w: 60, h: 60, n: 10,
        colors: ['#ff4a1f', '#e2261c', '#ffd34d'], shape: 'spark',
        angle: [0.5, 1.05], speed: [200, 460], drag: 3, life: [280, 500], size: [3, 6], delay: 70,
      });
      Core().burst({
        x: cx, y: cy, w: 60, h: 60, n: 10,
        colors: ['#ff4a1f', '#e2261c', '#ffffff'], shape: 'spark',
        angle: [2.1, 2.65], speed: [200, 460], drag: 3, life: [280, 500], size: [3, 6], delay: 140,
      });
    }
  }

  /** 点数の増減を席の上に出す。list: [{ panel, delta }] */
  function payments(list) {
    const lite = Core().lite();
    for (const { panel, delta } of list) {
      Core().placeOf(panel, ({ x, y }) => {
        const pts = SM.Main.points(Math.abs(delta));
        const text = `${delta > 0 ? '+' : '-'}${pts}`;
        const lenCls = text.length >= 12 ? ' fxa-pay--xlong' : text.length >= 8 ? ' fxa-pay--long' : '';
        const box = el(`fxa-pay ${delta > 0 ? 'fxa-pay--plus' : 'fxa-pay--minus'}${lenCls}${lite ? ' fxa-lite' : ''}`, text);
        // 青天井の長い数字でも端の席で画面外へ切れないよう余白を確保
        const pad = Math.min(innerWidth * 0.46, Math.max(58, text.length * (lenCls ? 10 : 12)));
        const cx = clampX(x, pad);
        box.style.left = `${cx}px`;
        box.style.top = `${y}px`;
        Core().add(box, 1300);
        if (!lite && delta > 0) {
          Core().burst({
            x: cx, y, w: 56, h: 16, n: 8,
            colors: ['#ffd34d', '#7dff8b', '#ffffff'], shape: 'glow',
            angle: [-Math.PI * 0.85, -Math.PI * 0.15], speed: [45, 120], drag: 2, life: [450, 780], size: [3, 6],
          });
        }
      });
    }
  }

  /**
   * カードのプレイ・発動の拡大表示（#card-play。sm_cards.js が中身を作った後に呼ぶ）に光を足す。
   * box には --rc（カードタイプの色）と、フルパワーは .is-full、超・フルパワーは .is-super が付いている。表示の時間は変えない
   */
  function cardPlay(box, { color, full, sup, trigger }) {
    if (Core().lite()) return;
    const cls = ['fxa-card-light'];
    if (full) cls.push('fxa-card-light--full');
    if (sup) cls.push('fxa-card-light--super');
    if (trigger) cls.push('fxa-card-light--trigger');
    const root = el(cls.join(' '));
    if (sup) root.appendChild(el('fxa-card-light__aura'));
    root.appendChild(el('fxa-card-light__glow'));
    root.appendChild(el('fxa-card-light__rays'));
    if (sup) root.appendChild(el('fxa-card-light__rays2'));
    if (full) {
      const band = el('fxa-card-light__band');
      band.appendChild(el('fxa-card-light__beam'));
      root.appendChild(band);
    }
    if (trigger || sup) root.appendChild(el('fxa-card-light__ring'));
    if (trigger) root.appendChild(el('fxa-card-light__ring fxa-card-light__ring--2'));
    box.prepend(root);
    // 粒は、カードの後ろから周りへ広がる（2026-12-28 ユーザー指定。はじめは真ん中でカードの上に散らしていた）。
    // カードの所は、配置の計算が終わった後に読む（sm_fx_core.js の placeOf と同じ理由）。大きさは飛び出す動きの途中でも変わらない offset で
    const card = box.querySelector('.card');
    const around = (o) => Core().later(() => {
      if (!card.isConnected || box.hidden) return;
      const r = card.getBoundingClientRect();
      Core().burst({ ...o, x: r.left + r.width / 2, y: r.top + r.height / 2, w: card.offsetWidth, h: card.offsetHeight, behind: true });
    }, 110);
    if (sup) {
      around({
        n: 32,
        colors: ['#ff4a1f', '#ffd34d', '#ffffff', color], shape: 'glow',
        speed: [90, 380], drag: 1.8, life: [550, 1100], size: [4, 10],
      });
      Core().burst({
        x: innerWidth / 2, y: innerHeight * 0.85, w: innerWidth * 0.8, h: 40, n: 18,
        colors: ['#ff4a1f', '#e2261c', '#ffd34d'], shape: 'spark',
        angle: [-Math.PI * 0.62, -Math.PI * 0.38], speed: [260, 560], drag: 1.2, life: [600, 1100], size: [3, 7], delay: 80,
      });
    } else if (full) {
      around({
        n: 34,
        colors: [color, '#ffd34d', '#ff6a1f', '#fff8d6'], shape: 'glow',
        speed: [90, 360], drag: 2, life: [500, 1000], size: [4, 9],
      });
    } else {
      around({
        n: 20,
        colors: [color, '#fff2c0'], shape: 'glow',
        speed: [70, 260], drag: 2.2, life: [420, 850], size: [3.5, 8],
      });
    }
  }

  SM.FxAct = { shout, riichi, destroyed, countered, payments, cardPlay };
})();
