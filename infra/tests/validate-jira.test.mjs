import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validate, checkMetadata } from '../../scripts/validate-jira.mjs';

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
  const pr = { number: 42, state: 'open', title, commits: 1,
    base: { ref: 'main', sha: 'b'.repeat(40), repo: { full_name: repo } },
    head: { ref: branch, sha, repo: { full_name: repo } } };
  const commits = [{ sha, commit: { message, verification: { verified: true } } }];
  const event = { number: pr.number, pull_request: structuredClone(pr) };
  const mock = { event, pr, open: [pr], commits };
  mock.signatures = [];
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (url === 'https://api.github.com/graphql') {
      assert.equal(options.headers.Authorization, 'Bearer github-test');
      assert.equal(options.method, 'POST');
      const { query, variables } = JSON.parse(options.body);
      assert.match(query, /signature\s*\{\s*isValid\s+wasSignedByGitHub/);
      mock.signatures.push(variables.oid);
      return Response.json(mock.graphql, { status: mock.graphqlStatus ?? 200 });
    }
    if (url.startsWith('https://api.github.com/repos/' + repo + '/')) {
      assert.equal(options.headers.Authorization, 'Bearer github-test');
      const { pathname, searchParams } = new URL(url);
      function page(items) {
        assert.equal(searchParams.get('per_page'), '100');
        const start = (Number(searchParams.get('page')) - 1) * 100;
        return Response.json(items.slice(start, start + 100));
      }
      if (pathname.endsWith('/pulls')) {
        assert.equal(searchParams.get('state'), 'open');
        return page(mock.open);
      }
      if (pathname.endsWith('/pulls/' + pr.number)) return Response.json(mock.detail ?? pr, { status: mock.githubStatus ?? 200 });
      if (pathname.endsWith('/pulls/' + pr.number + '/commits')) {
        mock.onCommits?.();
        return page(commits);
      }
      assert.fail('unknown GitHub request');
    }
    assert.fail('unexpected non-GitHub request');
  };
  mock.metadata = () => checkMetadata({ event, request, env: { GITHUB_TOKEN: 'github-test' } });
  return mock;
}

test('the complete subject including the scope must have only the branch key', () => {
  for (const invalid of ['fix(MS-5): MS-109 test', 'fix(MS-109): MS-109 test']) {
    assert.throws(() => validate({ ...good, messages: [invalid] }));
  }
});

test('the native Jira title filter and CI agree, including GitHub suggested titles', () => {
  const guide = readFileSync(new URL('../../docs/agents/issue-tracker.md', import.meta.url), 'utf8');
  const pattern = guide.match(/match .*? to .(\^.*?\$)/i)[1].replace('{{issue.key}}', 'MS-109');
  const jiraTitle = new RegExp(pattern);
  for (const [candidate, expected] of [
    [title, true], [message, true], ['fix!: MS-109 urgent', true],
    ['MS-109   description', true], ['MS-109 \tfix Jira', false],
    ['MS-109\tfix Jira', false], ['MS-109 \u00a0correctif', false],
    ['fix: MS-109 \tfix Jira', false], ['MS-109 \u202fcorrectif', false],
    ['ci(jira): MS-109 enforce Jira traceability on pull requests', true],
    ['MS-109 — MS-5', false], ['MS-109 MS-109', false], ['MS-109    ', false],
    ['ci(MS-5): MS-109 test', false], ['ci: MS-5 mismatch', false],
    ['MS-1090 prefix', false], ['arbitrary: MS-109 test', false],
  ]) {
    assert.equal(jiraTitle.test(candidate), expected, candidate);
    const run = () => validate({ ...good, title: candidate });
    if (expected) assert.equal(run(), 'MS-109');
    else assert.throws(run);
  }
  assert.ok(guide.includes('{{pullRequest.sourceBranch}}'));
  assert.ok(guide.includes('{{pullRequest.destinationBranch}}'));
  assert.doesNotMatch(guide, /pullRequest\.(source|destination)Branch\.name/);
});

function withSync() {
  const f = fixture();
  const first = 'c'.repeat(40);
  f.sync = { oid: sha, signature: { isValid: true, wasSignedByGitHub: true } };
  f.graphql = { data: { repository: { object: f.sync } } };
  f.commits[0].sha = first;
  f.pr.commits = 2;
  f.commits.push({
    sha, parents: [{ sha: first }, { sha: f.pr.base.sha }],
    commit: { message: "Merge branch 'main' into " + branch, verification: { verified: true } },
  });
  return f;
}

test('PR 299: accepts a verified sync from main after a keyed implementation', async () => {
  const f = withSync();
  f.pr.title = message;
  f.event.pull_request = structuredClone(f.pr);
  await f.metadata();
  assert.deepEqual(f.signatures, [sha]);
});

for (const [name, change] of Object.entries({
  'ordinary commit with copied sync subject': f => { f.commits[1].parents.pop(); },
  'unsigned sync': f => { f.commits[1].commit.verification.verified = false; },
  'sync from another PR commit': f => { f.commits[1].parents[1].sha = f.commits[0].sha; },
  'missing implementation parent': f => { f.commits[1].parents[0].sha = f.pr.base.sha; },
  'wrong target': f => { f.commits[1].commit.message += '-other'; },
  'bad underlying subject': f => { f.commits[0].commit.message = 'no key'; },
})) {
  test('refuses ' + name, async () => {
    const f = withSync();
    change(f);
    f.event.pull_request = structuredClone(f.pr);
    await assert.rejects(f.metadata());
  });
}

