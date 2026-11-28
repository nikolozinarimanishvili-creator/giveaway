import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, writeFileSync, chmodSync } from 'node:fs';
import { stdin, stdout } from 'node:process';

const envPath = new URL('./.env', import.meta.url);
if (existsSync(envPath)) {
  console.error('.env already exists. Remove it only if you intend to replace the admin credentials and encryption key.');
  process.exit(1);
}
function secret(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Run setup in a terminal so password input can be hidden.'));
  }
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    let value = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const cleanup = () => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); stdout.write('\n'); };
    const onData = chunk => {
      for (const char of chunk) {
        if (char === '\u0003') { cleanup(); reject(new Error('Setup cancelled.')); return; }
        if (char === '\r' || char === '\n') { cleanup(); resolve(value); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    stdin.on('data', onData);
  });
}
try {
  console.log('Giveaway demo setup — choose a unique admin password (at least 14 characters).');
  const first = await secret('Admin password (input hidden): ');
  const second = await secret('Confirm password (input hidden): ');
  if (first.length < 14) throw new Error('Password must be at least 14 characters.');
  if (first !== second) throw new Error('Passwords did not match.');
  const salt = randomBytes(16);
  const hash = scryptSync(first, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const lines = [
    'NODE_ENV=production',
    `PORT=3000`,
    `ADMIN_SALT=${salt.toString('hex')}`,
    `ADMIN_HASH=${hash.toString('hex')}`,
    `DATA_KEY=${randomBytes(32).toString('hex')}`,
    `SESSION_SECRET=${randomBytes(48).toString('hex')}`
  ];
  writeFileSync(envPath, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  try { chmodSync(envPath, 0o600); } catch {}
  console.log('Setup complete. Start the site with: npm start');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
