import { request, addFromProgram, groupRank } from './app.js';
import { days } from './plan.js';

const byId = id => document.getElementById(id);
const planner = byId('planner-tab');
const programs = byId('programs-tab');
const detail = byId('program-detail');
const programStatus = byId('program-status');
const cohort = byId('program-cohort');
const degree = byId('program-degree');
const choice = byId('program-choice');
let catalog;
let codes;
let schedules = {};
const semester = byId('semester');
const normalized = text => text.toLowerCase().replace(/[^\p{L}\d]/gu, '');

const search = byId('search');
function filterSubjects() {
  const query = normalized(search.value);
  let count = 0;
  for (const section of detail.querySelectorAll('section')) {
    for (const card of section.querySelectorAll('article')) {
      for (const row of card.querySelectorAll('li')) {
        const match = normalized(row.firstElementChild.textContent).includes(query)
          || [...row.querySelectorAll('input, option')].some(field => normalized(field.value).includes(query));
        row.hidden = !match;
        if (match) count++;
      }
      card.hidden = !!query && !card.querySelector('li:not([hidden])');
    }
    section.hidden = !!query && !section.querySelector('article:not([hidden])');
  }
  byId('search-status').textContent = query ? (count ? 'Pasujące pozycje: ' + count : 'Brak wyników. Zmień semestr lub nazwę.') : '';
}
search.oninput = filterSubjects;
document.addEventListener('planchange', () => {
  for (const button of detail.querySelectorAll('.group-add')) button.refreshRank();
});

