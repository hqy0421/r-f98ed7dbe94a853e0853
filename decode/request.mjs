import { identifySource, sourceSet, variantUrl } from '../plan/catalog.mjs';

function abortError() {
  return new DOMException('Print run stopped', 'AbortError');
}

function detach(image) {
  image.removeAttribute('srcset');
  image.removeAttribute('src');
}

export async function requestImage(slot, variants, attempt, signal, notify) {
  if (signal.aborted) throw abortError();
  const image = new Image();
  image.decoding = 'async';
  const base = location.origin;
  const responsive = attempt === 0 && variants.length > 1;
  const started = performance.now();
  const available = responsive ? variants : [variants[0]];
  const first = variantUrl(available[0], slot.ticket, attempt, base);
  let loadedAt = null;
  const loaded = () => {
    loadedAt = performance.now();
  };
  image.addEventListener('load', loaded);
  let cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(abortError());
    signal.addEventListener('abort', cancel, { once: true });
  });
  if (responsive) {
    image.sizes = slot.w + 'px';
    image.srcset = sourceSet(available, slot.ticket, attempt, base);
  }
  image.src = first;
  const called = performance.now();
  try {
    await Promise.race([image.decode(), stopped]);
    if (signal.aborted) throw abortError();
    const decoded = performance.now();
    const currentSrc = image.currentSrc || image.src;
    const variant = identifySource(currentSrc, available, slot.ticket, attempt, base);
    if (!variant || !image.naturalWidth || !image.naturalHeight) {
      throw new Error('Decoded plane has no matching catalog entry');
    }
    const sample = {
      attempt,
      responsive,
      currentSrc,
      started,
      called,
      loadedAt,
      decoded,
      ended: decoded,
      outcome: 'decoded',
      width: variant.width,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight
    };
    notify(sample);
    return { image, variant, sample };
  } catch (error) {
    const currentSrc = image.currentSrc || (responsive ? '' : first);
    const variant = identifySource(currentSrc, available, slot.ticket, attempt, base);
    const sample = {
      attempt,
      responsive,
      currentSrc,
      started,
      called,
      loadedAt,
      ended: performance.now(),
      outcome: signal.aborted ? 'stopped' : 'unavailable',
      width: variant?.width || null,
      reason: error.name
    };
    notify(sample);
    detach(image);
    if (signal.aborted) throw abortError();
    return { image: null, variant, sample };
  } finally {
    image.removeEventListener('load', loaded);
    signal.removeEventListener('abort', cancel);
  }
}
