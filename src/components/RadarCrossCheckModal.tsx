import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Radar,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  CATALOGOS,
  ContainerRecord,
  RadarEstado,
} from '../types/operations';
import {
  aggregateRadarMatches,
  buildSheetDataset,
  extractRadarRowsWithMapping,
  formatRadarPreviewCell,
  matchRadarRowsToContainers,
  parseRadarTextToDataset,
  parseRadarWorkbookDataset,
  RadarColumnMapping,
  RadarWorkbookParseResult,
} from '../lib/radarMatcher';
import * as XLSX from 'xlsx';
import { getTodayIso } from '../lib/workflowEngine';

export interface RadarBatchUpdate {
  containerId: string;
  patch: Partial<ContainerRecord>;
  summary: string;
}

interface RadarCrossCheckModalProps {
  open: boolean;
  containers: ContainerRecord[];
  onClose: () => void;
  onApplyRadarBatch: (
    updates: RadarBatchUpdate[],
    newContainers: Array<Omit<ContainerRecord, 'id' | 'numero' | 'historial'>>
  ) => void;
}

const SAMPLE_RADAR_TEXT = [
  'Contenedor\tUnds Pendientes\tETA\tEstado Parte B\tRelacionados\tReferencia Radar',
  'CONT-101-1\t480\t2026-11-28\tPendiente Arribo Parte B\tCONT-101-2\tRadar Sem 47 · Saldo pendiente en puerto',
  'CONT-102-1\t220\t2026-11-25\tEn Muelle / Descarga Parte B\tCONT-102-2\tRadar Sem 47 · Parte B en descarga',
  'CONT-103-1\t0\t\tConciliado 0 Dif (Radar)\t\tSin saldos abiertos en Radar',
].join('\n');

const MATCH_REASON_LABELS: Record<'IMP' | 'IMP_BASE' | 'PO' | 'PEDIDO_41', string> = {
  IMP: 'Coincidencia exacta IMP',
  IMP_BASE: 'Mismo prefijo IMP',
  PO: 'Cruce por PO 43...',
  PEDIDO_41: 'Cruce por Pedido 41...',
};

