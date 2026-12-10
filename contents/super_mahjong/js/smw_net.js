// スーパー麻雀wiki: サーバーとの接続（コメント・★評価・編集した解説）。
// ゲームと同じ WebSocket の入口に wikiHello でつなぐ（ゲームのプレイヤーとしては数えられず、同じブラウザのゲームのタブの接続も切らない）。
// 名前・アイコン・プレイヤーIDはゲームが覚えているもの。プレイヤーIDが無い人（ゲームを開いたことが無い人）は読むだけ。
// つながらない時も、カードの文・旧wikiの文などの元データだけで読める
(function () {
  const SM = window.SuperMahjong;
  const W = (SM.Wiki = SM.Wiki || {});
  const store = SM.Net.store;
  const PID_KEY = 'super_mahjong_pid';

  const handlers = {};
  let ws = null;
  let ready = false;
  let retry = 0;
  let registered = false;
  let queue = [];   // つながる前に頼んだ読み込み（つながったら送る）
  const statusCbs = [];

  function serverUrl() {
    const q = new URLSearchParams(location.search).get('server');
    if (q) return q;
    return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/super-mahjong/ws`;
  }
  const pid = () => { const v = store.get(PID_KEY); return v && /^[0-9a-f]{32}$/.test(v) ? v : null; };
  /** 自分のアイコン（ゲームで選んだもの。まだ決まっていなければ無し。ゲームのデータは書き換えない） */
  function myIcon() {
    if (!store.get('super_mahjong_icon') || !SM.Icons) return null;
    try { return SM.Icons.mine(); } catch { return null; }
  }
  const myName = () => (SM.Net.getName() || '名無し').slice(0, 12);
  const setStatus = (s) => { for (const f of statusCbs) f(s); };

  function connect() {
    if (location.protocol === 'file:') { setStatus('offline'); return; }
    setStatus('connecting');
    try { ws = new WebSocket(serverUrl()); } catch { ws = null; setStatus('closed'); return; }
    ws.onopen = () => {
      retry = 0;
      ws.send(JSON.stringify({ type: 'wikiHello', pid: pid(), name: myName(), icon: myIcon() }));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'wikiWelcome') {
        ready = true;
        registered = Boolean(m.registered);
        setStatus('open');
        const pending = queue;
        queue = [];
        for (const x of pending) ws.send(JSON.stringify(x));
      }
      for (const f of handlers[m.type] || []) f(m);
    };
    ws.onclose = () => {
      ws = null;
      ready = false;
      setStatus('closed');
      setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++));
    };
  }

  /** 読み込みを頼む（つながっていなければ、つながった時に送る。同じ種類の古い頼みは捨てる） */
  function request(m) {
    if (ready && ws) { ws.send(JSON.stringify(m)); return; }
    queue = queue.filter((x) => x.type !== m.type);
    queue.push(m);
  }
  /** 書き込みを送る（つながっていなければ送らずに false） */
  function send(m) {
    if (!ready || !ws) return false;
    const text = JSON.stringify(m);
    // サーバーが受け取る1メッセージの上限（8192バイト）を超えると接続ごと切られるので、送る前に確かめる
    if (new TextEncoder().encode(text).length > 8000) return null;
    ws.send(text);
    return true;
  }

  W.Net = {
    connect, request, send, pid, myName, myIcon,
    on: (type, f) => { (handlers[type] = handlers[type] || []).push(f); },
    onStatus: (f) => statusCbs.push(f),
    isOpen: () => ready,
    /** コメント・評価ができるか（ゲームを一度開いてプレイヤーIDがある） */
    registered: () => (ready ? registered : Boolean(pid())),
  };
})();
