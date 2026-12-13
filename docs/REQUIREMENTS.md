# TeamFlow — Software Requirements Specification (SRS)

## 1. Project Overview

### 1.1 Introduction

TeamFlow is a full-stack project management and team collaboration application built using React, FastAPI, and MySQL 8 (via SQLAlchemy 2.0, PyMySQL, and Alembic).

It provides a centralized platform where users can create projects, build teams, assign tasks, track progress, and collaborate efficiently.

> **Terminology Note (Project vs. Team):** In TeamFlow, **Project** and **Team** refer to the same collaborative workspace — *Project* describes the work or collaboration being carried out, while *Team* describes the group of members working on that project. The existing `teams` database table, `team_id` foreign keys, and `/api/teams/*` API routes remain unchanged, and all contribution records, tasks, transfer requests, and blog posts associate directly with `team_id`.

### 1.2 Problem Statement

Managing projects through scattered communication channels, spreadsheets, and separate task-tracking tools can lead to confusion, missed deadlines, unclear responsibilities, and poor visibility into project progress.

TeamFlow aims to solve these problems by bringing project management and team collaboration into one organized platform.

### 1.3 Project Objectives

- Provide an organized workspace for managing multiple projects.
- Allow users to create projects and build teams.
- Make task assignment and progress tracking simple.
- Establish clear ownership and responsibilities.
- Improve collaboration through comments and notifications.
- Provide a dashboard for monitoring project and task progress.

### 1.4 Target Users

TeamFlow is designed for:

- **Project Owners:** Create projects, manage teams, control project settings, and transfer ownership.
- **Project Managers:** Manage project activities and coordinate team members according to their permissions.
- **Team Members:** View assigned tasks, update task progress, and collaborate with other members.

### 1.5 Project Scope

The first version of TeamFlow will include user authentication, project creation, team management, task management, task comments, project dashboards, and role-based permissions.

Additional capabilities such as file attachments, activity history, real-time collaboration, and advanced notifications can be introduced in future versions.

## 2. Functional Requirements

### 2.1 Authentication Module

- FR-01: The system shall allow users to register using their name, email, username, and password.
- FR-02: The system shall allow registered users to log in securely.
- FR-03: The system shall allow users to log out.
- FR-04: The system shall provide password reset functionality.
- FR-05: The system shall maintain authenticated user sessions.

### 2.2 User Management Module

- FR-06: Users shall be able to view and update their profiles.
- FR-07: Users shall be able to change their passwords.
- FR-08: The system shall maintain unique email addresses and usernames.

### 2.3 Project Management Module

- FR-09: Every registered user shall be able to create a project.
- FR-10: The project creator shall automatically become the Project Owner.
- FR-11: Project Owners shall be able to edit project details.
- FR-12: Project Owners shall be able to archive or delete their projects.
- FR-13: Project Owners shall be able to transfer ownership to any existing project member.
- FR-14: Ownership transfer shall require confirmation.
- FR-15: After ownership transfer, the previous owner shall automatically become a normal Team Member.
- FR-16: The new owner shall receive full project ownership permissions.

### 2.4 Team Management Module

- FR-17: Project Owners and authorized Project Managers shall be able to invite users using their email addresses or usernames.
- FR-18: Invited users shall be able to accept or reject invitations.
- FR-19: Users shall not receive project access until they accept an invitation.
- FR-20: Project Owners shall be able to cancel pending invitations.
- FR-21: Project Owners and authorized Project Managers shall be able to manage project membership.
- FR-22: Users shall be able to view their pending project invitations.

### 2.5 Task Management Module (Base Requirements)

- FR-23: Authorized project members shall be able to create tasks according to their permissions (supporting Self-Created, Assigned, and Free task categories; see Section 2.11).
- FR-24: Tasks shall contain a title, description, task category (`self`, `assigned`, `free`), priority, status, and optional deadline.
- FR-25: Leaders and Managers shall be able to assign tasks to project members or publish open Free Tasks.
- FR-26: Users shall be able to view tasks assigned to them, tasks they created themselves, and unclaimed Free Tasks in their team.
- FR-27: Assigned members, Leaders, and Managers shall be able to update task status and mark tasks Completed.
- FR-28: Tasks shall support the following workflow states:
  - To Do (`to_do`)
  - In Progress (`in_progress`)
  - Paused (`paused` — active while a transfer request awaits review)
  - Review (`review`)
  - Completed (`completed`)
- FR-29: Leaders and Managers shall be able to edit and delete any team task; Members shall be able to edit and delete only their own Self-Created tasks before completion.

### 2.6 Comments Module

- FR-30: Project members shall be able to comment on tasks.
- FR-31: Users shall be able to view the comments associated with a task.
- FR-32: The system shall record the comment author and creation time.

### 2.7 Dashboard Module

- FR-33: Users shall be able to view a dashboard containing relevant project information.
- FR-34: The dashboard shall display total, active, and completed projects.
- FR-35: The dashboard shall display pending and completed task statistics.
- FR-36: The system shall calculate project completion based on completed tasks.

### 2.8 Notifications Module

- FR-37: The system shall notify users when they receive project invitations.
- FR-38: The system shall notify members when tasks are assigned to them.
- FR-39: The system shall notify relevant users about important project and task updates.
- FR-40: The system shall notify users about upcoming task deadlines.

---

### 2.9 Existing Implemented Platform Baseline (Alignment Record)

The following capabilities are already implemented in the TeamFlow codebase (React + Vite frontend, Python FastAPI 4-folder backend, MySQL 8 database) and must be preserved when adding new modules:

- **Authentication & Sessions:** JWT-based registration, login, persistent sessions, and logout.
- **3-Tab Dashboard & Floating Bottom Navigation:** `Teams`, `Workspace`, and `Profile` (no additional primary bottom tabs).
- **Teams & Automatic Leadership Succession:** Create/join/host teams, explicit invitation accept/reject, role management (`owner`, `manager`, `member`), backup leader 15-minute recommendation popup, leader inactivity timer, atomic automatic/manual/recovery ownership transfer, and permanent `leadership_transfers` audit log.
- **Workspace Collaboration:** Work submissions with file attachments and review statuses (`pending`, `reviewed`, `completed`), private chronological team chat with three-dot menu (`Pin/Unpin`, 5-minute `Edit`, `Unsend`, `Delete`), and Recent Team Activity (submissions & joins).
- **Profile, Visibility, Friends & Appearance:** Real DB-backed Personal Work Analysis (Weekly/Monthly), 9-section Profile Visibility (`everyone`, `friends`, `team_members`, `only_me`), Public Profile view, Friends & User Search, Top Bar Notification Bell, and per-user Background/Card Transparency/Border customization with adaptive text contrast.

---

### 2.10 Member Contribution Tracking Module

- FR-41: The system shall track member contributions separately for each team/project via `team_id`.
- FR-42: The team leader (`owner`) shall be able to view the contribution records of every member in their team.
- FR-43: Every team member shall be able to view their own contribution records within each team they belong to.
- FR-44: By default, team members shall **not** be able to view other members' contribution records (enforced strictly on the backend).
- FR-45: The team leader (`owner`) shall be able to toggle public contribution visibility (`contributions_public`, default `false`) on or off per team.
- FR-46: When `contributions_public` is enabled for a team, all members of that team shall be able to view every team member's contribution records for that team.
- FR-47: The system shall record meaningful project contributions including completed tasks, logged task progress before transfer, work submissions (submitted/completed), and published team blog posts, linked to `(team_id, user_id)`.
- FR-48: Contribution records shall be append-only and permanently preserved:
  - Transferring a task preserves the original member's recorded contribution history and **never** credits the new member for work completed prior to handoff.
  - Task completion records preserve the distinction between **who performed the work** (`user_id` / task assignee) and **who marked or approved completion** (`approved_by_id` / `completed_by_id`).

