const tabs = ['公司總覽', '各區業績', '區內人員'];
const currency = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('zh-TW', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const shortNumber = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });
const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

export function growth(amount, previous) {
  return previous > 0 ? (amount - previous) / previous : null;
}

const rateLabel = (rate) => rate === null ? '無基期' : percent.format(rate);
const rateStyle = (rate) => rate > 0 ? 'gain' : rate < 0 ? 'loss' : '';
const ranked = (rows) => [...rows].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'zh-TW'));
const monthLabel = (month) => `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`;
const validRow = (row) => typeof row?.name === 'string' && row.name.trim()
  && Number.isFinite(row.amount) && Number.isFinite(row.previous);

export function validOwnerReport(report, selectedMonth) {
  return Array.isArray(report?.trend) && report.trend.length > 0 && report.trend.length <= 6
    && report.trend.every((row, index) => typeof row?.month === 'string'
      && /^\d{4}-(0[1-9]|1[0-2])$/.test(row.month)
      && (!index || row.month > report.trend[index - 1].month) && Number.isFinite(row.amount))
    && report.trend.at(-1).month === selectedMonth
    && Array.isArray(report.regions) && report.regions.every((row) =>
      validRow(row) && Array.isArray(row.people) && row.people.every((person) =>
        validRow(person) && typeof person.role === 'string'));
}

function comparison(data) {
  const prior = data.trend.at(-2)?.amount;
  if (prior === undefined) return '目前沒有上月比較資料';
  const delta = data.trend.at(-1).amount - prior;
  const change = delta === 0 ? '與上月持平' : `較上月${delta > 0 ? '增加' : '減少'} ${currency.format(Math.abs(delta))}`;
  const rate = growth(data.trend.at(-1).amount, prior);
  return `${change}（${rateLabel(rate)}）`;
}

function trendChart(rows) {
  const min = Math.min(0, ...rows.map(({ amount }) => amount));
  const max = Math.max(0, ...rows.map(({ amount }) => amount));
  const spread = max - min || 1;
  const zero = max / spread * 100;
  const rowLabels = rows.map(({ month, amount }, index) => {
    const size = Math.abs(amount) / spread * 100;
    const top = (max - Math.max(amount, 0)) / spread * 100;
    return `<div class="owner-trend-month" aria-label="${monthLabel(month)} ${currency.format(amount)}">
      <div class="owner-trend-bar">
        <small>${shortNumber.format(amount)}</small>
        <span style="--bar-top:${top}%;--bar-size:${size}%" class="${index === rows.length - 1 ? 'current' : ''}"></span>
        <i style="--zero:${zero}%"></i>
      </div>
      <b>${Number(month.slice(5))}月</b>
    </div>`;
  });
  return `<div class="owner-trend" style="overflow-x:auto;grid-template-columns:repeat(6,minmax(92px,1fr))" role="group" aria-label="近六個月發票價合計">${rowLabels.join('')}</div>`;
}

function reportTable(rows, total, totalLabel, people = false) {
  const body = rows.map((row) => {
    const rate = growth(row.amount, row.previous);
    return `<tr><th scope="row">${esc(row.name)}${people && row.role ? `<small>${esc(row.role)}</small>` : ''}</th>
      <td>${currency.format(row.amount)}</td><td class="${rateStyle(rate)}">${rateLabel(rate)}</td></tr>`;
  }).join('');
  return `<table class="owner-table">
    <thead><tr><th scope="col">${people ? '人員' : '區域'}</th><th scope="col">當月業績</th><th scope="col">月成長率</th></tr></thead>
    <tbody>${body || '<tr><td colspan="3">這個月沒有業績資料。</td></tr>'}</tbody>
    <tfoot><tr><th scope="row" colspan="2">${esc(totalLabel)}</th><td>${currency.format(total)}</td></tr></tfoot>
  </table>`;
}

