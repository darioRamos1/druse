/**
 * El nombre de archivo de una ruta, sea de Windows (`\`) o de otro sitio (`/`).
 *
 * En SQLite la «base» es la ruta del archivo y, a la vista, lo que distingue un
 * archivo de otro es su nombre: la ruta entera ensucia y se recorta. Se parte por
 * las dos barras porque la ruta puede venir de otra máquina que la que la lee.
 * Si no hay nada tras la última barra (ruta que acaba en barra) se devuelve el
 * texto entero para no enseñar un hueco.
 */
export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** Si el texto parece una ruta y no un nombre de base de datos a secas. */
export function looksLikePath(value: string): boolean {
  return /[\\/]/.test(value);
}
