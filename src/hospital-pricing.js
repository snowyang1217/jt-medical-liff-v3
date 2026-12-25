// Suggestions from historical records. Never use these labels as inventory IDs.
const modelSuggestions = {
  'prp': ['PRP'],
  'fora-b': ['Fora-B'],
  'bipolar': ['Bipolar'],
  '超音波刀': ['SG35','SS9','SG13','SG22','SG45','SS17'],
  '超音波刀(槍型)': ['SG35','SG13','SG22','SG45'],
  '超音波刀(剪刀型)': ['SS9'],
  'rf cannula': ['CC101020','C101022S','CC101022','C101020S','C151020B','CC10520','C101020B','CC5421','C151020S','CC151020','CC201020','CC101018','C151520B','CC151520'],
  'rf tcd': ['TCD-10','TCD-15','TCD-5'],
  'peld': ['DTF-40','PELD','DTF31'],
  'peld-q18': ['DTF-Q18']
};

export function bindHospitalPricing(form, load, search) {
  const field = name => form.elements.namedItem(name);
  const hospital = field('hospitalId'), qty = field('quantity');
  const price = field('unitPrice'), amount = field('amount');
  const host = form.querySelector('[data-prices]');
  const at = selector => host.querySelector(selector);
  host.innerHTML = `<strong>本院已報價產品</strong><p aria-live="polite" data-msg></p>
    <div data-items></div><button type="button" hidden class="secondary" data-retry>重新載入報價</button>
    <details hidden><summary style="padding:14px 0;color:#14675c;cursor:pointer">其他產品（待確認價格）</summary><input type="search" aria-label="搜尋其他產品" placeholder="輸入產品關鍵字" maxlength="80">
    <button class="secondary" type="button" data-find>查詢</button><div data-more></div></details>
    <p aria-live="polite" data-selection></p>
    <div data-model-area hidden>
      <label class="field"><span>型號<b>＊</b></span><select data-model></select></label>
      <label class="field" data-custom hidden><span>輸入其他型號</span>
        <input type="text" data-model-input maxlength="80" placeholder="請依產品標示輸入"></label>
    </div>`;
  const msg = at('[data-msg]'), items = at('[data-items]'), more = at('[data-more]');
  const details = at('details'), keyword = at('input'), chosen = at('[data-selection]');
  let local = [];
  let epoch = 0, seq = 0, current = '', selected, quotes = [];
  const whole = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });
  let exactAmount = '';
  price.type = amount.type = 'text';
  price.readOnly = amount.readOnly = true;
  amount.required = false;
  const models = at('[data-model]'), custom = at('[data-model-input]');
  function toggleCustom() {
    const manual = models.value === '__manual';
    at('[data-custom]').hidden = !manual;
    at('[data-custom]').style.display = manual ? '' : 'none';
    custom.disabled = !manual;
    custom.value = '';
  }
  models.onchange = toggleCustom;
  function modelOptions(row) {
    at('[data-model-area]').hidden = !row;
    const options = row ? modelSuggestions[row.label.trim().toLowerCase()] : null;
    const list = Array.isArray(options) ? options : [];
    models.replaceChildren(new Option('請選擇型號', ''));
    for (const name of list) models.add(new Option(name, name));
    models.add(new Option('其他型號，自行輸入', '__manual'));
    models.value = list.length === 1 ? list[0] : list.length ? '' : '__manual';
    toggleCustom();
  }
  function calculate() {
    const cents = selected?.cents;
    price.value = cents ? whole.format(cents / 100) : '';
    const total = Math.round(cents * Number(qty.value));
    exactAmount = cents && Number.isSafeInteger(total) && total > 0 ? (total / 100).toFixed(2) : '';
    amount.value = exactAmount ? whole.format(Number(exactAmount)) : '';
  }
  function choose(row) {
    if (row !== selected) modelOptions(row);
    selected = row;
    calculate();
    const hospitalName = hospital.selectedOptions[0]?.textContent || '';
    chosen.textContent = row ? hospitalName + '｜' + '已選擇 ' + row.label + (row.cents ? ' ／ ' + row.unit : '｜尚未建立報價，送出後由內勤確認') : '';
    for (const btn of host.querySelectorAll('[data-pick]')) {
      const on = row?.key === btn.dataset.pick;
      btn.setAttribute('aria-pressed', String(on));
      btn.style.background = on ? '#d9f5ed' : '#fff';
    }
  }
  function draw(target, rows) {
    target.replaceChildren();
    for (const row of rows) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pick = row.key;
      btn.className = 'secondary';
      btn.style.cssText = 'width:100%;text-align:left;min-height:48px;background:white;color:#125c53;border:1px solid #badad2;margin:4px 0;padding:12px;border-radius:10px';
      btn.textContent = row.label + (row.cents ? '　NT$ ' + whole.format(row.cents / 100) + ' / ' + row.unit : '　待確認');
      btn.onclick = () => choose(row);
      target.append(btn);
    }
  }
  async function change() {
    const token = ++epoch;
    seq++;
    current = hospital.value;
    at('strong').textContent = current ? hospital.selectedOptions[0].textContent + '｜已報價產品' : '本院已報價產品';
    quotes = []; local = [];
    choose(null);
    qty.value = keyword.value = '';
    items.replaceChildren(); more.replaceChildren();
    details.open = false;
    details.hidden = at('[data-retry]').hidden = true;
    msg.textContent = current ? '載入報價中…' : '請先選擇醫院';
    if (!current) return;
    try {
      const {quotes: rows, unpriced} = await load(current);
      if (token !== epoch) return;
      if (!Array.isArray(rows) || rows.some(r => !r.key || !r.label || !r.unit || !Number.isSafeInteger(r.cents) || r.cents <= 0)
        || new Set(rows.map(r => r.label.trim().toLowerCase())).size !== rows.length
        || new Set(rows.map(r => r.key)).size !== rows.length) throw Error();
      quotes = rows;
      local = Array.isArray(unpriced) ? unpriced.map(r => ({key:r.key,label:r.label})) : [];
      draw(items, rows);
      msg.textContent = rows.length ? '點選下列產品即可帶入單價' : '本院尚無確認報價，請搜尋其他產品';
      details.hidden = false;
      details.open = !rows.length;
      if (Array.isArray(unpriced) && unpriced.length) draw(more, unpriced.map(r => ({key:r.key,label:r.label})));
      else more.textContent = '輸入關鍵字搜尋未報價產品';
    } catch {
      if (token !== epoch) return;
      msg.textContent = '報價載入失敗，請重新載入。';
      at('[data-retry]').hidden = false;
    }
  }
  async function find() {
    const token = ++seq;
    const term = keyword.value.trim();
    if (!term) { more.textContent = '請輸入產品關鍵字'; return; }
    more.textContent = '搜尋中…';
    try {
      const rows = await search(term, current);
      if (token !== seq) return;
      const matches = local.filter(r => r.label.toLowerCase().includes(term.toLowerCase()));
      const others = rows.filter(r => ![...quotes,...local].some(q => q.label.trim().toLowerCase() === r.label.trim().toLowerCase()));
      draw(more, [...matches, ...others]);
      if (!more.childElementCount) more.textContent = '查無其他產品，請查看上方已報價清單';
    } catch { if (token === seq) more.textContent = '查詢失敗，請重試'; }
  }
  at('[data-find]').onclick = find;
  keyword.oninput = () => { seq++; draw(more, keyword.value.trim() ? [] : local); };
  keyword.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); find(); } };
  hospital.addEventListener('change', change);
  qty.addEventListener('input', calculate);
  at('[data-retry]').onclick = change;
  form.addEventListener('reset', () => queueMicrotask(change));
  change();
  return () => {
    if (!current || hospital.value !== current || !selected) throw Error('請選擇本院產品');
    calculate();
    if (!(Number(qty.value) > 0) || (selected.cents && !amount.value)) throw Error('請確認數量及發票價');
    const modelCode = models.value === '__manual' ? custom.value.trim() : models.value;
    if (!modelCode) throw Error('請選擇或輸入型號');
    return {modelCode, key:selected.key, pending:!selected.cents, unitPrice:selected.cents ? String(selected.cents / 100) : null, amount:exactAmount || null};
  };
}