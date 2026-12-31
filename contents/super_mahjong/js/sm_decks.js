// デッキ構築戦のデッキ: 保存・検査・テキストの書き出し/読み込み・デッキ一覧とデッキ編集の画面
// 検査はサーバーの src/game/decks.js と同じ（定数・文言も同じ。変える時は両方を変える）
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  // 保存: [{ id, name, fp: カードのkey|null, cards: { カードのkey: 枚数 } }]（CSVの並びが変わっても困らないようkeyで覚える）
  const STORE_KEY = 'super_mahjong_decks';
  const HIDE_BANNED_KEY = 'super_mahjong_deck_hide_banned';   // デッキ編集の「使用不可カードを表示しない」（'1' なら表示しない）
  const PICK_KEY = 'super_mahjong_deck_pick';   // 待機室で使うデッキの id

  // 推奨ルール（サーバーの decks.js と同じ）
  const DECK_MIN = 60;
  const SAME_NAME_MAX = 3;
  // 上限が SAME_NAME_MAX より少ないカード { カード名: 枚数 }
  const NAME_LIMITS = { '「天和・地和」': 1, '3つの願い': 1, 審判: 1, オロバスの指先: 1 };
  const sameNameMax = (name) => NAME_LIMITS[name] ?? SAME_NAME_MAX;
  const UNLIMITED_NAMES = ['カチコミ', '目からビーム', '否認'];
  const BANNED_NAMES = ['おばさん'];
  // 作りすぎを防ぐ上限（ルールではない）
  const COPY_MAX = 99;
  const TOTAL_MAX = 999;
  const NAME_MAX = 20;
  const TEXT_HEAD = 'スーパー麻雀デッキ';

  // 山札に入るカード（クエストも。＋のカード（イベント＋など）は入らない。サーバーの isDeckDef と同じ）
  const DECK_TYPES = ['event', 'power', 'happening', 'happeningPower', 'quest'];
  const ALL = window.SM_CARDS || [];
  const CARDS = ALL.filter((c) => DECK_TYPES.includes(c.typeKey) && !c.plus);
  // 「ランダム」: 山札を作るたびに、使用不可のカード・ハプニング・デッキに入れたカード以外からランダムに選ばれる。何枚でも入れられる。
  // id はサーバーの decks.js の RANDOM_ID と同じ。カードと同じ見た目・詳細で出すため SM.Cards に登録する（initで）
  const RANDOM = {
    id: 'random', key: 'ランダム', name: 'ランダム', type: 'ランダム', typeKey: 'random', img: null, copies: 0,
    text: '■山札を作る時、使用不可のカード・ハプニング・このデッキに入れたカードを除いたカードから、ランダムに1枚選ばれる。（同じ山札の中では、ランダム同士で同じカードは出ない）\n■山札を作り直すたびに選び直す。\n■何枚でもデッキに入れられる。',
  };
  // 「削除されたカード」（2026-11-16）: 前の版で作ったデッキに入っていた、今は無いカード（削除したカード・山札に入らなく
  // なったカード）の代わり。対局では「ランダム」と同じ（サーバーへは「ランダム」として送る）。デッキ編集では増やせず（減らせる）、
  // これが入っているデッキの編集にだけ出る。前の版のデッキの書き出しテキストに削除したカードの名前があれば、読み込む時にこれにする
  const DELETED = {
    id: 'deleted', key: '削除されたカード', name: '削除されたカード', type: '削除されたカード', typeKey: 'deleted', img: null, copies: 0,
    text: '■前の版で作ったデッキに入っていた、今は無いカードの代わり。《ランダム》と同じく、山札を作る時にランダムに1枚選ばれる。\n■デッキに新しく増やすことはできない（減らすことはできる）。',
  };
  // 削除したカードの名前（前の版のデッキの書き出しテキストを読み込む時に「削除されたカード」にする）
  const REMOVED_NAMES = ['じゃんけん小僧', '拳で抵抗する21歳', '#本田とじゃんけん', 'シャンクス', 'きたぜぬるりと…', '紀伊国屋文左衛門'];
  // デッキ編集に並べるもの（「ランダム」「削除されたカード」を先頭に）
  const EDIT_CARDS = [RANDOM, DELETED, ...CARDS];
  /** 1種類に入れられる枚数の上限（「ランダム」「削除されたカード」はデッキの合計の上限まで） */
  const copyMax = (c) => (c === RANDOM || c === DELETED ? TOTAL_MAX : COPY_MAX);
  /** デッキ編集で増やせないカード（まだ解放していないCカードと「削除されたカード」） */
  const cantAdd = (c) => c === DELETED || isLockedC(c);
  // デッキのフルパワーとして選べるもの（すべてのフルパワー。《ネクロノミコン》・超・フルパワーのように、ゲーム開始時の
  // フルパワーとして選べないものも選べるが、推奨ルールには合わない（isBannedFp））
  // ＋のフルパワーは選べない（C超・フルパワーの《過大強化咲夜》は、2026-12-24 から超・フルパワーと同じく選べる。Cカードなので解放したものだけ）
  const FULLS = ALL.filter((c) => c.typeKey === 'full' && !c.plus);
  const BY_ID = new Map([...ALL, RANDOM, DELETED].map((c) => [c.id, c]));
  const BY_KEY = new Map([...ALL, RANDOM, DELETED].map((c) => [c.key, c]));
  // 同じ名前のカードが何種類あるか（《プレゼント！》は4種類を合わせて3枚まで）
  const NAME_KINDS = new Map();
  for (const c of CARDS) NAME_KINDS.set(c.name, (NAME_KINDS.get(c.name) || 0) + 1);
  // 使用不可: 《おばさん》と、ミッションモード用のCカード（Cイベント・Cパワー・Cフルパワー。c: true）
  const isBanned = (c) => BANNED_NAMES.includes(c.name) || c.c === true;
  // 推奨ルールでデッキのフルパワーにできない: Cフルパワーと、ゲーム開始時のフルパワーとして選べない《ネクロノミコン》・
  // 超・フルパワー（sup。2026-12-23。サーバーの cards/index.js の isNotSelectableFull）
  const isNotSelectable = (c) => c.sup === true || c.text.includes('ゲーム開始時のフルパワーとして選べない');
  const isBannedFp = (c) => isBanned(c) || isNotSelectable(c);
  // Cカードは、ミッションをクリアして解放したものだけデッキに入れられる（SM.Missions。部屋のホストが解放していなくてもよい）
  const myUnlocked = () => (SM.Missions ? SM.Missions.unlockedCIds() : []);
  const isLockedC = (c, unlocked = myUnlocked()) => Boolean(c && c.c === true && !unlocked.includes(c.id));

  // 読み込みでは表記ゆれ（空白・中黒・全角半角）を無視して探す。同じ名前のカードが何種類もある時は key（プレゼント！#2 など）で書く。
  // 名前を変えたカード（一攫千金）は key が前の名前のままなので、テキストはカード名で書き、読み込みは key でもカード名でもよい
  const norm = (s) => String(s).normalize('NFKC').replace(/[\s･・·]/g, '');
  const textName = (c) => (c.key.includes('#') ? c.key : c.name);
  const byNorm = (list) => {
    const m = new Map(list.flatMap((c) => [[norm(c.key), c], [norm(textName(c)), c]]));
    // 中国語の表示では中国語の名前でも読み込める（書き出しはどちらの言語でも日本語の名前。どちらでも読み込めるように）
    for (const c of list) { const k = norm(SM.I18n.card(c).name); if (!m.has(k)) m.set(k, c); }
    return m;
  };
  const CARD_BY_NORM = byNorm(EDIT_CARDS);
  const FULL_BY_NORM = byNorm(FULLS);

  let decks = [];   // 保存してあるデッキ { id, name, fp: カードID|null, counts: { カードID: 枚数 } }
  const listeners = [];

  const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, NAME_MAX) || 'デッキ';
  const copyDeck = (d) => ({ ...d, counts: { ...d.counts } });
  const totalOf = (d) => Object.values(d.counts).reduce((a, n) => a + n, 0);
  const toast = (msg) => SM.Main.toast(msg);

  // ---- 保存 ----
  function fromStore(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const counts = {};
    for (const [key, v] of Object.entries(raw.cards || {})) {
      // 今は無いカード・山札に入らなくなったカード（《紀伊国屋文左衛門》がフルパワーになったなど）は「削除されたカード」にする
      const known = BY_KEY.get(key);
      const c = known && EDIT_CARDS.includes(known) ? known : DELETED;
      const n = Math.floor(Number(v));
      if (n > 0) counts[c.id] = Math.min(copyMax(c), (counts[c.id] || 0) + n);
    }
    const fp = BY_KEY.get(raw.fp);
    return { id: String(raw.id || newId()), name: cleanName(raw.name), fp: fp && FULLS.includes(fp) ? fp.id : null, counts };
  }

  function toStore(d) {
    const cards = {};
    for (const c of EDIT_CARDS) if (d.counts[c.id] > 0) cards[c.key] = d.counts[c.id];
    return { id: d.id, name: d.name, fp: d.fp ? BY_ID.get(d.fp).key : null, cards };
  }

  function load() {
    try {
      const raw = JSON.parse(SM.Net.store.get(STORE_KEY) || '[]');
      decks = Array.isArray(raw) ? raw.map(fromStore).filter(Boolean) : [];
    } catch { decks = []; }
    protectNames();
  }

  /** 自分のデッキの名前は中国語の表示でも訳さない（サンプルデッキの名前は辞書で訳す） */
  function protectNames() { SM.I18n.setNames('decks', decks.map((d) => d.name)); }

  function persist() {
    SM.Net.store.set(STORE_KEY, JSON.stringify(decks.map(toStore)));
    protectNames();
    for (const f of listeners) f();
  }

  // ---- サンプルデッキ（js/sm_sample_decks_data.js。自動生成）: デッキを選ぶ欄で自分のデッキと切り替えて選べ、
  // 「サンプルデッキから作る」で自分のデッキの元にできる。sample: true が付く
  const SAMPLES = (window.SM_SAMPLE_DECKS || []).map((raw) => ({ ...fromStore(raw), sample: true }));
  /** 自分のデッキにする時の名前（サンプルデッキの名前の「(サンプルデッキ)」を除く） */
  const ownName = (name) => cleanName(String(name).replace(/\s*[（(]\s*サンプルデッキ\s*[)）]\s*$/, ''));
  /** 出どころ src（'mine' 自分のデッキ / 'sample' サンプルデッキ）のデッキの並び */
  const listIn = (src) => (src === 'sample' ? SAMPLES.slice() : decks.slice());
  const byId = (id) => decks.find((d) => d.id === id) || SAMPLES.find((d) => d.id === id) || null;

  // ---- デッキを選ぶ欄（待機室・ミッション）ごとの覚え ----
  // 保存キーごとに JSON { src: 'mine' | 'sample', mine: 自分のデッキの id, sample: サンプルデッキの id }。
  // 前の版の保存（自分のデッキの id だけ）も読める
  function pickState(key) {
    const raw = SM.Net.store.get(key) || '';
    try {
      const v = JSON.parse(raw);
      if (v && typeof v === 'object') return { src: v.src === 'sample' ? 'sample' : 'mine', mine: String(v.mine || ''), sample: String(v.sample || '') };
    } catch { /* 前の版の保存 */ }
    return { src: 'mine', mine: raw, sample: '' };
  }
  const savePick = (key, st) => SM.Net.store.set(key, JSON.stringify(st));
  /** 保存キー key の欄で、今の出どころで選んでいるデッキ（消したデッキなら null） */
  function pickedIn(key) {
    const st = pickState(key);
    return st.src === 'sample' ? SAMPLES.find((d) => d.id === st.sample) || null : decks.find((d) => d.id === st.mine) || null;
  }
  /** 保存キー key の欄で選んだデッキを覚える（そのデッキの出どころにする。null なら今の出どころの選択を外す） */
  function setPickedIn(key, d) {
    const st = pickState(key);
    if (d) st.src = d.sample ? 'sample' : 'mine';
    st[st.src] = d ? d.id : '';
    savePick(key, st);
  }
  const srcIn = (key) => pickState(key).src;

  /**
   * 「自分のデッキ」「サンプルデッキ」の切り替え（保存キー key の欄の出どころ）。押すと出どころを変えて onSwitch(src)。
   * 返す要素の refresh() で、覚えている出どころに合わせて表示を直す
   */
  function srcTabs(key, onSwitch) {
    const box = document.createElement('div');
    box.className = 'deck-src';
    box.setAttribute('role', 'tablist');
    const tabs = [['mine', '自分のデッキ'], ['sample', 'サンプルデッキ']].map(([src, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'deck-src__tab';
      b.dataset.src = src;
      b.setAttribute('role', 'tab');
      b.textContent = label;
      b.addEventListener('click', () => {
        if (srcIn(key) === src) return;
        const st = pickState(key);
        st.src = src;
        savePick(key, st);
        box.refresh();
        onSwitch(src);
      });
      return b;
    });
    box.append(...tabs);
    box.refresh = () => {
      const now = srcIn(key);
      for (const b of tabs) {
        b.classList.toggle('is-on', b.dataset.src === now);
        b.setAttribute('aria-selected', String(b.dataset.src === now));
      }
    };
    box.refresh();
    return box;
  }

  // ---- サンプルデッキから作る（選んだサンプルデッキの写しを、自分のデッキとして編集する） ----
  function openSamplePicker() {
    const ul = $('sample-picker-list');
    ul.innerHTML = '';
    for (const d of SAMPLES) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cpu-picker__item sample-picker__item';
      const name = document.createElement('span');
      name.className = 'sample-picker__name';
      name.textContent = d.name;
      const sub = document.createElement('span');
      sub.className = 'sample-picker__sub';
      sub.textContent = `${totalOf(d)}枚 / フルパワー: ${d.fp ? BY_ID.get(d.fp).name : 'なし'}`;
      b.append(name, sub);
      b.addEventListener('click', () => {
        $('sample-picker').hidden = true;
        openEdit({ id: newId(), name: ownName(d.name), fp: d.fp, counts: { ...d.counts } });
      });
      li.appendChild(b);
      ul.appendChild(li);
    }
    $('sample-picker').hidden = false;
  }

  // ---- 待機室で、普通のCPUが使うデッキを選ぶ（「既定の山札」か、自分のデッキ・サンプルデッキ） ----
  const CPU_PICK_KEY = 'super_mahjong_cpu_deck';   // 出どころ（自分のデッキ / サンプルデッキ）の覚え
  let cpuPick = null;   // { name: CPUの名前, ref: 今のデッキのid（既定の山札なら null）, rule: 部屋のデッキの検査のルール, onPick(デッキ | null) }
  let cpuSrc = null;
  function openCpuDeck(opt) {
    cpuPick = opt;
    $('cpu-deck-name').textContent = opt.name;
    cpuSrc.refresh();
    renderCpuDeck();
    $('cpu-deck').hidden = false;
  }

  function renderCpuDeck() {
    const ul = $('cpu-deck-list');
    ul.innerHTML = '';
    const add = (name, sub, problems, d) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cpu-picker__item sample-picker__item${(cpuPick.ref || null) === (d ? d.id : null) ? ' is-current' : ''}`;
      const line = (cls, text) => Object.assign(document.createElement('span'), { className: cls, textContent: text });
      const n = line('sample-picker__name', name);
      if (d && !d.sample) n.dataset.i18nNames = '';   // 自分のデッキの名前は中国語の表示でも訳さない
      b.append(n, line('sample-picker__sub', sub));
      if (problems.length) {
        b.disabled = true;
        b.append(line('sample-picker__ng', `部屋のルールに合いません: ${problems.join(' / ')}`));
      }
      b.addEventListener('click', () => {
        $('cpu-deck').hidden = true;
        cpuPick.onPick(d);
      });
      li.appendChild(b);
      ul.appendChild(li);
    };
    add('既定の山札', 'フルパワーはランダム', [], null);
    const list = listIn(srcIn(CPU_PICK_KEY));
    for (const d of list) {
      const { total, problems } = check(d, cpuPick.rule);
      add(d.name, `${total}枚 / フルパワー: ${d.fp ? BY_ID.get(d.fp).name : 'なし'}`, problems, d);
    }
    $('cpu-deck-empty').hidden = list.length > 0;
    ul.scrollTop = 0;
  }

  // ---- 検査 ----
  /**
   * デッキの枚数と、部屋のルールで引っかかる所（サーバーの checkDeck と同じ）。problems が空なら使える。
   * rule: 'recommended'（推奨ルール）| 'free'（制限なし。自分が解放していないCカードとフルパワーだけ見る）|
   * 'zero'（カスタムモードのデュエリスト＋殿堂ゼロ: 60枚以上・同名カードは3枚まで。使用不可のカードも使えるが、Cカードは自分が解放したもの）
   */
  function check(d, rule = 'recommended') {
    const total = totalOf(d);
    const problems = [];
    const unlocked = myUnlocked();
    const lockedNames = () => {
      const locked = [];
      for (const c of CARDS) if (d.counts[c.id] > 0 && isLockedC(c, unlocked) && !locked.includes(c.name)) locked.push(c.name);
      return locked;
    };
    if (rule === 'free') {
      for (const name of lockedNames()) problems.push(`《${name}》はまだ解放していません`);
    } else {
      if (total < DECK_MIN) problems.push(`${DECK_MIN}枚以上必要です（あと${DECK_MIN - total}枚）`);
      const byName = new Map();
      const banned = [];
      for (const c of CARDS) {
        const n = d.counts[c.id] || 0;
        if (!n) continue;
        byName.set(c.name, (byName.get(c.name) || 0) + n);
        if (isBanned(c) && !banned.includes(c.name)) banned.push(c.name);
      }
      for (const [name, n] of byName) {
        const max = rule === 'zero' ? SAME_NAME_MAX : sameNameMax(name);
        if (n <= max || UNLIMITED_NAMES.includes(name)) continue;
        problems.push(`《${name}》は${NAME_KINDS.get(name) > 1 ? '合わせて' : ''}${max}枚までです（${n}枚）`);
      }
      if (rule === 'zero') for (const name of lockedNames()) problems.push(`《${name}》はまだ解放していません`);
      else for (const name of banned) problems.push(`《${name}》は使えません`);
    }
    if (!d.fp) problems.push('フルパワーを選んでください');
    else if (rule === 'recommended' && isBannedFp(BY_ID.get(d.fp))) problems.push(`フルパワーの《${BY_ID.get(d.fp).name}》は使えません`);
    else if (rule !== 'recommended' && isLockedC(BY_ID.get(d.fp), unlocked)) problems.push(`フルパワーの《${BY_ID.get(d.fp).name}》はまだ解放していません`);
    if (total > TOTAL_MAX) problems.push(`デッキは${TOTAL_MAX}枚までです`);
    return { total, problems };
  }

  /** 同じ名前のカードの合計枚数 */
  const sameNameCount = (d, c) => CARDS.reduce((a, x) => a + (x.name === c.name ? d.counts[x.id] || 0 : 0), 0);

  /** 推奨ルールで引っかかっているカードか（使えない・同名の上限を超えている） */
  function isOver(d, c) {
    if (!d.counts[c.id] || c === RANDOM || c === DELETED) return false;
    if (isBanned(c)) return true;
    return !UNLIMITED_NAMES.includes(c.name) && sameNameCount(d, c) > sameNameMax(c.name);
  }

  /** カードの詳細に出す、推奨ルールでの枚数の決まり */
  function limitText(c) {
    if (c === RANDOM) return '何枚でも入れられます（推奨ルールの60枚にも数えます）';
    if (c === DELETED) return '前の版のデッキに入っていた、今は無いカードの代わりです。減らせますが、増やすことはできません（推奨ルールの60枚には数えます）';
    if (isLockedC(c)) return 'ミッションモード用のCカードです。ミッションをクリアすると解放されます（推奨ルールでは使えません）';
    if (isBanned(c)) return c.c ? 'ミッションモード用のCカードです。推奨ルールでは使えません（制限なしの部屋なら使えます）' : '推奨ルールでは使えません';
    if (UNLIMITED_NAMES.includes(c.name)) return '推奨ルールでも何枚でも入れられます';
    if (NAME_KINDS.get(c.name) > 1) return `推奨ルールでは《${c.name}》を合わせて${sameNameMax(c.name)}枚まで`;
    return `推奨ルールでは${sameNameMax(c.name)}枚まで`;
  }

  /** フルパワーを選ぶ画面のカードの詳細に出す、推奨ルールで使えるか（使えるものは何も出さない） */
  function fpLimitText(c) {
    // C超・フルパワー（《過大強化咲夜》。2026-12-24）は「C超・フルパワー」と書く
    if (c.c) return c.sup ? 'ミッションモード用のC超・フルパワーです。推奨ルールでは使えません（制限なしの部屋なら使えます）' : 'ミッションモード用のCフルパワーです。推奨ルールでは使えません（制限なしの部屋なら使えます）';
    if (isNotSelectable(c)) return '推奨ルールでは使えません（制限なしの部屋なら使えます）';
    return '';
  }

  /** サーバーに送る形 */
  // サーバーへ送る形。cUnlocked は自分が解放したCカード（制限なしの部屋で、サーバーもこれでデッキを検査する）
  // 「削除されたカード」は「ランダム」と同じなので、「ランダム」に足して送る
  function toServer(d) {
    const counts = { ...d.counts };
    if (counts[DELETED.id]) {
      counts[RANDOM.id] = (counts[RANDOM.id] || 0) + counts[DELETED.id];
      delete counts[DELETED.id];
    }
    return { name: d.name, counts, fp: d.fp, cUnlocked: myUnlocked() };
  }

  // ---- テキストで書き出す・読み込む ----
  function toText(d) {
    const lines = [TEXT_HEAD, `名前: ${d.name}`, `フルパワー: ${d.fp ? textName(BY_ID.get(d.fp)) : 'なし'}`];
    for (const c of EDIT_CARDS) if (d.counts[c.id] > 0) lines.push(`${textName(c)} ×${d.counts[c.id]}`);
    return lines.join('\n');
  }

  /** 書き出したテキストからデッキを作る。読めなかった行は unknown に、まだ解放していないCカードは locked に入れる（デッキには入れない） */
  function fromText(text) {
    const deck = { id: newId(), name: '読み込んだデッキ', fp: null, counts: {} };
    const unknown = [];
    const locked = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || norm(line) === norm(TEXT_HEAD)) continue;
      let m = line.match(/^名前\s*[:：]\s*(.*)$/);
      if (m) { deck.name = cleanName(m[1]); continue; }
      m = line.match(/^フルパワー\s*[:：]\s*(.*)$/);
      if (m) {
        const f = FULL_BY_NORM.get(norm(m[1]));
        if (f && isLockedC(f)) locked.push(f.name);
        else if (f) deck.fp = f.id;
        else if (m[1].trim() && m[1].trim() !== 'なし') unknown.push(line);
        continue;
      }
      // 「カード名 ×枚数」（× の代わりに x・* でもよい。枚数が無ければ1枚）
      m = line.normalize('NFKC').match(/^(.+?)\s*[×xX*✕]\s*(\d+)$/);
      const cardName = norm(m ? m[1] : line);
      const c = CARD_BY_NORM.get(cardName) || (REMOVED_NAMES.some((x) => norm(x) === cardName) ? DELETED : null);
      if (!c) { unknown.push(line); continue; }
      if (isLockedC(c)) { if (!locked.includes(c.name)) locked.push(c.name); continue; }
      const n = m ? Number(m[2]) : 1;
      if (n > 0) deck.counts[c.id] = Math.min(copyMax(c), (deck.counts[c.id] || 0) + n);
    }
    return { deck, unknown, locked };
  }

  // ---- デッキ一覧 ----
  function openList() {
    renderList();
    $('decks').hidden = false;
  }

  function smallButton(label, onClick, cls = 'small-button') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  /** デッキの一覧（ロビーの「デッキ構築」と、待機室から開くデッキ一覧の画面の両方） */
  function renderList() {
    for (const ul of document.querySelectorAll('[data-decks-list]')) fillList(ul);
  }

  function fillList(ul) {
    ul.innerHTML = '';
    if (!decks.length) {
      const li = document.createElement('li');
      li.className = 'deck-row deck-row--empty';
      li.textContent = 'まだデッキがありません。「新しいデッキ」か「サンプルデッキから作る」で作れます。';
      ul.appendChild(li);
    }
    for (const d of decks) {
      const { total, problems } = check(d);
      const li = document.createElement('li');
      li.className = 'deck-row';
      if (d.fp) li.appendChild(SM.Cards.el(d.fp, { size: 'mini', cls: 'deck-row__fp' }));
      else {
        const none = document.createElement('div');
        none.className = 'deck-row__fp deck-row__fp--none';
        none.textContent = 'フルパワー未選択';
        li.appendChild(none);
      }
      const info = document.createElement('div');
      info.className = 'deck-row__info';
      const name = document.createElement('div');
      name.className = 'deck-row__name';
      // 自分のデッキの名前は中国語の表示でも訳さない（サンプルデッキの名前は訳す。sm_i18n.js の data-i18n-names）
      name.dataset.i18nNames = '';
      name.textContent = d.name;
      const sub = document.createElement('div');
      sub.className = 'deck-row__sub';
      sub.textContent = `${total}枚 / フルパワー: ${d.fp ? BY_ID.get(d.fp).name : 'なし'}`;
      const st = document.createElement('div');
      st.className = `deck-row__status ${problems.length ? 'is-ng' : 'is-ok'}`;
      st.textContent = problems.length ? `推奨ルールに合いません: ${problems.join(' / ')}` : '推奨ルールOK';
      const acts = document.createElement('div');
      acts.className = 'deck-row__actions';
      acts.append(
        smallButton('編集', () => openEdit(copyDeck(d))),
        smallButton('複製', () => duplicate(d)),
        smallButton('書き出す', () => openText('export', d)),
        smallButton('削除', () => remove(d)),
      );
      info.append(name, sub, st, acts);
      li.appendChild(info);
      ul.appendChild(li);
    }
  }

  function duplicate(d) {
    const c = copyDeck(d);
    c.id = newId();
    c.name = cleanName(`${d.name}のコピー`);
    decks.splice(decks.indexOf(d) + 1, 0, c);
    persist();
    renderList();
  }

  function remove(d) {
    if (!window.confirm(SM.I18n.t(`デッキ「${d.name}」を削除しますか？`))) return;
    decks = decks.filter((x) => x !== d);
    persist();
    renderList();
  }

  // ---- デッキ編集 ----
  let edit = null;   // { deck: 編集中のコピー, dirty }

  /** デッキ編集を開く。msg は上に出しておく知らせ（読み込めなかった行など） */
  function openEdit(deck, msg = '') {
    edit = { deck, dirty: false };
    $('deck-edit-msg').textContent = msg;
    $('deck-edit-msg').hidden = !msg;
    $('deck-edit-name').value = deck.name;
    $('deck-edit-filter').value = '';
    $('deck-edit-only').checked = totalOf(deck) > 0;
    renderGrid();
    renderSummary();
    $('deck-edit').hidden = false;
    $('deck-edit-grid').scrollTop = 0;
  }

  function closeEdit() {
    $('deck-edit').hidden = true;
    $('deck-fp').hidden = true;
    edit = null;
  }

  function saveEdit() {
    if (!edit) return;
    const d = copyDeck(edit.deck);
    d.name = cleanName($('deck-edit-name').value);
    const i = decks.findIndex((x) => x.id === d.id);
    if (i >= 0) decks[i] = d;
    else decks.push(d);
    persist();
    closeEdit();
    renderList();
    toast(`デッキ「${d.name}」を保存しました`);
  }

  function cancelEdit() {
    if (edit && edit.dirty && !window.confirm(SM.I18n.t('変更を保存せずに閉じますか？'))) return;
    closeEdit();
  }

  /** カードの枚数を変える（0〜上限。合計も上限まで） */
  function setCount(c, n) {
    if (!edit) return;
    const d = edit.deck;
    const cur = d.counts[c.id] || 0;
    const room = TOTAL_MAX - (totalOf(d) - cur);
    const v = Math.max(0, Math.min(copyMax(c), room, n));
    if (v === cur) return;
    if (v) d.counts[c.id] = v;
    else delete d.counts[c.id];
    edit.dirty = true;
    repaintGrid();
    renderSummary();
  }

  // デッキ編集の並び: 推奨ルールで使用不可のカード（《おばさん》とCカード）は最後にまとめる
  const GRID_CARDS = [...EDIT_CARDS.filter((c) => !isBanned(c)), ...EDIT_CARDS.filter((c) => isBanned(c))];

  // 「使用不可カードを表示しない」（2026-12-27 ユーザー指定）。カードの一覧とフルパワーを選ぶ画面で同じ設定を使い、ブラウザに覚える
  const hideBanned = () => SM.Net.store.get(HIDE_BANNED_KEY) === '1';
  const hideBoxes = () => [$('deck-edit-hide-banned'), $('deck-fp-hide-banned')];
  const syncHideBoxes = () => { for (const b of hideBoxes()) b.checked = hideBanned(); };

  function renderGrid() {
    const grid = $('deck-edit-grid');
    grid.innerHTML = '';
    const q = norm($('deck-edit-filter').value);
    const only = $('deck-edit-only').checked;
    const hide = hideBanned();
    let hidden = 0;
    for (const c of GRID_CARDS) {
      if (only && !edit.deck.counts[c.id]) continue;
      // 中国語の表示では中国語の名前でも探せる。名前のルビ（《世界》の「ザ・ワールド」など）でも探せる
      if (q && !norm(c.name).includes(q) && !norm(c.ruby || '').includes(q) && !norm(SM.I18n.card(c).name).includes(q)) continue;
      // まだ解放していないCカードと「削除されたカード」は出さない（前から入っている分は、減らせるように出す）
      if (cantAdd(c) && !edit.deck.counts[c.id]) continue;
      // 「使用不可カードを表示しない」の時も、デッキに入っている分は減らせるように出す
      if (hide && isBanned(c) && !edit.deck.counts[c.id]) { hidden++; continue; }
      grid.appendChild(gridItem(c));
    }
    if (!grid.childNodes.length) {
      const p = document.createElement('p');
      p.className = 'deck-edit__empty';
      p.textContent = only && !q ? 'まだカードを入れていません。「入れたカードだけ」を外すと、すべてのカードから選べます。'
        : hidden ? '見つかりません（使用不可カードは表示していません）' : '見つかりません';
      grid.appendChild(p);
    }
    repaintGrid();
  }

  function gridItem(c) {
    const box = document.createElement('div');
    box.className = 'card-count deck-card';
    box.dataset.cid = c.id;
    box.appendChild(SM.Cards.el(c.id, { size: 'mini', onClick: () => detail(c) }));
    // 推奨ルールで使用不可のカード・枚数が3枚より少ないカード（NAME_LIMITS。1枚まで）の印
    if (isBanned(c) || (c !== RANDOM && sameNameMax(c.name) < SAME_NAME_MAX)) {
      const tag = document.createElement('span');
      tag.className = `deck-card__tag${isBanned(c) ? '' : ' is-limit'}`;
      tag.textContent = isLockedC(c) ? '🔒 未解放' : isBanned(c) ? '使用不可' : `${sameNameMax(c.name)}枚まで`;
      box.appendChild(tag);
    }
    const ctrl = document.createElement('div');
    ctrl.className = 'deck-card__ctrl';
    const minus = smallButton('−', () => setCount(c, (edit.deck.counts[c.id] || 0) - 1), 'deck-card__step');
    minus.dataset.step = '-1';
    const num = document.createElement('span');
    num.className = 'card-count__n';
    const plus = smallButton('＋', () => setCount(c, (edit.deck.counts[c.id] || 0) + 1), 'deck-card__step');
    plus.dataset.step = '1';
    ctrl.append(minus, num, plus);
    box.appendChild(ctrl);
    return box;
  }

  /** 一覧の枚数・色だけを描き直す（並びは変えないので、押している途中にカードが動かない） */
  function repaintGrid() {
    if (!edit) return;
    const d = edit.deck;
    const full = totalOf(d) >= TOTAL_MAX;
    for (const box of $('deck-edit-grid').querySelectorAll('.deck-card')) {
      const c = BY_ID.get(box.dataset.cid);
      const n = d.counts[c.id] || 0;
      box.classList.toggle('is-zero', n === 0);
      box.classList.toggle('is-over', isOver(d, c));
      box.querySelector('.card-count__n').textContent = `${n}枚`;
      box.querySelector('[data-step="-1"]').disabled = n <= 0;
      box.querySelector('[data-step="1"]').disabled = n >= copyMax(c) || full || cantAdd(c);
    }
  }

  function renderSummary() {
    const d = edit.deck;
    const { total, problems } = check(d);
    const by = { event: 0, power: 0, happening: 0, quest: 0 };
    for (const c of CARDS) {
      const n = d.counts[c.id] || 0;
      if (c.typeKey === 'event') by.event += n;
      else if (c.typeKey === 'power') by.power += n;
      else if (c.typeKey === 'quest') by.quest += n;
      else by.happening += n;
    }
    const random = d.counts[RANDOM.id] || 0;
    const deleted = d.counts[DELETED.id] || 0;
    $('deck-edit-total').textContent = `${total}枚`;
    // 後ろに付ける「・クエスト3」などは別の文字の塊にする（中国語の表示で、それぞれを型で訳せるように）
    const types = $('deck-edit-types');
    types.textContent = `イベント${by.event}・パワー${by.power}・ハプニング${by.happening}`;
    for (const [label, n] of [['クエスト', by.quest], ['ランダム', random], ['削除されたカード', deleted]]) {
      if (!n) continue;
      const span = document.createElement('span');
      span.textContent = `・${label}${n}`;
      types.appendChild(span);
    }
    const st = $('deck-edit-check');
    st.className = `deck-edit__check ${problems.length ? 'is-ng' : 'is-ok'}`;
    st.textContent = problems.length ? `推奨ルールに合いません: ${problems.join(' / ')}` : '推奨ルールOK';
    const fp = $('deck-edit-fp');
    fp.innerHTML = '';
    if (d.fp) {
      fp.appendChild(SM.Cards.el(d.fp, { size: 'tiny', detail: false }));
      fp.append(`フルパワー: ${BY_ID.get(d.fp).name}`);
    } else fp.textContent = 'フルパワーを選ぶ';
    fp.classList.toggle('is-none', !d.fp);
    $('deck-edit-zero').disabled = total === 0;
  }

  /** カード（テキスト付き）を大きく出し、その下の −・＋ で枚数を変える */
  function detail(c) {
    const box = document.createElement('div');
    box.className = 'card-count-edit';
    const show = () => {
      box.innerHTML = '';
      if (!edit) return;
      const n = edit.deck.counts[c.id] || 0;
      const minus = smallButton('−', () => { setCount(c, n - 1); show(); }, 'card-count-edit__step');
      minus.disabled = n <= 0;
      const num = document.createElement('span');
      num.className = 'card-count-edit__n';
      num.textContent = `${n}枚`;
      const plus = smallButton('＋', () => { setCount(c, n + 1); show(); }, 'card-count-edit__step');
      plus.disabled = n >= copyMax(c) || totalOf(edit.deck) >= TOTAL_MAX || cantAdd(c);
      const note = document.createElement('div');
      note.className = `card-count-edit__def${isOver(edit.deck, c) ? ' is-over' : ''}`;
      note.textContent = limitText(c);
      box.append(minus, num, plus, note);
    };
    show();
    SM.Cards.showDetail(c.id, { extra: box });
  }

  // ---- フルパワーを選ぶ ----
  // 並びはデッキ編集と同じく、推奨ルールで使用不可のフルパワー（Cフルパワー・《ネクロノミコン》・超・フルパワー）を最後にまとめる
  const FP_GRID = [...FULLS.filter((c) => !isBannedFp(c)), ...FULLS.filter((c) => isBannedFp(c))];

  function openFp() {
    renderFp();
    $('deck-fp').hidden = false;
  }

  function renderFp() {
    const grid = $('deck-fp-grid');
    grid.innerHTML = '';
    const hide = hideBanned();
    for (const c of FP_GRID) {
      // まだ解放していないCフルパワーは出さない（今のフルパワーなら出す）
      if (isLockedC(c) && !(edit && edit.deck.fp === c.id)) continue;
      if (hide && isBannedFp(c) && !(edit && edit.deck.fp === c.id)) continue;
      const el = SM.Cards.el(c.id, {
        size: 'mini',
        cls: edit && edit.deck.fp === c.id ? 'is-current' : '',
        onClick: () => SM.Cards.showDetail(c.id, { extra: fpNote(c), actions: [{ label: 'これに決める', onClick: () => chooseFp(c.id) }] }),
      });
      if (isBannedFp(c)) {
        // Cフルパワー・《ネクロノミコン》・超・フルパワーは推奨ルールでは使えない（制限なしの部屋だけ）
        const box = document.createElement('div');
        box.className = 'card-count deck-card';
        box.appendChild(el);
        const tag = document.createElement('span');
        tag.className = 'deck-card__tag';
        tag.textContent = '使用不可';
        box.appendChild(tag);
        grid.appendChild(box);
      } else grid.appendChild(el);
    }
  }

  /** フルパワーの詳細の下に出す、推奨ルールで使えない時の知らせ（使えるものは null） */
  function fpNote(c) {
    const text = fpLimitText(c);
    if (!text) return null;
    const box = document.createElement('div');
    box.className = 'card-count-edit';
    const note = document.createElement('div');
    note.className = 'card-count-edit__def is-over';
    note.textContent = text;
    box.appendChild(note);
    return box;
  }

  function chooseFp(cid) {
    if (!edit) return;
    edit.deck.fp = cid;
    edit.dirty = true;
    $('deck-fp').hidden = true;
    renderSummary();
  }

  // ---- テキストで書き出す・読み込む ----
  let textMode = null;   // 'export' | 'import'

  function openText(mode, d) {
    textMode = mode;
    const area = $('deck-text-area');
    if (mode === 'export' || mode === 'view') {
      // view はサンプルデッキの中身を見る時
      $('deck-text-title').textContent = mode === 'view' ? `「${d.name}」の中身` : `デッキ「${d.name}」を書き出す`;
      $('deck-text-note').textContent = mode === 'view'
        ? 'サンプルデッキの中身です。デッキ構築の「サンプルデッキから作る」で、これを元に自分のデッキを作れます。'
        : 'このテキストを送ると、受け取った人は「読み込む」で同じデッキを作れます。';
      area.value = toText(d);
      area.readOnly = true;
      $('deck-text-ok').textContent = 'コピーする';
    } else {
      $('deck-text-title').textContent = 'デッキを読み込む';
      $('deck-text-note').textContent = '書き出したデッキのテキストを貼り付けてください（「カード名 ×枚数」を1行ずつ）。';
      area.value = '';
      area.readOnly = false;
      $('deck-text-ok').textContent = '読み込む';
    }
    $('deck-text').hidden = false;
  }

  function copyText() {
    const area = $('deck-text-area');
    const fallback = () => {
      area.focus();
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      toast(ok ? 'コピーしました' : 'テキストを選んでコピーしてください');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(area.value).then(() => toast('コピーしました'), fallback);
    else fallback();
  }

  function importText() {
    const { deck, unknown, locked } = fromText($('deck-text-area').value);
    if (!totalOf(deck) && !deck.fp) {
      toast(locked.length ? 'まだ解放していないCカードだけのデッキは読み込めません' : 'デッキのテキストが読み取れませんでした');
      return;
    }
    $('deck-text').hidden = true;
    const msgs = [];
    if (unknown.length) msgs.push(`読み込めなかった行（${unknown.length}行）: ${unknown.join('、')}`);
    if (locked.length) msgs.push(`まだ解放していないCカードは入れませんでした: ${locked.map((n) => `《${n}》`).join('')}`);
    openEdit(deck, msgs.length ? msgs.join(' / ') : '読み込みました。確かめて「保存」を押してください。');
    edit.dirty = true;
  }

  /** 対局が始まった時など: 開いている画面を閉じる（編集中の変更は保存しておく） */
  function close() {
    if (edit && edit.dirty) saveEdit();
    closeEdit();
    $('decks').hidden = true;
    $('deck-text').hidden = true;
    $('cpu-deck').hidden = true;
  }

  function init() {
    SM.Cards.register(RANDOM);
    SM.Cards.register(DELETED);
    load();
    $('decks-close').addEventListener('click', () => { $('decks').hidden = true; });
    $('decks').addEventListener('click', (e) => { if (e.target.id === 'decks') $('decks').hidden = true; });
    // 新しいデッキ・サンプルデッキから作る・読み込む（ロビーの「デッキ構築」とデッキ一覧の画面の両方のボタン）
    const acts = {
      // 既定の名前は表示の言語で（入力欄の値は画面の置き換えでは訳されない）
      new: () => openEdit({ id: newId(), name: SM.I18n.t('新しいデッキ'), fp: null, counts: {} }),
      'new-sample': openSamplePicker,
      import: () => openText('import'),
    };
    for (const b of document.querySelectorAll('[data-deck-act]')) b.addEventListener('click', () => acts[b.dataset.deckAct]());
    $('sample-picker-close').addEventListener('click', () => { $('sample-picker').hidden = true; });
    $('sample-picker').addEventListener('click', (e) => { if (e.target.id === 'sample-picker') $('sample-picker').hidden = true; });
    cpuSrc = srcTabs(CPU_PICK_KEY, renderCpuDeck);
    $('cpu-deck-src').appendChild(cpuSrc);
    $('cpu-deck-close').addEventListener('click', () => { $('cpu-deck').hidden = true; });
    $('cpu-deck').addEventListener('click', (e) => { if (e.target.id === 'cpu-deck') $('cpu-deck').hidden = true; });
    $('deck-edit-save').addEventListener('click', saveEdit);
    $('deck-edit-cancel').addEventListener('click', cancelEdit);
    $('deck-edit-name').addEventListener('input', () => { if (edit) edit.dirty = true; });
    $('deck-edit-filter').addEventListener('input', renderGrid);
    $('deck-edit-only').addEventListener('change', renderGrid);
    syncHideBoxes();
    for (const b of hideBoxes()) {
      b.addEventListener('change', () => {
        SM.Net.store.set(HIDE_BANNED_KEY, b.checked ? '1' : '0');
        syncHideBoxes();
        if (!edit) return;
        renderGrid();
        if (!$('deck-fp').hidden) renderFp();
      });
    }
    $('deck-edit-fp').addEventListener('click', openFp);
    $('deck-edit-zero').addEventListener('click', () => {
      if (!edit || !window.confirm(SM.I18n.t('デッキのカードをすべて0枚にしますか？'))) return;
      edit.deck.counts = {};
      edit.dirty = true;
      $('deck-edit-only').checked = false;
      renderGrid();
      renderSummary();
    });
    $('deck-fp-close').addEventListener('click', () => { $('deck-fp').hidden = true; });
    $('deck-fp').addEventListener('click', (e) => { if (e.target.id === 'deck-fp') $('deck-fp').hidden = true; });
    $('deck-text-cancel').addEventListener('click', () => { $('deck-text').hidden = true; });
    $('deck-text').addEventListener('click', (e) => { if (e.target.id === 'deck-text') $('deck-text').hidden = true; });
    $('deck-text-ok').addEventListener('click', () => (textMode === 'import' ? importText() : copyText()));
    renderList();
  }

  SM.Decks = {
    init, openList, renderList, close, check, toServer, toText, fromText, openCpuDeck,
    list: () => decks.slice(),
    onChange: (f) => listeners.push(f),
    // サンプルデッキと、デッキを選ぶ欄（保存キーごと）の「自分のデッキ」「サンプルデッキ」の切り替え・選んでいるデッキ
    samples: () => SAMPLES.slice(), listIn, byId, pickedIn, setPickedIn, srcIn, srcTabs,
    /** 待機室のデッキを選ぶ欄の保存キー */
    ROOM_KEY: PICK_KEY,
    /** デッキの中身をテキストで見せる（サンプルデッキの「中身を見る」） */
    view: (d) => openText('view', d),
  };
})();
