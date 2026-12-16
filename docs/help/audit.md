---
title: Audit a project
group: Automate
order: 145
pages: schedules
---

Problems in code no card touched, such as a missing owner check, a bug nobody hit yet or the same logic copied in five places, are found only by chance. The **audit** template runs the **auditor** agent over a whole project to find them, and turns each problem it can prove into a card for you.

## What it does

The auditor reads the project's `CLAUDE.md` and the decisions it points to, runs the checks, and tries the risky cases itself in a throwaway folder. It changes no files in the project.

It proposes a card only for a problem it can prove: a command that fails, a test it ran, a rule it quotes, or the places code is copied to. The proof goes in the card's goal, so the agent that fixes it can see it fail first. A suspicion it could not prove goes under **Risks** in its handoff note, without a card.

- **At most 5 cards a run**, most serious first: a security hole, then a bug, a broken project rule, a weak design, copied code. Other proven problems are listed one line each under **Found**.
- **No repeats.** It is told the project's cards that are not Done, and leaves out a problem one of them already covers.
- **Every card waits in Backlog.** Approving the audit makes the cards; none starts until you move it to Ready, unless the project's Backlog setting ticks **Auditor findings** ([Projects](projects.md)). Delete any you do not want.

With **Auto** on, the audit card is approved by itself like any finished card ([Auto](auto.md)); its cards still wait in Backlog, unless the project's Backlog setting ticks **Auditor findings** ([Projects](projects.md)).

## Run it weekly

Make a schedule on the **Schedules** page, or a file `schedules/audit-shop.json` ([Schedules](schedules.md)):

```json
{ "cron": "0 8 * * 1", "title": "Weekly audit", "goal": "Audit the project for bugs, security holes, weak designs and copied code", "template": "audit", "project": "Shop" }
```

One schedule per project you want audited. Each run is a real session and costs like any card; while one audit card is not Done, the next run is skipped.

To run one now, make a card with the **audit** template.

## The guardrails auditor

The **guardrails-auditor** is a different agent: it looks only for the project's written rules that nothing checks automatically, and reports them. It proposes no cards. Give it its own card or schedule.
