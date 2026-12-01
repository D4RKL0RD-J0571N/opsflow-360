import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  FileSpreadsheet,
  GitMerge,
  HardDriveDownload,
  Laptop,
  LogOut,
  RotateCcw,
  Terminal,
  Upload,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ContainerRecord, HygieneIssue } from '../types/operations';
import { PWAInstallButton } from './PWAInstallButton';
import {
  downloadVerifiedPortableHtml,
  downloadVerifiedPortableZip,
} from '../lib/portableDownload';
import { firebaseConfig } from '../lib/firebaseConfig';

interface HygieneAndSyncViewProps {
  containers: ContainerRecord[];
  hygieneIssues: HygieneIssue[];
  onMergeDuplicateGroup: (containerIds: string[]) => void;
  onApplyHygieneFix: (issue: HygieneIssue) => void;
  onImportExcelFile: (file: File) => Promise<void>;
  onExportExcel: () => void;
  onExportJsonBackup: () => void;
  onImportJsonBackup: (file: File) => Promise<void>;
  onResetToSeed: () => void;
  // Google Sheets props
  googleUser: User | null;
  sheetsConnected: boolean;
  isAuthLoading: boolean;
  isSyncLoading: boolean;
  spreadsheetId: string;
  onSpreadsheetIdChange: (val: string) => void;
  lastSyncedLabel: string | null;
  hasUnsyncedChanges: boolean;
  syncError: string | null;
  onGoogleLogin: () => void;
  onGoogleLogout: () => void;
  onPullFromSheets: () => void;
  onRequestPushToSheets: () => void;
}

