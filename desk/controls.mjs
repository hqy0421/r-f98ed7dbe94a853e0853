import { defaults, normalizeSettings, readQuery, routes, settingsQuery, spreads } from '../plan/settings.mjs';
import { element, options } from './dom.mjs';

function field(label, input) {
  const wrapper = element('label', 'field');
  wrapper.append(element('span', 'field-name', label), input);
  return wrapper;
}

function choice(label, entries, selected) {
  const input = element('select');
  options(input, entries, selected);
  return { wrapper: field(label, input), input };
}

export class Controls {
  #fields = new Map();

  constructor(host, catalog, submit, change) {
    const initial = readQuery(location.search);
    const form = element('form', 'settings');
    const selection = (name, label, entries) => {
      const { input, wrapper } = choice(label, entries, initial[name]);
      input.name = name;
      this.#fields.set(name, input);
      form.append(wrapper);
    };
    selection('spread', '版式', Object.entries(spreads));
    selection('lead', '主图', Array.from(catalog.values(), asset => [asset.id, asset.name]));
    selection('line', '供图线路', Object.entries(routes));
    selection('parallel', '并行解码位', [[1, '1 个'], [2, '2 个'], [3, '3 个']]);
    selection('capacity', '解码容量', [[1, '1 MiB'], [2, '2 MiB'], [4, '4 MiB'], [8, '8 MiB']]);
    const width = element('input');
    width.type = 'number';
    width.name = 'width';
    width.min = '256';
    width.max = '880';
    width.step = '1';
    width.value = String(initial.width);
    this.#fields.set('width', width);
    form.append(field('版宽 / CSS px', width));
    this.start = element('button', 'primary', '开始打样');
    this.start.type = 'submit';
    this.stop = element('button', 'quiet', '停止');
    this.stop.type = 'button';
    this.stop.disabled = true;
    const actions = element('div', 'actions');
    actions.append(this.start, this.stop);
    form.append(actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const settings = this.value();
      this.#remember(settings);
      submit(settings);
    });
    form.addEventListener('change', () => change(this.value()));
    this.change = change;
    host.replaceChildren(form);
  }

  value() {
    const raw = {};
    for (const [key, input] of this.#fields) raw[key] = input.value;
    return normalizeSettings(raw);
  }

  #remember(settings) {
    const url = new URL(location.href);
    url.search = settingsQuery(settings);
    history.replaceState(null, '', url);
  }

  setBusy(value) {
    this.stop.disabled = !value;
    this.start.textContent = value ? '重新打样' : '开始打样';
  }

  restore(source) {
    const settings = normalizeSettings(source || defaults);
    for (const [key, input] of this.#fields) {
      input.value = String(settings[key]);
    }
    this.#remember(settings);
    this.change(settings);
  }
}

export function watchWidth(host, label, change) {
  const update = () => {
    const available = Math.floor(host.getBoundingClientRect().width);
    const dpr = Number(window.devicePixelRatio.toFixed(2));
    label.textContent = '可用 ' + available + ' CSS px · DPR ' + dpr;
    change();
  };
  const observer = new ResizeObserver(update);
  observer.observe(host);
  update();
  return observer;
}
