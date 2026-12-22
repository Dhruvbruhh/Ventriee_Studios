/**
 * Strips terminal Device-Attributes (DA) handshake escapes from output so they never render as visible text.
 *
 * ConPTY (and the shells it hosts) answer a DA query with sequences like `ESC[?1;2c` (primary),
 * `ESC[>0;276;0c` (secondary/tertiary) when xterm.js sends one, and a TUI can send the bare query
 * `ESC[c`. When such a reply arrives intact, xterm consumes it, but when it arrives echoed or split
 * across writes it shows as literal `[?1;2c` after the prompt. Final byte `c` is the DA command; the
 * sequence carries no user-visible content, so it is safe to drop.
 *
 * Limit: this strips only complete sequences inside one data chunk. A reply split across two writes
 * would need buffering; in practice the handshake is a short, single burst at spawn.
 */
const DEVICE_ATTRIBUTES = /\x1b\[(?:\?|>)?[0-9;]*c/g

export const cleanTerminalOutput = (data: string) => data.replace(DEVICE_ATTRIBUTES, '')
