import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  TableProperties,
  MessageSquareText,
  ShieldCheck,
  Download,
  Moon,
  Sun,
  Cloud,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { ActiveView } from '../types/operations';
import { PWAInstallButton } from './PWAInstallButton';

export type SidebarMode = 'expanded' | 'compact' | 'hidden';

export const SIDEBAR_DEFAULT_WIDTH = 248;
export const SIDEBAR_MIN_WIDTH = 196;
export const SIDEBAR_MAX_WIDTH = 360;
export const SIDEBAR_COMPACT_WIDTH = 68;

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  totalContainers: number;
  pendingNotifications: number;
  hygieneCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
  onExportExcel: () => void;
  sheetsConnected: boolean;
  sheetsUserEmail?: string | null;
  hasUnsyncedChanges: boolean;
  onOpenSyncView: () => void;
  mode: SidebarMode;
  width: number;
  onChangeMode: (mode: SidebarMode) => void;
  onChangeWidth: (width: number) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  totalContainers,
  pendingNotifications,
  hygieneCount,
  isDark,
  onToggleTheme,
  onExportExcel,
  sheetsConnected,
  sheetsUserEmail,
  hasUnsyncedChanges,
  onOpenSyncView,
  mode,
  width,
  onChangeMode,
  onChangeWidth,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(true);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const dragStartRef = useRef<{
    startX: number;
    moved: boolean;
    startedHidden: boolean;
  } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      const state = dragStartRef.current;
      if (!state) return;
      if (Math.abs(e.clientX - state.startX) > 4) {
        state.moved = true;
      }

      const x = e.clientX;
      if (x < 40) {
        onChangeMode('hidden');
      } else if (x < 148) {
        onChangeMode('compact');
      } else {
        const clamped = Math.min(
          SIDEBAR_MAX_WIDTH,
          Math.max(SIDEBAR_MIN_WIDTH, Math.round(x))
        );
        onChangeMode('expanded');
        onChangeWidth(clamped);
      }
    };

    const handlePointerUp = () => {
      const state = dragStartRef.current;
      setIsDragging(false);
      dragStartRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      // If user clicked the collapsed left-edge rail without dragging, restore sidebar
      if (state && state.startedHidden && !state.moved) {
        onChangeMode('expanded');
      }
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDragging, onChangeMode, onChangeWidth]);

  const startResizeDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    startedHidden: boolean
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragStartRef.current = {
      startX: e.clientX,
      moved: false,
      startedHidden,
    };
    setIsDragging(true);
  };

  const handleResizeDoubleClick = () => {
    if (mode === 'expanded' && Math.abs(width - SIDEBAR_DEFAULT_WIDTH) < 12) {
      onChangeMode('compact');
    } else {
      onChangeMode('expanded');
      onChangeWidth(SIDEBAR_DEFAULT_WIDTH);
    }
  };

  const handleSeparatorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (mode === 'hidden') {
        onChangeMode('compact');
      } else if (mode === 'compact') {
        onChangeMode('expanded');
        onChangeWidth(SIDEBAR_DEFAULT_WIDTH);
      } else {
        onChangeWidth(Math.min(SIDEBAR_MAX_WIDTH, width + 16));
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (mode === 'expanded') {
        if (width <= SIDEBAR_MIN_WIDTH) {
          onChangeMode('compact');
        } else {
          onChangeWidth(Math.max(SIDEBAR_MIN_WIDTH, width - 16));
        }
      } else if (mode === 'compact') {
        onChangeMode('hidden');
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleResizeDoubleClick();
    }
  };

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.FC<{ className?: string }>;
    counter?: number;
    counterTone?: 'alert' | 'muted';
  }> = [
    {
      id: 'dashboard',
      label: 'Panel Maestro',
      icon: LayoutDashboard,
    },
    {
      id: 'bitacora',
      label: 'Bitácora Contenedores',
      icon: TableProperties,
      counter: totalContainers,
      counterTone: 'muted',
    },
    {
      id: 'notificaciones',
      label: 'Notificaciones SAP',
      icon: MessageSquareText,
      counter: pendingNotifications,
      counterTone: pendingNotifications > 0 ? 'alert' : 'muted',
    },
    {
      id: 'higiene',
      label: 'Higiene y Excel',
      icon: ShieldCheck,
      counter: hygieneCount,
      counterTone: hygieneCount > 0 ? 'alert' : 'muted',
    },
  ];

  const isCompactDesktop = isDesktop && mode === 'compact';
  const isHiddenDesktop = isDesktop && mode === 'hidden';
  const desktopWidthPx =
    mode === 'hidden'
      ? 0
      : mode === 'compact'
        ? SIDEBAR_COMPACT_WIDTH
        : width;

  return (
    <>
      <aside
        style={isDesktop ? { width: `${desktopWidthPx}px` } : undefined}
        aria-hidden={isHiddenDesktop || undefined}
        className={`relative flex w-full shrink-0 flex-col border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:h-full lg:border-b-0 ${
          isHiddenDesktop
            ? 'lg:overflow-hidden lg:border-r-0 lg:pointer-events-none'
            : 'lg:border-r'
        } ${
          isDragging
            ? 'transition-none'
            : 'lg:transition-[width] lg:duration-150 lg:ease-out'
        }`}
      >
        {/* Brand header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-slate-200 dark:border-slate-800 ${
            isCompactDesktop
              ? 'justify-center px-2'
              : 'justify-between gap-2 px-4'
          }`}
        >
          {isCompactDesktop ? (
            <button
              type="button"
              onClick={() => onChangeMode('expanded')}
              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Expandir menú lateral"
              title="Expandir pestañas"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <div className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                  OpsFlow 360
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Control Tower · 3-Way SAP
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                  title={isDark ? 'Modo claro' : 'Modo oscuro'}
                >
                  {isDark ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('compact')}
                  className="hidden h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:flex"
                  aria-label="Contraer pestañas a iconos"
                  title="Contraer a barra de iconos"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen((v) => !v)}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:hidden"
                  aria-label={mobileNavOpen ? 'Ocultar pestañas' : 'Mostrar pestañas'}
                  title={mobileNavOpen ? 'Ocultar pestañas' : 'Mostrar pestañas'}
                >
                  {mobileNavOpen ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Primary navigation */}
        <nav
          className={`${
            mobileNavOpen ? 'flex' : 'hidden lg:flex'
          } flex-row gap-1 overflow-x-auto px-2.5 py-2.5 lg:flex-1 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden ${
            isCompactDesktop ? 'lg:items-center lg:px-2' : 'lg:px-3 lg:py-3'
          }`}
          aria-label="Navegación principal"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;

            if (isCompactDesktop) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  title={
                    typeof item.counter === 'number' && item.counter > 0
                      ? `${item.label} (${item.counter})`
                      : item.label
                  }
                  aria-label={item.label}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {typeof item.counter === 'number' && item.counter > 0 && (
                    <span
                      className={`pointer-events-none absolute right-1 top-1 font-mono text-[9px] leading-none tabular-nums ${
                        item.counterTone === 'alert'
                          ? 'font-bold text-amber-700 dark:text-amber-300'
                          : 'font-medium text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.counter}
                    </span>
                  )}
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                title={item.label}
                className={`flex min-w-0 items-center justify-between gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 lg:w-full ${
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.counter === 'number' && item.counter > 0 && (
                  <span
                    className={`shrink-0 font-mono text-xs tabular-nums ${
                      item.counterTone === 'alert'
                        ? 'font-semibold text-amber-700 dark:text-amber-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.counter}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Real Storage / Sync & Export Footer */}
        {isCompactDesktop ? (
          <div className="hidden flex-col items-center gap-2 border-t border-slate-200 px-2 py-3 dark:border-slate-800 lg:flex">
            <button
              type="button"
              onClick={onOpenSyncView}
              title={
                sheetsConnected
                  ? `Google Sheets conectado (${sheetsUserEmail || 'activo'})${hasUnsyncedChanges ? ' · Cambios sin subir' : ''}`
                  : 'Conectar Google Sheets en Higiene y Excel'
              }
              aria-label="Sincronización con Google Sheets"
              className={`relative flex h-9 w-9 items-center justify-center rounded-md border transition-colors ${
                hasUnsyncedChanges
                  ? 'border-amber-300 bg-amber-50/80 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/60'
                  : sheetsConnected
                    ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Cloud className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onExportExcel}
              title="Exportar Excel (.xlsx)"
              aria-label="Exportar Excel (.xlsx)"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        ) : (
          <div className="hidden flex-col gap-3 border-t border-slate-200 p-3.5 dark:border-slate-800 lg:flex">
            <button
              type="button"
              onClick={onOpenSyncView}
              className="flex w-full min-w-0 flex-col items-start gap-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/70"
            >
              <div className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Cloud className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                  <span className="truncate">Google Sheets</span>
                </span>
                <span
                  className={`shrink-0 text-xs font-medium ${
                    sheetsConnected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {sheetsConnected ? 'Conectado' : 'Local'}
                </span>
              </div>
              <div className="w-full truncate text-xs text-slate-500 dark:text-slate-400">
                {sheetsConnected
                  ? sheetsUserEmail || 'Sincronización activa'
                  : 'Conectar hoja en Higiene y Excel'}
              </div>
              {hasUnsyncedChanges && (
                <div className="w-full truncate text-xs font-medium text-amber-700 dark:text-amber-400">
                  Cambios locales sin subir
                </div>
              )}
            </button>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={onExportExcel}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Exportar Excel (.xlsx)</span>
            </button>
          </div>
        )}

        {/* Right-edge interactive drag handle (Desktop) */}
        {!isHiddenDesktop && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Deslizar para redimensionar u ocultar el panel de pestañas"
            aria-valuemin={0}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={desktopWidthPx}
            title="Arrastra para agrandar, contraer u ocultar · Doble clic para restablecer"
            onPointerDown={(e) => startResizeDrag(e, false)}
            onDoubleClick={handleResizeDoubleClick}
            onKeyDown={handleSeparatorKeyDown}
            className="group absolute inset-y-0 -right-1.5 z-20 hidden w-3 cursor-col-resize items-center justify-center focus:outline-none lg:flex"
          >
            <div
              className={`h-full w-0.5 transition-colors ${
                isDragging
                  ? 'bg-blue-600 dark:bg-blue-400'
                  : 'bg-transparent group-hover:bg-blue-500/70 group-focus-visible:bg-blue-600'
              }`}
            />
            <div
              className={`pointer-events-none absolute top-1/2 h-9 w-1 -translate-y-1/2 rounded-full transition-opacity ${
                isDragging
                  ? 'bg-blue-600 opacity-100 dark:bg-blue-400'
                  : 'bg-slate-400/70 opacity-0 group-hover:opacity-100 dark:bg-slate-500'
              }`}
            />
          </div>
        )}
      </aside>

      {/* Left-edge slide-open handle when sidebar is completely hidden on desktop */}
      {isHiddenDesktop && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Deslizar o hacer clic para mostrar las pestañas laterales"
          title="Arrastra hacia la derecha o haz clic para mostrar el menú lateral"
          onPointerDown={(e) => startResizeDrag(e, true)}
          onKeyDown={handleSeparatorKeyDown}
          className="group fixed inset-y-0 left-0 z-30 hidden w-2.5 cursor-col-resize items-center justify-start focus:outline-none lg:flex"
        >
          <div className="h-full w-0.5 bg-transparent transition-colors group-hover:bg-blue-600/80 group-focus-visible:bg-blue-600" />
          <div className="pointer-events-none ml-0.5 h-12 w-1 rounded-full bg-blue-600/80 opacity-0 transition-opacity group-hover:opacity-100 dark:bg-blue-400" />
        </div>
      )}
    </>
  );
};
