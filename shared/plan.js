export const wne = 'https://usosweb.wne.uw.edu.pl';
export const days = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];

const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function readOnlyUrl(value, code) {
  let url;
  try { url = new URL(value); } catch { return false; }
  const params = url.searchParams;
  const allowed = new Set(['_action', 'prz_kod', 'cdyd_kod', 'callback']);
  return url.origin === wne && !url.username && !url.password && !url.hash
    && url.pathname === '/kontroler.php'
    && [...params.keys()].every(key => allowed.has(key) && params.getAll(key).length === 1)
    && params.get('_action') === 'katalog2/przedmioty/rejestracjaNaPrzedmiotCyklu'
    && params.get('prz_kod') === code && /^\d{4}(?:Z|L)?$/.test(params.get('cdyd_kod') ?? '')
    && (!params.has('callback') || /^g_[a-f0-9]+$/i.test(params.get('callback')));
}

export function validate(plan, mode = 'simulate') {
  if (!Array.isArray(plan) || !plan.length || plan.length > 40) throw Error('Dodaj od 1 do 40 pozycji.');
  const keys = new Set();
  for (const item of plan) {
    if (!item || typeof item.code !== 'string' || !/^2400-[^\s]{1,60}$/i.test(item.code)
        || typeof item.type !== 'string' || !item.type.trim() || typeof item.name !== 'string'
        || !item.name.trim() || !Array.isArray(item.groups) || !item.groups.length || item.groups.length > 20) {
      throw Error('Uzupełnij nazwę, kod WNE, typ zajęć i grupy.');
    }
    const key = item.code.toLowerCase() + '/' + item.type.trim().toLowerCase();
    if (keys.has(key)) throw Error('Ten przedmiot i typ zajęć występują dwukrotnie.');
    keys.add(key);
    if (mode === 'inspect' && !readOnlyUrl(item.url, item.code)) {
      throw Error('Podgląd wymaga adresu karty Szczegóły rejestracji dla tego przedmiotu w USOSweb WNE.');
    }
    if (mode === 'live' || mode === 'prepare') {
      let url;
      try { url = new URL(item.url); } catch { throw Error('Wklej adres ekranu zapisu dla ' + item.name + '.'); }
      if (typeof item.url !== 'string' || url.origin !== wne || url.username || url.password || url.pathname !== '/kontroler.php') {
        throw Error('Użyj adresu ekranu zapisu z USOSweb WNE.');
      }
    }
    const numbers = new Set();
    for (const g of item.groups) {
      if (!g || !Number.isInteger(g.number) || g.number < 1 || numbers.has(g.number)
          || !Number.isInteger(g.day) || !days[g.day] || !time.test(g.start) || !time.test(g.end) || g.start >= g.end) {
        throw Error('Sprawdź numery grup i godziny dla ' + item.name + '.');
      }
      numbers.add(g.number);
    }
  }
}

export function overlaps(a, b) {
  return [a, ...(a.extra ?? [])].some(left =>
    [b, ...(b.extra ?? [])].some(right =>
      left.day === right.day && left.start < right.end && right.start < left.end));
}

export async function register(plan, adapter) {
  const results = [];
  const reserved = plan.map(item => item.groups[0]);
  for (const [index, item] of plan.entries()) {
    const attempts = [];
    let status = 'unavailable';
    for (const group of item.groups) {
      const conflict = reserved.some((other, i) => i !== index && other && overlaps(group, other));
      const outcome = conflict ? 'conflict' : await adapter(item, group);
      attempts.push({ group: group.number, outcome });
      if (outcome === 'registered' || outcome === 'already') {
        reserved[index] = group;
        status = outcome;
        break;
      }
      if (!['full', 'conflict'].includes(outcome)) {
        results.push({ code: item.code, type: item.type, status: outcome, attempts });
        return { stopped: true, results };
      }
    }
    if (status === 'unavailable') reserved[index] = null;
    results.push({ code: item.code, type: item.type, status, attempts });
  }
  return { stopped: false, results };
}