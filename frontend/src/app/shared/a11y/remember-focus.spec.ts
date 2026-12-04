import { rememberFocus } from './remember-focus';

describe('rememberFocus', () => {
  let contenedor: HTMLElement;

  beforeEach(() => {
    contenedor = document.createElement('div');
    contenedor.innerHTML = '<button id="a">A</button><button id="b">B</button>';
    document.body.appendChild(contenedor);
  });

  afterEach(() => contenedor.remove());

  const boton = (id: string) => contenedor.querySelector<HTMLButtonElement>(`#${id}`)!;

  it('devuelve el foco a quien lo tenía al apuntar', () => {
    boton('a').focus();
    const recuerdo = rememberFocus();

    boton('b').focus();
    recuerdo.restore();

    expect(document.activeElement).toBe(boton('a'));
  });

  it('usa el sitio alternativo si el original ya no está en el documento', () => {
    boton('a').focus();
    const recuerdo = rememberFocus(() => boton('b'));

    boton('a').remove();
    recuerdo.restore();

    expect(document.activeElement).toBe(boton('b'));
  });

  it('no hace nada si no hay origen ni alternativa', () => {
    boton('a').focus();
    const recuerdo = rememberFocus();

    boton('a').remove();
    expect(() => recuerdo.restore()).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });
});
