/**
 * Run an async task over every item with a bounded number of in-flight tasks.
 *
 * Image/prompt APIs are latency-bound, not CPU-bound: generating 40 images one
 * at a time wastes minutes waiting on the network. A small pool keeps a few
 * requests in flight without tripping provider rate limits.
 *
 * Tasks are started in list order; results come back in list order.
 */
export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await task(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}