function groupPicker(subject, term) {
  const panel = element('details', '');
  panel.className = 'group-picker';
  panel.append(element('summary', 'Wybierz grupę'));
  const input = document.createElement('input');
  input.placeholder = 'Kod 2400-…';
  input.setAttribute('aria-label', 'Kod USOS dla ' + subject.name);
  const options = document.createElement('datalist');
  options.id = 'codes-' + crypto.randomUUID();
  input.setAttribute('list', options.id);
  const matches = Object.entries(codes).filter(([,name]) => normalized(name) === normalized(subject.name));
  for (const [code,name] of matches) options.append(new Option(name, code));
  const program = catalog.find(entry => entry.id === choice.value);
  const weekend = /zaoczn/i.test(program.title);
  const candidates = matches.filter(([code]) => /^2400-Z[LM]/.test(code) === weekend);
  if (matches.length === 1) input.value = matches[0][0];
  else if (candidates.length === 1 && matches.some(([code]) => /^2400-Z[LM]/.test(code))) {
    input.value = candidates[0][0];
  }
  if (weekend && term === '2026L' && matches.some(([code]) => code === '2400-ZL1MI2')) {
    input.value = '2400-ZL1MI2';
  }
  const hint = element('small', matches.length > 1
    ? 'Sprawdź kod dla swojego trybu studiów. Dostępne kody: ' + matches.map(([code]) => code).join(', ')
    : matches.length ? 'Kod według nazwy w katalogu UW' : 'Wpisz kod przedmiotu WNE z USOSweb.');
  const button = element('button', 'Pobierz grupy · ' + term);
  const output = element('div', '');
  output.className = 'group-results';
  const feedback = element('p', '');
  feedback.className = 'picker-status';
  feedback.setAttribute('role', 'status');
  function showSaved() {
    const saved = schedules[term + ':' + input.value.trim()];
    output.replaceChildren();
    if (saved) display(saved);
  }
  input.oninput = () => { feedback.textContent = ''; showSaved(); };
  panel.addEventListener('toggle', () => {
    if (panel.open && !output.childNodes.length) showSaved();
  });
  button.onclick = async () => {
    const code = input.value.trim();
    if (!code) {
      feedback.classList.add('error');
      feedback.textContent = 'Wpisz kod przedmiotu, aby pobrać grupy.';
      input.focus();
      return;
    }
    button.disabled = input.disabled = true;
    const label = button.textContent;
    button.textContent = 'Pobieranie…';
    feedback.classList.remove('error');
    feedback.textContent = 'Pobieram grupy. Jeśli WNE jest przeciążone, planer ponowi odczyt.';
    try {
      const result = await request({mode:'schedule', code, term});
      if (result.groups.length || !output.querySelector('.group-option')) display(result);
      feedback.textContent = result.groups.length
        ? 'Liczba pobranych grup: ' + result.groups.length + '.'
        : output.querySelector('.group-option') ? 'Brak aktualnych terminów. Nadal wyświetlam zapisany plan.' : 'Brak aktualnych terminów.';
    } catch (error) {
      feedback.classList.add('error');
      feedback.textContent = error.message + (output.querySelector('.group-option') ? ' Nadal możesz wybrać zapisaną grupę.' : '');
    } finally {
      button.textContent = label;
      button.disabled = input.disabled = false;
    }
  };
  function display(result) {
      output.replaceChildren(element('p', result.groups.length
        ? 'Plan WNE bez informacji o wolnych miejscach. Kolejna grupa tego samego typu będzie zapasowa.'
        : 'Brak rozpoznanych terminów. Sprawdź kod i cykl w WNE.'));
      const pending = result.pending ?? schedules[term + ':' + input.value.trim()]?.pending;
      if (!result.groups.length && pending) {
        output.replaceChildren(element('p', 'WNE podaje grupy bez godzin. Odśwież plan po publikacji terminów.'));
        for (const info of pending) {
          output.append(Object.assign(element('a', info.label + ' ↗'), {href:info.url, target:'_blank', rel:'noreferrer'}), element('br',''));
        }
      }
      if (result.date) output.prepend(element('small', 'Pobrano z WNE · ' + result.date));
      output.append(Object.assign(element('a','Plan źródłowy WNE ↗'), {href:result.url, target:'_blank', rel:'noreferrer'}));
      for (const group of result.groups) {
        const times = group.meetings.map(m => days[m.day] + ' ' + m.start + '–' + m.end);
        const row = element('div', '');
        row.className = 'group-option';
        const description = element('div', '');
        const title = group.type + ' · gr. ' + group.number;
        const status = element('small', '');
        status.className = 'group-feedback';
        status.setAttribute('role', 'status');
        description.append(element('strong', title),
          element('small', times.join(', ') + (group.irregular ? ' · nieregularnie' : '')), status);
        const add = element('button', '+ Dodaj');
        add.className = 'group-add';
        add.setAttribute('aria-label', 'Dodaj do planu: ' + title);
        add.refreshRank = () => {
          const rank = groupRank(term, group);
          add.disabled = rank >= 0;
          add.textContent = rank < 0 ? '+ Dodaj' : rank === 0 ? '✓ Pierwszy wybór' : '✓ Zapasowa ' + rank;
          add.setAttribute('aria-label', (rank < 0 ? 'Dodaj do planu' : add.textContent) + ': ' + title);
          status.textContent = '';
        };
        add.refreshRank();
        add.onclick = () => { status.textContent = addFromProgram(subject.name, term, group); };
        row.append(description, add);
        output.append(row);
      }
  }
  if (subject.code) input.value = subject.code;
  const saved = schedules[term + ':' + input.value];
  if (saved) {
    panel.querySelector('summary').textContent = saved.groups.length
      ? 'Wybierz grupę (' + saved.groups.length + ')' : 'Grupy bez terminów';
    button.textContent = 'Odśwież z WNE · ' + term;
  }
  const body = element('div', '');
  body.className = 'picker-body';
  const controls = element('div', '');
  controls.className = 'picker-controls';
  const label = element('label', 'Kod przedmiotu');
  label.append(input);
  controls.append(label, options, button);
  body.append(controls, hint, feedback, output);
  panel.append(body);
  return panel;
}

const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
function showPrograms(active) {
  planner.setAttribute('aria-pressed', String(!active));
  programs.setAttribute('aria-pressed', String(active));
  byId('planner').hidden = active;
  byId('programs').hidden = !active;
}

