# Ventriee Vision

The product this repository is actually building, distilled from
`docs/archive/VENTRIEE_MASTER_PROMPT.md` and kept honest about the distance between the two.

## One sentence

A local-first studio where the owner describes software, and a small team of AI workers
plans it, builds it, reviews it, verifies it in a real browser, and reports what is
genuinely done, on the owner's machine, with the owner's keys.

## The owner

One person, on their own workstation. Not a team, not a tenant. They own the code, the
credentials and the decisions. They want working software, not mockups, and they want to
be told the truth about what failed.

That single constraint drives most of the design: no multi-tenant abstraction, no
permission matrix, no billing, no seats. Every surface answers "what is happening right
now, and what needs me?".

## The five promises

1. **It builds the real thing.** Files on disk, dependencies installed, a dev server
   that starts, a page that renders. A run that produced nothing must say it produced
   nothing.
2. **It verifies instead of asserting.** Evidence comes from the file system, the
   typechecker, the test runner, the browser and the scanners. A worker's own claim is
   not evidence, and the UI never presents it as such.
3. **It says what it does not know.** No independent reviewer available means the task
   is marked "accepted on evidence alone". No compliance screen result means "not
   checked", never "compliant".
4. **It never spends or deletes without the owner.** Paid calls need a configured key and
   a cap; deploying, deleting and scope changes stop and ask. Secrets stay in the main
   process.
5. **It stays a plain open-source IDE.** No company-specific skills, agents or assets in
   the repository. Specialists come from the agent catalogue the owner builds or imports.

## The loop

```
owner's words
   → intent (question / prototype / feature / fix)
   → clarifying questions, only when the idea is genuinely under-specified
   → plan: dependency-ordered tasks, each with testable acceptance criteria
   → team: the smallest set of workers that adds something
   → dispatch: one task at a time per project for code-writing roles
   → evidence: files changed, checks run, screenshots taken
   → independent review against the acceptance criteria only
   → rework or done, recorded with the outcome
   → report: what exists now, what needs the owner
```

Each arrow is a real hop through the database and a real session, not a diagram of
intent. Where a hop cannot run (no reviewer, no preview, no key) it reports that, in the
place the owner will look.

## What "good" looks like

- The office and the panels always reflect stored state. Nothing animates a success that
  did not happen.
- A failing run ends with a specific, actionable sentence, and the task that failed stays
  visible with its reason.
- The cost of a run is knowable after it finishes, and is capped before it starts.
- A beginner can read the Help Center, click through a first project, and understand what
  the studio did on their behalf.
- The dock stays out of the way. The code, the preview and the conversation get the
  screen.

## What it is not

- Not legal advice, not a security guarantee, not a code-quality certification. Every
  scanner in the repo states its own limits in its own words.
- Not a hosted service. There is a cloud client for teams who configure one; the studio
  works without it.
- Not a model. It routes to models the owner already has.

## The direction from here

Ranked by what the promises above still lack (detail in
`docs/archive/IMPLEMENTATION_ROADMAP.md`):

1. Creative media production with provider adapters, so a site can carry real imagery
   and video when the owner connects a provider.
2. Jurisdiction-aware compliance rules and trusted-source citations, so the risk screen
   can escalate precisely instead of generally.
3. Runtime accessibility auditing, so the accessibility promise is measured, not
   statically guessed.
4. Pre-run cost forecasting the owner approves before money is spent.
