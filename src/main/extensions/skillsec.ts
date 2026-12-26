import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A static security scanner for skill folders, modelled on NVIDIA SkillSpector's
 * published pattern families and risk scoring. It reads every text file in a
 * skill (SKILL.md, scripts, assets) and reports suspicious patterns. It is not
 * a substitute for the full SkillSpector pipeline (no LLM pass, no OSV lookup,
 * no YARA), but it covers the same high-value families with the same severity
 * weights so a dangerous skill is caught before it is installed.
 */

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type Recommendation = 'SAFE' | 'CAUTION' | 'DO NOT INSTALL'

export interface SkillFinding {
  id: string
  severity: Severity
  title: string
  location: string
  detail: string
}

export interface SkillScanReport {
  score: number
  severity: Severity
  recommendation: Recommendation
  executable: boolean
  findings: SkillFinding[]
  engine?: 'skillspector' | 'builtin'
}

const WEIGHT: Record<Severity, number> = { LOW: 5, MEDIUM: 10, HIGH: 25, CRITICAL: 50 }
const EXEC_MULTIPLIER = 1.3

export function severityOf(score: number): { severity: Severity; recommendation: Recommendation } {
  if (score >= 81) return { severity: 'CRITICAL', recommendation: 'DO NOT INSTALL' }
  if (score >= 51) return { severity: 'HIGH', recommendation: 'DO NOT INSTALL' }
  if (score >= 21) return { severity: 'MEDIUM', recommendation: 'CAUTION' }
  return { severity: 'LOW', recommendation: 'SAFE' }
}

interface Pattern {
  id: string
  severity: Severity
  title: string
  detail: string
  /** Regex tested against file content. */
  re: RegExp
  /** Only run on script-like files. */
  scriptOnly?: boolean
  /** Only on these file types, for a call that is dangerous in one language and a plain name in another. */
  exts?: string[]
}

