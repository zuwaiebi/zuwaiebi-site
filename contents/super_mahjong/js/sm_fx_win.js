// 和了の演出（2026-12-28。ver 2.03）: 結果の画面（#result）の前に「ロン」「ツモ」を見せる。満貫・跳満…と上がるほど派手にし、
// 13翻以上（役満・数え役満）は約4秒の専用の演出。サーバーは和了と局の結果を同時に送るので、画面の側で結果を出すのを演出が
// 終わるまで遅らせる（sm_main.js が playing・after を使う）。画面を押すと飛ばせる。見た目は super_mahjong_fx.css の fxw- で始まるもの
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const Core = () => SM.FxCore;

  // 段階（gradeOf の level）ごとの長さ: 0 満貫未満・1 満貫・2 跳満・3 倍満・4 三倍満・5 役満・6 W役満以上
  const MS = [1000, 1200, 1300, 1450, 1600, 4000, 4600];
  const LITE_MS = 800;     // 「演出を控えめにする」の時はどれもこの長さ
  const GUARD_MS = 400;    // 出てからこの間は押しても飛ばさない（打牌の連打で、気付かずに飛ばさないように）
  const NAMES_MAX = 3;     // 名前を出す役満の数（残りは「ほか○つ」）

  /**
   * 和了の結果 r の段階と、大きく出す文。効果音（sm_table.js の soundOf）と同じく13翻以上を役満として扱う。
   * { level, title: 「満貫」など（無ければ空）, names: 役満の名前（NAMES_MAX まで）, rest: 出しきれない数 }
   */
  function gradeOf(r) {
    const han = r.han || 0;
    // 青天井では上限の名前（満貫・数え役満など）が無いので翻数を出す
    const title = r.limit || (han >= 5 ? `${han}翻` : '');
    if (han >= 13) {
      const ym = (r.yaku || []).filter((y) => !y.dora && (y.yakuman || y.han >= 13)).map((y) => y.name);
      return { level: r.yakuman >= 2 || han >= 26 ? 6 : 5, title, names: ym.slice(0, NAMES_MAX), rest: Math.max(0, ym.length - NAMES_MAX) };
    }
    return { level: han >= 11 ? 4 : han >= 8 ? 3 : han >= 6 ? 2 : title ? 1 : 0, title, names: [], rest: 0 };
  }

  const el = (cls, text) => {
    const e = document.createElement('div');
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  /** 和了牌（カードの効果で別の牌として使った牌は、結果の画面と同じくその牌で見せる） */
  function winTile(r, red) {
    const as = (r.asKinds || {})[r.winTile];
    const dora = (r.doraTiles || []).includes(r.winTile);
    return SM.Tiles.withKnown(r, () => SM.Tiles.el(r.winTile, { red, size: 'hand', treat: { kind: as, dora } }));
  }

  /** 和了した人の名前とアイコン */
  function winner(seat) {
    const w = el('fxw-who');
    w.appendChild(SM.Icons.nameTag(seat));
    return w;
  }

  /** 光の筋の束（跳満以上） */
  function makeStreaks() {
    const box = el('fxw-streaks');
    box.append(el('fxw-streak fxw-streak--1'), el('fxw-streak fxw-streak--2'));
    return box;
  }

  /** 満貫未満〜三倍満: 斜めの帯に「ロン」「ツモ」と「満貫」など */
  function buildBand(r, g) {
    const wrap = el('fxw-wrap');
    wrap.append(el('fxw-bg'));
    if (g.level >= 4) wrap.append(el('fxw-rays'));
    if (g.level >= 1) wrap.append(el('fxw-glow'));
    if (g.level >= 2) wrap.append(makeStreaks());
    if (g.level >= 3) wrap.append(el('fxw-band-sub'));
    const band = el('fxw-band');
    const inner = el('fxw-band-inner');
    const main = el('fxw-band-main');
    main.append(el('fxw-call', r.isTsumo ? 'ツモ' : 'ロン'));
    if (g.title) main.append(el('fxw-title', g.title));
    inner.append(main, winner(r.winner));
    band.append(el('fxw-band-bg'), inner);
    wrap.append(band);
    return [wrap];
  }

  /**
   * 役満の時に見せる手牌全部（結果の画面と同じ並び。2026-12-28 ユーザー指定）。左から順に並び、右端は和了牌の入る所 slot を空けておく。
   * 牌の大きさは CSS が牌の数（--u 1列の時・--v 手牌と副露を2段にした時の長い方）から決める
   */
  function makeHand(r, red, n) {
    const { closed, win, open } = SM.Tiles.withKnown(r, () => SM.Result.handParts(r, red, n));
    const hand = el('fxw-hand');
    const row = el('fxw-hand__row');
    const slot = el('fxw-hand__win');
    slot.appendChild(win);
    row.append(closed, slot);
    hand.appendChild(row);
    // 横幅を牌いくつ分として数える（横向きの牌は 4/3。加槓で重ねた牌は数えない）
    const units = (e) => [...e.querySelectorAll('.tile')].reduce((a, t) => a + (t.matches('.meld__called > :nth-child(2)') ? 0 : t.classList.contains('tile--side') ? 4 / 3 : 1), 0);
    const u1 = units(closed) + 1.3;
    let u2 = 0;
    if (open.length) {
      const row2 = el('fxw-hand__row');
      row2.append(...open);
      hand.appendChild(row2);
      u2 = open.reduce((a, e) => a + units(e) + 0.3, 0);
    }
    hand.style.setProperty('--u', (u1 + (u2 ? u2 + 0.4 : 0)).toFixed(2));
    hand.style.setProperty('--v', Math.max(u1, u2).toFixed(2));
    const tiles = [...hand.querySelectorAll('.tile')].filter((t) => !slot.contains(t));
    tiles.forEach((t, i) => t.style.setProperty('--at', `${(0.04 + (0.42 * i) / tiles.length).toFixed(3)}s`));
    const gleam = el('fxw-hand__gleam');
    hand.appendChild(gleam);
    return { hand, slot };
  }

  /**
   * 和了牌を、画面の下から手牌の右端の空き（slot）へ飛ばして叩きつける（0.70 秒。2026-12-28 ユーザー指定。はじめは真ん中に落としていた）。
   * 飛ぶ先を測って渡す: --tx・--ty は画面の真ん中から空きまで（輪・閃光・集中線・粒もここが中心）、--x0・--y0 は飛び始める所、
   * --ts は収まる大きさ。配置の計算が終わった後に読む（sm_fx_core.js の placeOf と同じ理由）
   */
  function aimTile(wrap, tile, slot, big) {
    const WAIT = 60;
    Core().later(() => {
      if (!slot.isConnected) return;
      const s = slot.getBoundingClientRect();
      const b = $('fx-win').getBoundingClientRect();
      const x = s.left + s.width / 2;
      const y = s.top + s.height / 2;
      const tx = x - b.left - b.width / 2;
      const ty = y - b.top - b.height / 2;
      const x0 = -0.14 * b.width;
      const y0 = 0.4 * b.height;
      const set = (k, v) => wrap.style.setProperty(k, v);
      set('--tx', `${tx.toFixed(1)}px`);
      set('--ty', `${ty.toFixed(1)}px`);
      set('--x0', `${x0.toFixed(1)}px`);
      set('--y0', `${y0.toFixed(1)}px`);
      set('--ts', (slot.querySelector('.tile').offsetWidth / tile.querySelector('.tile').offsetWidth).toFixed(4));
      // 通った跡の光
      set('--trail', `${Math.hypot(tx - x0, ty - y0).toFixed(1)}px`);
      set('--dir', `${Math.atan2(ty - y0, tx - x0).toFixed(4)}rad`);
      // 0.70 秒: 収まった所で火花と光が弾ける
      const at = 700 - WAIT;
      Core().burst({ x, y, n: big ? 64 : 46, colors: ['#ffd34d', '#ff6a3d', '#ff3b1f', '#ffffff'], speed: [260, big ? 1180 : 980], drag: 2.5, life: [460, 920], size: [3, 6], delay: at });
      Core().burst({ x, y, n: big ? 22 : 14, colors: ['#ffd34d', '#fff2b2', '#f2b33d', '#ff9e2c'], shape: 'glow', speed: [140, 560], drag: 2.2, life: [420, 780], size: [7, 16], delay: at });
    }, WAIT);
  }

  /** 役満: 暗転して手牌が並ぶ → 和了牌が手牌の右端へ飛び込んで手が完成 → 役満の名前 → 名前とアイコン */
  function buildYakuman(r, g, red, n, lite) {
    const wrap = el('fxw-wrap');
    wrap.append(el('fxw-bg'), el('fxw-focus'), el('fxw-rays'));
    if (g.level >= 6) wrap.append(el('fxw-rays fxw-rays--2'));
    const stage = el('fxw-stage');
    const { hand, slot } = makeHand(r, red, n);
    // 控えめの時は、和了牌も最初から手牌の右端に置いておく（飛ばさない）
    let tile = null;
    if (!lite) {
      tile = el('fxw-tile');
      tile.appendChild(winTile(r, red));
      aimTile(wrap, tile, slot, g.level >= 6);
    }
    const mid = el('fxw-mid');
    if (g.names.length && g.title) mid.appendChild(el('fxw-title', g.title));
    const names = el('fxw-names');
    const list = g.names.length ? g.names : [g.title];
    // 字の大きさは、いちばん長い名前が1行に収まるように決める（--len）
    const maxLen = Math.max(...list.map((n) => [...SM.I18n.t(n)].length));
    names.style.setProperty('--len', String(maxLen));
    names.style.setProperty('--n', String(list.length));
    stage.style.setProperty('--n', String(list.length));
    list.forEach((n, i) => {
      const line = el('fxw-name', n);
      line.style.setProperty('--i', String(i));
      names.appendChild(line);
    });
    if (g.rest) names.appendChild(el('fxw-rest', `ほか${g.rest}つ`));
    mid.appendChild(names);
    stage.append(el('fxw-ring'), el('fxw-ring fxw-ring--2'), el('fxw-yband'), hand, el('fxw-call', r.isTsumo ? 'ツモ' : 'ロン'), ...(tile ? [el('fxw-trail'), tile] : []), mid, winner(r.winner));
    wrap.append(stage, el('fxw-flash'));
    return [wrap];
  }

  /** 粒（段階が上がるほど多く。役満は打点 1.15s と盛り上がり 2.4s に合わせる。0.7s の分は aimTile） */
  function sparks(level) {
    const x = innerWidth / 2;
    const y = innerHeight / 2;
    const gold = ['#ffd34d', '#fff2b2', '#f2b33d', '#ff9e2c'];
    const fire = ['#ffd34d', '#ff6a3d', '#ff3b1f', '#ffffff'];
    if (level < 5) {
      if (!level) return;
      Core().burst({ x, y, w: innerWidth * 0.35, h: 40, n: 10 + level * 11, colors: fire, speed: [220, 620 + level * 90], drag: 2.5, life: [420, 780], delay: 110 });
      if (level >= 2) {
        Core().burst({ x, y, w: innerWidth * 0.5, h: 60, n: 6 + level * 3, colors: gold, shape: 'glow', speed: [120, 420], drag: 2.2, life: [450, 820], size: [6, 14], delay: 160 });
      }
      if (level >= 4) {
        Core().burst({ x, y, w: innerWidth * 0.6, h: 50, n: 22, colors: gold, shape: 'flake', speed: [140, 420], gravity: 200, drag: 0.7, life: [700, 1200], size: [4, 8], delay: 180 });
      }
      return;
    }
    const big = level >= 6;
    // 0.70 秒の火花は、和了牌の収まる所が決まってから出す（aimTile）
    // 1.15 秒: 帯と役満名の勢いで横方向に散る
    Core().burst({ x, y, w: innerWidth * 0.45, h: 70, n: big ? 38 : 26, colors: gold, speed: [280, 860], drag: 2.6, life: [380, 740], delay: 1160 });
    // 2.40 秒: 上と画面全体から金箔が舞い、真ん中から光が広がる
    Core().burst({
      x, y: innerHeight * 0.06, w: innerWidth * 0.96, h: innerHeight * 0.24, n: big ? 34 : 24, colors: gold, shape: 'flake',
      angle: [Math.PI * 0.34, Math.PI * 0.66], speed: [160, 340], gravity: 220, drag: 0.35, life: [1300, 1750], size: [5, 9], delay: 2340,
    });
    Core().burst({
      x, y: innerHeight * 0.46, w: innerWidth * 0.92, h: innerHeight * 0.56, n: big ? 30 : 20, colors: gold, shape: 'flake',
      angle: [Math.PI * 0.25, Math.PI * 0.75], speed: [70, 210], gravity: 150, drag: 0.4, life: [1200, 1650], size: [5, 10], delay: 2400,
    });
    Core().burst({ x, y, w: innerWidth * 0.3, h: 80, n: big ? 28 : 16, colors: gold, shape: 'glow', speed: [150, 560], drag: 2.1, life: [650, 1150], size: [7, 16], delay: 2400 });
    if (big) {
      Core().burst({
        x, y: innerHeight * 0.12, w: innerWidth * 0.96, h: innerHeight * 0.3, n: 34, colors: ['#fff6cc', '#ffd34d', '#f2b33d'], shape: 'flake',
        angle: [Math.PI * 0.34, Math.PI * 0.66], speed: [130, 290], gravity: 190, drag: 0.35, life: [1300, 1700], size: [5, 10], delay: 2950,
      });
    }
  }

  // ---- 進み方 ----
  let endTimer = null;
  let startedAt = 0;
  let after = null;     // 終わった時にすること（結果の画面を出す）
  let held = false;     // 実績の知らせを待たせているか

  const playing = () => endTimer !== null;

  function stop() {
    clearTimeout(endTimer);
    endTimer = null;
    const box = $('fx-win');
    box.hidden = true;
    box.innerHTML = '';
    if (held) { held = false; SM.Achievements.hold(false); }
  }

  /** 終わった（押して飛ばした時も）: 覚えていた続き（結果の画面）へ */
  function finish() {
    if (!playing()) return;
    stop();
    Core().clear();
    const f = after;
    after = null;
    if (f) f();
  }

  /** 続きへ進まずにやめる（対局の画面を離れた時・次の局が始まった時） */
  function cancel() {
    after = null;
    if (playing()) stop();
  }

  /**
   * 和了の演出を始める（result: 和了の出来事の result）。始めなかった時（タブが裏にある・チュートリアル）は false。
   * 同時に和了した人（more）がいる時は、いちばん翻数の高い人を大きく出し、ほかの人は名前を並べる
   */
  function play(game, result) {
    if (document.hidden || (SM.Tutorial && SM.Tutorial.active())) return false;
    cancel();
    const all = [result, ...(result.more || [])];
    const r = all.reduce((a, b) => (b.han > a.han ? b : a));
    const g = gradeOf(r);
    const lite = Core().lite();
    const box = $('fx-win');
    box.innerHTML = '';
    box.className = `fxw fxw--l${g.level}${g.level >= 5 ? ' fxw--yakuman' : ''}${lite ? ' is-lite' : ''}${r.isTsumo ? ' is-tsumo' : ''}`;
    box.append(...(g.level >= 5 ? buildYakuman(r, g, game.red, game.n, lite) : buildBand(r, g)));
    if (all.length > 1) {
      const more = el('fxw-more');
      for (const m of all) if (m !== r) more.append(el('fxw-more__call', m.isTsumo ? 'ツモ' : 'ロン'), SM.Icons.nameTag(m.winner));
      box.append(more);
    }
    box.hidden = false;
    startedAt = performance.now();
    if (g.level >= 5) { held = true; SM.Achievements.hold(true); }
    if (!lite) sparks(g.level);
    endTimer = setTimeout(finish, lite ? LITE_MS : MS[g.level]);
    return true;
  }

  function init() {
    $('fx-win').addEventListener('click', () => { if (performance.now() - startedAt >= GUARD_MS) finish(); });
    // タブが裏に回ったら、待たずに結果を出しておく
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
  }

  SM.FxWin = { init, play, playing, cancel, gradeOf, after(fn) { after = fn; } };
})();
