# Project Karma — Predictive Risk Intelligence

AI-driven early warning engine for infrastructure megaprojects, with local persistence.

## What's in this build

- **SQLite persistence** — companies, projects, events, factor weights & insights, document history all saved locally in `backend/karma.db`. Data survives page refreshes and server restarts.
- **Sidebar workspace** — right-side drawer for managing companies, listing/loading/deleting saved projects, and browsing recent document uploads per project.
- **Light / dark theme toggle** — monotone AETHELGARD-inspired palette (blood-red accent on near-black or near-white). Preference persists in `localStorage`.
- **Multi-agent AI pipeline** — Analyst + Verifier loop on Timeline, dynamic AI-suggested formula weights, factor inference from project description or uploaded documents.

## Stack

| Layer     | Tech                                       |
|-----------|--------------------------------------------|
| Frontend  | React 18 + Vite                            |
| Backend   | Python 3.11+ · FastAPI · SQLAlchemy 2.x    |
| Database  | SQLite (single-file, zero-config)          |
| AI        | Ollama Cloud — `gpt-oss:20b-cloud`         |

## Setup

### 1. Get an Ollama Cloud API key

1. Sign up at https://ollama.com/signup
2. Create a key at https://ollama.com/settings/keys

### 2. Backend

```powershell
cd backend
copy .env.example .env
# open .env, paste OLLAMA_API_KEY

python -m venv .venv
.venv\Scripts\activate
python -m pip install -r requirements.txt

# Windows PowerShell — set env var for this session
$env:OLLAMA_API_KEY = "your-key-here"
python -m uvicorn main:app --reload --port 8000
```

The database file `karma.db` is created next to `main.py` on first startup. Delete it to reset all data.

### 3. Frontend

```powershell
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173.

## Architecture

```
project-karma/
├── backend/
│   ├── main.py         # FastAPI app: AI + persistence routes
│   ├── db.py           # SQLAlchemy models + session management
│   ├── karma.db        # SQLite database (auto-created)
│   ├── requirements.txt
│   └── .env.example
└── frontend/src/
    ├── App.jsx                  # Wires ThemeProvider + ProjectProvider + Sidebar
    ├── ProjectContext.jsx       # In-session state + save/load actions
    ├── ThemeContext.jsx         # Light/dark toggle
    ├── api.js                   # Full API client
    ├── index.css                # Design system: CSS variables per theme
    ├── components/
    │   ├── Nav.jsx              # Nav with theme + sidebar toggle
    │   ├── FormulaStrip.jsx     # Dynamic PRI formula (AI weights, editable)
    │   ├── Sidebar.jsx          # Right-drawer workspace
    │   └── ui.jsx               # Card, Button, Badge, RiskBar, etc.
    └── pages/
        ├── Setup.jsx            # Redesigned to AETHELGARD tokens
        ├── Dashboard.jsx        # Redesigned to AETHELGARD tokens
        ├── Timeline.jsx         # Multi-agent verification
        ├── WhatIf.jsx           # Slider simulation + AI foreaction
        ├── Upload.jsx           # Auto-pipeline upload → sliders update
        └── StaticPages.jsx      # Decision, Intelligence, Architecture
                                 #   (inherit palette via shared components)
```

## Persistence API

| Method  | Path                                    | Purpose                                 |
|---------|-----------------------------------------|-----------------------------------------|
| GET     | `/api/companies`                        | List all companies                      |
| POST    | `/api/companies`                        | Create a company                        |
| GET     | `/api/companies/{id}/projects`          | List projects for a company             |
| POST    | `/api/projects`                         | Create a project                        |
| GET     | `/api/projects/{id}`                    | Load full project state                 |
| POST    | `/api/projects/{id}/save`               | Snapshot save current state             |
| DELETE  | `/api/projects/{id}`                    | Delete a project (cascades events/docs) |
| POST    | `/api/projects/{id}/documents`          | Log an uploaded document to history     |

## Note on CSS scope

This build introduces a full design token system and fully redesigns the Setup and Dashboard pages to match the AETHELGARD monotone aesthetic. The other pages (Decision, Intelligence, What-If, Timeline, Upload, Architecture) inherit the new palette automatically through the shared `<Card>`, `<Button>`, `<Badge>` etc. components — they look consistent with the new theme, but weren't rewritten pixel-for-pixel this pass.
