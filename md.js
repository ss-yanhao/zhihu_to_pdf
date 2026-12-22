// md.js — 回答数据 → Markdown（供 ima 转存）
// 依赖 vendor/turndown.js（MIT）。标题作为正文第一个 H1：
// ima 的 import_doc 从首个 H1 提取笔记标题，因此不用 YAML frontmatter，
// 元数据放在 H1 下方的引用块里，AI 解析同样无损。
(() => {
  'use strict';

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function htmlToMarkdown(html) {
    if (typeof TurndownService === 'undefined') {
      throw new Error('Turndown 未加载。');
    }
    const doc = new DOMParser().parseFromString(
      `<div id="zh-md-root">${html}</div>`,
      'text/html'
    );
    const root = doc.getElementById('zh-md-root');

    // 公式占位节点还原成 TeX：行内 $...$，display 用 $$...$$
    root.querySelectorAll('.zh-pdf-math[data-tex]').forEach((node) => {
      const tex = node.getAttribute('data-tex') || '';
      const display = node.getAttribute('data-display') === 'true';
      const text = display ? `\n\n$$${tex}$$\n\n` : `$${tex}$`;
      node.replaceWith(doc.createTextNode(text));
    });
    root.querySelectorAll('script, style, button').forEach((node) => node.remove());

    const service = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
      listItemIndent: 'one'
    });
    // turndown 默认在 marker 后用 tab 缩进，统一收敛成一个空格（嵌套缩进保留）
    return service
      .turndown(root.innerHTML)
      .replace(/^([ \t]*(?:[-*+]|\d+[.)]))[ \t]+/gm, '$1 ')
      .trim();
  }

  function answerMeta(answer) {
    const parts = [];
    if (answer.voteText) parts.push(`赞同 ${answer.voteText}`);
    const date = formatDate(answer.dates?.updatedAt || answer.dates?.publishedAt);
    if (date) parts.push(`${answer.dates?.updatedAt ? '更新于' : '发布于'} ${date}`);
    else if (answer.dates?.displayText) parts.push(answer.dates.displayText);
    return parts.join(' · ');
  }

  function buildMarkdown(data) {
    const title = String(data.title || '知乎回答').trim() || '知乎回答';
    const answers = Array.isArray(data.answers) ? data.answers : [];
    const lines = [];

    lines.push(`# ${title}`);
    lines.push('');
    const head = [];
    const exported = formatDate(data.exportedAt);
    if (exported) head.push(`导出于 ${exported}`);
    if (data.pageUrl) head.push(`来源：${data.pageUrl}`);
    if (head.length) {
      lines.push(`> ${head.join(' · ')}`);
      lines.push('');
    }

    answers.forEach((answer, index) => {
      const name = answer.author?.name || '匿名用户';
      const meta = answerMeta(answer);
      lines.push(`## ${name}${meta ? `（${meta}）` : ''}`);
      lines.push('');
      const content = htmlToMarkdown(answer.contentHtml || '');
      if (content) {
        lines.push(content);
        lines.push('');
      }
      if (answer.sourceUrl) {
        lines.push(`[查看原文](${answer.sourceUrl})`);
        lines.push('');
      }
      if (index < answers.length - 1) {
        lines.push('---');
        lines.push('');
      }
    });

    return lines.join('\n').trim() + '\n';
  }

  globalThis.ZhihuPdfMarkdown = { buildMarkdown, htmlToMarkdown, formatDate };
})();
