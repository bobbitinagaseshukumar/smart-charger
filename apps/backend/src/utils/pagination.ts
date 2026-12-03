export interface PaginationParams {
  page: number;
  limit: number;
  from: number;
  to: number;
}

export function parsePagination(query: Record<string, unknown>): PaginationParams {
  const rawPage = Number(query.page ?? 1);
  const rawLimit = Number(query.limit ?? 25);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 25;
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  return { page, limit, from, to };
}