export const RadarCrossCheckModal: React.FC<RadarCrossCheckModalProps> = ({
  open,
  containers,
  onClose,
  onApplyRadarBatch,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [rawText, setRawText] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);

  // Parsed workbook dataset + active sheet + editable column mapping
  const [workbookData, setWorkbookData] = useState<RadarWorkbookParseResult | null>(null);
  const [activeSheetName, setActiveSheetName] = useState<string>('');
  const [columnMapping, setColumnMapping] = useState<RadarColumnMapping | null>(null);
  const [showColumnMapper, setShowColumnMapper] = useState(true);
  const [showSheetPreview, setShowSheetPreview] = useState(false);
  const [showZeroSaldoRows, setShowZeroSaldoRows] = useState(false);

  // Selection & status overrides keyed by container.id
  const [selectedContainerIds, setSelectedContainerIds] = useState<Record<string, boolean>>({});
  const [estadoOverrides, setEstadoOverrides] = useState<Record<string, RadarEstado>>({});
  const [createUnmatched, setCreateUnmatched] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDataset = useMemo(() => {
    if (!workbookData || !activeSheetName) return null;
    return workbookData.sheets[activeSheetName] || null;
  }, [workbookData, activeSheetName]);

  const parsedRows = useMemo(() => {
    if (!activeDataset || !columnMapping) return [];
    return extractRadarRowsWithMapping(activeDataset, columnMapping);
  }, [activeDataset, columnMapping]);

  const { matchedContainers, unmatchedGroups } = useMemo(() => {
    const rawMatches = matchRadarRowsToContainers(parsedRows, containers);
    return aggregateRadarMatches(rawMatches);
  }, [parsedRows, containers]);

  // Re-initialize default selections & status overrides whenever the sheet or column mapping changes
  useEffect(() => {
    const nextSel: Record<string, boolean> = {};
    const nextEst: Record<string, RadarEstado> = {};
    for (const m of matchedContainers) {
      const beforeUnits = m.container.radarUnidadesPendientes ?? 0;
      // Default-select containers with open balance OR containers reconciling a previous balance back to 0
      nextSel[m.container.id] = m.unidadesPendientes > 0 || beforeUnits > 0;
      nextEst[m.container.id] = m.estadoSugerido;
    }
    setSelectedContainerIds(nextSel);
    setEstadoOverrides(nextEst);
  }, [matchedContainers]);

  if (!open) return null;

  const resetAndClose = () => {
    setStep(1);
    setRawText('');
    setWorkbookData(null);
    setActiveSheetName('');
    setColumnMapping(null);
    setSourceLabel('');
    setParseError(null);
    setSelectedContainerIds({});
    setEstadoOverrides({});
    setCreateUnmatched(false);
    setShowZeroSaldoRows(false);
    setShowColumnMapper(true);
    setShowSheetPreview(false);
    onClose();
  };

  const openStep2WithWorkbook = (wb: RadarWorkbookParseResult, label: string) => {
    const ds = wb.sheets[wb.selectedSheetName];
    if (!ds || ds.matrix.length === 0) {
      setParseError(
        'El archivo o texto está vacío. Verifica que contenga filas de datos.'
      );
      return;
    }
    setParseError(null);
    setWorkbookData(wb);
    setActiveSheetName(wb.selectedSheetName);
    setColumnMapping({ ...ds.suggestedMapping });
    setSourceLabel(label);
    setCreateUnmatched(false);
    setShowZeroSaldoRows(false);
    setShowColumnMapper(true);
    // Open sheet preview automatically when 0 containers matched so user sees raw columns immediately
    setShowSheetPreview(ds.estimatedContainerMatches === 0);
    setStep(2);
  };

  const handleAnalyzeText = () => {
    const wb = parseRadarTextToDataset(rawText, containers);
    openStep2WithWorkbook(wb, 'Tabla pegada del Radar');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const wb = await parseRadarWorkbookDataset(file, containers);
      openStep2WithWorkbook(wb, `Archivo ${file.name}`);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo del Radar (.xlsx / .csv).'
      );
    }
  };

  const handleSwitchSheet = (sheetName: string) => {
    if (!workbookData) return;
    const ds = workbookData.sheets[sheetName];
    if (!ds) return;
    setActiveSheetName(sheetName);
    setColumnMapping({ ...ds.suggestedMapping });
    setShowSheetPreview(ds.estimatedContainerMatches === 0);
  };

  const handleHeaderRowChange = (newHeaderRowIdx: number) => {
    if (!workbookData || !activeDataset) return;
    const rebuilt = buildSheetDataset(
      activeDataset.sheetName,
      activeDataset.matrix,
      containers,
      newHeaderRowIdx
    );
    setWorkbookData({
      ...workbookData,
      sheets: {
        ...workbookData.sheets,
        [activeDataset.sheetName]: rebuilt,
      },
    });
    setColumnMapping({ ...rebuilt.suggestedMapping });
  };

  const updateMappingCol = (key: keyof RadarColumnMapping, colIdx: number) => {
    setColumnMapping((prev) => (prev ? { ...prev, [key]: colIdx } : prev));
  };

  const visibleMatches = showZeroSaldoRows
    ? matchedContainers
    : matchedContainers.filter(
        (m) => m.unidadesPendientes > 0 || (m.container.radarUnidadesPendientes ?? 0) > 0
      );

  const zeroSaldoHiddenCount = matchedContainers.length - visibleMatches.length;

  const selectedMatches = matchedContainers.filter(
    (m) => selectedContainerIds[m.container.id] === true
  );

  const totalPendingToApply = selectedMatches.reduce((acc, m) => {
    const est = estadoOverrides[m.container.id] || m.estadoSugerido;
    const eff =
      est === 'Conciliado 0 Dif (Radar)' || est === 'Sin Saldos (Completo)'
        ? 0
        : m.unidadesPendientes;
    return acc + eff;
  }, 0);

  // Only valid IMP-XXX groups with pending > 0 (or valid import codes) are offered for auto-creation
  const creatableUnmatched = unmatchedGroups.filter(
    (g) => g.isValidImportCode && g.unidadesPendientes > 0
  );

  const handleApply = () => {
    const today = getTodayIso();
    const updates: RadarBatchUpdate[] = selectedMatches.map((m) => {
      const chosenEstado = estadoOverrides[m.container.id] || m.estadoSugerido;
      const finalPending =
        chosenEstado === 'Conciliado 0 Dif (Radar)' ||
        chosenEstado === 'Sin Saldos (Completo)'
          ? 0
          : m.unidadesPendientes;

      const patch: Partial<ContainerRecord> = {
        fechaAct: today,
        radarEstado: chosenEstado,
        radarUnidadesPendientes: finalPending,
      };

      if (m.unidadesTotal !== null) {
        patch.radarUnidadesTotal = m.unidadesTotal;
        if (m.unidadesRecibidas !== null) {
          patch.radarUnidadesRecibidas = m.unidadesRecibidas;
        } else if (m.unidadesTotal >= finalPending) {
          patch.radarUnidadesRecibidas = m.unidadesTotal - finalPending;
        }
      }
      if (m.bultosPendientes !== null) {
        patch.radarBultosPendientes = finalPending === 0 ? 0 : m.bultosPendientes;
      } else if (finalPending === 0) {
        patch.radarBultosPendientes = 0;
      }
      if (m.eta) {
        patch.radarEta = m.eta;
      }
      if (m.relacionados) {
        patch.radarRelacionados = m.relacionados;
      }
      if (m.referencia) {
        patch.radarReferencia = m.referencia;
      }

      return {
        containerId: m.container.id,
        patch,
        summary: `Cruce Radar (${sourceLabel}): ${chosenEstado}${
          finalPending > 0
            ? ` · ${finalPending.toLocaleString('es-CR')} unds pend. (${m.matchedLinesCount} líns.)`
            : ' · 0 unds pend.'
        }`,
      };
    });

    const newContainers: Array<Omit<ContainerRecord, 'id' | 'numero' | 'historial'>> = [];
    if (createUnmatched) {
      creatableUnmatched.forEach((g) => {
        newContainers.push({
          contenedor: g.displayCode,
          fechaAct: today,
          po: g.poRef || '-',
          pedidoNac: g.pedidoNacRef || '-',
          entregaVl31n: '-',
          docEntregaEwm: '-',
          hu: '-',
          s1Aduana: 'En Radar / Tránsito',
          s2IngresoSap: 'Sin Doc. 18... Aún',
          s3MontajeCiegas: 'Pendiente',
          s4ControlCalidad: 'Sin CC (Espera Muelle)',
          s5CierreRecepcion:
            g.unidadesPendientes > 0 ? 'Parcial / Pendiente Parte B' : 'Pendiente Cierre',
          s6CierreDespacho: 'Bloqueado por Recepción',
          observaciones:
            g.referencia ||
            `Alta desde Cruce Radar (${g.unidadesPendientes} unds pendientes en ${g.linesCount} líneas).`,
          saludo: '-',
          notas: g.relacionados ? `Relacionado Radar: ${g.relacionados}` : '',
          radarEstado: g.estadoSugerido,
          radarUnidadesTotal: g.unidadesTotal,
          radarUnidadesRecibidas:
            g.unidadesTotal !== null && g.unidadesTotal >= g.unidadesPendientes
              ? g.unidadesTotal - g.unidadesPendientes
              : null,
          radarUnidadesPendientes: g.unidadesPendientes,
          radarBultosPendientes: g.bultosPendientes,
          radarEta: g.eta,
          radarRelacionados: g.relacionados,
          radarReferencia: g.referencia || sourceLabel,
        });
      });
    }

    onApplyRadarBatch(updates, newContainers);
    resetAndClose();
  };

  const renderColSelect = (label: string, key: keyof RadarColumnMapping) => {
    if (!activeDataset || !columnMapping) return null;
    return (
      <label className="block">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
          {label}
        </span>
        <select
          value={columnMapping[key]}
          onChange={(e) => updateMappingCol(key, Number(e.target.value))}
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <option value={-1}>— No usar —</option>
          {activeDataset.headers.map((h, idx) => {
            const sample = activeDataset.sampleValues[idx];
            return (
              <option key={idx} value={idx}>
                {h}
                {sample ? ` (ej. ${sample})` : ''}
              </option>
            );
          })}
        </select>
      </label>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="radar-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
              <Radar className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="radar-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Cruce rápido con Radar (Saldos y Unidades Pendientes)
              </h2>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className={step === 1 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                  1. Pegar o cargar Radar
                </span>
                <span aria-hidden="true">·</span>
                <span className={step === 2 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                  2. Verificar columnas, consolidado por contenedor y aplicar
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Cerrar cruce con Radar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 ? (
            <div className="space-y-4">
              <div className="flex flex-col justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 sm:flex-row sm:items-center">
                <div>
                  Pega filas directo desde tu hoja de Radar o sube el archivo{' '}
                  <span className="font-mono font-medium">.xlsx / .csv</span>. Si tu Radar tiene múltiples líneas (SKUs/POs) por importación, el cruce las{' '}
                  <strong>consolida y suma automáticamente por contenedor</strong>.
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setRawText(SAMPLE_RADAR_TEXT);
                      setParseError(null);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Cargar ejemplo de formato
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/70 dark:hover:text-blue-200 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Subir .xlsx / .csv</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Pegar tabla del Radar (separada por tabulaciones, comas o punto y coma)
                </span>
                <textarea
                  rows={9}
                  value={rawText}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    if (parseError) setParseError(null);
                  }}
                  placeholder={`Ejemplo:\nIMP-201-1\t480\t2026-11-28\tPendiente Arribo Parte B\tRadar Sem 47 · IMP-201-2`}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                />
              </label>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Cruce seguro por:
                </span>
                <span>Contenedor IMP-XXX</span>
                <span aria-hidden="true">·</span>
                <span>PO 43...</span>
                <span aria-hidden="true">·</span>
                <span>Pedido 41...</span>
                <span aria-hidden="true">·</span>
                <span>Mapeo editable en paso 2</span>
              </div>

              {parseError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {parseError}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Strip (zero pills) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    Origen: <strong className="text-slate-900 dark:text-slate-100">{sourceLabel}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {parsedRows.length.toLocaleString('es-CR')} filas leídas
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {matchedContainers.length} contenedores coincidentes
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {unmatchedGroups.length} referencias sin registro
                  </span>
                </div>
                <div className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                  Total seleccionado: {totalPendingToApply.toLocaleString('es-CR')} unds pendientes
                </div>
              </div>

              {/* Column Mapper & Sheet Selector (prevents wrong-column bugs on any Excel format) */}
              {activeDataset && columnMapping && (
                <div className="rounded-md border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/50">
                  <button
                    type="button"
                    onClick={() => setShowColumnMapper((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                      <span>
                        Mapeo de columnas detectadas
                        {activeDataset.headerRowIndex >= 0
                          ? ` (encabezados en fila #${activeDataset.headerRowIndex + 1})`
                          : ' (sin encabezados detectados)'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400">
                      {showColumnMapper ? 'Ocultar ajuste' : 'Ajustar columnas'}
                      {showColumnMapper ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>

                  {showColumnMapper && (
                    <div className="space-y-3 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          {workbookData && workbookData.sheetNames.length > 1 && (
                            <label className="inline-flex items-center gap-2">
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                Pestaña:
                              </span>
                              <select
                                value={activeSheetName}
                                onChange={(e) => handleSwitchSheet(e.target.value)}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                {workbookData.sheetNames.map((name) => {
                                  const est =
                                    workbookData.sheets[name]?.estimatedContainerMatches ?? 0;
                                  return (
                                    <option key={name} value={name}>
                                      {name} ({est} cont.)
                                    </option>
                                  );
                                })}
                              </select>
                            </label>
                          )}

                          <label className="inline-flex items-center gap-2">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              Fila de encabezados:
                            </span>
                            <select
                              value={activeDataset.headerRowIndex}
                              onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value={-1}>Sin encabezados</option>
                              {Array.from(
                                { length: Math.min(12, activeDataset.matrix.length) },
                                (_, i) => (
                                  <option key={i} value={i}>
                                    Fila #{i + 1}
                                  </option>
                                )
                              )}
                            </select>
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowSheetPreview((v) => !v)}
                          className="font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                        >
                          {showSheetPreview
                            ? 'Ocultar vista previa Excel'
                            : 'Ver primeras filas del Excel'}
                        </button>
                      </div>

                      {showSheetPreview && (
                        <div className="overflow-x-auto rounded border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                          <table className="w-full border-collapse text-left font-mono text-[11px]">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                                <th className="px-2 py-1 font-medium">Fila</th>
                                {Array.from(
                                  { length: Math.min(14, activeDataset.headers.length) },
                                  (_, c) => (
                                    <th key={c} className="px-2 py-1 font-medium whitespace-nowrap">
                                      Col {XLSX.utils.encode_col(c)}
                                    </th>
                                  )
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {activeDataset.matrix.slice(0, 7).map((row, rIdx) => {
                                const isHeader = rIdx === activeDataset.headerRowIndex;
                                return (
                                  <tr
                                    key={rIdx}
                                    onClick={() => handleHeaderRowChange(rIdx)}
                                    title="Clic para usar esta fila como encabezados"
                                    className={`cursor-pointer ${
                                      isHeader
                                        ? 'bg-blue-50 font-semibold text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                                        : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/40'
                                    }`}
                                  >
                                    <td className="px-2 py-1 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                      #{rIdx + 1}
                                      {isHeader ? ' ★' : ''}
                                    </td>
                                    {Array.from(
                                      { length: Math.min(14, activeDataset.headers.length) },
                                      (_, c) => (
                                        <td
                                          key={c}
                                          className="max-w-[140px] truncate px-2 py-1 whitespace-nowrap"
                                        >
                                          {formatRadarPreviewCell(row?.[c]) || '·'}
                                        </td>
                                      )
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          <div className="border-t border-slate-100 px-2.5 py-1 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            Haz clic en cualquier fila para marcarla como encabezados (★).
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        {renderColSelect('Contenedor / N° IMP', 'codeCol')}
                        {renderColSelect('Orden de Compra (PO 43...)', 'poCol')}
                        {renderColSelect('Pedido Nac. (41...)', 'pedido41Col')}
                        {renderColSelect('Unidades Pendientes / Saldo', 'pendingCol')}
                        {renderColSelect('Unidades Totales (opc.)', 'totalCol')}
                        {renderColSelect('Bultos (opc.)', 'bultosCol')}
                        {renderColSelect('ETA / Fecha Arribo', 'etaCol')}
                        {renderColSelect('Estado / Estatus', 'statusCol')}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Tip: basta con mapear <strong>Contenedor / N° IMP</strong> o <strong>Orden de Compra (PO 43...)</strong> junto con <strong>Unidades</strong> y <strong>Estado</strong>; el cruce se recalcula al instante.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Filter bar for 0-saldo rows */}
              {matchedContainers.length > 0 && zeroSaldoHiddenCount > 0 && (
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Mostrando{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {visibleMatches.length}
                    </strong>{' '}
                    contenedores con saldo abierto ({zeroSaldoHiddenCount} contenedores en 0 saldo / cerrados ocultos).
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowZeroSaldoRows((v) => !v)}
                    className="font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
                  >
                    {showZeroSaldoRows
                      ? 'Ocultar contenedores en 0 saldo'
                      : `Mostrar también los ${zeroSaldoHiddenCount} en 0 saldo`}
                  </button>
                </div>
              )}

              {/* Consolidated Matched Containers Table (1 row per container!) */}
              {visibleMatches.length > 0 ? (
                <div className="overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                          <th className="w-9 py-2 pl-3 pr-1 font-medium">Usar</th>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">Contenedor / Cruce</th>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">Unds Pendientes (Antes → Después)</th>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">ETA Radar</th>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">Estado Radar / Parte B</th>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">Relacionado / Ref.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {visibleMatches.map((m) => {
                          const isChecked = selectedContainerIds[m.container.id] === true;
                          const beforeUnits = m.container.radarUnidadesPendientes ?? 0;
                          const currentEstado =
                            estadoOverrides[m.container.id] || m.estadoSugerido;
                          const effectiveAfter =
                            currentEstado === 'Conciliado 0 Dif (Radar)' ||
                            currentEstado === 'Sin Saldos (Completo)'
                              ? 0
                              : m.unidadesPendientes;

                          return (
                            <tr
                              key={m.container.id}
                              className={
                                isChecked
                                  ? 'bg-white dark:bg-slate-900'
                                  : 'bg-slate-50/70 opacity-75 dark:bg-slate-950/40'
                              }
                            >
                              <td className="py-2.5 pl-3 pr-1">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) =>
                                    setSelectedContainerIds((prev) => ({
                                      ...prev,
                                      [m.container.id]: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                                />
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    {m.container.contenedor}
                                  </span>
                                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    Fila #{m.container.numero}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  {MATCH_REASON_LABELS[m.matchReason]} · {m.matchedLinesCount}{' '}
                                  {m.matchedLinesCount === 1 ? 'línea' : 'líneas'} Radar
                                  {m.pendingLinesCount > 0
                                    ? ` (${m.pendingLinesCount} con saldo)`
                                    : ''}
                                </div>
                                {m.matchedRawIdentifiers.length > 0 && (
                                  <div className="mt-0.5 max-w-[230px] truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                    Radar: {m.matchedRawIdentifiers.join(', ')}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-500 dark:text-slate-400">
                                  {beforeUnits.toLocaleString('es-CR')}
                                </span>
                                <span className="mx-1.5 text-slate-500 dark:text-slate-400">→</span>
                                <strong
                                  className={
                                    effectiveAfter > 0
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }
                                >
                                  {effectiveAfter.toLocaleString('es-CR')} unds
                                </strong>
                                {m.bultosPendientes !== null && m.bultosPendientes > 0 && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {m.bultosPendientes.toLocaleString('es-CR')} bultos
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                {m.eta || m.container.radarEta || '-'}
                              </td>
                              <td className="px-3 py-2.5">
                                <select
                                  value={currentEstado}
                                  onChange={(e) =>
                                    setEstadoOverrides((prev) => ({
                                      ...prev,
                                      [m.container.id]: e.target.value as RadarEstado,
                                    }))
                                  }
                                  className="w-full min-w-[185px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                >
                                  {CATALOGOS.radarEstados.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                                {m.relacionados && (
                                  <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                                    {m.relacionados}
                                  </div>
                                )}
                                <div className="max-w-[200px] truncate">
                                  {m.referencia || '-'}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  {matchedContainers.length > 0 ? (
                    <div className="space-y-2">
                      <p>
                        Se encontraron <strong>{matchedContainers.length} contenedores coincidentes</strong>, todos con <strong>0 unidades pendientes</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowZeroSaldoRows(true)}
                        className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        Mostrar los {matchedContainers.length} contenedores en 0 saldo
                      </button>
                    </div>
                  ) : (
                    <p>
                      No hubo coincidencias con las columnas actuales. Verifica arriba el <strong>Mapeo de columnas detectadas</strong> (Contenedor / IMP, PO 43..., o Pedido 41...) o cambia de pestaña del Excel.
                    </p>
                  )}
                </div>
              )}

              {/* Grouped Unmatched References (capped preview, only valid IMP codes creatable) */}
              {unmatchedGroups.length > 0 && (
                <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Referencias del Radar sin coincidencia en bitácora ({unmatchedGroups.length} únicas)
                    </div>
                    {creatableUnmatched.length > 0 && (
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-blue-800 dark:text-blue-300">
                        <input
                          type="checkbox"
                          checked={createUnmatched}
                          onChange={(e) => setCreateUnmatched(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                        <span>
                          Crear {creatableUnmatched.length} códigos IMP con saldo como nuevos en «En Radar / Tránsito»
                        </span>
                      </label>
                    )}
                  </div>
                  <div className="mt-2.5 max-h-40 divide-y divide-slate-200/70 overflow-y-auto text-xs dark:divide-slate-800">
                    {unmatchedGroups.slice(0, 20).map((g) => (
                      <div
                        key={g.key}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-slate-600 dark:text-slate-400 tabular-nums"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {g.displayCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {g.unidadesPendientes.toLocaleString('es-CR')} unds pend.
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{g.linesCount} líns.</span>
                          {g.eta && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">ETA {g.eta}</span>
                            </>
                          )}
                        </div>
                        <span className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {g.referencia || g.estadoSugerido}
                        </span>
                      </div>
                    ))}
                    {unmatchedGroups.length > 20 && (
                      <div className="pt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        … y {unmatchedGroups.length - 20} referencias adicionales no listadas.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Volver a cargar</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-md px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 whitespace-nowrap"
            >
              Cancelar
            </button>
            {step === 1 ? (
              <button
                type="button"
                disabled={!rawText.trim()}
                onClick={handleAnalyzeText}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
              >
                <span>Analizar y cruzar</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  selectedMatches.length === 0 &&
                  (!createUnmatched || creatableUnmatched.length === 0)
                }
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  Aplicar cruce ({selectedMatches.length} cont.
                  {createUnmatched && creatableUnmatched.length > 0
                    ? ` + ${creatableUnmatched.length} nuevos`
                    : ''}
                  )
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
