// Writes the last year of GitHub contributions to src/data/github-activity.json,
// in the shape ActivityTerrain expects: counts per day (oldest first) + endDate.
//
//   GITHUB_TOKEN=... node scripts/github-activity.mjs [login]
//   (locally: GITHUB_TOKEN=$(gh auth token) node scripts/github-activity.mjs)
//
// With no login it uses the token's own account.
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const token = process.env.GITHUB_TOKEN
if (!token) {
  console.error('Set GITHUB_TOKEN (any token with read:user works).')
  process.exit(1)
}
const login = process.argv[2]
const query = `query($login: String!) {
  user(login: $login) { login contributionsCollection { contributionCalendar {
    totalContributions weeks { contributionDays { date contributionCount } } } } }
}`
const viewerQuery = `query {
  viewer { login contributionsCollection { contributionCalendar {
    totalContributions weeks { contributionDays { date contributionCount } } } } }
}`

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'ventriee-web' },
  body: JSON.stringify(login ? { query, variables: { login } } : { query: viewerQuery }),
})
const json = await res.json()
const who = login ? json.data?.user : json.data?.viewer
if (!who) {
  console.error('GitHub returned no data:', JSON.stringify(json.errors ?? json))
  process.exit(1)
}
const cal = who.contributionsCollection.contributionCalendar
const days = cal.weeks.flatMap((w) => w.contributionDays)
const out = {
  login: who.login,
  total: cal.totalContributions,
  endDate: days[days.length - 1].date,
  data: days.map((d) => d.contributionCount),
}
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'github-activity.json')
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file, JSON.stringify(out) + '\n')
console.log(`Wrote ${out.data.length} days for ${out.login} (${out.total} contributions, through ${out.endDate}).`)
