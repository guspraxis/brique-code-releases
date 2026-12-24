// Stands in for GitHub's program (gh) in the tests: an account and repositories in one folder (BRIQUE_FAKE_GH_DIR),
// nothing online. Git reaches the bare repositories there through `insteadOf` (fakeGitHub below).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function fakeGitHub(dir, state = {}) {
  fs.mkdirSync(path.join(dir, 'moi'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ login: null, repos: {}, calls: [], ...state }));
  fs.writeFileSync(path.join(dir, 'gitconfig'), '');
  return {
    BRIQUE_FAKE_GH: __filename, BRIQUE_FAKE_GH_DIR: dir, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${dir.replace(/\\/g, '/')}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/',
  };
}
module.exports = { fakeGitHub };

if (require.main === module) {
  const dir = process.env.BRIQUE_FAKE_GH_DIR;
  const file = path.join(dir, 'state.json');
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  const args = process.argv.slice(2);
  st.calls.push(args.join(' '));
  const save = () => fs.writeFileSync(file, JSON.stringify(st));
  save();
  const fail = (code, err, out = '') => { process.stdout.write(out); process.stderr.write(`${err}\n`); process.exit(code); };
  const say = (data) => process.stdout.write(JSON.stringify(data));
  const seen = (name) => ({ full_name: name, private: st.repos[name].private, clone_url: `https://github.com/${name}.git`, permissions: { push: true, admin: true } });
  const [what, sub] = args;

  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) fail(1, 'a token of the environment was used');
  if (what === 'auth' && sub === 'login') {
    if (st.silent) { setTimeout(() => {}, 60000); return; }
    process.stderr.write(`${st.old ? '! First copy your one-time code: AB12-CD34' : '! One-time code (AB12-CD34) copied to clipboard'}\nOpen this URL to continue in your web browser: https://github.com/login/device\n`);
    setTimeout(() => {
      if (st.refuse) fail(1, 'failed to authenticate via web browser: access_denied');
      st.login = 'moi';
      save();
    }, st.wait || 300);
  } else if (what === 'auth' && sub === 'logout') { st.login = null; save(); } else if (what === 'auth' && sub === 'git-credential') {
    if (args[2] === 'get') process.stdout.write('protocol=https\nhost=github.com\nusername=moi\npassword=faux\n');
  } else if (what === 'api') {
    if (st.offline) fail(1, 'error connecting to api.github.com');
    if (!st.login) fail(4, 'To get started with GitHub CLI, please run:  gh auth login');
    const at = args.find((a) => /^(user|repos)\b/.test(a));
    const body = args.includes('--input') ? JSON.parse(fs.readFileSync(0, 'utf8')) : {};
    const field = (k) => (k in body ? String(body[k]) : args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1));
    const file = /^repos\/([^/]+\/[^/]+)\/contents\/([^?]+)/.exec(at);
    if (file) {
      const files = (st.files ||= {});
      const key = `${file[1]}/${file[2]}`;
      if (args.includes('PUT') || args.includes('DELETE')) {
        if (files[key] && body.sha !== files[key].sha) fail(1, 'gh: sha does not match (HTTP 409)', '{"message":"sha does not match"}');
        if (args.includes('DELETE')) delete files[key]; else files[key] = { content: body.content, sha: `s${st.calls.length}` };
        save();
        say({ commit: { sha: 'abc', message: body.message, url: 'x' } });
      } else if (files[key]) say({ path: file[2], encoding: 'base64', ...files[key] });
      else fail(1, 'gh: Not Found (HTTP 404)', '{"message":"Not Found"}');
      process.exit(0);
    }
    const pages = /^repos\/([^/]+\/[^/]+)\/pages(\/builds\/latest)?$/.exec(at);
    if (pages) {
      const repo = st.repos[pages[1]];
      if (args.includes('POST')) { repo.pages = true; save(); }
      if (args.includes('DELETE')) { delete repo.pages; save(); process.exit(0); }
      if (!repo?.pages) fail(1, 'gh: Not Found (HTTP 404)');
      if (pages[2]) say({ status: 'built', commit: execFileSync('git', ['-C', path.join(dir, `${pages[1]}.git`), 'rev-parse', 'main'], { encoding: 'utf8' }).trim() });
      else say({ html_url: `https://moi.github.io/${pages[1].split('/')[1]}/` });
      process.exit(0);
    }
    const name = at.replace(/^repos\//, '');
    if (at === 'user') say({ login: 'moi', id: 42, name: 'Moi Même' });
    else if (at.startsWith('user/repos?')) say(Object.keys(st.repos).map(seen));
    else if (at === 'user/repos') {
      const full = `moi/${field('name')}`;
      if (st.repos[full]) fail(1, 'gh: Repository creation failed. (HTTP 422)', '{"message":"Repository creation failed.","errors":[{"message":"name already exists on this account"}]}');
      st.repos[full] = { private: field('private') === 'true' };
      save();
      execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(dir, `${full}.git`)]);
      say(seen(full));
    } else if (!st.repos[name]) fail(1, 'gh: Not Found (HTTP 404)');
    else {
      if (args.includes('PATCH')) { st.repos[name].private = field('private') === 'true'; save(); }
      say(seen(name));
    }
  } else fail(1, `unknown: ${args.join(' ')}`);
}
