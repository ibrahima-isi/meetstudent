import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'ibrahima-isi/meetstudent';
const github = 'https://api.github.com/repos/' + repo;
const branchPattern = /^(?:feature|fix|refactor|chore|docs)\/(MS-[1-9]\d*)-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const subjectPattern = /^(?:feat|fix|refactor|docs|test|chore|ci)(?:\([^()\r\n]+\))?!?: (.+)$/;

const isSha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const isPrNumber = value => Number.isSafeInteger(value) && value > 0;

export function validate({ branch, base, title, messages }) {
  if (base !== 'main') throw new Error('Target main.');
  const key = branchPattern.exec(branch)?.[1];
  if (!key) throw new Error('Expected type/MS-<positive integer>-short-description.');
  function matches(line, allowPlainTitle = false) {
    const text = subjectPattern.exec(line)?.[1] ?? (allowPlainTitle ? line : '');
    return text.startsWith(key) && /^ +\S/.test(text.slice(key.length))
      && line.match(/\bMS-\d+\b/g)?.length === 1;
  }
  if (!matches(title, true)) throw new Error('Expected the branch Jira key and description in the PR title.');
  if (!messages.length) throw new Error('No commits.');
  for (const [index, message] of messages.entries()) {
    const subject = message.split(/\r?\n/, 1)[0];
    if (!matches(subject)) {
      throw new Error('Commit ' + (index + 1) + ' needs a Conventional Commit subject with the branch Jira key.');
    }
  }
  return key;
}

async function json(request, url, authorization, body) {
  let response;
  try {
    response = await request(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) return await response.json();
  } catch {
    // Don't reflect response bodies, URLs or authorization headers into Actions logs.
    throw new Error('GitHub request unavailable or invalid response.');
  }
  throw new Error('GitHub request failed (HTTP ' + response.status + ').');
}

// REST verification alone also accepts personal signing keys. Only GitHub's
// own verified signature can qualify a main sync for the subject exception.
async function verifySyncSignature(oid, request, auth) {
  const result = await json(request, 'https://api.github.com/graphql', auth, {
    query: `query SyncSignature($oid: GitObjectID!) {
      repository(owner: "ibrahima-isi", name: "meetstudent") {
        object(oid: $oid) { ... on Commit { oid signature { isValid wasSignedByGitHub } } }
      }
    }`,
    variables: { oid },
  });
  const commit = result?.data?.repository?.object;
  if (result?.errors?.length || commit?.oid !== oid || commit?.signature?.isValid !== true
      || commit.signature.wasSignedByGitHub !== true) {
    throw new Error('GitHub could not confirm its signature on the sync commit.');
  }
}

async function readMessages(get, pr, verifySync) {
  // GitHub caps List commits on a pull request at 250, even with pagination.
  if (!Number.isInteger(pr.commits) || pr.commits < 1 || pr.commits > 250) {
    throw new Error('Expected 1–250 commits. Split larger PRs.');
  }
  const commits = [];
  for (let page = 1; page <= Math.ceil(pr.commits / 100); page++) {
    commits.push(...await get('/commits?per_page=100&page=' + page));
  }
  const ids = new Set(commits.map(c => c.sha));
  if (commits.length !== pr.commits || ids.size !== pr.commits || !ids.has(pr.head.sha)
      || commits.some(c => !isSha(c.sha))) {
    throw new Error('Incomplete or changing commit history.');
  }
  const messages = [];
  for (const [index, { sha, commit, parents }] of commits.entries()) {
    if (commit.verification?.verified !== true) {
      throw new Error('Unverified signature on commit ' + (index + 1) + '.');
    }
    // GitHub's Update branch merge is a sync, not an implementation commit.
    // In the complete PR history, a parent outside the set is reachable from main.
    if (commit.message === "Merge branch 'main' into " + pr.head.ref
        && parents?.length === 2 && ids.has(parents[0].sha)
        && isSha(parents[1].sha) && !ids.has(parents[1].sha)) {
      await verifySync(sha);
      continue;
    }
    messages.push(commit.message);
  }
  return messages;
}

// Require an unambiguous association between a PR and its head.
async function openPulls(api) {
  // Validate the complete snapshot before using it, including on a failed PR lookup.
  const heads = new Map();
  for (let page = 1; ; page++) {
    const pulls = await api('/pulls?state=open&per_page=100&page=' + page);
    if (!Array.isArray(pulls)) throw new Error('Invalid list of open PRs.');
    for (const pull of pulls) {
      if (!isPrNumber(pull?.number) || !isSha(pull.head?.sha)) throw new Error('Incomplete open PR metadata.');
      if (heads.has(pull.number)) throw new Error('Repeated PR in open list. Run again.');
      heads.set(pull.number, pull.head.sha);
    }
    if (pulls.length < 100) return heads;
  }
}

async function requireUniqueHead(api, number, sha) {
  const heads = await openPulls(api);
  if (heads.get(number) !== sha) throw new Error('Unable to confirm the open PR head.');
  for (const [otherNumber, otherSha] of heads) {
    if (otherNumber !== number && otherSha === sha) {
      throw new Error('Head shared by multiple PRs. Separate them and rerun.');
    }
  }
}

function githubClient(number, sha, env, request) {
  if (!env.GITHUB_TOKEN || !isPrNumber(number) || !isSha(sha)) {
    throw new Error('Missing GitHub credentials or invalid event.');
  }
  const auth = 'Bearer ' + env.GITHUB_TOKEN;
  const api = path => json(request, github + path, auth);
  const get = (path = '') => api('/pulls/' + number + path);
  return { api, get, auth, verifySync: oid => verifySyncSignature(oid, request, auth) };
}

function assertSamePull(expected, actual) {
  if (actual?.state !== 'open' || actual.number !== expected.number
      || actual.head?.sha !== expected.head.sha || actual.head.ref !== expected.head.ref
      || actual.head.repo?.full_name !== repo || expected.head.repo?.full_name !== repo
      || actual.base?.ref !== expected.base.ref || actual.base.sha !== expected.base.sha
      || actual.base.repo?.full_name !== repo || expected.base.repo?.full_name !== repo
      || actual.title !== expected.title) {
    throw new Error('PR changed during validation. Run again.');
  }
}

async function inspectPull({ api, get, verifySync }, pr) {
  if (pr.head.repo?.full_name !== repo || pr.base?.repo?.full_name !== repo) {
    throw new Error('Expected a same-repository PR.');
  }
  await requireUniqueHead(api, pr.number, pr.head.sha);
  return validate({
    branch: pr.head.ref, base: pr.base.ref, title: pr.title,
    messages: await readMessages(get, pr, verifySync),
  });
}

async function confirmCurrent({ api, get }, pr) {
  await requireUniqueHead(api, pr.number, pr.head.sha);
  const latest = await get();
  assertSamePull(pr, latest);
  if (latest.commits !== pr.commits) throw new Error('PR changed during validation. Run again.');
}

export async function checkMetadata({ event, env = process.env, request = fetch }) {
  const expected = event?.pull_request;
  if (expected?.number !== event?.number || !isSha(expected?.base?.sha)) {
    throw new Error('Incomplete PR event.');
  }
  const client = githubClient(event.number, expected.head?.sha, env, request);
  const pr = await client.get();
  assertSamePull(expected, pr);
  await inspectPull(client, pr);
  await confirmCurrent(client, pr);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    await checkMetadata({ event });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
