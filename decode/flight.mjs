import { plannedVariant, rescueOrder, rgbaEstimate } from '../plan/catalog.mjs';
import { requestImage } from './request.mjs';

export async function resolvePlate(slot, signal, observe, request = requestImage, capacity = null) {
  const variants = slot.asset.variants;
  const tried = new Set();
  const attempts = [];
  const capture = sample => {
    attempts.push(sample);
    observe(sample);
  };
  const attempt = async (candidates, number) => {
    if (!capacity) return request(slot, candidates, number, signal, capture);
    const expected = candidates.length > 1 ? plannedVariant(candidates, slot.target) : candidates[0];
    const permit = await capacity.acquire(rgbaEstimate(expected), slot.key, signal);
    try {
      const result = await request(slot, candidates, number, signal, capture);
      if (result.image) {
        permit.adjust(result.image.naturalWidth * result.image.naturalHeight * 4);
      }
      return result;
    } finally {
      permit.release();
    }
  };
  let first = variants;
  if (capacity && rgbaEstimate(plannedVariant(variants, slot.target)) > capacity.limit) {
    const fitting = variants.filter(variant => rgbaEstimate(variant) <= capacity.limit);
    if (fitting.length) first = [fitting.at(-1)];
  }
  let result = await attempt(first, 0);
  if (result.image) return { ...result, attempts };
  if (result.variant) tried.add(result.variant.path);
  const rescues = rescueOrder(variants, slot.target, tried);
  for (const variant of rescues) {
    signal.throwIfAborted();
    result = await attempt([variant], attempts.length);
    if (result.image) return { ...result, attempts };
  }
  return {
    image: null,
    variant: null,
    sample: result.sample,
    attempts
  };
}

export function dispatchSlots(plan, pool, signal, observer, consume, capacity = null) {
  const jobs = plan.slots.map(slot => {
    observer.queued(slot);
    return pool.submit(async () => {
      observer.admitted(slot);
      const result = await resolvePlate(slot, signal, sample => observer.attempt(slot, sample),
        requestImage, capacity);
      signal.throwIfAborted();
      return consume(slot, result);
    }, signal);
  });
  return Promise.allSettled(jobs);
}
