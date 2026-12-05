/**
 * Dictionary Search & Custom Vocabulary Notebook
 */
const DictionaryController = {
  allWords: [],
  currentResults: [],
  activeTab: 'all', // 'all', 'bookmarks', 'custom'

  init(allWords) {
    this.allWords = allWords || [];
    this.search('');
  },

  setTab(tab) {
    this.activeTab = tab;
    document.querySelectorAll('.dict-tab-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById(`dict-tab-${tab}`);
    if (btn) btn.classList.add('active');
    
    const query = document.getElementById('dict-search-input').value;
    this.search(query);
  },

  /**
   * Accent-insensitive key: "Nǐ hǎo" -> "ni hao", "xin chào" -> "xin chao", "lǜ" / "nü" -> "lv" / "nv".
   * Learners on phones usually type pinyin without tones and Vietnamese without diacritics.
   */
  fold(s) {
    return String(s || '').toLowerCase()
      .replace(/[ǖǘǚǜü]/g, 'v')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[0-9]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  /** Folded search keys for a word, cached on first use. */
  keys(w) {
    if (!this._keys) this._keys = new WeakMap();
    let k = this._keys.get(w);
    if (!k) {
      const py = this.fold(w.pinyin);
      k = { py, pyTight: py.replace(/[\s'’\-]/g, ''), meaning: this.fold(w.meaning), hanviet: this.fold(w.hanviet) };
      this._keys.set(w, k);
    }
    return k;
  },

  /** 0 = exact match, 1 = starts with the query, 2 = contains it, -1 = no match. */
  matchRank(w, raw, fq, fqTight) {
    if (w.hanzi && raw && w.hanzi.includes(raw)) return w.hanzi === raw ? 0 : w.hanzi.startsWith(raw) ? 1 : 2;
    if (!fq) return -1;
    const k = this.keys(w);
    if (fqTight && k.pyTight.includes(fqTight)) return k.pyTight === fqTight ? 0 : k.pyTight.startsWith(fqTight) ? 1 : 2;
    for (const field of [k.hanviet, k.meaning]) {
      if (!field.includes(fq)) continue;
      const parts = field.split(/\s*[,;/]\s*/);
      return parts.includes(fq) ? 0 : field.startsWith(fq) ? 1 : 2;
    }
    return -1;
  },

  search(query) {
    const q = (query || '').trim().toLowerCase();
    const user = StorageManager.getCurrentUser() || {};
    const customWords = user.customWords || [];
    const combined = [...customWords, ...this.allWords];

    let filtered = combined;
    if (this.activeTab === 'bookmarks') {
      filtered = filtered.filter(w => StorageManager.isBookmarked(w.id));
    } else if (this.activeTab === 'custom') {
      filtered = filtered.filter(w => w.isCustom);
    }

    if (q) {
      const fq = this.fold(q);
      const fqTight = /[一-鿿]/.test(q) ? '' : fq.replace(/[\s'’\-]/g, '');
      filtered = filtered
        .map((w, i) => ({ w, i, r: this.matchRank(w, q, fq, fqTight) }))
        .filter((x) => x.r >= 0)
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((x) => x.w);
    }

    this.currentResults = filtered;
    this.render();
  },

  render() {
    const container = document.getElementById('dict-container');
    const countEl = document.getElementById('dict-result-count');
    if (!container) return;

    if (countEl) countEl.innerText = `${this.currentResults.length} từ`;

    if (!this.currentResults.length) {
      container.innerHTML = `
        <div style="text-align:center; padding:2rem 1rem; color:var(--text-muted); font-size:0.85rem;">
          Không tìm thấy từ vựng nào phù hợp.
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="vocab-cards-list vocab-v2">
        ${this.currentResults.slice(0, 100).map(w => {
          const isFav = StorageManager.isBookmarked(w.id);
          const arg = typeof jsArg === 'function' ? jsArg(w.hanzi) : w.hanzi;
          const esc = (v) => UI.esc(v);
          return `
            <div class="vocab-item-card">
              <button class="vocab-play" onclick="AudioEngine.speak('${arg}')" aria-label="Nghe ${esc(w.hanzi)}">${Icon.svg('sound')}</button>
              <div class="vocab-item-info">
                <div class="vocab-line">
                  <span class="vocab-item-hanzi hanzi">${w.hanzi}</span>
                  <span class="vocab-item-py py">${Tone.html(w.pinyin)}</span>
                </div>
                <div class="vocab-item-mean">${esc(w.meaning)}</div>
                <div class="vocab-item-meta">
                  ${w.hanviet ? `<span class="hv-badge">${esc(w.hanviet)}</span>` : ''}
                  ${w.pos ? `<span class="pos-badge">${esc(w.pos)}</span>` : ''}
                  ${typeof w.lesson === 'number' ? `<span class="pos-badge">Bài ${w.lesson}</span>` : ''}
                  ${w.isCustom ? '<span class="hv-badge">Tự thêm</span>' : ''}
                </div>
                ${w.example ? `<div class="vocab-example">${esc(w.example)}</div>` : ''}
                ${typeof Notes !== 'undefined' ? Notes.wordBlock(w.id) : ''}
              </div>
              <div class="vocab-actions">
                <button class="icon-btn" onclick="App.navigateTo('writer'); HanziController.loadCharacter('${arg}');" aria-label="Tập viết ${esc(w.hanzi)}" title="Tập viết">${Icon.svg('pen')}</button>
                <button class="icon-btn ${isFav ? 'on' : ''}" onclick="DictionaryController.toggleBookmark('${w.id}', this)" aria-label="Lưu ${esc(w.hanzi)}" aria-pressed="${isFav}" title="Lưu vào Sổ tay">${Icon.svg(isFav ? 'starFill' : 'star')}</button>
                ${w.isCustom ? `<button class="icon-btn" onclick="DictionaryController.deleteCustom('${w.id}')" aria-label="Xóa từ ${esc(w.hanzi)}" title="Xóa">${Icon.svg('x')}</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${this.currentResults.length > 100 ? '<p style="text-align:center; padding:1rem; font-size:0.8rem; color:var(--text-muted);">Hiển thị 100 từ đầu tiên. Hãy gõ từ khóa để lọc chi tiết hơn.</p>' : ''}
    `;
  },

  toggleBookmark(wordId, btn) {
    const isNow = StorageManager.toggleBookmark(wordId);
    btn.innerHTML = Icon.svg(isNow ? 'starFill' : 'star');
    btn.classList.toggle('on', isNow);
    btn.setAttribute('aria-pressed', isNow ? 'true' : 'false');
  },

  async deleteCustom(wordId) {
    const ok = await UI.confirm({ title: 'Xóa từ này khỏi Sổ tay?', body: 'Từ tự thêm sẽ bị xóa và không khôi phục được.', ok: 'Xóa', danger: true });
    if (ok) {
      StorageManager.deleteCustomWord(wordId);
      this.search(document.getElementById('dict-search-input').value);
      App.updateDashboardStats();
    }
  },

  openAddModal(pushHistory = true) {
    document.getElementById('add-word-modal').classList.add('active');
    if (pushHistory && window.location.hash !== '#add-word') {
      history.pushState({ type: 'modal', modal: 'add-word' }, '', '#add-word');
    }
  },

  closeAddModal(triggerHistoryBack = true) {
    document.getElementById('add-word-modal').classList.remove('active');
    if (triggerHistoryBack && window.location.hash === '#add-word') {
      history.back();
    }
  },

  handleSaveCustomWord(e) {
    e.preventDefault();
    const hanzi = document.getElementById('custom-hanzi').value;
    const pinyin = document.getElementById('custom-pinyin').value;
    const hanviet = document.getElementById('custom-hanviet').value;
    const meaning = document.getElementById('custom-meaning').value;
    const pos = document.getElementById('custom-pos').value;

    if (!hanzi || !meaning) {
      App.toast('Vui lòng nhập Chữ Hán và Nghĩa.', 'warning');
      return;
    }

    StorageManager.addCustomWord({ hanzi, pinyin, hanviet, meaning, pos });
    this.closeAddModal();
    document.getElementById('add-word-form').reset();
    this.search(document.getElementById('dict-search-input').value);
    App.updateDashboardStats();
  },

  exportBackup() {
    const data = StorageManager.getCurrentUser() || {};
    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chinese_app_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
};

if (typeof window !== 'undefined') {
  window.DictionaryController = DictionaryController;
}
