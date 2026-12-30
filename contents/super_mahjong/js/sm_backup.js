// 保存データのバックアップ（ロビーの「データ」タブ。2026-12-31）: このブラウザの super_mahjong_ のデータをまるごとサーバーに預け、出てきたコードで復元する。
// コードを知っている人は誰でも復元できる（ユーザー指定）。受け口と決め事はサーバーの src/backup.js・docs/rules/screen.md の「保存データのバックアップ」
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);
  const t = (s) => SM.I18n.t(s);
  const PREFIX = 'super_mahjong_';
  const PID_KEY = 'super_mahjong_pid';
  // この端末で最後に保存・復元したバックアップ { code, at }
  const MARK_KEY = 'super_mahjong_backup';
  // 復元して開き直した印（sessionStorage。開いた時に知らせを出す）
  const DONE_KEY = 'super_mahjong_restored';
  // 入れないもの: この覚え・席に戻るための端末ごとのトークン・（もし残っていれば）wiki の編集用パスワード
  const SKIP = new Set([MARK_KEY, 'super_mahjong_token', 'super_mahjong_wiki_pass']);
  const TIMEOUT_MS = 20000;
  let busy = false;

  const isSaveKey = (k) => Boolean(k) && k.startsWith(PREFIX) && !SKIP.has(k);
  const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
  const dateText = (at) => new Date(at).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

  /** このブラウザの保存データ { 保存キー: 値 }（all: バックアップに入れないものも） */
  function collect(all = false) {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (all ? k && k.startsWith(PREFIX) : isSaveKey(k)) out[k] = localStorage.getItem(k);
    }
    return out;
  }

  function mark() {
    const m = parse(SM.Net.store.get(MARK_KEY));
    return m && typeof m.code === 'string' && Number.isInteger(m.at) ? m : null;
  }

  async function request(query, body) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(SM.Net.httpUrl('backup') + query, body ? { method: 'POST', body: JSON.stringify(body), signal: stop.signal } : { signal: stop.signal, cache: 'no-store' });
      const m = await res.json();
      return m && typeof m === 'object' ? m : { ok: false, message: 'サーバーにつながりませんでした' };
    } catch {
      return { ok: false, message: 'サーバーにつながりませんでした' };
    } finally { clearTimeout(timer); }
  }

  /** 押してから終わるまで、2つのボタンを押せなくする */
  async function whileBusy(fn) {
    if (busy) return;
    busy = true;
    paint();
    try { await fn(); } finally { busy = false; paint(); }
  }

  async function save(force = false) {
    const m = mark();
    const res = await request('', { data: collect(), base: m ? m.at : 0, force });
    if (res.ok) {
      SM.Net.store.set(MARK_KEY, JSON.stringify({ code: res.code, at: res.at }));
      SM.Main.toast('バックアップを保存しました');
      return;
    }
    if (res.conflict && !force) {
      if (confirm(t(`別の端末で ${dateText(res.at)} に保存したバックアップがあります。この端末のデータで上書きしますか？`))) await save(true);
      return;
    }
    SM.Main.toast(res.message || 'サーバーにつながりませんでした');
  }

  /**
   * 復元する値。「<」は全角にする: コードは誰でも配れるので、細工したデータを復元しても画面に HTML を差し込めないように
   * （JSON の中の \u003c も、読んで書き直してから置き換える）
   */
  function safeValue(v) {
    const j = parse(v);
    return (j && typeof j === 'object' ? JSON.stringify(j) : v).replace(/</g, '＜');
  }

  /** この端末の保存データを data に置き換える。書けなければ元に戻して false */
  function replaceAll(data, m) {
    const before = collect(true);
    const clear = () => { for (const k of Object.keys(collect(true))) localStorage.removeItem(k); };
    try {
      clear();
      for (const [k, v] of Object.entries(data)) if (isSaveKey(k) && typeof v === 'string') localStorage.setItem(k, safeValue(v));
      localStorage.setItem(MARK_KEY, JSON.stringify(m));
      return true;
    } catch {
      clear();
      for (const [k, v] of Object.entries(before)) SM.Net.store.set(k, v);
      return false;
    }
  }

  async function restore() {
    const code = $('backup-input').value.trim();
    if (!code) { SM.Main.toast('コードを入れてください'); return; }
    const res = await request(`?code=${encodeURIComponent(code)}`);
    if (!res.ok || !res.data) { SM.Main.toast(res.message || 'サーバーにつながりませんでした'); return; }
    const d = res.data;
    const name = String(d.super_mahjong_name || '名無し');
    const decks = parse(d.super_mahjong_decks);
    const ach = parse(d.super_mahjong_achievements);
    SM.I18n.setNames('backup', d.super_mahjong_name ? [name] : []);
    const count = `デッキ${Array.isArray(decks) ? decks.length : 0}個・実績${ach && ach.got ? Object.keys(ach.got).length : 0}個`;
    if (!confirm(t(`${dateText(res.at)} に保存した「${name}」のバックアップ（${count}）を復元します。この端末の今の保存データはすべて置き換わり、元には戻せません。よろしいですか？`))) return;
    if (!replaceAll(d, { code: res.code, at: res.at })) { SM.Main.toast('この端末に保存できなかったため、復元をやめました'); return; }
    try { sessionStorage.setItem(DONE_KEY, '1'); } catch { /* 知らせが出ないだけ */ }
    location.href = location.pathname;
  }

  function paint() {
    const m = mark();
    $('backup-code').hidden = !m;
    if (m) {
      $('backup-code-text').textContent = showCode(m.code);
      $('backup-date').textContent = `最後に保存: ${dateText(m.at)}`;
    }
    $('btn-backup').disabled = busy;
    $('btn-restore').disabled = busy;
  }

  function init() {
    $('btn-backup').addEventListener('click', () => {
      // プレイヤーIDはサーバーに初めてつながった時にもらう
      if (!SM.Net.store.get(PID_KEY)) { SM.Main.toast('サーバーにつながってから、もう一度押してください'); return; }
      whileBusy(() => save());
    });
    $('btn-restore').addEventListener('click', () => whileBusy(restore));
    $('backup-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) whileBusy(restore); });
    const copy = $('btn-backup-copy');
    copy.hidden = !(navigator.clipboard && window.isSecureContext);
    copy.addEventListener('click', () => navigator.clipboard.writeText($('backup-code-text').textContent).then(() => SM.Main.toast('コピーしました'), () => {}));
    paint();
    try {
      if (sessionStorage.getItem(DONE_KEY)) { sessionStorage.removeItem(DONE_KEY); SM.Main.toast('バックアップを復元しました'); }
    } catch { /* 知らせが出ないだけ */ }
  }

  SM.Backup = { init };
})();
