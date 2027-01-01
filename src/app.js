import { getProfile, callApi } from './api.js?v=20270101-binding';
import { shell, homeView, inventoryView, inventoryResults, tenderView, tenderResults, loadingView } from './views.js?v=20261227-nav2';

import { CONFIG } from './config.js?v=20261125-ai-assistant';
import { operationView, bindOperation } from './operations.js?v=20261227-fresh1';

const app = document.querySelector('#app');
let profile = null;
let currentPage = 'home';
const operationPages = new Set(CONFIG.operationPages);
const availablePages = new Set(['home', 'tender', 'machine', ...operationPages]);

function launchedPage() {
  const directPage = new URLSearchParams(location.search).get('page');
  const liffState = new URLSearchParams(location.search).get('liff.state');
  let statePage = '';
  if (liffState) {
    try {
      const stateUrl = new URL(liffState, location.origin);
      statePage = stateUrl.searchParams.get('page') || stateUrl.hash.replace('#', '');
    } catch { /* Use the default page if LINE sends an unreadable state. */ }
  }
  const hashPage = location.hash.slice(1);
  const page = (availablePages.has(hashPage) ? hashPage : '') || directPage || statePage || 'home';
  return availablePages.has(page) ? page : 'home';
}

function contentFor(page) {
  if (page === 'home') return homeView(profile, availablePages);
  if (page === 'machine') return inventoryView();
  if (page === 'tender') return tenderView();
  if (operationPages.has(page)) return operationView(page, profile, { allowTransferWrites: page === 'transfer' });
  return homeView(profile, availablePages);
}

function render(page = currentPage) {
  currentPage = availablePages.has(page) ? page : 'home';
  app.innerHTML = shell(profile, currentPage, contentFor(currentPage), availablePages);
  bindEvents();
}

function navigate(page) {
  window.location.hash = page;
  render(page);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function sendFunctionName(label, page) {
  const liff = window.liff;
  try {
    if (!liff?.isInClient() || liff.getContext()?.type !== 'utou') {
      return;
    }

    const notice = showChatNotice(page, '正在傳送功能名稱到 LINE 對話…');
    const timeout = window.setTimeout(() => {
      if (notice) notice.textContent = 'LINE 尚未回覆傳送結果。功能已開啟，請回原對話確認。';
    }, 8000);
    try {
      await liff.sendMessages([{ type: 'text', text: label }]);
      notice?.remove();
    } finally {
      window.clearTimeout(timeout);
    }
  } catch {
    let permission;
    try {
      permission = (await liff?.permission?.query('chat_message.write'))?.state;
    } catch {
      // The send can fail before the current session's permission is readable.
    }
    if (permission === 'prompt') {
      showChatNotice(page, '這個 LINE 帳號尚未同意傳送訊息。請從聊天訊息重開 LIFF，並在授權畫面選擇允許。');
    } else if (permission === 'unavailable') {
      showChatNotice(page, '這次開啟的 LIFF 尚未取得聊天傳送權限。請關閉頁面後，從原對話重開。');
    } else {
      showChatNotice(page, '功能已開啟，但 LINE 未能送出功能名稱。請從原對話中的 LIFF 連結重開。');
    }
  }
}

function showChatNotice(page, message) {
  if (currentPage !== page) return;
  const content = app.querySelector('.page');
  if (!content) return;
  let notice = content.querySelector('[data-chat-notice]');
  if (!notice) {
    notice = document.createElement('p');
    notice.className = 'notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('data-chat-notice', '');
    content.prepend(notice);
  }
  notice.textContent = message;
  return notice;
}

function bindEvents() {
  app.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', () => {
    const { page, chatLabel } = button.dataset;
    navigate(page);
    if (chatLabel) void sendFunctionName(chatLabel, page);
  }));
  app.querySelector('#inventorySearch')?.addEventListener('submit', (event) => searchRecords(event, {
    prefix: 'inventory',
    action: 'SEARCH_INVENTORY',
    key: 'products',
    nameField: 'name',
    label: '產品',
    prompt: '請輸入有效的品名或料號。',
    renderResults: inventoryResults
  }));
  const refresh = app.querySelector('#tenderRefresh');
  if (refresh) {
    refresh.onclick = () => loadMyTenders(refresh);
    loadMyTenders(refresh);
  }
  const root = app.querySelector('[data-operation]');
  bindOperation(root, profile, async (action, payload) => {
    try {
      return await callApi(action, payload);
    } catch (error) {
      if (error?.code === 'EMPLOYEE_BINDING_REQUIRED' && root?.isConnected &&
          !root.querySelector('[data-binding-help]')) {
        const help = document.createElement('section');
        help.dataset.bindingHelp = '';
        help.className = 'notice';
        help.setAttribute('role', 'alert');
        help.innerHTML = '<h2>請先確認員工綁定</h2><p>請聯絡內勤核對此 LINE 帳號。現場綁定時，請在內勤協助下確認本人，等內勤在 Odoo 儲存後再重新檢查。</p><a href="./?page=onsite">開啟現場綁定</a><p>離開或重新檢查會清除未送出的內容，請先自行保留。</p><button type="button">已完成綁定，重新檢查</button>';
        help.querySelector('button').onclick = () => location.reload();
        root.prepend(help);
      }
      throw error;
    }
  });
}

