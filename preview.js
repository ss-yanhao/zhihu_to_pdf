'use strict';

const documentNode = document.querySelector('#document');
const paperSize = document.querySelector('#paper-size');
const fontSize = document.querySelector('#font-size');
const fontSizeValue = document.querySelector('#font-size-value');
const showImages = document.querySelector('#show-images');
const showSource = document.querySelector('#show-source');
const pageStyle = document.querySelector('#page-style');
const printButton = document.querySelector('#print');
const docTitleInput = document.querySelector('#doc-title');
const fileNameInput = document.querySelector('#file-name');
const imaSaveButton = document.querySelector('#ima-save');
const imaStatus = document.querySelector('#ima-status');

let mathReady = Promise.resolve();
let originalTitle = '知乎回答';
let fileNameTouched = false;
let authorNames = [];
let currentData = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric'
  }).format(date);
}

function authorMeta(answer) {
  const parts = [];
  if (answer.author?.headline) parts.push(answer.author.headline);
  if (answer.voteText) parts.push(`赞同 ${answer.voteText}`);
  const date = formatDate(answer.dates?.updatedAt || answer.dates?.publishedAt);
  if (date) parts.push(`${answer.dates?.updatedAt ? '更新于' : '发布于'} ${date}`);
  else if (answer.dates?.displayText) parts.push(answer.dates.displayText);
  return parts.join(' · ');
}

function renderAnswer(answer, index) {
  const avatar = answer.author?.avatarUrl
    ? `<img src="${escapeHtml(answer.author.avatarUrl)}" alt="${escapeHtml(answer.author.name)}" referrerpolicy="no-referrer">`
    : '';

  return `
    <article class="answer" data-index="${index}">
      <header class="author-card">
        ${avatar}
        <div>
          <div class="author-name">${escapeHtml(answer.author?.name || '匿名用户')}</div>
          <div class="author-meta">${escapeHtml(authorMeta(answer))}</div>
        </div>
      </header>
      <div class="answer-content">${answer.contentHtml}</div>
      <footer class="answer-source">
        来源：<a href="${escapeHtml(answer.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(answer.sourceUrl)}</a>
      </footer>
    </article>`;
}

function render(data) {
  const countText = data.answers.length > 1 ? `共 ${data.answers.length} 个已加载回答` : '单个回答';
  originalTitle = data.title || '知乎回答';
  authorNames = (data.answers || [])
    .map((answer) => answer.author?.name)
    .filter(Boolean);
  fileNameTouched = false;
  docTitleInput.value = originalTitle;
  fileNameInput.value = defaultFileName();
  document.title = `${originalTitle} - 知乎回答`;
  documentNode.innerHTML = `
    <header class="document-header">
      <h1>${escapeHtml(data.title)}</h1>
      <div class="summary">${countText} · 导出于 ${escapeHtml(formatDate(data.exportedAt))}</div>
    </header>
    ${data.answers.map(renderAnswer).join('')}
  `;
}

function updatePaperSize() {
  const selected = paperSize.value;
  const width = selected === 'Letter' ? '216mm' : '210mm';
  document.documentElement.style.setProperty('--paper-width', width);
  pageStyle.textContent = `@page { size: ${selected}; margin: 18mm 17mm 20mm; }`;
}

function updateView() {
  const size = Number(fontSize.value);
  document.documentElement.style.setProperty('--article-font-size', `${size}px`);
  fontSizeValue.value = `${size}px`;
  documentNode.classList.toggle('hide-images', !showImages.checked);
  documentNode.classList.toggle('hide-source', !showSource.checked);
  updatePaperSize();
}

