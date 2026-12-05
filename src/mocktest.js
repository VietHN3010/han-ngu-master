/**
 * MockTest: "Thi thử HSK" — a timed practice exam per level, built from the course's own
 * vocabulary, dialogues and grammar sentences (not from real past papers).
 *
 *   Nghe (10)    hear a word -> pick the characters · hear a dialogue line -> pick its meaning
 *                (each audio may be played twice, as in the real exam)
 *   Đọc (15)     word -> meaning · meaning -> word · fill the blank in a dialogue line
 *   Ngữ pháp (5) pick the grammatical sentence for a Vietnamese meaning
 *
 * Score is scaled like the exam (HSK 1–2: /200, pass 120; HSK 3: /300, pass 180) and labelled as an
 * estimate. Missed words go into spaced repetition. Results live in user.mockTests (synced, last 20).
 */
const MockTest = {
  CONFIG: {
    1: { minutes: 20, max: 200, pass: 120 },
    2: { minutes: 25, max: 200, pass: 120 },
    3: { minutes: 30, max: 300, pass: 180 }
  },
  SECTIONS: { listen: 'Nghe', read: 'Đọc hiểu', grammar: 'Ngữ pháp' },
  MAX_PLAYS: 2,
  test: null,
  _timer: null,

  // ---------- data ----------
  levels() {
    const ls = (window.CHINESE_DATA && window.CHINESE_DATA.lessons) || [];
    return [...new Set(ls.map((l) => l.hsk))].filter((lv) => this.CONFIG[lv]).sort();
  },

  shuffle(a) {
    return a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  },

  levelWords(lv) {
    return ((window.CHINESE_DATA && window.CHINESE_DATA.all_words) || [])
      .filter((w) => w.hsk === lv && typeof w.lesson === 'number' && w.hanzi && w.meaning && !/[（(／/…]/.test(w.hanzi));
  },

  levelLines(lv) {
    const out = [];
    ((window.CHINESE_DATA && window.CHINESE_DATA.lessons) || []).filter((l) => l.hsk === lv).forEach((l) => {
      (l.dialogue || []).forEach((d) => {
        const n = [...(d.zh || '')].filter((c) => /[一-鿿]/.test(c)).length;
        if (d.zh && d.vi && n >= 4 && n <= 22) out.push({ ...d, lesson: l.id });
      });
    });
    return out;
  },

  /** Up to n distinct items from pool whose `key` differs from the answer's. */
  pickDistinct(pool, answer, key, n = 3) {
    const out = [];
    const seen = new Set([String(answer[key]).trim()]);
    for (const x of this.shuffle(pool)) {
      const v = String(x[key] || '').trim();
      if (!v || seen.has(v)) continue;
      seen.add(v);
      out.push(x);
      if (out.length >= n) break;
    }
    return out;
  },

  options(correct, wrongs) {
    return this.shuffle([{ label: correct, ok: true }, ...wrongs.map((w) => ({ label: w, ok: false }))]);
  },

  /** Builds the 30 questions of one test. */
  build(lv) {
    const words = this.levelWords(lv);
    const lines = this.levelLines(lv);
    const grammar = (typeof GRAMMAR_DATA !== 'undefined' ? GRAMMAR_DATA : [])
      .filter((g) => g.hsk === lv && Array.isArray(g.wrongZh) && g.wrongZh.length >= 2);
    const qs = [];
    const usedWords = new Set();
    const takeWords = (n) => this.shuffle(words.filter((w) => !usedWords.has(w.id))).slice(0, n).map((w) => { usedWords.add(w.id); return w; });

    // Nghe: 5 words + 5 dialogue lines
    takeWords(5).forEach((w) => qs.push({
      section: 'listen', kind: 'listen_word', audio: w.hanzi, word: w,
      prompt: 'Nghe và chọn chữ Hán đúng', hanziOpts: true,
      options: this.options(w.hanzi, this.pickDistinct(words, w, 'hanzi').map((x) => x.hanzi))
    }));
    this.shuffle(lines).slice(0, 5).forEach((d) => qs.push({
      section: 'listen', kind: 'listen_line', audio: d.zh, line: d,
      prompt: 'Nghe câu nói và chọn nghĩa đúng',
      options: this.options(d.vi, this.pickDistinct(lines, d, 'vi').map((x) => x.vi))
    }));

    // Đọc: 5 word -> meaning, 5 meaning -> word, 5 fill the blank
    takeWords(5).forEach((w) => qs.push({
      section: 'read', kind: 'read_meaning', word: w, show: w.hanzi, showHanzi: true,
      prompt: 'Chọn nghĩa đúng của từ',
      options: this.options(w.meaning, this.pickDistinct(words, w, 'meaning').map((x) => x.meaning))
    }));
    takeWords(5).forEach((w) => qs.push({
      section: 'read', kind: 'read_hanzi', word: w, show: w.meaning,
      prompt: 'Chọn từ tiếng Trung đúng nghĩa', hanziOpts: true,
      options: this.options(w.hanzi, this.pickDistinct(words, w, 'hanzi').map((x) => x.hanzi))
    }));
    let blanks = 0;
    for (const d of this.shuffle(lines)) {
      if (blanks >= 5) break;
      // a level word of 2+ characters that appears exactly once in the line
      const cand = this.shuffle(words.filter((w) => [...w.hanzi].length >= 2 && d.zh.split(w.hanzi).length === 2 && !usedWords.has(w.id)));
      const w = cand[0];
      if (!w) continue;
      const same = words.filter((x) => x.id !== w.id && [...x.hanzi].length === [...w.hanzi].length && !d.zh.includes(x.hanzi) && x.pos !== w.pos);
      const wrongs = this.pickDistinct(same.length >= 3 ? same : words.filter((x) => !d.zh.includes(x.hanzi)), w, 'hanzi').map((x) => x.hanzi);
      if (wrongs.length < 3) continue;
      usedWords.add(w.id);
      blanks++;
      qs.push({
        section: 'read', kind: 'read_blank', word: w, line: d, show: d.zh.replace(w.hanzi, '＿＿'), showHanzi: true,
        prompt: 'Chọn từ điền vào chỗ trống', hanziOpts: true,
        options: this.options(w.hanzi, wrongs)
      });
    }
    // top up reading if the level has few usable lines
    takeWords(15 - qs.filter((q) => q.section === 'read').length).forEach((w) => qs.push({
      section: 'read', kind: 'read_meaning', word: w, show: w.hanzi, showHanzi: true,
      prompt: 'Chọn nghĩa đúng của từ',
      options: this.options(w.meaning, this.pickDistinct(words, w, 'meaning').map((x) => x.meaning))
    }));

    // Ngữ pháp: 5 sentences (fallback to more reading for levels without grammar distractors)
    this.shuffle(grammar).slice(0, 5).forEach((g) => qs.push({
      section: 'grammar', kind: 'grammar', g, show: g.vi,
      prompt: 'Chọn câu tiếng Trung đúng ngữ pháp', sentenceOpts: true,
      options: this.options(g.zh, g.wrongZh.slice(0, 3))
    }));
    takeWords(30 - qs.length).forEach((w) => qs.push({
      section: 'read', kind: 'read_meaning', word: w, show: w.hanzi, showHanzi: true,
      prompt: 'Chọn nghĩa đúng của từ',
      options: this.options(w.meaning, this.pickDistinct(words, w, 'meaning').map((x) => x.meaning))
    }));

    const order = { listen: 0, read: 1, grammar: 2 };
    return qs.sort((a, b) => order[a.section] - order[b.section]).map((q, i) => ({ ...q, n: i + 1, choice: null, plays: 0 }));
  },

  // ---------- history ----------
  history() {
    const user = StorageManager.getCurrentUser();
    return ((user && user.mockTests) || []).slice();
  },

  saveResult(r) {
    const user = StorageManager.getCurrentUser();
    if (!user) return;
    user.mockTests = [...(user.mockTests || []), r].slice(-20);
    StorageManager.saveCurrentUser(user);
  },

  // ---------- views ----------
  open() {
    App.navigateTo('mocktest');
  },

  el(id) {
    return document.getElementById(id);
  },

  renderHub() {
    const box = this.el('mocktest-body');
    if (!box) return;
    this.stopTimer();
    this.test = null;
    const hub = this.el('mocktest-hub');
    const sess = this.el('mocktest-session');
    if (hub) hub.hidden = false;
    if (sess) { sess.hidden = true; sess.innerHTML = ''; }
    const esc = UI.esc.bind(UI);
    const hist = this.history();
    const cards = this.levels().map((lv) => {
      const c = this.CONFIG[lv];
      const mine = hist.filter((h) => h.level === lv);
      const best = mine.length ? Math.max(...mine.map((h) => h.score)) : null;
      const last = mine[mine.length - 1];
      return `
        <article class="mt-level">
          <div class="mt-level-head">
            <span class="mt-level-badge">HSK ${lv}</span>
            <span class="muted-sm">30 câu · ${c.minutes} phút</span>
          </div>
          <div class="mt-level-stats">
            <div><b>${best === null ? '–' : best}</b><span>điểm cao nhất /${c.max}</span></div>
            <div><b>${last ? (last.score >= c.pass ? 'Đạt' : 'Chưa đạt') : '–'}</b><span>lần gần nhất</span></div>
            <div><b>${mine.length}</b><span>lần thi</span></div>
          </div>
          <button class="btn btn-primary btn-block" onclick="MockTest.start(${lv})">Bắt đầu thi HSK ${lv}</button>
        </article>`;
    }).join('');
    const rows = hist.slice(-8).reverse().map((h) => {
      const c = this.CONFIG[h.level] || { max: 200, pass: 120 };
      return `<li><span>HSK ${h.level}</span><span class="muted-sm">${esc(h.date)}</span><b class="${h.score >= c.pass ? 'mt-pass' : 'mt-fail'}">${h.score}/${c.max}</b></li>`;
    }).join('');
    box.innerHTML = `
      <div class="mt-levels">${cards}</div>
      <article class="today-card">
        <h3>Cách tính điểm</h3>
        <p class="muted-sm">Gồm 3 phần như đề thật: <b>Nghe</b> (10 câu, mỗi đoạn nghe tối đa 2 lần), <b>Đọc hiểu</b> (15 câu) và <b>Ngữ pháp</b> (5 câu). Điểm quy đổi theo thang của kỳ thi: HSK 1–2 trên 200 (đạt từ 120), HSK 3 trên 300 (đạt từ 180). Đây là điểm <b>ước tính</b> từ đề luyện tập do ứng dụng tạo từ giáo trình, không phải điểm thi chính thức.</p>
      </article>
      ${rows ? `<article class="today-card"><h3>Lịch sử thi</h3><ul class="mt-history">${rows}</ul></article>` : ''}`;
  },

  start(lv) {
    const qs = this.build(lv);
    if (qs.length < 10) { App.toast('Chưa đủ dữ liệu để tạo đề cho cấp này.', 'info'); return; }
    App.navigateTo('mocktest');
    const c = this.CONFIG[lv];
    this.test = { level: lv, qs, index: 0, endsAt: Date.now() + c.minutes * 60000, started: Date.now(), done: false };
    const hub = this.el('mocktest-hub');
    const sess = this.el('mocktest-session');
    if (hub) hub.hidden = true;
    if (sess) sess.hidden = false;
    this.startTimer();
    this.render(true);
  },

  startTimer() {
    this.stopTimer();
    this._timer = setInterval(() => this.tick(), 1000);
  },

  stopTimer() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  },

  remaining() {
    return this.test ? Math.max(0, this.test.endsAt - Date.now()) : 0;
  },

  fmt(ms) {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },

  tick() {
    if (!this.test || this.test.done) { this.stopTimer(); return; }
    const left = this.remaining();
    const t = this.el('mt-clock');
    if (t) {
      t.textContent = this.fmt(left);
      t.classList.toggle('mt-clock-low', left < 60000);
    }
    if (left <= 0) {
      App.toast('Hết giờ! Bài thi đã được nộp.', 'info', 3000);
      this.submit(true);
    }
  },

  /** Play the current question's audio (counts toward the 2-play limit). Must run inside a tap. */
  play() {
    const q = this.test && this.test.qs[this.test.index];
    if (!q || !q.audio) return;
    if (q.plays >= this.MAX_PLAYS) { App.toast('Mỗi đoạn chỉ được nghe 2 lần, như đề thi thật.', 'info', 2200); return; }
    q.plays++;
    AudioEngine.speak(q.audio);
    const b = this.el('mt-play-count');
    if (b) b.textContent = `Còn ${this.MAX_PLAYS - q.plays} lần nghe`;
    const btn = this.el('mt-play');
    if (btn) btn.disabled = q.plays >= this.MAX_PLAYS;
  },

  render(autoplay = false) {
    const t = this.test;
    const sess = this.el('mocktest-session');
    if (!t || !sess) return;
    const q = t.qs[t.index];
    const esc = UI.esc.bind(UI);
    const answered = t.qs.filter((x) => x.choice !== null).length;
    let stem = '';
    if (q.audio) {
      stem = `
        <button class="rv-listen" id="mt-play" onclick="MockTest.play()" aria-label="Nghe" ${q.plays >= this.MAX_PLAYS ? 'disabled' : ''}>${Icon.svg('sound')}</button>
        <p class="rv-hint" id="mt-play-count">Còn ${this.MAX_PLAYS - q.plays} lần nghe</p>`;
    } else {
      stem = `<div class="${q.showHanzi ? 'mt-show-han hanzi' : 'rv-mean rv-mean-lg'}">${esc(q.show)}</div>${q.sub ? `<p class="cs-vi">${esc(q.sub)}</p>` : ''}`;
    }
    const opts = q.options.map((o, i) => `
      <button class="rv-opt mt-opt ${q.hanziOpts || q.sentenceOpts ? 'hanzi' : ''} ${q.sentenceOpts ? 'cs-opt-sentence' : ''} ${q.choice === i ? 'mt-chosen' : ''}"
        onclick="MockTest.choose(${i})" aria-pressed="${q.choice === i}">
        <span class="mt-letter">${'ABCD'[i]}</span><span>${esc(o.label)}</span>
      </button>`).join('');
    sess.innerHTML = `
      <div class="mt-top">
        <button class="icon-btn" onclick="MockTest.quit()" aria-label="Thoát bài thi">${Icon.svg('x')}</button>
        <div class="mt-top-mid">
          <span class="mt-section">HSK ${t.level} · ${this.SECTIONS[q.section]}</span>
          <div class="meter rv-meter" aria-hidden="true"><i style="width:${Math.round(answered / t.qs.length * 100)}%"></i></div>
        </div>
        <span class="mt-clock" id="mt-clock" role="timer" aria-label="Thời gian còn lại">${this.fmt(this.remaining())}</span>
      </div>
      <div class="rv-card mt-card">
        <span class="rv-tag">Câu ${q.n}/${t.qs.length}</span>
        <p class="mt-prompt">${esc(q.prompt)}</p>
        ${stem}
      </div>
      <div class="rv-options ${q.hanziOpts ? 'rv-options-hanzi' : ''}">${opts}</div>
      <div class="mt-nav">
        <button class="btn btn-outline" onclick="MockTest.go(${t.index - 1})" ${t.index === 0 ? 'disabled' : ''}>Câu trước</button>
        ${t.index < t.qs.length - 1
          ? `<button class="btn btn-primary" onclick="MockTest.go(${t.index + 1})">Câu tiếp</button>`
          : '<button class="btn btn-primary" onclick="MockTest.confirmSubmit()">Nộp bài</button>'}
      </div>
      <details class="mt-sheet">
        <summary>Bảng câu hỏi · đã làm ${answered}/${t.qs.length}</summary>
        <div class="mt-grid">${t.qs.map((x, i) => `<button class="mt-cell ${x.choice !== null ? 'done' : ''} ${i === t.index ? 'cur' : ''}" onclick="MockTest.go(${i})" aria-label="Câu ${i + 1}${x.choice !== null ? ', đã trả lời' : ''}">${i + 1}</button>`).join('')}</div>
        <button class="btn btn-ghost btn-block" onclick="MockTest.confirmSubmit()">Nộp bài sớm</button>
      </details>`;
    // Audio questions play once on arrival (we are inside the learner's tap)
    if (autoplay && q.audio && q.plays === 0) this.play();
  },

  choose(i) {
    const q = this.test && this.test.qs[this.test.index];
    if (!q || this.test.done) return;
    q.choice = i;
    this.render(false);
  },

  go(i) {
    if (!this.test || i < 0 || i >= this.test.qs.length) return;
    this.test.index = i;
    this.render(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  },

  async confirmSubmit() {
    const left = this.test.qs.filter((q) => q.choice === null).length;
    if (left) {
      const ok = await UI.confirm({ title: `Bạn còn ${left} câu chưa làm. Vẫn nộp bài?`, ok: 'Nộp bài', cancel: 'Làm tiếp' });
      if (!ok) return;
    }
    this.submit(false);
  },

  async quit() {
    const ok = await UI.confirm({ title: 'Thoát bài thi?', body: 'Kết quả lần này sẽ không được lưu.', ok: 'Thoát', cancel: 'Làm tiếp', danger: true });
    if (!ok) return;
    this.renderHub();
  },

  /** Exam-style scaled score from per-question correctness. */
  score(qs, level) {
    const c = this.CONFIG[level];
    const correct = qs.filter((q) => q.choice !== null && q.options[q.choice].ok).length;
    const bySection = {};
    qs.forEach((q) => {
      const s = bySection[q.section] = bySection[q.section] || { n: 0, ok: 0 };
      s.n++;
      if (q.choice !== null && q.options[q.choice].ok) s.ok++;
    });
    return { correct, total: qs.length, scaled: Math.round(correct / qs.length * c.max), bySection };
  },

  submit(timeUp) {
    const t = this.test;
    if (!t || t.done) return;
    t.done = true;
    this.stopTimer();
    const c = this.CONFIG[t.level];
    const s = this.score(t.qs, t.level);
    const passed = s.scaled >= c.pass;
    const wrong = t.qs.filter((q) => q.choice === null || !q.options[q.choice].ok);
    wrong.filter((q) => q.word).forEach((q) => StorageManager.updateWordSrs(q.word.id, 'again'));
    this.saveResult({
      level: t.level, date: new Date().toISOString().slice(0, 10), score: s.scaled, correct: s.correct, total: s.total,
      sections: Object.fromEntries(Object.entries(s.bySection).map(([k, v]) => [k, Math.round(v.ok / v.n * 100)])),
      seconds: Math.round((Date.now() - t.started) / 1000), timeUp: !!timeUp
    });
    StorageManager.addXP(20 + s.correct * 2, 'Thi thử HSK');
    StorageManager.recordDailyAction('quiz', 1);
    if (passed) AudioEngine.playVictorySound();
    this.renderResult(s, passed, wrong);
  },

  renderResult(s, passed, wrong) {
    const t = this.test;
    const c = this.CONFIG[t.level];
    const esc = UI.esc.bind(UI);
    const sess = this.el('mocktest-session');
    const bars = Object.entries(s.bySection).map(([k, v]) => {
      const pct = Math.round(v.ok / v.n * 100);
      return `<div class="mt-bar"><span>${this.SECTIONS[k]}</span><div class="meter"><i style="width:${pct}%" class="${pct >= 60 ? '' : 'mt-bar-low'}"></i></div><b>${v.ok}/${v.n}</b></div>`;
    }).join('');
    const weakest = Object.entries(s.bySection).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n)[0];
    const advice = {
      listen: 'Phần Nghe yếu nhất: mỗi ngày dành 5 phút cho Luyện nghe và Luyện thanh điệu, nghe lại bài khóa rồi đọc theo.',
      read: 'Phần Đọc hiểu yếu nhất: ôn thẻ đến hạn đều đặn và dùng Củng cố › Kiểm tra cụm bài để tìm bài đang hổng.',
      grammar: 'Phần Ngữ pháp yếu nhất: làm lại phần Ngữ pháp của các bài bị sai và học các nhóm Từ dễ nhầm.'
    }[weakest[0]];
    const review = wrong.map((q) => {
      const ans = q.options.find((o) => o.ok).label;
      const mine = q.choice === null ? 'Bỏ trống' : q.options[q.choice].label;
      const head = q.audio ? `<button class="cs-word" onclick="AudioEngine.speak(MockTest.test.qs[${q.n - 1}].audio)">${Icon.svg('sound')}<span class="hanzi">${esc(q.audio)}</span></button>`
        : `<p class="mt-rv-show ${q.showHanzi ? 'hanzi' : ''}">${esc(q.show)}</p>`;
      const extra = q.line ? `<small>${esc(q.line.vi)}</small>` : q.g ? `<small>${esc(q.g.grammarNote || '')}</small>` : q.word ? `<small>${esc(q.word.hanzi)} · ${esc(q.word.pinyin)} · ${esc(q.word.meaning)}</small>` : '';
      return `
        <li class="mt-rv">
          <span class="mt-rv-n">Câu ${q.n} · ${this.SECTIONS[q.section]}</span>
          ${head}
          <p><span class="mt-rv-bad">${esc(mine)}</span> → <span class="mt-rv-ok ${q.hanziOpts || q.sentenceOpts ? 'hanzi' : ''}">${esc(ans)}</span></p>
          ${extra}
        </li>`;
    }).join('');
    sess.innerHTML = `
      <div class="rv-summary">
        <div class="summary-trophy">${Icon.svg(passed ? 'trophy' : 'target')}</div>
        <h2>HSK ${t.level}: ${s.scaled}/${c.max}</h2>
        <p class="mt-verdict ${passed ? 'mt-pass' : 'mt-fail'}">${passed ? 'Đạt' : 'Chưa đạt'} (mức đạt ${c.pass}) · đúng ${s.correct}/${s.total} câu</p>
        <div class="mt-bars">${bars}</div>
        <p class="muted-sm">${esc(advice)}</p>
        <p class="muted-sm">${wrong.filter((q) => q.word).length} từ làm sai đã được đưa vào hàng ôn tập.</p>
        <div class="rv-summary-actions">
          <button class="btn btn-primary btn-block" onclick="MockTest.start(${t.level})">Thi lại đề mới</button>
          <button class="btn btn-ghost btn-block" onclick="MockTest.renderHub()">Về trang Thi thử</button>
        </div>
      </div>
      ${review ? `<h3 class="section-label">Xem lại ${wrong.length} câu sai</h3><ul class="mt-review">${review}</ul>` : '<p class="muted-sm mt-perfect">Không sai câu nào. Xuất sắc!</p>'}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
};

if (typeof window !== 'undefined') {
  window.MockTest = MockTest;
}
