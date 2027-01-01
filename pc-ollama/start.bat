@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (
  echo Nainstaluj Node.js 22 z https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instaluji knihovny. Poprvé to chvili trva.
  call npm install
  if errorlevel 1 (
    echo npm install selhal.
    pause
    exit /b 1
  )
)
where ollama >nul 2>&1 && (
  echo Kontroluji model llama3.1:8b
  start "Ollama" /MIN ollama serve
  ollama pull llama3.1:8b
)
where cloudflared >nul 2>&1 && (
  echo Spoustim tunel. Adresu https zkopiruj a na konec pridej /?k= a kod z okna nize.
  start "Tunel" cloudflared tunnel --url http://localhost:3000
)
node server.js
pause
