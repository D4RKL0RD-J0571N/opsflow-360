export type Stage1Aduana =
  | 'DUA y Docs Listos'
  | 'En Radar / Tránsito'
  | 'Pendiente Docs';

export type Stage2IngresoSap =
  | 'Listo y Notificado'
  | 'Pendiente Ingreso SAP'
  | 'En Proceso EWM/RFUI'
  | 'Sin Doc. 18... Aún';

export type Stage3MontajeCiegas =
  | 'Listo (Solo Doc. Proveedor)'
  | 'Listo (Completo)'
  | 'En Cola A Ciegas'
  | 'Pendiente';

export type Stage4ControlCalidad =
  | 'CC Aprobado (ZDescarga)'
  | 'Pendiente Revisión Final CC'
  | 'Sin CC (Espera Muelle)';

export type Stage5CierreRecepcion =
  | 'Cuadrado (0 Diferencias)'
  | 'Pausa sin Control Calidad'
  | 'Pendiente Revisión CC'
  | 'Parcial / Pendiente Parte B'
  | 'Discrepancia / NCR (40...)'
  | 'Pendiente Cierre';

export type Stage6CierreDespacho =
  | 'Cierre Despacho Listo'
  | 'Pre-Cableado 80% (Listo Mov 641)'
  | 'En Distribución Tiendas'
  | 'Bloqueado por Recepción';

export type SaludoOption = 'Buenos días' | 'Buenas tardes' | '-';

export type RadarEstado =
  | 'Sin Saldos (Completo)'
  | 'Con Saldo Pendiente (Radar)'
  | 'Pendiente Arribo Parte B'
  | 'En Muelle / Descarga Parte B'
  | 'Faltante No Entregado (NCR / Reclamo)'
  | 'NCR / Nota de Crédito Aplicada'
  | 'Conciliado 0 Dif (Radar)';

export type EstadoMaestro =
  | '7. Cierre Total (Recep + Desp)'
  | '6. Recepción Cerrada (Listo Recep.)'
  | '6. Recepción Cerrada con NCR'
  | '6. Recepción Parcial (Pend. Parte B)'
  | '5. En Auditoría Control Calidad'
  | '4. Pausa sin CC (Montado a Ciegas)'
  | '3. Ingresado SAP (Espera Cierre)'
  | '2. Doc SAP Listo (Pend. Ingreso)'
  | '1. En Cola Conteo a Ciegas';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  changes: Array<{ field: string; from: string; to: string }>;
}

export interface ContainerRecord {
  id: string;
  rowIndex?: number;
  numero: number;
  contenedor: string;
  fechaCreacion?: string; // YYYY-MM-DD (fecha en que se agregó al control)
  fechaAct: string; // YYYY-MM-DD (fecha de última actualización)
  po: string;
  pedidoNac: string;
  entregaVl31n: string;
  docEntregaEwm: string;
  hu: string;
  s1Aduana: Stage1Aduana;
  s2IngresoSap: Stage2IngresoSap;
  s3MontajeCiegas: Stage3MontajeCiegas;
  s4ControlCalidad: Stage4ControlCalidad;
  s5CierreRecepcion: Stage5CierreRecepcion;
  s6CierreDespacho: Stage6CierreDespacho;
  observaciones: string;
  saludo: SaludoOption;
  notas: string;
  notificadoEn?: string;
  // Radar & Pending Balances (Columns T:Z)
  radarEstado?: RadarEstado;
  radarUnidadesTotal?: number | null;
  radarUnidadesRecibidas?: number | null;
  radarUnidadesPendientes?: number;
  radarBultosPendientes?: number | null;
  radarEta?: string; // YYYY-MM-DD or ''
  radarRelacionados?: string;
  radarReferencia?: string;
  historial: AuditLogEntry[];
}

export type MilestoneId =
  | 'arribo_dua'
  | 'ingreso_sap'
  | 'montaje_ciegas'
  | 'control_calidad'
  | 'cierre_recepcion'
  | 'despacho_tiendas'
  | 'radar_saldo';

export type ActiveView =
  | 'dashboard'
  | 'bitacora'
  | 'notificaciones'
  | 'higiene';

export type HygieneIssueType =
  | 'DUPLICATE_ID'
  | 'CLOSED_STILL_BLOCKED_DISPATCH'
  | 'NOTES_STAGE_CONFLICT'
  | 'MISSING_SAP_DOCS'
  | 'CLOSED_WITH_PENDING_RADAR'
  | 'OVERDUE_RADAR_ETA'
  | 'SPLIT_SUFFIX_WITHOUT_RADAR';

