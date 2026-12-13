# TeamFlow Code Flow Guide — Team Workspace (`works.md`)

This guide explains **everything that happens internally** on **Page 2: Team Workspace** (`frontend/src/pages/Workspace/WorkspacePage.jsx`).

### Workspace Layout: 4 In-Page Sub-Tabs (Keeping the 3-Tab Bottom Bar Unchanged)
TeamFlow preserves the **3-tab floating bottom navigation bar** (`Teams`, `Workspace`, `Profile`) and organizes **Page 2: Workspace** into **4 clean in-page sub-tabs** scoped to the currently selected `team_id`:
1. **Overview & Work** — Team info & clickable member chips, Backup Leader / Recovery banner, **Work Submissions** (supporting multiple independent attachments stored in Cloudinary for images & local storage for non-images, plus review statuses), private chronological **Team Chat** (with Pin & three-dot menu), and chat-free **Recent Team Activity**.
2. **Tasks (`frontend/src/components/Workspace/TasksTab.jsx`)** — Unified task board combining **Self-Created (`self`)**, **Assigned (`assigned`)**, and **Free (`free`)** tasks, atomic Free Task claiming, member **Submit for Review** vs. Owner/Manager completion with performer/approver attribution, Pause-and-Review task transfers, and 5-tier deadline alerts (`48h`, `24h`, `5h`, `1h`, and urgent `10m` danger-sign animation).
3. **Contributions (`frontend/src/components/Workspace/ContributionsTab.jsx`)** — Project-specific, append-only member contribution ledger obeying `contributions_public` privacy (default `false`, Owner always sees all).
4. **Team Blog (`frontend/src/components/Workspace/BlogTab.jsx`)** — Full CRUD team blog (`allow_member_blogs` default `true`) with Owner/Manager moderation and author ownership.

### How Workspace Modules Interact
- **Work Submissions (`work_submissions`) stay completely intact** inside **Overview & Work** and continue powering Personal Work Analysis on Page 3 (`profiles.md`), while also appending entries (`work_submitted` / `work_completed`) to `contribution_records`.
- **Tasks → Transfers → Contributions:** Completing any task records `task_completed` crediting the performer (`assignee_id`) and storing who marked completion (`completed_by_id` / `approved_by_id`). Approving an `in_progress` transfer snapshots `task_partial_progress` for the original member before handing off to the new assignee so prior work is never lost or miscredited.
- **Tasks & Blog → Notifications:** New assignments, 5-tier deadline reminders, overdue warnings, transfer requests/decisions, completions, and published blog posts all pass through `create_notification_if_enabled()`, respecting every teammate's personal Notification Preferences (`profiles.md`).
- **Owner Activity → Leadership Succession:** Meaningful Owner actions in Workspace (submissions, reviews, chat mutations, creating/deleting tasks, editing task assignments, approving/rejecting transfers) call `touch_leader_activity()` to reset the team's inactivity timer.

---

## How Workspace Security Works (Important Backend Rule)

Every single Workspace API endpoint calls `get_team_and_membership(team_id, current_user, db)` in `backend/app/repo/auth_repo.py` **before** reading or writing anything:

```python
membership = db.scalar(
    select(TeamMember).where(TeamMember.team_id == team_id, TeamMember.user_id == user.id)
)
if membership is None:
    raise HTTPException(status_code=403, detail="You must be a member of this team to access it.")
```

**Why this matters:** Even if someone guesses another team's ID and sends a manual request to `/api/teams/5/messages` or `/api/teams/5/submissions`, the backend immediately blocks them with `403 Forbidden` unless a row exists in `team_members` linking their user ID to that team.

---

## What Happens Automatically When You Open the Workspace Page

Three `useEffect` hooks run automatically inside `frontend/src/pages/Workspace/WorkspacePage.jsx`:

1. **Load Your Team List (on mount):**
   - Calls `fetchMyTeams()` (`frontend/src/services/teams.js`) → `GET /api/teams` → `controller/teams.py:list_my_teams` → `team_repo.list_user_teams`.
   - If you came from the bottom navigation bar without clicking a specific team first (`selectedTeamId` is `null`), it automatically picks your first team (`onSelectTeamId(list[0].id)`).
2. **Load All 4 Workspace Sections in Parallel (whenever `activeTeamId` or `showMineOnly` changes):**
   Runs `Promise.all` for 4 API calls at once so the page loads quickly instead of waiting one by one:
   - `fetchTeamDetail(activeTeamId)` → `GET /api/teams/{team_id}` (`controller/teams.py:get_team_detail` → `team_repo.fetch_team_detail`)
   - `fetchTeamSubmissions(activeTeamId, { mineOnly: showMineOnly })` → `GET /api/teams/{team_id}/submissions` (`controller/workspace.py:list_team_submissions` → `workspace_repo.list_submissions`)
   - `fetchTeamMessages(activeTeamId)` → `GET /api/teams/{team_id}/messages` (`controller/workspace.py:list_team_messages` → `workspace_repo.list_messages`)
   - `fetchTeamActivity(activeTeamId)` → `GET /api/teams/{team_id}/activity` (`controller/workspace.py:list_team_activity` → `workspace_repo.list_activity`)
