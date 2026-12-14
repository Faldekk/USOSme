import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { register, validate } from './shared/plan.js';

import { schedule } from './backend/schedule.js';

const assets = new Map([
  ['/schedules.json', ['data/schedules.json', 'application/json']],
  ['/courses.json', ['data/courses.json', 'application/json']],
  ['/', ['web/index.html', 'text/html']],
  ['/style.css', ['web/style.css', 'text/css']],
  ['/app.js', ['web/app.js', 'text/javascript']],
  ['/plan.js', ['shared/plan.js', 'text/javascript']],
  ['/programy.js', ['web/programy.js', 'text/javascript']],
  ['/programy.json', ['data/programy/catalog.json', 'application/json']]
]);

const secret = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest();
export function createServer({ live, apiKey = secret(), now = Date.now } = {}) {
  const credential = digest(apiKey);
  let approval;
  let busy = false;
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (req.method === 'GET' && assets.has(req.url)) {
      const [file, type] = assets.get(req.url);
      let content;
      try { content = await readFile(new URL(file, import.meta.url)); }
      catch { return json(404, { error: 'Nie znaleziono zasobu.' }); }
      if (req.url === '/') res.setHeader('Set-Cookie', 'wne_api=' + apiKey + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200');
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(content);
    }
    const program = /^\/programy\/(\d{1,8})\.pdf$/.exec(req.url);
    if (req.method === 'GET' && program) {
      let pdf;
      try { pdf = await readFile(new URL('data/programy/' + program[1] + '.pdf', import.meta.url)); }
      catch { return json(404, { error: 'Nie znaleziono programu.' }); }
      return res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="WNE-' + program[1] + '.pdf"',
        'X-Content-Type-Options': 'nosniff'
      }).end(pdf);
    }
    if (req.url !== '/api/registration') return json(404, { error: 'Nie znaleziono zasobu.' });
    if (req.method !== 'POST') return json(405, { error: 'Użyj POST.' });
    const origin = 'http://127.0.0.1:' + req.socket.localPort;
    if (req.headers.origin !== origin || req.headers.host !== new URL(origin).host) return json(403, { error: 'Otwórz lokalny planer.' });
    const session = req.headers.cookie?.split(';').map(value => value.trim())
      .find(value => value.startsWith('wne_api='))?.slice('wne_api='.length) ?? '';
    if (!timingSafeEqual(credential, digest(session))) {
      return json(401, { error: 'Odśwież stronę planera, aby rozpocząć sesję.' });
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return json(415, { error: 'Wymagany JSON.' });
    let payload;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 64000) return json(413, { error: 'Plan jest zbyt duży.' });
      }
      payload = JSON.parse(body);
      if (payload.mode === 'schedule') {
        return json(200, await schedule(payload.code, payload.term));
      }
      if (!['simulate', 'inspect', 'prepare', 'live'].includes(payload.mode)) throw Error('Wybierz tryb.');
      validate(payload.plan, payload.mode);
    } catch (error) {
      return json(400, { error: error.message });
    }
    if (payload.mode === 'simulate') {
      return json(200, await register(payload.plan, async (_, group) => group.full ? 'full' : 'registered'));
    }
    if (busy) return json(409, { error: 'Trwa już operacja w USOSweb.' });
    if (payload.mode === 'prepare' || payload.mode === 'live') {
      const planHash = digest(JSON.stringify(payload.plan)).toString('hex');
      if (payload.mode === 'prepare') {
        approval = { token: secret(), planHash, expires: now() + 120000 };
        return json(200, { approval: approval.token });
      }
      if (!approval || approval.expires <= now() || approval.planHash !== planHash
          || typeof payload.approval !== 'string'
          || !timingSafeEqual(digest(payload.approval), digest(approval.token))) {
        return json(409, { error: 'Potwierdzenie wygasło, zostało użyte lub dotyczy innego planu.' });
      }
      approval = undefined;
    }
    busy = true;
    try {
      return json(200, await live(payload.plan, payload.mode));
    } catch (error) {
      return json(502, { error: error.message });
    } finally {
      busy = false;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4444);
  createServer({ live: async (plan, mode) => (await import('./backend/usos.js')).run(plan, mode) })
    .listen(port, '127.0.0.1', () => console.log('Planer WNE: http://127.0.0.1:' + port + '/'));
}
