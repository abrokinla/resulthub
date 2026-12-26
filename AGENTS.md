# ResultHub — Monorepo MVP

```
resulthub/
├── frontend/     # Next.js 16 (deployed to Cloudflare Workers via OpenNext)
├── backend/      # Django 6 + DRF (deployed to Render)
└── package.json  # Root convenience scripts
```

## MVP Scope

- School onboarding: register school + admin, configure terms (auto-calculated, highlighted mid-term week/date).
- Roles: Admin, Staff (module permissions), Teacher, Student. Class teacher & subject teacher are assignments.
- Classes, subject catalogue, class subject offerings, student register with required parent/guardian phone.
- Attendance Monday–Friday with dashboard reminders for unmarked classes.
- Scores (CA1/CA2/Exam) per class subject + term; computed results with totals, averages, positions, grades; printable.
- Curriculum planner per term week + covered status; CBT-ready question bank (min 4 options, correct answer, optional image); random paper selection + editable `.docx` export.
- Finance: compulsory all-student/class/student fees, optional add-on fees selected per student at payment, inline payment discounts, expenses, summary and student ledger.

## Local Development

Prerequisites: Node.js 22+, Python 3.12+ with backend virtualenv at `backend/.venv`.

```bash
# Backend (from repo root)
cd backend
.venv/bin/python manage.py migrate
.venv/bin/python manage.py runserver 0.0.0.0:8000

# Frontend (from repo root, second terminal)
cd frontend
npm run dev
```

Or from repo root: `npm run dev` (uses `backend/.venv/bin/python`).
Set `frontend/.env.local`:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Run backend tests:

```bash
cd backend && .venv/bin/python manage.py test accounts -v 2
```

## Backend Structure

```
backend/
├── config/       # settings, URLs (/api/v1/), WSGI
├── core/         # phone normalization, term meta helpers, email
├── accounts/     # custom User, JWT auth, school registration, user CRUD
├── schools/      # School, SchoolConfig, Term (meta: weeks, mid-term)
├── academics/    # ClassGroup, Subject, ClassSubject, Student, StudentSubject
├── attendance/   # daily attendance + reminders command/endpoint
├── assessment/   # Score entry, computed class results, my result
├── finance/      # fee scopes/optional add-ons, charges, discounts, payments, expenses, summary, ledger
└── questionbank/ # CurriculumWeek, Question, random selection, Word export
```

Auth: JWT bearer token in localStorage. Login accepts email, phone, or student registration number.
Administrators create teacher/staff/student accounts; generated initial passwords are shown once.
Teachers/admins can also register students in their assigned classes (student accounts generated automatically).

Finance fees have a scope (`ALL`, `CLASS`, `STUDENT`) and a behaviour (`is_optional`).
Compulsory fees become expected income for every eligible student in scope; optional add-ons are selected by checkbox while recording a payment and stored as `StudentFeeCharge` rows, immediately raising that student's bill while leaving the payment amount editable.
Payments accept nested `optional_fee_ids` and multiple inline `discounts` rows (also linked to the payment so deleting the payment reverses them).
`backend/finance/services.py` is the single source of truth for compulsory/optional/discount breakdowns, projections and class fee totals.
The persistent QA fixture can be refreshed with `backend/.venv/bin/python backend/manage.py seed_qa --reset --json` (only replaces the `qa-demo-academy` school).

## Frontend → Cloudflare Workers

The frontend calls the Django API directly using `NEXT_PUBLIC_API_URL`.
Build/deploy:

```bash
cd frontend
npm run cf:build           # builds with NEXT_PUBLIC_API_URL (defaults to Render URL below)
NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com npm run cf:deploy
```

Required production vars (Render and Cloudflare):

| Variable | Example |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://resulthub-pb0d.onrender.com` |
| `NEXT_PUBLIC_APP_URL` | `https://resulthub.abrokinla.workers.dev` |
| `DATABASE_URL` | `postgresql://user:pass@host:port/db?sslmode=require` |
| `DJANGO_SECRET_KEY` | `<random 64+ char string>` |
| `DJANGO_DEBUG` | `False` |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1,.onrender.com` |
| `CORS_ALLOWED_ORIGINS` | `https://resulthub.abrokinla.workers.dev,https://resulthub.pages.dev,http://localhost:3000` |
| `FRONTEND_URL` | `https://resulthub.abrokinla.workers.dev` |

Render start command (`backend/Procfile`):

```
web: gunicorn config.wsgi --workers 4 --bind 0.0.0.0:$PORT --access-logfile -
```

Build step: `pip install -r requirements.txt && python manage.py migrate`.

### Caching and Build Patches

- `open-next.config.ts` uses `staticAssetsIncrementalCache` + `enableCacheInterception` so prerendered pages/RSC payloads are served from Workers Static Assets cache instead of re-rendering on every request.
- `scripts/copy-static-cache.mjs` copies `.open-next/cache` into `.open-next/assets/cdn-cgi/_next_cache` during `cf:build` (and `wrangler deploy` also runs OpenNext's cache population).
- `patches/@opennextjs+cloudflare+1.19.11.patch` — marks `pg-cloudflare` as external in OpenNext esbuild bundle.
- `patches/next+16.2.6.patch` and `scripts/patch-next-runtime.mjs` — bypass Next `ResponseCache` batchers that shared pending promises across requests on Workers; runtime patch runs via `postinstall` and `cf:build`.
- Applied automatically via `postinstall` (`patch-package`) and `cf:build`.
