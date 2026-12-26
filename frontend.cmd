@echo off
setlocal
cd /d "%~dp0frontend"
if not exist "node_modules\.bin\vite.cmd" (
  echo Run .\setup.cmd from the project root first.
  exit /b 1
)
npm.cmd run dev -- --host localhost --port 5173 --strictPort
