---
title: Pull requests and merging
group: Use
order: 80
pages: board, archive
---

Agents never push. Your approval is the only thing that does. You need `gh` logged in for this ([Connect GitHub](github.md)).

## Approve

On a finished repo card, **Approve & open PR** pushes the card's branch and opens a draft pull request. The card moves to Done and shows under **To merge** on the Board.

The pull request's description is the card's goal followed by each finished task's handoff note. GitHub caps a description at 65,536 characters, so on a long chain the board leaves out the oldest notes first and says how many it left out. The goal and the last note always stay. The full notes are still on the card.

If the card already has a pull request, for example after you sent it back, **Approve & update PR** pushes the new work to the same one.

A card whose agents committed nothing says **No changes made**, with what its agent left to do, such as wait for another card. There is nothing to publish, so the button says **Finish without changes**: it moves the card to Done with no pull request. If the work is still to do, send the card back instead. Auto never finishes such a card for you.

For a repo whose `origin` is not on GitHub, approving pushes nothing and opens no pull request: the card moves to Done and its branch stays on your machine.

## Merge PR

**Merge PR** on a card under To merge marks the pull request ready and squash-merges it on GitHub, with your `gh` login. The card moves into Done. If GitHub refuses, the reason shows under the button.

Whichever way it is merged, here or on GitHub, the next card starts from main as it is on GitHub: the board fetches main before a card's first task, so you don't need to pull first. Your own copy of the repo stays as it is.

## Auto merge

Tick **Auto merge** in the New card form, or turn on the **Auto merge** switch on a repo card at any time until its pull request is merged, and the board merges the card's pull request for you, as **Merge PR** would. It works whether **Auto** is on or off, and after your approval or Auto's.

It waits until GitHub says the pull request can merge and every check passed. Until then the card says what it waits for, such as "Checks are still running" or "A check failed". The board asks GitHub about once a minute, as soon as you turn the switch on, and once more just before it merges. Whenever GitHub cannot be read, the card says "GitHub could not be read" with GitHub's error, and it waits rather than merging on an older answer until GitHub answers again. The pull request line under the switches is read again each time what Auto merge says changes, so the two agree.

When it is ready, the card shows **Merge the pull request** with a five-second countdown, **Undo** and **Send now**. **Undo** turns Auto merge off for the card, so the merge is yours until you turn it on again. If GitHub refuses the merge, for example because the branch needs a review, Auto merge turns off too, and the card says "Auto merge turned off:" with GitHub's reason until you set the switch again.

A failed check only makes it wait: after a send-back fixes the work and the card is approved again, it merges once the checks pass. If the pull request conflicts with main, **Auto** runs **Update from main** when it is on, even after you pressed Undo on the merge, and Auto merge merges once the fix is approved and clean. With Auto off, use **Update from main** yourself.

Auto merge checks only what GitHub reports. A repo with no checks merges as soon as GitHub can merge it.

## Update from main

When a pull request falls behind the branch it merges into, **Update from main** brings it up to date. A clean merge is pushed to the pull request. If there are conflicts, the card goes back to work with a task that resolves them, and stops for your review again. That task starts at once even when every slot is taken: the board pauses the running card least far through its chain and resumes it first when a slot frees.

## Issues

If the card came from a GitHub issue, the board posts one comment on the issue with the pull request's link within a minute of your approval. See [GitHub issues](github-issues.md).
