// ナイト呪文探索ツール(knights.html)。data/knights/ の画像からランダムに異なる3枚を、
// スロットのように回して出す。画像の一覧は data/knights/knights_list.js の window.KNIGHTS_LIST
// (自動生成。contents/cube/tools/build_knights_list.mjs)。
(() => {
    'use strict';

    const DIR = 'data/knights/';
    const REEL_COUNT = 3;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const $ = (sel) => document.querySelector(sel);
    const reelsEl = $('#knights-reels');
    const startBtn = $('#knights-start');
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

    const urlOf = (file) => DIR + encodeURIComponent(file);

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
            seq.push(randomFrom([finalFile])); // 止まる直前に少し行き過ぎた時に見える1枚

            reel.spinning = true;
            reel.el.disabled = true;
            reel.el.classList.add('is-spinning');
            setStrip(reel, seq);

            // 帯の高さ = 画像の枚数分なので、1枚分は帯の (100 / 枚数)%
            const per = 100 / seq.length;
            const at = (cells) => ({ transform: `translateY(${-per * cells}%)` });
            const frames = reduceMotion
                ? [at(0), at(steps)]
                : [
                    { ...at(0), easing: 'cubic-bezier(.3, .05, .2, 1)' },
                    { ...at(steps + 0.16), offset: 0.9, easing: 'ease-in-out' },
                    at(steps),
                ];
            const anim = reel.strip.animate(frames, { duration, fill: 'forwards' });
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

    async function spin() {
        if (reels.some((r) => r.spinning) || pool.size === 0) return;
        startBtn.disabled = true;
        startBtn.textContent = '回転中…';
        const picks = shuffle([...pool]);
        await Promise.all(reels.map((reel, i) => spinReel(reel, i, picks[i] ?? randomFrom([]))));
        startBtn.disabled = pool.size === 0;
        startBtn.textContent = 'スタート';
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
            showMessage('画像を読み込めませんでした。');
            return;
        }
        // 止まっているリールに出ていたら、ほかのリールに出ていない1枚に替える
        for (const reel of reels) {
            if (reel.file === file && !reel.spinning) {
                reel.file = randomFrom(reels.map((r) => r.file));
                setStrip(reel, [reel.file]);
            }
        }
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
    preload();
    startBtn.addEventListener('click', spin);
})();
