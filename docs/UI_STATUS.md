STATUS: IN PROGRESS
# UI/UX polish — Ventriee (branch ide-factory)

Round 1. Work is verified against the running app via CDP geometry audits and
visual review of screenshots.

## What I checked

- Code page (welcome, explorer, open editor, tabs, status bar, narrow 1024x700).
- Dashboard page (progress hero, stat cards, lane cards, recent runs).
- Office page (floor, preview panel, Office/List toggle, legend, command bar).
- Chat/plan page (stage indicator, composer, onboarding).
- The "All pages" launcher menu.
- Settings modal.
- Dark vs light theme.
- Narrow window (1024x700) on Code and Office.

## Findings (screenshot-backed)

- Code welcome: shortcut-key chips wrapped mid-chip ("toggle primary side bar"
  broke onto two lines). FIXED: chips now wrap as whole units.
- Dashboard: empty progress-bar track was near invisible (faint white on white).
  FIXED: track now has a visible outlined fill.
- Office: the Office/List toggle had no distinguishable selected state. FIXED:
  the `.on` state now uses a stronger accent fill, border, and font weight.
- Chat/plan: the "Step 1 of 6" progress indicator was faint. FIXED: bumped its
  color to `--text-dim` and weight to 550, so it reads clearly.
- Office/Dashboard: bottom hint text (`command-foot`) and ghost links were low
  contrast. FIXED: hint text and kbd bumped from faint to muted/dim; ghost links
  now underline on hover.
- Code: bottom activity-bar icons sat tight against the window edge. FIXED:
  extra bottom padding on the activity bar.
- Code narrow: status-bar labels truncate to ellipses at 1024px (expected, not
  a bug).
- The "All pages" launcher: the 19-item grid trailed an unbalanced partial row
  (3 items + an empty slot). FIXED: launcher now uses a centered wrapped flex
  layout so the trailing row centers cleanly.

## Known / deferred

- The Settings → Appearance theme selector (Dark / Light / Match Windows) sets
  `data-theme` but no CSS rules react to it: the app renders one fixed warm-glass
  pink palette regardless. Implementing a true dark theme is a large, risky
  change; deferred unless the owner wants it.
- Office floor intentionally uses a dark (ink-900) canvas palette; this is the
  design, not a bug.
