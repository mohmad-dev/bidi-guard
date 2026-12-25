import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const DEFAULT_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.test-build',
  'coverage',
  'vendor',
  'storage',
  'out'
]);

export function toPosix(p: string): string {
  return sep === '\\' ? p.split('\\').join('/') : p;
}

export function globToRegExp(glob: string, star = '[^/]*'): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += star;
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** gitignore-ish matcher: patterns without `/` match any path segment; others match the path or a parent dir. */
export function compileIgnore(patterns: string[]): (relPath: string) => boolean {
  const compiled = patterns.map((p) => {
    const clean = p.replace(/^\.\//, '').replace(/\/+$/, '');
    return { re: globToRegExp(clean), slash: clean.includes('/') };
  });
  return (relPath) => {
    const segments = relPath.split('/');
    return compiled.some(({ re, slash }) => {
      if (!slash) return segments.some((s) => re.test(s));
      for (let i = 1; i <= segments.length; i++) if (re.test(segments.slice(0, i).join('/'))) return true;
      return false;
    });
  };
}

export function compileKeyGlobs(globs: string[]): (key: string) => boolean {
  const res = globs.map((g) => globToRegExp(g, '.*'));
  return (key) => res.some((re) => re.test(key));
}

const MAX_FILE_BYTES = 1_000_000;

/** Depth-first walk yielding absolute paths of regular files. */
export function walkFiles(root: string, starts: string[], isIgnored: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const abs = join(dir, name);
      const rel = toPosix(relative(root, abs));
      if (isIgnored(rel)) continue;
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (!DEFAULT_IGNORED_DIRS.has(name)) visit(abs);
      } else if (st.isFile() && st.size <= MAX_FILE_BYTES) out.push(abs);
    }
  };
  for (const s of starts) {
    try {
      if (statSync(s).isDirectory()) visit(s);
      else out.push(s);
    } catch {
      /* missing start dir: reported by the caller */
    }
  }
  return out;
}
