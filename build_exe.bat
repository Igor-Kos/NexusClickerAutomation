@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run install.bat first.
  exit /b 1
)
".venv\Scripts\python.exe" -m pip install -r requirements-build.txt
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean --onefile --windowed --name VortexQueueCompanion --add-data "extension;extension" --hidden-import pywinauto --hidden-import comtypes --hidden-import win32com.client --hidden-import win32timezone app.py
if errorlevel 1 exit /b 1
echo.
echo Build complete: dist\VortexQueueCompanion.exe
echo For a release, see the files described in README.md.
