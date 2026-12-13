# TeamFlow Backend (FastAPI + SQLAlchemy + MySQL)

## Environment Setup

1. Copy `.env.example` to `.env` and fill in your local MySQL credentials (`DB_USER`, `DB_PASSWORD`, `DB_NAME=teamflow`).
2. Ensure the MySQL database exists:
   ```sql
   CREATE DATABASE IF NOT EXISTS teamflow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
3. Run Alembic migrations:
   ```powershell
   cd backend
   .\.venv\Scripts\alembic.exe upgrade head
   ```
4. Start the development API server:
   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
   ```
5. Run automated tests:
   ```powershell
   .\.venv\Scripts\python.exe -m pytest -v
   ```
