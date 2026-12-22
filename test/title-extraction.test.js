'use strict';
// 白盒测试：VM + stub document 加载 extractor.js，验证 questionTitle 取值链。
// 关键场景复现线上 bug：首页信息流导出时，页面级标题缺失，
// 松散 h1 兜底抓到侧边栏噪声「(99+ 封私信) 首页」。
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'extractor.js'), 'utf8');

const sandbox = {
  document: null, // 每个场景替换
  location: { origin: 'https://www.zhihu.com', pathname: '/', href: 'https://www.zhihu.com/' },
  console
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const ext = sandbox.ZhihuPdfExtractor;
assert.ok(ext && typeof ext.questionTitle === 'function', 'extractor 应导出 questionTitle');

// 每场景的 document stub
function makeDoc(cfg) {
  cfg = cfg || {};
  const h1s = (cfg.h1s || []).map((h) => ({
    textContent: h.text,
    querySelector: (sel) => (h.hasQLink && sel.includes('/question/') ? { textContent: 'q' } : null),
    closest: (sel) => (h.inHeader && sel === '.QuestionHeader' ? {} : null)
  }));
  const scripts = (cfg.jsonLd || []).map((j) => ({ textContent: j }));
  return {
    title: cfg.docTitle || '',
    querySelector(sel) {
      if (sel === '.QuestionHeader-title' || sel === 'h1.QuestionHeader-title') {
        return cfg.qHeader == null ? null : { textContent: cfg.qHeader };
      }
      if (sel === 'meta[property="og:title"]') {
        return cfg.og == null ? null : { getAttribute: () => cfg.og };
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'h1') return h1s;
      if (sel === 'script[type="application/ld+json"]') return scripts;
      return [];
    }
  };
}

// 场景 1：问题页 —— 页面级精确标题优先
sandbox.document = makeDoc({ qHeader: '  页面级问题标题  ', og: '别的', docTitle: '别的' });
assert.strictEqual(ext.questionTitle([]), '页面级问题标题', '问题页应取页面级标题并压缩空白');

// 场景 2：首页信息流（线上 bug 复现）—— 卡片所属问题优先于噪声 h1/og/默认标题
sandbox.document = makeDoc({
  h1s: [{ text: '(99+ 封私信) 首页' }], // 侧边栏噪声 h1，无问题链接
  og: '知乎 - 有问题就会有答案',
  docTitle: '知乎 - 有问题就会有答案'
});
assert.strictEqual(
  ext.questionTitle([{ questionTitle: '信息流里的所属问题' }]),
  '信息流里的所属问题',
  '信息流应取回答卡片所属问题标题'
);

// 场景 3：页面级与卡片都取不到 —— 噪声 h1 与网站默认标题全部被拒绝
sandbox.document = makeDoc({
  h1s: [{ text: '(99+ 封私信) 首页' }],
  og: '知乎 - 有问题就会有答案',
  docTitle: '知乎 - 有问题就会有答案'
});
assert.strictEqual(ext.questionTitle([]), '知乎回答', '全链路落空应回退到安全默认值');

// 场景 4：带问题链接的 h1 可以作为兜底
sandbox.document = makeDoc({ h1s: [{ text: '兜底问题标题', hasQLink: true }] });
assert.strictEqual(ext.questionTitle([]), '兜底问题标题', '带问题链接的 h1 应被接受');

// 场景 5：JSON-LD 结构化数据
sandbox.document = makeDoc({
  jsonLd: [JSON.stringify({ '@type': 'Question', name: '结构化问题标题' })]
});
assert.strictEqual(ext.questionTitle([]), '结构化问题标题', '应读取 JSON-LD 的 Question.name');

// 场景 6：JSON-LD 坏数据不抛错，继续走兜底
sandbox.document = makeDoc({
  jsonLd: ['{broken json', JSON.stringify({ '@type': 'WebPage', name: '非问题' })],
  og: 'og问题标题'
});
assert.strictEqual(ext.questionTitle([]), 'og问题标题', '坏 JSON 应被忽略并继续兜底');

// 场景 7：卡片标题清洗（去知乎后缀）
assert.strictEqual(
  ext.cardQuestionTitle({
    querySelector: (sel) => (sel.includes('h2') ? { textContent: '卡片所属问题 - 知乎' } : null)
  }),
  '卡片所属问题',
  '卡片标题应剥离知乎后缀'
);
assert.strictEqual(
  ext.cardQuestionTitle({ querySelector: () => null }),
  '',
  '卡片无问题链接时应返回空'
);

// 场景 8：og 与页面标题同为默认值时拒绝
sandbox.document = makeDoc({ og: '首页', docTitle: '知乎' });
assert.strictEqual(ext.questionTitle([]), '知乎回答', '网站默认标题不应被当作问题标题');

console.log('ALL TITLE EXTRACTION TESTS PASSED');
