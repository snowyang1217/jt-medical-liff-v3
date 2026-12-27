import { bindHospitalPricing } from './hospital-pricing.js?v=20261225-twd-int';
import { callApi } from './api.js?v=20261125-owner-pilot';
import { bindOwnerReport, validOwnerReport } from './owner-report.js?v=20261225-twd-int';
import { createReportImages } from './report-image.js?v=20261203-report-png-comparison';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
})[char]);
const quantityFormat = new Intl.NumberFormat('zh-TW', { maximumSignificantDigits: 12 });
const amountFormat = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 });
const isId = (value) => Number.isSafeInteger(value) && value > 0;
const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && !value.startsWith('0000');
const taipeiDateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit'
});
const today = () => taipeiDateFormat.format();
const currentMonth = () => today().slice(0, 7);
const reportTimeFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function isCalendarDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

const titles = {
  forecast: '我的訂貨預估',
  transfer: '機台交接',
  report: '業績統計',
  performance: '業績輸入'
};

function lookup(name, label) {
  return `<div data-lookup="${name}">
    <label class="field"><span>搜尋${label}</span><input type="search" maxlength="80" /></label>
    <button class="secondary" type="button" data-search>查詢</button>
    <label class="field"><span>${label}<b>＊</b></span><select name="${name}" required>
      <option value="">請先搜尋再選擇</option>
    </select></label>
    <p class="empty" role="status"></p>
  </div>`;
}

function input(name, label, type, properties = '', required = true) {
  return `<label class="field"><span>${label}${required ? '<b>＊</b>' : ''}</span>
    <input name="${name}" type="${type}" ${properties}${required ? ' required' : ''} /></label>`;
}

const performanceDepartments = [
  '疼痛科', '復健科', '骨科', '外科', '神經外科',
  '耳鼻喉科', '婦產科', '胸腔外科', '大直外科', '一般外科'
];

function performanceDepartmentField() {
  return `<label class="field"><span>科別</span><select name="department">
    <option value="">請選擇科別</option>
    ${performanceDepartments.map((name) => `<option>${name}</option>`).join('')}
  </select></label>`;
}

function recordsView(page) {
  if (page === 'performance') return '';
  const title = page === 'transfer' ? '我的交接紀錄' : page === 'forecast' ? '我的預估紀錄' : '跟刀業績月報';
  const monthField = page === 'transfer' ? '' : input('month', '查詢月份', 'month', `value="${currentMonth()}"`);
  const personalPeriod = page === 'report' ? `<fieldset class="sales-period" data-sales-period hidden>
    <legend>統計週期</legend>
    <label><input type="radio" name="period" value="week"> 週報</label>
    <label><input type="radio" name="period" value="month" checked> 月報</label>
  </fieldset>` : '';
  const weekField = page === 'report' ? `<fieldset class="sales-week" data-sales-week aria-label="查詢週次" hidden>
    <button type="button" class="secondary" data-week-step="-1">上一週</button>
    <p data-week-range aria-live="polite">${salesWeekLabel(salesWeek(today()))}</p>
    <button type="button" class="secondary" data-week-step="1">下一週</button>
  </fieldset>` : '';
  return `<section aria-label="${title}"><h2>${title}</h2>
    <form data-records>${personalPeriod}${monthField}${weekField}<button class="primary" type="submit">${page === 'transfer' ? '更新交接紀錄' : page === 'report' ? '查詢最新業績' : '查詢'}</button></form>
    <p class="empty" data-list-status role="status"></p>
    ${page === 'report' ? '<div data-report-summary></div>' : ''}
    <div class="list" data-results></div>
    <button class="secondary" type="button" data-next hidden>載入更多</button>
  </section>`;
}

function pendingTransfersView() {
  return `<section class="pending-transfers" aria-labelledby="pending-transfer-heading" data-pending-transfers>
    <h2 id="pending-transfer-heading" tabindex="-1">待我確認</h2>
    <button type="button" class="secondary" data-check>更新待確認清單</button>
    <p role="status" data-pending-status></p>
    <div class="list" data-pending-results></div>
  </section>`;
}

function custodyView() {
  return `<section aria-labelledby="custody-heading" data-custody>
    <h2 id="custody-heading">我保管的機台 <small data-total></small></h2>
    <button class="secondary" type="button" data-custody-refresh>更新保管機台</button>
    <p class="empty" role="status"></p>
    <div class="list" data-custody-results></div>
    <button class="secondary" type="button" data-custody-next hidden>載入更多保管機台</button>
  </section>`;
}

export function operationView(page, profile, { allowTransferWrites = false } = {}) {
  const readOnly = page === 'transfer' && !allowTransferWrites;
  const fields = {
    forecast: input('month', '預估月份', 'month', `value="${currentMonth()}"`)
      + lookup('productId', '產品') + input('quantity', '預估數量', 'number', 'min="0" step="any"'),
    transfer: `<label class="field"><span>交接機台<b>＊</b></span>
      <select name="machineId" required><option value="">請選擇目前保管的機台</option></select>
    </label><label class="field">交接對象<select data-destination><option value="employee">公司同仁</option><option value="contact">聯絡人（含醫院）</option></select></label>
    <p data-warehouse-note hidden>送出後由 Hank 確認。確認後，保管歸屬改為總倉，交接紀錄保留聯絡人名稱。</p>` + lookup('receiverId', '接收員工')
      + input('plannedDate', '預計交接日期', 'date'),
    performance: input('serviceDate', '跟刀日期', 'date', `value="${today()}"`)
      + `<label class="field"><span>跟刀人員</span><select name="assistantId" required><option value="">請選擇跟刀人員或無</option><option value="none">無</option></select></label>
        <div><small data-staff-status role="status"></small><button type="button" class="secondary" data-staff-retry hidden>重試載入名單</button></div>`
      + lookup('hospitalId', '客戶／醫院') + performanceDepartmentField()
      + input('doctor', '醫師', 'text', 'maxlength="100"', false)
      + '<section data-prices></section>' + input('quantity', '數量', 'number', 'min="0" step="any"')
      + input('lot', '批號（LOT）', 'text', 'placeholder="可填無或留空"', false)
      + input('expiry', '有效期限（EXP）', 'text', 'placeholder="可填無或留空"', false)
      + input('unitPrice', '單價（TWD）', 'number', 'min="0" step="0.01"', false)
      + input('amount', '發票價（TWD）', 'number', 'min="0" step="0.01"')
  };
  return `<section data-operation="${page}"${readOnly ? ' data-read-only' : ''}>
    <div class="page-head"><button class="back" data-page="home" aria-label="回首頁">‹</button><div><h1>${titles[page]}</h1></div></div>
    ${page === 'transfer' ? '<a class="notice pending-transfer-link" href="#pending-transfer-heading" data-pending-link hidden></a>'
      + `<nav aria-label="機台交接功能" class="machine-nav">
        <button type="button" data-pane="mine" aria-pressed="true">搜尋機台</button>
        <button type="button" data-pane="pending" aria-pressed="false">待我確認</button>
        <button type="button" data-pane="history" aria-pressed="false">交接紀錄</button>
      </nav>
      <div data-panel="mine"><section data-company-search><h2>搜尋機台</h2>
      <form><label class="field">機台名稱或編號<input type="search" required maxlength="60" placeholder="輸入關鍵字" /></label>
      <button type="submit" class="primary">查詢全公司</button></form>
      <p role="status">點選機台可查看保管狀況。</p>
      <div class="list"></div><button type="button" hidden class="secondary">載入更多</button>
    </section>${custodyView()}</div>
      <div data-panel="pending" hidden>${pendingTransfersView()}</div>
      <div data-panel="history" hidden>${recordsView(page)}</div>` : ''}
    ${page === 'report' || readOnly ? '' : `<form data-entry${page === 'transfer' ? ' hidden' : ''}>
      ${page === 'transfer' ? '<h2>新增交接申請</h2>' : ''}
      <p>${page === 'transfer' ? '交接人　<span data-transfer-sender></span>' : `填報人　${escapeHtml(profile.name)}`}</p>
      ${fields[page]}
      <label class="field"><span>備註</span><textarea name="note" maxlength="1000"></textarea></label>
      <button class="primary" type="submit">${page === 'transfer' ? '送出交接申請' : '確認送出'}</button>
      <p class="empty" role="status"></p>
    </form>`}
    ${page === 'transfer' ? '' : recordsView(page)}
  </section>`;
}

