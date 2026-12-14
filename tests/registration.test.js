import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from '../server.js';
import { register } from '../shared/plan.js';
import { inspectDocument } from '../backend/usos.js';

const apiKey = 'fixture-local-key';
const readUrl = 'https://usosweb.wne.uw.edu.pl/kontroler.php?_action=katalog2%2Fprzedmioty%2FrejestracjaNaPrzedmiotCyklu&cdyd_kod=2026L&prz_kod=2400-TEST';

const group = (number, day = 0, full = false) => ({ number, day, full, start: '08:00', end: '09:30' });
const item = (groups, code = '2400-TEST') => ({
  code, type: 'Ćwiczenia', name: 'Test', groups,
  url: 'https://usosweb.wne.uw.edu.pl/kontroler.php?_action=test'
});

async function withApi(check, live, now) {
  const server = createServer({ live, apiKey, now });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const home = await fetch(origin + '/');
  const setCookie = home.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  const sessionCookie = setCookie.split(';')[0];
  const post = (body, headers = {}) => fetch(origin + '/api/registration', {
    method: 'POST', headers: { Origin: origin, Cookie: sessionCookie, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  try { await check(post, origin); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('POST symuluje wybór grupy zapasowej po zapełnieniu pierwszej', () => withApi(async post => {
  const response = await post({ mode: 'simulate', plan: [item([group(1, 0, true), group(2)])] });
  assert.equal(response.status, 200);
  const { results } = await response.json();
  assert.deepEqual(results[0].attempts, [
    { group: 1, outcome: 'full' }, { group: 2, outcome: 'registered' }
  ]);
}, () => assert.fail('Symulacja nie może wywołać USOS')));

test('API odrzuca złą metodę, obce pochodzenie, nieprawidłowy JSON i zły plan', () => withApi(async (post, origin) => {
  assert.equal((await fetch(origin + '/api/registration')).status, 405);
  assert.equal((await post({}, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await post({}, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post({ mode: 'simulate', plan: [] })).status, 400);
}));

test('API wymaga ciasteczka sesji także przy prawidłowym Origin i Host', () => withApi(async post => {
  const plan = [item([group(1)])];
  assert.equal((await post({ mode: 'live', plan, confirm: true }, { Cookie: '' })).status, 401);
  assert.equal((await post({ mode: 'inspect', plan }, { Cookie: 'wne_api=wrong' })).status, 401);
}, () => assert.fail('Nieautoryzowana operacja')));

test('Jednorazowa zgoda obowiązuje dla dokładnego planu i wygasa', async () => {
  let clock = 0;
  let calls = 0;
  await withApi(async post => {
    const plan = [item([group(1), group(2)])];
    const changed = [item([group(2), group(1)])];
    assert.equal((await post({ mode: 'live', plan, confirm: true })).status, 409);
    const bad = [{ ...plan[0], url: 'https://example.org/kontroler.php' }];
    assert.equal((await post({ mode: 'prepare', plan: bad })).status, 400);
    let { approval } = await (await post({ mode: 'prepare', plan })).json();
    assert.equal((await post({ mode: 'live', plan: changed, approval })).status, 409);
    assert.equal((await post({ mode: 'live', plan, approval })).status, 200);
    assert.equal((await post({ mode: 'live', plan, approval })).status, 409);
    ({ approval } = await (await post({ mode: 'prepare', plan })).json());
    clock = 120000;
    assert.equal((await post({ mode: 'live', plan, approval })).status, 409);
  }, async () => { calls++; return {}; }, () => clock);
  assert.equal(calls, 1);
});

test('Podgląd akceptuje tylko kartę odczytu wybranego przedmiotu', () => withApi(async post => {
  for (const url of [item([]).url, readUrl + '&_action=test', readUrl + '&unexpected=1',
    readUrl.replace('2400-TEST', '2400-OTHER'), readUrl.replace('usosweb.wne', 'example')]) {
    assert.equal((await post({ mode: 'inspect', plan: [{ ...item([group(1)]), url }] })).status, 400);
  }
  assert.equal((await post({ mode: 'inspect', plan: [{ ...item([group(1)]), url: readUrl }] })).status, 200);
}, async (_, mode) => { assert.equal(mode, 'inspect'); return {}; }));

test('Przeglądarka podglądu blokuje POST, inne cele oraz przekierowania bez wysyłania dalszych żądań', async () => {
  let fetched = 0;
  const request = (method, url) => ({ method: () => method, url: () => url, resourceType: () => 'document' });
  for (const req of [request('POST', readUrl), request('GET', readUrl + '&extra=1')]) {
    let blocked = false;
    await inspectDocument({ request: () => req, abort: async () => { blocked = true; },
      fetch: () => assert.fail('Niedozwolone żądanie') }, readUrl, '2400-TEST');
    assert.equal(blocked, true);
  }
  await inspectDocument({
    request: () => request('GET', readUrl),
    fetch: async options => {
      assert.equal(options.maxRedirects, 0);
      fetched++;
      return { status: () => 302, dispose: async () => {} };
    },
    fulfill: async response => { assert.equal(response.status, 403); }
  }, readUrl, '2400-TEST');
  assert.equal(fetched, 1);
});

test('grupa zapasowa kolidująca z innym pierwszym wyborem jest pomijana', async () => {
  const plan = [item([group(1), group(2, 1), group(3, 2)]), item([group(1, 1)], '2400-OTHER')];
  const result = await register(plan, async (current, choice) =>
    current.code === '2400-TEST' && choice.number === 1 ? 'full' : 'registered');
  assert.deepEqual(result.results[0].attempts.map(a => a.outcome), ['full', 'conflict', 'registered']);
});

test('niejednoznaczny wynik wstrzymuje całą rejestrację', async () => {
  let calls = 0;
  const result = await register([item([group(1), group(2)])], async () => { calls++; return 'unknown'; });
  assert.equal(calls, 1);
  assert.equal(result.stopped, true);
});
