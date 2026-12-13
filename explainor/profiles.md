# TeamFlow Code Flow Guide — Profile, Analytics, Friends & Public Profiles (`profiles.md`)

This guide explains **everything that happens behind the scenes** on **Page 3: Profile & Work Analysis** AND when viewing **another user's Public Profile**.

Both screens live in `frontend/src/pages/Profile/ProfilePage.jsx`:
- `ProfilePage` — your own personal dashboard (Analytics, Profile Settings with gear menu for **Change Visibility**, **Change Background**, and **Notification Preferences**, plus Friends & User Search).
- `PublicProfileView` — what you see when you click another user from User Search, Friends List, Incoming Requests, or Team Member Lists.

> **How Profile Interacts With Teams & Workspace:** Your Personal Work Analysis calculates live metrics from `work_submissions`, `team_members`, `messages`, and `friends`; your **Background & Card Style** applies automatically across all 3 tabs without affecting any other user; your **9-Section Visibility** controls what teammates/friends can see when opening your profile from Teams or Workspace; and your **Notification Preferences** strictly control which alerts (task assignments, 5-tier deadlines, overdue alerts, task transfers, completions, team blog posts, and leadership succession/recovery alerts) are delivered to your Top Bar Notification Bell.


---

## What Happens Automatically When You Open Your Profile Page

When `<ProfilePage />` mounts (or when `analyticsRange` changes between `'weekly'` and `'monthly'`), its `useEffect` in `frontend/src/pages/Profile/ProfilePage.jsx` calls two loader functions in parallel:

1. `loadFriendsData()` calls:
   - `fetchFriends()` → `GET /api/friends` → `controller/profile.py:list_friends` → `repo/profile_repo.py:list_user_friends` (reads `friends` + `users`).
   - `fetchFriendRequests()` → `GET /api/friends/requests` → `controller/profile.py:list_friend_requests` → `repo/profile_repo.py:list_pending_friend_requests` (reads `friend_requests` separated into `incoming` and `outgoing`).
2. `loadAnalytics(analyticsRange)` calls:
   - `fetchPersonalAnalytics(analyticsRange)` → `GET /api/analytics/me?range=weekly` (or `monthly`) → `controller/profile.py:get_my_analytics` → `repo/profile_repo.py:compute_user_analytics`.

### How Real Analytics Are Calculated (No Hardcoded Numbers)
Inside `compute_user_analytics(db, user_id, time_range)` in `backend/app/repo/profile_repo.py`:
- Reads your rows from `team_members` → calculates `total_teams_joined` and `owned_teams`.
- Reads your rows from `work_submissions` → calculates `total_submissions`, `completed_submissions`, `reviewed_submissions`, `pending_submissions`, and `completion_rate = round((completed / total) * 100, 1)`.
- Reads your rows from `messages` → calculates `total_messages_sent`.
- Counts your rows in `friends` → calculates `total_friends`.
- Groups `work_submissions.submitted_at` and `messages.created_at` timestamps into:
  - **Weekly (`range=weekly`)**: 7 daily buckets (last 7 calendar days, labelled `Mon`, `Tue`, etc.).
  - **Monthly (`range=monthly`)**: 4 rolling 7-day buckets covering the last 28 days.
- Builds `submissions_by_team` for the **Work by Team** progress bars.

Charts are rendered by `SubmissionDonutChart` and `ProductivityTrendChart` in `frontend/src/components/Analytics/AnalyticsCharts.jsx` using pure SVG (no heavy chart library).

---

## Part 1: Personal Work Analysis (Interactive Controls)