export function entryValues(page, values) {
  const note = values.note.trim();
  if (page === 'forecast' && !isMonth(values.month)) throw new Error('請選擇正確的預估月份。');
  if (page === 'transfer' && !isCalendarDate(values.plannedDate)) {
    throw new Error('請選擇正確的預計交接日期。');
  }
  if (page === 'performance' && !isCalendarDate(values.serviceDate)) {
    throw new Error('請選擇正確的跟刀日期。');
  }
  const data = { note };
  for (const [name, value] of Object.entries(values)) {
    if (page === 'transfer' && name === 'receiverId' && /^contact:[1-9][0-9]*$/.test(value)) {
      data.recipientType = 'contact';
      data.contactId = Number(value.slice(8));
      if (!isId(data.contactId)) throw Error('請重新選擇聯絡人。');
    } else if (name === 'assistantId' && page === 'performance') {
      if (value !== 'none' && !isId(Number(value))) throw new Error('請選擇跟刀人員或無。');
      data[name] = value;
    } else if (name.endsWith('Id')) {
      const id = Number(value);
      if (!isId(id)) throw new Error('請從查詢結果選擇資料。');
      data[name] = id;
    } else if (name === 'quantity' || name === 'amount' || name === 'unitPrice') {
      if (name === 'unitPrice' && !value) continue;
      const number = Number(value);
      if (!value || !Number.isFinite(number) || number < 0 || (name === 'quantity' && number === 0)) {
        throw new Error(name === 'quantity' ? '數量須大於零。' : '請輸入有效的業績金額。');
      }
      if (name !== 'quantity' && page === 'performance' && !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) {
        throw new Error('請輸入最多兩位小數的新台幣金額。');
      }
      data[name] = number;
    } else if (name === 'doctor') {
      const doctor = value.trim();
      if (doctor.length > 100) throw new Error('醫師姓名最多 100 字。');
      if (doctor) data.doctor = doctor;
    } else if (name === 'department') {
      if (value && !performanceDepartments.includes(value)) throw new Error('請選擇有效的科別。');
      if (value) data.department = value;
    } else if (name !== 'note') {
      data[name] = value;
    }
  }
  return data;
}

function createRequestId(previous, data) {
  const values = JSON.stringify(data);
  return previous?.values === values ? previous : { values, id: crypto.randomUUID() };
}

async function withStatus(button, status, message, run) {
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = message;
  try {
    await run();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function bindCompanySearch(root, request) {
  const box = root.querySelector('[data-company-search]');
  const form = box.querySelector('form');
  const field = form.querySelector('input');
  const status = box.querySelector('p');
  const list = box.querySelector('.list');
  const more = box.querySelector('.secondary');
  let version = 0, cursor = 0;
  function reset() {
    version++;
    list.replaceChildren();
    cursor = 0;
    more.hidden = true;
    status.textContent = '';
    form.querySelector('button').disabled = false;
  }
  field.oninput = reset;
  async function search() {
    const keyword = field.value.normalize('NFKC').trim();
    if (!/[^%_\\\s]/u.test(keyword)) {
      status.textContent = '請輸入機台名稱或編號。';
      return;
    }
    const current = ++version;
    more.hidden = true;
    form.querySelector('button').disabled = true;
    status.textContent = '查詢中…';
    try {
      const data = { field: 'machineId', scope: 'company', keyword, cursor };
      const result = await request('SEARCH_REFERENCES', { model: 'transfer', data });
      if (current !== version) return;
      const rows = result.references;
      if (!Array.isArray(rows) || rows.length > 51 || rows.some((r,i) =>
        !isId(r?.id) || r.id <= (i ? rows[i-1].id : cursor) || typeof r.x_name !== 'string' ||
        !(r.x_studio_many2one_2 === false || (Array.isArray(r.x_studio_many2one_2) &&
          typeof r.x_studio_many2one_2[1] === 'string')))) throw Error('未能取得保管人資料，請稍後再試。');
      for (const row of rows.slice(0,50)) {
        const card = document.createElement('details');
        card.className = 'record-card';
        const title = document.createElement('summary');
        title.style.cssText = 'cursor:pointer;padding:12px 0;font-weight:700;overflow-wrap:anywhere';
        title.textContent = [row.x_name, row.x_studio_char_1].filter(Boolean).join(' · ');
        const holder = document.createElement('p');
        holder.textContent = row.x_studio_many2one_2
          ? '目前由 ' + row.x_studio_many2one_2[1] + ' 保管'
          : row.x_studio_char_3_1 || '保管人未指定';
        card.append(title,holder);
        list.append(card);
        cursor = row.id;
      }
      more.hidden = rows.length <= 50;
      status.textContent = cursor ? '已顯示 ' + list.childElementCount + ' 台' : '找不到符合的機台。';
    } catch (e) {
      if (version === current) {
        status.textContent = e.message;
        more.hidden = !cursor;
      }
    } finally {
      if (version === current) form.querySelector('button').disabled = false;
    }
  }
  form.onsubmit = e => { e.preventDefault(); reset(); void search(); };
  more.onclick = () => void search();
}

function bindCustody(root, request) {
  bindCompanySearch(root, request);
  const section = root.querySelector('[data-custody]');
  const list = section.querySelector('[data-custody-results]');
  const status = section.querySelector('.empty');
  const refresh = section.querySelector('[data-custody-refresh]');
  const next = section.querySelector('[data-custody-next]');
  const select = root.querySelector('select[name="machineId"]');
  const ownedIds = new Set();
  const entry = root.querySelector('[data-entry]');
  const updateTotal = () => {
    section.querySelector('[data-total]').textContent = ownedIds.size ? ownedIds.size + (cursor ? '+' : '') + ' 台' : '';
  };
  list.addEventListener('click', event => {
    const pick = event.target.closest('[data-pick]');
    if (!pick || !entry || entry.hidden || !ownedIds.has(Number(pick.dataset.pick))) return;
    select.value = pick.dataset.pick;
    entry.scrollIntoView({block:'start'});
    entry.querySelector('input[type="search"]').focus({preventScroll:true});
  });
  let cursor = null;
  let requestVersion = 0;

  const load = async (more = false) => {
    if (more && (next.disabled || !cursor)) return;
    const version = ++requestVersion;
    const previousSelection = select?.value;
    const after = more ? cursor : 0;
    if (!more) {
      list.replaceChildren();
      ownedIds.clear();
      updateTotal();
      if (select) select.length = 1;
      next.hidden = true;
      cursor = null;
    }
    refresh.disabled = next.disabled = true;
    status.textContent = '查詢中…';
    try {
      const result = await request('SEARCH_REFERENCES', {
        model: 'transfer', data: { field: 'machineId', keyword: '', ...(more ? { cursor: after } : {}) }
      });
      if (version !== requestVersion) return;
      const rows = Array.isArray(result.references)
        ? result.references.map((row) => ({ id: row?.id, label: row?.x_name || row?.name }))
        : result.options;
      if (!Array.isArray(rows) || rows.length > 51 || rows.some((row, index) =>
        !isId(row?.id) || row.id <= (index ? rows[index - 1].id : after)
        || typeof row.label !== 'string' || !row.label.trim())) {
        throw new Error('保管機台資料格式不正確，請稍後再試。');
      }
      const machines = rows.slice(0, 50);
      for (const { id, label } of machines) {
        ownedIds.add(id);
        select?.add(new Option(label, id));
      }
      if (select && ownedIds.has(Number(previousSelection))) select.value = previousSelection;
      list.insertAdjacentHTML('beforeend', machines.map(({ id, label }) =>
        `<article class="record-card"><strong>${escapeHtml(label)}</strong>${select ? `<button type="button" class="secondary" data-pick="${id}">交接</button>` : ''}</article>`).join(''));
      cursor = rows.length > 50 ? machines.at(-1).id : null;
      next.hidden = cursor === null;
      updateTotal();
      status.textContent = ownedIds.size ? '' : '你目前沒有保管機台。';
    } catch (error) {
      if (version === requestVersion) status.textContent = error.message;
    } finally {
      if (version === requestVersion) refresh.disabled = next.disabled = false;
    }
  };

  refresh.addEventListener('click', () => void load());
  next.addEventListener('click', () => void load(true));
  void load();
  return { refresh: load, owns: (id) => ownedIds.has(id) };
}

function bindLookup(box, request, page) {
  const search = box.querySelector('input');
  const button = box.querySelector('[data-search]');
  const select = box.querySelector('select');
  const status = box.querySelector('[role="status"]');
  const destination = page === 'transfer' && box.dataset.lookup === 'receiverId' ? box.closest('form').querySelector('[data-destination]') : null;
  const choices = page === 'transfer' ? document.createElement('div') : null;
  if (choices) {
    choices.className = 'receiver-choices';
    button.after(choices);
    select.addEventListener('change', () => choices.replaceChildren());
  }
  const clear = () => { choices?.replaceChildren(); select.length = 1; select.value = ''; if (page === 'performance' && select.name === 'hospitalId') select.dispatchEvent(new Event('change')); };
  let revision = 0;
  const switchDestination = () => {
    revision++;
    const contact = destination.value === 'contact';
    search.value = '';
    clear();
    status.textContent = '';
    box.closest('form').querySelector('[data-warehouse-note]').hidden = !contact;
    box.querySelector('span').textContent = contact ? '搜尋聯絡人或醫院' : '搜尋接收員工';
    box.querySelectorAll('span')[1].textContent = contact ? '接收聯絡人＊' : '接收員工＊';
  };
  if (destination) {
    destination.onchange = switchDestination;
    box.closest('form').addEventListener('reset', () => queueMicrotask(switchDestination));
  }
  const find = () => {
    if (button.disabled) return;
    clear();
    const keyword = search.value.trim();
    if (!keyword || keyword.length > 80 || !/[^%_\s]/u.test(keyword)) {
      status.textContent = '請輸入有效的搜尋關鍵字。';
      return;
    }
    void withStatus(button, status, '查詢中…', async () => {
      const rev = revision;
      const contact = destination?.value === 'contact';
      const result = await request('SEARCH_REFERENCES', { model: page, data: { field: box.dataset.lookup, keyword, ...(contact ? {recipientType:'contact'} : {}) } });
      if (rev !== revision) return;
      if (contact && !Array.isArray(result.contacts)) throw Error('聯絡人交接尚未開通。');
      if (search.value.trim() !== keyword) return;
      const options = contact ? result.contacts.map(r => ({id:r?.id,label:r?.name})) : page === 'forecast' && Array.isArray(result.products)
        ? result.products.map((product) => ({
          id: product?.id,
          label: typeof product?.name === 'string'
            ? [product.name, product.default_code || ''].filter(Boolean).join(' · ')
            : null
        }))
        : page === 'transfer' && Array.isArray(result.references)
          ? result.references.map((item) => ({ id: item?.id, label: item?.name || item?.x_name }))
          : result.options;
      if (!Array.isArray(options) || options.some((item) => !isId(item?.id) || typeof item.label !== 'string')) {
        throw new Error('查詢結果格式不正確，請稍後再試。');
      }
      for (const { id, label } of options) select.add(new Option(label, contact ? 'contact:' + id : id));
      if (choices && options.length) {
        for (const option of options) {
          const pick = document.createElement('button');
          pick.type = 'button';
          pick.className = 'secondary';
          pick.textContent = option.label;
          pick.onclick = () => {
            select.value = contact ? 'contact:' + option.id : String(option.id);
            choices.replaceChildren();
            status.textContent = '已選擇 ' + option.label;
            select.focus();
          };
          choices.append(pick);
        }
      }
      status.textContent = options.length ? '請從查詢結果選擇。' : '查無符合資料。';
    });
  };
  button.addEventListener('click', find);
  search.addEventListener('input', () => { clear(); status.textContent = ''; });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      find();
    }
  });
  return () => { clear(); status.textContent = ''; };
}

