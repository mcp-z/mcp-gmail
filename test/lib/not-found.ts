// A 404 means the item is not visible yet; any other error is a real failure.
export default function isNotFound(error: unknown): boolean {
  const { status, statusCode, code } = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  const value = status || statusCode || code;
  return value === 404 || value === 'ENOTFOUND';
}
