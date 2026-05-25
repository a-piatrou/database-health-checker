/**
 * Mask the password in a database connection string so it can be safely
 * written to logs, reports, or error messages.
 *
 * Handles standard URL-style connection strings such as:
 *   postgres://user:pass@host:5432/db
 *   mysql://root:secret@localhost:3306/db
 *
 * For non-URL strings (e.g. a SQLite file path) the input is returned
 * unchanged.
 */
export function maskConnectionString(value: string): string {
  if (!value) return value
  try {
    const url = new URL(value)
    if (url.password) {
      url.password = '***'
    }
    return url.toString()
  } catch {
    // Not a URL — could be a file path (SQLite) or other format.
    // Defensively redact anything that looks like "user:secret@host".
    // This regex fallback is best-effort and may not cover exotic schemes
    // where the password itself contains '@' or ':'; standard URL formats
    // are handled by the URL parser above.
    return value.replace(/(:\/\/[^/@\s:]+:)[^@\s]+(@)/g, '$1***$2')
  }
}
