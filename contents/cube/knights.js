// ナイト呪文探索ツール(knights.html)。data/knights/ の画像からランダムに異なる3枚を、
// スロットのように回して出す。画像の一覧は data/knights/knights_list.js の window.KNIGHTS_LIST
// (自動生成。contents/cube/tools/build_knights_list.mjs)。
(() => {
    'use strict';

    const DIR = 'data/knights/';
    const REEL_COUNT = 3;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // この端末のブラウザに覚えるもの(使えない時は覚えないだけで、ほかは普通に動く)
    const STORE_LAST = 'cubeKnights:last';   // { current: [3枚], previous: [3枚] | null }
    const STORE_SOUND = 'cubeKnights:sound'; // 'on' | 'off'

    const $ = (sel) => document.querySelector(sel);
    const reelsEl = $('#knights-reels');
    const startBtn = $('#knights-start');
    const restoreBtn = $('#knights-restore');
    const soundBtn = $('#knights-sound');
    const messageEl = $('#knights-message');
    const gridEl = $('#knights-list-grid');
    const countEl = $('#knights-count');
    const lightbox = $('#knights-lightbox');
    const lightboxImg = $('#knights-lightbox-img');

    const files = Array.isArray(window.KNIGHTS_LIST)
        ? window.KNIGHTS_LIST.filter((f) => typeof f === 'string' && f)
        : [];
    // 出る候補。読み込めなかった画像はここから外す
    const pool = new Set(files);
    // { el, strip, file(今出ている画像), spinning }
    const reels = [];
    // 今の結果の1つ前に出ていた3枚(「直前の結果に戻す」で出す)
    let previous = null;

    const urlOf = (file) => DIR + encodeURIComponent(file);

    function storeGet(key) {
        try { return localStorage.getItem(key); } catch { return null; }
    }
    function storeSet(key, value) {
        try { localStorage.setItem(key, value); } catch { /* 覚えられないだけ */ }
    }

    function shuffle(list) {
        const a = list.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    // except に入っていない候補から1枚。そういう候補が無ければ except の中からでも選ぶ
    function randomFrom(except) {
        const all = [...pool];
        const ok = all.filter((f) => !except.includes(f));
        const from = ok.length ? ok : all;
        return from[Math.floor(Math.random() * from.length)];
    }

    function showMessage(text) {
        messageEl.textContent = text;
        messageEl.hidden = !text;
    }

    // ---- 音(止まる時の「カコン」。音のファイルは使わず Web Audio で作る) ----
    let soundOn = storeGet(STORE_SOUND) !== 'off';
    let audioCtx = null;
    let clickNoise = null;

    // ブラウザは人が押した時でないと音を鳴らし始めないので、スタート・音ありを押した時に用意する
    function unlockAudio() {
        if (!soundOn) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
            if (!audioCtx) audioCtx = new AC();
            if (audioCtx.state === 'suspended') audioCtx.resume();
        } catch {
            audioCtx = null;
        }
    }

    // 短いノイズの「カッ」と、音程がすぐ下がる「コン」を重ねる。index はリールの番号で、右ほど少し高い
    function playStop(index) {
        if (!soundOn || !audioCtx) return;
        const ctx = audioCtx;
        const t = ctx.currentTime + 0.005;
        const out = ctx.createGain();
        out.gain.value = 0.45;
        out.connect(ctx.destination);

        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        const freq = 330 * Math.pow(2, (index * 2) / 12); // 右へ全音ずつ高く
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.4, t + 0.12);
        const oscGain = ctx.createGain();
        oscGain.gain.setValueAtTime(0.0001, t);
        oscGain.gain.exponentialRampToValueAtTime(1, t + 0.004);
        oscGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        osc.connect(oscGain);
        oscGain.connect(out);
        osc.start(t);
        osc.stop(t + 0.2);

        if (!clickNoise) {
            const len = Math.floor(ctx.sampleRate * 0.04);
            clickNoise = ctx.createBuffer(1, len, ctx.sampleRate);
            const data = clickNoise.getChannelData(0);
            for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
        }
        const noise = ctx.createBufferSource();
        noise.buffer = clickNoise;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 3000;
        band.Q.value = 1.5;
        const noiseGain = ctx.createGain();
        noiseGain.gain.value = 0.9;
        noise.connect(band);
        band.connect(noiseGain);
        noiseGain.connect(out);
        noise.start(t);
    }

    function renderSoundBtn() {
        soundBtn.textContent = soundOn ? '音：あり' : '音：なし';
        soundBtn.setAttribute('aria-pressed', String(soundOn));
    }
    soundBtn.addEventListener('click', () => {
        soundOn = !soundOn;
        storeSet(STORE_SOUND, soundOn ? 'on' : 'off');
        renderSoundBtn();
        if (soundOn) {
            unlockAudio();
            playStop(0); // どんな音か分かるように1回鳴らす
        }
    });
    renderSoundBtn();

    // ---- 拡大表示 ----
    function openLightbox(file) {
        lightboxImg.src = urlOf(file);
        lightbox.showModal();
    }
    // 画像・背景・×のどこを押しても閉じる(Esc でも閉じる)
    lightbox.addEventListener('click', () => lightbox.close());

    // ---- リール ----
    function cell(file) {
        const div = document.createElement('div');
        div.className = 'knights-cell';
        const img = document.createElement('img');
        img.src = urlOf(file);
        img.alt = '';
        img.draggable = false;
        div.appendChild(img);
        return div;
    }

    function setStrip(reel, list) {
        reel.strip.replaceChildren(...list.map(cell));
    }

    function buildReels() {
        const first = shuffle(files).slice(0, REEL_COUNT);
        reelsEl.style.setProperty('--reels', first.length);
        first.forEach((file, i) => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'knights-reel';
            el.setAttribute('aria-label', `${i + 1}枚目を拡大`);
            const strip = document.createElement('div');
            strip.className = 'knights-strip';
            el.appendChild(strip);
            const reel = { el, strip, file, spinning: false };
            setStrip(reel, [file]);
            el.addEventListener('click', () => {
                if (!reel.spinning) openLightbox(reel.file);
            });
            reelsEl.appendChild(el);
            reels.push(reel);
        });
    }

    // 止まった時に枠を一瞬光らせる
    function flash(el) {
        el.classList.remove('is-landed');
        void el.offsetWidth;
        el.classList.add('is-landed');
    }

    // 今の画像から縦に並べた帯を流し、finalFile で止める。左のリールから順に止まる
    function spinReel(reel, index, finalFile) {
        return new Promise((resolve) => {
            const steps = reduceMotion ? 1 : 16 + index * 8;          // 流れる枚数
            const duration = reduceMotion ? 300 : 1500 + index * 650;  // ミリ秒
            const seq = [reel.file];
            for (let k = 1; k < steps; k++) seq.push(randomFrom([seq[k - 1], finalFile]));
            seq.push(finalFile);
            seq.push(randomFrom([finalFile])); // 止まる時に少し行き過ぎた所に見える1枚

            reel.spinning = true;
            reel.el.disabled = true;
            reel.el.classList.add('is-spinning');
            setStrip(reel, seq);

            // 帯の高さ = 画像の枚数分なので、1枚分は帯の (100 / 枚数)%。
            // 90% の時点で、少し速さを残したまま止まる1枚を行き過ぎ、そこで跳ね返って戻る
            const per = 100 / seq.length;
            const at = (cells) => ({ transform: `translateY(${-per * cells}%)` });
            const STOP_AT = reduceMotion ? 1 : 0.9;
            const frames = reduceMotion
                ? [at(0), at(steps)]
                : [
                    { ...at(0), easing: 'cubic-bezier(.3, .05, .5, .9)' },
                    { ...at(steps + 0.16), offset: STOP_AT, easing: 'ease-out' },
                    at(steps),
                ];
            const anim = reel.strip.animate(frames, { duration, fill: 'forwards' });
            // 跳ね返る瞬間に「カコン」。音が実際に出るまでの遅れ(数十ms)の分だけ早めに鳴らし始める
            anim.ready.then(() => setTimeout(() => playStop(index), Math.max(0, duration * STOP_AT - 40)));
            anim.onfinish = () => {
                // 帯を止まった1枚だけに戻してから動きを外す(同じ処理の中なので画面はちらつかない)
                reel.file = finalFile;
                setStrip(reel, [finalFile]);
                anim.cancel();
                reel.spinning = false;
                reel.el.disabled = false;
                reel.el.classList.remove('is-spinning');
                flash(reel.el);
                resolve();
            };
        });
    }

    // ---- 直前の結果 ----
    const currentResult = () => reels.map((r) => r.file);

    function isValidResult(list) {
        return Array.isArray(list) && list.length === reels.length
            && list.every((f) => typeof f === 'string' && pool.has(f))
            && new Set(list).size === list.length;
    }

    function saveResults() {
        storeSet(STORE_LAST, JSON.stringify({ current: currentResult(), previous }));
    }

    function updateRestoreBtn() {
        restoreBtn.disabled = reels.some((r) => r.spinning) || !isValidResult(previous);
    }

    // 回さずに、1つ前に出ていた3枚にする。今の3枚が「直前の結果」になるので、もう一度押すと戻る
    function restore() {
        if (reels.some((r) => r.spinning) || !isValidResult(previous)) return;
        const before = currentResult();
        reels.forEach((reel, i) => {
            reel.file = previous[i];
            setStrip(reel, [reel.file]);
            flash(reel.el);
        });
        previous = before;
        saveResults();
        updateRestoreBtn();
    }

    // ページを開き直した時も、開き直す前に出ていた3枚に戻せるようにする
    function loadPrevious() {
        let saved = null;
        try { saved = JSON.parse(storeGet(STORE_LAST) || 'null'); } catch { saved = null; }
        const last = saved && saved.current;
        if (isValidResult(last) && last.some((f, i) => f !== reels[i].file)) previous = last;
    }

    async function spin() {
        if (reels.some((r) => r.spinning) || pool.size === 0) return;
        unlockAudio();
        const before = currentResult();
        startBtn.disabled = true;
        startBtn.textContent = '回転中…';
        restoreBtn.disabled = true;
        const picks = shuffle([...pool]);
        await Promise.all(reels.map((reel, i) => spinReel(reel, i, picks[i] ?? randomFrom([]))));
        previous = before;
        saveResults();
        startBtn.disabled = pool.size === 0;
        startBtn.textContent = 'スタート';
        updateRestoreBtn();
    }

    // ---- 一覧 ----
    function buildList() {
        countEl.textContent = String(files.length);
        for (const file of files) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'knights-list-item';
            btn.dataset.file = file;
            btn.setAttribute('aria-label', '拡大');
            const img = document.createElement('img');
            img.src = urlOf(file);
            img.alt = '';
            img.loading = 'lazy';
            img.draggable = false;
            btn.appendChild(img);
            btn.addEventListener('click', () => openLightbox(file));
            gridEl.appendChild(btn);
        }
    }

    // ---- 画像の先読み(回している間に絵が抜けないように) ----
    function dropFile(file) {
        pool.delete(file);
        for (const item of gridEl.children) {
            if (item.dataset.file !== file) continue;
            item.classList.add('is-missing');
            item.disabled = true;
            item.title = `画像を読み込めませんでした: ${file}`;
        }
        if (pool.size === 0) {
            startBtn.disabled = true;
            updateRestoreBtn();
            showMessage('画像を読み込めませんでした。');
            return;
        }
        // 止まっているリールに出ていたら、ほかのリールに出ていない1枚に替える
        let changed = false;
        for (const reel of reels) {
            if (reel.file === file && !reel.spinning) {
                reel.file = randomFrom(reels.map((r) => r.file));
                setStrip(reel, [reel.file]);
                changed = true;
            }
        }
        if (changed) saveResults();
        updateRestoreBtn();
    }

    function preload() {
        for (const file of files) {
            const img = new Image();
            img.onerror = () => dropFile(file);
            img.src = urlOf(file);
        }
    }

    // ---- はじめ ----
    if (!files.length) {
        startBtn.disabled = true;
        showMessage(Array.isArray(window.KNIGHTS_LIST)
            ? 'data/knights/ に画像がありません。'
            : '画像の一覧（data/knights/knights_list.js）を読み込めませんでした。');
        return;
    }
    buildList();
    buildReels();
    loadPrevious();
    saveResults();
    updateRestoreBtn();
    preload();
    startBtn.addEventListener('click', spin);
    restoreBtn.addEventListener('click', restore);
})();
