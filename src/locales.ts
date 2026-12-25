import { basename, dirname, extname, relative } from 'node:path';
import { toPosix } from './fsutil.js';

export interface DiscoveredLocaleFile {
  absPath: string;
  relPath: string;
  /** Matched configured locale tag (e.g. "en", "ar", "ar-EG"). */
  locale: string;
  /** Primary language subtag (e.g. "ar" for "ar-EG"). */
  lang: string;
  /** Logical group directory (relative posix path) used to pair base and target files. */
  groupDir: string;
  /** Namespace inside the locale directory ("" for flat `<dir>/<locale>.json` layouts). */
  namespace: string;
}

export interface LocalePair {
  groupDir: string;
  namespace: string;
  baseFile?: DiscoveredLocaleFile;
  targetFiles: Map<string, DiscoveredLocaleFile>;
}

/** Extracts the primary language subtag (lowercase), e.g. "ar-EG" -> "ar", "en_US" -> "en". */
export function primaryLang(locale: string): string {
  return locale.split(/[-_]/)[0]?.toLowerCase() ?? locale.toLowerCase();
}

/**
 * Matches a candidate segment (filename stem or directory name) against the set of
 * configured locales (base + targets). Exact case-insensitive match wins; otherwise
 * a region-qualified tag like `ar-EG` matches a configured primary tag `ar`.
 */
export function matchConfiguredLocale(
  candidate: string,
  configured: readonly string[]
): string | undefined {
  const lower = candidate.toLowerCase();
  for (const loc of configured) {
    if (loc.toLowerCase() === lower) return loc;
  }
  const m = /^([a-z]{2,3})[-_]([a-z0-9]{2,4})$/i.exec(candidate);
  if (m) {
    const lang = m[1]!.toLowerCase();
    for (const loc of configured) {
      if (loc.toLowerCase() === lang) return loc;
    }
  }
  return undefined;
}

/**
 * Discovers locale JSON files from a list of walked file paths.
 *
 * Supports both common layouts:
 *  1. Flat files: `messages/en.json`, `messages/ar.json`
 *  2. Locale folders: `locales/en/common.json`, `locales/ar/common.json`,
 *     including nested namespaces like `locales/ar/dashboard/orders.json`.
 */
export function discoverLocaleFiles(
  root: string,
  allFiles: readonly string[],
  configuredLocales: readonly string[]
): DiscoveredLocaleFile[] {
  const found: DiscoveredLocaleFile[] = [];

  for (const absPath of allFiles) {
    if (extname(absPath).toLowerCase() !== '.json') continue;
    const relPath = toPosix(relative(root, absPath));
    const fileName = basename(relPath);
    if (
      fileName === 'package.json' ||
      fileName === 'package-lock.json' ||
      fileName === 'tsconfig.json' ||
      fileName === 'bidi-guard.config.json'
    ) {
      continue;
    }

    const stem = fileName.slice(0, -'.json'.length);
    const dirPosix = toPosix(dirname(relPath));
    const flatMatch = matchConfiguredLocale(stem, configuredLocales);

    if (flatMatch) {
      found.push({
        absPath,
        relPath,
        locale: flatMatch,
        lang: primaryLang(stem),
        groupDir: dirPosix === '.' ? '' : dirPosix,
        namespace: ''
      });
      continue;
    }

    // Check directory segments from innermost to outermost for a locale folder.
    const parts = relPath.split('/');
    for (let i = parts.length - 2; i >= 0; i--) {
      const seg = parts[i]!;
      const dirMatch = matchConfiguredLocale(seg, configuredLocales);
      if (dirMatch) {
        const groupDir = parts.slice(0, i).join('/');
        const nsWithExt = parts.slice(i + 1).join('/');
        const namespace = nsWithExt.slice(0, -'.json'.length);
        found.push({
          absPath,
          relPath,
          locale: dirMatch,
          lang: primaryLang(seg),
          groupDir,
          namespace
        });
        break;
      }
    }
  }

  return found;
}

/** Groups discovered locale files into (groupDir, namespace) pairs for comparison. */
export function pairLocaleFiles(
  files: readonly DiscoveredLocaleFile[],
  baseLocale: string
): LocalePair[] {
  const map = new Map<string, LocalePair>();
  for (const f of files) {
    const id = `${f.groupDir}\0${f.namespace}`;
    let pair = map.get(id);
    if (!pair) {
      pair = { groupDir: f.groupDir, namespace: f.namespace, targetFiles: new Map() };
      map.set(id, pair);
    }
    if (f.locale === baseLocale) {
      pair.baseFile = f;
    } else {
      pair.targetFiles.set(f.locale, f);
    }
  }
  return [...map.values()].sort((a, b) =>
    `${a.groupDir}/${a.namespace}`.localeCompare(`${b.groupDir}/${b.namespace}`)
  );
}
