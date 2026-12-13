# TeamFlow Code Flow Guide — Team Workspace (`works.md`)

This guide explains **everything that happens internally** on **Page 2: Team Workspace** (`frontend/src/pages/Workspace/WorkspacePage.jsx`).

On this page, team members can:
- Switch between teams they belong to
- View team information and click members to open their profiles
- Submit completed work with optional file attachments
- Filter submissions (`All Team` vs `Mine`) and review/update statuses (`pending`, `reviewed`, `completed`)
- Chat privately with team members in chronological order
- Follow the live Recent Team Activity timeline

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

### 5. Attach File (optional) Picker (Inside Work Submission Form)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<input type="file" ref={fileInputRef} />` wrapped by `<label className="file-picker-label">`)
- **Change handler:** `onChange={(e) => setWorkFile(e.target.files?.[0] || null)}`
- **API endpoint:** None yet! (Frontend-only until you click **Submit Work**.)
- **How it works:**
  - The real `<input type="file">` is hidden via CSS (`display: none`), and the styled button `<span>` inside `<label>` opens your computer's file browser when clicked.
  - Choosing a file stores the browser `File` object in React state (`workFile`) and changes the button text to `"Attached: <filename>"`.

---

### 6. Submit Work Button (Work Submission Form)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<form onSubmit={handleSubmitWork}>`, `<button type="submit">Submit Work</button>`)
- **Click handler:** `handleSubmitWork` in `frontend/src/pages/Workspace/WorkspacePage.jsx`
- **Frontend service function:** `submitTeamWork(teamId, { title, description, attachment })` in `frontend/src/services/workspace.js`
- **API endpoint:** `POST /api/teams/{team_id}/submissions` (sent as `multipart/form-data`, NOT JSON!)
- **Why `FormData` instead of JSON?** Regular JSON can only carry text and numbers; it cannot directly upload binary files (like PDFs, ZIPs, or images). In `services/workspace.js`, `submitTeamWork` packs `title`, `description`, and optional `attachment` into a `FormData` object. `apiRequest()` detects `body instanceof FormData` and lets the browser set the `multipart/form-data` boundary header automatically.
- **Backend route & controller:** `create_submission()` in `backend/app/controller/workspace.py` (receives `title: str = Form(...)`, `description: str = Form(...)`, `attachment: UploadFile | None = File(default=None)`)
- **Repository functions:**
  1. `create_submission_record()` in `backend/app/repo/workspace_repo.py`
  2. `get_team_and_membership()` in `backend/app/repo/auth_repo.py`
  3. `save_upload()` in `backend/app/repo/auth_repo.py` (only if a file was attached)