3. **10-Second Auto-Refresh (Polling) + Auto-Scroll:**
   - A `setInterval` runs every `10,000 ms` (10 seconds) calling `loadWorkspaceData(activeTeamId, { silent: true })` so new messages and submissions from teammates appear automatically without flickering the page.
   - Whenever `messages.length` increases, `chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })` scrolls the chat box to the newest message.

*(Note: Team Chat uses HTTP polling every 10 seconds + a manual Refresh button; WebSockets are not implemented.)*

---

## Every Interactive Element on the Workspace Page

### 1. Go to Teams Button (Shown Only When You Have 0 Teams)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`Go to Teams` button inside the empty state card)
- **Click handler:** `onClick={onGoToTeams}` → calls `handleSelectTab('teams')` in `frontend/src/App.jsx`
- **API endpoint:** None (frontend navigation only)
- **Step-by-step execution:**
  1. Switches `pathname` to `/teams` and renders `<TeamsPage />` so you can create or join a team.
- **Frontend result:** Takes you straight to Page 1 (Teams).

---

### 2. Active Team Dropdown Switcher (Top-Right of Page Header)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<select id="workspace-team-select">`)
- **Change handler:** `onChange={(e) => onSelectTeamId(Number(e.target.value))}` → calls `setSelectedTeamId(...)` in `frontend/src/App.jsx`
- **API endpoints triggered (automatically via `useEffect`):**
  - `GET /api/teams/{team_id}`
  - `GET /api/teams/{team_id}/submissions` (plus `?mine_only=true` if Mine filter is active)
  - `GET /api/teams/{team_id}/messages`
  - `GET /api/teams/{team_id}/activity`
- **Backend controllers & repos:**
  - `controller/teams.py:get_team_detail` → `repo/team_repo.py:fetch_team_detail`
  - `controller/workspace.py:list_team_submissions` → `repo/workspace_repo.py:list_submissions`
  - `controller/workspace.py:list_team_messages` → `repo/workspace_repo.py:list_messages`
  - `controller/workspace.py:list_team_activity` → `repo/workspace_repo.py:list_activity`
- **Database tables accessed:** `teams`, `team_members`, `work_submissions`, `messages`, `users` (all SELECT)
- **Step-by-step execution:**
  1. Selecting another team updates `selectedTeamId` in `App.jsx` (stored in parent `AppRouter` so your chosen team is remembered even if you switch tabs and come back!).
  2. `activeTeamId` changes, causing `WorkspacePage`'s `useEffect` to re-fetch all 4 APIs for the newly chosen team.
- **Frontend result:** The team banner, member chips, work submissions, chat messages, and activity timeline all switch to the chosen team.

---

### 3. Team Member Chips (Inside the Team Information Card)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`teamDetail.members.map(...)` → `<button className="workspace-member-chip">`)
- **Click handler:** `onClick={() => onViewProfile?.(member.user_id)}` → `handleViewProfile(targetUserId)` in `frontend/src/App.jsx`
- **API endpoint:**
  - If you click **yourself**: no API call, switches directly to `/profile`.
  - If you click **a teammate**: opens `PublicProfileView`, which calls `GET /api/users/{user_id}/profile?range=weekly` (`controller/profile.py:get_public_profile` → `repo/profile_repo.py:build_public_profile`).
- **Why sharing a team matters here:** Because you and this person are both in `team_members` for the same team, the backend sets `shares_team = True`, allowing you to view sections they configured as **Team Members** visibility (explained in detail in `profiles.md`).
- **Frontend result:** Opens that teammate's public profile with a `← Back` button.

---

### 3B. Backup Leader Info & Recover Leadership Button (Inside Team Information Card)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`Backup Leader` line in `.workspace-info-meta`, plus `.tf-recovery-banner` shown only when `teamDetail.needs_leadership_recovery === true`)
- **Click handler:** `handleRecoverLeadership` in `frontend/src/pages/Workspace/WorkspacePage.jsx` (button appears only when `teamDetail.can_recover_leadership === true` — i.e., you are a team manager, or the longest-standing member if no managers exist)
- **API endpoint:** `POST /api/teams/{team_id}/recover-leadership` → `controller/teams.py:recover_leadership` → `repo/team_repo.py:recover_team_leadership`
- **Frontend result:** Confirms via `window.confirm`, transfers leadership atomically while preserving all workspace submissions/messages/files, and reloads the workspace header.

> **Meaningful Leader Activity Note:** Submitting work, updating submission status, sending a message, pinning/unpinning, editing, unsending, or deleting a message by the current team owner all call `touch_leader_activity()` in `team_repo.py` to reset the team's inactivity timer. Reading/polling (`GET` requests) never resets it.

---

### 4. All Team / Mine Filter Pills (Work Submissions Header)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`All Team` and `Mine` buttons inside `.workspace-filter-pills`)
- **Click handlers:** `onClick={() => setShowMineOnly(false)}` and `onClick={() => setShowMineOnly(true)}`
- **API endpoint triggered (via `useEffect` on `[activeTeamId, showMineOnly]`):**
  - `All Team`: `GET /api/teams/{team_id}/submissions`
  - `Mine`: `GET /api/teams/{team_id}/submissions?mine_only=true`
