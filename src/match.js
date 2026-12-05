/**
 * Fast Reflex Chinese Word Matching Game
 */
const MatchGame = {
  allWords: [],
  cards: [],
  selectedCard: null,
  matchedCount: 0,
  timerInterval: null,
  secondsElapsed: 0,

  init(allWords) {
    this.allWords = allWords || [];
  },

  startGame(scope = 'hsk1', pairCount = 8) {
    let pool = [...this.allWords];
    if (/^hsk\d$/.test(scope)) pool = pool.filter(w => w.hsk === +scope.slice(3));

    if (pool.length < pairCount) pool = this.allWords;

    const selected = [...pool].sort(() => 0.5 - Math.random()).slice(0, pairCount);
    
    // Create card pairs (Hanzi card + Meaning/Pinyin card)
    this.cards = [];
    selected.forEach(word => {
      this.cards.push({
        id: 'h_' + word.id,
        wordId: word.id,
        type: 'hanzi',
        text: word.hanzi,
        word
      });
      this.cards.push({
        id: 'm_' + word.id,
        wordId: word.id,
        type: 'meaning',
        text: word.meaning.split(/[,;]/)[0], // short meaning
        word
      });
    });

    // Shuffle cards
    this.cards.sort(() => 0.5 - Math.random());
    this.selectedCard = null;
    this.matchedCount = 0;
    this.secondsElapsed = 0;

    // Reset & start timer
    if (this.timerInterval) clearInterval(this.timerInterval);
    const timerEl = document.getElementById('match-timer');
    if (timerEl) timerEl.innerText = '0s';
    this.timerInterval = setInterval(() => {
      this.secondsElapsed++;
      if (timerEl) timerEl.innerText = `${this.secondsElapsed}s`;
    }, 1000);

    this.render();
  },

  handleCardClick(card, element) {
    if (element.classList.contains('matched') || element.classList.contains('selected')) return;

    if (!this.selectedCard) {
      // First card chosen
      this.selectedCard = { card, element };
      element.classList.add('selected');
      AudioEngine.playClickSound();
    } else {
      // Second card chosen
      if (this.selectedCard.card.id === card.id) return;

      const first = this.selectedCard;
      element.classList.add('selected');

      // Check match
      if (first.card.wordId === card.wordId && first.card.type !== card.type) {
        // MATCH! Speak synchronously in user gesture handler for mobile browser compatibility
        if (first.card.word && first.card.word.hanzi && typeof AudioEngine !== 'undefined' && AudioEngine.speak) {
          AudioEngine.speak(first.card.word.hanzi);
        }
        setTimeout(() => {
          first.element.classList.remove('selected');
          element.classList.remove('selected');
          first.element.classList.add('matched');
          element.classList.add('matched');
          AudioEngine.playCorrectSound();
          this.matchedCount++;

          if (this.matchedCount === this.cards.length / 2) {
            clearInterval(this.timerInterval);
            AudioEngine.playVictorySound();
            if (typeof StorageManager !== 'undefined' && StorageManager.addXP) {
              StorageManager.addXP(15, 'Hoàn thành ghép từ');
              StorageManager.recordDailyAction('vocab', 2);
            }
            if (typeof App !== 'undefined' && App.toast) {
              App.toast(`🎉 Chúc mừng! Bạn đã ghép đúng tất cả trong ${this.secondsElapsed} giây!`, 'success', 5000);
            } else {
              UI.alert('Hoàn thành!', `Bạn đã ghép xong trong ${this.secondsElapsed} giây.`);
            }
          }
        }, 150);
      } else {
        // WRONG MATCH
        setTimeout(() => {
          first.element.classList.remove('selected');
          element.classList.remove('selected');
          AudioEngine.playWrongSound();
        }, 350);
      }
      this.selectedCard = null;
    }
  },

  render() {
    const grid = document.getElementById('match-game-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const esc = (s) => (typeof UI !== 'undefined' ? UI.esc(s) : String(s));
    this.cards.forEach(c => {
      const cardEl = document.createElement('button');
      cardEl.type = 'button';
      cardEl.className = 'match-card';
      if (c.type === 'hanzi') {
        // Shrink long words so four columns still fit on a 360px phone
        const len = [...String(c.text)].length;
        const size = len <= 2 ? 'mc-l' : len === 3 ? 'mc-m' : 'mc-s';
        cardEl.innerHTML = `<span class="hanzi mc-han ${size}">${esc(c.text)}</span>`;
        cardEl.setAttribute('aria-label', `Chữ Hán ${c.text}`);
      } else {
        cardEl.innerHTML = `<span class="mc-text">${esc(c.text)}</span>`;
      }
      cardEl.onclick = () => this.handleCardClick(c, cardEl);
      grid.appendChild(cardEl);
    });
  }
};

if (typeof window !== 'undefined') {
  window.MatchGame = MatchGame;
}