---

### 2.11 Task Management System (Self-Created, Assigned, Free & Transfer Workflow)

All three task categories coexist within the same team Tasks interface while remaining clearly distinguishable via `task_type` badges and filters. Existing `work_submissions` functionality remains completely intact as a separate deliverable-submission workflow inside **Overview & Work**.

#### A. Self-Created Tasks (`task_type = 'self'` — Member Workflow)
- FR-49: Team members shall be able to create their own **Self-Created Tasks** for work they decide to undertake, automatically assigned to themselves (`created_by_id = current_user.id`, `assignee_id = current_user.id`), whenever the team leader enables `allow_member_self_tasks` (default `true`).
- FR-50: The team leader (`owner`) shall control whether members are allowed to create self-tasks via the per-team `allow_member_self_tasks` toggle.
- FR-51: Self-created tasks shall be visually and structurally distinguishable (`task_type = 'self'`) from leader/manager-created tasks.
- FR-52: A member shall be able to edit and delete their **own** self-created task **before completion** (`status != 'completed'`). Once completed, self-created tasks cannot be deleted by a member.

#### B. Assigned Tasks (`task_type = 'assigned'` — Leadership Workflow)
- FR-53: Both Team Leaders (`owner`) and Managers (`manager`) shall be able to create an **Assigned Task** by selecting a specific existing team member and entering a title, description, optional priority, and deadline.
- FR-54: Only the assigned member is responsible for executing the task (with Leader/Manager oversight); members cannot delete assigned tasks or change ownership/assignment outside the authorized transfer workflow.
- FR-55: Creating an assigned task shall automatically notify the assigned member (respecting their `task_assigned` preference).

#### C. Free Tasks (`task_type = 'free'` — Open Claimable Pool)
- FR-56: Both Team Leaders (`owner`) and Managers (`manager`) shall be able to create a **Free Task** without assigning it to any member (`assignee_id = NULL`, `task_type = 'free'`).
- FR-57: Any existing member of that team shall be able to claim an unclaimed Free Task.
- FR-58: Claiming a Free Task shall execute inside an **atomic database transaction** using row-level locking (`SELECT ... FOR UPDATE` / conditional update where `assignee_id IS NULL`) so that under simultaneous requests, strictly the first claimant becomes the sole owner and concurrent attempts receive `409 Conflict`.
- FR-59: A member **cannot delete** a Free Task, even after claiming it.

#### D. Completion, Deletion, Management & Pause-and-Review Transfers
- FR-60: Only **authorized leadership (`owner` or `manager`)** shall be able to mark a non-paused task `completed`. Regular members (`member`) can progress their own tasks (`to_do` → `in_progress` → `review` to submit work) and request transfers, but cannot mark tasks `completed` (`403 Forbidden`). Completion stores `tasks.completed_at` and `tasks.completed_by_id`, and writes a `contribution_records` entry crediting the work performer (`assignee_id`) while recording who approved/marked completion (`approved_by_id`).
- FR-61: Both Leaders (`owner`) and Managers (`manager`) shall be able to edit task details/assignments/deadlines and delete any task in their team. All task edit/delete/assignment rules shall be enforced strictly on the backend.
- FR-62: The current assignee of an **`in_progress`** task shall be able to submit a **Task Transfer Request** nominating another existing team member (with an optional reason and progress summary).
- FR-63: Immediately upon submitting a transfer request, the system shall **pause** the task (`status = 'paused'`, saving `paused_from_status = 'in_progress'`) so no status transitions or edits occur during review.
- FR-64: While a task is paused for transfer review, the system shall notify the Team Leader and Managers (respecting their `task_transfer` preference) and display the pending request for review.
- FR-65: Both Leaders (`owner`) and Managers (`manager`) shall be able to **Approve** or **Reject** a pending task transfer request inside an atomic transaction:
  - **If Approved:** The system writes a permanent `contribution_records` entry (`task_partial_progress`) crediting the original member (`from_user_id`) for their work up to handoff (recording `approved_by_id = reviewer.id`), reassigns `tasks.assignee_id` to `to_user_id`, resumes the task (`status = 'in_progress'`), records the decision, and notifies both members.
  - **If Rejected:** The original member remains `assignee_id`, the task resumes (`status = 'in_progress'`), the request is marked `rejected`, and the original member is notified.
- FR-66: Upon eventual task completion after a transfer, the new member receives completion credit only for their own phase in `contribution_records`, never overwriting or claiming credit for the original member's preserved contribution history.
- FR-67: Meaningful task actions by the leader (`owner`) — creating/deleting tasks, editing assignments, approving/rejecting transfers — shall reset the Automatic Leadership Succession inactivity timer.

---

### 2.12 Configurable Notification Preferences & Deadline Schedule Module

- FR-68: Users shall be able to configure their personal notification preferences from the existing **Settings** gear menu in Profile Settings, coexisting cleanly alongside **Change Visibility** and **Change Background**.
- FR-69: Notification preferences shall be stored per user (`users.notification_settings` JSON, all categories defaulting to `true`) and enforced on the backend before creating notification records.
- FR-70: Users shall be able to independently enable or disable notifications for:
  1. `task_assigned` — New task assignments (and free-task claim confirmations).
  2. `deadline_approaching` — Approaching task deadline reminders across all 5 scheduled thresholds.
  3. `task_overdue` — Tasks past their deadline that are not yet completed.
  4. `task_transfer` — Task transfer requests (to Leader/Managers) and approval/rejection decisions (to members).
  5. `task_completed` — Task completion updates (to Leader/Managers and assignee when marked by leadership).
  6. `new_blog_post` — New blog posts published in teams the user belongs to.
  7. `team_activity` — Other important team activities, including invitations, submission reviews, ownership transfers, and **Leadership Succession / Recovery alerts**.
- FR-71: **Multi-Tier Deadline Notification Schedule:** For every uncompleted task (`status != 'completed'`) with a `deadline` and an assignee, the background watcher shall trigger approaching-deadline alerts at exactly five thresholds before the deadline, plus an overdue alert after the deadline:
  1. **2 days (`48h`)** before deadline.
  2. **24 hours (`24h`)** before deadline.
  3. **5 hours (`5h`)** before deadline.
  4. **1 hour (`1h`)** before deadline.
  5. **10 minutes (`10m`)** before deadline — dispatched as an urgent alert (`deadline_urgent_10m`) that displays a **prominent danger-sign animation** in the UI to alert the member.
  6. **Overdue (`overdue`)** — once the current time passes `deadline` while `status != 'completed'`.
- FR-72: **Deduplication & Deadline Rescheduling:**
  - Each dispatched threshold key (`"48h"`, `"24h"`, `"5h"`, `"1h"`, `"10m"`, `"overdue"`) shall be recorded on the task (`tasks.notified_thresholds` JSON) inside the watcher transaction so duplicate notifications are never sent for the same task and threshold.
  - When a task is created close to its deadline (e.g., 3 hours remaining), already-elapsed thresholds (`48h`, `24h`, `5h`) are skipped rather than retroactively spammed; only upcoming thresholds fire.
  - Whenever a task's `deadline` is modified, `tasks.notified_thresholds` shall be adjusted automatically (clearing thresholds that now lie in the future relative to the new deadline) so reminders reschedule accurately without duplicates.
