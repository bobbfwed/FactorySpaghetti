// The piece models the table draws (public/models/*.glb), and fetching their files ahead of the 3D
// code. Kept free of the 3D library, so the page can start the downloads (tableHost.ts) while the
// table's own code is still on its way: the models then do not wait for it.

export const MODEL_NAMES = [
  'tile-blank', 'tile-plate-factory', 'tile-sphere-factory', 'tile-tesseract-factory', 'tile-power-plant',
  'mine-1', 'mine-2', 'mine-3', 'belt', 'meeple', 'control-module', 'ore', 'plate', 'sphere', 'tesseract', 'teleporter',
] as const;

/** Model files being fetched, by model name: the file's bytes, or null when the fetch failed (models.ts loads it again the usual way). */
export type ModelFetches = ReadonlyMap<string, Promise<ArrayBuffer | null>>;

/** The model folder's address for a file: `base` without trailing slashes, then the name. */
export function modelUrl(base: string, name: string): string {
  return `${base.replace(/\/+$/, '')}/${name}.glb`;
}

/** Start fetching every model file now (all at once; the browser queues them). */
export function fetchModels(base: string, names: readonly string[] = MODEL_NAMES): ModelFetches {
  return new Map(names.map((name) => [name, fetchFile(modelUrl(base, name))] as const));
}

function fetchFile(url: string): Promise<ArrayBuffer | null> {
  try {
    return fetch(url, { credentials: 'same-origin' }).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}
