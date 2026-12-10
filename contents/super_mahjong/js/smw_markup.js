// スーパー麻雀wiki: 解説などの欄の書き方を HTML にする（書いた文はエスケープしてから、決まった書き方だけを HTML にする）。
// 書き方:
//   空行で段落を分ける / 行頭の「・」で箇条書き / 行頭の「## 」で小見出し / 行頭の「> 」で引用 / 「----」だけの行で区切り線
//   **太字** / ~~取り消し線~~ / 《カード名》でカードの記事へのリンク（記事が無ければ文字のまま）
//   [[ページ名]]・[[表示する文>ページ名]]・[[表示する文>https://…]] でリンク / [[画像>wiki/…]] で画像（このサイトの画像だけ）
//   |マス|マス| の行が続くと表（「|」で始めて、行の終わりの「|」が無い時は「|」で終わる行までが1行の表。中の改行はそのまま） / https://… は自動でリンク
(function () {
  const SM = window.SuperMahjong;
  const W = (SM.Wiki = SM.Wiki || {});
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** リンク先（W.find が記事を探す。見つからなければ null） */
  function linkTo(target, label) {
    const t = String(target).trim();
    if (/^https?:\/\//i.test(t)) return `<a href="${esc(t)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    // [[ページ名]] はページを先に探す（カードの記事は [[《カード名》]] か《カード名》）
    const a = W.find ? W.find(t, 'p') : null;
    if (a) return `<a href="${esc(W.href(a))}" data-nav>${label}</a>`;
    return `<span class="w-nolink" title="記事がありません">${label}</span>`;
  }

  /** 1行の中（エスケープしていない文）。太字・取り消し線は中のリンクごと囲む */
  function inline(text) {
    return String(text).split(/(\*\*.+?\*\*|~~.+?~~)/).map((seg) => {
      if (/^\*\*.+\*\*$/.test(seg)) return `<b>${links(seg.slice(2, -2))}</b>`;
      if (/^~~.+~~$/.test(seg)) return `<del>${links(seg.slice(2, -2))}</del>`;
      return links(seg);
    }).join('');
  }

  /** リンク・画像の [[…]]・《》・URL を取り出して、残りをエスケープする */
  function links(text) {
    // 《》は1段だけ入れ子にできる（《アーティファクター《翻》》）
    const re = /\[\[([^\]]+?)\]\]|《((?:[^《》\n]|《[^《》\n]*》)+)》|(https?:\/\/[^\s<>"'|\]）)]+)/g;
    let last = 0;
    let out = '';
    for (const m of text.matchAll(re)) {
      out += esc(text.slice(last, m.index));
      last = m.index + m[0].length;
      if (m[1] !== undefined) {
        const body = m[1];
        const gt = body.indexOf('>');
        if (gt >= 0) {
          const label = body.slice(0, gt);
          const target = body.slice(gt + 1);
          if (label === '画像') {
            // このサイトの画像だけ出す（外の画像は読み込まない）
            out += /^wiki\/[\w\-./]+$/.test(target) && !target.includes('..')
              ? `<a href="${esc(target)}" target="_blank" rel="noopener"><img class="w-img" src="${esc(target)}" alt="" loading="lazy"></a>`
              : '';
          } else out += linkTo(target, esc(label));
        } else out += linkTo(body, esc(body));
      } else if (m[2] !== undefined) {
        const a = W.find ? W.find(m[2]) : null;
        out += a ? `<a href="${esc(W.href(a))}" data-nav>《${esc(m[2])}》</a>` : `《${esc(m[2])}》`;
      } else {
        out += `<a href="${esc(m[3])}" target="_blank" rel="noopener noreferrer">${esc(m[3])}</a>`;
      }
    }
    return out + esc(text.slice(last));
  }

  // 表のマスの中の改行（何行にもわたる表の行をつないだ所）
  const BR = '\u0001';
  /** 「|」で始まり「|」で終わらない行から、「|」で終わる行までを1行につなぐ（旧wikiの、中で改行した表のマス） */
  function joinRows(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t.startsWith('|') && !t.endsWith('|')) {
        let j = i + 1;
        while (j < lines.length && lines[j].trim() && !lines[j].trim().endsWith('|')) j++;
        if (j < lines.length && lines[j].trim()) { out.push(lines.slice(i, j + 1).map((l) => l.trim()).join(BR)); i = j; continue; }
      }
      out.push(lines[i]);
    }
    return out;
  }

  /** 欄の文を HTML にする */
  function render(text) {
    const lines = joinRows(String(text || '').replace(/\r\n?/g, '\n').replaceAll(BR, '').split('\n'));
    const out = [];
    let para = [];
    let list = null;
    let quote = [];
    let table = [];
    const flush = () => {
      if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; }
      if (list) { out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`); list = null; }
      if (quote.length) { out.push(`<blockquote>${quote.map(inline).join('<br>')}</blockquote>`); quote = []; }
      if (table.length) {
        out.push(`<div class="w-tablewrap"><table class="w-table">${table.map((r) => `<tr>${r.map((c) => `<td>${c.split(BR).map(inline).join('<br>')}</td>`).join('')}</tr>`).join('')}</table></div>`);
        table = [];
      }
    };
    for (const raw of lines) {
      const l = raw.replace(/\s+$/, '');
      if (!l.trim()) { flush(); continue; }
      if (/^-{4,}$/.test(l.trim())) { flush(); out.push('<hr>'); continue; }
      if (l.startsWith('## ')) { flush(); out.push(`<h4>${inline(l.slice(3))}</h4>`); continue; }
      if (/^\|.*\|$/.test(l.trim())) {
        if (!table.length) flush();
        table.push(l.trim().slice(1, -1).split('|'));
        continue;
      }
      if (table.length) flush();
      if (l.startsWith('・')) {
        if (!list) { flush(); list = []; }
        list.push(l.slice(1));
        continue;
      }
      if (list) flush();
      if (l.startsWith('> ') || l === '>') {
        if (!quote.length) flush();
        quote.push(l.replace(/^>\s?/, ''));
        continue;
      }
      if (quote.length) flush();
      para.push(l);
    }
    flush();
    return out.join('');
  }

  W.Markup = { render, inline, esc };
})();
