import { days, overlaps } from './plan.js';

const el = selector => document.querySelector(selector);
const clone = id => el(id).content.firstElementChild.cloneNode(true);
const node = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const newGroup = number => ({ number, day: 0, start: '08:00', end: '09:30', full: false });
const fresh = () => ({ name: '', code: '', type: '', url: '', groups: [newGroup(1)] });
const storageKey = 'wne-plan-v1';
const fragment = location.hash.slice(1);
if (/^[\w-]{43}$/.test(fragment)) {
  sessionStorage.setItem('wne-api-key', fragment);
  history.replaceState(null, '', location.pathname);
}
const apiKey = sessionStorage.getItem('wne-api-key');

export async function request(payload) {
  if (!apiKey) throw Error('Otwórz aktualny adres planera podany w terminalu.');
  const response = await fetch('/api/registration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
let plan;
try { plan = JSON.parse(localStorage.getItem(storageKey)) ?? []; } catch { plan = []; }

function calendar() {
  const primary = plan.filter(item => item.name).flatMap(item => {
    const group = item.groups[0];
    return [group, ...(group.extra ?? [])].map(slot => ({...slot, number: group.number, name: item.name}));
  });
  el('#week').replaceChildren(...days.map((day, index) => {
    const column = node('div', '');
    column.className = 'day';
    column.append(node('strong', day));
    const events = primary.filter(group => group.day === index).sort((a, b) => a.start.localeCompare(b.start));
    for (const group of events) {
      const conflict = events.some(other => other !== group && overlaps(other, group));
      const event = node('div', group.start + '–' + group.end + ' · ' + group.name + ' · gr. ' + group.number + (conflict ? ' · Kolizja' : ''));
      event.className = 'event' + (conflict ? ' conflict' : '');
      column.append(event);
    }
    return column;
  }));
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify(plan));
  calendar();
}

function bind(container, data) {
  for (const input of container.querySelectorAll('[data-field]')) {
    const key = input.dataset.field;
    if (input.type === 'checkbox') input.checked = data[key];
    else input.value = data[key];
    input.addEventListener('input', () => {
      data[key] = input.type === 'checkbox' ? input.checked :
        ['day', 'number'].includes(key) ? Number(input.value) : input.value;
      save();
    });
  }
}

function render() {
  el('#courses').replaceChildren(...plan.map((item, index) => {
    const card = clone('#course-template');
    bind(card, item);
    card.querySelector('.remove').onclick = () => { plan.splice(index, 1); render(); };
    card.querySelector('.add-group').onclick = () => {
      item.groups.push(newGroup(Math.max(...item.groups.map(group => group.number)) + 1));
      render();
    };
    for (const [rank, group] of item.groups.entries()) {
      const row = clone('#group-template');
      row.querySelector('.priority').textContent = rank ? 'Zapasowa ' + rank : 'Pierwszy wybór';
      const select = row.querySelector('select');
      for (const [dayIndex, day] of days.entries()) select.add(new Option(day, dayIndex));
      bind(row, group);
      for (const slot of group.extra ?? []) {
        row.append(node('p', 'Dodatkowy termin: ' + days[slot.day] + ' ' + slot.start + '–' + slot.end));
      }
      if (group.irregular) row.append(node('p', 'Nieregularny termin. Sprawdź daty w WNE.'));
      const up = row.querySelector('.up');
      up.disabled = rank === 0;
      up.onclick = () => { item.groups.splice(rank - 1, 2, group, item.groups[rank - 1]); render(); };
      const remove = row.querySelector('.remove');
      remove.disabled = item.groups.length === 1;
      remove.onclick = () => { item.groups.splice(rank, 1); render(); };
      card.querySelector('.groups').append(row);
    }
    return card;
  }));
  if (!plan.length) el('#courses').append(node('p', 'Dodaj pierwszy przedmiot, aby zacząć układać plan.'));
  save();
}

export function addFromProgram(name, term, group) {
  let item = plan.find(entry => entry.code === group.code && entry.type === group.type);
  if (item && item.term !== term) return 'Ten typ zajęć jest już w planie. Sprawdź jego cykl.';
  if (item?.groups.some(choice => choice.number === group.number)) return 'Grupa jest już w planie.';
  if (!item) {
    item = { name, code: group.code, type: group.type, term, url: '', groups: [] };
    plan.push(item);
  }
  const [first, ...extra] = group.meetings;
  item.groups.push({...first, extra, irregular: group.irregular, number: group.number, full: false});
  render();
  return item.groups.length === 1 ? 'Dodano do planu.' : 'Dodano jako grupę zapasową.';
}

const labels = {
  registered: 'wybrana', already: 'już zapisana', unavailable: 'brak pasującej grupy',
  full: 'pełna', conflict: 'kolizja', unknown: 'wynik niepotwierdzony',
  login_required: 'potrzebne logowanie', different_group: 'zapisano wcześniej do innej grupy'
};

async function execute(mode) {
  const snapshot = structuredClone(plan);
  const output = el('#result');
  output.textContent = 'Sprawdzam plan…';
  el('#inspect').disabled = el('#live').disabled = el('#simulate').disabled = true;
  try {
    let approval;
    if (mode === 'live') {
      ({ approval } = await request({ plan: snapshot, mode: 'prepare' }));
      if (JSON.stringify(snapshot) !== JSON.stringify(plan)) throw Error('Plan zmienił się. Sprawdź go ponownie.');
      const summary = snapshot.map(item =>
        item.code + ' · ' + item.type + ' · ' + item.groups.map(group => 'gr. ' + group.number).join(' → ')
      ).join('\n');
      if (!confirm('Wykonać zapisy dla tego planu?\n\n' + summary)) {
        output.textContent = 'Anulowano zapis.';
        return;
      }
    }
    const data = await request({ plan: snapshot, mode, approval });
    if (data.login) {
      output.textContent = 'Zaloguj się w otwartym oknie Edge, a potem ponownie wybierz tę samą akcję.';
      return;
    }
    if (data.inspected) {
      output.textContent = 'Odczyt grup z WNE';
      const list = node('ul', '');
      for (const result of data.results) {
        for (const group of result.groups) {
          const status = group.status === 'places' ? 'wolne miejsca według limitu' : labels[group.status];
          const counts = Number.isFinite(group.enrolled) && group.limit > 0
            ? ' (' + group.enrolled + '/' + group.limit + ')' : '';
          list.append(node('li', result.code + ' · ' + result.type + ' · gr. ' + group.number + ' — ' + status + counts));
        }
      }
      output.append(list);
      return;
    }
    output.textContent = mode === 'simulate' ? 'Wynik symulacji' : data.stopped ? 'Zapis wstrzymany' : 'Wynik zapisu';
    const list = node('ul', '');
    for (const result of data.results) {
      list.append(node('li', result.code + ' · ' + result.type + ' · ' + labels[result.status] + '. ' +
        result.attempts.map(attempt => 'gr. ' + attempt.group + ' — ' + labels[attempt.outcome]).join(', ')));
    }
    output.append(list);
  } catch (error) {
    output.textContent = error.message;
  } finally {
    el('#inspect').disabled = el('#live').disabled = el('#simulate').disabled = false;
  }
}

el('#add').onclick = () => { plan.push(fresh()); render(); el('#courses article:last-child input')?.focus(); };
el('#inspect').onclick = () => execute('inspect');
el('#simulate').onclick = () => execute('simulate');
el('#live').onclick = () => execute('live');
render();