import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Calendar,
  ChevronRight,
  Copy,
  Check,
  FilterX,
  Plus,
  Radar,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ContainerRecord,
  EstadoMaestro,
  MilestoneId,
  StageFunnelMetric,
  TableDrillRequest,
} from '../types/operations';
import {
  computeAgingDays,
  computeEstadoMaestro,
  getFechaCreacion,
  getRadarEstado,
  getSuggestedQuickAction,
  getTodayIso,
  hasPendingRadarBalance,
  isRadarEtaOverdue,
  isUnshippedShortage,
  parseSapDeliveryLinks,
} from '../lib/workflowEngine';

export type TableQuickFilter =
  | 'all'
  | 'paused_cc'
  | 'review_cc'
  | 'closed_101'
  | 'ready_641'
  | 'radar_pending'
  | 'duplicates';

export interface StageDrillFilter {
  stageKey: StageFunnelMetric['key'];
  stageLabel: string;
  mode: 'pending' | 'completed';
}

interface ContainerTableViewProps {
  containers: ContainerRecord[];
  searchQuery: string;
  quickFilter: TableQuickFilter;
  onQuickFilterChange: (f: TableQuickFilter) => void;
  stageDrillFilter: StageDrillFilter | null;
  onClearStageDrill: () => void;
  drillRequest?: TableDrillRequest | null;
  onSelectContainer: (c: ContainerRecord) => void;
  onOpenWizardForContainer: (c: ContainerRecord, milestone: MilestoneId) => void;
  onOpenNewContainerWizard: () => void;
  onOpenRadarModal: () => void;
  onCopySapMessage: (c: ContainerRecord) => void;
  copiedId: string | null;
}

type SortKey =
  | 'numero'
  | 'fecha_desc'
  | 'fecha_asc'
  | 'alta_desc'
  | 'aging_desc'
  | 'radar_desc'
  | 'contenedor';

type DateFieldKey = 'fechaAct' | 'fechaCreacion' | 'radarEta';
type DatePresetKey =
  | 'all'
  | 'today'
  | 'last_7d'
  | 'last_30d'
  | 'this_month'
  | 'last_month'
  | 'custom';
type AgingFilterKey = 'all' | 'critical_14' | 'warning_7_14' | 'recent_6';
type DocFilterKey =
  | 'all'
  | 'with_vl31n'
  | 'missing_vl31n'
  | 'missing_hu'
  | 'missing_po'
  | 'with_ncr'
  | 'overdue_eta';

const ESTADO_MAESTRO_OPTIONS: EstadoMaestro[] = [
  '1. En Cola Conteo a Ciegas',
  '2. Doc SAP Listo (Pend. Ingreso)',
  '3. Ingresado SAP (Espera Cierre)',
  '4. Pausa sin CC (Montado a Ciegas)',
  '5. En Auditoría Control Calidad',
  '6. Recepción Parcial (Pend. Parte B)',
  '6. Recepción Cerrada con NCR',
  '6. Recepción Cerrada (Listo Recep.)',
  '7. Cierre Total (Recep + Desp)',
];

function formatLocalIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetBounds(preset: DatePresetKey): { from: string; to: string } {
  const today = getTodayIso();
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'last_7d') {
    const start = new Date();
    start.setDate(start.getDate() - 6);
    return { from: formatLocalIso(start), to: today };
  }
  if (preset === 'last_30d') {
    const start = new Date();
    start.setDate(start.getDate() - 29);
    return { from: formatLocalIso(start), to: today };
  }
  if (preset === 'this_month') {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { from: formatLocalIso(first), to: formatLocalIso(last) };
  }
  if (preset === 'last_month') {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: formatLocalIso(first), to: formatLocalIso(last) };
  }
  return { from: '', to: '' };
}

