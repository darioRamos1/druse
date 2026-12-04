/**
 * Apunta quién tiene el foco ahora y devuelve la función que se lo devuelve.
 *
 * Es para los paneles que no son diálogo (el asistente, los menús): `DialogFocus`
 * ya lo hace en los `.dialog`, pero estos se abren y cierran sin pasar por ahí y,
 * si no se hace nada, al cerrarlos el navegador deja el foco en el cuerpo del
 * documento y quien usa el teclado tiene que recorrer la pantalla desde el
 * principio.
 *
 * `restore()` no devuelve el foco a un elemento que ya no está en el documento
 * (un elemento de menú que desapareció al elegirlo): en ese caso usa `fallback`,
 * y si tampoco existe no hace nada, que es mejor que enfocar algo al azar.
 */
export function rememberFocus(fallback?: () => HTMLElement | null): { restore(): void } {
  const opener = typeof document === 'undefined' ? null : document.activeElement;

  return {
    restore(): void {
      const target =
        opener instanceof HTMLElement && opener.isConnected && opener !== document.body
          ? opener
          : (fallback?.() ?? null);

      target?.focus();
    },
  };
}
