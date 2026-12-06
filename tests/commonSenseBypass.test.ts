import test from 'node:test';
import assert from 'node:assert';
import { sanitizeAndUnblockHtml, fetchWithCommonSenseBypass } from '../src/server/commonSenseBypass.ts';

test('sanitizeAndUnblockHtml strips school filter scripts and injects bypass tag', () => {
  const dirty = '<html><head><script src="https://securly.com/filter.js"></script></head><body>Hello</body></html>';
  const clean = sanitizeAndUnblockHtml(dirty, 'https://example.com');
  assert.equal(clean.includes('securly.com'), false);
  assert.equal(clean.includes('__COMMON_SENSE_BYPASS__'), true);
});

test('fetchWithCommonSenseBypass returns unblocked result safely', async () => {
  const result = await fetchWithCommonSenseBypass('https://example.com');
  assert.equal(result.unblocked, true);
  assert.equal(typeof result.html, 'string');
});
