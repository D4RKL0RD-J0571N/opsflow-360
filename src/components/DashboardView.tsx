import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  Clock,
  Copy,
  Check,
  Radar,
  Unlock,
  TrendingDown,
  FileCheck2,
  BarChart3,
} from 'lucide-react';
import {
  ContainerRecord,
  DashboardMetrics,
  HygieneIssue,
  MilestoneId,
  StageFunnelMetric,
  TableDrillRequest,
} from '../types/operations';
import {
  analyzeHygiene,
  computeAgingDays,
  computeDashboardAnalytics,
  computeDashboardMetrics,
  computeSapNotification,
  getRadarEstado,
  hasPendingRadarBalance,
  isPausedWithoutCc,
  isRadarEtaOverdue,
  isUnshippedShortage,
} from '../lib/workflowEngine';

type DashboardScope = 'all' | 'active' | 'last_30d' | 'last_7d';
type CcQueueTab = 'all_without_cc' | 'paused_explicit' | 'in_review';

interface DashboardViewProps {
  containers: ContainerRecord[];
  metrics: DashboardMetrics;
  hygieneIssues: HygieneIssue[];
  onFilterByStage: (
    stageKey: StageFunnelMetric['key'],
    mode: 'pending' | 'completed'
  ) => void;
  onOpenWizardForContainer: (
    container: ContainerRecord,
    milestone: MilestoneId
  ) => void;
  onSelectContainer: (container: ContainerRecord) => void;
  onQuickUnlockDispatch: (containerIds: string[]) => void;
  onNavigateHygiene: () => void;
  onNavigateNotifications: () => void;
  onCopySapMessage: (container: ContainerRecord) => void;
  onOpenRadarModal: () => void;
  onQuickReconcileRadar: (containerId: string) => void;
  onFilterRadarPending: () => void;
  onDrillToBitacora: (drill: Omit<TableDrillRequest, 'id'>) => void;
  copiedId: string | null;
}

const ESTADO_BAR_COLORS: Record<
  'emerald' | 'blue' | 'amber' | 'red' | 'slate',
  { bar: string; text: string }
