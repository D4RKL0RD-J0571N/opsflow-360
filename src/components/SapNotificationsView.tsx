import React, { useMemo, useState } from 'react';
import { Check, Copy, CheckCircle2, RotateCcw } from 'lucide-react';
import { ContainerRecord, SaludoOption } from '../types/operations';
import {
  computeSapNotification,
  getDefaultSaludo,
} from '../lib/workflowEngine';

interface SapNotificationsViewProps {
  containers: ContainerRecord[];
  onCopyMessage: (c: ContainerRecord) => void;
  onUpdateSaludo: (id: string, saludo: SaludoOption) => void;
  onToggleNotified: (id: string) => void;
  copiedId: string | null;
}

export const SapNotificationsView: React.FC<SapNotificationsViewProps> = ({
  containers,
  onCopyMessage,
  onUpdateSaludo,
  onToggleNotified,
  copiedId,
}) => {
  const [filterMode, setFilterMode] = useState<'pending' | 'sent' | 'all'>('pending');
  const [batchCopied, setBatchCopied] = useState(false);

  const eligible = useMemo(
    () =>
      containers
        .filter((c) => c.entregaVl31n && c.entregaVl31n !== '-')
        .sort((a, b) => b.fechaAct.localeCompare(a.fechaAct)),
    [containers]
  );

  const pendingList = useMemo(
    () => eligible.filter((c) => !c.notificadoEn),
    [eligible]
  );

  const displayed = useMemo(() => {
    if (filterMode === 'pending') return pendingList;
    if (filterMode === 'sent') return eligible.filter((c) => Boolean(c.notificadoEn));
    return eligible;
  }, [eligible, pendingList, filterMode]);

  const handleCopyBatch = async () => {
    if (pendingList.length === 0) return;
    const greeting = getDefaultSaludo();
    const lines = [
      `${greeting}, se informa que el ingreso a nivel de sistema de los siguientes contenedores quedo listo:`,
      '',
      ...pendingList.map(
        (c) =>
          `- Contenedor ${c.contenedor.replace(/^IMP-/i, '')} | Entrega VL31N: ${c.entregaVl31n} | Tarea EWM: ${c.docEntregaEwm} | HU: ${c.hu}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setBatchCopied(true);
      setTimeout(() => setBatchCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Cola de notificaciones SAP (Entrega VL31N)
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Mensajes estandarizados generados automáticamente a partir de Contenedor, Saludo y Entrega 18...
          </p>
        </div>
        <button
          type="button"
          disabled={pendingList.length === 0}
          onClick={handleCopyBatch}
          className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          {batchCopied ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Resumen copiado ({pendingList.length})</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar resumen grupal ({pendingList.length})</span>
            </>
          )}
        </button>
      </div>

      {/* Segmented filter */}
      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            ['pending', 'Pendientes de envío', pendingList.length],
            ['sent', 'Marcados enviados', eligible.length - pendingList.length],
            ['all', 'Todos con VL31N', eligible.length],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilterMode(id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterMode === id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <span>{label}</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{count}</span>
          </button>
        ))}
      </div>

      {/* Notification list */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayed.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No hay notificaciones en esta vista.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {displayed.map((c) => {
              const message = computeSapNotification(c);
              const isCopied = copiedId === c.id;
              const isSent = Boolean(c.notificadoEn);

              return (
                <div
                  key={c.id}
                  className="flex flex-col justify-between gap-4 px-5 py-4 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {c.contenedor}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">VL31N {c.entregaVl31n}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">EWM {c.docEntregaEwm}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">HU {c.hu}</span>
                      {isSent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            Notificado ({c.notificadoEn})
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200">{message}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Saludo para ${c.contenedor}`}
                      value={c.saludo === '-' ? getDefaultSaludo() : c.saludo}
                      onChange={(e) =>
                        onUpdateSaludo(c.id, e.target.value as SaludoOption)
                      }
                      className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="Buenos días">Buenos días</option>
                      <option value="Buenas tardes">Buenas tardes</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => onCopyMessage(c)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleNotified(c.id)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                        isSent
                          ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70 dark:hover:text-emerald-200'
                      }`}
                    >
                      {isSent ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reabrir</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Marcar enviado</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
