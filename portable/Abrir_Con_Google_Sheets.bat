@echo off
setlocal EnableExtensions
title OpsFlow 360 - Logistics & EWM Control Tower (Portable)

set "PORT=4173"
set "TARGET=OpsFlow_360_Portable.html"
set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"

rem pushd monta automaticamente rutas de red UNC (\\servidor\carpeta) a una unidad temporal
set "USED_PUSHD=0"
pushd "%SCRIPT_DIR%" >nul 2>&1
if not errorlevel 1 (
  set "USED_PUSHD=1"
  set "SERVE_DIR=%CD%"
) else (
  set "SERVE_DIR=%SCRIPT_DIR%"
)

if not exist "%SERVE_DIR%\%TARGET%" (
  echo [ERROR] No se encontro %TARGET% en esta carpeta:
  echo         %SCRIPT_DIR%
  echo Ejecuta empaquetar_portable.bat o copia el archivo HTML portable aqui.
  if "%USED_PUSHD%"=="1" popd
  pause
  exit /b 1
)

echo ====================================================================
echo   OPSFLOW 360 - LOGISTICS & EWM CONTROL TOWER
echo   Modo Portable Local (http://localhost:%PORT%/%TARGET%)
echo   Carpeta: %SCRIPT_DIR%
echo   Mantiene activa la sincronizacion con Google Sheets y Excel .xlsx
echo ====================================================================
echo.
echo Iniciando servidor local... (Deja esta ventana abierta mientras trabajas)

set "OPSFLOW_DIR=%SERVE_DIR%"
set "OPSFLOW_TARGET=%TARGET%"
set "OPSFLOW_PORT=%PORT%"

if "%USED_PUSHD%"=="1" (
  python -c "import sys, http.server; sys.exit(0 if sys.version_info >= (3, 0) else 1)" >nul 2>&1
  if not errorlevel 1 (
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process 'http://localhost:%PORT%/%TARGET%'"
    python -m http.server %PORT% --bind 127.0.0.1
    goto :cleanup
  )

  py -3 -c "import http.server" >nul 2>&1
  if not errorlevel 1 (
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process 'http://localhost:%PORT%/%TARGET%'"
    py -3 -m http.server %PORT% --bind 127.0.0.1
    goto :cleanup
  )
)

echo [INFO] Iniciando servidor liviano con PowerShell nativo de Windows...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $port = $env:OPSFLOW_PORT; $root = $env:OPSFLOW_DIR; $target = $env:OPSFLOW_TARGET; $url = 'http://localhost:' + $port + '/' + $target; $listener = New-Object System.Net.HttpListener; $listener.Prefixes.Add('http://localhost:' + $port + '/'); $listener.Start(); Write-Host ('Servidor activo en ' + $url + ' (Ctrl+C para cerrar)'); Start-Process $url; try { while ($listener.IsListening) { $ctx = $listener.GetContext(); $reqPath = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/')); if ([string]::IsNullOrEmpty($reqPath)) { $reqPath = $target }; $full = Join-Path $root $reqPath; if (Test-Path -LiteralPath $full -PathType Leaf) { $bytes = [System.IO.File]::ReadAllBytes($full); $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant(); $ct = switch ($ext) { '.html' { 'text/html; charset=utf-8' } '.js' { 'application/javascript; charset=utf-8' } '.css' { 'text/css; charset=utf-8' } '.json' { 'application/json; charset=utf-8' } '.zip' { 'application/zip' } default { 'application/octet-stream' } }; $ctx.Response.ContentType = $ct; $ctx.Response.ContentLength64 = $bytes.Length; $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length); } else { $ctx.Response.StatusCode = 404; }; $ctx.Response.Close(); } } finally { $listener.Stop(); $listener.Close(); }"

if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo iniciar el servidor local en el puerto %PORT%.
  echo         Verifica que no haya otra ventana de OpsFlow 360 abierta.
  pause
)

:cleanup
if "%USED_PUSHD%"=="1" popd
endlocal