export const ContainerTableView: React.FC<ContainerTableViewProps> = ({
  containers,
  searchQuery,
  quickFilter,
  onQuickFilterChange,
  stageDrillFilter,
  onClearStageDrill,
  drillRequest,
  onSelectContainer,
  onOpenWizardForContainer,
  onOpenNewContainerWizard,
  onOpenRadarModal,
  onCopySapMessage,
  copiedId,
}) => {
  const [sortBy, setSortBy] = useState<SortKey>('numero');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(true);
  const [dateField, setDateField] = useState<DateFieldKey>('fechaAct');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [estadoFilter, setEstadoFilter] = useState<'all' | EstadoMaestro>('all');
  const [agingFilter, setAgingFilter] = useState<AgingFilterKey>('all');
  const [docFilter, setDocFilter] = useState<DocFilterKey>('all');

  useEffect(() => {
    if (!drillRequest) return;
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setEstadoFilter(drillRequest.estadoFilter ?? 'all');
    setAgingFilter(drillRequest.agingFilter ?? 'all');
    setDocFilter(drillRequest.docFilter ?? 'all');
    if (
      (drillRequest.estadoFilter && drillRequest.estadoFilter !== 'all') ||
      (drillRequest.agingFilter && drillRequest.agingFilter !== 'all') ||
      (drillRequest.docFilter && drillRequest.docFilter !== 'all')
    ) {
      setFiltersOpen(true);
    }
    if (drillRequest.agingFilter && drillRequest.agingFilter !== 'all') {
      setSortBy('aging_desc');
    }
  }, [drillRequest]);

  const handleDatePresetChange = (next: DatePresetKey) => {
    setDatePreset(next);
    if (next === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (next !== 'custom') {
      const bounds = getPresetBounds(next);
      setDateFrom(bounds.from);
      setDateTo(bounds.to);
    }
  };

  const handleDateFromChange = (val: string) => {
    setDateFrom(val);
    setDatePreset(val || dateTo ? 'custom' : 'all');
  };

  const handleDateToChange = (val: string) => {
    setDateTo(val);
    setDatePreset(dateFrom || val ? 'custom' : 'all');
  };

  const activeAdvancedCount =
    (dateFrom || dateTo ? 1 : 0) +
    (estadoFilter !== 'all' ? 1 : 0) +
    (agingFilter !== 'all' ? 1 : 0) +
    (docFilter !== 'all' ? 1 : 0);

  const hasAnyActiveFilter =
    activeAdvancedCount > 0 || quickFilter !== 'all' || Boolean(stageDrillFilter);

  const handleResetAllFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setEstadoFilter('all');
    setAgingFilter('all');
    setDocFilter('all');
    if (quickFilter !== 'all') onQuickFilterChange('all');
    if (stageDrillFilter) onClearStageDrill();
  };

  // Identify duplicate codes for highlighting and filtering
  const duplicateCodes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of containers) {
      const k = c.contenedor.trim().toUpperCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([k]) => k)
    );
  }, [containers]);

  const estadoCounts = useMemo(() => {
    const map = new Map<EstadoMaestro, number>();
    for (const c of containers) {
      const est = computeEstadoMaestro(c);
      map.set(est, (map.get(est) || 0) + 1);
    }
    return map;
  }, [containers]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return containers
      .filter((c) => {
        if (q) {
          const hay = [
            c.contenedor,
            c.fechaAct,
            getFechaCreacion(c),
            c.po,
            c.pedidoNac,
            c.entregaVl31n,
            c.docEntregaEwm,
            c.hu,
            c.observaciones,
            c.notas,
            c.radarRelacionados || '',
            c.radarReferencia || '',
            getRadarEstado(c),
            computeEstadoMaestro(c),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }

        if (stageDrillFilter) {
          const val = c[stageDrillFilter.stageKey];
          const isCompleted =
            stageDrillFilter.stageKey === 's1Aduana'
              ? val === 'DUA y Docs Listos'
              : stageDrillFilter.stageKey === 's2IngresoSap'
                ? val === 'Listo y Notificado'
                : stageDrillFilter.stageKey === 's3MontajeCiegas'
                  ? val.startsWith('Listo')
                  : stageDrillFilter.stageKey === 's4ControlCalidad'
                    ? val === 'CC Aprobado (ZDescarga)'
                    : stageDrillFilter.stageKey === 's5CierreRecepcion'
                      ? val === 'Cuadrado (0 Diferencias)'
                      : val === 'Cierre Despacho Listo';
          if (stageDrillFilter.mode === 'completed' && !isCompleted) return false;
          if (stageDrillFilter.mode === 'pending' && isCompleted) return false;
        }

        if (dateFrom || dateTo) {
          const targetDate =
            dateField === 'fechaCreacion'
              ? getFechaCreacion(c)
              : dateField === 'radarEta'
                ? (c.radarEta || '').trim()
                : c.fechaAct;
          if (!targetDate) return false;
          if (dateFrom && targetDate < dateFrom) return false;
          if (dateTo && targetDate > dateTo) return false;
        }

        if (estadoFilter !== 'all' && computeEstadoMaestro(c) !== estadoFilter) {
          return false;
        }

        if (agingFilter !== 'all') {
          const days = computeAgingDays(c.fechaAct);
          if (agingFilter === 'critical_14' && days <= 14) return false;
          if (agingFilter === 'warning_7_14' && (days < 7 || days > 14)) return false;
          if (agingFilter === 'recent_6' && days >= 7) return false;
        }

        if (docFilter !== 'all') {
          if (docFilter === 'with_vl31n' && (!c.entregaVl31n || c.entregaVl31n === '-')) {
            return false;
          }
          if (docFilter === 'missing_vl31n' && c.entregaVl31n && c.entregaVl31n !== '-') {
            return false;
          }
          if (docFilter === 'missing_hu' && c.hu && c.hu !== '-') {
            return false;
          }
          if (docFilter === 'missing_po' && c.po && c.po !== '-') {
            return false;
          }
          if (docFilter === 'with_ncr' && !isUnshippedShortage(c) && c.s5CierreRecepcion !== 'Discrepancia / NCR (40...)') {
            return false;
          }
          if (docFilter === 'overdue_eta' && !isRadarEtaOverdue(c)) {
            return false;
          }
        }

        switch (quickFilter) {
          case 'paused_cc':
            return c.s5CierreRecepcion === 'Pausa sin Control Calidad';
          case 'review_cc':
            return c.s4ControlCalidad.toLowerCase().includes('revisión');
          case 'closed_101':
            return c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)';
          case 'ready_641':
            return (
              c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
              c.s6CierreDespacho !== 'Cierre Despacho Listo'
            );
          case 'radar_pending':
            return hasPendingRadarBalance(c);
          case 'duplicates':
            return duplicateCodes.has(c.contenedor.trim().toUpperCase());
          default:
            return true;
        }
      })
      .sort((a, b) => {
        if (sortBy === 'aging_desc') {
          return computeAgingDays(b.fechaAct) - computeAgingDays(a.fechaAct);
        }
        if (sortBy === 'radar_desc') {
          return (b.radarUnidadesPendientes ?? 0) - (a.radarUnidadesPendientes ?? 0);
        }
        if (sortBy === 'fecha_desc') {
          return b.fechaAct.localeCompare(a.fechaAct);
        }
        if (sortBy === 'fecha_asc') {
          return a.fechaAct.localeCompare(b.fechaAct);
        }
        if (sortBy === 'alta_desc') {
          return getFechaCreacion(b).localeCompare(getFechaCreacion(a));
        }
        if (sortBy === 'contenedor') {
          return a.contenedor.localeCompare(b.contenedor);
        }
        return a.numero - b.numero;
      });
  }, [
    containers,
    searchQuery,
    quickFilter,
    stageDrillFilter,
    dateField,
    dateFrom,
    dateTo,
    estadoFilter,
    agingFilter,
    docFilter,
    sortBy,
    duplicateCodes,
  ]);

  const filterButtons: Array<{ id: TableQuickFilter; label: string; count: number }> = [
    { id: 'all', label: 'Todos', count: containers.length },
    {
      id: 'paused_cc',
      label: 'Pausa sin CC',
      count: containers.filter((c) => c.s5CierreRecepcion === 'Pausa sin Control Calidad').length,
    },
    {
      id: 'review_cc',
      label: 'Revisión CC',
      count: containers.filter((c) => c.s4ControlCalidad.toLowerCase().includes('revisión')).length,
    },
    {
      id: 'closed_101',
      label: 'Cerrados 101',
      count: containers.filter((c) => c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)').length,
    },
    {
      id: 'ready_641',
      label: 'Cola Mov 641',
      count: containers.filter(
        (c) =>
          c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
          c.s6CierreDespacho !== 'Cierre Despacho Listo'
      ).length,
    },
    {
      id: 'radar_pending',
      label: 'Saldos Radar',
      count: containers.filter((c) => hasPendingRadarBalance(c)).length,
    },
  ];

  if (duplicateCodes.size > 0) {
    filterButtons.push({
      id: 'duplicates',
      label: 'Duplicados',
      count: containers.filter((c) => duplicateCodes.has(c.contenedor.trim().toUpperCase())).length,
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-3">
      {/* Compact Unified Toolbar: Single-line quick tabs + actions + collapsible multi-facet filters */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Row 1: Quick tabs (horizontal scroll, no awkward multi-row wrapping) & compact controls */}
        <div className="flex flex-col gap-2 px-3 py-2 xl:flex-row xl:items-center xl:justify-between">
          <div
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto pb-0.5 xl:pb-0"
            role="tablist"
            aria-label="Filtrar bitácora por estado"
          >
            {filterButtons.map((btn) => {
              const active = quickFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onQuickFilterChange(btn.id)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{btn.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active
                        ? 'text-slate-300 dark:text-slate-600'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {btn.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 xl:flex-nowrap">
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {filtered.length}/{containers.length}
            </span>

            <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-800 sm:inline-block" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filtersOpen || activeAdvancedCount > 0
                  ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/70 dark:hover:text-blue-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filtros</span>
              {activeAdvancedCount > 0 && (
                <span className="font-mono text-[11px] font-semibold tabular-nums">
                  · {activeAdvancedCount}
                </span>
              )}
            </button>

            <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 whitespace-nowrap">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
              <span className="sr-only">Ordenar bitácora</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Ordenar bitácora"
                className="bg-transparent pr-1 text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
              >
                <option value="numero">N° Bitácora</option>
                <option value="fecha_desc">Últ. act. (reciente)</option>
                <option value="fecha_asc">Últ. act. (antigua)</option>
                <option value="alta_desc">Fecha alta (reciente)</option>
                <option value="aging_desc">Más días sin act.</option>
                <option value="radar_desc">Mayor saldo Radar</option>
                <option value="contenedor">Contenedor (A-Z)</option>
              </select>
            </label>

            <button
              type="button"
              onClick={onOpenRadarModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
            >
              <Radar className="h-3.5 w-3.5" />
              <span>Cruzar Radar</span>
            </button>

            {hasAnyActiveFilter && !filtersOpen && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                title="Limpiar todos los filtros"
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <FilterX className="h-3.5 w-3.5" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Compact Multi-Facet Filter Bar (Date field + presets + range, Estado Maestro, Aging, SAP/Radar) */}
        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40">
            {/* Unified Date Filter Group */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              <select
                value={dateField}
                onChange={(e) => setDateField(e.target.value as DateFieldKey)}
                aria-label="Campo de fecha a filtrar"
                className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
              >
                <option value="fechaAct">Últ. act.</option>
                <option value="fechaCreacion">Fecha alta</option>
                <option value="radarEta">ETA Radar</option>
              </select>

              <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

              <select
                value={datePreset}
                onChange={(e) => handleDatePresetChange(e.target.value as DatePresetKey)}
                aria-label="Rango rápido de fechas"
                className="bg-transparent text-xs text-slate-700 focus:outline-none dark:text-slate-200"
              >
                <option value="all">Todas las fechas</option>
                <option value="today">Hoy</option>
                <option value="last_7d">Últimos 7 días</option>
                <option value="last_30d">Últimos 30 días</option>
                <option value="this_month">Este mes</option>
                <option value="last_month">Mes pasado</option>
                <option value="custom">Personalizado</option>
              </select>

              <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

              <div className="flex items-center gap-1">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => handleDateFromChange(e.target.value)}
                  aria-label="Fecha desde"
                  title="Desde"
                  className="w-[118px] bg-transparent font-mono text-[11px] text-slate-900 focus:outline-none dark:text-slate-100"
                />
                <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                  –
                </span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => handleDateToChange(e.target.value)}
                  aria-label="Fecha hasta"
                  title="Hasta"
                  className="w-[118px] bg-transparent font-mono text-[11px] text-slate-900 focus:outline-none dark:text-slate-100"
                />
                {(dateFrom || dateTo) && (
                  <button
                    type="button"
                    onClick={() => handleDatePresetChange('all')}
                    title="Quitar filtro de fecha"
                    aria-label="Quitar filtro de fecha"
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Estado Maestro filter */}
            <select
              value={estadoFilter}
              onChange={(e) => setEstadoFilter(e.target.value as 'all' | EstadoMaestro)}
              aria-label="Filtrar por Estado Maestro"
              className="h-8 max-w-[230px] rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Estado Maestro: Todos</option>
              {ESTADO_MAESTRO_OPTIONS.map((est) => (
                <option key={est} value={est}>
                  {est} ({estadoCounts.get(est) || 0})
                </option>
              ))}
            </select>

            {/* Aging / Days filter */}
            <select
              value={agingFilter}
              onChange={(e) => setAgingFilter(e.target.value as AgingFilterKey)}
              aria-label="Filtrar por días sin actualización"
              className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Antigüedad: Todas</option>
              <option value="critical_14">Críticos (&gt; 14 días)</option>
              <option value="warning_7_14">Alerta (7 a 14 días)</option>
              <option value="recent_6">Recientes (≤ 6 días)</option>
            </select>

            {/* SAP & Radar Docs filter */}
            <select
              value={docFilter}
              onChange={(e) => setDocFilter(e.target.value as DocFilterKey)}
              aria-label="Filtrar por documentos SAP o alertas Radar"
              className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Docs SAP / Radar: Todos</option>
              <option value="with_vl31n">Con Entrega VL31N (18...)</option>
              <option value="missing_vl31n">Sin Entrega VL31N</option>
              <option value="missing_hu">Sin matrícula HU</option>
              <option value="missing_po">Sin PO (43...)</option>
              <option value="with_ncr">Con discrepancia / NCR</option>
              <option value="overdue_eta">ETA Radar vencida</option>
            </select>

            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 hover:text-blue-900 dark:text-blue-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-200 whitespace-nowrap"
              >
                <FilterX className="h-3.5 w-3.5" />
                <span>Limpiar filtros</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Stage Drilldown Active Banner */}
      {stageDrillFilter && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50/70 px-4 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
          <div>
            Filtro desde embudo:{' '}
            <strong>{stageDrillFilter.stageLabel}</strong> ·{' '}
            <span>
              {stageDrillFilter.mode === 'completed' ? 'Completados' : 'Pendientes / En pausa'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClearStageDrill}
            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-300 whitespace-nowrap"
          >
            <FilterX className="h-3.5 w-3.5" />
            Quitar filtro
          </button>
        </div>
      )}

      {/* High-density data grid */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No hay contenedores que coincidan con los filtros actuales
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ajusta las fechas o criterios seleccionados, o registra un nuevo contenedor con el asistente guiado.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {hasAnyActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <FilterX className="h-3.5 w-3.5" />
                  Limpiar filtros
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNewContainerWizard}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Registrar nuevo contenedor
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs lg:min-w-0 lg:table-fixed">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <th className="w-10 py-2.5 pl-3 pr-1.5 font-medium whitespace-nowrap">N°</th>
                  <th className="w-[108px] px-2 py-2.5 font-medium whitespace-nowrap xl:w-[118px]">
                    Contenedor
                  </th>
                  <th className="w-[114px] px-2 py-2.5 font-medium whitespace-nowrap xl:w-[122px]">
                    Fechas / Edad
                  </th>
                  <th className="w-[186px] px-2 py-2.5 font-medium whitespace-nowrap xl:w-[206px]">
                    Docs SAP (41 / 18 / HU)
                  </th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Estado Maestro</th>
                  <th className="w-[182px] px-2 py-2.5 font-medium whitespace-nowrap xl:w-[212px]">
                    Calidad · 101 · 641
                  </th>
                  <th className="w-[152px] py-2.5 pl-2 pr-3 text-right font-medium whitespace-nowrap xl:w-[168px]">
                    Acción rápida
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((c) => {
                  const estado = computeEstadoMaestro(c);
                  const days = computeAgingDays(c.fechaAct);
                  const isDup = duplicateCodes.has(c.contenedor.trim().toUpperCase());
                  const quickAction = getSuggestedQuickAction(c);
                  const hasSapMsg = c.entregaVl31n && c.entregaVl31n !== '-';
                  const poTokens =
                    c.po && c.po !== '-'
                      ? c.po.split('/').map((s) => s.trim()).filter(Boolean)
                      : [];
                  const p41List =
                    c.pedidoNac && c.pedidoNac !== '-'
                      ? c.pedidoNac.split('/').map((s) => s.trim()).filter(Boolean)
                      : [];
                  const p41Display =
                    p41List.length > 1
                      ? `${p41List[0]} +${p41List.length - 1}`
                      : c.pedidoNac;
                  const deliveryLinks = parseSapDeliveryLinks(
                    c.entregaVl31n,
                    c.docEntregaEwm,
                    c.hu,
                    c.pedidoNac
                  );
                  const vl18List = deliveryLinks.map((l) => l.vl31n).filter(Boolean);
                  const huList = deliveryLinks.map((l) => l.hu).filter(Boolean);
                  const vl18Display =
                    vl18List.length > 1
                      ? `${vl18List[0]} +${vl18List.length - 1}`
                      : vl18List[0] || '-';
                  const huDisplay =
                    huList.length > 1
                      ? `${huList[0]} +${huList.length - 1}`
                      : huList[0] || '-';
                  const sapDocsTooltip =
                    deliveryLinks.length > 1
                      ? deliveryLinks
                          .map(
                            (l, idx) =>
                              `Entrega #${idx + 1}${l.pedido41 ? ` (${l.pedido41})` : ''}: 18=${l.vl31n || '-'} · EWM=${l.ewm || '-'} · HU=${l.hu || '-'}`
                          )
                          .join('\n')
                      : `41: ${p41List.length > 0 ? p41List.join(' / ') : '-'} | 18: ${c.entregaVl31n} | EWM: ${c.docEntregaEwm} | HU: ${c.hu}`;

                  const estadoColor = estado.startsWith('7.')
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : estado === '6. Recepción Cerrada con NCR'
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : estado === '6. Recepción Parcial (Pend. Parte B)'
                        ? 'text-amber-700 dark:text-amber-400 font-medium'
                        : estado.startsWith('6.')
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : estado.startsWith('5.')
                            ? 'text-blue-700 dark:text-blue-400 font-medium'
                            : estado.startsWith('4.')
                              ? days > 14
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-slate-700 dark:text-slate-300';

                  return (
                    <tr
                      key={c.id}
                      onClick={() => onSelectContainer(c)}
                      className="cursor-pointer transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 pl-3 pr-1.5 align-middle font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {c.numero}
                      </td>
                      <td
                        className="px-2 py-2.5 align-middle"
                        title={
                          poTokens.length > 0
                            ? `${c.contenedor} · ${poTokens.length} POs: ${poTokens.join(' / ')}`
                            : `${c.contenedor} · Sin PO registradas`
                        }
                      >
                        <div className="truncate font-mono text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                          {c.contenedor}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {poTokens.length > 0
                              ? `${poTokens.length} ${poTokens.length === 1 ? 'PO' : 'POs'}`
                              : 'Sin PO'}
                          </span>
                          {isDup && (
                            <span className="font-sans font-semibold text-red-600 dark:text-red-400">
                              · Dup
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="px-2 py-2.5 align-middle whitespace-nowrap font-mono text-[11px] tabular-nums"
                        title={`Agregado al control: ${getFechaCreacion(c)} · Última actualización: ${c.fechaAct} (${days} d)`}
                      >
                        <div className="flex items-center gap-1 text-slate-800 dark:text-slate-200">
                          <span>{c.fechaAct}</span>
                          <span
                            className={`text-[10px] ${
                              c.s5CierreRecepcion === 'Pausa sin Control Calidad' && days > 14
                                ? 'font-semibold text-red-600 dark:text-red-400'
                                : c.s5CierreRecepcion === 'Pausa sin Control Calidad' && days >= 7
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            ({days}d)
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          Alta {getFechaCreacion(c)}
                        </div>
                      </td>
                      <td
                        className="px-2 py-2.5 align-middle font-mono text-[10.5px] text-slate-600 dark:text-slate-400 tabular-nums"
                        title={sapDocsTooltip}
                      >
                        <div className="truncate">
                          41:{' '}
                          <span className="text-slate-800 dark:text-slate-200">{p41Display}</span>
                          {' · '}
                          18:{' '}
                          <span className="text-slate-800 dark:text-slate-200">
                            {vl18Display}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-slate-500 dark:text-slate-400">
                          HU: {huDisplay}
                        </div>
                      </td>
                      <td
                        className="min-w-0 px-2 py-2.5 align-middle"
                        title={`${estado}${c.observaciones ? ` — ${c.observaciones}` : ''}`}
                      >
                        <div className={`truncate text-xs ${estadoColor}`}>{estado}</div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {c.observaciones || 'Sin observaciones'}
                        </div>
                        {hasPendingRadarBalance(c) && (
                          <div
                            className={`mt-0.5 truncate font-mono text-[10.5px] font-medium tabular-nums ${
                              isUnshippedShortage(c) || isRadarEtaOverdue(c)
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {isUnshippedShortage(c) ? (
                              <>
                                Faltante NCR:{' '}
                                {(c.radarUnidadesPendientes ?? 0).toLocaleString('es-CR')} unds
                                {c.radarBultosPendientes
                                  ? ` · ${c.radarBultosPendientes} bultos`
                                  : ''}
                              </>
                            ) : (
                              <>
                                Saldo Radar:{' '}
                                {(c.radarUnidadesPendientes ?? 0).toLocaleString('es-CR')} unds
                                {c.radarEta ? ` · ETA ${c.radarEta}` : ''}
                                {isRadarEtaOverdue(c) ? ' (Vencida)' : ''}
                                {c.radarRelacionados ? ` · ${c.radarRelacionados}` : ''}
                              </>
                            )}
                          </div>
                        )}
                      </td>
                      <td
                        className="px-2 py-2.5 align-middle text-[10.5px] leading-snug text-slate-600 dark:text-slate-400"
                        title={`Calidad: ${c.s4ControlCalidad} | Mov 101: ${c.s5CierreRecepcion} | Mov 641: ${c.s6CierreDespacho}`}
                      >
                        <div
                          className={`truncate ${
                            c.s4ControlCalidad === 'CC Aprobado (ZDescarga)'
                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                              : c.s4ControlCalidad.includes('Revisión')
                                ? 'font-medium text-blue-700 dark:text-blue-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {c.s4ControlCalidad}
                        </div>
                        <div className="truncate text-slate-700 dark:text-slate-300">
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            101:
                          </span>{' '}
                          {c.s5CierreRecepcion}
                        </div>
                        <div
                          className={`truncate ${
                            c.s6CierreDespacho === 'Cierre Despacho Listo'
                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                              : c.s6CierreDespacho === 'Bloqueado por Recepción'
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'font-medium text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            641:
                          </span>{' '}
                          {c.s6CierreDespacho}
                        </div>
                      </td>
                      <td
                        className="py-2.5 pl-2 pr-3 align-middle text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          {hasSapMsg && (
                            <button
                              type="button"
                              onClick={() => onCopySapMessage(c)}
                              title="Copiar notificación SAP"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                              aria-label={`Copiar notificación SAP de ${c.contenedor}`}
                            >
                              {copiedId === c.id ? (
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          )}
                          {quickAction ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenWizardForContainer(c, quickAction.milestone)
                              }
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                quickAction.tone === 'emerald'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70 dark:hover:text-emerald-200'
                                  : quickAction.tone === 'amber'
                                    ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/70 dark:hover:text-amber-200'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200'
                              }`}
                            >
                              {quickAction.label}
                            </button>
                          ) : (
                            <span className="px-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Completado
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectContainer(c)}
                            className="p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                            aria-label={`Abrir ficha de ${c.contenedor}`}
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