function recordCard(page, row, readOnly) {
  const title = escapeHtml(row.label);
  const date = escapeHtml(row.date || '');
  const note = page === 'transfer'
    ? `<p data-transfer-note style="font-size:14px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere"><b>備註</b>　${escapeHtml(typeof row.note === 'string' && row.note.trim() ? row.note.trim() : '未填寫')}</p>`
    : row.note ? `<p>${escapeHtml(row.note)}</p>` : '';
  const card = (meta, detail, actions = '') => `<article class="record-card" style="display:block;overflow-wrap:anywhere">
    <details class="record-detail">
      <summary style="cursor:pointer;min-height:44px;line-height:1.55;color:#155c58">
        <strong>${title}</strong>
        <span style="display:block;font-size:14px;color:#42586a;margin-top:4px">${meta}</span>
      </summary>
      <div style="border-top:1px solid var(--line);margin-top:10px;padding-top:6px">${detail}</div>
    </details>${actions}</article>`;
  if (page === 'forecast') return card(
    `${escapeHtml(row.date?.slice(0, 7))}　預估數量 ${quantityFormat.format(row.quantity)}`,
    `<p>狀態　${escapeHtml(row.status)}</p>${note || '<p>備註　未填寫</p>'}`);
  if (page === 'report') return card(
    `${date}　${escapeHtml(row.hospital)}<br>發票價　${row.pending === true ? '待內勤確認' : amountFormat.format(row.amount)}`,
    `<p>數量　${quantityFormat.format(row.quantity)}</p>
    ${row.modelCode ? `<p>型號　${escapeHtml(row.modelCode)}</p>` : ''}
    ${Number.isFinite(row.unitPrice) && !row.pending ? `<p>單價　${amountFormat.format(row.unitPrice)}</p>` : ''}
    ${row.department ? `<p>科別　${escapeHtml(row.department)}</p>` : ''}
    ${row.doctor ? `<p>醫師　${escapeHtml(row.doctor)}</p>` : ''}
    ${row.assistant ? `<p>跟刀人員　${escapeHtml(row.assistant)}</p>` : ''}
    ${row.lot ? `<p>批號　${escapeHtml(row.lot)}</p>` : ''}
    ${row.expiry ? `<p>有效期限　${escapeHtml(row.expiry)}</p>` : ''}${note}`);
  return card(
    `預計交接日期　${date}<br><span data-transfer-status>交接狀態　${escapeHtml(row.status)}</span>`,
    `<p>交接人　${escapeHtml(row.sender)}　交接對象　${escapeHtml(row.receiver)}</p>${row.contact ? `<p>確認人　${escapeHtml(row.reviewerName)}</p>` : ''}
    ${row.custodian ? `<p>目前保管人　${escapeHtml(row.custodian)}</p>` : ''}${note}
    ${row.rejectionReason ? `<p>拒絕原因　${escapeHtml(row.rejectionReason)}</p>` : ''}`,
    !readOnly && row.canRespond === true && row.status === '待確認' ? `<form data-response="${row.id}" data-contact="${row.contact === true}">
      <label class="field"><span>拒絕原因</span><textarea name="reason" maxlength="1000"></textarea></label>
      <button type="submit" class="secondary" name="decision" value="accept">${row.contact ? "確認交接至總倉" : "確認接收"}</button>
      <button type="submit" class="secondary" name="decision" value="reject">拒絕交接</button>
      <p class="empty" role="status"></p>
    </form>` : row.awaitingMe ? '<p>待接收 · 這筆尚未開放在 LINE 確認</p>' : '');
}

