// Vitest stub for `next/font/local` (which Next.js SWC transforms at build time).
const localFont = (opts?: { variable?: string }) => ({
  className: 'next-font-mock',
  variable: opts?.variable ?? '',
  style: { fontFamily: 'sans-serif' },
});

export default localFont;
