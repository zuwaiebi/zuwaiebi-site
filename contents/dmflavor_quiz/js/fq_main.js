/* フレーバークイズの画面。出題の中身は fq_core.js、カードのデータは data/cards.js。

   「カードを完成させる」見た目にしている。問題文はカードの下半分（テキスト枠）で、選択肢は上半分（イラスト）。
   答え合わせで正しい上半分がつながり、下半分も本物のカードと同じ内容（種別・文明の色・パワー・型番）に変わる。 */
(function () {
  'use strict';

  const core = window.FlavorCore;
  const SECONDS = 30;
  const LEVELS = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい', endless: 'エンドレス' };
  const BEST_KEY = 'flavorQuiz:endlessBest';   // エンドレスの自己ベストを localStorage に覚える時の名前
  const CIVILS = ['light', 'water', 'dark', 'fire', 'nature'];   // データの文明のビットの順（CSS の色の名前）
  const narrow = window.matchMedia('(max-width: 859px)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  const $ = (id) => document.getElementById(id);
  let deck = null;
  let game = null;       // 遊んでいる間だけ { level, isEndless, best, source, question, next, answers, chosen, state, isOver, deadline, timer }
                         //   source から1問ずつ作り、今の問題を question、次の問題を next（無ければ undefined）に置く
                         //   state: loading（絵を読み込み中）→ asking（時間を数えている）→ answered（答え合わせ）
                         //   best: 始めた時の自己ベスト（エンドレスだけ。まだ無ければ 0）
  let walked = 0;        // 吟行で読んだ枚数

  // ---------------------------------------------------------------- 部品

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter((child) => child !== null));
    return node;
  }

  function artImage(card, alt = '') {
    const img = el('img', card.shape === 1 ? 'art' : 'art art--tall');
    img.alt = alt;
    img.src = `img/${encodeURIComponent(card.image)}.avif`;
    return img;
  }

  /** カード名が出てくる所。mode が 'question' なら伏せ、'answer' なら伏せていた印を付ける。 */
  function nameNode(text, mode) {
    if (!mode) return text;
    if (mode === 'answer') return el('mark', 'was-hidden', text);
    const blank = el('span', 'blank', '？？？');
    blank.setAttribute('role', 'img');
    blank.setAttribute('aria-label', '伏せ字');
    return blank;
  }

  function setFlavor(node, card, mode) {
    const lines = core.flavorLines(card);
    node.replaceChildren(...lines.map(({ isSign, parts }) => el('span', isSign ? 'line line--sign' : 'line',
      ...parts.map(({ text, hidden }) => (hidden ? nameNode(text, mode) : text)))));
    // 文字の大きさを決めるための長さ。短い行も1行分の場所を取るので、少なくとも16文字と数える
    const length = card.flavor.split('\n').reduce((sum, line) => sum + Math.max(line.length, 16), 0);
    node.dataset.length = length > 200 ? 'huge' : length > 110 ? 'long' : length > 60 ? 'middle' : 'short';
  }

  function officialLink(card) {
    const link = el('a', 'official', '公式カード検索で見る');
    link.href = core.officialUrl(card);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  /** カードの下に添える説明（名前・型番・弾と発売日・公式ページへのリンク）。 */
  function captionNodes(card) {
    return [
      el('p', 'caption__name', card.name, ' ', el('span', 'caption__number', card.number)),
      el('p', 'caption__set', `${card.set.name}（${core.releaseText(card.set)}）`),
      officialLink(card),
    ];
  }

  /** カードの枠を作る。中身は showQuestionSide / showWholeCard で入れる。 */
  function newCard(root) {
    const parts = {
      root,
      art: el('div', 'card__art'),
      type: el('span', 'card__type'),
      flavor: el('p', 'card__flavor'),
      power: el('span', 'card__power'),
      mana: el('span', 'card__mana'),
      number: el('span', 'card__number'),
    };
    root.replaceChildren(
      parts.art,
      el('div', 'card__half',
        el('div', 'card__text', parts.type, parts.flavor),
        el('div', 'card__foot', parts.power, parts.mana, parts.number)),
    );
    return parts;
  }

  function showWholeCard(parts, card, mode) {
    const colors = CIVILS.filter((_, i) => card.civil & (1 << i));
    const stops = (colors.length ? colors : ['zero'])
      .map((name, i, all) => `var(--${name}) ${(i / all.length) * 100}% ${((i + 1) / all.length) * 100}%`);
    parts.root.style.setProperty('--civil', `linear-gradient(105deg, ${stops.join(', ')})`);
    parts.root.classList.add('is-whole');
    parts.art.replaceChildren(artImage(card, card.name));
    parts.type.textContent = card.type;
    setFlavor(parts.flavor, card, mode);
    parts.power.textContent = card.power;
    parts.mana.replaceChildren(el('span', 'card__mana-number', card.mana));
    parts.mana.hidden = !card.mana;
    parts.number.textContent = card.number;
  }

  function showScreen(name) {
    for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== `screen-${name}`;
    window.scrollTo(0, 0);
    const heading = $(`screen-${name}`).querySelector('[tabindex="-1"]');
    if (heading) heading.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- タイトルと吟行

  let todayCard;
  let walkCard;

  function showTitle() {
    stopTimer();
    game = null;
    const date = core.dateInJapan();
    const card = core.cardOfDay(deck, date);
    const [, month, day] = date.split('-').map(Number);
    $('today-date').textContent = `${month}月${day}日`;
    showWholeCard(todayCard, card);
    $('today-caption').replaceChildren(...captionNodes(card));
    const best = loadBest();
    $('endless-best').hidden = !best;
    $('endless-best').textContent = `自己ベスト ${best}問`;
    showScreen('title');
  }

  function startWalk() {
    walked = 0;
    walk();
    showScreen('walk');
  }

  function walk() {
    walked += 1;
    const card = deck.cards[Math.floor(Math.random() * deck.cards.length)];
    showWholeCard(walkCard, card);
    replay(walkCard.root, 'is-dealt');
    $('walk-count').textContent = walked;
    $('walk-caption').replaceChildren(...captionNodes(card));
    window.scrollTo(0, 0);
  }

  /** CSS のアニメーションを初めから動かし直す。 */
  function replay(node, className) {
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
  }

  // ---------------------------------------------------------------- エンドレスの自己ベスト

  let bestHere = 0;   // localStorage を使えないブラウザでも、開いている間は覚えておく

  function loadBest() {
    try {
      return Math.max(bestHere, Number(localStorage.getItem(BEST_KEY)) || 0);
    } catch {
      return bestHere;
    }
  }

  function saveBest(count) {
    bestHere = Math.max(loadBest(), count);
    try {
      localStorage.setItem(BEST_KEY, bestHere);
    } catch { /* 開いている間だけ覚えておく */ }
  }

  /** 遊んでいる間、画面の上に出す自己ベスト。初めて遊ぶ時は、比べるものが無いので出さない。 */
  function showBest() {
    const isNew = countRight() > game.best;
    $('quiz-best').hidden = !game.best;
    $('quiz-best').textContent = isNew ? '自己ベスト更新中' : `自己ベスト ${game.best}問`;
    $('quiz-best').classList.toggle('is-new', isNew);
  }

  // ---------------------------------------------------------------- クイズ

  let quizCard;
  let choiceNodes = [];

  const countRight = () => game.answers.filter((entry) => entry.isRight).length;

  /** エンドレスは、問題の作り方が「むずかしい」と同じで、間違えるか時間切れになるまで続く。 */
  function startGame(level) {
    const isEndless = level === 'endless';
    const source = isEndless ? core.makeQuiz(deck, 'hard', Infinity) : core.makeQuiz(deck, level);
    game = { level, isEndless, best: isEndless ? loadBest() : 0, source, next: source.next().value, answers: [] };
    $('quiz-level').textContent = LEVELS[level];
    $('quiz-progress').hidden = isEndless;
    $('quiz-progress').replaceChildren(...Array.from({ length: isEndless ? 0 : core.QUESTIONS }, () => el('li', 'pip')));
    showBest();
    showScreen('quiz');
    showQuestion();
  }

  function showQuestion() {
    const question = game.next;
    const count = game.answers.length + 1;
    Object.assign(game, { question, next: game.source.next().value, chosen: null, state: 'loading' });

    const { root, art, type, flavor, power, mana, number } = quizCard;
    root.classList.remove('is-whole', 'is-joined');
    root.style.removeProperty('--civil');
    art.replaceChildren();
    type.textContent = `第${count}問 どのカード？`;
    setFlavor(flavor, question.answer, 'question');
    power.textContent = `${game.isEndless ? '連続正解' : '正解'} ${countRight()}`;
    mana.hidden = false;
    mana.className = 'card__mana card__mana--timer';
    number.textContent = game.isEndless ? '' : `${count}/${core.QUESTIONS}`;
    showTime(SECONDS);

    choiceNodes = question.choices.map((card, i) => {
      const node = el('button', 'choice',
        el('span', 'choice__art', artImage(card)),
        el('span', 'choice__label',
          el('span', 'choice__key', String(i + 1)),
          el('span', 'choice__name', card.name),
          el('span', 'choice__number', card.number)));
      node.type = 'button';
      node.setAttribute('aria-pressed', 'false');
      node.addEventListener('click', () => choose(i));
      return node;
    });
    $('choices').replaceChildren(...choiceNodes);
    $('choices').classList.remove('is-over');
    $('quiz-caption').replaceChildren();
    $('quiz-verdict').textContent = '';
    [...$('quiz-progress').children].forEach((pip, i) => pip.classList.toggle('pip--now', i === count - 1));
    $('btn-main').textContent = '決定';
    $('btn-main').disabled = true;
    window.scrollTo(0, 0);

    // 絵が出そろってから数え始める（通信が遅い時に、見えないまま時間が減らないように）
    const pictures = choiceNodes.map((node) => node.querySelector('img').decode().catch(() => {}));
    const patience = new Promise((resolve) => { setTimeout(resolve, 5000); });
    Promise.race([Promise.all(pictures), patience]).then(() => {
      if (!game || game.question !== question || game.state !== 'loading') return;
      game.state = 'asking';
      startTimer();
      if (game.next) game.next.choices.forEach((card) => artImage(card));   // 次の問題の絵を先に読んでおく
    });
  }

  function choose(i) {
    if (!game || game.state === 'answered' || !choiceNodes[i]) return;
    game.chosen = i;
    choiceNodes.forEach((node, k) => node.setAttribute('aria-pressed', String(k === i)));
    quizCard.art.replaceChildren(artImage(game.question.choices[i]));   // 広い画面では、選んだ上半分を仮に当ててみせる
    $('btn-main').disabled = false;
  }

  function finish(isTimeout) {
    stopTimer();
    const { answer, choices } = game.question;
    const picked = isTimeout ? null : choices[game.chosen];
    const isRight = picked === answer;
    game.answers.push({ answer, picked, isRight });
    game.state = 'answered';
    game.isOver = !game.next || (game.isEndless && !isRight);
    if (game.isEndless) {
      saveBest(countRight());   // 途中でやめても残るように、1問ごとに覚える
      showBest();
    }

    showWholeCard(quizCard, answer, 'answer');
    replay(quizCard.root, 'is-joined');
    quizCard.mana.hidden = false;
    quizCard.mana.className = `card__mana card__mana--${isRight ? 'right' : 'wrong'}`;
    quizCard.mana.replaceChildren(isRight ? '○' : '×');

    $('choices').classList.add('is-over');
    choiceNodes.forEach((node, i) => {
      node.disabled = true;
      if (choices[i] === answer) node.classList.add('choice--right');
      else if (choices[i] === picked) node.classList.add('choice--wrong');
    });
    $('quiz-progress').children[game.answers.length - 1]?.classList.add(isRight ? 'pip--right' : 'pip--wrong');

    const streak = game.isEndless && countRight() > 1 ? `${countRight()}問連続` : '';
    const verdict = isRight ? `${streak}正解！` : isTimeout ? '時間切れ' : '不正解';
    $('quiz-verdict').textContent = `${verdict} 正解は《${answer.name}》`;
    $('quiz-caption').replaceChildren(el('p', `verdict verdict--${isRight ? 'right' : 'wrong'}`, verdict), ...captionNodes(answer));
    $('btn-main').textContent = game.isOver ? '結果を見る' : '次の問題へ';
    $('btn-main').disabled = false;
    if (narrow.matches) window.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  }

  /** 決定 → 次の問題へ → … → 結果を見る、を受け持つボタン。 */
  function mainAction() {
    if (!game) return;
    if (game.state === 'answered') {
      if (game.isOver) showResult();
      else showQuestion();
    } else if (game.chosen !== null) {
      finish(false);
    }
  }

  function showTime(seconds) {
    const { mana } = quizCard;
    const whole = Math.ceil(seconds);
    if (mana.textContent !== String(whole)) mana.textContent = whole;
    mana.style.setProperty('--left', seconds / SECONDS);
    mana.classList.toggle('is-hurry', whole <= 5);
  }

  function startTimer() {
    game.deadline = performance.now() + SECONDS * 1000;
    game.timer = setInterval(() => {
      const seconds = Math.max(0, (game.deadline - performance.now()) / 1000);
      showTime(seconds);
      if (seconds === 0) finish(true);
    }, 100);
  }

  function stopTimer() {
    if (game) clearInterval(game.timer);
  }

  function onKey(event) {
    if (!game || $('screen-quiz').hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^[1-4]$/.test(event.key)) {
      choose(Number(event.key) - 1);
    } else if (event.key === 'Enter') {
      // まだ選んでいない選択肢・やめるボタン・リンクの上では、それを押したことにする
      const focused = document.activeElement;
      if (focused.matches('a, #btn-quit, .choice[aria-pressed="false"]:enabled')) return;
      event.preventDefault();
      if (!event.repeat) mainAction();
    }
  }

  // ---------------------------------------------------------------- 結果

  /** 結果の背景にする時の、絵の切り取り方の種類（CSS の .scene--○○）。 */
  function sceneKind(card) {
    if (card.shape) return card.shape === 1 ? 'wide' : 'twin';
    return card.type.includes('GR') ? 'gr' : 'tall';
  }

  /** 点の書き方。エンドレスは、前からの自己ベストと比べる（初めて遊んだ時は、比べるものが無い）。 */
  function scoreNodes({ level, isEndless, best }, right) {
    const parts = [LEVELS[level], isEndless ? `${right}問連続正解` : `${core.QUESTIONS}問中${right}問正解`];
    if (best) parts.push(right > best ? '自己ベスト更新！' : `自己ベスト ${best}問`);
    return parts.map((part, i) => el('span', 'part', part + (i < parts.length - 1 ? '／' : '')));
  }

  function showResult() {
    const { answers, level, isEndless } = game;
    const right = countRight();
    $('result-score').textContent = right;
    $('result-line').replaceChildren(...scoreNodes(game, right));
    const entries = answers.map(({ answer, picked, isRight }, i) => {
      const flavor = el('p', 'entry__flavor');
      setFlavor(flavor, answer, 'answer');
      return el('li', `entry entry--${isRight ? 'right' : 'wrong'}`,
        el('div', `scene scene--${sceneKind(answer)}`,   // イラストを背景にして、フレーバーを載せる
          artImage(answer),
          el('p', 'scene__head',
            el('span', `verdict verdict--${isRight ? 'right' : 'wrong'}`, `第${i + 1}問 ${isRight ? '○' : '×'}`),
            isRight ? null : el('span', 'entry__picked', picked ? `あなたの答え：${picked.name}` : '時間切れ')),
          flavor),
        el('div', 'caption', ...captionNodes(answer)));
    });
    if (isEndless) entries.reverse();   // 何十問も続くことがあるので、間違えた問題から新しい順に並べる
    $('result-list').replaceChildren(...entries);
    $('btn-again').dataset.level = level;
    game = null;
    showScreen('result');
  }

  // ---------------------------------------------------------------- はじめに

  function start() {
    if (!window.FLAVOR_DATA) {
      $('today-caption').textContent = 'カードのデータを読み込めませんでした。';
      return;
    }
    deck = core.openDeck(window.FLAVOR_DATA);
    todayCard = newCard($('today-card'));
    walkCard = newCard($('walk-card'));
    quizCard = newCard($('quiz-card'));
    $('deck-size').textContent = `収録 ${deck.cards.length.toLocaleString('ja-JP')}種類（${core.dateInJapan(Date.parse(deck.updated)).replace(/(\d+)-0?(\d+)-0?(\d+)/, '$1年$2月$3日')}時点）`;

    for (const button of document.querySelectorAll('[data-level]')) {
      button.disabled = false;
      button.addEventListener('click', () => startGame(button.dataset.level));
    }
    $('btn-walk').disabled = false;
    $('btn-walk').addEventListener('click', startWalk);
    $('btn-walk-next').addEventListener('click', walk);
    $('btn-main').addEventListener('click', mainAction);
    for (const button of document.querySelectorAll('.js-title')) button.addEventListener('click', showTitle);
    document.addEventListener('keydown', onKey);
    showTitle();
  }

  start();
})();
