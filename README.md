# TeamFlow

A full-stack project management and team collaboration platform built with **React + Vite**, **Python FastAPI**, and **MySQL 8** (SQLAlchemy 2.0, PyMySQL, Alembic).

> **Project vs. Team Terminology:** In TeamFlow, **Project** and **Team** refer to the same collaborative workspace — *Project* describes the work being delivered, while *Team* describes the group of collaborators. All database tables and API routes stay scoped to `teams` / `team_id`.

---

## Core Architecture

- **Frontend (`frontend/`):** React + Vite SPA with a **3-tab floating bottom navigation bar** (`Teams`, `Workspace`, `Profile`) and **4 in-page Workspace sub-tabs** (`Overview & Work`, `Tasks`, `Contributions`, `Team Blog`).
- **Backend (`backend/app/`):** FastAPI organized strictly into 4 architectural folders plus `main.py`:
  - `controller/` — HTTP route handlers (`auth.py`, `teams.py`, `workspace.py`, `profile.py`)
  - `dtos/` — Pydantic v2 request/response schemas
  - `repo/` — SQLAlchemy queries, atomic transactions, and backend permission guards
  - `models/` — MySQL 8 table definitions (`tables.py`) and session factory (`database.py`)
  - `main.py` — App setup, CORS, `/uploads` static files, `/api/health`, and the 60-second background watcher (Automatic Leadership Succession + multi-tier task deadline alerts)
- **Database:** **MySQL 8** managed via Alembic migrations (`backend/alembic/`).

---

## Feature Overview

### Implemented Platform Baseline
- **Authentication & Sessions:** JWT registration, login, persistent sessions, and stateless logout.
- **Teams & Roles (`owner`, `manager`, `member`):** Create teams, join via invite code or explicit invitation Accept/Reject, manage roles/members, transfer ownership, and delete teams.
- **Automatic Leadership Succession:** 15-minute backup leader recommendation popup, configurable inactivity timer (e.g., 7/15/30 days) reset only on meaningful leader actions, atomic row-locked auto-transfer, authorized recovery when no backup exists, and permanent `leadership_transfers` audit log.
- **Workspace (`Overview & Work`):** Work submissions with file attachments and review statuses (`pending`, `reviewed`, `completed`), private chronological team chat with three-dot menu (`Pin/Unpin`, 5-minute `Edit`, `Unsend`, `Delete`), and chat-free Recent Team Activity.
- **Profile, Friends, Visibility & Appearance:** Real DB-backed Personal Work Analysis (Weekly/Monthly), Public Profiles with 9-section backend-enforced visibility (`everyone`, `friends`, `team_members`, `only_me`), Friends & User Search, Top Bar Notification Bell, and per-user Background/Card Transparency/Border customization with automatic text-contrast adaptation.

### Finalized Next-Phase Features (Approved Specification — Pending Implementation)
- **Unified Task Management (`Tasks` sub-tab):** Supports **Self-Created** (`self`, leader-toggled `allow_member_self_tasks` default `true`), **Assigned** (`assigned`), and **Free** (`free`, atomic `SELECT ... FOR UPDATE` claiming) tasks; direct completion by assignee or Leader/Manager with separate performer/approver attribution; Pause-and-Review task transfer workflow preserving original member progress.
- **Member Contribution Tracking (`Contributions` sub-tab):** Project-scoped append-only ledger per `team_id`; private by default (`contributions_public = false`, Owner-only toggle), with Owner always seeing all members.
- **Multi-Tier Deadline Notifications:** Scheduled reminders at **48h**, **24h**, **5h**, **1h**, and **10m** before deadline (with a prominent **danger-sign urgency animation** at 10m) plus **Overdue**, deduplicated per threshold and automatically rescheduled when deadlines change.
- **Team Blog (`Team Blog` sub-tab):** Full CRUD team blog with `allow_member_blogs = true` by default; Owner and Manager can toggle posting permissions and moderate all posts; authors manage their own posts.
- **Notification Preferences:** 7 configurable categories inside the Profile Settings gear menu (coexisting with Visibility and Background), strictly enforced on the backend — including Leadership Succession and Recovery alerts under `team_activity`.
- **Lightweight UI Animations:** Subtle GPU-accelerated CSS transitions for task creation/completion/transfer, form feedback, notifications, blog posts, and the 10-minute deadline danger-sign alert (with `prefers-reduced-motion` support).

---

## Documentation Index

- **Software Requirements, DB Schema, Permissions & Complete API Reference:** [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md)
- **Beginner-Friendly End-to-End Explainers (`explainor/`):**
  - [`explainor/dashboard.md`](explainor/dashboard.md) — System overview, how features interact, Dashboard shell, Navigation, Teams, Roles, Settings & Automatic Leadership Succession
  - [`explainor/works.md`](explainor/works.md) — Workspace security & all 4 Workspace sub-tabs (`Overview & Work`, `Tasks`, `Contributions`, `Team Blog`) + UI animations
  - [`explainor/profiles.md`](explainor/profiles.md) — Profile Analytics, Visibility, Background/Card Styling, Notification Preferences, Friends & Public Profiles
- **Backend Setup & Test Commands:** [`backend/README.md`](backend/README.md)
