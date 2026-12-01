import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Wand2,
  SlidersHorizontal,
  Trash2,
  History,
  Radar,
  AlertTriangle,
  Link2,
} from 'lucide-react';
import {
  CATALOGOS,
  ContainerRecord,
  MilestoneId,
  RadarEstado,
  SaludoOption,
  Stage1Aduana,
  Stage2IngresoSap,
  Stage3MontajeCiegas,
  Stage4ControlCalidad,
  Stage5CierreRecepcion,
  Stage6CierreDespacho,
} from '../types/operations';
import {
  computeAgingDays,
  computeEstadoMaestro,
  computeSapNotification,
  extractDateOnly,
  formatPoList,
  getFechaCreacion,
  getRadarEstado,
  getSuggestedQuickAction,
  getTodayIso,
  hasPendingRadarBalance,
  isBalanceSettled,
  isRadarEtaOverdue,
  isUnshippedShortage,
  mergeDetectedDeliveries,
  parseRadarNumber,
  parseSapDeliveryLinks,
  sanitizePairedSapList,
  sanitizeSapField,
} from '../lib/workflowEngine';
import { PoListEditor } from './PoListEditor';
import {
  Pedido41ListEditor,
  RelatedContainersEditor,
  SapDeliveriesEditor,
  SmartSapBlockPaste,
} from './SmartSapField';

interface ContainerDrawerProps {
  container: ContainerRecord | null;
  onClose: () => void;
  onSaveManualEdit: (id: string, patch: Partial<ContainerRecord>, summary: string) => void;
  onOpenWizard: (c: ContainerRecord, milestone?: MilestoneId) => void;
  onRequestDelete: (c: ContainerRecord) => void;
  onJumpToRelatedContainer?: (code: string) => void;
}

type PendingExitAction =
  | { kind: 'close' }
  | { kind: 'exitManual' }
  | { kind: 'enterManual' }
  | { kind: 'exitQuickSap' }
  | { kind: 'exitQuickPo' }
  | { kind: 'openWizard'; milestone?: MilestoneId }
  | { kind: 'jumpRelated'; code: string }
  | { kind: 'delete' };

const normalizeMultiSap = (value?: string): string => sanitizeSapField(value || '-', true);
const normalizePairedSap = (value?: string): string => sanitizePairedSapList(value || '-');
const normalizeNum = (value: number | string | null | undefined): number | null => {
  const parsed = parseRadarNumber(value);
  return parsed === undefined ? null : parsed;
};

