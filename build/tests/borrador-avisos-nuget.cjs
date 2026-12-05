// Sin red: un fetch de mentira sirve el .nupkg y los textos del commit.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { test } = require('node:test');
const { leerZip, leerNuspec, gitBlob, versionesSinFicha, prepararFicha, aplicar, resumenMarkdown } = require('../scripts/borrador-avisos-nuget.cjs');

const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const COMMIT_VIEJO = 'a'.repeat(40);
const COMMIT_NUEVO = 'b'.repeat(40);
const LICENCIA = Buffer.from('MIT License\nCopyright de prueba.\n');
const AVISOS = Buffer.from('Avisos de terceros de prueba.\n');

// ZIP mínimo: una entrada guardada y otra comprimida, como los .nupkg reales.
function zip(archivos) {
  const locales = [];
  const centrales = [];
  let desplazamiento = 0;
  for (const [i, [nombre, datos]] of Object.entries(archivos).entries()) {
    const metodo = i % 2 ? 8 : 0;
    const cuerpo = metodo ? zlib.deflateRawSync(datos) : datos;
    const n = Buffer.from(nombre);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(cuerpo.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(metodo, 10);
    central.writeUInt32LE(cuerpo.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    locales.push(local, n, cuerpo);
    centrales.push(central, n);
    desplazamiento += 30 + n.length + cuerpo.length;
  }
  const directorio = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(archivos).length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, directorio, fin]);
}

const nuspec = (licencia = 'MIT', commit = COMMIT_NUEVO) => Buffer.from(
  `<?xml version="1.0"?><package><metadata><id>Ejemplo</id><license type="expression">${licencia}</license>` +
  `<repository type="git" url="https://github.com/org/ejemplo.git" commit="${commit}" /></metadata></package>`);

function indice() {
  return {
    esquema: 1,
    alcance: 'Catálogo de avisos por versión: 1 fichas.',
    paquetes: [{
      componente: 'Ejemplo', version: '1.0.0', licenciaDeclarada: 'MIT', procedencia: 'x',
      repositorio: 'https://github.com/org/ejemplo', commit: COMMIT_VIEJO, etiqueta: null, evidenciaDll: null,
      documentos: [
        { archivo: 'fuentes/ejemplo/LICENSE', sha256: sha256(LICENCIA), origen: 'LICENSE', url: `https://github.com/org/ejemplo/blob/${COMMIT_VIEJO}/LICENSE`, gitBlob: gitBlob(LICENCIA) },
        { archivo: 'fuentes/ejemplo/THIRD-PARTY-NOTICES.TXT', sha256: sha256(AVISOS), origen: 'THIRD-PARTY-NOTICES.TXT', url: 'https://www.nuget.org/packages/Ejemplo/1.0.0', gitBlob: null },
      ],
      estado: 'TEXTOS RECOPILADOS; REVISION PENDIENTE',
    }],
  };
}

function servidor({ licencia = LICENCIA, nuspecBytes = nuspec() } = {}) {
  const nupkg = zip({ 'Ejemplo.nuspec': nuspecBytes, 'THIRD-PARTY-NOTICES.TXT': AVISOS });
  const rutas = {
    'https://api.nuget.org/v3-flatcontainer/ejemplo/1.0.1/ejemplo.1.0.1.nupkg': nupkg,
    [`https://raw.githubusercontent.com/org/ejemplo/${COMMIT_NUEVO}/LICENSE`]: licencia,
  };
  return async url => (rutas[url]
    ? { ok: true, status: 200, arrayBuffer: async () => rutas[url] }
    : { ok: false, status: 404 });
}

test('lee entradas guardadas y comprimidas de un .nupkg', () => {
  const z = leerZip(zip({ 'a.txt': Buffer.from('uno'), 'b.txt': Buffer.from('dos dos dos') }));
  assert.deepEqual(z.nombres, ['a.txt', 'b.txt']);
  assert.equal(z.leer('a.txt').toString(), 'uno');
  assert.equal(z.leer('b.txt').toString(), 'dos dos dos');
  assert.equal(z.leer('c.txt'), null);
});

test('saca del nuspec el repositorio, el commit y la licencia', () => {
  assert.deepEqual(leerNuspec(nuspec().toString()), { repositorio: 'https://github.com/org/ejemplo', commit: COMMIT_NUEVO, licencia: 'MIT' });
});

test('solo pide ficha para paquetes y runtimes sin ella', () => {
  const deps = { libraries: { 'Ejemplo/1.0.0': { type: 'package' }, 'Ejemplo/1.0.1': { type: 'package' }, 'runtimepack.Runtime/2.0.0': { type: 'runtimepack' }, 'Druse/1.0.0': { type: 'project' } } };
  assert.deepEqual(versionesSinFicha(indice(), deps), ['Ejemplo/1.0.1', 'Runtime/2.0.0']);
});

test('un parche con los mismos textos queda listo para aplicar', async () => {
  const r = await prepararFicha('Ejemplo/1.0.1', indice(), servidor());
  assert.deepEqual(r.problemas, []);
  assert.equal(r.ficha.commit, COMMIT_NUEVO);
  assert.deepEqual(r.ficha.documentos.map(d => d.archivo), ['fuentes/ejemplo/LICENSE', 'fuentes/ejemplo/THIRD-PARTY-NOTICES.TXT']);
  assert.equal(r.ficha.documentos[0].url, `https://github.com/org/ejemplo/blob/${COMMIT_NUEVO}/LICENSE`);
  assert.equal(r.ficha.documentos[0].gitBlob, gitBlob(LICENCIA));
  assert.equal(r.ficha.documentos[1].url, 'https://www.nuget.org/packages/Ejemplo/1.0.1');
});

test('un texto cambiado, otra licencia o un nuspec sin commit piden revisión', async () => {
  const cambiado = await prepararFicha('Ejemplo/1.0.1', indice(), servidor({ licencia: Buffer.from('Otra licencia\n') }));
  assert.match(cambiado.problemas.join(), /LICENSE cambió/);
  assert.equal(cambiado.textosNuevos.length, 1);

  const otraLicencia = await prepararFicha('Ejemplo/1.0.1', indice(), servidor({ nuspecBytes: nuspec('GPL-3.0') }));
  assert.match(otraLicencia.problemas.join(), /MIT → GPL-3.0/);

  const sinCommit = await prepararFicha('Ejemplo/1.0.1', indice(), servidor({ nuspecBytes: nuspec('MIT', '') }));
  assert.match(sinCommit.problemas.join(), /no declara commit/);
});

test('aplicar añade solo las fichas sin problemas y deja constancia', async () => {
  const i = indice();
  const lista = { clave: 'Ejemplo/1.0.1', ...(await prepararFicha('Ejemplo/1.0.1', i, servidor())) };
  const pendiente = { clave: 'Otro/1.0.0', ficha: null, problemas: ['a mano'], textosNuevos: [] };
  assert.equal(aplicar(i, [lista, pendiente], 'f'.repeat(64), '2026-12-05'), 1);
  assert.equal(i.paquetes.length, 2);
  assert.equal(i.alcance, 'Catálogo de avisos por versión: 2 fichas.');
  assert.deepEqual(i.actualizaciones.at(-1).paquetes, ['Ejemplo/1.0.1']);
  assert.match(resumenMarkdown([lista, pendiente]), /Otro\/1\.0\.0[\s\S]*a mano/);
});
