@echo off
rem Starts the DocuChain API on http://127.0.0.1:8000/
rem Requires MySQL to be running (double-click C:\mysql\start-mysql.bat first).
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Virtual environment missing. Run:  python -m venv .venv
  pause
  exit /b 1
)

echo Open http://127.0.0.1:8000/api/health  and  http://127.0.0.1:8000/admin/
".venv\Scripts\python.exe" manage.py runserver 127.0.0.1:8000
pause
