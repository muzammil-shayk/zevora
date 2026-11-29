// Run: node --test src/lib/admin/auth.test.ts (Node 22.18+ strips types natively).
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const srcDir = path.resolve(process.cwd(), 'src');
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith('@/') ? pathToFileURL(path.join(srcDir, specifier.slice(2))).href : specifier;
    try {
      return nextResolve(target, context);
    } catch {
      try {
        return nextResolve(`${target}.ts`, context);
      } catch {
        return nextResolve(`${target}.js`, context);
      }
    }
  }
});

const { hashPassword, verifyPassword, isPasswordHash } = await import('./password');

// --- Password hashing ---------------------------------------------------------------------------

test('a scrypt hash verifies its own password and refuses another', async () => {
  const stored = await hashPassword('correct horse battery');
  assert.match(stored, /^scrypt:\d+:\d+:\d+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
  assert.equal(await verifyPassword('correct horse battery', stored), true);
  assert.equal(await verifyPassword('correct horse batterY', stored), false);
});

test('two hashes of one password differ (random salt)', async () => {
  assert.notEqual(await hashPassword('same password here'), await hashPassword('same password here'));
});

test('the hash holds no "$" (Next .env files would expand it)', async () => {
  assert.equal((await hashPassword('dollar test pass')).includes('$'), false);
});

test('a malformed or weak-parameter hash never verifies', async () => {
  const good = await hashPassword('pw for params');
  const [, , r, p, salt, hash] = good.split(':');
  for (const bad of ['', 'plain', `scrypt:1024:${r}:${p}:${salt}:${hash}`, `bcrypt:16384:${r}:${p}:${salt}:${hash}`, `scrypt:16384:${r}:${p}:${salt}:`]) {
    assert.equal(isPasswordHash(bad), false, bad);
    assert.equal(await verifyPassword('pw for params', bad), false, bad);
  }
  assert.equal(isPasswordHash(good), true);
});

// --- Config: admin is off unless every value is set ---------------------------------------------

const { getAdminConfig } = await import('./config');

test('admin config needs username, a real scrypt hash and a 32+ character secret; else admin is off', async () => {
  const hash = await hashPassword('config test password');
  const full = { ADMIN_USERNAME: 'owner', ADMIN_PASSWORD_HASH: hash, ADMIN_SESSION_SECRET: 's'.repeat(32) };
  assert.deepEqual(getAdminConfig(full), { username: 'owner', passwordHash: hash, secret: 's'.repeat(32) });
  assert.equal(getAdminConfig({ ...full, ADMIN_USERNAME: '  ' }), null);
  assert.equal(getAdminConfig({ ...full, ADMIN_PASSWORD_HASH: undefined }), null);
  assert.equal(getAdminConfig({ ...full, ADMIN_PASSWORD_HASH: 'hunter2' }), null);
  assert.equal(getAdminConfig({ ...full, ADMIN_SESSION_SECRET: 's'.repeat(31) }), null);
  assert.equal(getAdminConfig({}), null);
});

// --- Signed session tokens ----------------------------------------------------------------------

const { createSession, verifySession, SESSION_TTL_MS } = await import('./session');
const SECRET = 'k'.repeat(40);
const NOW = Date.UTC(2026, 10, 29, 12);

test('a session token verifies with its secret and username, and gives the same CSRF token', async () => {
  const s = await createSession(SECRET, 'owner', NOW);
  assert.equal(s.expiresAt, NOW + SESSION_TTL_MS);
  const v = await verifySession(SECRET, 'owner', s.token, NOW + 1000);
  assert.deepEqual(v, { username: 'owner', expiresAt: s.expiresAt, csrfToken: s.csrfToken });
  assert.ok(s.csrfToken.length >= 40);
});

test('a forged token (edited payload, other secret, garbage) does not verify', async () => {
  const s = await createSession(SECRET, 'owner', NOW);
  const [v1, payload, sig] = s.token.split('.');
  const edited = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
  edited.exp = NOW + 10 * SESSION_TTL_MS;
  const forgedPayload = btoa(JSON.stringify(edited)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(await verifySession(SECRET, 'owner', `${v1}.${forgedPayload}.${sig}`, NOW), null);
  assert.equal(await verifySession('x'.repeat(40), 'owner', s.token, NOW), null);
  for (const junk of ['', 'v1', 'v1..', 'v1.e30.', `v2.${payload}.${sig}`, 'a.b.c.d']) {
    assert.equal(await verifySession(SECRET, 'owner', junk, NOW), null, junk);
  }
});

test('an expired token, or one for another username, does not verify', async () => {
  const s = await createSession(SECRET, 'owner', NOW);
  assert.equal(await verifySession(SECRET, 'owner', s.token, s.expiresAt), null);
  assert.equal(await verifySession(SECRET, 'someone', s.token, NOW), null);
});

test('two sessions get different CSRF tokens', async () => {
  const a = await createSession(SECRET, 'owner', NOW);
  const b = await createSession(SECRET, 'owner', NOW);
  assert.notEqual(a.csrfToken, b.csrfToken);
});

// --- Owner's credential script ------------------------------------------------------------------

const { spawnSync } = await import('node:child_process');
const { getAdminConfig: configFrom } = await import('./config');
const SCRIPT = path.resolve(process.cwd(), 'scripts/admin-credentials.mjs');

function runScript(input: string) {
  return spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf-8', timeout: 20000 });
}

test('credential script: prints env lines whose hash verifies the typed password; password never printed', async () => {
  const pw = 'Tea-At-Five-Gulberg-2026';
  const run = runScript(`owner\n${pw}\n${pw}\n`);
  assert.equal(run.status, 0, run.stderr);
  const env = Object.fromEntries(
    run.stdout.split('\n').filter((l) => /^ADMIN_[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
  );
  assert.equal(env.ADMIN_USERNAME, 'owner');
  assert.equal(await verifyPassword(pw, env.ADMIN_PASSWORD_HASH), true);
  assert.ok(env.ADMIN_SESSION_SECRET.length >= 43);
  assert.ok(configFrom(env), 'the printed values switch the admin on');
  assert.equal(`${run.stdout}${run.stderr}`.includes(pw), false);
});

test('credential script: mismatched or short passwords exit non-zero and print no hash', () => {
  for (const input of ['owner\nfirst-password-long\nsecond-password-long\n', 'owner\nshort\nshort\n', '\nlong-enough-password\nlong-enough-password\n']) {
    const run = runScript(input);
    assert.notEqual(run.status, 0, input);
    assert.doesNotMatch(run.stdout, /ADMIN_PASSWORD_HASH=/);
  }
});

test('credential script refuses a username with characters unsafe in an .env file', () => {
  for (const name of ['own"er', "own'er", 'own#er', 'own$er', 'own=er', 'own\\er', 'ownér', 'own`er']) {
    const run = runScript(`${name}\nlong-enough-password\nlong-enough-password\n`);
    assert.notEqual(run.status, 0, name);
    assert.doesNotMatch(run.stdout, /ADMIN_PASSWORD_HASH=/, name);
  }
  const ok = runScript('shop.owner_2-a\nlong-enough-password\nlong-enough-password\n');
  assert.equal(ok.status, 0, ok.stderr);
});

test('credential script refuses a password on the command line', () => {
  // Valid answers on stdin, so only the argv refusal can make it fail.
  const run = spawnSync(process.execPath, [SCRIPT, 'my-password-in-argv'], {
    input: 'owner\nmy-password-in-argv\nmy-password-in-argv\n', encoding: 'utf-8', timeout: 20000
  });
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /ADMIN_PASSWORD_HASH=/);
});