async function renderMath(root) {
  const nodes = Array.from(root.querySelectorAll('.zh-pdf-math[data-tex]'));
  if (!nodes.length) return;

  if (!globalThis.MathJax?.startup?.promise || typeof globalThis.MathJax.tex2svgPromise !== 'function') {
    nodes.forEach((node) => node.classList.add('zh-pdf-math-error'));
    throw new Error('数学公式渲染器未能加载。');
  }

  await globalThis.MathJax.startup.promise;

  for (const node of nodes) {
    const tex = node.getAttribute('data-tex') || node.textContent || '';
    const display = node.getAttribute('data-display') === 'true';
    try {
      const rendered = await globalThis.MathJax.tex2svgPromise(tex, { display });
      const container = rendered.matches?.('mjx-container')
        ? rendered
        : rendered.querySelector('mjx-container') || rendered.firstElementChild || rendered;
      const cleanContainer = container.cloneNode(true);

      // MathJax's tex2svg helper can include a second, accessibility-oriented MathML
      // representation. In a normal MathJax typeset pass its stylesheet hides this node,
      // but tex2svg output copied into an extension page may not carry that stylesheet.
      // The result is a visible duplicate formula with native scrollbars.
      cleanContainer.querySelectorAll('mjx-assistive-mml').forEach((assistive) => assistive.remove());
      cleanContainer.querySelectorAll('svg[aria-hidden="true"]').forEach((svg) => {
        svg.removeAttribute('aria-hidden');
      });

      node.replaceChildren(cleanContainer);
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', tex);
      node.classList.add('zh-pdf-math-rendered');
      node.classList.remove('zh-pdf-math-error');
    } catch (error) {
      console.warn('公式渲染失败：', tex, error);
      node.textContent = tex;
      node.classList.add('zh-pdf-math-error');
    }
  }
}

function waitForImages(root) {
  const pending = Array.from(root.querySelectorAll('img'))
    .filter((image) => !image.complete)
    .map((image) => new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
    }));
  return Promise.all(pending);
}

async function prepareForPrint() {
  await mathReady.catch(() => {});
  await waitForImages(documentNode);
  if (document.fonts?.ready) await document.fonts.ready;
}

async function standaloneHtml() {
  await prepareForPrint();
  const clone = document.documentElement.cloneNode(true);
  clone.querySelector('.toolbar')?.remove();
  clone.querySelectorAll('script').forEach((node) => node.remove());
  clone.querySelector('#document')?.classList.remove('paper');
  clone.querySelectorAll('link[rel="stylesheet"]').forEach((node) => node.remove());

  const cssResponse = await fetch(chrome.runtime.getURL('preview.css'));
  if (!cssResponse.ok) throw new Error('无法读取预览样式。');
  const css = await cssResponse.text();
  const style = document.createElement('style');
  style.textContent = `${css}\nhtml,body{background:#fff}.paper,#document{width:auto!important;max-width:210mm;margin:0 auto!important;padding:18mm 17mm 20mm;box-shadow:none!important}`;
  clone.querySelector('head')?.appendChild(style);
  return '<!doctype html>\n' + clone.outerHTML;
}

function safeFilename(value) {
  return value.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || '知乎回答';
}

function currentDocTitle() {
  return docTitleInput.value.trim() || originalTitle;
}

// 默认文件名：<标题>-<作者名>的回答；多回答为「第一作者等的回答」；无作者回退旧格式
function defaultFileName() {
  const title = currentDocTitle();
  if (!authorNames.length) return `${title} - 知乎回答`;
  const author = authorNames.length > 1 ? `${authorNames[0]}等` : authorNames[0];
  return `${title}-${author}的回答`;
}

function currentFileName() {
  return safeFilename(fileNameInput.value.trim() || defaultFileName());
}

printButton.addEventListener('click', async () => {
  const oldText = printButton.textContent;
  const oldTitle = document.title;
  printButton.disabled = true;
  printButton.textContent = '正在准备公式和图片…';
  try {
    await prepareForPrint();
    // 打印对话框的默认文件名与 PDF 元数据取自 document.title，
    // 打印期间临时换成用户编辑的文件名，打印结束后恢复。
    document.title = currentFileName();
    window.print();
  } finally {
    document.title = oldTitle;
    printButton.disabled = false;
    printButton.textContent = oldText;
  }
});

document.querySelector('#download-html').addEventListener('click', async () => {
  try {
    const html = await standaloneHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${currentFileName()}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }
});

