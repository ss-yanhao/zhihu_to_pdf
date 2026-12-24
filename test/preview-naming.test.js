'use strict';
// 白盒测试：VM + stub DOM 加载 preview.js，验证「导出前编辑标题/文件名」功能
// 覆盖：默认值、标题实时更新 H1、文件名跟随/停止跟随、打印时临时覆写
// document.title 并恢复、非法字符清洗、留空回退、下载 HTML 文件名。
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'preview.js'), 'utf8');

const nodeCrypto = require('crypto');

// 与 preview.js cosPutObject 同算法：按裸路径签名（COS 服务端先解码再验签）
function expectedCosSignature(secretKey, keyTime, rawPath, host) {
  const signKey = nodeCrypto.createHmac('sha1', secretKey).update(keyTime).digest('hex');
  const httpString = `put\n${rawPath}\n\nhost=${encodeURIComponent(host)}\n`;
  const stringToSign = `sha1\n${keyTime}\n${nodeCrypto.createHash('sha1').update(httpString).digest('hex')}\n`;
  return nodeCrypto.createHmac('sha1', signKey).update(stringToSign).digest('hex');
}

function makeEnv(customData, opts) {
  opts = opts || {};
  const registry = {};     // 顶层 selector → 元素
  const docRegistry = {};  // 文档区内部 selector → 元素
  const captured = { titleAtPrint: null, printCalls: 0, downloads: [], blobs: [] };
  const sets = [];         // chrome.storage.local.set 调用记录
  const imaCalls = [];     // ima 接口调用记录
  const cosCalls = [];     // COS 直传记录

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
      storage: {
        local: {
          get: async (query) => {
            if (query && typeof query === 'object' && !Array.isArray(query)) {
              const out = {};
              for (const k of Object.keys(query)) {
                out[k] = k === 'ima' ? (opts.ima || null) : (stored[k] ?? query[k]);
              }
              return out;
            }
            return { [query]: stored[query] };
          },
          set: async (obj) => {
            sets.push(obj);
            if (obj.ima) opts.ima = obj.ima; // 让后续 get 读到缓存写入
          }
        }
      },
      runtime: { getURL: (p) => p }
    },
    ZhihuPdfMarkdown: {
      buildMarkdown: () => (opts.big ? 'x'.repeat(10 * 1024 * 1024 + 1) : '# 测试问题\n\n正文MD')
    },
    crypto: globalThis.crypto,
    TextEncoder,
    URLSearchParams,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    Blob: class Blob {
      constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; captured.blobs.push(this); }
    },
    fetch: async (url, init) => {
      const u = String(url);
      if (u.includes('ima.qq.com')) {
        imaCalls.push({ url: u, init });
        const ok = (data) => ({ ok: true, status: 200, json: async () => ({ code: 0, data }) });
        if (u.includes('search_knowledge_base')) {
          return ok({ info_list: [{ kb_name: '测试库', kb_id: 'kb-1' }] });
        }
        if (u.includes('check_repeated_names')) {
          const body = JSON.parse(init.body);
          return ok({ results: [{ name: body.params[0].name, is_repeated: !!opts.repeated }] });
        }
        if (u.includes('create_media')) {
          return ok({
            media_id: 'media-9',
            cos_credential: {
              token: 'tok-1', secret_id: 'sid-1', secret_key: 'skey-1',
              start_time: '1700000000', expired_time: '1700003600',
              appid: '1250000000', bucket_name: 'bkt-1', region: 'ap-guangzhou',
              custom_domain: '', cos_key: 'ima/openapi/测试 文件.md'
            }
          });
        }
        if (u.includes('add_knowledge')) return ok({ media_id: 'm-1' });
        return ok({});
      }
      if (u.includes('.myqcloud.com')) {
        cosCalls.push({ url: u, init });
        return { ok: true, status: 200 };
      }
      return { ok: true, text: async () => '/*css*/' };
    },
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
    sets,
    imaCalls,
    cosCalls,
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

  // 11) ima 未配置：提示去设置，不发任何请求
  let env4 = makeEnv(undefined, { ima: null });
  await env4.flush();
  await env4.registry['#ima-save']._listeners.click();
  await env4.flush();
  assert.ok(
    env4.registry['#ima-status'].textContent.includes('扩展设置'),
    '未配置时应提示去扩展设置'
  );
  assert.strictEqual(env4.imaCalls.length, 0, '未配置时不应调用 ima 接口');

  // 12) 已配置：两步流程——①生成 md 文件 ②查重→建媒体→COS 直传→挂知识库
  env4 = makeEnv(undefined, {
    ima: { clientId: 'cid', apiKey: 'key', kbName: '测试库' }
  });
  await env4.flush();
  await env4.registry['#ima-save']._listeners.click();
  await env4.flush();
  assert.strictEqual(env4.imaCalls.length, 4, '应依次 search/check/create/add 四个接口');
  assert.ok(env4.imaCalls[0].url.includes('search_knowledge_base'), '先查知识库');
  assert.ok(env4.imaCalls[1].url.includes('check_repeated_names'), '再查重名');
  const checkBody = JSON.parse(env4.imaCalls[1].init.body);
  assert.strictEqual(checkBody.params[0].name, '测试问题-作者甲的回答.md', '查重文件名应含 .md');
  assert.strictEqual(checkBody.params[0].media_type, 7, '查重 media_type 应为 MarkDown');
  assert.strictEqual(checkBody.knowledge_base_id, 'kb-1', '查重应带知识库 id');
  assert.ok(env4.imaCalls[2].url.includes('create_media'), '再创建媒体');
  const createBody = JSON.parse(env4.imaCalls[2].init.body);
  assert.strictEqual(createBody.file_name, '测试问题-作者甲的回答.md', '文件名应含扩展名');
  assert.strictEqual(createBody.file_ext, 'md', 'file_ext 为 md');
  assert.strictEqual(createBody.content_type, 'text/markdown', 'content_type 为 markdown');
  assert.strictEqual(createBody.knowledge_base_id, 'kb-1', '建媒体挂到查到的知识库');
  assert.ok(createBody.file_size > 0, 'file_size 应为字节数');
  assert.ok(env4.imaCalls[3].url.includes('add_knowledge'), '最后挂知识库');
  const addBody = JSON.parse(env4.imaCalls[3].init.body);
  assert.strictEqual(addBody.media_type, 7, 'media_type 应为文件 MarkDown');
  assert.strictEqual(addBody.media_id, 'media-9', '应引用 create_media 返回的 media_id');
  assert.strictEqual(addBody.title, '测试问题-作者甲的回答.md', 'title 应原样等于文件名');
  assert.strictEqual(addBody.knowledge_base_id, 'kb-1', '应挂到查到的知识库');
  assert.strictEqual(addBody.file_info.file_name, addBody.title, 'file_name 与 title 一致');
  assert.strictEqual(addBody.file_info.cos_key, 'ima/openapi/测试 文件.md', 'file_info 带 cos_key');
  assert.strictEqual(addBody.file_info.file_size, createBody.file_size, 'file_size 两处一致');
  assert.strictEqual(
    env4.imaCalls[0].init.headers['ima-openapi-clientid'],
    'cid',
    '请求头应带凭证'
  );

  // 第二步的 COS 直传：编码路径 + 裸路径签名 + 临时凭证令牌
  assert.strictEqual(env4.cosCalls.length, 1, '应有一次 COS 上传');
  const cosCall = env4.cosCalls[0];
  assert.strictEqual(cosCall.init.method, 'PUT', 'COS 上传用 PUT');
  assert.ok(
    cosCall.url.startsWith('https://bkt-1.cos.ap-guangzhou.myqcloud.com/ima/openapi/'),
    'COS 域名与前缀正确：' + cosCall.url
  );
  assert.ok(
    cosCall.url.includes('%E6%B5%8B%E8%AF%95%20%E6%96%87%E4%BB%B6.md'),
    '中文与空格应按段编码'
  );
  assert.strictEqual(
    cosCall.init.headers['x-cos-security-token'],
    'tok-1',
    '应带临时凭证令牌'
  );
  const expectedSig = expectedCosSignature(
    'skey-1',
    '1700000000;1700003600',
    '/ima/openapi/测试 文件.md',
    'bkt-1.cos.ap-guangzhou.myqcloud.com'
  );
  assert.ok(
    cosCall.init.headers.Authorization.includes(`q-signature=${expectedSig}`),
    '签名应按裸路径计算'
  );
  assert.ok(cosCall.init.headers.Authorization.includes('q-header-list=host'), '只签 host');
  assert.ok(cosCall.init.body && cosCall.init.body.length > 0, '应携带文件字节');

  assert.ok(env4.registry['#ima-status'].textContent.includes('已上传'), '应显示成功状态');
  assert.strictEqual(env4.registry['#ima-save'].disabled, false, '完成后按钮恢复可用');

  // 13) 知识库 id 缓存：第二次写入不再搜索
  await env4.registry['#ima-save']._listeners.click();
  await env4.flush();
  assert.strictEqual(env4.imaCalls.length, 7, '缓存命中后每次只调用 check+create+add');
  assert.ok(!env4.imaCalls[4].url.includes('search_knowledge_base'), '第二次不再查知识库');
  assert.strictEqual(env4.cosCalls.length, 2, '第二次也应上传 COS');
  assert.ok(
    env4.sets.some((s) => s.ima && s.ima.kbId === 'kb-1'),
    '知识库 id 应写入缓存'
  );

  // 14) 重名文件：自动追加时间戳保留两份，title 跟随重命名
  const envDup = makeEnv(undefined, {
    ima: { clientId: 'cid', apiKey: 'key', kbName: '测试库' },
    repeated: true
  });
  await envDup.flush();
  await envDup.registry['#ima-save']._listeners.click();
  await envDup.flush();
  const dupCreate = JSON.parse(envDup.imaCalls[2].init.body);
  assert.match(
    dupCreate.file_name,
    /^测试问题-作者甲的回答_\d{14}\.md$/,
    '重名应追加 14 位时间戳'
  );
  const dupAdd = JSON.parse(envDup.imaCalls[3].init.body);
  assert.strictEqual(dupAdd.title, dupCreate.file_name, 'title 应跟随重命名');
  assert.ok(
    envDup.registry['#ima-status'].textContent.includes('时间戳'),
    '状态应提示已加时间戳'
  );

  // 15) MD 超过 10MB：本地拦截，不发任何请求
  const envBig = makeEnv(undefined, {
    ima: { clientId: 'cid', apiKey: 'key', kbName: '测试库' },
    big: true
  });
  await envBig.flush();
  await envBig.registry['#ima-save']._listeners.click();
  await envBig.flush();
  assert.ok(envBig.registry['#ima-status'].textContent.includes('10MB'), '超限应提示 10MB');
  assert.strictEqual(envBig.imaCalls.length, 0, '超限不应发任何请求');
  assert.strictEqual(envBig.cosCalls.length, 0, '超限不应上传 COS');

  // 16) 下载 MD 文件：同一份内容、同一个文件名
  const envDl = makeEnv();
  await envDl.flush();
  await envDl.registry['#download-md']._listeners.click();
  assert.strictEqual(
    envDl.captured.downloads[envDl.captured.downloads.length - 1],
    '测试问题-作者甲的回答.md',
    'MD 下载名 = 文件名.md'
  );
  const lastBlob = envDl.captured.blobs[envDl.captured.blobs.length - 1];
  assert.ok(lastBlob.parts[0].includes('# 测试问题'), 'MD 内容应为生成的 Markdown');
  assert.strictEqual(lastBlob.type, 'text/markdown;charset=utf-8', 'MD MIME 正确');

  assert.ok(!captured.alerts, '不应触发错误弹窗: ' + captured.alerts);
  console.log('ALL PREVIEW NAMING TESTS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
