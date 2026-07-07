/**
 * Tiny structured logger with ANSI colours (no dependency).
 * Falls back to plain text when output is not a TTY (e.g. piped to a file / CI).
 */

const useColor = process.stdout.isTTY;
const paint = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

const ts = () => new Date().toISOString();

export const log = {
  info: (msg, ...rest) => console.log(`${paint('90', ts())} ${paint('36', 'INFO ')} ${msg}`, ...rest),
  success: (msg, ...rest) => console.log(`${paint('90', ts())} ${paint('32', 'OK   ')} ${msg}`, ...rest),
  warn: (msg, ...rest) => console.warn(`${paint('90', ts())} ${paint('33', 'WARN ')} ${msg}`, ...rest),
  error: (msg, ...rest) => console.error(`${paint('90', ts())} ${paint('31', 'ERROR')} ${msg}`, ...rest),
  step: (msg) => console.log(`\n${paint('1;35', '▶')} ${paint('1', msg)}`),
};

