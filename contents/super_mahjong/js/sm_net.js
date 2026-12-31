// WebSocket 接続。切れたら自動で再接続し、保存済みトークンで席に復帰する
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const TOKEN_KEY = 'super_mahjong_token';
  const NAME_KEY = 'super_mahjong_name';
  // プレイヤーID（ランキングで同じ人を見分ける。サーバーが作って welcome で渡す。他の人には送られない）
  const PID_KEY = 'super_mahjong_pid';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* 保存できない環境 */ } },
  };

  function serverUrl() {
    const q = new URLSearchParams(location.search).get('server');
    if (q) return q;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/super-mahjong/ws`;
  }

  /** サーバーの HTTP の受け口（/super-mahjong/<name>。保存データのバックアップ） */
  function httpUrl(name) {
    const u = new URL(serverUrl());
    return `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}/super-mahjong/${name}`;
  }

  const handlers = {};
  let ws = null;
  let queue = []; // 接続前に送ろうとしたメッセージ（接続後に送る）
  let retry = 0;
  let statusCb = () => {};
  // ローカルモード（チュートリアル）: 送るものはサーバーではなく local に渡し、サーバーからの卓の情報は無視する（deliver で流したものだけ描く）
  let local = null;

  function connect() {
    if (location.protocol === 'file:') { statusCb('file'); return; }
    statusCb('connecting');
    ws = new WebSocket(serverUrl());
    ws.onopen = () => {
      retry = 0;
      statusCb('open');
      // lang: このプレイヤーの言語（サーバーが持つプレイヤーに見せる文（ミッションの2回戦の前の文）をその言語で送る）
      ws.send(JSON.stringify({ type: 'hello', token: store.get(TOKEN_KEY), name: getName(), icon: SM.Icons ? SM.Icons.mine() : null, pid: store.get(PID_KEY), lang: SM.I18n.baseLang }));
      const pending = queue;
      queue = [];
      for (const m of pending) ws.send(JSON.stringify(m));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'welcome') {
        store.set(TOKEN_KEY, m.token);
        if (m.pid) store.set(PID_KEY, m.pid);
      }
      if (local && m.type !== 'welcome') return;
      deliver(m);
    };
    ws.onclose = (e) => {
      ws = null;
      if (e.code === 4000) { statusCb('replaced'); return; } // 別タブで開き直した
      statusCb('closed');
      const wait = Math.min(10000, 500 * 2 ** retry++);
      setTimeout(connect, wait);
    };
  }

  /** 届いたメッセージを、種類ごとに登録した処理へ渡す（ローカルモードでは、チュートリアルが記録を流すのにも使う） */
  function deliver(m) { (handlers[m.type] || []).forEach((f) => f(m)); }

  function send(obj) {
    if (local) return Boolean(local(obj));
    if (ws && ws.readyState === 1) { ws.send(JSON.stringify(obj)); return true; }
    // 回答は古くなるので溜めない。ランキングは開いている時につながったら問い合わせ直し、登録はつながってから押し直してもらう。
    // 部屋の操作などは接続後に送る
    if (!['answer', 'ready', 'getRanking', 'submitRanking'].includes(obj.type)) queue.push(obj);
    return false;
  }

  function getName() { return store.get(NAME_KEY) || ''; }
  function setName(n) { store.set(NAME_KEY, n); send({ type: 'setName', name: n }); }
  function setIcon(id) { send({ type: 'setProfile', icon: id }); }

  SM.Net = {
    connect, send, deliver, getName, setName, setIcon, store, httpUrl,
    setLocal(fn) { local = fn || null; },
    on(type, f) { (handlers[type] = handlers[type] || []).push(f); },
    onStatus(f) { statusCb = f; },
    reconnectNow() { if (!ws) connect(); },
  };
})();
