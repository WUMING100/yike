/* 忆刻 · 页面逻辑 */
(function () {
  const S = window.Scheduler;
  const Store = window.Store;
  const Habit = window.Habit;
  const SEED = window.SEED;

  let state = Store.load();
  let view = 'intro';
  let habitAnswers = [];       // 每题选中的 type
  let habitType = null;        // 诊断结果
  let session = null;          // { ids, idx, total, deferred }
  let records = [];            // 本次练习累计记录（跨“继续练习”保留）
  let practicedIds = new Set(); // 本次练习已练过的知识点，避免继续时重复
  let batchSize = 0;            // 第一次练习的条数，继续练习按同样数量分批
  let lastAction = null;        // 上一步打分的快照，用于撤销

  const WD = ['日', '一', '二', '三', '四', '五', '六'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function today() { return S.todayISO(); }
  function save() { Store.save(state); }
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function go(v) { view = v; render(); window.scrollTo(0, 0); }

  function ensureState() { if (!state) { state = Store.blank(); save(); } }

  function fileWarnHTML() {
    if (location.protocol === 'file:') {
      return '<div class="note">当前以本地文件（file://）打开，浏览器可能不保存进度。建议用本地服务器（如 python -m http.server）或部署链接打开。</div>';
    }
    return '';
  }

  /* ---------- 渲染分发 ---------- */
  function render() {
    const app = document.getElementById('app');
    let html = '';
    if (view === 'intro') html = viewIntro();
    else if (view === 'habit') html = viewHabit();
    else if (view === 'habitResult') html = viewHabitResult();
    else if (view === 'setup') html = viewSetup();
    else if (view === 'overview') html = viewOverview();
    else if (view === 'review') html = viewReview();
    else if (view === 'quiz') html = viewQuiz();
    else if (view === 'done') html = viewDone();
    else if (view === 'manage') html = viewManage();
    else if (view === 'history') html = viewHistory();
    else if (view === 'selftest') html = viewSelftest();
    else if (view === 'report') html = viewReport();
    app.innerHTML = html;
    applyFontScale();
  }

  function applyFontScale() {
    const fs = (state && state.settings && state.settings.fontScale) || 1;
    const app = document.getElementById('app');
    if (app) app.style.zoom = String(fs);
  }

  /* ---------- 各视图 ---------- */
  function viewIntro() {
    return `
    <div class="screen intro">
      <div class="brand">忆刻</div>
      <h1>别再纠结<br>什么时候复习</h1>
      <p class="lead">输入知识点和考试日，用遗忘曲线把复习排进日历。时间不够时，它老实告诉你哪些可以放弃。</p>
      ${fileWarnHTML()}
      <div class="intro-actions">
        <button class="btn primary" data-act="start">开始</button>
        <button class="btn ghost" data-act="skip-habit">直接用示例看看</button>
      </div>
      <div class="intro-hints">
        <span>考试倒排</span><span>每日负载均衡</span><span>来不及预警</span>
      </div>
      <div style="margin-top:22px"><button class="link-danger" style="color:var(--muted)" data-act="about">关于忆刻 · 差异化说明</button></div>
    </div>`;
  }

  function viewHabit() {
    const blocks = Habit.QUESTIONS.map(function (item, qi) {
      const opts = item.options.map(function (o) {
        const sel = habitAnswers[qi] === o.type ? ' sel' : '';
        return `<button class="opt${sel}" data-act="opt" data-q="${qi}" data-type="${o.type}">${esc(o.label)}</button>`;
      }).join('');
      return `<div class="q-block" data-block="${qi}">
        <div class="q-title"><span class="q-no">${qi + 1}</span>${esc(item.q)}</div>
        <div class="opts">${opts}</div>
      </div>`;
    }).join('');
    const answered = habitAnswers.filter(Boolean).length;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">学习习惯小诊断</div></header>
      <p class="muted">5 道题，帮你选一个更合适的节奏。答案只用来设定排程，不做任何评价。</p>
      ${blocks}
      <div class="actions">
        <button class="btn primary" data-act="habit-submit" ${answered < Habit.QUESTIONS.length ? 'disabled' : ''}>查看结果（${answered}/${Habit.QUESTIONS.length}）</button>
      </div>
    </div>`;
  }

  function viewHabitResult() {
    const t = Habit.TYPES[habitType] || Habit.TYPES.steady;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">诊断结果</div></header>
      <div class="result-card">
        <div class="result-tag">你的学习节奏</div>
        <div class="result-type">${esc(t.name)}</div>
        <p class="result-desc">${esc(t.desc)}</p>
        <div class="result-meta">建议每日复习 <b>${t.dailyMinutes}</b> 分钟</div>
      </div>
      <div class="actions">
        <button class="btn primary" data-act="habit-continue">下一步：录入知识点</button>
      </div>
    </div>`;
  }

  function defaultExamDate() {
    if (state && state.settings && state.settings.examDate) return state.settings.examDate;
    return S.addDays(today(), 14);
  }

  function viewSetup() {
    const items = state && state.items ? state.items : [];
    const prefill = items.map(function (it) { return it.text; }).join('\n');
    const subject = state && state.settings ? (state.settings.subject || '') : '';
    const dm = state && state.settings ? state.settings.dailyMinutes : 60;
    const dt = state && state.settings ? (state.settings.dailyTarget || 0) : 0;
    const hasItems = items.length > 0;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">录入与设置</div></header>
      <div class="field">
        <label>批量粘贴知识点<input id="subject" type="text" placeholder="科目标签（可选），如：英语 CET-6" value="${esc(subject)}"></label>
      </div>
      <div class="field">
        <label>知识点（一行一个）</label>
        <textarea id="points" rows="9" placeholder="一行一个知识点，例如：&#10;abandon 放弃&#10;lim f(x) = A 的定义">${esc(prefill)}</textarea>
      </div>
      <div class="row">
        <button class="btn tiny" data-act="load-seed">载入示例</button>
        <button class="btn tiny ghost" data-act="clear-points">清空</button>
      </div>
      <div class="grid2">
        <div class="field"><label>考试日期<input id="examDate" type="date" value="${esc(defaultExamDate())}"></label></div>
        <div class="field"><label>每天可用复习时间（分钟）<input id="dailyMinutes" type="number" min="10" step="10" value="${dm}"></label></div>
      </div>
      <div class="field"><label>每日目标条数（0 = 按可用时间自动算）<input id="dailyTarget" type="number" min="0" step="5" value="${dt}"></label></div>
      <div class="actions">
        <button class="btn primary" data-act="save-setup">${hasItems ? '保存设置' : '开始排程'}</button>
        ${hasItems ? '<button class="btn ghost" data-act="back-overview">返回</button>' : ''}
      </div>
    </div>`;
  }

  function loadStats() {
    const a = S.analyze(state.items, state.settings, today());
    return a;
  }

  function computeStats() {
    const dates = new Set(state.logs.map(function (l) { return l.date; }));
    let d = today();
    if (!dates.has(d)) d = S.addDays(d, -1);
    let streak = 0, guard = 0;
    while (dates.has(d) && guard < 3650) { streak++; d = S.addDays(d, -1); guard++; }
    return { streak: streak, totalReviews: state.logs.length };
  }

  function heatmapHTML(a) {
    const cap = a.capacity;
    const t = today();
    const daysToExam = state.settings.examDate ? S.diffDays(t, state.settings.examDate) : null;
    let horizon = daysToExam != null && daysToExam > 0 ? Math.min(daysToExam, 42) : 30;
    horizon = Math.max(1, horizon);
    const startWd = S.parseISO(t).getDay();
    let cells = '';
    for (let p = 0; p < startWd; p++) cells += '<div class="hm-cell blank"></div>';
    for (let i = 0; i < horizon; i++) {
      const d = S.addDays(t, i);
      const dt = S.parseISO(d);
      const c = a.load[d] || 0;
      let lvl = 'lv0';
      if (c > 0) {
        if (c > cap) lvl = 'over';
        else { const r = c / cap; lvl = r <= 0.33 ? 'lv1' : r <= 0.66 ? 'lv2' : 'lv3'; }
      }
      const isExam = state.settings.examDate === d ? ' exam' : '';
      cells += `<div class="hm-cell ${lvl}${isExam}" title="${d} · 需复习 ${c} 条${c > cap ? '（超载）' : ''}">
        <span class="hm-day">${dt.getDate()}</span>${c > 0 ? `<span class="hm-count">${c}</span>` : ''}</div>`;
    }
    const head = WD.map(function (w) { return `<div class="hm-h">${w}</div>`; }).join('');
    return `<div class="heatmap"><div class="hm-grid">${head}${cells}</div>
      <div class="hm-legend"><span class="lg-title">每天需复习</span>
        <span class="lg lv0"></span><span class="lg lv1"></span><span class="lg lv2"></span><span class="lg lv3"></span><span class="lg over"></span>
        <span class="lg-title">少 → 多 / 红色=超载</span></div></div>`;
  }

  function viewOverview() {
    if (!state || !state.items.length) {
      return `<div class="screen">
        <header class="topbar"><div class="logo">忆刻</div><div class="sub">还没有知识点</div></header>
        <div class="empty">先录入一些知识点再开始。</div>
        <div class="actions"><button class="btn primary" data-act="edit">去录入</button></div>
      </div>`;
    }
    const t = today();
    const cap = S.capacity(state.settings);
    const bal = S.balance(state.items, t, cap); // 超量则顺延最不紧急的
    if (bal.moved) save();
    const a = loadStats();
    const daysToExam = state.settings.examDate ? S.diffDays(t, state.settings.examDate) : null;
    const q = S.todayQueue(state.items, t, cap);
    const total = state.items.length;
    const examPast = daysToExam != null && daysToExam < 0;
    const weak = state.items.filter(function (i) { return (i.reps || 0) > 0; })
      .sort(function (a, b) { return (a.ef || 2.5) - (b.ef || 2.5); }).slice(0, 3);
    const reviewedToday = state.logs.filter(function (l) { return l.date === t; }).length;
    const overdueCount = state.items.filter(function (i) { return i.due && i.due < t; }).length;
    const forgotCount = state.items.filter(function (i) { return lastQ(i) === 2; }).length;

    let banner = '';
    if (a.atRisk.length && !examPast) {
      const names = a.atRisk.slice(0, 8).map(function (x) { return `<span class="chip">${esc(x.text)}</span>`; }).join('');
      const more = a.atRisk.length > 8 ? `<span class="chip more">等 ${a.atRisk.length} 个</span>` : '';
      banner = `<div class="banner warn">
        <div class="banner-title">时间不太够</div>
        <div>按现在的考试日期，有 <b>${a.atRisk.length}</b> 个知识点考前复习不到位。建议对下面这些降低要求或果断放弃，把时间留给能拿的分：</div>
        <div class="chips">${names}${more}</div>
      </div>`;
    }
    if (examPast) banner = `<div class="banner warn"><div class="banner-title">考试日期已过</div><div>当前考试日期在 <b>${-daysToExam}</b> 天前，热力图仅供参考。建议到「编辑设置」更新考试日期。</div></div>`;

    const examTxt = state.settings.examDate
      ? (daysToExam >= 0 ? `距考试 <b>${daysToExam}</b> 天` : `考试已过`)
      : '未设置考试日期';

    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">${examTxt}</div></header>
      ${fileWarnHTML()}
      <div class="stats">
        <div class="stat"><div class="stat-v">${total}</div><div class="stat-k">知识点</div></div>
        <div class="stat"><div class="stat-v">${q.queue.length}</div><div class="stat-k">今天该复习</div></div>
        <div class="stat"><div class="stat-v">${cap}</div><div class="stat-k">每天上限</div></div>
      </div>
      <div class="progress-note">今日已复习 <b>${reviewedToday}</b> 条${reviewedToday < cap ? ` · 距上限还差 ${cap - reviewedToday} 条` : ' · 已到今日上限'}</div>
      ${bal.moved ? `<div class="note">今天到期的有 <b>${q.queue.length + bal.moved}</b> 条，超过每天 <b>${cap}</b> 条上限，已把最不紧急的 <b>${bal.moved}</b> 条顺延到之后几天。</div>` : ''}
      ${banner}
      ${weak.length ? `<div class="report-h">最该补的 ${weak.length} 个（记忆强度偏低）</div><div class="chips">${weak.map(function (w) { return `<span class="chip">${esc(w.text)} · EF ${(w.ef || 2.5)}</span>`; }).join('')}</div>` : ''}
      <h2 class="sec">未来复习热力图</h2>
      ${heatmapHTML(a)}
      <div class="actions">
        ${q.queue.length
          ? `<button class="btn primary" data-act="go-review">开始今天的复习（${q.queue.length} 条）</button>`
          : `<button class="btn primary" data-act="practice-any">今天没有到期的 · 练几个吧</button>`}
        ${overdueCount ? `<button class="btn ghost" data-act="review-overdue">只练逾期的（${overdueCount}）</button>` : ''}
        ${forgotCount ? `<button class="btn ghost" data-act="review-forgot">只练忘过的（${forgotCount}）</button>` : ''}
        <button class="btn ghost" data-act="report">学习报告</button>
        <button class="btn ghost" data-act="quiz">随机抽查已学</button>
        <button class="btn ghost" data-act="quiz-weak">抽查薄弱</button>
      </div>
      <div class="tools-row">
        <button class="btn tiny ghost" data-act="edit">编辑设置</button>
        <button class="btn tiny ghost" data-act="manage">管理知识点</button>
        <button class="btn tiny ghost" data-act="history">练习历史</button>
        <button class="btn tiny ghost" data-act="font-dec">A−</button>
        <button class="btn tiny ghost" data-act="font-inc">A＋</button>
        <button class="btn tiny ghost" data-act="clear-logs">清空记录</button>
        <button class="btn tiny ghost" data-act="export-backup">导出备份</button>
        <button class="btn tiny ghost" data-act="export-csv">导出CSV</button>
        <button class="btn tiny ghost" data-act="import-backup">导入备份</button>
        <button class="btn tiny ghost" data-act="search">搜索</button>
        <button class="btn tiny ghost" data-act="about">关于忆刻</button>
      </div>
      <button class="link-danger" data-act="reset">清空所有数据重新开始</button>
    </div>`;
  }

  function viewReview() {
    if (!session) startSession();
    if (session.total === 0) {
      return `
      <div class="screen">
        <header class="topbar"><div class="logo">忆刻</div><div class="sub">今日复习</div></header>
        <div class="empty">今天没有到期的复习。<br>想多练一会儿也行。</div>
        <div class="actions">
          <button class="btn primary" data-act="practice-any">练几个吧</button>
          <button class="btn ghost" data-act="back-overview">返回总览</button>
        </div>
      </div>`;
    }
    const id = session.ids[session.idx];
    const item = state.items.find(function (x) { return x.id === id; });
    if (!item) {
      session.idx += 1;
      if (session.idx >= session.total) { view = 'report'; return viewReport(); }
      return viewReview();
    }
    const pct = Math.round((session.idx / session.total) * 100);
    const overdue = S.diffDays(item.due, today());
    const dueTxt = overdue > 0 ? `逾期 ${overdue} 天` : '今天到期';
    const rcap = S.capacity(state.settings);
    const overdueTotal = state.items.filter(function (i) { return i.due && i.due < today(); }).length;
    const headExtra = ' · 逾期 ' + overdueTotal + ' 条 · 上限 ' + rcap;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">今日复习 ${session.idx + 1} / ${session.total}${headExtra}</div></header>
      <div class="progress"><div class="bar" style="width:${pct}%"></div></div>
      <div class="review-card">
        ${item.subject ? `<span class="subject-tag">${esc(item.subject)}</span>` : ''}
        <div class="review-text">${esc(item.text)}</div>
        <div class="review-due">${dueTxt} · 已复习 ${item.reps} 次</div>
      </div>
      <div class="quality">
        <button class="q-btn q-forgot" data-act="ans" data-q="2">忘了</button>
        <button class="q-btn q-hard" data-act="ans" data-q="3">勉强</button>
        <button class="q-btn q-easy" data-act="ans" data-q="4">熟练</button>
        <button class="q-btn q-easy" data-act="ans" data-q="5">简单</button>
      </div>
      <p class="muted center">诚实作答，系统才知道下次隔多久再问你。</p>
      <div class="center"><button class="link-danger" data-act="undo">撤销上一题</button>　<button class="link-danger" data-act="end-review">结束本轮</button></div>
    </div>`;
  }

  function splitCard(text) {
    const m = String(text).match(/^(\S+)\s+([\s\S]+)$/);
    if (m) return { front: m[1], back: m[2] };
    return { front: String(text), back: '' };
  }

  function lastQ(it) { const h = it.history || []; return h.length ? h[h.length - 1].q : null; }

  // 随机抽查已学（reps>0）的知识点，最多 10 个，随机顺序
  function startQuizSession(weakOnly) {
    lastAction = null;
    const studied = state.items.filter(function (it) { return (it.reps || 0) > 0 && (!weakOnly || (it.ef || 2.5) < 2.4); });
    if (!studied.length) return false;
    const arr = studied.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    const sample = arr.slice(0, Math.min(10, arr.length));
    session = { ids: sample.map(function (i) { return i.id; }), idx: 0, total: sample.length, deferred: 0, mode: 'quiz', revealed: false };
    return true;
  }

  function viewQuiz() {
    if (!session || session.mode !== 'quiz') startQuizSession();
    if (!session || session.total === 0) {
      return `<div class="screen">
        <header class="topbar"><div class="logo">忆刻</div><div class="sub">随机抽查</div></header>
        <div class="empty">还没有复习过的单词可抽查。<br>先复习几条再来。</div>
        <div class="actions"><button class="btn primary" data-act="back-overview">返回总览</button></div>
      </div>`;
    }
    const id = session.ids[session.idx];
    const item = state.items.find(function (x) { return x.id === id; });
    if (!item) {
      session.idx += 1;
      if (session.idx >= session.total) { view = 'done'; return viewDone(); }
      return viewQuiz();
    }
    const sp = splitCard(item.text);
    const pct = Math.round((session.idx / session.total) * 100);
    const revealed = session.revealed;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">随机抽查 ${session.idx + 1} / ${session.total}</div></header>
      <div class="progress"><div class="bar" style="width:${pct}%"></div></div>
      <div class="review-card quiz-card">
        ${item.subject ? `<span class="subject-tag">${esc(item.subject)}</span>` : ''}
        <div class="review-text">${esc(sp.front)}</div>
        ${revealed
          ? `<div class="quiz-back">${esc(sp.back || '（无释义，凭记忆自评）')}</div>`
          : `<button class="btn primary quiz-show" data-act="quiz-reveal">显示答案</button>`}
      </div>
      ${revealed ? `<div class="quality">
        <button class="q-btn q-forgot" data-act="ans" data-q="2">忘了</button>
        <button class="q-btn q-hard" data-act="ans" data-q="3">勉强</button>
        <button class="q-btn q-easy" data-act="ans" data-q="4">熟练</button>
        <button class="q-btn q-easy" data-act="ans" data-q="5">简单</button>
      </div>` : ''}
      <div class="center"><button class="link-danger" data-act="undo">撤销上一题</button>　<button class="link-danger" data-act="end-review">结束抽查</button></div>
    </div>`;
  }

  function recordsListHTML() {
    if (!records.length) return '';
    const rows = records.map(function (r) {
      const label = r.q >= 5 ? '简单' : (r.q >= 4 ? '熟练' : (r.q >= 3 ? '勉强' : '忘了'));
      const cls = r.q >= 4 ? 'rec-good' : (r.q >= 3 ? 'rec-mid' : 'rec-bad');
      const due = r.nextDue ? r.nextDue.slice(5).replace('-', '/') : '—';
      return `<li><span class="rec-tag ${cls}">${label}</span><span class="rec-text">${esc(r.text)}</span><span class="rec-due">下次 ${due}</span></li>`;
    }).join('');
    return `<div class="report-h">本次练习记录（${records.length} 条）</div><ul class="records">${rows}</ul>`;
  }

  function encourage() {
    if (!records.length) return '';
    const avg = records.reduce(function (s, r) { return s + r.q; }, 0) / records.length;
    if (avg >= 4.5) return '状态极佳，继续保持！';
    if (avg >= 3.5) return '稳扎稳打，不错。';
    if (avg >= 2.5) return '有遗忘很正常，明天再巩固一下。';
    return '这次忘得偏多，别慌，按计划再过一遍就好。';
  }

  function viewDone() {
    const remaining = state.items.filter(function (it) { return !practicedIds.has(it.id); }).length;
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">本轮完成</div></header>
      <div class="done-hero">
        <div class="done-num">${records.length}</div>
        <div class="done-txt">条已复习</div>
        <div class="done-enc">${encourage()}</div>
      </div>
      ${session && session.deferred ? `<div class="note">另有 <b>${session.deferred}</b> 条今天放不下，已顺延到之后几天。</div>` : ''}
      <div class="report-card">${recordsListHTML() || '<div class="muted center">本轮没有记录</div>'}</div>
      <div class="actions">
        ${remaining > 0 ? '<button class="btn primary" data-act="continue">继续练习（还有 ' + remaining + ' 条没练）</button>' : '<button class="btn" disabled>全部知识点都练过一遍了</button>'}
        <button class="btn ghost" data-act="report">查看报告</button>
        <button class="btn ghost" data-act="back-overview">返回总览</button>
      </div>
    </div>`;
  }

  function viewManage() {
    const items = state.items.slice().sort(function (a, b) {
      const da = a.due || '9999-99-99', db = b.due || '9999-99-99';
      return da < db ? -1 : da > db ? 1 : 0;
    });
    const rows = items.map(function (it) {
      return `<li class="mg-item">
        <div class="mg-main">
          <div class="mg-text">${esc(it.text)}</div>
          <div class="mg-meta">${it.subject ? esc(it.subject) + ' · ' : ''}复习 ${it.reps || 0} 次 · 下次 ${it.due || '—'}</div>
        </div>
        <div class="mg-acts">
          <button class="btn tiny ghost" data-act="edit-item" data-id="${it.id}">编辑</button>
          <button class="btn tiny ghost" data-act="master-item" data-id="${it.id}">标记掌握</button>
          <button class="btn tiny danger" data-act="del-item" data-id="${it.id}">删除</button>
        </div>
      </li>`;
    }).join('');
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">知识点管理（${items.length}）</div></header>
      ${items.length ? '<ul class="mg-list">' + rows + '</ul>' : '<div class="empty">还没有知识点</div>'}
      <div class="actions"><button class="btn primary" data-act="back-overview">返回总览</button></div>
    </div>`;
  }

  function viewHistory() {
    const byDate = {};
    state.logs.forEach(function (l) { (byDate[l.date] = byDate[l.date] || []).push(l); });
    const dates = Object.keys(byDate).sort().reverse();
    if (!dates.length) {
      return `<div class="screen">
        <header class="topbar"><div class="logo">忆刻</div><div class="sub">练习历史</div></header>
        <div class="empty">还没有复习记录。</div>
        <div class="actions"><button class="btn primary" data-act="back-overview">返回总览</button></div>
      </div>`;
    }
    const blocks = dates.map(function (d) {
      const rows = byDate[d].slice().reverse().map(function (l) {
        const label = l.q >= 5 ? '简单' : (l.q >= 4 ? '熟练' : (l.q >= 3 ? '勉强' : '忘了'));
        const cls = l.q >= 4 ? 'rec-good' : (l.q >= 3 ? 'rec-mid' : 'rec-bad');
        return `<li><span class="rec-tag ${cls}">${label}</span><span class="rec-text">${esc(l.text || '（旧记录）')}</span></li>`;
      }).join('');
      return `<div class="report-h">${d}（${byDate[d].length} 条）</div><ul class="records">${rows}</ul>`;
    }).join('');
    return `<div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">练习历史</div></header>
      <div class="report-card">${blocks}</div>
      <div class="actions"><button class="btn primary" data-act="back-overview">返回总览</button></div>
    </div>`;
  }

  function viewReport() {
    const t = today();
    const cap = S.capacity(state.settings);
    const logToday = state.logs.filter(function (l) { return l.date === t; });
    const mastered = state.items.filter(function (i) { return (i.reps || 0) >= 3; }).length;
    const learning = state.items.filter(function (i) { return (i.reps || 0) > 0 && (i.reps || 0) < 3; }).length;
    const fresh = state.items.filter(function (i) { return (i.reps || 0) === 0; }).length;
    const studied = mastered + learning;
    const coverage = state.items.length ? Math.round(studied / state.items.length * 100) : 0;
    const overdueCount = state.items.filter(function (i) { return i.due && i.due < t; }).length;
    const cs = computeStats();
    const bySubj = {};
    state.items.forEach(function (it) {
      const sb = it.subject || '未分类';
      bySubj[sb] = bySubj[sb] || { total: 0, studied: 0 };
      bySubj[sb].total++;
      if ((it.reps || 0) > 0) bySubj[sb].studied++;
    });
    const subjRows = Object.keys(bySubj).map(function (sb) {
      const o = bySubj[sb];
      return `<li><span class="rec-text">${esc(sb)}</span><span class="rec-due">已复习 ${o.studied}/${o.total}</span></li>`;
    }).join('');
    const a = loadStats();
    let upcoming = '';
    {
      const days7 = [];
      let maxC = 1;
      for (let i = 1; i <= 7; i++) {
        const d = S.addDays(t, i);
        const c = a.load[d] || 0;
        days7.push({ d: d, c: c });
        if (c > maxC) maxC = c;
      }
      const denom = Math.max(maxC, cap);
      const capPct = Math.max(0, Math.min(100, Math.round(cap / denom * 100)));
      const bars = days7.map(function (x) {
        const w = x.c > 0 ? Math.max(8, Math.round(x.c / denom * 100)) : 0;
        return '<div class="fc-row"><span class="fc-day">' + x.d.slice(5) + '</span><div class="fc-track"><div class="fc-bar" style="width:' + w + '%"></div><div class="fc-cap" style="left:' + capPct + '%"></div></div><span class="fc-num">' + x.c + '</span></div>';
      }).join('');
      upcoming = '<div class="forecast">' + bars + '</div><div class="fc-legend"><span class="fc-cap-mark"></span>红色虚线 = 每天上限 ' + cap + ' 条</div>';
    }
    const pastCounts = {};
    state.logs.forEach(function (l) { pastCounts[l.date] = (pastCounts[l.date] || 0) + 1; });
    let pastBars = '';
    {
      const pd = [];
      let pmax = 1;
      for (let i = 6; i >= 0; i--) {
        const d = S.addDays(t, -i);
        const c = pastCounts[d] || 0;
        pd.push({ d: d, c: c });
        if (c > pmax) pmax = c;
      }
      pastBars = '<div class="forecast">' + pd.map(function (x) {
        const w = x.c > 0 ? Math.max(8, Math.round(x.c / pmax * 100)) : 0;
        return '<div class="fc-row"><span class="fc-day">' + x.d.slice(5) + '</span><div class="fc-track"><div class="fc-bar" style="width:' + w + '%"></div></div><span class="fc-num">' + x.c + '</span></div>';
      }).join('') + '</div>';
    }
    const recordsHTML = recordsListHTML();
    return `
    <div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">学习报告</div></header>
      <div class="report-card">
        <div class="report-h">今日概览</div>
        <div class="report-big">今天复习了 <b>${logToday.length}</b> 个知识点</div>
        ${session && session.deferred ? `<div class="note">今天还有 <b>${session.deferred}</b> 条到期没排上，已顺延到之后几天。</div>` : ''}
        <div class="report-grid">
          <div><div class="rg-v">${mastered}</div><div class="rg-k">已熟练</div></div>
          <div><div class="rg-v">${learning}</div><div class="rg-k">学习中</div></div>
          <div><div class="rg-v">${fresh}</div><div class="rg-k">未开始</div></div>
          <div><div class="rg-v">${state.items.length}</div><div class="rg-k">总计</div></div>
        </div>
        <div class="report-h">复习健康度</div>
        <div class="health">
          <span>逾期未复习 <b class="${overdueCount > 0 ? 'danger' : ''}">${overdueCount}</b> 条</span>
          <span>已复习占比 <b>${coverage}%</b></span>
          <span>连续学习 <b>${cs.streak}</b> 天</span>
          <span>累计复习 <b>${cs.totalReviews}</b> 次</span>
          <span>每天上限 <b>${cap}</b> 条</span>
        </div>
        <div class="report-h">按科目</div>
        <ul class="records">${subjRows}</ul>
        <div class="report-h">近 7 天实际复习</div>
        ${pastBars}
        <div class="report-h">未来 7 天复习量</div>
        ${upcoming}
        ${recordsHTML}
      </div>
      <div class="actions">
        <button class="btn primary" data-act="export">导出图片</button>
        <button class="btn ghost" data-act="copy-summary">复制摘要</button>
        <button class="btn ghost" data-act="back-overview">返回总览</button>
      </div>
    </div>`;
  }

  /* ---------- 业务动作 ---------- */
  function startSession() {
    lastAction = null;
    const cap = S.capacity(state.settings);
    const bal = S.balance(state.items, today(), cap);
    if (bal.moved) save();
    const q = S.todayQueue(state.items, today(), cap);
    session = { ids: q.queue.map(function (i) { return i.id; }), idx: 0, total: q.queue.length, deferred: bal.moved };
  }

  // 继续练习：按最早到期取下一批“本次还没练过”的知识点，每批数量与第一次一致
  function startContinueSession(size) {
    lastAction = null;
    const cap = S.capacity(state.settings);
    const limit = Math.max(1, size || batchSize || cap);
    const pool = state.items.filter(function (it) { return !practicedIds.has(it.id); });
    pool.sort(function (a, b) {
      const da = a.due || '9999-99-99', db = b.due || '9999-99-99';
      return da < db ? -1 : da > db ? 1 : 0;
    });
    const batch = pool.slice(0, limit);
    if (!batch.length) return false;
    session = { ids: batch.map(function (i) { return i.id; }), idx: 0, total: batch.length, deferred: 0 };
    return true;
  }

  function startOverdueSession() {
    lastAction = null;
    const t = today();
    const cap = S.capacity(state.settings);
    const arr = state.items.filter(function (it) { return it.due && it.due < t; })
      .sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; })
      .slice(0, cap);
    if (!arr.length) return false;
    session = { ids: arr.map(function (i) { return i.id; }), idx: 0, total: arr.length, deferred: 0 };
    return true;
  }

  function startForgotSession() {
    lastAction = null;
    const cap = S.capacity(state.settings);
    const arr = state.items.filter(function (it) { return lastQ(it) === 2; })
      .sort(function (a, b) { return (a.due || '') < (b.due || '') ? -1 : 1; })
      .slice(0, cap);
    if (!arr.length) return false;
    session = { ids: arr.map(function (i) { return i.id; }), idx: 0, total: arr.length, deferred: 0 };
    return true;
  }

  function reconcile(existing, lines, subject) {
    const byText = {};
    existing.forEach(function (it) { byText[it.text] = it; });
    const out = lines.map(function (text) {
      if (byText[text]) return byText[text];
      return { id: Store.uid(), text: text, subject: subject, ef: 2.5, interval: 0, reps: 0, due: null, lastReviewed: null, history: [] };
    });
    const fresh = out.filter(function (it) { return !it.due; });
    if (fresh.length) {
      const dueArr = S.initialDue(fresh, today(), state.settings);
      const map = {};
      dueArr.forEach(function (it) { map[it.id] = it.due; });
      out.forEach(function (it) { if (!it.due) it.due = map[it.id]; });
    }
    return out;
  }

  function answerCurrent(q) {
    const id = session.ids[session.idx];
    const idx = state.items.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) {
      lastAction = { itemId: id, before: JSON.parse(JSON.stringify(state.items[idx])), logLen: state.logs.length, recLen: records.length, wasPracticed: practicedIds.has(id) };
      const updated = S.applyReview(state.items[idx], q, today());
      state.items[idx] = updated;
      state.logs.push({ date: today(), itemId: updated.id, text: updated.text, q: q, nextDue: updated.due });
      records.push({ text: updated.text, subject: updated.subject, q: q, nextDue: updated.due });
      practicedIds.add(updated.id);
      save();
    }
    session.idx += 1;
    session.revealed = false;
    if (session.idx >= session.total) { go('done'); return; }
    render();
  }

  function undoLast() {
    if (!lastAction) { toast('没有可撤销的'); return; }
    const a = lastAction;
    const idx = state.items.findIndex(function (x) { return x.id === a.itemId; });
    if (idx >= 0) state.items[idx] = a.before;
    if (state.logs.length > a.logLen) state.logs.length = a.logLen;
    if (records.length > a.recLen) records.length = a.recLen;
    if (!a.wasPracticed) practicedIds.delete(a.itemId);
    if (session && session.idx > 0) session.idx--;
    if (session) session.revealed = false;
    lastAction = null;
    save();
    if (session && session.total) { view = session.mode === 'quiz' ? 'quiz' : 'review'; render(); }
    else { go('overview'); }
  }

  function exportPNG() {
    const t = today();
    const logToday = state.logs.filter(function (l) { return l.date === t; });
    const mastered = state.items.filter(function (i) { return (i.reps || 0) >= 3; }).length;
    const W = 640, H = 460;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#2f6fed'; ctx.fillRect(0, 0, W, 8);
    ctx.fillStyle = '#1f2430'; ctx.font = 'bold 30px "Microsoft YaHei", sans-serif';
    ctx.fillText('忆刻 · 学习报告', 48, 80);
    ctx.fillStyle = '#6b7280'; ctx.font = '18px "Microsoft YaHei", sans-serif';
    ctx.fillText(t, 48, 112);
    ctx.fillStyle = '#1f2430'; ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
    ctx.fillText('今天复习了 ' + logToday.length + ' 个知识点', 48, 180);
    const stats = [
      ['已熟练', mastered],
      ['学习中', state.items.filter(function (i) { return (i.reps || 0) > 0 && (i.reps || 0) < 3; }).length],
      ['未开始', state.items.filter(function (i) { return (i.reps || 0) === 0; }).length],
      ['总计', state.items.length],
    ];
    stats.forEach(function (s, i) {
      const x = 48 + i * 145;
      ctx.fillStyle = '#2f6fed'; ctx.font = 'bold 40px "Microsoft YaHei", sans-serif';
      ctx.fillText(String(s[1]), x, 290);
      ctx.fillStyle = '#6b7280'; ctx.font = '18px "Microsoft YaHei", sans-serif';
      ctx.fillText(s[0], x, 322);
    });
    const studiedN = state.items.filter(function (i) { return (i.reps || 0) > 0; }).length;
    const coveragePct = state.items.length ? Math.round(studiedN / state.items.length * 100) : 0;
    const cs = computeStats();
    const overdueN = state.items.filter(function (i) { return i.due && i.due < t; }).length;
    ctx.fillStyle = '#1f2430'; ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText('已复习占比 ' + coveragePct + '% · 连续 ' + cs.streak + ' 天 · 逾期 ' + overdueN + ' 条', 48, 352);
    ctx.fillStyle = '#e5e7eb'; ctx.fillRect(48, 372, W - 96, 2);
    ctx.fillStyle = '#6b7280'; ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText('用遗忘曲线安排复习：忆刻', 48, 412);
    const a = document.createElement('a');
    a.href = cv.toDataURL('image/png');
    a.download = '忆刻-学习报告-' + t + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('已导出图片');
  }

  function exportBackup() {
    if (!state) { toast('还没有数据'); return; }
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yike-backup-' + today().replace(/-/g, '') + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已导出备份');
  }

  function exportCSV() {
    if (!state || !state.items.length) { toast('还没有知识点'); return; }
    const rows = [['文本', '科目', '复习次数', 'EF', '下次复习', '最后复习']];
    state.items.forEach(function (it) {
      rows.push([it.text, it.subject || '', it.reps || 0, it.ef || 2.5, it.due || '', it.lastReviewed || '']);
    });
    const csv = '﻿' + rows.map(function (r) {
      return r.map(function (f) { return '"' + String(f == null ? '' : f).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yike-' + today().replace(/-/g, '') + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已导出 CSV');
  }

  function copySummary() {
    const t = today();
    const logToday = state.logs.filter(function (l) { return l.date === t; }).length;
    const mastered = state.items.filter(function (i) { return (i.reps || 0) >= 3; }).length;
    const learning = state.items.filter(function (i) { return (i.reps || 0) > 0 && (i.reps || 0) < 3; }).length;
    const fresh = state.items.filter(function (i) { return (i.reps || 0) === 0; }).length;
    const cs = computeStats();
    const overdue = state.items.filter(function (i) { return i.due && i.due < t; }).length;
    const text = '忆刻学习报告 ' + t + '\n今日复习 ' + logToday + ' 个\n已熟练 ' + mastered + ' / 学习中 ' + learning + ' / 未开始 ' + fresh + ' / 共 ' + state.items.length + '\n连续 ' + cs.streak + ' 天 · 累计 ' + cs.totalReviews + ' 次 · 逾期 ' + overdue + ' 条';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制摘要'); }, function () { toast('复制失败'); });
    } else {
      toast('当前环境不支持复制');
    }
  }

  function importBackup() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = function () {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const obj = Store.normalize(JSON.parse(reader.result));
          if (!obj || !obj.settings || !Array.isArray(obj.items)) throw new Error('不是忆刻的备份文件');
          if (state && state.items && state.items.length && !window.confirm('将导入 ' + obj.items.length + ' 个知识点并覆盖当前数据，确定继续？')) return;
          state = obj;
          save();
          records = []; practicedIds = new Set(); session = null;
          toast('已导入备份');
          go('overview');
        } catch (e) {
          toast('导入失败：' + e.message);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  function showAbout() {
    const ov = document.createElement('div');
    ov.className = 'modal-mask';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="关于忆刻">
      <h3>忆刻 · 一句话</h3>
      <p>别人帮你决定「学什么」，忆刻帮你决定「什么时候复习」——用遗忘曲线排程，时间不够时诚实告诉你哪些可以放弃。</p>
      <ul class="modal-list">
        <li>考试倒排 + 来不及预警</li>
        <li>每日负载均衡、超量自动顺延</li>
        <li>零安装、粘贴即排程、数据本地留存</li>
      </ul>
      <button class="btn primary" data-close>知道了</button>
    </div>`;
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.hasAttribute('data-close')) ov.remove();
    });
    document.body.appendChild(ov);
  }

  function showItemDetail(id) {
    const it = state.items.find(function (x) { return x.id === id; });
    if (!it) return;
    const ov = document.createElement('div');
    ov.className = 'modal-mask';
    const hist = (it.history || []).length;
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="知识点详情">
      <h3>${esc(it.text)}</h3>
      <ul class="modal-list">
        ${it.subject ? '<li>科目：' + esc(it.subject) + '</li>' : ''}
        <li>已复习：${it.reps || 0} 次</li>
        <li>下次复习：${it.due || '—'}</li>
        <li>记忆强度 EF：${it.ef || 2.5}</li>
        <li>历史记录：${hist} 条</li>
      </ul>
      <button class="btn primary" data-close>关闭</button>
    </div>`;
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.hasAttribute('data-close')) ov.remove(); });
    document.body.appendChild(ov);
  }

  function showSearch() {
    const ov = document.createElement('div');
    ov.className = 'modal-mask';
    ov.innerHTML = `<div class="modal search-modal" role="dialog" aria-modal="true" aria-label="搜索知识点">
      <input id="searchInput" class="search-input" placeholder="输入关键词搜索知识点…" aria-label="搜索框">
      <div id="searchResults" class="search-results"></div>
      <button class="btn ghost" data-close>关闭</button>
    </div>`;
    document.body.appendChild(ov);
    const input = ov.querySelector('#searchInput');
    const results = ov.querySelector('#searchResults');
    function run() {
      const q = input.value.trim().toLowerCase();
      const list = state.items.filter(function (it) { return !q || it.text.toLowerCase().indexOf(q) >= 0; }).slice(0, 40);
      results.innerHTML = list.length
        ? list.map(function (it) { return `<button class="search-item" data-sid="${it.id}">${esc(it.text)}<span class="search-meta">复习 ${it.reps || 0} 次 · 下次 ${it.due || '—'}</span></button>`; }).join('')
        : '<div class="muted" style="padding:12px 4px">没有匹配的知识点</div>';
    }
    input.addEventListener('input', run);
    results.addEventListener('click', function (e) {
      const b = e.target.closest('[data-sid]');
      if (b) showItemDetail(b.dataset.sid);
    });
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.hasAttribute('data-close')) ov.remove(); });
    run();
    setTimeout(function () { input.focus(); }, 30);
  }

  function runSelfTests() {
    const out = [];
    function chk(name, cond, detail) { out.push({ name: name, ok: !!cond, detail: detail || '' }); }
    try {
      chk('日期差 diffDays', S.diffDays('2026-11-26', '2026-12-01') === 5);
      chk('加天数 addDays', S.addDays('2026-11-26', 5) === '2026-12-01');
      let s = { ef: 2.5, interval: 0, reps: 0 };
      s = S.sm2Step(s, 5); const a1 = s.reps === 1 && s.interval === 1;
      s = S.sm2Step(s, 5); const a2 = s.reps === 2 && s.interval === 6;
      chk('SM-2 间隔推进', a1 && a2);
      const f = S.sm2Step({ ef: 2.5, interval: 10, reps: 3 }, 2);
      chk('SM-2 忘记打回', f.reps === 0 && f.interval === 1);
      chk('容量：60 分钟=30 条', S.capacity({ dailyMinutes: 60 }) === 30);
      chk('容量：每日目标覆盖', S.capacity({ dailyMinutes: 60, dailyTarget: 7 }) === 7);
      const it100 = Array.from({ length: 100 }, function (_, i) { return { id: 'a' + i, text: 'a' + i, ef: 2.5, interval: 0, reps: 0, due: null }; });
      const sch = S.initialDue(it100, '2026-11-26', { examDate: '2026-12-26', dailyMinutes: 20 });
      const day = {};
      sch.forEach(function (x) { day[x.due] = (day[x.due] || 0) + 1; });
      const maxDay = Math.max.apply(null, Object.keys(day).map(function (k) { return day[k]; }));
      chk('铺排不超容量', maxDay <= 10, '单日最多 ' + maxDay);
      const many = Array.from({ length: 50 }, function (_, i) { return { id: 'x' + i, text: 'x' + i, ef: 2.5, interval: 0, reps: 0, due: '2026-11-26' }; });
      const r = S.balance(many, '2026-11-26', 30);
      const q = S.todayQueue(many, '2026-11-26', 30);
      chk('负载均衡顺延', r.moved === 20 && q.queue.length === 30 && q.overflowCount === 0, '顺延 ' + r.moved + ' 条');
    } catch (e) {
      chk('运行异常', false, e.message);
    }
    return out;
  }

  function viewSelftest() {
    const res = runSelfTests();
    const pass = res.filter(function (x) { return x.ok; }).length;
    const rows = res.map(function (x) {
      return `<li><span class="rec-tag ${x.ok ? 'rec-good' : 'rec-bad'}">${x.ok ? '通过' : '失败'}</span><span class="rec-text">${esc(x.name)}${x.detail ? ' · ' + esc(x.detail) : ''}</span></li>`;
    }).join('');
    return `<div class="screen">
      <header class="topbar"><div class="logo">忆刻</div><div class="sub">算法自检</div></header>
      <div class="report-card">
        <div class="report-big"><b>${pass}</b> / ${res.length} 项通过</div>
        <ul class="records">${rows}</ul>
      </div>
      <div class="actions"><button class="btn primary" data-act="back-overview">返回总览</button></div>
    </div>`;
  }

  function showShortcuts() {
    const ov = document.createElement('div');
    ov.className = 'modal-mask';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="快捷键">
      <h3>快捷键</h3>
      <ul class="modal-list">
        <li>1 / 2 / 3 / 4 — 评分：忘了 / 勉强 / 熟练 / 简单</li>
        <li>空格 — 抽查时显示答案</li>
        <li>Ctrl / ⌘ + K — 搜索知识点</li>
        <li>Enter — 完成页继续练习</li>
        <li>Esc — 关闭弹窗 / 返回总览</li>
        <li>? — 打开本说明</li>
      </ul>
      <button class="btn primary" data-close>知道了</button>
    </div>`;
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.hasAttribute('data-close')) ov.remove(); });
    document.body.appendChild(ov);
  }

  /* ---------- 事件委托 ---------- */
  function handle(act, btn) {
    switch (act) {
      case 'start': {
        ensureState();
        habitAnswers = []; habitType = null;
        go('habit');
        break;
      }
      case 'skip-habit': {
        ensureState();
        state.settings.subject = SEED.subject;
        state.settings.examDate = S.addDays(today(), 21);
        state.settings.dailyMinutes = 60;
        state.settings.habitType = null;
        state.items = reconcile([], SEED.points, SEED.subject);
        save();
        go('overview');
        break;
      }
      case 'opt': {
        const qi = Number(btn.dataset.q);
        const type = btn.dataset.type;
        habitAnswers[qi] = type;
        const block = btn.closest('.q-block');
        block.querySelectorAll('.opt').forEach(function (b) { b.classList.remove('sel'); });
        btn.classList.add('sel');
        const answered = habitAnswers.filter(Boolean).length;
        const sub = document.querySelector('[data-act="habit-submit"]');
        if (sub) {
          sub.disabled = answered < Habit.QUESTIONS.length;
          sub.textContent = '查看结果（' + answered + '/' + Habit.QUESTIONS.length + '）';
        }
        break;
      }
      case 'habit-submit': {
        if (habitAnswers.filter(Boolean).length < Habit.QUESTIONS.length) { toast('每题都选一下'); return; }
        habitType = Habit.score(habitAnswers);
        ensureState();
        state.settings.habitType = habitType;
        if (!state.settings.dailyMinutes || state.settings.dailyMinutes === 60) {
          state.settings.dailyMinutes = Habit.TYPES[habitType].dailyMinutes;
        }
        save();
        go('habitResult');
        break;
      }
      case 'habit-continue': go('setup'); break;
      case 'load-seed': {
        const ta = document.getElementById('points');
        const sub = document.getElementById('subject');
        if (ta) ta.value = SEED.points.join('\n');
        if (sub && !sub.value) sub.value = SEED.subject;
        break;
      }
      case 'clear-points': {
        const ta = document.getElementById('points');
        if (ta) ta.value = '';
        break;
      }
      case 'save-setup': {
        const ta = document.getElementById('points');
        const raw = (ta.value || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        const lines = Array.from(new Set(raw)); // 重复行去重
        if (!lines.length) { toast('至少写一个知识点'); return; }
        const subject = (document.getElementById('subject').value || '').trim();
        const examDate = document.getElementById('examDate').value || null;
        const dm = Math.max(10, parseInt(document.getElementById('dailyMinutes').value || '60', 10) || 60);
        const dtEl = document.getElementById('dailyTarget');
        const dailyTarget = dtEl ? Math.max(0, parseInt(dtEl.value || '0', 10) || 0) : 0;
        const examPast = examDate && examDate < today();
        ensureState();
        state.settings.subject = subject;
        state.settings.examDate = examDate;
        state.settings.dailyMinutes = dm;
        state.settings.dailyTarget = dailyTarget;
        state.items = reconcile(state.items, lines, subject);
        state.items.forEach(function (it) { it.subject = subject; }); // 标签传播到所有条目
        save();
        if (examPast) toast('注意：考试日期在过去，已保存，可到「编辑设置」更新');
        go('overview');
        break;
      }
      case 'go-review':
        records = []; practicedIds = new Set();
        startSession(); batchSize = session.total; go('review');
        break;
      case 'continue': {
        const ok = startContinueSession();
        if (ok) go('review'); else toast('全部知识点都练过一遍了');
        break;
      }
      case 'undo': undoLast(); break;
      case 'end-review': go('overview'); toast('已结束本轮'); break;
      case 'quiz': {
        records = [];
        const ok = startQuizSession();
        if (ok) go('quiz'); else toast('还没有复习过的单词，先复习几条再抽查');
        break;
      }
      case 'review-overdue': {
        records = []; practicedIds = new Set();
        const oko = startOverdueSession();
        if (oko) { batchSize = session.total; go('review'); } else toast('没有逾期的知识点');
        break;
      }
      case 'review-forgot': {
        records = []; practicedIds = new Set();
        const okf = startForgotSession();
        if (okf) { batchSize = session.total; go('review'); } else toast('没有忘过的知识点');
        break;
      }
      case 'quiz-weak': {
        records = [];
        const okw = startQuizSession(true);
        if (okw) go('quiz'); else toast('还没有薄弱项，先复习几条');
        break;
      }
      case 'quiz-reveal': if (session) { session.revealed = true; render(); } break;
      case 'practice-any': {
        records = []; practicedIds = new Set();
        const ok = startContinueSession(S.capacity(state.settings));
        if (ok) { batchSize = session.total; go('review'); } else toast('还没有知识点，先录入一些');
        break;
      }
      case 'edit': go('setup'); break;
      case 'manage': go('manage'); break;
      case 'history': go('history'); break;
      case 'edit-item': {
        const eid = btn.dataset.id;
        const ei = state.items.findIndex(function (x) { return x.id === eid; });
        if (ei >= 0) {
          const nv = window.prompt('修改知识点内容', state.items[ei].text);
          if (nv != null && nv.trim()) { state.items[ei].text = nv.trim(); save(); toast('已修改'); render(); }
        }
        break;
      }
      case 'del-item': {
        const did = btn.dataset.id;
        if (window.confirm('删除这个知识点？')) {
          state.items = state.items.filter(function (it) { return it.id !== did; });
          save();
          if (state.items.length) render(); else go('overview');
        }
        break;
      }
      case 'master-item': {
        const mid = btn.dataset.id;
        const mi = state.items.findIndex(function (x) { return x.id === mid; });
        if (mi >= 0) {
          state.items[mi].reps = Math.max(state.items[mi].reps || 0, 3);
          state.items[mi].interval = Math.max(state.items[mi].interval || 1, 7);
          state.items[mi].due = S.addDays(today(), 7);
          state.items[mi].lastReviewed = today();
          save(); toast('已标记掌握'); render();
        }
        break;
      }
      case 'back-overview': go('overview'); break;
      case 'report': go('report'); break;
      case 'clear-logs': {
        if (window.confirm('清空所有复习记录？（知识点会保留）')) {
          state.logs = []; records = []; save(); toast('已清空复习记录'); render();
        }
        break;
      }
      case 'reset': {
        if (window.confirm('确定清空所有数据重新开始？此操作不可撤销。')) {
          Store.reset(); state = null; habitAnswers = []; habitType = null; session = null;
          go('intro');
        }
        break;
      }
      case 'ans': answerCurrent(Number(btn.dataset.q)); break;
      case 'export': exportPNG(); break;
      case 'export-backup': exportBackup(); break;
      case 'export-csv': exportCSV(); break;
      case 'copy-summary': copySummary(); break;
      case 'import-backup': importBackup(); break;
      case 'about': showAbout(); break;
      case 'font-inc': ensureState(); state.settings.fontScale = Math.min(1.4, Math.round(((state.settings.fontScale || 1) + 0.1) * 10) / 10); save(); applyFontScale(); break;
      case 'font-dec': ensureState(); state.settings.fontScale = Math.max(0.8, Math.round(((state.settings.fontScale || 1) - 0.1) * 10) / 10); save(); applyFontScale(); break;
      case 'search': showSearch(); break;
    }
  }

  document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    if (btn.disabled) return;
    handle(btn.dataset.act, btn);
  });

  // ESC 关闭弹窗 / 返回总览；Ctrl+K 搜索；完成页回车继续
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      const m = document.querySelector('.modal-mask');
      if (m) { m.remove(); return; }
      if (view === 'review' || view === 'quiz' || view === 'history' || view === 'manage' || view === 'report' || view === 'done') {
        go('overview');
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      if (!document.querySelector('.modal-mask')) { e.preventDefault(); showSearch(); }
    }
    if (e.key === '?' && !document.querySelector('.modal-mask')) { e.preventDefault(); showShortcuts(); }
    if (view === 'done' && e.key === 'Enter') {
      e.preventDefault();
      const ok = startContinueSession();
      if (ok) go('review');
    }
  });

  // 键盘：空格翻面（抽查）、1/2/3/4 打分
  document.addEventListener('keydown', function (e) {
    if (view !== 'review' && view !== 'quiz') return;
    if (!session || !session.total) return;
    if (e.key === ' ' && view === 'quiz' && !session.revealed) {
      e.preventDefault(); session.revealed = true; render(); return;
    }
    const map = { '1': 2, '2': 3, '3': 4, '4': 5 };
    if (map[e.key] != null) {
      if (view === 'quiz' && !session.revealed) return;
      e.preventDefault();
      answerCurrent(map[e.key]);
    }
  });

  /* ---------- 启动 ---------- */
  (function boot() {
    const params = new URLSearchParams(location.search);
    if (params.get('selftest') === '1') { view = 'selftest'; render(); return; }
    const demo = params.get('demo') === '1';
    if (demo) {
      ensureState();
      if (!state.items.length) {
        state.settings.subject = SEED.subject;
        state.settings.examDate = S.addDays(today(), 21);
        state.settings.dailyMinutes = 60;
        state.items = reconcile([], SEED.points, SEED.subject);
        save();
      }
      records = []; practicedIds = new Set();
      startSession(); batchSize = session.total;
      view = 'review';
    } else if (state && state.items && state.items.length) {
      view = 'overview';
    } else {
      view = 'intro';
    }
    const qv = params.get('view');
    if (qv && state && state.items && state.items.length && ['overview', 'report', 'manage', 'history', 'review', 'quiz', 'setup'].indexOf(qv) >= 0) {
      view = qv;
    }
    render();
  })();
})();
