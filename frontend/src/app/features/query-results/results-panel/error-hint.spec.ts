import { errorHintKind } from './error-hint';

describe('errorHintKind', () => {
  it('reconoce los códigos de cada motor', () => {
    expect(errorHintKind('postgresql', { message: 'x', code: '42P01' })).toBe('missingTable');
    expect(errorHintKind('mysql', { message: 'x', code: '1054' })).toBe('missingColumn');
    expect(errorHintKind('sqlserver', { message: 'x', code: '209' })).toBe('ambiguous');
    expect(errorHintKind('oracle', { message: 'x', code: 'ora-00942' })).toBe('missingTable');
    expect(errorHintKind('informixsqli', { message: 'x', code: '-201' })).toBe('syntax');
  });

  it('en SQLite lee el mensaje, porque el código no distingue', () => {
    expect(errorHintKind('sqlite', { message: 'no such table: usuarios', code: '1' })).toBe(
      'missingTable',
    );
    expect(errorHintKind('sqlite', { message: 'near "FORM": syntax error' })).toBe('syntax');
  });

  it('el mismo número en otro motor no se confunde', () => {
    // 208 es «no existe el objeto» en SQL Server, y nada en MySQL.
    expect(errorHintKind('mysql', { message: 'x', code: '208' })).toBeNull();
  });

  it('sin motor, sin error o con un código desconocido no inventa nada', () => {
    expect(errorHintKind(null, { message: 'x', code: '42P01' })).toBeNull();
    expect(errorHintKind('postgresql', null)).toBeNull();
    expect(errorHintKind('postgresql', { message: 'x', code: '99999' })).toBeNull();
  });
});
