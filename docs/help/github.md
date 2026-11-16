---
title: Connect GitHub
group: Set up
order: 20
pages: projects
---

The board uses the GitHub CLI, `gh`, with your login. Install it, then run:

```sh
gh auth login
```

With `gh` logged in, the board can:

- open a pull request when you approve a card ([Pull requests and merging](pull-requests.md));
- merge it with **Merge PR**;
- make cards from GitHub issues ([GitHub issues](github-issues.md)).

Without it, approving still works for repos whose `origin` is not on GitHub.

**Update from main** makes a merge commit, so set your git name and email if you have not:

```sh
git config --global user.name "Your Name"
git config --global user.email you@example.com
```

Agents never push. Only your approval does, and it pushes the card's branch only.
