'use strict';

const currentButton = document.querySelector('#export-current');
const allButton = document.querySelector('#export-all');
const statusNode = document.querySelector('#status');

function setBusy(busy) {
  currentButton.disabled = busy;
  allButton.disabled = busy;
}

function setStatus(message, ok = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle('ok', ok);
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('无法读取当前标签页。');
  return tab;
}

async function requestExtraction(tabId, mode) {
  const message = { type: 'ZHIHU_PDF_EXTRACT', mode };
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['extractor.js', 'content.js']
    });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

async function cleanOldExports() {
  const all = await chrome.storage.local.get(null);
  const now = Date.now();
  const keys = Object.entries(all)
    .filter(([key, value]) => key.startsWith('zhihu-pdf:') && now - (value?.savedAt || 0) > 24 * 60 * 60 * 1000)
    .map(([key]) => key);
  if (keys.length) await chrome.storage.local.remove(keys);
}

async function exportAnswers(mode) {
  setBusy(true);
  setStatus('正在整理回答…');

  try {
    const tab = await activeTab();
    const url = new URL(tab.url || '');
    if (!/(^|\.)zhihu\.com$/.test(url.hostname)) {
      throw new Error('请先打开知乎回答页面。');
    }

    const response = await requestExtraction(tab.id, mode);
    if (!response?.ok) throw new Error(response?.error || '提取失败。');

    await cleanOldExports();
    const token = crypto.randomUUID();
    const storageKey = `zhihu-pdf:${token}`;
    await chrome.storage.local.set({
      [storageKey]: {
        savedAt: Date.now(),
        data: response.data
      }
    });

    const previewUrl = chrome.runtime.getURL(`preview.html?id=${encodeURIComponent(token)}`);
    await chrome.tabs.create({ url: previewUrl });
    setStatus(`已提取 ${response.data.answers.length} 个回答。`, true);
    window.close();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
    setBusy(false);
  }
}

currentButton.addEventListener('click', () => exportAnswers('current'));
allButton.addEventListener('click', () => exportAnswers('all'));

document.querySelector('#open-options')?.addEventListener('click', () => {
  try {
    const result = chrome.runtime.openOptionsPage();
    if (result && typeof result.catch === 'function') {
      result.catch(() => setStatus('无法打开设置页，请右键扩展图标 → 选项'));
    }
  } catch (e) {
    setStatus('无法打开设置页，请右键扩展图标 → 选项');
  }
});