- **Backend route & controller:** `list_team_submissions()` in `backend/app/controller/workspace.py`
- **Repository function:** `list_submissions(db, team_id, current_user, mine_only=mine_only)` in `backend/app/repo/workspace_repo.py`
- **Database tables accessed:** `team_members` (SELECT membership check), `work_submissions` (SELECT), `users` (SELECT via `selectinload`)
- **Step-by-step execution:**
  1. Changing `showMineOnly` triggers the workspace `useEffect`.
  2. When `mine_only=true`, SQLAlchemy adds `.where(WorkSubmission.user_id == user.id)` to the query before sorting newest-first (`order_by(WorkSubmission.submitted_at.desc())`).
- **Response:** HTTP `200 OK` with an array of `SubmissionResponse` objects.
- **Frontend result:** Highlights the selected pill and shows either the whole team's work or only your own previous submissions.

---

### 5. Attach Files (optional, Multiple) Picker (Inside Work Submission Form)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<input type="file" multiple ref={fileInputRef} />` wrapped by `<label className="file-picker-label">`)
- **Change handler:** `onChange={(e) => setWorkFiles(Array.from(e.target.files || []))}`
- **API endpoint:** None yet! (Frontend-only until you click **Submit Work**.)
- **How it works:**
  - You can select **one or multiple files** at once (images and/or documents). Choosing files stores the array in React state (`workFiles`) and shows the count/filename on the button.

---

### 6. Submit Work & Multiple Independent Attachments (Cloudinary Lifecycle Rule)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<form onSubmit={handleSubmitWork}>`, `<button type="submit">Submit Work</button>`, plus `+ Add File` and `×` remove buttons on each submission card)
- **Click handlers:** `handleSubmitWork`, `handleAppendAttachments`, and `handleRemoveAttachment` in `WorkspacePage.jsx`
- **Frontend service functions:** `submitTeamWork`, `addSubmissionAttachments`, `deleteSubmissionAttachment`, and `deleteTeamSubmission` in `frontend/src/services/workspace.js`
- **API endpoints:**
  - `POST /api/teams/{team_id}/submissions` (`multipart/form-data`, accepts single `attachment` or multiple `attachments`)
  - `POST /api/teams/{team_id}/submissions/{submission_id}/attachments` (author appends additional independent attachments to an existing submission)
  - `DELETE /api/teams/{team_id}/submissions/{submission_id}/attachments/{attachment_id}` (author, Owner, or Manager explicitly removes one attachment)
  - `DELETE /api/teams/{team_id}/submissions/{submission_id}` (author, Owner, or Manager permanently deletes a submission and cleans up its Cloudinary image attachments)
- **Backend controller & repo:** `controller/workspace.py` → `create_submission_record`, `append_submission_attachments`, `remove_submission_attachment`, `delete_submission_record` in `backend/app/repo/workspace_repo.py` → `upload_image_asset` / `delete_image_asset` / `save_upload` in `backend/app/repo/auth_repo.py`
- **Database tables accessed:** `team_members` (SELECT), `work_submissions` (INSERT/DELETE), `work_submission_attachments` (INSERT/DELETE), `contribution_records` (INSERT `work_submitted`)
- **IMPORTANT — Why Work Submission Attachments NEVER Auto-Replace Old Files:**
  - Unlike **Profile Pictures** and **Background Images** (which automatically delete the previous Cloudinary asset on replacement), **Work Submission Attachments are strictly additive**:
    1. Every uploaded image attachment (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, max `15 MB`) is uploaded to Cloudinary (`teamflow/attachments`) and stored as its own row in MySQL `work_submission_attachments` with its own `url` and `public_id`.
    2. Non-image attachments (`.pdf`, `.doc`, `.docx`, `.txt`, `.md`, `.csv`, `.zip`, `.pptx`, `.xlsx`) are saved locally under `/uploads/attachments/`.
    3. Uploading a new attachment (either on a new submission or via `+ Add File` on an existing submission) **never replaces or deletes** any older attachment.
    4. A Cloudinary attachment asset is deleted **only** when explicitly removed (`×` → `DELETE .../attachments/{attachment_id}`) or when its parent submission/team is permanently deleted — and never across another user's or entity's assets.
- **Response:** HTTP `201 Created` (create/append) or `200 OK` (remove attachment) returning `SubmissionResponse` with full `attachments` list; `204 No Content` on permanent submission delete.

---

### 7. Attachment Links (Inside a Submitted Work Card)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (renders every item in `sub.attachments` via `<a href={resolveAssetUrl(att.url)} target="_blank">`)
- **How URLs resolve:** `resolveAssetUrl()` in `frontend/src/services/api.js` leaves `https://res.cloudinary.com/...` image URLs untouched so they load directly from Cloudinary CDN, while local `/uploads/attachments/...` document URLs route through FastAPI's `StaticFiles` mount.

---

