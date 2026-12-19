import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showIosInstallHint } from '../src/install.js';

const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', platform: 'iPhone', maxTouchPoints: 5 };
const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 };
const mac = { ...ipad, maxTouchPoints: 0 };
const android = { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', platform: 'Linux armv81', maxTouchPoints: 5 };

test('the hint shows on iPhones and iPads that have not installed the app', () => {
  assert.equal(showIosInstallHint(iphone), true);
  assert.equal(showIosInstallHint(ipad), true);
});

test('it stays away on other devices, once installed, and once dismissed', () => {
  assert.equal(showIosInstallHint(android), false);
  assert.equal(showIosInstallHint(mac), false);
  assert.equal(showIosInstallHint(), false);
  assert.equal(showIosInstallHint(iphone, { installed: true }), false);
  assert.equal(showIosInstallHint(iphone, { dismissed: true }), false);
});