export interface HygieneIssue {
  id: string;
  type: HygieneIssueType;
  severity: 'critical' | 'warning';
  title: string;
  description: string;
  containerIds: string[];
  containerLabel: string;
  suggestedActionLabel: string;
}

export interface StageFunnelMetric {
  stageNumber: number;
  key: keyof Pick<
    ContainerRecord,
    | 's1Aduana'
    | 's2IngresoSap'
    | 's3MontajeCiegas'
    | 's4ControlCalidad'
    | 's5CierreRecepcion'
    | 's6CierreDespacho'
  >;
  label: string;
  shortLabel: string;
  sopRef: string;
  total: number;
  completed: number;
  pending: number;
  percent: number;
  dropFromPrev: number; // percentage point drop vs previous stage (<= 0)
}

export interface EstadoMaestroBucket {
  estado: EstadoMaestro;
  shortLabel: string;
  level: number;
  count: number;
  percent: number;
  tone: 'emerald' | 'blue' | 'amber' | 'red' | 'slate';
}

export interface AgingBucketMetric {
  key: 'recent_6' | 'warning_7_14' | 'critical_14';
  label: string;
  sublabel: string;
  count: number;
  percent: number;
  tone: 'emerald' | 'amber' | 'red';
}

export interface SapDocCoverageItem {
  key: 'po' | 'pedidoNac' | 'vl31n' | 'ewm' | 'hu' | 'fullChain';
  label: string;
  codeHint: string;
  presentCount: number;
  missingCount: number;
  percent: number;
  extraStat?: string;
  missingFilterTarget?: 'missing_po' | 'missing_vl31n' | 'missing_hu';
}

export interface WeeklyThroughputPoint {
  weekKey: string;
  label: string;
  rangeLabel: string;
  total: number;
  closed101: number;
  inProgress: number;
  containers: string[];
}

export interface StageBottleneckInfo {
  fromStageShort: string;
  toStageShort: string;
  targetStageKey: StageFunnelMetric['key'];
  dropPoints: number; // positive magnitude e.g. 65
  stalledCount: number;
}

export interface DashboardAnalytics {
  recepClosureRate: number;
  despClosureRate: number;
  activeInPipeline: number;
  blockedWithoutCcTotal: number;
  sinCcPendingClosure: number;
  agedWithoutCcCritical: number;
  agedWithoutCcWarning: number;
  agedWithoutCcRecent: number;
  avgAgingWithoutCc: number;
  maxAgingWithoutCc: number;
  oldestWithoutCcCode: string | null;
  // Aging across all active (non-closed-total) containers
  activeOpenCount: number;
  avgAgingActive: number;
  medianAgingActive: number;
  maxAgingActive: number;
  agingBuckets: AgingBucketMetric[];
  // Exposure split: Radar Parte B vs NCR (40...)
  parteBCasesCount: number;
  parteBUnits: number;
  parteBOverdueCount: number;
  ncrCasesCount: number;
  ncrUnits: number;
  ncrBultos: number;
  reconciledRadarCount: number;
  // Container & SAP volume topology
  singleContainersCount: number;
  splitContainersCount: number;
  doubleContainersCount: number;
  totalUniquePos: number;
  totalUniquePedidos41: number;
  multiPoContainersCount: number;
  multi41ContainersCount: number;
  avgPosPerContainer: number;
  invalidHuCount: number;
  fullSapChainCount: number;
  fullSapChainPercent: number;
  // Deep breakdown series
  bottleneck: StageBottleneckInfo | null;
  estadoDistribution: EstadoMaestroBucket[];
  sapDocCoverage: SapDocCoverageItem[];
  weeklyTimeline: WeeklyThroughputPoint[];
}

export interface DashboardMetrics {
  totalRows: number;
  uniqueCount: number;
  duplicateGroupCount: number;
  sapReady: number;
  sapPending: number;
  montajeReady: number;
  montajeQueue: number;
  pausedWithoutCc: number;
  agedPausedCritical: number; // >14 days
  agedPausedWarning: number; // 7-14 days
  inCcReview: number;
  closedRecep: number;
  closedDesp: number;
  unlockedForDispatch: number;
  lockedDespiteClosed: number;
  pendingNotifications: number;
  containersWithPendingRadar: number;
  totalPendingRadarUnits: number;
  overdueRadarEtaCount: number;
  globalPortfolioPercent: number;
  funnel: StageFunnelMetric[];
}

