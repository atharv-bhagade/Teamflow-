# TeamFlow Code Flow Guide — Dashboard, Navigation & Teams Page (`dashboard.md`)

Welcome! This guide explains **everything that happens behind the scenes** when you interact with:
1. The **Main Dashboard Shell** (top bar, logout, floating bottom navigation bar, and frontend routing).
2. **Page 1: Teams** (Create a Team, Join a Team, Pending Invitations, Host & Manage Teams, and Your Teams).

Every file path, function name, API endpoint, and database table below matches the **actual code** in your TeamFlow project.

---

## Quick Beginner Primer: How Frontend and Backend Talk

Before tracing individual buttons, here is the 4-step journey almost every API button follows in TeamFlow:

```text
You click a button in React (localhost:5173)
  -> Frontend service calls apiRequest() in frontend/src/services/api.js
    -> Vite proxy (frontend/vite.config.js) forwards /api/* to FastAPI (http://127.0.0.1:8000)
      -> FastAPI checks your JWT login token (get_current_user)
        -> Controller receives the request (backend/app/controller/*.py)
          -> Repository runs SQLAlchemy queries on MySQL (backend/app/repo/*.py)
            -> Backend sends JSON back
              -> React updates state (useState) and redraws the screen
```

### What is the JWT token and why is it sent on every request?
When you sign up or log in, the backend gives the browser a signed string called a **JWT (JSON Web Token)**. The frontend saves it in `localStorage` under the key `'teamflow_access_token'` (`frontend/src/services/api.js`).

Every time `apiRequest()` sends a request, it automatically adds this header:
```http
Authorization: Bearer <your_saved_token>
```
On the backend, protected routes declare `current_user: User = Depends(get_current_user)`. FastAPI automatically runs `get_current_user()` in `backend/app/repo/auth_repo.py`, which:
1. Reads the `Bearer` token from the header.
2. Verifies its signature and expiration using `decode_access_token()`.
3. Looks up that user's row in the MySQL `users` table (`db.get(User, user_id)`).
4. Passes that `User` object into the controller function — or returns `401 Unauthorized` if the token is missing, invalid, or expired.

If the frontend ever receives a `401`, `apiRequest()` fires a browser event (`'teamflow:unauthorized'`), which `AuthContext` (`frontend/src/context/AuthContext.jsx`) catches to log you out cleanly.

---

## Part 1: Dashboard Shell, Routing & Navigation Bar

These elements wrap all three pages (`Teams`, `Workspace`, `Profile`).

### 1. Frontend Routing (How TeamFlow Switches Pages Without Reloading)
- **Location:** `frontend/src/App.jsx` (`AppRouter`)
- **Backend call:** None when switching tabs (frontend state + browser History API).
- **How it works:**
  TeamFlow does not use an external routing library. Instead, `AppRouter` tracks three React states:
  - `pathname`: the current URL path (e.g., `/teams`, `/workspace`, `/profile`, `/login`, `/signup`).
  - `selectedTeamId`: which team is currently open on the Workspace page.
  - `viewingUserId`: if you clicked someone's name to view their public profile, stores their user ID.

  When `navigate(nextPath)` runs, it calls `window.history.pushState({}, '', nextPath)` to update the browser address bar without refreshing the page, and calls `setPathname(nextPath)` so React renders the matching page component.

  If you are **not logged in** (`!isAuthenticated`), `AppRouter` only shows `LoginPage` or `SignUpPage`. Once logged in, it renders `<DashboardLayout>` around `TeamsPage`, `WorkspacePage`, `ProfilePage`, or `PublicProfileView`.

