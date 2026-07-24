(() => {
  'use strict';

  if (globalThis.__ZHIHU_PDF_CONTENT_SCRIPT__) return;
  globalThis.__ZHIHU_PDF_CONTENT_SCRIPT__ = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'ZHIHU_PDF_EXTRACT') return false;

    try {
      if (!globalThis.ZhihuPdfExtractor) {
        throw new Error('正文提取器尚未加载，请刷新页面后重试。');
      }
      const data = globalThis.ZhihuPdfExtractor.extract(message.mode || 'current');
      sendResponse({ ok: true, data });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    return false;
  });
})();
