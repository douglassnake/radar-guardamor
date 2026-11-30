const test = require('node:test');
const assert = require('node:assert/strict');
const { HOME, isAppUrl, isExternalUrl } = require('../navigation.cjs');
test('navegação limitada ao caminho do app', () => {
  assert.equal(isAppUrl(HOME), true);
  assert.equal(isAppUrl(HOME+'privacy.html'), true);
  for (const url of ['https://example.org/', 'https://douglassnake.github.io/other/', 'https://douglassnake.github.io.evil.test/radar-guardamor/', 'file:///C:/Windows/', 'javascript:alert(1)']) assert.equal(isAppUrl(url), false);
});
test('links externos só HTTP/HTTPS', () => {
  assert.equal(isExternalUrl('https://avisos.inmet.gov.br/'), true);
  for (const url of ['file:///C:/Windows/', 'javascript:alert(1)', 'ms-settings:', 'data:text/html,hi']) assert.equal(isExternalUrl(url), false);
});
