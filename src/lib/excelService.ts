import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  CATALOGOS,
  ContainerRecord,
  RadarEstado,
  SaludoOption,
  Stage1Aduana,
  Stage2IngresoSap,
  Stage3MontajeCiegas,
  Stage4ControlCalidad,
  Stage5CierreRecepcion,
  Stage6CierreDespacho,
} from '../types/operations';
import { parseOptionalSheetDate, parseSheetDate } from './googleSheetsService';
import {
  computeAgingDays,
  computeDashboardMetrics,
  computeEstadoMaestro,
  computeSapNotification,
  getFechaCreacion,
  getTodayIso,
  parseRadarNumber,
} from './workflowEngine';

function coerceEnum<T extends string>(val: unknown, allowed: T[], fallback: T): T {
  const s = String(val ?? '').trim();
  return allowed.includes(s as T) ? (s as T) : fallback;
}

function safeStr(val: unknown, fallback = '-'): string {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  return s === '' ? fallback : s;
}

export async function importWorkbookFile(
  file: File
): Promise<{ containers: ContainerRecord[]; sourceSheet: string }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: true });
  const sheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('maestro')) ||
    wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  if (!sheet) {
    throw new Error('El archivo no contiene hojas legibles.');
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  // Find header row containing "Contenedor" and "Aduana"
  let startIndex = 0;
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const joined = (rows[i] || []).map((c) => String(c).toLowerCase()).join('|');
    if (joined.includes('contenedor') && joined.includes('aduana')) {
      startIndex = i + 1;
      break;
    }
  }

  const containers: ContainerRecord[] = [];
  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const contenedor = String(row[1] ?? '').trim();
    if (!contenedor || contenedor.toLowerCase().includes('contenedor')) continue;

    const fechaAct = parseSheetDate(row[2]);
    const fechaCreacion = parseOptionalSheetDate(row[26]) || fechaAct;

    containers.push({
      id: `imp-${Date.now()}-${i}`,
      rowIndex: i + 1,
      numero: Number(row[0]) || containers.length + 1,
      contenedor,
      fechaCreacion,
      fechaAct,
      po: safeStr(row[3], '-'),
      pedidoNac: safeStr(row[4], '-'),
      entregaVl31n: safeStr(row[5], '-'),
      docEntregaEwm: safeStr(row[6], '-'),
      hu: safeStr(row[7], '-'),
      s1Aduana: coerceEnum<Stage1Aduana>(
        row[8],
        CATALOGOS.s1Aduana,
        'Pendiente Docs'
      ),
      s2IngresoSap: coerceEnum<Stage2IngresoSap>(
        row[9],
        CATALOGOS.s2IngresoSap,
        'Pendiente Ingreso SAP'
      ),
      s3MontajeCiegas: coerceEnum<Stage3MontajeCiegas>(
        row[10],
        CATALOGOS.s3MontajeCiegas,
        'Pendiente'
      ),
      s4ControlCalidad: coerceEnum<Stage4ControlCalidad>(
        row[11],
        CATALOGOS.s4ControlCalidad,
        'Sin CC (Espera Muelle)'
      ),
      s5CierreRecepcion: coerceEnum<Stage5CierreRecepcion>(
        row[12],
        CATALOGOS.s5CierreRecepcion,
        'Pendiente Cierre'
      ),
      s6CierreDespacho: coerceEnum<Stage6CierreDespacho>(
        row[13],
        CATALOGOS.s6CierreDespacho,
        'Bloqueado por Recepción'
      ),
      observaciones: safeStr(row[15], ''),
      saludo: coerceEnum<SaludoOption>(row[16], CATALOGOS.saludos, '-'),
      notas: safeStr(row[18], ''),
      radarEstado: row[19]
        ? coerceEnum<RadarEstado>(
            row[19],
            CATALOGOS.radarEstados,
            'Sin Saldos (Completo)'
          )
        : undefined,
      radarUnidadesPendientes: parseRadarNumber(row[20]) ?? 0,
      radarUnidadesTotal: parseRadarNumber(row[21]),
      radarBultosPendientes: parseRadarNumber(row[22]),
      radarEta:
        row[23] && String(row[23]).trim() !== '-'
          ? parseSheetDate(row[23])
          : '',
      radarRelacionados: safeStr(row[24], ''),
      radarReferencia: safeStr(row[25], ''),
      historial: [],
    });
  }

  if (containers.length === 0) {
    throw new Error(
      `No se encontraron filas de contenedores en la hoja "${sheetName}". Asegúrate de importar el archivo con la pestaña "Maestro Contenedores".`
    );
  }

  return { containers, sourceSheet: sheetName };
}

// ---------------------------------------------------------------------------
// Executive Excel Styling Helpers (OpsFlow 360 Design System)
// ---------------------------------------------------------------------------

const COLORS = {
  navyDark: 'FF0F172A',
  navyMid: 'FF1E293B',
  navyAccent: 'FF1E3A5F',
  royalBlue: 'FF1D4ED8',
  tealDark: 'FF0F766E',
  slateDark: 'FF334155',
  slateMuted: 'FF64748B',
  slateSoft: 'FF94A3B8',
  amberDark: 'FFB45309',
  borderLight: 'FFD1D5DB',
  borderHeader: 'FF334155',
  zebraRow: 'FFF8FAFC',
  white: 'FFFFFFFF',
  // Semantic tints (fill + text)
  emeraldFill: 'FFECFDF5',
  emeraldText: 'FF065F46',
  blueFill: 'FFEFF6FF',
  blueText: 'FF1E40AF',
  amberFill: 'FFFFFBEB',
  amberText: 'FF92400E',
  redFill: 'FFFEF2F2',
  redText: 'FF991B1B',
  neutralFill: 'FFF1F5F9',
  neutralText: 'FF475569',
};

const FONT_UI = 'Calibri';
const FONT_MONO = 'Consolas';