function validRow(page, row) {
  if (!isId(row?.id) || typeof row.label !== 'string' || (row.date && typeof row.date !== 'string')) return false;
  if (page === 'transfer') return typeof row.status === 'string';
  return Number.isFinite(row.quantity) && (page !== 'report' || row.pending === true || Number.isFinite(row.amount));
}

function forecastRecords(result) {
  if (!Array.isArray(result.forecasts)) return result;
  const records = result.forecasts.slice(0, 50).map((row) => ({
    id: row?.id,
    label: row?.x_studio_many2one_4?.[1] || row?.x_name,
    date: row?.x_studio_date_1,
    quantity: row?.x_studio_float_1,
    status: row?.x_studio_selection_1,
    note: row?.x_studio_text_1
  }));
  return { records, nextCursor: result.forecasts.length > 50 ? String(records[49].id) : null };
}

function transferRecords(result) {
  if (!Array.isArray(result.transfers)) return result;
  const respondableIds = new Set(Array.isArray(result.respondableIds) ? result.respondableIds.filter(isId) : []);
  const reviewer = row => isId(result.employeeId) && row?.x_studio_many2one_3?.[0] === result.employeeId;
  const records = result.transfers.slice(0, 50).map((row) => ({
    awaitingMe: reviewer(row)
      && row.x_studio_selection_2 === '待確認',
    canRespond: reviewer(row)
      && respondableIds.has(row?.id),
    id: row?.id,
    label: row?.x_studio_many2one_1?.[1] || row?.x_name,
    date: row?.x_studio_date_3,
    sender: row?.x_studio_many2one_2?.[1],
    contact: Boolean(row?.x_studio_many2one_5_1?.[1]),
    receiver: row?.x_studio_many2one_5_1?.[1] || row?.x_studio_many2one_3?.[1],
    reviewerName: row?.x_studio_many2one_3?.[1],
    custodian: row?.x_studio_many2one_5_1 && row?.x_studio_selection_2 === "已確認" ? "總倉" : row?.x_studio_many2one_4?.[1],
    status: row?.x_studio_selection_2 || '未設定',
    rejectionReason: row?.x_studio_text_1,
    note: row?.x_studio_text_2
  }));
  return { records, nextCursor: result.transfers.length > 50 ? String(records[49].id) : null };
}

function validChartRows(rows) {
  return Array.isArray(rows) && rows.every((row) =>
    typeof row?.name === 'string' && row.name.trim() && Number.isFinite(row.amount));
}

function reportChart(title, rows, ranked = false, format = amountFormat) {
  const ordered = ranked ? [...rows].sort((first, second) => second.amount - first.amount) : rows;
  const [min, max] = ordered.reduce(([bottom, top], row) =>
    [Math.min(bottom, row.amount), Math.max(top, row.amount)], [0, 0]);
  const range = max - min || 1;
  let rank = 0;
  return { title, rows: ordered.map((row, index) => {
    if (row.amount !== ordered[index - 1]?.amount) rank = index + 1;
    return {
      name: row.name,
      rank: ranked ? rank : 0,
      amountLabel: format.format(row.amount),
      people: Number.isSafeInteger(row.salespersonCount) ? `${row.salespersonCount} 位業務` : '',
      width: Math.abs(row.amount) / range * 100,
      offset: (Math.min(row.amount, 0) - min) / range * 100
    };
  }) };
}

export function salesWeek(value, offset = 0) {
  if (!isCalendarDate(value)) return null;
  const start = new Date(`${value}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (offset) start.setUTCDate(start.getUTCDate() + offset * 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const dates = [start, end].map((date) => date.toISOString().split('T')[0]);
  return dates.every(isCalendarDate) ? dates : null;
}

function salesWeekLabel(week) {
  const days = week.map((date) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`);
  return `${days.join('至')}（七天）`;
}

export function personalSalesReport(month, week, records, totalAmount, queriedAt = new Date()) {
  const products = new Map();
  for (const row of records) {
    const name = row.label.trim() || '未命名商品';
    products.set(name, (products.get(name) || 0) + row.quantity);
  }
  const productRows = Array.from(products, ([name, amount]) => ({ name, amount }))
    .sort((first, second) => second.amount - first.amount || first.name.localeCompare(second.name, 'zh-Hant'));
  const heading = week ? salesWeekLabel(week) : `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`;
  return {
    month,
    roleLabel: week ? '個人週報' : '個人月報',
    heading,
    total: amountFormat.format(totalAmount),
    updated: `查詢時間 ${reportTimeFormat.format(queriedAt)}`,
    recordCount: records.length,
    filenamePeriod: week ? `${week[0]}_至_${week[1]}` : month,
    charts: [{
      ...reportChart('商品用量（實際數量）', productRows, false, quantityFormat),
      empty: '這段期間沒有商品使用紀錄。'
    }]
  };
}

export function previousReportMonth(month) {
  if (!isMonth(month) || month === '0001-01') return null;
  const [year, number] = month.split('-').map(Number);
  if (number === 1) return `${String(year - 1).padStart(4, '0')}-12`;
  return `${String(year).padStart(4, '0')}-${String(number - 1).padStart(2, '0')}`;
}

const reportPercent = new Intl.NumberFormat('zh-TW', {
  style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero'
});

export function reportComparison(total, previous) {
  if (!Number.isFinite(previous)) return null;
  const change = total - previous;
  if (!Number.isFinite(change)) return null;
  const rate = previous > 0 ? change / previous : null;
  const amountLabel = `${change > 0 ? '+' : ''}${amountFormat.format(change)}`;
  return {
    previous: amountFormat.format(previous),
    change: amountLabel,
    rate: Number.isFinite(rate) ? reportPercent.format(rate) : (previous === 0 ? '上月為 0，無法計算' : '上月為負值，無法計算')
  };
}

export function performanceReport(month, totalAmount, overview, queriedAt = new Date(), previousTotal = null) {
  const monthLabel = `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`;
  let roleLabel = '個人月報';
  let scopeLabel = '個人跟刀業績合計';
  const charts = [];
  if (overview?.scope === 'personal' && validChartRows(overview.periods)) {
    charts.push(reportChart('月內分段業績', overview.periods));
  } else if (overview?.scope === 'region' || overview?.scope === 'company') {
    const company = overview.scope === 'company';
    if (!validChartRows(overview.salespeople) || (company && !validChartRows(overview.supervisors))
      || typeof overview.scopeLabel !== 'string' || !overview.scopeLabel.trim()) {
      throw new Error('查詢結果格式不正確，請稍後再試。');
    }
    const name = overview.scopeLabel.trim();
    roleLabel = company ? '老闆月報' : '主管月報';
    scopeLabel = company ? `${name}全區跟刀業績合計` : `${name}區域跟刀業績合計`;
    charts.push(reportChart(company ? '全體業務排名' : `${name}業務人員業績排名`, overview.salespeople, true));
    if (company) charts.push(reportChart('各主管團隊業績', overview.supervisors, true));
  } else if (overview != null) {
    throw new Error('查詢結果格式不正確，請稍後再試。');
  }
  return {
    month,
    roleLabel,
    heading: `${monthLabel} · ${scopeLabel}`,
    total: amountFormat.format(totalAmount),
    updated: `查詢時間 ${reportTimeFormat.format(queriedAt)}`,
    pilot: overview?.pilot === true,
    comparison: reportComparison(totalAmount, previousTotal),
    showComparison: (roleLabel !== '個人月報') && previousReportMonth(month) !== null,
    charts
  };
}

