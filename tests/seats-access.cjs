const assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist'), restricted = 'Synthetic Restricted Organizer';
const hash = createHash('sha256').update(restricted.toLowerCase()).digest('hex');
const requests = [];
let origin;
const server = http.createServer(async (req, res) => {
  const route = req.url.split('?')[0];
  if (route === '/data/seats-sync.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: origin })); }
  if (route.startsWith('/api/')) {
    requests.push({ route, method: req.method }); res.setHeader('Content-Type', 'application/json');
    if (route === '/api/session') {
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (body.pin !== '4444') { res.statusCode = 401; return res.end(JSON.stringify({ error: 'That PIN did not match.' })); }
      return res.end(JSON.stringify({ name: body.name, token: 'a'.repeat(64), expires: Date.now() + 86400000 }));
    }
    return res.end(route === '/api/plans' ? '{"plans":[]}' : route === '/api/name-lists' ? '{"files":[]}' : '{}');
  }
  let file = path.resolve(root, '.' + route);
  if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const checks = [], errors = [];
  try {
    for (const width of [375, 1440]) {
      const create = async saved => {
        const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
        await context.addInitScript(({ saved }) => {
          localStorage.setItem('zmanim-nocount', '1');
          if (!sessionStorage.getItem('qa-seeded')) {
            for (const [store, key, value] of saved) window[store].setItem(key, JSON.stringify(value));
            sessionStorage.setItem('qa-seeded', '1');
          }
        }, { saved });
        // Match synthetic identities only. Never use a real organizer in persisted test fixtures.
        await context.route('**/js/seats/access.js*', route => route.fulfill({ contentType: 'text/javascript',
          body: fs.readFileSync(path.join(root, 'js/seats/access.js'), 'utf8').replace(/'[a-f0-9]{64}'/g, "'" + hash + "'") }));
        await context.routeWebSocket('**/api/live', socket => socket.onMessage(raw => {
          if (JSON.parse(raw).type === 'auth') socket.send('{"type":"ready"}');
          else if (JSON.parse(raw).type === 'ping') socket.send('{"type":"pong"}');
        }));
        const page = await context.newPage(); page.setDefaultTimeout(10000);
        page.on('pageerror', error => errors.push(error.message));
        return { context, page };
      };
      const session = { version: 1, name: restricted, endpoint: origin, token: 'a'.repeat(64), expires: Date.now() + 86400000 };
      for (const [label, store, key, value] of [
        ['saved sign-in', 'localStorage', 'lakewood-commons-seats-session-v1', session],
        ['expired sign-in', 'localStorage', 'lakewood-commons-seats-session-v1', { ...session, expires: 0 }],
        ['old sharing profile', 'localStorage', 'lakewood-commons-seats-shared-v1', { version: 1, profile: restricted, entries: [] }],
        ['tab sign-in', 'sessionStorage', 'lakewood-commons-seats-online-session', session],
      ]) {
        const kept = { plans: [{ id: 'synthetic-keep', name: 'Keep saved files' }] };
        const { context, page } = await create([[store, key, value], ['localStorage', 'lakewood-commons-seats-v1', kept]]);
        const before = requests.length;
        await page.goto(origin + '/seats/?page=synthetic-keep');
        await page.waitForURL(url => url.pathname === '/');
        assert.equal(requests.length, before, 'Redirect occurs before any shared chart API calls');
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lakewood-commons-seats-v1'))), kept);
        assert.equal(await page.evaluate(() => localStorage.getItem('lakewood-commons-seats-redirect-v1')), hash);
        await page.evaluate(key => { localStorage.removeItem(key); sessionStorage.removeItem(key); }, key);
        await page.goto(origin + '/seats/'); await page.waitForURL(url => url.pathname === '/');
        assert.equal(requests.length, before, 'The remembered browser still redirects after sign-out');
        checks.push({ width, label, redirectBeforeCharts: true, savedFilesPreserved: true });
        await context.close();
      }
      const { context, page } = await create([
        ['localStorage', 'lakewood-commons-seats-shared-v1', { profile: 'Synthetic Other Organizer', entries: [], metadata: { lastSeatAssignedBy: restricted } }],
        ['localStorage', 'lakewood-commons-yahrzeits-session-v1', { ...session, name: restricted }],
      ]);
      await page.goto(origin + '/seats/'); await page.locator('#seats-unlock').waitFor();
      assert.equal(new URL(page.url()).pathname, '/seats/');
      await page.locator('#seats-name').fill('Synthetic Other Organizer');
      await page.locator('#seats-pin').fill('4444');
      await page.getByRole('button', { name: 'Open Seats', exact: true }).click();
      await page.getByRole('button', { name: 'View saved charts', exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/seats/');
      await page.reload(); await page.getByRole('button', { name: 'View saved charts', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('lakewood-commons-seats-redirect-v1')), null);
      checks.push({ width, label: 'Other organizer and chart edit attribution', normalAccess: true });
      await context.close();
      const fresh = await create([]);
      await fresh.page.goto(origin + '/seats/'); await fresh.page.locator('#seats-unlock').waitFor();
      await fresh.page.locator('#seats-name').fill(restricted);
      await fresh.page.locator('#seats-pin').fill('1111');
      await fresh.page.getByRole('button', { name: 'Open Seats', exact: true }).click();
      await fresh.page.getByText('That PIN did not match.', { exact: true }).waitFor();
      assert.equal(new URL(fresh.page.url()).pathname, '/seats/');
      const before = requests.length;
      await fresh.page.locator('#seats-pin').fill('4444');
      await fresh.page.getByRole('button', { name: 'Open Seats', exact: true }).click();
      await fresh.page.waitForURL(url => url.pathname === '/');
      assert.deepEqual(requests.slice(before).map(request => request.route), ['/api/session'], 'New matching sign-in redirects before chart reads');
      checks.push({ width, label: 'Successful matching new sign-in', redirectBeforeCharts: true });
      await fresh.context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
