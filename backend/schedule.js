import { setTimeout as delay } from 'node:timers/promises';
import { wne } from '../shared/plan.js';

const weekdays = ['poniedziałek','wtorek','środa','czwartek','piątek','sobota','niedziela'];
export function parseSchedule(html, code) {
  const groups = new Map();
  for (const block of html.split(/<span slot="dialog-info">/).slice(1)) {
    const group = block.match(/>([^<>]+), grupa (\d+)<\/a>/i);
    const event = block.match(/slot="dialog-event">([^<]+)/)?.[1];
    if (!group || !event) continue;
    const day = weekdays.findIndex(name => event.toLowerCase().includes(name));
    const time = event.match(/(\d{1,2}:\d\d)\s*[-–]\s*(\d{1,2}:\d\d)/);
    if (day < 0 || !time) continue;
    const key = group[0];
    const current = groups.get(key) ?? { type: group[1], number: Number(group[2]), meetings: [], code };
    const start = time[1].padStart(5,'0');
    const end = time[2].padStart(5,'0');
    if (!current.meetings.some(m => m.day === day && m.start === start && m.end === end)) {
      current.meetings.push({day, start, end});
    }
    if (!event.startsWith('każd')) current.irregular = true;
    groups.set(key, current);
  }
  return [...groups.values()].sort((a,b) => a.type.localeCompare(b.type,'pl') || a.number-b.number);
}

const retryDelays = [2000, 5000];
const retryStatuses = new Set([408, 429, 502, 503, 504]);

function retryAfter(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
}

async function fetchSchedule(url, fetchPage, wait) {
  for (let attempt = 0; ; attempt++) {
    let delayMs = retryDelays[attempt];
    try {
      const response = await fetchPage(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (response.ok) return await response.text();
      await response.body?.cancel().catch(() => {});
      if (!retryStatuses.has(response.status)) {
        throw Error('Nie udało się pobrać planu WNE. Kod HTTP: ' + response.status + '.');
      }
      delayMs = Math.max(delayMs ?? 0, retryAfter(response.headers.get('Retry-After')));
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
    if (attempt === retryDelays.length || delayMs > 30000) {
      throw Error('USOSweb WNE chwilowo nie odpowiada lub ogranicza pobieranie. Spróbuj później.');
    }
    await wait(delayMs);
  }
}

export async function schedule(code, term, { fetchPage = fetch, wait = delay } = {}) {
  if (typeof code !== 'string' || !/^2400-[\w().+-]{1,60}$/.test(code)
      || typeof term !== 'string' || !/^20\d\d[ZL]?$/.test(term)) throw Error('Sprawdź kod przedmiotu i cykl.');
  const url = new URL('/kontroler.php', wne);
  url.search = new URLSearchParams({
    _action: 'katalog2/przedmioty/pokazPlanZajecPrzedmiotu',
    prz_kod: code, cdyd_kod: term, plan_division: 'semester'
  });
  const html = await fetchSchedule(url, fetchPage, wait);
  if (!html.includes('name-id="' + code + '"')) return {groups:[], url};
  return {groups:parseSchedule(html, code), url};
}