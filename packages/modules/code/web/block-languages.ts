/**
 * Which files the blocks view reads (`block-reader.ts`). On its own, with no
 * imports, so the Code screen can ask without loading the parser.
 */
const LANGUAGES = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'];

export const canRead = (language: string | null): boolean => language !== null && LANGUAGES.includes(language);
