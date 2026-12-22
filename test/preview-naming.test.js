'use strict';
// 白盒测试：VM + stub DOM 加载 preview.js，验证「导出前编辑标题/文件名」功能
// 覆盖：默认值、标题实时更新 H1、文件名跟随/停止跟随、打印时临时覆写
// document.title 并恢复、非法字符清洗、留空回退、下载 HTML 文件名。
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'preview.js'), 'utf8');

function makeEnv(customData) {
  const registry = {};     // 顶层 selector → 元素
  const docRegistry = {};  // 文档区内部 selector → 元素
  const captured = { titleAtPrint: null, printCalls: 0, downloads: [] };

  function makeEl(tag) {
    const listeners = {};
    const el = {
      tagName: tag || 'div',
      value: '',
      checked: true,
      disabled: false,
      textContent: '',
      innerHTML: '',
      hidden: false,
      outerHTML: '<html></html>',
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, force) { if (force) this._set.add(c); else this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener() {},
      setAttribute() {},
      getAttribute() { return null; },
      querySelector(sel) { return docRegistry[sel] || (docRegistry[sel] = makeEl()); },
      querySelectorAll() { return []; },
      appendChild() {},
      remove() {},
      cloneNode() { return makeEl(el.tagName); },
      click() { captured.downloads.push(el.download); },
      getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0 }; },
      complete: true,
      _listeners: listeners
    };
    return el;
  }

  const documentStub = {
    title: '',
    querySelector(sel) { return registry[sel] || (registry[sel] = makeEl()); },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    documentElement: makeEl('html')
  };

  const stored = {
    'zhihu-pdf:t1': {
      savedAt: Date.now(),
      data: customData || {
        title: '测试问题',
        exportedAt: '2026-01-02T00:00:00.000Z',
        answers: [{
          author: { name: '作者甲' },
          contentHtml: '<p>正文</p>',
          sourceUrl: 'https://www.zhihu.com/question/1/answer/2',
          voteText: '1.2 万',
          dates: { publishedAt: '2026-01-01T00:00:00.000Z' }
        }]
      }
    }
  };

  const sandbox = {
    document: documentStub,
    window: {
      print() {
        captured.printCalls++;
        captured.titleAtPrint = documentStub.title;
      }
    },
    location: { search: '?id=t1' },
    chrome: {
      storage: { local: { get: async (key) => ({ [key]: stored[key] }) } },
      runtime: { getURL: (p) => p }
    },
    URLSearchParams,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    Blob: class Blob {
      constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; }
    },
    fetch: async () => ({ ok: true, text: async () => '/*css*/' }),
    setTimeout: (fn, ms) => {
      const t = setTimeout(fn, ms);
      if (t.unref) t.unref();
      return t;
    },
    alert: (m) => { captured.alerts = m; },
    console
  };

  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);

  return {
    registry,
    docRegistry,
    captured,
    document: documentStub,
    async flush() {
      for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
    }
  };
}