export const ContainerDrawer: React.FC<ContainerDrawerProps> = ({
  container,
  onClose,
  onSaveManualEdit,
  onOpenWizard,
  onRequestDelete,
  onJumpToRelatedContainer,
}) => {
  const [manualMode, setManualMode] = useState(false);
  const [quickPoEdit, setQuickPoEdit] = useState(false);
  const [quickPoValue, setQuickPoValue] = useState('');
  const [quickSapEdit, setQuickSapEdit] = useState(false);
  const [quickSapDraft, setQuickSapDraft] = useState({
    pedidoNac: '',
    entregaVl31n: '',
    docEntregaEwm: '',
    hu: '',
    pendingPos: [] as string[],
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<ContainerRecord>>({});
  const [pendingExit, setPendingExit] = useState<PendingExitAction | null>(null);
  const pendingOpenManualRef = React.useRef(false);

  const resetAllDrafts = useCallback((record: ContainerRecord) => {
    const shouldOpenManual = pendingOpenManualRef.current;
    pendingOpenManualRef.current = false;
    setManualMode(shouldOpenManual);
    setQuickPoEdit(false);
    setQuickPoValue(record.po === '-' ? '' : record.po);
    setQuickSapEdit(false);
    setQuickSapDraft({
      pedidoNac: record.pedidoNac === '-' ? '' : record.pedidoNac,
      entregaVl31n: record.entregaVl31n === '-' ? '' : record.entregaVl31n,
      docEntregaEwm: record.docEntregaEwm === '-' ? '' : record.docEntregaEwm,
      hu: record.hu === '-' ? '' : record.hu,
      pendingPos: [],
    });
    setDraft({
      ...record,
      fechaCreacion: getFechaCreacion(record),
      radarEstado: getRadarEstado(record),
    });
    setPendingExit(null);
  }, []);

  useEffect(() => {
    if (container) {
      resetAllDrafts(container);
    }
  }, [container, resetAllDrafts]);

  const isManualDirty = useMemo(() => {
    if (!container || !manualMode) return false;
    const baseFechaCreacion = getFechaCreacion(container);
    const baseRadarEstado = getRadarEstado(container);
    const baseRel = container.radarRelacionados
      ? sanitizeSapField(container.radarRelacionados, true)
      : '-';
    const draftRel = draft.radarRelacionados
      ? sanitizeSapField(draft.radarRelacionados, true)
      : '-';

    return (
      (draft.fechaCreacion || baseFechaCreacion) !== baseFechaCreacion ||
      (draft.fechaAct || '') !== (container.fechaAct || '') ||
      (draft.saludo || container.saludo) !== container.saludo ||
      normalizeMultiSap(draft.po) !== normalizeMultiSap(container.po) ||
      normalizeMultiSap(draft.pedidoNac) !== normalizeMultiSap(container.pedidoNac) ||
      normalizePairedSap(draft.entregaVl31n) !== normalizePairedSap(container.entregaVl31n) ||
      normalizePairedSap(draft.docEntregaEwm) !== normalizePairedSap(container.docEntregaEwm) ||
      normalizePairedSap(draft.hu) !== normalizePairedSap(container.hu) ||
      (draft.s1Aduana || container.s1Aduana) !== container.s1Aduana ||
      (draft.s2IngresoSap || container.s2IngresoSap) !== container.s2IngresoSap ||
      (draft.s3MontajeCiegas || container.s3MontajeCiegas) !== container.s3MontajeCiegas ||
      (draft.s4ControlCalidad || container.s4ControlCalidad) !== container.s4ControlCalidad ||
      (draft.s5CierreRecepcion || container.s5CierreRecepcion) !== container.s5CierreRecepcion ||
      (draft.s6CierreDespacho || container.s6CierreDespacho) !== container.s6CierreDespacho ||
      (draft.observaciones ?? '').trim() !== (container.observaciones ?? '').trim() ||
      (draft.notas ?? '').trim() !== (container.notas ?? '').trim() ||
      (draft.radarEstado || baseRadarEstado) !== baseRadarEstado ||
      normalizeNum(draft.radarUnidadesPendientes) !==
        normalizeNum(container.radarUnidadesPendientes) ||
      normalizeNum(draft.radarUnidadesTotal) !== normalizeNum(container.radarUnidadesTotal) ||
      normalizeNum(draft.radarUnidadesRecibidas) !==
        normalizeNum(container.radarUnidadesRecibidas) ||
      normalizeNum(draft.radarBultosPendientes) !==
        normalizeNum(container.radarBultosPendientes) ||
      (draft.radarEta ?? '').trim() !== (container.radarEta ?? '').trim() ||
      draftRel !== baseRel ||
      (draft.radarReferencia ?? '').trim() !== (container.radarReferencia ?? '').trim()
    );
  }, [container, manualMode, draft]);

  const isQuickSapDirty = useMemo(() => {
    if (!container || !quickSapEdit) return false;
    return (
      normalizeMultiSap(quickSapDraft.pedidoNac) !== normalizeMultiSap(container.pedidoNac) ||
      normalizePairedSap(quickSapDraft.entregaVl31n) !==
        normalizePairedSap(container.entregaVl31n) ||
      normalizePairedSap(quickSapDraft.docEntregaEwm) !==
        normalizePairedSap(container.docEntregaEwm) ||
      normalizePairedSap(quickSapDraft.hu) !== normalizePairedSap(container.hu) ||
      quickSapDraft.pendingPos.length > 0
    );
  }, [container, quickSapEdit, quickSapDraft]);

  const isQuickPoDirty = useMemo(() => {
    if (!container || !quickPoEdit) return false;
    return normalizeMultiSap(quickPoValue) !== normalizeMultiSap(container.po);
  }, [container, quickPoEdit, quickPoValue]);

  const hasUnsavedChanges = isManualDirty || isQuickSapDirty || isQuickPoDirty;

  // Browser reload/close guard while there are unsaved changes
  useEffect(() => {
    if (!container || !hasUnsavedChanges) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [container, hasUnsavedChanges]);

  const executeExitAction = useCallback(
    (action: PendingExitAction) => {
      if (!container) return;
      setPendingExit(null);
      switch (action.kind) {
        case 'close':
          onClose();
          break;
        case 'exitManual':
          setManualMode(false);
          setDraft({
            ...container,
            fechaCreacion: getFechaCreacion(container),
            radarEstado: getRadarEstado(container),
          });
          break;
        case 'enterManual':
          setQuickSapEdit(false);
          setQuickPoEdit(false);
          setDraft({
            ...container,
            fechaCreacion: getFechaCreacion(container),
            radarEstado: getRadarEstado(container),
          });
          setManualMode(true);
          break;
        case 'exitQuickSap':
          setQuickSapEdit(false);
          setQuickSapDraft({
            pedidoNac: container.pedidoNac === '-' ? '' : container.pedidoNac,
            entregaVl31n: container.entregaVl31n === '-' ? '' : container.entregaVl31n,
            docEntregaEwm: container.docEntregaEwm === '-' ? '' : container.docEntregaEwm,
            hu: container.hu === '-' ? '' : container.hu,
            pendingPos: [],
          });
          break;
        case 'exitQuickPo':
          setQuickPoEdit(false);
          setQuickPoValue(container.po === '-' ? '' : container.po);
          break;
        case 'openWizard':
          onOpenWizard(container, action.milestone);
          break;
        case 'jumpRelated':
          onJumpToRelatedContainer?.(action.code);
          break;
        case 'delete':
          onRequestDelete(container);
          break;
      }
    },
    [container, onClose, onOpenWizard, onJumpToRelatedContainer, onRequestDelete]
  );

  const requestGuardedAction = useCallback(
    (action: PendingExitAction) => {
      const relevantDirty =
        action.kind === 'exitManual'
          ? isManualDirty
          : action.kind === 'exitQuickSap'
            ? isQuickSapDirty
            : action.kind === 'exitQuickPo'
              ? isQuickPoDirty
              : hasUnsavedChanges;

      if (relevantDirty) {
        setPendingExit(action);
        return;
      }
      executeExitAction(action);
    },
    [isManualDirty, isQuickSapDirty, isQuickPoDirty, hasUnsavedChanges, executeExitAction]
  );

  // Escape key guard
  useEffect(() => {
    if (!container) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (pendingExit) {
        setPendingExit(null);
      } else {
        requestGuardedAction({ kind: 'close' });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [container, pendingExit, requestGuardedAction]);

  if (!container) return null;

  const estado = computeEstadoMaestro(container);
  const fechaCreacion = getFechaCreacion(container);
  const days = computeAgingDays(container.fechaAct);
  const sapMsg = computeSapNotification(container);
  const quickAction = getSuggestedQuickAction(container);
  const poList =
    container.po && container.po !== '-'
      ? container.po.split('/').map((s) => s.trim()).filter(Boolean)
      : [];

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const commitManualSave = () => {
    const chosenRadarEstado =
      (draft.radarEstado as RadarEstado) || getRadarEstado(container);
    const isZeroed = isBalanceSettled(chosenRadarEstado);
    const cleanRel = draft.radarRelacionados
      ? sanitizeSapField(draft.radarRelacionados, true)
      : '';

    onSaveManualEdit(
      container.id,
      {
        fechaCreacion: draft.fechaCreacion || fechaCreacion,
        fechaAct: draft.fechaAct || getTodayIso(),
        po: sanitizeSapField(draft.po || '-', true),
        pedidoNac: sanitizeSapField(draft.pedidoNac || '-', true),
        entregaVl31n: sanitizePairedSapList(draft.entregaVl31n || '-'),
        docEntregaEwm: sanitizePairedSapList(draft.docEntregaEwm || '-'),
        hu: sanitizePairedSapList(draft.hu || '-'),
        s1Aduana: (draft.s1Aduana as Stage1Aduana) || container.s1Aduana,
        s2IngresoSap: (draft.s2IngresoSap as Stage2IngresoSap) || container.s2IngresoSap,
        s3MontajeCiegas:
          (draft.s3MontajeCiegas as Stage3MontajeCiegas) || container.s3MontajeCiegas,
        s4ControlCalidad:
          (draft.s4ControlCalidad as Stage4ControlCalidad) || container.s4ControlCalidad,
        s5CierreRecepcion:
          (draft.s5CierreRecepcion as Stage5CierreRecepcion) || container.s5CierreRecepcion,
        s6CierreDespacho:
          (draft.s6CierreDespacho as Stage6CierreDespacho) || container.s6CierreDespacho,
        observaciones: (draft.observaciones ?? '').trim(),
        saludo: (draft.saludo as SaludoOption) || container.saludo,
        notas: (draft.notas ?? '').trim(),
        radarEstado: chosenRadarEstado,
        radarUnidadesPendientes: isZeroed
          ? 0
          : (parseRadarNumber(draft.radarUnidadesPendientes) ?? 0),
        radarUnidadesTotal: parseRadarNumber(draft.radarUnidadesTotal),
        radarUnidadesRecibidas: parseRadarNumber(draft.radarUnidadesRecibidas),
        radarBultosPendientes: isZeroed
          ? 0
          : parseRadarNumber(draft.radarBultosPendientes),
        radarEta: (draft.radarEta ?? '').trim(),
        radarRelacionados: cleanRel === '-' ? '' : cleanRel,
        radarReferencia: (draft.radarReferencia ?? '').trim(),
      },
      'Ajuste manual en ficha 360°'
    );
    setManualMode(false);
  };

  const commitQuickSapSave = () => {
    const patch: Partial<ContainerRecord> = {
      pedidoNac: sanitizeSapField(quickSapDraft.pedidoNac || '-', true),
      entregaVl31n: sanitizePairedSapList(quickSapDraft.entregaVl31n || '-'),
      docEntregaEwm: sanitizePairedSapList(quickSapDraft.docEntregaEwm || '-'),
      hu: sanitizePairedSapList(quickSapDraft.hu || '-'),
    };
    if (quickSapDraft.pendingPos.length > 0) {
      const mergedPos = formatPoList([...poList, ...quickSapDraft.pendingPos]);
      patch.po = mergedPos || '-';
    }
    onSaveManualEdit(
      container.id,
      patch,
      'Actualización rápida de documentos SAP en ficha 360°'
    );
    setQuickSapEdit(false);
  };

  const commitQuickPoSave = () => {
    onSaveManualEdit(
      container.id,
      {
        po: sanitizeSapField(quickPoValue || '-', true),
        fechaAct: getTodayIso(),
      },
      'Actualización rápida de POs (43...)'
    );
    setQuickPoEdit(false);
  };

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    commitManualSave();
  };

  const handleSaveAndContinue = () => {
    if (!pendingExit) return;
    const action = pendingExit;
    if (action.kind === 'enterManual') {
      pendingOpenManualRef.current = true;
    }
    if (manualMode && isManualDirty) {
      commitManualSave();
    } else if (isQuickSapDirty && isQuickPoDirty) {
      const basePos = sanitizeSapField(quickPoValue || '-', true)
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s && s !== '-');
      const mergedPos = formatPoList([...basePos, ...quickSapDraft.pendingPos]);
      onSaveManualEdit(
        container.id,
        {
          pedidoNac: sanitizeSapField(quickSapDraft.pedidoNac || '-', true),
          entregaVl31n: sanitizePairedSapList(quickSapDraft.entregaVl31n || '-'),
          docEntregaEwm: sanitizePairedSapList(quickSapDraft.docEntregaEwm || '-'),
          hu: sanitizePairedSapList(quickSapDraft.hu || '-'),
          po: mergedPos || '-',
          fechaAct: getTodayIso(),
        },
        'Actualización rápida SAP y POs en ficha 360°'
      );
      setQuickSapEdit(false);
      setQuickPoEdit(false);
    } else if (isQuickSapDirty) {
      commitQuickSapSave();
    } else if (isQuickPoDirty) {
      commitQuickPoSave();
    }
    executeExitAction(action);
  };

  const stageItems = [
    {
      num: 1,
      name: 'Aduana y DUA',
      val: container.s1Aduana,
      done: container.s1Aduana === 'DUA y Docs Listos',
    },
    {
      num: 2,
      name: 'Ingreso SAP / EWM',
      val: container.s2IngresoSap,
      done: container.s2IngresoSap === 'Listo y Notificado',
    },
    {
      num: 3,
      name: 'Montaje a Ciegas',
      val: container.s3MontajeCiegas,
      done: container.s3MontajeCiegas.startsWith('Listo'),
    },
    {
      num: 4,
      name: 'Control Calidad (Muelle)',
      val: container.s4ControlCalidad,
      done: container.s4ControlCalidad === 'CC Aprobado (ZDescarga)',
    },
    {
      num: 5,
      name: 'Cierre Recepción (Mov 101)',
      val: container.s5CierreRecepcion,
      done: container.s5CierreRecepcion === 'Cuadrado (0 Diferencias)',
    },
    {
      num: 6,
      name: 'Cierre Despacho (Mov 641)',
      val: container.s6CierreDespacho,
      done: container.s6CierreDespacho === 'Cierre Despacho Listo',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={() => requestGuardedAction({ kind: 'close' })}
    >
      <aside
        className="relative flex h-full w-full max-w-4xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 xl:max-w-5xl"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Detalle de ${container.contenedor}`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                {container.contenedor}
              </h2>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Fila #{container.numero}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-xs ${
                  estado === '6. Recepción Cerrada con NCR'
                    ? 'font-semibold text-red-600 dark:text-red-400'
                    : estado === '6. Recepción Parcial (Pend. Parte B)'
                      ? 'font-medium text-amber-700 dark:text-amber-400'
                      : estado.startsWith('7.') || estado.startsWith('6.')
                        ? 'font-medium text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {estado}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Agregado {fechaCreacion}</span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span>
                Actualizado {container.fechaAct} ({days} d)
              </span>
              {hasUnsavedChanges && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-sans font-semibold text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3 w-3" />
                    Cambios sin guardar
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => requestGuardedAction({ kind: 'close' })}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Cerrar panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                requestGuardedAction({ kind: 'openWizard', milestone: quickAction?.milestone })
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{quickAction ? `Asistente: ${quickAction.label}` : 'Actualizar por hito'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (manualMode) {
                  requestGuardedAction({ kind: 'exitManual' });
                } else {
                  requestGuardedAction({ kind: 'enterManual' });
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{manualMode ? 'Ver ficha' : 'Edición manual'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => requestGuardedAction({ kind: 'delete' })}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            title="Eliminar registro"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar</span>
          </button>
        </div>

        {/* Body */}
        {manualMode ? (
          <form onSubmit={handleSaveManual} className="flex min-h-0 flex-1 flex-col text-xs">
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left Column: Dates, SAP Block, POs, Docs, Notes */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Fecha ingreso control
                      </span>
                      <input
                        type="date"
                        value={draft.fechaCreacion || fechaCreacion}
                        onChange={(e) => setDraft({ ...draft, fechaCreacion: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Última actualización
                      </span>
                      <input
                        type="date"
                        value={draft.fechaAct || ''}
                        onChange={(e) => setDraft({ ...draft, fechaAct: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Saludo SAP
                      </span>
                      <select
                        value={draft.saludo || '-'}
                        onChange={(e) =>
                          setDraft({ ...draft, saludo: e.target.value as SaludoOption })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        {CATALOGOS.saludos.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <SmartSapBlockPaste
                    onDetected={(res) => {
                      setDraft((prev) => {
                        const existingPos =
                          prev.po && prev.po !== '-'
                            ? prev.po.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                            : [];
                        const mergedPos =
                          res.pos.length > 0
                            ? formatPoList([...existingPos, ...res.pos])
                            : prev.po;
                        const existing41 =
                          prev.pedidoNac && prev.pedidoNac !== '-'
                            ? prev.pedidoNac.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                            : [];
                        const merged41 =
                          res.pedidos41.length > 0
                            ? formatPoList([...existing41, ...res.pedidos41])
                            : prev.pedidoNac;
                        const mergedDeliveries =
                          res.entregasVl31n.length > 0 ||
                          res.docsEwm.length > 0 ||
                          res.hus.length > 0
                            ? mergeDetectedDeliveries(
                                prev.entregaVl31n,
                                prev.docEntregaEwm,
                                prev.hu,
                                res.entregasVl31n,
                                res.docsEwm,
                                res.hus
                              )
                            : null;
                        return {
                          ...prev,
                          po: mergedPos,
                          pedidoNac: merged41,
                          entregaVl31n: mergedDeliveries
                            ? mergedDeliveries.entregaVl31n
                            : prev.entregaVl31n,
                          docEntregaEwm: mergedDeliveries
                            ? mergedDeliveries.docEntregaEwm
                            : prev.docEntregaEwm,
                          hu: mergedDeliveries ? mergedDeliveries.hu : prev.hu,
                        };
                      });
                    }}
                  />

                  <PoListEditor
                    label="Órdenes de Compra PO (43...)"
                    value={draft.po || ''}
                    onChange={(nextPo) => setDraft({ ...draft, po: nextPo })}
                  />

                  <Pedido41ListEditor
                    label="Pedido Nac. (41...)"
                    value={draft.pedidoNac || ''}
                    onChange={(v) => setDraft({ ...draft, pedidoNac: v })}
                  />

                  <SapDeliveriesEditor
                    pedidoNac={draft.pedidoNac}
                    entregaVl31n={draft.entregaVl31n || ''}
                    docEntregaEwm={draft.docEntregaEwm || ''}
                    hu={draft.hu || ''}
                    onChange={(nextVl, nextEwm, nextHu) =>
                      setDraft({
                        ...draft,
                        entregaVl31n: nextVl,
                        docEntregaEwm: nextEwm,
                        hu: nextHu,
                      })
                    }
                  />

                  <label className="block">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Observaciones y contexto operativo
                    </span>
                    <textarea
                      rows={3}
                      value={draft.observaciones || ''}
                      onChange={(e) => setDraft({ ...draft, observaciones: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                  </label>

                  <label className="block">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Notas (Proveedor / Puerto / Referencia)
                    </span>
                    <input
                      type="text"
                      value={draft.notas || ''}
                      onChange={(e) => setDraft({ ...draft, notas: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                  </label>
                </div>

                {/* Right Column: 6 Stages + Radar/NCR */}
                <div className="space-y-4 lg:col-span-5">
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Etapas del ciclo de vida
                    </div>
                    {(
                      [
                        ['s1Aduana', '1. Aduana y DUA', CATALOGOS.s1Aduana],
                        ['s2IngresoSap', '2. Ingreso SAP / EWM', CATALOGOS.s2IngresoSap],
                        ['s3MontajeCiegas', '3. Montaje a Ciegas', CATALOGOS.s3MontajeCiegas],
                        ['s4ControlCalidad', '4. Control Calidad', CATALOGOS.s4ControlCalidad],
                        [
                          's5CierreRecepcion',
                          '5. Cierre Recepción (101)',
                          CATALOGOS.s5CierreRecepcion,
                        ],
                        [
                          's6CierreDespacho',
                          '6. Cierre Despacho (641)',
                          CATALOGOS.s6CierreDespacho,
                        ],
                      ] as const
                    ).map(([field, label, options]) => (
                      <label key={field} className="block">
                        <span className="text-slate-600 dark:text-slate-400">{label}</span>
                        <select
                          value={String(draft[field] || '')}
                          onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          {options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>

                  {/* Radar, Saldos & Faltantes NCR Manual Section */}
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Saldos en Radar y Faltantes NCR (Cols T:Z)
                    </div>
                    <label className="block">
                      <span className="text-slate-600 dark:text-slate-400">
                        Tipo / Estado de Saldo o Faltante
                      </span>
                      <select
                        value={draft.radarEstado || 'Sin Saldos (Completo)'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            radarEstado: e.target.value as RadarEstado,
                          })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        {CATALOGOS.radarEstados.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>
                    {draft.radarEstado === 'Faltante No Entregado (NCR / Reclamo)' && (
                      <p className="rounded border border-red-200 bg-red-50/70 px-2.5 py-1.5 text-[11px] text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        Faltante físico facturado pero no entregado por el proveedor (no viene en
                        Radar; se gestiona vía NCR / Nota de Crédito).
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-400">
                          {draft.radarEstado === 'Faltante No Entregado (NCR / Reclamo)'
                            ? 'Unds. Faltantes'
                            : 'Unds. Pendientes'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={draft.radarUnidadesPendientes ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              radarUnidadesPendientes:
                                parseRadarNumber(e.target.value) ?? undefined,
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-400">
                          {draft.radarEstado === 'Faltante No Entregado (NCR / Reclamo)'
                            ? 'Unds. Facturadas'
                            : 'Unds. Totales'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={draft.radarUnidadesTotal ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              radarUnidadesTotal: parseRadarNumber(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-400">
                          Unds. Recibidas
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={draft.radarUnidadesRecibidas ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              radarUnidadesRecibidas: parseRadarNumber(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-400">
                          {draft.radarEstado === 'Faltante No Entregado (NCR / Reclamo)'
                            ? 'Bultos Faltantes'
                            : 'Bultos Pendientes'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={draft.radarBultosPendientes ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              radarBultosPendientes: parseRadarNumber(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                    </div>
                    <label className="block">
                      <span className="text-slate-600 dark:text-slate-400">ETA Radar</span>
                      <input
                        type="date"
                        value={draft.radarEta || ''}
                        onChange={(e) => setDraft({ ...draft, radarEta: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                    <RelatedContainersEditor
                      label="Relacionados (Parte B / -2)"
                      value={draft.radarRelacionados || ''}
                      onChange={(nextRel) =>
                        setDraft({ ...draft, radarRelacionados: nextRel })
                      }
                    />
                    <label className="block">
                      <span className="text-slate-600 dark:text-slate-400">
                        Referencia / Nota Radar
                      </span>
                      <input
                        type="text"
                        value={draft.radarReferencia || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, radarReferencia: e.target.value })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky footer for manual edit */}
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isManualDirty ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Tienes modificaciones pendientes de guardar.
                  </span>
                ) : (
                  <span>Sin modificaciones pendientes.</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestGuardedAction({ kind: 'exitManual' })}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                >
                  Guardar cambios
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left Column: SAP Docs, POs, Radar, Notification, Observations */}
              <div className="space-y-5 lg:col-span-7">
                {/* SAP References Grid */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Documentos SAP S/4HANA y EWM
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        if (quickSapEdit) {
                          requestGuardedAction({ kind: 'exitQuickSap' });
                        } else {
                          setQuickSapDraft({
                            pedidoNac: container.pedidoNac === '-' ? '' : container.pedidoNac,
                            entregaVl31n:
                              container.entregaVl31n === '-' ? '' : container.entregaVl31n,
                            docEntregaEwm:
                              container.docEntregaEwm === '-' ? '' : container.docEntregaEwm,
                            hu: container.hu === '-' ? '' : container.hu,
                            pendingPos: [],
                          });
                          setQuickSapEdit(true);
                        }
                      }}
                      className="text-[11px] font-medium text-slate-600 hover:text-blue-700 hover:underline dark:text-slate-300 dark:hover:text-blue-400 whitespace-nowrap"
                    >
                      {quickSapEdit ? 'Cerrar' : '+ Editar SAP / Pegar bloque'}
                    </button>
                  </div>

                  {quickSapEdit ? (
                    <div className="mt-2 space-y-3 rounded-md border border-blue-200 bg-slate-50/70 p-3 dark:border-blue-900/60 dark:bg-slate-950/60">
                      <SmartSapBlockPaste
                        onDetected={(res) => {
                          setQuickSapDraft((prev) => {
                            const existing41 =
                              prev.pedidoNac && prev.pedidoNac !== '-'
                                ? prev.pedidoNac.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                                : [];
                            const merged41 =
                              res.pedidos41.length > 0
                                ? formatPoList([...existing41, ...res.pedidos41])
                                : prev.pedidoNac;
                            const mergedDeliveries =
                              res.entregasVl31n.length > 0 ||
                              res.docsEwm.length > 0 ||
                              res.hus.length > 0
                                ? mergeDetectedDeliveries(
                                    prev.entregaVl31n,
                                    prev.docEntregaEwm,
                                    prev.hu,
                                    res.entregasVl31n,
                                    res.docsEwm,
                                    res.hus
                                  )
                                : null;
                            return {
                              pedidoNac: merged41,
                              entregaVl31n: mergedDeliveries
                                ? mergedDeliveries.entregaVl31n
                                : prev.entregaVl31n,
                              docEntregaEwm: mergedDeliveries
                                ? mergedDeliveries.docEntregaEwm
                                : prev.docEntregaEwm,
                              hu: mergedDeliveries ? mergedDeliveries.hu : prev.hu,
                              pendingPos:
                                res.pos.length > 0
                                  ? Array.from(new Set([...prev.pendingPos, ...res.pos]))
                                  : prev.pendingPos,
                            };
                          });
                        }}
                      />
                      {quickSapDraft.pendingPos.length > 0 && (
                        <div className="rounded border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                          Se agregarán también{' '}
                          <strong className="font-mono">
                            {quickSapDraft.pendingPos.join(', ')}
                          </strong>{' '}
                          a Órdenes de Compra PO al guardar.
                        </div>
                      )}
                      <Pedido41ListEditor
                        label="Pedido Nac. (41...)"
                        value={quickSapDraft.pedidoNac}
                        onChange={(v) =>
                          setQuickSapDraft((prev) => ({ ...prev, pedidoNac: v }))
                        }
                        compact
                      />
                      <SapDeliveriesEditor
                        pedidoNac={quickSapDraft.pedidoNac}
                        entregaVl31n={quickSapDraft.entregaVl31n}
                        docEntregaEwm={quickSapDraft.docEntregaEwm}
                        hu={quickSapDraft.hu}
                        onChange={(nextVl, nextEwm, nextHu) =>
                          setQuickSapDraft((prev) => ({
                            ...prev,
                            entregaVl31n: nextVl,
                            docEntregaEwm: nextEwm,
                            hu: nextHu,
                          }))
                        }
                        compact
                      />
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => requestGuardedAction({ kind: 'exitQuickSap' })}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={commitQuickSapSave}
                          className="rounded bg-blue-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                        >
                          Guardar datos SAP
                        </button>
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const deliveryLinks = parseSapDeliveryLinks(
                        container.entregaVl31n,
                        container.docEntregaEwm,
                        container.hu,
                        container.pedidoNac
                      );
                      const multi41 =
                        container.pedidoNac && container.pedidoNac !== '-'
                          ? container.pedidoNac
                              .split('/')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          : [];

                      if (deliveryLinks.length > 1) {
                        const vlList = deliveryLinks.map((l) => l.vl31n).filter(Boolean);
                        const ewmList = deliveryLinks.map((l) => l.ewm).filter(Boolean);
                        const huList = deliveryLinks.map((l) => l.hu).filter(Boolean);

                        return (
                          <div className="mt-2 space-y-2.5 text-xs">
                            {/* Pedido Nac. (41...) */}
                            <div className="flex items-start justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 dark:border-slate-800">
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Pedido Nac. (41...)
                                  {multi41.length > 1 && (
                                    <span className="ml-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                      · {multi41.length} códigos
                                    </span>
                                  )}
                                </div>
                                {multi41.length > 1 ? (
                                  <div className="mt-1 flex flex-wrap gap-1.5">
                                    {multi41.map((code) => (
                                      <span
                                        key={code}
                                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
                                      >
                                        {code}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="mt-0.5 truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                    {container.pedidoNac || '-'}
                                  </div>
                                )}
                              </div>
                              {multi41.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => copyValue('pedidoNac', multi41.join('\n'))}
                                  className="p-1 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shrink-0"
                                  title="Copiar lista de Pedido Nac. (41...)"
                                >
                                  {copiedKey === 'pedidoNac' ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>

                            {/* Linked VL31N + EWM + HU rows */}
                            <div className="rounded-md border border-slate-200 px-3 py-2.5 dark:border-slate-800">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                  <Link2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                                  Entregas Entrantes vinculadas (VL31N · EWM · UM/HU)
                                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                    · {deliveryLinks.length}
                                  </span>
                                </span>
                                <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                                  {vlList.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => copyValue('vl31n_all', vlList.join('\n'))}
                                      className="font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                                    >
                                      {copiedKey === 'vl31n_all' ? '18... copiados' : 'Copiar 18...'}
                                    </button>
                                  )}
                                  {ewmList.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => copyValue('ewm_all', ewmList.join('\n'))}
                                      className="font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                                    >
                                      {copiedKey === 'ewm_all' ? 'EWM copiados' : 'Copiar EWM'}
                                    </button>
                                  )}
                                  {huList.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => copyValue('hu_all', huList.join('\n'))}
                                      className="font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                                    >
                                      {copiedKey === 'hu_all' ? 'HU copiados' : 'Copiar HU'}
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="mt-2 space-y-1.5">
                                {deliveryLinks.map((link, idx) => (
                                  <div
                                    key={`${link.vl31n}-${link.ewm}-${link.hu}-${idx}`}
                                    className="rounded border border-slate-200 bg-slate-50/70 px-2.5 py-2 dark:border-slate-700/80 dark:bg-slate-950/50"
                                  >
                                    <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
                                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                        Entrega #{idx + 1}
                                      </span>
                                      {link.pedido41 && (
                                        <span className="font-mono text-blue-700 dark:text-blue-400">
                                          Pedido {link.pedido41}
                                        </span>
                                      )}
                                    </div>
                                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                                      <div className="flex items-center justify-between gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900 sm:col-span-4">
                                        <div className="min-w-0">
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            VL31N (18...)
                                          </div>
                                          <div className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                            {link.vl31n || '-'}
                                          </div>
                                        </div>
                                        {link.vl31n && (
                                          <button
                                            type="button"
                                            onClick={() => copyValue(`vl-${idx}`, link.vl31n)}
                                            className="p-0.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 shrink-0"
                                            title={`Copiar VL31N ${link.vl31n}`}
                                          >
                                            {copiedKey === `vl-${idx}` ? (
                                              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                            ) : (
                                              <Copy className="h-3 w-3" />
                                            )}
                                          </button>
                                        )}
                                      </div>

                                      <div className="flex items-center justify-between gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900 sm:col-span-3">
                                        <div className="min-w-0">
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            EWM
                                          </div>
                                          <div className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                            {link.ewm || '-'}
                                          </div>
                                        </div>
                                        {link.ewm && (
                                          <button
                                            type="button"
                                            onClick={() => copyValue(`ewm-${idx}`, link.ewm)}
                                            className="p-0.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 shrink-0"
                                            title={`Copiar Doc. EWM ${link.ewm}`}
                                          >
                                            {copiedKey === `ewm-${idx}` ? (
                                              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                            ) : (
                                              <Copy className="h-3 w-3" />
                                            )}
                                          </button>
                                        )}
                                      </div>

                                      <div className="flex items-center justify-between gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900 sm:col-span-5">
                                        <div className="min-w-0">
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            UM / HU (18 díg.)
                                          </div>
                                          <div className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                            {link.hu || '-'}
                                          </div>
                                        </div>
                                        {link.hu && (
                                          <button
                                            type="button"
                                            onClick={() => copyValue(`hu-${idx}`, link.hu)}
                                            className="p-0.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 shrink-0"
                                            title={`Copiar HU ${link.hu}`}
                                          >
                                            {copiedKey === `hu-${idx}` ? (
                                              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                            ) : (
                                              <Copy className="h-3 w-3" />
                                            )}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div className="mt-2 grid grid-cols-2 gap-2.5 text-xs">
                          {(
                            [
                              ['pedidoNac', 'Pedido Nac. (41...)', container.pedidoNac],
                              ['entregaVl31n', 'Entrega VL31N (18...)', container.entregaVl31n],
                              ['docEntregaEwm', 'Tarea Alm. EWM', container.docEntregaEwm],
                              ['hu', 'HU (18 dígitos)', container.hu],
                            ] as const
                          ).map(([key, label, value]) => {
                            const isMulti41 = key === 'pedidoNac' && multi41.length > 1;
                            return (
                              <div
                                key={key}
                                className={`flex items-start justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 dark:border-slate-800 ${
                                  isMulti41 ? 'col-span-2' : 'items-center'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {label}
                                    {isMulti41 && (
                                      <span className="ml-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                        · {multi41.length} códigos
                                      </span>
                                    )}
                                  </div>
                                  {isMulti41 ? (
                                    <div className="mt-1 flex flex-wrap gap-1.5">
                                      {multi41.map((code) => (
                                        <span
                                          key={code}
                                          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
                                        >
                                          {code}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="mt-0.5 truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                      {value || '-'}
                                    </div>
                                  )}
                                </div>
                                {value && value !== '-' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyValue(key, isMulti41 ? multi41.join('\n') : value)
                                    }
                                    className="p-1 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shrink-0"
                                    title={
                                      isMulti41 ? `Copiar lista de ${label}` : `Copiar ${label}`
                                    }
                                  >
                                    {copiedKey === key ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}

                  {/* POs */}
                  <div className="mt-2.5 rounded-md border border-slate-200 px-3 py-2.5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Órdenes de Compra PO (430000...) · {poList.length} registradas
                      </span>
                      <div className="flex items-center gap-3">
                        {poList.length > 0 && !quickPoEdit && (
                          <button
                            type="button"
                            onClick={() => copyValue('po', poList.join('\n'))}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                          >
                            {copiedKey === 'po' ? 'Copiadas (ME80FN)' : 'Copiar lista ME80FN'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (quickPoEdit) {
                              requestGuardedAction({ kind: 'exitQuickPo' });
                            } else {
                              setQuickPoValue(container.po === '-' ? '' : container.po);
                              setQuickPoEdit(true);
                            }
                          }}
                          className="text-[11px] font-medium text-slate-600 hover:text-blue-700 hover:underline dark:text-slate-300 dark:hover:text-blue-400 whitespace-nowrap"
                        >
                          {quickPoEdit ? 'Cerrar' : '+ Editar / agregar PO'}
                        </button>
                      </div>
                    </div>
                    {quickPoEdit ? (
                      <div className="mt-2.5 space-y-2 text-xs">
                        <PoListEditor
                          label=""
                          value={quickPoValue}
                          onChange={setQuickPoValue}
                          compact
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => requestGuardedAction({ kind: 'exitQuickPo' })}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={commitQuickPoSave}
                            className="rounded-md bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800"
                          >
                            Guardar POs
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 tabular-nums">
                        {poList.length > 0 ? poList.join(' · ') : 'Sin PO registradas'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Radar & Saldos Pendientes Section */}
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <Radar className="h-3.5 w-3.5" />
                      <span>Saldos, Faltantes NCR y Radar</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        requestGuardedAction({ kind: 'openWizard', milestone: 'radar_saldo' })
                      }
                      className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                    >
                      Actualizar saldo / NCR
                    </button>
                  </div>

                  {(() => {
                    const radarEstado = getRadarEstado(container);
                    const pending = hasPendingRadarBalance(container);
                    const isNcrShortage = isUnshippedShortage(container);
                    const overdue = isRadarEtaOverdue(container);
                    const relatedTokens = container.radarRelacionados
                      ? container.radarRelacionados
                          .split('/')
                          .map((s) => s.trim())
                          .filter((s) => s && s !== '-')
                      : [];

                    return (
                      <div className="mt-2 space-y-2.5 rounded-md border border-slate-200 p-3 text-xs dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span
                              className={`font-semibold ${
                                isNcrShortage || overdue
                                  ? 'text-red-600 dark:text-red-400'
                                  : pending
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {radarEstado}
                            </span>
                            {isNcrShortage && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                Faltante físico no entregado · No registrado en Radar (Gestión
                                Nota de Crédito / NCR)
                              </div>
                            )}
                          </div>
                          {!isNcrShortage && container.radarEta && (
                            <span
                              className={`font-mono tabular-nums ${
                                overdue
                                  ? 'font-semibold text-red-600 dark:text-red-400'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              ETA {container.radarEta}
                              {overdue ? ' · Vencida' : ''}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-4 divide-x divide-slate-200 rounded border border-slate-200/80 bg-slate-50/70 text-center dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
                          <div className="px-2 py-2">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isNcrShortage ? 'Facturadas' : 'Totales'}
                            </div>
                            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                              {container.radarUnidadesTotal !== null &&
                              container.radarUnidadesTotal !== undefined
                                ? container.radarUnidadesTotal.toLocaleString('es-CR')
                                : '-'}
                            </div>
                          </div>
                          <div className="px-2 py-2">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Recibidas
                            </div>
                            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                              {container.radarUnidadesRecibidas !== null &&
                              container.radarUnidadesRecibidas !== undefined
                                ? container.radarUnidadesRecibidas.toLocaleString('es-CR')
                                : '-'}
                            </div>
                          </div>
                          <div className="px-2 py-2">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isNcrShortage ? 'Faltantes' : 'Pendientes'}
                            </div>
                            <div
                              className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
                                (container.radarUnidadesPendientes ?? 0) > 0
                                  ? isNcrShortage
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {(container.radarUnidadesPendientes ?? 0).toLocaleString('es-CR')}
                            </div>
                          </div>
                          <div className="px-2 py-2">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isNcrShortage ? 'Bultos falt.' : 'Bultos'}
                            </div>
                            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                              {container.radarBultosPendientes !== null &&
                              container.radarBultosPendientes !== undefined
                                ? container.radarBultosPendientes.toLocaleString('es-CR')
                                : '-'}
                            </div>
                          </div>
                        </div>

                        {relatedTokens.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                            <span>Relacionados:</span>
                            {relatedTokens.map((code, idx) => (
                              <React.Fragment key={code}>
                                {idx > 0 && <span aria-hidden="true">·</span>}
                                <button
                                  type="button"
                                  onClick={() =>
                                    requestGuardedAction({ kind: 'jumpRelated', code })
                                  }
                                  className="font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400"
                                >
                                  {code}
                                </button>
                              </React.Fragment>
                            ))}
                          </div>
                        )}

                        {container.radarReferencia && (
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            {container.radarReferencia}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Auto SAP Notification */}
                {sapMsg !== '-' && (
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Notificación automática SAP
                      </h3>
                      <button
                        type="button"
                        onClick={() => copyValue('sapmsg', sapMsg)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        {copiedKey === 'sapmsg' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />{' '}
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> Copiar mensaje
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                      {sapMsg}
                    </p>
                  </div>
                )}

                {/* Observations & Notes */}
                <div className="space-y-2.5 rounded-md border border-slate-200 p-3.5 dark:border-slate-800">
                  <div>
                    <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Observaciones operativas
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                      {container.observaciones || 'Sin observaciones registradas.'}
                    </p>
                  </div>
                  {container.notas && (
                    <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Notas adicionales
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {container.notas}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: 6-Stage Lifecycle + Audit History */}
              <div className="space-y-5 lg:col-span-5">
                {/* 6-Stage Lifecycle Timeline */}
                <div>
                  <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Estado por etapa (6 etapas)
                  </h3>
                  <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {stageItems.map((s) => (
                      <div
                        key={s.num}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <span className="truncate text-slate-600 dark:text-slate-400">
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {s.num}.
                          </span>{' '}
                          {s.name}
                        </span>
                        <span
                          className={`shrink-0 text-right font-medium ${
                            s.done
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : s.val.includes('Pausa') || s.val.includes('NCR')
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {s.val}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit History */}
                {(() => {
                  const hasCreationLog = container.historial.some((entry) =>
                    entry.action.toLowerCase().startsWith('alta')
                  );
                  const showBaselineUpdate =
                    container.historial.length === 0 &&
                    Boolean(container.fechaAct) &&
                    container.fechaAct !== fechaCreacion;

                  return (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                          <History className="h-3.5 w-3.5" />
                          <span>
                            Historial de cambios
                            {container.historial.length > 0
                              ? ` (${container.historial.length})`
                              : ''}
                          </span>
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>Ingreso {fechaCreacion}</span>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>
                          <span>Últ. {container.fechaAct}</span>
                        </div>
                      </div>

                      <ul className="mt-2 space-y-2">
                        {container.historial.map((entry) => (
                          <li
                            key={entry.id}
                            className="rounded-md border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                          >
                            <div className="flex items-center justify-between gap-3 text-slate-500 dark:text-slate-400">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {entry.action}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums">
                                {extractDateOnly(entry.timestamp)}
                              </span>
                            </div>
                            {entry.changes.length > 0 && (
                              <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                {entry.changes.map((ch, idx) => (
                                  <div key={idx}>
                                    {ch.field}:{' '}
                                    <span className="line-through opacity-70">{ch.from}</span> →{' '}
                                    <strong className="text-slate-800 dark:text-slate-200">
                                      {ch.to}
                                    </strong>
                                  </div>
                                ))}
                              </div>
                            )}
                          </li>
                        ))}

                        {showBaselineUpdate && (
                          <li className="rounded-md border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                            <div className="flex items-center justify-between gap-3 text-slate-500 dark:text-slate-400">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                Última actualización registrada
                              </span>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums">
                                {container.fechaAct}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              Estado actual:{' '}
                              <strong className="text-slate-700 dark:text-slate-300">
                                {estado}
                              </strong>
                            </div>
                          </li>
                        )}

                        {!hasCreationLog && (
                          <li className="rounded-md border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40">
                            <div className="flex items-center justify-between gap-3 text-slate-500 dark:text-slate-400">
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                Agregado al control
                              </span>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums">
                                {fechaCreacion}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              Registro inicial en bitácora operativa
                            </div>
                          </li>
                        )}
                      </ul>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Unsaved Changes Guard Overlay */}
        {pendingExit && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="unsaved-guard-title"
          >
            <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h3
                    id="unsaved-guard-title"
                    className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
                  >
                    Tienes cambios sin guardar
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Editaste información de{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {container.contenedor}
                    </span>{' '}
                    y aún no has guardado. Si sales ahora, perderás las modificaciones realizadas.
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingExit(null)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Seguir editando
                </button>
                <button
                  type="button"
                  onClick={() => executeExitAction(pendingExit)}
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-900/60"
                >
                  Descartar cambios
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndContinue}
                  className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800"
                >
                  {pendingExit.kind === 'close' ? 'Guardar y salir' : 'Guardar y continuar'}
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
