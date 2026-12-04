import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ResultSet } from '../../../shared/models/workspace';
import { ResultsGrid } from './results-grid';

const resultSet: ResultSet = {
  durationMs: 12,
  totalRows: 3,
  truncated: false,
  columns: [
    { name: 'id', dataType: 'int8', kind: 'number', width: 80 },
    { name: 'email', dataType: 'text', kind: 'text', width: 200 },
    { name: 'is_active', dataType: 'bool', kind: 'boolean', width: null },
  ],
  rows: [
    { number: 1, values: ['1', 'ana@example.com', 'true'] },
    { number: 2, values: ['2', null, 'false'] },
    { number: 3, values: ['3', 'luis@otro.com', 'true'] },
  ],
};

describe('ResultsGrid', () => {
  let fixture: ComponentFixture<ResultsGrid>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ResultsGrid] }).compileComponents();

    fixture = TestBed.createComponent(ResultsGrid);
    fixture.componentRef.setInput('resultSet', resultSet);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  it.each([1, 1.25])(
    'mantiene el menú completo dentro de la ventana con escala %s',
    async (scale) => {
      const originalBounds = HTMLElement.prototype.getBoundingClientRect;
      const bounds = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          return this.matches('.copy-menu')
            ? new DOMRect(0, 0, 240 * scale, 200 * scale)
            : originalBounds.call(this);
        });
      const widths = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.matches('.copy-menu') ? 240 : 0;
        });
      try {
        element.querySelector<HTMLElement>('.cell--value')!.dispatchEvent(
          new MouseEvent('contextmenu', {
            clientX: window.innerWidth - 2,
            clientY: window.innerHeight - 2,
          }),
        );
        await fixture.whenStable();
        const menu = element.querySelector<HTMLElement>('.copy-menu')!;
        const top = Number.parseFloat(menu.style.top) * scale;
        const left = Number.parseFloat(menu.style.left) * scale;
        expect(top).toBeGreaterThanOrEqual(8 * scale);
        expect(left).toBeGreaterThanOrEqual(8 * scale);
        expect(top + 200 * scale).toBeLessThanOrEqual(window.innerHeight - 8 * scale);
        expect(left + 240 * scale).toBeLessThanOrEqual(window.innerWidth - 8 * scale);
        expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
      } finally {
        bounds.mockRestore();
        widths.mockRestore();
      }
    },
  );

  describe('recorrer con el teclado', () => {
    function celda(row: number, column: number): HTMLElement {
      return element.querySelector<HTMLElement>(
        `[data-nav-row="${row}"][data-nav-column="${column}"]`,
      )!;
    }
    async function tecla(
      row: number,
      column: number,
      key: string,
      options: KeyboardEventInit = {},
    ): Promise<void> {
      celda(row, column).focus();
      celda(row, column).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
      );
      await fixture.whenStable();
    }
    it('tiene una sola celda en el recorrido de Tab y mueve el foco con flechas', async () => {
      expect(element.querySelectorAll('[data-nav-row][tabindex="0"]').length).toBe(1);
      await tecla(0, 0, 'ArrowRight');
      expect(document.activeElement).toBe(celda(0, 1));
      expect(celda(0, 1).tabIndex).toBe(0);
      expect(celda(0, 0).tabIndex).toBe(-1);
      await tecla(0, 1, 'ArrowDown');
      expect(document.activeElement).toBe(celda(1, 1));
      expect(element.querySelectorAll('[data-nav-row][tabindex="0"]').length).toBe(1);
    });
    it('Inicio y Fin recorren columnas y Control llega a los extremos del resultado', async () => {
      await tecla(0, 1, 'End');
      expect(document.activeElement).toBe(celda(0, 2));
      await tecla(0, 2, 'End', { ctrlKey: true });
      expect(document.activeElement).toBe(celda(2, 2));
      await tecla(2, 2, 'Home', { metaKey: true });
      expect(document.activeElement).toBe(celda(0, 0));
      await tecla(0, 0, 'ArrowUp');
      expect(document.activeElement).toBe(celda(-1, 0));
    });
    it('Mayúsculas extiende un rectángulo y anuncia su tamaño', async () => {
      await tecla(0, 0, 'ArrowRight', { shiftKey: true });
      await tecla(0, 1, 'ArrowDown', { shiftKey: true });
      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(4);
      expect(element.querySelector('[aria-live="polite"]')?.textContent).toContain('2 columnas');
      await tecla(1, 1, 'ArrowRight');
      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(1);
    });
    it('F2 lleva al editor y las flechas dentro de él conservan el foco', async () => {
      fixture.componentRef.setInput('editable', true);
      await fixture.whenStable();
      await tecla(0, 1, 'F2');
      const editor = element.querySelector<HTMLTextAreaElement>('.cell__editor')!;
      expect(document.activeElement).toBe(editor);
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await fixture.whenStable();
      expect(document.activeElement).toBe(editor);
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(document.activeElement).toBe(celda(0, 1));
    });
    it('F4 permite ajustar el ancho de una cabecera y volver con Escape', async () => {
      await tecla(-1, 0, 'F4');
      const handle = element.querySelector<HTMLElement>('.cell__resize')!;
      expect(document.activeElement).toBe(handle);
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(document.activeElement).toBe(celda(-1, 0));
      expect(handle.getAttribute('aria-valuenow')).toBe('96');
    });
    it('filtrar quita la selección anterior y Escape enfoca la primera coincidencia', async () => {
      fixture.componentRef.setInput('showFilters', true);
      await fixture.whenStable();
      await tecla(0, 1, 'ArrowDown', { shiftKey: true });
      const filter = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];
      filter.focus();
      filter.value = 'luis';
      filter.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(document.activeElement).toBe(filter);
      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(0);
      filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(document.activeElement).toBe(celda(0, 1));
      expect(celda(0, 1).textContent).toContain('luis');
    });
    it('la navegación carga otro bloque y no pierde el foco en la fila 501', async () => {
      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        totalRows: 502,
        rows: Array.from({ length: 502 }, (_, i) => ({
          number: i + 1,
          values: [`${i + 1}`, 'correo', 'true'],
        })),
      });
      await fixture.whenStable();
      await tecla(499, 0, 'ArrowDown');
      expect(document.activeElement).toBe(celda(500, 0));
      expect(celda(500, 0).textContent?.trim()).toBe('501');
      expect(element.querySelectorAll('[data-nav-row][tabindex="0"]').length).toBe(1);
    });
    it('sin coincidencias queda una cabecera accesible y Tab conserva su comportamiento nativo', async () => {
      fixture.componentRef.setInput('resultSet', { ...resultSet, rows: [], totalRows: 0 });
      await fixture.whenStable();
      expect(celda(-1, 0).tabIndex).toBe(0);
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      celda(-1, 0).dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
    it('Alt Supr solo señala la fila editable, sin ejecutar un borrado', async () => {
      const toggled = vi.fn();
      fixture.componentInstance.rowToggled.subscribe(toggled);
      await tecla(0, 0, 'Delete', { altKey: true });
      expect(toggled).not.toHaveBeenCalled();
      fixture.componentRef.setInput('editable', true);
      await fixture.whenStable();
      await tecla(1, 0, 'Delete', { altKey: true });
      expect(toggled).toHaveBeenCalledExactlyOnceWith(2);
    });
    it('Espacio con modificadores selecciona la columna o la fila completas', async () => {
      await tecla(0, 1, ' ', { ctrlKey: true });
      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(3);
      expect(celda(-1, 1).getAttribute('aria-selected')).toBe('true');
      await tecla(1, 1, ' ', { shiftKey: true });
      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(3);
      expect(celda(1, 0).getAttribute('aria-selected')).toBe('true');
      expect(celda(0, 1).getAttribute('aria-selected')).toBe('false');
    });
    it('renovar el resultado conserva un foco válido aunque cambien las columnas', async () => {
      await tecla(0, 0, 'End', { ctrlKey: true });
      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        columns: [resultSet.columns[0]],
        rows: [{ number: 1, values: ['nueva'] }],
        totalRows: 1,
      });
      await fixture.whenStable();
      expect(document.activeElement).toBe(celda(0, 0));
      expect(celda(0, 0).textContent).toContain('nueva');
      expect(element.querySelectorAll('[data-nav-row][tabindex="0"]').length).toBe(1);
    });
  });

  describe('editar valores sin cambiar su significado', () => {
    async function abrir(
      value: string | null,
      inputKind = 'text',
    ): Promise<HTMLTextAreaElement | HTMLInputElement> {
      fixture.componentRef.setInput('editable', true);
      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        columns: [{ name: 'valor', dataType: 'text', kind: 'text', width: 250, inputKind }],
        rows: [{ number: 1, values: [value] }],
      });
      await fixture.whenStable();
      element
        .querySelector<HTMLElement>('.cell--value')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await fixture.whenStable();
      return element.querySelector<HTMLTextAreaElement | HTMLInputElement>('.cell__editor')!;
    }

    it('escribir NULL conserva el texto literal y Enter termina la edición una vez', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir('anterior');
      input.value = 'NULL';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await fixture.whenStable();

      expect(edited).toHaveBeenCalledExactlyOnceWith({ row: 1, column: 'valor', value: 'NULL' });
      expect(element.querySelector('.cell__editor')).toBeNull();
    });

    it('poner un nulo exige la acción explícita', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      await abrir('NULL');
      element.querySelector<HTMLButtonElement>('.cell__null')!.click();
      await fixture.whenStable();
      expect(edited).toHaveBeenCalledExactlyOnceWith({ row: 1, column: 'valor', value: null });
    });

    it('borrar el texto conserva la cadena vacía', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir('anterior');
      input.value = '';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new FocusEvent('blur'));
      expect(edited).toHaveBeenCalledExactlyOnceWith({ row: 1, column: 'valor', value: '' });
    });

    it.each([
      [null, 'text'],
      ['NULL', 'text'],
      ['', 'text'],
      ['línea uno\r\nlínea dos', 'text'],
      ['2026-10-02T11:12:13.1234567-05:00', 'datetimeOffset'],
      ['2026-10-02 11:12:13.1200', 'datetime'],
      ['11:12:13.1234567', 'time'],
      ['9007199254740993', 'integer'],
      ['12345678901234567890.123456789', 'decimal'],
    ])('abrir y cerrar %s de tipo %s no produce una edición', async (value, kind) => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir(value, kind!);
      input.dispatchEvent(new FocusEvent('blur'));
      expect(edited).not.toHaveBeenCalled();
    });

    it('una fecha con zona y precisión completa usa texto', async () => {
      const input = await abrir('2026-10-02T11:12:13.1234567-05:00', 'datetimeOffset');
      expect(input.value).toBe('2026-10-02T11:12:13.1234567-05:00');
      expect(input.tagName).toBe('TEXTAREA');
    });

    it('Escape cancela aunque después llegue el blur del control', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir('anterior');
      input.value = 'cambio cancelado';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur'));
      expect(edited).not.toHaveBeenCalled();
    });

    it('Tab hacia la acción NULL conserva el borrador y salir de ella lo confirma', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir('anterior');
      const action = element.querySelector<HTMLButtonElement>('.cell__null')!;
      input.value = 'borrador';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new FocusEvent('blur', { relatedTarget: action }));
      expect(edited).not.toHaveBeenCalled();
      action.dispatchEvent(new FocusEvent('blur'));
      expect(edited).toHaveBeenCalledExactlyOnceWith({
        row: 1,
        column: 'valor',
        value: 'borrador',
      });
    });

    it('Escape en la acción NULL también descarta el borrador', async () => {
      const edited = vi.fn();
      fixture.componentInstance.cellEdited.subscribe(edited);
      const input = await abrir('anterior');
      const action = element.querySelector<HTMLButtonElement>('.cell__null')!;
      input.value = 'cancelado';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new FocusEvent('blur', { relatedTarget: action }));
      action.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      action.dispatchEvent(new FocusEvent('blur'));
      expect(edited).not.toHaveBeenCalled();
    });
  });

  it('muestra el nombre y el tipo de cada columna', () => {
    const headers = element.querySelectorAll('.cell--head');

    expect(headers.length).toBe(3);
    expect(headers[0].textContent).toContain('id');
    expect(headers[0].textContent).toContain('int8');
    expect(headers[2].textContent).toContain('bool');
  });

  it('distingue los nulos de la cadena vacía', () => {
    const nulls = element.querySelectorAll('.null');

    expect(nulls.length).toBe(1);
    expect(nulls[0].textContent?.trim()).toBe('NULL');
  });

  it('reserva la última columna para el espacio sobrante', () => {
    const header = element.querySelector<HTMLElement>('.head');

    // 44px del número de fila, los anchos declarados y la última estirada.
    expect(header?.style.gridTemplateColumns).toBe('44px 80px 200px minmax(84px, 1fr)');
  });

  /**
   * Con un `1fr` a secas, una tabla más ancha que la ventana dejaba la última
   * columna en cero píxeles, y el `SELECT *` parecía traer una menos.
   */
  it('la última columna estirada nunca baja de su ancho calculado', async () => {
    fixture.componentRef.setInput('resultSet', {
      ...resultSet,
      columns: resultSet.columns.map((column) => ({ ...column, width: column.width ?? 150 })),
    });
    await fixture.whenStable();

    const header = element.querySelector<HTMLElement>('.head');

    expect(header?.style.gridTemplateColumns).toBe('44px 80px 200px minmax(150px, 1fr)');
  });

  /**
   * La cabecera tiene que desplazarse con sus columnas.
   *
   * Fuera del contenedor con scroll, moverse a la derecha desplazaba las filas y
   * dejaba los títulos quietos, así que cada uno acababa sobre la columna
   * equivocada. Dentro, `sticky` con solo `top` se queda al bajar y acompaña al
   * ir a los lados.
   */
  it('mantiene cabecera y filtros dentro del área que se desplaza', async () => {
    fixture.componentRef.setInput('showFilters', true);
    await fixture.whenStable();

    const scrollable = element.querySelector<HTMLElement>('.body');

    expect(scrollable?.querySelector('.head')).not.toBeNull();
    expect(scrollable?.querySelector('.filters')).not.toBeNull();
  });

  it('pinta una fila por resultado y las numera', () => {
    const numbers = [...element.querySelectorAll('.cell--number')].map((cell) =>
      cell.textContent?.trim(),
    );

    expect(numbers).toEqual(['1', '2', '3']);
  });

  /**
   * Pinta 501 filas en jsdom, que no es rápido: con la suite entera corriendo
   * en paralelo, los 5 s por omisión se agotaban en casi cada ejecución y el
   * fallo tapaba los de verdad. El límite es de esta prueba, no de las demás.
   */
  it('añade resultados grandes al DOM en bloques manejables', { timeout: 30_000 }, async () => {
    const rows = Array.from({ length: 501 }, (_, index) => ({
      number: index + 1,
      values: [String(index + 1), `persona${index + 1}@example.com`, 'true'],
    }));
    fixture.componentRef.setInput('resultSet', { ...resultSet, rows, totalRows: rows.length });
    await fixture.whenStable();

    expect(element.querySelectorAll('.row').length).toBe(500);
    expect(element.querySelector('.more')?.textContent).toContain('Mostrando 500 de 501');

    element.querySelector<HTMLButtonElement>('.more button')?.click();
    await fixture.whenStable();

    expect(element.querySelectorAll('.row').length).toBe(501);
  });

  it('pone la elipsis en un elemento que puede encogerse dentro de la celda', () => {
    const text = element.querySelector<HTMLElement>('.cell__text');
    const style = getComputedStyle(text!);

    expect(style.minWidth).toBe('0px');
    expect(style.overflow).toBe('hidden');
    expect(style.textOverflow).toBe('ellipsis');
  });

  it('avisa cuando la consulta no devuelve filas', async () => {
    fixture.componentRef.setInput('resultSet', { ...resultSet, rows: [], totalRows: 0 });
    await fixture.whenStable();

    expect(element.querySelector('.empty')?.textContent).toContain('no devolvió filas');
  });

  describe('filtros locales', () => {
    beforeEach(async () => {
      fixture.componentRef.setInput('showFilters', true);
      await fixture.whenStable();
    });

    it('la fila de filtros solo aparece cuando se pide', async () => {
      expect(element.querySelectorAll('.filters__input').length).toBe(3);

      fixture.componentRef.setInput('showFilters', false);
      await fixture.whenStable();

      expect(element.querySelectorAll('.filters__input').length).toBe(0);
    });

    it('filtra las filas por el texto de una columna', async () => {
      const input = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];

      input.value = 'ana';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      expect(element.querySelectorAll('.row').length).toBe(1);
    });

    it('el filtro no distingue mayúsculas', async () => {
      const input = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];

      input.value = 'ANA';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      expect(element.querySelectorAll('.row').length).toBe(1);
    });

    it('combina los filtros de varias columnas', async () => {
      const inputs = element.querySelectorAll<HTMLInputElement>('.filters__input');

      inputs[1].value = '.com';
      inputs[1].dispatchEvent(new Event('input'));
      inputs[2].value = 'true';
      inputs[2].dispatchEvent(new Event('input'));
      await fixture.whenStable();

      // Solo las activas con correo: la fila del nulo queda fuera.
      expect(element.querySelectorAll('.row').length).toBe(2);
    });

    it('avisa cuando ninguna fila coincide', async () => {
      const input = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];

      input.value = 'no-existe';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      // Distinto de «no devolvió filas»: aquí hay datos, los esconde el filtro.
      expect(element.querySelector('.empty')?.textContent).toContain('coincide con los filtros');
    });
  });

  describe('copiar', () => {
    let copied: string[];

    beforeEach(() => {
      copied = [];
      fixture.componentInstance.copied.subscribe((text) => copied.push(text));

      Object.assign(navigator, {
        clipboard: { writeText: (text: string) => Promise.resolve(text) },
      });
    });

    it('copia una celda al hacer doble clic', async () => {
      const cell = element.querySelectorAll<HTMLElement>('.cell--value')[1];

      cell.dispatchEvent(new MouseEvent('dblclick'));
      await fixture.whenStable();

      expect(copied).toEqual(['ana@example.com']);
    });

    it('copia la fila entera separada por tabuladores', async () => {
      const number = element.querySelectorAll<HTMLElement>('.cell--number')[0];

      number.dispatchEvent(new MouseEvent('dblclick'));
      await fixture.whenStable();

      // Tabuladores para poder pegarlo en una hoja de cálculo.
      expect(copied).toEqual(['1\tana@example.com\ttrue']);
    });

    it('las filas visibles se copian con los filtros puestos y con encabezado', async () => {
      fixture.componentRef.setInput('showFilters', true);
      await fixture.whenStable();
      const input = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];
      input.value = 'ana';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      await fixture.componentInstance.copyVisible();

      expect(copied).toEqual(['id\temail\tis_active\n1\tana@example.com\ttrue']);
    });

    it('copia los encabezados', async () => {
      element.querySelector<HTMLButtonElement>('.copy-all')?.click();
      await fixture.whenStable();

      expect(copied).toEqual(['id\temail\tis_active']);
    });

    it('un nulo se copia como texto vacío', async () => {
      const cell = element.querySelectorAll<HTMLElement>('.cell--value')[4];

      cell.dispatchEvent(new MouseEvent('dblclick'));
      await fixture.whenStable();

      expect(copied).toEqual(['']);
    });

    it('copia el valor pendiente que se muestra en una celda editada', async () => {
      fixture.componentRef.setInput('pendingEdits', [
        { row: 1, column: 'email', value: 'nuevo@example.com' },
      ]);
      await fixture.whenStable();

      const cell = element.querySelectorAll<HTMLElement>('.cell--value')[1];
      cell.dispatchEvent(new MouseEvent('dblclick'));
      await fixture.whenStable();

      expect(copied).toEqual(['nuevo@example.com']);
    });
  });

  describe('seleccionar y copiar con formato', () => {
    let copied: string[];

    /** Celda por posición, que es como se leen en la rejilla. */
    function cell(row: number, column: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell--value')[row * 3 + column];
    }

    function header(column: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell--head')[column];
    }

    function selectedCount(): number {
      return element.querySelectorAll('.cell--value.is-selected').length;
    }

    /** La celda del número, que es de donde se cogen las filas enteras. */
    function rowNumber(row: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell--number')[row];
    }

    function chosenRowCount(): number {
      return element.querySelectorAll('.cell--number.is-selected').length;
    }

    beforeEach(() => {
      copied = [];
      fixture.componentInstance.copied.subscribe((text) => copied.push(text));

      Object.assign(navigator, {
        clipboard: { writeText: (text: string) => Promise.resolve(text) },
      });
    });

    it('la cabecera selecciona la columna entera', async () => {
      header(1).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      // Una celda por fila, y ninguna de las otras dos columnas.
      expect(selectedCount()).toBe(3);
      expect(header(1).classList.contains('is-selected')).toBe(true);
    });

    it('control añade y quita columnas sueltas', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      header(2).dispatchEvent(new MouseEvent('click', { ctrlKey: true }));
      await fixture.whenStable();

      expect(selectedCount()).toBe(6);

      header(2).dispatchEvent(new MouseEvent('click', { ctrlKey: true }));
      await fixture.whenStable();

      expect(selectedCount()).toBe(3);
    });

    it('mayúsculas coge el tramo entre dos cabeceras', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      header(2).dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      await fixture.whenStable();

      expect(selectedCount()).toBe(9);
    });

    it('arrastrar por las celdas coge un rectángulo', async () => {
      cell(0, 0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      cell(1, 1).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      // Dos filas por dos columnas: la esquina de llegada entra en la selección.
      expect(selectedCount()).toBe(4);
    });

    it('el rectángulo deja de crecer al soltar el botón', async () => {
      cell(0, 0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      cell(2, 2).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      expect(selectedCount()).toBe(1);
    });

    it('mayúsculas estira la selección hasta la celda pulsada', async () => {
      cell(0, 0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      cell(2, 1).dispatchEvent(new MouseEvent('mousedown', { button: 0, shiftKey: true }));
      await fixture.whenStable();

      expect(selectedCount()).toBe(6);
    });

    it('el número de fila coge la fila entera', async () => {
      rowNumber(1).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      await fixture.whenStable();

      // Las tres columnas de esa fila, y ninguna de las otras dos filas.
      expect(selectedCount()).toBe(3);
      expect(chosenRowCount()).toBe(1);
    });

    it('arrastrar por los números coge las filas que se van pisando', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      rowNumber(2).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(3);
      expect(selectedCount()).toBe(9);
    });

    it('el barrido de filas termina al soltar el botón', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      rowNumber(2).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(1);
    });

    it('control añade y quita filas sueltas', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      rowNumber(2).dispatchEvent(new MouseEvent('mousedown', { button: 0, ctrlKey: true }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(2);

      rowNumber(2).dispatchEvent(new MouseEvent('mousedown', { button: 0, ctrlKey: true }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(1);
    });

    it('mayúsculas coge el tramo entre dos filas', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      rowNumber(2).dispatchEvent(new MouseEvent('mousedown', { button: 0, shiftKey: true }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(3);
    });

    /**
     * Los tres modos se excluyen: lo que se coge por un camino tiene que soltar
     * lo cogido por otro, o quedaría una selección imposible de dibujar.
     */
    it('coger una columna suelta las filas, y al revés', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      await fixture.whenStable();
      expect(chosenRowCount()).toBe(1);

      header(1).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(0);
      expect(selectedCount()).toBe(3);

      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      await fixture.whenStable();

      expect(element.querySelectorAll('.cell--head.is-selected').length).toBe(0);
      expect(chosenRowCount()).toBe(1);
    });

    it('coger una celda suelta las filas', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      cell(2, 1).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(0);
      expect(selectedCount()).toBe(1);
    });

    it('copia las filas cogidas enteras, con todas sus columnas', async () => {
      rowNumber(0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      rowNumber(1).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      await fixture.componentInstance.copyAs('excel');

      expect(copied[0]).toBe(
        ['id\temail\tis_active', '1\tana@example.com\ttrue', '2\t\tfalse'].join('\n'),
      );
    });

    it('el botón derecho sobre un número coge esa fila', async () => {
      rowNumber(2).dispatchEvent(new MouseEvent('contextmenu', { clientX: 10, clientY: 20 }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(1);
      expect(element.querySelector('.copy-menu')).not.toBeNull();
    });

    it('la casilla de borrar no arrastra la fila consigo', async () => {
      fixture.componentRef.setInput('editable', true);
      await fixture.whenStable();

      const check = element.querySelector<HTMLElement>('.cell--number__check');
      check?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
      await fixture.whenStable();

      expect(chosenRowCount()).toBe(0);
    });

    it('copia una columna como condición IN', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      await fixture.componentInstance.copyAs('where-in');

      // Columna numérica: sin comillas y sin repetir el nombre en cada valor.
      expect(copied).toEqual(['id IN (1, 2, 3)']);
    });

    it('copia dos columnas para una hoja de cálculo', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      header(1).dispatchEvent(new MouseEvent('click', { ctrlKey: true }));
      await fixture.whenStable();

      await fixture.componentInstance.copyAs('excel');

      expect(copied).toEqual(['id\temail\n1\tana@example.com\n2\t\n3\tluis@otro.com']);
    });

    it('una columna se lleva las filas que el filtro deja, no las de la pantalla', async () => {
      fixture.componentRef.setInput('showFilters', true);
      await fixture.whenStable();

      const input = element.querySelectorAll<HTMLInputElement>('.filters__input')[1];
      input.value = '.com';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      header(1).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      await fixture.componentInstance.copyAs('where-in');

      // La fila del nulo queda fuera porque el filtro ya la había quitado.
      expect(copied).toEqual(["email IN ('ana@example.com', 'luis@otro.com')"]);
    });

    it('copia el rectángulo seleccionado y no la columna entera', async () => {
      cell(0, 1).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      cell(1, 1).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      await fixture.componentInstance.copyAs('where-in');

      // El nulo de la segunda fila sale aparte: dentro del IN no lo encontraría.
      expect(copied).toEqual(["(email IN ('ana@example.com') OR email IS NULL)"]);
    });

    it('ctrl+c copia una sola celda sin encabezado', async () => {
      cell(0, 1).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      await fixture.whenStable();

      cell(0, 1).dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      await fixture.whenStable();

      expect(copied).toEqual(['ana@example.com']);
    });

    it('ctrl+c sobre un bloque lo copia con los nombres arriba', async () => {
      cell(0, 0).dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      cell(1, 0).dispatchEvent(new MouseEvent('mouseenter', { buttons: 1 }));
      await fixture.whenStable();

      cell(1, 0).dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      await fixture.whenStable();

      expect(copied).toEqual(['id\n1\n2']);
    });

    it('el botón derecho fuera de lo marcado se lleva la selección consigo', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      cell(2, 2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      await fixture.whenStable();

      expect(element.querySelector('.copy-menu')).not.toBeNull();
      // Ya no es la columna: es la celda sobre la que se pulsó.
      expect(selectedCount()).toBe(1);
      expect(cell(2, 2).classList.contains('is-selected')).toBe(true);
    });

    it('el menú se cierra al pulsar en cualquier otro sitio', async () => {
      cell(0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      await fixture.whenStable();

      document.dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      expect(element.querySelector('.copy-menu')).toBeNull();
    });

    it('un resultado nuevo llega sin nada seleccionado', async () => {
      header(0).dispatchEvent(new MouseEvent('click'));
      await fixture.whenStable();

      expect(fixture.componentInstance.hasSelection()).toBe(true);

      fixture.componentRef.setInput('resultSet', { ...resultSet, totalRows: 3 });
      await fixture.whenStable();

      expect(fixture.componentInstance.hasSelection()).toBe(false);
    });
  });

  describe('ajustar el ancho de las columnas', () => {
    /** El asa que hay en el borde derecho de cada cabecera. */
    function handle(column: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell__resize')[column];
    }

    /** Los anchos que la rejilla está aplicando ahora mismo. */
    function template(): string {
      return element.querySelector<HTMLElement>('.head')!.style.gridTemplateColumns;
    }

    /** Arrastra el asa de una columna los píxeles indicados. */
    async function arrastrar(column: number, pixeles: number): Promise<void> {
      handle(column).dispatchEvent(new MouseEvent('mousedown', { clientX: 200, bubbles: true }));
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 200 + pixeles }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      await fixture.whenStable();
    }

    it('arrastrar el borde cambia el ancho de esa columna', async () => {
      expect(template()).toBe('44px 80px 200px minmax(84px, 1fr)');

      await arrastrar(0, 60);

      // Solo la primera: las demás se quedan como estaban.
      expect(template()).toBe('44px 140px 200px minmax(84px, 1fr)');
    });

    it('arrastrar hacia la izquierda estrecha, pero no por debajo del mínimo', async () => {
      await arrastrar(0, -500);

      // 84 px es el mismo suelo que usa el reparto inicial.
      expect(template()).toBe('44px 84px 200px minmax(84px, 1fr)');
    });

    it('arrastrar el asa no selecciona la columna', async () => {
      await arrastrar(1, 30);

      expect(fixture.componentInstance.hasSelection()).toBe(false);
    });

    it('la última columna deja de estirarse en cuanto se ajusta', async () => {
      await arrastrar(2, 40);

      // Tenía `1fr` para absorber el sobrante; ahora vale lo que se le puso.
      expect(template()).not.toContain('1fr');
    });

    it('el doble clic ajusta la columna a lo que contiene', async () => {
      handle(1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await fixture.whenStable();

      // `ana@example.com` son 15 caracteres de fuente monoespaciada más el aire
      // de la celda: más que el título, así que manda el contenido.
      expect(template()).toBe('44px 80px 134px minmax(84px, 1fr)');
    });

    it('el doble clic sobre una columna estrecha deja sitio al título', async () => {
      // `is_active` es más largo que `true`, así que aquí manda la cabecera.
      handle(2).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await fixture.whenStable();

      const ancho = Number(template().split(' ')[3].replace('px', ''));

      expect(ancho).toBeGreaterThanOrEqual(84);
      expect(ancho).toBeLessThan(140);
    });

    it('el ancho ajustado sobrevive a volver a ejecutar la misma consulta', async () => {
      await arrastrar(0, 60);

      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        rows: [{ number: 1, values: ['9', 'otra@example.com', 'false'] }],
      });
      await fixture.whenStable();

      expect(template()).toBe('44px 140px 200px minmax(84px, 1fr)');
    });

    it('se olvida cuando el resultado trae otras columnas', async () => {
      await arrastrar(0, 60);

      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        columns: [{ name: 'otra', dataType: 'text', kind: 'text' as const, width: 120 }],
        rows: [{ number: 1, values: ['x'] }],
      });
      await fixture.whenStable();

      expect(template()).toBe('44px minmax(120px, 1fr)');
    });
  });
  /**
   * Sin esto, la cuadrícula es un montón de divs con aspecto de tabla: se ve
   * bien y no se puede usar de ninguna otra forma.
   */
  describe('se anuncia como tabla y se maneja sin ratón', () => {
    function head(column: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell--head')[column];
    }

    function handle(column: number): HTMLElement {
      return element.querySelectorAll<HTMLElement>('.cell__resize')[column];
    }

    it('el contenedor dice que es una cuadrícula y cuánto mide', () => {
      const grid = element.querySelector<HTMLElement>('.body');

      expect(grid?.getAttribute('role')).toBe('grid');
      // La cabecera cuenta como fila, y la columna del número como columna.
      expect(grid?.getAttribute('aria-rowcount')).toBe('4');
      expect(grid?.getAttribute('aria-colcount')).toBe('4');
    });

    /**
     * El total es el de verdad, no el de lo pintado: con noventa mil filas por
     * traer, decir «500 de 500» es mentir a quien no puede mirar la pantalla.
     */
    it('cuenta las filas que aún no se han pintado', async () => {
      fixture.componentRef.setInput('resultSet', {
        ...resultSet,
        rows: Array.from({ length: 700 }, (_, i) => ({
          number: i + 1,
          values: [String(i), null, 'true'],
        })),
      });
      await fixture.whenStable();

      expect(element.querySelectorAll('.row').length).toBeLessThan(700);
      expect(element.querySelector('.body')?.getAttribute('aria-rowcount')).toBe('701');
    });

    it('cada celda dice en qué fila y en qué columna está', () => {
      const row = element.querySelectorAll<HTMLElement>('.row')[1];
      const cell = row.querySelectorAll<HTMLElement>('.cell--value')[2];

      expect(row.getAttribute('aria-rowindex')).toBe('3');
      expect(cell.getAttribute('role')).toBe('gridcell');
      expect(cell.getAttribute('aria-colindex')).toBe('4');
    });

    it('Intro en una cabecera selecciona la columna entera', async () => {
      head(1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await fixture.whenStable();

      expect(element.querySelectorAll('.cell--value.is-selected').length).toBe(3);
    });

    /**
     * Ajustar una columna era lo único que exigía arrastrar el ratón: quien no
     * puede hacerlo se quedaba con los anchos que le tocaran.
     */
    it('las flechas sobre el asa ensanchan y estrechan la columna', async () => {
      handle(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await fixture.whenStable();

      expect(element.querySelector<HTMLElement>('.head')?.style.gridTemplateColumns).toBe(
        '44px 96px 200px minmax(84px, 1fr)',
      );

      handle(0).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }),
      );
      await fixture.whenStable();

      // 96 menos los 64 del paso largo, con el suelo de 84 px por delante.
      expect(element.querySelector<HTMLElement>('.head')?.style.gridTemplateColumns).toBe(
        '44px 84px 200px minmax(84px, 1fr)',
      );
    });

    it('el asa dice cuánto mide ahora la columna', () => {
      expect(handle(1).getAttribute('aria-valuenow')).toBe('200');
      expect(handle(1).getAttribute('aria-valuemin')).toBe('84');
    });
  });
});
