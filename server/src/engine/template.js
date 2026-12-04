// Tiny template language used inside node settings:
//   {{trigger.body.email}}           -> data that started the run
//   {{steps.httpRequest_2.data.id}}  -> output of an earlier step
//   {{steps.fetch_1.data.items[0]}}  -> array indexes work too

const TOKEN = /{{\s*([^{}]+?)\s*}}/g;
const WHOLE = /^{{\s*([^{}]+?)\s*}}$/;

export function getPath(source, path) {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let value = source;
  for (const part of parts) {
    if (value === null || value === undefined) return undefined;
    value = value[part];
  }
  return value;
}

/**
 * Render one string. If the string is a single {{token}} the raw value is returned (numbers stay
 * numbers, objects stay objects); otherwise tokens are interpolated into a string.
 */
export function render(input, ctx) {
  if (typeof input !== 'string') return input;
  const whole = input.match(WHOLE);
  if (whole) return getPath(ctx, whole[1]);
  return input.replace(TOKEN, (_, path) => {
    const value = getPath(ctx, path);
    if (value === undefined || value === null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
}

/** Render every string inside an object or array. */
export function renderDeep(input, ctx) {
  if (typeof input === 'string') return render(input, ctx);
  if (Array.isArray(input)) return input.map((item) => renderDeep(item, ctx));
  if (input && typeof input === 'object') {
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, renderDeep(value, ctx)]));
  }
  return input;
}
