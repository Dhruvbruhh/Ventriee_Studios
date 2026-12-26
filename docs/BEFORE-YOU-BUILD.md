# Before you start a build

Good files up front mean fewer wrong guesses, fewer repairs and a faster build. This takes 15 to 30 minutes for a large
project. For a small site or a single tool, skip it and describe what you want in chat.

## The short way
Attach your brief in chat and send it. For a first build with four or more tasks, Ventriee writes the documents below
itself, saves them in your project and points its agents at them. They are written once, just before the agents
start. Lines that begin with "Assumed:" are its guesses.

*This is new in the version after 0.3.37.*

## The better way: write the important ones yourself

### 1. Create the project first
Make a new project in Ventriee with an empty folder. Ventriee then sets up Git for it. Add your files after that.

### 2. Add these files
Use these exact names, because Ventriee looks for them.

| File | Write this | Priority |
|---|---|---|
| `AGENTS.md` (main folder) | What the app is, the rules, and which file covers what. Keep it under 6,000 characters; the rest is cut | Must |
| `docs/04-User-Roles-Permissions.md` | Each role and what it can see, add, change and approve | Must |
| `docs/07-Database-ERD.md` | Each record, its fields, and how records connect | Must |
| `docs/08-Technical-Architecture.md` | Technology, main parts, and the routes | Must |
| `docs/02-PRD.md` | Every module, its rules, and how you know it is done | Must |
| `docs/13-Build-Order.md` | What to build first and what depends on what | Should |
| `docs/05-User-Flows.md` | The main jobs, step by step | Should |
| `docs/10-Integrations.md` | Outside services, and what to fake until you have accounts | Should |
| `docs/11-Design-System.md` | Colours, style, and sites you like | Should |
| `docs/09-Security.md` | Private data, sign-in rules, laws that apply | Should, if you store personal data |
| `docs/01`, `03`, `06`, `12` | Vision, pages, feature details, open questions | Optional |

Write all of 04, 07 and 08, or none of them. If one is there, Ventriee takes the set as yours and does not write the
missing ones.

You don't have to type it all. In Ventriee's chat, ask: "Ask me questions, then write docs/04, 07 and 08 as text I can
copy." Then correct what it got wrong.

### 3. Save them in Git
Agents work in separate copies made from Git. Files you have not committed are missing from those copies, and they also
make agents share one folder, which is slower. In the project folder:

```powershell
git add AGENTS.md docs
```

```powershell
git commit -m "Add project documents"
```

You can also do this in the Code view, under Source Control.

### 4. Start the build
Send this in chat, with your own words in the brackets:

```
Build [the app] described in AGENTS.md and docs/. Read them first.
Build everything in docs/02-PRD.md, in the order in docs/13-Build-Order.md.
Not in this build: [what to leave out].
Use fake data and stand-ins for services without an account.
It is done when: [what you will try, for example "a nurse can admit and discharge a patient"].
```

## An example to copy

`docs/04-User-Roles-Permissions.md` for a small clinic:

```
# User Roles and Permissions
| Role | Patients | Appointments | Bills |
|---|---|---|---|
| Admin | see, add, change | see, add, change, cancel | see, add, refund |
| Reception | see, add, change | see, add, change, cancel | see, add |
| Doctor | see own patients, add notes | see own | none |
| Patient | see own record | see, book, cancel own | see own |
```

`docs/07-Database-ERD.md`:

```
# Database
patients: id, name, phone (unique), date_of_birth, created_at
doctors: id, name, speciality, active
appointments: id, patient_id -> patients, doctor_id -> doctors, starts_at, status (booked, done, cancelled)
Rule: one doctor cannot have two booked appointments at the same time.
```

One module in `docs/02-PRD.md`:

```
## Appointments
- Reception and patients can book a free time.
- A cancelled time becomes free again.
- Done when: two people booking the same time at once gives one booking and one clear message.
```

## Before you press send
- [ ] Every role is listed with what it can do.
- [ ] Every record has its fields.
- [ ] Rules are exact: "one patient per bed", not "manage beds".
- [ ] Each module says when it is done.
- [ ] It says what is not in this build.
- [ ] No passwords, keys or real people's data are in any file.
- [ ] Everything is committed.

## What slows a build down
- "Make it like a hospital system", without the rules.
- A sales brochure as the only brief. It says why to buy the product, not how it works.
- Changing the plan while agents are working. Stop the run first.
- Asking for everything at once with no order.