- FR-73: Existing Top Bar Notification Bell (`GET /api/notifications`, `POST /api/notifications/read`) shall display all enabled notification categories with unread counts and urgent styling for 10-minute deadline warnings.
- FR-74: **Strict Preference Enforcement (Including Succession/Recovery):** Critical Leadership Succession and Recovery notifications shall **strictly follow** the user's `notification_settings.team_activity` preference. If a user disables `team_activity`, succession and recovery alerts shall not bypass that setting. The underlying Automatic Leadership Succession workflow (timer, automatic transfer, recovery flow, audit log) remains unchanged.

---

### 2.13 Team Blog Module

- FR-75: Each team shall have a dedicated **Team Blog** section inside its Workspace accessible exclusively to members of that team.
- FR-76: The Team Blog shall support full CRUD operations: **Create**, **Read**, **Edit**, and **Delete** posts (title, markdown/plain-text body content, author info, created/updated timestamps).
- FR-77: Each team shall have a per-team setting `allow_member_blogs` defaulting to **`true`** (`BOOLEAN NOT NULL DEFAULT TRUE`) for newly created teams:
  - Both Team Leaders (`owner`) and Managers (`manager`) shall be able to enable or disable `allow_member_blogs`.
  - When `allow_member_blogs = true`: all team members (`owner`, `manager`, `member`) can create and publish posts.
  - When `allow_member_blogs = false`: only authorized leadership (`owner` and `manager`) can create and publish posts.
- FR-78: Post authors shall always be able to edit and delete their own posts (even if `allow_member_blogs` is later disabled).
- FR-79: Both Team Leaders (`owner`) and Managers (`manager`) shall be able to moderate (edit and delete) **any** post in their team.
- FR-80: Publishing a new blog post shall record a contribution entry (`blog_published`) for the author in `contribution_records` and notify team members whose `new_blog_post` notification preference is enabled.

---

### 2.14 UI Animations & Motion Guidelines

- FR-81: The frontend shall include subtle, lightweight, GPU-accelerated CSS animations (`transform` and `opacity` only — avoiding layout thrashing) for key user interactions:
  - Task creation (smooth card entrance slide/fade).
  - Task completion (crisp checkmark pop / subtle emerald pulse).
  - Task transfer & pause state transitions (smooth badge/status transition).
  - **10-minute deadline urgency warning** (prominent pulsing **danger-sign animation** — animated warning triangle icon + high-contrast red/amber urgency pulse on the task card and notification banner/popover).
  - Form submission feedback (gentle alert/toast entrance and button press feedback).
  - Notifications appearing (badge pop animation & smooth popover reveal).
  - New blog post creation (smooth card entrance).
- FR-82: Standard UI animations shall stay concise (`150ms–320ms`), non-blocking, and never degrade scrolling or form responsiveness; the 10-minute danger-sign animation shall remain visually unmistakable without blocking interaction.
- FR-83: All animations shall respect `@media (prefers-reduced-motion: reduce)` for accessibility (falling back to a static high-contrast danger indicator when reduced motion is enabled).
- FR-84: Lightweight native CSS keyframes/transitions shall be preferred over heavy third-party animation libraries to keep the Vite bundle fast.

---

## 3. System Architecture & Conventions

All additions must strictly preserve TeamFlow's finalized architecture:

- **Frontend:** Existing React + Vite SPA (`frontend/src/`). Preserve the 3 primary bottom navigation tabs (`Teams`, `Workspace`, `Profile`), existing Sign Up/Login pages, DashboardLayout adaptive background/card system, existing `work_submissions` flow, and Profile Settings gear menu.
- **Backend (Strict 4-Folder Layout):**
  - `backend/app/models/` — SQLAlchemy ORM models (`tables.py`) and DB session (`database.py`).
  - `backend/app/dtos/` — Pydantic v2 request/response schemas (`auth.py`, `team.py`, `workspace.py`, `profile.py`).
  - `backend/app/repo/` — Database queries, atomic transactions, permission helpers (`auth_repo.py`, `team_repo.py`, `workspace_repo.py`, `profile_repo.py`).
  - `backend/app/controller/` — FastAPI route handlers (`auth.py`, `teams.py`, `workspace.py`, `profile.py`).
  - `backend/app/main.py` — App initialization, CORS, static uploads, router registration, and background `lifespan` watcher (handling both leadership succession and multi-tier deadline/overdue notifications).
- **Database:** **MySQL 8** using **SQLAlchemy 2.0**, **PyMySQL**, and **Alembic** migrations. (MySQL 8 is the sole database across development, testing, and documentation.)
- **Terminology & Table Stability:** Keep existing `teams` table and `team_id` foreign keys unchanged; associate all project-scoped entities (`tasks`, `task_transfer_requests`, `contribution_records`, `blog_posts`, `work_submissions`, `messages`) with `team_id`.
- **File Discipline:** Extend existing controller, repo, DTO, and page files wherever practical rather than creating unnecessary helper folders or one-file-per-function modules.

---

## 4. Database Entities, Relationships & Schema Changes

### 4.1 Modifications to Existing Tables

1. **`teams` table** — add 3 boolean settings columns:
   - `contributions_public` (`BOOLEAN NOT NULL DEFAULT FALSE`) — owner toggle for team-wide contribution visibility.
   - `allow_member_blogs` (`BOOLEAN NOT NULL DEFAULT TRUE`) — owner/manager toggle allowing members to publish blog posts (enabled by default).
   - `allow_member_self_tasks` (`BOOLEAN NOT NULL DEFAULT TRUE`) — owner toggle allowing members to create self-tasks (enabled by default).
2. **`users` table** — add 1 JSON column:
   - `notification_settings` (`JSON NULL`) — per-user notification preference flags (`task_assigned`, `deadline_approaching`, `task_overdue`, `task_transfer`, `task_completed`, `new_blog_post`, `team_activity`), merged with all-`true` defaults in code.

### 4.2 New Tables

1. **`tasks`**
   - `id` (PK, autoincrement)
   - `team_id` (FK → `teams.id`, `ON DELETE CASCADE`, indexed)
   - `created_by_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable)
   - `assignee_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable, indexed) — `NULL` when an unclaimed Free Task; auto-set to `created_by_id` for Self-Created Tasks
   - `completed_by_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable) — records who marked/approved completion, distinct from `assignee_id` who performed the work
   - `task_type` (`ENUM('self', 'assigned', 'free')`, not null)
   - `title` (`VARCHAR(200)`, not null)
   - `description` (`TEXT`, not null)
   - `priority` (`ENUM('low', 'medium', 'high')`, default `'medium'`, not null)
   - `status` (`ENUM('to_do', 'in_progress', 'review', 'paused', 'completed')`, default `'to_do'`, not null)
   - `paused_from_status` (`VARCHAR(30)`, nullable) — stores prior status before transfer pause so resume restores exact state
   - `deadline` (`DATETIME(timezone=True)`, nullable, indexed)
   - `notified_thresholds` (`JSON NULL`) — tracks already-sent deadline threshold keys (`["48h", "24h", "5h", "1h", "10m", "overdue"]`) to prevent duplicates and automatically re-sync when `deadline` changes
   - `claimed_at` (`DATETIME(timezone=True)`, nullable)
   - `completed_at` (`DATETIME(timezone=True)`, nullable)
   - `created_at`, `updated_at` (`DATETIME(timezone=True)`)
   - Indexes: `(team_id, status)`, `(team_id, task_type)`, `(team_id, assignee_id)`, `(deadline, status)`

2. **`task_transfer_requests`**
   - `id` (PK, autoincrement)
   - `task_id` (FK → `tasks.id`, `ON DELETE CASCADE`, indexed)
   - `team_id` (FK → `teams.id`, `ON DELETE CASCADE`, indexed)
   - `from_user_id` (FK → `users.id`, `ON DELETE CASCADE`, not null)
   - `to_user_id` (FK → `users.id`, `ON DELETE CASCADE`, not null)
   - `reason` (`TEXT`, default `""`, not null)
   - `progress_summary` (`TEXT`, default `""`, not null) — captures work completed by the original member before handoff
   - `status` (`ENUM('pending', 'approved', 'rejected')`, default `'pending'`, not null)
   - `reviewed_by_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable) — Leader or Manager who reviewed the request
   - `created_at` (`DATETIME(timezone=True)`), `responded_at` (`DATETIME(timezone=True)`, nullable)
   - CheckConstraint: `from_user_id <> to_user_id`
   - Indexes: `(team_id, status)`, `(task_id, status)`

