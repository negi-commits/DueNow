@echo off
cd /d "%~dp0"
where py >nul 2>nul || (echo Python 3.10+ required. & pause & exit /b 1)
if not exist .venv py -m venv .venv
call .venv\Scripts\activate.bat
py -m pip install -q --upgrade pip
py -m pip install -q -r requirements.txt
if not exist .env copy .env.example .env >nul
if "%PORT%"=="" set PORT=8000
echo.
echo   Operations Tracker -^> http://localhost:%PORT%
echo.
py -m uvicorn app.main:app --host 0.0.0.0 --port %PORT%