### 8. Submission Status Chips (`pending`, `reviewed`, `completed` — Owners & Managers Only)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`status-chip` buttons inside `.submission-review-controls`, shown ONLY when `canReview` is true: `teamDetail.my_role === 'owner' || teamDetail.my_role === 'manager'`)
- **Click handler:** `handleStatusChange(sub.id, st)` in `frontend/src/pages/Workspace/WorkspacePage.jsx`
- **Frontend service function:** `updateSubmissionStatus(teamId, submissionId, { status, reviewerNote })` in `frontend/src/services/workspace.js`
- **API endpoint:** `PATCH /api/teams/{team_id}/submissions/{submission_id}`
- **Request schema (DTO):** `SubmissionStatusUpdateRequest` in `backend/app/dtos/workspace.py`
- **Backend route & controller:** `update_submission_status()` in `backend/app/controller/workspace.py`
- **Repository function:** `update_submission_record()` in `backend/app/repo/workspace_repo.py`
- **Database tables accessed:** `team_members` (SELECT), `work_submissions` (SELECT, UPDATE), `notifications` (INSERT)
- **Step-by-step execution:**
  1. Sends `{ "status": "pending" | "reviewed" | "completed", "reviewer_note": null }`.
  2. Backend checks membership AND calls `require_team_roles(membership, {OWNER, MANAGER})` — normal team members get `403 Forbidden` even if they try to call the API directly.
  3. Loads the submission matching both `id` and `team_id`, updates `work_submissions.status`, and updates `updated_at`.
  4. If the reviewer is not the author (`sub.user_id != actor.id`), inserts a `notifications` row notifying the author of the status change.
  5. Commits to MySQL.
- **Response:** HTTP `200 OK` returning updated `SubmissionResponse`.
- **Frontend result:** Shows `"Submission status updated to <status>."`, highlights the new status chip, updates the badge, and refreshes activity. Because your Personal Work Analysis calculates stats directly from `work_submissions`, marking work as `completed` also immediately increases that author's **Completed Work** and **Completion Rate** on their Profile page!
- **Note on reviewer notes:** The backend endpoint accepts an optional `reviewer_note` string and `WorkspacePage.jsx` displays `sub.reviewer_note` if present, **however there is currently no text input on the frontend UI to type a reviewer note**.

---

### 9. Refresh Button (Top-Right of Team Chat Card)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`Refresh` button in `.workspace-chat-card`)
- **Click handler:** `onClick={() => loadWorkspaceData(activeTeamId, { silent: true })}`
- **API endpoints:** Refetches all 4 workspace endpoints (`GET /api/teams/{id}`, `/submissions`, `/messages`, `/activity`) in parallel.
- **Why `{ silent: true }`?** It skips setting `loadingWorkspace = true`, so the screen updates smoothly in place instead of hiding your chat behind a loading spinner.
- **Frontend result:** Immediately pulls any new messages, submissions, or role changes from teammates without waiting for the 10-second timer.

---

### 10. Send Button (Team Chat Composer)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<form className="chat-composer" onSubmit={handleSendMessage}>`, `<button type="submit">Send</button>`)
- **Click handler:** `handleSendMessage` in `frontend/src/pages/Workspace/WorkspacePage.jsx`
- **Frontend service function:** `sendTeamMessage(teamId, content)` in `frontend/src/services/workspace.js`
- **API endpoint:** `POST /api/teams/{team_id}/messages`
- **Request schema (DTO):** `MessageCreateRequest` in `backend/app/dtos/workspace.py` (`content`: 1–2000 characters)
- **Backend route & controller:** `send_team_message()` in `backend/app/controller/workspace.py`
- **Repository function:** `create_message()` in `backend/app/repo/workspace_repo.py`
- **Database tables accessed:** `team_members` (SELECT), `messages` (INSERT)
- **Step-by-step execution:**
  1. Button is disabled while sending (`sendingMsg`) or if `messageText.trim()` is empty.
  2. Sends `POST /api/teams/{team_id}/messages` with `{ "content": "..." }`.
  3. Backend verifies team membership (`get_team_and_membership`) and trims whitespace (rejecting blank messages with `400`).
  4. Inserts a new row into `messages` with `team_id`, `sender_id = current_user.id`, `content`, and `created_at = now()`, then commits.
  5. **How chat messages stay chronological:** When reading messages (`workspace_repo.list_messages`), the backend queries the latest `limit` (default 100) messages ordered newest-first, then calls `recent.reverse()` so the frontend receives them strictly **oldest → newest**.
- **Response:** HTTP `201 Created` returning `MessageResponse` (including sender name, avatar URL, and timestamp).
- **Frontend result:** Clears the message input, immediately appends the returned message to `messages` state (so your bubble appears instantly on the right side in orange tint), and auto-scrolls to the bottom. (Sending chat messages does **not** add entries to Recent Team Activity.)

---

### 10B. Pin / Pinned / Unpin Message Buttons & Pinned Messages Bar (Team Chat)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx`
  - **Pin / Pinned** button inside each message bubble (`.pin-action-btn`)
  - **Pinned Messages Bar** (`.pinned-bar`) shown above `.chat-messages` whenever at least one message has `is_pinned === true`, with clickable jump buttons (`scrollToMessage(pm.id)`) and **Unpin** buttons