### 1B. How Per-User Background, Card Transparency, Borders & Adaptive Text Contrast Apply to All 3 Tabs
- **Location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` & `DashboardLayout.css`
- **How it works:**
  Because **Teams**, **Workspace**, and **Profile** (including Public Profiles) all render inside `<DashboardLayout>`, it reads `user.appearance_settings` from `AuthContext` in one place (`useMemo`) and applies:
  - **Default (`bg_type: "default"`)**: Keeps the original TeamFlow light studio gradient background.
  - **Color (`bg_type: "color"`)**: Sets `backgroundColor` to your chosen hex color and calculates its exact perceived brightness via `getHexLuminance(hex)`.
  - **Image (`bg_type: "image"`)**: Sets full-screen fixed `backgroundImage` (`url("/uploads/backgrounds/...")`) served by FastAPI's `/uploads` static mount, adds a frosted backdrop behind `.tf-page-head`, and samples the image's average brightness on an offscreen `24x24` `<canvas>` (`imageLuminance`).
  - **Card Transparency & Border**: Sets CSS variables `--tf-card-bg: rgba(255, 255, 255, <opacity>)`, `--tf-card-blur: blur(14px)` (when opacity `< 1`), and `--tf-card-border: <hex>` on `.tf-shell`, which every `.tf-card` across all 3 tabs automatically inherits.
  - **Automatic Adaptive Text Contrast**: Computes the blended card luminance `effectiveCardLuminance = opacity * 255 + (1 - opacity) * bgLuminance`. Whenever a translucent card sits over a dark color or dark image (`effectiveCardLuminance < 175`), `DashboardLayout` adds `.tf-shell--light-card-text` so card titles, descriptions, labels, KPI stats, and chart labels automatically switch to crisp white with subtle legibility shadows (while inner solid light cards/inputs/chat bubbles keep dark text).
  - Because `appearance_settings` comes from the logged-in user's own MySQL row (`users.appearance_settings`), changing your background never affects any other user.

---

### 1C. Notification Bell Button (Top-Right of Top Bar)
- **Frontend location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` (`<button className="tf-notif-btn">`)
- **Automatic loading:** A `useEffect` in `DashboardLayout` calls `fetchNotifications()` (`GET /api/notifications`) on mount, on tab changes, and every 60 seconds to keep the unread badge count fresh.
- **Click handler:** `handleToggleNotifications` in `frontend/src/components/DashboardLayout/DashboardLayout.jsx`
- **Frontend service functions:** `fetchNotifications()` and `markNotificationsRead()` in `frontend/src/services/profile.js`
- **API endpoints:**
  - `GET /api/notifications` → `controller/profile.py:get_my_notifications` → `repo/profile_repo.py:list_notifications`
  - `POST /api/notifications/read` → `controller/profile.py:read_all_notifications` → `repo/profile_repo.py:mark_notifications_read`
- **Database table accessed:** `notifications` (SELECT latest 30 + unread count; UPDATE `is_read = True` when opened)
- **Step-by-step execution:**
  1. Clicking the bell toggles the popover (`notifOpen`) showing recent team invites, friend requests, submission status updates, automatic leadership transfers, and inactive-leader recovery alerts.
  2. If `unreadCount > 0`, it sends `POST /api/notifications/read` to mark all your unread notifications as read and clears the orange badge counter.

---

### 1D. Backup Leader Recommendation Popup Modal (15-Minute Reminder)
- **Frontend location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` (`.tf-modal-card`, shown automatically whenever `recommendations.length > 0`)
- **When it appears:**
  - Whenever a new member joins a team you own (via invite code or accepting an invitation) and no `backup_leader_id` is set, the backend clears `teams.backup_prompt_dismissed_at = None`.
  - `DashboardLayout` polls `GET /api/teams/backup-recommendations` (`controller/teams.py:get_backup_recommendations` → `team_repo.py:list_backup_recommendations`) on mount and every 60 seconds.
  - The backend returns any team you own that has at least 1 other member, `backup_leader_id IS NULL`, and either has never been dismissed OR `>= 15 minutes` have passed since `backup_prompt_dismissed_at`, highlighting the newest joined member as `recommended_member`.
- **Action 1 — `Set Backup Leader` Button:**
  - **Click handler:** `handleAssignBackup` → `updateTeamSuccession(teamId, { backup_leader_id })` (`frontend/src/services/teams.js`)
  - **API endpoint:** `PATCH /api/teams/{team_id}/succession` → `controller/teams.py:update_team_succession` → `team_repo.py:update_succession_settings`
  - **Database table:** `teams` (UPDATE `backup_leader_id`, resets `leader_last_active_at`)
  - **Frontend result:** Closes the popup permanently for that team.
- **Action 2 — `Remind Me in 15 min` Button:**
  - **Click handler:** `handleDismissRecommendation` → `dismissBackupRecommendation(teamId)` (`frontend/src/services/teams.js`)
  - **API endpoint:** `POST /api/teams/{team_id}/backup-recommendation/dismiss` → `controller/teams.py:dismiss_backup_recommendation` → `team_repo.py:dismiss_backup_recommendation`
  - **Database table:** `teams` (UPDATE `backup_prompt_dismissed_at = now()` — deliberately does **NOT** reset `leader_last_active_at`!)
  - **Frontend result:** Hides the popup for 15 minutes, after which the next poll automatically displays it again until a backup leader is chosen.

---

### 2. TeamFlow Logo Button (Top-Left of Top Bar)
- **Frontend location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` (`<button className="tf-topbar-brand">`)
- **Click handler:** `onClick={() => onSelectTab('teams')}` → calls `handleSelectTab('teams')` in `frontend/src/App.jsx`
- **API endpoint:** None (frontend navigation only)
- **Step-by-step execution:**
  1. `handleSelectTab('teams')` clears any open public profile by calling `setViewingUserId(null)`.
  2. It calls `navigate('/teams')`, updating the URL to `/teams` and `pathname` state.
  3. `AppRouter` calculates `activeTab = getTabFromPath('/teams')` → `'teams'` and renders `<TeamsPage />`.
- **Frontend result:** You return to the Teams page, and the orange highlight in the bottom navigation bar slides to **Teams**.

---

