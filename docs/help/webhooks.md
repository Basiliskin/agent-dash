---
title: Webhooks
group: Automate
order: 150
pages: schedules
---

A **webhook** lets a program on this machine ask for a card, such as a build script calling the board when the build fails.

## Make one

On the **Schedules** page, click **New webhook**. It writes `webhooks/<name>.json`, shaped like a schedule without `cron`, and makes a secret the board keeps in its data folder, never in the repo. The page shows the call to make, with **Copy call**. **New secret** replaces the secret and stops the old one at once.

You can also write the file by hand and name `secretEnv`, an environment variable of the board's server that holds the secret:

```json
{ "secretEnv": "BUILD_HOOK_SECRET", "title": "Build failed", "goal": "Find why the build failed and fix it", "template": "build" }
```

## Call it

```sh
curl -X POST -H "x-agent-board-secret: $BUILD_HOOK_SECRET" -H 'content-type: application/json' \
  -d '{"text":"tsc: 3 errors in src/app.ts"}' http://localhost:4311/webhooks/build-failed
```

- `text` is optional, up to 20,000 characters, and is added to the card's goal.
- The card goes straight to Ready. While it is not Done, later calls are skipped, and each skip shows in its trace.
- The answer is `202` with whether a card was made or the call skipped.

## When a call fails

| Answer | Why |
| --- | --- |
| 403 | The call did not come from this machine |
| 401 | The secret is wrong or missing |
| 404 | No webhook has that name |
| 422 | The webhook's file, secret or project has a problem; the Schedules page says which |

A new or changed file needs no restart. A new `secretEnv` variable needs the board restarted with it set; keep it in the board's env file, which agents never get ([Server settings](server-settings.md)).