- **Click handler:** `handleTogglePinMessage(msg)` in `frontend/src/pages/Workspace/WorkspacePage.jsx`
- **Frontend service function:** `togglePinMessage(teamId, messageId, isPinned)` in `frontend/src/services/workspace.js`
- **API endpoint:** `PATCH /api/teams/{team_id}/messages/{message_id}/pin`
- **Request schema (DTO):** `MessagePinRequest` (`{ "is_pinned": true | false }`) in `backend/app/dtos/workspace.py`
- **Backend route & controller:** `pin_team_message()` in `backend/app/controller/workspace.py`
- **Repository function:** `set_message_pin()` in `backend/app/repo/workspace_repo.py`
- **Database tables accessed:** `team_members` (SELECT membership check), `messages` (SELECT, UPDATE `is_pinned`, `pinned_at`, `pinned_by_id`)
- **Step-by-step execution:**
  1. Sends `{ "is_pinned": !msg.is_pinned }`.
  2. Backend verifies team membership (`get_team_and_membership` — non-members get `403`).
  3. Finds the message inside that team, sets `is_pinned`, `pinned_at`, and `pinned_by_id` (or clears them to `None` when unpinning), and commits.
- **Response:** HTTP `200 OK` returning updated `MessageResponse`.
- **Frontend result:** Replaces that message in `messages` state, highlighting the bubble and adding/removing it in the Pinned Messages bar at the top of the chat. Clicking any item in the Pinned bar smoothly scrolls to that message (`scrollToMessage`).

---

### 10C. Three-Dot Message Menu (`⋮`) — Pin, Edit (5-Minute Window), Unsend & Delete
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`.chat-more-btn` three-dot button in the top-right of each message bubble opens `.chat-menu-dropdown` with **Pin/Unpin**, **Edit**, **Unsend**, and **Delete**; closes automatically on outside click, `Escape`, or choosing an item).
- **Edit Option (Sender Only — Available for 5 Minutes):**
  - Shown only when `isMine && !msg.is_unsent && isWithinEditWindow(msg.created_at, nowTick)`.
  - **Handlers:** `handleStartEdit(msg)` opens an inline input (`Save` / `Cancel`); `handleSaveEdit(event, msg.id)` submits it.
  - **API endpoint:** `PATCH /api/teams/{team_id}/messages/{message_id}` → `controller/workspace.py:edit_team_message` → `repo/workspace_repo.py:edit_message`
  - **Backend enforcement:** Verifies sender identity and rejects edits older than 5 minutes with `400 Bad Request`. Updates `messages.content` and `messages.edited_at`.
  - **Frontend result:** Shows the updated text and appends `(edited)` beside the timestamp.
- **Unsend Button (Sender Only):**
  - **Handler:** `handleUnsendMessage(msg)` → `POST /api/teams/{team_id}/messages/{message_id}/unsend` → `controller/workspace.py:unsend_team_message` → `repo/workspace_repo.py:unsend_message`
  - **Database operation:** Sets `messages.is_unsent = True`, clears `content = ""`, and clears `is_pinned = False`.
  - **Frontend result:** Replaces the message text with an italicized `"This message was unsent"` placeholder for everyone in the team.
- **Delete Button (Sender, Owner, or Manager):**
  - **Handler:** `handleDeleteMessage(msg)` → `DELETE /api/teams/{team_id}/messages/{message_id}` → `controller/workspace.py:delete_team_message` → `repo/workspace_repo.py:delete_message`
  - **Database operation:** Permanently deletes the row from `messages` (`204 No Content`).
  - **Frontend result:** Removes the message bubble completely from the chat list.

---

### 11. Recent Team Activity Section (Read-Only Live Timeline)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`activity.map(...)`)
- **Interactive controls:** None (read-only display; updates automatically when you switch teams, submit work, change status, click Refresh, or every 10 seconds).
- **API endpoint:** `GET /api/teams/{team_id}/activity`
- **Backend route & controller:** `list_team_activity()` in `backend/app/controller/workspace.py`
- **Repository function:** `list_activity()` in `backend/app/repo/workspace_repo.py`
- **Database tables accessed:** `work_submissions` (latest 15), `team_members` (latest 10), `users` (via `selectinload`) — **chat `messages` are intentionally excluded**.
- **How it works:** `list_activity()` fetches the most recent rows from `work_submissions` and `team_members`, converts them into a unified `TeamActivityItem` format (`type`: `"submission"` or `"member_joined"`), sorts them by `timestamp` descending, and returns the newest 25 items.

---

## Workspace Sub-Tabs (`Tasks`, `Contributions`, `Team Blog`)

> These three sub-tabs live in `frontend/src/components/Workspace/` (`TasksTab.jsx`, `ContributionsTab.jsx`, `BlogTab.jsx`) and connect to `controller/workspace.py` and `repo/workspace_repo.py` without modifying existing `work_submissions` or `messages` workflows.

### 12. Sub-Tab 2: Tasks — Self-Created, Assigned & Free Tasks

All three task types live together in the **Tasks** sub-tab with clear `task_type` badges (`Self`, `Assigned`, `Free`) and filter pills (`All`, `Self`, `Assigned`, `Free`, `Mine`):

