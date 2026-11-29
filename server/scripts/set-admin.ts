/**
 * Sets the admin panel login in server/.env. Only a scrypt hash of the password is stored.
 * Usage (from server/): npm run admin:set -- <username> <password>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: npm run admin:set -- <username> <password>');
  process.exit(1);
}
if (password.length < 12) {
  console.error('Use a password of at least 12 characters.');
  process.exit(1);
}

// Same format as hashAdminPassword() in src/admin-auth.ts (kept standalone so this
// script doesn't need a valid .env to run).
const N = 2 ** 15;
const salt = randomBytes(16);
const hash = scryptSync(password, salt, 32, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const stored = `scrypt$${N}$${salt.toString('base64')}$${hash.toString('base64')}`;

const file = '.env';
let text = existsSync(file) ? readFileSync(file, 'utf8') : '';
const set = (key: string, value: string) => {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, () => line) : `${text.replace(/\n*$/, '\n')}${line}\n`;
};
set('ADMIN_USERNAME', username);
set('ADMIN_PASSWORD_HASH', stored);
writeFileSync(file, text);
console.log(`Admin login set for "${username}". Restart the server, then open /admin.`);
