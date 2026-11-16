---
title: Pull requests and merging
group: Use
order: 80
pages: board, archive
---

Agents never push. Your approval is the only thing that does. You need `gh` logged in for this ([Connect GitHub](github.md)).

## Approve

On a finished repo card, **Approve & open PR** pushes the card's branch and opens a draft pull request. The card moves to Done and shows under **To merge** on the Board.

If the card already has a pull request, for example after you sent it back, **Approve & update PR** pushes the new work to the same one.

For a repo whose `origin` is not on GitHub, or a branch with no commits, approving pushes nothing and opens no pull request: the card moves to Done and its branch stays on your machine.

## Merge PR

**Merge PR** on a card under To merge marks the pull request ready and squash-merges it on GitHub, with your `gh` login. The card moves into Done. If GitHub refuses, the reason shows under the button.

## Update from main

When a pull request falls behind the branch it merges into, **Update from main** brings it up to date. A clean merge is pushed to the pull request. If there are conflicts, the card goes back to work with a task that resolves them, and stops for your review again.

## Issues

If the card came from a GitHub issue, the board posts one comment on the issue with the pull request's link within a minute of your approval. See [GitHub issues](github-issues.md).