3. **`contribution_records`** (Append-Only Per-Team Audit Ledger)
   - `id` (PK, autoincrement)
   - `team_id` (FK → `teams.id`, `ON DELETE CASCADE`, indexed)
   - `user_id` (FK → `users.id`, `ON DELETE CASCADE`, indexed) — the member who performed the work
   - `approved_by_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable) — the member/leader/manager who marked or approved the completion/transfer (preserves performer vs. approver distinction)
   - `action_type` (`ENUM('task_completed', 'task_partial_progress', 'work_submitted', 'work_completed', 'blog_published')`, not null)
   - `reference_type` (`VARCHAR(40)`, nullable — e.g., `'task'`, `'submission'`, `'blog_post'`)
   - `reference_id` (`INTEGER`, nullable)
   - `summary` (`VARCHAR(255)`, not null)
   - `points` (`INTEGER`, default `1`, not null) — lightweight contribution weight for summary views
   - `created_at` (`DATETIME(timezone=True)`, indexed)
   - Index: `(team_id, user_id, created_at)`
   - **Audit Guarantee:** Records are append-only and tied directly to the user who performed the work; task transfer or deletion never reassigns historical contribution rows to another user.

4. **`blog_posts`**
   - `id` (PK, autoincrement)
   - `team_id` (FK → `teams.id`, `ON DELETE CASCADE`, indexed)
   - `author_id` (FK → `users.id`, `ON DELETE SET NULL`, nullable, indexed)
   - `title` (`VARCHAR(200)`, not null)
   - `content` (`TEXT`, not null)
   - `created_at`, `updated_at` (`DATETIME(timezone=True)`)
   - Index: `(team_id, created_at)`

5. **Preserved Existing Tables (Unchanged):**
   - `work_submissions` remains intact (and creating/completing a work submission additionally appends a `contribution_records` entry for that team/member).

---

## 5. Complete Backend REST API Specification (Existing & Newly Required Routes)

All endpoints live under the strict 4-folder backend architecture (`controller/auth.py`, `controller/teams.py`, `controller/workspace.py`, `controller/profile.py`, plus `app/main.py`).

### Global API Design & Security Rules
- **Authentication:** All routes except `/api/health`, `POST /api/auth/register`, and `POST /api/auth/login` require `Authorization: Bearer <jwt>` resolved via `get_current_user()`.
- **Team Scoping:** Every team-scoped route calls `get_team_and_membership(team_id, current_user, db)` and scopes all database queries by `team_id` (`403 Forbidden` for non-members; `404 Not Found` if an entity does not belong to `team_id`).
- **Backend Permission Enforcement:** Owner-only vs. Manager vs. Member permissions are strictly validated on the backend — never by frontend UI hiding alone.
- **No Duplicate Endpoints:** Existing routes (notably `PATCH /api/teams/{team_id}` and `POST /api/notifications/read`) are extended rather than duplicated.
- **Route Status Tags:** `Existing` = already implemented in codebase; `Extended` = existing route expanded with new fields/rules; `New` = newly required route for approved features.

---

### 5.1 Authentication & System (`app/main.py`, `controller/auth.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `GET /api/health` | Check API & MySQL database health | Public (no auth) | None | `200 OK` `{ status, service, database }` | Runs lightweight `SELECT 1` against MySQL. |
| `Existing` | `POST /api/auth/register` | Register a new TeamFlow account | Public (no auth) | JSON `{ full_name, username, email, password }` | `201 Created` `AuthResponse` (`{ access_token, token_type, user }`) | Email & username must be unique (case-insensitive, `409 Conflict`); password hashed with PBKDF2/bcrypt; initializes default visibility, appearance, and notification settings. |
| `Existing` | `POST /api/auth/login` | Authenticate an existing user | Public (no auth) | JSON `{ identifier, password }` (`identifier` = email or username) | `200 OK` `AuthResponse` (`{ access_token, token_type, user }`) | Rejects invalid credentials with `401 Unauthorized`. |
| `Existing` | `GET /api/auth/me` | Fetch currently authenticated user profile & settings | Authenticated user | None | `200 OK` `UserPublic` (includes `visibility_settings`, `appearance_settings`, `notification_settings`) | Returns `401` if JWT is missing/expired. |

---