### 1. Weekly / Monthly Toggle Pills (on Productivity Trend Card)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`Weekly` and `Monthly` buttons inside `.workspace-filter-pills`)
- **Click handlers:** `onClick={() => setAnalyticsRange('weekly')}` and `onClick={() => setAnalyticsRange('monthly')}`
- **Frontend service function:** `fetchPersonalAnalytics(range)` in `frontend/src/services/profile.js`
- **API endpoint:** `GET /api/analytics/me?range=weekly` or `GET /api/analytics/me?range=monthly`
- **Backend route & controller:** `get_my_analytics()` in `backend/app/controller/profile.py` (validates `range` strictly matches `weekly` or `monthly`)
- **Repository function:** `compute_user_analytics(db, current_user.id, time_range)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `team_members`, `teams`, `work_submissions`, `messages`, `friends` (all SELECT)
- **Step-by-step execution:**
  1. Clicking **Monthly** updates `analyticsRange` state to `'monthly'`.
  2. Because `analyticsRange` is in the `useEffect` dependency array, React re-runs `loadAnalytics('monthly')`.
  3. Backend recomputes `activity_series` into 4 weekly buckets instead of 7 daily buckets and returns `PersonalAnalyticsResponse`.
- **Response:** HTTP `200 OK` with full `PersonalAnalyticsResponse` JSON.
- **Frontend result:** Highlights the active pill and smoothly redraws the orange (submissions) and blue (messages) trend lines in `ProductivityTrendChart`.

*(Note: The 4 KPI cards, Submission Breakdown donut chart, and Work by Team progress bars are read-only displays updated automatically from the same API response.)*

---

## Part 2: Profile Settings & Profile Visibility

### 2. Change Photo Button (Avatar Upload, Cloudinary Replacement & Delete)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleAvatarChange} />` wrapped by `Change Photo`)
- **Change handler:** `handleAvatarChange` in `frontend/src/pages/Profile/ProfilePage.jsx`
- **Frontend service function:** `uploadMyAvatar(file)` in `frontend/src/services/profile.js` (packs the image into `FormData` under field name `'file'`)
- **API endpoints:**
  - `POST /api/users/me/avatar` (`multipart/form-data`) — upload / replace profile picture
  - `DELETE /api/users/me/avatar` — delete profile picture from Cloudinary & clear MySQL
