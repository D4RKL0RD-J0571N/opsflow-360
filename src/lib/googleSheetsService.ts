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
import { getAccessToken } from './googleAuth';
import { getFechaCreacion, getTodayIso, parseRadarNumber } from './workflowEngine';

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
  maestroTabName: string;
  dashboardTabName?: string;
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

export function parseOptionalSheetDate(raw: unknown): string | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (typeof raw === 'number' && raw > 20000) {
    const epoch = Date.UTC(1899, 11, 30);
    const d = new Date(epoch + Math.round(raw) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str || str === '-') return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  const numeric = Number(str);
  if (!Number.isNaN(numeric) && numeric > 20000) {
    const epoch = Date.UTC(1899, 11, 30);
    const d = new Date(epoch + Math.round(numeric) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return undefined;
}

export function parseSheetDate(raw: unknown): string {
  return parseOptionalSheetDate(raw) || getTodayIso();
}

export function isoToSheetSerial(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 46347;
  const epoch = Date.UTC(1899, 11, 30);
  return Math.round((d.getTime() - epoch) / 86400000);
}

function coerceEnum<T extends string>(val: unknown, allowed: T[], fallback: T): T {
  const s = String(val ?? '').trim();
  if (allowed.includes(s as T)) return s as T;
  return fallback;
}

function safeCellStr(val: unknown, defaultVal = '-'): string {
  if (val === null || val === undefined) return defaultVal;
  const s = String(val).trim();
  return s === '' ? defaultVal : s;
}

export async function fetchSpreadsheetMetadata(
  rawIdOrUrl: string
): Promise<SheetMetadata> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('Sesión de Google expirada o no iniciada.');
  }
  const spreadsheetId = extractSpreadsheetId(rawIdOrUrl);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      res.status === 401
        ? 'El acceso a Google Sheets expiró. Vuelve a iniciar sesión.'
        : res.status === 403
          ? 'No tienes permisos para acceder a esa hoja de cálculo.'
          : `Error al consultar metadatos de Google Sheets (${res.status}): ${errText.slice(0, 140)}`
    );
  }
  const data = await res.json();
  const sheetNames: string[] = (data.sheets || []).map(
    (s: { properties?: { title?: string } }) => s.properties?.title || ''
  );
  const maestroTabName =
    sheetNames.find((n) => n.toLowerCase().includes('maestro')) ||
    sheetNames[1] ||
    sheetNames[0] ||
    'Maestro Contenedores';
  const dashboardTabName = sheetNames.find((n) =>
    n.toLowerCase().includes('dashboard')
  );

  return {
    spreadsheetId,
    title: data.properties?.title || 'Control Diario Operaciones',
    sheetNames,
    maestroTabName,
    dashboardTabName,
  };
}