### 5.2 Users and Profiles (`controller/profile.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `GET /api/users/me` | Get own user profile | Authenticated user | None | `200 OK` `UserPublic` | Returns only `current_user`. |
| `Existing` | `PATCH /api/users/me` | Update full name, username, bio, job title | Authenticated user (own account) | JSON `{ full_name?, username?, bio?, job_title? }` | `200 OK` `UserPublic` | `full_name` >= 2 chars (`400`); username matches `^[a-zA-Z0-9._-]+$` and unique (`409`). |
| `Existing` | `POST /api/users/me/avatar` | Upload or replace profile photo | Authenticated user (own account) | `multipart/form-data` (`file`) | `200 OK` `UserPublic` | Allowed images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`), max `5 MB`; stored under `/uploads/avatars/`. |
| `Existing` | `GET /api/users/search` | Search registered users by name, username, or email | Authenticated user | Query `?q=<string>` (max 100 chars) | `200 OK` `list[UserSearchResult]` | Excludes self; enforces each target's `basic_info` & `bio` visibility via batch queries (no N+1). |
| `Existing` | `GET /api/users/{user_id}/profile` | View another user's public profile & visible analytics | Authenticated user | Query `?range=weekly\|monthly` | `200 OK` `PublicProfileResponse` | Evaluates all 9 visibility sections (`everyone`, `friends`, `team_members`, `only_me`) on the backend; hidden sections are returned as `null` and never leaked. |
| `Existing` | `GET /api/analytics/me` | Fetch real DB-backed personal productivity analytics | Authenticated user (own account) | Query `?range=weekly\|monthly` | `200 OK` `PersonalAnalyticsResponse` | Computed strictly from live MySQL tables (`team_members`, `work_submissions`, `messages`, `friends`). |
| `Existing` | `GET /api/friends` | List accepted friends | Authenticated user | None | `200 OK` `list[FriendItemResponse]` | Uses canonical `(user_low_id, user_high_id)` pairs; respects friend's `basic_info` visibility. |
| `Existing` | `GET /api/friends/requests` | List pending incoming and outgoing friend requests | Authenticated user | None | `200 OK` `{ incoming: [...], outgoing: [...] }` | Returns only `status = 'pending'` requests involving `current_user`. |
| `Existing` | `POST /api/friends/requests` | Send a friend request | Authenticated user | JSON `{ receiver_id }` | `201 Created` `FriendRequestResponse` | Rejects self (`400`), already friends (`409`), or duplicate pending request in either direction (`409`); notifies receiver if enabled. |
| `Existing` | `POST /api/friends/requests/{request_id}/accept` | Accept an incoming friend request | Request `receiver_id` only | None | `200 OK` `FriendRequestResponse` | Atomic transaction marks request `accepted` and inserts canonical `(low, high)` friendship (`403` for non-receiver). |
| `Existing` | `POST /api/friends/requests/{request_id}/reject` | Reject an incoming friend request | Request `receiver_id` only | None | `200 OK` `FriendRequestResponse` | Marks `rejected` without inserting into `friends` (`403` for non-receiver). |
| `Existing` | `DELETE /api/friends/{friend_user_id}` | Remove an existing friend | Authenticated user (one of the pair) | None | `204 No Content` | Deletes canonical `(low, high)` row (`404` if not friends). |

---

### 5.3 Teams and Membership (`controller/teams.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `POST /api/teams` | Create a new team/project | Any authenticated user | JSON `{ name, description? }` | `201 Created` `TeamDetailResponse` | Atomic transaction creates `teams` row (unique `TF-XXXXXX` code, `contributions_public=false`, `allow_member_self_tasks=true`, `allow_member_blogs=true`) and assigns creator `role = 'owner'`. |
| `Existing` | `GET /api/teams` | List all teams the user belongs to | Authenticated user | None | `200 OK` `list[TeamSummaryResponse]` | Evaluates due successions, returns teams with grouped member counts and settings flags (no N+1). |
| `Existing` | `POST /api/teams/join` | Join a team directly via unique invite code | Authenticated user | JSON `{ invite_code }` | `200 OK` `TeamSummaryResponse` | `404` invalid code, `409` already a member; clears owner's backup recommendation dismissal if no backup leader is set. |
| `Existing` | `GET /api/teams/{team_id}` | Get full team details, members, settings & succession info | Team member (`owner`, `manager`, `member`) | None | `200 OK` `TeamDetailResponse` | Scoped by membership (`403` non-members); includes `contributions_public`, `allow_member_self_tasks`, `allow_member_blogs`, and succession status. |
| `Extended` | `PATCH /api/teams/{team_id}` | Update team name, description, and team feature settings | **Owner** (`name`, `description`, `contributions_public`, `allow_member_self_tasks`, `allow_member_blogs`); **Manager** (`allow_member_blogs` only) | JSON `{ name?, description?, contributions_public?, allow_member_self_tasks?, allow_member_blogs? }` | `200 OK` `TeamSummaryResponse` | **Reuses existing route (no duplicate settings endpoints).** Rejects regular `member` with `403`. Rejects `manager` attempting to modify Owner-only fields (`name`, `description`, `contributions_public`, `allow_member_self_tasks`) with `403 Forbidden`. Resets leader inactivity timer when updated by Owner. |
| `Existing` | `DELETE /api/teams/{team_id}` | Permanently delete a team and its cascaded data | **Owner only** | None | `204 No Content` | `403` for Manager/Member; cascades deletes across `team_members`, `team_invitations`, `work_submissions`, `messages`, `tasks`, `task_transfer_requests`, `contribution_records`, `blog_posts`. |
| `Existing` | `PATCH /api/teams/{team_id}/members/{member_user_id}` | Promote/demote a member between `member` and `manager` | **Owner only** | JSON `{ role: "member" \| "manager" }` | `200 OK` `TeamMemberResponse` | Cannot set `role = "owner"` here (`400` — use transfer ownership); resets leader inactivity timer. |
| `Existing` | `DELETE /api/teams/{team_id}/members/{member_user_id}` | Remove a member (or leave team) | **Owner** (anyone except self); **Manager** (regular `member`s only); **Self** (any non-owner leaving) | None | `204 No Content` | Cannot remove the team `owner` (`400`); Manager cannot remove another Manager (`403`); clears `backup_leader_id` if removed user was backup. |
| `Existing` | `POST /api/teams/{team_id}/invitations` | Invite a registered user by username or email | **Owner or Manager** | JSON `{ identifier }` | `201 Created` `InvitationResponse` | Does **not** add invitee to `team_members` until explicitly accepted; rejects self (`400`), existing members (`409`), duplicate pending invites (`409`); notifies invitee under `team_activity`. |
| `Existing` | `GET /api/teams/{team_id}/invitations` | List pending invitations sent by a team | **Owner or Manager** | None | `200 OK` `list[InvitationResponse]` | `403` for regular Members. |
| `Existing` | `GET /api/invitations/pending` | List pending invitations addressed to current user | Authenticated user | None | `200 OK` `list[InvitationResponse]` | Scoped strictly to `invitee_id == current_user.id` and `status == 'pending'`. |
| `Existing` | `POST /api/invitations/{invitation_id}/accept` | Explicitly accept a team invitation | Invitation `invitee_id` only | None | `200 OK` `InvitationResponse` | Atomic transaction sets `status = 'accepted'` and inserts `(team_id, user_id, role='member')`; resets owner backup-recommendation prompt if no backup exists. |
| `Existing` | `POST /api/invitations/{invitation_id}/reject` | Reject a team invitation | Invitation `invitee_id` only | None | `200 OK` `InvitationResponse` | Sets `status = 'rejected'`; does not touch `team_members`. |
| `Existing` | `DELETE /api/invitations/{invitation_id}` | Cancel a pending team invitation | **Owner or Manager** of that team | None | `204 No Content` | Soft-cancels (`status = 'cancelled'`) only if still `pending`. |

---

### 5.4 Leadership and Succession (`controller/teams.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `POST /api/teams/{team_id}/transfer-ownership` | Manually transfer team ownership to an existing member | **Owner only** | JSON `{ new_owner_id }` | `200 OK` `TeamDetailResponse` | Atomic row-locked transaction promotes target to `owner`, demotes prior owner to `member`, ensures strictly 1 owner, inserts `leadership_transfers` (`manual`), notifies under `team_activity` if enabled. |
| `Existing` | `GET /api/teams/backup-recommendations` | Fetch owned teams needing a backup leader popup | Authenticated user (evaluates owned teams) | None | `200 OK` `list[BackupRecommendationResponse]` | Returns owned teams with >= 2 members, `backup_leader_id IS NULL`, and never dismissed or >= 15 min since `backup_prompt_dismissed_at`. Highlights newest member. |
| `Existing` | `POST /api/teams/{team_id}/backup-recommendation/dismiss` | Snooze the backup leader popup for 15 minutes | **Owner only** | None | `204 No Content` | Stamps `backup_prompt_dismissed_at = now()`; deliberately does **not** reset `leader_last_active_at`. |
| `Existing` | `PATCH /api/teams/{team_id}/succession` | Select/clear backup leader and configure inactivity timer | **Owner only** | JSON `{ backup_leader_id?, inactivity_days? }` | `200 OK` `TeamDetailResponse` | `inactivity_days` must be `1–365`; `backup_leader_id` must be an existing non-owner member of the same team; resets `leader_last_active_at`. |
| `Existing` | `GET /api/teams/{team_id}/leadership-history` | View permanent leadership transfer audit trail | Team member (`owner`, `manager`, `member`) | None | `200 OK` `list[LeadershipTransferResponse]` | Read-only immutable history from `leadership_transfers` (`manual`, `automatic`, `recovery`). |
| `Existing` | `POST /api/teams/{team_id}/recover-leadership` | Execute authorized leadership recovery when leader is inactive and no backup exists | **Manager** (if team has managers) OR **longest-standing non-owner member** (if no managers exist) | JSON `{ new_owner_id? }` | `200 OK` `TeamDetailResponse` | Row-locked (`SELECT ... FOR UPDATE`); rejected if team is not overdue or already has a backup leader (`400`); preserves all data; logs `recovery` transfer; notifies members whose `team_activity` is enabled. |