function renderPerformanceReport(report) {
  const charts = report.charts.map(({ title, rows, empty = '目前沒有可顯示的人員。' }) => {
    const bars = rows.map((row) => `<li>
      <div class="report-bar-label">
        <span>${row.rank ? `<span class="report-rank">${row.rank}.</span> ` : ''}${escapeHtml(row.name)}
          ${row.people ? `<small>${row.people}</small>` : ''}</span>
        <strong>${row.amountLabel}</strong>
      </div>
      <div class="report-bar-track" aria-hidden="true">
        <span style="inline-size:${row.width.toFixed(2)}%;inset-inline-start:${row.offset.toFixed(2)}%"></span>
      </div>
    </li>`);
    return `<section class="report-chart"><h3>${escapeHtml(title)}</h3>
      ${bars.length ? `<ul>${bars.join('')}</ul>` : `<p>${escapeHtml(empty)}</p>`}</section>`;
  });
  return `<div class="report-total">
    ${report.roleLabel === '主管月報' ? '' : `<p>${report.roleLabel}</p>`}
    <p>${escapeHtml(report.heading)}</p>
    ${report.pilot ? '<p>試用範圍 · 已指定的測試員工</p>' : ''}
    <p>發票價合計（TWD）</p>
    <strong>${report.total}</strong>
    ${report.recordCount == null ? '' : `<p class="sales-count">跟刀紀錄 <b>${report.recordCount}</b> 筆</p>`}
    <p class="report-updated">${escapeHtml(report.updated)}</p>
    <button class="secondary" type="button" data-report-download>下載圖表（PNG）</button>
    <div data-report-images></div>
  </div>${report.showComparison ? `<section class="report-chart">
    <h3>與上月比較</h3>
    ${report.comparison ? `<ul>
      <li class="report-bar-label"><span>上月發票價合計</span><strong>${report.comparison.previous}</strong></li>
      <li class="report-bar-label"><span>月增減金額</span><strong>${report.comparison.change}</strong></li>
      <li class="report-bar-label"><span>月成長率</span><strong>${report.comparison.rate}</strong></li>
    </ul>` : '<p>目前無法載入上月比較，請稍後再查詢。</p>'}
  </section>` : ''}${charts.join('')}`;
}

function bindReportDownload(element, report) {
  const button = element.querySelector('[data-report-download]');
  const result = element.querySelector('[data-report-images]');
  button.addEventListener('click', () => {
    let images;
    try {
      images = createReportImages(report);
    } catch {
      result.innerHTML = '<p role="status">目前無法產生圖表圖片，請稍後再試。</p>';
      return;
    }

    result.innerHTML = `<p role="status" data-report-save-status>可長按下方圖片儲存，或點「下載這張圖表」。</p>
      ${images.map(({ dataUrl, filename }, index) => `<section>
        ${images.length > 1 ? `<p>第 ${index + 1}／${images.length} 張</p>` : ''}
        <img alt="月報圖表 ${index + 1}" src="${dataUrl}">
        <button class="secondary" type="button" data-report-share hidden>分享／儲存圖片</button>
        <a class="secondary" href="${dataUrl}" download="${filename}">下載這張圖表</a>
      </section>`).join('')}`;

    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return;
    const status = result.querySelector('[data-report-save-status]');
    result.querySelectorAll('[data-report-share]').forEach((shareButton, index) => {
      const { dataUrl, filename } = images[index];
      let shareData;
      try {
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
        shareData = { files: [new File([bytes], filename, { type: 'image/png' })] };
        if (!navigator.canShare(shareData)) return;
      } catch {
        return;
      }

      shareButton.hidden = false;
      shareButton.addEventListener('click', async () => {
        try {
          await navigator.share(shareData);
        } catch (error) {
          if (error.name !== 'AbortError') {
            status.textContent = '目前無法開啟分享選單。請長按圖片儲存，或點「下載這張圖表」。';
          }
        }
      });
    });
  });
}

