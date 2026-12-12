/**
 * Reads absolute paths of either kind, `/home/me/app` or `C:\Users\me\app`, by their text alone, so the page and the
 * server agree on one whatever computer it names. A backslash separates only in a Windows path: elsewhere a name may hold one.
 */
const WINDOWS = /^(?:[a-z]:[\\/]|\\\\[^\\])/i;

/** Whether `path` starts at a drive or a network share. */
export const isWindowsPath = (path: string): boolean => WINDOWS.test(path);

/** Whether `path` is absolute, on any system. */
export const isAbsoluteDir = (path: string): boolean => path.startsWith("/") || isWindowsPath(path);

/** Whether `path` is inside directory `dir`, not `dir` itself. */
export const isInside = (path: string, dir: string): boolean => path.startsWith(`${dir}/`) || (isWindowsPath(dir) && path.startsWith(`${dir}\\`));

/**
 * `path` as Windows writes it, when it is a Windows path: Git prints `C:/code/app` and a user may type `c:\code`, where
 * omp and Node say `C:\code\app`, and paths are compared as text. Any other path is unchanged.
 */
export const nativePath = (path: string): string => (isWindowsPath(path) ? path.replaceAll("/", "\\").replace(/^[a-z]:/, drive => drive.toUpperCase()) : path);

/** What separates `path`'s names when one is added to it. */
export const separatorOf = (path: string): string => (isWindowsPath(path) ? "\\" : "/");

/** Where `path`'s last name starts. */
export const lastNameAt = (path: string): number => Math.max(path.lastIndexOf("/"), isWindowsPath(path) ? path.lastIndexOf("\\") : -1) + 1;

/** The last name in `path`: its file, or `""` when it ends in a separator. */
export const lastName = (path: string): string => path.slice(lastNameAt(path));

/** The names in `path`, without its empty ones. */
export const segmentsOf = (path: string): string[] => path.split(isWindowsPath(path) ? /[\\/]/ : "/").filter(Boolean);
