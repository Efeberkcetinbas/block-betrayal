/**
 * Minimal logger. NEVER pass plans, roles, targets or tokens to it — only event names,
 * room codes and generic error messages, so secrets cannot leak through logs.
 */
const quiet = process.env.BB_QUIET === '1' || process.env.VITEST === 'true';
export const log = {
  info: (...a: unknown[]) => !quiet && console.log(new Date().toISOString(), '[info]', ...a),
  warn: (...a: unknown[]) => !quiet && console.warn(new Date().toISOString(), '[warn]', ...a),
  error: (...a: unknown[]) => console.error(new Date().toISOString(), '[error]', ...a),
};
