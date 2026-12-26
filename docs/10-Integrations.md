# Integrations

| Service | Used for | Needed |
|---|---|---|
| Supabase | Sign-in, organizations, sync, remote control | Yes, for sign-in |
| GitHub Releases | Updates to installed copies | Yes, for updates |
| Git, Node.js | Separate copies, undo, running projects | Yes, to build |
| OpenCode | Free models that build | One coding tool is needed |
| Codex, Claude Code, Gemini CLI | Planning, through the owner's own plan | No |
| Ollama, LM Studio, vLLM | Models on this computer | No |
| API providers (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Mistral, xAI, Groq, NVIDIA, Inception and others) | Models by key | No |
| Vercel, Supabase, Convex | Hosting what was built, in the owner's account | No |
| MCP servers | Extra tools for agents | No |
| skills.sh, the MCP registry | Finding skills and tools | No |
| graphify | A map of the code for planners and workers. Ventriee sets up its own copy | No |
| Resend, PostHog, Sentry, Firecrawl, Stripe, E2B, Jev | Optional connectors, by key | No |

## Rules
- Free first. Models billed by use are off until the owner allows them.
- A service without a key is left out and reported. It never pretends to work.
- Freebuff refuses automated use, so agents never run it. The owner can open it by hand from the Code view.
