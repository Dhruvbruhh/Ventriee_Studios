STATUS: COMPLETE

The app shell no longer has a left sidebar. Its toggle button, Ctrl+B shortcut (outside the Code page),
and resize handle are removed, along with all sidebar CSS and the Sidebar component.

Everything the sidebar used to do is reachable elsewhere:

- New session, project/session switching, new project, and open folder live in a popover anchored to the
  top-bar title (click "Session 1 · Faces test"). The All pages launcher's "Projects" entry opens the same popover.
- Sign out and the signed-in account moved to Settings → Account.
- Every page the sidebar listed (Dashboard, Runs, Agents, Analytics, Skills, Memory, Automations, Workflows,
  Browser, Remote agents, Clients, Marketplace, Resources, Security, Compliance, Media, Project, Help) is in the
  dock or the All pages launcher.
- Ctrl+B inside the Code page (VS Code side bar) is unchanged.

Verification: typecheck passes, `npx vitest run` passes (160 files), and the IDE e2e suite passes 63/63.
