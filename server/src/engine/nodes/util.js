/**
 * JSON settings are stored as the text the user typed. Returns the parsed value, the fallback for
 * an empty field, or undefined when the text is not valid JSON.
 */
export function parseJsonField(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
