import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'ibrahima-isi/meetstudent';
const github = 'https://api.github.com/repos/' + repo;
const jira = 'https://api.atlassian.com/ex/jira/d46d31a0-1ca6-42b7-9859-32122243405c/rest/api/3';
const branchPattern = /^(?:feature|fix|refactor|chore|docs)\/(MS-[1-9]\d*)-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const subjectPattern = /^(?:feat|fix|refactor|docs|test|chore|ci)(?:\([^()\r\n]+\))?!?: (.+)$/;

export function validate({ branch, base, title, messages }) {
  if (base !== 'main') throw new Error('Target main.');
  const key = branchPattern.exec(branch)?.[1];
  if (!key) throw new Error('Expected type/MS-<positive integer>-short-description.');
  const matches = text => text?.startsWith(key + ' ') && text.slice(key.length).trim()
    && text.match(/\bMS-\d+\b/g)?.length === 1;
  if (!matches(title)) throw new Error('Start the PR title with the branch Jira key and a description.');
  if (!messages.length) throw new Error('No commits.');
  for (const [index, message] of messages.entries()) {
    const subject = message.split(/\r?\n/, 1)[0];
    if (!matches(subjectPattern.exec(subject)?.[1])) {
      throw new Error('Commit ' + (index + 1) + ' needs a Conventional Commit subject with the branch Jira key.');
    }
  }
  return key;
}

async function json(request, url, authorization, body) {
  const service = url.startsWith(jira) ? 'Jira' : 'GitHub';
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
    throw new Error(service + ' request unavailable or invalid response.');
  }
  throw new Error(service + ' request failed (HTTP ' + response.status + ').');
}

async function verifyTicket(key, env, request) {
  if (!env.JIRA_EMAIL || !env.JIRA_API_TOKEN) throw new Error('Missing Jira credentials.');
  const auth = 'Basic ' + Buffer.from(env.JIRA_EMAIL + ':' + env.JIRA_API_TOKEN).toString('base64');
  // An issue can be publicly readable. Verify the identity independently.
  const user = await json(request, jira + '/myself', auth);
  if (!user.accountId) throw new Error('Jira authentication required.');
  const issue = await json(request, jira + '/issue/' + key + '?fields=project', auth);
  if (issue.key !== key) throw new Error('Jira did not return the exact issue.');
}

async function readMessages(get, pr) {
  // GitHub caps List commits on a pull request at 250, even with pagination.
  if (!Number.isInteger(pr.commits) || pr.commits < 1 || pr.commits > 250) {
    throw new Error('Expected 1–250 commits. Split larger PRs.');
  }
  const commits = [];
  for (let page = 1; page <= Math.ceil(pr.commits / 100); page++) {
    commits.push(...await get('/commits?per_page=100&page=' + page));
  }
  const ids = new Set(commits.map(c => c.sha));
  if (commits.length !== pr.commits || ids.size !== pr.commits || !ids.has(pr.head.sha)) {
    throw new Error('Incomplete or changing commit history.');
  }
  return commits.map(({ commit }, index) => {
    if (commit.verification?.verified !== true) {
      throw new Error('Unverified signature on commit ' + (index + 1) + '.');
    }
    return commit.message;
  });
}

export async function checkPull({ number, sha, env = process.env, request = fetch }) {
  if (!env.GITHUB_TOKEN || !Number.isSafeInteger(number) || number < 1 || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error('Missing GitHub credentials or invalid event.');
  }
  const auth = 'Bearer ' + env.GITHUB_TOKEN;
  const get = (path = '') => json(request, github + '/pulls/' + number + path, auth);
  // pull_request_target jobs run on main. Publish the required context on the PR head.
  const publish = state => json(request, github + '/statuses/' + sha, auth, {
    context: 'jira / validate', state,
    target_url: 'https://github.com/' + repo + '/actions/runs/' + env.GITHUB_RUN_ID,
  });

  await publish('pending');
  try {
    const pr = await get();
    if (pr.state !== 'open' || pr.head.sha !== sha || pr.head.repo?.full_name !== repo) {
      throw new Error('Expected an open, current, same-repository PR.');
    }
    const key = validate({
      branch: pr.head.ref, base: pr.base.ref, title: pr.title,
      messages: await readMessages(get, pr),
    });
    await verifyTicket(key, env, request);
    const latest = await get();
    if (latest.state !== 'open' || latest.head.sha !== sha || latest.head.ref !== pr.head.ref
        || latest.base.ref !== pr.base.ref || latest.base.sha !== pr.base.sha
        || latest.title !== pr.title || latest.commits !== pr.commits) {
      throw new Error('PR changed during validation. Run again.');
    }
    await publish('success');
  } catch (error) {
    await publish('failure');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    await checkPull({ number: event.number, sha: event.pull_request.head.sha });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