---

### 5.5 Workspace, Work Submissions, Chat & Activity (`controller/workspace.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `POST /api/teams/{team_id}/submissions` | Submit completed deliverable work with optional file attachment | Team member (`owner`, `manager`, `member`) | `multipart/form-data` (`title`, `description`, `attachment?`) | `201 Created` `SubmissionResponse` | Preserved intact; validates allowed file extensions & `15 MB` limit; appends `work_submitted` to `contribution_records` once Contribution Tracking is implemented; resets leader activity if Owner. |
| `Existing` | `GET /api/teams/{team_id}/submissions` | List team work submissions | Team member | Query `?mine_only=false\|true` | `200 OK` `list[SubmissionResponse]` | Scoped to `team_id`; newest first. |
| `Existing` | `PATCH /api/teams/{team_id}/submissions/{submission_id}` | Review/update submission status (`pending`, `reviewed`, `completed`) | **Owner or Manager** | JSON `{ status, reviewer_note? }` | `200 OK` `SubmissionResponse` | `403` for regular Members; notifies author under `team_activity` if enabled; appends `work_completed` to `contribution_records` when marked `completed` (recording `approved_by_id = reviewer`). |
| `Existing` | `GET /api/teams/{team_id}/messages` | List private chronological team chat messages | Team member | Query `?limit=100` (`1–300`) | `200 OK` `list[MessageResponse]` | Scoped to `team_id`; returned oldest → newest; non-members get `403`. |
| `Existing` | `POST /api/teams/{team_id}/messages` | Send a message in team chat | Team member | JSON `{ content }` (`1–2000` chars) | `201 Created` `MessageResponse` | Rejects blank whitespace (`400`); excluded from Recent Team Activity. |
| `Existing` | `PATCH /api/teams/{team_id}/messages/{message_id}/pin` | Pin or unpin a chat message | Team member | JSON `{ is_pinned: bool }` | `200 OK` `MessageResponse` | Cannot pin an unsent message (`400`). |
| `Existing` | `PATCH /api/teams/{team_id}/messages/{message_id}` | Edit a chat message within 5 minutes | Message **sender only** | JSON `{ content }` | `200 OK` `MessageResponse` | Enforces `sender_id == current_user.id` (`403`), `!is_unsent` (`400`), and `age <= 5 minutes` (`400`). |
| `Existing` | `POST /api/teams/{team_id}/messages/{message_id}/unsend` | Unsend a chat message (replaces with placeholder) | Message **sender only** | None | `200 OK` `MessageResponse` | Sets `is_unsent = true`, clears `content` and `is_pinned`. |
| `Existing` | `DELETE /api/teams/{team_id}/messages/{message_id}` | Permanently delete a chat message | Message **sender**, **Owner**, or **Manager** | None | `204 No Content` | Permanently removes row from `messages`. |
| `Existing` | `GET /api/teams/{team_id}/activity` | Get Recent Team Activity timeline (excluding chat messages) | Team member | Query `?limit=25` (`1–100`) | `200 OK` `list[TeamActivityItem]` | Combines submissions, member joins, and (when implemented) task/blog milestones; excludes chat messages. |

---

### 5.6 Tasks (`controller/workspace.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `New` | `GET /api/teams/{team_id}/tasks` | List all tasks in a team | Team member (`owner`, `manager`, `member`) | Query `?task_type=self\|assigned\|free`, `?status=to_do\|in_progress\|paused\|review\|completed`, `?mine_only=false\|true` | `200 OK` `list[TaskResponse]` | Scoped strictly to `team_id`; includes `task_type`, `assignee`, `created_by`, `completed_by`, `deadline`, `notified_thresholds`, and `is_deadline_urgent_10m` flag. |
| `New` | `POST /api/teams/{team_id}/tasks` | Create an `assigned`, `free`, or `self` task | `assigned` & `free`: **Owner or Manager**; `self`: **Owner/Manager** always, **Member** when `team.allow_member_self_tasks == true` | JSON `{ task_type: "self"\|"assigned"\|"free", title, description, priority?, deadline?, assignee_id? }` | `201 Created` `TaskResponse` | **Validation:** `assigned` requires valid `assignee_id` in same `team_id` (`400`/`404`) and notifies assignee (`task_assigned`); `free` forces `assignee_id = null`; `self` forces `assignee_id = current_user.id` and rejects Members with `403` when `allow_member_self_tasks = false`. Pre-populates elapsed thresholds in `notified_thresholds` so near-deadline tasks never trigger retroactive alert storms. Resets leader activity when Owner acts. |
| `New` | `PATCH /api/teams/{team_id}/tasks/{task_id}` | Edit permitted task fields, update status, or mark task `completed` | **Owner or Manager** (full edit & status/completion); **Assigned Member** (status/completion; plus `title`/`description`/`priority`/`deadline` on own uncompleted `self` tasks only) | JSON `{ title?, description?, priority?, deadline?, assignee_id?, status? }` | `200 OK` `TaskResponse` | **Safeguards:** Status changes are blocked (`409 Conflict`) while `status == 'paused'` (pending transfer). Regular members cannot change `assignee_id` or `task_type` (`403`), and cannot edit `title`/`description`/`deadline` on `assigned`, `free`, or already-completed `self` tasks (`403`). **Completion:** Both assignee and Owner/Manager can set `status = 'completed'`; stamps `completed_at`, `completed_by_id = current_user.id`, appends `task_completed` in `contribution_records` (`user_id = task.assignee_id`, `approved_by_id = current_user.id`), and notifies under `task_completed`. **Deadline change:** Clears future threshold keys in `notified_thresholds` so 48h/24h/5h/1h/10m alerts reschedule cleanly. |
| `New` | `POST /api/teams/{team_id}/tasks/{task_id}/claim` | Atomically claim an unclaimed Free Task | Any team member (`owner`, `manager`, `member`) | None | `200 OK` `TaskResponse` | **Atomic Concurrency Guard:** Runs inside a transaction using `SELECT ... FOR UPDATE` on `tasks` row (scoped to `team_id`). Rejects non-`free` tasks (`400`) and already-claimed tasks (`409 Conflict` if `assignee_id IS NOT NULL`). Sets `assignee_id = current_user.id` and `claimed_at = now()`, guaranteeing strictly one winner under simultaneous requests. |
| `New` | `DELETE /api/teams/{team_id}/tasks/{task_id}` | Delete a task | **Owner or Manager** (any task in team); **Member** (own `self` task **before completion** only) | None | `204 No Content` | **Strict Backend Rules:** Returns `403 Forbidden` if a Member attempts to delete an `assigned` task, a `free` task (even after claiming it), someone else's task, or an already-`completed` `self` task. Historical `contribution_records` rows are **never** deleted when a task is removed. Resets leader activity when Owner deletes. |