1. **Create Task Form (`POST /api/teams/{team_id}/tasks`):**
   - **Self-Created Task (`task_type = 'self'`):** Any team member can create a task for themselves (`assignee_id = current_user.id`) whenever `team.allow_member_self_tasks == true` (default `true`; toggled by Owner only via `PATCH /api/teams/{team_id}`). Owners and Managers can always create self-tasks.
   - **Assigned Task (`task_type = 'assigned'`):** **Owner or Manager** selects a teammate, title, description, priority, and deadline. Backend verifies the assignee belongs to `team_id`, saves the task (`status = 'to_do'`), and sends a `task_assigned` notification (if enabled for that assignee).
   - **Free Task (`task_type = 'free'`):** **Owner or Manager** publishes an open task with `assignee_id = NULL` into the claimable team pool.
2. **Claim Free Task Button (`POST /api/teams/{team_id}/tasks/{task_id}/claim`):**
   - Any team member can click **Claim** on an unclaimed Free Task.
   - **Atomic Concurrency Guard:** The backend opens a database transaction and locks the task row with `SELECT ... FOR UPDATE`. If `assignee_id` is still `NULL`, it sets `assignee_id = current_user.id` and `claimed_at = now()` and commits (`200 OK`). If two members click Claim at the exact same millisecond, the second transaction sees `assignee_id IS NOT NULL` and immediately receives `409 Conflict` — preventing double-claiming.
3. **Edit & Delete Task Controls (`PATCH` / `DELETE /api/teams/{team_id}/tasks/{task_id}`):**
   - **Owner & Manager:** Can edit any field (title, description, priority, deadline, assignee), update status, and delete any task in the team.
   - **Member:** Can edit (`title`, `description`, `priority`, `deadline`) and delete **only their own `self`-created tasks before completion** (`status != 'completed'`). Regular members receive `403 Forbidden` if they attempt to delete an `assigned` task, delete a `free` task (even after claiming it), delete a completed task, or change `assignee_id` / `task_type`.
4. **Update Status, Submit for Review & Mark Completed (`PATCH /api/teams/{team_id}/tasks/{task_id}`):**
   - Supported statuses: `to_do` → `in_progress` → `review` → `completed` (plus `paused` during pending transfer review, where all status changes are blocked with `409 Conflict`).
   - **Member Submit vs. Leadership Completion:** Regular members (`member`) can start work, submit their task for **Review** (`review`), and request transfers — they **cannot** mark a task `completed` (`403 Forbidden`). Only **Owner or Manager** can mark a non-paused task `completed`, stamping `tasks.completed_at` and `tasks.completed_by_id = current_user.id`, and appending a `task_completed` row in `contribution_records` with `user_id = task.assignee_id` (performer) and `approved_by_id = current_user.id` (approver).
5. **Pause-and-Review Task Transfer Workflow:**
   - **Request Transfer (`POST /api/teams/{team_id}/tasks/{task_id}/transfer-requests`):** While a task is `in_progress`, the current assignee selects another teammate and submits an optional reason + progress summary. Inside an atomic transaction (`SELECT ... FOR UPDATE`), the backend **immediately sets `tasks.status = 'paused'`** (`paused_from_status = 'in_progress'`), inserts a `pending` row in `task_transfer_requests`, and notifies the Owner and Managers (`task_transfer`).
   - **Approve Transfer (`POST /api/teams/{team_id}/task-transfers/{request_id}/approve` — Owner or Manager):** Inside an atomic row-locked transaction: (a) inserts a permanent `task_partial_progress` row in `contribution_records` crediting `from_user_id` (with `approved_by_id = reviewer.id`), (b) reassigns `tasks.assignee_id = to_user_id`, (c) resumes `tasks.status = 'in_progress'`, (d) marks the request `approved`, and (e) notifies both members. When the new assignee later completes the task, they receive credit only for their own completion phase — never overwriting the original member's preserved contribution history.
   - **Reject Transfer (`POST /api/teams/{team_id}/task-transfers/{request_id}/reject` — Owner or Manager):** Marks the request `rejected`, keeps the original `assignee_id`, resumes `tasks.status = 'in_progress'`, and notifies the original member.
6. **Multi-Tier Deadline Notification System (`48h`, `24h`, `5h`, `1h`, `10m` + `Overdue`):**
   - The 60-second background watcher in `backend/app/main.py` scans uncompleted tasks with a `deadline` and `assignee_id` across 5 pre-deadline thresholds (`48h`, `24h`, `5h`, `1h`, `10m` under `deadline_approaching`) plus `overdue` (under `task_overdue`).
   - **Deduplication:** Every sent threshold key is stored in `tasks.notified_thresholds` (JSON) so duplicates are never sent. Tasks created with less than 48h left pre-mark already-passed windows so they do not trigger retroactive alert storms.
   - **Deadline Rescheduling:** Whenever a task's `deadline` is edited via `PATCH /api/teams/{team_id}/tasks/{task_id}`, future threshold keys are cleared from `notified_thresholds` so reminders adjust automatically to the new deadline.
   - **10-Minute Danger-Sign Urgency Animation:** The `10m` reminder fires with `notif_type = 'deadline_urgent_10m'`, triggering a prominent animated warning triangle + high-contrast red/amber urgency indicator on both the task card and the notification bell alert.

