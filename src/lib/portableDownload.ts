/**
 * Verified Blob downloaders for the portable ZIP and single-file HTML bundles.
 * Uses fetch(..., { cache: 'no-store' }) instead of navigation <a> links so the
 * PWA service worker or SPA fallback can never substitute index.html for a .zip,
 * and validates binary ZIP magic bytes (PK\x03\x04) before triggering download.
 */

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadVerifiedPortableZip(): Promise<void> {
  const res = await fetch(
    `/portable/OpsFlow_360_Portable.zip?t=${Date.now()}`,
    { cache: 'no-store', credentials: 'same-origin' }
  );
  if (!res.ok) {
    throw new Error(
      `No se pudo descargar el paquete ZIP (HTTP ${res.status}). Recarga la página e inténtalo de nuevo.`
    );
  }
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Verify standard ZIP local file header signature: 50 4B 03 04 ("PK\x03\x04")
  const isValidZip =
    bytes.length > 1000 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (!isValidZip) {
    throw new Error(
      'La descarga fue interceptada por una versión en caché del navegador. Recarga con Ctrl+F5 e inténtalo de nuevo.'
    );
  }

  const blob = new Blob([buffer], { type: 'application/zip' });
  triggerBlobDownload(blob, 'OpsFlow_360_Portable.zip');
}

export async function downloadVerifiedPortableHtml(): Promise<void> {
  const res = await fetch(
    `/portable/OpsFlow_360_Portable.html?t=${Date.now()}`,
    { cache: 'no-store', credentials: 'same-origin' }
  );
  if (!res.ok) {
    throw new Error(
      `No se pudo descargar el archivo portable HTML (HTTP ${res.status}).`
    );
  }
  const text = await res.text();
  // Ensure we received the actual self-contained single-file bundle (>200KB) and not dev index.html
  if (text.length < 200_000 || text.includes('/src/main.tsx')) {
    throw new Error(
      'El archivo recibido no es el paquete compilado. Recarga con Ctrl+F5 e inténtalo de nuevo.'
    );
  }
  const blob = new Blob([text], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, 'OpsFlow_360_Portable.html');
}
