// 牌の表示。SVGで自作描画し、data/tile_img/<名前>.png があればそちらに差し替える。
// 名前: 1m..9m, 1p..9p, 1s..9s, 1z..7z(東南西北白發中), 1f..4f(春夏秋冬)。赤ドラは後ろに r（5mr・3pr・1zr など）、
// 青ドラ（最終兵器・激辛パフェ）は後ろに b（5mb・1zb など）、オールマイティ牌は joker（赤ドラなら jokerr、青ドラなら jokerb）、裏面は back。
// オリジナル牌（カードの効果でだけ出る。2026-12-20）: Zm・Zp・Zs（0萬・0筒・0索）、Tm・Tp・Ts（10萬・10筒・10索）、8z（月牌）、
// 1o（おっ牌）・2o（おっ牌の「おっsp」の絵。サーバーの sps。見た目だけ）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});

  const SUITS = ['m', 'p', 's', 'z'];
  // サーバーから届く「牌IDと牌種がずれている牌」（カードで変化した牌・ゲーム外の牌）
  let overrides = {};
  const kindOf = (id) => (overrides[id] !== undefined ? overrides[id] : id >> 2);
  // 赤ドラの牌: サーバーから届く見えている赤ドラ（山の赤5と、カードで赤ドラにした5以外の牌も）と、
  // 赤ドラありの部屋の山の赤5（牌IDで決まっている。別の牌に変化したものは除く）
  let reds = new Set();
  // 青ドラの牌（サーバーから届く見えている青ドラ）。青ドラになった牌は赤ドラではない（山の赤5も）
  let blues = new Set();
  const isRed = (id, useRed) => !blues.has(id) && (reds.has(id) || (useRed && overrides[id] === undefined && (id === 16 || id === 52 || id === 88)));
  const isBlue = (id) => blues.has(id);
  // 牌の名前の後ろに付ける印（赤ドラ r・青ドラ b）
  const mark = (id, useRed) => (isBlue(id) ? 'b' : isRed(id, useRed) ? 'r' : '');
  // ドラになる牌種、カードの効果でドラになっている牌（ワイマール憲法の1・9など）、
  // カードの効果で別の牌として扱っている牌 { 牌ID: 牌種 / 'J'（オールマイティ牌） }
  let doraKinds = new Set();
  let doraTiles = new Set();
  let asKinds = {};
  // 一攫千金: すべての牌がドラ（手牌・河・副露・抜き北・ドラ表示牌など、見えている牌をすべて光らせる）
  let allDora = false;
  // オールマイティ牌に変化した牌の牌種（大器晩成など）
  const JOKER = 38;
  // オリジナル牌の牌種: 0萬・0筒・0索（39〜41）、10萬・10筒・10索（42〜44）、おっ牌、月牌
  const ZERO = 39, TEN = 42, OPAI = 45, MOON = 46;
  // おっ牌のうち「おっsp」の絵の牌（サーバーから届く。手牌に加わった時に 8.1% で変わる）
  let sps = new Set();
  /** 数牌の数字（0〜10）。数牌でなければ null */
  function numOf(k) {
    if (k < 27) return (k % 9) + 1;
    if (k >= ZERO && k < ZERO + 3) return 0;
    if (k >= TEN && k < TEN + 3) return 10;
    return null;
  }
  // 並べる順（サーバーの tiles.js の sortKey と同じ）: 萬子 0〜10・筒子 0〜10・索子 0〜10・東南西北白發中・月・春夏秋冬・おっ・オールマイティ
  const POS = {};
  [0, 1, 2].forEach((s) => { for (let n = 0; n <= 10; n++) POS[n === 0 ? ZERO + s : n === 10 ? TEN + s : s * 9 + n - 1] = s * 11 + n; });
  [27, 28, 29, 30, 31, 32, 33, MOON, 34, 35, 36, 37, OPAI, JOKER].forEach((k, i) => { POS[k] = 33 + i; });
  const sortKey = (k) => (POS[k] !== undefined ? POS[k] : 100 + k);
  // 名前の1文字目の数字（Z は 0、T は 10）
  const numChar = (c) => (c === 'Z' ? 0 : c === 'T' ? 10 : Number(c));
  // 光沢・切り替えの周期。描き直した牌どうしでも動きがそろうよう、周期の途中から始める
  const SHINE_MS = 3600;
  const FADE_MS = 4000;
  const phase = (period) => `${-(Date.now() % period)}ms`;

  /** 牌の名前（印なし）。おっ牌は「おっsp」の絵なら 2o */
  function baseName(id, k) { return k === OPAI && kindOf(id) === OPAI && sps.has(id) ? '2o' : kindNameOf(k); }
  function nameOf(id, useRed) {
    return baseName(id, kindOf(id)) + mark(id, useRed);
  }
  function kindName(k) {
    if (k >= ZERO && k < ZERO + 3) return `Z${SUITS[k - ZERO]}`;
    if (k >= TEN && k < TEN + 3) return `T${SUITS[k - TEN]}`;
    if (k === MOON) return '8z';
    if (k === OPAI) return '1o';
    return k >= 27 ? `${k - 26}z` : `${(k % 9) + 1}${SUITS[Math.floor(k / 9)]}`;
  }

  const KANJI_NUM = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  // 字牌（8つ目は月牌）
  const HONOR = ['東', '南', '西', '北', '白', '發', '中', '月'];
  const FLOWER = ['春', '夏', '秋', '冬'];
  const LABEL = (name) => {
    if (name === 'mask') return '？';
    // 赤ドラは「3mr」のように3文字目が r（オールマイティ牌は jokerr）。青ドラは b
    const red = name === 'jokerr' || (name.length === 3 && name[2] === 'r') ? '(赤)'
      : name === 'jokerb' || (name.length === 3 && name[2] === 'b') ? '(青)' : '';
    if (name.startsWith('joker')) return `オールマイティ${red}`;
    const n = numChar(name[0]), s = name[1];
    if (s === 'o') return `おっ${red}`;
    if (s === 'f') return FLOWER[n - 1] + red;
    if (s === 'z') return HONOR[n - 1] + red;
    return `${n}${{ m: '萬', p: '筒', s: '索' }[s]}${red}`;
  };

  const RED = '#c8262f', BLUE = '#1f4e9c', GREEN = '#1c7a3e', INK = '#1d1d1d';

  const PIN = {
    1: [[30, 40]], 2: [[30, 21], [30, 59]], 3: [[15, 16], [30, 40], [45, 64]],
    4: [[18, 22], [42, 22], [18, 58], [42, 58]],
    5: [[17, 19], [43, 19], [30, 40], [17, 61], [43, 61]],
    6: [[19, 15], [41, 15], [19, 40], [41, 40], [19, 65], [41, 65]],
    7: [[14, 12], [30, 21], [46, 30], [19, 50], [41, 50], [19, 68], [41, 68]],
    8: [[19, 12], [41, 12], [19, 31], [41, 31], [19, 49], [41, 49], [19, 68], [41, 68]],
    9: [[14, 16], [30, 16], [46, 16], [14, 40], [30, 40], [46, 40], [14, 64], [30, 64], [46, 64]],
    10: [[14, 16], [30, 16], [46, 16], [9, 40], [23, 40], [37, 40], [51, 40], [14, 64], [30, 64], [46, 64]],
  };
  const COLOR = { R: RED, G: GREEN, B: BLUE };
  const PIN_COL = { 1: 'R', 2: 'GG', 3: 'BRG', 4: 'BGGB', 5: 'BGRGB', 6: 'GGRRRR', 7: 'GGGRRRR', 8: 'BBBBBBBB', 9: 'BBBRRRGGG', 10: 'BBBRRRRGGG' };
  const SOU = {
    2: [[30, 21], [30, 59]], 3: [[30, 21], [17, 59], [43, 59]],
    4: [[18, 21], [42, 21], [18, 59], [42, 59]],
    5: [[15, 21], [45, 21], [30, 40], [15, 59], [45, 59]],
    6: [[14, 21], [30, 21], [46, 21], [14, 59], [30, 59], [46, 59]],
    7: [[30, 13], [14, 40], [30, 40], [46, 40], [14, 66], [30, 66], [46, 66]],
    8: [[12, 21], [24, 21], [36, 21], [48, 21], [12, 59], [24, 59], [36, 59], [48, 59]],
    9: [[14, 15], [30, 15], [46, 15], [14, 40], [30, 40], [46, 40], [14, 65], [30, 65], [46, 65]],
    10: [[10, 21], [20, 21], [30, 21], [40, 21], [50, 21], [10, 59], [20, 59], [30, 59], [40, 59], [50, 59]],
  };

  // 青ドラの牌の色（画像が無い時のSVG）
  const BLUE_DORA = '#1565d8';

  function face(name) {
    const n = numChar(name[0]), s = name[1];
    const red = name[2] === 'r';
    const blue = name[2] === 'b';
    // 赤ドラ・青ドラは牌の絵をその色で描く
    const tint = red ? RED : blue ? BLUE_DORA : null;
    const num = n;
    let g = '';
    if (s === 'm') {
      g += `<text x="30" y="34" font-size="27" text-anchor="middle" fill="${tint || INK}" font-weight="700">${KANJI_NUM[num]}</text>`;
      g += `<text x="30" y="68" font-size="28" text-anchor="middle" fill="${blue ? BLUE_DORA : RED}" font-weight="700">萬</text>`;
    } else if (s === 'p' && num === 0) {
      // 0筒: 筒の無い、点線の丸
      g += `<circle cx="30" cy="40" r="17" fill="none" stroke="${tint || BLUE}" stroke-width="2.6" stroke-dasharray="4 4"/>`;
    } else if (s === 'p') {
      const pts = PIN[num];
      const r = num === 1 ? 17 : num === 10 ? 6 : num >= 7 ? 7 : num >= 5 ? 8.5 : 9.5;
      pts.forEach(([x, y], i) => {
        const col = tint || COLOR[PIN_COL[num][i]];
        g += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${col}" stroke-width="2.6"/>`;
        g += `<circle cx="${x}" cy="${y}" r="${r * 0.42}" fill="${col}"/>`;
      });
    } else if (s === 's' && num === 0) {
      // 0索: 索の無い、点線の枠
      g += `<rect x="22" y="14" width="16" height="52" rx="7" fill="none" stroke="${tint || GREEN}" stroke-width="2.6" stroke-dasharray="4 4"/>`;
    } else if (s === 's') {
      if (num === 1) {
        g += `<ellipse cx="30" cy="30" rx="12" ry="14" fill="${tint || GREEN}"/>`;
        g += `<circle cx="34" cy="24" r="3" fill="#fff"/><circle cx="34" cy="24" r="1.6" fill="${INK}"/>`;
        g += `<path d="M18 40 Q30 72 42 40 Z" fill="${blue ? BLUE_DORA : RED}"/><path d="M26 44 L30 70 L34 44 Z" fill="${BLUE}"/>`;
      } else {
        const h = num >= 7 ? 15 : 17;
        SOU[num].forEach(([x, y], i) => {
          let col = GREEN;
          if (red || (num === 5 && i === 2) || (num === 7 && i === 0) || (num === 9 && i % 3 === 1)) col = RED;
          if (blue) col = BLUE_DORA;
          g += `<rect x="${x - 3.2}" y="${y - h / 2}" width="6.4" height="${h}" rx="3" fill="${col}"/>`;
          g += `<line x1="${x - 3.2}" y1="${y}" x2="${x + 3.2}" y2="${y}" stroke="#fff" stroke-width="1.2"/>`;
        });
      }
    } else if (s === 'o') {
      // おっ牌（2o は「おっsp」の絵: 金色で星を付ける）
      const col = tint || (n === 2 ? '#c9a227' : '#d1477a');
      g += `<text x="30" y="50" font-size="22" text-anchor="middle" fill="${col}" font-weight="700">おっ</text>`;
      if (n === 2) g += `<text x="30" y="24" font-size="14" text-anchor="middle" fill="${col}">★</text>`;
    } else if (s === 'f') {
      const col = tint || ['#d1477a', '#2a8c4a', '#c86b1e', '#3d6fb8'][n - 1];
      g += `<circle cx="30" cy="40" r="20" fill="none" stroke="${col}" stroke-width="3"/>`;
      g += `<text x="30" y="52" font-size="30" text-anchor="middle" fill="${col}" font-weight="700">${FLOWER[n - 1]}</text>`;
    } else {
      if (n === 5) {
        g += `<rect x="12" y="14" width="36" height="52" rx="4" fill="none" stroke="${tint || BLUE}" stroke-width="2.4"/>`;
      } else {
        const col = tint || (n === 7 ? RED : n === 6 ? GREEN : n === 8 ? '#b8860b' : INK);
        g += `<text x="30" y="53" font-size="36" text-anchor="middle" fill="${col}" font-weight="700">${HONOR[n - 1]}</text>`;
      }
    }
    // 赤ドラ・青ドラは色だけでは分かりにくい牌（中・五筒など）もあるので、右上にその色の印を付ける
    if (tint) g += `<circle cx="50" cy="10" r="4" fill="${tint}"/>`;
    return g;
  }

  const svgCache = new Map();
  function svg(name) {
    if (svgCache.has(name)) return svgCache.get(name);
    let body;
    if (name === 'mask') {
      body = '<rect x="1" y="1" width="58" height="78" rx="7" fill="#e9e4d6" stroke="#b9ad92" stroke-width="2"/>'
        + '<text x="30" y="54" font-size="38" text-anchor="middle" fill="#8a826f" font-weight="700">？</text>';
    } else if (name.startsWith('joker')) {
      // オールマイティ牌（どの牌としても扱える）。赤ドラなら右上に赤い印
      body = '<rect x="1" y="1" width="58" height="78" rx="7" fill="#fbf7ec" stroke="#b9ad92" stroke-width="2"/>'
        + ['#e74c3c', '#f39c12', '#27ae60', '#2980b9'].map((c, i) => `<circle cx="30" cy="43" r="${21 - i * 4.5}" fill="none" stroke="${c}" stroke-width="3"/>`).join('')
        + '<text x="30" y="51" font-size="20" text-anchor="middle" fill="#8e44ad" font-weight="700">★</text>'
        + '<text x="30" y="17" font-size="11" text-anchor="middle" fill="#8e44ad" font-weight="700" font-family="sans-serif">ALL</text>'
        + (name === 'jokerr' ? `<circle cx="50" cy="10" r="4" fill="${RED}"/>` : name === 'jokerb' ? `<circle cx="50" cy="10" r="4" fill="${BLUE_DORA}"/>` : '');
    } else if (name === 'back') {
      body = '<rect x="1" y="1" width="58" height="78" rx="7" fill="#e58a2c" stroke="#9b5513" stroke-width="2"/>'
        + '<rect x="7" y="7" width="46" height="66" rx="4" fill="none" stroke="#ffd29a" stroke-width="1.5"/>';
    } else {
      body = '<rect x="1" y="1" width="58" height="78" rx="7" fill="#fbf7ec" stroke="#b9ad92" stroke-width="2"/>' + face(name);
    }
    const s = `<svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" font-family="'Yu Mincho','Hiragino Mincho ProN',serif">${body}</svg>`;
    svgCache.set(name, s);
    return s;
  }

  // 画像差し替え: 1m.png が読めたら画像で表示する。画像が無い牌（読めなかった牌）だけ自作SVGに戻す
  // ファイル名: 1m〜9s.png、字牌は 東南西北白發中.png、花牌は 春夏秋冬.png、オールマイティ牌は almighty.png、裏は 裏.png。
  // オリジナル牌は 0m〜0s.png・10m〜10s.png・月.png・おっ.png（「おっsp」の絵は おっsp.png。無ければ おっ.png）。
  // 赤ドラは後ろに r（5mr.png・3pr.png・東r.png・春r.png・almightyr.png・0mr.png・おっspr.png など）、
  // 青ドラは後ろに b（5mb.png・東b.png・almightyb.png など）（以前の名前 1z.png・back.png でもよい。0m.png は 0萬になったので赤5には使わない）
  let useImages = false;
  const IMG_DIR = 'data/tile_img/';
  const missing = new Set();
  function imageFiles(name) {
    if (name === 'back') return ['裏.png', 'back.png'];
    if (name === 'joker') return ['almighty.png'];
    if (name === 'jokerr') return ['almightyr.png'];
    if (name === 'jokerb') return ['almightyb.png'];
    const n = numChar(name[0]), s = name[1];
    const m = name[2] === 'r' || name[2] === 'b' ? name[2] : '';
    if (s === 'o') return n === 2 ? [`おっsp${m}.png`, `おっ${m}.png`] : [`おっ${m}.png`];
    if (s === 'z') return m ? [`${HONOR[n - 1]}${m}.png`] : [`${HONOR[n - 1]}.png`, `${name}.png`];
    if (s === 'f') return [`${FLOWER[n - 1]}${m}.png`];
    return [`${n}${s}${m}.png`];
  }
  function probeImages(onDone) {
    const img = new Image();
    img.onload = () => { useImages = true; onDone && onDone(); };
    img.onerror = () => { useImages = false; };
    img.src = `${IMG_DIR}1m.png`;
  }

  /** 牌の面を画像で描く。読めなければ次の候補、どれも無ければSVG */
  function imageFace(inner, name) {
    const files = imageFiles(name).filter((f) => !missing.has(f));
    if (!files.length) { inner.innerHTML = svg(name); return; }
    const img = document.createElement('img');
    img.alt = name === 'back' ? '裏' : LABEL(name);
    img.draggable = false;
    let i = 0;
    img.onerror = () => {
      missing.add(files[i]);
      i += 1;
      if (i < files.length) img.src = IMG_DIR + encodeURIComponent(files[i]);
      else inner.innerHTML = svg(name);
    };
    img.src = IMG_DIR + encodeURIComponent(files[0]);
    inner.appendChild(img);
  }

  /**
   * 牌要素を作る
   * @param {number|null} id 牌ID（null で裏向き）
   * @param {object} o { red:boolean, size, sideways, cls, mask, plain, treat }
   *   plain: ドラの光沢・別の牌として扱う表示を付けない（ドラ表示牌など）
   *   treat: 和了画面などで決まった扱い { kind: この牌種として見せる（無ければ元の牌）, dora: カードの効果でドラ }。
   *          卓の情報（別の牌として扱う表示・カードの効果のドラ）の代わりに使う
   */
  function el(id, o = {}) {
    const known = !o.mask && id !== null && id !== undefined;
    const useRed = o.red !== false;
    // 赤ドラ・青ドラの牌は、別の牌として見せる時もその牌の赤ドラ・青ドラ（赤5を別の色の5として扱うならその色の赤5）
    const r = known ? mark(id, useRed) : '';
    const red = r === 'r';
    const fixed = known && !o.plain && o.treat ? o.treat : null;
    const shown = fixed && typeof fixed.kind === 'number' ? fixed.kind : null;
    const name = o.mask ? 'mask' : !known ? 'back' : baseName(id, shown !== null ? shown : kindOf(id)) + r;
    const as = known && !o.plain && !fixed ? asKinds[id] : undefined;
    const asName = as === undefined ? null : (as === 'J' ? 'joker' : kindNameOf(as)) + r;
    const d = build(name, { ...o, as: asName });
    if (id !== null && id !== undefined) {
      d.dataset.id = id;
      // 同じ牌を光らせる時の目印（赤5も普通の5と同じ牌種。？の牌は牌種を持たせない）。カーソルを合わせても文字は出さない
      if (known) d.dataset.k = shown !== null ? shown : kindOf(id);
    }
    // ドラの牌（扱っている牌種で判定。赤5は赤ドラありの時。カードの効果でドラになっている牌も）
    const k = shown !== null ? shown : typeof as === 'number' ? as : kindOf(id);
    const cardDora = fixed ? Boolean(fixed.dora) : doraTiles.has(id);
    if (known && (allDora || (!o.plain && (red || doraKinds.has(k) || cardDora)))) addShine(d);
    return d;
  }

  /**
   * ドラの光沢を付ける。縁の光と金色の筋は、牌の形で切り抜いた .tile__shine の中を transform で動かす
   * （opacity・transform だけの動きは描き直しが要らないので、スマホでも毎コマ重くならない）
   */
  function addShine(d) {
    d.classList.add('is-dora');
    d.style.setProperty('--shine-delay', phase(SHINE_MS));
    const s = document.createElement('i');
    s.className = 'tile__shine';
    d.appendChild(s);
  }

  /**
   * 牌種から牌要素を作る（宣言した牌の種類・予見の次のツモなど。牌IDの差し替えの影響を受けない）。
   * o.red: 赤ドラの牌、o.mask: ？で描く（謎ジャム）、o.shine: ドラの牌なら光沢を付ける（ドラの牌種・赤ドラ・一攫千金）
   */
  function kindEl(k, o = {}) {
    if (o.mask) return build('mask', o);
    const name = kindNameOf(k) + (o.red ? 'r' : '');
    const d = build(name, o);
    d.dataset.k = k;
    if (o.shine && (allDora || o.red || doraKinds.has(k))) addShine(d);
    return d;
  }

  function build(name, o) {
    const d = document.createElement('div');
    d.className = 'tile' + (o.size ? ` tile--${o.size}` : '') + (o.sideways ? ' tile--side' : '') + (o.cls ? ` ${o.cls}` : '');
    d.appendChild(faceEl(name));
    if (o.as) {
      // 別の牌として扱っている牌: 元の牌と扱っている牌（オールマイティ牌）をフェードで切り替える
      const alt = faceEl(o.as);
      alt.classList.add('tile__face--as');
      d.appendChild(alt);
      d.classList.add('is-as');
      d.style.setProperty('--fade-delay', phase(FADE_MS));
    }
    return d;
  }

  function faceEl(name) {
    const inner = document.createElement('div');
    inner.className = 'tile__face';
    if (useImages && name !== 'mask') {
      inner.classList.add('is-image');
      imageFace(inner, name);
    } else inner.innerHTML = svg(name);
    return inner;
  }

  // ---- 同じ牌を光らせる ----
  // PC: 牌にカーソルを乗せている間。スマホ: 手牌以外の牌はタップで切り替え、手牌は選んでいる牌（sm_input から）
  // 描き直された牌にも効くよう、牌種を指定したスタイルを差し替える
  let hlKind = null;
  let hlStyle = null;
  let lastPointer = 'mouse';
  function highlight(k) {
    const kind = k === null || k === undefined || k === '' ? null : Number(k);
    if (kind === hlKind) return;
    hlKind = kind;
    if (!hlStyle) {
      hlStyle = document.createElement('style');
      document.head.appendChild(hlStyle);
    }
    hlStyle.textContent = kind === null ? ''
      : `.tile[data-k="${kind}"] { outline: 2px solid var(--glow); outline-offset: 0; border-radius: calc(var(--w) * 0.12); }`
      + `.tile[data-k="${kind}"] .tile__face { filter: brightness(1.1) drop-shadow(0 0 3px var(--glow)) drop-shadow(0 0 5px var(--glow)) !important; }`;
  }

  function initHighlight() {
    const tileOf = (e) => (e.target && e.target.closest ? e.target.closest('.tile[data-k]') : null);
    document.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; }, true);
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const t = tileOf(e);
      highlight(t ? t.dataset.k : null);
    });
    document.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && !e.relatedTarget) highlight(null); });
    document.addEventListener('click', (e) => {
      if (lastPointer === 'mouse') return;
      // 手牌は選んでいる牌に合わせる（sm_input）。押した牌は描き直しで外れていることがあるので経路で判定する
      if (e.composedPath().some((n) => n.id === 'my-hand')) return;
      const t = tileOf(e);
      highlight(t && Number(t.dataset.k) !== hlKind ? t.dataset.k : null);
    });
  }

  /** 手牌で選んだ牌（スマホ）。PCではホバーに任せる */
  function highlightSelected(id) {
    if (lastPointer === 'mouse') return;
    highlight(id === null || id === undefined ? null : kindOf(id));
  }

  function kindNameOf(k) { return k === JOKER ? 'joker' : k >= 34 && k < JOKER ? `${k - 33}f` : kindName(k); }
  SM.Tiles = {
    el, kindEl, nameOf, kindName, kindOf, probeImages, HONOR, initHighlight, highlight, highlightSelected, numOf, sortKey,
    label: (id, red) => LABEL(nameOf(id, red)),
    kindLabel: (k) => LABEL(kindNameOf(k)),
    setOverrides(map) { overrides = map || {}; },
    /**
     * 卓の情報 game で、牌 id を？で描くか（謎ジャムはすべて、《壊れた王冠》の持ち主は自分の手牌以外。
     * 選択ウィンドウ・鳴きの選択で使う。卓の描画は sm_table.js が同じ決まりで描く）
     */
    maskedIn(game, id) {
      if (!game || id === null || id === undefined) return false;
      if (game.maskAll) return true;
      if (!game.maskOutside) return false;
      const me = game.players && game.players[game.you];
      return !(me && ((me.hand || []).includes(id) || me.drawn === id));
    },
    /** 卓の情報から、ドラの牌種・カードの効果でドラになっている牌・別の牌として扱っている牌・赤ドラの牌を受け取る */
    setView(game) {
      overrides = game.tiles || {};
      reds = new Set(game.reds || []);
      blues = new Set(game.blues || []);
      allDora = Boolean(game.allDora);
      doraKinds = new Set(game.doraKinds || []);
      doraTiles = new Set(game.doraTiles || []);
      asKinds = game.asKinds || {};
      sps = new Set(game.sps || []);
    },
    /**
     * 局の結果の画面を描く間だけ、結果に入っている牌の情報（変化した牌の牌種 tiles・赤ドラ reds）を足す
     * （他家の手牌は対局中は見えていないので、卓の情報だけでは正しく描けない）
     */
    withKnown(info, fn) {
      const saved = { overrides, reds, blues, sps };
      overrides = { ...overrides, ...((info && info.tiles) || {}) };
      reds = new Set([...reds, ...((info && info.reds) || [])]);
      blues = new Set([...blues, ...((info && info.blues) || [])]);
      sps = new Set([...sps, ...((info && info.sps) || [])]);
      try {
        return fn();
      } finally {
        overrides = saved.overrides;
        reds = saved.reds;
        blues = saved.blues;
        sps = saved.sps;
      }
    },
  };
})();