- **Backend route & controller:** `upload_avatar()` and `delete_avatar()` in `backend/app/controller/profile.py`
- **Repository functions:** `upload_image_asset()` and `delete_image_asset()` in `backend/app/repo/auth_repo.py`
- **Database tables accessed:** `users` (UPDATE `avatar_url`, `avatar_public_id` — never stores image binaries in MySQL)
- **Step-by-step 3-Step Replacement Lifecycle:**
  1. Selecting an image triggers `handleAvatarChange` immediately. `upload_image_asset()` validates extension (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`), MIME type (`image/*`), non-empty bytes, and `5 MB` max size, then uploads the **new image first** to Cloudinary (`teamflow/avatars`).
  2. Updates `current_user.avatar_url` (Cloudinary `secure_url`) and `current_user.avatar_public_id` in MySQL and commits (if commit fails, deletes the newly uploaded Cloudinary asset so no orphan remains).
  3. **Only after** the MySQL commit succeeds, deletes the previous Cloudinary image via `delete_image_asset(old_public_id)` (handling cleanup errors gracefully).
- **Response:** HTTP `200 OK` returning updated `UserPublic`.
- **Frontend result:** Calls `setUser(updated)` from `AuthContext` — because both the Profile card AND the Top Bar read `user.avatar_url` from `AuthContext` (and `resolveAssetUrl()` passes `https://res.cloudinary.com/...` URLs straight through), your new profile photo updates **everywhere immediately**.

---

### 3. Save Profile Button (Edit Full Name, Username, Role/Title, Bio)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`<form onSubmit={handleSaveProfile}>`, `<button type="submit">Save Profile</button>`)
- **Click handler:** `handleSaveProfile` in `frontend/src/pages/Profile/ProfilePage.jsx`
- **Frontend service function:** `updateMyProfile({ fullName, username, bio, jobTitle })` in `frontend/src/services/profile.js`
- **API endpoint:** `PATCH /api/users/me`
- **Request schema (DTO):** `ProfileUpdateRequest` in `backend/app/dtos/profile.py` (cleans and lowercases username, checks characters with regex `^[a-zA-Z0-9._-]+$`)
- **Backend route & controller:** `update_my_profile()` in `backend/app/controller/profile.py`
- **Database tables accessed:** `users` (SELECT uniqueness check, UPDATE)
- **Step-by-step execution:**
  1. Sends trimmed `full_name`, lowercase `username`, `job_title`, and `bio`.
  2. Backend checks that `full_name` is at least 2 chars.
  3. If you changed your `username`, queries `users` (case-insensitive, excluding your own ID) to ensure no one else owns that username — otherwise returns `409 Conflict` (`"This username is already taken."`).
  4. Updates `current_user` columns and calls `db.commit()`.
- **Response:** HTTP `200 OK` returning updated `UserPublic`.
- **Frontend result:** Calls `setUser(updated)` (updates Top Bar name & `@handle` immediately) and displays `"Profile saved successfully."`.

---

### 4. Settings Gear Icon → Change Visibility Option → Visibility Popup Modal & Save Visibility
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx`
  - Gear icon button in the top-right of the **Profile Settings** card (`.settings-icon-btn`)
  - Dropdown menu item **Change Visibility** (`.settings-dropdown-item`)
  - Centered modal dialog (`.visibility-modal`) with 9 dropdowns, **Cancel** / `×`, and **Save Visibility**
- **How the popup opens (frontend-only until Save):**
  1. Clicking the gear icon toggles `settingsMenuOpen` (`setSettingsMenuOpen(prev => !prev)`). Clicking outside the menu or pressing `Escape` closes it.
  2. Clicking **Change Visibility** closes the menu, syncs local `visibility` state from `user.visibility_settings`, and sets `visibilityModalOpen = true` to show the centered modal popup.
  3. Clicking **Cancel**, `×`, the dark backdrop, or pressing `Escape` closes the popup without saving.
- **The 9 independent sections you can configure:**
  1. `basic_info` — Profile Photo & Basic Info
  2. `bio` — Bio
  3. `teams_joined` — Teams Joined
  4. `total_submissions` — Total Submissions
  5. `completed_work` — Completed Work
  6. `pending_review` — Pending Review
  7. `submission_breakdown` — Submission Breakdown
  8. `productivity_trends` — Productivity Trends
  9. `work_by_team` — Work by Team
- **The 4 visibility modes:** `everyone`, `friends`, `team_members`, `only_me`.
- **Click handler (Save Visibility button):** `handleSaveVisibility` in `frontend/src/pages/Profile/ProfilePage.jsx`
- **Frontend service function:** `updateMyVisibility(visibility)` in `frontend/src/services/profile.js`
- **API endpoint:** `PATCH /api/users/me/visibility`
- **Request schema (DTO):** `VisibilitySettingsDTO` in `backend/app/dtos/profile.py` (strictly validates all 9 keys against `VisibilityLevel` enum so invalid values are rejected with `422`)
- **Backend route & controller:** `update_my_visibility()` in `backend/app/controller/profile.py`
- **Database tables accessed:** `users` (UPDATE `visibility_settings` JSON column)
- **Step-by-step execution:**
  1. Sends all 9 key-value pairs as JSON.
  2. Backend stores `payload.model_dump(mode="json")` into `current_user.visibility_settings` and commits.
- **Response:** HTTP `200 OK` returning updated `UserPublic` (which includes `visibility_settings`).
- **Frontend result:** Updates `AuthContext` via `setUser(updated)`, closes the popup modal (`setVisibilityModalOpen(false)`), and shows `"Profile visibility settings saved."`.

---

### 4B. Settings Gear Icon → Change Background Option → Background & Card Style Modal
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx`
  - Gear icon menu item **Change Background** (`.settings-dropdown-item`)
  - Centered modal dialog (`.visibility-modal`) with live mini preview, **Default / Color / Image** pills, color picker & presets, **Upload Background Image** picker, **Card Transparency (Opacity)** slider (`35%`–`100%`), **Card Border Color** picker & presets, **Reset Default**, **Cancel**, and **Save Style**
- **Why User A's background never affects User B:**
  Every user's appearance settings are saved in their **own row** inside the MySQL `users` table (`users.appearance_settings` JSON column). When User B logs in, `GET /api/auth/me` returns User B's own row (which defaults to `DEFAULT_APPEARANCE_SETTINGS`: `bg_type: "default"`, `card_opacity: 1.0`, `card_border_color: ""`).
- **Action 1 — Uploading / Replacing / Deleting a Background Image (`Upload Background Image` picker):**
  - **Change handler:** `handleBackgroundUpload` in `frontend/src/pages/Profile/ProfilePage.jsx`
  - **Frontend service:** `uploadBackgroundImage(file)` in `frontend/src/services/profile.js` (sends `FormData` with field `'file'`)
  - **API endpoints:**
    - `POST /api/users/me/appearance/background` (`multipart/form-data`) — upload / replace active background image
    - `DELETE /api/users/me/appearance/background` — delete active background image from Cloudinary & revert `bg_type` to `"default"`
  - **Controller & repo:** `upload_background_image()` / `delete_background_image()` in `backend/app/controller/profile.py` → `upload_image_asset()` / `delete_image_asset()` in `backend/app/repo/auth_repo.py`
  - **Database table:** `users` (UPDATE `appearance_settings` JSON storing `bg_type = "image"`, Cloudinary `bg_image_url`, and internal `bg_image_public_id`)
  - **Step-by-step 3-Step Replacement Lifecycle:** Validates image extension, MIME type, and `8 MB` max size → (1) uploads new image to Cloudinary (`teamflow/backgrounds`), (2) updates ONLY `current_user.appearance_settings` in MySQL and commits, (3) deletes the previous Cloudinary background image **only after** DB commit succeeds (keeping only the currently active background image for that user).
  - **Frontend result:** Calls `setUser(updated)` so the uploaded Cloudinary photo immediately appears as the background across all 3 tabs and in the modal's live mini preview.
- **Action 2 — Saving Color, Transparency & Border (`Save Style` button) or `Reset Default`:**
  - **Click handlers:** `handleSaveAppearance` / `handleResetAppearance` in `frontend/src/pages/Profile/ProfilePage.jsx`
  - **Frontend service:** `updateMyAppearance(settings)` in `frontend/src/services/profile.js`
  - **API endpoint:** `PATCH /api/users/me/appearance`
  - **Request schema (DTO):** `AppearanceSettingsDTO` in `backend/app/dtos/profile.py` (validates `bg_type` is `default|color|image`, hex color formats, and `card_opacity` is between `0.35` and `1.0`)
  - **Controller:** `update_my_appearance()` in `backend/app/controller/profile.py`
  - **Database table:** `users` (UPDATE `appearance_settings`)
  - **Response:** HTTP `200 OK` returning updated `UserPublic`.
  - **Frontend result:** Calls `setUser(updated)`, closes the popup modal (`setAppearanceModalOpen(false)`), and updates `DashboardLayout` across **all 3 tabs** (`Teams`, `Workspace`, and `Profile`) automatically — including automatic text-contrast adaptation when translucent cards sit over dark colors or dark background images!

---

### 4C. Settings Gear Icon → Notification Preferences Modal
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx`
  - Inside the existing **Profile Settings** gear (`⚙️`) dropdown menu, coexisting cleanly as the 3rd option alongside **Change Visibility** and **Change Background**.
  - Clicking **Notification Preferences** opens a centered modal with 7 independent toggle switches, **Cancel** / `×`, and **Save Preferences**.
- **The 7 configurable notification categories (all default to `true`):**
  1. `task_assigned` — New task assignments (and free-task claim confirmations).
  2. `deadline_approaching` — Multi-tier deadline reminders (`48h`, `24h`, `5h`, `1h`, and urgent `10m` with danger-sign animation).
  3. `task_overdue` — Tasks past their deadline that are not yet completed.
  4. `task_transfer` — Incoming task transfer requests (for Owners/Managers) and transfer approval/rejection decisions (for members).
  5. `task_completed` — Task completion updates.
  6. `new_blog_post` — New posts published in any team blog you belong to.
  7. `team_activity` — Other important team activities including team invitations, submission reviews, ownership transfers, and **Leadership Succession / Recovery alerts**.
- **API endpoints:**
  - `GET /api/users/me/notifications/settings` → `controller/profile.py:get_my_notification_settings` (also bundled inside `UserPublic` so settings load without extra round-trips)
  - `PATCH /api/users/me/notifications/settings` → `controller/profile.py:update_my_notification_settings`
- **Database table:** `users` (UPDATE `notification_settings` JSON column — isolated strictly to `current_user`'s row)
- **Strict Backend Enforcement (How It Interacts With the Entire App):**
  - Every notification across Teams, Workspace Tasks, Task Transfers, Team Blog, Deadlines, and Leadership Succession passes through `create_notification_if_enabled(db, user_id, category, notif_type, message, related_id)` in `repo/profile_repo.py`.
  - If `users.notification_settings[category]` is `false`, the backend skips creating the notification row — **including Leadership Succession and Recovery alerts** under `team_activity` (user preferences are never bypassed).
- **Frontend result:** Calls `setUser(updated)`, closes the modal, and shows a confirmation toast with a subtle CSS entrance animation.

---

## Part 3: Friends & Connections (on Your Profile Page)

### 5. Search Button (User Search)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`<form onSubmit={handleSearchUsers}>`, `<button type="submit">Search</button>`)
- **Click handler:** `handleSearchUsers` in `frontend/src/pages/Profile/ProfilePage.jsx`
- **Frontend service function:** `searchUsers(query)` in `frontend/src/services/profile.js`
- **API endpoint:** `GET /api/users/search?q=<query>`
- **Backend route & controller:** `search_users()` in `backend/app/controller/profile.py`
- **Repository function:** `search_registered_users(db, current_user, q)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `users`, `friends`, `team_members`, `friend_requests` (all SELECT — done in batch queries, NOT inside a loop, to prevent N+1 queries!)
- **Step-by-step execution:**
  1. Searches `users` (excluding yourself) where `username`, `full_name`, or `email` contains `q` (up to 20 matches).
  2. Fetches your friends, your shared teammates among the results, and any pending friend requests between you and those results in 3 small batch queries.
  3. **Backend privacy check:** For every matched user, checks their `basic_info` and `bio` visibility using `can_view_section()`. If `basic_info` is hidden from you, returns `avatar_url: null`, `job_title: ""`, and masks `full_name` with `@username`!
  4. Attaches each person's live `relationship` (`"none"`, `"friend"`, `"request_sent"`, or `"request_received"`) and `pending_request_id`.
- **Response:** HTTP `200 OK` returning a list of `UserSearchResult`.
- **Frontend result:** Renders the **Search Results** list with the right button/badge for each user.

---

### 6. Add Friend Button (in Search Results)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`Add Friend` button, shown when `person.relationship === 'none'`)
- **Click handler:** `handleSendFriendRequest(person.id)`
- **Frontend service function:** `sendFriendRequest(receiverId)` in `frontend/src/services/profile.js`
- **API endpoint:** `POST /api/friends/requests`
- **Backend route & controller:** `send_friend_request()` in `backend/app/controller/profile.py`
- **Repository function:** `create_friend_request(db, current_user, payload.receiver_id)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `users` (SELECT), `friends` (SELECT duplicate check), `friend_requests` (SELECT duplicate check, INSERT), `notifications` (INSERT)
- **Step-by-step execution:**
  1. Prevents friending yourself (`400`), an existing friend (`409`), or someone who already has a pending request in either direction (`409`).
  2. Inserts a new `friend_requests` row (`status = 'pending'`) and a `notifications` row for the receiver, then commits.
- **Response:** HTTP `201 Created` returning `FriendRequestResponse`.
- **Frontend result:** Shows `"Friend request sent."`, refreshes `loadFriendsData()` (adds them under *Sent Requests*) and `refreshSearchIfActive()` (changes their search button to a `Requested` badge).

---

### 7. Accept / Accept Request Button (in Incoming Requests & Search Results)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`Accept Request` in Search Results, `Accept` in Incoming Requests)
- **Click handler:** `handleAcceptRequest(requestId)`
- **Frontend service function:** `acceptFriendRequest(requestId)` in `frontend/src/services/profile.js`
- **API endpoint:** `POST /api/friends/requests/{request_id}/accept`
- **Backend route & controller:** `accept_friend_request()` in `backend/app/controller/profile.py`
- **Repository function:** `respond_friend_request(db, request_id, current_user, accept=True)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `friend_requests` (SELECT, UPDATE), `friends` (SELECT, INSERT)
- **How duplicate friendships are prevented at the database level:**
  The `friends` table has `CheckConstraint("user_low_id < user_high_id")` and `UniqueConstraint("user_low_id", "user_high_id")`.
  `ordered_pair(user_a, user_b)` always puts the smaller ID first (`(min, max)`). So friendship between User 2 and User 5 is ALWAYS stored as `(2, 5)`, never both `(2, 5)` and `(5, 2)`!
- **Step-by-step execution:**
  1. Verifies `req.receiver_id == current_user.id` and `req.status == 'pending'`.
  2. Atomically sets `friend_requests.status = 'accepted'`, sets `responded_at`, and inserts `(low_id, high_id)` into `friends`, then commits.
- **Response:** HTTP `200 OK` returning `FriendRequestResponse`.
- **Frontend result:** Shows `"Friend request accepted!"` and reloads friends, analytics (updates your friends count!), and search results.

---

### 8. Reject Button (in Incoming Requests)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`Reject` button inside `incomingReqs.map(...)`)
- **Click handler:** `handleRejectRequest(req.id)`
- **Frontend service function:** `rejectFriendRequest(requestId)` in `frontend/src/services/profile.js`
- **API endpoint:** `POST /api/friends/requests/{request_id}/reject`
- **Backend route & controller:** `reject_friend_request()` in `backend/app/controller/profile.py`
- **Repository function:** `respond_friend_request(db, request_id, current_user, accept=False)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `friend_requests` (SELECT, UPDATE)
- **Step-by-step execution:** Verifies you are the receiver and status is `pending`, updates `status = 'rejected'` and `responded_at`, and commits without touching `friends`.
- **Response:** HTTP `200 OK`.
- **Frontend result:** Removes the request from Incoming Requests and shows `"Friend request declined."`.

---

### 9. Remove Button (in Your Friends List)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`Remove` button inside `friends.map(...)`)
- **Click handler:** `handleRemoveFriend(item.user.id, item.user.full_name)`
- **Frontend service function:** `removeFriend(friendUserId)` in `frontend/src/services/profile.js`
- **API endpoint:** `DELETE /api/friends/{friend_user_id}`
- **Backend route & controller:** `remove_friend()` in `backend/app/controller/profile.py`
- **Repository function:** `delete_friendship(db, current_user, friend_user_id)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `friends` (SELECT, DELETE)
- **Step-by-step execution:**
  1. Frontend asks for confirmation (`window.confirm`).
  2. Backend computes `low_id, high_id = ordered_pair(current_user.id, friend_user_id)`, finds the single friendship row, deletes it, and commits.
- **Response:** HTTP `204 No Content`.
- **Frontend result:** Removes the person from Your Friends and refreshes your friend count in Analytics.

---

### 10. Clicking a User Row (in Search Results, Incoming Requests, or Your Friends)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`<button className="friend-user friend-user--clickable">`)
- **Click handler:** `onClick={() => onViewProfile?.(personId)}` → `handleViewProfile(targetUserId)` in `frontend/src/App.jsx`
- **Step-by-step execution:** Sets `viewingUserId` in `App.jsx`, causing `AppRouter` to render `<PublicProfileView userId={viewingUserId} ... />` inside `<DashboardLayout>`.
- **Note:** Rows under *Sent Requests* (`outgoingReqs`) are currently display-only `<div>` elements (not clickable buttons), and there is no "Cancel Sent Friend Request" button implemented.

---

## Part 4: Public Profile View (`PublicProfileView`)

When you click any other user from **User Search**, **Friends List**, **Incoming Requests**, or **Team Member Lists** (on Teams or Workspace), `PublicProfileView` opens inside the dashboard shell.

### How Backend Visibility Enforcement Works (Step by Step)
On mount (or when you click Weekly/Monthly), `PublicProfileView` calls:
- **Frontend service:** `fetchPublicProfile(userId, range)` in `frontend/src/services/profile.js`
- **API endpoint:** `GET /api/users/{user_id}/profile?range=weekly` (or `monthly`)
- **Controller:** `get_public_profile()` in `backend/app/controller/profile.py`
- **Repository:** `build_public_profile(db, viewer, target_user_id, time_range)` in `backend/app/repo/profile_repo.py`
- **Database tables accessed:** `users`, `friends`, `friend_requests`, `team_members`, `teams` — and ONLY if at least one analytics section is visible: `work_submissions` and `messages`.

Inside `build_public_profile()`:
1. Checks if `viewer` and `target` are accepted friends (`friends` table) or have a pending `friend_requests` row.
2. Checks if `viewer` and `target` share at least one team (`team_members` joined with `teams`) and grabs one `shared_team` for the Message button.
3. For each of the 9 sections in `target.visibility_settings`, runs `can_view_section()`:
   ```python
   def can_view_section(mode, *, is_self, is_friend, shares_team) -> bool:
       if is_self: return True
       if mode == "everyone": return True
       if mode == "friends": return is_friend
       if mode == "team_members": return shares_team
       return False  # "only_me"
   ```
4. **Strict privacy guarantee:** For any section where `can_view_section()` returns `False`, the backend **never puts that data into `PublicProfileResponse`** — those JSON fields stay `null`. Even if someone inspects the Network tab in Chrome DevTools, hidden data is never sent over the wire.

---

### 11. `← Back` Button (Top-Left of Public Profile)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`PublicProfileView`, `<button onClick={onBack}>← Back</button>`)
- **Click handler:** `onBack` → `() => setViewingUserId(null)` in `frontend/src/App.jsx`
- **API endpoint:** None (frontend state only)
- **Frontend result:** Closes `PublicProfileView` and returns you immediately to whichever tab (`Teams`, `Workspace`, or `Profile`) you came from.

---

### 12. Friendship Action Buttons on Public Profile (`Add Friend`, `Accept Request`, `Reject Request`, `Remove Friend`)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`PublicProfileView`, inside `.public-profile-actions`)
- **Click handler:** All four go through the helper `runFriendAction(actionFn, successMsg)` inside `PublicProfileView`.
- **API endpoints called:**
  - **Add Friend** → `POST /api/friends/requests`
  - **Accept Request** → `POST /api/friends/requests/{pending_request_id}/accept`
  - **Reject Request** → `POST /api/friends/requests/{pending_request_id}/reject`
  - **Remove Friend** (after `window.confirm`) → `DELETE /api/friends/{profile.id}`
- **What happens immediately after the action succeeds:**
  `runFriendAction` calls `await reloadProfile(range)` (`GET /api/users/{user_id}/profile?range=...`).
  **Why that's awesome:** The instant you accept a friend request (or remove a friend), the backend re-evaluates `Friends`-only visibility rules and immediately unlocks (or hides) those sections on screen!

---

### 13. Message (`<Team Name>`) Button (on Public Profile)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`PublicProfileView`, shown ONLY when `profile.shares_team && profile.shared_team_id`)
- **Click handler:** `onClick={() => onOpenWorkspace?.(profile.shared_team_id)}` → `handleOpenWorkspace(teamId)` in `frontend/src/App.jsx`
- **API endpoint:** None on click itself (switches to WorkspacePage, which loads that shared team's chat).
- **Important note:** TeamFlow currently supports messaging inside **shared team workspaces** (`messages` table belongs to `team_id`). **1-on-1 private direct messaging outside a shared team is not implemented**, which is why the Message button only appears when you and that user share a team.

---

### 14. Weekly / Monthly Toggle Pills (on Public Profile Productivity Trend)
- **Frontend location:** `frontend/src/pages/Profile/ProfilePage.jsx` (`PublicProfileView`, shown only when `vis.productivity_trends` is `true`)
- **Click handlers:** `onClick={() => setRange('weekly')}` and `onClick={() => setRange('monthly')}`
- **API endpoint triggered:** `GET /api/users/{user_id}/profile?range=weekly` or `monthly`
- **Backend controller → repo:** `controller/profile.py:get_public_profile` → `repo/profile_repo.py:build_public_profile` → `compute_user_analytics`
- **Frontend result:** Re-fetches and redraws the user's Productivity Trend chart for the selected range.

---

## Quick Reference Map for `profiles.md`

| UI Element | Frontend File & Handler | API Endpoint | Backend Controller → Repo |
| --- | --- | --- | --- |
| Weekly / Monthly (Own Profile) | `ProfilePage.jsx:setAnalyticsRange` | `GET /api/analytics/me?range=...` | `profile.get_my_analytics` → `profile_repo.compute_user_analytics` |
| Change / Delete Photo (Cloudinary Replace) | `ProfilePage.jsx:handleAvatarChange` | `POST` & `DELETE /api/users/me/avatar` | `profile.upload_avatar` / `delete_avatar` → `auth_repo.upload_image_asset` / `delete_image_asset` |
| Save Profile | `ProfilePage.jsx:handleSaveProfile` | `PATCH /api/users/me` | `profile.update_my_profile` |
| Save Visibility | `ProfilePage.jsx:handleSaveVisibility` | `PATCH /api/users/me/visibility` | `profile.update_my_visibility` |
| Upload / Delete Background Image (Cloudinary Replace) | `ProfilePage.jsx:handleBackgroundUpload` | `POST` & `DELETE /api/users/me/appearance/background` | `profile.upload_background_image` / `delete_background_image` → `auth_repo.upload_image_asset` / `delete_image_asset` |
| Save Style / Reset Default | `ProfilePage.jsx:handleSaveAppearance` / `handleResetAppearance` | `PATCH /api/users/me/appearance` | `profile.update_my_appearance` |
| Notification Preferences | `ProfilePage.jsx:handleSaveNotificationPrefs` | `GET` & `PATCH /api/users/me/notifications/settings` | `profile.get_my_notification_settings` / `update_my_notification_settings` |
| Search Users | `ProfilePage.jsx:handleSearchUsers` | `GET /api/users/search?q=...` | `profile.search_users` → `profile_repo.search_registered_users` |
| Add Friend | `ProfilePage.jsx:handleSendFriendRequest` | `POST /api/friends/requests` | `profile.send_friend_request` → `profile_repo.create_friend_request` |
| Accept Request | `ProfilePage.jsx:handleAcceptRequest` | `POST /api/friends/requests/{id}/accept` | `profile.accept_friend_request` → `profile_repo.respond_friend_request` |
| Reject Request | `ProfilePage.jsx:handleRejectRequest` | `POST /api/friends/requests/{id}/reject` | `profile.reject_friend_request` → `profile_repo.respond_friend_request` |
| Remove Friend | `ProfilePage.jsx:handleRemoveFriend` | `DELETE /api/friends/{uid}` | `profile.remove_friend` → `profile_repo.delete_friendship` |
| Open Public Profile | `App.jsx:handleViewProfile` → `PublicProfileView` | `GET /api/users/{uid}/profile?range=...` | `profile.get_public_profile` → `profile_repo.build_public_profile` |
| `← Back` Button | `App.jsx:setViewingUserId(null)` | *(Frontend only)* | — |
| Message (`<Team>`) Button | `App.jsx:handleOpenWorkspace` | *(Opens shared team Workspace)* | — |
| Weekly / Monthly (Public Profile) | `PublicProfileView:setRange` | `GET /api/users/{uid}/profile?range=...` | `profile.get_public_profile` → `profile_repo.build_public_profile` |
