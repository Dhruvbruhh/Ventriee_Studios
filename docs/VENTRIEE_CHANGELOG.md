# Changelog

## 2026-12-20

- Added: model failover with cause and handoff (`src/shared/failover.ts`). A failed model's error is classified; quota and auth failures skip the rest of that provider; the next model is told why the last one stopped and which files it finished; finished files are kept.
- Changed: escalation log line now names the failure cause.
- Docs: current state audit, target architecture (with editions decision record), roadmap, model routing, security model, agent architecture, test report, feature matrix pointer.