### 3. User Avatar / Name Pill (Top-Right of Top Bar)
- **Frontend location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` (`<button className="tf-topbar-user">`)
- **Click handler:** `onClick={() => onSelectTab('profile')}` → calls `handleSelectTab('profile')` in `frontend/src/App.jsx`
- **API endpoint:** None directly on click (when `<ProfilePage />` mounts, its `useEffect` loads your friends and analytics — explained in `profiles.md`)
- **Step-by-step execution:**
  1. Clears `viewingUserId` so you see **your own** profile instead of someone else's.
  2. Navigates to `/profile`.
  3. `AppRouter` renders `<ProfilePage />`.
- **Frontend result:** Opens your personal Profile & Work Analysis page.

---

### 4. Log out Button (Top-Right of Top Bar)
- **Frontend location:** `frontend/src/components/DashboardLayout/DashboardLayout.jsx` (`<button className="tf-logout-btn">`)
- **Click handler:** `onClick={logout}` → `logout()` in `frontend/src/context/AuthContext.jsx`
- **API endpoint:** **Not implemented / Not needed** (frontend-only because JWT authentication is stateless)
- **Why there is no backend call:** With JWT tokens, the server does not store a session in memory. Logging out simply deletes the token from your browser.
- **Step-by-step execution:**
  1. `logout()` calls `clearSession()` in `frontend/src/context/AuthContext.jsx`.
  2. `clearSession()` calls `setStoredToken('')` (which removes `'teamflow_access_token'` from `localStorage`), sets `token` to `''`, and sets `user` to `null`.
  3. `isAuthenticated` becomes `false`.
  4. `AppRouter` immediately stops rendering `<DashboardLayout>` and switches to `<LoginPage />` (and updates the URL to `/login`).
- **Frontend result:** You are signed out and returned to the Login screen.

---

### 5. Floating Bottom Navigation Bar (`Teams`, `Workspace`, `Profile` Tabs)
- **Frontend location:** `frontend/src/components/NavigationBar/NavigationBar.jsx` (`NavigationBar`)
- **Click handler:** `onClick={() => onSelectTab(id)}` → `handleSelectTab(tabId)` in `frontend/src/App.jsx`
- **API endpoint:** None on the click itself (each page fetches its own data once mounted)
- **Step-by-step execution:**
  1. `NavigationBar` receives `activeTab` (`'teams'`, `'workspace'`, or `'profile'`).
  2. Clicking a tab calls `handleSelectTab(id)` in `App.jsx`, which clears `viewingUserId` and calls `navigate(TAB_TO_PATH[tabId])`.
  3. `NavigationBar` calculates `activeIndex` (`0`, `1`, or `2`) and sets `style={{ transform: 'translateX(' + (activeIndex * 100) + '%)' }}` on `.tf-bottom-nav-indicator`.
  4. CSS transition in `NavigationBar.css` smoothly slides the warm orange highlight pill underneath the newly selected tab.
- **Frontend result:** Smoothly switches between the 3 primary pages while keeping the dock floating at the bottom.

---

## Part 2: Page 1 — Teams (`TeamsPage`)

### What Happens Automatically When You Open the Teams Page
Before you even click a button, two `useEffect` hooks run in `frontend/src/pages/Teams/TeamsPage.jsx`:
1. **First `useEffect` (on page mount):** Runs two API calls in parallel via `Promise.all`:
   - `fetchMyTeams()` → `GET /api/teams` → `controller/teams.py:list_my_teams` → `repo/team_repo.py:list_user_teams` (reads `team_members`, `teams`, and `users` tables, plus counts members per team in one grouped query to avoid N+1 queries).
   - `fetchPendingInvitations()` → `GET /api/invitations/pending` → `controller/teams.py:list_my_pending_invitations` → `repo/team_repo.py:list_invitations` (reads `team_invitations` where `invitee_id == current_user.id` and `status == 'pending'`).
   - It automatically picks your first owned/managed team as `managedTeamId` for the Host & Manage panel.
2. **Second `useEffect` (whenever `managedTeamId` changes):** Runs three API calls in parallel:
   - `fetchTeamDetail(managedTeamId)` → `GET /api/teams/{team_id}` → loads full member list, succession config (`backup_leader`, `inactivity_days`, `leader_last_active_at`), and recovery flags.
   - `fetchTeamInvitations(managedTeamId)` → `GET /api/teams/{team_id}/invitations` → loads pending invitations sent by this team.
   - `fetchLeadershipHistory(managedTeamId)` → `GET /api/teams/{team_id}/leadership-history` → loads permanent transfer audit records from `leadership_transfers`.

---

### 6. Create Team Button (Section A: Create a Team)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<form onSubmit={handleCreateTeam}>`, `<button type="submit">Create Team</button>`)
- **Click handler:** `handleCreateTeam` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `createTeam({ name, description })` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/teams`
- **Backend route & controller:** `create_team()` in `backend/app/controller/teams.py`
- **Request schema (DTO):** `TeamCreateRequest` in `backend/app/dtos/team.py` (validates `name` is 2–120 chars, `description` max 1000 chars)
- **Repository function:** `create_team_record()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (INSERT), `team_members` (INSERT)
- **Step-by-step execution:**
  1. `handleCreateTeam` stops default browser reload (`event.preventDefault()`), checks that `createName.trim().length >= 2`, and sets `creating = true` (button text becomes `"Creating Team..."`).
  2. `createTeam()` calls `apiRequest('/api/teams', { method: 'POST', body: { name, description } })`.
  3. FastAPI authenticates the JWT via `get_current_user` and validates the JSON body with `TeamCreateRequest`.
  4. `create_team()` calls `team_repo.create_team_record(db, current_user, payload.name, payload.description)`.
  5. Inside `create_team_record()`:
     - `_generate_invite_code(db)` creates a random 6-character code prefixed with `TF-` (e.g. `TF-8K2P9A`) and checks the `teams` table to guarantee it is unique.
     - Inserts a new row into `teams` with `owner_id = current_user.id` and calls `db.flush()` so MySQL assigns the new `team.id`.
     - Inserts a row into `team_members` with `team_id = team.id`, `user_id = current_user.id`, and `role = 'owner'`.
     - Calls `db.commit()` so **both rows save together** atomically.
