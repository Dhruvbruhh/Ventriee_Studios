# Design System

Source: `src/renderer/src/styles.css`. Use the variables, never a fixed colour.

| Part | Values |
|---|---|
| Themes | Dark (default), light, midnight, or match Windows |
| Surfaces | `--bg`, `--panel`, `--panel-2`, `--panel-3`: frosted glass over a soft gradient |
| Text | `--text`, `--text-dim`, `--muted`, `--faint` |
| Accent | `--accent` (violet, `#734bcb` in the light theme), `--accent-deep`, `--accent-ink` |
| States | `--ok`, `--warn`, `--err`, `--info`, each with a `-soft` background |
| Type | `--sans` (Inter), `--display`, `--mono` (JetBrains Mono); 11, 12, 13.5, 15, 19, 26, 34 px |
| Spacing | `--s-1` to `--s-6`: 4, 8, 12, 16, 24, 32 px |
| Corners | 6, 10, 14, 20 px |

## Rules
- Plain words. Say what happened and what to do next.
- Text contrast meets WCAG AA. State is never shown by colour alone.
- Everything works by keyboard and shows focus.
- Respect reduced motion; it is on by default.
- The Office shows stored state. It never plays a success that did not happen.
- Character art for the Office stays in private packs. The app ships drawn faces.
