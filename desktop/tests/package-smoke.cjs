'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('../../tools/test-runtime.cjs');

const root = path.resolve(__dirname, '../..');
const bundle = path.resolve(process.argv[2] || path.join(root, 'release/HainanDemo-Windows-x64'));
const executablePath = path.join(bundle, '海南变频器演示.exe');
const screenshots = path.join(root, 'output/playwright/desktop');
let application;

(async () => {
  assert.ok(fs.existsSync(executablePath), 'The distributable Windows executable must exist');
  for (const name of fs.readdirSync(path.join(root, 'demo/dist'))) {
    assert.deepEqual(fs.readFileSync(path.join(bundle, 'resources/app/dist', name)),
      fs.readFileSync(path.join(root, 'demo/dist', name)), 'Preserve original demo asset: ' + name);
  }
  fs.mkdirSync(screenshots, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hainan-desktop-test-'));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const launch = async () => {
    application = await _electron.launch({ executablePath, args: ['--user-data-dir=' + profile], env: environment, timeout: 30000 });
    const page = await application.firstWindow();
    await page.waitForFunction(() => globalThis.App && globalThis.Demo);
    return page;
  };
  const navigate = async view => {
    await application.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), view);
  };
  let page = await launch();
  const errors = [], network = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => globalThis.App && globalThis.Demo);
  assert.equal(await page.evaluate(() => App.ui.view), 'monitor');
  assert.equal(await page.evaluate(() => typeof require), 'undefined');
  assert.equal(await application.evaluate(({ app }) => app.getPath('userData')), profile);
  console.log('PASS packaged executable starts offline with isolated persistent storage');

  for (const view of ['monitor', 'mini', 'admin']) {
    await navigate(view);
    await page.waitForFunction(view => App.ui.view === view, view);
    assert.ok((await page.locator('#view-root').innerText()).length > 100, view + ' renders content');
    await page.screenshot({ path: path.join(screenshots, view + '.png') });
  }
  console.log('PASS all three native menu entries render their complete interface');

  await navigate('mini');
  await page.evaluate(() => App.openCommand('D001', 'chen', 'stop'));
  await page.locator('#command-form button[type=submit]').click();
  await page.waitForFunction(() => Demo.device('D001').run === false);
  await navigate('monitor');
  assert.equal(await page.evaluate(() => Demo.device('D001').run), false);
  await navigate('admin');
  assert.equal(await page.evaluate(() => Demo.device('D001').run), false);
  console.log('PASS simulated device control and shared state across all three views');

  const backup = await page.evaluate(async () => {
    const encrypted = await Demo.exportBackup('DesktopDemo123');
    const checked = await Demo.inspectBackup(encrypted, 'DesktopDemo123');
    return { encrypted, users: checked.summary.users };
  });
  assert.equal(backup.users, 4);
  console.log('PASS WebCrypto encrypted backup and validation inside the executable');
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  await application.close();
  application = null;

  page = await launch();
  assert.equal(await page.evaluate(() => Demo.device('D001').run), false);
  console.log('PASS state survives a complete exit and restart');
  await application.close();
  application = null;
  console.log('Desktop package smoke checks completed. Test profile: ' + profile);
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(async () => { if (application) await application.close(); });
