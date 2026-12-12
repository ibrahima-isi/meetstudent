import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { validate, checkPull, checkMetadata } from '../../scripts/validate-jira.mjs';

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
  const states = [];
  const jira = [];
  const env = { GITHUB_TOKEN: 'github-test', JIRA_EMAIL: 'ci@example.org', JIRA_API_TOKEN: 'jira-test' };
  const event = { number: pr.number, pull_request: structuredClone(pr) };
  const mock = { event, pr, open: [pr], commits, jira, states, env, issue: { key: 'MS-109' }, status: 200 };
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
      if (pathname.endsWith('/statuses/' + sha)) {
        const status = JSON.parse(options.body);
        assert.equal(options.method, 'POST');
        assert.equal(status.context, 'jira / validate');
        states.push(status.state);
        return Response.json({}, { status: 201 });
      }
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
    assert.ok(url.startsWith('https://api.atlassian.com/ex/jira/d46d31a0-1ca6-42b7-9859-32122243405c/rest/api/3/'));
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('ci@example.org:jira-test').toString('base64'));
    jira.push(new URL(url).pathname.split('/3/')[1]);
    if (url.endsWith('/myself')) return Response.json(mock.user ?? { accountId: 'test' });
    mock.onIssue?.();
    return Response.json(mock.issue, { status: mock.status });
  };
  mock.metadata = () => checkMetadata({ event, request, env: { GITHUB_TOKEN: env.GITHUB_TOKEN } });
  mock.run = (number = 42) => checkPull({ number, sha, env, request });
  return mock;
}

test('validates authenticated issue and publishes on PR head, treating metadata as data', async () => {
  const f = fixture();
  f.pr.title += ' $(false) <script>';
  await f.run();
  assert.deepEqual(f.jira, ['myself', 'issue/MS-109']);
  assert.deepEqual(f.signatures, []);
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
  assert.match(yaml, /group: jira-status-\$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(yaml, /statuses: write/);
  assert.match(yaml, /persist-credentials: false/);
  assert.match(yaml, /head\.repo\.full_name == github.repository && secrets.JIRA_API_TOKEN/);
});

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
  await f.run();
  assert.deepEqual(f.signatures, [sha]);
  assert.deepEqual(f.states, ['pending', 'success']);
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
    await assert.rejects(f.run());
    assert.deepEqual(f.jira, []);
    assert.deepEqual(f.states, ['pending', 'failure']);
  });
}

test('stale or closed events leave the old head untouched', async () => {
  for (const moved of [false, true]) {
    const f = fixture();
    if (moved) f.pr.head.sha = 'e'.repeat(40);
    else f.pr.state = 'closed';
    await assert.rejects(f.run());
    assert.deepEqual(f.states, []);
  }
});

test('a second open PR on page two prevents success until it moves away', async () => {
  const f = fixture();
  f.open.push(...Array.from({ length: 99 }, (_, n) =>
    ({ number: 100 + n, head: { sha: 'd'.repeat(40) } })));
  const other = { number: 43, head: { sha } };
  f.open.push(other);
  await assert.rejects(f.run(), /shared/);
  assert.deepEqual(f.states, ['pending', 'failure']);
  assert.deepEqual(f.jira, []);
  other.head.sha = 'e'.repeat(40);
  await f.run();
  assert.equal(f.states.at(-1), 'success');
});

test('a competing PR opened during the Jira call prevents success', async () => {
  const f = fixture();
  f.onIssue = () => f.open.push({ number: 43, head: { sha } });
  await assert.rejects(f.run(), /shared/);
  assert.deepEqual(f.states, ['pending', 'failure']);
});

test('missing PR in the live list cannot produce success', async () => {
  const f = fixture();
  f.open = [];
  await assert.rejects(f.run());
  assert.deepEqual(f.states, ['pending', 'failure']);
});

test('a failed metadata refresh invalidates a previous success on the same head', async () => {
  const f = fixture();
  await f.run();
  f.githubStatus = 503;
  await assert.rejects(f.run(), /GitHub request failed/);
  assert.deepEqual(f.states, ['pending', 'success', 'failure']);
});

test('both events for different PRs on one SHA refuse the shared result', async () => {
  const f = fixture();
  const other = { number: 43, head: { sha } };
  f.open.push(other);
  await assert.rejects(f.run(), /shared/);
  f.pr.number = 43;
  other.number = 42;
  await assert.rejects(f.run(43), /shared/);
  assert.deepEqual(f.states, ['pending', 'failure', 'pending', 'failure']);
});

for (const [name, change] of Object.entries({
  'personal signature on a manual merge': f => { f.sync.signature.wasSignedByGitHub = false; },
  'invalid GitHub signature': f => { f.sync.signature.isValid = false; },
  'missing signature': f => { f.sync.signature = null; },
  'different commit': f => { f.sync.oid = f.pr.base.sha; },
  'partial GraphQL response': f => { f.graphql.errors = [{ message: 'private details' }]; },
  'GitHub API unavailable': f => { f.graphqlStatus = 503; },
})) {
  test('no sync exception for ' + name, async () => {
    const f = withSync();
    change(f);
    await assert.rejects(f.run(), /GitHub/);
    assert.deepEqual(f.states, ['pending', 'failure']);
    assert.deepEqual(f.jira, []);
  });
}

