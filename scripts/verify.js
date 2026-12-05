#!/usr/bin/env node
/**
 * Permanent Runtime & Curriculum Verification Suite for Hán Ngữ Master
 * Runs app.bundle.js in a Node VM with a lightweight DOM mock to catch
 * curriculum data defects, audio/TTS regressions, and UI controller bugs.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function createMockEnvironment() {
  const elements = {};
  function makeEl(id, tag = 'div') {
    const children = [];
    const el = {
      id,
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
        toggle(c, force) {
          if (force === undefined) force = !this._set.has(c);
          if (force) this._set.add(c); else this._set.delete(c);
        }
      },
      children,
      innerHTML: '',
      innerText: '',
      textContent: '',
      value: '',
      disabled: false,
      clientWidth: 280,
      addEventListener() {},
      _attrs: {},
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      removeAttribute(k) { delete this._attrs[k]; },
      focus() {},
      getContext() {
        return { beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {} };
      },
      appendChild(child) {
        children.push(child);
        return child;
      },
      remove() { this._removed = true; },
      querySelectorAll(sel) {
        if (sel.includes('option[value^="lesson_"]')) {
          return children.filter((c) => !c._removed && String(c.value || '').startsWith('lesson_'));
        }
        return [];
      },
      cloneNode() {
        const c = makeEl('', tag);
        c.value = el.value;
        c.innerText = el.innerText;
        return c;
      },
      scrollIntoView() {}
    };
    if (id) elements[id] = el;
    return el;
  }

  const doc = {
    documentElement: { setAttribute() {}, getAttribute() { return 'light'; } },
    addEventListener() {},
    getElementById(id) { return elements[id] || makeEl(id); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    createElement(tag) { return makeEl('', tag); },
    activeElement: null,
    body: makeEl('body')
  };

  const win = {
    addEventListener() {},
    scrollTo() {},
    location: { hash: '', origin: 'https://han-ngu-master.vercel.app' },
    history: { state: null, pushState() {}, replaceState() {}, back() {} },
    navigator: {},
    localStorage: {
      _m: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
      setItem(k, v) { this._m[k] = String(v); },
      removeItem(k) { delete this._m[k]; }
    },
    document: doc
  };

  const sandbox = {
    window: win,
    document: doc,
    navigator: win.navigator,
    localStorage: win.localStorage,
    history: win.history,
    location: win.location,
    Audio: class MockAudio {
      pause() {}
      play() { return Promise.resolve(); }
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  };

  return { sandbox, elements, makeEl, win };
}

function run() {
  const dataCode = fs.readFileSync(path.join(ROOT, 'data.bundle.js'), 'utf8');
  const bundleCode = fs.readFileSync(path.join(ROOT, 'app.bundle.js'), 'utf8');
  const { sandbox, elements, makeEl, win } = createMockEnvironment();
  vm.createContext(sandbox);
  vm.runInContext(dataCode, sandbox);
  vm.runInContext(bundleCode, sandbox);

  const data = sandbox.window.CHINESE_DATA;
  const grammar = sandbox.window.GRAMMAR_DATA;
  const LessonBrowser = sandbox.window.LessonBrowser;
  const PinyinController = sandbox.window.PinyinController;
  const HanziController = sandbox.window.HanziController;
  const GrammarController = sandbox.window.GrammarController;
  const FlashcardController = sandbox.window.FlashcardController;
  const App = sandbox.window.App;

  // 1. Lessons & 732 Vocabulary completeness
  // HSK 1–2 core stays fixed; later levels are appended by src/data-hsk3.js
  const core = data.lessons.filter((l) => l.hsk <= 2);
  assert.strictEqual(core.length, 30, 'Expected 30 HSK 1-2 lessons');
  assert.strictEqual(core.reduce((a, l) => a + l.words.length, 0), 732, 'Expected 732 HSK 1-2 words (744 minus 12 duplicate entries removed in v18)');
  const ids = data.lessons.map((l) => l.id);
  ids.forEach((id, i) => assert.strictEqual(id, i + 1, `Lesson ids must be consecutive (got ${id} at #${i + 1})`));
  assert.strictEqual(data.total_words, data.all_words.length, 'total_words must equal all_words.length');
  assert.strictEqual(data.total_lessons, data.lessons.length, 'total_lessons must equal lessons.length');
  const wordIdSet = new Set();
  data.all_words.forEach((w) => { assert(!wordIdSet.has(w.id), `Duplicate word id ${w.id}`); wordIdSet.add(w.id); });
  for (const w of data.all_words) {
    assert(w.hanzi && w.hanzi.trim(), `Missing hanzi on ${w.id}`);
    assert(w.pinyin && w.pinyin.trim(), `Missing pinyin on ${w.id}`);
    assert(w.pos && w.pos.trim(), `Missing pos on ${w.id}`);
    assert(w.hanviet && w.hanviet.trim(), `Missing hanviet on ${w.id}`);
    assert(w.meaning && w.meaning.trim(), `Missing meaning on ${w.id}`);
  }

  // 2. Dialogue completeness, TTS <= 180 chars limit & character name/pinyin consistency
  const namePairs = [
    ['玛丽', ['mǎlì']],
    ['罗兰', ['luólán']],
    ['麦克', ['màikè']],
    ['张东', ['zhāng dōng', 'zhāngdōng']],
    ['田芳', ['tián fāng', 'tiánfāng']],
    ['大卫', ['dàwèi']]
  ];

  for (const lesson of data.lessons) {
    assert(Array.isArray(lesson.dialogue) && lesson.dialogue.length > 0, `Empty dialogue in lesson ${lesson.id}`);
    lesson.dialogue.forEach((d, idx) => {
      assert(d.speaker && d.zh && d.py && d.vi, `Missing dialogue field in L${lesson.id}[${idx}]`);
      assert(d.zh.length <= 180, `Dialogue line L${lesson.id}[${idx}] exceeds 180 chars (${d.zh.length})`);
      const pyLow = d.py.toLowerCase();
      for (const [zhName, pyVariants] of namePairs) {
        const hasZh = d.zh.includes(zhName);
        const hasPy = pyVariants.some((p) => pyLow.includes(p));
        assert.strictEqual(
          hasZh,
          hasPy,
          `Name/pinyin mismatch in L${lesson.id} dialogue[${idx}]: zh="${d.zh}" vs py="${d.py}"`
        );
      }
    });

    // 3. Every grammar theory point must contain a colon separating title & explanation
    assert(Array.isArray(lesson.grammar) && lesson.grammar.length > 0, `Empty grammar notes in lesson ${lesson.id}`);
    lesson.grammar.forEach((gp, idx) => {
      assert(gp.includes(':'), `Grammar note L${lesson.id}[${idx}] missing colon separator: "${gp}"`);
      const parts = gp.split(':');
      assert(parts[0].trim().length > 0, `Empty grammar title in L${lesson.id}[${idx}]`);
      assert(parts.slice(1).join(':').trim().length > 0, `Empty grammar body in L${lesson.id}[${idx}]`);
    });
  }

  // Slide notes (src/notes.js): every word note must point at a real word, every note has text
  const notes = sandbox.window.LESSON_NOTES;
  assert(notes && notes.words && notes.lessons, 'LESSON_NOTES missing');
  const wordIds = new Set(data.all_words.map((w) => w.id));
  for (const [id, arr] of Object.entries(notes.words)) {
    assert(wordIds.has(id), `Note attached to unknown word id ${id}`);
    arr.forEach((n) => assert(n.c && n.x && n.x.trim(), `Empty note on ${id}`));
  }
  for (const [lid, arr] of Object.entries(notes.lessons)) {
    assert(+lid === 0 || data.lessons.some((l) => l.id === +lid), `Notes for unknown lesson ${lid}`);
    arr.forEach((n) => assert(n.c && n.x && n.x.trim(), `Empty lesson note in ${lid}`));
  }

  // Grammar items sanity check
  assert(Array.isArray(grammar) && grammar.length >= 120, 'Expected >= 120 grammar exercises');
  for (const g of grammar) {
    assert(g.zh && g.py && g.vi && g.grammarNote, `Incomplete grammar exercise ${g.id}`);
  }

  // 4. LessonBrowser practice loop, Question 2..N reset & dialogue section rendering
  LessonBrowser.init(data.lessons);
  for (const lesson of data.lessons) {
    LessonBrowser.currentLesson = lesson;

    // Check section header rendering on dialogue tab
    LessonBrowser.renderDialogueTab();
    const dlgHtml = elements['lesson-dialogue-content'].innerHTML;
    const expectedSections = new Set(lesson.dialogue.map((d) => d.section).filter(Boolean));
    for (const sec of expectedSections) {
      assert(dlgHtml.includes('dialogue-section-header'), `Missing section header class in L${lesson.id}`);
    }

    // Check grammar & quiz modes
    for (const mode of ['vi_to_zh', 'zh_to_vi', 'reorder']) {
      LessonBrowser.startLessonPractice('grammar', mode);
      assert(LessonBrowser.practiceQuestions.length >= 2, `Expected >=2 grammar questions in L${lesson.id}`);
      if (mode !== 'reorder') {
        for (const q of LessonBrowser.practiceQuestions) {
          assert.strictEqual(q.choices.length, 4, `Expected 4 choices for ${q.id} (${mode})`);
          const expectedAns = mode === 'vi_to_zh' ? q.zh : q.vi;
          assert(q.choices.includes(expectedAns), `Expected answer missing in ${q.id} (${mode})`);
        }
      }
      // Answer Q1 -> advance to Q2 -> practiceIsAnswered MUST reset to false
      LessonBrowser.practiceIsAnswered = true;
      LessonBrowser.nextPracticeStep();
      assert.strictEqual(
        LessonBrowser.practiceIsAnswered,
        false,
        `practiceIsAnswered stayed true on Q2 for L${lesson.id} mode=${mode}`
      );
    }

    LessonBrowser.startLessonPractice('quiz');
    assert.strictEqual(LessonBrowser.practiceQuestions.length, lesson.words.length, `Quiz count mismatch in L${lesson.id}`);
    for (const q of LessonBrowser.practiceQuestions) {
      assert.strictEqual(q.choices.length, 4, `Expected 4 quiz choices in L${lesson.id}`);
      assert(q.choices.includes(q.correct), `Expected answer missing in quiz L${lesson.id}`);
    }
    LessonBrowser.practiceIsAnswered = true;
    LessonBrowser.nextPracticeStep();
    assert.strictEqual(
      LessonBrowser.practiceIsAnswered,
      false,
      `practiceIsAnswered stayed true on Q2 for L${lesson.id} quiz`
    );

    // Verify checkQuizAnswer populates feedback box
    const q2 = LessonBrowser.practiceQuestions[LessonBrowser.practiceIndex];
    LessonBrowser.checkQuizAnswer(q2.correct, makeEl('', 'button'));
    assert(
      elements['lesson-practice-feedback'].innerHTML.includes(q2.hanzi),
      `checkQuizAnswer should render feedback for L${lesson.id}`
    );
  }

  // 5. PinyinController: 23 initials, 36 finals, 5 tones with single-Hanzi sound
  assert.strictEqual(PinyinController.initials.length, 23, 'Expected 23 initials');
  assert.strictEqual(PinyinController.finals.length, 36, 'Expected 36 finals');
  assert.strictEqual(PinyinController.tones.length, 5, 'Expected 5 tones');
  for (const item of [...PinyinController.initials, ...PinyinController.finals, ...PinyinController.tones]) {
    assert(
      item.sound && /^[\u4e00-\u9fa5]$/.test(item.sound),
      `Invalid single-Hanzi sound for ${item.pinyin || item.name}: ${item.sound}`
    );
  }

  // 6. HanziController, App dashboard & idempotency guards
  HanziController.init('hanzi-writer-target');
  HanziController.loadCharacter('汉语', 1);
  assert.strictEqual(HanziController.currentWord, '汉语');
  assert.strictEqual(JSON.stringify(HanziController.currentWordChars), JSON.stringify(['汉', '语']));
  assert.strictEqual(HanziController.currentChar, '语');

  App.data = data;
  elements['hero-lesson-title'] = makeEl('hero-lesson-title');
  sandbox.window.StorageManager.getCurrentUser = () => ({
    lastActiveLesson: 5,
    xp: 100,
    streak: 2,
    wordProgress: {},
    completedLessons: [1]
  });
  App.updateDashboardStats();
  assert.strictEqual(elements['hero-lesson-title'].innerText, 'Bài 5: 这是王老师');

  // 6b. Review scope: queue only uses words from the chosen HSK levels / lessons
  const SM = sandbox.window.StorageManager;
  const realGetUser = SM.getCurrentUser;
  const past = Date.now() - 86400000;
  const scopeUser = { lastActiveLesson: 1, completedLessons: [], wordProgress: {}, reviewScope: null };
  data.all_words.filter((w) => w.lesson === 2 || w.lesson === 20 || w.lesson === 31)
    .forEach((w) => { scopeUser.wordProgress[w.id] = { srsLevel: 1, nextReview: past }; });
  SM.getCurrentUser = () => scopeUser;
  const byLevel = SM.getReviewQueue(data.all_words, 10, { levels: [1], lessons: [] });
  assert(byLevel.due.length > 0 && byLevel.due.every((w) => w.hsk === 1), 'Scope HSK1: due words must all be HSK 1');
  assert(byLevel.fresh.every((w) => w.hsk === 1), 'Scope HSK1: new words must all be HSK 1');
  const byLevels = SM.getReviewQueue(data.all_words, 10, { levels: [1, 3], lessons: [] });
  assert(byLevels.due.some((w) => w.hsk === 3) && !byLevels.due.some((w) => w.hsk === 2), 'Scope HSK1+3 must exclude HSK 2');
  const byLessons = SM.getReviewQueue(data.all_words, 10, { levels: [1, 2, 3], lessons: [20] });
  assert(byLessons.all.length > 0 && byLessons.all.every((w) => w.lesson === 20), 'Lesson scope must override levels');
  const fresh3 = SM.getReviewQueue(data.all_words, 10, { levels: [3], lessons: [] }).fresh;
  assert(fresh3.length === 10 && fresh3.every((w) => w.hsk === 3), 'Chosen HSK3 scope must offer new HSK 3 words even before reaching lesson 31');
  const noScope = SM.getReviewQueue(data.all_words, 10, null);
  assert(noScope.fresh.every((w) => w.lesson <= 1), 'Without a scope, new words come only from reached lessons');
  SM.getCurrentUser = realGetUser;

  // 6c. "Tự chọn nhiều bài" (Quiz / Grammar / Flashcard): any combination of lessons
  const SS = sandbox.window.ScopeSelect;
  const pick = { levels: [], lessons: [1, 3, 5, 6, 9] };
  const pickedWords = SS.filter(data.all_words, pick);
  assert(pickedWords.length > 0 && pickedWords.every((w) => pick.lessons.includes(w.lesson)), 'Custom lesson pick must only keep chosen lessons');
  assert.deepStrictEqual([...new Set(pickedWords.map((w) => w.lesson))].sort((a, b) => a - b), pick.lessons, 'Custom pick must include every chosen lesson');
  const pickedGrammar = SS.filter(grammar, pick);
  assert(pickedGrammar.length > 0 && pickedGrammar.every((g) => pick.lessons.includes(g.lesson)), 'Custom pick must filter grammar sentences too');
  assert.strictEqual(sandbox.window.ReviewScope.label(pick), 'Bài 1, 3, 5, 6, 9', 'Custom pick label');

  // 6d. Củng cố kiến thức: confusable sets, lesson clusters, consolidation mode
  const CF = sandbox.window.CONFUSABLES;
  const CS = sandbox.window.Consolidate;
  assert(Array.isArray(CF) && CF.length >= 12, 'Confusable sets missing');
  assert.strictEqual(new Set(CF.map((p) => p.id)).size, CF.length, 'Confusable set ids must be unique');
  CF.forEach((p) => {
    assert.strictEqual(p.rules.length, p.words.length, `${p.id}: one rule per word`);
    p.rules.forEach((r) => assert(p.words.includes(r.w) && r.ex && r.ex.zh && r.ex.py && r.ex.vi, `${p.id}: bad rule ${r.w}`));
    assert(p.items.length >= 5, `${p.id}: needs at least 5 items`);
    assert(data.lessons.some((l) => l.id === p.lesson), `${p.id}: unknown lesson ${p.lesson}`);
    p.items.forEach((it) => {
      assert.strictEqual(it.zh.split('＿').length, 2, `${p.id}: item must have exactly one blank: ${it.zh}`);
      assert(it.a.length && it.a.every((a) => p.words.includes(a)), `${p.id}: answer must be one of the set words: ${it.zh}`);
      assert(it.vi && it.why, `${p.id}: item needs vi + why: ${it.zh}`);
    });
  });
  const clusters = CS.clusters();
  const clustered = clusters.flatMap((c) => c.lessons).sort((a, b) => a - b);
  assert.strictEqual(JSON.stringify(clustered), JSON.stringify( data.lessons.map((l) => l.id).sort((a, b) => a - b)), 'Clusters must cover every lesson exactly once');
  assert(clusters.every((c) => c.lessons.length <= 5 && c.lessons.every((id) => data.lessons.find((l) => l.id === id).hsk === c.hsk)), 'A cluster stays inside one HSK level');
  assert.strictEqual(clusters[0].key, '1-5');

  const csUser = { lastActiveLesson: 28, completedLessons: [1, 2, 3], wordProgress: {}, reviewScope: null, dailyGoals: {} };
  const realSave = SM.saveCurrentUser;
  SM.getCurrentUser = () => csUser;
  SM.saveCurrentUser = () => {};
  assert.strictEqual(JSON.stringify(CS.reachedLevels()), '[1,2]', 'Lesson 28 reaches HSK 1 and 2');
  assert.strictEqual(CS.weakestCluster().key, '1-5', 'Untested: start with the first cluster');
  csUser.consolidation = { clusters: { '1-5': { score: 90 }, '6-10': { score: 60 }, '11-15': { score: 70 } } };
  assert.strictEqual(CS.weakestCluster().key, '6-10', 'Weakest tested cluster below 80% comes first');
  assert.strictEqual(CS.pairOfDay().id, CF.find((p) => p.lesson <= 28).id, 'First unlocked set is offered first');
  csUser.consolidation.pairs = { jiu_cai: { lvl: 0, n: 5, ok: 2, next: Date.now() - 1000 } };
  assert.strictEqual(CS.pairOfDay().id, 'jiu_cai', 'A due set comes before new sets');
  assert.strictEqual(CS.plan().length, 4, 'Daily plan has 4 tasks');
  assert.strictEqual(JSON.stringify(CS.checkSentences(CF[0], ['我不去。', 'hello', '我去。'])), '["ok","nohanzi","noword"]', 'Own-sentence check');
  const Prefs = sandbox.window.Prefs || sandbox.Prefs;
  if (Prefs) Prefs.data.newPerDay = 10;
  CS.render = () => {};
  const realToast = App.toast;
  App.toast = () => {};
  CS.toggleMode();
  assert.strictEqual(JSON.stringify(csUser.reviewScope), '{"levels":[1,2],"lessons":[]}', 'Mode on: review every reached course');
  if (Prefs) assert.strictEqual(Prefs.data.newPerDay, 20, 'Mode on: 20 new words a day');
  CS.toggleMode();
  assert.strictEqual(csUser.reviewScope, null, 'Mode off: previous scope restored');
  if (Prefs) assert.strictEqual(Prefs.data.newPerDay, 10, 'Mode off: previous daily limit restored');
  SM.getCurrentUser = realGetUser;
  SM.saveCurrentUser = realSave;
  App.toast = realToast;

  // v18 data hygiene: no word entered twice in one lesson, no decoy tile equal to an answer tile
  data.lessons.forEach((l) => {
    const seen = new Set();
    l.words.forEach((w) => {
      const key = `${w.hanzi}|${w.pinyin}|${w.meaning}`;
      assert(!seen.has(key), `Duplicate word in lesson ${l.id}: ${w.hanzi}`);
      seen.add(key);
    });
  });
  grammar.forEach((g) => (g.distractors || []).forEach((d) => assert(!(g.tokens || []).includes(d), `${g.id}: decoy "${d}" is also an answer tile`)));

  // Dictionary search ignores tones, spaces and Vietnamese diacritics
  const DC = sandbox.window.DictionaryController;
  const realUser2 = SM.getCurrentUser;
  SM.getCurrentUser = () => ({ customWords: [], bookmarks: [] });
  DC.allWords = data.all_words;
  DC.activeTab = 'all';
  DC.render = () => {};
  const found = (q) => { DC.search(q); return DC.currentResults.map((w) => w.hanzi); };
  ['nihao', 'ni hao', 'nǐ hǎo', 'NI HAO'].forEach((q) => assert.strictEqual(found(q)[0], '你好', `Search "${q}" must find 你好 first`));
  assert(found('xie xie').includes('谢谢'), 'Search "xie xie" must find 谢谢');
  assert(found('xin chao').includes('你好'), 'Vietnamese without diacritics must match');
  assert(found('lv').some((h) => h.includes('绿')), '"lv" must match lǜ');
  assert.strictEqual(found('你好')[0], '你好', 'Exact hanzi first');
  SM.getCurrentUser = realUser2;

  // Daily goal bonus is paid once, even though addXP re-reads the stored user
  {
    let stored = JSON.stringify({ xp: 0, dailyGoals: {} });
    const [g0, s0, t0, a0] = [SM.getCurrentUser, SM.saveCurrentUser, sandbox.window.App.toast, sandbox.window.App.updateDashboardStats];
    SM.getCurrentUser = () => JSON.parse(stored);
    SM.saveCurrentUser = (u) => { stored = JSON.stringify(u); };
    sandbox.window.App.toast = () => {};
    sandbox.window.App.updateDashboardStats = () => {};
    for (let i = 0; i < 15; i++) SM.recordDailyAction('vocab', 1);
    const u = JSON.parse(stored);
    assert.strictEqual(u.xp, 25, `Daily vocab goal must pay +25 XP once, got ${u.xp}`);
    assert.strictEqual(Object.values(u.dailyGoals)[0].vocab, 15, 'Every action must be counted');
    [SM.getCurrentUser, SM.saveCurrentUser, sandbox.window.App.toast, sandbox.window.App.updateDashboardStats] = [g0, s0, t0, a0];
  }

  // Mock test: 30 questions per level, each with exactly one correct and distinct options
  const MT = sandbox.window.MockTest;
  assert(MT, 'MockTest must be exported');
  [1, 2, 3].forEach((lv) => {
    for (let run = 0; run < 5; run++) {
      const qs = MT.build(lv);
      assert.strictEqual(qs.length, 30, `HSK ${lv} mock test must have 30 questions`);
      const secs = {};
      qs.forEach((q) => {
        secs[q.section] = (secs[q.section] || 0) + 1;
        assert(q.options.length >= 3, `HSK ${lv} ${q.kind}: at least 3 options`);
        assert.strictEqual(q.options.filter((o) => o.ok).length, 1, `HSK ${lv} ${q.kind}: exactly one correct option`);
        const labels = q.options.map((o) => String(o.label).trim());
        assert.strictEqual(new Set(labels).size, labels.length, `HSK ${lv} ${q.kind}: duplicate option "${labels.join(' | ')}"`);
        assert(labels.every(Boolean), `HSK ${lv} ${q.kind}: empty option`);
        if (q.kind === 'read_blank') assert(!q.show.includes(q.options.find((o) => o.ok).label), 'Blank answer must be removed from the sentence');
      });
      assert.strictEqual(secs.listen, 10, `HSK ${lv}: 10 listening questions`);
      const all = qs.map((q) => ({ ...q, choice: q.options.findIndex((o) => o.ok) }));
      assert.strictEqual(MT.score(all, lv).scaled, MT.CONFIG[lv].max, 'All correct = full marks');
      assert.strictEqual(MT.score(qs, lv).scaled, 0, 'Nothing answered = 0');
    }
  });

  // Speaking: score by characters recognised, not by substring
  const AE = sandbox.window.AudioEngine;
  assert(AE.speechScore('我很好你呢', '我').score < 0.5, 'Reading one character of a sentence must not pass');
  assert.strictEqual(AE.speechScore('你好', '你好').score, 1, 'Exact reading = 100%');
  assert.strictEqual(AE.speechScore('你好！', '你好').score, 1, 'Punctuation is ignored');
  assert.strictEqual(AE.bestSpeechMatch('谢谢', ['写写', '谢谢']).score, 1, 'Best of several alternatives is used');

  // Pinyin must not split a syllable ("z ài", "N éng")
  const splitPy = data.all_words.filter((w) => /(^|\s)[bpmfdtnlgkhjqxzcsryw]\s+[aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(w.pinyin));
  assert.strictEqual(splitPy.length, 0, `Broken pinyin: ${splitPy.map((w) => `${w.hanzi} [${w.pinyin}]`).join(', ')}`);

  let keydownCount = 0;
  win.addEventListener = (ev) => { if (ev === 'keydown') keydownCount++; };
  FlashcardController.setupListeners();
  FlashcardController.setupListeners();
  assert.strictEqual(keydownCount, 1, 'Flashcard keydown listener must bind once');

  const gSel = makeEl('grammar-scope-select', 'select');
  GrammarController.populateSelects(data.lessons);
  GrammarController.populateSelects(data.lessons);
  assert.strictEqual(gSel.children.filter((c) => !c._removed).length, data.lessons.length, 'Grammar scope must not duplicate lessons');

  // 7. Pipeline config files
  const vercelJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.strictEqual(vercelJson.outputDirectory, '.');
  assert(fs.existsSync(path.join(ROOT, '.claude/settings.json')), 'Missing .claude/settings.json');
  assert(fs.existsSync(path.join(ROOT, '.githooks/pre-commit')), 'Missing .githooks/pre-commit');
  assert.strictEqual(fs.lstatSync(path.join(ROOT, 'AGENTS.md')).isSymbolicLink(), false, 'AGENTS.md must be regular file');
  assert.strictEqual(
    fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8'),
    'AGENTS.md must stay synced with CLAUDE.md'
  );

  console.log(`VERIFICATION SUITE PASSED: ${data.lessons.length} lessons, ${data.all_words.length} words, ${grammar.length} grammar exercises, dialogues, Pinyin, and controllers OK.`);
}

run();