> = {
  emerald: {
    bar: 'bg-emerald-600 dark:bg-emerald-500',
    text: 'text-emerald-700 dark:text-emerald-400',
  },
  blue: {
    bar: 'bg-blue-700 dark:bg-blue-500',
    text: 'text-blue-700 dark:text-blue-400',
  },
  amber: {
    bar: 'bg-amber-500 dark:bg-amber-400',
    text: 'text-amber-700 dark:text-amber-400',
  },
  red: {
    bar: 'bg-red-600 dark:bg-red-500',
    text: 'text-red-700 dark:text-red-400',
  },
  slate: {
    bar: 'bg-slate-400 dark:bg-slate-600',
    text: 'text-slate-600 dark:text-slate-400',
  },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  containers,
  metrics: fullMetrics,
  hygieneIssues: fullHygieneIssues,
  onFilterByStage,
  onOpenWizardForContainer,
  onSelectContainer,
  onQuickUnlockDispatch,
  onNavigateHygiene,
  onNavigateNotifications,
  onCopySapMessage,
  onOpenRadarModal,
  onQuickReconcileRadar,
  onFilterRadarPending,
  onDrillToBitacora,
  copiedId,
}) => {
  const [scope, setScope] = useState<DashboardScope>('all');
  const [ccQueueTab, setCcQueueTab] = useState<CcQueueTab>('all_without_cc');
  const [selectedWeekKey, setSelectedWeekKey] = useState<string | null>(null);

  // Scope counts for segmented selector
  const scopeCounts = useMemo(() => {
    const active = containers.filter(
      (c) => c.s6CierreDespacho !== 'Cierre Despacho Listo'
    ).length;
    const last30d = containers.filter(
      (c) => computeAgingDays(c.fechaAct) <= 30
    ).length;
    const last7d = containers.filter(
      (c) => computeAgingDays(c.fechaAct) <= 7
    ).length;
    return { all: containers.length, active, last30d, last7d };
  }, [containers]);

  const scopedContainers = useMemo(() => {
    if (scope === 'active') {
      return containers.filter(
        (c) => c.s6CierreDespacho !== 'Cierre Despacho Listo'
      );
    }
    if (scope === 'last_30d') {
      return containers.filter((c) => computeAgingDays(c.fechaAct) <= 30);
    }
    if (scope === 'last_7d') {
      return containers.filter((c) => computeAgingDays(c.fechaAct) <= 7);
    }
    return containers;
  }, [containers, scope]);

  const metrics = useMemo(
    () =>
      scope === 'all' ? fullMetrics : computeDashboardMetrics(scopedContainers),
    [scope, fullMetrics, scopedContainers]
  );

  const hygieneIssues = useMemo(
    () =>
      scope === 'all' ? fullHygieneIssues : analyzeHygiene(scopedContainers),
    [scope, fullHygieneIssues, scopedContainers]
  );

  const analytics = useMemo(
    () => computeDashboardAnalytics(scopedContainers),
    [scopedContainers]
  );

  // Map container code -> record for quick jump from weekly chart
  const containerByCode = useMemo(() => {
    const map = new Map<string, ContainerRecord>();
    for (const c of scopedContainers) {
      const k = c.contenedor.trim().toUpperCase();
      if (!map.has(k)) map.set(k, c);
    }
    return map;
  }, [scopedContainers]);

  // Queue 1: Control de Calidad / Muelle queues (captures BOTH explicit Pausa sin CC AND Stage 4 Sin CC)
  const ccQueues = useMemo(() => {
    const allWithoutCc = [...scopedContainers]
      .filter((c) => isPausedWithoutCc(c))
      .map((c) => ({ record: c, days: computeAgingDays(c.fechaAct) }))
      .sort((a, b) => b.days - a.days);

    const pausedExplicit = allWithoutCc.filter(
      ({ record }) => record.s5CierreRecepcion === 'Pausa sin Control Calidad'
    );

    const inReview = [...scopedContainers]
      .filter((c) => c.s4ControlCalidad.toLowerCase().includes('revisión'))
      .map((c) => ({ record: c, days: computeAgingDays(c.fechaAct) }))
      .sort((a, b) => b.days - a.days);

    return { allWithoutCc, pausedExplicit, inReview };
  }, [scopedContainers]);

  const activeCcQueueList =
    ccQueueTab === 'paused_explicit'
      ? ccQueues.pausedExplicit
      : ccQueueTab === 'in_review'
        ? ccQueues.inReview
        : ccQueues.allWithoutCc;

  // Queue 2: Reception closed (Mov 101) -> Dispatch readiness (Mov 641)
  const dispatchQueueList = useMemo(
    () =>
      [...scopedContainers]
        .filter((c) => c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)')
        .sort((a, b) => {
          const aBlocked = a.s6CierreDespacho === 'Bloqueado por Recepción' ? 0 : 1;
          const bBlocked = b.s6CierreDespacho === 'Bloqueado por Recepción' ? 0 : 1;
          return aBlocked - bBlocked || a.fechaAct.localeCompare(b.fechaAct);
        }),
    [scopedContainers]
  );

  const blockedClosedIds = useMemo(
    () =>
      dispatchQueueList
        .filter((c) => c.s6CierreDespacho === 'Bloqueado por Recepción')
        .map((c) => c.id),
    [dispatchQueueList]
  );

  // Queue 3: Radar & NCR pending list
  const radarPendingList = useMemo(
    () =>
      [...scopedContainers]
        .filter(
          (c) =>
            hasPendingRadarBalance(c) ||
            c.s5CierreRecepcion === 'Discrepancia / NCR (40...)' ||
            c.s5CierreRecepcion === 'Parcial / Pendiente Parte B'
        )
        .sort((a, b) => {
          const aNcr = isUnshippedShortage(a) ? 0 : 1;
          const bNcr = isUnshippedShortage(b) ? 0 : 1;
          if (aNcr !== bNcr) return aNcr - bNcr;
          const aOverdue = isRadarEtaOverdue(a) ? 0 : 1;
          const bOverdue = isRadarEtaOverdue(b) ? 0 : 1;
          if (aOverdue !== bOverdue) return aOverdue - bOverdue;
          return (b.radarUnidadesPendientes ?? 0) - (a.radarUnidadesPendientes ?? 0);
        }),
    [scopedContainers]
  );

  // Queue 4: SAP Notification preview
  const sapNotifPreview = useMemo(
    () =>
      [...scopedContainers]
        .filter((c) => c.entregaVl31n && c.entregaVl31n !== '-' && !c.notificadoEn)
        .sort((a, b) => b.fechaAct.localeCompare(a.fechaAct))
        .slice(0, 5),
    [scopedContainers]
  );

  const criticalIssuesCount = hygieneIssues.filter(
    (i) => i.severity === 'critical'
  ).length;

  const activeEstados = useMemo(
    () => analytics.estadoDistribution.filter((e) => e.count > 0),
    [analytics.estadoDistribution]
  );

  const activeWeekPoint = useMemo(() => {
    if (analytics.weeklyTimeline.length === 0) return null;
    if (selectedWeekKey) {
      const found = analytics.weeklyTimeline.find(
        (w) => w.weekKey === selectedWeekKey
      );
      if (found) return found;
    }
    return analytics.weeklyTimeline[analytics.weeklyTimeline.length - 1];
  }, [analytics.weeklyTimeline, selectedWeekKey]);

  const maxWeeklyTotal = useMemo(
    () => Math.max(1, ...analytics.weeklyTimeline.map((w) => w.total)),
    [analytics.weeklyTimeline]
  );

  const scopeOptions: Array<{
    id: DashboardScope;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Todo', count: scopeCounts.all },
    { id: 'active', label: 'En curso', count: scopeCounts.active },
    { id: 'last_30d', label: '30 días', count: scopeCounts.last30d },
    { id: 'last_7d', label: '7 días', count: scopeCounts.last7d },
  ];

  const hasExposureUnits = metrics.totalPendingRadarUnits > 0;
  const totalExposureCases =
    analytics.parteBCasesCount + analytics.ncrCasesCount;

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-6">
      {/* Header Row: Title + Quiet Context Metadata + Interactive Scope Switch */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            OpsFlow 360 · Panel de Control 3-Way
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            CEDI C001 · Recepción (Mov 101), Control Calidad (ZDescarga) y Despacho Tiendas (Mov 641)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              POs 43:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {analytics.totalUniquePos}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Ped. 41:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {analytics.totalUniquePedidos41}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Avance global:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {metrics.globalPortfolioPercent}%
              </strong>
            </span>
          </div>

          {/* Interactive Portfolio Scope Segmented Control */}
          <div
            className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
            role="tablist"
            aria-label="Alcance del análisis"
          >
            {scopeOptions.map((opt) => {
              const active = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setScope(opt.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 1. Executive KPI Strip (4 flat single-elevation cells, every cell actionable) */}
      <section
        aria-label="Indicadores clave de operación"
        className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
      >
        {/* KPI 1: Portfolio & Topology */}
        <div className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Contenedores únicos
              </span>
              <button
                type="button"
                onClick={() => onDrillToBitacora({ quickFilter: 'all' })}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Bitácora
              </button>
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.uniqueCount}
              </span>
              {metrics.duplicateGroupCount > 0 ? (
                <button
                  type="button"
                  onClick={onNavigateHygiene}
                  className="text-xs font-semibold text-red-600 underline decoration-red-300 underline-offset-2 hover:text-red-700 dark:text-red-400 dark:decoration-red-700 dark:hover:text-red-300"
                >
                  +{metrics.duplicateGroupCount} duplicado
                </button>
              ) : (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  0 duplicados
                </span>
              )}
            </div>
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div>
              {analytics.singleContainersCount} sencillos ·{' '}
              {analytics.splitContainersCount} fracc. (-1) ·{' '}
              {analytics.doubleContainersCount} dobles
            </div>
            <div>
              Trazabilidad SAP 5/5:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {analytics.fullSapChainPercent}%
              </strong>{' '}
              ({analytics.fullSapChainCount}/{metrics.totalRows})
            </div>
          </div>
        </div>

        {/* KPI 2: True CC Blockade (Compuerta Sin CC = Pausa + Etapa 4 Sin CC) */}
        <div className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Bloqueo sin Control Calidad
              </span>
              <button
                type="button"
                onClick={() => onFilterByStage('s4ControlCalidad', 'pending')}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Ver cola CC
              </button>
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {analytics.blockedWithoutCcTotal}
              </span>
              {analytics.agedWithoutCcCritical > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    onDrillToBitacora({ agingFilter: 'critical_14' })
                  }
                  className="text-xs font-semibold text-red-600 underline decoration-red-300 underline-offset-2 hover:text-red-700 dark:text-red-400 dark:decoration-red-700 tabular-nums"
                >
                  {analytics.agedWithoutCcCritical} críticos (&gt;14d)
                </button>
              ) : (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Sin críticos &gt;14d
                </span>
              )}
            </div>
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div>
              {metrics.pausedWithoutCc} en pausa · {analytics.sinCcPendingClosure}{' '}
              en cola cierre · {analytics.agedWithoutCcWarning} alerta (7–14d)
            </div>
            <div>
              Edad sin CC: prom.{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {analytics.avgAgingWithoutCc}d
              </strong>{' '}
              · máx.{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {analytics.maxAgingWithoutCc}d
              </strong>
            </div>
          </div>
        </div>

        {/* KPI 3: Mov 101 -> Mov 641 Conversion */}
        <div className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Cierres Mov 101 vs. Mov 641
              </span>
              <button
                type="button"
                onClick={() => onDrillToBitacora({ quickFilter: 'ready_641' })}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Cola 641
              </button>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.closedRecep}
              </span>
              <span className="text-sm text-slate-400">/</span>
              <span className="font-mono text-2xl font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {metrics.closedDesp}
              </span>
              <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                ({analytics.recepClosureRate}% recep.)
              </span>
            </div>
          </div>
          <div className="mt-3 space-y-1 text-xs tabular-nums">
            {metrics.lockedDespiteClosed > 0 ? (
              <div className="font-medium text-amber-700 dark:text-amber-400">
                {metrics.lockedDespiteClosed} cerrados 101 aún bloqueados para 641
              </div>
            ) : (
              <div className="text-emerald-700 dark:text-emerald-400">
                {metrics.unlockedForDispatch} en cola activa de despacho 641
              </div>
            )}
            <div className="text-slate-500 dark:text-slate-400">
              En revisión final CC:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {metrics.inCcReview}
              </strong>{' '}
              · Pend. aviso VL31N:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {metrics.pendingNotifications}
              </strong>
            </div>
          </div>
        </div>

        {/* KPI 4: Radar Parte B vs NCR (40...) Exposure */}
        <div className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Exposición Parte B y NCR (40...)
              </span>
              <button
                type="button"
                onClick={onFilterRadarPending}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Ver saldos
              </button>
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {hasExposureUnits
                  ? metrics.totalPendingRadarUnits.toLocaleString('es-CR')
                  : totalExposureCases}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {hasExposureUnits ? 'unds abiertas' : 'casos abiertos'}
              </span>
              {metrics.overdueRadarEtaCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onDrillToBitacora({ docFilter: 'overdue_eta' })
                  }
                  className="text-xs font-semibold text-red-600 hover:underline dark:text-red-400 tabular-nums"
                >
                  {metrics.overdueRadarEtaCount} ETA vencida
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div>
              Parte B / Radar:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {analytics.parteBCasesCount}
              </strong>{' '}
              ({analytics.parteBUnits.toLocaleString('es-CR')} unds)
            </div>
            <div>
              Reclamo NCR 40...:{' '}
              <button
                type="button"
                onClick={() => onDrillToBitacora({ docFilter: 'with_ncr' })}
                className={`font-mono font-semibold hover:underline ${
                  analytics.ncrCasesCount > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {analytics.ncrCasesCount}
              </button>{' '}
              ({analytics.ncrUnits.toLocaleString('es-CR')} unds) · Concil.:{' '}
              {analytics.reconciledRadarCount}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Operational Diagnosis Strip: Auto-Detected Bottleneck + Data Hygiene */}
      {(analytics.bottleneck || hygieneIssues.length > 0) && (
        <section
          aria-label="Diagnóstico operativo automático"
          className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-2 lg:divide-x lg:divide-y-0"
        >
          {analytics.bottleneck && (
            <div className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Cuello de botella principal:
                  </span>{' '}
                  {analytics.bottleneck.fromStageShort} →{' '}
                  {analytics.bottleneck.toStageShort}
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                  <span className="font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">
                    −{analytics.bottleneck.dropPoints} pts
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                  <span className="tabular-nums">
                    {analytics.bottleneck.stalledCount} contenedores retenidos en
                    transición
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onFilterByStage(
                    analytics.bottleneck!.targetStageKey,
                    'pending'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
              >
                <span>Ver retenidos</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {hygieneIssues.length > 0 && (
            <div className="flex flex-col justify-between gap-3 bg-amber-50/50 px-5 py-3.5 dark:bg-amber-950/20 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Higiene de datos: {hygieneIssues.length} hallazgos
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                  <span>
                    {criticalIssuesCount > 0
                      ? `${criticalIssuesCount} críticos (duplicados o conflictos estado/notas)`
                      : 'Bloqueos Mov 641 y trazabilidad documental SAP'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onNavigateHygiene}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <span>Resolver en Higiene</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. Primary Analytics Grid: 6-Stage Funnel (7 cols) + Estado Maestro Breakdown (5 cols) */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
        {/* Left: 6-Stage Operational Funnel with Stage-to-Stage Drop-off */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900 xl:col-span-7">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Embudo operativo por etapa del ciclo de vida
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Conversión real entre las 6 etapas del Manual SAP/EWM · Clic en conteos para filtrar bitácora
              </p>
            </div>
            <div className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {metrics.funnel.reduce((acc, s) => acc + s.completed, 0)} /{' '}
              {metrics.totalRows * 6} hitos ({metrics.globalPortfolioPercent}%)
            </div>
          </div>

          <div className="mt-5 flex-1 divide-y divide-slate-100 dark:divide-slate-800/80">
            {metrics.funnel.map((stage) => {
              const isPrimaryBottleneck =
                analytics.bottleneck?.targetStageKey === stage.key;
              const barColor =
                stage.percent >= 85
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : stage.percent >= 40
                    ? 'bg-blue-700 dark:bg-blue-500'
                    : stage.percent > 0
                      ? 'bg-amber-500 dark:bg-amber-400'
                      : 'bg-slate-300 dark:bg-slate-700';

              return (
                <div
                  key={stage.key}
                  className="grid grid-cols-1 items-center gap-2.5 py-3 md:grid-cols-12"
                >
                  <div className="min-w-0 md:col-span-5">
                    <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                      {stage.label}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-mono">{stage.sopRef}</span>
                      {stage.stageNumber > 1 && stage.dropFromPrev < 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono ${
                              isPrimaryBottleneck
                                ? 'font-semibold text-red-600 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {stage.dropFromPrev} pts vs etapa {stage.stageNumber - 1}
                            {isPrimaryBottleneck ? ' (cuello)' : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 md:col-span-4">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${stage.percent}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {stage.percent}%
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-3 text-xs md:col-span-3 tabular-nums">
                    <button
                      type="button"
                      onClick={() => onFilterByStage(stage.key, 'completed')}
                      className="text-emerald-700 hover:underline dark:text-emerald-400 whitespace-nowrap"
                    >
                      {stage.completed} listos
                    </button>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => onFilterByStage(stage.key, 'pending')}
                      className="font-medium text-slate-700 hover:text-blue-700 hover:underline dark:text-slate-300 dark:hover:text-blue-400 whitespace-nowrap"
                    >
                      {stage.pending} pend.
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Estado Maestro Portfolio Composition (Niveles 1-7) */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900 xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Distribución por Estado Maestro
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Niveles 1 a 7 (Col O) · Clic en cualquier estado para auditar
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.totalRows} filas
            </span>
          </div>

          {/* Stacked proportional composition bar */}
          <div
            className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            role="img"
            aria-label="Composición proporcional del portafolio por Estado Maestro"
          >
            {activeEstados.map((bucket) => {
              const widthPct =
                metrics.totalRows > 0
                  ? (bucket.count / metrics.totalRows) * 100
                  : 0;
              return (
                <div
                  key={bucket.estado}
                  title={`${bucket.shortLabel}: ${bucket.count} (${bucket.percent}%)`}
                  className={`h-full transition-all duration-300 ${ESTADO_BAR_COLORS[bucket.tone].bar}`}
                  style={{ width: `${widthPct}%` }}
                />
              );
            })}
          </div>

          {activeEstados.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-sm text-slate-500 dark:text-slate-400">
              No hay contenedores en el rango seleccionado.
            </div>
          ) : (
            <div className="mt-4 flex-1 divide-y divide-slate-100 dark:divide-slate-800/80">
              {activeEstados.map((bucket) => {
                const palette = ESTADO_BAR_COLORS[bucket.tone];
                return (
                  <button
                    key={bucket.estado}
                    type="button"
                    onClick={() =>
                      onDrillToBitacora({ estadoFilter: bucket.estado })
                    }
                    className="group flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-slate-800 group-hover:text-blue-700 dark:text-slate-200 dark:group-hover:text-blue-400">
                        {bucket.shortLabel}
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${palette.bar}`}
                          style={{ width: `${bucket.percent}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-baseline gap-2 pl-2 font-mono text-xs tabular-nums shrink-0">
                      <span className={`font-semibold ${palette.text}`}>
                        {bucket.count}
                      </span>
                      <span className="w-9 text-right text-slate-500 dark:text-slate-400">
                        {bucket.percent}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4. Deep-Data Analytics Row (3 equal columns: Aging SLA, SAP/EWM Traceability, Weekly Activity) */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-3">
        {/* Panel A: Aging SLA Matrix */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Clock className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <span>Envejecimiento operativo (SLA muelle)</span>
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Contenedores abiertos según umbrales SOP-IMP-04
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {analytics.activeOpenCount} abiertos
            </span>
          </div>

          <div className="mt-4 flex-1 space-y-3.5">
            {analytics.agingBuckets.map((b) => {
              const barClass =
                b.tone === 'red'
                  ? 'bg-red-600 dark:bg-red-500'
                  : b.tone === 'amber'
                    ? 'bg-amber-500 dark:bg-amber-400'
                    : 'bg-emerald-600 dark:bg-emerald-500';
              const textClass =
                b.tone === 'red'
                  ? 'text-red-700 dark:text-red-400'
                  : b.tone === 'amber'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400';

              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onDrillToBitacora({ agingFilter: b.key })}
                  className="group block w-full text-left"
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <div>
                      <span className={`font-mono font-semibold ${textClass}`}>
                        {b.label}
                      </span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      <span className="text-slate-600 group-hover:text-slate-900 dark:text-slate-400 dark:group-hover:text-slate-200">
                        {b.sublabel}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {b.count}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        ({b.percent}%)
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                      style={{ width: `${b.percent}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-100 pt-3.5 text-center dark:divide-slate-800 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Promedio
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {analytics.avgAgingActive}d
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Mediana
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {analytics.medianAgingActive}d
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Máximo
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-red-600 dark:text-red-400 tabular-nums">
                {analytics.maxAgingActive}d
              </div>
            </div>
          </div>

          {analytics.oldestWithoutCcCode && (
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Más antiguo sin CC:</span>
              <button
                type="button"
                onClick={() => {
                  const rec = containerByCode.get(
                    analytics.oldestWithoutCcCode!.toUpperCase()
                  );
                  if (rec) onSelectContainer(rec);
                }}
                className="font-mono font-semibold text-slate-800 hover:text-blue-700 hover:underline dark:text-slate-200 dark:hover:text-blue-400 tabular-nums"
              >
                {analytics.oldestWithoutCcCode} ({analytics.maxAgingWithoutCc}d)
              </button>
            </div>
          )}
        </section>

        {/* Panel B: SAP / EWM Document Traceability Completeness */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                <FileCheck2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <span>Cobertura documental SAP / EWM</span>
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Integridad de registros ME80FN, VL31N, PRDI y HU 18 dígitos
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {analytics.avgPosPerContainer} PO/cont
            </span>
          </div>

          <div className="mt-4 flex-1 space-y-2.5">
            {analytics.sapDocCoverage.map((doc) => {
              const barColor =
                doc.percent >= 85
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : doc.percent >= 50
                    ? 'bg-blue-700 dark:bg-blue-500'
                    : 'bg-amber-500 dark:bg-amber-400';

              return (
                <div key={doc.key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {doc.label}
                      </span>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {doc.codeHint}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {doc.presentCount}/{metrics.totalRows}
                      </span>
                      <span className="w-8 text-right text-slate-500 dark:text-slate-400">
                        {doc.percent}%
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${doc.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{doc.extraStat || `${doc.missingCount} sin registro`}</span>
                    {doc.missingFilterTarget && doc.missingCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onDrillToBitacora({
                            docFilter: doc.missingFilterTarget,
                          })
                        }
                        className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        Faltan {doc.missingCount}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Panel C: Weekly Operational Activity Timeline (SVG Chart) */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                <BarChart3 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <span>Actividad semanal (última act.)</span>
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Cerrados Mov 101 vs. en curso · Selecciona una semana
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-emerald-600 dark:bg-emerald-500" />
                101
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-blue-600 dark:bg-blue-500" />
                Curso
              </span>
            </div>
          </div>

          {analytics.weeklyTimeline.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-xs text-slate-500 dark:text-slate-400">
              Sin fechas de actividad en el rango actual.
            </div>
          ) : (
            <>
              <div className="mt-4 flex-1">
                <div className="flex h-36 items-end justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                  {analytics.weeklyTimeline.map((wk) => {
                    const isSelected = activeWeekPoint?.weekKey === wk.weekKey;
                    const closedH = Math.round(
                      (wk.closed101 / maxWeeklyTotal) * 100
                    );
                    const openH = Math.round(
                      (wk.inProgress / maxWeeklyTotal) * 100
                    );
                    return (
                      <button
                        key={wk.weekKey}
                        type="button"
                        onClick={() => setSelectedWeekKey(wk.weekKey)}
                        onMouseEnter={() => setSelectedWeekKey(wk.weekKey)}
                        aria-label={`Semana ${wk.rangeLabel}: ${wk.total} contenedores (${wk.closed101} cerrados Mov 101, ${wk.inProgress} en curso)`}
                        className={`group flex h-full flex-1 flex-col items-center justify-end rounded-md px-1 pt-1 transition-colors ${
                          isSelected
                            ? 'bg-slate-100/90 dark:bg-slate-800/80'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <span className="mb-1 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          {wk.total}
                        </span>
                        <div className="flex h-24 w-full max-w-[30px] flex-col justify-end overflow-hidden rounded-t-sm bg-slate-100 dark:bg-slate-800/70">
                          {wk.inProgress > 0 && (
                            <div
                              className="w-full bg-blue-600 transition-all duration-200 dark:bg-blue-500"
                              style={{ height: `${openH}%` }}
                            />
                          )}
                          {wk.closed101 > 0 && (
                            <div
                              className="w-full bg-emerald-600 transition-all duration-200 dark:bg-emerald-500"
                              style={{ height: `${closedH}%` }}
                            />
                          )}
                        </div>
                        <span
                          className={`mt-1.5 font-mono text-[10px] tabular-nums whitespace-nowrap ${
                            isSelected
                              ? 'font-semibold text-slate-900 dark:text-slate-100'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {wk.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeWeekPoint && (
                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
                    <span className="font-medium">
                      Sem. {activeWeekPoint.rangeLabel}
                    </span>
                    <span className="font-mono text-[11px]">
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {activeWeekPoint.closed101} cerr. 101
                      </strong>{' '}
                      ·{' '}
                      <strong className="text-blue-700 dark:text-blue-400">
                        {activeWeekPoint.inProgress} en curso
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {activeWeekPoint.containers.slice(0, 6).map((code, idx) => {
                      const rec = containerByCode.get(code.toUpperCase());
                      return (
                        <React.Fragment key={`${code}-${idx}`}>
                          {idx > 0 && (
                            <span
                              className="text-slate-300 dark:text-slate-700"
                              aria-hidden="true"
                            >
                              ·
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => rec && onSelectContainer(rec)}
                            className="font-mono font-medium text-slate-700 hover:text-blue-700 hover:underline dark:text-slate-300 dark:hover:text-blue-400"
                          >
                            {code}
                          </button>
                        </React.Fragment>
                      );
                    })}
                    {activeWeekPoint.containers.length > 6 && (
                      <span className="font-mono">
                        +{activeWeekPoint.containers.length - 6} más
                      </span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* 5. Two-Column Action Queues (Control Calidad Aging & Mov 101 -> Mov 641 Dispatch Readiness) */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        {/* Left: Control Calidad / Muelle Aging Queue */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cola de espera Control Calidad (ZDescarga)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Compuerta Manual v1.5: sin CC aprobado el cierre y NCR quedan en $0.00
              </p>
            </div>
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/80 shrink-0">
              <button
                type="button"
                onClick={() => setCcQueueTab('all_without_cc')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  ccQueueTab === 'all_without_cc'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Todos ({ccQueues.allWithoutCc.length})
              </button>
              <button
                type="button"
                onClick={() => setCcQueueTab('paused_explicit')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  ccQueueTab === 'paused_explicit'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Pausa ({ccQueues.pausedExplicit.length})
              </button>
              <button
                type="button"
                onClick={() => setCcQueueTab('in_review')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  ccQueueTab === 'in_review'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Rev. CC ({ccQueues.inReview.length})
              </button>
            </div>
          </div>

          {activeCcQueueList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {ccQueueTab === 'in_review'
                ? 'No hay contenedores en revisión final de Control de Calidad.'
                : 'No hay contenedores detenidos sin Control de Calidad.'}
            </div>
          ) : (
            <div className="max-h-[380px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {activeCcQueueList.map(({ record, days }) => {
                const severityText =
                  days > 14
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : days >= 7
                      ? 'text-amber-700 dark:text-amber-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400';

                return (
                  <div
                    key={record.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectContainer(record)}
                          className="font-mono text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {record.contenedor}
                        </button>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${severityText}`}
                        >
                          <Clock className="h-3 w-3" />
                          {days}d ({days > 14 ? 'Crítico' : days >= 7 ? 'Alerta' : 'Reciente'})
                        </span>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {record.s5CierreRecepcion}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        Act. {record.fechaAct} ·{' '}
                        {record.observaciones || 'Sin observaciones'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWizardForContainer(record, 'control_calidad')
                      }
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
                    >
                      {ccQueueTab === 'in_review' ? 'Aprobar CC' : 'Registrar CC'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Mov 101 Closed -> Mov 641 Dispatch Readiness */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Preparación de despacho (Mov 101 → Mov 641)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Contenedores con recepción cuadrada listos para tiendas
              </p>
            </div>
            {blockedClosedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onQuickUnlockDispatch(blockedClosedIds)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Liberar {blockedClosedIds.length} a Mov 641</span>
              </button>
            )}
          </div>

          {dispatchQueueList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Aún no hay contenedores cerrados en Recepción (Mov 101).
            </div>
          ) : (
            <div className="max-h-[380px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {dispatchQueueList.map((record) => {
                const isLocked =
                  record.s6CierreDespacho === 'Bloqueado por Recepción';
                const isDone =
                  record.s6CierreDespacho === 'Cierre Despacho Listo';
                return (
                  <div
                    key={record.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectContainer(record)}
                          className="font-mono text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {record.contenedor}
                        </button>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            isDone
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isLocked
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {record.s6CierreDespacho}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        Mov 101 Cuadrado ·{' '}
                        {record.pedidoNac !== '-'
                          ? `Pedido ${record.pedidoNac}`
                          : 'Sin Pedido 41 registrado'}{' '}
                        · Act. {record.fechaAct}
                      </div>
                    </div>
                    {isLocked ? (
                      <button
                        type="button"
                        onClick={() => onQuickUnlockDispatch([record.id])}
                        className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70 dark:hover:text-emerald-200 whitespace-nowrap shrink-0"
                      >
                        Liberar 641
                      </button>
                    ) : !isDone ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWizardForContainer(record, 'despacho_tiendas')
                        }
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
                      >
                        Avanzar 641
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        Cerrado
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 6. Radar / NCR Monitor & Quick SAP Notification Copy Queue */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-2">
        {/* Radar & NCR Monitor */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Radar className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                <span>Saldos Radar (Parte B) y Faltantes NCR (40...)</span>
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {radarPendingList.length > 0 ? (
                  <>
                    Parte B: {analytics.parteBCasesCount} ({analytics.parteBUnits.toLocaleString('es-CR')} unds)
                    {' · '}
                    NCR 40...: {analytics.ncrCasesCount} ({analytics.ncrUnits.toLocaleString('es-CR')} unds)
                    {metrics.overdueRadarEtaCount > 0 && (
                      <>
                        {' · '}
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          {metrics.overdueRadarEtaCount} ETA vencida
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  'Cruza tu reporte RADAR para Parte B o registra faltantes físicos no entregados (NCR 40...).'
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {radarPendingList.length > 0 && (
                <button
                  type="button"
                  onClick={onFilterRadarPending}
                  className="text-xs font-medium text-slate-600 hover:text-blue-700 hover:underline dark:text-slate-300 dark:hover:text-blue-400 whitespace-nowrap"
                >
                  Bitácora
                </button>
              )}
              <button
                type="button"
                onClick={onOpenRadarModal}
                className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
              >
                <Radar className="h-3.5 w-3.5" />
                <span>Cruzar con Radar</span>
              </button>
            </div>
          </div>

          {radarPendingList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-8 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No hay importaciones con saldos Parte B ni faltantes NCR abiertos.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manual v1.5 §5.6: verifica siempre Parte B en RADAR antes de emitir NCR 40... en ME21N.
              </p>
            </div>
          ) : (
            <div className="max-h-[340px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {radarPendingList.map((record) => {
                const overdue = isRadarEtaOverdue(record);
                const isNcrShortage =
                  isUnshippedShortage(record) ||
                  record.s5CierreRecepcion === 'Discrepancia / NCR (40...)';
                const pendingUnits = record.radarUnidadesPendientes ?? 0;
                const estadoRadar = getRadarEstado(record);
                return (
                  <div
                    key={record.id}
                    className="flex flex-col justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectContainer(record)}
                          className="font-mono text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {record.contenedor}
                        </button>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            isNcrShortage || overdue
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {pendingUnits.toLocaleString('es-CR')}{' '}
                          {isNcrShortage ? 'unds NCR' : 'unds Parte B'}
                        </span>
                        {isNcrShortage && record.radarBultosPendientes ? (
                          <>
                            <span
                              className="text-slate-300 dark:text-slate-700"
                              aria-hidden="true"
                            >
                              ·
                            </span>
                            <span className="font-mono text-xs text-red-600/90 dark:text-red-400 tabular-nums">
                              {record.radarBultosPendientes} bultos
                            </span>
                          </>
                        ) : null}
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            isNcrShortage
                              ? 'text-red-700 dark:text-red-300'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {estadoRadar}
                        </span>
                        {!isNcrShortage && record.radarEta && (
                          <>
                            <span
                              className="text-slate-300 dark:text-slate-700"
                              aria-hidden="true"
                            >
                              ·
                            </span>
                            <span
                              className={`font-mono text-xs tabular-nums ${
                                overdue
                                  ? 'font-semibold text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              ETA {record.radarEta}
                              {overdue ? ' (Vencida)' : ''}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        {!isNcrShortage && record.radarRelacionados
                          ? `Relacionado: ${record.radarRelacionados} · `
                          : ''}
                        {record.radarReferencia ||
                          record.observaciones ||
                          (isNcrShortage
                            ? 'Flujo NCR: PACK AC03 → RFUI 427 → 522 → Q3 → ME21N'
                            : 'Sin referencia de Radar')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onQuickReconcileRadar(record.id)}
                        className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70 dark:hover:text-emerald-200 whitespace-nowrap"
                      >
                        Conciliar 0 Dif
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWizardForContainer(record, 'radar_saldo')
                        }
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap"
                      >
                        Actualizar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Quick SAP Notification Copy Queue */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cola rápida de notificaciones SAP (Entrega VL31N)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Aviso estándar SOP-IMP-03 listo para copiar a WhatsApp, Teams o correo
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateNotifications}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap shrink-0"
            >
              <span>Ver cola ({metrics.pendingNotifications})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {sapNotifPreview.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Todas las notificaciones SAP con entrega VL31N fueron marcadas como enviadas.
            </div>
          ) : (
            <div className="max-h-[340px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {sapNotifPreview.map((c) => {
                const msg = computeSapNotification(c);
                const isCopied = copiedId === c.id;
                return (
                  <div
                    key={c.id}
                    className="flex flex-col justify-between gap-3 px-5 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <button
                          type="button"
                          onClick={() => onSelectContainer(c)}
                          className="font-mono font-semibold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {c.contenedor}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">VL31N {c.entregaVl31n}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate font-mono">HU {c.hu}</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-700 dark:text-slate-300">
                        {msg}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCopySapMessage(c)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar aviso</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