function reportSlide(data, month, active, region, total, identityName) {
  const pages = [];
  const heading = active === 0 ? '公司總覽' : active === 1 ? '各區業績與成長率' : `${region?.name ?? '區內'}人員業績與成長率`;
  const rows = active === 1 ? ranked(data.regions) : ranked(region?.people ?? []);
  const pageSize = 7;
  const pageCount = active === 0 ? 1 : Math.max(1, Math.ceil(rows.length / pageSize));
  for (let page = 0; page < pageCount; page++) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法產生簡報圖');
    const text = (value, x, y, font, color = '#12352e', width = 1120) => {
      ctx.fillStyle = color;
      ctx.font = font;
      ctx.fillText(value, x, y, width);
    };
    ctx.fillStyle = '#ebf5f0';
    ctx.fillRect(0, 0, 1280, 720);
    ctx.fillStyle = '#fff';
    ctx.fillRect(45, 118, 1190, 538);
    ctx.textAlign = 'right';
    text(`捷旭AI智慧助理　身份：${identityName}`, 1200, 48, '700 25px sans-serif');
    ctx.textAlign = 'left';
    text(`${monthLabel(month)}  ${heading}`, 80, 96, '700 36px sans-serif');
    if (active === 0) {
      text(currency.format(total), 80, 204, '700 62px sans-serif');
      text(comparison(data), 82, 251, '600 26px sans-serif', '#08624c');
      text('近 6 個月業績（元）', 82, 315, '600 25px sans-serif');
      const amounts = data.trend.map(({ amount }) => amount);
      const min = Math.min(0, ...amounts);
      const max = Math.max(0, ...amounts);
      const spread = max - min || 1;
      const zero = 375 + max / spread * 195;
      ctx.fillStyle = '#d6e7df';
      ctx.fillRect(95, zero, 1070, 2);
      data.trend.forEach(({ month: period, amount }, index) => {
        const x = 130 + index * 176;
        const height = Math.abs(amount) / spread * 195;
        ctx.fillStyle = index === data.trend.length - 1 ? '#08624c' : '#a8d4c5';
        ctx.fillRect(x, amount < 0 ? zero : zero - height, 105, height);
        text(shortNumber.format(amount), x, 357, '600 21px sans-serif', '#12352e', 162);
        text(`${Number(period.slice(5))}月`, x, 610, '21px sans-serif');
      });
    } else {
      text(active === 1 ? '區域' : '人員', 80, 165, '600 23px sans-serif');
      text('當月業績', 665, 165, '600 23px sans-serif');
      text('月成長率', 1010, 165, '600 23px sans-serif');
      const pageRows = rows.slice(page * pageSize, (page + 1) * pageSize);
      if (!pageRows.length) text('這個月沒有業績資料。', 80, 238, '25px sans-serif');
      pageRows.forEach((row, index) => {
        const y = 222 + index * 55;
        const rate = growth(row.amount, row.previous);
        text(active === 2 && row.role ? `${row.name}（${row.role}）` : row.name, 80, y, '600 26px sans-serif', '#12352e', 565);
        text(currency.format(row.amount), 665, y, '26px sans-serif', '#12352e', 335);
        text(rateLabel(rate), 1010, y, '600 26px sans-serif', rate < 0 ? '#a04435' : '#08624c', 175);
        ctx.fillStyle = '#d6e7df';
        ctx.fillRect(80, y + 15, 1100, 1);
      });
      text(`${active === 1 ? '全公司' : region?.name ?? '區域'}合計　${currency.format(active === 1 ? total : region?.amount ?? 0)}`,
        80, 625, '700 26px sans-serif');
    }
    text(`發票價合計（TWD）${pageCount > 1 ? ` · 第 ${page + 1}／${pageCount} 張` : ''}`, 80, 690, '19px sans-serif');
    pages.push({ url: canvas.toDataURL('image/png'), filename: `捷旭業務月報-${month}-${tabs[active]}${pageCount > 1 ? `-${page + 1}` : ''}.png` });
  }
  return pages;
}

export function bindOwnerReport(root, month, total, data, identityName) {
  let active = 0;
  let regionIndex = 0;
  const regions = ranked(data.regions);
  root.innerHTML = `<section class="owner-report" aria-label="老闆業務月報">
    <div class="owner-tabs" aria-label="月報分頁">${tabs.map((label, index) =>
      `<button type="button" data-owner-tab="${index}" aria-pressed="${index === 0}">${label}</button>`).join('')}</div>
    <div data-owner-panel></div>
    <button type="button" class="owner-download" data-owner-download>下載簡報圖（PNG）</button>
    <div data-owner-images></div>
  </section>`;
  const panel = root.querySelector('[data-owner-panel]');
  const images = root.querySelector('[data-owner-images]');
  const render = () => {
    const region = regions[regionIndex];
    if (active === 0) {
      panel.innerHTML = `<section class="owner-card"><h3>${Number(month.slice(5))} 月全公司業績</h3>
        <p class="owner-total">${currency.format(total)}</p><p class="owner-comparison">${comparison(data)}</p>
        <div class="owner-chart-title"><h3>近 6 個月業績</h3><span>單位：元</span></div>${trendChart(data.trend)}</section>`;
    } else if (active === 1) {
      panel.innerHTML = `<section class="owner-card"><h3>各區業績與成長率</h3>
        ${reportTable(regions, total, '全公司合計')}</section>`;
    } else {
      panel.innerHTML = `<section class="owner-card"><h3>區內人員業績與成長率</h3>
        ${regions.length ? `<label class="owner-region">選擇區域 <select>${regions.map(({ name }, index) =>
          `<option value="${index}"${index === regionIndex ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>` : ''}
        ${reportTable(ranked(region?.people ?? []), region?.amount ?? 0, `${region?.name ?? '區域'}合計`, true)}</section>`;
      panel.querySelector('select')?.addEventListener('change', (event) => {
        regionIndex = Number(event.target.value);
        images.replaceChildren();
        render();
        panel.querySelector('select')?.focus();
      });
    }
  };
  const buttons = [...root.querySelectorAll('[data-owner-tab]')];
  buttons.forEach((button, index) => button.addEventListener('click', () => {
    active = index;
    buttons.forEach((tab, position) => tab.setAttribute('aria-pressed', String(position === index)));
    images.replaceChildren();
    render();
  }));
  root.querySelector('[data-owner-download]').addEventListener('click', () => {
    try {
      const slides = reportSlide(data, month, active, regions[regionIndex], total, identityName);
      images.innerHTML = slides.map(({ url, filename }) =>
        `<section><img src="${url}" alt="業務月報簡報圖"><a href="${url}" download="${esc(filename)}">下載 PNG</a></section>`).join('');
    } catch {
      images.textContent = '暫時無法產生簡報圖，請稍後再試。';
    }
  });
  render();
}
