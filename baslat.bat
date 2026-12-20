@echo off
REM LojiMind Foto - Windows icin yerel sunucuyu baslatir (cift tiklayin)
cd /d "%~dp0"
set PORT=8080

where py >nul 2>nul
if %errorlevel%==0 (
  echo Python ^(py^) ile baslatiliyor: http://localhost:%PORT%
  start "" http://localhost:%PORT%
  py -m http.server %PORT%
  goto :eof
)

where node >nul 2>nul
if %errorlevel%==0 (
  echo Node.js ile baslatiliyor: http://localhost:%PORT%
  start "" http://localhost:%PORT%
  npx --yes serve -l %PORT% .
  goto :eof
)

python --version >nul 2>nul
if %errorlevel%==0 (
  echo Python ile baslatiliyor: http://localhost:%PORT%
  start "" http://localhost:%PORT%
  python -m http.server %PORT%
  goto :eof
)

echo.
echo Python veya Node.js bulunamadi.
echo Python'u https://www.python.org/downloads/ adresinden kurun
echo ve kurulumda "Add python.exe to PATH" kutusunu isaretleyin.
echo Ardindan bu dosyaya tekrar cift tiklayin.
echo.
pause
