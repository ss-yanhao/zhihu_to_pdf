(() => {
  'use strict';

  if (globalThis.ZhihuPdfExtractor) return;

  const ANSWER_SELECTORS = [
    '.AnswerItem',
    '.ContentItem.AnswerItem',
    '[data-za-detail-view-element_name="AnswerItem"]',
    'article[data-zop]'
  ];

  const CONTENT_SELECTORS = [
    '.RichContent-inner',
    '.RichText.ztext',
    '.RichText',
    '.Post-RichTextContainer',
    '[itemprop="text"]'
  ];

  const AUTHOR_SELECTORS = [
    '.AuthorInfo-name',
    '.UserLink-link',
    '[itemprop="author"] [itemprop="name"]',
    '[data-za-detail-view-element_name="User"]'
  ];

  const MATH_SELECTORS = [
    '.ztext-math',
    '[data-tex]',
    '[data-formula]',
    '[data-latex]',
    'img[eeimg]',
    'img[src*="/equation?tex="]',
    'img[src*="/equation/tex="]',
    '.katex',
    'math'
  ];

  const MATH_SELECTOR = MATH_SELECTORS.join(',');

  const BLOCKED_TAGS = new Set([
    'SCRIPT', 'NOSCRIPT', 'STYLE', 'LINK', 'META', 'FORM', 'INPUT', 'BUTTON',
    'TEXTAREA', 'SELECT', 'OPTION', 'OBJECT', 'EMBED', 'BASE', 'TEMPLATE',
    'FOREIGNOBJECT'
  ]);

  const INLINE_TEXT_CONTAINERS = new Set([
    'P', 'LI', 'TD', 'TH', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'FIGCAPTION',
    'BLOCKQUOTE', 'SPAN', 'EM', 'STRONG', 'DEL', 'S', 'MARK'
  ]);

  function textOf(root, selectors) {
    if (!root) return '';
    for (const selector of selectors) {
      const node = root.querySelector(selector);
      const value = node?.textContent?.replace(/\s+/g, ' ').trim();
      if (value) return value;
    }
    return '';
  }

  function attrOf(root, selectors, attribute) {
    if (!root) return '';
    for (const selector of selectors) {
      const node = root.querySelector(selector);
      const value = node?.getAttribute(attribute)?.trim();
      if (value) return value;
    }
    return '';
  }

  function absoluteUrl(value, base = location.href) {
    if (!value) return '';
    try {
      return new URL(value, base).href;
    } catch {
      return value;
    }
  }

  function parseDataZop(element) {
    const raw = element?.getAttribute?.('data-zop');
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  function answerIdOf(element) {
    if (!element) return '';
    const zop = parseDataZop(element);
    const candidates = [
      zop.itemId,
      zop.item_id,
      element.dataset?.answerId,
      element.getAttribute?.('data-answer-id'),
      element.querySelector?.('[data-answer-id]')?.getAttribute('data-answer-id'),
      element.querySelector?.('meta[itemprop="url"]')?.content?.match(/\/answer\/(\d+)/)?.[1],
      element.querySelector?.('a[href*="/answer/"]')?.href?.match(/\/answer\/(\d+)/)?.[1]
    ];
    return String(candidates.find(Boolean) || '');
  }

  function uniqueElements(elements) {
    const seen = new Set();
    return elements.filter((element) => {
      if (!(element instanceof Element) || seen.has(element)) return false;
      seen.add(element);
      return true;
    });
  }

  function findAnswerElements() {
    const elements = uniqueElements(
      ANSWER_SELECTORS.flatMap((selector) => Array.from(document.querySelectorAll(selector)))
    ).filter((element) => {
      const content = findContentRoot(element);
      return content && (content.textContent?.trim().length || 0) >= 10;
    });

    const seenIds = new Set();
    const seenContentRoots = new Set();
    return elements.filter((element) => {
      const id = answerIdOf(element);
      const content = findContentRoot(element);
      if (id && seenIds.has(id)) return false;
      if (!id && content && seenContentRoots.has(content)) return false;
      if (id) seenIds.add(id);
      if (content) seenContentRoots.add(content);
      return true;
    });
  }

  function findContentRoot(answerElement) {
    if (!answerElement) return null;
    for (const selector of CONTENT_SELECTORS) {
      const node = answerElement.matches?.(selector)
        ? answerElement
        : answerElement.querySelector?.(selector);
      if (node) return node;
    }
    return null;
  }

  function currentAnswerElement(elements = findAnswerElements()) {
    if (!elements.length) {
      const standalone = CONTENT_SELECTORS
        .map((selector) => document.querySelector(selector))
        .find(Boolean);
      return standalone?.closest?.('.AnswerItem, article') || standalone || null;
    }

    const urlAnswerId = location.pathname.match(/\/answer\/(\d+)/)?.[1];
    if (urlAnswerId) {
      const exact = elements.find((element) => answerIdOf(element) === urlAnswerId);
      if (exact) return exact;
    }

    const viewportCenter = window.innerHeight / 2;
    let best = elements[0];
    let bestScore = -Infinity;

    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      const visibleTop = Math.max(rect.top, 0);
      const visibleBottom = Math.min(rect.bottom, window.innerHeight);
      const visibleHeight = Math.max(0, visibleBottom - visibleTop);
      const centerDistance = Math.abs((rect.top + rect.bottom) / 2 - viewportCenter);
      const score = visibleHeight * 2 - centerDistance;
      if (score > bestScore) {
        bestScore = score;
        best = element;
      }
    }
    return best;
  }

  const SITE_DEFAULT_TITLES = new Set([
    '知乎',
    '知乎 - 有问题就会有答案',
    '有问题就会有答案',
    '首页',
    '发现',
    '想法',
    '通知',
    '私信',
    '收藏',
    '会员'
  ]);

  function cleanQuestionTitle(value) {
    const cleaned = String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s*-\s*知乎\s*$/, '')
      .trim();
    if (!cleaned || SITE_DEFAULT_TITLES.has(cleaned)) return '';
    return cleaned;
  }

  function cardQuestionTitle(answerElement) {
    // 信息流 / 搜索结果等页面：回答卡片的标题链接就是它所属的问题
    const link = answerElement.querySelector(
      'h2.ContentItem-title a, h3.ContentItem-title a, h2 a[href*="/question/"], h3 a[href*="/question/"]'
    );
    return cleanQuestionTitle(link?.textContent);
  }

  function jsonLdQuestionTitle() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          const type = Array.isArray(item?.['@type'])
            ? item['@type'].join(' ')
            : item?.['@type'] || '';
          if (/Question/i.test(type)) {
            const value = cleanQuestionTitle(item.name);
            if (value) return value;
          }
        }
      } catch {
        // 忽略无法解析的结构化数据
      }
    }
    return '';
  }

  function questionTitle(answers = []) {
    // 1) 页面级精确来源：问题页 / 回答详情页顶部的问题标题
    for (const selector of ['.QuestionHeader-title', 'h1.QuestionHeader-title']) {
      const value = cleanQuestionTitle(document.querySelector(selector)?.textContent);
      if (value) return value;
    }

    // 2) 回答卡片自身的所属问题标题（首页信息流等页面没有问题页标题时，
    //    这是唯一可靠的来源，也避免落到侧边栏噪声上）
    for (const answer of answers) {
      const value = cleanQuestionTitle(answer?.questionTitle);
      if (value) return value;
    }

    // 3) 结构化数据里的 Question.name
    const jsonLd = jsonLdQuestionTitle();
    if (jsonLd) return jsonLd;

    // 4) 松散兜底：只接受明确指向问题的 h1，排除侧边栏等噪声元素
    for (const h of document.querySelectorAll('h1')) {
      if (h.querySelector('a[href*="/question/"]') || h.closest('.QuestionHeader')) {
        const value = cleanQuestionTitle(h.textContent);
        if (value) return value;
      }
    }

    const og = cleanQuestionTitle(
      document.querySelector('meta[property="og:title"]')?.getAttribute('content')
    );
    if (og) return og;

    return cleanQuestionTitle(document.title) || '知乎回答';
  }

  function authorInfo(answerElement) {
    const name = textOf(answerElement, AUTHOR_SELECTORS) || '匿名用户';
    const headline = textOf(answerElement, [
      '.AuthorInfo-detail',
      '.AuthorInfo-badgeText',
      '.AuthorInfo-headline'
    ]);
    const avatar = answerElement.querySelector([
      '.AuthorInfo-avatar img',
      '.Avatar',
      'img.Avatar'
    ].join(','));
    const avatarUrl = avatar && (
      avatar.getAttribute('data-original') ||
      avatar.getAttribute('data-actualsrc') ||
      avatar.currentSrc ||
      avatar.getAttribute('src')
    );

    return {
      name,
      headline,
      avatarUrl: absoluteUrl(avatarUrl)
    };
  }

  function dateInfo(answerElement) {
    const timeNodes = Array.from(answerElement.querySelectorAll('time'));
    const publishedAt =
      timeNodes[0]?.getAttribute('datetime') ||
      attrOf(answerElement, ['meta[itemprop="dateCreated"]'], 'content') ||
      '';
    const updatedAt =
      timeNodes[1]?.getAttribute('datetime') ||
      attrOf(answerElement, ['meta[itemprop="dateModified"]'], 'content') ||
      '';
    const displayText = textOf(answerElement, [
      '.ContentItem-time',
      '.AnswerItem-extraInfo',
      '.RichContent-meta'
    ]);

    return { publishedAt, updatedAt, displayText };
  }

  function voteText(answerElement) {
    const buttonText = textOf(answerElement, [
      '.VoteButton--up',
      '.ContentItem-actions .VoteButton',
      '[aria-label*="赞同"]'
    ]);
    return buttonText.replace(/^赞同\s*/, '').trim();
  }

  function replaceCanvas(sourceRoot, cloneRoot) {
    const sourceCanvases = Array.from(sourceRoot.querySelectorAll('canvas'));
    const cloneCanvases = Array.from(cloneRoot.querySelectorAll('canvas'));
    sourceCanvases.forEach((canvas, index) => {
      const clone = cloneCanvases[index];
      if (!clone) return;
      try {
        const image = document.createElement('img');
        image.src = canvas.toDataURL('image/png');
        image.alt = canvas.getAttribute('aria-label') || '画布内容';
        image.className = 'zh-pdf-block-media';
        clone.replaceWith(image);
      } catch {
        clone.remove();
      }
    });
  }

  function isFormulaImage(node) {
    if (!(node instanceof Element) || node.tagName !== 'IMG') return false;
    const src = node.getAttribute('src') || '';
    return node.hasAttribute('eeimg') ||
      node.hasAttribute('data-tex') ||
      node.classList.contains('ztext-math') ||
      /\/equation(?:\?|\/tex=)/i.test(src);
  }

  function normalizeImages(sourceRoot, cloneRoot) {
    const sourceImages = Array.from(sourceRoot.querySelectorAll('img'));
    const cloneImages = Array.from(cloneRoot.querySelectorAll('img'));

    sourceImages.forEach((source, index) => {
      const clone = cloneImages[index];
      if (!clone) return;
      const candidate =
        source.getAttribute('data-original') ||
        source.getAttribute('data-actualsrc') ||
        source.getAttribute('data-src') ||
        source.currentSrc ||
        source.getAttribute('src');

      if (candidate) clone.setAttribute('src', absoluteUrl(candidate));
      clone.removeAttribute('srcset');
      clone.removeAttribute('sizes');
      clone.removeAttribute('loading');
      clone.setAttribute('loading', 'eager');
      clone.setAttribute('referrerpolicy', 'no-referrer');
      if (!clone.getAttribute('alt')) clone.setAttribute('alt', '回答图片');

      if (isFormulaImage(source)) return;
      const insideLink = Boolean(source.closest('a'));
      const likelyInline = insideLink || (() => {
        try {
          const style = getComputedStyle(source);
          const width = source.getBoundingClientRect().width;
          const height = source.getBoundingClientRect().height;
          return style.display.startsWith('inline') && width <= 96 && height <= 96;
        } catch {
          return false;
        }
      })();
      clone.classList.add(likelyInline ? 'zh-pdf-inline-media' : 'zh-pdf-block-media');
    });
  }

  function decodeTexValue(value) {
    if (!value) return '';
    let result = String(value).trim();
    try {
      result = decodeURIComponent(result);
    } catch {
      // Keep the original when the string is not URL encoded.
    }
    return result.trim();
  }

  function texFromEquationUrl(value) {
    if (!value) return '';
    try {
      const url = new URL(value, location.href);
      const queryTex = url.searchParams.get('tex');
      if (queryTex) return decodeTexValue(queryTex);
      const match = url.pathname.match(/\/equation\/tex=(.+)$/i);
      if (match?.[1]) return decodeTexValue(match[1]);
    } catch {
      const match = String(value).match(/\/equation(?:\?tex=|\/tex=)(.+)$/i);
      if (match?.[1]) return decodeTexValue(match[1]);
    }
    return '';
  }

  function texFromMathNode(node) {
    if (!(node instanceof Element)) return '';
    const direct = [
      node.getAttribute('data-tex'),
      node.getAttribute('data-formula'),
      node.getAttribute('data-latex')
    ].find((value) => value?.trim());
    if (direct) return direct.trim();

    const nestedWithTex = node.querySelector('[data-tex], [data-formula], [data-latex]');
    if (nestedWithTex) {
      const nested = [
        nestedWithTex.getAttribute('data-tex'),
        nestedWithTex.getAttribute('data-formula'),
        nestedWithTex.getAttribute('data-latex')
      ].find((value) => value?.trim());
      if (nested) return nested.trim();
    }

    const annotation = node.matches('annotation[encoding="application/x-tex"]')
      ? node
      : node.querySelector('annotation[encoding="application/x-tex"]');
    if (annotation?.textContent?.trim()) return annotation.textContent.trim();

    if (node.tagName === 'IMG') {
      const fromUrl = texFromEquationUrl(
        node.getAttribute('data-original') ||
        node.getAttribute('data-actualsrc') ||
        node.getAttribute('src') || ''
      );
      if (fromUrl) return fromUrl;
      const alt = node.getAttribute('alt')?.trim();
      if (node.hasAttribute('eeimg') && alt) return alt;
    }

    return '';
  }

  function hasMathAncestorInside(node, root) {
    let parent = node.parentElement;
    while (parent && parent !== root) {
      if (parent.matches(MATH_SELECTOR)) return true;
      parent = parent.parentElement;
    }
    return false;
  }

  function isOnlySubstantiveChild(node) {
    const parent = node.parentElement;
    if (!parent) return false;
    for (const child of parent.childNodes) {
      if (child === node) continue;
      if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) return false;
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = /** @type {Element} */ (child);
      if (element.matches('br, wbr')) continue;
      if (element.textContent?.trim()) return false;
      if (element.querySelector('img, svg, math, table, pre, iframe, video, audio')) return false;
    }
    return true;
  }

  function isDisplayMath(node) {
    const explicit = node.getAttribute('data-display') || node.getAttribute('display');
    if (/^(true|block|display)$/i.test(explicit || '')) return true;
    if (/display|block/i.test(node.className || '')) return true;
    if (['DIV', 'P', 'FIGURE'].includes(node.tagName)) return true;
    const parent = node.parentElement;
    return Boolean(parent && ['P', 'DIV', 'FIGURE'].includes(parent.tagName) && isOnlySubstantiveChild(node));
  }

  function normalizeMath(cloneRoot) {
    const candidates = Array.from(cloneRoot.querySelectorAll(MATH_SELECTOR))
      .filter((node) => !hasMathAncestorInside(node, cloneRoot));

    candidates.forEach((node) => {
      const tex = texFromMathNode(node);
      if (!tex) {
        if (node.matches('math')) node.classList.add('zh-pdf-native-math');
        else if (node.querySelector('math')) node.classList.add('zh-pdf-native-math');
        return;
      }

      const display = isDisplayMath(node);
      const replacement = document.createElement(display ? 'div' : 'span');
      replacement.className = `zh-pdf-math ${display ? 'zh-pdf-math-display' : 'zh-pdf-math-inline'}`;
      replacement.setAttribute('data-tex', tex);
      replacement.setAttribute('data-display', String(display));
      replacement.setAttribute('aria-label', tex);
      replacement.textContent = tex;
      node.replaceWith(replacement);
    });
  }

  function normalizeInlineLinks(cloneRoot) {
    cloneRoot.querySelectorAll('a').forEach((link) => {
      const parent = link.parentElement;
      if (!parent || !INLINE_TEXT_CONTAINERS.has(parent.tagName)) return;
      if (link.querySelector('div, p, figure, table, pre, blockquote, ul, ol')) return;
      link.classList.add('zh-pdf-inline-link');
      link.querySelectorAll('img, svg').forEach((media) => {
        media.classList.add('zh-pdf-inline-media');
        media.classList.remove('zh-pdf-block-media');
      });
    });
  }

  function replaceEmbeds(cloneRoot) {
    cloneRoot.querySelectorAll('iframe, video, audio').forEach((node) => {
      const url = node.getAttribute('src') || node.querySelector?.('source')?.getAttribute('src');
      const replacement = document.createElement('p');
      replacement.className = 'embedded-media';
      if (url) {
        const link = document.createElement('a');
        link.href = absoluteUrl(url);
        link.textContent = '查看原文中的嵌入媒体';
        replacement.appendChild(link);
      } else {
        replacement.textContent = '原文包含嵌入媒体，请打开来源链接查看。';
      }
      node.replaceWith(replacement);
    });
  }

  function sanitizeClone(sourceRoot) {
    const cloneRoot = sourceRoot.cloneNode(true);
    normalizeImages(sourceRoot, cloneRoot);
    replaceCanvas(sourceRoot, cloneRoot);
    normalizeMath(cloneRoot);
    normalizeInlineLinks(cloneRoot);
    replaceEmbeds(cloneRoot);

    const allNodes = [cloneRoot, ...cloneRoot.querySelectorAll('*')];
    allNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (BLOCKED_TAGS.has(node.tagName)) {
        node.remove();
        return;
      }

      for (const attribute of Array.from(node.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();
        if (name.startsWith('on') || name === 'srcdoc' || name === 'contenteditable') {
          node.removeAttribute(attribute.name);
        }
        const isUrlAttribute = ['href', 'src', 'poster', 'xlink:href', 'formaction'].includes(name);
        if (isUrlAttribute && /^\s*(javascript|data:text\/html):/i.test(value)) {
          node.removeAttribute(attribute.name);
        }
      }

      if (node.hasAttribute('href')) {
        node.setAttribute('href', absoluteUrl(node.getAttribute('href')));
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
      if (node.hasAttribute('src')) node.setAttribute('src', absoluteUrl(node.getAttribute('src')));
      if (node.hasAttribute('poster')) node.setAttribute('poster', absoluteUrl(node.getAttribute('poster')));
    });

    cloneRoot.querySelectorAll([
      '.ContentItem-actions',
      '.RichContent-actions',
      '.QuestionMainAction',
      '.Reward',
      '.Comments-container',
      '.CommentList',
      '.ModalWrap',
      '[data-za-detail-view-element_name="Button"]'
    ].join(',')).forEach((node) => node.remove());

    return cloneRoot.innerHTML.trim();
  }

  function extractAnswer(answerElement) {
    const contentRoot = findContentRoot(answerElement) || answerElement;
    if (!contentRoot) throw new Error('未找到回答正文。');
    const author = authorInfo(answerElement);
    const dates = dateInfo(answerElement);
    const answerId = answerIdOf(answerElement);
    const sourceUrl = answerId
      ? `${location.origin}${location.pathname.match(/^\/question\/\d+/)?.[0] || location.pathname}/answer/${answerId}`
          .replace(/\/answer\/\d+\/answer\//, '/answer/')
      : location.href;

    return {
      answerId,
      author,
      dates,
      voteText: voteText(answerElement),
      questionTitle: cardQuestionTitle(answerElement),
      contentHtml: sanitizeClone(contentRoot),
      sourceUrl: absoluteUrl(sourceUrl)
    };
  }

  function extract(mode = 'current') {
    const elements = findAnswerElements();
    let selected;

    if (mode === 'all') {
      selected = elements;
    } else {
      const current = currentAnswerElement(elements);
      selected = current ? [current] : [];
    }

    if (!selected.length) {
      const standalone = CONTENT_SELECTORS
        .map((selector) => document.querySelector(selector))
        .find(Boolean);
      if (standalone) selected = [standalone.closest('.AnswerItem, article') || standalone];
    }

    if (!selected.length) {
      throw new Error('没有找到知乎回答。请打开具体回答页，或先滚动到要导出的回答。');
    }

    const answers = selected.map(extractAnswer);
    return {
      schemaVersion: 2,
      mode,
      title: questionTitle(answers),
      pageUrl: location.href,
      answers,
      exportedAt: new Date().toISOString()
    };
  }

  globalThis.ZhihuPdfExtractor = {
    extract,
    findAnswerElements,
    currentAnswerElement,
    sanitizeClone,
    texFromMathNode,
    questionTitle,
    cardQuestionTitle
  };
})();