function render() {
  const program = catalog.find(entry => entry.id === choice.value);
  detail.replaceChildren();
  byId('search-status').textContent = '';
  if (!program) {
    detail.append(element('p', 'Brak programu dla wybranego rocznika i stopnia.'));
    return;
  }
  const links = element('div', '');
  links.className = 'program-links';
  links.append(Object.assign(element('a', 'Pobierz PDF'), { href: '/programy/' + program.id + '.pdf' }));
  links.append(Object.assign(element('a', 'Dokument źródłowy'), { href: program.source, target: '_blank', rel: 'noreferrer' }));
  detail.append(links);
  const savedPlans = element('details', '');
  savedPlans.append(element('summary', 'Pozostałe plany WNE · 2026/27'));
  const list = element('div', '');
  list.className = 'semesters saved-plans';
  for (const term of ['2026Z', '2026L', '2026']) {
    const column = element('article', '');
    column.append(element('h3', ({2026:'Roczny', '2026Z':'Zimowy', '2026L':'Letni'})[term]));
    for (const key of Object.keys(schedules).sort((a,b) =>
      codes[a.split(':')[1]].localeCompare(codes[b.split(':')[1]], 'pl'))) {
      const [cycle,code] = key.split(':');
      if (cycle !== term) continue;
      column.append(element('strong', codes[code]), groupPicker({name:codes[code],code}, term));
    }
    list.append(column);
  }
  savedPlans.append(list);
  detail.append(savedPlans);
  if (program.note) detail.append(element('p', program.note));
  const semesters = program.semesters ?? [];
  function subjectsList(subjects, term) {
    const list = element('ul', '');
    for (const subject of subjects) {
      const row = element('li', '');
      row.append(element('span', subject.name));
      const values = [subject.hours != null && subject.hours + ' godz.', subject.ects != null && subject.ects + ' ECTS'];
      row.append(element('span', values.filter(Boolean).join(' · ')));
      if (term && /history of economic thought.*demography/i.test(subject.name)) {
        for (const code of ['2400-FIM1HE','2400-FIM1HOG','2400-FIM1DEM']) {
          const picker = groupPicker({code, name:codes[code]}, term.slice(0,4));
          picker.querySelector('summary').prepend(codes[code] + ' · ');
          row.append(picker);
        }
      } else if (term) {
        const name = subject.name.replace(/^Wprowadzeni do /, 'Wprowadzenie do ');
        row.append(groupPicker({...subject, name}, term));
      }
      list.append(row);
    }
    return list;
  }
  for (let index = 0; index < semesters.length; index += 2) {
    if (semester.value && Math.floor((Number(semester.value)-1)/2) !== index/2) continue;
    const year = element('section', '');
    year.append(element('h2', 'Rok ' + (index / 2 + 1)));
    const columns = element('div', '');
    columns.className = 'semesters';
    for (const [offset, subjects] of semesters.slice(index, index + 2).entries()) {
      const number = index + offset + 1;
      if (semester.value && Number(semester.value) !== number) continue;
      const term = (Number(program.cohort.slice(0,4)) + index/2) + (offset ? 'L' : 'Z');
      const card = element('article', '');
      card.append(element('h3', 'Semestr ' + (index + offset + 1)));
      if (!subjects.length) card.append(element('p', 'Brak odczytanych pozycji. Sprawdź PDF.'));
      card.append(subjectsList(subjects, term));
      columns.append(card);
    }
    const yearSubjects = program.years?.[index / 2] ?? [];
    if (yearSubjects.length) {
      const annual = element('article', '');
      annual.append(element('h3', 'Przypisane do roku'), subjectsList(yearSubjects));
      annual.className = 'annual-program';
      columns.append(annual);
    }
    year.append(columns);
    detail.append(year);
  }
  filterSubjects();
}

function filter() {
  semester.replaceChildren(new Option('Wszystkie', ''));
  for (let i=1; i <= (degree.value === '1' ? 6 : 4); i++) {
    semester.add(new Option('Rok ' + Math.ceil(i/2) + ' · semestr ' + i, i));
  }
  semester.onchange = render;
  const selected = catalog.filter(entry => entry.cohort === cohort.value && entry.degree === Number(degree.value));
  choice.replaceChildren(...selected.sort((a, b) => a.title.localeCompare(b.title, 'pl'))
    .map(entry => new Option(entry.title, entry.id)));
  render();
}

planner.onclick = () => showPrograms(false);
programs.onclick = async () => {
  showPrograms(true);
  if (catalog) return;
  programStatus.textContent = 'Wczytuję programy…';
  try {
    const response = await fetch('/programy.json');
    if (!response.ok) throw Error();
    [codes, schedules] = await Promise.all(['/courses.json','/schedules.json'].map(async url => (await fetch(url)).json()));
    catalog = await response.json();
    cohort.replaceChildren(...[...new Set(catalog.map(entry => entry.cohort))]
      .sort().reverse().map(year => new Option(year, year)));
    cohort.onchange = degree.onchange = filter;
    choice.onchange = render;
    filter();
    programStatus.textContent = '';
  } catch {
    catalog = undefined;
    programStatus.textContent = 'Nie udało się wczytać programów studiów. Kliknij kartę ponownie, aby spróbować jeszcze raz.';
  }
};