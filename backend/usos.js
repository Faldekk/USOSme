import { chromium } from 'playwright-core';
import { readOnlyUrl, register, wne } from '../shared/plan.js';

const normalize = value => value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('pl');
const number = value => /^\d+$/.test(value) ? Number(value) : NaN;

async function groupRows(page, type) {
  const tables = await page.locator('table').all();
  const matches = [];
  for (const table of tables) {
    const rows = await table.locator(':scope > tbody > tr, :scope > thead > tr, :scope > tr').all();
    let section = '';
    let columns = [];
    for (const row of rows) {
      const cells = (await row.locator(':scope > th, :scope > td').allTextContents()).map(normalize);
      if (cells.length === 1 && cells[0]) {
        section = cells[0];
        columns = [];
      }
      if (cells.includes('grupa') && cells.includes('zapisanych') && cells.includes('limit górny')) columns = cells;
      if (section !== normalize(type) || !columns.length) continue;
      const group = number(cells[columns.indexOf('grupa')] ?? '');
      if (Number.isNaN(group)) continue;
      matches.push({
        row, group,
        enrolled: number(cells[columns.indexOf('zapisanych')] ?? ''),
        limit: number(cells[columns.indexOf('limit górny')] ?? ''),
        own: cells.some(value => value === 'twoja grupa')
      });
    }
  }
  return matches;
}

export async function registerGroup(page, item, group) {
  await page.goto(item.url, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).origin !== wne) return 'login_required';
  const heading = normalize(await page.locator('body').innerText());
  if (!heading.includes('[' + normalize(item.code) + ']') || heading.includes('zgłoś chęć wymiany')) return 'unknown';
  const rows = await groupRows(page, item.type);
  if (rows.some(row => row.own)) return rows.some(row => row.own && row.group === group.number)
    ? 'already' : 'different_group';
  const targets = rows.filter(row => row.group === group.number);
  if (targets.length !== 1) return 'unknown';
  const target = targets[0];
  const action = target.row.getByRole('button', { name: /^(zapisz się|zarejestruj się|zarejestruj)$/i })
    .or(target.row.getByRole('link', { name: /^(zapisz się|zarejestruj się|zarejestruj)$/i }));
  if (await action.count() === 0 && target.limit > 0 && target.enrolled >= target.limit) return 'full';
  if (await action.count() !== 1 || !(await action.isEnabled())) return 'unknown';
  await action.click({ timeout: 5000 });
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 350));
    if (new URL(page.url()).origin !== wne) return 'unknown';
    const current = (await groupRows(page, item.type)).find(row => row.group === group.number);
    if (current?.own) return 'registered';
    const message = normalize((await page.getByRole('alert').allTextContents()).join(' '));
    if (/brak (wolnych )?miejsc|grupa jest pełna|przekroczono limit miejsc/.test(message)) return 'full';
  }
  return 'unknown';
}

// Use a single GET with redirects disabled. The inspected HTML cannot run scripts
// or load frames, and every other browser request in this page is blocked.
export async function inspectDocument(route, url, code) {
  const request = route.request();
  if (request.method() !== 'GET' || request.resourceType() !== 'document'
      || request.url() !== url || !readOnlyUrl(request.url(), code)) {
    await route.abort();
    return;
  }
  const response = await route.fetch({ maxRedirects: 0, timeout: 15000 });
  try {
    if (response.status() >= 300 && response.status() < 400) {
      await route.fulfill({ status: 403, contentType: 'text/plain', body: 'Podgląd zablokował przekierowanie.' });
      return;
    }
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': "default-src 'none'; form-action 'none'; sandbox" }
    });
  } finally {
    await response.dispose();
  }
}

async function inspectPage(browser, item) {
  const page = await browser.newPage();
  const url = new URL(item.url).href;
  const handler = route => inspectDocument(route, url, item.code);
  await page.route('**/*', handler);
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (!response?.ok()) throw Error('USOSweb nie udostępnił karty do odczytu. Sprawdź logowanie i adres.');
    const content = normalize(await page.locator('body').innerText());
    return content.includes(normalize(item.code)) ? await groupRows(page, item.type) : [];
  } finally {
    await page.close().catch(() => {});
  }
}

let context;
export async function run(plan, mode = "live") {
  if (!context) {
    context = await chromium.launchPersistentContext('.edge-profile', {
      channel: 'msedge', headless: false, serviceWorkers: 'block', timeout: 15000
    });
    context.on('close', () => { context = undefined; });
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto(wne);
    return { stopped: true, results: [], login: true };
  }
  const browser = context;
  if (mode === 'inspect') {
      const results = [];
      for (const item of plan) {
        const rows = await inspectPage(browser, item);
        const groups = item.groups.map(group => {
          const matching = rows.filter(row => row.group === group.number);
          if (matching.length !== 1) return { number: group.number, status: 'unknown' };
          const { enrolled, limit, own } = matching[0];
          const known = Number.isFinite(enrolled) && limit > 0;
          return { number: group.number, enrolled, limit, status: own ? 'already' :
            !known ? 'unknown' : enrolled >= limit ? 'full' : 'places' };
        });
        results.push({ code: item.code, type: item.type, groups });
      }
      return { results, inspected: true };
  }
  const page = await browser.newPage();
  try {
    return await register(plan, async (item, group) => {
      try {
        return await registerGroup(page, item, group);
      } catch {
        return 'unknown';
      }
    });
  } finally {
    await page.close().catch(() => {});
  }
}