test('checks the sync SHA even when a later implementation commit is the head', async () => {
  const f = withSync();
  const sync = 'd'.repeat(40);
  f.commits[1].sha = sync;
  f.sync.oid = sync;
  f.commits.push({ sha, commit: { message, verification: { verified: true } } });
  f.pr.commits++;
  await f.run();
  assert.deepEqual(f.signatures, [sync]);
  assert.equal(f.states.at(-1), 'success');
});

test('an edit between two stale runs on the same head must not lose its validation', async () => {
  const yaml = readFileSync(new URL('../../.github/workflows/jira.yml', import.meta.url), 'utf8');
  const group = yaml.match(/    concurrency:\n((?:      .+\n)+)/)?.[1];
  assert.match(group, /^      queue: max$/m);
  assert.match(group, /^      cancel-in-progress: false$/m);

  const f = fixture();
  await f.run();
  f.pr.title = 'invalid edit';
  const closed = fixture();
  closed.pr.number = 43;
  closed.pr.state = 'closed';
  await assert.rejects(closed.run(43), /Stale/);
  await assert.rejects(f.run(), /title/);
  await assert.rejects(closed.run(43), /Stale/);
  assert.deepEqual(closed.states, []);
  assert.deepEqual(f.states, ['pending', 'success', 'pending', 'failure']);
  f.pr.title = title;
  await f.run();
  assert.equal(f.states.at(-1), 'success');
});

for (const missing of [{ number: 43, head: {} }, { number: 43, head: { sha: 'abc' } },
  { head: { sha: 'c'.repeat(40) } }]) {
  test('an incomplete sibling prevents a green status: ' + JSON.stringify(missing), async () => {
    const f = fixture();
    f.open.push(missing);
    await assert.rejects(f.run(), /Incomplete open PR/);
    assert.deepEqual(f.states, ['pending', 'failure']);
    assert.deepEqual(f.jira, []);
  });
}

test('a failed lookup on a stale PR cannot overwrite another PR at the same SHA', async () => {
  const f = fixture();
  f.githubStatus = 503;
  f.open = [{ number: 43, head: { sha } }];
  await assert.rejects(f.run(), /GitHub request failed/);
  assert.deepEqual(f.states, []);
});

test('a moved head during the Jira lookup must not receive a late failure', async () => {
  const f = fixture();
  f.onIssue = () => { f.pr.head.sha = 'd'.repeat(40); };
  await assert.rejects(f.run());
  assert.deepEqual(f.states, ['pending']);
});

test('the workflow posts pending exactly once before validation', async () => {
  const f = fixture();
  f.env.JIRA_PENDING_SHA = sha;
  f.states.push('pending');
  await f.run();
  assert.deepEqual(f.states, ['pending', 'success']);
});

