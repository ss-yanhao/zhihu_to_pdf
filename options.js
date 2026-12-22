'use strict';

const clientIdInput = document.querySelector('#client-id');
const apiKeyInput = document.querySelector('#api-key');
const kbNameInput = document.querySelector('#kb-name');
const kbList = document.querySelector('#kb-list');
const statusNode = document.querySelector('#status');
const fetchButton = document.querySelector('#fetch-kbs');
const testButton = document.querySelector('#test-conn');
const saveButton = document.querySelector('#save');

function setStatus(message, kind) {
  statusNode.textContent = message;
  statusNode.className = kind || '';
}

function readForm() {
  return {
    clientId: clientIdInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    kbName: kbNameInput.value.trim()
  };
}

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

async function withBusy(buttons, fn) {
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await fn();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), 'err');
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

async function load() {
  const stored = await chrome.storage.local.get({ ima: null });
  const ima = stored.ima;
  if (!ima) return;
  clientIdInput.value = ima.clientId || '';
  apiKeyInput.value = ima.apiKey || '';
  kbNameInput.value = ima.kbName || '';
}

saveButton.addEventListener('click', () => withBusy([saveButton], async () => {
  const creds = readForm();
  if (!creds.clientId || !creds.apiKey || !creds.kbName) {
    throw new Error('Client ID、Api Key、默认知识库都要填。');
  }
  await chrome.storage.local.set({ ima: creds });
  setStatus('已保存到本机。', 'ok');
}));

fetchButton.addEventListener('click', () => withBusy([fetchButton], async () => {
  const creds = readForm();
  if (!creds.clientId || !creds.apiKey) {
    throw new Error('先填 Client ID 和 Api Key。');
  }
  const data = await imaPost(
    '/openapi/wiki/v1/get_addable_knowledge_base_list',
    { cursor: '', limit: 50 },
    creds
  );
  const list = data.addable_knowledge_base_list || [];
  kbList.replaceChildren(
    ...list.map((kb) => {
      const option = document.createElement('option');
      option.value = kb.kb_name || kb.name || '';
      return option;
    })
  );
  if (!list.length) {
    setStatus('账号下没有可添加内容的知识库。', 'err');
    return;
  }
  if (!kbNameInput.value.trim()) {
    kbNameInput.value = list[0].kb_name || list[0].name || '';
  }
  setStatus(`读到 ${list.length} 个知识库，已填充下拉候选。`, 'ok');
}));

testButton.addEventListener('click', () => withBusy([testButton], async () => {
  const creds = readForm();
  if (!creds.clientId || !creds.apiKey) {
    throw new Error('先填 Client ID 和 Api Key。');
  }
  await imaPost('/openapi/note/v1/list_notebook', { cursor: '0', limit: 1 }, creds);
  setStatus('连接成功，凭证有效。', 'ok');
}));

load();
