import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.STORYMAPS_DATA ?? path.join(ROOT, 'data');
export const PROJECTS = path.join(DATA, 'projects');
export const PORT = Number(process.env.PORT ?? 3000);
/** How the renderer's browser reaches this server. */
export const SELF_URL = process.env.SELF_URL ?? `http://localhost:${PORT}`;
