# Issue tracker — Jira MS

## Before any implementation

1. Search [MS](https://groupeisi-ibrahimadiallo.atlassian.net/jira/software/projects/MS/boards/7) by key if supplied, then by summary, synonyms, Epic and spec path, including closed work. Check scope, duplicates, delivery evidence on `main` and blockers. If work already shipped, identify the actual gap first.
2. Reuse the matching active ticket. For missing work, choose the correct Epic and create the work item in Jira. Retrieve the saved issue and verify its exact key, project, parent and scope. Stop on missing access or ambiguity. Never guess a key, implement an Epic directly, reopen Done automatically or rewrite historical tickets.
3. Claim the ticket in Jira. Follow [GitHub Flow](../../AGENTS.md) for the isolated worktree, signed commits, PR authorization and delivery. Use a single primary `MS-[1-9][0-9]*` key throughout. For example, [MS-109](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-109) tracks the Jira integration. Preserve TDD and review the diff and tests before reporting.
4. Jira owns progress, blockers, discussion and delivery links. Use the code on `main` to verify what is implemented. A checked task can still await merge. Only identify a PR as final after verifying the full scope and other PRs under [native automation](#native-jira-automation).

## Versioned specifications and ticket progress

- Keep `.scratch/<feature>/spec.md`, `issues/<NN>-<slug>.md` and `completion.md` together in Git. Link the verified Epic or ticket in the spec and the precise Jira issue near the top of each numbered ticket. Keep local identities, decisions, comments and relative `Blocked by` links. Mirror dependencies in Jira. Preserve the original records for GitHub #99 and #100–#129. New implementation against them still requires Jira.
- For each ticket, save its local file and immediately save its checklist entry before creating the next ticket. Use one `completion.md` per spec, only one Markdown checkbox and the exact Jira title per line, e.g. `- [ ] Rendre obligatoire la traçabilité Jira dans le workflow GitHub`. No headings, keys, links, evidence or status notes in the checklist. Match by the linked ticket file on reruns to avoid duplicates. Reconcile any failed write before continuing.
- Read the ticket, spec and checklist on resume. Check the box only after implementation and required verification. Keep verification evidence in unit, integration and smoke tests. Uncheck reopened work and explain in Jira. After all deliveries are confirmed, freeze the file for owner review. Only the owner deletes it.
- For wayfinding, keep notes, decisions and open questions in `map.md`. Select an unclaimed, unblocked Jira ticket by priority and dependency order. Keep [triage labels](triage-labels.md) separate from workflow statuses.

### Existing spec and checklist references

This index links each original spec and its adjacent checklist without rewriting history. Ranges correspond in order. For retrospective records only the listed scope is supported.

| Spec | Checklist | Jira correspondence |
| --- | --- | --- |
| [p2-backlog](../../.scratch/p2-backlog/spec.md) | [01–15](../../.scratch/p2-backlog/completion.md) | [MS-89](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-89) through [MS-103](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-103) |
| [s3-production-cutover](../../.scratch/s3-production-cutover/spec.md) | [01–04](../../.scratch/s3-production-cutover/completion.md) | [MS-104](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-104) through [MS-107](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-107) |
| [coolify-deploy](../../.scratch/coolify-deploy/spec.md) | [Tracking](../../.scratch/coolify-deploy/completion.md) | [MS-65](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-65) deployment, [MS-66](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-66) backups |
| [portable-media-storage](../../.scratch/portable-media-storage/spec.md) | [Tracking](../../.scratch/portable-media-storage/completion.md) | [MS-61](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-61) storage, MS-66 backups, [MS-62](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-62) transfer and rollback |
| [prod-cleanup](../../.scratch/prod-cleanup/spec.md) | [Tracking](../../.scratch/prod-cleanup/completion.md) | [MS-67](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-67) covers Dependabot (#263). No confirmed one-to-one mapping for the remaining historical cleanup. |

## Native Jira automation

Use GitHub for Atlassian and Jira Automation alone for transitions. In Jira's app settings confirm the GitHub installation includes `ibrahima-isi/meetstudent`, sync is healthy and the Development panel shows the correct repository. Check both global and MS project automation, including disabled and multi-project rules and workflow triggers. Edit existing equivalents in place. Stop if the inventory is incomplete. Inspect the [audit log](https://support.atlassian.com/cloud-automation/docs/view-execution-data-for-a-rule/) by issue key and event time. Check each execution's trigger and transition, including rules reacting to a status change. Never transition on commit creation or reopen Done on merge, branch or PR events. A commit followed by Done, or Done followed immediately by Open, requires checking every matching execution before re-enabling transitions.

An authorized administrator can also [list and inspect rules](https://developer.atlassian.com/cloud/automation/rest/api-group-rule-management/) using `GET https://api.atlassian.com/automation/public/jira/d46d31a0-1ca6-42b7-9859-32122243405c/rest/v1/rule/summary`. Follow every `links.next` and inspect `GET .../rule/{ruleUuid}` for matching triggers and scopes including project `10006`. Keep administrative authentication separate from CI.

Before the pilot verify that active tickets have an empty Resolution. If a legacy rule reopened a resolved ticket, reconcile its actual status with the owner and [clear the resolution on authorized reopening](https://support.atlassian.com/jira-cloud-administration/docs/configure-advanced-issue-workflows/). The guard below deliberately excludes resolved issues.

In MS → Project settings → Automation, prepare disabled single-project rules. Use an actor with Browse Projects, View Development Tools and Transition Issues plus workflow permissions. Test with the actor. Leave rule chaining off. For each rule add the trigger, these conditions, then **Transition issue** to the destination below.

1. Use [development smart values](https://support.atlassian.com/cloud-automation/docs/jira-smart-values-development/). For branch creation compare `{{branch.repository.url}}` to `https://github.com/ibrahima-isi/meetstudent` and regex-match `{{branch.name}}` against `^(feature|fix|refactor|chore|docs)/{{issue.key}}-[a-z0-9]+(-[a-z0-9]+)*$`. Compare decoded canonical URLs if the integration encodes them.
2. For every PR trigger require `{{pullRequest.url}}` to match `^https://github[.]com/ibrahima-isi/meetstudent/pull/[1-9][0-9]*$`, `{{pullRequest.destinationBranch}}` equal to `main`, and `{{pullRequest.sourceBranch.url}}` to start with `https://github.com/ibrahima-isi/meetstudent/tree/`. Apply the same branch regex to `{{pullRequest.sourceBranch}}`. For merged PRs only, match `{{pullRequest.title}}` to `^(?!.*\bMS-[0-9]+\b.*\bMS-[0-9]+\b)(?:(?:feat|fix|refactor|docs|test|chore|ci)(?:\([^()\r\n]+\))?!?: )?{{issue.key}} +[^\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff].*$`. For created and declined PRs, remove only the title condition from **MS — Code Review** and **MS — Resume Development**. Use the exact source branch key to identify the ticket. Keep all repository, destination, status, duplicate and open-count conditions below. Jira's [created trigger](https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/) does not replay on a title edit. A verified open PR enters Pending even with a malformed title. CI must reject it until corrected, and the merge rule still requires the corrected title. Check the actual smart values in the audit log before enabling. Missing or ambiguous values must stop the rule.
3. Re-fetch issue data, apply the following JQL condition plus the source and event guards below immediately before transitioning. Check all duplicate links, including tickets with other link types. If local duplicate link names differ, adjust and test the filter first.

```jql
project = MS AND issuetype != Epic AND resolution IS EMPTY
AND (issueLinkType NOT IN ("duplicates", "is duplicated by") OR issueLinkType IS EMPTY)
```

| Trigger | Allowed current status | Extra condition | Destination |
| --- | --- | --- | --- |
| Branch created | Backlog, Selected for Development | Branch matches above | In Progress |
| Pull request created | Open, Backlog, Selected for Development, In Progress | `development[pullrequests].open > 0` | Pending (review) |
| Pull request merged | In Progress, Pending | Final marker below and `development[pullrequests].open = 0` | Done |
| Pull request declined | Pending | `development[pullrequests].open = 0` | In Progress |

Before an authorized final merge, the owner adds exactly one Jira label `final-pr-<number>` after verifying all deliverables, tests and linked PRs. For merge require JQL `labels = "final-pr-{{pullRequest.url.substringAfterLast("/")}}"`. Intermediate merges never qualify. Remove obsolete markers on scope changes. Neither the label nor a transition authorizes a merge.

**Qualification.** First log only, limited to the pilot key. Use `key = MS-109` while active, or a verified follow-up issue if MS-109 is closed. Check repository, source, destination, actor and current open count against GitHub. Confirm a wrong repo, fork, wrong base, Epic, duplicate, Done issue and unmarked merge cause no transition. Test repeated and out-of-order events, including a late branch after review, a decline with another PR open, and a decline after removing the key from the title. Open a pilot PR with a missing title key, correct it and confirm a single Pending transition and a new successful CI check. For a previously missed transition, verify the open PR and all guards against GitHub before manually reconciling the active ticket to Pending. For delayed indexing or unavailable data, stop and reconcile against the live PR and audit log. Never infer completion from an empty smart value.

Once filters are verified, enable transitions only on the active pilot issue, confirm the branch, signed commit and authorized PR in Development, and compare each event with the audit log and status history. A local branch produces no Jira event. If an event predates activation, reconcile it manually. Test decline and final delivery only with owner authorization. Remove the pilot filter only after successful qualification.
