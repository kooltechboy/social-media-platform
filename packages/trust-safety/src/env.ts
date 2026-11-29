/**
 * Safely reads an environment variable across both Node.js and browser/Edge runtimes
 * without requiring `@types/node`.
 */
export function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name] || '';
}
