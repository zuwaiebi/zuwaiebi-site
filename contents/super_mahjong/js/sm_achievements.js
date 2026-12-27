// 実績: 達成した記録（このブラウザに保存）・達成した時の知らせ・実績の画面（対局・カード・ミッションのタブ）・報酬（アイコン・BGM）
// 達成はサーバーが判定して 'achievements' で送ってくる（{id} は達成、{stat, n} は累計の記録、{win, proof} は和了（統計へ。proof はランキングに登録する証明書）。
// 累計で何回になったら達成かはここの GOALS。累計の記録は統計（sm_stats.js）でも使う）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'super_mahjong_achievements';   // { got: { 実績のID: 達成した時刻 }, stats: { 記録の種類: 回数 } }
  const ICON_DIR = 'data/icon_img/';
  const LIST = window.SM_ACHIEVEMENTS || [];
  const BY_ID = new Map(LIST.map((a) => [a.id, a]));
  // 累計で達成する実績（実績.txt の条件の回数）: 実績のID（実績.txt の番号） -> [記録の種類, 回数, 単位]
  const GOALS = { 1: ['games', 100, '回'], 12: ['present', 10, '回'], 14: ['beam', 20, '枚'], 33: ['yoji', 50, '枚'], 60: ['plunder', 1000000, '点'] };
  // 実績の種類（実績.txt の見出し。画面のタブ）
  const CATEGORIES = [['game', '対局'], ['card', 'カード'], ['mission', 'ミッション']];
  const CAT_KEY = 'super_mahjong_ach_tab';
  const POPUP_MS = 2600;   // 知らせを出しておく時間（下りてきてから上がり始めるまで）
  const SLIDE_MS = 450;

  let data = { got: {}, stats: {} };
  const listeners = [];
  const applyListeners = [];   // 記録が届くたびに呼ぶ（ミッションの成功・挑戦の回数など）

  function load() {
    try {
      const raw = JSON.parse(SM.Net.store.get(STORE_KEY) || '{}') || {};
      data = {
        got: raw.got && typeof raw.got === 'object' ? raw.got : {},
        stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
      };
    } catch { data = { got: {}, stats: {} }; }
  }
  const save = () => SM.Net.store.set(STORE_KEY, JSON.stringify(data));
  const has = (id) => Boolean(data.got[id]);
  /** 画面に出す実績（ミッションの実績は、そのミッションに挑戦できるようになるまで出さない。達成したものは出す） */
  function visibleOf(list) {
    // 出しているミッションは1回だけ調べる（実績ごとに調べ直すと、記録が多い時に画面が固まる。2026-12-28）
    const open = SM.Missions ? new Set(SM.Missions.visible().map((m) => m.id)) : null;
    return list.filter((a) => !a.mission || has(a.id) || !open || open.has(a.mission));
  }

  // ---- 報酬 ----
  const iconId = (a) => `a${a.id}`;
  const isIconReward = (a) => Boolean(a && a.reward && a.reward.type === 'icon');
  /** 報酬のアイコン（{id, name, src, ach, got}。画像がまだ無いものは src が null） */
  const toIcon = (a) => ({
    id: iconId(a), name: a.reward.name, src: a.reward.img ? ICON_DIR + encodeURIComponent(a.reward.img) : null, ach: a, got: has(a.id),
  });
  /** 画面に出す報酬のアイコンすべて */
  const rewardIcons = () => visibleOf(LIST.filter(isIconReward)).map(toIcon);
  /** 報酬のアイコン1つ（id は「a + 実績の番号」。無い・まだ画面に出さないものは null）。アイコンを1つ描くたびに呼ぶので、一覧は作らない */
  function rewardIcon(id) {
    const a = BY_ID.get(Number(id.slice(1)));
    return isIconReward(a) && visibleOf([a]).length ? toIcon(a) : null;
  }
  /** このBGMを手に入れていなければ、手に入る実績（手に入れている・報酬でない曲は null） */
  function bgmLock(file) {
    const a = LIST.find((x) => x.reward && x.reward.type === 'bgm' && x.reward.file === file);
    return a && !has(a.id) ? a : null;
  }
  function rewardText(r) {
    if (!r) return 'なし';
    return `${r.type === 'icon' ? 'アイコン' : 'BGM'}「${r.name}」`;
  }

  // ---- 達成 ----
  /** サーバーから届いた達成・累計の記録 */
  function apply(list) {
    const fresh = [];
    const unlock = (id) => {
      const a = BY_ID.get(id);
      if (!a || has(id)) return;
      data.got[id] = Date.now();
      fresh.push(a);
    };
    for (const ev of list || []) {
      if (ev.stat) {
        data.stats[ev.stat] = (data.stats[ev.stat] || 0) + (Number(ev.n) || 1);
        for (const [id, [key, goal]] of Object.entries(GOALS)) if (key === ev.stat && data.stats[key] >= goal) unlock(Number(id));
      } else if (ev.id !== undefined) unlock(Number(ev.id));
      else if (ev.win && SM.Stats) SM.Stats.offerWin(ev.win, ev.proof);
    }
    save();
    render();
    for (const f of applyListeners) f();
    if (!fresh.length) return;
    for (const a of fresh) popup(a);
    for (const f of listeners) f();
  }

  // 達成の知らせ: 上から下りてきて、少しして上がって消える（続けて達成したら順に出す）
  const queue = [];
  let showing = false;
  let held = false;
  /** 知らせを待たせる（終局画面の前の絵を見せている間）。やめたら溜まっていたものから出す */
  function hold(on) {
    held = on;
    if (!held && !showing) next();
  }
  function popup(a) {
    queue.push(a);
    if (!showing) next();
  }
  function next() {
    const box = $('ach-popup');
    const a = held ? null : queue.shift();
    if (!a) { showing = false; return; }
    showing = true;
    box.innerHTML = '';
    const icon = document.createElement('span');
    icon.className = 'ach-popup__icon';
    if (a.reward && a.reward.type === 'icon') icon.appendChild(SM.Icons.el(iconId(a)));
    else icon.textContent = '🏆';
    const body = document.createElement('div');
    body.className = 'ach-popup__body';
    const label = document.createElement('div');
    label.className = 'ach-popup__label';
    label.textContent = '実績解除！';
    const name = document.createElement('div');
    name.className = 'ach-popup__name';
    name.textContent = a.name;
    body.append(label, name);
    if (a.reward) {
      const rw = document.createElement('div');
      rw.className = 'ach-popup__reward';
      rw.textContent = `${rewardText(a.reward)}を手に入れた`;
      body.appendChild(rw);
    }
    box.append(icon, body);
    box.hidden = false;
    box.classList.remove('is-in');
    void box.offsetWidth;
    box.classList.add('is-in');
    SM.Audio.se('実績');
    setTimeout(() => {
      box.classList.remove('is-in');
      setTimeout(() => { box.hidden = true; next(); }, SLIDE_MS);
    }, POPUP_MS);
  }

  // ---- 実績の画面 ----
  let tab = SM.Net.store.get(CAT_KEY) || CATEGORIES[0][0];
  if (!CATEGORIES.some(([k]) => k === tab)) tab = CATEGORIES[0][0];

  /** 種類のタブ（押すとその種類の実績だけを出す。それぞれ 達成数/出している数） */
  function renderTabs(shown) {
    const box = $('ach-tabs');
    if (!box) return;
    box.innerHTML = '';
    for (const [key, label] of CATEGORIES) {
      const list = shown.filter((a) => a.cat === key);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ach-tab${key === tab ? ' is-on' : ''}`;
      b.setAttribute('aria-pressed', String(key === tab));
      b.append(label);
      const n = document.createElement('span');
      n.className = 'ach-tab__n';
      n.textContent = `${list.filter((a) => has(a.id)).length}/${list.length}`;
      b.appendChild(n);
      b.addEventListener('click', () => {
        tab = key;
        SM.Net.store.set(CAT_KEY, key);
        render();
      });
      box.appendChild(b);
    }
  }

  function render() {
    const ul = $('ach-list');
    if (!ul) return;
    const shown = visibleOf(LIST);
    $('ach-count').textContent = `${shown.filter((a) => has(a.id)).length} / ${shown.length}`;
    renderTabs(shown);
    ul.innerHTML = '';
    const list = shown.filter((a) => a.cat === tab);
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'ach-empty';
      li.textContent = 'まだありません';
      ul.appendChild(li);
    }
    for (const a of list) {
      const got = has(a.id);
      const li = document.createElement('li');
      li.className = `ach-item${got ? ' is-got' : ''}`;
      const head = document.createElement('div');
      head.className = 'ach-item__head';
      const name = document.createElement('span');
      name.className = 'ach-item__name';
      name.textContent = a.name;
      const state = document.createElement('span');
      state.className = 'ach-item__state';
      state.textContent = got ? `達成 ${new Date(data.got[a.id]).toLocaleDateString('ja-JP')}` : '未達成';
      head.append(name, state);
      const cond = document.createElement('p');
      cond.className = 'ach-item__cond';
      SM.Cards.linkify(cond, a.cond);
      li.append(head, cond);
      // 累計の実績は進み具合
      const goal = GOALS[a.id];
      if (goal && !got) {
        const [key, need, unit] = goal;
        const n = Math.min(need, data.stats[key] || 0);
        const prog = document.createElement('div');
        prog.className = 'ach-item__progress';
        const bar = document.createElement('span');
        bar.className = 'ach-bar';
        const fill = document.createElement('span');
        fill.style.width = `${(n / need) * 100}%`;
        bar.appendChild(fill);
        prog.append(bar, `${n.toLocaleString('ja-JP')} / ${need.toLocaleString('ja-JP')}${unit}`);
        li.appendChild(prog);
      }
      const rw = document.createElement('div');
      rw.className = 'ach-item__reward';
      rw.append('報酬: ');
      if (a.reward && a.reward.type === 'icon') rw.appendChild(SM.Icons.el(iconId(a)));
      rw.append(rewardText(a.reward));
      li.appendChild(rw);
      ul.appendChild(li);
    }
  }

  /**
   * すべての実績を達成にし、ミッション（IDの並び missionIds）をすべてクリア済みにする（部屋のコードに「CMPLT」を入れて参加した時）。
   * 達成の知らせは出さない。クリア済みは成功回数を1以上にする（挑戦回数も成功回数より少なくならないように）
   */
  function unlockAll(missionIds) {
    const now = Date.now();
    for (const a of LIST) if (!has(a.id)) data.got[a.id] = now;
    for (const id of missionIds) {
      const clear = `mission:clear:${id}`;
      const tries = `mission:try:${id}`;
      data.stats[clear] = Math.max(1, data.stats[clear] || 0);
      data.stats[tries] = Math.max(data.stats[clear], data.stats[tries] || 0);
    }
    save();
    render();
    for (const f of applyListeners) f();
    for (const f of listeners) f();
  }

  function init() {
    render();
  }

  // 達成の記録は、ほかの部分（アイコン・BGM）が初めに使うので読み込んでおく
  load();

  SM.Achievements = {
    init, apply, hold, has, render, rewardIcons, rewardIcon, bgmLock, rewardText, unlockAll,
    /** 画面に出す実績すべて */
    visible: () => visibleOf(LIST),
    /** 累計の記録の写し（統計で使う。1つだけ見る時は stat。写すのは記録が多いと重い） */
    stats: () => ({ ...data.stats }),
    /** 累計の記録1つ */
    stat: (key) => data.stats[key] || 0,
    /** 達成した実績を達成した順に [{a: 実績, at: 時刻}] */
    gotList: () => Object.entries(data.got).map(([id, at]) => ({ a: BY_ID.get(Number(id)), at: Number(at) }))
      .filter((x) => x.a).sort((x, y) => x.at - y.at),
    /** 実績を達成した時（報酬のアイコン・BGMの一覧を作り直す） */
    onUnlock: (f) => listeners.push(f),
    /** 達成・累計の記録が届いた時（ミッションの成功・挑戦の回数を描き直す） */
    onApply: (f) => applyListeners.push(f),
    LIST, GOALS,
  };
})();
