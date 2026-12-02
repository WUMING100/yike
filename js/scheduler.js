/* 忆刻 · 排程算法（纯函数，浏览器与 Node 通用）
 * 间隔重复采用 SM-2 变体；面向“考试倒排”而非终身积累。
 */
(function (root) {
  const MIN_PER_ITEM = 2; // 每个知识点每次复习约 2 分钟

  function parseISO(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function toISO(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function todayISO() { return toISO(new Date()); }
  function addDays(iso, n) {
    const dt = parseISO(iso);
    dt.setDate(dt.getDate() + n);
    return toISO(dt);
  }
  // b - a，单位天
  function diffDays(a, b) {
    return Math.round((parseISO(b) - parseISO(a)) / 86400000);
  }

  function capacity(settings) {
    if (settings && typeof settings.dailyTarget === 'number' && settings.dailyTarget > 0) {
      return Math.max(1, Math.floor(settings.dailyTarget));
    }
    return Math.max(1, Math.floor((settings.dailyMinutes || 60) / MIN_PER_ITEM));
  }

  // SM-2 变体：q<3 视为忘记；q>=3 通过，通过时才调整 EF
  function sm2Step(s, q) {
    let ef = s.ef, interval = s.interval, reps = s.reps;
    if (q < 3) {
      reps = 0;
      interval = 1;
    } else {
      if (reps === 0) interval = 1;
      else if (reps === 1) interval = 6;
      else interval = Math.round(interval * ef);
      reps += 1;
      ef = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
      if (ef < 1.3) ef = 1.3;
      ef = Math.round(ef * 100) / 100;
    }
    return { ef, interval, reps };
  }

  // 实际复习后更新一个知识点
  function applyReview(item, q, dateISO) {
    const s = sm2Step({ ef: item.ef || 2.5, interval: item.interval || 0, reps: item.reps || 0 }, q);
    return Object.assign({}, item, {
      ef: s.ef,
      interval: s.interval,
      reps: s.reps,
      due: addDays(dateISO, s.interval),
      lastReviewed: dateISO,
      history: (item.history || []).concat([{ date: dateISO, q: q }]),
    });
  }

  // 新知识点首次复习日：既按每日容量上限铺开，又尽量分散（最多 7 天）
  function initialDue(items, startISO, settings) {
    const N = items.length;
    if (!N) return items;
    const cap = capacity(settings);
    let days = Math.max(Math.min(7, N), Math.ceil(N / cap)); // 至少满足容量，且尽量分散
    days = Math.min(days, N);
    if (settings.examDate) {
      const daysToExam = diffDays(startISO, settings.examDate);
      days = daysToExam > 0 ? Math.max(1, Math.min(days, daysToExam)) : 1; // 塞不进就都放今天，交给“来不及”提示
    }
    days = Math.max(1, days);
    const perDay = Math.ceil(N / days);
    return items.map(function (it, i) {
      return Object.assign({}, it, { due: addDays(startISO, Math.floor(i / perDay)) });
    });
  }

  function dueList(items, todayISO_) {
    const due = items.filter(function (it) { return it.due && it.due <= todayISO_; });
    due.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
    return due;
  }

  // 负载均衡：今日到期超过容量时，把最不紧急（due 最晚）的顺延到之后有空位的日子
  // 直接修改传入 items 的 due，返回顺延条数
  function balance(items, todayISO_, cap) {
    const due = dueList(items, todayISO_);
    if (due.length <= cap) return { moved: 0 };
    const overflow = due.slice(cap); // 保留最紧急的在今天
    const buckets = {};
    items.forEach(function (it) {
      if (it.due && it.due > todayISO_) buckets[it.due] = (buckets[it.due] || 0) + 1;
    });
    const MAX = addDays(todayISO_, 120);
    overflow.forEach(function (it) {
      let d = addDays(todayISO_, 1);
      let guard = 0;
      while ((buckets[d] || 0) >= cap && diffDays(d, MAX) >= 0 && guard < 240) {
        d = addDays(d, 1); guard++;
      }
      buckets[d] = (buckets[d] || 0) + 1;
      it.due = d;
    });
    return { moved: overflow.length };
  }

  // 用假设质量 q 模拟一个知识点从今天到考试日的复习日
  function projectItem(item, todayISO_, examISO, q) {
    q = q == null ? 3 : q;
    let due = item.due;
    if (diffDays(todayISO_, due) < 0) due = todayISO_; // 逾期 -> 今天
    let s = { ef: item.ef || 2.5, interval: item.interval || 0, reps: item.reps || 0 };
    const maxDate = examISO || addDays(todayISO_, 365);
    const dates = [];
    let guard = 0;
    while (diffDays(due, maxDate) >= 0 && guard < 400) {
      dates.push(due);
      const st = sm2Step(s, q);
      s = { ef: st.ef, interval: st.interval, reps: st.reps };
      due = addDays(due, Math.max(1, st.interval));
      guard++;
    }
    return { dates: dates, endState: s, nextDue: due };
  }

  // 汇总：未来负载 map、来不及清单、超载日
  function analyze(items, settings, todayISO_) {
    const exam = settings.examDate;
    const cap = capacity(settings);
    const load = {};
    const atRisk = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      const p = projectItem(it, todayISO_, exam, 3);
      for (let j = 0; j < p.dates.length; j++) {
        const d = p.dates[j];
        load[d] = (load[d] || 0) + 1;
      }
      // 保守假设下考前来不及复习到位（不足 3 次）
      if (exam && p.endState.reps < 3) {
        atRisk.push({ id: it.id, text: it.text, reps: p.endState.reps });
      }
    }
    const overload = Object.keys(load).filter(function (d) { return load[d] > cap; });
    return { load: load, atRisk: atRisk, overload: overload, capacity: cap };
  }

  // 今日队列：到期（含逾期）的实际任务，按到期日排序，按容量截断
  function todayQueue(items, todayISO_, cap) {
    const due = dueList(items, todayISO_);
    return { queue: due.slice(0, cap), overflowCount: Math.max(0, due.length - cap) };
  }

  const Scheduler = {
    MIN_PER_ITEM: MIN_PER_ITEM,
    parseISO: parseISO, toISO: toISO, todayISO: todayISO,
    addDays: addDays, diffDays: diffDays, capacity: capacity,
    sm2Step: sm2Step, applyReview: applyReview, initialDue: initialDue,
    projectItem: projectItem, analyze: analyze, todayQueue: todayQueue, balance: balance,
  };
  root.Scheduler = Scheduler;
  if (typeof module !== 'undefined' && module.exports) module.exports = Scheduler;
})(typeof window !== 'undefined' ? window : globalThis);
