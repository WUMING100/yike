/* 忆刻 · 学习习惯小诊断（5 题）
 * 只用于给排程设默认参数与叙述，不做任何临床/病理判断。
 */
(function (root) {
  const TYPES = {
    steady: {
      name: '匀速型',
      desc: '你习惯细水长流、按计划推进。保持节奏，系统会把复习均匀铺开，别让某天堆太满。',
      dailyMinutes: 60,
    },
    procrastinator: {
      name: '拖延型',
      desc: '你常想“明天再说”。给你把每日门槛调低、任务切小，先开始比学满更重要。',
      dailyMinutes: 30,
    },
    crammer: {
      name: '突击型',
      desc: '你能爆发、也可能考前才猛攻。前期别排太挤，把力气留给冲刺，系统会留出缓冲。',
      dailyMinutes: 40,
    },
    nightowl: {
      name: '夜猫型',
      desc: '你在深夜效率最高。每日任务按晚间安排更顺，白天不必硬逼自己。',
      dailyMinutes: 60,
    },
  };

  const QUESTIONS = [
    {
      q: '离考试还有一个月，你现在的状态最像：',
      options: [
        { label: '每天推进一点，心里踏实', type: 'steady' },
        { label: '知道该学但总往后拖', type: 'procrastinator' },
        { label: '还早呢，考前一周再说', type: 'crammer' },
        { label: '只有深夜才静得下心', type: 'nightowl' },
      ],
    },
    {
      q: '坐下来复习时，你最常：',
      options: [
        { label: '按计划走完', type: 'steady' },
        { label: '先刷会儿手机', type: 'procrastinator' },
        { label: '一口气猛学几小时，然后几天不碰', type: 'crammer' },
        { label: '越晚越有状态', type: 'nightowl' },
      ],
    },
    {
      q: '面对一个没弄懂的知识点：',
      options: [
        { label: '当天就回去弄明白', type: 'steady' },
        { label: '拖着，指望老师再说', type: 'procrastinator' },
        { label: '先记下来，集中处理', type: 'crammer' },
        { label: '留到夜里独自琢磨', type: 'nightowl' },
      ],
    },
    {
      q: '你更认同哪句话：',
      options: [
        { label: '细水长流', type: 'steady' },
        { label: '明天一定开始', type: 'procrastinator' },
        { label: '临时抱佛脚也管用', type: 'crammer' },
        { label: '我是夜行动物', type: 'nightowl' },
      ],
    },
    {
      q: '如果每天只给你 1 小时复习，你会：',
      options: [
        { label: '严格执行', type: 'steady' },
        { label: '大概率用来看别的', type: 'procrastinator' },
        { label: '攒到周末一口气学 7 小时', type: 'crammer' },
        { label: '放在睡前', type: 'nightowl' },
      ],
    },
  ];

  function score(answers) {
    const tally = { steady: 0, procrastinator: 0, crammer: 0, nightowl: 0 };
    answers.forEach(function (a) { if (tally[a] != null) tally[a] += 1; });
    let best = 'steady', bv = -1;
    Object.keys(tally).forEach(function (k) { if (tally[k] > bv) { bv = tally[k]; best = k; } });
    return best;
  }

  const Habit = { QUESTIONS: QUESTIONS, TYPES: TYPES, score: score };
  root.Habit = Habit;
  if (typeof module !== 'undefined' && module.exports) module.exports = Habit;
})(typeof window !== 'undefined' ? window : globalThis);
