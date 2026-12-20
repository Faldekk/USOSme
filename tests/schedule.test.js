import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schedule } from '../backend/schedule.js';

const code = '2400-TEST';
const html = '<div name-id="2400-TEST"><span slot="dialog-info"><a>Ćwiczenia, grupa 2</a>'
  + '<span slot="dialog-event">każdy poniedziałek 8:00–9:30</span></div>';

function runSchedule(...replies) {
  const calls = [];
  const result = schedule(code, '2026Z', {
    async fetchPage(url, options) {
      calls.push('GET');
      assert.equal(url.searchParams.get('prz_kod'), code);
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      assert.ok(replies.length, 'Unexpected extra attempt');
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply;
    },
    async wait(ms) { calls.push(ms); }
  });
  return { calls, result };
}

test('Ponawia odczyt po 503 i timeout, po czym zwraca grupę z godzinami', async () => {
  const { calls, result } = runSchedule(new Response(null, {status:503}),
    new DOMException('Test timeout', 'TimeoutError'), new Response(html));
  assert.deepEqual((await result).groups, [{ type: 'Ćwiczenia', number: 2, code,
    meetings: [{day:0, start:'08:00', end:'09:30'}] }]);
  assert.deepEqual(calls, ['GET', 2000, 'GET', 5000, 'GET']);
});

test('Respektuje Retry-After i kończy po trzech nieudanych próbach', async () => {
  const { calls, result } = runSchedule(new Response(null, {status:429, headers:{'Retry-After':'9'}}),
    new Response(null, {status:502}), new Response(null, {status:504}));
  await assert.rejects(result, /Spróbuj później/);
  assert.deepEqual(calls, ['GET', 9000, 'GET', 5000, 'GET']);
});

test('Nie ponawia błędu 404, pustego planu ani próby przed zbyt długim Retry-After', async () => {
  const missing = runSchedule(new Response(null, {status:404}));
  await assert.rejects(missing.result, /404/);
  assert.deepEqual(missing.calls, ['GET']);
  const empty = runSchedule(new Response('<html></html>'));
  assert.deepEqual((await empty.result).groups, []);
  assert.deepEqual(empty.calls, ['GET']);
  const limited = runSchedule(new Response(null, {status:429, headers:{'Retry-After':'60'}}));
  await assert.rejects(limited.result, /Spróbuj później/);
  assert.deepEqual(limited.calls, ['GET']);
});