---

### 13. Sub-Tab 3: Member Contribution Tracking & Privacy
- **API endpoint:** `GET /api/teams/{team_id}/contributions` (optional `?user_id=`)
- **Per-Team Isolation:** Every row in `contribution_records` is linked to `(team_id, user_id)` so contributions in Project A stay completely separate from Project B.
- **Tracked Activities:** Completed tasks (`task_completed`), preserved pre-transfer task progress (`task_partial_progress`), work submissions (`work_submitted` / `work_completed`), and published blog posts (`blog_published`).
- **Backend Privacy Enforcement (`teams.contributions_public`, default `false`):**
  - **Team Owner (`owner`):** Always sees every member's contribution summary and activity ledger.
  - **Manager & Member when `contributions_public = false`:** Backend returns **strictly only** `current_user`'s own records; requesting another `?user_id=` returns `403 Forbidden`.
  - **Manager & Member when `contributions_public = true`:** Everyone in the team can view all teammates' contribution records for that team.
  - Only the **Owner** can toggle `contributions_public` via `PATCH /api/teams/{team_id}`.
- **Immutability:** Deleting a task, transferring a task, or deleting a blog post never erases or reassigns historical rows in `contribution_records`.

---

### 14. Sub-Tab 4: Team Blog & Permission System
- **API endpoints:** `GET /api/teams/{team_id}/blog`, `POST /api/teams/{team_id}/blog`, `PATCH /api/teams/{team_id}/blog/{post_id}`, `DELETE /api/teams/{team_id}/blog/{post_id}`
- **Permissions (`teams.allow_member_blogs`, default `true`):**
  - **Read:** Any member of `team_id` (`403` for non-members).
  - **Create:** **Owner** and **Manager** can always publish posts; regular **Members** can publish whenever `allow_member_blogs == true` (enabled by default for new teams). Both **Owner** and **Manager** can toggle `allow_member_blogs` via `PATCH /api/teams/{team_id}`.
  - **Edit & Delete:** Post **authors** can always edit and delete their own posts (even if `allow_member_blogs` is later disabled). Both **Owner** and **Manager** can moderate (edit or delete) **any** post in the team.
- **Cross-Feature Interactions:** Publishing a post appends `blog_published` to `contribution_records` and notifies teammates whose `new_blog_post` notification preference is enabled.

---

### 15. UI Animations & Interactive Feedback in Workspace
- Lightweight GPU-accelerated CSS transitions (`transform` / `opacity`, `150ms–320ms`, guarded by `@media (prefers-reduced-motion: reduce)`):
  - **Task creation & new blog post:** Smooth card entrance slide/fade (`.tf-anim-enter`).
  - **Task completion:** Crisp checkmark pop and subtle emerald pulse (`.tf-anim-complete`).
  - **Task transfer & pause state:** Smooth status badge transition when pausing or resuming.
  - **10-minute deadline alert:** Prominent pulsing danger-sign animation (`.tf-anim-danger-urgent`) with high-contrast warning triangle so imminent deadlines stand out immediately without blocking clicks.
  - **Form submissions & notifications:** Gentle toast/banner entrance and badge pop (`.tf-anim-pop`).

---

## Quick Reference Map for `works.md`

