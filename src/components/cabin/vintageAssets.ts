/**
 * Resolves static asset URLs cleanly for both Vite dev/preview and GitHub Pages (`base: './'`).
 */
export function resolveVintageModelUrl(filename: string): string {
  return `./models/vintage/${filename}`;
}

export function resolveVintageTextureUrl(filename: string): string {
  return `./textures/vintage/${filename}`;
}