- **Response:** HTTP `201 Created` returning `TeamDetailResponse` JSON (including `id`, `name`, `invite_code`, `my_role: "owner"`, `member_count: 1`, and `members`).
- **Frontend result:** Clears the form inputs, shows a green success alert with the new invite code, calls `loadTeamsAndInvites()` to refresh your team list, and automatically selects the newly created team in the Host & Manage panel (`setManagedTeamId(created.id)`).

---

### 7. Join Button (Join by Invite Code — Section B: Join a Team)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<form onSubmit={handleJoinByCode}>`, `<button type="submit">Join</button>`)
- **Click handler:** `handleJoinByCode` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `joinTeamByCode(inviteCode)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/teams/join`
- **Backend route & controller:** `join_team_by_code()` in `backend/app/controller/teams.py`
- **Request schema (DTO):** `JoinByCodeRequest` in `backend/app/dtos/team.py`
- **Repository function:** `join_by_invite_code()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (SELECT), `team_members` (SELECT, INSERT)
- **Step-by-step execution:**
  1. As you type in the input, `onChange` uppercases the code automatically. Clicking **Join** checks the input isn't empty and sets `joining = true`.
  2. Sends `POST /api/teams/join` with `{ "invite_code": "TF-..." }`.
  3. `join_by_invite_code()` searches `teams` for a matching `invite_code`. If not found → returns `404 Not Found`.
  4. Checks `team_members` to see if you are already a member. If yes → returns `409 Conflict` (`"You are already a member of this team."`).
  5. Inserts a new row into `team_members` with `role = 'member'` and commits.
- **Response:** HTTP `200 OK` returning `TeamSummaryResponse` with the updated `member_count`.
- **Frontend result:** Clears the input box, displays `"You joined <Team Name>."`, and calls `loadTeamsAndInvites()` so the team appears immediately in **Your Teams**.

---

### 8. Accept Button (Pending Invitations — Section B: Join a Team)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Accept` button inside `pendingInvites.map(...)`)
- **Click handler:** `handleRespondInvite(inv.id, 'accept')` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `acceptInvitation(invitationId)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/invitations/{invitation_id}/accept`
- **Backend route & controller:** `accept_invitation()` in `backend/app/controller/teams.py`
- **Repository function:** `respond_to_invitation(db, invitation_id, current_user, accept=True)` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `team_invitations` (SELECT, UPDATE), `team_members` (SELECT, INSERT)
- **Step-by-step execution:**
  1. Sends `POST /api/invitations/{id}/accept`.
  2. Backend loads the invitation and verifies **authorization**: `inv.invitee_id == current_user.id` (you cannot accept someone else's invite!) and `inv.status == 'pending'`.
  3. Inside a single database transaction:
     - Updates `team_invitations.status = 'accepted'` and sets `responded_at` to current UTC time.
     - Checks if you aren't already in `team_members`, and if not, inserts `(team_id, current_user.id, role='member')`.
     - Calls `db.commit()`.
- **Response:** HTTP `200 OK` with updated `InvitationResponse`.
- **Frontend result:** Shows `"Invitation accepted! You are now a team member."` and calls `loadTeamsAndInvites()` — the invitation disappears from Pending Invitations and the team appears in **Your Teams**.

---

### 9. Reject Button (Pending Invitations — Section B: Join a Team)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Reject` button inside `pendingInvites.map(...)`)
- **Click handler:** `handleRespondInvite(inv.id, 'reject')` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `rejectInvitation(invitationId)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/invitations/{invitation_id}/reject`
- **Backend route & controller:** `reject_invitation()` in `backend/app/controller/teams.py`
- **Repository function:** `respond_to_invitation(db, invitation_id, current_user, accept=False)` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `team_invitations` (SELECT, UPDATE) — **does NOT touch `team_members`**
- **Step-by-step execution:**
  1. Verifies the invitation belongs to `current_user` and is `pending`.
  2. Sets `team_invitations.status = 'rejected'` and `responded_at = now()`, then commits.
- **Response:** HTTP `200 OK` with `status: "rejected"`.
- **Frontend result:** Shows `"Invitation declined."` and removes it from your Pending Invitations list.

---

### 10. Hosted Team Selector Tabs (Left Sidebar of Section C: Host & Manage Teams)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`hostedTeams.map(...)` → `<button className="host-tab">`)
- **Click handler:** `onClick={() => setManagedTeamId(team.id)}`
- **API endpoints triggered (via `useEffect` on `managedTeamId`):**
  - `GET /api/teams/{team_id}` (`controller/teams.py:get_team_detail` → `team_repo.fetch_team_detail`)
  - `GET /api/teams/{team_id}/invitations` (`controller/teams.py:list_team_invitations` → `team_repo.list_invitations`)
- **Database tables accessed:** `teams`, `team_members`, `team_invitations`, `users` (SELECT only)
- **Step-by-step execution:**
  1. Clicking a tab updates `managedTeamId` in React state.
  2. That triggers the `useEffect([managedTeamId])` hook, which fetches that team's members and pending sent invitations in parallel.
  3. Backend verifies you are a member (`get_team_and_membership`) and an owner/manager (`require_team_roles`) before returning sent invitations.
- **Frontend result:** Updates the right-hand Host Panel with that team's invite code, members, pending invites, and settings inputs.

---

### 11. Copy Code Button (Section C: Host & Manage Teams)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Copy Code` button in `.host-code-bar`)
- **Click handler:** `handleCopyCode(managedDetail.invite_code)`
- **API endpoint:** None (browser Clipboard API only)
- **Step-by-step execution:**
  1. Calls `navigator.clipboard.writeText(code)` to copy `TF-XXXXXX` to your OS clipboard.
  2. Sets `copiedCode = code`, changing button text to `"Copied!"`, then resets it after `1800ms` via `setTimeout`.
  3. If the browser blocks clipboard access, falls back to displaying the code in the green alert banner.
- **Frontend result:** Invite code is ready to paste and share with teammates.

---

### 12. Open Workspace Button (in Host Panel & on Every Card in "Your Teams")
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (both `.host-code-actions` and `.my-team-card-foot`)
- **Click handler:** `onClick={() => onOpenWorkspace(team.id)}` → `handleOpenWorkspace(teamId)` in `frontend/src/App.jsx`
- **API endpoint:** None on the click itself (`WorkspacePage` then loads that team's data — explained in `works.md`)
- **Step-by-step execution:**
  1. `handleOpenWorkspace` clears `viewingUserId`, saves `setSelectedTeamId(teamId)`, and calls `navigate('/workspace')`.
  2. `AppRouter` renders `<WorkspacePage selectedTeamId={teamId} ... />`.
- **Frontend result:** Jumps straight to the Workspace tab with that exact team already selected.

---

### 13. Send Invite Button (Section C: Host & Manage Teams)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<form onSubmit={handleSendInvite}>`, `<button type="submit">Send Invite</button>`)
- **Click handler:** `handleSendInvite` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `sendTeamInvitation(teamId, identifier)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/teams/{team_id}/invitations`
- **Backend route & controller:** `send_team_invitation()` in `backend/app/controller/teams.py`
- **Repository function:** `create_invitation()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (SELECT), `team_members` (SELECT), `users` (SELECT), `team_invitations` (SELECT, INSERT), `notifications` (INSERT)
- **Step-by-step execution:**
  1. Sends `{ "identifier": "<username or email>" }` to the backend.
  2. **Authorization check:** `get_team_and_membership()` + `require_team_roles({OWNER, MANAGER})` ensures normal members cannot send invites (returns `403 Forbidden`).
  3. `find_user_by_identifier()` searches `users` by email or username (case-insensitive). If not found → `404`.
  4. Rejects inviting yourself (`400`), an existing team member (`409`), or someone who already has a pending invite (`409`).
  5. Inserts a new `team_invitations` row with `status = 'pending'` (remember: **does NOT add them to `team_members` yet!**) and inserts a row into `notifications` for the invitee.
- **Response:** HTTP `201 Created` returning `InvitationResponse`.
- **Frontend result:** Clears the invite input, shows `"Invitation sent to @username. They will join once they accept."`, and calls `loadManagedTeam()` so their username appears as a chip under *Pending sent invitations*.

---

### 14. Cancel Pending Invitation (`×`) Button (Section C: Host & Manage Teams)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`×` button inside `.sent-invite-chip`)
- **Click handler:** `handleCancelInvite(inv.id)` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `cancelTeamInvitation(invitationId)` in `frontend/src/services/teams.js`
- **API endpoint:** `DELETE /api/invitations/{invitation_id}`
- **Backend route & controller:** `cancel_invitation()` in `backend/app/controller/teams.py`
- **Repository function:** `cancel_team_invitation()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `team_invitations` (SELECT, UPDATE), `team_members` (SELECT)
- **Step-by-step execution:**
  1. Verifies caller is `owner` or `manager` of that invitation's team, and that the invite is still `pending`.
  2. Updates `team_invitations.status = 'cancelled'` and sets `responded_at` (soft-cancel preserves audit history).
- **Response:** HTTP `204 No Content`.
- **Frontend result:** Reloads `loadManagedTeam()` and removes that chip from pending sent invitations.

---

### 15. Clicking a Team Member Row (in Host & Manage Team Members List)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<button className="member-manage-user friend-user--clickable">`)
- **Click handler:** `onClick={() => onViewProfile?.(member.user_id)}` → `handleViewProfile(targetUserId)` in `frontend/src/App.jsx`
- **API endpoint:** None on click itself; if clicking **another user**, `PublicProfileView` opens and calls `GET /api/users/{user_id}/profile?range=weekly` (detailed in `profiles.md`). If clicking **yourself**, it simply navigates to `/profile`.
- **Frontend result:** Opens that teammate's public profile (showing only sections permitted by their visibility settings).

---

### 16. Member Role Dropdown (`Member` / `Manager` — Owner Only)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<select className="tf-select member-role-select">`, shown only when `managedDetail.my_role === 'owner'` and the target is not the owner)
- **Change handler:** `handleChangeRole(member.user_id, e.target.value)`
- **Frontend service function:** `updateMemberRole(teamId, userId, role)` in `frontend/src/services/teams.js`
- **API endpoint:** `PATCH /api/teams/{team_id}/members/{member_user_id}`
- **Backend route & controller:** `update_member_role()` in `backend/app/controller/teams.py`
- **Repository function:** `change_member_role()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `team_members` (SELECT, UPDATE)
- **Step-by-step execution:**
  1. Backend verifies caller is the team `OWNER` (managers cannot promote/demote).
  2. Rejects setting role to `owner` directly (`400` — must use Transfer Ownership).
  3. Updates `team_members.role` to `'manager'` or `'member'` and commits.
- **Response:** HTTP `200 OK` returning `TeamMemberResponse`.
- **Frontend result:** Shows `"Updated member role to <role>."` and reloads the member list with the updated role badge.

---

### 17. Remove Member Button (Owner & Manager)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Remove` button inside `.member-manage-controls`)
- **Click handler:** `handleRemoveMember(member.user_id, member.user.full_name)`
- **Frontend service function:** `removeTeamMember(teamId, userId)` in `frontend/src/services/teams.js`
- **API endpoint:** `DELETE /api/teams/{team_id}/members/{member_user_id}`
- **Backend route & controller:** `remove_member()` in `backend/app/controller/teams.py`
- **Repository function:** `remove_team_member()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `team_members` (SELECT, DELETE)
- **Step-by-step execution:**
  1. Frontend pops up a browser confirmation (`window.confirm`). If you click Cancel, nothing is sent.
  2. Backend refuses to remove the team `owner` (`400`).
  3. Role hierarchy check: an `owner` can remove anyone except themselves; a `manager` can only remove regular `member`s (cannot remove another `manager` → `403`).
  4. Deletes the user's row from `team_members` and commits.
- **Response:** HTTP `204 No Content`.
- **Frontend result:** Refreshes both `loadTeamsAndInvites()` (updates member count) and `loadManagedTeam()` (removes the member from the list).
- **Note on leaving a team yourself:** The backend endpoint `DELETE /api/teams/{team_id}/members/{member_user_id}` allows a member to remove themselves (`target_user_id == actor.id`), **however there is currently no "Leave Team" button on the frontend UI**.

---

### 18. Save Team Details Button (Owner Only)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<form onSubmit={handleUpdateSettings}>`, `Save Team Details` button)
- **Click handler:** `handleUpdateSettings`
- **Frontend service function:** `updateTeam(teamId, { name, description })` in `frontend/src/services/teams.js`
- **API endpoint:** `PATCH /api/teams/{team_id}`
- **Backend route & controller:** `update_team()` in `backend/app/controller/teams.py`
- **Repository function:** `update_team_record()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (SELECT, UPDATE)
- **Step-by-step execution:**
  1. Verifies caller is `OWNER`.
  2. Validates the trimmed name is at least 2 characters, updates `teams.name` and `teams.description`, and commits.
- **Response:** HTTP `200 OK` returning `TeamSummaryResponse`.
- **Frontend result:** Shows `"Team details updated."` and refreshes both the host panel and the Your Teams cards.

---

### 19. Select New Owner Dropdown + Transfer Button (Owner Only)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Transfer` button in `.owner-danger-box`)
- **Click handler:** `handleTransferOwnership`
- **Frontend service function:** `transferTeamOwnership(teamId, newOwnerId)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/teams/{team_id}/transfer-ownership`
- **Backend route & controller:** `transfer_ownership()` in `backend/app/controller/teams.py`
- **Repository function:** `transfer_team_ownership()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (UPDATE), `team_members` (SELECT, UPDATE on 2 rows), `notifications` (INSERT)
- **Step-by-step execution:**
  1. Selecting someone in the dropdown only updates frontend state (`transferTargetId`).
  2. Clicking **Transfer** asks for explicit confirmation (`window.confirm`).
  3. Backend verifies you are the current `OWNER`, that `new_owner_id != current_user.id`, and that the chosen user is an existing member of the team.
  4. **Atomic transaction** (all happen together or none happen):
     - Sets `teams.owner_id = new_owner_id`.
     - Promotes the target user's `team_members.role` to `'owner'`.
     - Demotes your own `team_members.role` to `'member'`.
     - Inserts a `notifications` row informing the new owner.
     - Commits!
- **Response:** HTTP `200 OK` returning updated `TeamDetailResponse`.
- **Frontend result:** Shows `"Ownership transferred to <Name>."` and reloads your teams — since you are now a regular `member`, that team leaves your Host & Manage list and remains in Your Teams with a `member` badge.

---

### 20. Delete Team Button (Owner Only)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`Delete Team` button in `.owner-danger-box`)
- **Click handler:** `handleDeleteTeam`
- **Frontend service function:** `deleteTeam(teamId)` in `frontend/src/services/teams.js`
- **API endpoint:** `DELETE /api/teams/{team_id}`
- **Backend route & controller:** `delete_team()` in `backend/app/controller/teams.py`
- **Repository function:** `delete_team_record()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (DELETE), plus automatic cascade delete on `team_members`, `team_invitations`, `work_submissions`, and `messages`
- **Why cascade delete matters:** In `backend/app/models/tables.py`, foreign keys on those child tables specify `ondelete="CASCADE"`. Deleting one row in `teams` automatically deletes all of that team's members, invites, submissions, and chat messages so no orphan records are left behind.
- **Response:** HTTP `204 No Content`.
- **Frontend result:** Shows `"Deleted <Team Name>."` and reloads your teams list.