function bindRecords(root, request, page, refreshCustody, profileName) {
  const readOnly = root.hasAttribute('data-read-only');
  const form = root.querySelector('[data-records]');
  if (!form) return;
  const submit = form.querySelector('button[type="submit"]');
  const monthInput = form.elements.namedItem('month');
  const periodOptions = form.querySelector('[data-sales-period]');
  const weekField = form.querySelector('[data-sales-week]');
  const weekRange = weekField?.querySelector('[data-week-range]');
  let weekOffset = 0;
  const status = root.querySelector('[data-list-status]');
  const list = root.querySelector('[data-results]');
  const report = root.querySelector('[data-report-summary]');
  const next = root.querySelector('[data-next]');
  const pending = root.querySelector('[data-pending-results]');
  const pendingStatus = root.querySelector('[data-pending-status]');
  const pendingLink = root.querySelector('[data-pending-link]');
  pendingLink?.addEventListener('click', (event) => {
    event.preventDefault();
    const heading = root.querySelector('#pending-transfer-heading');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  });
  let pendingScan = 0;
  let cursor = null;
  let loadedMonth = '';
  let loading = false;
  let personalRows = null;
  let personalOffset = 0;
  const model = page === 'report' ? 'performance' : page;

  const queryRecords = async (month, after) => {
    const result = await request('LIST_OWN_RECORDS', {
      model, data: { ...(month ? { month } : {}), ...(after ? { cursor: after } : {}) }
    });
    const pageData = page === 'forecast' ? forecastRecords(result)
      : page === 'transfer' ? transferRecords(result) : result;
    const { records, nextCursor, totalAmount } = pageData;
    if (!Array.isArray(records) || records.some((row) => !validRow(page, row))
      || (nextCursor != null && (typeof nextCursor !== 'string' || !nextCursor))
      || (page === 'report' && !after && !Number.isFinite(totalAmount))
      || (page === 'report' && records.some((row) => !isCalendarDate(row.date) || row.date.slice(0, 7) !== month))) {
      throw new Error('查詢結果格式不正確，請稍後再試。');
    }
    return { ...pageData, employeeId: result.employeeId, senderName: result.senderName };
  };

  const showMorePersonal = () => {
    const rows = personalRows.slice(personalOffset, personalOffset + 50);
    list.insertAdjacentHTML('beforeend', rows.map((row) => recordCard(page, row, readOnly)).join(''));
    personalOffset += rows.length;
    next.hidden = personalOffset >= personalRows.length;
  };

  const loadPersonal = async (month, week, firstPage) => {
    const rows = new Map();
    const months = week ? [...new Set(week.map((day) => day.slice(0, 7)))] : [month];
    for (const periodMonth of months) {
      let batch = periodMonth === month ? firstPage : await queryRecords(periodMonth, null);
      const checked = new Set();
      while (root.isConnected) {
        if (batch.overview && batch.overview.scope !== 'personal') {
          throw new Error('目前無法載入個人業績，請重新查詢。');
        }
        for (const row of batch.records) {
          if (!week || (row.date >= week[0] && row.date <= week[1])) rows.set(row.id, row);
        }
        if (!batch.nextCursor) break;
        if (checked.has(batch.nextCursor)) throw new Error('業績紀錄分頁重複，請重新查詢。');
        checked.add(batch.nextCursor);
        batch = await queryRecords(periodMonth, batch.nextCursor);
      }
      if (!root.isConnected) return [];
    }
    return [...rows.values()].sort((first, second) => second.date.localeCompare(first.date) || second.id - first.id);
  };

  const scanPending = async (firstPage, scan) => {
    const { employeeId } = firstPage;
    if (!isId(employeeId)) {
      pendingStatus.textContent = '目前無法辨識待接收交接，請查看交接紀錄。';
      return;
    }

    const pendingIds = new Set();
    const checkedCursors = new Set();
    const stillCurrent = () => root.isConnected && pendingScan === scan;
    let result = firstPage;
    try {
      while (stillCurrent()) {
        const incoming = result.records.filter((row) => {
          if (row.awaitingMe !== true || pendingIds.has(row.id)) return false;
          pendingIds.add(row.id);
          return true;
        });
        pending.insertAdjacentHTML('beforeend', incoming.map((row) => recordCard(page, row, readOnly)).join(''));
        const count = pendingIds.size;
        pendingLink.hidden = count === 0;
        pendingLink.textContent = count ? `${count} 筆交接待接收` : '';

        const after = result.nextCursor;
        if (!after) {
          pendingStatus.textContent = count ? '' : '目前沒有待接收的交接。';
          return;
        }
        pendingStatus.textContent = '正在檢查較早的待接收交接…';
        if (checkedCursors.has(after)) throw new Error('交接紀錄分頁重複。');
        checkedCursors.add(after);
        result = await queryRecords('', after);
        if (result.employeeId !== employeeId) throw new Error('無法核對交接接收人。');
      }
    } catch {
      if (stillCurrent()) pendingStatus.textContent = '未能查完待接收交接，請更新交接紀錄再試。';
    }
  };

  const load = async (more = false) => {
    if (loading) return;
    if (more && personalRows !== null) {
      showMorePersonal();
      return;
    }
    const weekly = periodOptions && !periodOptions.hidden && form.elements.namedItem('period').value === 'week';
    const week = weekly ? salesWeek(today(), weekOffset) : null;
    if (weekly && !week) {
      status.textContent = '這一週超出可查詢的日期範圍。';
      return;
    }
    if (week) weekRange.textContent = salesWeekLabel(week);
    const month = week ? week[0].slice(0, 7) : (monthInput?.value || '');
    if (model !== 'transfer' && !isMonth(month)) {
      status.textContent = '請選擇查詢月份。';
      return;
    }
    if (more && (!cursor || month !== loadedMonth)) return;
    if (!more) {
      list.replaceChildren();
      report?.replaceChildren();
      personalRows = null;
      personalOffset = 0;
      pending?.replaceChildren();
      pendingScan += 1;
      if (pendingLink) pendingLink.hidden = true;
      if (pendingStatus) pendingStatus.textContent = '查詢中…';
      cursor = null;
      next.hidden = true;
    }
    loading = true;
    submit.disabled = true;
    next.disabled = true;
    if (page === 'report') monthInput.disabled = true;
    if (periodOptions) periodOptions.disabled = weekField.disabled = true;
    status.textContent = '查詢中…';
    try {
      const result = await queryRecords(month, more ? cursor : null);
      const { records, nextCursor, totalAmount } = result;
      const teamReport = page === 'report' && ['region', 'company'].includes(result.overview?.scope);
      if (teamReport && (records.length || nextCursor != null)) {
        throw new Error('查詢結果格式不正確，請稍後再試。');
      }
      if (report && !more) {
        const ownerReport = result.overview?.scope === 'company' && result.overview.ownerReport;
        const section = form.parentElement;
        const isBossTest = profileName.toLowerCase() === 'boss_test';
        const identityName = isBossTest ? 'boss_test' : profileName;
        const exportIdentityName = isBossTest ? 'Boss_test' : profileName;
        const isManager = result.overview?.scope === 'region';
        periodOptions.hidden = teamReport;
        weekField.hidden = teamReport || !week;
        section.toggleAttribute('data-manager-layout', isManager);
        if (!teamReport) {
          section.querySelector('h2').textContent = '個人業績統計';
          section.setAttribute('aria-label', '個人業績統計');
          const rows = await loadPersonal(month, week, result);
          if (!root.isConnected) return;
          const total = week ? rows.reduce((cents, row) => cents + Math.round(row.amount * 100), 0) / 100 : totalAmount;
          const reportData = personalSalesReport(month, week, rows, total);
          report.innerHTML = renderPerformanceReport(reportData);
          bindReportDownload(report, { ...reportData, identityName: profileName });
          personalRows = rows;
          if (rows.length) list.innerHTML = '<h3>我的業績明細</h3>';
          showMorePersonal();
          status.textContent = '';
          return;
        }
        form.style.display = '';
        if (teamReport && result.overview.regionalYear) {
          const data = result.overview.regionalYear;
          if (data.year !== month.slice(0,4)) throw Error('報表年度不符，請重新查詢。');
          section.querySelector('h2').innerHTML = `業績統計 <span>${escapeHtml(identityName)}</span>`;
          section.setAttribute('aria-label','區域業績統計');
          regionalSales(report, month, data.areas, isManager, value=>{
            monthInput.value=value;
            form.style.display='';
            void load();
          });
          form.style.display='none';
          if (validOwnerReport(ownerReport, month)) {
            const detail = document.createElement('details');
            detail.innerHTML='<summary style="padding:16px 0;font-weight:bold">原月報與圖表下載（'+escapeHtml(month)+'）</summary><div></div>';
            report.append(detail);
            bindOwnerReport(detail.lastElementChild, month, totalAmount, ownerReport, exportIdentityName);
          }
        } else if (validOwnerReport(ownerReport, month)) {
          section.dataset.ownerLayout = '';
          section.querySelector('h2').innerHTML = `業務月報 <span>身份：${escapeHtml(identityName)}</span>`;
          submit.textContent = '本月即時';
          bindOwnerReport(report, month, totalAmount, ownerReport, exportIdentityName);
        } else {
          if (section.hasAttribute('data-owner-layout')) {
            section.removeAttribute('data-owner-layout');
            submit.textContent = '查詢最新業績';
          }
          const heading = section.querySelector('h2');
          if (isManager) {
            heading.innerHTML = `業務月報 <span>身份：${escapeHtml(profileName)}</span>`;
          } else {
            heading.textContent = '跟刀業績月報';
          }
          let previousTotal = null;
          const previousMonth = teamReport ? previousReportMonth(month) : null;
          if (previousMonth) {
            const previous = await queryRecords(previousMonth, null).catch(() => null);
            if (previous?.overview?.scope === result.overview.scope
              && previous.overview.scopeLabel === result.overview.scopeLabel
              && previous.overview.pilot === result.overview.pilot
              && !previous.records.length && previous.nextCursor == null) {
              previousTotal = previous.totalAmount;
            }
          }
          const reportData = performanceReport(month, totalAmount, result.overview, new Date(), previousTotal);
          report.innerHTML = renderPerformanceReport(reportData);
          bindReportDownload(report, { ...reportData, identityName: teamReport ? exportIdentityName : '' });
        }
      }
      if (page === 'transfer' && typeof result.senderName === 'string' && result.senderName.trim()) {
        const entry = root.querySelector('[data-entry]');
        if (entry) {
          entry.querySelector('[data-transfer-sender]').textContent = result.senderName;
          entry.hidden = false;
        }
      }
      loadedMonth = month;
      cursor = nextCursor || null;
      next.hidden = !cursor;
      const history = pending ? records.filter((row) => row.awaitingMe !== true) : records;
      if (pending && !more) void scanPending(result, pendingScan);
      list.insertAdjacentHTML('beforeend', history.map((row) => recordCard(page, row, readOnly)).join(''));
      status.textContent = !more && !history.length && !teamReport
        ? (page === 'transfer' ? '目前沒有其他交接紀錄。' : '查無紀錄。') : '';
    } catch (error) {
      status.textContent = error.message;
      if (pendingStatus && !more) pendingStatus.textContent = '目前無法載入待接收交接。';
    } finally {
      loading = false;
      submit.disabled = false;
      next.disabled = false;
      if (page === 'report') monthInput.disabled = false;
      if (periodOptions) periodOptions.disabled = weekField.disabled = false;
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (form.parentElement.hasAttribute('data-owner-layout')) monthInput.value = currentMonth();
    void load();
  });
  next.addEventListener('click', () => { void load(true); });
  monthInput?.addEventListener('change', () => {
    next.hidden = true;
    if (page === 'report') void load();
  });
  periodOptions?.addEventListener('change', () => {
    const weekly = form.elements.namedItem('period').value === 'week';
    monthInput.closest('.field').hidden = weekly;
    weekField.hidden = !weekly;
    void load();
  });
  weekField?.querySelectorAll('[data-week-step]').forEach((button) => {
    button.addEventListener('click', () => {
      const offset = weekOffset + Number(button.dataset.weekStep);
      if (!salesWeek(today(), offset)) return;
      weekOffset = offset;
      void load();
    });
  });
  (pending ? root : list).addEventListener('submit', async (event) => {
    const action = event.target.closest('[data-response]');
    if (!action || readOnly) return;
    event.preventDefault();
    if (action.dataset.pending || loading || !event.submitter) return;
    const decision = event.submitter.value;
    if (decision !== 'accept' && decision !== 'reject') return;
    const recordId = Number(action.dataset.response);
    if (!isId(recordId)) return;
    const reason = action.elements.namedItem('reason').value.trim();
    const feedback = action.querySelector('[role="status"]');
    if (decision === 'reject' && (!reason || reason.length > 1000)) {
      feedback.textContent = '請填寫拒絕原因，最多 1,000 字。';
      return;
    }
    if (decision === 'accept' && !window.confirm(action.dataset.contact === 'true' ? '確認此筆聯絡人交接後，機台保管人將改為總倉。確定嗎？' : '確認接收後，機台保管人將改為你。確定接收嗎？')) return;
    action.dataset.pending = 'true';
    const buttons = [...action.querySelectorAll('button')];
    buttons.forEach((button) => { button.disabled = true; });
    feedback.textContent = '處理中…';
    try {
      const result = await request('RESPOND_TRANSFER', {
        model: 'transfer', data: { recordId, decision, ...(decision === 'reject' ? { reason } : {}) }
      });
      if (result.recordId !== recordId || result.status !== (decision === 'accept' ? '已確認' : '已拒絕')) {
        throw new Error('目前無法確認處理結果，請更新交接紀錄確認。');
      }
      action.closest('article').querySelector('[data-transfer-status]').textContent = `交接狀態　${result.status}`;
      action.remove();
      void load();
      if (decision === 'accept') void refreshCustody?.();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      delete action.dataset.pending;
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
  void load();
  return load;
}

async function submitForecast(send, values) {
  const result = await send(values);
  if (result.outcome !== 'confirm_quantity') return result;

  const { recordId, existingQuantity, revision } = result;
  if (!isId(recordId) || !Number.isFinite(existingQuantity) || typeof revision !== 'string' || !revision) {
    throw new Error('目前無法確認原預估資料，請重新查詢。');
  }

  const current = quantityFormat.format(existingQuantity);
  const proposed = quantityFormat.format(values.quantity);
  const confirmed = window.confirm(
    `你曾送出相同產品與月份的訂貨預估。\n原數量：${current}\n新數量：${proposed}\n確定要修正原紀錄嗎？`
  );
  if (!confirmed) return null;

  const updated = await send({
    ...values,
    replaceRecordId: recordId,
    expectedQuantity: existingQuantity,
    expectedRevision: revision
  });
  if (updated.outcome === 'confirm_quantity') {
    throw new Error('原預估在確認期間已變更，請重新送出並確認最新數量。');
  }
  return updated;
}

export function bindOperation(root, profile, api = callApi) {
  if (!root) return;
  const page = root.dataset.operation;
  const auth = { idToken: profile.idToken, lineUserId: profile.lineUserId };
  const request = (action, payload) => api(action, { auth, ...payload });
  if (page === 'transfer') {
    const panes = root.querySelectorAll('[data-pane]');
    const show = key => {
      panes.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pane === key)));
      root.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== key; });
    };
    const entry = root.querySelector('[data-entry]');
    if (entry) root.querySelector('[data-panel="mine"]').append(entry);
    panes.forEach(b => b.onclick = () => show(b.dataset.pane));
    root.querySelector('[data-pending-link]').onclick = () => show('pending');
    root.querySelector('[data-check]').onclick = () => root.querySelector('[data-records]').requestSubmit();
  }
  const custody = page === 'transfer' ? bindCustody(root, request) : null;
  const reloadRecords = bindRecords(root, request, page, custody?.refresh, profile.name);
  const form = root.querySelector('[data-entry]');
  if (!form) return;
  if (page === 'performance') {
    const list = form.elements.namedItem('assistantId');
    const hint = form.querySelector('[data-staff-status]');
    const retry = form.querySelector('[data-staff-retry]');
    const loadStaff = async () => {
      retry.hidden = true;
      hint.textContent = '正在載入業務名單…';
      try {
        const { assistants } = await request('SEARCH_REFERENCES', {
          model: page, data: { field: 'hospitalId', keyword: '跟刀人員名單' }
        });
        if (!Array.isArray(assistants) || assistants.some(p => !isId(p?.id) || typeof p.label !== 'string' || !p.label.trim())) throw Error();
        const names = assistants.map(p => p.label);
        for (const { id, label } of assistants) {
          const title = names.indexOf(label) === names.lastIndexOf(label) ? label : label + '（ID ' + id + '）';
          list.add(new Option(title, String(id)));
        }
        hint.textContent = assistants.length ? '' : '目前沒有可選的業務人員。';
      } catch {
        hint.textContent = '名單載入失敗，請重試。若無跟刀人員，可選「無」。';
        retry.hidden = false;
      }
    };
    retry.onclick = loadStaff;
    void loadStaff();
  }
  const readPricing = page === 'performance' ? bindHospitalPricing(form,
    async hospitalId => {
      const result = await request('SEARCH_REFERENCES', {model: page,
        data: {field: 'productId', keyword: '本院報價:' + hospitalId}});
      if (String(result.hospitalId) !== hospitalId) throw Error('請重新載入本院報價');
      return {quotes: result.quotes, unpriced: result.unpriced};
    },
    async keyword => {
      const {options} = await request('SEARCH_REFERENCES', {model: page, data: {field: 'productId', keyword}});
      return options.map(item => {
        if (!isId(item.id) || typeof item.label !== 'string') throw Error();
        return {key:'product:' + item.id, label:item.label};
      });
    }) : null;
  const resetLookups = [...form.querySelectorAll('[data-lookup]')].map((box) => bindLookup(box, request, page));
  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector(':scope > [role="status"]');
  let requestId;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void withStatus(button, status, '送出中…', async () => {
      const choice = readPricing?.();
      const fields = Object.fromEntries(new FormData(form));
      // Keep the exact quote for server validation. Only the visible fields round to dollars.
      if (choice && !choice.pending) {
        fields.amount = choice.amount;
        fields.unitPrice = choice.unitPrice;
      }
      if (choice?.pending) {
        delete fields.amount;
        delete fields.unitPrice;
      }
      const values = entryValues(page, fields);
      if (choice) {
        values.modelCode = choice.modelCode;
        values.pricingStatus = choice.pending ? 'pending' : 'quoted';
        if (/^product:[1-9][0-9]*$/.test(choice.key)) values.productId = Number(choice.key.slice(8));
        else {
          if (!/^quote:[1-9]\d*$/.test(choice.key)) throw Error('請重新載入本院報價');
          // Reserved transport value outside Odoo's record ID range. The server verifies the quote independently.
          values.productId = 9000000000;
          values.quoteKey = choice.key;
        }
        // Make requires a numeric transport value. Odoo converts pending amounts to unset.
        if (choice.pending) values.amount = 0;
      }
      if (custody && (form.querySelector('[data-destination]').value === 'contact') !== (values.recipientType === 'contact')) throw Error('請重新選擇交接對象。');
      if (custody && !custody.owns(values.machineId)) throw new Error('請選擇你目前保管的機台。');
      requestId = createRequestId(requestId, values);
      const send = (data) => request('CREATE_RECORD', { model: page, data: { ...data, requestId: requestId.id } });
      const result = page === 'forecast' ? await submitForecast(send, values) : await send(values);
      if (result === null) {
        status.textContent = '已取消修正，表單內容已保留。';
        return;
      }
      const { recordId, outcome } = result;
      if (!isId(recordId)) throw new Error('目前無法確認是否寫入，請先查詢紀錄再重送。');
      requestId = undefined;
      form.reset();
      resetLookups.forEach((reset) => reset());
      const message = choice?.pending ? '已送出，待內勤確認價格' : page === 'transfer' ? '已送出交接申請'
        : outcome === 'unchanged' ? '已有相同數量的預估'
        : outcome === 'quantity_updated' ? '已修正原預估數量' : '已送出';
      status.textContent = `${message}，紀錄編號 ${recordId}。`;
      void reloadRecords?.();
    });
  });
}


