import { TestBed } from '@angular/core/testing';

import { AiErrorAttachment } from '../../../shared/models/ai';
import { AiExecutionErrorEditor } from './ai-execution-error';

describe('AiExecutionErrorEditor', () => {
  function render(code?: string): HTMLElement {
    const fixture = TestBed.createComponent(AiExecutionErrorEditor);
    fixture.componentRef.setInput('attachment', {
      source: { connectionName: 'Ventas', database: 'ventas' },
      error: {
        executionId: 'e1',
        occurredAtUtc: '2026-12-03T10:00:00Z',
        sql: 'SELECT *\nFROM usuarioz\n',
        message: 'no existe la relación «usuarioz»',
        code,
      },
    } as unknown as AiErrorAttachment);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('resume en el título qué saldrá del equipo y de dónde', () => {
    const sends = render('42P01').querySelector('summary .sends')!.textContent!;

    expect(sends).toContain('el SQL (2 líneas)');
    expect(sends).toContain('con el código 42P01');
    expect(sends).toContain('Ventas · ventas');
  });

  it('sin código no deja un hueco en la frase', () => {
    const sends = render().querySelector('summary .sends')!.textContent!;

    expect(sends).toContain('y el diagnóstico de Ventas');
  });
});
