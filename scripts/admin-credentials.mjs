#!/usr/bin/env node
// Makes the three admin env values. Run it yourself:  npm run admin:credentials
// The password is typed at a hidden prompt (never in argv, never printed). Paste the printed
// lines into Vercel -> Settings -> Environment Variables (and .env.local for local tests).
// Never paste them into a chat, an issue or a commit.
// Hash format must match src/lib/admin/password.ts: scrypt:N:r:p:<salt b64url>:<hash b64url>.
import crypto from 'node:crypto';

const N = 32768;
const R = 8;
const P = 1;
const MIN_PASSWORD = 12;

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (process.argv.length > 2) fail('Do not pass anything on the command line. Run it with no arguments and type at the prompts.');

// Non-TTY stdin (tests, pipes): read lines. TTY: raw mode, nothing echoed.
const piped = [];
let pipedReady = null;
if (!process.stdin.isTTY) {
  pipedReady = new Promise((resolve) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (buf += c));
    process.stdin.on('end', () => {
      piped.push(...buf.split(/\r?\n/));
      resolve();
    });
  });
}

async function ask(question, hidden) {
  process.stderr.write(question);
  if (pipedReady) {
    await pipedReady;
    process.stderr.write('\n');
    return piped.shift() ?? '';
  }
  if (!hidden) {
    return new Promise((resolve) => {
      process.stdin.setEncoding('utf8');
      process.stdin.resume();
      process.stdin.once('data', (d) => {
        process.stdin.pause();
        resolve(String(d).replace(/\r?\n$/, ''));
      });
    });
  }
  return new Promise((resolve) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          process.stdin.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

const username = (await ask('Admin username: ', false)).trim();
// Letters, digits, dot, dash, underscore only: nothing an .env parser quotes, comments out or expands.
if (!/^[A-Za-z0-9._-]{1,100}$/.test(username)) fail('Username must be 1-100 characters: letters, digits, dot, dash or underscore.');
const password = await ask(`Admin password (at least ${MIN_PASSWORD} characters, hidden): `, true);
if (password.length < MIN_PASSWORD) fail(`Password must be at least ${MIN_PASSWORD} characters.`);
if (password.length > 200) fail('Password must be at most 200 characters.');
const again = await ask('Type the password again: ', true);
if (again !== password) fail('The two passwords do not match. Nothing was made.');

const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(password.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 256 * N * R + 1024 * 1024 });
const secret = crypto.randomBytes(32).toString('base64url');

process.stderr.write('\nSet these three values (Vercel env, and .env.local for local runs). Keep them private.\n\n');
process.stdout.write(
  `ADMIN_USERNAME=${username}\nADMIN_PASSWORD_HASH=scrypt:${N}:${R}:${P}:${salt.toString('base64url')}:${hash.toString('base64url')}\nADMIN_SESSION_SECRET=${secret}\n`
);
