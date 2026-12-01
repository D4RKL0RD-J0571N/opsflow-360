@echo off
setlocal EnableExtensions
title Empaquetar OpsFlow 360 (Release & Portable)

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
pushd "%SCRIPT_DIR%" >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se pudo acceder a la carpeta del proyecto: %SCRIPT_DIR%
  pause
  exit /b 1
)

echo Generando paquete de distribucion y release...
call npm run package:release
if errorlevel 1 (
  echo [ERROR] Fallo el empaquetado de release.
  popd
  pause
  exit /b 1
)

echo.
echo Artefactos generados en la carpeta release\:
dir /b release
popd
pause
endlocal
