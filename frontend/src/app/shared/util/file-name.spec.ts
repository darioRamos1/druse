import { fileNameOf, looksLikePath } from './file-name';

describe('file-name', () => {
  it('saca el archivo de una ruta de Windows y de una con barras normales', () => {
    expect(fileNameOf('C:\\Users\\ana\\datos\\ventas.db')).toBe('ventas.db');
    expect(fileNameOf('/home/ana/ventas.db')).toBe('ventas.db');
    expect(fileNameOf('C:/datos/ventas.db')).toBe('ventas.db');
  });

  it('deja tal cual un nombre sin ruta, y no devuelve vacío si acaba en barra', () => {
    expect(fileNameOf('ventas')).toBe('ventas');
    expect(fileNameOf('C:\\datos\\')).toBe('C:\\datos\\');
  });

  it('distingue una ruta de un nombre de base', () => {
    expect(looksLikePath('C:\\datos\\ventas.db')).toBe(true);
    expect(looksLikePath('ventas')).toBe(false);
  });
});
