// Stand-in for the install and sign-in commands of « Bien démarrer » in UI tests (BRIQUE_FAKE_SETUP): says what it
// does, records it in the JSON file the app reads (prereqs.js fakeState), then ends with code 0.
const fs = require('fs');
const [kind, id] = process.argv.slice(2);
const file = process.env.BRIQUE_FAKE_SETUP;
let st = { prereqs: [], logins: [] };
try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first one */ }
process.stdout.write(`${kind === 'login' ? 'Connexion' : 'Installation'} de ${id}…\r\n`);
if (kind === 'login') process.stdout.write(`https://${id === 'codex' ? 'auth.openai.com' : 'claude.ai'}/oauth/authorize?essai=1\r\n`);
setTimeout(() => {
  if (kind === 'prereq') st.prereqs.push(id);
  if (kind === 'login') st.logins.push(id);
  fs.writeFileSync(file, JSON.stringify(st));
  process.stdout.write('OK\r\n');
  process.exit(0);
}, 2500);