const THIN_GRID_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.borderLight } },
  left: { style: 'thin', color: { argb: COLORS.borderLight } },
  bottom: { style: 'thin', color: { argb: COLORS.borderLight } },
  right: { style: 'thin', color: { argb: COLORS.borderLight } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.borderHeader } },
  left: { style: 'thin', color: { argb: COLORS.borderHeader } },
  bottom: { style: 'medium', color: { argb: COLORS.royalBlue } },
  right: { style: 'thin', color: { argb: COLORS.borderHeader } },
};

type SemanticTone = 'green' | 'blue' | 'amber' | 'red' | 'neutral';

function getStageTone(value: string): SemanticTone {
  const v = value.toLowerCase();
  if (
    v.includes('cerrada con ncr') ||
    v.includes('discrepancia / ncr') ||
    v.includes('faltante no entregado') ||
    v.includes('rechazado') ||
    v.includes('bloqueado') ||
    v.includes('vencido')
  ) {
    return 'red';
  }
  if (
    v.includes('dua y docs listos') ||
    v.includes('listo y notificado') ||
    v.startsWith('listo') ||
    v.includes('aprobado') ||
    v.includes('cuadrado') ||
    v.includes('cierre despacho listo') ||
    v.startsWith('7. cierre total') ||
    v.startsWith('6. recepción cerrada') ||
    v.includes('sin saldos') ||
    v.includes('conciliado 0 dif') ||
    v.includes('nota de crédito aplicada')
  ) {
    return 'green';
  }
  if (v.includes('diferencia')) {
    return 'red';
  }
  if (
    v.includes('pausa') ||
    v.includes('en radar') ||
    v.includes('con saldo pendiente') ||
    v.includes('parte b') ||
    v.includes('en proceso')
  ) {
    return 'amber';
  }
  if (
    v.includes('revisión') ||
    v.includes('auditoría') ||
    v.startsWith('3. ingresado') ||
    v.startsWith('2. doc sap')
  ) {
    return 'blue';
  }
  return 'neutral';
}

function applySemanticStyle(cell: ExcelJS.Cell, tone: SemanticTone, bold = false): void {
  const map: Record<SemanticTone, { fill: string; text: string }> = {
    green: { fill: COLORS.emeraldFill, text: COLORS.emeraldText },
    blue: { fill: COLORS.blueFill, text: COLORS.blueText },
    amber: { fill: COLORS.amberFill, text: COLORS.amberText },
    red: { fill: COLORS.redFill, text: COLORS.redText },
    neutral: { fill: COLORS.neutralFill, text: COLORS.neutralText },
  };
  const palette = map[tone];
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: palette.fill },
  };
  cell.font = {
    name: FONT_UI,
    size: 9.5,
    bold: bold || tone === 'green' || tone === 'red',
    color: { argb: palette.text },
  };
}

function estimateLines(text: string, colWidth: number): number {
  if (!text) return 1;
  const usable = Math.max(8, colWidth - 3);
  return text
    .split(/\r?\n/)
    .reduce((acc, part) => acc + Math.max(1, Math.ceil(part.length / usable)), 0);
}