---

### 5.7 Task Transfers (`controller/workspace.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `New` | `POST /api/teams/{team_id}/tasks/{task_id}/transfer-requests` | Request transfer of an `in_progress` task to another teammate | Current task `assignee_id` only | JSON `{ to_user_id, reason?, progress_summary? }` | `201 Created` `TaskTransferResponse` | **Atomic Pause Safeguard:** Locks `tasks` row (`SELECT ... FOR UPDATE`). Requires `task.assignee_id == current_user.id` (`403`), `task.status == 'in_progress'` (`400`), `to_user_id != current_user.id` (`400`), `to_user_id` is a member of `team_id` (`404`), and no existing pending transfer (`409`). Immediately sets `task.status = 'paused'` and `paused_from_status = 'in_progress'`, creates pending request, and notifies Owner & Managers (`task_transfer`). |
| `New` | `GET /api/teams/{team_id}/task-transfers` | List task transfer requests for a team | **Owner & Manager** (all team requests); **Member** (requests where `from_user_id` or `to_user_id` is self) | Query `?status=pending\|approved\|rejected` | `200 OK` `list[TaskTransferResponse]` | Scoped strictly to `team_id`. |
| `New` | `POST /api/teams/{team_id}/task-transfers/{request_id}/approve` | Approve a pending transfer request | **Owner or Manager** | None | `200 OK` `TaskTransferResponse` | **Atomic Attribution Safeguard:** Row-locks both `task_transfer_requests` and `tasks` (`SELECT ... FOR UPDATE`). Rejects non-pending (`409`). Verifies `to_user_id` is still in `team_id`. Appends permanent `contribution_records` entry (`task_partial_progress`, `user_id = from_user_id`, `approved_by_id = current_user.id`), reassigns `task.assignee_id = to_user_id`, resumes `task.status = 'in_progress'`, clears `paused_from_status`, marks request `approved`, notifies both members (`task_transfer`), and resets leader activity if Owner. |
| `New` | `POST /api/teams/{team_id}/task-transfers/{request_id}/reject` | Reject a pending transfer request | **Owner or Manager** | None | `200 OK` `TaskTransferResponse` | **Atomic Resume Safeguard:** Row-locks request and task (`SELECT ... FOR UPDATE`). Rejects non-pending (`409`). Keeps original `assignee_id`, restores `task.status = 'in_progress'`, marks request `rejected` (`reviewed_by_id = current_user.id`), notifies original assignee (`task_transfer`), and resets leader activity if Owner. |

---

### 5.8 Contributions (`controller/workspace.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `New` | `GET /api/teams/{team_id}/contributions` | View per-member contribution summaries & immutable ledger for a team | **Owner** (always all members); **Manager & Member** (all members if `team.contributions_public == true`, otherwise **strictly own records only**) | Query `?user_id=<int>` (optional filter) | `200 OK` `TeamContributionsResponse` (`{ team_id, contributions_public, summaries: [...], records: [...] }`) | **Strict Backend Privacy:** When `contributions_public == false` and caller is not `owner`, requesting another `user_id` returns `403 Forbidden`, and unfiltered calls return **only** `current_user`'s rows (other members' records are never serialized). Each record includes `user` (performer) and `approved_by` (approver/completer) to preserve attribution. |
| `Extended` | `PATCH /api/teams/{team_id}` *(reused)* | Toggle `contributions_public` visibility for the team | **Owner only** | JSON `{ contributions_public: bool }` | `200 OK` `TeamSummaryResponse` | Returns `403 Forbidden` for Managers and Members. |

---

### 5.9 Team Blog (`controller/workspace.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `New` | `GET /api/teams/{team_id}/blog` | Read team blog posts (newest first) | Team member (`owner`, `manager`, `member`) | Query `?limit=50` (`1–200`) | `200 OK` `list[BlogPostResponse]` | Scoped strictly to `team_id`; non-members receive `403 Forbidden`. |
| `New` | `POST /api/teams/{team_id}/blog` | Publish a new team blog post | **Owner & Manager** always; **Member** when `team.allow_member_blogs == true` (default `true`) | JSON `{ title, content }` (`title` 2–200 chars, `content` 1–20000 chars) | `201 Created` `BlogPostResponse` | Rejects Members with `403` when `allow_member_blogs == false`. Appends `blog_published` to `contribution_records` (`user_id = current_user.id`) and notifies teammates whose `new_blog_post` setting is enabled. |
| `New` | `PATCH /api/teams/{team_id}/blog/{post_id}` | Edit a blog post | Post **author**, **Owner**, or **Manager** | JSON `{ title?, content? }` | `200 OK` `BlogPostResponse` | Authors retain edit permission on their own posts even if `allow_member_blogs` is later disabled; other regular members get `403`. |
| `New` | `DELETE /api/teams/{team_id}/blog/{post_id}` | Delete a blog post | Post **author**, **Owner**, or **Manager** | None | `204 No Content` | Authors can delete own posts; Owner & Manager can moderate/delete any post (`403` for other members). Historical `contribution_records` remain intact. |
| `Extended` | `PATCH /api/teams/{team_id}` *(reused)* | Enable or disable `allow_member_blogs` | **Owner or Manager** | JSON `{ allow_member_blogs: bool }` | `200 OK` `TeamSummaryResponse` | Default `true` on new teams; returns `403 Forbidden` for regular Members. |

---

### 5.10 Notifications (`controller/profile.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `GET /api/notifications` | Retrieve recent notifications & unread count for current user | Authenticated user (own notifications) | None | `200 OK` `NotificationListResponse` (`{ unread_count, items: [...] }`) | Returns latest 30 rows scoped to `user_id == current_user.id`; includes urgent `notif_type = 'deadline_urgent_10m'` items for 10-minute danger-sign animation. |
| `Extended` | `POST /api/notifications/read` | Mark all unread notifications (or optional specific IDs) as read | Authenticated user (own notifications) | Optional JSON `{ notification_ids?: list[int] }` (empty body marks all unread read) | `204 No Content` | Scoped strictly to `user_id == current_user.id`; backwards-compatible with empty POST body used today. |

---

### 5.11 Settings and Preferences (`controller/profile.py`)

| Status | Method & Endpoint | Purpose | Required Role / Permissions | Request Body / Params | Expected Response | Validation & Authorization Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `Existing` | `GET /api/users/me/visibility` | Get 9-section profile visibility settings | Authenticated user (own account) | None | `200 OK` `VisibilitySettingsDTO` | Merges defaults (`everyone`) for any missing keys. |
| `Existing` | `PATCH /api/users/me/visibility` | Save 9-section profile visibility settings | Authenticated user (own account) | JSON `VisibilitySettingsDTO` (`everyone\|friends\|team_members\|only_me` per section) | `200 OK` `UserPublic` | Strict enum validation (`422` on invalid visibility value). |
| `Existing` | `PATCH /api/users/me/appearance` | Save per-user background mode/color, card opacity & border color | Authenticated user (own account) | JSON `{ bg_type: "default"\|"color"\|"image", bg_color, card_opacity, card_border_color }` | `200 OK` `UserPublic` | `card_opacity` clamped `0.35–1.0`; requires uploaded image before selecting `bg_type = "image"` (`400`); isolated per user row. |
| `Existing` | `POST /api/users/me/appearance/background` | Upload a personal background image | Authenticated user (own account) | `multipart/form-data` (`file`) | `200 OK` `UserPublic` | Image extensions only, max `8 MB`; saved to `/uploads/backgrounds/`; updates only `current_user.appearance_settings`. |
| `New` | `GET /api/users/me/notifications/settings` | Fetch personal notification preferences (7 categories) | Authenticated user (own account) | None | `200 OK` `NotificationSettingsDTO` | Merges all-`true` defaults for any unset keys. |
| `New` | `PATCH /api/users/me/notifications/settings` | Update personal notification preferences | Authenticated user (own account) | JSON `{ task_assigned, deadline_approaching, task_overdue, task_transfer, task_completed, new_blog_post, team_activity }` | `200 OK` `UserPublic` | Strictly enforced on backend by `create_notification_if_enabled()` for all categories — including Leadership Succession & Recovery alerts under `team_activity`. |

