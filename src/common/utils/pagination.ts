/**
 * Pagination utilities for consistent pagination across all endpoints
 */

export interface PaginationParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export interface PaginationMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Parses pagination query parameters with defaults
 * 
 * @param query - Express query object
 * @param defaultPageSize - Default items per page (default: 20)
 * @param maxPageSize - Maximum allowed page size (default: 100)
 * @returns Parsed and validated pagination parameters
 * 
 * @example
 * const { page, pageSize, skip, take } = parsePagination(req.query);
 * const [data, total] = await prisma.$transaction([
 *   prisma.device.findMany({ skip, take }),
 *   prisma.device.count()
 * ]);
 * const meta = buildMeta(total, page, pageSize);
 */
export function parsePagination(
  query: any,
  defaultPageSize: number = 20,
  maxPageSize: number = 100
): PaginationParams {
  let page = Math.abs(parseInt(query.page)) || 1;
  let pageSize = Math.abs(parseInt(query.pageSize)) || defaultPageSize;

  // Sanitize values
  page = Math.max(1, page);
  pageSize = Math.min(maxPageSize, Math.max(1, pageSize));

  const skip = (page - 1) * pageSize;
  const take = pageSize;

  return { page, pageSize, skip, take };
}

/**
 * Builds pagination metadata object
 * 
 * @param total - Total number of items
 * @param page - Current page number
 * @param pageSize - Items per page
 * @returns Pagination metadata for API response
 */
export function buildMeta(
  total: number,
  page: number,
  pageSize: number
): PaginationMeta {
  return {
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

