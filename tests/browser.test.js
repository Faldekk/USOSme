import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from '../server.js';
import { register } from '../shared/plan.js';
import { registerGroup } from '../backend/usos.js';

test('Edge: edycja planu i symulacja oraz odczyt potwierdzenia na makiecie WNE', async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const server = createServer();
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    assert.equal(new URL(page.url()).hash, '');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('wne-api-key')), null);
    await page.getByRole('button', { name: 'Dodaj zajęcia' }).click();
    await page.getByLabel('Nazwa', { exact: true }).fill('Mikroekonomia');
    await page.getByLabel('Kod WNE').fill('2400-FIXTURE');
    await page.getByLabel('Typ zajęć').fill('Ćwiczenia');
    await page.getByLabel('Pełna w symulacji').check();
    await page.getByRole('button', { name: 'Grupa zapasowa' }).click();
    await page.getByRole('button', { name: 'Symuluj zapis' }).click();
    await page.getByText('gr. 1 — pełna, gr. 2 — wybrana', { exact: false }).waitFor();
    await page.reload();
    assert.equal(await page.getByLabel('Nazwa', { exact: true }).inputValue(), 'Mikroekonomia');

    await page.getByRole('button', { name: 'Programy studiów' }).click();
    await page.getByRole('heading', { name: 'Semestr 6', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Rok 3', exact: true }).count(), 1);
    await page.selectOption('#semester', '2');
    const macro = page.locator('#program-detail li').filter({ hasText: 'Makroekonomia I' }).first();
    await macro.locator('summary').click();
    assert.equal(await macro.locator('input').inputValue(), '2400-L1PPMA1');
    assert.equal(await page.locator('#program-detail section .semesters article').count(), 1);
    const micro = page.locator('#program-detail li').filter({hasText:'Mikroekonomia II'}).first();
    await micro.locator('summary').click();
    await micro.getByRole('button', { name: /^Dodaj do planu:/ }).first().click();
    assert.match(await micro.innerText(), /Dodano do planu/);
    await page.locator('.saved-plans').locator('..').locator('summary').first().click();
    const saved = page.locator('.saved-plans');
    assert.equal(await saved.getByText('Roczny', {exact:true}).count(), 1);
    await saved.getByText('Grupy bez terminów').first().click();
    await saved.getByText('Ćwiczenia 1, 2, 3').first().waitFor();
    const pdfLink = await page.getByRole('link', { name: 'Pobierz PDF' }).getAttribute('href');
    const pdf = await page.request.get(new URL(pdfLink, page.url()).href);
    assert.equal(pdf.status(), 200);
    assert.equal((await pdf.body()).subarray(0, 5).toString(), '%PDF-');
    await page.getByLabel('Stopień', { exact: true }).selectOption('2');
    await page.getByRole('heading', { name: 'Semestr 4', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Semestr 6', exact: true }).count(), 0);

    const url = 'https://usosweb.wne.uw.edu.pl/kontroler.php?_action=fixture';
    await page.route(url, route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><h1>Mikroekonomia [2400-FIXTURE]</h1><table>
        <tr><th colspan="4">Ćwiczenia</th></tr>
        <tr><th>Grupa</th><th>Zapisanych</th><th>Limit górny</th><th>Akcja</th></tr>
        <tr><td>1</td><td>20</td><td>20</td><td>Brak miejsc</td></tr>
        <tr><td>2</td><td>18</td><td>20</td><td>
        <button onclick="this.parentNode.textContent='TWOJA GRUPA'">Zarejestruj</button>
        </td></tr></table>`
    }));
    const item = { code: '2400-FIXTURE', type: 'Ćwiczenia', url, groups: [{ number: 1 }, { number: 2 }] };
    const result = await register([item], (course, group) => registerGroup(page, course, group));
    assert.deepEqual(result.results[0].attempts, [
      { group: 1, outcome: 'full' }, { group: 2, outcome: 'registered' }
    ]);
  } finally {
    await browser.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});