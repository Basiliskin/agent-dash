---
title: Routines
group: Automate
order: 142
pages: routines
---

A **routine** reads your work outside the board at set times, such as pull requests waiting on your review or your Jira issues, and gives you a **briefing**. It never makes a card, so nothing it finds shows on the Board. For cards made at set times, use a [schedule](schedules.md).

## Make one

Write a file `routines/<name>.json` in the board's repo by hand, such as `routines/morning.json`:

```json
{
  "cron": "0 9 * * 1-5",
  "title": "Morning check",
  "instructions": "In acme/shop and acme/api, list open pull requests waiting on my review, and my own with failing checks. In Jira, list my open issues in project SHOP. A review older than two days needs me.",
  "model": "sonnet",
  "costLimitUsd": 1
}
```

| Field | What it does |
| --- | --- |
| `cron` | When it runs: five fields (minute hour day month weekday), in this machine's time |
| `title` | Its name on the page |
| `instructions` | What to watch and what counts as needing you, in your own words. Name each GitHub repo as `owner/name` |
| `model` | The Claude model; `sonnet` if left out |
| `costLimitUsd` | The most one briefing may cost, in US dollars; 1 if left out |

The board reads the folder once a minute. A file it cannot use, such as one with a misspelled field, shows on the page with the reason and makes no briefings.

## The Routines page

Each routine shows when it runs in words, its next time, what it spent this month, and its briefings, newest first. **Run now** makes a briefing without waiting. Opening a briefing marks it Read; **Mark all read** marks them all.

The number beside **Routines** in the sidebar counts the routines whose newest briefing is unread and either has something under Needs you or is Failed. An older unread one stops counting once a newer one exists. The Board's Needs you does not count briefings.

If the board was off when a routine was due, it makes that briefing at its next start, once, when the time was within the last 24 hours. A time that comes while the previous briefing is still being made is skipped.

## What a briefing shows

- A summary in one line, starting with what changed: "2 new, 1 resolved, 3 still waiting".
- **Needs you**, then **FYI** and **All clear**: each item links to its pull request or issue, with a tag for what changed, explained below.
- **Not checked**: items that were waiting and could not be looked at this time.
- **What you could do**: suggestions, with numbered steps where they take more than one.
- **What went wrong, and how to fix it**, when it is Partial or Failed.
- **Not connected**: accounts you have not set up. A briefing without them can still be complete.

**Partial** means something could not be read or had to be left out; the rest still shows. **Failed** means there is nothing to trust in it: no account could be read, or the run was stopped. The board does not try again by itself: follow the steps and press **Run now**, or wait for the next time.

## New, Still open and Resolved

Each briefing is compared with the routine's last one that did not fail:

| Tag | What it means |
| --- | --- |
| **New** | It was not waiting last time |
| **Still open (3 days)** | It was under Needs you or FYI before and still is. The days count from the briefing that first showed it |
| **Resolved** | It was waiting, and is now all clear or no longer among what the routine watches. It shows as Resolved once |

An item is matched by its pull request, issue or Jira key, so a new title or wording does not make it New. An item that was all clear last time and still is has no tag.

- A routine's first briefing, and the first after you change its `instructions`, shows everything as New.
- A Failed briefing changes nothing: the next one is compared with the last that did not fail.
- When GitHub or Jira could not be fully read, a waiting item missing from the briefing goes under **Not checked**, not Resolved. It keeps its days for when it can be looked at again.
- When GitHub or Jira could not be read at all, or is not connected, all its waiting items go under **Not checked**, whatever the agent says of them.

## It only reads

A routine cannot change anything: it cannot comment, merge, move an issue, run commands or open files. The board enforces this, and nothing in the file can widen it. The suggestions are yours to do.

Briefings are written by an agent from text other people wrote, so open the item before you act on what one says.

## Connected accounts

| Account | How it is connected |
| --- | --- |
| GitHub | The `gh` login on the machine the board runs on, on github.com only ([Connect GitHub](github.md)) |
| Jira | `tools/atlassian.json` and its token ([Jira](jira.md)) |

Jira issues can become cards with an ordinary API token even when Atlassian's MCP server offers it no Jira tools. A routine needs that server's tools, so its briefing is then Partial, or Failed when Jira is all it has, and says why.

## What it costs

Each briefing shows what its session cost, and uses your Claude plan like any other session. It stops at its `costLimitUsd`, after 60 turns or after 15 minutes, whichever comes first, and is then Failed.

Under each routine is what its briefings made this calendar month cost in all, Failed ones and those of **Run now** included. It starts again on the 1st, in this machine's time. A briefing that was cut off before its session told its cost shows none, and is not in the total.

To spend less, run it less often or ask for fewer repos and projects.