export const HygieneAndSyncView: React.FC<HygieneAndSyncViewProps> = ({
  containers,
  hygieneIssues,
  onMergeDuplicateGroup,
  onApplyHygieneFix,
  onImportExcelFile,
  onExportExcel,
  onExportJsonBackup,
  onImportJsonBackup,
  onResetToSeed,
  googleUser,
  sheetsConnected,
  isAuthLoading,
  isSyncLoading,
  spreadsheetId,
  onSpreadsheetIdChange,
  lastSyncedLabel,
  hasUnsyncedChanges,
  syncError,
  onGoogleLogin,
  onGoogleLogout,
  onPullFromSheets,
  onRequestPushToSheets,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [portableBusy, setPortableBusy] = useState<'zip' | 'html' | null>(null);
  const [portableFeedback, setPortableFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const isFileProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  const handleDownloadPortableZip = async () => {
    setPortableBusy('zip');
    setPortableFeedback(null);
    try {
      await downloadVerifiedPortableZip();
      setPortableFeedback({
        type: 'ok',
        text: 'Paquete ZIP verificado (PK) descargado correctamente.',
      });
    } catch (err) {
      setPortableFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo descargar el paquete ZIP.',
      });
    } finally {
      setPortableBusy(null);
    }
  };

  const handleDownloadPortableHtml = async () => {
    setPortableBusy('html');
    setPortableFeedback(null);
    try {
      await downloadVerifiedPortableHtml();
      setPortableFeedback({
        type: 'ok',
        text: 'Archivo portable (.html) verificado y descargado.',
      });
    } catch (err) {
      setPortableFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo descargar el archivo HTML.',
      });
    } finally {
      setPortableBusy(null);
    }
  };

  const handleJsonChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportJsonBackup(file);
      setImportFeedback(`Respaldo JSON "${file.name}" restaurado correctamente.`);
    } catch (err) {
      setImportFeedback(
        err instanceof Error ? err.message : 'No se pudo leer el respaldo JSON.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadWindowsLauncher = () => {
    const batContent = [
      '@echo off',
      'setlocal EnableExtensions',
      'title OpsFlow 360 - Control Diario de Operaciones (Portable)',
      'set "PORT=4173"',
      'set "TARGET=OpsFlow_360_Portable.html"',
      'set "SCRIPT_DIR=%~dp0"',
      'if "%SCRIPT_DIR:~-1%"=="\\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"',
      'set "USED_PUSHD=0"',
      'pushd "%SCRIPT_DIR%" >nul 2>&1',
      'if not errorlevel 1 ( set "USED_PUSHD=1" & set "SERVE_DIR=%CD%" ) else ( set "SERVE_DIR=%SCRIPT_DIR%" )',
      'if not exist "%SERVE_DIR%\\%TARGET%" (',
      '  echo [ERROR] No se encontro %TARGET% en esta carpeta: %SCRIPT_DIR%',
      '  if "%USED_PUSHD%"=="1" popd',
      '  pause',
      '  exit /b 1',
      ')',
      'set "OPSFLOW_DIR=%SERVE_DIR%"',
      'set "OPSFLOW_TARGET=%TARGET%"',
      'set "OPSFLOW_PORT=%PORT%"',
      'echo Abriendo OpsFlow 360 en http://localhost:%PORT%/%TARGET% ...',
      'if "%USED_PUSHD%"=="1" (',
      '  python -c "import sys, http.server; sys.exit(0 if sys.version_info >= (3, 0) else 1)" >nul 2>&1',
      '  if not errorlevel 1 ( start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process \'http://localhost:%PORT%/%TARGET%\'" & python -m http.server %PORT% --bind 127.0.0.1 & goto :cleanup )',
      '  py -3 -c "import http.server" >nul 2>&1',
      '  if not errorlevel 1 ( start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process \'http://localhost:%PORT%/%TARGET%\'" & py -3 -m http.server %PORT% --bind 127.0.0.1 & goto :cleanup )',
      ')',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = \'Stop\'; $port = $env:OPSFLOW_PORT; $root = $env:OPSFLOW_DIR; $target = $env:OPSFLOW_TARGET; $url = \'http://localhost:\' + $port + \'/\' + $target; $l = New-Object System.Net.HttpListener; $l.Prefixes.Add(\'http://localhost:\' + $port + \'/\'); $l.Start(); Write-Host (\'Servidor activo en \' + $url + \' (Ctrl+C para cerrar)\'); Start-Process $url; try { while ($l.IsListening) { $c = $l.GetContext(); $p = [System.Uri]::UnescapeDataString($c.Request.Url.AbsolutePath.TrimStart(\'/\')); if (-not $p) { $p = $target }; $f = Join-Path $root $p; if (Test-Path -LiteralPath $f -PathType Leaf) { $b = [System.IO.File]::ReadAllBytes($f); $c.Response.ContentType = \'text/html; charset=utf-8\'; $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b,0,$b.Length) } else { $c.Response.StatusCode = 404 }; $c.Response.Close() } } finally { $l.Stop(); $l.Close() }"',
      ':cleanup',
      'if "%USED_PUSHD%"=="1" popd',
      'endlocal',
    ].join('\r\n');
    const blob = new Blob([batContent], { type: 'application/x-bat;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Abrir_Con_Google_Sheets.bat';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportBusy(true);
    setImportFeedback(null);
    try {
      await onImportExcelFile(file);
      setImportFeedback(`Archivo "${file.name}" importado correctamente.`);
    } catch (err) {
      setImportFeedback(
        err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.'
      );
    } finally {
      setImportBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Higiene de datos, Google Sheets y Excel
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Auditoría automática de duplicados y conflictos, sincronización bidireccional con tu hoja de Google Sheets y exportación `.xlsx` mejorada.
        </p>
      </div>

      {/* 1. Data Hygiene Monitor */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Monitor de higiene de datos
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Detecta filas duplicadas, contradicciones entre observaciones y etapas, y bloqueos obsoletos en Mov 641.
            </p>
          </div>
          <span
            className={`font-mono text-xs font-semibold tabular-nums ${
              hygieneIssues.length === 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {hygieneIssues.length === 0
              ? 'Bitácora limpia (0 hallazgos)'
              : `${hygieneIssues.length} hallazgos activos`}
          </span>
        </div>

        {hygieneIssues.length === 0 ? (
          <div className="flex items-center gap-3 px-6 py-8 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>
              Sin duplicados, sin conflictos de estado y sin contenedores cerrados bloqueados para despacho.
            </span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {hygieneIssues.map((issue) => {
              const isDup = issue.type === 'DUPLICATE_ID';
              const dupRows = isDup
                ? containers.filter((c) => issue.containerIds.includes(c.id))
                : [];

              return (
                <div
                  key={issue.id}
                  className="flex flex-col justify-between gap-4 px-6 py-4 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          issue.severity === 'critical'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      />
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {issue.title}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          issue.severity === 'critical'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {issue.severity === 'critical' ? 'Crítico' : 'Preventivo'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {issue.description}
                    </p>
                    {isDup && dupRows.length >= 2 && (
                      <div className="mt-2 grid grid-cols-1 gap-2 pt-1 text-[11px] font-mono text-slate-600 dark:text-slate-400 sm:grid-cols-2">
                        {dupRows.map((r) => (
                          <div
                            key={r.id}
                            className="rounded border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60"
                          >
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              Fila #{r.numero} · {r.fechaAct}
                            </div>
                            <div className="truncate">PO: {r.po}</div>
                            <div>
                              41: {r.pedidoNac} · 18: {r.entregaVl31n} · HU: {r.hu}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    {isDup ? (
                      <button
                        type="button"
                        onClick={() => onMergeDuplicateGroup(issue.containerIds)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        <span>{issue.suggestedActionLabel}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onApplyHygieneFix(issue)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <span>{issue.suggestedActionLabel}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Two-column Persistence & Sync: Google Sheets (Option D) + Upgraded Excel IO */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        {/* Live Google Sheets 2-Way Sync */}
        <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Sincronización con Google Sheets
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Conecta tu hoja en vivo para leer o guardar cambios con confirmación explícita antes de escribir.
                </p>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  sheetsConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {sheetsConnected ? 'Sesión activa' : 'Desconectado'}
              </span>
            </div>

            <label className="block text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                ID o URL de Google Sheets
              </span>
              <input
                type="text"
                value={spreadsheetId}
                onChange={(e) => onSpreadsheetIdChange(e.target.value)}
                placeholder="Pega el enlace o ID de tu Google Sheet"
                className="mt-1.5 h-9 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
              />
            </label>

            {syncError && (
              <div className="space-y-1.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <div>{syncError}</div>
                {(syncError.includes('unauthorized-domain') ||
                  syncError.includes('no autorizado en Firebase')) && (
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-semibold underline hover:text-red-900 dark:hover:text-red-200"
                  >
                    Abrir Authorized domains en Firebase Console →
                  </a>
                )}
              </div>
            )}

            {lastSyncedLabel && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Última sincronización: <strong className="text-slate-800 dark:text-slate-200">{lastSyncedLabel}</strong>
                {hasUnsyncedChanges && (
                  <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">
                    · Hay cambios locales pendientes de guardar
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
            {isFileProtocol ? (
              <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                Estás ejecutando el archivo portable directamente vía <span className="font-mono">file://</span> (modo 100% offline). El panel, asistente y exportación Excel funcionan completos; para activar <strong>Sign in with Google</strong>, ábrelo con <span className="font-mono">Abrir_Con_Google_Sheets.bat</span> o instala la App PWA.
              </div>
            ) : !sheetsConnected ? (
              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={onGoogleLogin}
                  disabled={isAuthLoading}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block', width: '18px', height: '18px' }}
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isAuthLoading ? 'Conectando...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  El token se mantiene solo en memoria.
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Conectado como{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {googleUser?.email || 'Usuario Google'}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Desconectar</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onPullFromSheets}
                    disabled={isSyncLoading}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    <span>{isSyncLoading ? 'Sincronizando...' : 'Importar desde Google Sheets'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onRequestPushToSheets}
                    disabled={isSyncLoading}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>Guardar cambios en Google Sheets</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Upgraded Excel (.xlsx) Import / Export */}
        <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Libro Excel mejorado (.xlsx)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Importa cualquier copia local de tu bitácora o descarga un `.xlsx` reconstruido con 3 pestañas y fórmulas dinámicas sin límite en fila 32.
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            </div>

            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
              <li>
                · Pestaña <strong className="text-slate-800 dark:text-slate-200">Dashboard</strong>: fórmulas `COUNTIF` / `COUNTA` ajustadas dinámicamente hasta la última fila ({Math.max(6, 5 + containers.length)}).
              </li>
              <li>
                · Pestaña <strong className="text-slate-800 dark:text-slate-200">Maestro Contenedores</strong>: fórmulas vivas de Estado Maestro, Notificación SAP y columna de días de envejecimiento.
              </li>
              <li>
                · Pestaña <strong className="text-slate-800 dark:text-slate-200">Catalogos</strong>: listas oficiales intactas y matrículas HU preservadas como texto (sin notación científica).
              </li>
            </ul>

            {importFeedback && (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
                {importFeedback}
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar Excel (.xlsx)</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={importBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{importBusy ? 'Importando...' : 'Importar .xlsx / .csv'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onResetToSeed}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              title="Restaurar las 26 filas originales del archivo"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar base inicial</span>
            </button>
          </div>
        </section>
      </div>

      {/* 3. Portable Execution & Packaging Section */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Ejecución portable e instalación sin Node.js
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Lleva esta herramienta en una llave USB, carpeta de red o instalada en el escritorio de Windows como aplicación independiente.
            </p>
          </div>
          <PWAInstallButton />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Mode 1: Single HTML File */}
          <div className="flex flex-col justify-between rounded-md border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <HardDriveDownload className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                <span>1. Archivo único portable (.html)</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Toda la aplicación compilada en un solo archivo HTML. Haz doble clic en Chrome o Edge en cualquier PC sin instalar nada.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {isFileProtocol ? (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Ya estás ejecutando el archivo portable.
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={portableBusy !== null}
                    onClick={() => {
                      void handleDownloadPortableZip();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {portableBusy === 'zip'
                        ? 'Verificando ZIP...'
                        : 'Descargar Paquete (.zip)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={portableBusy !== null}
                    onClick={() => {
                      void handleDownloadPortableHtml();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <span>
                      {portableBusy === 'html' ? 'Descargando...' : 'Solo .html'}
                    </span>
                  </button>
                </>
              )}
            </div>
            {portableFeedback && (
              <p
                className={`mt-2 text-[11px] leading-snug ${
                  portableFeedback.type === 'err'
                    ? 'font-medium text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {portableFeedback.text}
              </p>
            )}
          </div>

          {/* Mode 2: Windows Zero-Node Launcher */}
          <div className="flex flex-col justify-between rounded-md border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Terminal className="h-4 w-4 text-slate-700 dark:text-slate-300" />
                <span>2. Lanzador Windows (.bat)</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Guárdalo junto al archivo HTML para abrirlo en <span className="font-mono">localhost</span> usando PowerShell integrado (habilita Google Sheets sin Node.js).
              </p>
            </div>
            <div className="mt-4">
              <button
                type="button"
                onClick={handleDownloadWindowsLauncher}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar Lanzador (.bat)</span>
              </button>
            </div>
          </div>

          {/* Mode 3: Full JSON Snapshot Transfer */}
          <div className="flex flex-col justify-between rounded-md border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Laptop className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <span>3. Respaldo portable (.json)</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Exporta o restaura tu bitácora completa incluyendo el historial de auditoría y estado de notificaciones al cambiar de PC.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportJsonBackup}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar .json</span>
              </button>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json"
                onChange={handleJsonChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Restaurar .json</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