async function loadMyTenders(button) {
  if (button.disabled) return;
  const list = app.querySelector('#myTenderList');
  const status = app.querySelector('#myTenderStatus');
  button.disabled = true;
  list.replaceChildren();
  status.textContent = '正在讀取我的標案…';
  try {
    const result = await callApi('SEARCH_TENDER', {
      auth: { idToken: profile.idToken, lineUserId: profile.lineUserId },
      data: { scope: 'mine', keyword: 'JT_MY_TENDERS_V1' }
    });
    if (result.scope !== 'mine' || !Array.isArray(result.tenders) ||
        result.tenders.some(r => typeof r?.x_name !== 'string')) {
      throw new Error('無法確認個人標案清單，請稍後按更新。');
    }
    list.innerHTML = tenderResults(result.tenders);
    status.textContent = result.tenders.length
      ? '共 ' + result.tenders.length + ' 筆 · 點選標案查看詳情'
      : '目前沒有指派給你的標案。';
  } catch (e) {
    status.textContent = e.message;
  } finally { button.disabled = false; }
}

async function searchRecords(event, { prefix, action, key, nameField, label, prompt, renderResults }) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;

  const status = app.querySelector(`#${prefix}Status`);
  const results = app.querySelector(`#${prefix}Results`);
  const keyword = form.elements.namedItem('keyword').value.trim();
  const inventory = action === 'SEARCH_INVENTORY';
  results.replaceChildren();
  if (!keyword || (inventory && (keyword.length > 80 || !/[^%_\s]/u.test(keyword)))) {
    status.textContent = prompt;
    return;
  }

  submit.disabled = true;
  status.textContent = '查詢中…';
  try {
    const response = await callApi(action, {
      auth: { idToken: profile.idToken, lineUserId: profile.lineUserId },
      data: { keyword }
    });
    const records = response[key];
    if (!Array.isArray(records) || records.some((record) => typeof record?.[nameField] !== 'string')) {
      throw new Error(`系統回傳的${label}資料格式不正確，請稍後再試。`);
    }
    results.innerHTML = renderResults(records);
    status.textContent = records.length ? `找到 ${records.length} 筆${label}。` : `找不到符合的${label}。`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
}

function showSessionRecovery() {
  const sdk = window.liff;
  let inside = false;
  try { inside = sdk.isInClient(); } catch { /* init may have failed */ }
  const page = encodeURIComponent(launchedPage());
  const entry = 'https://liff.line.me/' + CONFIG.liffId + '?page=' + page;
  // Preserve only a known page, never tokens or OAuth callback parameters.
  const redirect = new URL('./', location.href);
  redirect.searchParams.set('page', launchedPage());
  app.innerHTML = '<div class="fatal" style="padding:20px;gap:14px"><h1 style="font-size:24px">LINE 登入已失效</h1><p></p><button type="button" style="background:#123b68;color:white;padding:14px;border-radius:12px;font-size:18px"></button><a style="padding:12px">從 LINE 重新開啟</a></div>';
  const message = app.querySelector('.fatal p');
  const button = app.querySelector('.fatal button');
  app.querySelector('.fatal a').href = entry;
  message.textContent = inside
    ? '請關閉這個畫面，再從捷旭官方帳號點選原來的功能。無需重新綁定。'
    : '請重新登入 LINE，完成後會回到原來的功能。';
  button.textContent = inside ? '關閉並回到 LINE' : '重新登入 LINE';
  button.onclick = () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (inside) {
        sdk.closeWindow();
      } else {
        if (sdk.isLoggedIn()) sdk.logout();
        sdk.login({ redirectUri: redirect.href });
      }
    } catch {
      message.textContent = '請點下方連結，或關閉此頁後從捷旭官方帳號重新開啟。';
    }
    setTimeout(() => { button.disabled = false; }, 3000);
  };
}

async function start() {
  app.innerHTML = loadingView();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('登入等候超過 20 秒，請重新整理。若仍無法開啟，請關閉視窗並從捷旭官方帳號重新進入。')), 20000);
    });
    const login = getProfile().then(result => {
      // External login normally navigates away. Keep the timeout if navigation stalls.
      return result || timeout;
    });
    profile = await Promise.race([login, timeout]);
    render(launchedPage());
  } catch (error) {
    const message = typeof error === 'string' ? error : String(error?.message || '');
    if (error?.code === 'LINE_SESSION_EXPIRED' || String(error?.code) === '401' ||
        error?.status === 401 || /\baccess[ _-]+token\s+(?:(?:has|is|was)\s+)?expired\b/i.test(message)) {
      showSessionRecovery();
      return;
    }
    app.innerHTML = '<div class="fatal"><h1>無法啟動系統</h1><p></p><button type="button">重新整理</button></div>';
    app.querySelector('.fatal p').textContent = error.message;
    app.querySelector('.fatal button').addEventListener('click', () => location.reload());
  } finally {
    clearTimeout(timer);
  }
}
window.addEventListener('hashchange', () => {
  const page = launchedPage();
  if (profile && page !== currentPage) render(page);
});
start();
