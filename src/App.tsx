import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, X } from 'lucide-react';
import {
  ActiveView,
  AuditLogEntry,
  ContainerRecord,
  HygieneIssue,
  MilestoneId,
  SaludoOption,
  StageFunnelMetric,
  TableDrillRequest,
} from './types/operations';
import {
  DEFAULT_SPREADSHEET_ID,
  INITIAL_CONTAINERS,
} from './data/initialContainers';
import {
  analyzeHygiene,
  computeDashboardMetrics,
  computeFieldDiff,
  computeSapNotification,
  formatPoList,
  getFechaCreacion,
  getTodayIso,
  parseSapDeliveryLinks,
  serializeSapDeliveryLinks,
} from './lib/workflowEngine';
import {
  exportUpgradedWorkbook,
  importWorkbookFile,
} from './lib/excelService';
import {
  googleSignIn,
  googleSignOut,
  initAuth,
} from './lib/googleAuth';
import {
  fetchSpreadsheetMetadata,
  pullContainersFromGoogleSheet,
  pushContainersToGoogleSheet,
  SheetMetadata,
} from './lib/googleSheetsService';
import {
  Sidebar,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SidebarMode,
} from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import {
  ContainerTableView,
  StageDrillFilter,
  TableQuickFilter,
} from './components/ContainerTableView';
import { ContainerDrawer } from './components/ContainerDrawer';
import { MilestoneWizardModal } from './components/MilestoneWizardModal';
import {
  RadarBatchUpdate,
  RadarCrossCheckModal,
} from './components/RadarCrossCheckModal';
import { SapNotificationsView } from './components/SapNotificationsView';
import { HygieneAndSyncView } from './components/HygieneAndSyncView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { OfflineIndicator } from './components/OfflineIndicator';

const STORAGE_KEY = 'opsflow360_containers_v1';
const SHEET_ID_KEY = 'opsflow360_sheet_id_v1';
const THEME_KEY = 'opsflow360_theme_v1';
const SIDEBAR_KEY = 'opsflow360_sidebar_v1';

