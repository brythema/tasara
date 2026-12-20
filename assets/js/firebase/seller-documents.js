import { DOCUMENT_PATHS } from './constants.js';

/* Private Vercel Blob document store.
   Government IDs are uploaded through the same-origin api/tdoc-upload.js
   endpoint into a private Blob store. Firestore's governmentIdPath holds the
   private blob reference. Reading and deletion always pass through
   authenticated server endpoints; browser clients never write document
   pointers or metadata directly to Firestore.

   Every tdoc endpoint requires a Firebase ID token server-side — sent ONLY
   via the Authorization header. The historical ?token= query parameter was
   removed: an ID token in a URL leaks into proxy logs, browser history and
   the Referer header of the next navigation. Previews and downloads now
   fetch through the browser and hand the bytes to the page as object URLs,
   so no credential ever appears in a URL. */

/* Vercel function request bodies are capped near 4.5 MB, so the experiment
   document cap is 4 MB (a scanned ID fits well under that). */
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_IMAGE_BYTES = 16 * 1024 * 1024;
const TARGET_IMAGE_BYTES = 500 * 1024;
const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/* Host suffix our private blob store lives on — mirrors the server-side pin. */
const PRIVATE_BLOB_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.private\.blob\.vercel-storage\.com$/i;

function fileExtension(type) {
  return ({
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  })[type] || 'bin';
}

function validateFile(file) {
  if (!file) throw new Error('A government-issued ID is required.');
  if (!ALLOWED_TYPES.has(file.type)) throw new Error('Government-ID file must be PDF, JPG, PNG, or WEBP.');
  if (IMAGE_TYPES.has(file.type) && file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Choose an ID image smaller than 16 MB so it can be optimised safely before upload.');
  }
  if (file.size > MAX_BYTES && !IMAGE_TYPES.has(file.type)) {
    throw new Error('PDF government-ID files must be smaller than 4 MB.');
  }
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The ID image could not be encoded.')), 'image/jpeg', quality);
  });
}

/* Camera images can be several megabytes. Convert large images to JPEG on the
   device before they reach the 4 MB Vercel request limit. PDFs remain unchanged.
   The 500 KB target is best-effort: resizing stops at a 1,400 px longest side
   (or the source dimensions when smaller) to retain legible ID text. If the
   browser lacks image APIs, the original file is retained and checked against
   the server's 4 MB limit before it is sent. */
export async function prepareGovernmentIdFile(file) {
  validateFile(file);
  if (!IMAGE_TYPES.has(file.type) || file.size <= TARGET_IMAGE_BYTES) return file;
  if (typeof createImageBitmap !== 'function' || typeof File !== 'function') return file;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (_) {
    return file;
  }

  try {
    const longestSide = Math.max(bitmap.width, bitmap.height);
    const minimumScale = Math.min(1, 1400 / longestSide);
    let scale = Math.min(1, 2200 / longestSide);
    let bestBlob = null;
    const qualities = [0.86, 0.80, 0.74, 0.68, 0.62];

    while (true) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) return file;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of qualities) {
        const blob = await canvasToJpeg(canvas, quality);
        if (!bestBlob || blob.size < bestBlob.size) bestBlob = blob;
        if (blob.size <= TARGET_IMAGE_BYTES) {
          const baseName = String(file.name || 'government-id').replace(/\.[^.]+$/, '') || 'government-id';
          return new File([blob], `${baseName}-optimized.jpg`, {
            type: 'image/jpeg',
            lastModified: file.lastModified || Date.now()
          });
        }
      }

      if (scale <= minimumScale || Math.max(canvas.width, canvas.height) <= 1400) break;
      scale = Math.max(minimumScale, scale * 0.88);
    }

    if (!bestBlob || bestBlob.size >= file.size) return file;
    const baseName = String(file.name || 'government-id').replace(/\.[^.]+$/, '') || 'government-id';
    return new File([bestBlob], `${baseName}-optimized.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now()
    });
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close();
  }
}

function isValidDocumentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && PRIVATE_BLOB_HOST.test(url.hostname)
      && url.pathname.includes('/seller-government-id/')
      && /government-id-\d+\.(?:pdf|jpg|jpeg|png|webp)$/.test(url.pathname);
  } catch (_) {
    return false;
  }
}

/* The API returns {error:'text'} from some paths and {error:{code,message}}
   from others (sendAppError). Normalise both so users never see "[object Object]". */
function apiErrorMessage(payload, fallback) {
  const error = payload && payload.error;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return fallback;
}

async function getAuthToken(auth) {
  if (!auth || !auth.currentUser) throw new Error('Your session has ended. Please sign in again.');
  return auth.currentUser.getIdToken();
}

async function uploadToBlob(path, file, token) {
  const response = await fetch(`/api/tdoc-upload?path=${encodeURIComponent(path)}`, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type, Authorization: `Bearer ${token}` }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(apiErrorMessage(payload, 'The document upload did not complete.'));
  if (!payload.url) throw new Error('The document upload did not complete.');
  return payload;
}

/* Fetches a stored document through the same-origin read proxy with the
   caller's ID token in the Authorization header, and returns a short-lived
   in-memory object URL. Nothing credential-bearing ever lands in a URL that
   could reach logs, history or a Referer header. */
export async function fetchSellerDocumentObjectUrl({ path, auth }) {
  if (!path) throw new Error('No government-ID file is attached to this seller.');
  if (!isValidDocumentUrl(path)) throw new Error('The stored document URL is invalid.');
  const token = await getAuthToken(auth);
  const response = await fetch(`/api/tdoc-read?url=${encodeURIComponent(path)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(apiErrorMessage(payload, 'The document could not be retrieved.'));
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function uploadSellerGovernmentId({ db, auth, uid, file }) {
  validateFile(file);
  const originalSize = file.size;
  const uploadFile = await prepareGovernmentIdFile(file);
  validateFile(uploadFile);
  if (uploadFile.size > MAX_BYTES) {
    throw new Error('The optimised ID image is still larger than 4 MB. Choose a clearer or smaller image and try again.');
  }
  const extension = fileExtension(uploadFile.type);
  const fileName = `government-id-${Date.now()}.${extension}`;
  const path = DOCUMENT_PATHS.SELLER_GOVERNMENT_ID_BLOB(uid, fileName);
  const token = await getAuthToken(auth);

  // The server stores the private document, records it as a new version (earlier ones are kept for
  // administrators), moves the application back into review and queues the received-email item, all in
  // one transaction.
  const upload = await uploadToBlob(path, uploadFile, token);
  return { url: upload.url, emailStatus: upload.emailStatus || 'queued', optimized: uploadFile !== file, originalSize, uploadedSize: uploadFile.size };
}

/* "Save ID file": fetch through the authenticated proxy, then hand the
   in-memory object to the browser's download flow. */
export async function saveSellerGovernmentId({ auth, path, filename = 'government-id' }) {
  const objectUrl = await fetchSellerDocumentObjectUrl({ path, auth });
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename || 'government-id';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  /* Give the download a moment to start, then release the object URL. */
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  return objectUrl;
}