// Only receives monthly aggregates from the authorized report action.
function regionalSales(root, month, data, manager, changeYear) {
  const labels = ['RF','PRP','PELD','以諾康 Innolcon','其他'];
  const colors = ['#58b5ef','#51d3b2','#ffca72','#b09aed','#ff948e'];
  const money = n => Math.round(n).toLocaleString('zh-TW');
  const qty = n => n.toLocaleString('zh-TW',{maximumFractionDigits:3});
  const year = Number(month.slice(0,4));
  let m = Number(month.slice(5)), period = root.dataset.range || '月', area = '';
  const areas = Object.keys(data);
  if (!areas.length || !areas.every(a => Array.isArray(data[a]) && data[a].length === 12 &&
    data[a].every(v => Array.isArray(v) && v.length === 7 && v.every(Number.isFinite)))) throw Error('區域彙總不完整，請重新整理。');
  root.innerHTML = `<style>
  .jt-sales{font-size:14px;color:#234459;font-variant-numeric:tabular-nums}
  .jt-sales .switch{display:flex;background:#e9f7f6;padding:4px;border-radius:14px;gap:4px}
  .jt-sales button,.jt-sales select{font:inherit;font-weight:650;border:0;min-height:43px;border-radius:10px;padding:7px;color:#1c535c;background:#f1f8fa;min-width:0;flex:1}
  .jt-sales button[aria-pressed=true]{color:white;background:#087b78}
  .jt-sales .pick{display:flex;gap:7px;margin:10px 0}
  .jt-sales .hero{background:linear-gradient(115deg,#dbf9ef,#e2f3ff);color:#154c5c;border-radius:16px;padding:16px}
  .jt-sales .hero strong{display:block;font-size:clamp(21px,6vw,30px);margin:6px 0;overflow-wrap:anywhere}
  .jt-sales .line{display:grid;align-items:center;grid-template-columns:1fr 1.6fr 1fr;text-align:right;padding:10px 0;border-bottom:1px solid #e0efef;gap:3px}
  .jt-sales .line>:first-child{text-align:left}
  .jt-sales h3{margin:21px 0 9px;font-size:16px}
  .jt-sales .pie{width:164px;height:164px;border-radius:50%;margin:16px auto}
  .jt-sales i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:5px}
  .jt-sales small{display:block;color:#506b76;margin:9px 0;line-height:1.6}
  .jt-sales table{width:100%;white-space:nowrap;font-size:13px;border-collapse:collapse}
  .jt-sales td,.jt-sales th{padding:10px 7px;text-align:right;border-bottom:1px solid #e0efef}
  .jt-sales th:first-child{position:sticky;left:0;background:white}
  .jt-sales summary{padding:14px 0;cursor:pointer;font-weight:bold}
  </style><div class="jt-sales"><div class="switch">${['月','季','年'].map(x=>'<button type="button">'+x+'</button>').join('')}</div>
  <div class="pick"><select aria-label="年度"></select><select aria-label="月份或季度"></select><select aria-label="區域"></select></div>
  <div aria-live="polite" data-stats></div><button type="button" style="width:100%" data-refresh>更新業績</button></div>`;
  const [ys,ps,rs] = root.querySelectorAll('select');
  const buttons = root.querySelectorAll('.switch button');
  for(let y=Math.max(year,new Date().getFullYear());y>=Math.min(year,2020);y--) ys.add(new Option(y+'年',y));
  ys.value=year;
  if (manager && areas.length !== 1) throw Error('請核對管理區域。');
  if (manager) { area=areas[0];rs.disabled=true; } else rs.add(new Option('全區',''));
  areas.forEach(a=>rs.add(new Option(a,a)));
  const update = () => changeYear(ys.value+'-'+String(m).padStart(2,'0'));
  ys.onchange=update;
  root.querySelector('[data-refresh]').onclick=update;
  const draw = () => {
    root.dataset.range=period;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===period)));
    const step = period==='年'?12:period==='季'?3:1;
    const first = Math.floor((m-1)/step)*step;
    ps.replaceChildren(); ps.hidden=step===12;
    for(let i=0;i<12;i+=step)ps.add(new Option(step===3?'第'+(i/3+1)+'季':(i+1)+'月',i+1));
    ps.value=first+1;
    const sum = (a,start=first,len=step) => {
      const v = Array(7).fill(0);
      for(const k of a?[a]:areas)for(const r of data[k].slice(start,start+len))r.forEach((x,i)=>v[i]+=x);
      return v;
    };
    const all=sum(area), units=v=>v.slice(1,6).reduce((a,b)=>a+b,0);
    const counts=all.slice(1,6), total=units(all);
    const title=year+'年'+(step===12?'':ps.selectedOptions[0].text)+' · '+(area||'全區');
    const line=(a,b,c)=>'<div class="line"><span>'+escapeHtml(a)+'</span><b>'+b+'</b><span>'+c+'</span></div>';
    let cursor=0;
    const pie=total>0 && counts.every(n=>n>=0) ? '<div class="pie" role="img" aria-label="五類產品用量占比" style="background:conic-gradient('+counts.map((n,i)=>{
      const left=cursor;cursor+=100*n/total;return colors[i]+' '+left+'% '+cursor+'%';
    }).join(',')+')"></div>': '<small>'+(counts.some(n=>n<0)?'含負用量，僅列淨數量。':'此期間沒有用量。')+'</small>';
    const cols=manager?areas:['',...areas];
    root.querySelector('[data-stats]').innerHTML =
      '<div class="hero">'+escapeHtml(title)+'<strong>NT$ '+money(all[0])+'</strong>總用量　'+qty(total)+'</div>'+
      '<h3>'+(manager?'管理區域':'各區')+'業績與用量</h3>'+line('區域','發票價（元）','用量')+
      cols.map(a=>{const v=sum(a);return line(a||'全區',money(v[0]),qty(units(v)))}).join('')+
      '<h3>'+escapeHtml(area||'全區')+' · 產品用量</h3>'+pie+
      labels.map((l,i)=>'<div class="line" style="grid-template-columns:1.8fr 1fr 1fr"><span><i style="background:'+colors[i]+'"></i>'+l+'</span><b>'+qty(counts[i])+'</b><span>'+(total>0&&counts.every(n=>n>=0)?(counts[i]*100/total).toFixed(1)+'%':'—')+'</span></div>').join('')+
      '<small>依填報數量計算占比，金額四捨五入至元。'+(all[6]?'另有 '+all[6]+' 筆待確認，未計入金額及用量。':'')+'</small>'+
      (step===1?'':'<details open><summary>各月業績（元）</summary><div style="overflow:auto"><table><thead><tr><th>月份</th>'+cols.map(a=>'<th>'+escapeHtml(a||'全區')+'</th>').join('')+'</tr></thead><tbody>'+Array.from({length:step},(_,i)=>'<tr><th>'+(first+i+1)+'月</th>'+cols.map(a=>'<td>'+money(sum(a,first+i,1)[0])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>');
  };
  for(const b of buttons)b.onclick=()=>{period=b.textContent;draw()};
  ps.onchange=()=>{m=Number(ps.value);draw()};
  rs.onchange=()=>{area=rs.value;draw()};
  draw();
}
