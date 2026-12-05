/**
 * Speak: "Luyện nói" — shadowing with feedback.
 *
 *   Listen to the model → read aloud → see which characters the recogniser understood.
 *   Words come from the learner's review scope (studied words first); sentences are short
 *   dialogue lines from lessons already reached.
 *
 *   With speech recognition (Chrome, Edge, Safari): per-character marks + score (pass ≥ 80%).
 *   Without it (Firefox, some in-app browsers): record your voice with MediaRecorder, play it
 *   back next to the model and rate yourself. The score is about intelligibility, not a tone
 *   judgement: a wrong tone usually makes the recogniser pick another character.
 */
const Speak = {
  SESSION: 8,
  PASS: 0.8,
  mode: 'words',
  items: [],
  index: 0,
  results: [],
  _rec: null,
  _chunks: [],
  _audioUrl: null,

  supported() {
    return typeof AudioEngine !== 'undefined' && AudioEngine.speechSupported();
  },

  canRecord() {
    return typeof window !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  },

  maxLesson() {
    const user = StorageManager.getCurrentUser();
    return Math.max(1, (user && user.lastActiveLesson) || 1, ...(((user && user.completedLessons) || [])));
  },

  shuffle(a) {
    return a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  },

  /** Words: studied words inside the review scope first, then the earliest unseen ones. */
  wordPool() {
    const all = ((window.CHINESE_DATA && window.CHINESE_DATA.all_words) || []).filter((w) => typeof w.lesson === 'number' && w.hanzi && !/[（(／/…]/.test(w.hanzi));
    const scope = StorageManager.getReviewScope();
    let base = StorageManager.scopeWords(all, scope);
    if (!scope) base = base.filter((w) => w.lesson <= this.maxLesson());
    const progress = (StorageManager.getCurrentUser() || {}).wordProgress || {};
    const seen = this.shuffle(base.filter((w) => progress[w.id]));
    const unseen = base.filter((w) => !progress[w.id]).sort((a, b) => a.lesson - b.lesson);
    return [...seen, ...unseen].map((w) => ({ zh: w.hanzi, py: w.pinyin, vi: w.meaning, tag: `Bài ${w.lesson}` }));
  },

  /** Short dialogue lines (4–14 characters) from lessons reached / in scope. */
  linePool() {
    const scope = StorageManager.getReviewScope();
    const max = this.maxLesson();
    const out = [];
    ((window.CHINESE_DATA && window.CHINESE_DATA.lessons) || []).forEach((l) => {
      const inScope = scope
        ? (scope.lessons && scope.lessons.length ? scope.lessons.includes(l.id) : !scope.levels.length || scope.levels.includes(l.hsk))
        : l.id <= max;
      if (!inScope) return;
      (l.dialogue || []).forEach((d) => {
        const n = [...(d.zh || '')].filter((c) => /[一-鿿]/.test(c)).length;
        if (n >= 4 && n <= 14 && d.py && d.vi) out.push({ zh: d.zh, py: d.py, vi: d.vi, tag: `Bài ${l.id}` });
      });
    });
    return this.shuffle(out);
  },

  // ---------- views ----------
  open() {
    App.navigateTo('speak');
  },

  renderHub() {
    this.stopAll();
    const hub = document.getElementById('speak-hub');
    const sess = document.getElementById('speak-session');
    if (hub) hub.hidden = false;
    if (sess) { sess.hidden = true; sess.innerHTML = ''; }
    const note = document.getElementById('speak-support');
    if (note) {
      note.innerHTML = this.supported()
        ? `${Icon.svg('check')}<span>Trình duyệt này nhận được giọng nói: bạn sẽ thấy chữ nào đọc rõ, chữ nào chưa. Giọng nói được trình duyệt gửi tới dịch vụ nhận dạng của trình duyệt (Google hoặc Apple) để chuyển thành chữ.</span>`
        : this.canRecord()
          ? `${Icon.svg('mic')}<span>Trình duyệt này chưa nhận dạng được giọng nói. Bạn vẫn luyện được: ghi âm giọng mình, nghe lại cạnh giọng mẫu rồi tự chấm. Muốn có chấm tự động, hãy mở bằng Chrome, Edge hoặc Safari.</span>`
          : `${Icon.svg('x')}<span>Trình duyệt này không cho dùng micro. Hãy mở bằng Chrome, Edge hoặc Safari để luyện nói.</span>`;
      note.className = `speak-support ${this.supported() ? 'ok' : 'warn'}`;
    }
  },

  start(mode) {
    this.mode = mode;
    const pool = mode === 'lines' ? this.linePool() : this.wordPool();
    if (!pool.length) { App.toast('Chưa có nội dung để luyện trong phạm vi đang chọn.', 'info'); return; }
    this.items = pool.slice(0, this.SESSION);
    this.index = 0;
    this.results = [];
    App.navigateTo('speak');
    const hub = document.getElementById('speak-hub');
    const sess = document.getElementById('speak-session');
    if (hub) hub.hidden = true;
    if (sess) sess.hidden = false;
    this.render();
  },

  render() {
    const sess = document.getElementById('speak-session');
    if (!sess) return;
    const it = this.items[this.index];
    if (!it) { this.renderSummary(); return; }
    this.stopAll();
    const esc = UI.esc.bind(UI);
    const big = [...it.zh].length <= 4;
    sess.innerHTML = `
      <div class="rv-top">
        <button class="icon-btn" onclick="Speak.exit()" aria-label="Thoát">${Icon.svg('x')}</button>
        <div class="meter rv-meter" aria-hidden="true"><i style="width:${Math.round(this.index / this.items.length * 100)}%"></i></div>
        <span class="rv-count">${this.index + 1}/${this.items.length}</span>
      </div>
      <div class="rv-card sp-card">
        <span class="rv-tag">${this.mode === 'lines' ? 'Đọc câu' : 'Đọc từ'} · ${esc(it.tag)}</span>
        <div class="sp-target hanzi ${big ? 'sp-big' : ''}" id="sp-target">${esc(it.zh)}</div>
        <div class="py sp-py">${Tone.html(it.py)}</div>
        <p class="sp-vi">${esc(it.vi)}</p>
      </div>
      <div class="sp-actions">
        <button class="btn btn-outline" onclick="Speak.model()">${Icon.svg('sound')}<span>Nghe mẫu</span></button>
        <button class="btn btn-primary sp-mic" id="sp-mic" onclick="Speak.mic()" aria-live="polite">${Icon.svg('mic')}<span>${this.supported() ? 'Bấm rồi đọc to' : 'Ghi âm'}</span></button>
      </div>
      <div class="rv-feedback" id="sp-feedback" aria-live="polite"></div>
      <div class="rv-footer" id="sp-footer">
        <button class="btn btn-ghost btn-block" onclick="Speak.skip()">Bỏ qua câu này</button>
      </div>`;
  },

  model() {
    const it = this.items[this.index];
    if (it) AudioEngine.speak(it.zh);
  },

  mic() {
    if (this.supported()) this.recognize();
    else if (this.canRecord()) this.toggleRecord();
    else App.toast('Trình duyệt này không cho dùng micro.', 'warning', 3000);
  },

  setMic(label, on) {
    const b = document.getElementById('sp-mic');
    if (!b) return;
    b.classList.toggle('sp-listening', !!on);
    b.innerHTML = `${Icon.svg('mic')}<span>${label}</span>`;
  },

  // ---------- with speech recognition ----------
  recognize() {
    if (AudioEngine.isListening) { AudioEngine.stopListening(); return; }
    const it = this.items[this.index];
    this.setMic('Đang nghe… bấm để dừng', true);
    const ok = AudioEngine.listenOnce({
      onResult: (alts) => this.showResult(AudioEngine.bestSpeechMatch(it.zh, alts)),
      onError: (code) => {
        if (code === 'aborted') return;
        const msg = code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Hãy cho phép trình duyệt dùng micro để luyện nói.'
          : code === 'no-speech' ? 'Chưa nghe thấy gì. Bấm micro rồi đọc to, rõ hơn nhé.' : 'Không nhận dạng được lần này, hãy thử lại.';
        const fb = document.getElementById('sp-feedback');
        if (fb && !fb.innerHTML) { fb.className = 'rv-feedback bad'; fb.innerHTML = `<p>${UI.esc(msg)}</p>`; }
      },
      onEnd: () => this.setMic('Đọc lại', false)
    });
    if (!ok) this.setMic('Bấm rồi đọc to', false);
  },

  showResult(best) {
    const it = this.items[this.index];
    const esc = UI.esc.bind(UI);
    const pct = Math.round(best.score * 100);
    const pass = best.score >= this.PASS;
    const prev = this.results[this.index];
    if (!prev || pct > prev.pct) this.results[this.index] = { item: it, pct, pass, spoken: best.spoken };
    if (pass) AudioEngine.playCorrectSound(); else AudioEngine.playWrongSound();
    const target = document.getElementById('sp-target');
    if (target) {
      // marks cover only the Chinese characters; keep punctuation from the original line
      let k = 0;
      target.innerHTML = [...it.zh].map((c) => {
        const m = best.marks[k];
        if (m && m.c === c) { k++; return `<span class="${m.ok ? 'sp-ok' : 'sp-miss'}">${esc(c)}</span>`; }
        return esc(c);
      }).join('');
    }
    const fb = document.getElementById('sp-feedback');
    if (fb) {
      fb.className = `rv-feedback ${pass ? 'ok' : 'bad'}`;
      fb.innerHTML = `
        <div class="rv-fb-head">${Icon.svg(pass ? 'check' : 'x')}<b>${pass ? 'Rõ ràng' : 'Chưa rõ'} · ${pct}%</b></div>
        <p>Máy nghe được: <span class="hanzi">${esc(best.spoken || '…')}</span></p>
        ${pass ? '' : '<p class="muted-sm">Chữ màu đỏ là chữ máy chưa nghe ra. Nghe mẫu, chú ý thanh điệu của chữ đó, rồi đọc lại.</p>'}`;
    }
    this.showNext();
  },

  // ---------- without speech recognition: record and self-rate ----------
  async toggleRecord() {
    if (this._rec && this._rec.state === 'recording') { this._rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this._chunks = [];
      this._rec = new MediaRecorder(stream);
      this._rec.ondataavailable = (e) => { if (e.data && e.data.size) this._chunks.push(e.data); };
      this._rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (this._audioUrl) URL.revokeObjectURL(this._audioUrl);
        this._audioUrl = URL.createObjectURL(new Blob(this._chunks, { type: this._rec.mimeType || 'audio/webm' }));
        this.setMic('Ghi âm lại', false);
        this.showSelfRate();
      };
      this._rec.start();
      this.setMic('Đang ghi… bấm để dừng', true);
      // stop automatically after 8 seconds
      setTimeout(() => { if (this._rec && this._rec.state === 'recording') this._rec.stop(); }, 8000);
    } catch (e) {
      App.toast('Hãy cho phép trình duyệt dùng micro để luyện nói.', 'warning', 3200);
    }
  },

  playMine() {
    if (!this._audioUrl) return;
    const a = new Audio(this._audioUrl);
    a.play().catch(() => {});
  },

  showSelfRate() {
    const fb = document.getElementById('sp-feedback');
    if (!fb) return;
    fb.className = 'rv-feedback';
    fb.innerHTML = `
      <div class="sp-compare">
        <button class="btn btn-outline btn-sm" onclick="Speak.playMine()">${Icon.svg('play')}<span>Giọng của bạn</span></button>
        <button class="btn btn-outline btn-sm" onclick="Speak.model()">${Icon.svg('sound')}<span>Giọng mẫu</span></button>
      </div>
      <p class="muted-sm">So sánh hai giọng rồi tự chấm:</p>
      <div class="sp-rate">
        <button class="btn btn-outline btn-sm" onclick="Speak.selfRate(0.4)">Chưa giống</button>
        <button class="btn btn-outline btn-sm" onclick="Speak.selfRate(0.7)">Gần giống</button>
        <button class="btn btn-primary btn-sm" onclick="Speak.selfRate(1)">Giống</button>
      </div>`;
  },

  selfRate(score) {
    const it = this.items[this.index];
    const pct = Math.round(score * 100);
    this.results[this.index] = { item: it, pct, pass: score >= this.PASS, self: true };
    this.next();
  },

  // ---------- flow ----------
  showNext() {
    const footer = document.getElementById('sp-footer');
    if (footer) {
      footer.innerHTML = `<button class="btn btn-primary btn-block" onclick="Speak.next()">${this.index + 1 < this.items.length ? 'Câu tiếp' : 'Xem kết quả'}</button>`;
    }
  },

  skip() {
    this.results[this.index] = this.results[this.index] || { item: this.items[this.index], pct: 0, pass: false, skipped: true };
    this.next();
  },

  next() {
    this.index++;
    this.render();
  },

  stopAll() {
    if (typeof AudioEngine !== 'undefined' && AudioEngine.isListening) AudioEngine.stopListening();
    if (this._rec && this._rec.state === 'recording') { try { this._rec.stop(); } catch (e) { /* ignore */ } }
  },

  renderSummary() {
    const sess = document.getElementById('speak-session');
    const esc = UI.esc.bind(UI);
    const done = this.results.filter(Boolean);
    const avg = done.length ? Math.round(done.reduce((a, r) => a + r.pct, 0) / done.length) : 0;
    const passed = done.filter((r) => r.pass).length;
    StorageManager.addXP(5 + passed * 3, 'Luyện nói');
    StorageManager.recordDailyAction('speech', Math.max(1, passed));
    AudioEngine.playVictorySound();
    const retry = done.filter((r) => !r.pass);
    sess.innerHTML = `
      <div class="rv-summary">
        <div class="summary-trophy">${Icon.svg(avg >= 80 ? 'trophy' : 'mic')}</div>
        <h2>${avg >= 80 ? 'Phát âm rất rõ!' : 'Xong lượt luyện nói'}</h2>
        <div class="due-row">
          <div><b>${passed}/${this.items.length}</b><span>câu rõ</span></div>
          <div><b>${avg}%</b><span>trung bình</span></div>
          <div><b>+${5 + passed * 3}</b><span>XP</span></div>
        </div>
        ${retry.length ? `<div class="cs-review-list"><h4>Nên luyện lại</h4>${retry.map((r) => `<button class="cs-word" onclick="AudioEngine.speak(this.dataset.zh)" data-zh="${esc(r.item.zh)}"><span class="hanzi">${esc(r.item.zh)}</span><span class="py">${Tone.html(r.item.py)}</span><span>${r.skipped ? 'bỏ qua' : r.pct + '%'}</span></button>`).join('')}</div>` : ''}
        <div class="rv-summary-actions">
          <button class="btn btn-primary btn-block" onclick="Speak.start('${this.mode}')">Luyện thêm ${this.SESSION} ${this.mode === 'lines' ? 'câu' : 'từ'}</button>
          <button class="btn btn-ghost btn-block" onclick="Speak.exit()">Về trang Luyện nói</button>
        </div>
      </div>`;
  },

  exit() {
    this.stopAll();
    this.renderHub();
  }
};

if (typeof window !== 'undefined') {
  window.Speak = Speak;
}
