import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowedExternalUrl } from '../../src/main/external.js';

test('allows https pages on allowlisted hosts and their subdomains', () => {
  for (const url of [
    'https://github.com/login/device',
    'https://dash.cloudflare.com/',
    'https://appstoreconnect.apple.com/access/integrations/api',
    'https://dcc.godaddy.com/control/portfolio',
    'https://docs.github.com/en',
  ]) {
    assert.equal(isAllowedExternalUrl(url), true, url);
  }
});

test('rejects everything else', () => {
  for (const url of [
    'http://github.com/',
    'https://evil.example/',
    'https://github.com.evil.example/',
    'https://evilgithub.com/',
    'https://user:pass@github.com/',
    'https://github.com:8443/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not a url',
    '',
    undefined,
  ]) {
    assert.equal(isAllowedExternalUrl(url), false, String(url));
  }
});
