# DECISIONS.md — Architecture and dependency log

One line per non-obvious decision. Every added dependency gets a one-line reason
(rule 6, `CLAUDE.md` §2).

---

## Step 0.1

- **Folder layout follows `CLAUDE.md` §3 exactly** (`client`, `sim`, `mind`,
  `server`, `assets`, `tests`, `scripts`) so later steps have a fixed home.
- **Empty dirs tracked with `.gitkeep`** because git does not track empty
  directories.
- **`.gitignore` ignores all `.env*` except `.env.example`** to keep secrets out
  of the repo (rule 2). `*.sqlite` ignored so local save/memory DBs never commit.
- **Git history:** an existing `first commit` already existed; step work is
  committed on top of it rather than re-initialising the repo.
