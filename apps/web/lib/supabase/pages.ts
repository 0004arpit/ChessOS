/** PostgREST returns at most this many rows per request (supabase config `max_rows`). */
export const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

/**
 * Reads every row of a query, one page at a time.
 * `page(from, to)` must apply a stable `.order(...)` and `.range(from, to)`.
 */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return out;
}
