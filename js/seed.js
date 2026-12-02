/* 忆刻 · 示例数据（一键载入，帮助空手演示） */
(function (root) {
  const SEED = {
    subject: '英语 CET-6',
    points: [
      'abandon 放弃，抛弃',
      'ambiguous 模棱两可的',
      'coherent 连贯的',
      'compensate 补偿',
      'constitute 构成',
      'deliberate 深思熟虑的',
      'diminish 减少，削弱',
      'elaborate 精心制作的',
      'eliminate 消除',
      'exaggerate 夸大',
      'facilitate 促进',
      'incorporate 合并',
      'inevitable 不可避免的',
      'integrate 整合',
      'manipulate 操纵',
      'notwithstanding 尽管',
      'predominant 占主导的',
      'reinforce 加强',
      'subsequent 随后的',
      'undermine 削弱',
    ],
  };
  root.SEED = SEED;
  if (typeof module !== 'undefined' && module.exports) module.exports = SEED;
})(typeof window !== 'undefined' ? window : globalThis);
