// BGM（タイトルで選んだ曲を対局中だけ流す）と効果音。設定は super_mahjong_ 接頭辞で localStorage に保存
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const BGM_DIR = 'data/bgm/';
  // カードの効果でその局の間だけ流す曲（《夜雀「真夜中のコーラスマスター」》。data/sp_bgm/<名前>.mp3。曲の一覧には出さない）
  const SP_DIR = 'data/sp_bgm/';
  const SE_DIR = 'data/se/';
  const SE_FILES = {
    打牌: '打牌.mp3', ツモる: 'ツモる.mp3', ドロー: 'ドロー.wav', イベント発動: 'イベント発動.wav', パワー使用: 'パワー使用.mp3',
    和了: '和了.mp3', 役満和了: '役満和了.mp3', 洗牌: '洗牌.mp3', 破壊: '破壊.mp3', サイコロ: 'サイコロ.mp3',
    実績: 'achievement.wav',
  };
  const KEY = { bgm: 'super_mahjong_bgm', bgmVol: 'super_mahjong_bgm_vol', seVol: 'super_mahjong_se_vol', mute: 'super_mahjong_mute' };
  const LIST = window.SM_BGM || [];
  const settings = { bgm: '', bgmVol: 0.5, seVol: 0.7, mute: false };

  let bgm = null;       // 対局中のBGM
  let preview = null;   // タイトルでの試聴
  let inGame = false;
  let held = false;     // 和了してから次の局が始まるまで一時停止している
  let quiet = false;    // チュートリアル中は説明を読めるようにBGMを流さない（効果音は鳴らす）
  let blocked = null;   // ブラウザに自動再生を止められた音（次に画面を触った時に流す）
  let track = null;     // ミッション中だけ、選んだ曲の代わりに流す曲（ミッションの曲）
  let special = null;   // カードの効果でこの局の間だけ流す曲（卓の情報の bgm。data/sp_bgm/ の名前）

  // 実績の報酬でもなく、まだ手に入れる方法が無い曲の表示名（ミッションの曲など。タイトルで選べない）。今は無い
  const UNOBTAINABLE = [];
  /**
   * 選べない曲なら、その理由 { text }（実績の報酬の曲は手に入れるまで。手に入れる方法がまだ無い曲も）。選べる曲は null
   */
  function lockOf(file) {
    const ach = SM.Achievements ? SM.Achievements.bgmLock(file) : null;
    if (ach) return { text: `実績「${ach.name}」で解放` };
    const b = LIST.find((x) => x.file === file);
    const reward = SM.Achievements && SM.Achievements.LIST.some((a) => a.reward && a.reward.type === 'bgm' && a.reward.file === file);
    return b && !reward && UNOBTAINABLE.includes(b.title) ? { text: '入手方法は準備中' } : null;
  }

  function load() {
    const st = SM.Net.store;
    const file = st.get(KEY.bgm);
    settings.bgm = file && LIST.some((b) => b.file === file) && !lockOf(file) ? file : '';
    const num = (k, d) => { const v = Number(st.get(k)); return st.get(k) !== null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d; };
    settings.bgmVol = num(KEY.bgmVol, 0.5);
    settings.seVol = num(KEY.seVol, 0.7);
    settings.mute = st.get(KEY.mute) === '1';
  }
  const save = (k) => SM.Net.store.set(KEY[k], k === 'mute' ? (settings.mute ? '1' : '0') : String(settings[k]));
  const volume = (kind) => (settings.mute ? 0 : kind === 'bgm' ? settings.bgmVol : settings.seVol);

  function tryPlay(a) {
    const p = a.play();
    if (p && p.catch) p.catch(() => { blocked = a; });
  }

  // ---- BGM の再生 ----
  // 曲を Web Audio で読み込み、曲の一覧のループの位置（loop: [頭, 終わり]。tools/build-bgm.mjs が曲を解析して決める）で
  // 途切れずに回す（イントロは最初の1回だけ）。つなぎ目の直前の xfade 秒は、ループの頭の手前の音へ少しずつ入れ替えておく。
  // Web Audio が使えない・曲を読めなかった時は <audio> で流す（ループの終わりに来たら頭へ飛ぶだけなので、少し途切れる）
  const AC = window.AudioContext || window.webkitAudioContext;
  const SP_INFO = window.SM_SP_BGM || {};
  let ctx = null;
  let sleepTimer = 0;
  function audioCtx() {
    if (ctx || !AC) return ctx;
    try { ctx = new AC(); } catch { return null; }
    // iPhone のマナーモードでも <audio> の時と同じく鳴らす（Web Audio は既定ではマナーモードで鳴らない）
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 古いブラウザ */ }
    return ctx;
  }
  // 止められていたら動かす（自動再生で止められた時は、画面を触った時に呼ぶ）
  function wake() {
    clearTimeout(sleepTimer);
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  }
  // 何も流していない間は止めておく（電池のため）
  function sleepSoon() {
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => {
      if (ctx && ctx.state === 'running' && !(bgm && bgm.src) && !(preview && preview.src)) ctx.suspend().catch(() => {});
    }, 3000);
  }

  // file が「sp:名前」なら data/sp_bgm/ の曲
  const infoOf = (file) => (file.startsWith('sp:') ? SP_INFO[file.slice(3)] : LIST.find((b) => b.file === file)) || {};
  const urlOf = (file) => (file.startsWith('sp:') ? `${SP_DIR}${encodeURIComponent(file.slice(3))}.mp3` : BGM_DIR + encodeURIComponent(file));

  // ブラウザのデコーダーによって曲の頭のずれ方が違う時に、ループの位置を合わせる（sync: [秒, v] 左チャンネルの急な立ち上がり。
  // v が負なら下向き。手前の 0.12 秒は静か。ずれは ±0.06 秒までとみて、目印の 0.06 秒手前から v を超える所を探し、v を1割上下させると
  // 超える位置が動く時は別の山なので合わせない。目印の選び方はサーバーの tools/bgm-loop.mjs の syncOf）
  function shiftOf(buf, sync) {
    if (!sync) return 0;
    const t = sync[0], sign = sync[1] < 0 ? -1 : 1, v = Math.abs(sync[1]);
    const x = buf.getChannelData(0), rate = buf.sampleRate;
    const from = Math.max(0, Math.round((t - 0.06) * rate)), lim = Math.min(x.length, Math.round((t + 0.07) * rate));
    const first = (w) => {
      let i = from;
      while (i < lim && sign * x[i] < w) i++;
      return i;
    };
    const i = first(v);
    if (i >= lim || i - first(v * 0.9) > 3 || first(v * 1.1) - i > 3) return 0;
    const d = i / rate - t;
    return Math.abs(d) >= 0.0005 && Math.abs(d) <= 0.06 ? d : 0;
  }
  // 読み込んだ曲のループの位置を決め、つなぎ目の直前を書き換える: { buf, start, end }（秒）
  function prepare(buf, info) {
    const rate = buf.sampleRate;
    let s = 0, e = buf.duration;
    if (info.loop) {
      const d = shiftOf(buf, info.sync);
      s = Math.max(0, info.loop[0] + d);
      e = Math.min(buf.duration, info.loop[1] + d);
      if (!(e - s >= 1)) { s = 0; e = buf.duration; }
    }
    const si = Math.round(s * rate), ei = Math.round(e * rate), xf = Math.round((info.xfade || 0) * rate);
    if (xf > 0 && si - xf >= 0 && ei - xf > si) {
      // 長い重ね（0.1 秒より長い。同じ演奏の繰り返しが無い曲をなだらかにつなぐ時）は、重ねる2つの音の似かた rho に合わせて、
      // 大きさが一定になる重ね方（似ていなければ等パワー、同じなら足して1）。短い重ねは直線で入れ替える。
      // サーバーの tools/bgm-loop.mjs の junction と同じにする（test/bgm.test.js が比べる）
      const long = (info.xfade || 0) > 0.1;
      let rho = 0;
      if (long) {
        let ab = 0, aa = 0, bb = 0;
        for (let c = 0; c < buf.numberOfChannels; c++) {
          const a = buf.getChannelData(c);
          for (let j = 0; j < xf; j++) { const p = a[ei - xf + j], q = a[si - xf + j]; ab += p * q; aa += p * p; bb += q * q; }
        }
        rho = Math.min(1, Math.max(0, ab / Math.sqrt(aa * bb + 1e-20)));
      }
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const a = buf.getChannelData(c);
        for (let j = 0; j < xf; j++) {
          const w = (j + 0.5) / xf;
          let ga = 1 - w, gb = w;
          if (long) {
            const co = Math.cos(w * Math.PI / 2), sn = Math.sin(w * Math.PI / 2), k = 1 / Math.sqrt(1 + 2 * rho * co * sn);
            ga = co * k; gb = sn * k;
          }
          a[ei - xf + j] = a[ei - xf + j] * ga + a[si - xf + j] * gb;
        }
      }
    }
    // 終わりはほんの少し手前にする（ブラウザが秒をサンプルの位置に直す時の丸めで、終わりの1サンプルを流してしまわないように）
    return { buf, start: si / rate, end: (ei - 1e-7) / rate };
  }
  // 読み込んだ曲は2曲まで覚えておく（試聴した曲を対局で、コーラスマスターの局の後に元の曲を、すぐ流せるように）
  const buffers = new Map();
  function bufferOf(file) {
    let p = buffers.get(file);
    if (p) buffers.delete(file);
    else {
      const c = audioCtx();
      if (!c) return Promise.resolve(null);
      p = fetch(urlOf(file))
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
        .then((data) => new Promise((ok, ng) => { const q = c.decodeAudioData(data, ok, ng); if (q && q.catch) q.catch(ng); }))
        .then((buf) => prepare(buf, infoOf(file)))
        .catch(() => { if (buffers.get(file) === p) buffers.delete(file); return null; });
    }
    buffers.set(file, p);
    while (buffers.size > 2) buffers.delete(buffers.keys().next().value);
    return p;
  }

  // 曲1つ分（対局中のBGMとタイトルでの試聴）: want=流したい、pos=止めた位置（秒）
  function newTrack(file) {
    const t = { file, want: false, pos: 0, src: null, gain: null, data: null, el: null, dead: false };
    if (!audioCtx()) useElement(t);
    else {
      bufferOf(file).then((data) => {
        if (t.dead) return;
        if (!data) { useElement(t); return; }
        t.data = data;
        if (t.want) startSource(t);
      });
    }
    return t;
  }
  function playTrack(t) {
    t.want = true;
    if (t.el) { tryPlay(t.el); return; }
    wake();
    if (t.data && !t.src) startSource(t);
  }
  function pauseTrack(t) {
    t.want = false;
    if (t.el) {
      t.el.pause();
      if (blocked === t.el) blocked = null;
    } else if (t.src) {
      t.pos = positionOf(t);
      stopSource(t);
    }
  }
  function stopTrack(t) {
    if (!t) return;
    pauseTrack(t);
    t.dead = true;
    if (t.el) { t.el.removeAttribute('src'); t.el.load(); }
  }
  function startSource(t) {
    const { buf, start, end } = t.data;
    const now = ctx.currentTime, v = volume('bgm');
    const g = ctx.createGain();
    // 途中から流し直す時は、ぷつっと鳴らないように少しずつ大きくする
    if (t.pos > 0) { g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(v, now + 0.05); } else g.gain.value = v;
    g.connect(ctx.destination);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = start;
    s.loopEnd = end;
    s.connect(g);
    s.start(now, t.pos);
    Object.assign(t, { src: s, gain: g, t0: now, p0: t.pos });
  }
  function positionOf(t) {
    const { start, end } = t.data;
    const p = t.p0 + Math.max(0, ctx.currentTime - t.t0);
    return p < end ? p : start + ((p - start) % (end - start));
  }
  function stopSource(t) {
    const s = t.src, g = t.gain;
    t.src = t.gain = null;
    s.onended = () => { s.disconnect(); g.disconnect(); };
    if (ctx.state === 'running') {
      // ぷつっと鳴らないように、少しだけ小さくしてから止める
      const now = ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + 0.05);
      s.stop(now + 0.06);
    } else s.stop();
    sleepSoon();
  }
  function setVolume(t) {
    if (!t) return;
    const v = volume('bgm');
    if (t.el) t.el.volume = v;
    if (t.gain) {
      const now = ctx.currentTime;
      t.gain.gain.cancelScheduledValues(now);
      t.gain.gain.setTargetAtTime(v, now, 0.02);
    }
  }
  // <audio> で流す（ループの終わりに来たら頭へ飛ぶ）
  function useElement(t) {
    const a = new Audio(urlOf(t.file));
    a.volume = volume('bgm');
    const loop = infoOf(t.file).loop;
    if (!loop) a.loop = true;
    else {
      const jump = () => {
        if (a.currentTime < loop[1] - 0.03 && !a.ended) return;
        a.currentTime = loop[0] + Math.max(0, Math.min(0.3, a.currentTime - loop[1]));
        if (t.want) tryPlay(a);
      };
      a.addEventListener('timeupdate', jump);
      a.addEventListener('ended', jump);
    }
    t.el = a;
    if (t.want) tryPlay(a);
  }

  // ---- 対局中のBGM ----
  // ミッション中はミッションの曲、カードの効果の曲があればそれ（タイトルでBGMを「なし」にしている時は流さない）
  function wantedFile() {
    const base = settings.bgm && track ? track : settings.bgm;
    return base && special ? `sp:${special}` : base;
  }
  function startBgm() {
    const file = wantedFile();
    if (!file || quiet) { stopBgm(); return; }
    if (bgm && bgm.file === file) {
      setVolume(bgm);
      if (!bgm.want && !held) playTrack(bgm);
      return;
    }
    stopBgm();
    bgm = newTrack(file);
    if (!held) playTrack(bgm);
  }
  // 対局が始まる前（待機室）に読み込んでおく（始まってすぐ流せるように）
  function warm() {
    const file = wantedFile();
    if (file && !quiet) bufferOf(file);
  }

  /** ミッションの曲にする（null で選んだ曲に戻す）。対局画面なら流し直す */
  function setTrack(file) {
    const next = file && LIST.some((b) => b.file === file) ? file : null;
    if (next === track) return;
    track = next;
    if (inGame) startBgm();
  }
  function stopBgm() { stopTrack(bgm); bgm = null; }

  /** カードの効果でこの局の間だけ流す曲にする（null で戻す）。対局画面なら流し直す */
  function setSpecial(name) {
    const next = name ? String(name) : null;
    if (next === special) return;
    special = next;
    if (inGame) startBgm();
  }

  /** 和了した時に一時停止し、次の局が始まったら続きから流す */
  function holdBgm(on) {
    if (held === Boolean(on)) return;
    held = Boolean(on);
    if (!bgm) return;
    if (held) pauseTrack(bgm);
    else if (inGame) playTrack(bgm);
  }

  // ---- タイトルでの試聴 ----
  function stopPreview() {
    stopTrack(preview);
    preview = null;
    const b = $('bgm-preview');
    if (b) b.textContent = '▶ 試聴';
  }
  function togglePreview() {
    if (preview) { stopPreview(); return; }
    if (!settings.bgm) return;
    preview = newTrack(settings.bgm);
    playTrack(preview);
    $('bgm-preview').textContent = '■ 停止';
  }

  /** 画面が変わった時（フルパワー選択〜対局中だけBGMを流す） */
  function onScreen(id) {
    const game = id === 'screen-pregame' || id === 'screen-game';
    if (id !== 'screen-lobby') stopPreview();
    // 対局の画面から出たら「音量」のつまみを閉じる（次の対局は閉じた状態から）
    if (id !== 'screen-game') showVolPanel(false);
    if (game) {
      if (!inGame) held = false;
      inGame = true;
      startBgm();
    } else if (inGame) { inGame = false; held = false; special = null; stopBgm(); }
    if (id === 'screen-room') warm();
  }

  // ---- 効果音（同じ音を重ねて鳴らせるよう3つずつ用意） ----
  const pools = {};
  function se(name) {
    const v = volume('se');
    const file = SE_FILES[name];
    if (!v || !file) return;
    let pool = pools[name];
    if (!pool) {
      pool = pools[name] = { i: 0, list: [0, 1, 2].map(() => { const a = new Audio(SE_DIR + encodeURIComponent(file)); a.preload = 'auto'; return a; }) };
    }
    const a = pool.list[pool.i++ % pool.list.length];
    a.volume = v;
    try { a.currentTime = 0; } catch { /* 読み込み前 */ }
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  }

  function applyVolume() {
    setVolume(bgm);
    setVolume(preview);
    const m = $('btn-mute');
    if (m) { m.textContent = settings.mute ? '🔇' : '🔊'; m.title = settings.mute ? '音を出す' : '音を消す'; }
    // 音量のつまみ（ロビーと対局中の「音量」）をそろえる
    for (const input of document.querySelectorAll('input[data-vol]')) {
      const v = String(Math.round(settings[input.dataset.vol] * 100));
      if (input.value !== v) input.value = v;
    }
  }

  /** 対局中の「音量」のつまみを開く・閉じる（操作の列の下。ログの欄と同じく自分の領域の中） */
  function showVolPanel(on) {
    const panel = $('vol-panel'), btn = $('btn-vol');
    if (!panel || !btn) return;
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  /** タイトルの曲の一覧（実績の報酬の曲は、手に入れるまで灰色で選べない。手に入れる方法がまだ無い曲も） */
  function fillBgmSelect() {
    const sel = $('bgm-select');
    sel.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'なし（BGMを流さない）';
    sel.appendChild(none);
    for (const b of LIST) {
      const o = document.createElement('option');
      o.value = b.file;
      const lock = lockOf(b.file);
      o.textContent = lock ? `🔒 ${b.title}（${lock.text}）` : b.title;
      o.disabled = Boolean(lock);
      sel.appendChild(o);
    }
    sel.value = settings.bgm;
  }

  function init() {
    load();
    const sel = $('bgm-select');
    fillBgmSelect();
    if (SM.Achievements) SM.Achievements.onUnlock(fillBgmSelect);
    sel.addEventListener('change', () => {
      settings.bgm = sel.value;
      save('bgm');
      const playing = Boolean(preview);
      stopPreview();
      if (playing && settings.bgm) togglePreview();
      $('bgm-preview').disabled = !settings.bgm;
    });
    $('bgm-preview').disabled = !settings.bgm;
    $('bgm-preview').addEventListener('click', togglePreview);
    // 音量のつまみ（ロビーの2つと、対局中の「音量」の2つ。data-vol が設定の名前）
    for (const input of document.querySelectorAll('input[data-vol]')) {
      const k = input.dataset.vol;
      input.addEventListener('input', () => {
        settings[k] = Number(input.value) / 100;
        save(k);
        // 音を消している時に音量を動かしたら、音を出す
        if (settings.mute) { settings.mute = false; save('mute'); if (inGame) startBgm(); }
        applyVolume();
      });
      // 効果音の音量を変えた時は試しに鳴らす
      if (k === 'seVol') input.addEventListener('change', () => se('打牌'));
    }
    $('btn-mute').addEventListener('click', () => { settings.mute = !settings.mute; save('mute'); applyVolume(); if (!settings.mute && inGame) startBgm(); });
    const volBtn = $('btn-vol');
    if (volBtn) volBtn.addEventListener('click', () => showVolPanel(volBtn.getAttribute('aria-expanded') !== 'true'));
    applyVolume();
    // 自動再生を止められた音は、次に画面を触った時に流す（iPhone は touchend・click の時でないと鳴らし始められない）
    const resume = () => {
      if ((bgm && bgm.want) || (preview && preview.want)) wake();
      if (blocked) { const a = blocked; blocked = null; tryPlay(a); }
    };
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, resume, true);
    // ほかのアプリから戻った時（iPhone は裏にいる間に Web Audio を止める）
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  }

  /** BGMを流さない状態にする／戻す（チュートリアル用。戻した時に対局画面なら流し始める） */
  function setQuiet(on) {
    quiet = Boolean(on);
    if (quiet) stopBgm();
    else if (inGame) startBgm();
  }

  SM.Audio = { init, onScreen, se, holdBgm, setQuiet, setTrack, setSpecial, LIST };
})();
