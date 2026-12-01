import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  PackagePlus,
  Search,
  X,
} from 'lucide-react';
import {
  CATALOGOS,
  ContainerRecord,
  MilestoneId,
  RadarEstado,
  SaludoOption,
  Stage1Aduana,
  Stage3MontajeCiegas,
  Stage4ControlCalidad,
  Stage5CierreRecepcion,
  Stage6CierreDespacho,
} from '../types/operations';
import {
  computeEstadoMaestro,
  computeFieldDiff,
  computeSapNotification,
  formatPoList,
  getDefaultSaludo,
  getRadarEstado,
  getTodayIso,
  isBalanceSettled,
  mergeDetectedDeliveries,
  normalizeContainerId,
  parseRadarNumber,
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

interface MilestoneWizardModalProps {
  open: boolean;
  containers: ContainerRecord[];
  initialContainer?: ContainerRecord | null;
  initialMilestone?: MilestoneId | null;
  initialMode?: 'update' | 'create';
  initialNewCode?: string;
  onClose: () => void;
  onCommitUpdate: (
    containerId: string,
    patch: Partial<ContainerRecord>,
    milestoneLabel: string
  ) => void;
  onCommitCreate: (
    record: Omit<ContainerRecord, 'id' | 'numero' | 'historial'>,
    milestoneLabel: string
  ) => void;
}

interface MilestoneOption {
  id: MilestoneId;
  stepNum: string;
  title: string;
  subtitle: string;
  impact: string;
}

const MILESTONES: MilestoneOption[] = [
  {
    id: 'arribo_dua',
    stepNum: '01',
    title: 'Registro Inicial / DUA y Documentos',
    subtitle: 'Alta en radar, POs 43..., Factura 41... y estado de nacionalización',
    impact: 'Actualiza Etapa 1 (Aduana y DUA) y documentos base',
  },
  {
    id: 'ingreso_sap',
    stepNum: '02',
    title: 'Ingreso SAP / EWM Listo (VL31N + HU)',
    subtitle: 'Entrega 1800..., Tarea de almacén EWM y matrícula HU de 18 dígitos',
    impact: 'Avanza Etapa 2 a "Listo y Notificado" y genera aviso SAP',
  },
  {
    id: 'montaje_ciegas',
    stepNum: '03',
    title: 'Montaje a Ciegas Completado',
    subtitle: 'Plantilla .xlsm creada con doc. proveedor esperando descarga de muelle',
    impact: 'Avanza Etapa 3 y marca Etapa 5 en Pausa sin CC si falta ZDescarga',
  },
  {
    id: 'control_calidad',
    stepNum: '04',
    title: 'Llegada o Aprobación Control Calidad (ZDescarga)',
    subtitle: 'Muelle entregó archivo de conteo físico (revisión o aprobación final)',
    impact: 'Actualiza Etapa 4 y levanta la pausa sin Control Calidad',
  },
  {
    id: 'cierre_recepcion',
    stepNum: '05',
    title: 'Cierre Recepción 3-Way (Mov 101)',
    subtitle: 'Cuadrado 0 diferencias, Discrepancia / NCR (40...) o Pendiente Parte B',
    impact: 'Al cuadrar, desbloquea automáticamente Etapa 6 a Pre-Cableado 80%',
  },
  {
    id: 'despacho_tiendas',
    stepNum: '06',
    title: 'Liberación y Cierre Despacho Tiendas (Mov 641)',
    subtitle: 'Pre-cableado 80%, en distribución a sucursales o cierre total',
    impact: 'Avanza Etapa 6 hasta "7. Cierre Total (Recep + Desp)"',
  },
  {
    id: 'radar_saldo',
    stepNum: '07',
    title: 'Saldos Radar, Parte B y Faltantes No Entregados (NCR)',
    subtitle: 'Distingue si el saldo viene en Radar/Parte B o es faltante físico no entregado (NCR)',
    impact: 'Actualiza columnas T:Z, unidades/bultos faltantes y monitor de saldos',
  },
];

export const MilestoneWizardModal: React.FC<MilestoneWizardModalProps> = ({
  open,
  containers,
  initialContainer,
  initialMilestone,
  initialMode = 'update',
  initialNewCode = '',
  onClose,
  onCommitUpdate,
  onCommitCreate,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<'update' | 'create'>('update');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newCodeRaw, setNewCodeRaw] = useState('');
  const [milestone, setMilestone] = useState<MilestoneId>('control_calidad');

  // Contextual milestone fields
  const [poInput, setPoInput] = useState('');
  const [pedidoNacInput, setPedidoNacInput] = useState('');
  const [vl31nInput, setVl31nInput] = useState('');
  const [ewmInput, setEwmInput] = useState('');
  const [huInput, setHuInput] = useState('');
  const [saludoInput, setSaludoInput] = useState<SaludoOption>(getDefaultSaludo());
  const [duaStatus, setDuaStatus] = useState<Stage1Aduana>('DUA y Docs Listos');
  const [montajeType, setMontajeType] = useState<Stage3MontajeCiegas>(
    'Listo (Solo Doc. Proveedor)'
  );
  const [montajeResponsable, setMontajeResponsable] = useState('');
  const [ccOutcome, setCcOutcome] = useState<Stage4ControlCalidad>(
    'CC Aprobado (ZDescarga)'
  );
  const [recepOutcome, setRecepOutcome] = useState<Stage5CierreRecepcion>(
    'Cuadrado (0 Diferencias)'
  );
  const [autoUnlock641, setAutoUnlock641] = useState(true);
  const [despachoOutcome, setDespachoOutcome] = useState<Stage6CierreDespacho>(
    'Pre-Cableado 80% (Listo Mov 641)'
  );
  const [obsInput, setObsInput] = useState('');
  const [notasInput, setNotasInput] = useState('');
  const [copiedPreview, setCopiedPreview] = useState(false);

  // Radar / Saldos Pendientes contextual fields
  const [radarEstadoInput, setRadarEstadoInput] = useState<RadarEstado>(
    'Con Saldo Pendiente (Radar)'
  );
  const [radarPendInput, setRadarPendInput] = useState('');
  const [radarTotalInput, setRadarTotalInput] = useState('');
  const [radarRecibInput, setRadarRecibInput] = useState('');
  const [radarBultosInput, setRadarBultosInput] = useState('');
  const [radarEtaInput, setRadarEtaInput] = useState('');
  const [radarRelInput, setRadarRelInput] = useState('');
  const [radarRefInput, setRadarRefInput] = useState('');
  const [reportRadarOnClose, setReportRadarOnClose] = useState(false);

  const selectedContainer = useMemo(
    () => containers.find((c) => c.id === selectedId) || null,
    [containers, selectedId]
  );

  // Sync wizard opening state
  useEffect(() => {
    if (!open) return;
    setCopiedPreview(false);
    setSearchTerm('');
    setNewCodeRaw(initialNewCode || '');

    if (initialContainer) {
      setMode('update');
      setSelectedId(initialContainer.id);
      hydrateFromContainer(initialContainer);
      if (initialMilestone) {
        setMilestone(initialMilestone);
        setStep(3);
      } else {
        setStep(2);
      }
    } else if (initialMode === 'create') {
      setMode('create');
      setSelectedId(null);
      resetMilestoneFields();
      setMilestone('arribo_dua');
      setStep(1);
    } else {
      setMode('update');
      setSelectedId(null);
      resetMilestoneFields();
      setStep(1);
    }
  }, [open, initialContainer, initialMilestone, initialMode, initialNewCode]);

  function resetMilestoneFields() {
    setPoInput('');
    setPedidoNacInput('');
    setVl31nInput('');
    setEwmInput('');
    setHuInput('');
    setSaludoInput(getDefaultSaludo());
    setDuaStatus('DUA y Docs Listos');
    setMontajeType('Listo (Solo Doc. Proveedor)');
    setMontajeResponsable('');
    setCcOutcome('CC Aprobado (ZDescarga)');
    setRecepOutcome('Cuadrado (0 Diferencias)');
    setAutoUnlock641(true);
    setDespachoOutcome('Pre-Cableado 80% (Listo Mov 641)');
    setObsInput('');
    setNotasInput('');
    setRadarEstadoInput('Con Saldo Pendiente (Radar)');
    setRadarPendInput('');
    setRadarTotalInput('');
    setRadarRecibInput('');
    setRadarBultosInput('');
    setRadarEtaInput('');
    setRadarRelInput('');
    setRadarRefInput('');
    setReportRadarOnClose(false);
  }

  function hydrateFromContainer(c: ContainerRecord) {
    setPoInput(c.po === '-' ? '' : c.po);
    setPedidoNacInput(c.pedidoNac === '-' ? '' : c.pedidoNac);
    setVl31nInput(c.entregaVl31n === '-' ? '' : c.entregaVl31n);
    setEwmInput(c.docEntregaEwm === '-' ? '' : c.docEntregaEwm);
    setHuInput(c.hu === '-' ? '' : c.hu);
    setSaludoInput(c.saludo === '-' ? getDefaultSaludo() : c.saludo);
    setDuaStatus(c.s1Aduana === 'Pendiente Docs' ? 'DUA y Docs Listos' : c.s1Aduana);
    setMontajeType('Listo (Solo Doc. Proveedor)');
    setCcOutcome(
      c.s4ControlCalidad === 'Sin CC (Espera Muelle)'
        ? 'CC Aprobado (ZDescarga)'
        : c.s4ControlCalidad
    );
    setRecepOutcome('Cuadrado (0 Diferencias)');
    setAutoUnlock641(true);
    setDespachoOutcome(
      c.s6CierreDespacho === 'Bloqueado por Recepción'
        ? 'Pre-Cableado 80% (Listo Mov 641)'
        : c.s6CierreDespacho === 'Pre-Cableado 80% (Listo Mov 641)'
          ? 'En Distribución Tiendas'
          : 'Cierre Despacho Listo'
    );
    setObsInput(c.observaciones || '');
    setNotasInput(c.notas || '');
    const currentRadar = getRadarEstado(c);
    setRadarEstadoInput(
      currentRadar === 'Sin Saldos (Completo)'
        ? 'Con Saldo Pendiente (Radar)'
        : currentRadar
    );
    setRadarPendInput(
      c.radarUnidadesPendientes !== null && c.radarUnidadesPendientes !== undefined
        ? String(c.radarUnidadesPendientes)
        : ''
    );
    setRadarTotalInput(
      c.radarUnidadesTotal !== null && c.radarUnidadesTotal !== undefined
        ? String(c.radarUnidadesTotal)
        : ''
    );
    setRadarRecibInput(
      c.radarUnidadesRecibidas !== null && c.radarUnidadesRecibidas !== undefined
        ? String(c.radarUnidadesRecibidas)
        : ''
    );
    setRadarBultosInput(
      c.radarBultosPendientes !== null && c.radarBultosPendientes !== undefined
        ? String(c.radarBultosPendientes)
        : ''
    );
    setRadarEtaInput(c.radarEta || '');
    setRadarRelInput(c.radarRelacionados || '');
    setRadarRefInput(c.radarReferencia || '');
    setReportRadarOnClose(false);
  }

  // Validate new container ID against duplicates & forbidden labels
  const newCodeValidation = useMemo(() => {
    if (mode !== 'create') return { normalized: '', error: undefined, duplicate: null as ContainerRecord | null };
    const { normalized, error } = normalizeContainerId(newCodeRaw);
    if (error) return { normalized, error, duplicate: null };
    const dup =
      containers.find(
        (c) => c.contenedor.trim().toUpperCase() === normalized.toUpperCase()
      ) || null;
    return {
      normalized,
      error: dup
        ? `Ya existe ${dup.contenedor} en la fila #${dup.numero}. Selecciónalo abajo para actualizarlo en lugar de duplicarlo.`
        : undefined,
      duplicate: dup,
    };
  }, [mode, newCodeRaw, containers]);

  const matchingContainers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return containers.slice(0, 12);
    return containers.filter((c) =>
      [c.contenedor, c.po, c.pedidoNac, c.entregaVl31n, c.hu]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [containers, searchTerm]);

  // Build deterministic preview of updated record
  const computedPreview = useMemo(() => {
    const today = getTodayIso();
    const base: ContainerRecord =
      mode === 'update' && selectedContainer
        ? selectedContainer
        : {
            id: 'preview',
            numero: containers.length + 1,
            contenedor: newCodeValidation.normalized || 'IMP-NUEVO',
            fechaCreacion: today,
            fechaAct: today,
            po: '-',
            pedidoNac: '-',
            entregaVl31n: '-',
            docEntregaEwm: '-',
            hu: '-',
            s1Aduana: 'En Radar / Tránsito',
            s2IngresoSap: 'Sin Doc. 18... Aún',
            s3MontajeCiegas: 'Pendiente',
            s4ControlCalidad: 'Sin CC (Espera Muelle)',
            s5CierreRecepcion: 'Pendiente Cierre',
            s6CierreDespacho: 'Bloqueado por Recepción',
            observaciones: '',
            saludo: '-',
            notas: '',
            historial: [],
          };

    const patch: Partial<ContainerRecord> = {
      fechaAct: today,
    };

    if (milestone === 'arribo_dua') {
      patch.s1Aduana = duaStatus;
      if (poInput.trim()) patch.po = sanitizeSapField(poInput, true);
      if (pedidoNacInput.trim()) patch.pedidoNac = sanitizeSapField(pedidoNacInput, true);
      patch.observaciones =
        obsInput.trim() ||
        (duaStatus === 'DUA y Docs Listos'
          ? 'DUA y documentación de importación listos.'
          : 'Contenedor registrado en radar / tránsito.');
      if (notasInput.trim()) patch.notas = notasInput.trim();
    } else if (milestone === 'ingreso_sap') {
      patch.s2IngresoSap = 'Listo y Notificado';
      patch.entregaVl31n = sanitizePairedSapList(vl31nInput || base.entregaVl31n);
      patch.docEntregaEwm = sanitizePairedSapList(ewmInput || base.docEntregaEwm);
      patch.hu = sanitizePairedSapList(huInput || base.hu);
      patch.saludo = saludoInput;
      if (poInput.trim()) patch.po = sanitizeSapField(poInput, true);
      if (pedidoNacInput.trim()) patch.pedidoNac = sanitizeSapField(pedidoNacInput, true);
      patch.observaciones =
        obsInput.trim() || 'Ingreso SAP (VL31N + HU) listo y notificado.';
    } else if (milestone === 'montaje_ciegas') {
      patch.s3MontajeCiegas = montajeType;
      if (poInput.trim()) patch.po = sanitizeSapField(poInput, true);
      if (pedidoNacInput.trim()) patch.pedidoNac = sanitizeSapField(pedidoNacInput, true);
      if (base.s4ControlCalidad === 'Sin CC (Espera Muelle)') {
        patch.s5CierreRecepcion = 'Pausa sin Control Calidad';
      }
      patch.observaciones =
        obsInput.trim() ||
        (montajeResponsable.trim()
          ? `Montado a ciegas por ${montajeResponsable.trim()}. Pendiente CC.`
          : 'Montado a ciegas. Pendiente CC.');
    } else if (milestone === 'control_calidad') {
      patch.s4ControlCalidad = ccOutcome;
      if (ccOutcome === 'Pendiente Revisión Final CC') {
        patch.s5CierreRecepcion = 'Pendiente Revisión CC';
      } else if (
        ccOutcome === 'CC Aprobado (ZDescarga)' &&
        (base.s5CierreRecepcion === 'Pausa sin Control Calidad' ||
          base.s5CierreRecepcion === 'Pendiente Revisión CC')
      ) {
        patch.s5CierreRecepcion = 'Pendiente Cierre';
      }
      if (ccOutcome === 'CC Aprobado (ZDescarga)' && base.s3MontajeCiegas !== 'Listo (Completo)') {
        patch.s3MontajeCiegas = 'Listo (Completo)';
      }
      patch.observaciones =
        obsInput.trim() ||
        (ccOutcome === 'CC Aprobado (ZDescarga)'
          ? 'Control de Calidad (ZDescarga) aprobado. Listo para cierre 3-Way.'
          : 'Archivo CC recibido; en revisión final de bultos y diferencias.');
    } else if (milestone === 'cierre_recepcion') {
      const effectiveRecep: Stage5CierreRecepcion = reportRadarOnClose
        ? 'Parcial / Pendiente Parte B'
        : recepOutcome;
      patch.s5CierreRecepcion = effectiveRecep;
      if (effectiveRecep === 'Cuadrado (0 Diferencias)') {
        patch.s1Aduana = 'DUA y Docs Listos';
        patch.s3MontajeCiegas = 'Listo (Completo)';
        patch.s4ControlCalidad = 'CC Aprobado (ZDescarga)';
        if (autoUnlock641 && base.s6CierreDespacho === 'Bloqueado por Recepción') {
          patch.s6CierreDespacho = 'Pre-Cableado 80% (Listo Mov 641)';
        }
      }
      if (effectiveRecep === 'Discrepancia / NCR (40...)') {
        const totalNum = parseRadarNumber(radarTotalInput);
        const recibNum = parseRadarNumber(radarRecibInput);
        const explicitPend = parseRadarNumber(radarPendInput);
        const computedShort =
          explicitPend !== null
            ? explicitPend
            : totalNum !== null && recibNum !== null
              ? Math.max(0, totalNum - recibNum)
              : null;
        const bultosNum = parseRadarNumber(radarBultosInput);

        if (computedShort !== null || totalNum !== null || bultosNum !== null) {
          patch.radarEstado = 'Faltante No Entregado (NCR / Reclamo)';
          if (computedShort !== null) patch.radarUnidadesPendientes = computedShort;
          if (totalNum !== null) patch.radarUnidadesTotal = totalNum;
          if (recibNum !== null) patch.radarUnidadesRecibidas = recibNum;
          if (bultosNum !== null) patch.radarBultosPendientes = bultosNum;
          if (radarRefInput.trim()) patch.radarReferencia = radarRefInput.trim();
        }
      }
      if (reportRadarOnClose || effectiveRecep === 'Parcial / Pendiente Parte B') {
        const pendNum = parseRadarNumber(radarPendInput);
        patch.radarEstado =
          isBalanceSettled(radarEstadoInput) ||
          radarEstadoInput === 'Faltante No Entregado (NCR / Reclamo)'
            ? 'Pendiente Arribo Parte B'
            : radarEstadoInput;
        if (pendNum !== null) patch.radarUnidadesPendientes = pendNum;
        if (radarEtaInput.trim()) patch.radarEta = radarEtaInput.trim();
        if (radarRelInput.trim()) {
          const cleanRel = sanitizeSapField(radarRelInput, true);
          patch.radarRelacionados = cleanRel === '-' ? '' : cleanRel;
        }
        if (radarRefInput.trim()) patch.radarReferencia = radarRefInput.trim();
      }
      patch.observaciones =
        obsInput.trim() ||
        (effectiveRecep === 'Cuadrado (0 Diferencias)'
          ? 'Cierre de contenedor completado (Carpeta con Facturas, Portada y Control Calidad).'
          : effectiveRecep === 'Discrepancia / NCR (40...)'
            ? `Discrepancia / faltante físico no entregado${
                parseRadarNumber(radarPendInput)
                  ? ` (${parseRadarNumber(radarPendInput)} unds${
                      parseRadarNumber(radarBultosInput)
                        ? `, ${parseRadarNumber(radarBultosInput)} bultos`
                        : ''
                    })`
                  : ''
              }; gestionar NCR (Nota de Crédito).`
            : `Cierre parcial; pendiente Parte B${
                parseRadarNumber(radarPendInput)
                  ? ` (${parseRadarNumber(radarPendInput)} unds en Radar)`
                  : ''
              }.`);
    } else if (milestone === 'despacho_tiendas') {
      patch.s6CierreDespacho = despachoOutcome;
      patch.observaciones =
        obsInput.trim() ||
        (despachoOutcome === 'Cierre Despacho Listo'
          ? 'Despacho a tiendas (Mov 641) completado. Contenedor en Cierre Total.'
          : `Despacho actualizado: ${despachoOutcome}.`);
    } else if (milestone === 'radar_saldo') {
      const isZeroed = isBalanceSettled(radarEstadoInput);
      const isNcrMode = radarEstadoInput === 'Faltante No Entregado (NCR / Reclamo)';
      const totalNum = parseRadarNumber(radarTotalInput);
      const recibNum = parseRadarNumber(radarRecibInput);
      const explicitPend = parseRadarNumber(radarPendInput);
      const computedPend =
        isZeroed
          ? 0
          : explicitPend !== null
            ? explicitPend
            : totalNum !== null && recibNum !== null
              ? Math.max(0, totalNum - recibNum)
              : 0;
      const bultosNum = isZeroed ? 0 : parseRadarNumber(radarBultosInput);
      const cleanRel =
        !isNcrMode && radarRelInput.trim()
          ? sanitizeSapField(radarRelInput, true)
          : '';

      patch.radarEstado = radarEstadoInput;
      patch.radarUnidadesPendientes = computedPend;
      patch.radarUnidadesTotal = totalNum;
      patch.radarUnidadesRecibidas =
        recibNum !== null
          ? recibNum
          : totalNum !== null && totalNum >= computedPend
            ? totalNum - computedPend
            : null;
      patch.radarBultosPendientes = bultosNum;
      patch.radarEta = isNcrMode ? '' : radarEtaInput.trim();
      patch.radarRelacionados = cleanRel === '-' ? '' : cleanRel;
      patch.radarReferencia = radarRefInput.trim();
      patch.observaciones =
        obsInput.trim() ||
        (radarEstadoInput === 'NCR / Nota de Crédito Aplicada'
          ? 'Faltante no entregado cerrado — Nota de Crédito (NCR) aplicada.'
          : isZeroed
            ? 'Saldo Radar conciliado con 0 diferencias.'
            : isNcrMode
              ? `Faltante físico no entregado (no está en Radar): ${computedPend} unds${
                  bultosNum ? ` y ${bultosNum} bultos` : ''
                } en gestión NCR / Nota de Crédito.`
              : `Radar actualizado: ${radarEstadoInput} (${computedPend} unds pendientes${
                  radarEtaInput.trim() ? `, ETA ${radarEtaInput.trim()}` : ''
                }).`);
    }

    const merged: ContainerRecord = { ...base, ...patch };
    const diffs = computeFieldDiff(base, patch);
    const beforeEstado = computeEstadoMaestro(base);
    const afterEstado = computeEstadoMaestro(merged);
    const sapMsg = computeSapNotification(merged);

    return { base, patch, merged, diffs, beforeEstado, afterEstado, sapMsg };
  }, [
    mode,
    selectedContainer,
    containers.length,
    newCodeValidation.normalized,
    milestone,
    duaStatus,
    poInput,
    pedidoNacInput,
    vl31nInput,
    ewmInput,
    huInput,
    saludoInput,
    montajeType,
    montajeResponsable,
    ccOutcome,
    recepOutcome,
    autoUnlock641,
    despachoOutcome,
    obsInput,
    notasInput,
    radarEstadoInput,
    radarPendInput,
    radarTotalInput,
    radarRecibInput,
    radarBultosInput,
    radarEtaInput,
    radarRelInput,
    radarRefInput,
    reportRadarOnClose,
  ]);

  if (!open) return null;

  const activeMilestoneMeta = MILESTONES.find((m) => m.id === milestone)!;

  const handleConfirmSave = () => {
    const label = activeMilestoneMeta.title;
    if (mode === 'update' && selectedContainer) {
      onCommitUpdate(selectedContainer.id, computedPreview.patch, label);
    } else {
      const { id: _id, numero: _num, historial: _hist, ...rest } = computedPreview.merged;
      onCommitCreate(rest, `Alta: ${label}`);
    }
    onClose();
  };

  const handleCopyPreview = async () => {
    if (computedPreview.sapMsg === '-') return;
    try {
      await navigator.clipboard.writeText(computedPreview.sapMsg);
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  const canProceedStep1 =
    mode === 'update'
      ? Boolean(selectedContainer)
      : Boolean(newCodeValidation.normalized && !newCodeValidation.error);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wizard-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="wizard-title"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Asistente de actualización operativa
            </h2>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className={step === 1 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                1. Contenedor
              </span>
              <span aria-hidden="true">·</span>
              <span className={step === 2 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                2. Hito ocurrido
              </span>
              <span aria-hidden="true">·</span>
              <span className={step === 3 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                3. Datos y confirmación
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Cerrar asistente"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 && (
            <div className="space-y-5">
              {/* Mode selector */}
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setMode('update')}
                  className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                    mode === 'update'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Actualizar contenedor existente
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('create');
                    setSelectedId(null);
                    setMilestone('arribo_dua');
                  }}
                  className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                    mode === 'create'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Registrar nuevo contenedor
                </button>
              </div>

              {mode === 'update' ? (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar por IMP-, PO 43..., Factura 41... o Entrega 18..."
                      autoFocus
                      className="h-10 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                  </div>

                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {matchingContainers.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Sin resultados. Puedes cambiar a «Registrar nuevo contenedor».
                      </div>
                    ) : (
                      matchingContainers.map((c) => {
                        const isSelected = c.id === selectedId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedId(c.id);
                              hydrateFromContainer(c);
                            }}
                            className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                              isSelected
                                ? 'bg-blue-50 dark:bg-blue-950/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  {c.contenedor}
                                </span>
                                <span className="text-slate-300 dark:text-slate-700">·</span>
                                <span className="truncate text-xs text-slate-600 dark:text-slate-300">
                                  {computeEstadoMaestro(c)}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                Fila #{c.numero} · Act. {c.fechaAct} · VL31N {c.entregaVl31n}
                              </div>
                            </div>
                            {isSelected && (
                              <Check className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                    <label className="block">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        <PackagePlus className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                        Código del nuevo contenedor (Ubicación EWM)
                      </span>
                      <input
                        type="text"
                        value={newCodeRaw}
                        onChange={(e) => setNewCodeRaw(e.target.value)}
                        placeholder="Ej. IMP-355 o 355"
                        autoFocus
                        className="mt-2 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                      />
                    </label>
                    {newCodeRaw.trim() && !newCodeValidation.error && (
                      <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
                        Se registrará como{' '}
                        <strong className="font-mono">{newCodeValidation.normalized}</strong> (único en bitácora).
                      </p>
                    )}
                    {newCodeValidation.error && (
                      <div className="mt-2 space-y-2">
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {newCodeValidation.error}
                        </p>
                        {newCodeValidation.duplicate && (
                          <button
                            type="button"
                            onClick={() => {
                              const dup = newCodeValidation.duplicate!;
                              setMode('update');
                              setSelectedId(dup.id);
                              hydrateFromContainer(dup);
                              setStep(2);
                            }}
                            className="rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/70 dark:hover:text-blue-200"
                          >
                            Actualizar {newCodeValidation.duplicate.contenedor} existente →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Contenedor seleccionado:{' '}
                <strong className="font-mono text-sm text-slate-900 dark:text-slate-100">
                  {computedPreview.base.contenedor}
                </strong>{' '}
                · Selecciona el hito que ocurrió hoy para propagar automáticamente las etapas dependientes.
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {MILESTONES.map((m) => {
                  const active = milestone === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setMilestone(m.id);
                        setObsInput('');
                      }}
                      className={`flex flex-col items-start rounded-md border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {m.stepNum}.
                        </span>
                        {active && (
                          <Check className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {m.title}
                      </div>
                      <div className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400">
                        {m.subtitle}
                      </div>
                      <div className="mt-2 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {m.impact}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                    {computedPreview.merged.contenedor}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeMilestoneMeta.title}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Cambiar hito
                </button>
              </div>

              {/* Milestone-specific inputs */}
              <div className="space-y-3 text-xs">
                {milestone === 'arribo_dua' && (
                  <>
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Estado Aduana y DUA
                      </span>
                      <select
                        value={duaStatus}
                        onChange={(e) => setDuaStatus(e.target.value as Stage1Aduana)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="DUA y Docs Listos">DUA y Docs Listos</option>
                        <option value="En Radar / Tránsito">En Radar / Tránsito</option>
                        <option value="Pendiente Docs">Pendiente Docs</option>
                      </select>
                    </label>
                    <div className="space-y-3">
                      <SmartSapBlockPaste
                        onDetected={(res) => {
                          if (res.pos.length > 0) {
                            const existing = poInput
                              ? poInput.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                              : [];
                            setPoInput(formatPoList([...existing, ...res.pos]));
                          }
                          if (res.pedidos41.length > 0) {
                            const existing41 = pedidoNacInput
                              ? pedidoNacInput.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                              : [];
                            setPedidoNacInput(formatPoList([...existing41, ...res.pedidos41]));
                          }
                        }}
                      />
                      <PoListEditor
                        label="Órdenes de Compra PO (43...)"
                        value={poInput}
                        onChange={setPoInput}
                      />
                      <Pedido41ListEditor
                        label="Pedido Nacionaliz. (41...)"
                        value={pedidoNacInput}
                        onChange={setPedidoNacInput}
                      />
                    </div>
                  </>
                )}

                {milestone === 'ingreso_sap' && (
                  <div className="space-y-3">
                    <SmartSapBlockPaste
                      onDetected={(res) => {
                        if (
                          res.entregasVl31n.length > 0 ||
                          res.docsEwm.length > 0 ||
                          res.hus.length > 0
                        ) {
                          const merged = mergeDetectedDeliveries(
                            vl31nInput,
                            ewmInput,
                            huInput,
                            res.entregasVl31n,
                            res.docsEwm,
                            res.hus
                          );
                          setVl31nInput(merged.entregaVl31n === '-' ? '' : merged.entregaVl31n);
                          setEwmInput(merged.docEntregaEwm === '-' ? '' : merged.docEntregaEwm);
                          setHuInput(merged.hu === '-' ? '' : merged.hu);
                        }
                        if (res.pedidos41.length > 0) {
                          const existing41 = pedidoNacInput
                            ? pedidoNacInput.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                            : [];
                          setPedidoNacInput(formatPoList([...existing41, ...res.pedidos41]));
                        }
                        if (res.pos.length > 0) {
                          const existing = poInput
                            ? poInput.split(/[\s,;|/\n\r\t]+/).filter(Boolean)
                            : [];
                          setPoInput(formatPoList([...existing, ...res.pos]));
                        }
                      }}
                    />
                    <SapDeliveriesEditor
                      pedidoNac={pedidoNacInput || selectedContainer?.pedidoNac}
                      entregaVl31n={vl31nInput}
                      docEntregaEwm={ewmInput}
                      hu={huInput}
                      onChange={(nextVl, nextEwm, nextHu) => {
                        setVl31nInput(nextVl);
                        setEwmInput(nextEwm);
                        setHuInput(nextHu);
                      }}
                    />
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Saludo para notificación SAP
                      </span>
                      <select
                        value={saludoInput}
                        onChange={(e) => setSaludoInput(e.target.value as SaludoOption)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="Buenos días">Buenos días</option>
                        <option value="Buenas tardes">Buenas tardes</option>
                      </select>
                    </label>
                  </div>
                )}

                {milestone === 'montaje_ciegas' && (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Resultado del montaje
                        </span>
                        <select
                          value={montajeType}
                          onChange={(e) =>
                            setMontajeType(e.target.value as Stage3MontajeCiegas)
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="Listo (Solo Doc. Proveedor)">
                            Listo (Solo Doc. Proveedor)
                          </option>
                          <option value="Listo (Completo)">Listo (Completo)</option>
                          <option value="En Cola A Ciegas">En Cola A Ciegas</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Responsable del montaje
                        </span>
                        <input
                          type="text"
                          value={montajeResponsable}
                          onChange={(e) => setMontajeResponsable(e.target.value)}
                          placeholder="Ej. Operador / Supervisor"
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                    </div>
                    <div className="space-y-3">
                      <PoListEditor
                        label="Órdenes de Compra PO (43...) opcional"
                        value={poInput}
                        onChange={setPoInput}
                        compact
                      />
                      <Pedido41ListEditor
                        label="Pedido Nac. (41...) opcional"
                        value={pedidoNacInput}
                        onChange={setPedidoNacInput}
                        compact
                      />
                    </div>
                  </>
                )}

                {milestone === 'control_calidad' && (
                  <label className="block">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Estado del archivo Control Calidad (ZDescarga)
                    </span>
                    <select
                      value={ccOutcome}
                      onChange={(e) => setCcOutcome(e.target.value as Stage4ControlCalidad)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="CC Aprobado (ZDescarga)">
                        CC Aprobado (ZDescarga) — listo para cuadre 3-Way
                      </option>
                      <option value="Pendiente Revisión Final CC">
                        Pendiente Revisión Final CC — auditoría de diferencias / bultos
                      </option>
                    </select>
                  </label>
                )}

                {milestone === 'cierre_recepcion' && (
                  <div className="space-y-3">
                    <label className="block">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Resultado de conciliación 3-Way (Mov 101)
                      </span>
                      <select
                        value={reportRadarOnClose ? 'Parcial / Pendiente Parte B' : recepOutcome}
                        onChange={(e) => {
                          const nextVal = e.target.value as Stage5CierreRecepcion;
                          setRecepOutcome(nextVal);
                          setReportRadarOnClose(nextVal === 'Parcial / Pendiente Parte B');
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="Cuadrado (0 Diferencias)">
                          Cuadrado (0 Diferencias) — Recepción Cerrada
                        </option>
                        <option value="Discrepancia / NCR (40...)">
                          Discrepancia / NCR (40...) — Faltante o avería
                        </option>
                        <option value="Parcial / Pendiente Parte B">
                          Parcial / Pendiente Parte B
                        </option>
                      </select>
                    </label>
                    {recepOutcome === 'Cuadrado (0 Diferencias)' && !reportRadarOnClose && (
                      <label className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <input
                          type="checkbox"
                          checked={autoUnlock641}
                          onChange={(e) => setAutoUnlock641(e.target.checked)}
                          className="h-4 w-4 rounded border-emerald-400 text-emerald-700"
                        />
                        <span>
                          Desbloquear automáticamente Etapa 6 a{' '}
                          <strong>Pre-Cableado 80% (Listo Mov 641)</strong>
                        </span>
                      </label>
                    )}

                    {recepOutcome === 'Discrepancia / NCR (40...)' && !reportRadarOnClose && (
                      <div className="space-y-3 rounded-md border border-red-200 bg-red-50/40 p-3 dark:border-red-900/60 dark:bg-red-950/20">
                        <div className="text-xs font-semibold text-red-800 dark:text-red-300">
                          Faltante físico no entregado (NCR / Nota de Crédito — no registrado en Radar)
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <label className="block">
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Facturadas
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={radarTotalInput}
                              onChange={(e) => {
                                setRadarTotalInput(e.target.value);
                                const tot = parseRadarNumber(e.target.value);
                                const rec = parseRadarNumber(radarRecibInput);
                                if (tot !== null && rec !== null) {
                                  setRadarPendInput(String(Math.max(0, tot - rec)));
                                }
                              }}
                              placeholder="51426"
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Recibidas
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={radarRecibInput}
                              onChange={(e) => {
                                setRadarRecibInput(e.target.value);
                                const tot = parseRadarNumber(radarTotalInput);
                                const rec = parseRadarNumber(e.target.value);
                                if (tot !== null && rec !== null) {
                                  setRadarPendInput(String(Math.max(0, tot - rec)));
                                }
                              }}
                              placeholder="50820"
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Unds. faltantes
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={radarPendInput}
                              onChange={(e) => setRadarPendInput(e.target.value)}
                              placeholder="606"
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Bultos falt.
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={radarBultosInput}
                              onChange={(e) => setRadarBultosInput(e.target.value)}
                              placeholder="27"
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                            />
                          </label>
                        </div>
                        <label className="block">
                          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            Referencia NCR / Nota de Crédito
                          </span>
                          <input
                            type="text"
                            value={radarRefInput}
                            onChange={(e) => setRadarRefInput(e.target.value)}
                            placeholder="Ej. Presentación NCR · Dif. OC vs Factura -114 · Faltante físico -606 unds"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                          />
                        </label>
                      </div>
                    )}

                    <label className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      <input
                        type="checkbox"
                        checked={reportRadarOnClose || recepOutcome === 'Parcial / Pendiente Parte B'}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setReportRadarOnClose(checked);
                          if (checked) {
                            setRecepOutcome('Parcial / Pendiente Parte B');
                          } else {
                            setRecepOutcome('Cuadrado (0 Diferencias)');
                          }
                        }}
                        className="h-4 w-4 rounded border-amber-400 text-amber-700"
                      />
                      <span>
                        Reportar saldo pendiente en Radar / Parte B (registra unidades y ETA)
                      </span>
                    </label>

                    {(reportRadarOnClose || recepOutcome === 'Parcial / Pendiente Parte B') && (
                      <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="block">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              Unidades pendientes
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={radarPendInput}
                              onChange={(e) => setRadarPendInput(e.target.value)}
                              placeholder="Ej. 480"
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                            />
                          </label>
                          <label className="block">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              ETA Parte B / Saldo
                            </span>
                            <input
                              type="date"
                              value={radarEtaInput}
                              onChange={(e) => setRadarEtaInput(e.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </label>
                        </div>
                        <RelatedContainersEditor
                          label="Contenedores relacionados (Parte B / -2)"
                          value={radarRelInput}
                          onChange={setRadarRelInput}
                        />
                      </div>
                    )}
                  </div>
                )}

                {milestone === 'despacho_tiendas' && (
                  <label className="block">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Estado de Despacho Tiendas (Mov 641)
                    </span>
                    <select
                      value={despachoOutcome}
                      onChange={(e) =>
                        setDespachoOutcome(e.target.value as Stage6CierreDespacho)
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="Pre-Cableado 80% (Listo Mov 641)">
                        Pre-Cableado 80% (Listo Mov 641)
                      </option>
                      <option value="En Distribución Tiendas">En Distribución Tiendas</option>
                      <option value="Cierre Despacho Listo">
                        Cierre Despacho Listo (7. Cierre Total)
                      </option>
                    </select>
                  </label>
                )}

                {milestone === 'radar_saldo' && (() => {
                  const isNcrMode =
                    radarEstadoInput === 'Faltante No Entregado (NCR / Reclamo)';
                  return (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            Tipo / Estado de Saldo o Faltante
                          </span>
                          <select
                            value={radarEstadoInput}
                            onChange={(e) => {
                              const val = e.target.value as RadarEstado;
                              setRadarEstadoInput(val);
                              if (isBalanceSettled(val)) {
                                setRadarPendInput('0');
                                setRadarBultosInput('0');
                              }
                            }}
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {CATALOGOS.radarEstados.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isNcrMode
                              ? 'Unidades faltantes (no entregadas)'
                              : 'Unidades pendientes (Radar)'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={radarPendInput}
                            onChange={(e) => setRadarPendInput(e.target.value)}
                            placeholder="Ej. 606 (o deja vacío si llenas Facturadas y Recib.)"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                          />
                        </label>
                      </div>

                      {isNcrMode && (
                        <div className="rounded-md border border-red-200 bg-red-50/60 px-3 py-2 text-[11px] text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                          Esta clasificación indica que las unidades fueron{' '}
                          <strong>facturadas pero no entregadas físicamente</strong> (no vienen en
                          Radar) y se gestionan por <strong>NCR / Nota de Crédito</strong>.
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isNcrMode
                              ? 'Unds. facturadas proveedor'
                              : 'Unds. totales (opcional)'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={radarTotalInput}
                            onChange={(e) => {
                              setRadarTotalInput(e.target.value);
                              const tot = parseRadarNumber(e.target.value);
                              const rec = parseRadarNumber(radarRecibInput);
                              if (tot !== null && rec !== null) {
                                setRadarPendInput(String(Math.max(0, tot - rec)));
                              }
                            }}
                            placeholder="51426"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isNcrMode
                              ? 'Unds. recibidas físicamente'
                              : 'Unds. recibidas (opcional)'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={radarRecibInput}
                            onChange={(e) => {
                              setRadarRecibInput(e.target.value);
                              const tot = parseRadarNumber(radarTotalInput);
                              const rec = parseRadarNumber(e.target.value);
                              if (tot !== null && rec !== null) {
                                setRadarPendInput(String(Math.max(0, tot - rec)));
                              }
                            }}
                            placeholder="50820"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isNcrMode ? 'Bultos faltantes' : 'Bultos pendientes'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={radarBultosInput}
                            onChange={(e) => setRadarBultosInput(e.target.value)}
                            placeholder="27"
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                          />
                        </label>
                      </div>

                      {!isNcrMode && (
                        <div className="space-y-3">
                          <label className="block">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              ETA Radar / Arribo Parte B
                            </span>
                            <input
                              type="date"
                              value={radarEtaInput}
                              onChange={(e) => setRadarEtaInput(e.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </label>
                          <RelatedContainersEditor
                            label="Contenedores relacionados (Parte B / -2)"
                            value={radarRelInput}
                            onChange={setRadarRelInput}
                          />
                        </div>
                      )}

                      <label className="block">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {isNcrMode
                            ? 'Referencia NCR / Nota de Crédito (folio, monto, observación)'
                            : 'Referencia / Nota del Radar (BL, semana, observación)'}
                        </span>
                        <input
                          type="text"
                          value={radarRefInput}
                          onChange={(e) => setRadarRefInput(e.target.value)}
                          placeholder={
                            isNcrMode
                              ? 'Ej. Presentación NCR · Faltante físico -606 unds / -27 bultos'
                              : 'Ej. Radar Sem 47 · Saldo pendiente en puerto Caldera'
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                      </label>
                    </div>
                  );
                })()}

                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Observaciones operativas (opcional — se genera automática si la dejas vacía)
                  </span>
                  <textarea
                    rows={2}
                    value={obsInput}
                    onChange={(e) => setObsInput(e.target.value)}
                    placeholder="Ej. Carpeta física entregada con Facturas, Portada y ZDescarga..."
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                  />
                </label>
              </div>

              {/* Automatic Impact Preview (Before -> After) */}
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Impacto automático ({computedPreview.diffs.length} campos)
                  </span>
                  <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                    {computedPreview.afterEstado}
                  </span>
                </div>

                {computedPreview.beforeEstado !== computedPreview.afterEstado && (
                  <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                    Estado Maestro:{' '}
                    <span className="line-through opacity-70">{computedPreview.beforeEstado}</span>{' '}
                    → <strong className="text-emerald-700 dark:text-emerald-400">{computedPreview.afterEstado}</strong>
                  </div>
                )}

                <div className="mt-2.5 space-y-1 text-xs">
                  {computedPreview.diffs.slice(0, 6).map((d) => (
                    <div
                      key={d.field}
                      className="flex items-baseline justify-between gap-3 border-t border-slate-200/70 pt-1 dark:border-slate-800"
                    >
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        {d.label}
                      </span>
                      <span className="truncate text-right text-slate-800 dark:text-slate-200">
                        {d.to}
                      </span>
                    </div>
                  ))}
                </div>

                {computedPreview.sapMsg !== '-' && (
                  <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Notificación SAP generada</span>
                      <button
                        type="button"
                        onClick={handleCopyPreview}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        {copiedPreview ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" /> Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copiar
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                      {computedPreview.sapMsg}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Atrás</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Cancelar
            </button>
            {step === 1 && (
              <button
                type="button"
                disabled={!canProceedStep1}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-40"
              >
                <span>Elegir hito</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <span>Continuar</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                onClick={handleConfirmSave}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  {mode === 'create'
                    ? 'Crear contenedor y actualizar tablero'
                    : 'Aplicar actualización'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
