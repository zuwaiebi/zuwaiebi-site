// スーパー麻雀wiki: ゲームのスクリプト（sm_cards.js・sm_icons.js・sm_achievements.js・sm_missions.js）を wiki で使うための土台。
// それらより先に読み込む。wiki は日本語だけ（ゲームを中国語にしている人でも日本語で出す）ので、表示の言語は日本語に決めておく。
// ゲームのサーバーにはつながない（wiki の接続は smw_net.js）。ゲームが覚えているもの（localStorage）は読むだけで書かない
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  SM.I18n = {
    lang: 'ja',
    zh: false,
    t: (s) => s,
    name: (s) => s,
    setNames() {},
    card: (def) => (def ? { name: def.name, text: def.text, type: def.type, jname: null, jlen: 0 } : null),
    cardSearchText: () => '',
  };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* 保存できない環境 */ } },
  };
  // sm_icons.js・sm_achievements.js・sm_missions.js が使う所だけ（send は使わない）
  SM.Net = { store, getName: () => store.get('super_mahjong_name') || '', send() {} };
})();
