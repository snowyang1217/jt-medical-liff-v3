import { CONFIG } from './config.js?v=20261123b';
import { products } from './mock-data.js';

const html = String.raw;
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[char]));

export function shell(profile, page, content, availablePages) {
  return html`
    <main class="app-shell">
      <header class="topbar">
        <button class="brand" data-page="home" aria-label="回首頁"><span class="brand-mark">J</span><span>捷旭AI智慧助理</span></button>
        <div class="user-chip"><span>${escapeHtml(profile.company)}</span><strong>${escapeHtml(profile.name)}</strong></div>
      </header>
      <section class="page">${content}</section>
      <nav class="tabbar">${CONFIG.navigation.filter(({ id }) => availablePages.has(id)).map((item) => `<button class="tab ${page === item.id ? 'active' : ''}" data-page="${item.id}"><i>${item.icon}</i><span>${item.label}</span></button>`).join('')}</nav>
    </main>`;
}

export function homeView(profile, availablePages) {
  const modules = [
    ['machine','產品／庫存查詢','依品名或料號查詢庫存','▣'],
    ['forecast','我的訂貨預估','填寫預估月份、產品與數量','▱'],
    ['tender','標案查詢','搜尋標案名稱、編號或案號','◫'],
    ['transfer','機台交接','填寫交接申請與查看紀錄','⇄'],
    ['report','業績統計','查看每月跟刀業績','▤'],
    ['performance','跟刀業績輸入','登錄產品、數量與業績','◈']
  ];
  return html`
    <div class="greeting"><p>您好，${escapeHtml(profile.name)}</p><h1>今天要處理什麼？</h1><small>${escapeHtml(profile.role)} · ${escapeHtml(profile.company)}</small></div>
    <section class="module-grid">${modules.map(([id,title,desc,icon]) => availablePages.has(id)
      ? html`<button class="module-card" data-page="${id}" data-chat-label="${escapeHtml(title)}"><i>${icon}</i><strong>${title}</strong><small>${desc}</small><span>→</span></button>`
      : html`<button class="module-card" disabled><i>${icon}</i><strong>${title}</strong><small>功能尚未開放</small></button>`).join('')}</section>
`;
}

export function inventoryView() {
  return html`
    <div class="page-head"><button class="back" data-page="home" aria-label="回首頁">‹</button><div><h1>產品／庫存查詢</h1></div></div>
    <form id="inventorySearch" role="search">
      <label class="field"><span>品名或料號</span><input name="keyword" type="search" placeholder="輸入品名或料號" maxlength="80" required /></label>
      <button class="primary" type="submit">查詢庫存</button>
    </form>
    <p id="inventoryStatus" class="empty" role="status"></p>
    <section class="list" id="inventoryResults" aria-label="產品庫存查詢結果"></section>`;
}

const stockQuantityFormat = new Intl.NumberFormat('zh-TW', { maximumSignificantDigits: 12 });

export function inventoryResults(records) {
  return records.map(({ name, default_code: code, uom_id: unit, qty_available: onHand, free_qty: free }) => {
    const unitName = Array.isArray(unit) && typeof unit[1] === 'string' && unit[1].trim() ? ` ${escapeHtml(unit[1])}` : '';
    const format = (quantity) => Number.isFinite(quantity) ? `${stockQuantityFormat.format(quantity)}${unitName}` : '無資料';

    return html`<article class="record-card"><div>
      <strong>${escapeHtml(name)}</strong>
      <p>料號　${typeof code === 'string' && code.trim() ? escapeHtml(code) : '未填寫'}</p>
      <p>庫存量　${format(onHand)}</p>
      <p>可用量　${format(free)}</p>
    </div></article>`;
  }).join('');
}