test('a checkout failure replaces a previous success only on the current PR head', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/jira.yml', import.meta.url), 'utf8');
  const job = workflow.split('\n  publish:\n')[1];
  const before = job.indexOf('STATE: pending');
  const checkout = job.indexOf('uses: actions/checkout');
  const cleanup = job.indexOf('STATE: failure');
  assert.ok(before >= 0 && before < checkout && checkout < cleanup);
  assert.match(job, /if: failure\(\) && steps\.checkout\.outcome != 'success'/);
  assert.match(job, /run: \*mark_status/);
  const script = job.match(/run: &mark_status \|\n((?:          .*\n)+)/)[1];
  // Execute the workflow body with a local gh function. No credentials or network.
  const stub = String.raw`
    attempts=0
    sleep() { (( ++attempts )); echo "retry" >&2; }
    gh() {
      case "$*" in
        *pulls/42)
          [[ "$LOOKUP" != offline && "$LOOKUP" != error && "$LOOKUP" != duplicate ]] || return 1
          [[ "$LOOKUP" != recover || "$attempts" -gt 0 ]] || return 1
          if [[ "$LOOKUP" == moved && "$attempts" -gt 0 ]]; then echo '{}'; else echo "$DETAIL"; fi;;
        *pulls\?state=open*) [[ "$LOOKUP" != offline && "$LOOKUP" != recover ]] || return 1; echo "$PAGES";;
        *statuses/*)
          [[ "$LOOKUP" != moved && "$LOOKUP" != retry_post || "$attempts" -gt 0 ]] || return 1
          echo "$*";;
        *) exit 2;;
      esac
    }
  `;
  function mark(state, owner, lookup = 'online', listedOwner = owner) {
    const pages = [[], [{ number: listedOwner, head: { sha } }]];
    if (lookup === 'duplicate') pages[0].push({ number: listedOwner, head: { sha: 'b'.repeat(40) } });
    return spawnSync('bash', ['-eo', 'pipefail', '-c', stub + script], {
      encoding: 'utf8', env: { PATH: process.env.PATH, STATE: state, HEAD_SHA: sha, PR_NUMBER: '42',
        LOOKUP: lookup, DETAIL: JSON.stringify({ state: 'open', number: 42, head: { sha: owner === 42 ? sha : 'f'.repeat(40) } }),
        PAGES: JSON.stringify(pages), GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: '123' }
    });
  }
  for (const state of ['pending', 'failure']) {
    const current = mark(state, 42);
    assert.equal(current.status, 0, current.stderr);
    assert.ok(current.stdout.includes('/statuses/' + sha));
    assert.ok(current.stdout.includes('state=' + state));
    assert.ok(current.stdout.includes('context=jira / validate'));
    const stale = mark(state, 43);
    // A definitive stale result must take precedence over a lagging list.
    assert.equal(mark(state, 43, 'online', 42).stdout, '');
    assert.equal(stale.stdout, '');
    assert.notEqual(stale.status, 0);
    assert.equal(mark(state, 42, 'error').status, 0);
    assert.equal(mark(state, 43, 'error').stdout, '');
    const duplicate = mark(state, 42, 'duplicate');
    assert.equal(duplicate.stdout, '');
    assert.notEqual(duplicate.status, 0);
    const offline = mark(state, 42, 'offline');
    assert.equal(offline.stdout, '');
    assert.notEqual(offline.status, 0);
    assert.equal(offline.stderr.match(/retry/g)?.length, 2);
    assert.match(offline.stderr, /Cannot publish jira/);
    for (const scenario of ['recover', 'retry_post']) {
      const retry = mark(state, 42, scenario);
      assert.equal(retry.status, 0, retry.stderr);
      assert.ok(retry.stdout.includes('state=' + state));
    }
    const moved = mark(state, 42, 'moved');
    assert.notEqual(moved.status, 0);
    assert.equal(moved.stdout, '');
  }
});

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

test('a mismatched PR number cannot publish approval even with the right SHA', async () => {
  const f = fixture();
  f.detail = { ...f.pr, number: 43 };
  await assert.rejects(f.run(), /Incomplete/);
  assert.deepEqual(f.jira, []);
});

test('a commit with an invalid SHA fails even when the tip is present', async () => {
  const f = fixture();
  f.pr.commits = 2;
  f.commits.unshift({ ...f.commits[0], sha: 'bad' });
  await assert.rejects(f.run(), /Incomplete/);
  assert.deepEqual(f.states, ['pending', 'failure']);
});

for (const timing of ['before Jira', 'after Jira']) {
  test('detects a repeated PR number at the page boundary ' + timing, async () => {
    const f = fixture();
    f.open.push(...Array.from({ length: 99 }, (_, i) =>
      ({ number: 100 + i, head: { sha: i.toString(16).padStart(40, '0') } })));
    const repeat = () => f.open.push({ number: 198, head: { sha: 'b'.repeat(40) } });
    if (timing === 'before Jira') repeat();
    else f.onIssue = repeat;
    await assert.rejects(f.run(), /Repeated PR/);
    assert.deepEqual(f.states, ['pending', 'failure']);
    if (timing === 'before Jira') assert.deepEqual(f.jira, []);
  });
}

test('a conflicting page cannot authorize a failure when the detail endpoint is unavailable', async () => {
  const f = fixture();
  f.githubStatus = 503;
  f.open.push({ number: 42, head: { sha: 'd'.repeat(40) } });
  await assert.rejects(f.run());
  assert.deepEqual(f.states, []);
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
  assert.match(yaml, /run: node scripts\/validate-jira.mjs --metadata/);
  assert.doesNotMatch(yaml, /pull_request_target|secrets\.|: write|environment:|\bif:|needs:|paths:|branches:/);
});

test('a native job rejects a title edit on an already green SHA without writing a status', async () => {
  const f = fixture();
  await f.run();
  const writes = [...f.states];
  const lookups = [...f.jira];
  f.event.pull_request.title = f.pr.title = 'missing key';
  await assert.rejects(f.metadata(), /title/);
  f.event.pull_request.title = f.pr.title = 'MS-109 — Correct title';
  await f.metadata();
  assert.deepEqual(f.states, writes);
  assert.deepEqual(f.jira, lookups);
});

test('the native job fails during API downtime even when an old status remains green', async () => {
  const f = fixture();
  await f.run();
  f.githubStatus = 503;
  await assert.rejects(f.metadata(), /GitHub request failed/);
  assert.deepEqual(f.states, ['pending', 'success']);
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
    assert.deepEqual(f.states, []);
    assert.deepEqual(f.jira, []);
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
    assert.deepEqual(f.states, []);
    assert.deepEqual(f.jira, []);
  });
}
