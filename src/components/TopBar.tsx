import React from 'react';
import { PanelLeft, PanelLeftClose, Plus, Search, X } from 'lucide-react';
import { ActiveView } from '../types/operations';
import { SidebarMode } from './Sidebar';

interface TopBarProps {
  activeView: ActiveView;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenWizard: () => void;
  sidebarMode: SidebarMode;
  onToggleSidebarHidden: () => void;
}

const VIEW_TITLES: Record<ActiveView, string> = {
  dashboard: 'Panel Maestro',
  bitacora: 'Bitácora Contenedores',
  notificaciones: 'Notificaciones SAP',
  higiene: 'Higiene y Excel',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  searchQuery,
  onSearchChange,
  onOpenWizard,
  sidebarMode,
  onToggleSidebarHidden,
}) => {
  const isHidden = sidebarMode === 'hidden';

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-6 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
      {/* Zone 1: Sidebar toggle + contextual breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5 text-sm whitespace-nowrap shrink-0">
        <button
          type="button"
          onClick={onToggleSidebarHidden}
          className="hidden h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:inline-flex"
          aria-label={isHidden ? 'Mostrar panel lateral' : 'Ocultar panel lateral'}
          title={
            isHidden
              ? 'Mostrar pestañas laterales (Ctrl+B)'
              : 'Ocultar pestañas laterales (Ctrl+B)'
          }
        >
          {isHidden ? (
            <PanelLeft className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
        <div className="flex items-center gap-2">
          <span className="text-slate-500 dark:text-slate-400">Operaciones</span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
            /
          </span>
          <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {VIEW_TITLES[activeView]}
          </h1>
        </div>
      </div>

      {/* Zone 2: Live global search */}
      <div className="relative hidden max-w-lg flex-1 md:block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Buscar IMP-, PO 43..., Factura 41..., VL31N 18... o HU"
          className="h-9 w-full rounded-md border border-slate-300 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-blue-500 dark:focus:bg-slate-900"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            aria-label="Limpiar búsqueda"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Zone 3: Single primary CTA */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onOpenWizard}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Actualizar Contenedor</span>
        </button>
      </div>
    </header>
  );
};