export type DashboardAgingDrill = 'all' | 'critical_14' | 'warning_7_14' | 'recent_6';
export type DashboardDocDrill =
  | 'all'
  | 'with_vl31n'
  | 'missing_vl31n'
  | 'missing_hu'
  | 'missing_po'
  | 'with_ncr'
  | 'overdue_eta';

export interface TableDrillRequest {
  id: number;
  quickFilter?:
    | 'all'
    | 'paused_cc'
    | 'review_cc'
    | 'closed_101'
    | 'ready_641'
    | 'radar_pending'
    | 'duplicates';
  estadoFilter?: 'all' | EstadoMaestro;
  agingFilter?: DashboardAgingDrill;
  docFilter?: DashboardDocDrill;
  searchQuery?: string;
}

export const CATALOGOS = {
  s1Aduana: [
    'DUA y Docs Listos',
    'En Radar / Tránsito',
    'Pendiente Docs',
  ] as Stage1Aduana[],
  s2IngresoSap: [
    'Listo y Notificado',
    'Pendiente Ingreso SAP',
    'En Proceso EWM/RFUI',
    'Sin Doc. 18... Aún',
  ] as Stage2IngresoSap[],
  s3MontajeCiegas: [
    'Listo (Solo Doc. Proveedor)',
    'Listo (Completo)',
    'En Cola A Ciegas',
    'Pendiente',
  ] as Stage3MontajeCiegas[],
  s4ControlCalidad: [
    'CC Aprobado (ZDescarga)',
    'Pendiente Revisión Final CC',
    'Sin CC (Espera Muelle)',
  ] as Stage4ControlCalidad[],
  s5CierreRecepcion: [
    'Cuadrado (0 Diferencias)',
    'Pausa sin Control Calidad',
    'Pendiente Revisión CC',
    'Parcial / Pendiente Parte B',
    'Discrepancia / NCR (40...)',
    'Pendiente Cierre',
  ] as Stage5CierreRecepcion[],
  s6CierreDespacho: [
    'Cierre Despacho Listo',
    'Pre-Cableado 80% (Listo Mov 641)',
    'En Distribución Tiendas',
    'Bloqueado por Recepción',
  ] as Stage6CierreDespacho[],
  saludos: ['Buenos días', 'Buenas tardes', '-'] as SaludoOption[],
  radarEstados: [
    'Sin Saldos (Completo)',
    'Con Saldo Pendiente (Radar)',
    'Pendiente Arribo Parte B',
    'En Muelle / Descarga Parte B',
    'Faltante No Entregado (NCR / Reclamo)',
    'NCR / Nota de Crédito Aplicada',
    'Conciliado 0 Dif (Radar)',
  ] as RadarEstado[],
};

export const FIELD_LABELS: Record<string, string> = {
  contenedor: 'Contenedor',
  fechaCreacion: 'Fecha de creación',
  fechaAct: 'Fecha de actualización',
  po: 'PO (43...)',
  pedidoNac: 'Pedido Nac. (41...)',
  entregaVl31n: 'Entrega VL31N (18...)',
  docEntregaEwm: 'Doc. Entrega EWM',
  hu: 'HU (18 díg)',
  s1Aduana: '1. Aduana y DUA',
  s2IngresoSap: '2. Ingreso SAP / EWM',
  s3MontajeCiegas: '3. Montaje a Ciegas',
  s4ControlCalidad: '4. Control Calidad',
  s5CierreRecepcion: '5. Cierre Recepción (101)',
  s6CierreDespacho: '6. Cierre Despacho (641)',
  observaciones: 'Observaciones',
  saludo: 'Saludo',
  notas: 'Notas',
  radarEstado: 'Estado Saldo / NCR / Radar',
  radarUnidadesTotal: 'Unds. Facturadas / Total',
  radarUnidadesRecibidas: 'Unds. Recibidas',
  radarUnidadesPendientes: 'Unds. Pendientes / Faltantes',
  radarBultosPendientes: 'Bultos Pend. / Faltantes',
  radarEta: 'ETA Radar',
  radarRelacionados: 'Contenedores Relacionados',
  radarReferencia: 'Referencia Radar / NCR',
};
