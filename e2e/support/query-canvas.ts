import { expect, type Locator, type Page } from '@playwright/test';

/** Comprueba el cambio de referencia con tres tablas, también en sentido inverso. */
export async function comprobarTresTablas(page: Page, builder: Locator, tabla: string) {
  await builder.getByRole('button', { name: 'Lienzo', exact: true }).click();
  const canvas = builder.locator('app-query-canvas');
  const add = builder.getByRole('combobox', { name: 'Añadir una tabla al lienzo' });
  const value = await add.locator('option').filter({ hasText: tabla }).first().getAttribute('value');
  await add.selectOption(value!);
  await add.selectOption(value!);
  await expect(canvas.locator('.box')).toHaveCount(3);
  const sql = builder.locator('textarea.sql');
  const thirdJoin = canvas.locator('.wire-label').nth(1);
  await thirdJoin.click();
  const editor = canvas.getByRole('group', { name: 'Editar unión', exact: true });
  const source = editor.getByRole('combobox', { name: 'Tabla de origen', exact: true });
  await expect(source.locator('option')).toHaveCount(2);
  await source.selectOption('join:1');
  await editor.getByRole('button', { name: 'Aplicar unión' }).click();
  await expect(sql).toHaveValue(/ON ["\[]t1["\]]\.[^\r\n]+ = ["\[]t2["\]]\./);
  await thirdJoin.click();
  await source.selectOption('base');
  await editor.getByRole('button', { name: 'Aplicar unión' }).click();
  await expect(sql).toHaveValue(/ON ["\[]t0["\]]\.[^\r\n]+ = ["\[]t2["\]]\./);

  // Empezar en la última tabla también debe actualizar su unión con la segunda.
  const from = canvas.locator('[data-box="join:2"] .row__name').first();
  const to = canvas.locator('[data-box="join:1"][data-column]').first();
  await from.scrollIntoViewIfNeeded();
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  await page.mouse.move(start.x + 8, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 30, end.y + end.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(sql).toHaveValue(/ON ["\[]t1["\]]\.[^\r\n]+ = ["\[]t2["\]]\./);
  await expect(builder.locator('.shelves.is-dragging')).toHaveCount(0);
  await thirdJoin.click();
  await expect(source).toHaveValue('join:1');
  return editor;
}
