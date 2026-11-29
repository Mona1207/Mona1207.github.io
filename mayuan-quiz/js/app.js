/* ========== 马原期末通 App ========== */
(function () {
  'use strict';

  var QD = {
    chapters: [window.QUIZ_CH0, window.QUIZ_CH1, window.QUIZ_CH2, window.QUIZ_CH3,
               window.QUIZ_CH4, window.QUIZ_CH5, window.QUIZ_CH6, window.QUIZ_CH7],
    bikao: window.QUIZ_BIKAO
  };
  var MEM = { terms: window.MEM_TERMS, jian: window.MEM_JIAN, lun: window.MEM_LUN };
  var MEM_FOCUS = window.MEM_FOCUS || { terms: [], jian: [], lun: [] };   // 重点条目下标
  var MEM_HL = window.MEM_HL || {};                                     // 'cat:idx' -> 荧光标注片段
  var CAT_NAME = { terms: '名词解释', jian: '简答题', lun: '论述题' };
  var MEM_TOTAL = MEM.terms.length + MEM.jian.length + MEM.lun.length;

  function isFocus(cat, i) { return MEM_FOCUS[cat] && MEM_FOCUS[cat].indexOf(i) >= 0; }
  /* 把原文中的重点片段转成荧光笔标记：先转义再包 <mark>，只替换最短必要片段 */
  function markHl(text, cat, i) {
    var s = esc(text);
    var parts = MEM_HL[cat + ':' + i] || [];
    parts.forEach(function (p) {
      var ep = esc(p);
      s = s.split(ep).join('<mark class="hl">' + ep + '</mark>');
    });
    return s;
  }

  /* ---------- 题库注册 ---------- */
  var QREG = {}; // id -> question (带元信息)
  function reg(id, q, type, chapterId, chapterTitle) {
    QREG[id] = {
      id: id, type: type, q: q.q, options: q.options || null,
      answer: q.answer, chapterId: chapterId, chapterTitle: chapterTitle
    };
    return QREG[id];
  }
  QD.chapters.forEach(function (c, ci) {
    c.single.forEach(function (q, i) { reg('c' + ci + '_s' + i, q, 'single', c.id, c.title); });
    c.multi.forEach(function (q, i) { reg('c' + ci + '_m' + i, q, 'multi', c.id, c.title); });
    c.judge.forEach(function (q, i) { reg('c' + ci + '_j' + i, q, 'judge', c.id, c.title); });
  });
  var bikaoMulti = QD.bikao.multi.map(function (q, i) { return reg('bk_m' + i, q, 'multi', '必考', '期末必考'); });

  var TYPE_NAME = { single: '单选题', multi: '多选题', judge: '判断题' };

  /* ---------- 本地存储 ---------- */
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { localStorage.setItem(k, JSON.stringify(v)); }
  var progress = load('myq_progress', {});   // id -> 'right'|'wrong'
  var wrongBook = load('myq_wrong', {});     // id -> 1
  var favBook = load('myq_fav', {});         // id -> 1
  var reciteDone = load('myq_recite', {});   // key -> 1
  var stats = load('myq_stats', { total: 0, right: 0, days: {}, exams: [] });
  var settings = load('myq_settings', { autoNext: true });   // 答题设置：autoNext=答完自动跳题
  var hist = load('myq_hist', {});           // id -> { n: 做题次数, w: 错次数, d: 最后作答日期 }
  // 老数据迁移：只有 progress 没有 hist 时，按"做过 1 次"补齐，错的记 1 次错
  if (!Object.keys(hist).length && Object.keys(progress).length) {
    Object.keys(progress).forEach(function (id) {
      hist[id] = { n: 1, w: progress[id] === 'wrong' ? 1 : 0 };
    });
    save('myq_hist', hist);
  }
  function saveSettings() { save('myq_settings', settings); }

  /* 题目历史状态：0 未做 / 1 做过没错 / 2 错过 1 次 / 3 二刷仍错（久错） */
  function qLevel(id) {
    var h = hist[id];
    if (!h || !h.n) return 0;
    if (h.w >= 2) return 3;
    if (h.w === 1) return 2;
    return 1;
  }
  function qChip(id) {
    var h = hist[id];
    if (!h || !h.n) return '<span class="qchip new">未做</span>';
    if (wrongBook[id]) {
      if (h.w >= 2) return '<span class="qchip rep">久错 ' + h.w + ' 次</span>';
      return '<span class="qchip wrong">错 ' + h.w + ' 次</span>';
    }
    if (h.w >= 1) return '<span class="qchip fixed">已订正' + (h.w >= 2 ? '·曾错' + h.w : '') + '</span>';
    return '<span class="qchip done">做过 ' + h.n + ' 次</span>';
  }

  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function recordAnswer(q, right) {
    var first = !progress[q.id];
    progress[q.id] = right ? 'right' : 'wrong';
    if (right) { delete wrongBook[q.id]; } else { wrongBook[q.id] = 1; }
    // 做题次数 / 错次数累计，用于"错过""二刷仍错（久错）"标记
    var h = hist[q.id] || (hist[q.id] = { n: 0, w: 0 });
    h.n++; if (!right) h.w++;
    h.d = today();
    if (first) {
      stats.total++; if (right) stats.right++;
    }
    // 当天统计（跨天重做老题时当天记录可能还不存在，先兜底建一条）
    var td = stats.days[today()] || (stats.days[today()] = { answered: 0, right: 0 });
    td.answered++; if (right) td.right++;
    save('myq_progress', progress); save('myq_wrong', wrongBook); save('myq_stats', stats); save('myq_hist', hist);
  }

  /* ---------- 工具 ---------- */
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function shuffle(arr) { var a = arr.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(t._tm); t._tm = setTimeout(function () { t.classList.add('hidden'); }, 1600);
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }

  /* ---------- 路由 ---------- */
  var view = document.getElementById('view');
  var backBtn = document.getElementById('btn-back');
  var titleEl = document.getElementById('topbar-title');
  var navStack = [];
  var current = null;
  var VIEWS = {};

  function go(name, params, title, isTab) {
    if (current && current.timerId) { clearInterval(current.timerId); }
    if (current && current.autoT) { clearTimeout(current.autoT); }
    if (current && !isTab) navStack.push(current);
    if (isTab) navStack = [];
    current = { name: name, params: params || {} };
    render();
    titleEl.textContent = title || '马原期末通';
    backBtn.classList.toggle('hidden', navStack.length === 0);
    window.scrollTo(0, 0);
  }
  function back() {
    if (current && current.timerId) { clearInterval(current.timerId); current.timerId = null; }
    if (current && current.autoT) { clearTimeout(current.autoT); current.autoT = null; }
    var prev = navStack.pop();
    if (!prev) return;
    current = prev;
    render();
    titleEl.textContent = prev.title || '马原期末通';
    backBtn.classList.toggle('hidden', navStack.length === 0);
  }
  backBtn.addEventListener('click', back);

  function render() {
    var fn = VIEWS[current.name];
    view.innerHTML = '';
    if (fn) fn(view, current.params);
  }

  /* ---------- Tab 栏 ---------- */
  var tabs = document.querySelectorAll('#tabbar .tab');
  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      var name = t.getAttribute('data-tab');
      setActiveTab(name);
      var map = { home: 'home', quiz: 'chapters', recite: 'reciteHome', exam: 'examSetup', me: 'me' };
      var titles = { home: '马原期末通', quiz: '章节刷题', recite: '背诵模式', exam: '模拟考试', me: '我的' };
      go(map[name], {}, titles[name], true);
    });
  });
  function setActiveTab(name) {
    tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === name); });
  }

  /* ==================================================
   * 视图：首页
   * ================================================== */
  function allChapterQuestions() {
    var all = [];
    QD.chapters.forEach(function (c, ci) {
      ['s', 'm', 'j'].forEach(function (p) {
        var n = p === 's' ? c.single.length : p === 'm' ? c.multi.length : c.judge.length;
        for (var i = 0; i < n; i++) all.push('c' + ci + '_' + p + i);
      });
    });
    return all;
  }
  var ALL_IDS = allChapterQuestions();
  var TOTAL_Q = ALL_IDS.length;

  function doneCount() { return Object.keys(progress).filter(function (k) { return QREG[k]; }).length; }
  function rightCount() { return Object.keys(progress).filter(function (k) { return progress[k] === 'right' && QREG[k]; }).length; }
  function wrongCount() { return Object.keys(wrongBook).filter(function (k) { return QREG[k]; }).length; }
  function favCount() { return Object.keys(favBook).filter(function (k) { return QREG[k]; }).length; }
  /* 二刷仍错（久错）：当前仍是错题，且累计错过多于 1 次 */
  function repWrongIds() {
    return Object.keys(wrongBook).filter(function (k) { return QREG[k] && hist[k] && hist[k].w >= 2; });
  }
  function onceWrongIds() {
    return Object.keys(hist).filter(function (k) { return QREG[k] && hist[k].w === 1; });
  }
  /* 曾错但已订正：错过至少一次，现在已不在错题本里 */
  function fixedIds() {
    return Object.keys(hist).filter(function (k) { return QREG[k] && hist[k].w >= 1 && !wrongBook[k]; });
  }

  VIEWS.home = function (root) {
    var done = doneCount(), right = rightCount();
    var p = pct(done, TOTAL_Q);
    var acc = pct(right, done);
    var td = stats.days[today()] || { answered: 0 };
    var wrong = wrongCount();

    var hero = el(
      '<div class="hero">' +
        '<div class="hero-greet" id="greet"></div>' +
        '<div class="hero-title">马原期末 · 一战通关</div>' +
        '<div class="hero-sub">章节题库 · 必考冲刺 · 背诵卡片 · 模拟考试<br>共收录 ' + TOTAL_Q + ' 道客观题 / ' + QD.bikao.single.length + ' 条必考速记 / ' + MEM_TOTAL + ' 张背诵卡</div>' +
        '<div class="hero-stats">' +
          '<div class="ring-wrap">' +
            '<svg width="84" height="84"><circle cx="42" cy="42" r="36" stroke="rgba(255,255,255,.22)" stroke-width="7" fill="none"/>' +
            '<circle cx="42" cy="42" r="36" stroke="#F5DFA0" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="' + (2 * Math.PI * 36) + '" stroke-dashoffset="' + (2 * Math.PI * 36 * (1 - p / 100)) + '"/></svg>' +
            '<div class="ring-txt">' + p + '%<small>刷题进度</small></div>' +
          '</div>' +
          '<div class="hero-nums">' +
            '<div class="hnum"><b>' + done + '</b><span>已刷题</span></div>' +
            '<div class="hnum"><b>' + acc + '%</b><span>正确率</span></div>' +
            '<div class="hnum"><b>' + td.answered + '</b><span>今日刷题</span></div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
    var h = new Date().getHours();
    var greet = h < 6 ? '夜深了，注意休息' : h < 12 ? '早上好，开始元气满满的复习' : h < 18 ? '下午好，保持刷题节奏' : '晚上好，临阵磨枪不快也光';
    hero.querySelector('#greet').textContent = greet;
    root.appendChild(hero);

    root.appendChild(el('<div class="section-title">快速入口<small>刷题 / 背诵 / 模考</small></div>'));
    var grid = el('<div class="entry-grid"></div>');
    var entries = [
      { tab: 'quiz', ico: '✎', bg: 'linear-gradient(135deg,#9E1B1B,#C04A2A)', h: '章节刷题', p: '绪论+七章 · 单选/多选/判断', go: function () { setActiveTab('quiz'); go('chapters', {}, '章节刷题', true); } },
      { ico: '★', bg: 'linear-gradient(135deg,#C9862B,#E3B04B)', h: '必考冲刺', p: QD.bikao.single.length + '条速记 + 必考多选', tag: '高频', go: function () { go('bikaoHome', {}, '必考冲刺'); } },
      { tab: 'recite', ico: '❝', bg: 'linear-gradient(135deg,#5A4632,#8A6F4D)', h: '背诵模式', p: '名词解释 · 简答 · 论述', go: function () { setActiveTab('recite'); go('reciteHome', {}, '背诵模式', true); } },
      { tab: 'exam', ico: '⏱', bg: 'linear-gradient(135deg,#2E5E4E,#4A8A6A)', h: '模拟考试', p: '40题 · 45分钟 · 全真自测', go: function () { setActiveTab('exam'); go('examSetup', {}, '模拟考试', true); } },
      { ico: '✗', bg: 'linear-gradient(135deg,#A03A3A,#C46A5A)', h: '错题本', p: wrong + ' 道待攻克 · 久错 ' + repWrongIds().length + ' 道', tag: wrong ? '待复习' : '', go: function () { go('wrongBook', { st: 'pending' }, '错题本'); } },
      { ico: '↻', bg: 'linear-gradient(135deg,#8C2F2F,#B04A3A)', h: '久错专练', p: repWrongIds().length + ' 道二刷仍错 · 反复错的重点', tag: repWrongIds().length ? '硬骨头' : '', go: function () { go('wrongBook', { st: 'rep' }, '久错专练'); } },
      { ico: '♥', bg: 'linear-gradient(135deg,#B08A3A,#D9B25A)', h: '我的收藏', p: '收藏的题目与背诵卡', go: function () { go('favBook', {}, '我的收藏'); } }
    ];
    entries.forEach(function (e) {
      var c = el('<div class="entry-card">' + (e.tag ? '<span class="e-tag">' + e.tag + '</span>' : '') +
        '<div class="e-ico" style="background:' + e.bg + '">' + e.ico + '</div><h3>' + e.h + '</h3><p>' + e.p + '</p></div>');
      c.addEventListener('click', e.go);
      grid.appendChild(c);
    });
    root.appendChild(grid);

    root.appendChild(el('<div class="section-title">章节进度<small>点章节直接开刷</small></div>'));
    var list = el('<div class="chapter-list"></div>');
    QD.chapters.forEach(function (c, ci) {
      var ids = ALL_IDS.filter(function (id) { return id.indexOf('c' + ci + '_') === 0; });
      var dn = ids.filter(function (id) { return progress[id]; }).length;
      var card = chapterCard(c, dn, ids.length, ci);
      list.appendChild(card);
    });
    root.appendChild(list);
  };

  function chapterCard(c, done, total, ci) {
    var p = pct(done, total);
    var num = ci === 0 ? '绪' : '一二三四五六七'[ci - 1];
    var card = el(
      '<div class="chapter-card">' +
        '<div class="chapter-top">' +
          '<div class="chapter-badge">' + num + '</div>' +
          '<div class="chapter-info"><h3>' + c.id + ' ' + esc(c.title) + '</h3><p>单选 ' + c.single.length + ' · 多选 ' + c.multi.length + ' · 判断 ' + c.judge.length + '</p></div>' +
          '<div class="chapter-arrow">›</div>' +
        '</div>' +
        '<div class="progress-line"><i style="width:' + p + '%"></i></div>' +
        '<div class="progress-meta"><span>已完成 ' + done + '/' + total + '</span><span>' + p + '%</span></div>' +
      '</div>'
    );
    card.addEventListener('click', function () { go('chapterDetail', { ci: ci }, c.id + ' ' + c.title); });
    return card;
  }

  /* ==================================================
   * 视图：章节列表 / 章节详情
   * ================================================== */
  VIEWS.chapters = function (root) {
    var list = el('<div class="chapter-list"></div>');
    QD.chapters.forEach(function (c, ci) {
      var ids = ALL_IDS.filter(function (id) { return id.indexOf('c' + ci + '_') === 0; });
      var dn = ids.filter(function (id) { return progress[id]; }).length;
      list.appendChild(chapterCard(c, dn, ids.length, ci));
    });
    root.appendChild(list);
  };

  VIEWS.chapterDetail = function (root, params) {
    var c = QD.chapters[params.ci];
    var types = [
      { t: 'single', h: '单项选择题', p: '四选一 · 基础必拿分', n: c.single.length, bg: 'linear-gradient(135deg,#9E1B1B,#C04A2A)', ico: 'A' },
      { t: 'multi', h: '多项选择题', p: '少选错选均不得分 · 拉开差距', n: c.multi.length, bg: 'linear-gradient(135deg,#C9862B,#E3B04B)', ico: 'M' },
      { t: 'judge', h: '判断题', p: '辨析对错 · 快速过考点', n: c.judge.length, bg: 'linear-gradient(135deg,#2E5E4E,#4A8A6A)', ico: 'J' },
      { t: 'all', h: '混合模式', p: '三种题型打乱一起刷', n: c.single.length + c.multi.length + c.judge.length, bg: 'linear-gradient(135deg,#5A4632,#8A6F4D)', ico: '混' }
    ];
    var wrap = el('<div class="type-list"></div>');
    types.forEach(function (tp) {
      if (!tp.n) return;
      var qs = getChapterQuestions(params.ci, tp.t);
      var dn = qs.filter(function (q) { return progress[q.id]; }).length;
      var wn = qs.filter(function (q) { return wrongBook[q.id]; }).length;
      var rn = qs.filter(function (q) { return hist[q.id] && hist[q.id].w >= 2; }).length;
      var sub = '<div class="type-sub"><span>做过 ' + dn + ' / ' + tp.n + '</span>' +
        (wn ? '<span class="ts-w">待攻克 ' + wn + '</span>' : '') +
        (rn ? '<span class="ts-r">久错 ' + rn + '</span>' : '') + '</div>';
      var card = el('<div class="type-card"><div class="type-ico" style="background:' + tp.bg + '">' + tp.ico + '</div>' +
        '<div class="type-info"><h3>' + tp.h + '</h3><p>' + tp.p + '</p>' + sub + '</div><span class="type-count">' + tp.n + ' 题</span></div>');
      card.addEventListener('click', function () {
        go('player', { questions: qs.map(function (q) { return q.id; }), title: c.id + ' · ' + tp.h, mode: 'chapter' }, c.id + ' · ' + tp.h);
      });
      wrap.appendChild(card);
    });
    root.appendChild(wrap);
  };

  function getChapterQuestions(ci, t) {
    var c = QD.chapters[ci], out = [];
    function push(arr, p) { arr.forEach(function (q, i) { out.push(QREG['c' + ci + '_' + p + i]); }); }
    if (t === 'single' || t === 'all') push(c.single, 's');
    if (t === 'multi' || t === 'all') push(c.multi, 'm');
    if (t === 'judge' || t === 'all') push(c.judge, 'j');
    return out;
  }

  /* ==================================================
   * 视图：必考冲刺
   * ================================================== */
  VIEWS.bikaoHome = function (root) {
    var wrap = el('<div class="type-list"></div>');
    var items = [
      { ico: '★', bg: 'linear-gradient(135deg,#C9862B,#E3B04B)', h: '必考速记卡', p: QD.bikao.single.length + ' 个期末必考知识点 · 看题回忆答案', n: QD.bikao.single.length + ' 条', go: function () { go('quick', {}, '必考速记'); } },
      { ico: 'M', bg: 'linear-gradient(135deg,#9E1B1B,#C04A2A)', h: '必考多选题', p: QD.bikao.multi.length + ' 道历年必考多选 · 直接开刷', n: QD.bikao.multi.length + ' 题', go: function () { go('player', { questions: bikaoMulti.map(function (q) { return q.id; }), mode: 'chapter' }, '必考多选题'); } }
    ];
    items.forEach(function (tp) {
      var card = el('<div class="type-card"><div class="type-ico" style="background:' + tp.bg + '">' + tp.ico + '</div>' +
        '<div class="type-info"><h3>' + tp.h + '</h3><p>' + tp.p + '</p></div><span class="type-count">' + tp.n + '</span></div>');
      card.addEventListener('click', tp.go);
      wrap.appendChild(card);
    });
    root.appendChild(wrap);
  };

  /* ---------- 必考速记翻卡 ---------- */
  VIEWS.quick = function (root) {
    var order = QD.bikao.single.map(function (_, i) { return i; });
    var state = { idx: 0, order: order, shuffled: false, revealed: false };

    function draw() {
      root.innerHTML = '';
      var item = QD.bikao.single[state.order[state.idx]];
      var head = el('<div class="quiz-head"><div class="quiz-progress"><div class="bar"><i style="width:' + pct(state.idx + 1, state.order.length) + '%"></i></div>' +
        '<div class="txt"><span>必考速记</span><span>' + (state.idx + 1) + ' / ' + state.order.length + '</span></div></div></div>');
      root.appendChild(head);

      var card = el('<div class="quick-card"><div class="qc-q">' + esc(item.q) + '？</div>' +
        (state.revealed ? '<div class="qc-a">' + esc(item.answer) + '</div>' : '<div class="qc-tip">点击卡片查看答案</div>') + '</div>');
      card.addEventListener('click', function () { state.revealed = !state.revealed; draw(); });
      root.appendChild(card);

      var nav = el('<div class="recite-nav">' +
        '<button class="btn btn-ghost" id="q-prev">上一张</button>' +
        '<button class="btn btn-gold" id="q-shuffle">' + (state.shuffled ? '顺序' : '乱序') + '</button>' +
        '<button class="btn btn-primary" id="q-next">下一张</button></div>');
      root.appendChild(nav);
      nav.querySelector('#q-prev').addEventListener('click', function () { if (state.idx > 0) { state.idx--; state.revealed = false; draw(); } });
      nav.querySelector('#q-next').addEventListener('click', function () { if (state.idx < state.order.length - 1) { state.idx++; state.revealed = false; draw(); } else { toast('已经刷完全部速记卡'); } });
      nav.querySelector('#q-shuffle').addEventListener('click', function () {
        state.shuffled = !state.shuffled;
        state.order = state.shuffled ? shuffle(order) : order;
        state.idx = 0; state.revealed = false; draw();
      });
    }
    draw();
  };

  /* ==================================================
   * 视图：答题引擎
   * params: questions=[id], mode='chapter'|'exam', examSeconds
   * ================================================== */
  VIEWS.player = function (root, params) {
    var ids = params.questions;
    var qs = ids.map(function (id) { return QREG[id]; }).filter(Boolean);
    var isExam = params.mode === 'exam';
    var state = {
      idx: 0,
      answers: {},   // id -> {sel:[], locked, right}
      deadline: isExam ? Date.now() + (params.examSeconds || 2700) * 1000 : null
    };
    var timerInt = null;

    function curQ() { return qs[state.idx]; }
    function answered() { return Object.keys(state.answers).length; }

    function draw() {
      if (timerInt) { clearInterval(timerInt); timerInt = null; }
      if (state._autoT) { clearTimeout(state._autoT); state._autoT = null; }   // 手动翻页时取消待执行的自动跳题
      root.innerHTML = '';
      var q = curQ();
      var st = state.answers[q.id];

      // 头部
      var headHtml = '<div class="quiz-head"><div class="quiz-progress"><div class="bar"><i style="width:' + pct(state.idx + 1, qs.length) + '%"></i></div>' +
        '<div class="txt"><span>' + esc(params.title || '') + '</span><span>' + (state.idx + 1) + ' / ' + qs.length + '</span></div></div>' +
        '<div class="quiz-actions">' +
        (isExam ? '<span class="exam-timer" id="exam-timer">--:--</span>' : '') +
        '<button class="mini-btn' + (favBook[q.id] ? ' on' : '') + '" id="btn-fav">' + (favBook[q.id] ? '★ 已收藏' : '☆ 收藏') + '</button>' +
        (isExam ? '' : '<button class="mini-btn' + (settings.autoNext ? ' on' : '') + '" id="btn-auto">' + (settings.autoNext ? '⚡ 自动' : '⚡ 手动') + '</button>') +
        '<button class="mini-btn" id="btn-sheet">答题卡</button></div></div>';
      var head = el(headHtml);
      root.appendChild(head);
      if (!isExam) head.querySelector('#btn-auto').addEventListener('click', function () {
        settings.autoNext = !settings.autoNext; saveSettings();
        toast(settings.autoNext ? '已开启：答完自动跳下一题' : '已关闭自动跳题');
        draw();
      });
      head.querySelector('#btn-fav').addEventListener('click', function () {
        if (favBook[q.id]) { delete favBook[q.id]; toast('已取消收藏'); } else { favBook[q.id] = 1; toast('已收藏'); }
        save('myq_fav', favBook); draw();
      });
      head.querySelector('#btn-sheet').addEventListener('click', openSheet);

      if (isExam) {
        var timerEl = head.querySelector('#exam-timer');
        function tick() {
          var left = Math.max(0, Math.round((state.deadline - Date.now()) / 1000));
          var mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
          timerEl.textContent = mm + ':' + ss;
          if (left <= 0) { clearInterval(timerInt); submitExam(); }
        }
        tick(); timerInt = setInterval(tick, 1000);
        state._timer = timerInt;
        current.timerId = timerInt;
      }

      // 题卡
      var h = hist[q.id];
      var tryTxt = h && h.n ? '<span class="qchip info">第 ' + ((st && st.locked) ? h.n : h.n + 1) + ' 次作答</span>' : '';
      var card = el('<div class="qcard"><span class="q-type">' + TYPE_NAME[q.type] + '</span>' + qChip(q.id) + tryTxt + '<div class="q-stem">' + esc(q.q) + '</div></div>');
      root.appendChild(card);

      if (q.type === 'judge') {
        var jb = el('<div class="judge-btns">' +
          '<button class="judge-btn t" data-v="√">√<small>正确</small></button>' +
          '<button class="judge-btn f" data-v="×">×<small>错误</small></button></div>');
        card.appendChild(jb);
        jb.querySelectorAll('.judge-btn').forEach(function (b) {
          b.addEventListener('click', function () {
            if (st && st.locked) return;
            lockAnswer([b.getAttribute('data-v')]);
          });
        });
        if (st && st.locked) paintJudge(card, q, st);
      } else {
        var optWrap = el('<div class="options"></div>');
        q.options.forEach(function (o) {
          var opt = el('<div class="opt" data-k="' + o.key + '"><span class="key">' + o.key + '</span><span>' + esc(o.text) + '</span></div>');
          opt.addEventListener('click', function () {
            if (st && st.locked) return;
            if (q.type === 'single') {
              lockAnswer([o.key]);
            } else {
              if (!st) st = state.answers[q.id] = { sel: [], locked: false };
              var i = st.sel.indexOf(o.key);
              if (i >= 0) st.sel.splice(i, 1); else st.sel.push(o.key);
              paintMulti(card, q, st);
            }
          });
          optWrap.appendChild(opt);
        });
        card.appendChild(optWrap);

        if (q.type === 'multi') {
          var confirmBtn = el('<button class="btn btn-gold" style="width:100%;margin-top:14px" id="btn-confirm">确认答案</button>');
          confirmBtn.addEventListener('click', function () {
            if (!st || !st.sel.length) { toast('请先选择选项'); return; }
            lockAnswer(st.sel.slice());
          });
          card.appendChild(confirmBtn);
          if (st && st.locked) confirmBtn.classList.add('hidden');
          if (st) paintMulti(card, q, st);
        }
        if (st && st.locked) paintChoice(card, q, st);
      }

      // 答案条
      if (st && st.locked && !isExam) {
        var rightTxt = q.type === 'judge' ? (q.answer === '√' ? '正确 √' : '错误 ×') : q.answer.split('').join('、');
        var bar = el('<div class="answer-bar">' + (st.right ? '✓ 回答正确！' : '✗ 回答错误，已加入错题本。') + ' 正确答案：<b>' + rightTxt + '</b></div>');
        card.appendChild(bar);
      }

      // 底部导航
      var foot = el('<div class="quiz-foot">' +
        '<button class="btn btn-ghost" id="btn-prev"' + (state.idx === 0 ? ' disabled' : '') + '>上一题</button>' +
        (isExam && state.idx === qs.length - 1
          ? '<button class="btn btn-gold" id="btn-submit">交卷</button>'
          : '<button class="btn btn-primary" id="btn-next">' + (state.idx === qs.length - 1 ? '完成' : '下一题') + '</button>') +
        '</div>');
      root.appendChild(foot);
      var prev = foot.querySelector('#btn-prev');
      if (prev) prev.addEventListener('click', function () { if (state.idx > 0) { state.idx--; draw(); } });
      var next = foot.querySelector('#btn-next');
      if (next) next.addEventListener('click', function () {
        if (state.idx < qs.length - 1) { state.idx++; draw(); }
        else { toast('本轮刷题完成，继续保持！'); back(); }
      });
      var submit = foot.querySelector('#btn-submit');
      if (submit) submit.addEventListener('click', function () {
        if (answered() < qs.length) {
          if (confirm('还有 ' + (qs.length - answered()) + ' 题未作答，确定交卷？')) submitExam();
        } else submitExam();
      });
    }

    function lockAnswer(sel) {
      var q = curQ();
      var right;
      if (q.type === 'judge') right = sel[0] === q.answer;
      else right = sel.slice().sort().join('') === q.answer.split('').sort().join('');
      state.answers[q.id] = { sel: sel, locked: true, right: right };
      if (!isExam) recordAnswer(q, right);
      draw();
      // 自动跳题：判分后短暂停留（答错停久一点便于看清正确答案），再进入下一题
      if (!isExam && settings.autoNext) {
        var delay = right ? 800 : 1500;
        var autoT = setTimeout(function () {
          if (!current || current.name !== 'player' || current.params !== params) return;
          if (state.idx < qs.length - 1) { state.idx++; draw(); }
          else { toast('本轮刷题完成，继续保持！'); back(); }
        }, delay);
        state._autoT = autoT; current.autoT = autoT;
      }
    }

    function paintChoice(card, q, st) {
      card.querySelectorAll('.opt').forEach(function (opt) {
        var k = opt.getAttribute('data-k');
        var isAns = q.answer.indexOf(k) >= 0;
        var isSel = st.sel.indexOf(k) >= 0;
        if (isAns) opt.classList.add('right');
        else if (isSel) opt.classList.add('wrong');
        else opt.classList.add('dim');
      });
    }
    function paintMulti(card, q, st) {
      card.querySelectorAll('.opt').forEach(function (opt) {
        var k = opt.getAttribute('data-k');
        opt.classList.toggle('sel', st.sel.indexOf(k) >= 0);
      });
      if (st.locked) paintChoice(card, q, st);
    }
    function paintJudge(card, q, st) {
      card.querySelectorAll('.judge-btn').forEach(function (b) {
        var v = b.getAttribute('data-v');
        if (v === q.answer) b.classList.add('right');
        else if (st.sel[0] === v) b.classList.add('wrong');
        else b.classList.add('dim');
      });
    }

    function openSheet() {
      var mask = document.getElementById('sheet-mask');
      var drawer = document.getElementById('sheet-drawer');
      var grid = document.getElementById('sheet-grid');
      grid.innerHTML = '';
      qs.forEach(function (q, i) {
        var st = state.answers[q.id];
        var cls = 'sheet-cell';
        if (i === state.idx) cls += ' cur';
        if (st && st.locked) cls += st.right ? ' right' : ' wrong';
        else if (st && st.sel && st.sel.length) cls += ' done';
        var hh = hist[q.id];
        var dot = hh ? '<u class="hdot ' + (hh.w >= 2 ? 'rep' : hh.w === 1 ? 'wrong' : 'done') + '"></u>' : '';
        var cell = el('<div class="' + cls + '">' + (i + 1) + dot + '</div>');
        cell.addEventListener('click', function () { state.idx = i; closeSheet(); draw(); });
        grid.appendChild(cell);
      });
      mask.classList.remove('hidden'); drawer.classList.remove('hidden');
      var close = function () { closeSheet(); };
      mask.onclick = close;
      document.getElementById('sheet-close').onclick = close;
    }
    function closeSheet() {
      document.getElementById('sheet-mask').classList.add('hidden');
      document.getElementById('sheet-drawer').classList.add('hidden');
    }

    function submitExam() {
      if (state._timer) clearInterval(state._timer);
      // 判分并记录
      var score = 0, full = 0, nRight = 0;
      qs.forEach(function (q) {
        var st = state.answers[q.id];
        var w = q.type === 'single' ? 2 : q.type === 'multi' ? 3 : 1;
        full += w;
        var right = false;
        if (st && st.locked) right = st.right;
        else if (st && st.sel && st.sel.length && q.type === 'multi') {
          right = st.sel.slice().sort().join('') === q.answer.split('').sort().join('');
        }
        if (right) { score += w; nRight++; }
        recordAnswer(q, right);
      });
      stats.exams.push({ date: today(), score: score, full: full });
      save('myq_stats', stats);
      go('examResult', { score: score, full: full, nRight: nRight, total: qs.length, ids: ids }, '考试结果');
    }

    draw();
  };

  /* ==================================================
   * 视图：错题本 / 收藏
   * ================================================== */
  function questionBook(root, ids, emptyMsg, label, opts) {
    opts = opts || {};
    if (!ids.length) {
      root.appendChild(el('<div class="empty"><div class="e-emoji">🎉</div><p>' + emptyMsg + '</p></div>'));
      return;
    }
    var list = el('<div class="chapter-list"></div>');
    ids.forEach(function (id, i) {
      var q = QREG[id];
      var h = hist[id] || { n: 0, w: 0 };
      var meta = esc(q.chapterTitle) + ' · 正确答案：' + (q.type === 'judge' ? (q.answer === '√' ? '正确' : '错误') : q.answer) +
        (h.n ? ' · 做过 ' + h.n + ' 次' : '') + (h.w ? ' · 错 ' + h.w + ' 次' : '');
      var card = el('<div class="chapter-card"><div class="chapter-top">' +
        '<div class="chapter-badge" style="font-size:.7rem">' + TYPE_NAME[q.type][0] + '</div>' +
        '<div class="chapter-info"><h3 style="white-space:normal;line-height:1.5">' + esc(q.q) + '</h3>' +
        '<p class="q-meta">' + qChip(id) + '<span class="qm-txt">' + meta + '</span></p></div>' +
        '<div class="chapter-arrow">›</div></div></div>');
      card.addEventListener('click', function () {
        go('player', { questions: [id], mode: 'chapter' }, '第 ' + (i + 1) + ' 题');
      });
      list.appendChild(card);
    });
    root.appendChild(list);
    var allBtn = el('<button class="btn btn-primary" style="width:100%;margin-top:16px">' + (opts.practice || (label || '全部') + '重练') + '（' + ids.length + ' 题）</button>');
    allBtn.addEventListener('click', function () {
      go('player', { questions: shuffle(ids), mode: 'chapter' }, opts.practice || '重练');
    });
    root.appendChild(allBtn);
  }

  VIEWS.wrongBook = function (root, params) {
    var stFilter = (params && params.st) || 'pending';
    var typeFilter = 'all';
    var TYPES = [['all', '全部'], ['single', '单选'], ['multi', '多选'], ['judge', '判断']];
    var ST = [['pending', '待攻克'], ['rep', '久错'], ['fixed', '已订正']];
    var ST_NAME = { pending: '待攻克', rep: '久错', fixed: '已订正' };
    var PRACTICE = { pending: '开始练习', rep: '久错连刷', fixed: '复习巩固' };
    var EMPTY = {
      pending: '当前没有待攻克的错题！<br>错题答对后会自动移到「已订正」。',
      rep: '还没有二刷仍错的题，说明错题都记牢了 👍',
      fixed: '还没有订正过的错题。<br>答错一次再答对，题目会出现在这里。'
    };

    function stIds(s) {
      if (s === 'rep') return repWrongIds();
      if (s === 'fixed') return fixedIds();
      return Object.keys(wrongBook).filter(function (k) { return QREG[k]; });
    }

    function draw() {
      root.innerHTML = '';
      var base = stIds(stFilter);

      // 状态筛选条：待攻克 / 久错 / 已订正
      var segSt = el('<div class="seg seg-lg"></div>');
      ST.forEach(function (p) {
        var b = el('<button class="seg-btn' + (stFilter === p[0] ? ' active' : '') + '">' + p[1] + '<small>' + stIds(p[0]).length + '</small></button>');
        b.addEventListener('click', function () { stFilter = p[0]; draw(); });
        segSt.appendChild(b);
      });
      root.appendChild(segSt);
      root.appendChild(el('<div class="seg-tip">久错 = 同一道题累计答错 2 次以上，属于最容易反复踩坑的题</div>'));

      // 题型筛选条
      if (!base.some(function (id) { return QREG[id].type === typeFilter; })) typeFilter = 'all';
      var counts = { all: base.length, single: 0, multi: 0, judge: 0 };
      base.forEach(function (id) { counts[QREG[id].type]++; });
      var seg = el('<div class="seg"></div>');
      TYPES.forEach(function (p) {
        var b = el('<button class="seg-btn' + (typeFilter === p[0] ? ' active' : '') + '">' + p[1] + '<small>' + counts[p[0]] + '</small></button>');
        b.addEventListener('click', function () { typeFilter = p[0]; draw(); });
        seg.appendChild(b);
      });
      root.appendChild(seg);

      var ids = typeFilter === 'all' ? base : base.filter(function (id) { return QREG[id].type === typeFilter; });
      var typeLabel = typeFilter === 'all' ? '' : { single: '单选', multi: '多选', judge: '判断' }[typeFilter];
      questionBook(root, ids, EMPTY[stFilter], typeLabel, { practice: PRACTICE[stFilter] + (typeLabel ? '·' + typeLabel : '') });
    }
    draw();
  };
  VIEWS.favBook = function (root) {
    var ids = Object.keys(favBook).filter(function (k) { return QREG[k]; });
    questionBook(root, ids, '还没有收藏题目。<br>刷题时点击右上角「☆ 收藏」即可。');
  };

  /* ==================================================
   * 视图：背诵
   * ================================================== */
  VIEWS.reciteHome = function (root) {
    var cats = [
      { key: 'terms', h: '名词解释', p: MEM.terms.length + ' 个核心概念 · 考试默写题源', n: MEM.terms.length, ico: '名', bg: 'linear-gradient(135deg,#9E1B1B,#C04A2A)' },
      { key: 'jian', h: '简答题', p: MEM.jian.length + ' 道高频简答 · 按点拿分', n: MEM.jian.length, ico: '简', bg: 'linear-gradient(135deg,#C9862B,#E3B04B)' },
      { key: 'lun', h: '论述题', p: MEM.lun.length + ' 道压轴论述 · 背熟直接默写', n: MEM.lun.length, ico: '论', bg: 'linear-gradient(135deg,#2E5E4E,#4A8A6A)' }
    ];
    var wrap = el('<div class="type-list"></div>');
    cats.forEach(function (c) {
      var done = MEM[c.key].filter(function (_, i) { return reciteDone[c.key + i]; }).length;
      var fn = (MEM_FOCUS[c.key] || []).length;
      var card = el('<div class="type-card"><div class="type-ico" style="background:' + c.bg + '">' + c.ico + '</div>' +
        '<div class="type-info"><h3>' + c.h + '<span class="f-tag">重点 ' + fn + '</span></h3><p>' + c.p + '</p>' +
        '<div class="type-sub"><span>已掌握 ' + done + ' / ' + c.n + '</span></div></div>' +
        '<div class="type-acts"><button class="mini-btn" data-list="' + c.key + '">目录</button></div></div>');
      card.addEventListener('click', function () { go('flashcard', { cat: c.key }, c.h); });
      card.querySelector('[data-list]').addEventListener('click', function (e) {
        e.stopPropagation();
        go('reciteList', { cat: c.key }, c.h + ' · 目录');
      });
      wrap.appendChild(card);
    });
    root.appendChild(wrap);

    root.appendChild(el('<div class="section-title">背诵菜单<small>按重点 / 掌握情况挑着背</small></div>'));
    var todoN = MEM_TOTAL - Object.keys(reciteDone).length;
    var focusN = (MEM_FOCUS.terms || []).length + (MEM_FOCUS.jian || []).length + (MEM_FOCUS.lun || []).length;
    var menu = el('<div class="menu-list">' +
      '<div class="menu-item" id="r-focus"><div class="m-ico" style="background:#FDF6E3">★</div>重点条目速背<span class="m-badge">' + focusN + ' 条</span></div>' +
      '<div class="menu-item" id="r-todo"><div class="m-ico" style="background:var(--red-bg)">◻</div>还没掌握的<span class="m-badge">' + todoN + ' 条</span></div>' +
      '<div class="menu-item" id="r-all"><div class="m-ico" style="background:var(--green-bg)">≡</div>完整目录<span class="m-arrow">' + MEM_TOTAL + ' 条全在这 ›</span></div>' +
      '</div>');
    root.appendChild(menu);
    menu.querySelector('#r-focus').addEventListener('click', function () { go('reciteList', { cat: 'all', f: 'focus' }, '重点条目速背'); });
    menu.querySelector('#r-todo').addEventListener('click', function () { go('reciteList', { cat: 'all', f: 'todo' }, '还没掌握的'); });
    menu.querySelector('#r-all').addEventListener('click', function () { go('reciteList', { cat: 'all', f: 'all' }, '背诵目录'); });

    root.appendChild(el('<div class="empty" style="padding:22px 20px"><p>背诵卡用法：先看正面回忆，点卡片翻面核对答案；<br>荧光笔部分是必背的关键得分点。</p></div>'));
  };

  /* ---------- 背诵目录：按重点 / 掌握情况筛选，点条目直接跳到那一张 ---------- */
  VIEWS.reciteList = function (root, params) {
    var cat = params.cat || 'all';
    var filter = params.f || 'all';
    var FILTERS = [['focus', '重点'], ['todo', '没掌握'], ['done', '已掌握'], ['all', '全部']];

    function items() {
      var out = [];
      var cats = cat === 'all' ? ['terms', 'jian', 'lun'] : [cat];
      cats.forEach(function (ck) {
        MEM[ck].forEach(function (item, i) {
          out.push({ cat: ck, i: i, item: item, focus: isFocus(ck, i), done: !!reciteDone[ck + i],
            title: ck === 'terms' ? item.term : item.q });
        });
      });
      return out;
    }
    function applyFilter(list, f) {
      if (f === 'focus') return list.filter(function (x) { return x.focus; });
      if (f === 'todo') return list.filter(function (x) { return !x.done; });
      if (f === 'done') return list.filter(function (x) { return x.done; });
      return list;
    }

    function draw() {
      root.innerHTML = '';
      var all = items();
      var seg = el('<div class="seg"></div>');
      FILTERS.forEach(function (p) {
        var b = el('<button class="seg-btn' + (filter === p[0] ? ' active' : '') + '">' + p[1] + '<small>' + applyFilter(all, p[0]).length + '</small></button>');
        b.addEventListener('click', function () { filter = p[0]; draw(); });
        seg.appendChild(b);
      });
      root.appendChild(seg);

      var list = applyFilter(all, filter);
      if (!list.length) {
        root.appendChild(el('<div class="empty"><div class="e-emoji">📖</div><p>这个分类下暂时没有条目<br>换个筛选试试</p></div>'));
        return;
      }
      var box = el('<div class="rl-list"></div>');
      list.forEach(function (x, k) {
        var row = el('<div class="rl-item' + (x.focus ? ' focus' : '') + (x.done ? ' known' : '') + '">' +
          '<div class="rl-no">' + (x.i + 1) + '</div>' +
          '<div class="rl-main"><h3>' + esc(x.title) + '</h3>' +
          '<p><span class="rl-cat">' + CAT_NAME[x.cat] + '</span>' + (x.focus ? '<span class="rl-f">★ 重点</span>' : '') + (x.done ? '<span class="rl-ok">✓ 已掌握</span>' : '') + '</p></div>' +
          '<div class="chapter-arrow">›</div></div>');
        row.addEventListener('click', function () {
          go('flashcard', { cat: x.cat, start: x.i }, CAT_NAME[x.cat] + ' · ' + (x.i + 1));
        });
        box.appendChild(row);
      });
      root.appendChild(box);
    }
    draw();
  };

  VIEWS.flashcard = function (root, params) {
    var data = MEM[params.cat];
    var catName = { terms: '名词解释', jian: '简答题', lun: '论述题' }[params.cat];
    var start = (params.start >= 0 && params.start < data.length) ? params.start : 0;
    var state = { idx: start, flipped: false, order: data.map(function (_, i) { return i; }), shuffled: false };

    function draw() {
      root.innerHTML = '';
      var i = state.order[state.idx];
      var item = data[i];
      var front = params.cat === 'terms' ? item.term : item.q;
      var answer = params.cat === 'terms' ? item.def : (item.a || '（答案要点见教材对应章节）');

      var head = el('<div class="quiz-head"><div class="quiz-progress"><div class="bar"><i style="width:' + pct(state.idx + 1, state.order.length) + '%"></i></div>' +
        '<div class="txt"><span>' + catName + (isFocus(params.cat, i) ? ' · 重点' : '') + '</span><span>' + (state.idx + 1) + ' / ' + state.order.length + '</span></div></div>' +
        '<button class="mini-btn" id="fc-list">目录</button></div>');
      root.appendChild(head);
      head.querySelector('#fc-list').addEventListener('click', function () {
        go('reciteList', { cat: params.cat }, catName + ' · 目录');
      });

      var stage = el('<div class="recite-stage"></div>');
      var card = el('<div class="flashcard' + (state.flipped ? ' flipped' : '') + '">' +
        '<div class="fc-face fc-front"><div class="fc-tag">' + catName.toUpperCase() + ' · NO.' + (i + 1) + '</div>' +
        (isFocus(params.cat, i) ? '<div class="fc-focus">★ 高频重点 · 荧光处必背</div>' : '') +
        '<div class="fc-term">' + esc(front) + '</div><div class="fc-hint">点击卡片查看答案</div></div>' +
        '<div class="fc-face fc-back"><div class="fc-q">' + esc(front) + '</div><div class="fc-a">' + markHl(answer, params.cat, i) + '</div></div>' +
        '</div>');
      stage.appendChild(card);
      root.appendChild(stage);
      card.addEventListener('click', function () { state.flipped = !state.flipped; card.classList.toggle('flipped', state.flipped); });

      var nav = el('<div class="recite-nav">' +
        '<button class="btn btn-ghost" id="f-prev">上一张</button>' +
        '<button class="btn btn-gold" id="f-known">' + (reciteDone[params.cat + i] ? '✓ 已掌握' : '标记掌握') + '</button>' +
        '<button class="btn btn-primary" id="f-next">下一张</button></div>');
      root.appendChild(nav);
      nav.querySelector('#f-prev').addEventListener('click', function () { if (state.idx > 0) { state.idx--; state.flipped = false; draw(); } });
      nav.querySelector('#f-next').addEventListener('click', function () { if (state.idx < state.order.length - 1) { state.idx++; state.flipped = false; draw(); } else toast('本组背诵完成！'); });
      nav.querySelector('#f-known').addEventListener('click', function () {
        var key = params.cat + i;
        if (reciteDone[key]) delete reciteDone[key]; else reciteDone[key] = 1;
        save('myq_recite', reciteDone); draw();
      });

      var shuf = el('<button class="btn btn-ghost" style="width:100%;margin-top:12px">⇄ ' + (state.shuffled ? '恢复顺序' : '乱序背诵') + '</button>');
      shuf.addEventListener('click', function () {
        state.shuffled = !state.shuffled;
        state.order = state.shuffled ? shuffle(data.map(function (_, k) { return k; })) : data.map(function (_, k) { return k; });
        state.idx = 0; state.flipped = false; draw();
      });
      root.appendChild(shuf);
    }
    draw();
  };

  /* ==================================================
   * 视图：模拟考试
   * ================================================== */
  VIEWS.examSetup = function (root) {
    var last = stats.exams.length ? stats.exams[stats.exams.length - 1] : null;
    var best = stats.exams.reduce(function (m, e) { return Math.max(m, Math.round(e.score / e.full * 100)); }, 0);
    var box = el('<div class="exam-setup">' +
      '<div class="exam-row"><span>试卷构成</span><b>单选 20 × 2分 + 多选 10 × 3分 + 判断 10 × 1分</b></div>' +
      '<div class="exam-row"><span>总分 / 时长</span><b>80 分 / 45 分钟</b></div>' +
      '<div class="exam-row"><span>抽题范围</span><b>全部八章题库随机抽取</b></div>' +
      '<div class="exam-row"><span>已考次数</span><b>' + stats.exams.length + ' 次' + (best ? ' · 最佳 ' + best + ' 分' : '') + '</b></div>' +
      (last ? '<div class="exam-row"><span>最近成绩</span><b>' + Math.round(last.score / last.full * 100) + ' 分（' + last.date + '）</b></div>' : '') +
      '</div>');
    root.appendChild(box);
    var btn = el('<button class="btn btn-primary" style="width:100%;margin-top:18px">开始考试</button>');
    btn.addEventListener('click', function () {
      var singles = [], multis = [], judges = [];
      ALL_IDS.forEach(function (id) {
        var q = QREG[id];
        if (q.type === 'single') singles.push(id);
        else if (q.type === 'multi') multis.push(id);
        else judges.push(id);
      });
      var ids = shuffle(singles).slice(0, 20).concat(shuffle(multis).slice(0, 10)).concat(shuffle(judges).slice(0, 10));
      go('player', { questions: ids, mode: 'exam', examSeconds: 45 * 60, title: '模拟考试' }, '模拟考试');
    });
    root.appendChild(btn);
    root.appendChild(el('<div class="empty" style="padding:22px"><p>模考期间可随时通过答题卡跳题；<br>交卷后自动生成成绩单，错题自动进入错题本。</p></div>'));
  };

  VIEWS.examResult = function (root, params) {
    var p100 = Math.round(params.score / params.full * 100);
    var comment = p100 >= 90 ? '优秀！期末稳了 🎉' : p100 >= 75 ? '良好，再巩固一下错题' : p100 >= 60 ? '及格线上，重点攻克错题本' : '别灰心，把错题本刷两遍再测一次';
    var hero = el('<div class="result-hero">' +
      '<div style="font-size:.8rem;opacity:.85;letter-spacing:.1em">本次模考成绩</div>' +
      '<div class="result-score">' + p100 + '<small> /100</small></div>' +
      '<div class="result-sub">' + comment + '</div>' +
      '<div class="result-detail">' +
      '<div><b>' + params.nRight + '</b><span>答对</span></div>' +
      '<div><b>' + (params.total - params.nRight) + '</b><span>答错/未答</span></div>' +
      '<div><b>' + params.total + '</b><span>总题数</span></div>' +
      '</div></div>');
    root.appendChild(hero);

    var btn1 = el('<button class="btn btn-gold" style="width:100%;margin-top:16px">查看试卷回顾</button>');
    btn1.addEventListener('click', function () {
      go('examReview', { ids: params.ids }, '试卷回顾');
    });
    root.appendChild(btn1);
    var btn2 = el('<button class="btn btn-primary" style="width:100%;margin-top:12px">再考一次</button>');
    btn2.addEventListener('click', function () { go('examSetup', {}, '模拟考试', true); });
    root.appendChild(btn2);
    var btn3 = el('<button class="btn btn-ghost" style="width:100%;margin-top:12px">返回首页</button>');
    btn3.addEventListener('click', function () { setActiveTab('home'); go('home', {}, '马原期末通', true); });
    root.appendChild(btn3);
  };

  VIEWS.examReview = function (root, params) {
    var list = el('<div class="chapter-list"></div>');
    params.ids.forEach(function (id, i) {
      var q = QREG[id];
      var st = progress[id];
      var mark = st === 'right' ? '<span style="color:var(--green)">✓</span>' : '<span style="color:var(--red)">✗</span>';
      var card = el('<div class="chapter-card"><div class="chapter-top">' +
        '<div class="chapter-badge" style="font-size:.85rem">' + (i + 1) + '</div>' +
        '<div class="chapter-info"><h3 style="white-space:normal;line-height:1.5">' + mark + ' ' + esc(q.q) + '</h3>' +
        '<p>' + TYPE_NAME[q.type] + ' · 正确答案：' + (q.type === 'judge' ? (q.answer === '√' ? '正确' : '错误') : q.answer) + '</p></div></div></div>');
      card.addEventListener('click', function () {
        go('player', { questions: [id], mode: 'chapter' }, '第 ' + (i + 1) + ' 题');
      });
      list.appendChild(card);
    });
    root.appendChild(list);
  };

  /* ==================================================
   * 视图：我的
   * ================================================== */
  VIEWS.me = function (root) {
    var done = doneCount(), right = rightCount();
    var dayKeys = Object.keys(stats.days).sort();
    var streak = 0;
    var d = new Date();
    for (;;) {
      var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      if (stats.days[key]) { streak++; d.setDate(d.getDate() - 1); } else break;
    }
    var reciteTotal = MEM_TOTAL;
    var reciteDoneN = Object.keys(reciteDone).length;

    var bestExam = stats.exams.reduce(function (m, e) { return Math.max(m, e.full ? Math.round(e.score / e.full * 100) : 0); }, 0);
    var grid = el('<div class="stat-grid">' +
      '<div class="stat-card"><b>' + done + '</b><p>累计刷题（共 ' + TOTAL_Q + '）</p></div>' +
      '<div class="stat-card"><b>' + pct(right, done) + '%</b><p>整体正确率</p></div>' +
      '<div class="stat-card"><b class="c-red">' + repWrongIds().length + '</b><p>二刷仍错（久错）</p></div>' +
      '<div class="stat-card"><b>' + fixedIds().length + '</b><p>踩过坑已订正</p></div>' +
      '<div class="stat-card"><b>' + streak + ' 天</b><p>连续刷题</p></div>' +
      '<div class="stat-card"><b>' + reciteDoneN + '/' + reciteTotal + '</b><p>背诵卡掌握' + (bestExam ? ' · 模考 ' + bestExam : '') + '</p></div>' +
      '</div>');
    root.appendChild(grid);

    root.appendChild(el('<div class="section-title">学习管理</div>'));
    var menu = el('<div class="menu-list">' +
      '<div class="menu-item" id="m-wrong"><div class="m-ico" style="background:var(--red-bg)">✗</div>错题本<span class="m-badge">' + wrongCount() + '</span></div>' +
      '<div class="menu-item" id="m-rep"><div class="m-ico" style="background:#F3E5E0">↻</div>久错专练<span class="m-badge">' + repWrongIds().length + '</span></div>' +
      '<div class="menu-item" id="m-fav"><div class="m-ico" style="background:#FDF6E3">★</div>我的收藏<span class="m-badge">' + favCount() + '</span></div>' +
      '<div class="menu-item" id="m-exams"><div class="m-ico" style="background:var(--green-bg)">⏱</div>模考记录<span class="m-badge">' + stats.exams.length + ' 次</span></div>' +
      '</div>');
    root.appendChild(menu);
    menu.querySelector('#m-wrong').addEventListener('click', function () { go('wrongBook', { st: 'pending' }, '错题本'); });
    menu.querySelector('#m-rep').addEventListener('click', function () { go('wrongBook', { st: 'rep' }, '久错专练'); });
    menu.querySelector('#m-fav').addEventListener('click', function () { go('favBook', {}, '我的收藏'); });
    menu.querySelector('#m-exams').addEventListener('click', function () {
      if (!stats.exams.length) { toast('还没有模考记录'); return; }
      go('examHistory', {}, '模考记录');
    });

    root.appendChild(el('<div class="section-title">设置与数据</div>'));
    var menu2 = el('<div class="menu-list">' +
      '<div class="menu-item" id="m-auto"><div class="m-ico" style="background:#FDF6E3">⚡</div>答完自动跳题<span class="m-badge">' + (settings.autoNext ? '开' : '关') + '</span></div>' +
      '<div class="menu-item" id="m-export"><div class="m-ico" style="background:var(--green-bg)">⇩</div>导出学习数据<span class="m-arrow">备份为 JSON ›</span></div>' +
      '<div class="menu-item" id="m-import"><div class="m-ico" style="background:var(--green-bg)">⇧</div>导入学习数据<span class="m-arrow">从备份恢复 ›</span></div>' +
      '<div class="menu-item danger" id="m-clear"><div class="m-ico" style="background:#F3E5E0">🗑</div><span class="danger">清空学习数据</span></div>' +
      '</div>');
    root.appendChild(menu2);
    var fileIn = el('<input type="file" id="import-file" accept=".json,application/json" style="display:none">');
    root.appendChild(fileIn);
    fileIn.addEventListener('change', importData);
    menu2.querySelector('#m-auto').addEventListener('click', function () {
      settings.autoNext = !settings.autoNext; saveSettings();
      toast(settings.autoNext ? '已开启：答完自动跳下一题' : '已关闭自动跳题');
      render();
    });
    menu2.querySelector('#m-export').addEventListener('click', exportData);
    menu2.querySelector('#m-import').addEventListener('click', function () { fileIn.value = ''; fileIn.click(); });
    menu2.querySelector('#m-clear').addEventListener('click', function () {
      if (confirm('确定清空全部刷题进度、错题、收藏和背诵记录吗？此操作不可恢复。')) {
        ['myq_progress', 'myq_wrong', 'myq_fav', 'myq_recite', 'myq_stats', 'myq_hist'].forEach(function (k) { localStorage.removeItem(k); });
        if (current && current.autoT) { clearTimeout(current.autoT); }
        progress = {}; wrongBook = {}; favBook = {}; reciteDone = {}; hist = {};
        stats = { total: 0, right: 0, days: {}, exams: [] };
        toast('已清空');
        render();
      }
    });

    root.appendChild(el('<div class="empty" style="padding:26px"><p>数据保存在本机浏览器，无需联网注册。<br>马原期末通 · 祝你逢考必过</p></div>'));
  };

  VIEWS.examHistory = function (root) {
    var list = el('<div class="chapter-list"></div>');
    stats.exams.slice().reverse().forEach(function (e, i) {
      var p100 = Math.round(e.score / e.full * 100);
      var card = el('<div class="chapter-card"><div class="chapter-top">' +
        '<div class="chapter-badge">' + p100 + '</div>' +
        '<div class="chapter-info"><h3>第 ' + (stats.exams.length - i) + ' 次模考</h3><p>' + e.date + ' · 得分 ' + p100 + '/100</p></div></div></div>');
      list.appendChild(card);
    });
    root.appendChild(list);
  };

  /* ---------- 数据导入 / 导出 ---------- */
  function exportData() {
    var data = {
      app: 'mayuan-quiz', version: 1, exportedAt: new Date().toISOString(),
      progress: progress, wrong: wrongBook, fav: favBook, recite: reciteDone, stats: stats, settings: settings, hist: hist
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '马原刷题进度-' + today() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('已导出，请到下载目录查看');
  }
  function importData(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function () {
      var d;
      try { d = JSON.parse(fr.result); } catch (e) { toast('文件不是有效的 JSON，导入失败'); return; }
      if (!d || typeof d !== 'object' || !('progress' in d)) { toast('不是本站导出的备份文件，导入失败'); return; }
      if (!confirm('导入将覆盖当前全部学习数据（进度、错题、收藏、背诵、模考记录），确定继续？')) return;
      progress = d.progress || {}; wrongBook = d.wrong || {}; favBook = d.fav || {}; reciteDone = d.recite || {};
      hist = d.hist || {};
      // 老备份没有 hist 字段时，按 progress 补一份
      if (!Object.keys(hist).length && Object.keys(progress).length) {
        Object.keys(progress).forEach(function (id) {
          hist[id] = { n: 1, w: progress[id] === 'wrong' ? 1 : 0 };
        });
      }
      stats = Object.assign({ total: 0, right: 0, days: {}, exams: [] }, d.stats || {});
      if (d.settings && typeof d.settings === 'object') settings = Object.assign({ autoNext: true }, d.settings);
      save('myq_progress', progress); save('myq_wrong', wrongBook); save('myq_fav', favBook);
      save('myq_recite', reciteDone); save('myq_stats', stats); save('myq_hist', hist); saveSettings();
      toast('导入成功，共 ' + Object.keys(progress).length + ' 条答题记录');
      render();
    };
    fr.readAsText(f);
  }

  /* ---------- 启动 ---------- */
  setActiveTab('home');
  go('home', {}, '马原期末通', true);
})();