function nowTimestamp(): string {
  const d = new Date();
  return d.toLocaleTimeString('es-CR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renumberContainers(list: ContainerRecord[]): ContainerRecord[] {
  return list.map((item, idx) => ({
    ...item,
    numero: idx + 1,
    fechaCreacion: getFechaCreacion(item),
  }));
}

export default function App() {
  const [containers, setContainers] = useState<ContainerRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return renumberContainers(parsed);
        }
      }
    } catch {
      // Fallback to seed data
    }
    return renumberContainers(INITIAL_CONTAINERS);
  });

  const [spreadsheetId, setSpreadsheetId] = useState<string>(() => {
    try {
      return localStorage.getItem(SHEET_ID_KEY) || DEFAULT_SPREADSHEET_ID;
    } catch {
      return DEFAULT_SPREADSHEET_ID;
    }
  });

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIDEBAR_KEY) || '{}');
      if (
        saved.mode === 'expanded' ||
        saved.mode === 'compact' ||
        saved.mode === 'hidden'
      ) {
        return saved.mode;
      }
    } catch {
      // Ignore storage errors
    }
    return 'expanded';
  });

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIDEBAR_KEY) || '{}');
      if (typeof saved.width === 'number' && Number.isFinite(saved.width)) {
        return Math.min(
          SIDEBAR_MAX_WIDTH,
          Math.max(SIDEBAR_MIN_WIDTH, Math.round(saved.width))
        );
      }
    } catch {
      // Ignore storage errors
    }
    return SIDEBAR_DEFAULT_WIDTH;
  });

  const lastVisibleSidebarModeRef = useRef<'expanded' | 'compact'>(
    sidebarMode === 'compact' ? 'compact' : 'expanded'
  );

  const handleChangeSidebarMode = useCallback((nextMode: SidebarMode) => {
    if (nextMode !== 'hidden') {
      lastVisibleSidebarModeRef.current = nextMode;
    }
    setSidebarMode(nextMode);
  }, []);

  const handleToggleSidebarHidden = useCallback(() => {
    setSidebarMode((prev) => {
      if (prev === 'hidden') {
        return lastVisibleSidebarModeRef.current;
      }
      lastVisibleSidebarModeRef.current = prev;
      return 'hidden';
    });
  }, []);

  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<TableQuickFilter>('all');
  const [stageDrillFilter, setStageDrillFilter] =
    useState<StageDrillFilter | null>(null);
  const [tableDrillRequest, setTableDrillRequest] =
    useState<TableDrillRequest | null>(null);
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(
    null
  );

  // Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardContainer, setWizardContainer] =
    useState<ContainerRecord | null>(null);
  const [wizardMilestone, setWizardMilestone] = useState<MilestoneId | null>(
    null
  );
  const [wizardMode, setWizardMode] = useState<'update' | 'create'>('update');
  const [wizardInitialNewCode, setWizardInitialNewCode] = useState('');
  const [radarModalOpen, setRadarModalOpen] = useState(false);

  // Clipboard & toast feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Google Auth & Sheets state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [sheetsConnected, setSheetsConnected] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [isSyncLoading, setIsSyncLoading] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Explicit Confirmation Dialog state (mandatory for Google Sheets writes & destructive deletes)
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    details: string[];
    confirmLabel: string;
    tone: 'primary' | 'danger';
    onConfirm: () => Promise<void> | void;
  }>({
    open: false,
    title: '',
    description: '',
    details: [],
    confirmLabel: 'Confirmar',
    tone: 'primary',
    onConfirm: () => {},
  });
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  // Persist containers locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(containers));
    } catch {
      // Ignore storage quota errors
    }
  }, [containers]);

  useEffect(() => {
    try {
      localStorage.setItem(SHEET_ID_KEY, spreadsheetId);
    } catch {
      // Ignore
    }
  }, [spreadsheetId]);

  // Persist sidebar mode & width
  useEffect(() => {
    try {
      localStorage.setItem(
        SIDEBAR_KEY,
        JSON.stringify({ mode: sidebarMode, width: sidebarWidth })
      );
    } catch {
      // Ignore
    }
  }, [sidebarMode, sidebarWidth]);

  // Keyboard shortcut: Ctrl+B / Cmd+B toggles hiding the sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        handleToggleSidebarHidden();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleSidebarHidden]);

  // Initialize Firebase Auth listener (clears in-memory access token on sign-out)
  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setGoogleUser(user);
        setSheetsConnected(true);
      },
      () => {
        setGoogleUser(null);
        setSheetsConnected(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const metrics = useMemo(() => computeDashboardMetrics(containers), [containers]);
  const hygieneIssues = useMemo(() => analyzeHygiene(containers), [containers]);

  const selectedContainer = useMemo(
    () => containers.find((c) => c.id === selectedContainerId) || null,
    [containers, selectedContainerId]
  );

  // Mutations
  const handleCommitUpdate = (
    containerId: string,
    patch: Partial<ContainerRecord>,
    actionLabel: string
  ) => {
    const today = getTodayIso();
    setContainers((prev) =>
      prev.map((c) => {
        if (c.id !== containerId) return c;
        const effectivePatch: Partial<ContainerRecord> = {
          fechaAct: today,
          ...patch,
        };
        const diffs = computeFieldDiff(c, effectivePatch);
        const logEntry: AuditLogEntry = {
          id: `log-${Date.now()}`,
          timestamp: today,
          actor: googleUser?.displayName || 'Operador Local',
          action: actionLabel,
          changes: diffs.map((d) => ({ field: d.label, from: d.from, to: d.to })),
        };
        return {
          ...c,
          ...effectivePatch,
          fechaCreacion: effectivePatch.fechaCreacion || getFechaCreacion(c),
          historial: [logEntry, ...c.historial].slice(0, 25),
        };
      })
    );
    setHasUnsyncedChanges(true);
    showToast(`Actualización aplicada: ${actionLabel}`);
  };

  const handleCommitCreate = (
    record: Omit<ContainerRecord, 'id' | 'numero' | 'historial'>,
    actionLabel: string
  ) => {
    const today = getTodayIso();
    const fechaCreacion = record.fechaCreacion || today;
    const fechaAct = record.fechaAct || today;
    const logEntry: AuditLogEntry = {
      id: `log-${Date.now()}`,
      timestamp: fechaCreacion,
      actor: googleUser?.displayName || 'Operador Local',
      action: actionLabel,
      changes: [
        { field: 'Contenedor', from: 'Nuevo', to: record.contenedor },
        { field: 'Fecha de creación', from: '—', to: fechaCreacion },
      ],
    };
    setContainers((prev) =>
      renumberContainers([
        ...prev,
        {
          ...record,
          fechaCreacion,
          fechaAct,
          id: `cnt-${Date.now()}`,
          numero: prev.length + 1,
          historial: [logEntry],
        },
      ])
    );
    setHasUnsyncedChanges(true);
    showToast(`Contenedor ${record.contenedor} registrado en bitácora.`);
  };

  const handleQuickUnlockDispatch = (containerIds: string[]) => {
    const today = getTodayIso();
    const idSet = new Set(containerIds);
    setContainers((prev) =>
      prev.map((c) => {
        if (!idSet.has(c.id)) return c;
        const patch: Partial<ContainerRecord> = {
          fechaAct: today,
          s6CierreDespacho: 'Pre-Cableado 80% (Listo Mov 641)',
        };
        const logEntry: AuditLogEntry = {
          id: `log-${Date.now()}-${c.id}`,
          timestamp: today,
          actor: googleUser?.displayName || 'Operador Local',
          action: 'Desbloqueo rápido a Mov 641',
          changes: [
            {
              field: '6. Cierre Despacho (641)',
              from: c.s6CierreDespacho,
              to: 'Pre-Cableado 80% (Listo Mov 641)',
            },
          ],
        };
        return { ...c, ...patch, historial: [logEntry, ...c.historial].slice(0, 25) };
      })
    );
    setHasUnsyncedChanges(true);
    showToast(
      containerIds.length === 1
        ? 'Contenedor desbloqueado a Pre-Cableado 80% (Listo Mov 641).'
        : `${containerIds.length} contenedores liberados para Despacho (Mov 641).`
    );
  };

  const handleApplyRadarBatch = (
    updates: RadarBatchUpdate[],
    newContainers: Array<Omit<ContainerRecord, 'id' | 'numero' | 'historial'>>
  ) => {
    const today = getTodayIso();
    const updateMap = new Map(updates.map((u) => [u.containerId, u]));
    const actor = googleUser?.displayName || 'Operador Local';

    setContainers((prev) => {
      const updated = prev.map((c) => {
        const u = updateMap.get(c.id);
        if (!u) return c;
        const effectivePatch: Partial<ContainerRecord> = {
          fechaAct: today,
          ...u.patch,
        };
        const diffs = computeFieldDiff(c, effectivePatch);
        const logEntry: AuditLogEntry = {
          id: `radar-${Date.now()}-${c.id}`,
          timestamp: today,
          actor,
          action: u.summary,
          changes: diffs.map((d) => ({ field: d.label, from: d.from, to: d.to })),
        };
        return {
          ...c,
          ...effectivePatch,
          fechaCreacion: effectivePatch.fechaCreacion || getFechaCreacion(c),
          historial: [logEntry, ...c.historial].slice(0, 25),
        };
      });

      const created: ContainerRecord[] = newContainers.map((rec, idx) => {
        const fechaCreacion = rec.fechaCreacion || today;
        return {
          ...rec,
          fechaCreacion,
          fechaAct: rec.fechaAct || today,
          id: `cnt-radar-${Date.now()}-${idx}`,
          numero: updated.length + idx + 1,
          historial: [
            {
              id: `radar-create-${Date.now()}-${idx}`,
              timestamp: fechaCreacion,
              actor,
              action: 'Alta automática desde Cruce Radar',
              changes: [
                { field: 'Contenedor', from: 'Nuevo', to: rec.contenedor },
                { field: 'Fecha de creación', from: '—', to: fechaCreacion },
              ],
            },
          ],
        };
      });

      return renumberContainers([...updated, ...created]);
    });

    setHasUnsyncedChanges(true);
    showToast(
      `Cruce Radar aplicado: ${updates.length} actualizados${
        newContainers.length > 0 ? ` y ${newContainers.length} nuevos registrados` : ''
      }.`
    );
  };

  const handleQuickReconcileRadar = (containerId: string) => {
    handleCommitUpdate(
      containerId,
      {
        fechaAct: getTodayIso(),
        radarEstado: 'Conciliado 0 Dif (Radar)',
        radarUnidadesPendientes: 0,
        radarBultosPendientes: 0,
      },
      'Saldo Radar conciliado (0 diferencias)'
    );
  };

  const handleJumpToRelatedContainer = (code: string) => {
    const normalized = code.trim().toUpperCase();
    const existing = containers.find(
      (c) => c.contenedor.trim().toUpperCase() === normalized
    );
    if (existing) {
      setSelectedContainerId(existing.id);
      return;
    }
    setWizardContainer(null);
    setWizardMilestone('arribo_dua');
    setWizardMode('create');
    setWizardInitialNewCode(normalized);
    setWizardOpen(true);
  };

  const handleMergeDuplicateGroup = (containerIds: string[]) => {
    const group = containers.filter((c) => containerIds.includes(c.id));
    if (group.length < 2) return;

    // Sort by newest fechaAct first, then merge non-empty SAP fields from older rows
    const sorted = [...group].sort((a, b) => b.fechaAct.localeCompare(a.fechaAct));
    const pickValue = (vals: string[], fallback = '-') =>
      vals.find((v) => v && v.trim() !== '' && v.trim() !== '-') || fallback;

    const combineTokenLists = (vals: string[]) =>
      formatPoList(
        vals.flatMap((v) =>
          v && v !== '-'
            ? v
                .split('/')
                .map((s) => s.trim())
                .filter((s) => s && s !== '-')
            : []
        )
      );

    const seenLinkKeys = new Set<string>();
    const combinedLinks: Array<{ vl31n: string; ewm: string; hu: string }> = [];
    for (const row of sorted) {
      for (const link of parseSapDeliveryLinks(row.entregaVl31n, row.docEntregaEwm, row.hu)) {
        const key = `${link.vl31n}|${link.ewm}|${link.hu}`;
        if (!seenLinkKeys.has(key)) {
          seenLinkKeys.add(key);
          combinedLinks.push({ vl31n: link.vl31n, ewm: link.ewm, hu: link.hu });
        }
      }
    }
    const serializedLinks = serializeSapDeliveryLinks(combinedLinks);

    const earliestCreation =
      group
        .map((r) => getFechaCreacion(r))
        .sort()[0] || getTodayIso();

    const merged: ContainerRecord = {
      ...sorted[0],
      fechaCreacion: earliestCreation,
      po: combineTokenLists(sorted.map((r) => r.po)),
      pedidoNac: combineTokenLists(sorted.map((r) => r.pedidoNac)),
      entregaVl31n: serializedLinks.entregaVl31n,
      docEntregaEwm: serializedLinks.docEntregaEwm,
      hu: serializedLinks.hu,
      saludo: (pickValue(sorted.map((r) => r.saludo), '-') as SaludoOption),
      observaciones: Array.from(
        new Set(sorted.map((r) => r.observaciones.trim()).filter(Boolean))
      ).join(' | '),
      notas: Array.from(
        new Set(sorted.map((r) => r.notas.trim()).filter(Boolean))
      ).join(' | '),
      fechaAct: getTodayIso(),
      historial: [
        {
          id: `merge-${Date.now()}`,
          timestamp: getTodayIso(),
          actor: googleUser?.displayName || 'Operador Local',
          action: `Fusión de ${group.length} filas duplicadas (#${group
            .map((g) => g.numero)
            .join(', #')})`,
          changes: [
            {
              field: 'PO / VL31N / HU',
              from: `${group.length} filas separadas`,
              to: 'Registro único consolidado',
            },
          ],
        },
        ...sorted.flatMap((r) => r.historial),
      ].slice(0, 25),
    };

    const removeSet = new Set(containerIds.slice(1));
    const keepId = containerIds[0];
    setContainers((prev) =>
      renumberContainers(
        prev
          .filter((c) => !removeSet.has(c.id))
          .map((c) => (c.id === keepId ? { ...merged, id: keepId } : c))
      )
    );
    setHasUnsyncedChanges(true);
    showToast(
      `Duplicado ${merged.contenedor} fusionado en 1 registro único conservando POs, VL31N y HU.`
    );
  };

  const handleApplyHygieneFix = (issue: HygieneIssue) => {
    if (issue.type === 'CLOSED_STILL_BLOCKED_DISPATCH') {
      handleQuickUnlockDispatch(issue.containerIds);
      return;
    }
    if (issue.type === 'MISSING_SAP_DOCS') {
      setQuickFilter('all');
      setStageDrillFilter(null);
      setActiveView('bitacora');
      return;
    }
    if (issue.type === 'CLOSED_WITH_PENDING_RADAR') {
      const targetId = issue.containerIds[0];
      const target = containers.find((c) => c.id === targetId);
      if (!target) return;
      handleCommitUpdate(
        target.id,
        {
          s5CierreRecepcion: 'Parcial / Pendiente Parte B',
          fechaAct: getTodayIso(),
        },
        'Corrección Higiene: Recepción ajustada a Parcial por saldo Radar abierto'
      );
      return;
    }
    if (issue.type === 'OVERDUE_RADAR_ETA') {
      setQuickFilter('radar_pending');
      setStageDrillFilter(null);
      setActiveView('bitacora');
      return;
    }
    if (issue.type === 'SPLIT_SUFFIX_WITHOUT_RADAR') {
      setSearchQuery('-1');
      setQuickFilter('all');
      setStageDrillFilter(null);
      setActiveView('bitacora');
      return;
    }
    if (issue.type === 'NOTES_STAGE_CONFLICT') {
      const targetId = issue.containerIds[0];
      const target = containers.find((c) => c.id === targetId);
      if (!target) return;

      if (target.s5CierreRecepcion === 'Cuadrado (0 Diferencias)') {
        handleCommitUpdate(
          target.id,
          { s1Aduana: 'DUA y Docs Listos', fechaAct: getTodayIso() },
          'Corrección Higiene: DUA alineado a Recepción Cerrada'
        );
      } else {
        handleCommitUpdate(
          target.id,
          {
            s1Aduana: 'DUA y Docs Listos',
            s3MontajeCiegas: 'Listo (Completo)',
            s4ControlCalidad: 'CC Aprobado (ZDescarga)',
            s5CierreRecepcion: 'Cuadrado (0 Diferencias)',
            s6CierreDespacho:
              target.s6CierreDespacho === 'Bloqueado por Recepción'
                ? 'Pre-Cableado 80% (Listo Mov 641)'
                : target.s6CierreDespacho,
            fechaAct: getTodayIso(),
          },
          'Corrección Higiene: Etapas alineadas con cierre completado'
        );
      }
    }
  };

  const handleCopySapMessage = async (c: ContainerRecord) => {
    const msg = computeSapNotification(c);
    if (msg === '-') return;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(c.id);
      setTimeout(() => setCopiedId((prev) => (prev === c.id ? null : prev)), 1800);
      showToast(`Notificación SAP de ${c.contenedor} copiada al portapapeles.`);
    } catch {
      showToast('No se pudo acceder al portapapeles del navegador.');
    }
  };

  const handleUpdateSaludo = (id: string, saludo: SaludoOption) => {
    setContainers((prev) =>
      prev.map((c) => (c.id === id ? { ...c, saludo } : c))
    );
    setHasUnsyncedChanges(true);
  };

  const handleToggleNotified = (id: string) => {
    setContainers((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              notificadoEn: c.notificadoEn ? undefined : `${getTodayIso()} ${nowTimestamp()}`,
            }
          : c
      )
    );
  };

  // Delete container with explicit confirmation dialog
  const handleRequestDeleteContainer = (target: ContainerRecord) => {
    setConfirmState({
      open: true,
      title: `¿Eliminar ${target.contenedor} de la bitácora?`,
      description:
        'Esta acción eliminará la fila localmente. Si sincronizas después con Google Sheets, también se removerá al confirmar la escritura.',
      details: [
        `Contenedor: ${target.contenedor} (Fila #${target.numero})`,
        `Última actualización: ${target.fechaAct}`,
        `Entrega VL31N: ${target.entregaVl31n} · HU: ${target.hu}`,
      ],
      confirmLabel: 'Eliminar contenedor',
      tone: 'danger',
      onConfirm: () => {
        setContainers((prev) =>
          renumberContainers(prev.filter((c) => c.id !== target.id))
        );
        if (selectedContainerId === target.id) setSelectedContainerId(null);
        setHasUnsyncedChanges(true);
        setConfirmState((s) => ({ ...s, open: false }));
        showToast(`${target.contenedor} eliminado de la bitácora.`);
      },
    });
  };

  const handleResetToSeed = () => {
    setConfirmState({
      open: true,
      title: '¿Restablecer los datos locales?',
      description:
        'Se reemplazarán los datos locales actuales con la base inicial limpia.',
      details: [
        'Restaura la tabla al estado inicial vacío (0 contenedores locales).',
        'No modifica tu Google Sheet hasta que pulses "Guardar cambios en Google Sheets".',
      ],
      confirmLabel: 'Restablecer datos',
      tone: 'danger',
      onConfirm: () => {
        setContainers(renumberContainers(INITIAL_CONTAINERS));
        setHasUnsyncedChanges(false);
        setConfirmState((s) => ({ ...s, open: false }));
        showToast('Base inicial de 26 contenedores restaurada.');
      },
    });
  };

  // Google Sheets OAuth + Pull/Push
  const handleGoogleLogin = async () => {
    setIsAuthLoading(true);
    setSyncError(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setSheetsConnected(true);
      showToast(`Conectado a Google Sheets como ${result.user.email}`);
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleSignOut();
    setGoogleUser(null);
    setSheetsConnected(false);
    showToast('Sesión de Google cerrada.');
  };

  const handlePullFromSheets = async () => {
    setIsSyncLoading(true);
    setSyncError(null);
    try {
      const { metadata, containers: loaded } =
        await pullContainersFromGoogleSheet(spreadsheetId);
      if (loaded.length === 0) {
        setSyncError(
          `No se encontraron contenedores en la pestaña "${metadata.maestroTabName}".`
        );
        return;
      }
      setContainers(renumberContainers(loaded));
      setHasUnsyncedChanges(false);
      setLastSyncedLabel(
        `Importado de "${metadata.title}" (${metadata.maestroTabName}) · ${nowTimestamp()}`
      );
      showToast(
        `${loaded.length} contenedores importados desde "${metadata.title}".`
      );
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Error al importar desde Google Sheets.'
      );
    } finally {
      setIsSyncLoading(false);
    }
  };

  // MANDATORY EXPLICIT CONFIRMATION DIALOG before writing to Google Sheets
  const handleRequestPushToSheets = async () => {
    setIsSyncLoading(true);
    setSyncError(null);
    let meta: SheetMetadata;
    try {
      meta = await fetchSpreadsheetMetadata(spreadsheetId);
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'No se pudo validar la hoja de Google Sheets.'
      );
      setIsSyncLoading(false);
      return;
    }
    setIsSyncLoading(false);

    const previewCodes = containers
      .slice(0, 8)
      .map((c) => c.contenedor)
      .join(', ');

    setConfirmState({
      open: true,
      title: `¿Guardar ${containers.length} contenedores en Google Sheets?`,
      description: `Se actualizarán las filas de la pestaña "${meta.maestroTabName}" en "${meta.title}", conservando las fórmulas vivas de Estado Maestro (Col O), Notificación SAP (Col R), columnas de Radar (T:Z) y Fecha de Ingreso al Control (Col AA).`,
      details: [
        `Documento destino: ${meta.title}`,
        `Pestaña y rango: '${meta.maestroTabName}'!A6:AA${5 + containers.length}`,
        `Filas afectadas: ${containers.length} contenedores (${previewCodes}${
          containers.length > 8 ? ` y ${containers.length - 8} más` : ''
        })`,
      ],
      confirmLabel: 'Confirmar y escribir en Google Sheets',
      tone: 'primary',
      onConfirm: async () => {
        setConfirmLoading(true);
        setSyncError(null);
        try {
          const res = await pushContainersToGoogleSheet(
            spreadsheetId,
            containers
          );
          setHasUnsyncedChanges(false);
          setLastSyncedLabel(
            `Guardado en "${res.metadata.title}" (${res.writtenRows} filas) · ${nowTimestamp()}`
          );
          setConfirmState((s) => ({ ...s, open: false }));
          showToast(
            `${res.writtenRows} filas guardadas en Google Sheets ("${res.metadata.title}").`
          );
        } catch (err) {
          setSyncError(
            err instanceof Error
              ? err.message
              : 'Error al escribir en Google Sheets.'
          );
          setConfirmState((s) => ({ ...s, open: false }));
        } finally {
          setConfirmLoading(false);
        }
      },
    });
  };

  const handleImportExcelFile = async (file: File) => {
    const { containers: loaded, sourceSheet } = await importWorkbookFile(file);
    setContainers(renumberContainers(loaded));
    setHasUnsyncedChanges(true);
    showToast(`${loaded.length} contenedores cargados desde "${sourceSheet}".`);
  };

  const handleExportExcel = async () => {
    try {
      await exportUpgradedWorkbook(containers);
      showToast('Excel ejecutivo (.xlsx) descargado con formato, colores, filtros y fórmulas dinámicas.');
    } catch (err) {
      showToast(
        err instanceof Error
          ? `No se pudo generar el Excel: ${err.message}`
          : 'Error al generar el archivo Excel.'
      );
    }
  };

  const handleExportJsonBackup = () => {
    const payload = {
      app: 'OpsFlow_360',
      exportedAt: new Date().toISOString(),
      spreadsheetId,
      containers,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OpsFlow_360_Respaldo_${getTodayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Respaldo portable (.json) descargado.');
  };

  const handleImportJsonBackup = async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list: unknown = Array.isArray(parsed) ? parsed : parsed?.containers;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('El archivo JSON no contiene registros válidos de contenedores.');
    }
    setContainers(renumberContainers(list as ContainerRecord[]));
    if (typeof parsed?.spreadsheetId === 'string' && parsed.spreadsheetId.trim()) {
      setSpreadsheetId(parsed.spreadsheetId.trim());
    }
    setHasUnsyncedChanges(true);
    showToast(`${list.length} contenedores restaurados desde respaldo JSON.`);
  };

  // Funnel drilldown handler
  const handleFilterByStage = (
    stageKey: StageFunnelMetric['key'],
    mode: 'pending' | 'completed'
  ) => {
    const found = metrics.funnel.find((f) => f.key === stageKey);
    setStageDrillFilter({
      stageKey,
      stageLabel: found?.label || stageKey,
      mode,
    });
    setQuickFilter('all');
    setTableDrillRequest({ id: Date.now() });
    setActiveView('bitacora');
  };

  // Advanced Dashboard KPI / chart drilldown handler
  const handleDashboardDrill = (
    drill: Omit<TableDrillRequest, 'id'>
  ) => {
    setStageDrillFilter(null);
    setQuickFilter(drill.quickFilter ?? 'all');
    if (drill.searchQuery !== undefined) {
      setSearchQuery(drill.searchQuery);
    } else {
      setSearchQuery('');
    }
    setTableDrillRequest({
      id: Date.now(),
      ...drill,
    });
    setActiveView('bitacora');
  };

  // Global search redirects gently to Bitacora if typing from Dashboard
  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (q.trim() && activeView === 'dashboard') {
      setActiveView('bitacora');
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:h-screen lg:flex-row lg:overflow-hidden">
      <Sidebar
        activeView={activeView}
        onSelectView={(v) => setActiveView(v)}
        totalContainers={containers.length}
        pendingNotifications={metrics.pendingNotifications}
        hygieneCount={hygieneIssues.length}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onExportExcel={handleExportExcel}
        sheetsConnected={sheetsConnected}
        sheetsUserEmail={googleUser?.email}
        hasUnsyncedChanges={hasUnsyncedChanges}
        onOpenSyncView={() => setActiveView('higiene')}
        mode={sidebarMode}
        width={sidebarWidth}
        onChangeMode={handleChangeSidebarMode}
        onChangeWidth={setSidebarWidth}
      />

      <div className="flex min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden">
        <TopBar
          activeView={activeView}
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          sidebarMode={sidebarMode}
          onToggleSidebarHidden={handleToggleSidebarHidden}
          onOpenWizard={() => {
            setWizardContainer(null);
            setWizardMilestone(null);
            setWizardMode('update');
            setWizardInitialNewCode('');
            setWizardOpen(true);
          }}
        />

        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-7">
          {activeView === 'dashboard' && (
            <DashboardView
              containers={containers}
              metrics={metrics}
              hygieneIssues={hygieneIssues}
              onFilterByStage={handleFilterByStage}
              onOpenWizardForContainer={(c, milestone) => {
                setWizardContainer(c);
                setWizardMilestone(milestone);
                setWizardMode('update');
                setWizardInitialNewCode('');
                setWizardOpen(true);
              }}
              onSelectContainer={(c) => setSelectedContainerId(c.id)}
              onQuickUnlockDispatch={handleQuickUnlockDispatch}
              onNavigateHygiene={() => setActiveView('higiene')}
              onNavigateNotifications={() => setActiveView('notificaciones')}
              onCopySapMessage={handleCopySapMessage}
              onOpenRadarModal={() => setRadarModalOpen(true)}
              onQuickReconcileRadar={handleQuickReconcileRadar}
              onFilterRadarPending={() => {
                handleDashboardDrill({ quickFilter: 'radar_pending' });
              }}
              onDrillToBitacora={handleDashboardDrill}
              copiedId={copiedId}
            />
          )}

          {activeView === 'bitacora' && (
            <ContainerTableView
              containers={containers}
              searchQuery={searchQuery}
              quickFilter={quickFilter}
              onQuickFilterChange={(f) => {
                setQuickFilter(f);
                setStageDrillFilter(null);
              }}
              stageDrillFilter={stageDrillFilter}
              onClearStageDrill={() => setStageDrillFilter(null)}
              drillRequest={tableDrillRequest}
              onSelectContainer={(c) => setSelectedContainerId(c.id)}
              onOpenWizardForContainer={(c, milestone) => {
                setWizardContainer(c);
                setWizardMilestone(milestone);
                setWizardMode('update');
                setWizardInitialNewCode('');
                setWizardOpen(true);
              }}
              onOpenNewContainerWizard={() => {
                setWizardContainer(null);
                setWizardMilestone('arribo_dua');
                setWizardMode('create');
                setWizardInitialNewCode('');
                setWizardOpen(true);
              }}
              onOpenRadarModal={() => setRadarModalOpen(true)}
              onCopySapMessage={handleCopySapMessage}
              copiedId={copiedId}
            />
          )}

          {activeView === 'notificaciones' && (
            <SapNotificationsView
              containers={containers}
              onCopyMessage={handleCopySapMessage}
              onUpdateSaludo={handleUpdateSaludo}
              onToggleNotified={handleToggleNotified}
              copiedId={copiedId}
            />
          )}

          {activeView === 'higiene' && (
            <HygieneAndSyncView
              containers={containers}
              hygieneIssues={hygieneIssues}
              onMergeDuplicateGroup={handleMergeDuplicateGroup}
              onApplyHygieneFix={handleApplyHygieneFix}
              onImportExcelFile={handleImportExcelFile}
              onExportExcel={handleExportExcel}
              onExportJsonBackup={handleExportJsonBackup}
              onImportJsonBackup={handleImportJsonBackup}
              onResetToSeed={handleResetToSeed}
              googleUser={googleUser}
              sheetsConnected={sheetsConnected}
              isAuthLoading={isAuthLoading}
              isSyncLoading={isSyncLoading}
              spreadsheetId={spreadsheetId}
              onSpreadsheetIdChange={setSpreadsheetId}
              lastSyncedLabel={lastSyncedLabel}
              hasUnsyncedChanges={hasUnsyncedChanges}
              syncError={syncError}
              onGoogleLogin={handleGoogleLogin}
              onGoogleLogout={handleGoogleLogout}
              onPullFromSheets={handlePullFromSheets}
              onRequestPushToSheets={handleRequestPushToSheets}
            />
          )}
        </main>
      </div>

      {/* 360° Container Inspector Drawer */}
      <ContainerDrawer
        container={selectedContainer}
        onClose={() => setSelectedContainerId(null)}
        onSaveManualEdit={handleCommitUpdate}
        onOpenWizard={(c, milestone) => {
          setWizardContainer(c);
          setWizardMilestone(milestone || null);
          setWizardMode('update');
          setWizardInitialNewCode('');
          setWizardOpen(true);
        }}
        onRequestDelete={handleRequestDeleteContainer}
        onJumpToRelatedContainer={handleJumpToRelatedContainer}
      />

      {/* Guided Milestone Update / Create Wizard */}
      <MilestoneWizardModal
        open={wizardOpen}
        containers={containers}
        initialContainer={wizardContainer}
        initialMilestone={wizardMilestone}
        initialMode={wizardMode}
        initialNewCode={wizardInitialNewCode}
        onClose={() => setWizardOpen(false)}
        onCommitUpdate={handleCommitUpdate}
        onCommitCreate={handleCommitCreate}
      />

      {/* Radar Cross-Check Modal (Pending Units & Parte B) */}
      <RadarCrossCheckModal
        open={radarModalOpen}
        containers={containers}
        onClose={() => setRadarModalOpen(false)}
        onApplyRadarBatch={handleApplyRadarBatch}
      />

      {/* Explicit Confirmation Modal (Google Sheets writes & destructive deletes) */}
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        details={confirmState.details}
        confirmLabel={confirmState.confirmLabel}
        tone={confirmState.tone}
        loading={confirmLoading}
        onConfirm={() => {
          void confirmState.onConfirm();
        }}
        onCancel={() => {
          if (!confirmLoading) setConfirmState((s) => ({ ...s, open: false }));
        }}
      />

      <OfflineIndicator />

      {/* Subtle completion toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:border-slate-700 dark:bg-slate-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="ml-1 text-slate-400 hover:text-white"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
