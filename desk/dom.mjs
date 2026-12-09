export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function makeTable(headers, rows, numeric = []) {
  const container = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = table.createTHead().insertRow();
  for (const [index, name] of headers.entries()) {
    const th = element('th', numeric.includes(index) ? 'num' : '', name);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const data of rows) {
    const row = body.insertRow();
    for (const [index, value] of data.entries()) {
      const cell = row.insertCell();
      if (numeric.includes(index)) cell.className = 'num';
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  container.append(table);
  return container;
}

export function options(select, entries, value) {
  select.replaceChildren();
  for (const [key, label] of entries) {
    const option = element('option', '', label);
    option.value = String(key);
    select.append(option);
  }
  select.value = String(value);
}

const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const integers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

export function ms(value) {
  return Number.isFinite(value) ? decimal.format(value) + ' ms' : '—';
}

export function integer(value) {
  return Number.isFinite(value) ? integers.format(value) : '—';
}

export function size(value) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1024) return integer(value) + ' B';
  if (Math.abs(value) < 1024 * 1024) return decimal.format(value / 1024) + ' KiB';
  return decimal.format(value / (1024 * 1024)) + ' MiB';
}

export function card(label, value, note) {
  const section = element('div', 'metric');
  const number = element('strong', 'metric-value', value);
  section.append(element('span', 'metric-label', label), number);
  if (note) section.append(element('small', 'metric-note', note));
  return section;
}

export function expandable(label, body, expanded = false) {
  const details = element('details', 'breakdown');
  const summary = element('summary', '', label);
  details.open = expanded;
  details.append(summary, body);
  return details;
}

export function badge(value, tone) {
  return element('span', 'badge ' + tone, value);
}
