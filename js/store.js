/* 忆刻 · 数据存储（localStorage，无后端无账号） */
(function (root) {
  const KEY = 'yike.v1';

  function blank() {
    return {
      version: 1,
      settings: { examDate: null, dailyMinutes: 60, dailyTarget: 0, habitType: null, subject: '', fontScale: 1 },
      items: [],
      logs: [],
      createdAt: new Date().toISOString(),
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      return normalize(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  // 校验并补全字段，防止脏数据/旧版本导致崩溃
  function normalize(s) {
    if (!s || typeof s !== 'object') return null;
    if (!s.settings || typeof s.settings !== 'object') s.settings = {};
    const st = s.settings;
    if (typeof st.dailyMinutes !== 'number' || !isFinite(st.dailyMinutes) || st.dailyMinutes < 10) st.dailyMinutes = 60;
    if (st.examDate != null && typeof st.examDate !== 'string') st.examDate = null;
    if (typeof st.subject !== 'string') st.subject = '';
    if (st.habitType == null) st.habitType = null;
    if (typeof st.fontScale !== 'number' || !isFinite(st.fontScale)) st.fontScale = 1;
    st.fontScale = Math.max(0.8, Math.min(1.4, st.fontScale));
    if (typeof st.dailyTarget !== 'number' || !isFinite(st.dailyTarget) || st.dailyTarget < 0) st.dailyTarget = 0;
    if (!Array.isArray(s.items)) s.items = [];
    s.items = s.items.filter(function (it) {
      return it && typeof it === 'object' && typeof it.text === 'string';
    }).map(function (it) {
      return {
        id: (typeof it.id === 'string' && it.id) ? it.id : uid(),
        text: it.text,
        subject: typeof it.subject === 'string' ? it.subject : '',
        ef: (typeof it.ef === 'number' && isFinite(it.ef)) ? it.ef : 2.5,
        interval: (typeof it.interval === 'number' && isFinite(it.interval)) ? it.interval : 0,
        reps: (typeof it.reps === 'number' && isFinite(it.reps)) ? it.reps : 0,
        due: typeof it.due === 'string' ? it.due : null,
        lastReviewed: typeof it.lastReviewed === 'string' ? it.lastReviewed : null,
        history: Array.isArray(it.history) ? it.history : [],
      };
    });
    if (!Array.isArray(s.logs)) s.logs = [];
    if (s.version == null) s.version = 1;
    return s;
  }

  function save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
    catch (e) { return false; }
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) {}
  }

  function uid() {
    return 'i' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  const Store = { KEY: KEY, blank: blank, load: load, save: save, reset: reset, uid: uid, normalize: normalize };
  root.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