export async function pullContainersFromGoogleSheet(
  rawIdOrUrl: string
): Promise<{ metadata: SheetMetadata; containers: ContainerRecord[] }> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('Debes iniciar sesión con Google para importar la hoja.');
  }
  const metadata = await fetchSpreadsheetMetadata(rawIdOrUrl);
  const range = encodeURIComponent(`'${metadata.maestroTabName}'!A6:AA1000`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      metadata.spreadsheetId
    )}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Error al leer filas de "${metadata.maestroTabName}" (${res.status}): ${errText.slice(0, 140)}`
    );
  }
  const json = await res.json();
  const rows: unknown[][] = json.values || [];

  const containers: ContainerRecord[] = [];
  rows.forEach((row, idx) => {
    const contenedor = String(row[1] ?? '').trim();
    if (!contenedor) return;
    const rowNum = 6 + idx;
    const fechaAct = parseSheetDate(row[2]);
    const fechaCreacion = parseOptionalSheetDate(row[26]) || fechaAct;
    containers.push({
      id: `gs-${rowNum}-${contenedor}-${idx}`,
      rowIndex: rowNum,
      numero: Number(row[0]) || containers.length + 1,
      contenedor,
      fechaCreacion,
      fechaAct,
      po: safeCellStr(row[3], '-'),
      pedidoNac: safeCellStr(row[4], '-'),
      entregaVl31n: safeCellStr(row[5], '-'),
      docEntregaEwm: safeCellStr(row[6], '-'),
      hu: safeCellStr(row[7], '-'),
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
      observaciones: safeCellStr(row[15], ''),
      saludo: coerceEnum<SaludoOption>(row[16], CATALOGOS.saludos, '-'),
      notas: safeCellStr(row[18], ''),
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
      radarRelacionados: safeCellStr(row[24], ''),
      radarReferencia: safeCellStr(row[25], ''),
      historial: [],
    });
  });

  return { metadata, containers };
}

/**
 * Writes the full normalized Maestro Contenedores table back to Google Sheets,
 * preserving live Google Sheets formulas in columns O (Estado Maestro) and R (Notificación SAP).
 * MUST ONLY BE CALLED AFTER EXPLICIT USER CONFIRMATION DIALOG.
 */
export async function pushContainersToGoogleSheet(
  rawIdOrUrl: string,
  containers: ContainerRecord[]
): Promise<{ metadata: SheetMetadata; writtenRows: number }> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('Debes iniciar sesión con Google para guardar en la hoja.');
  }
  const metadata = await fetchSpreadsheetMetadata(rawIdOrUrl);
  const tab = metadata.maestroTabName;

  // Build rows with live formulas in O and R, keeping 18-digit HUs as exact strings
  const values = containers.map((c, idx) => {
    const r = 6 + idx;
    const formulaEstado = `=IF(N${r}="Cierre Despacho Listo","7. Cierre Total (Recep + Desp)",IF(M${r}="Cuadrado (0 Diferencias)","6. Recepción Cerrada (Listo Recep.)",IF(M${r}="Discrepancia / NCR (40...)","6. Recepción Cerrada con NCR",IF(M${r}="Parcial / Pendiente Parte B","6. Recepción Parcial (Pend. Parte B)",IF(ISNUMBER(SEARCH("Revisión",L${r})),"5. En Auditoría Control Calidad",IF(M${r}="Pausa sin Control Calidad","4. Pausa sin CC (Montado a Ciegas)",IF(J${r}="Listo y Notificado","3. Ingresado SAP (Espera Cierre)",IF(J${r}="Pendiente Ingreso SAP","2. Doc SAP Listo (Pend. Ingreso)","1. En Cola Conteo a Ciegas"))))))))`;
    const formulaNotif = `=IF(F${r}<>"-", Q${r} & ", Se informa que el ingreso a nivel de sistema del Contenedor " & SUBSTITUTE(B${r}, "IMP-", "") & ", quedo listo.", "-")`;

    return [
      idx + 1,
      c.contenedor,
      c.fechaAct,
      c.po || '-',
      c.pedidoNac || '-',
      c.entregaVl31n || '-',
      c.docEntregaEwm || '-',
      c.hu && c.hu !== '-' ? `'${c.hu}` : '-',
      c.s1Aduana,
      c.s2IngresoSap,
      c.s3MontajeCiegas,
      c.s4ControlCalidad,
      c.s5CierreRecepcion,
      c.s6CierreDespacho,
      formulaEstado,
      c.observaciones || '',
      c.saludo || '-',
      formulaNotif,
      c.notas || '',
      c.radarEstado || 'Sin Saldos (Completo)',
      c.radarUnidadesPendientes ?? 0,
      c.radarUnidadesTotal ?? '',
      c.radarBultosPendientes ?? '',
      c.radarEta || '',
      c.radarRelacionados || '',
      c.radarReferencia || '',
      getFechaCreacion(c),
    ];
  });

  // Ensure Radar + Fecha Ingreso Control column headers exist in T5:AA5 without disturbing A5:S5
  const headerRange = encodeURIComponent(`'${tab}'!T5:AA5`);
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      metadata.spreadsheetId
    )}/values/${headerRange}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: `'${tab}'!T5:AA5`,
        majorDimension: 'ROWS',
        values: [
          [
            'Estado Radar / Parte B',
            'Unds. Pendientes Radar',
            'Unds. Total Radar',
            'Bultos Pend. Radar',
            'ETA Radar',
            'Contenedores Relacionados',
            'Referencia Radar',
            'Fecha Ingreso Control',
          ],
        ],
      }),
    }
  );

  // Clear stale rows below if count shrunk (e.g. after merging duplicates)
  const clearRange = encodeURIComponent(`'${tab}'!A6:AA500`);
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      metadata.spreadsheetId
    )}/values/${clearRange}:clear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  if (!clearRes.ok) {
    const errText = await clearRes.text();
    throw new Error(
      `Error al preparar rango en Google Sheets (${clearRes.status}): ${errText.slice(0, 140)}`
    );
  }

  if (values.length > 0) {
    const endRow = 5 + values.length;
    const writeRange = encodeURIComponent(`'${tab}'!A6:AA${endRow}`);
    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        metadata.spreadsheetId
      )}/values/${writeRange}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: `'${tab}'!A6:AA${endRow}`,
          majorDimension: 'ROWS',
          values,
        }),
      }
    );
    if (!writeRes.ok) {
      const errText = await writeRes.text();
      throw new Error(
        `Error al escribir filas en Google Sheets (${writeRes.status}): ${errText.slice(0, 140)}`
      );
    }
  }

  return { metadata, writtenRows: values.length };
}
