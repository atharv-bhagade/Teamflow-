# TeamFlow — Software Requirements Specification (SRS)

## 1. Project Overview

### 1.1 Introduction

TeamFlow is a full-stack project management and team collaboration application built using React, FastAPI, and PostgreSQL.

It provides a centralized platform where users can create projects, build teams, assign tasks, track progress, and collaborate efficiently.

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

### 2.5 Task Management Module

- FR-23: Authorized project members shall be able to create tasks according to their permissions.
- FR-24: Tasks shall contain a title, description, priority, status, and deadline.
- FR-25: Authorized users shall be able to assign tasks to project members.
- FR-26: Users shall be able to view tasks assigned to them.
- FR-27: Assigned members shall be able to update task status.
- FR-28: Tasks shall support the following workflow:
  - To Do
  - In Progress
  - Review
  - Completed
- FR-29: Authorized users shall be able to edit and delete tasks.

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