- **Database tables accessed:** `team_members` (SELECT), `work_submissions` (INSERT)
- **Step-by-step execution:**
  1. Frontend checks that both `workTitle` and `workDesc` are at least 2 characters, then sets `submittingWork = true`.
  2. Backend verifies you belong to the team (`get_team_and_membership`).
  3. If a file is attached, `save_upload()` checks:
     - File extension is in `ALLOWED_ATTACHMENT_EXTENSIONS` (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.pdf`, `.doc`, `.docx`, `.txt`, `.md`, `.csv`, `.zip`, `.pptx`, `.xlsx`).
     - File is non-empty and under `15 MB` (`MAX_ATTACHMENT_BYTES`).
     - Saves the file to disk at `backend/uploads/attachments/<random_hex><ext>` (using a random name so two files with the same name never overwrite each other!) and returns `("/uploads/attachments/...", original_clean_name)`.
  4. Inserts a new row in `work_submissions` with `status = 'pending'` and `submitted_at = now()`, then commits.
- **Response:** HTTP `201 Created` returning `SubmissionResponse`.
- **Frontend result:** Clears title, description, and file input (`fileInputRef.current.value = ''`), displays `"Work submitted to your team workspace!"`, and silently reloads workspace data so the new submission appears in both **Work Submissions** and **Recent Team Activity**.

---

### 7. Attachment Download Link (Inside a Submitted Work Card)
- **Frontend location:** `frontend/src/pages/Workspace/WorkspacePage.jsx` (`<a href={resolveAssetUrl(sub.attachment_url)} target="_blank">`)
- **Click handler:** Standard browser `<a target="_blank">` link (no custom JavaScript handler)
- **API / Static URL:** `GET /uploads/attachments/<stored_filename>`
- **Backend handler:** `app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")` in `backend/app/main.py` (forwarded from port 5173 to 8000 by `frontend/vite.config.js`)
- **Database tables accessed:** None (serves the file directly from `backend/uploads/attachments/`).
- **Frontend result:** Opens or downloads the uploaded file in a new browser tab.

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

## Quick Reference Map for `works.md`

| UI Element | Frontend File & Handler | API Endpoint | Backend Controller → Repo |
| --- | --- | --- | --- |
| Go to Teams (empty state) | `WorkspacePage.jsx` → `App.jsx:handleSelectTab` | *(Frontend only)* | — |
| Active Team Dropdown | `WorkspacePage.jsx` → `App.jsx:setSelectedTeamId` | `GET /api/teams/{id}` + `/submissions` + `/messages` + `/activity` | `teams` & `workspace` controllers |
| Member Chips | `WorkspacePage.jsx` → `App.jsx:handleViewProfile` | `GET /api/users/{id}/profile` *(via PublicProfileView)* | `profile.get_public_profile` → `profile_repo.build_public_profile` |
| Recover Leadership (when overdue & no backup) | `WorkspacePage.jsx:handleRecoverLeadership` | `POST /api/teams/{id}/recover-leadership` | `teams.recover_leadership` → `team_repo.recover_team_leadership` |
| All Team / Mine Pills | `WorkspacePage.jsx:setShowMineOnly` | `GET /api/teams/{id}/submissions[?mine_only=true]` | `workspace.list_team_submissions` → `workspace_repo.list_submissions` |
| Attach File Picker | `WorkspacePage.jsx:setWorkFile` | *(Frontend state until submit)* | — |
| Submit Work | `WorkspacePage.jsx:handleSubmitWork` | `POST /api/teams/{id}/submissions` (`FormData`) | `workspace.create_submission` → `workspace_repo.create_submission_record` + `auth_repo.save_upload` |
| Attachment Link | `WorkspacePage.jsx` (`<a target="_blank">`) | `GET /uploads/attachments/<file>` | FastAPI `StaticFiles` in `main.py` |
| Status Chips (`pending`/`reviewed`/`completed`) | `WorkspacePage.jsx:handleStatusChange` | `PATCH /api/teams/{id}/submissions/{sid}` | `workspace.update_submission_status` → `workspace_repo.update_submission_record` |
| Chat Refresh Button | `WorkspacePage.jsx:loadWorkspaceData` | Same 4 `GET` workspace endpoints | `teams` & `workspace` controllers |
| Send Message | `WorkspacePage.jsx:handleSendMessage` | `POST /api/teams/{id}/messages` | `workspace.send_team_message` → `workspace_repo.create_message` |
| Pin / Unpin Message | `WorkspacePage.jsx:handleTogglePinMessage` | `PATCH /api/teams/{id}/messages/{mid}/pin` | `workspace.pin_team_message` → `workspace_repo.set_message_pin` |
| Edit Message (5 min) | `WorkspacePage.jsx:handleSaveEdit` | `PATCH /api/teams/{id}/messages/{mid}` | `workspace.edit_team_message` → `workspace_repo.edit_message` |
| Unsend Message | `WorkspacePage.jsx:handleUnsendMessage` | `POST /api/teams/{id}/messages/{mid}/unsend` | `workspace.unsend_team_message` → `workspace_repo.unsend_message` |
| Delete Message | `WorkspacePage.jsx:handleDeleteMessage` | `DELETE /api/teams/{id}/messages/{mid}` | `workspace.delete_team_message` → `workspace_repo.delete_message` |
| Jump to Pinned Message | `WorkspacePage.jsx:scrollToMessage` | *(Frontend scroll only)* | — |
