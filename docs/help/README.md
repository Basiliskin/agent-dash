# Help articles

These files are the board's help: the Help page, the `?` drawer on each page and the Getting started checklist all read them. They are for someone **using** the board. How to develop, test and debug the board itself is in `docs/playbook.md`; keep it there.

This README is not an article.

## An article

One Markdown file per article, named for its id (`auto.md` is the article `auto`). It starts with a header:

```markdown
---
title: Auto
group: Use
order: 60
pages: board, settings
---
```

| Field | What it does |
| --- | --- |
| `title` | The article's name in the contents list and the drawer |
| `group` | Where it sits in the contents: `Get started`, `Set up`, `Use`, `Automate`, `Fix` or `Reference`, in that order |
| `order` | Its place in the whole list, lowest first, across groups; leave gaps of 10 |
| `pages` | The sidebar pages whose `?` drawer shows it, from `board`, `routines`, `archive`, `projects`, `fleet`, `stats`, `agents`, `schedules`, `settings`, comma-separated. The first is where its "Go to" link leads. Leave it out for an article no page shows |

The body is plain Markdown: headings from `##`, lists, tables, code and links. Link to another article by its file, `[Auto](auto.md)`.

## Getting started

`getting-started.md` is the checklist. Each `##` heading in it is one step, in order, and the step's id is that heading as a slug, such as `make-your-first-card`. The board ticks each step itself, from what it sees: `claude` runs, a project exists, `gh` is logged in, a card was made, a task started, a card reached Done. Which fact ticks which step is decided in code, by the step's id (`apps/server/src/domain/help.ts`), so renaming a heading or adding a step needs a change there too; a test fails until they match. A heading ending in "(optional)" does not keep the checklist open. The checklist shows at the top of the Help page until every other step is done.

## Writing them

- Use the words in `GLOSSARY.md`, and the board's own labels for buttons and pages, exactly as the board shows them.
- Write for someone using the board, not changing its code: no database queries, test commands or source paths.
- When a change to the board changes what an article says, change the article in the same pull request.
