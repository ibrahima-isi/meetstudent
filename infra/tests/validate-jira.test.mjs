import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validate, checkPull } from '../../scripts/validate-jira.mjs';

const repo = 'ibrahima-isi/meetstudent';
const branch = 'chore/MS-109-jira-integration';
const title = 'MS-109 — Enforce traceability';
const message = 'ci(jira): MS-109 validate commits';
const sha = 'a'.repeat(40);
const good = { branch, title, base: 'main', messages: [message] };

test('accepts every prefix and multiple Conventional Commits', () => {
  for (const prefix of ['feature', 'fix', 'refactor', 'chore', 'docs']) {
    assert.equal(validate({ ...good, branch: prefix + '/MS-109-add-check',
      messages: [message, 'test: MS-109 cover invalid input\n\nBody'] }), 'MS-109');
  }
});

for (const bad of ['main', 'fix/missing', 'fix/MS-0-zero', 'fix/MS-01-leading',
  'fix/ms-109-case', 'feature/MS-109', 'feat/MS-109-task', 'fix/MS-109-a--b',
  'fix/MS-109-a/b', 'fix/MS-109-$(id)', 'fix/MS-109-other-MS-5']) {
  test('rejects branch ' + bad, () => assert.throws(() => validate({ ...good, branch: bad })));
}
for (const bad of ['Review', 'MS-1090 — other', 'MS-109x text', 'MS-5 — MS-109', 'MS-109 — MS-5']) {
  test('rejects title ' + bad, () => assert.throws(() => validate({ ...good, title: bad })));
}
for (const bad of ['fix: no key', 'fix: MS-5 wrong', 'fix: MS-1090 longer', 'fix: MS-109x invalid',
  'fix: no key\n\nMS-109', 'fix: MS-109 task MS-5', 'MS-109 no type']) {
  test('rejects bad second commit ' + bad, () =>
    assert.throws(() => validate({ ...good, messages: [message, bad] })));
}
test('refuses other bases and empty history', () => {
  assert.throws(() => validate({ ...good, base: 'dev' }));
  assert.throws(() => validate({ ...good, messages: [] }));
});

function fixture() {
  const pr = { state: 'open', title, commits: 1, base: { ref: 'main', sha: 'b'.repeat(40) },
    head: { ref: branch, sha, repo: { full_name: repo } } };
  const commits = [{ sha, commit: { message, verification: { verified: true } } }];
  const states = [];
  const jira = [];
  const env = { GITHUB_TOKEN: 'github-test', JIRA_EMAIL: 'ci@example.org', JIRA_API_TOKEN: 'jira-test' };
  const mock = { pr, commits, jira, states, env, issue: { key: 'MS-109' }, status: 200 };
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (url.startsWith('https://api.github.com/repos/' + repo + '/')) {
      assert.equal(options.headers.Authorization, 'Bearer github-test');
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith('/statuses/' + sha)) {
        const status = JSON.parse(options.body);
        assert.equal(options.method, 'POST');
        assert.equal(status.context, 'jira / validate');
        states.push(status.state);
        return Response.json({}, { status: 201 });
      }
      if (pathname.endsWith('/pulls/42')) return Response.json(pr);
      if (pathname.endsWith('/pulls/42/commits')) {
        const start = (Number(searchParams.get('page')) - 1) * 100;
        return Response.json(commits.slice(start, start + 100));
      }
      assert.fail('unknown GitHub request');
    }
    assert.ok(url.startsWith('https://api.atlassian.com/ex/jira/d46d31a0-1ca6-42b7-9859-32122243405c/rest/api/3/'));
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('ci@example.org:jira-test').toString('base64'));
    jira.push(new URL(url).pathname.split('/3/')[1]);
    if (url.endsWith('/myself')) return Response.json(mock.user ?? { accountId: 'test' });
    mock.onIssue?.();
    return Response.json(mock.issue, { status: mock.status });
  };
  mock.run = () => checkPull({ number: 42, sha, env, request });
  return mock;
}

test('validates authenticated issue and publishes on PR head, treating metadata as data', async () => {
  const f = fixture();
  f.pr.title += ' $(false) <script>';
  await f.run();
  assert.deepEqual(f.jira, ['myself', 'issue/MS-109']);
  assert.deepEqual(f.states, ['pending', 'success']);
});

for (const status of [401, 403, 404, 429, 503]) {
  test('fails closed on Jira HTTP ' + status, async () => {
    const f = fixture();
    f.status = status;
    await assert.rejects(f.run(), new RegExp(String(status)));
    assert.deepEqual(f.states, ['pending', 'failure']);
  });
}

for (const [reason, change] of Object.entries({
  fork: f => { f.pr.head.repo.full_name = 'fork/meetstudent'; },
  'missing token': f => { delete f.env.JIRA_API_TOKEN; },
  'unsigned commit': f => { f.commits[0].commit.verification.verified = false; },
  'partial list': f => { f.pr.commits = 2; },
  'API limit': f => { f.pr.commits = 251; },
  'stale head': f => { f.pr.head.sha = 'f'.repeat(40); },
  'wrong base': f => { f.pr.base.ref = 'dev'; },
  'missing head in list': f => { f.commits[0].sha = 'e'.repeat(40); },
})) {
  test('stops before Jira on ' + reason, async () => {
    const f = fixture();
    change(f);
    await assert.rejects(f.run());
    assert.deepEqual(f.jira, []);
    assert.ok(!f.states.includes('success'));
  });
}

test('network errors and invalid Jira responses fail without reflecting response content', async () => {
  for (const error of [new Error('private network details'), new SyntaxError('private response')]) {
    const f = fixture();
    f.onIssue = () => { throw error; };
    await assert.rejects(f.run(), { message: 'Jira request unavailable or invalid response.' });
    assert.deepEqual(f.states, ['pending', 'failure']);
  }
});

test('checks every page including the final commit', async () => {
  const f = fixture();
  f.pr.commits = 101;
  f.commits.unshift(...Array.from({ length: 100 }, (_, i) =>
    ({ ...f.commits[0], sha: i.toString(16).padStart(40, '0') })));
  await f.run();
  f.commits[100] = { sha, commit: { message: 'ci: no key', verification: { verified: true } } };
  await assert.rejects(f.run());
  assert.equal(f.states.at(-1), 'failure');
});

for (const [reason, change] of Object.entries({
  'anonymous Jira': f => { f.user = {}; },
  'moved ticket': f => { f.issue.key = 'MS-5'; },
  'edited title during validation': f => { f.onIssue = () => { f.pr.title = 'no key'; }; },
  'changed base SHA': f => { f.onIssue = () => { f.pr.base.sha = 'c'.repeat(40); }; },
})) {
  test('prevents false success for ' + reason, async () => {
    const f = fixture();
    change(f);
    await assert.rejects(f.run());
    assert.deepEqual(f.states, ['pending', 'failure']);
  });
}

test('workflow keeps privileged validation separate from proposed code', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/jira.yml', import.meta.url), 'utf8');
  assert.match(yaml, /pull_request_target:\s+types: \[opened, edited, reopened, synchronize, ready_for_review\]/);
  assert.doesNotMatch(yaml, /branches:|paths:|ref: .*pull_request|run: .*[$][{][{]/);
  assert.match(yaml, /ref: refs\/heads\/main/);
  assert.match(yaml, /environment: jira-validation/);
  assert.match(yaml, /statuses: write/);
  assert.match(yaml, /persist-credentials: false/);
  assert.match(yaml, /head\.repo\.full_name == github.repository && secrets.JIRA_API_TOKEN/);
});
