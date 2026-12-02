const S = require('./scheduler.js');
const assert = require('assert');

// 1) 日期工具
assert.strictEqual(S.diffDays('2026-11-26', '2026-11-30'), 4);
assert.strictEqual(S.addDays('2026-11-26', 5), '2026-12-01');
assert.strictEqual(S.diffDays('2026-11-26', '2026-11-26'), 0);

// 2) SM-2：熟练扩大间隔、忘记打回
let s = { ef: 2.5, interval: 0, reps: 0 };
s = S.sm2Step(s, 5); assert.strictEqual(s.reps, 1); assert.strictEqual(s.interval, 1);
s = S.sm2Step(s, 5); assert.strictEqual(s.reps, 2); assert.strictEqual(s.interval, 6);
s = S.sm2Step(s, 5); assert.strictEqual(s.reps, 3); assert.ok(s.interval > 6);
let f = S.sm2Step(s, 2); assert.strictEqual(f.reps, 0); assert.strictEqual(f.interval, 1);
// 勉强(q=3) 会让 EF 下降但仍通过
let hard = S.sm2Step({ ef: 2.5, interval: 6, reps: 2 }, 3);
assert.ok(hard.ef < 2.5 && hard.reps === 3);

// 3) 初始铺排：20 个点、考试 30 天后、每天 60 分钟 -> 分散到 7 天，每天约 3
const items = Array.from({ length: 20 }, (_, i) => ({ id: 'i' + i, text: 't' + i, ef: 2.5, interval: 0, reps: 0, due: null, history: [] }));
const settings = { examDate: '2026-12-26', dailyMinutes: 60 };
const sched = S.initialDue(items, '2026-11-26', settings);
const byDay = {};
sched.forEach(it => { byDay[it.due] = (byDay[it.due] || 0) + 1; });
assert.strictEqual(Object.keys(byDay).length, 7, '应铺到7天');
assert.strictEqual(byDay['2026-11-26'], 3, '今天应3条');
assert.ok(sched.every(it => it.due >= '2026-11-26' && it.due <= '2026-12-26'));

// 4) 容量
assert.strictEqual(S.capacity({ dailyMinutes: 60 }), 30);
assert.strictEqual(S.capacity({ dailyMinutes: 10 }), 5);

// 5) analyze：考试 30 天后，20 点均应能在考前复习到 >=3 次 -> 无来不及
const today = '2026-11-26';
const a = S.analyze(sched, settings, today);
assert.strictEqual(a.atRisk.length, 0, '30天应无来不及，实际:' + a.atRisk.length);
assert.ok(Object.keys(a.load).length >= 7, '负载应覆盖多天');

// 6) 考试太近：3 天后 -> 应出现来不及
const near = { examDate: '2026-11-29', dailyMinutes: 60 };
const a2 = S.analyze(sched, near, today);
assert.ok(a2.atRisk.length > 0, '3天考试应出现来不及');

// 7) 今日队列
const q = S.todayQueue(sched, today, 30);
assert.strictEqual(q.queue.length, 3);
assert.strictEqual(q.overflowCount, 0);

// 8) applyReview 写回 due/history
const r = S.applyReview(sched[0], 5, today);
assert.ok(r.due > today && r.history.length === 1 && r.reps === 1);

// 9) 容量铺排：100 点、每天 20 分钟(cap=10) -> 单日不超过容量
{
  const it100 = Array.from({ length: 100 }, (_, i) => ({ id: 'a' + i, text: 'a' + i, ef: 2.5, interval: 0, reps: 0, due: null }));
  const st = { examDate: S.addDays('2026-11-26', 30), dailyMinutes: 20 };
  const sch = S.initialDue(it100, '2026-11-26', st);
  const day = {};
  sch.forEach(x => day[x.due] = (day[x.due] || 0) + 1);
  const maxPerDay = Math.max(...Object.values(day));
  assert.ok(maxPerDay <= 10, '容量铺排超限: ' + maxPerDay);
}

// 10) 负载均衡：50 条今日到期、cap=30 -> 顺延 20，今日队列=30、无溢出
{
  const many = Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i, text: 'x' + i, ef: 2.5, interval: 0, reps: 0, due: '2026-11-26' }));
  const r = S.balance(many, '2026-11-26', 30);
  assert.strictEqual(r.moved, 20, '应顺延20, 实际 ' + r.moved);
  const q = S.todayQueue(many, '2026-11-26', 30);
  assert.strictEqual(q.queue.length, 30);
  assert.strictEqual(q.overflowCount, 0, '已顺延后不应再有溢出');
  const moved = many.filter(x => x.due > '2026-11-26');
  assert.strictEqual(moved.length, 20);
  assert.ok(moved.every(x => x.due <= S.addDays('2026-11-26', 120)));
  // 幂等：再均衡一次不应再动
  assert.strictEqual(S.balance(many, '2026-11-26', 30).moved, 0);
}

console.log('所有算法断言通过 ✔');
