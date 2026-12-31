// 画面遷移とサーバーメッセージの振り分け
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const state = { room: null, game: null };
  let leavingUntil = 0;    // 退出を送った直後に届く途中の卓の情報は無視する
  let logGame = null;      // ログに出している対局（部屋コードと、その部屋で何回目の対局か）

  function show(id) {
    const prev = document.querySelector('.screen.active');
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    // 画面が変わった時は一番上から見せる（前の画面でスクロールした位置のままだと、見出しが隠れて始まる）。
    // 同じ画面のままの時（待機室・フルパワー選択に部屋情報が届くたび）は、見ている位置を動かさない
    if (!prev || prev.id !== id) window.scrollTo(0, 0);
    SM.Audio.onScreen(id);
    // 対局の画面を離れたら、出ている演出をやめる（待たせていた結果の画面も出さない）
    if (id !== 'screen-game') { SM.FxWin.cancel(); SM.FxCore.clear(); }
    // 《バイリンガル》で言語を入れ替えていたら、対局の画面を離れた時に戻す
    if (id !== 'screen-game') SM.I18n.syncBilingual(false);
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  }

  // 点数の表示: カスタムモードの青天井で大きくなった時（1億以上）は、上の2つの単位までで出す（例: 527兆7655億）
  const UNITS_JA = ['', '万', '億', '兆', '京', '垓', '𥝱', '穣', '溝', '澗', '正', '載', '極', '恒河沙', '阿僧祇', '那由他', '不可思議', '無量大数'];
  // 中国語（繁體字）の表示では繁體字の単位
  const UNITS_ZH = ['', '萬', '億', '兆', '京', '垓', '秭', '穰', '溝', '澗', '正', '載', '極', '恆河沙', '阿僧祇', '那由他', '不可思議', '無量大數'];
  function points(n) {
    const UNITS = SM.I18n.zh ? UNITS_ZH : UNITS_JA;
    const v = Number(n);
    if (!Number.isFinite(v) || Math.abs(v) < 1e8) return String(n);
    const a = Math.abs(v);
    let u = Math.floor(Math.log10(a) / 4);
    if (a / 10 ** (4 * u) >= 1e4) u++;
    if (u >= UNITS.length) return v.toExponential(3);
    const unit = 10 ** (4 * u);
    const head = Math.floor(a / unit);
    const rest = Math.floor((a - head * unit) / (unit / 1e4));
    return `${v < 0 ? '-' : ''}${head}${UNITS[u]}${rest ? `${rest}${UNITS[u - 1]}` : ''}`;
  }

  function seatName(s) {
    const seat = state.room && state.room.seats[s];
    return seat ? seat.name : `P${s + 1}`;
  }

  function seatIcon(s) {
    const seat = state.room && state.room.seats[s];
    return seat ? seat.icon : null;
  }

  const STATUS = {
    connecting: '接続中…', open: '', closed: 'サーバーとの接続が切れました。再接続しています…',
    replaced: '別のタブで開かれたため、この画面は切断されました。', file: 'このページはサーバー経由で開いてください（ファイル直接では対戦できません）。',
  };

  /** ミッションの条件を終局を待たずに満たした対局中か（「退出」を点滅させ、押すとやめても成功になることを知らせる） */
  const missionAchieved = (room) => Boolean(room && room.mission && room.mission.achieved && (room.state === 'playing' || room.state === 'result'));

  /** 画面の色（部屋情報の mission.theme があれば body の data-theme。CSS の body[data-theme="…"]。部屋を出たら元に戻す） */
  function applyTheme(room) {
    const theme = room && room.mission && room.mission.theme;
    if (theme) document.body.dataset.theme = theme;
    else delete document.body.dataset.theme;
  }

  /**
   * 中国語の表示でも訳さない名前: 人のプレイヤー名と、その人が選んだデッキの名前（サンプルデッキの名前は辞書で訳す）。
   * CPU の名前（ミッションのネームドCPUなど）は辞書で訳すので入れない
   */
  function protectNames(room) {
    const samples = new Set(SM.Decks.samples().map((d) => d.name));
    const list = [];
    for (const s of room.seats || []) {
      if (!s) continue;
      if (s.kind !== 'cpu') list.push(s.name);
      // CPUの席でも、ホストが選んだデッキの名前は人が付けたもの（既定の山札とミッションのCPUのデッキには deck.cpu が付く）
      if (s.deck && !s.deck.cpu && !samples.has(s.deck.name)) list.push(s.deck.name);
    }
    SM.I18n.setNames('room', list);
  }

  function onRoom(m) {
    if (performance.now() < leavingUntil) return;
    const room = m.room;
    // ミッション・デイリーミッションの部屋は待機室を通さずにすぐ始まる（作った直後の待機中の知らせは見せない）
    if ((room.mission || room.daily || room.endless) && room.state === 'waiting') return;
    state.room = room;
    protectNames(room);
    // 《バイリンガル》の間は別の言語の画面にする（卓の情報を描く前に入れ替える。対局の画面でなければ元の言語に戻す）
    SM.I18n.syncBilingual(Boolean(m.game && m.game.bilingual));
    applyTheme(room);
    document.querySelectorAll('[data-exit]').forEach((b) => b.classList.toggle('is-blink', missionAchieved(room)));
    // ミッション中はミッションの曲を流す（2回戦は部屋情報の mission.bgm）
    SM.Audio.setTrack(room.mission ? room.mission.bgm || SM.Missions.bgmOf(room.mission.id) : null);
    if (room.error) toast(`エラーで対局が終了しました: ${room.error}`);
    if (room.state !== 'waiting') {
      SM.Deck.close();
      SM.Decks.close();
      // 新しく対局を始めたら前の対局のログを消す（同じ対局に入り直した時は残す）
      const key = `${room.code}:${room.gameNo}`;
      if (key !== logGame) {
        SM.Log.clear();
        // 前の対局で答えた問い合わせの番号を覚えたままだと、新しい対局の問い合わせを答え済みと取り違えることがある
        SM.Prompt.reset();
        SM.Input.reset();
        logGame = key;
      }
    }
    if (room.state === 'waiting') {
      SM.Result.hideRound();
      SM.Prompt.hide();
      SM.Monty.update(null);
      SM.Lobby.renderRoom(room);
      show('screen-room');
      return;
    }
    // ミッションの次の対局に進むかを聞く暗転した画面（BGMは止まる）
    if (room.state === 'interlude') {
      SM.Result.hideRound();
      SM.Prompt.hide();
      SM.Monty.update(null);
      SM.Cards.hideDetail();
      SM.Missions.showInterlude(room);
      show('screen-interlude');
      return;
    }
    // エンドレスモードの局の間（「追加」「削除」）
    if (room.state === 'shop') {
      SM.Result.hideRound();
      SM.Prompt.hide();
      SM.Monty.update(null);
      SM.Endless.showShop(room);
      show('screen-shop');
      return;
    }
    if (room.state === 'finished') {
      SM.Result.hideRound();
      SM.Prompt.hide();
      SM.Monty.update(null);
      SM.Result.showFinal(room, m.ranking || [], m.scores);
      show('screen-final');
      SM.Missions.clearScene(room);
      return;
    }
    if (m.pregame) {
      SM.Prompt.showPregame(m.pregame, room);
      show('screen-pregame');
      return;
    }
    // エンドレスモード: 局の初めに、新しく補充したCPUの「〇〇参戦！」
    if (room.endless && room.endless.cutin) {
      SM.Result.hideRound();
      SM.Prompt.hide();
      SM.Endless.showCutin(room);
      show('screen-cutin');
      return;
    }
    // 対局の初めの演出（チュートリアルでは出さない）
    if (m.intro && !(SM.Tutorial && SM.Tutorial.active())) {
      SM.Intro.show(m.intro, room);
      show('screen-intro');
      return;
    }
    show('screen-game');
    if (m.game) {
      state.game = m.game;
      // 《夜雀「真夜中のコーラスマスター」》: この局の間だけ流す曲
      SM.Audio.setSpecial(m.game.bgm || null);
      SM.Input.update(m.game);
      SM.Table.render(m.game, room);
      SM.Table.showEvents(m.game, m.events);
      SM.Prompt.update(m.game.prompt, m.game.timeLeft);
      SM.Monty.update(m.game);
    }
    if (room.state === 'result' && m.result) {
      // 和了の演出の間は、終わってから結果の画面を出す（同じ知らせが何度届いても、最後に届いたものを1回だけ）
      const showResult = () => SM.Result.showRound(room, m.game, m.result);
      if (SM.FxWin.playing()) SM.FxWin.after(showResult);
      else showResult();
      // 和了の結果を見ている間はBGMを止めておく（途中から入り直した時も）
      if (m.result.result && m.result.result.type === 'agari') SM.Audio.holdBgm(true);
    } else SM.Result.hideRound();
  }

  // 途中退出: 確認してから部屋を出る。席はCPUが引き継ぎ、部屋コードを入れ直すと戻れる
  function askExit() {
    const code = state.room ? state.room.code : '';
    // チュートリアル中の「退出」は、練習をやめる確認にする
    const tut = Boolean(SM.Tutorial && SM.Tutorial.active());
    const mission = Boolean(state.room && state.room.mission);
    // デイリーミッション: その日1回目の挑戦は、途中でやめても1回目（記録は途中退出）
    const daily = Boolean(state.room && state.room.daily);
    const endless = Boolean(state.room && state.room.endless);
    $('exit-box').querySelector('.result-title').textContent = tut ? 'チュートリアルをやめますか？'
      : mission ? 'ミッションをやめますか？' : daily ? 'デイリーミッションをやめますか？' : endless ? 'エンドレスモードをやめますか？' : '対局から退出しますか？';
    $('exit-ok').textContent = tut || mission || daily || endless ? 'やめる' : '退出する';
    $('exit-text').textContent = endless
      ? '局の途中でやめると、この局の始めから続きになります（ミッションタブの「エンドレス」から続きを遊べます）。局の間の画面の「中断する」なら、その所から続けられます。'
      : tut
      ? '練習はロビーの「ガイド」から、何度でもやり直せます。'
      : missionAchieved(state.room) ? 'ミッションの条件はもう満たしています。ここでやめても、このミッションは成功になります（今の順位と点数で結果の画面に移ります）。'
      : mission ? '途中でやめると、このミッションは失敗になります（挑戦した回数には数えます）。'
        : daily ? (SM.Missions.isFirstDaily(state.room)
          ? '今日1回目の挑戦は、途中でやめても1回目として扱い、今日の記録は「途中退出」になります（このあと挑戦しても記録されません）。'
          : '2回目以降の挑戦なので、やめても今日の記録は変わりません。')
          : `退出した席はCPUが最後まで代わりに打ちます。同じブラウザで部屋コード「${code}」を入力すると、途中から戻れます。`;
    $('exit-box').hidden = false;
  }

  function doExit() {
    if (SM.Tutorial && SM.Tutorial.active()) {
      $('exit-box').hidden = true;
      SM.Tutorial.stop();
      return;
    }
    const daily = Boolean(state.room && state.room.daily);
    const endless = Boolean(state.room && state.room.endless);
    const mission = Boolean(state.room && state.room.mission) || daily || endless;
    const code = state.room && !mission ? state.room.code : '';
    const achieved = missionAchieved(state.room);
    $('exit-box').hidden = true;
    SM.Cards.hideDetail();
    SM.Deck.close();
    SM.Decks.close();
    SM.Prompt.hide();
    SM.Monty.update(null);
    SM.Result.hideRound();
    $('pile-box').hidden = true;
    $('dora-box').hidden = true;
    $('card-play').hidden = true;
    // 条件を満たしたミッション: サーバーが対局を止めて成功にし、終局画面（終局した部屋の知らせ）を送ってくる
    if (achieved) {
      SM.Net.send({ type: 'quitMission' });
      return;
    }
    if (code) $('join-code').value = code;
    SM.Net.send({ type: 'leaveRoom' });
    leavingUntil = performance.now() + 3000;
    state.room = null;
    state.game = null;
    SM.Audio.setTrack(null);
    applyTheme(null);
    show('screen-lobby');
    if (mission) {
      SM.Lobby.showTab('missions');
      if (endless) SM.Endless.showMTab('endless');
      toast(daily ? 'デイリーミッションをやめました' : endless ? 'エンドレスモードをやめました（この局の始めから続きを遊べます）' : 'ミッションをやめました');
    } else toast(code ? `対局から退出しました（部屋コード ${code} で戻れます）` : '対局から退出しました');
  }

  // 更新のお知らせ（2026-11-16）: 前に開いた時の版（SEEN_KEY）と今の版（ロビーの ver 表示）が違えば、今の版の更新履歴だけ
  // （更新履歴の一番上の版の項目。間の版は出さない）を出す。初めて開いた人（覚えている版が無い）には出さない。開いたら今の版を覚える
  const SEEN_KEY = 'super_mahjong_seen_version';
  function showUpdate() {
    const label = document.querySelector('.version-label');
    const ver = label ? label.textContent.trim() : '';
    if (!ver) return;
    const seen = SM.Net.store.get(SEEN_KEY);
    SM.Net.store.set(SEEN_KEY, ver);
    if (!seen || seen === ver) return;
    const head = document.querySelector('.version-history h3');
    const list = head && head.nextElementSibling;
    if (!list || head.textContent.trim() !== ver) return;
    const ul = $('update-list');
    ul.innerHTML = '';
    // 更新履歴の項目をそのまま写す（中国語の表示なら、もう訳した文）
    for (const li of list.querySelectorAll(':scope > li')) ul.appendChild(li.cloneNode(true));
    $('update-title').textContent = `更新のお知らせ（${ver}）`;
    $('update-box').hidden = false;
  }

  function init() {
    SM.Tiles.probeImages(() => SM.Table.rerender(true));
    SM.Tiles.initHighlight();
    SM.Cards.init();
    SM.Icons.init();
    SM.Audio.init();
    SM.Deck.init();
    SM.Decks.init();
    SM.Achievements.init();
    SM.Missions.init();
    SM.Endless.init();
    SM.Ranking.init();
    SM.CardList.init();
    SM.Lobby.init();
    SM.Backup.init();
    SM.Input.init();
    SM.FxCore.init();
    SM.FxWin.init();
    SM.Prompt.init();
    SM.Monty.init();
    SM.Log.init();
    SM.Result.init();
    SM.Tutorial.init();
    // 《バイリンガル》で言語が入れ替わった時: 表示の言語の文を自分で作っている所を描き直す
    SM.I18n.onSwitch((roots) => {
      SM.Cards.relang(roots);
      SM.Table.relang();
      SM.Monty.update(state.game);
    });
    $('pile-box').addEventListener('click', (e) => { if (e.target.id === 'pile-box' || e.target.id === 'pile-close') $('pile-box').hidden = true; });
    $('dora-box').addEventListener('click', (e) => { if (e.target.id === 'dora-box' || e.target.id === 'dora-close') $('dora-box').hidden = true; });
    document.querySelectorAll('[data-exit]').forEach((b) => b.addEventListener('click', askExit));
    $('exit-ok').addEventListener('click', doExit);
    $('exit-cancel').addEventListener('click', () => { $('exit-box').hidden = true; });
    $('exit-box').addEventListener('click', (e) => { if (e.target.id === 'exit-box') $('exit-box').hidden = true; });
    $('update-ok').addEventListener('click', () => { $('update-box').hidden = true; });
    $('update-box').addEventListener('click', (e) => { if (e.target.id === 'update-box') $('update-box').hidden = true; });
    showUpdate();

    SM.Net.onStatus((s) => {
      const bar = $('status-bar');
      bar.textContent = STATUS[s] || '';
      bar.hidden = !STATUS[s];
    });
    SM.Net.on('lobby', () => { leavingUntil = 0; SM.Audio.setTrack(null); applyTheme(null); show('screen-lobby'); });
    SM.Net.on('room', onRoom);
    // 実績の達成・累計の記録（サーバーが判定して、その人にだけ送ってくる）
    SM.Net.on('achievements', (m) => SM.Achievements.apply(m.list));
    SM.Net.on('error', (m) => { toast(m.message); SM.Input.onRejected(); });
    SM.Net.on('kicked', () => { toast('部屋から退出させられました'); show('screen-lobby'); });
    // サーバーが付けた既定の名前（名無し）は、表示の言語の既定の名前にして見せる（入力欄の値は画面の置き換えでは訳されない）
    SM.Net.on('welcome', (m) => {
      if ($('lobby-name').value) return;
      $('lobby-name').value = m.name === '名無し' ? SM.I18n.t(m.name) : m.name;
      if (m.name !== '名無し') SM.I18n.setNames('me', [m.name]);
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) SM.Net.reconnectNow(); });

    SM.Net.connect();
  }

  SM.Main = { toast, show, seatName, seatIcon, state, askExit, points };
  document.addEventListener('DOMContentLoaded', init);
})();