function colLetter(index1Based: number): string {
  let n = index1Based;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

/**
 * Exports a richly formatted, executive-grade 3-tab Excel workbook (.xlsx)
 * with corporate headers, semantic stage color coding, frozen panes, AutoFilter,
 * dynamic Excel formulas with cached values, Excel data-validation dropdowns,
 * wrapped multi-line rows (no clipped POs or headers), and landscape print setup.
 */
export async function exportUpgradedWorkbook(containers: ContainerRecord[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'OpsFlow 360 | Logistics & EWM Control Tower';
  wb.created = new Date();
  wb.modified = new Date();

  const today = getTodayIso();
  const lastRow = Math.max(6, 5 + containers.length);
  const metrics = computeDashboardMetrics(containers);

  // Pre-compute stage completions for cached formula results
  const totalCount = containers.length;
  const s1Done = containers.filter((c) => c.s1Aduana === 'DUA y Docs Listos').length;
  const s2Done = containers.filter((c) => c.s2IngresoSap === 'Listo y Notificado').length;
  const s3Done = containers.filter((c) => c.s3MontajeCiegas.startsWith('Listo')).length;
  const s4Done = containers.filter((c) => c.s4ControlCalidad === 'CC Aprobado (ZDescarga)').length;
  const s5Done = containers.filter((c) => c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)').length;
  const s6Done = containers.filter((c) => c.s6CierreDespacho === 'Cierre Despacho Listo').length;
  const pausedSinCc = containers.filter(
    (c) => c.s5CierreRecepcion === 'Pausa sin Control Calidad'
  ).length;
  const totalStageSlots = totalCount * 6;
  const totalStageDone = s1Done + s2Done + s3Done + s4Done + s5Done + s6Done;
  const globalPct = totalStageSlots > 0 ? totalStageDone / totalStageSlots : 0;
  const totalPendingUnits = containers.reduce(
    (sum, c) => sum + (c.radarUnidadesPendientes ?? 0),
    0
  );
  const totalPendingBultos = containers.reduce(
    (sum, c) => sum + (c.radarBultosPendientes ?? 0),
    0
  );
  const radarReconciledCount = containers.filter((c) => {
    const st = c.radarEstado || 'Sin Saldos (Completo)';
    return (
      (st === 'Sin Saldos (Completo)' ||
        st === 'Conciliado 0 Dif (Radar)' ||
        st === 'NCR / Nota de Crédito Aplicada') &&
      (c.radarUnidadesPendientes ?? 0) === 0
    );
  }).length;
  const nextRadarEta =
    containers
      .filter((c) => (c.radarUnidadesPendientes ?? 0) > 0 && c.radarEta)
      .map((c) => c.radarEta as string)
      .sort()[0] || 'Sin ETA pendiente';

  // =========================================================================
  // TAB 1: DASHBOARD (Executive BI View — No Gridlines)
  // =========================================================================
  const wsDash = wb.addWorksheet('Dashboard', {
    views: [{ showGridLines: false }],
    properties: { tabColor: { argb: COLORS.royalBlue } },
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  wsDash.columns = [
    { width: 3 },  // A margin
    { width: 22 }, // B
    { width: 16 }, // C
    { width: 14 }, // D
    { width: 14 }, // E
    { width: 14 }, // F
    { width: 18 }, // G
    { width: 4 },  // H gutter
    { width: 24 }, // I
    { width: 15 }, // J
    { width: 15 }, // K
  ];

  wsDash.getRow(1).height = 10;

  // Hero Header Banner (B2:K4)
  wsDash.mergeCells('B2:K2');
  const titleCell = wsDash.getCell('B2');
  titleCell.value = 'OPSFLOW 360   |   LOGISTICS & EWM CONTROL TOWER';
  titleCell.font = { name: FONT_UI, size: 15, bold: true, color: { argb: COLORS.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsDash.getRow(2).height = 32;

  wsDash.mergeCells('B3:K3');
  const subCell = wsDash.getCell('B3');
  subCell.value = 'PANEL DE CONTROL MAESTRO · ADUANA/DUA · SAP S/4HANA & EWM · CALIDAD · CIERRES 101/641 · RADAR';
  subCell.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: 'FF93C5FD' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyMid } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsDash.getRow(3).height = 20;

  wsDash.mergeCells('B4:K4');
  const metaCell = wsDash.getCell('B4');
  metaCell.value = `Generado: ${today}   ·   Rango dinámico: Maestro Contenedores!A6:AB${lastRow} (${totalCount} registros)`;
  metaCell.font = { name: FONT_UI, size: 9, italic: true, color: { argb: COLORS.slateMuted } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.neutralFill } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  metaCell.border = { bottom: { style: 'thin', color: { argb: COLORS.borderLight } } };
  wsDash.getRow(4).height = 20;

  wsDash.getRow(5).height = 10;

  // Helper to render KPI card spanning 1 or 2 columns
  const drawKpiCard = (
    startCol: string,
    endCol: string,
    rowTop: number,
    label: string,
    value: ExcelJS.CellValue,
    accentArgb: string,
    bgArgb: string,
    numFmt = '#,##0'
  ) => {
    if (startCol !== endCol) {
      wsDash.mergeCells(`${startCol}${rowTop}:${endCol}${rowTop}`);
      wsDash.mergeCells(`${startCol}${rowTop + 1}:${endCol}${rowTop + 1}`);
    }

    const lblCell = wsDash.getCell(`${startCol}${rowTop}`);
    lblCell.value = label;
    lblCell.font = { name: FONT_UI, size: 8.5, bold: true, color: { argb: COLORS.slateDark } };
    lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    lblCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    lblCell.border = {
      top: { style: 'medium', color: { argb: accentArgb } },
      left: { style: 'thin', color: { argb: COLORS.borderLight } },
      right: { style: 'thin', color: { argb: COLORS.borderLight } },
    };

    const valCell = wsDash.getCell(`${startCol}${rowTop + 1}`);
    valCell.value = value;
    valCell.numFmt = numFmt;
    valCell.font = { name: FONT_UI, size: 17, bold: true, color: { argb: accentArgb } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.white } };
    valCell.alignment = { vertical: 'middle', horizontal: 'center' };
    valCell.border = {
      left: { style: 'thin', color: { argb: COLORS.borderLight } },
      right: { style: 'thin', color: { argb: COLORS.borderLight } },
      bottom: { style: 'thin', color: { argb: COLORS.borderLight } },
    };
  };

  // Row 6-7: KPI Row 1 (5 cards across B:K)
  wsDash.getRow(6).height = 24;
  wsDash.getRow(7).height = 32;
  drawKpiCard('B', 'C', 6, 'CONTENEDORES ÚNICOS', metrics.uniqueCount, COLORS.navyDark, COLORS.neutralFill);
  drawKpiCard(
    'D',
    'E',
    6,
    'INGRESO SAP (VL31N)',
    {
      formula: `COUNTIF('Maestro Contenedores'!$J$6:$J$${lastRow},"Listo y Notificado")`,
      result: s2Done,
    },
    COLORS.royalBlue,
    COLORS.blueFill
  );
  drawKpiCard(
    'F',
    'G',
    6,
    'PAUSA SIN CONTROL CALIDAD',
    {
      formula: `COUNTIF('Maestro Contenedores'!$M$6:$M$${lastRow},"Pausa sin Control Calidad")`,
      result: pausedSinCc,
    },
    COLORS.amberDark,
    COLORS.amberFill
  );
  drawKpiCard(
    'I',
    'I',
    6,
    'CIERRE RECEP. (MOV 101)',
    {
      formula: `COUNTIF('Maestro Contenedores'!$M$6:$M$${lastRow},"Cuadrado (0 Diferencias)")`,
      result: s5Done,
    },
    COLORS.tealDark,
    COLORS.emeraldFill
  );
  drawKpiCard(
    'J',
    'K',
    6,
    'CIERRE DESPACHO (MOV 641)',
    {
      formula: `COUNTIF('Maestro Contenedores'!$N$6:$N$${lastRow},"Cierre Despacho Listo")`,
      result: s6Done,
    },
    COLORS.emeraldText,
    COLORS.emeraldFill
  );

  wsDash.getRow(8).height = 8;

  // Row 9-10: KPI Row 2 (5 cards across B:K)
  wsDash.getRow(9).height = 24;
  wsDash.getRow(10).height = 32;
  drawKpiCard(
    'B',
    'C',
    9,
    'AVANCE GLOBAL DEL PORTAFOLIO',
    { formula: 'IF(C21>0,D21/C21,0)', result: globalPct },
    COLORS.royalBlue,
    COLORS.blueFill,
    '0.0%'
  );
  drawKpiCard(
    'D',
    'E',
    9,
    'PAUSA >14 DÍAS (CRÍTICO)',
    metrics.agedPausedCritical,
    metrics.agedPausedCritical > 0 ? COLORS.redText : COLORS.emeraldText,
    metrics.agedPausedCritical > 0 ? COLORS.redFill : COLORS.emeraldFill
  );
  drawKpiCard(
    'F',
    'G',
    9,
    'CONTENEDORES CON SALDO RADAR',
    metrics.containersWithPendingRadar,
    metrics.containersWithPendingRadar > 0 ? COLORS.amberDark : COLORS.emeraldText,
    metrics.containersWithPendingRadar > 0 ? COLORS.amberFill : COLORS.emeraldFill
  );
  drawKpiCard(
    'I',
    'I',
    9,
    'UNDS. PENDIENTES RADAR',
    {
      formula: `SUM('Maestro Contenedores'!$U$6:$U$${lastRow})`,
      result: totalPendingUnits,
    },
    totalPendingUnits > 0 ? COLORS.amberDark : COLORS.emeraldText,
    totalPendingUnits > 0 ? COLORS.amberFill : COLORS.emeraldFill
  );
  drawKpiCard(
    'J',
    'K',
    9,
    'DUPLICADOS EN BITÁCORA',
    metrics.duplicateGroupCount,
    metrics.duplicateGroupCount > 0 ? COLORS.redText : COLORS.emeraldText,
    metrics.duplicateGroupCount > 0 ? COLORS.redFill : COLORS.emeraldFill
  );

  wsDash.getRow(11).height = 14;

  // Section Titles Row 13
  wsDash.mergeCells('B13:G13');
  const funnelTitle = wsDash.getCell('B13');
  funnelTitle.value = 'EMBUDO OPERATIVO POR ETAPA DEL CICLO DE VIDA (6 ETAPAS)';
  funnelTitle.font = { name: FONT_UI, size: 10.5, bold: true, color: { argb: COLORS.white } };
  funnelTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyAccent } };
  funnelTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  wsDash.mergeCells('I13:K13');
  const radarTitle = wsDash.getCell('I13');
  radarTitle.value = 'CONTROL DE SALDOS RADAR / PARTE B';
  radarTitle.font = { name: FONT_UI, size: 10.5, bold: true, color: { argb: COLORS.white } };
  radarTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.amberDark } };
  radarTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsDash.getRow(13).height = 24;

  // Funnel Header Row 14
  const funnelHeaders = [
    ['B14', 'Etapa del Ciclo de Vida'],
    ['C14', 'Total Cont.'],
    ['D14', 'Completados'],
    ['E14', 'En Proceso'],
    ['F14', '% Avance'],
    ['G14', 'Progreso Visual'],
  ] as const;
  for (const [ref, text] of funnelHeaders) {
    const cell = wsDash.getCell(ref);
    cell.value = text;
    cell.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: ref === 'B14' ? 'left' : 'center',
      indent: ref === 'B14' ? 1 : 0,
    };
    cell.border = HEADER_BORDER;
  }

  // Radar Summary Header Row 14
  wsDash.mergeCells('I14:J14');
  const rHead1 = wsDash.getCell('I14');
  rHead1.value = 'Indicador Radar';
  rHead1.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: COLORS.white } };
  rHead1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  rHead1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  rHead1.border = HEADER_BORDER;
  wsDash.getCell('J14').border = HEADER_BORDER;

  const rHead2 = wsDash.getCell('K14');
  rHead2.value = 'Valor';
  rHead2.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: COLORS.white } };
  rHead2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  rHead2.alignment = { vertical: 'middle', horizontal: 'center' };
  rHead2.border = HEADER_BORDER;
  wsDash.getRow(14).height = 24;

  const funnelStages = [
    {
      label: '1. Aduana, DUA y Radar',
      col: 'I',
      criteria: '"DUA y Docs Listos"',
      done: s1Done,
    },
    {
      label: '2. Ingreso SAP / EWM (VL31N & RFUI)',
      col: 'J',
      criteria: '"Listo y Notificado"',
      done: s2Done,
    },
    {
      label: '3. Montaje a Ciegas (Doc. Proveedor)',
      col: 'K',
      criteria: '"Listo*"',
      done: s3Done,
    },
    {
      label: '4. Control Calidad Muelle (ZDescarga)',
      col: 'L',
      criteria: '"CC Aprobado (ZDescarga)"',
      done: s4Done,
    },
    {
      label: '5. Cierre Recepción 3-Way (Mov 101)',
      col: 'M',
      criteria: '"Cuadrado (0 Diferencias)"',
      done: s5Done,
    },
    {
      label: '6. Cierre Despacho Tiendas (Mov 641)',
      col: 'N',
      criteria: '"Cierre Despacho Listo"',
      done: s6Done,
    },
  ];

  funnelStages.forEach((st, idx) => {
    const r = 15 + idx;
    const isAlt = idx % 2 === 1;
    const rowFill = isAlt ? COLORS.zebraRow : COLORS.white;
    const pct = totalCount > 0 ? st.done / totalCount : 0;
    const filledBlocks = Math.round(pct * 10);
    const barResult = '█'.repeat(filledBlocks) + '░'.repeat(10 - filledBlocks);

    wsDash.getRow(r).height = 24;

    const cName = wsDash.getCell(`B${r}`);
    cName.value = st.label;
    cName.font = { name: FONT_UI, size: 10, bold: true, color: { argb: COLORS.navyDark } };
    cName.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const cTotal = wsDash.getCell(`C${r}`);
    cTotal.value = {
      formula: `COUNTA('Maestro Contenedores'!$${st.col}$6:$${st.col}$${lastRow})`,
      result: totalCount,
    };
    cTotal.numFmt = '#,##0';
    cTotal.alignment = { vertical: 'middle', horizontal: 'center' };
    cTotal.font = { name: FONT_UI, size: 10, color: { argb: COLORS.slateDark } };

    const cDone = wsDash.getCell(`D${r}`);
    cDone.value = {
      formula: `COUNTIF('Maestro Contenedores'!$${st.col}$6:$${st.col}$${lastRow},${st.criteria})`,
      result: st.done,
    };
    cDone.numFmt = '#,##0';
    cDone.alignment = { vertical: 'middle', horizontal: 'center' };
    cDone.font = { name: FONT_UI, size: 10, bold: true, color: { argb: COLORS.emeraldText } };

    const cPend = wsDash.getCell(`E${r}`);
    cPend.value = { formula: `C${r}-D${r}`, result: totalCount - st.done };
    cPend.numFmt = '#,##0';
    cPend.alignment = { vertical: 'middle', horizontal: 'center' };
    cPend.font = {
      name: FONT_UI,
      size: 10,
      color: { argb: totalCount - st.done > 0 ? COLORS.amberText : COLORS.slateSoft },
    };

    const cPct = wsDash.getCell(`F${r}`);
    cPct.value = { formula: `IF(C${r}>0,D${r}/C${r},0)`, result: pct };
    cPct.numFmt = '0.0%';
    cPct.alignment = { vertical: 'middle', horizontal: 'center' };
    cPct.font = { name: FONT_UI, size: 10, bold: true, color: { argb: COLORS.royalBlue } };

    const cBar = wsDash.getCell(`G${r}`);
    cBar.value = {
      formula: `REPT("█",ROUND(F${r}*10,0))&REPT("░",10-ROUND(F${r}*10,0))`,
      result: barResult,
    };
    cBar.alignment = { vertical: 'middle', horizontal: 'center' };
    cBar.font = { name: FONT_MONO, size: 9.5, color: { argb: COLORS.royalBlue } };

    for (const col of ['B', 'C', 'D', 'E', 'F', 'G']) {
      const cell = wsDash.getCell(`${col}${r}`);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowFill } };
      cell.border = THIN_GRID_BORDER;
    }
  });

  // Funnel Total Row (Row 21)
  wsDash.getRow(21).height = 26;
  const totalBarBlocks = Math.round(globalPct * 10);
  const totalBarStr = '█'.repeat(totalBarBlocks) + '░'.repeat(10 - totalBarBlocks);
  const totalCells: Array<[string, ExcelJS.CellValue, string | undefined, 'left' | 'center']> = [
    ['B21', 'AVANCE GLOBAL DEL PORTAFOLIO', undefined, 'left'],
    ['C21', { formula: 'SUM(C15:C20)', result: totalStageSlots }, '#,##0', 'center'],
    ['D21', { formula: 'SUM(D15:D20)', result: totalStageDone }, '#,##0', 'center'],
    ['E21', { formula: 'SUM(E15:E20)', result: totalStageSlots - totalStageDone }, '#,##0', 'center'],
    ['F21', { formula: 'IF(C21>0,D21/C21,0)', result: globalPct }, '0.0%', 'center'],
    [
      'G21',
      {
        formula: 'REPT("█",ROUND(F21*10,0))&REPT("░",10-ROUND(F21*10,0))',
        result: totalBarStr,
      },
      undefined,
      'center',
    ],
  ];
  for (const [ref, val, fmt, horiz] of totalCells) {
    const cell = wsDash.getCell(ref);
    cell.value = val;
    if (fmt) cell.numFmt = fmt;
    cell.font = {
      name: ref === 'G21' ? FONT_MONO : FONT_UI,
      size: 10,
      bold: true,
      color: { argb: COLORS.white },
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
    cell.alignment = { vertical: 'middle', horizontal: horiz, indent: horiz === 'left' ? 1 : 0 };
    cell.border = HEADER_BORDER;
  }

  // Right-side Radar Summary Table (Rows 15–21)
  const radarSummaryRows: Array<{
    label: string;
    value: ExcelJS.CellValue;
    numFmt?: string;
    tone: SemanticTone;
  }> = [
    {
      label: 'Contenedores con Saldo Pendiente',
      value: metrics.containersWithPendingRadar,
      numFmt: '#,##0',
      tone: metrics.containersWithPendingRadar > 0 ? 'amber' : 'green',
    },
    {
      label: 'Total Unidades Pendientes (Radar)',
      value: {
        formula: `SUM('Maestro Contenedores'!$U$6:$U$${lastRow})`,
        result: totalPendingUnits,
      },
      numFmt: '#,##0',
      tone: totalPendingUnits > 0 ? 'amber' : 'green',
    },
    {
      label: 'Total Bultos Pendientes (Radar)',
      value: {
        formula: `SUM('Maestro Contenedores'!$W$6:$W$${lastRow})`,
        result: totalPendingBultos,
      },
      numFmt: '#,##0',
      tone: totalPendingBultos > 0 ? 'amber' : 'neutral',
    },
    {
      label: 'Contenedores Completos / Conciliados',
      value: radarReconciledCount,
      numFmt: '#,##0',
      tone: 'green',
    },
    {
      label: 'Próxima ETA con Saldo en Radar',
      value: nextRadarEta,
      tone: nextRadarEta !== 'Sin ETA pendiente' ? 'blue' : 'neutral',
    },
    {
      label: 'Pausados Críticos (>14 días)',
      value: metrics.agedPausedCritical,
      numFmt: '#,##0',
      tone: metrics.agedPausedCritical > 0 ? 'red' : 'green',
    },
    {
      label: 'Total Filas en Maestro',
      value: {
        formula: `COUNTA('Maestro Contenedores'!$B$6:$B$${lastRow})`,
        result: totalCount,
      },
      numFmt: '#,##0',
      tone: 'blue',
    },
  ];

  radarSummaryRows.forEach((item, idx) => {
    const r = 15 + idx;
    const isAlt = idx % 2 === 1;
    wsDash.mergeCells(`I${r}:J${r}`);
    const lbl = wsDash.getCell(`I${r}`);
    lbl.value = item.label;
    lbl.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.navyDark } };
    lbl.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isAlt ? COLORS.zebraRow : COLORS.white },
    };
    lbl.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    lbl.border = THIN_GRID_BORDER;
    wsDash.getCell(`J${r}`).border = THIN_GRID_BORDER;

    const val = wsDash.getCell(`K${r}`);
    val.value = item.value;
    if (item.numFmt) val.numFmt = item.numFmt;
    applySemanticStyle(val, item.tone, true);
    val.alignment = { vertical: 'middle', horizontal: 'center' };
    val.border = THIN_GRID_BORDER;
  });

  // =========================================================================
  // TAB 2: MAESTRO CONTENEDORES (Operational Table — Frozen Panes + Filter)
  // =========================================================================
  const wsMaestro = wb.addWorksheet('Maestro Contenedores', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5, activeCell: 'C6', showGridLines: true }],
    properties: { tabColor: { argb: COLORS.tealDark } },
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:5',
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  const colDefs: Array<{ header: string; width: number }> = [
    { header: 'N°', width: 6 },                                  // A (1)
    { header: 'Contenedor\n(Ubic. EWM)', width: 17 },            // B (2)
    { header: 'Fecha\nAct.', width: 13 },                        // C (3)
    { header: 'PO Orden Compra\n(430000...)', width: 32 },       // D (4)
    { header: 'Pedido Nacionaliz.\n(410000...)', width: 18 },    // E (5)
    { header: 'Entrega VL31N\n(1800...)', width: 16 },           // F (6)
    { header: 'Doc. Entrega EWM\n(Tarea Alm.)', width: 16 },     // G (7)
    { header: 'Unidad Manipulación\nHU (18 díg.)', width: 24 },  // H (8)
    { header: '1. Aduana y DUA', width: 21 },                    // I (9)
    { header: '2. Ingreso SAP\n/ EWM', width: 22 },              // J (10)
    { header: '3. Montaje a\nCiegas', width: 26 },               // K (11)
    { header: '4. Control Calidad\n(Muelle)', width: 25 },       // L (12)
    { header: '5. Cierre Recepción\n(Mov 101)', width: 26 },     // M (13)
    { header: '6. Cierre Despacho\n(Mov 641)', width: 26 },      // N (14)
    { header: 'Estado Maestro\nActual (Auto)', width: 32 },      // O (15)
    { header: 'Observaciones y Contexto Operativo', width: 42 }, // P (16)
    { header: 'Saludo', width: 14 },                             // Q (17)
    { header: 'Notificación Automática SAP', width: 52 },        // R (18)
    { header: 'Notas', width: 28 },                              // S (19)
    { header: 'Estado Saldo\n/ NCR / Radar', width: 28 },         // T (20)
    { header: 'Unds. Pend.\n/ Faltantes', width: 14 },            // U (21)
    { header: 'Unds. Fact.\n/ Total', width: 14 },                // V (22)
    { header: 'Bultos Pend.\n/ Faltantes', width: 14 },           // W (23)
    { header: 'ETA Radar', width: 13 },                          // X (24)
    { header: 'Contenedores\nRelacionados', width: 22 },         // Y (25)
    { header: 'Referencia Radar', width: 28 },                   // Z (26)
    { header: 'Fecha Ingreso\nControl', width: 14 },             // AA (27)
    { header: 'Días Sin\nAct.', width: 11 },                     // AB (28)
  ];

  wsMaestro.columns = colDefs.map((c) => ({ width: c.width }));

  // Row 1: Corporate Banner
  wsMaestro.mergeCells('A1:AB1');
  const mBanner = wsMaestro.getCell('A1');
  mBanner.value = 'OPSFLOW 360   |   MAESTRO DE CONTENEDORES — CONTROL DIARIO DE OPERACIONES';
  mBanner.font = { name: FONT_UI, size: 14, bold: true, color: { argb: COLORS.white } };
  mBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  mBanner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsMaestro.getRow(1).height = 30;

  // Row 2: Subtitle
  wsMaestro.mergeCells('A2:AB2');
  const mSub = wsMaestro.getCell('A2');
  mSub.value = `1 fila = 1 contenedor único desde Aduana/DUA hasta Cierre de Despacho (Mov 641)   ·   Exportado: ${today}   ·   ${totalCount} contenedores`;
  mSub.font = { name: FONT_UI, size: 9.5, color: { argb: 'FFCBD5E1' } };
  mSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyMid } };
  mSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsMaestro.getRow(2).height = 20;

  // Row 3: Thin Breathing Spacer
  wsMaestro.getRow(3).height = 6;

  // Row 4: Grouped Domain Section Headers
  const groupBands: Array<{ range: string; label: string; color: string }> = [
    { range: 'A4:C4', label: 'IDENTIFICACIÓN', color: COLORS.navyAccent },
    { range: 'D4:H4', label: 'DOCUMENTOS SAP S/4HANA Y EWM', color: COLORS.royalBlue },
    { range: 'I4:N4', label: 'CICLO DE VIDA OPERATIVO (6 ETAPAS)', color: COLORS.tealDark },
    { range: 'O4:S4', label: 'ESTADO MAESTRO, OBSERVACIONES Y NOTIFICACIÓN', color: COLORS.slateDark },
    { range: 'T4:Z4', label: 'RADAR Y SALDOS PENDIENTES (PARTE B)', color: COLORS.amberDark },
    { range: 'AA4:AB4', label: 'CONTROL Y AGING', color: COLORS.slateMuted },
  ];
  wsMaestro.getRow(4).height = 20;
  for (const band of groupBands) {
    if (band.range.includes(':')) {
      const [start, end] = band.range.split(':');
      if (start !== end) wsMaestro.mergeCells(band.range);
    }
    const startRef = band.range.split(':')[0];
    const cell = wsMaestro.getCell(startRef);
    cell.value = band.label;
    cell.font = { name: FONT_UI, size: 8.5, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: band.color } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      left: { style: 'thin', color: { argb: COLORS.white } },
      right: { style: 'thin', color: { argb: COLORS.white } },
    };
  }

  // Row 5: Column Headers (Wrapped, Crisp, AutoFilter enabled)
  const headerRow = wsMaestro.getRow(5);
  headerRow.height = 34;
  colDefs.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = HEADER_BORDER;
  });

  wsMaestro.autoFilter = `A5:AB${lastRow}`;

  // Data Rows (Row 6..N)
  containers.forEach((c, idx) => {
    const r = 6 + idx;
    const isAlt = idx % 2 === 1;
    const baseFill = isAlt ? COLORS.zebraRow : COLORS.white;

    const estadoAuto = computeEstadoMaestro(c);
    const notifAuto = computeSapNotification(c);
    const agingDays = computeAgingDays(c.fechaAct);
    const isClosed =
      c.s6CierreDespacho === 'Cierre Despacho Listo' ||
      c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)';

    const formulaEstado = `IF(N${r}="Cierre Despacho Listo","7. Cierre Total (Recep + Desp)",IF(M${r}="Cuadrado (0 Diferencias)","6. Recepción Cerrada (Listo Recep.)",IF(M${r}="Discrepancia / NCR (40...)","6. Recepción Cerrada con NCR",IF(M${r}="Parcial / Pendiente Parte B","6. Recepción Parcial (Pend. Parte B)",IF(ISNUMBER(SEARCH("Revisión",L${r})),"5. En Auditoría Control Calidad",IF(M${r}="Pausa sin Control Calidad","4. Pausa sin CC (Montado a Ciegas)",IF(J${r}="Listo y Notificado","3. Ingresado SAP (Espera Cierre)",IF(J${r}="Pendiente Ingreso SAP","2. Doc SAP Listo (Pend. Ingreso)","1. En Cola Conteo a Ciegas"))))))))`;
    const formulaNotif = `IF(F${r}<>"-",Q${r}&", Se informa que el ingreso a nivel de sistema del Contenedor "&SUBSTITUTE(B${r},"IMP-","")&", quedo listo.","-")`;

    const radarEstado = c.radarEstado || 'Sin Saldos (Completo)';
    const pendingUnits = c.radarUnidadesPendientes ?? 0;

    const row = wsMaestro.getRow(r);
    const values: ExcelJS.CellValue[] = [
      idx + 1,
      c.contenedor,
      c.fechaAct,
      c.po || '-',
      c.pedidoNac || '-',
      c.entregaVl31n || '-',
      c.docEntregaEwm || '-',
      c.hu || '-',
      c.s1Aduana,
      c.s2IngresoSap,
      c.s3MontajeCiegas,
      c.s4ControlCalidad,
      c.s5CierreRecepcion,
      c.s6CierreDespacho,
      { formula: formulaEstado, result: estadoAuto },
      c.observaciones || '',
      c.saludo || '-',
      { formula: formulaNotif, result: notifAuto },
      c.notas || '',
      radarEstado,
      pendingUnits,
      c.radarUnidadesTotal ?? '',
      c.radarBultosPendientes ?? '',
      c.radarEta || '',
      c.radarRelacionados || '',
      c.radarReferencia || '',
      getFechaCreacion(c),
      agingDays,
    ];

    values.forEach((val, i) => {
      const colIdx = i + 1;
      const cell = row.getCell(colIdx);
      cell.value = val;
      cell.border = THIN_GRID_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
      cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.navyDark } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };

      // Column-specific typography, alignment, number formatting & semantic tones
      if (colIdx === 1) {
        // N°
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.slateMuted } };
        cell.numFmt = '0';
      } else if (colIdx === 2) {
        // Contenedor (Ubic. EWM)
        cell.font = { name: FONT_MONO, size: 10, bold: true, color: { argb: COLORS.navyDark } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isAlt ? 'FFEFF6FF' : 'FFF8FAFC' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.numFmt = '@';
      } else if (colIdx === 3 || colIdx === 24 || colIdx === 27) {
        // Fecha Act., ETA Radar & Fecha Ingreso Control
        cell.font = { name: FONT_MONO, size: 9.5, color: { argb: COLORS.slateDark } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colIdx >= 4 && colIdx <= 8) {
        // SAP Documents: PO, Pedido 41, VL31N, EWM, HU (18 digits)
        const strVal = String(val ?? '-');
        const isPlaceholder = strVal === '-' || strVal === '';
        cell.numFmt = '@';
        cell.font = {
          name: FONT_MONO,
          size: 9.5,
          color: { argb: isPlaceholder ? COLORS.slateSoft : COLORS.navyDark },
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: (colIdx === 4 || (colIdx === 5 && strVal.includes('/'))) && !isPlaceholder ? 'left' : 'center',
          wrapText: colIdx === 4 || colIdx === 5,
        };
      } else if (colIdx >= 9 && colIdx <= 15) {
        // 6 Lifecycle Stages + Estado Maestro Auto
        const strVal = colIdx === 15 ? estadoAuto : String(val ?? '');
        applySemanticStyle(cell, getStageTone(strVal), colIdx === 15);
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      } else if (colIdx === 16 || colIdx === 18 || colIdx === 19 || colIdx === 26) {
        // Observaciones, Notificación Automática, Notas, Referencia Radar
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
        if (colIdx === 18 && notifAuto === '-') {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
          cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.slateSoft } };
        }
      } else if (colIdx === 17) {
        // Saludo
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        if (val === '-') {
          cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.slateSoft } };
        }
      } else if (colIdx === 20) {
        // Estado Radar / Parte B
        applySemanticStyle(cell, getStageTone(radarEstado), pendingUnits > 0);
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      } else if (colIdx === 21 || colIdx === 22 || colIdx === 23) {
        // Unds Pend, Unds Total, Bultos Pend
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0';
        if (colIdx === 21 && pendingUnits > 0) {
          applySemanticStyle(
            cell,
            radarEstado === 'Faltante No Entregado (NCR / Reclamo)' ? 'red' : 'amber',
            true
          );
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if (colIdx === 21) {
          cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.slateSoft } };
        }
      } else if (colIdx === 25) {
        // Contenedores Relacionados
        cell.font = { name: FONT_MONO, size: 9.5, color: { argb: COLORS.royalBlue } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.numFmt = '@';
      } else if (colIdx === 28) {
        // Días Sin Act.
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.numFmt = '0" d"';
        if (!isClosed && agingDays >= 14) {
          applySemanticStyle(cell, 'red', true);
        } else if (!isClosed && agingDays >= 7) {
          applySemanticStyle(cell, 'amber', true);
        } else {
          cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.slateMuted } };
        }
      }
    });

    // Dynamic row height so multi-POs, multi-41s, observations, and notifications never clip!
    const maxLines = Math.max(
      1,
      estimateLines(c.po || '', colDefs[3].width),
      estimateLines(c.pedidoNac || '', colDefs[4].width),
      estimateLines(c.observaciones || '', colDefs[15].width),
      estimateLines(notifAuto === '-' ? '' : notifAuto, colDefs[17].width),
      estimateLines(c.notas || '', colDefs[18].width),
      estimateLines(c.radarReferencia || '', colDefs[25].width)
    );
    row.height = Math.min(72, Math.max(24, maxLines * 14.5 + 7));
  });

  // Excel Native Data Validation Dropdowns on stage columns (rows 6..lastRow+30)
  const validationEndRow = Math.max(lastRow + 30, 80);
  const validationColumns: Array<{ colIdx: number; catCol: string; count: number }> = [
    { colIdx: 9, catCol: 'A', count: CATALOGOS.s1Aduana.length },
    { colIdx: 10, catCol: 'B', count: CATALOGOS.s2IngresoSap.length },
    { colIdx: 11, catCol: 'C', count: CATALOGOS.s3MontajeCiegas.length },
    { colIdx: 12, catCol: 'D', count: CATALOGOS.s4ControlCalidad.length },
    { colIdx: 13, catCol: 'E', count: CATALOGOS.s5CierreRecepcion.length },
    { colIdx: 14, catCol: 'F', count: CATALOGOS.s6CierreDespacho.length },
    { colIdx: 17, catCol: 'G', count: CATALOGOS.saludos.length },
    { colIdx: 20, catCol: 'H', count: CATALOGOS.radarEstados.length },
  ];

  for (const vc of validationColumns) {
    const colChar = colLetter(vc.colIdx);
    const listFormula = `Catalogos!$${vc.catCol}$4:$${vc.catCol}$${3 + vc.count}`;
    for (let r = 6; r <= validationEndRow; r++) {
      wsMaestro.getCell(`${colChar}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [listFormula],
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: 'Valor fuera de catálogo',
        error: 'Selecciona una opción estándar de la lista de catálogos.',
      };
    }
  }

  // =========================================================================
  // TAB 3: CATALOGOS (Reference Lists for Excel Dropdowns)
  // =========================================================================
  const wsCat = wb.addWorksheet('Catalogos', {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: true }],
    properties: { tabColor: { argb: COLORS.slateMuted } },
  });

  const catHeaders = [
    '1. Aduana y DUA',
    '2. Ingreso SAP / EWM',
    '3. Montaje a Ciegas',
    '4. Control Calidad',
    '5. Cierre Recepción (101)',
    '6. Cierre Despacho (641)',
    'Saludos',
    'Estado Radar / Parte B',
  ];
  const catLists = [
    CATALOGOS.s1Aduana,
    CATALOGOS.s2IngresoSap,
    CATALOGOS.s3MontajeCiegas,
    CATALOGOS.s4ControlCalidad,
    CATALOGOS.s5CierreRecepcion,
    CATALOGOS.s6CierreDespacho,
    CATALOGOS.saludos,
    CATALOGOS.radarEstados,
  ];

  wsCat.columns = catHeaders.map(() => ({ width: 28 }));

  wsCat.mergeCells('A1:H1');
  const catTitle = wsCat.getCell('A1');
  catTitle.value = 'CATÁLOGOS ESTÁNDAR — LISTAS DESPLEGABLES OPSFLOW 360';
  catTitle.font = { name: FONT_UI, size: 12, bold: true, color: { argb: COLORS.white } };
  catTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  catTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsCat.getRow(1).height = 28;
  wsCat.getRow(2).height = 6;

  const catHeaderRow = wsCat.getRow(3);
  catHeaderRow.height = 26;
  catHeaders.forEach((h, i) => {
    const cell = catHeaderRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: FONT_UI, size: 9.5, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyAccent } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = HEADER_BORDER;
  });

  const maxCatalogLen = Math.max(...catLists.map((l) => l.length));
  for (let i = 0; i < maxCatalogLen; i++) {
    const r = 4 + i;
    const row = wsCat.getRow(r);
    row.height = 22;
    const fillColor = i % 2 === 1 ? COLORS.zebraRow : COLORS.white;
    catLists.forEach((list, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = list[i] || '';
      cell.font = { name: FONT_UI, size: 9.5, color: { argb: COLORS.navyDark } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillColor } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      cell.border = THIN_GRID_BORDER;
    });
  }

  // Trigger Browser Download (.xlsx)
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `OpsFlow_360_Control_Diario_${today}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
