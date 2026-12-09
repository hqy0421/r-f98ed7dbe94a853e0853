import { rescueOrder } from '../plan/catalog.mjs';
import { requestImage } from './request.mjs';

export async function resolvePlate(slot, signal, observe, request = requestImage) {
  const variants = slot.asset.variants;
  const tried = new Set();
  const attempts = [];
  const capture = sample => {
    attempts.push(sample);
    observe(sample);
  };
  let result = await request(slot, variants, 0, signal, capture);
  if (result.image) return { ...result, attempts };
  if (result.variant) tried.add(result.variant.path);
  const rescues = rescueOrder(variants, slot.target, tried);
  for (const variant of rescues) {
    signal.throwIfAborted();
    result = await request(slot, [variant], attempts.length, signal, capture);
    if (result.image) return { ...result, attempts };
  }
  return {
    image: null,
    variant: null,
    sample: result.sample,
    attempts
  };
}

export function dispatchSlots(plan, pool, signal, observer, consume) {
  const jobs = plan.slots.map(slot => {
    observer.queued(slot);
    return pool.submit(async () => {
      observer.admitted(slot);
      const result = await resolvePlate(slot, signal, sample => observer.attempt(slot, sample));
      signal.throwIfAborted();
      return consume(slot, result);
    }, signal);
  });
  return Promise.allSettled(jobs);
}