| UI Element / Feature | Status | Frontend File & Handler | API Endpoint | Backend Controller → Repo |
| --- | --- | --- | --- | --- |
| Go to Teams (empty state) | `Implemented` | `WorkspacePage.jsx` → `App.jsx:handleSelectTab` | *(Frontend only)* | — |
| Active Team Dropdown | `Implemented` | `WorkspacePage.jsx` → `App.jsx:setSelectedTeamId` | `GET /api/teams/{id}` + `/submissions` + `/messages` + `/activity` | `teams` & `workspace` controllers |
| Member Chips | `Implemented` | `WorkspacePage.jsx` → `App.jsx:handleViewProfile` | `GET /api/users/{id}/profile` *(via PublicProfileView)* | `profile.get_public_profile` → `profile_repo.build_public_profile` |
| Recover Leadership | `Implemented` | `WorkspacePage.jsx:handleRecoverLeadership` | `POST /api/teams/{id}/recover-leadership` | `teams.recover_leadership` → `team_repo.recover_team_leadership` |
| All Team / Mine Pills | `Implemented` | `WorkspacePage.jsx:setShowMineOnly` | `GET /api/teams/{id}/submissions[?mine_only=true]` | `workspace.list_team_submissions` → `workspace_repo.list_submissions` |
| Attach File Picker | `Implemented` | `WorkspacePage.jsx:setWorkFile` | *(Frontend state until submit)* | — |
| Submit Work (1 or Multiple Files) | `Implemented` | `WorkspacePage.jsx:handleSubmitWork` | `POST /api/teams/{id}/submissions` (`FormData`) | `workspace.create_submission` → `workspace_repo.create_submission_record` + Cloudinary/local |
| Append More Attachments (`+ Add File`) | `Implemented` | `WorkspacePage.jsx:handleAppendAttachments` | `POST /api/teams/{id}/submissions/{sid}/attachments` | `workspace.add_submission_attachments` → `workspace_repo.append_submission_attachments` |
| Explicitly Remove Attachment (`×`) | `Implemented` | `WorkspacePage.jsx:handleRemoveAttachment` | `DELETE /api/teams/{id}/submissions/{sid}/attachments/{aid}` | `workspace.delete_submission_attachment` → `workspace_repo.remove_submission_attachment` |
| Delete Submission Permanently | `Implemented` | `services/workspace.js:deleteTeamSubmission` | `DELETE /api/teams/{id}/submissions/{sid}` | `workspace.delete_submission` → `workspace_repo.delete_submission_record` |
| Attachment Link | `Implemented` | `WorkspacePage.jsx` (`<a target="_blank">`) | Cloudinary HTTPS CDN (images) or `/uploads/attachments/<file>` | Cloudinary / FastAPI `StaticFiles` |
| Status Chips (`pending`/`reviewed`/`completed`) | `Implemented` | `WorkspacePage.jsx:handleStatusChange` | `PATCH /api/teams/{id}/submissions/{sid}` | `workspace.update_submission_status` → `workspace_repo.update_submission_record` |
| Chat Refresh Button | `Implemented` | `WorkspacePage.jsx:loadWorkspaceData` | Same 4 `GET` workspace endpoints | `teams` & `workspace` controllers |
| Send Message | `Implemented` | `WorkspacePage.jsx:handleSendMessage` | `POST /api/teams/{id}/messages` | `workspace.send_team_message` → `workspace_repo.create_message` |
| Pin / Unpin Message | `Implemented` | `WorkspacePage.jsx:handleTogglePinMessage` | `PATCH /api/teams/{id}/messages/{mid}/pin` | `workspace.pin_team_message` → `workspace_repo.set_message_pin` |
| Edit Message (5 min) | `Implemented` | `WorkspacePage.jsx:handleSaveEdit` | `PATCH /api/teams/{id}/messages/{mid}` | `workspace.edit_team_message` → `workspace_repo.edit_message` |
| Unsend Message | `Implemented` | `WorkspacePage.jsx:handleUnsendMessage` | `POST /api/teams/{id}/messages/{mid}/unsend` | `workspace.unsend_team_message` → `workspace_repo.unsend_message` |
| Delete Message | `Implemented` | `WorkspacePage.jsx:handleDeleteMessage` | `DELETE /api/teams/{id}/messages/{mid}` | `workspace.delete_team_message` → `workspace_repo.delete_message` |
| Jump to Pinned Message | `Implemented` | `WorkspacePage.jsx:scrollToMessage` | *(Frontend scroll only)* | — |
| List / Filter Tasks (`self`/`assigned`/`free`) | `Implemented` | `TasksTab.jsx` | `GET /api/teams/{id}/tasks` | `workspace.list_team_tasks` → `workspace_repo.list_tasks` |
| Create Task (`self`/`assigned`/`free`) | `Implemented` | `TasksTab.jsx:handleSaveTask` | `POST /api/teams/{id}/tasks` | `workspace.create_team_task` → `workspace_repo.create_task` |
| Edit / Submit for Review / Mark Completed (Owner/Mgr) | `Implemented` | `TasksTab.jsx:handleStatusChange` | `PATCH /api/teams/{id}/tasks/{tid}` | `workspace.update_team_task` → `workspace_repo.update_task` |
| Claim Free Task (Atomic) | `Implemented` | `TasksTab.jsx:handleClaim` | `POST /api/teams/{id}/tasks/{tid}/claim` | `workspace.claim_free_task` → `workspace_repo.claim_task_atomic` |
| Delete Permitted Task | `Implemented` | `TasksTab.jsx:handleDeleteTask` | `DELETE /api/teams/{id}/tasks/{tid}` | `workspace.delete_team_task` → `workspace_repo.delete_task` |
| Request Task Transfer (Auto-Pause) | `Implemented` | `TasksTab.jsx:handleSubmitTransfer` | `POST /api/teams/{id}/tasks/{tid}/transfer-requests` | `workspace.request_task_transfer` → `workspace_repo.create_transfer_request` |
| List Task Transfer Queue | `Implemented` | `TasksTab.jsx:loadData` | `GET /api/teams/{id}/task-transfers` | `workspace.list_task_transfers` → `workspace_repo.list_transfer_requests` |
| Approve / Reject Task Transfer | `Implemented` | `TasksTab.jsx:handleReviewTransfer` | `POST /api/teams/{id}/task-transfers/{rid}/approve` & `/reject` | `workspace.approve_task_transfer` / `reject_task_transfer` |
| View Team Contributions | `Implemented` | `ContributionsTab.jsx` | `GET /api/teams/{id}/contributions` | `workspace.get_team_contributions` → `workspace_repo.list_contributions` |
| Read / Create / Edit / Delete Team Blog | `Implemented` | `BlogTab.jsx` | `GET`/`POST` `/api/teams/{id}/blog`, `PATCH`/`DELETE` `/api/teams/{id}/blog/{pid}` | `workspace` blog handlers → `workspace_repo` blog functions |
