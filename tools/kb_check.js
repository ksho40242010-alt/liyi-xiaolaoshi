const fs = require('fs');
const kb = require('../lib/kb');

const lines = [];
lines.push('init: ' + kb.init());
lines.push('stats: ' + JSON.stringify(kb.stats()));

const qs = ['为什么要说谢谢？', '什么时候说对不起', '别人抢我东西怎么办', '怎么加入别人的游戏',
            '生气怎么办', '打喷嚏要捂嘴吗', '图书馆可以说话吗', '今天天气怎么样', '你会唱歌吗',
            '新朋友怎么自我介绍', '吃饭可以看手机吗', '同学被欺负'];
for (const q of qs) {
  const r = kb.search(q, 3);
  if (r.answers.length) {
    lines.push(`Q ${q}\n   -> [${r.answers[0].score}] ${r.answers[0].q}\n      ${r.answers[0].a.slice(0, 60)}`);
  } else {
    lines.push(`Q ${q}\n   -> (无结果) 建议: ${r.suggestions.join(' / ')}`);
  }
}
fs.writeFileSync(__dirname + '/kb_out.txt', lines.join('\n'), 'utf8');
console.log('written tools/kb_out.txt');
