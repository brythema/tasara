/* Provision (or re-provision) a TASARA administrator.

   The password is NEVER taken from the command line — argv shows up in shell
   history and in `ps` output. Supply it via the ADMIN_PASSWORD environment
   variable, or type it at the hidden prompt.

   Usage (from backend/):
     npm run provision:admin -- admin@example.com "Admin Name"
     npm run provision:admin -- existing-admin@example.com "Admin Name" --reset-password
*/
import readline from 'node:readline';
import { provisionAdmin } from '../src/server/admin-operations.mjs';

const args = process.argv.slice(2);
const resetPassword = args.includes('--reset-password');
const [email, ...nameParts] = args.filter(arg => !arg.startsWith('--'));
const name = nameParts.join(' ').trim();

if (!email) {
  console.error('Usage: npm run provision:admin -- admin@example.com "Admin Name" [--reset-password]');
  console.error('Password: set ADMIN_PASSWORD, or enter it at the prompt (never pass it as an argument).');
  process.exit(1);
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error('No TTY available: set ADMIN_PASSWORD instead.'));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = text => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

try {
  let password = process.env.ADMIN_PASSWORD || '';
  // An existing administrator keeps their password unless --reset-password is given.
  if (!password) {
    password = await promptHidden('Administrator password (leave empty to keep an existing one): ');
  }
  const result = await provisionAdmin({ email, password: password || undefined, name, resetPassword });
  console.log(JSON.stringify(result, null, 2));
  console.log('Admin claim set and earlier sessions revoked. Sign in again with the administrator email and password.');
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
