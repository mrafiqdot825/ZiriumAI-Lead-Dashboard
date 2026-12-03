# docs/ — what to build and why

| File | What it is | How to use it in development |
| --- | --- | --- |
| `SRS.md` | Requirements: every functional and non-functional requirement (FR-… / NFR-…), pages, sidebar, fields, statuses, Vercel limits, acceptance criteria, and the 14 open questions (section 11) | Start here. Use the requirement IDs in tickets and tests. Answer section 11 with the manager before building screens |
| `HLD.md` | How the system works in plain words: screens, a day in the manager's life, upload and duplicate rules, drafts, roles, Vercel | Read second. Use it to explain the system to the manager or marketing |
| `CODE_REVIEW.md` | Review of the original Python code against production standards, plus the checklist for the TypeScript version | Use the checklist when reviewing the Node engine and the future Next.js code |

Notes
- The roles (admin, manager, marketing) and the page list are the designer's proposal, not confirmed.
- Paths inside these files point to the folders in this project (`json-mapping/`, `schema/`, `engine/`, ...).