test('decline guard uses the verified source branch even after a title edit', () => {
  const guide = readFileSync(new URL('../../docs/agents/issue-tracker.md', import.meta.url), 'utf8');
  assert.match(guide, /For merged PRs only/);
  const source = guide.match(/against .(\^.*?\$)/)[1];
  const keyMatch = new RegExp(source.replace('{{issue.key}}', 'MS-109'));
  assert.ok(keyMatch.test(branch));
  assert.ok(!keyMatch.test('chore/MS-1090-jira-integration'));
  assert.ok(!keyMatch.test('chore/MS-5-other'));
  assert.match(guide, /Pull request declined \| Pending \| .*development\[pullrequests\]\.open = 0.*In Progress/);
});

test('review starts from a verified branch regardless of a later title correction', () => {
  const guide = readFileSync(new URL('../../docs/agents/issue-tracker.md', import.meta.url), 'utf8');
  assert.match(guide, /For created and declined PRs, remove only the title condition/);
  assert.match(guide, /Pull request created .*development\[pullrequests\]\.open > 0.*Pending/);
  assert.match(guide, /For merged PRs only, match .*pullRequest\.title/);
  assert.throws(() => validate({ ...good, title: 'Missing key' }), /title/);
  assert.equal(validate(good), 'MS-109');
});

test('the native metadata check runs independently for every PR edit without Jira secrets', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/jira-metadata.yml', import.meta.url), 'utf8');
  assert.match(yaml, /pull_request:\s+types: \[opened, edited, reopened, synchronize, ready_for_review\]/);
  assert.match(yaml, /name: jira \/ metadata/);
  assert.match(yaml, /pull-requests: read/);
  assert.match(yaml, /persist-credentials: false/);
  assert.match(yaml, /run: node scripts\/validate-jira.mjs/);
  assert.match(yaml, /run: node --test infra\/tests\/validate-jira.test.mjs/);
  assert.doesNotMatch(yaml, /pull_request_target|secrets\.|: write|environment:|\bif:|needs:|paths:|branches:/);
});

test('native validation accepts and rejects edits on the same head independently', async () => {
  const f = fixture();
  await f.metadata();
  f.event.pull_request.title = f.pr.title = 'missing key';
  await assert.rejects(f.metadata(), /title/);
  f.event.pull_request.title = f.pr.title = 'MS-109 — Correct title';
  await f.metadata();
});

test('metadata validation fails during GitHub API downtime', async () => {
  const f = fixture();
  f.githubStatus = 503;
  await assert.rejects(f.metadata(), /GitHub request failed/);
});

for (const [reason, change] of Object.entries({
  'outdated title': f => { f.pr.title += ' edited'; },
  'changed head': f => { f.pr.head.sha = 'd'.repeat(40); },
  'changed branch': f => { f.pr.head.ref = 'fix/MS-109-other'; },
  'changed base': f => { f.pr.base.sha = 'e'.repeat(40); },
  'wrong target': f => { f.pr.base.ref = f.event.pull_request.base.ref = 'dev'; },
  'missing event SHA': f => { delete f.event.pull_request.head.sha; },
  'wrong PR': f => { f.event.pull_request.number++; },
  'fork': f => { f.pr.head.repo.full_name = f.event.pull_request.head.repo.full_name = 'other/meetstudent'; },
  'shared head': f => { f.open.push({ number: 123, head: { sha } }); },
  'invalid commit': f => { f.commits[0].commit.message = 'fix: MS-5 unrelated'; },
})) {
  test('native check refuses ' + reason, async () => {
    const f = fixture();
    change(f);
    await assert.rejects(f.metadata(), error => !(error instanceof TypeError));
  });
}

for (const [reason, change] of Object.entries({
  'title changes': f => { f.pr.title += ' changed'; },
  'commit count changes': f => { f.pr.commits++; },
  'head becomes shared': f => { f.open.push({ number: 43, head: { sha } }); },
})) {
  test('native job rechecks when ' + reason + ' during validation', async () => {
    const f = fixture();
    f.onCommits = () => change(f);
    await assert.rejects(f.metadata(), /changed|shared/);
  });
}

test('metadata validates signed subjects on every commit page', async () => {
  const f = fixture();
  f.commits.unshift(...Array.from({ length: 100 }, (_, i) => ({
    sha: (i + 1).toString(16).padStart(40, '0'),
    commit: { message, verification: { verified: true } },
  })));
  f.pr.commits = f.commits.length;
  f.event.pull_request = structuredClone(f.pr);
  await f.metadata();
  f.commits[100].commit.message = 'fix: MS-5 unrelated';
  await assert.rejects(f.metadata(), /Commit 101/);
});

test('metadata refuses a main sync without a GitHub signature', async () => {
  const f = withSync();
  f.event.pull_request = structuredClone(f.pr);
  f.graphql.data.repository.object.signature.wasSignedByGitHub = false;
  await assert.rejects(f.metadata(), /could not confirm its signature/);
});
