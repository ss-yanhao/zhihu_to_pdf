'use strict';

// 同步执行：headless --dump-dom 不保证触发 rAF
  try {
    const data = {
      title: '如何评价 X？',
      pageUrl: 'https://www.zhihu.com/question/1',
      exportedAt: '2026-12-22T00:00:00.000Z',
      answers: [{
        author: { name: '作者甲' },
        voteText: '1.2 万',
        dates: { publishedAt: '2026-01-01T00:00:00.000Z' },
        sourceUrl: 'https://www.zhihu.com/question/1/answer/2',
        contentHtml:
          '<p>正文<strong>加粗</strong>与<a href="https://example.com">链接</a>。</p>' +
          '<p><span class="zh-pdf-math" data-tex="x^2+y^2=z^2">?</span> 行内公式。</p>' +
          '<p><span class="zh-pdf-math" data-tex="E=mc^2" data-display="true">?</span></p>' +
          '<pre><code>code块</code></pre>' +
          '<ul><li>条目一</li><li>条目二</li></ul>'
      }]
    };

    const md = window.ZhihuPdfMarkdown.buildMarkdown(data);
    const fence = String.fromCharCode(96, 96, 96);
    const checks = {
      'H1 标题在首行': md.startsWith('# 如何评价 X？'),
      '作者与赞同数进小节标题': md.includes('## 作者甲（赞同 1.2 万'),
      '行内公式还原 TeX': md.includes('$x^2+y^2=z^2$'),
      'display 公式还原 $$': md.includes('$$E=mc^2$$'),
      '链接转 Markdown': md.includes('[链接](https://example.com)'),
      '加粗保留': md.includes('**加粗**'),
      '代码块围栏': md.includes(fence),
      '列表保留': md.includes('- 条目一'),
      '元数据引用块': md.includes('> 导出于 2026-12-22'),
      '原文链接': md.includes('[查看原文](https://www.zhihu.com/question/1/answer/2)')
    };
    const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
    document.body.setAttribute('data-test-result', failed.length ? 'FAIL' : 'PASS');
    if (failed.length) {
      document.body.setAttribute('data-test-detail', JSON.stringify({ failed, md: md.slice(0, 800) }));
    }
  } catch (error) {
    document.body.setAttribute('data-test-result', 'FAIL');
    document.body.setAttribute('data-test-detail', String(error));
  }