// 第一步（下载侧）：与打印导出同一份内容、同一个文件名，直接下载 .md
document.querySelector('#download-md').addEventListener('click', () => {
  try {
    const file = buildMarkdownFile();
    const blob = new Blob([file.content], { type: 'text/markdown;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = file.fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }
});

async function imaPost(path, body, creds) {
  let resp;
  try {
    resp = await fetch(`https://ima.qq.com${path}`, {
      method: 'POST',
      headers: {
        'ima-openapi-clientid': creds.clientId,
        'ima-openapi-apikey': creds.apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error('无法连接 ima 服务，请检查网络。');
  }
  let json = null;
  try {
    json = await resp.json();
  } catch {
    /* 非 JSON 响应 */
  }
  if (!resp.ok || !json || json.code !== 0) {
    const msg = json && json.msg ? json.msg : `HTTP ${resp.status}`;
    throw new Error(`ima 接口错误：${msg}`);
  }
  return json.data || {};
}

// ── 第一步：把目标内容生成 md 文件（与 PDF 导出同一份内容、同一个文件名） ──
function buildMarkdownFile() {
  if (!currentData) throw new Error('预览数据不存在，请回到知乎页面重新导出。');
  if (typeof globalThis.ZhihuPdfMarkdown === 'undefined') {
    throw new Error('Markdown 生成器未加载。');
  }
  const content = globalThis.ZhihuPdfMarkdown.buildMarkdown(currentData);
  const fileName = `${currentFileName()}.md`;
  const bytes = new TextEncoder().encode(content);
  return { content, fileName, bytes, size: bytes.length };
}

// ── COS 临时凭证直传：签名用裸 cos_key（COS 服务端先解码再验签，与官方 SDK 行为一致），
//    请求 URL 按段 encodeURIComponent；只签 host，附 x-cos-security-token。 ──
function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha1Hex(keyText, dataText) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(keyText), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
  );
  return bytesToHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(dataText)));
}

async function sha1Hex(text) {
  return bytesToHex(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
}

async function cosPutObject(cred, bytes, contentType) {
  const host = `${cred.bucket_name}.cos.${cred.region}.myqcloud.com`;
  const rawPath = `/${cred.cos_key}`;
  const urlPath = `/${String(cred.cos_key).split('/').map(encodeURIComponent).join('/')}`;
  const keyTime = `${cred.start_time};${cred.expired_time}`;
  const signKey = await hmacSha1Hex(cred.secret_key, keyTime);
  const httpString = `put\n${rawPath}\n\nhost=${encodeURIComponent(host)}\n`;
  const stringToSign = `sha1\n${keyTime}\n${await sha1Hex(httpString)}\n`;
  const signature = await hmacSha1Hex(signKey, stringToSign);
  const authorization = [
    'q-sign-algorithm=sha1',
    `q-ak=${cred.secret_id}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    'q-header-list=host',
    'q-url-param-list=',
    `q-signature=${signature}`
  ].join('&');

  let resp;
  try {
    resp = await fetch(`https://${host}${urlPath}`, {
      method: 'PUT',
      headers: {
        Authorization: authorization,
        'Content-Type': contentType,
        'x-cos-security-token': cred.token
      },
      body: bytes
    });
  } catch {
    throw new Error('COS 上传失败：无法连接对象存储。');
  }
  if (!resp.ok) throw new Error(`COS 上传失败：HTTP ${resp.status}`);
}

// ── 第二步：把文件上传到 ima 目标位置（重名检查 → create_media → COS 直传 → add_knowledge） ──
async function uploadFileToIma(file, creds, kbId) {
  let fileName = file.fileName;
  const check = await imaPost('/openapi/wiki/v1/check_repeated_names', {
    params: [{ name: fileName, media_type: 7 }],
    knowledge_base_id: kbId
  }, creds);
  const repeated = (check.results || []).some((r) => r.name === fileName && r.is_repeated);
  let renamed = false;
  if (repeated) {
    const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    fileName = fileName.replace(/\.md$/, `_${ts}.md`);
    renamed = true;
  }

  const created = await imaPost('/openapi/wiki/v1/create_media', {
    file_name: fileName,
    file_size: file.size,
    content_type: 'text/markdown',
    knowledge_base_id: kbId,
    file_ext: 'md'
  }, creds);
  if (!created.media_id || !created.cos_credential) {
    throw new Error('ima 创建媒体失败：未返回上传凭证。');
  }
  await cosPutObject(created.cos_credential, file.bytes, 'text/markdown');

  await imaPost('/openapi/wiki/v1/add_knowledge', {
    media_type: 7,
    media_id: created.media_id,
    title: fileName,
    knowledge_base_id: kbId,
    file_info: {
      cos_key: created.cos_credential.cos_key,
      file_size: file.size,
      file_name: fileName
    }
  }, creds);
  return { fileName, renamed };
}

async function saveToIma() {
  const stored = await chrome.storage.local.get({ ima: null });
  const creds = stored.ima;
  if (!creds?.clientId || !creds?.apiKey || !creds?.kbName) {
    throw new Error('请先在扩展设置中填写 ima 凭证与默认知识库（右键扩展图标 → 选项）。');
  }
  const file = buildMarkdownFile();
  if (file.size > 10 * 1024 * 1024) throw new Error('Markdown 超过 10MB 上限，无法上传。');

  // 知识库 id 按名称缓存，名称变了才重查
  let kbId = creds.kbId && creds.kbIdFor === creds.kbName ? creds.kbId : '';
  if (!kbId) {
    const found = await imaPost(
      '/openapi/wiki/v1/search_knowledge_base',
      { query: creds.kbName, cursor: '', limit: 20 },
      creds
    );
    const list = found.info_list || [];
    const hit = list.find((kb) => (kb.kb_name || kb.name) === creds.kbName);
    if (!hit) {
      const names = list.map((kb) => kb.kb_name || kb.name).filter(Boolean).join('、');
      throw new Error(`未找到知识库「${creds.kbName}」。${names ? `可用：${names}` : ''}`);
    }
    kbId = hit.kb_id || hit.id;
    await chrome.storage.local.set({ ima: { ...creds, kbId, kbIdFor: creds.kbName } });
  }

  const result = await uploadFileToIma(file, creds, kbId);
  return { kbName: creds.kbName, fileName: result.fileName, renamed: result.renamed };
}

imaSaveButton.addEventListener('click', async () => {
  imaSaveButton.disabled = true;
  imaStatus.textContent = '正在生成 md 并上传…';
  try {
    const result = await saveToIma();
    imaStatus.textContent = `已上传「${result.fileName}」到知识库「${result.kbName}」` +
      (result.renamed ? '（已有同名文件，已自动加时间戳）' : '');
  } catch (error) {
    imaStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    imaSaveButton.disabled = false;
  }
});

[paperSize, fontSize, showImages, showSource].forEach((control) => {
  control.addEventListener('input', updateView);
  control.addEventListener('change', updateView);
});

docTitleInput.addEventListener('input', () => {
  const title = currentDocTitle();
  const heading = documentNode.querySelector('.document-header h1');
  if (heading) heading.textContent = title;
  document.title = `${title} - 知乎回答`;
  // 文件名未被手动编辑过时跟随标题，按默认格式「标题-作者名的回答」更新
  if (!fileNameTouched) fileNameInput.value = defaultFileName();
});

fileNameInput.addEventListener('input', () => {
  fileNameTouched = true;
});

(async () => {
  try {
    printButton.disabled = true;
    const token = new URLSearchParams(location.search).get('id');
    if (!token) throw new Error('缺少预览数据编号。');
    const key = `zhihu-pdf:${token}`;
    const stored = await chrome.storage.local.get(key);
    const payload = stored[key];
    if (!payload?.data) throw new Error('预览数据不存在或已过期，请回到知乎页面重新导出。');
    currentData = payload.data;
    render(payload.data);
    updateView();
    mathReady = renderMath(documentNode);
    await mathReady;
    printButton.disabled = false;
  } catch (error) {
    printButton.disabled = false;
    const message = error instanceof Error ? error.message : String(error);
    if (!documentNode.querySelector('.answer')) {
      documentNode.innerHTML = `<div class="error">${escapeHtml(message)}</div>`;
    } else {
      console.error(error);
    }
  }
})();
