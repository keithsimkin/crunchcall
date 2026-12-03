import { parseFathomExport } from './fathom.mjs'
import { parseFirefliesExport } from './fireflies.mjs'
import { parseGranolaExport } from './granola.mjs'
import { parseReadAiExport } from './readai.mjs'
import { isImportProvider } from '../normalize.mjs'

const PARSERS = {
  fathom: parseFathomExport,
  fireflies: parseFirefliesExport,
  granola: parseGranolaExport,
  readai: parseReadAiExport,
}

/**
 * @param {string} provider
 * @param {unknown} raw
 */
export function parseProviderExport(provider, raw) {
  if (!isImportProvider(provider)) throw new Error('unknown_provider')
  return PARSERS[provider](raw)
}

export { parseFathomExport, parseFirefliesExport, parseGranolaExport, parseReadAiExport }