---

## 6. Roles, Permissions & Privacy Matrix

| Capability | Team Leader (`owner`) | Manager (`manager`) | Team Member (`member`) |
| --- | --- | --- | --- |
| View own contribution records | Yes | Yes | Yes |
| View other members' contribution records | Always | Only if `contributions_public = true` | Only if `contributions_public = true` |
| Toggle `contributions_public` | Yes | No | No |
| Toggle `allow_member_self_tasks` | Yes | No | No |
| Create **Self-Created** task (`task_type = 'self'`) | Yes | Yes | Only if `allow_member_self_tasks = true` |
| Edit / Delete own **Self-Created** task before completion | Yes | Yes | Yes (own uncompleted `self` tasks only) |
| Create **Assigned** or **Free** task | Yes | Yes | No |
| Manage task assignments & edit any task details | Yes | Yes | No |
| Delete any task (`self`, `assigned`, `free`) | Yes | Yes | No *(cannot delete `assigned`, `free`, or completed tasks)* |
| Claim an unclaimed **Free** task | Yes | Yes | Yes |
| Update status / submit own task for `Review` | Yes | Yes | Yes *(blocked while `paused`; cannot mark `completed`)* |
| Mark any non-paused team task **Completed** | Yes | Yes | No *(submit for Review instead)* |
| Request transfer of own `in_progress` task | Yes | Yes | Yes |
| Approve / Reject task transfer requests | Yes | Yes | No |
| Toggle `allow_member_blogs` (default `true`) | Yes | Yes | No |
| Read team blog posts | Yes | Yes | Yes |
| Create team blog post | Always | Always | Only if `allow_member_blogs = true` |
| Edit / Delete own blog post | Yes | Yes | Yes |
| Moderate (Edit / Delete) any team blog post | Yes | Yes | No |
| Team governance (delete team, transfer ownership, change roles, succession config) | Yes | No | No |
| Configure personal notification preferences | Yes (own) | Yes (own) | Yes (own) |

---

## 7. Task Status Transitions & Notification Workflows

```mermaid
stateDiagram-v2
    [*] --> to_do : Leader/Manager creates Assigned or Free Task\nOR Member creates Self Task (if enabled)
    to_do --> in_progress : Assignee starts work (or claims Free Task & starts)
    to_do --> completed : Leader/Manager or Assignee marks Completed directly
    in_progress --> paused : Assignee submits Task Transfer Request
    paused --> in_progress : Leader/Manager Approves (new assignee + partial credit preserved)\nOR Rejects (original assignee resumes)
    in_progress --> review : Assignee moves task to Review
    review --> in_progress : Returned for changes
    review --> completed : Assignee or Leader/Manager marks Completed\n(records performer assignee_id & completer completed_by_id)
    in_progress --> completed : Assignee or Leader/Manager marks Completed\n(records performer assignee_id & completer completed_by_id)
    completed --> [*]
```

### Notification & Deadline Scheduler Workflow Rules
1. Every notification creation — including Leadership Succession and Recovery alerts — passes through a single backend helper `create_notification_if_enabled(db, user_id, category, notif_type, message, related_id)` in `repo/profile_repo.py`.
2. The helper checks `users.notification_settings[category]`. If `false`, no notification is created (strictly honoring user preferences without bypass).
3. The background `lifespan` watcher in `backend/app/main.py` runs every 60 seconds and evaluates:
   - Due leadership successions (`evaluate_due_successions`, dispatching notifications under `team_activity` only when enabled for each recipient).
   - Uncompleted tasks (`status != 'completed'`) with a non-null `deadline` and `assignee_id`, checking the 5 pre-deadline thresholds (`48h`, `24h`, `5h`, `1h`, `10m`) under `deadline_approaching` and past-deadline (`overdue`) under `task_overdue`:
     - Thresholds already in `tasks.notified_thresholds` are skipped (zero duplicates).
     - The `10m` threshold emits `notif_type = 'deadline_urgent_10m'` so the frontend displays the prominent danger-sign urgency animation.
     - Updating a task's `deadline` clears future threshold keys from `tasks.notified_thresholds` so notifications reschedule accurately for the new deadline.

---

## 8. Frontend Integration Points (No Extra Primary Tabs)

The **3-tab floating bottom navigation bar** (`Teams`, `Workspace`, `Profile`) remains strictly unchanged. Existing `work_submissions` functionality remains intact inside **Workspace → Overview & Work**.

- **Page 1 — Teams (`TeamsPage.jsx`):**
  - Inside **Host & Manage Teams → Team Settings**, add compact toggles:
    - **Public Contribution Visibility** (`contributions_public`, Owner-only, default `false`).
    - **Allow Member Self-Tasks** (`allow_member_self_tasks`, Owner-only, default `true`).
    - **Allow Members to Publish Blog Posts** (`allow_member_blogs`, Owner & Manager, default `true`).
- **Page 2 — Workspace (`WorkspacePage.jsx`):**
  - Keep the 3-tab bottom navigation bar untouched and provide **4 in-page Workspace sub-tabs**:
    1. **Overview & Work** — existing Team Header, Backup/Recovery banner, Work Submissions (`work_submissions` intact), Team Chat (with Pin & three-dot menu), and Recent Activity.
    2. **Tasks** — unified task board with clear badges/filters for **Self-Created**, **Assigned**, and **Free** tasks; one-click atomic **Claim** on Free Tasks; Member self-task creation/edit/delete (before completion); Leader/Manager Create/Edit/Assign/Delete controls; Direct **Mark Completed** button for assignee & leadership; **Request Transfer** modal (auto-pauses task); Leader/Manager **Transfer Review Queue** (Approve/Reject); and prominent **10-minute danger-sign urgency animation** on imminent deadlines.
    3. **Contributions** — per-member contribution summary cards & immutable activity ledger obeying `contributions_public` visibility and displaying performer vs. approver metadata where applicable.
    4. **Team Blog** — post feed, Create/Edit modal, Delete confirmation obeying `allow_member_blogs` (default `true`), author controls, and Leader/Manager moderation permissions.
- **Page 3 — Profile (`ProfilePage.jsx`):**
  - Inside the existing **Profile Settings** gear (`⚙️`) dropdown menu, add a 3rd option **Notification Preferences** opening a centered modal (coexisting cleanly with **Change Visibility** and **Change Background**) with toggles for all 7 notification categories (including `team_activity` governing succession/recovery alerts).
- **Animations (`DashboardLayout.css`, `WorkspacePage.css`, `ProfilePage.css`):**
  - Lightweight CSS keyframe classes (`.tf-anim-enter`, `.tf-anim-complete`, `.tf-anim-pop`, `.tf-anim-danger-urgent`) guarded by `@media (prefers-reduced-motion: reduce)`.
