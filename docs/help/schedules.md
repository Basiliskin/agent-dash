---
title: Schedules
group: Automate
order: 140
pages: schedules
---

A **schedule** makes the same card at set times and moves it to Ready, such as "check outdated packages every Monday at 9".

## Make one

On the **Schedules** page, click **New schedule**, or **Change** and **Delete** on one you have. Each schedule is a file `schedules/<name>.json` in the board's repo, so commit it like any other file. You can also write the file by hand:

```json
{ "cron": "0 9 * * 1", "title": "Check outdated packages", "goal": "List outdated npm packages and what upgrading each would break", "agent": "investigator", "work": "general" }
```

| Field | What it does |
| --- | --- |
| `cron` | When it runs: five fields (minute hour day month weekday), in this machine's time |
| `title`, `goal` | The card's title and goal |
| `template` or `agent` | Its chain; builder if neither |
| `work` | `"repo"` (the default) or `"general"` for no repo |
| `project` | The project it works in, by name, as on the Projects page; the board's default repo (`AGENT_BOARD_REPO`, see [Server settings](server-settings.md)) if left out |

The name is lowercase letters, digits and dashes.

## What you see

The Schedules page shows each schedule on a timeline, with when it runs in words, its next runs, the cards it made, and any problem with its file. A schedule whose project is missing or archived shows the problem and makes no card.

## How it runs

- The board reads the folder once a minute.
- Each run's card goes straight to Ready. While that card is not Done, later runs are skipped, and each skip shows in the card's trace.
- A new schedule never makes a card for a time that has passed, except within the last 2 minutes. To try one, set it to the next minute.
