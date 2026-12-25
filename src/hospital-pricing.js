export function bindHospitalPricing(form, load, search) {
  const field = name => form.elements.namedItem(name);
  const hospital = field('hospitalId'), qty = field('quantity');
  const price = field('unitPrice'), amount = field('amount');
  const host = form.querySelector('[data-prices]');
  const at = selector => host.querySelector(selector);
  host.innerHTML = `<strong>本院已報價產品</strong><p aria-live="polite" data-msg></p>
    <div data-items></div><button type="button" hidden class="secondary" data-retry>重新載入報價</button>
    <details hidden><summary>顯示其他產品</summary><input type="search" aria-label="搜尋其他產品" placeholder="輸入產品關鍵字" maxlength="80">
    <button class="secondary" type="button" data-find>查詢</button><div data-more></div></details>
    <p aria-live="polite" data-selection></p>`;
  const msg = at('[data-msg]'), items = at('[data-items]'), more = at('[data-more]');
  const details = at('details'), keyword = at('input'), chosen = at('[data-selection]');
  let epoch = 0, seq = 0, current = '', selected, quotes = [];
  price.readOnly = amount.readOnly = true;
  amount.required = false;
  function calculate() {
    const cents = selected?.cents;
    price.value = cents ? String(cents / 100) : '';
    const total = Math.round(cents * Number(qty.value));
    amount.value = cents && Number.isSafeInteger(total) && total > 0 ? (total / 100).toFixed(2) : '';
  }
  function choose(row) {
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
      btn.textContent = row.label + (row.cents ? '　NT$ ' + (row.cents / 100).toLocaleString('zh-TW') + ' / ' + row.unit : '　待確認');
      btn.onclick = () => choose(row);
      target.append(btn);
    }
  }
  async function change() {
    const token = ++epoch;
    seq++;
    current = hospital.value;
    at('strong').textContent = current ? hospital.selectedOptions[0].textContent + '｜已報價產品' : '本院已報價產品';
    quotes = [];
    choose(null);
    qty.value = keyword.value = '';
    items.replaceChildren(); more.replaceChildren();
    details.open = false;
    details.hidden = at('[data-retry]').hidden = true;
    msg.textContent = current ? '載入報價中…' : '請先選擇醫院';
    if (!current) return;
    try {
      const rows = await load(current);
      if (token !== epoch) return;
      if (!Array.isArray(rows) || rows.some(r => !r.key || !r.label || !r.unit || !Number.isSafeInteger(r.cents) || r.cents <= 0)
        || new Set(rows.map(r => r.label.trim().toLowerCase())).size !== rows.length
        || new Set(rows.map(r => r.key)).size !== rows.length) throw Error();
      quotes = rows;
      draw(items, rows);
      msg.textContent = rows.length ? '點選下列產品即可帶入單價' : '本院尚無確認報價，請搜尋其他產品';
      details.hidden = false;
      details.open = !rows.length;
      more.textContent = '輸入關鍵字搜尋未報價產品';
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
      draw(more, rows.filter(r => !quotes.some(q => q.key === r.key)).map(r => ({key:r.key, label:r.label})));
      if (!more.childElementCount) more.textContent = '查無其他產品，請查看上方已報價清單';
    } catch { if (token === seq) more.textContent = '查詢失敗，請重試'; }
  }
  at('[data-find]').onclick = find;
  keyword.oninput = () => { seq++; more.replaceChildren(); };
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
    return {key:selected.key, pending:!selected.cents, unitPrice:price.value || null, amount:amount.value || null};
  };
}