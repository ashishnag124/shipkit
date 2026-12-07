import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { withTempHome } from './home.js';

const { lib } = await withTempHome();
const { setIds } = await import('../../src/main/core/apple.js');

const teamTypeSecret = () => (readFileSync(lib.SECRETS, 'utf8').match(/EXPO_APPLE_TEAM_TYPE=['"]?([A-Z_]+)/) || [])[1];

test('setIds: team type defaults to INDIVIDUAL only when none is saved, and is kept otherwise', () => {
  setIds({ teamId: 'A1B2C3D4E5' });
  assert.equal(lib.readState().apple.teamType, 'INDIVIDUAL');
  setIds({ teamType: 'COMPANY_OR_ORGANIZATION' });
  setIds({ teamId: 'Z9Y8X7W6V5' });
  assert.equal(lib.readState().apple.teamId, 'Z9Y8X7W6V5');
  assert.equal(lib.readState().apple.teamType, 'COMPANY_OR_ORGANIZATION');
  assert.equal(teamTypeSecret(), 'COMPANY_OR_ORGANIZATION');
  setIds({ teamId: 'Z9Y8X7W6V5', teamType: 'INDIVIDUAL' });
  assert.equal(lib.readState().apple.teamType, 'INDIVIDUAL');
  assert.equal(teamTypeSecret(), 'INDIVIDUAL');
});

test('setIds rejects an unknown team type and saves nothing', () => {
  const before = lib.readState().apple;
  assert.throws(() => setIds({ teamId: 'B1B2C3D4E5', teamType: 'PERSONAL' }), /individual or as an organization/);
  assert.throws(() => setIds({ teamType: 'x' }), /individual or as an organization/);
  assert.deepEqual(lib.readState().apple, before);
});