(async () => {
  const env = makeEnv();
  await env.flush();
  const { registry, docRegistry, captured, document: doc } = env;
  const titleInput = registry['#doc-title'];
  const nameInput = registry['#file-name'];
  const printBtn = registry['#print'];
  const downloadBtn = registry['#download-html'];

  // 1) 加载后默认值：文件名 = <标题>-<作者名>的回答
  assert.strictEqual(titleInput.value, '测试问题', '标题输入框应预填问题标题');
  assert.strictEqual(nameInput.value, '测试问题-作者甲的回答', '文件名默认格式应为 标题-作者名的回答');
  assert.strictEqual(doc.title, '测试问题 - 知乎回答', 'document.title 默认格式不变');
  assert.ok(registry['#document'].innerHTML.includes('<h1>测试问题</h1>'), 'H1 含原标题');

  // 2) 编辑标题：H1 实时更新、tab 标题更新、文件名（未手动改过）跟随
  titleInput.value = '新标题';
  titleInput._listeners.input();
  assert.strictEqual(docRegistry['.document-header h1'].textContent, '新标题', 'H1 应实时更新');
  assert.strictEqual(doc.title, '新标题 - 知乎回答', 'tab 标题应更新');
  assert.strictEqual(nameInput.value, '新标题-作者甲的回答', '文件名应跟随标题按默认格式更新');

  // 3) 手动编辑文件名后停止跟随
  nameInput.value = '我的导出';
  nameInput._listeners.input();
  titleInput.value = '又改了';
  titleInput._listeners.input();
  assert.strictEqual(nameInput.value, '我的导出', '手动编辑后文件名不再跟随标题');
  assert.strictEqual(docRegistry['.document-header h1'].textContent, '又改了', 'H1 继续跟随标题');

  // 4) 打印：document.title 临时换成文件名，打印后恢复
  await printBtn._listeners.click();
  assert.strictEqual(captured.titleAtPrint, '我的导出', '打印时 document.title 应为编辑的文件名');
  assert.strictEqual(doc.title, '又改了 - 知乎回答', '打印后 document.title 应恢复');

  // 5) 文件名非法字符清洗（与既有 safeFilename 规则一致）
  nameInput.value = '问/答:题*?';
  nameInput._listeners.input();
  await printBtn._listeners.click();
  assert.strictEqual(captured.titleAtPrint, '问_答_题__', '非法字符逐个替换为下划线');

  // 6) 文件名留空：回退到标题
  nameInput.value = '';
  nameInput._listeners.input();
  await printBtn._listeners.click();
  assert.strictEqual(captured.titleAtPrint, '又改了-作者甲的回答', '文件名留空应回退到默认格式');

  // 7) 下载独立 HTML：文件名用编辑后的文件名
  await downloadBtn._listeners.click();
  assert.strictEqual(captured.downloads[captured.downloads.length - 1], '又改了-作者甲的回答.html', 'HTML 下载名应来自文件名输入');

  // 8) 标题留空：回退到原始问题标题
  titleInput.value = '';
  titleInput._listeners.input();
  assert.strictEqual(docRegistry['.document-header h1'].textContent, '测试问题', '标题留空应回退原始标题');
  assert.strictEqual(doc.title, '测试问题 - 知乎回答', '标题留空时 tab 标题回退');
  await printBtn._listeners.click();
  assert.strictEqual(captured.titleAtPrint, '测试问题-作者甲的回答', '标题与文件名都空时打印名按默认格式回退');

  // 9) 多回答：默认文件名为「标题-第一作者等的回答」
  const env2 = makeEnv({
    title: '测试问题',
    exportedAt: '2026-01-02T00:00:00.000Z',
    answers: [
      { author: { name: '作者甲' }, contentHtml: '<p>一</p>', sourceUrl: 'https://www.zhihu.com/question/1/answer/1' },
      { author: { name: '作者乙' }, contentHtml: '<p>二</p>', sourceUrl: 'https://www.zhihu.com/question/1/answer/2' }
    ]
  });
  await env2.flush();
  assert.strictEqual(
    env2.registry['#file-name'].value,
    '测试问题-作者甲等的回答',
    '多回答默认文件名应为 第一作者等的回答'
  );

  // 10) 无作者信息：回退既有「标题 - 知乎回答」格式
  const env3 = makeEnv({
    title: '测试问题',
    exportedAt: '2026-01-02T00:00:00.000Z',
    answers: [{ author: {}, contentHtml: '<p>x</p>', sourceUrl: 'https://www.zhihu.com/question/1/answer/3' }]
  });
  await env3.flush();
  assert.strictEqual(
    env3.registry['#file-name'].value,
    '测试问题 - 知乎回答',
    '无作者信息时回退既有格式'
  );

  assert.ok(!captured.alerts, '不应触发错误弹窗: ' + captured.alerts);
  console.log('ALL PREVIEW NAMING TESTS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
