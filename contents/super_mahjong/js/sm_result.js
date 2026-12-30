// 局結果・最終結果の表示
(function () {
  const SM = (window.SuperMahjong = window.SuperMahjong || {});
  const $ = (id) => document.getElementById(id);

  // withdraw: 《Independence Day》で離脱していない人が1人以下になった。sakuya: 《過大強化咲夜》で強制的に終局した。
  // flag: 《勝利の旗印》で強制的に終局した
  const REASON = {
    exhaustive: '流局', forced: '流局', kyuushu: '九種九牌', suufon: '四風連打', suucha: '四家立直', suukaikan: '四開槓',
    withdraw: '流局（離脱）', sakuya: '強制終局（過大強化咲夜）', flag: '強制終局（勝利の旗印）',
  };

  const nameOf = (room, seat) => {
    const s = room.seats[seat];
    return s ? s.name : '（退出）';
  };

  // plain: ドラの光沢などを付けない（ドラ表示牌）。tileOpts: 牌ごとに足す表示の指定
  function tilesRow(ids, red, extraCls, plain, tileOpts) {
    const row = document.createElement('div');
    row.className = `tiles-row ${extraCls || ''}`;
    ids.forEach((t) => row.appendChild(SM.Tiles.el(t, { red, size: 'sm', plain, ...(tileOpts ? tileOpts(t) : {}) })));
    return row;
  }

  function scoreTable(room, game, info) {
    const table = document.createElement('table');
    table.className = 'score-table';
    const n = info.before.length;
    for (let s = 0; s < n; s++) {
      const tr = document.createElement('tr');
      const delta = info.after[s] - info.before[s];
      const w = game ? SM.Table.WIND[game.players[s].wind - 27] : '';
      const pt = SM.Main.points;
      tr.innerHTML = `<td>${w}</td><td class="name"></td><td>${pt(info.before[s])}</td>`
        + `<td class="${delta > 0 ? 'plus' : delta < 0 ? 'minus' : ''}">${delta > 0 ? '+' : ''}${delta ? pt(delta) : ''}</td><td>${pt(info.after[s])}</td>`;
      const nm = tr.querySelector('.name');
      nm.dataset.i18nNames = '';
      nm.appendChild(SM.Icons.el(room.seats[s] && room.seats[s].icon));
      nm.append(nameOf(room, s), s === room.you ? '（あなた）' : '');
      table.appendChild(tr);
    }
    return table;
  }

  // 他家の手牌にあった変化した牌・赤ドラは、結果に入っている情報で描く
  function showRound(room, game, result) {
    SM.Tiles.withKnown(result.result, () => renderRound(room, game, result));
  }

  /** 和了した手を並べる順に { closed: 手牌, win: 和了牌, open: [副露…, 抜いた牌] }。役満の演出（sm_fx_win.js）でも使う */
  function handParts(r, red, n) {
    // カードの効果で別の牌として使った牌（クソミドリ・宮永咲など）はその牌で見せ、その並びで並べる。
    // カードの効果でドラになった牌（ワイマール憲法の1・9など）も光らせる
    const asKinds = r.asKinds || {};
    const cardDora = new Set(r.doraTiles || []);
    const treat = (t) => ({ treat: { kind: asKinds[t], dora: cardDora.has(t) } });
    const used = (t) => (asKinds[t] !== undefined ? asKinds[t] : SM.Tiles.kindOf(t));
    const handIds = r.hand.some((t) => asKinds[t] !== undefined)
      ? r.hand.slice().sort((a, b) => SM.Tiles.sortKey(used(a)) - SM.Tiles.sortKey(used(b)) || a - b) : r.hand;
    const open = r.melds.map((m) => SM.Table.meldEl(m, r.winner, n, red, 'sm', treat));
    if (r.kita.length) open.push(tilesRow(r.kita, red, 'kita'));
    return { closed: tilesRow(handIds, red, '', false, treat), win: tilesRow([r.winTile], red, 'win-tile', false, treat), open };
  }

  /** 和了1人分（見出し・手牌・ドラ表示・役・点数） */
  function agariBlock(box, room, r, red, roundLabel) {
    const title = document.createElement('h2');
    title.className = 'result-title';
    title.textContent = `${roundLabel}　${nameOf(room, r.winner)} ${r.isTsumo ? 'ツモ' : `ロン（放銃: ${nameOf(room, r.loser)}）`}`;
    box.appendChild(title);
    const hand = document.createElement('div');
    hand.className = 'result-hand';
    const parts = handParts(r, red, room.seats.length);
    hand.append(parts.closed, parts.win, ...parts.open);
    box.appendChild(hand);

    const dora = document.createElement('div');
    dora.className = 'result-dora';
    // 「ドラ表示」「裏ドラ表示」の文字は、その牌と一緒に折り返す（ドラ表示牌が多い時（《灰の塔》）やスマホの幅で、
    // 「裏ドラ表示」の文字だけが前の行に残って、裏ドラの牌が表ドラの続きに見えないように）
    const part = (label, ids) => {
      const p = document.createElement('span');
      p.className = 'result-dora__part';
      p.append(label, tilesRow(ids, red, '', true));
      return p;
    };
    dora.append(part('ドラ表示', r.doraIndicators));
    if (r.uraIndicators.length) dora.append('　', part('裏ドラ表示', r.uraIndicators));
    box.appendChild(dora);

    const yaku = document.createElement('ul');
    yaku.className = 'yaku-list';
    r.yaku.forEach((y) => {
      const li = document.createElement('li');
      // 保存した和了（バックアップから復元したもの）も描くので、値を HTML に入れない
      const [name, han] = [document.createElement('span'), document.createElement('span')];
      name.textContent = y.name;
      han.textContent = `${y.han}翻`;
      li.append(name, han);
      yaku.appendChild(li);
    });
    box.appendChild(yaku);
    const pts = document.createElement('p');
    pts.className = 'result-points';
    // 青天井では13翻以上でも上限の名前（数え役満など）が無いので、符と翻を出す
    pts.textContent = r.han >= 13 && r.limit ? `${r.han}翻 ${r.limit}　${r.label}` : `${r.fu}符 ${r.han}翻${r.limit ? ` ${r.limit}` : ''}　${r.label}`;
    box.appendChild(pts);
  }

  function renderRound(room, game, result) {
    const box = $('result-body');
    box.innerHTML = '';
    const r = result.result;
    const red = game ? game.red : true;
    const title = document.createElement('h2');
    title.className = 'result-title';

    if (r.type === 'agari') {
      agariBlock(box, room, r, red, result.label);
      // 同時に和了した人（勝利宣言鬼丸「覇」）も順に出す
      for (const m of r.more || []) SM.Tiles.withKnown(m, () => agariBlock(box, room, m, red, result.label));
    } else if (r.type === 'tobi') {
      // 飛びありの部屋で、局の途中に持ち点がマイナスになって終わった時
      title.textContent = `${result.label}　飛び（${(r.seats || []).map((s) => nameOf(room, s)).join('・')}）`;
      box.appendChild(title);
    } else {
      const nagashi = (r.nagashi || []).map((s) => nameOf(room, s)).join('・');
      title.textContent = `${result.label}　${REASON[r.reason] || '流局'}${nagashi ? `（流し満貫: ${nagashi}）` : ''}`;
      box.appendChild(title);
      // 連荘なしでも、一巡目の途中流局は親がそのままでやり直す
      if (r.redo && !room.rules.renchan) {
        const note = document.createElement('p');
        note.className = 'note';
        note.textContent = '一巡目の途中流局なので、親はそのままでやり直します（本場+1）。';
        box.appendChild(note);
      }
      if (r.reason === 'exhaustive') {
        const list = document.createElement('div');
        list.className = 'tenpai-list';
        r.tenpai.forEach((t, s) => {
          const row = document.createElement('div');
          row.className = 'tenpai-row';
          const label = document.createElement('span');
          label.textContent = `${nameOf(room, s)}：${t ? '聴牌' : '不聴'}`;
          row.appendChild(label);
          if (t && r.hands[s]) row.appendChild(tilesRow(r.hands[s], red));
          list.appendChild(row);
        });
        box.appendChild(list);
      }
    }

    box.appendChild(scoreTable(room, game, result));

    const btn = $('btn-ready');
    const ready = result.ready.includes(room.you);
    btn.disabled = ready;
    btn.textContent = ready ? '他のプレイヤーを待っています…' : (result.end ? '最終結果へ' : '次の局へ');
    $('result').hidden = false;
  }

  function hideRound() { $('result').hidden = true; }

  function showFinal(room, ranking, scores) {
    const box = $('final-body');
    box.innerHTML = '';
    const ol = document.createElement('ol');
    ol.className = 'ranking';
    ranking.forEach((r) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="rank">${r.rank}位</span><span class="name"></span><span class="score">${SM.Main.points(r.score)}</span>`;
      const nm = li.querySelector('.name');
      nm.dataset.i18nNames = '';
      nm.appendChild(SM.Icons.el(room.seats[r.seat] && room.seats[r.seat].icon));
      nm.append(nameOf(room, r.seat), r.seat === room.you ? '（あなた）' : '');
      if (r.seat === room.you) li.classList.add('is-you');
      ol.appendChild(li);
    });
    box.appendChild(ol);
    // ミッション: 結果（クリア・失敗）を上に出し、「もう一度挑戦」「ミッション一覧へ」にする（待機室は無い）。
    // デイリーミッションも同じ（結果の代わりに、今日の記録にしたか）
    const solo = Boolean(room.mission || room.daily || room.endless);
    const mission = solo && SM.Missions ? SM.Missions.finalBlock(room) : null;
    if (mission) box.prepend(mission);
    $('btn-back-room').hidden = !room.youAreHost || solo;
    $('final-wait').hidden = room.youAreHost || solo;
    $('btn-mission-retry').hidden = !solo;
    $('btn-final-leave').textContent = solo ? 'ミッション一覧へ' : 'ロビーへ';
    $('btn-mission-retry').textContent = room.endless ? 'もう一度はじめる' : 'もう一度挑戦';
    void scores;
  }

  function init() {
    $('btn-ready').addEventListener('click', () => {
      SM.Net.send({ type: 'ready' });
      $('btn-ready').disabled = true;
    });
    $('btn-back-room').addEventListener('click', () => SM.Net.send({ type: 'backToRoom' }));
    // ミッションの結果に画像があれば（2回戦をクリアした時）、先にそれを見せてから
    $('btn-final-leave').addEventListener('click', () => {
      const room = SM.Main.state.room;
      SM.Missions.afterResult(room, () => {
        if (room && (room.mission || room.daily || room.endless)) SM.Lobby.showTab('missions');
        if (room && room.endless) SM.Endless.showMTab('endless');
        SM.Net.send({ type: 'leaveRoom' });
      });
    });
    $('btn-mission-retry').addEventListener('click', () => {
      const room = SM.Main.state.room;
      SM.Missions.afterResult(room, () => SM.Missions.retry(room));
    });
  }

  // agariBlock: 和了1つ分の表示（統計のいちばん翻数の高い和了でも使う）
  SM.Result = { init, showRound, hideRound, showFinal, agariBlock, handParts };
})();