export function tenderView() {
  return html`
    <div class="page-head"><button class="back" data-page="home" aria-label="回首頁">‹</button><div><p>標案管理</p><h1>標案查詢</h1></div></div>
    <form id="tenderSearch" role="search">
      <label class="field"><span>標案名稱、編號或案號</span><input name="keyword" type="search" placeholder="輸入關鍵字" required /></label>
      <button class="primary" type="submit">查詢標案</button>
    </form>
    <p id="tenderStatus" class="empty" role="status"></p>
    <section class="list" id="tenderResults" aria-label="標案查詢結果"></section>
    <section aria-labelledby="myTenderTitle" style="margin:24px 0 16px">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <h2 id="myTenderTitle" style="font-size:19px;margin:0">我負責的標案</h2>
        <button type="button" id="tenderRefresh" style="background:#e3eff7;color:#123b68;border:0;border-radius:12px;padding:12px 16px">更新</button>
      </div>
      <p id="myTenderStatus" role="status" style="font-size:14px;color:#52616d"></p>
      <div class="list" id="myTenderList"></div>
    </section>`;
}

const tenderAmountFormat = new Intl.NumberFormat('zh-TW');

function tenderDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

export function tenderResults(records) {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Taipei'}).format(new Date());
  const dateOf = r => tenderDate(r.x_studio_date_1);
  const group = d => !d ? 2 : d < today ? 1 : 0;
  const sorted = [...records].sort((a,b) => {
    const x = dateOf(a), y = dateOf(b);
    return group(x)-group(y) || (group(x)===1 ? y.localeCompare(x) : x.localeCompare(y)) || a.id-b.id;
  });
  return sorted.map(r => {
    const d = dateOf(r);
    const contract = tenderDate(r.x_studio_date_2);
    const number = typeof r.x_studio_char_1 === 'string' ? r.x_studio_char_1.trim() : '';
    const status = typeof r.x_studio_selection_1 === 'string' ? r.x_studio_selection_1.trim() : '';
    const amount = Number.isFinite(r.x_studio_twd) ? 'NT$ '+tenderAmountFormat.format(r.x_studio_twd) : '未填寫';
    const note = !d ? '' : d===today ? ' · 今天截止' : d<today ? ' · 已截止' : '';
    return html`<article class="record-card" style="display:block;overflow-wrap:anywhere">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
        <strong style="font-size:16px">${escapeHtml(r.x_name)}</strong>
        <span style="flex:none;max-width:40%;padding:4px 9px;background:#e3f4ee;color:#116452;border-radius:10px;font-size:14px">${escapeHtml(status||'未填狀態')}</span>
      </div>
      <p style="font-size:16px;font-weight:600;color:${note?'#a33c1a':'#123b68'}">截止日期　${d.replaceAll('-','/')||'未填寫'}${note}</p>
      <p style="font-size:14px">案號　${escapeHtml(number||'未填寫')}</p>
      <p style="font-size:14px">合約日期　${contract.replaceAll('-','/')||'未填寫'}</p>
      <p style="font-size:14px">預估金額　${amount}</p>
    </article>`;
  }).join('');
}

export function productView() { return html`<div class="page-head"><button class="back" data-page="home">‹</button><div><p>產品資訊</p><h1>產品介紹</h1></div></div><section class="product-stack">${products.map((p,i) => `<article><span>0${i+1}</span><div><strong>${p}</strong><p>提供產品規格、適用情境與聯絡窗口。</p></div><b>›</b></article>`).join('')}</section>`; }


export function profileView(profile) { return html`<div class="profile-card"><span class="avatar">${escapeHtml(profile.name.slice(0,1))}</span><h1>${escapeHtml(profile.name)}</h1><p>${escapeHtml(profile.role)} · ${escapeHtml(profile.company)}</p></div><section class="profile-list"><button>個人資料 <b>›</b></button><button>我的送出紀錄 <b>›</b></button><button>系統說明 <b>›</b></button></section>`; }

export function recordView() { return html`<div class="page-head"><div><p>資料輸入</p><h1>選擇功能</h1></div></div><section class="action-list"><button data-page="forecast"><span>▱</span><div><strong>我的訂貨預估</strong><small>提交採購預估需求</small></div><b>›</b></button><button data-page="transfer"><span>⇄</span><div><strong>機台交接</strong><small>提出機台交接申請</small></div><b>›</b></button><button data-page="performance"><span>◈</span><div><strong>跟刀業績輸入</strong><small>登錄產品、數量與業績</small></div><b>›</b></button></section>`; }

export function loadingView() { return '<div class="loading"><span></span><p>正在載入系統…</p></div>'; }
export function toast(message, type='success') { return `<div class="toast ${type}">${escapeHtml(message)}</div>`; }