---

### 21. Automatic Leadership Succession — Save Succession Settings (Owner Only)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (`<form className="host-subsection succession-box" onSubmit={handleSaveSuccession}>`: Backup Leader dropdown, `7d` / `15d` / `30d` preset buttons, custom days input, and `Save Succession Settings` button)
- **Click handler:** `handleSaveSuccession` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `updateTeamSuccession(teamId, { backup_leader_id, inactivity_days })` in `frontend/src/services/teams.js`
- **API endpoint:** `PATCH /api/teams/{team_id}/succession`
- **Request schema (DTO):** `SuccessionUpdateRequest` in `backend/app/dtos/team.py` (validates `inactivity_days` is `1–365`)
- **Backend route & controller:** `update_team_succession()` in `backend/app/controller/teams.py`
- **Repository function:** `update_succession_settings()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (SELECT, UPDATE), `team_members` (SELECT validation)
- **How Meaningful Activity & Automatic Transfers Work Behind the Scenes:**
  - `touch_leader_activity(db, team_id, user_id)` resets `teams.leader_last_active_at` ONLY when the current owner performs a genuine team/workspace mutation (updating team/succession settings, changing roles, inviting/removing members, submitting/reviewing work, sending/editing/unsending/deleting/pinning messages). Background `GET` requests, 10s chat polling, and popup dismissals **never** reset it.
  - A 60-second background task (`_succession_watcher` in `backend/app/main.py`) plus on-demand checks in `list_user_teams` / `fetch_team_detail` call `evaluate_team_succession(db, team_id)`.
  - Inside `evaluate_team_succession()`, MySQL locks the team row (`SELECT ... FOR UPDATE`), re-checks whether `now >= leader_last_active_at + inactivity_days` (preventing duplicate concurrent transfers), and if a valid backup leader exists, atomically transfers ownership via `_execute_atomic_leadership_transfer()` (ensuring strictly 1 active `owner`, preserving all submissions/messages/files/members, inserting a permanent `leadership_transfers` row with `transfer_type = 'automatic'`, and notifying every team member).
- **Response:** HTTP `200 OK` returning updated `TeamDetailResponse`.
- **Frontend result:** Shows `"Leadership succession settings saved."` and refreshes the team panel and cards.

---

### 22. Recover Leadership Button (Authorized Recovery When No Backup Leader Exists)
- **Frontend location:** `frontend/src/pages/Teams/TeamsPage.jsx` (inside `.tf-recovery-banner` on Your Teams cards — also shown on `WorkspacePage.jsx` when `needs_leadership_recovery === true` and `can_recover_leadership === true`)
- **Click handler:** `handleRecoverLeadership(team)` in `frontend/src/pages/Teams/TeamsPage.jsx`
- **Frontend service function:** `recoverTeamLeadership(teamId, user?.id)` in `frontend/src/services/teams.js`
- **API endpoint:** `POST /api/teams/{team_id}/recover-leadership`
- **Backend route & controller:** `recover_leadership()` in `backend/app/controller/teams.py`
- **Repository function:** `recover_team_leadership()` in `backend/app/repo/team_repo.py`
- **Database tables accessed:** `teams` (SELECT FOR UPDATE, UPDATE), `team_members` (SELECT, UPDATE), `leadership_transfers` (INSERT `transfer_type = 'recovery'`), `notifications` (INSERT for all members)
- **Why this exists:** If a leader goes inactive and **never selected a backup leader**, TeamFlow **never** auto-transfers ownership arbitrarily. Instead, it notifies all members once and requires an authorized recovery:
  - If the team has any `manager`, **only a manager** is authorized (`403` for regular members).
  - If there are no managers, the **longest-standing non-owner member** (earliest `joined_at`) is authorized.
- **Response:** HTTP `200 OK` returning updated `TeamDetailResponse`.
- **Frontend result:** Transfers leadership atomically, preserves all team data, records permanent transfer history, and refreshes your teams.

---

## Quick Reference Map for `dashboard.md`

| UI Element | Frontend File & Handler | API Endpoint | Backend Controller → Repo |
| --- | --- | --- | --- |
| Logo / User Pill / Bottom Tabs | `App.jsx:handleSelectTab` | *(Frontend only)* | — |
| Log out | `AuthContext.jsx:logout` | *(Frontend only)* | — |
| Notification Bell | `DashboardLayout.jsx:handleToggleNotifications` | `GET /api/notifications` & `POST /api/notifications/read` | `profile.get_my_notifications` / `read_all_notifications` |
| Backup Popup: Set Backup | `DashboardLayout.jsx:handleAssignBackup` | `PATCH /api/teams/{id}/succession` | `teams.update_team_succession` → `team_repo.update_succession_settings` |
| Backup Popup: Remind 15 min | `DashboardLayout.jsx:handleDismissRecommendation` | `POST /api/teams/{id}/backup-recommendation/dismiss` | `teams.dismiss_backup_recommendation` → `team_repo.dismiss_backup_recommendation` |
| Create Team | `TeamsPage.jsx:handleCreateTeam` | `POST /api/teams` | `teams.create_team` → `team_repo.create_team_record` |
| Join by Code | `TeamsPage.jsx:handleJoinByCode` | `POST /api/teams/join` | `teams.join_team_by_code` → `team_repo.join_by_invite_code` |
| Accept Invite | `TeamsPage.jsx:handleRespondInvite` | `POST /api/invitations/{id}/accept` | `teams.accept_invitation` → `team_repo.respond_to_invitation` |
| Reject Invite | `TeamsPage.jsx:handleRespondInvite` | `POST /api/invitations/{id}/reject` | `teams.reject_invitation` → `team_repo.respond_to_invitation` |
| Send Invite | `TeamsPage.jsx:handleSendInvite` | `POST /api/teams/{id}/invitations` | `teams.send_team_invitation` → `team_repo.create_invitation` |
| Cancel Invite (`×`) | `TeamsPage.jsx:handleCancelInvite` | `DELETE /api/invitations/{id}` | `teams.cancel_invitation` → `team_repo.cancel_team_invitation` |
| Role Dropdown | `TeamsPage.jsx:handleChangeRole` | `PATCH /api/teams/{id}/members/{uid}` | `teams.update_member_role` → `team_repo.change_member_role` |
| Remove Member | `TeamsPage.jsx:handleRemoveMember` | `DELETE /api/teams/{id}/members/{uid}` | `teams.remove_member` → `team_repo.remove_team_member` |
| Save Succession Settings | `TeamsPage.jsx:handleSaveSuccession` | `PATCH /api/teams/{id}/succession` | `teams.update_team_succession` → `team_repo.update_succession_settings` |
| Leadership History | `TeamsPage.jsx:loadManagedTeam` | `GET /api/teams/{id}/leadership-history` | `teams.get_leadership_history` → `team_repo.list_leadership_history` |
| Recover Leadership | `TeamsPage.jsx:handleRecoverLeadership` | `POST /api/teams/{id}/recover-leadership` | `teams.recover_leadership` → `team_repo.recover_team_leadership` |
| Save Team Details | `TeamsPage.jsx:handleUpdateSettings` | `PATCH /api/teams/{id}` | `teams.update_team` → `team_repo.update_team_record` |
| Transfer Ownership | `TeamsPage.jsx:handleTransferOwnership` | `POST /api/teams/{id}/transfer-ownership` | `teams.transfer_ownership` → `team_repo.transfer_team_ownership` |
| Delete Team | `TeamsPage.jsx:handleDeleteTeam` | `DELETE /api/teams/{id}` | `teams.delete_team` → `team_repo.delete_team_record` |
| Copy Code | `TeamsPage.jsx:handleCopyCode` | *(Browser Clipboard API)* | — |
| Open Workspace | `App.jsx:handleOpenWorkspace` | *(Frontend state + URL)* | — |
| Click Member Row | `App.jsx:handleViewProfile` | `GET /api/users/{id}/profile` *(via PublicProfileView)* | `profile.get_public_profile` → `profile_repo.build_public_profile` |