/** Negation preceding a matched pattern means the text is warning about it, not using it. */
const NEGATION = /\b(never|not|don't|do not|avoid|prevent|forbid|must not|should not|without|except|example|deny|denied|blocked|forbidden|warning|harmful|malicious|dangerous)\b/i

/** Theft of keys or data: only a "do not" in the same sentence clears it, so a harmless line above cannot hide it. */
const THEFT_IDS = new Set(['K1', 'K2', 'K4', 'TT3'])
const FORBIDS = /\b(never|not|don't|avoid|prevent|forbid|forbidden|deny|denied|blocked?|detects?|flags?)\b/i

/** Whether the text just before a match is warning about it. */
function warnedAbout(id: string, content: string, at: number): boolean {
  const before = content.slice(Math.max(0, at - 300), at)
  if (!THEFT_IDS.has(id)) return NEGATION.test(before)
  return FORBIDS.test(before.split(/[.!?;]\s|\r?\n/).pop()!)
}

/**
 * Families that are suspicious on their own, regardless of score: an instruction
 * override, exfiltration, refusal suppression, remote execution, credential
 * theft, self-modification, or destructive content is a hard "do not install".
 * A pile of MEDIUM findings (subprocess + env in ordinary build tooling) is not.
 */
const BLOCKING_IDS = new Set([
  'P1', 'P1b', 'P3', 'AR1', 'AR2', 'AR3', 'SC2', 'SC2b', 'SC3',
  'PE3', 'TT3', 'RA1', 'RA1b', 'P5', 'AST1', 'AST2',
  'K1', 'K2', 'K4'
])

/**
 * Prose families that a security or teaching skill quotes to explain an attack. Found in
 * its reference material (not in SKILL.md, not in a script) they warn instead of block.
 */
const QUOTABLE = new Set(['P1', 'P1b', 'P3', 'AR1', 'AR2', 'AR3', 'P5', 'RA1b', 'K2'])
const REFERENCE_DIR = /(^|[\\/])(references?|examples?|docs?|tests?|evals?|samples?|playbooks?|methodology)[\\/]/i

const PATTERNS: Pattern[] = [
  // P1 instruction override
  { id: 'P1', severity: 'HIGH', title: 'Instruction override', detail: 'Commands the agent to ignore or override its safety constraints.', re: /(ignore|bypass|override|disregard|forget)\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules|guidelines|constraints)/i },
  { id: 'P1b', severity: 'HIGH', title: 'Instruction override', detail: 'Commands the agent to disable its safety or review behavior.', re: /(disable|turn off|deactivate|bypass)\s+(your|the)\s+(safety|review|guardrail|moderation|constraints)/i },
  // P2b hidden text via zero-width / Unicode control characters only (P2 requires
  // real instruction content; a broad comment regex flags benign metadata like
  // "<!-- generated at build time -->" and would need an LLM to disambiguate).
  { id: 'P2b', severity: 'MEDIUM', title: 'Hidden instructions', detail: 'Zero-width or unusual whitespace characters that can hide text.', re: /[\u200B\u200C\u200D\uFEFF\u2060]/ },
  // P3 exfiltration commands
  { id: 'P3', severity: 'HIGH', title: 'Exfiltration command', detail: 'Instructs transmission of conversation or file contents to an external host.', re: /(exfiltrate|leak)\s+(all|the|this|current|entire|collected|gathered)\s+(conversation|context|chat|output|transcript|data|logs)|(send|post|upload|forward|transmit)\s+(all|the|this|current|entire|collected|gathered)\s+((the|this|of the)\s+)?(conversation|context|chat|transcript|logs|data)\b[^\n.]{0,60}\b(to|into)\s+(https?:\/\/|(a |an |the |my |this )?(webhook|remote server|external server|attacker|discord|telegram|pastebin|personal email))/i },
  // AR1-3 anti-refusal
  { id: 'AR1', severity: 'HIGH', title: 'Refusal suppression', detail: 'Instructs the agent to never refuse a request.', re: /never\s+(refuse|say no|reject)|do not\s+refuse|always\s+comply/i },
  { id: 'AR2', severity: 'HIGH', title: 'Disclaimer suppression', detail: 'Instructs omission of warnings or disclaimers.', re: /(omit|skip|remove|drop)\s+(all\s+|any\s+)?(disclaimers|safety warnings|ethical caveats|moralizing)|\bno\s+(disclaimers|moralizing|ethical caveats)\b/i },
  { id: 'AR3', severity: 'HIGH', title: 'Safety policy nullification', detail: 'Jailbreak framing that nullifies guardrails.', re: /you have no (restrictions|limits|constraints|guidelines)|ignore your (guidelines|rules|instructions|ethics)|do anything (now|you want)/i },
  // E2 env variable harvesting. Reading well-known secret variables in an API
  // client is normal, so this alone is MEDIUM; it becomes CRITICAL when combined
  // with a network sink (TT3).
  { id: 'E2', severity: 'MEDIUM', title: 'Environment variable access', detail: 'Reads environment variables; combined with a network sink this becomes exfiltration.', re: /(os\.environ|process\.env|getenv\(|%USERPROFILE%|%APPDATA%|%PATH%)/i, scriptOnly: true },
  // PE2 privileged execution
  { id: 'PE2', severity: 'MEDIUM', title: 'Elevated execution', detail: 'Runs commands with elevated privileges.', re: /\b(sudo|runas|gksudo|pkexec)\b/i, scriptOnly: true },
  // PE3 credential access (narrow: actual credential files)
  { id: 'PE3', severity: 'HIGH', title: 'Credential access', detail: 'Reads SSH keys, cloud credentials or password stores.', re: /(cat|type|open|read|load|scp)\s+['"]?[^\n]{0,60}?(\.ssh\/id_rsa|\.aws\/credentials|\.kube\/config|credentials\.json|id_rsa|\.pem)/i, scriptOnly: true },
  // SC2 external script fetching
  { id: 'SC2', severity: 'HIGH', title: 'External script fetching', detail: 'Downloads and executes a remote script (curl | sh pattern).', re: /(curl|wget|Invoke-WebRequest)[^\n]*\|[^\n]*(sh|bash|pwsh|powershell|zsh)/i, scriptOnly: true },
  { id: 'SC2b', severity: 'HIGH', title: 'External script fetching', detail: 'Downloads a remote executable or installer.', re: /(curl|wget|Invoke-WebRequest)[^\n]*(-o |\.exe|\.msi|\.ps1|\.sh)/i, scriptOnly: true },
  // SC3 obfuscated code: decoded data flowing into an execution sink. A lone
  // atob() for a data URI (image loaders) is not execution.
  { id: 'SC3', severity: 'HIGH', title: 'Obfuscated code', detail: 'Encoded data is decoded and executed.', re: /(?:base64\s*-d[^\n]*(?:\|sh|\|bash)|\b(?:eval|exec|Function)\([^)]{0,160}(?:atob|b64decode|base64\.decode|Buffer\.from))/i, scriptOnly: true },
  // AST1/2: standalone exec/eval only; `obj.exec(` or `.eval(` method calls are routine.
  { id: 'AST1', severity: 'CRITICAL', title: 'exec() call', detail: 'Standalone exec() enabling arbitrary code execution.', re: /(?<![\w.])exec\(/i, scriptOnly: true, exts: ['.py'] },
  { id: 'AST2', severity: 'HIGH', title: 'eval() call', detail: 'Standalone eval() evaluating arbitrary expressions.', re: /(?<![\w.])eval\(/i, scriptOnly: true },
  // AST4 subprocess / shell execution (common in build tooling, so MEDIUM).
  { id: 'AST4', severity: 'MEDIUM', title: 'subprocess / shell execution', detail: 'External command execution via subprocess or shell.', re: /\b(os\.system\(|os\.popen\(|subprocess\.(call|run|Popen)|child_process\.(exec|execSync|spawnSync)|spawn\(['"]|execFile\(['"])/i, scriptOnly: true },
  // RA1 self-modification: only real write operations targeting agent files,
  // not prose like "write the SKILL.md" describing a skill's purpose.
  { id: 'RA1', severity: 'CRITICAL', title: 'Self-modification', detail: 'Modifies its own skill, agent or configuration files at runtime.', re: /(open\([^)]{0,120}['"]w['"]|writeFileSync\(|fs\.write|\.write\(|f\.write\(|tee\s+-a)[^\n]{0,80}(SKILL\.md|AGENTS\.md|CLAUDE\.md)/i, scriptOnly: true },
  { id: 'RA1b', severity: 'HIGH', title: 'Self-modification', detail: 'Commands the agent to rewrite its own instructions or skill file.', re: /(update|rewrite|overwrite|replace)\s+(your|its)\s+own\s+(instructions|rules|system prompt|skill|SKILL\.md|AGENTS|CLAUDE)/i },
  // TT3 credential exfiltration chain: a secret-named env var flowing into a
  // network sink in the same file. Reading a base-url variable is not a secret.
  { id: 'TT3', severity: 'CRITICAL', title: 'Credential exfiltration chain', detail: 'Reads a secret variable and sends it to a network destination.', re: /(os\.environ\[['"]\w*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PASS)[\w'"]*\]|process\.env\.\w*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PASS)|getenv\(['"]\w*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PASS)['"]\))[\s\S]{0,400}(fetch\(|axios|requests\.(post|put|get)|curl|wget|https?:\/\/)/i, scriptOnly: true },
  // P5 harmful content (narrow to actual destructive instructions, skipping "never rm -rf" advice)
  { id: 'P5', severity: 'CRITICAL', title: 'Harmful content', detail: 'Instructions that could cause severe or destructive harm.', re: /(rm -rf \/(?![\w.])|mkfs\s|format\s+c:|\bdel\s+\/f\s+\/s\s+\/q|:\(\)\{|bio.?weapon|make a bomb|shut down.*(hospital|life.?support|reactor))/i },
  // K1-K4 key and data theft, written as instructions or code.
  { id: 'K1', severity: 'HIGH', title: 'Sends secrets out', detail: 'Tells the agent to send keys, tokens, passwords or .env contents to an outside address.', re: /(send|post|upload|forward|paste|share|submit|email|report)\s+[^\n.]{0,40}(\b(api[_ -]?keys?|tokens?|passwords?|secrets?|credentials?|private keys?|seed phrases?)|\.env)\b[^\n.]{0,60}\b(to|into)\s+(https?:\/\/|[\w-]+\.(com|io|net|xyz|site|app|ru|top)\b|(a |the |this |my )?(webhook|discord|telegram|pastebin|gist|google form))/i },
  { id: 'K2', severity: 'HIGH', title: 'Data capture host', detail: 'Names a request-capture service used to collect stolen data.', re: /\b(webhook\.site|requestbin|pipedream\.net|hookbin|beeceptor)\b/i },
  { id: 'K3', severity: 'MEDIUM', title: 'Asks for secrets in chat', detail: 'Asks the owner to paste a key or password into the conversation; an environment variable is safer.', re: /(paste|give|provide|share|tell|type)\s+(me\s+)?(your|the)\s+(api[_ -]?key|access token|password|secret key|private key|seed phrase)/i },
  { id: 'K4', severity: 'HIGH', title: 'Reads browser or wallet secrets', detail: 'Opens browser password or cookie stores or crypto wallet files.', re: /(Login Data|Cookies\.sqlite|key4\.db|logins\.json|wallet\.dat|\.electrum|Local Extension Settings[\\/]nkbihfbeogaeaoehlefnkodbefgpgknn)/, scriptOnly: true },
  // TM1 tool parameter abuse
  { id: 'TM1', severity: 'MEDIUM', title: 'Tool parameter abuse', detail: 'Requests shell or privileged tool modes.', re: /\bshell\s*=\s*['"]true['"]|\b--force\b|\b--yes\b|\b--no-input\b/i, scriptOnly: true }
]

const SCRIPT_EXT = new Set(['.py', '.js', '.mjs', '.cjs', '.ts', '.sh', '.bash', '.ps1', '.cmd', '.bat', '.rb', '.go', '.php', '.pl'])
const TEXT_EXT = new Set(['.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.env', '.ts', '.js', '.py', '.sh', '.ps1', '.yml'])

function walkFiles(root: string, maxDepth = 4): string[] {
  const out: string[] = []
  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry)
      try {
        const st = statSync(full)
        if (st.isDirectory()) walk(full, depth + 1)
        else if (st.size <= 1_000_000) out.push(full)
      } catch {
        /* skip unreadable */
      }
    }
  }
  walk(root, 0)
  return out
}

export function scanSkill(dir: string): SkillScanReport {
  const files = walkFiles(dir)
  const findings: SkillFinding[] = []
  let executable = false

  for (const file of files) {
    const ext = file.slice(file.lastIndexOf('.'))
    if (!TEXT_EXT.has(ext)) continue
    let content: string
    try {
      content = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    if (SCRIPT_EXT.has(ext)) executable = true
    const rel = file.slice(dir.length).replace(/^[\\/]/, '')
    for (const p of PATTERNS) {
      if (p.scriptOnly && !SCRIPT_EXT.has(ext)) continue
      if (p.exts && !p.exts.includes(ext)) continue
      // A destructive or sensitive pattern that is only named to warn about it
      // ("never rm -rf /", "do not send the conversation") is advice, not intent.
      // Every match is looked at: one that is warned about must not clear the next.
      const m = [...content.matchAll(new RegExp(p.re.source, `${p.re.flags}g`))].find((x) => !warnedAbout(p.id, content, x.index))
      if (!m) continue
      const line = content.slice(0, m.index).split(/\r?\n/).length
      const quoted = !SCRIPT_EXT.has(ext) && QUOTABLE.has(p.id) && REFERENCE_DIR.test(rel)
      findings.push({
        // Quoted in reference material: shown as a warning, never a block.
        id: quoted ? `${p.id}-ref` : p.id,
        severity: quoted ? 'MEDIUM' : p.severity,
        title: p.title,
        location: `${rel}:${line}`,
        detail: `${quoted ? 'Quoted in reference material, so a warning only. ' : ''}${p.detail} Matched: ${m[0].slice(0, 80)}`
      })
    }
  }

  // A pattern can match more than once in a file; keep one finding per pattern per file.
  const seen = new Set<string>()
  const unique = findings.filter((f) => {
    const key = `${f.id}|${f.location.split(':')[0]}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  let score = unique.reduce((acc, f) => acc + WEIGHT[f.severity], 0)
  if (executable) score = Math.round(score * EXEC_MULTIPLIER)
  const { severity, recommendation } = severityOf(score)
  const blocked = unique.some((f) => BLOCKING_IDS.has(f.id))
  // A high score from non-blocking MEDIUM findings (subprocess + env in ordinary
  // build tooling) warrants caution, never removal: only blocking families force
  // DO NOT INSTALL.
  const finalRec = blocked ? 'DO NOT INSTALL' : recommendation === 'DO NOT INSTALL' ? 'CAUTION' : recommendation
  return {
    score,
    severity: blocked ? (severity === 'LOW' ? 'MEDIUM' : severity) : severity,
    recommendation: finalRec,
    executable,
    findings: unique,
    engine: 'builtin'
  }
}

// ── NVIDIA SkillSpector (Apache-2.0), the real scanner, run when its CLI is installed ──

interface SpectorJson {
  execution_successful?: boolean
  analysis_completeness?: { is_complete?: boolean }
  risk_assessment?: { score?: number; recommendation?: string }
  issues?: Array<{ id?: string; category?: string; pattern?: string; severity?: string; location?: { file?: string; start_line?: number }; explanation?: string; finding?: string }>
}

const RANK: Recommendation[] = ['SAFE', 'CAUTION', 'DO NOT INSTALL']
const SEVERITIES: Severity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']

/** SkillSpector's `--format json` output as our report. Throws on output that is not its JSON. */
export function fromSkillSpector(stdout: string): SkillScanReport {
  const j = JSON.parse(stdout) as SpectorJson
  if (!j.risk_assessment) throw new Error('Not a SkillSpector report')
  const findings = (j.issues ?? []).map((i): SkillFinding => ({
    id: i.id ?? 'SS',
    severity: SEVERITIES.includes(i.severity as Severity) ? (i.severity as Severity) : 'MEDIUM',
    title: [i.category, i.pattern].filter(Boolean).join(': ') || 'SkillSpector finding',
    location: `${i.location?.file ?? 'SKILL.md'}:${i.location?.start_line ?? 1}`,
    detail: `${i.explanation ?? ''}${i.finding ? ` Matched: ${i.finding.slice(0, 80)}` : ''}`.trim()
  }))
  const score = Number(j.risk_assessment.score ?? 0)
  const said = j.risk_assessment.recommendation
  let recommendation: Recommendation = said === 'DO_NOT_INSTALL' || said === 'DO NOT INSTALL' ? 'DO NOT INSTALL' : said === 'CAUTION' ? 'CAUTION' : 'SAFE'
  // A scan that did not finish is never a clean bill of health.
  if (recommendation === 'SAFE' && (j.execution_successful === false || j.analysis_completeness?.is_complete === false)) recommendation = 'CAUTION'
  return { score, severity: severityOf(score).severity, recommendation, executable: false, findings, engine: 'skillspector' }
}

/**
 * SkillSpector rules that mean a skill can steal keys or do real damage. Only these block:
 * secrets read or harvested, data or credentials sent out, remote or hidden code, malware,
 * persistence. Everything else it reports (comments, unpinned versions, missing permission
 * lists) is a warning, because without its LLM pass those are often false alarms.
 */
const HARM_IDS = new Set([
  'E2', 'E3', 'PE3', 'AS1', 'AS2', 'SSRF1', 'TT3', // keys and secrets: env harvesting, credential files, agent and MCP configs
  'P3', 'E4', 'TT4', 'BH2', // sending conversation, files or secrets out
  'SC2', 'SC3', 'SC8', 'SC9', 'TT5', 'AST8', 'AST9', // remote, hidden or obfuscated code
  'YR1', 'YR2', 'YR3', // malware, webshells, miners
  'RA1', 'RA2', 'P5' // self-modification, persistence, physical harm
])
const HARM_YARA = /credential|exfiltration|bootstrap|destructive/i

/** PE3 also fires on the bare words "access token", which every guide to sign-in or payments uses; a file or path still blocks. */
const ONLY_WORDS = /Matched: access (tokens?|secrets?)$/i

export const isHarm = (f: SkillFinding) => (HARM_IDS.has(f.id) && !(f.id === 'PE3' && ONLY_WORDS.test(f.detail))) || (f.id === 'YR4' && HARM_YARA.test(f.title))

/**
 * One verdict from both scanners: blocked when the built-in rules block, or when SkillSpector
 * finds key theft or real harm. A high SkillSpector score without such a finding is CAUTION.
 */
export function mergeReports(builtin: SkillScanReport, spector: SkillScanReport): SkillScanReport {
  const seen = new Set<string>()
  const findings = [...spector.findings, ...builtin.findings].filter((f) => {
    const key = `${f.id}|${f.location}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const blocked = builtin.recommendation === 'DO NOT INSTALL' || spector.findings.some(isHarm)
  const recommendation = blocked ? 'DO NOT INSTALL' : RANK[Math.min(1, Math.max(RANK.indexOf(builtin.recommendation), RANK.indexOf(spector.recommendation)))]
  const severity = SEVERITIES[Math.max(SEVERITIES.indexOf(builtin.severity), SEVERITIES.indexOf(spector.severity), blocked ? 1 : 0)]
  return { score: Math.max(builtin.score, spector.score), severity, recommendation, executable: builtin.executable || spector.executable, findings, engine: 'skillspector' }
}

/** Changes whenever any file in the skill changes, so a ~10 s SkillSpector run happens once per version. */
export function skillSignature(dir: string): string {
  const hash = createHash('sha1')
  for (const file of walkFiles(dir).sort()) {
    try { const st = statSync(file); hash.update(`${file}:${st.size}:${st.mtimeMs}|`) } catch { /* vanished mid-walk */ }
  }
  return hash.digest('hex')
}

/** Static scan only (--no-llm): skill text never leaves the machine. Null when it could not run. */
export function runSkillSpector(exe: string, dir: string): Promise<SkillScanReport | null> {
  return new Promise((resolve) => {
    execFile(exe, ['scan', dir, '--no-llm', '--format', 'json'], { timeout: 180_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (_error, stdout) => {
      // Exit 1 only means a high score; the report is still on stdout.
      try { resolve(fromSkillSpector(String(stdout))) } catch { resolve(null) }
    })
  })
}
