// Borrador de las fichas de avisos NuGet que le faltan a la API de Comunidad.
//
// Por qué existe: casi la mitad de los fallos de CI entre octubre y diciembre de
// 2026 fueron PR de Dependabot que subían un parche y Comunidad los rechazaba con
// «Faltan avisos de la versión exacta …». La guarda es correcta —cada versión
// exacta necesita su ficha—, pero la ficha se hacía a mano repitiendo siempre
// lo mismo: bajar el .nupkg, leer el commit del nuspec, sacar los textos de ese
// commit, calcular hashes y comprobar que coinciden con los que ya se revisaron.
//
// Este guion hace ese trabajo mecánico y nada más:
//
//   node build/scripts/borrador-avisos-nuget.cjs --deps <Druse.Host.LocalApi.deps.json>
//        [--salida artifacts/borrador-avisos] [--aplicar]
//
// Sin --aplicar solo escribe `borrador.json` y `resumen.md` en --salida. Con
// --aplicar añade al índice las fichas cuyos textos coinciden byte a byte con
// textos ya conservados en `fuentes/`, que es el caso de casi todos los parches.
// Una ficha con un texto nuevo, otro repositorio, otra licencia declarada o una
// procedencia que no sea un commit queda fuera: eso sí necesita una persona.
//
// Nunca hace commit ni decide sobre la redistribución: la ficha nace con el
// mismo estado «REVISION PENDIENTE» que las demás.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const RAIZ = path.resolve(__dirname, '..', '..');
const INDICE = path.join(RAIZ, 'docs', 'terceros', 'comunidad', 'indice.json');
const ESTADO = 'TEXTOS RECOPILADOS; REVISION PENDIENTE';
const BLOB_GITHUB = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([0-9a-f]{40})\/(.+)$/;
const PAGINA_NUGET = 'https://www.nuget.org/packages/';

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// El identificador de blob de Git: así se comprueba que los bytes son los del commit.
function gitBlob(bytes) {
  return crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])).digest('hex');
}

// Lector mínimo de ZIP (un .nupkg lo es). Solo necesita listar y extraer, y así
// el guion no depende de paquetes de npm ni de herramientas del sistema.
function leerZip(buffer) {
  let fin = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('El .nupkg no es un ZIP válido.');
  const total = buffer.readUInt16LE(fin + 10);
  let p = buffer.readUInt32LE(fin + 16);
  const entradas = new Map();
  for (let n = 0; n < total; n++) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error('Directorio del ZIP dañado.');
    const metodo = buffer.readUInt16LE(p + 10);
    const comprimido = buffer.readUInt32LE(p + 20);
    const largoNombre = buffer.readUInt16LE(p + 28);
    const largoExtra = buffer.readUInt16LE(p + 30);
    const largoComentario = buffer.readUInt16LE(p + 32);
    const local = buffer.readUInt32LE(p + 42);
    const nombre = buffer.toString('utf8', p + 46, p + 46 + largoNombre);
    entradas.set(nombre, { metodo, comprimido, local });
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return {
    nombres: [...entradas.keys()],
    leer(nombre) {
      const e = entradas.get(nombre);
      if (!e) return null;
      const inicio = e.local + 30 + buffer.readUInt16LE(e.local + 26) + buffer.readUInt16LE(e.local + 28);
      const datos = buffer.subarray(inicio, inicio + e.comprimido);
      if (e.metodo === 0) return Buffer.from(datos);
      if (e.metodo === 8) return zlib.inflateRawSync(datos);
      throw new Error(`Compresión ${e.metodo} no admitida en ${nombre}.`);
    },
  };
}

function leerNuspec(texto) {
  const repo = /<repository\b([^>]*)\/?>/i.exec(texto)?.[1] ?? '';
  const atributo = nombre => new RegExp(`\\b${nombre}="([^"]*)"`, 'i').exec(repo)?.[1] ?? null;
  const licencia = /<license\b[^>]*type="expression"[^>]*>([^<]+)<\/license>/i.exec(texto)?.[1]?.trim() ?? null;
  return { repositorio: atributo('url')?.replace(/\.git$/, '') ?? null, commit: atributo('commit'), licencia };
}

// Las claves del .deps.json que deben tener ficha, igual que avisos-nuget-comunidad.ps1.
function versionesDelGrafo(deps) {
  return Object.entries(deps.libraries ?? {})
    .filter(([, l]) => l.type === 'package' || l.type === 'runtimepack')
    .map(([clave]) => clave.replace(/^runtimepack\./, ''))
    .sort();
}

function versionesSinFicha(indice, deps) {
  const conFicha = new Set(indice.paquetes.map(p => `${p.componente}/${p.version}`));
  return versionesDelGrafo(deps).filter(clave => !conFicha.has(clave));
}

async function descargar(url, obtener) {
  const respuesta = await obtener(url);
  if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status} en ${url}`);
  return Buffer.from(await respuesta.arrayBuffer());
}

// Prepara la ficha de una versión a partir de la anterior del mismo componente.
// Devuelve { ficha, problemas, textosNuevos }; sin problemas, se puede aplicar.
async function prepararFicha(clave, indice, obtener) {
  const corte = clave.lastIndexOf('/');
  const componente = clave.slice(0, corte);
  const version = clave.slice(corte + 1);
  const problemas = [];
  const textosNuevos = [];
  const anterior = [...indice.paquetes].reverse().find(p => p.componente === componente);

  const id = componente.toLowerCase();
  const nupkgUrl = `https://api.nuget.org/v3-flatcontainer/${id}/${version.toLowerCase()}/${id}.${version.toLowerCase()}.nupkg`;
  const nupkg = await descargar(nupkgUrl, obtener);
  const zip = leerZip(nupkg);
  const nombreNuspec = zip.nombres.find(n => !n.includes('/') && n.toLowerCase().endsWith('.nuspec'));
  if (!nombreNuspec) throw new Error(`El paquete ${clave} no trae nuspec.`);
  const nuspecBytes = zip.leer(nombreNuspec);
  const nuspec = leerNuspec(nuspecBytes.toString('utf8'));

  const ficha = {
    componente,
    version,
    licenciaDeclarada: nuspec.licencia ?? anterior?.licenciaDeclarada ?? null,
    // La redacción de las fichas revisadas a mano desde octubre; algunas más
    // antiguas usaban otra, que no conviene heredar.
    procedencia: nuspec.commit
      ? 'Nuspec y archivo nupkg de la versión exacta; textos del commit declarado por nuspec.'
      : 'Nuspec y archivo nupkg de la versión exacta.',
    repositorio: nuspec.repositorio ?? anterior?.repositorio ?? null,
    commit: nuspec.commit,
    etiqueta: null,
    nuspecSha256: sha256(nuspecBytes),
    nupkgSha256: sha256(nupkg),
    nupkgUrl,
    evidenciaDll: null,
    documentos: [],
    estado: ESTADO,
  };

  if (!anterior) {
    problemas.push('No hay ficha anterior de este componente: hay que recopilar sus textos a mano.');
    for (const nombre of zip.nombres.filter(n => /licen[cs]e|notice/i.test(n))) {
      textosNuevos.push({ origen: nombre, bytes: zip.leer(nombre) });
    }
    return { ficha, problemas, textosNuevos };
  }
  if (anterior.etiqueta) problemas.push(`La ficha anterior se basa en la etiqueta ${anterior.etiqueta}, no en un commit.`);
  if (anterior.evidenciaDll) problemas.push('La ficha anterior necesitó evidencia de la DLL; hay que repetirla.');
  if (nuspec.licencia && anterior.licenciaDeclarada && nuspec.licencia !== anterior.licenciaDeclarada) {
    problemas.push(`La licencia declarada cambia: ${anterior.licenciaDeclarada} → ${nuspec.licencia}.`);
  }
  if (anterior.repositorio && ficha.repositorio && anterior.repositorio !== ficha.repositorio) {
    problemas.push(`El repositorio cambia: ${anterior.repositorio} → ${ficha.repositorio}.`);
  }

  const conocidos = new Map();
  for (const p of indice.paquetes) for (const d of p.documentos ?? []) conocidos.set(d.sha256, d.archivo);

  for (const doc of anterior.documentos ?? []) {
    let bytes = null;
    let url = doc.url;
    let blob = null;
    const enGithub = BLOB_GITHUB.exec(doc.url ?? '');
    if (enGithub) {
      const [, dueno, repo, , ruta] = enGithub;
      if (!nuspec.commit) {
        problemas.push(`El nuspec no declara commit; no se puede obtener ${ruta}.`);
        continue;
      }
      if (ficha.repositorio !== `https://github.com/${dueno}/${repo}`) {
        problemas.push(`${ruta} venía de ${dueno}/${repo}, que no es el repositorio del nuspec.`);
        continue;
      }
      url = `https://github.com/${dueno}/${repo}/blob/${nuspec.commit}/${ruta}`;
      try {
        bytes = await descargar(`https://raw.githubusercontent.com/${dueno}/${repo}/${nuspec.commit}/${ruta}`, obtener);
      } catch (error) {
        problemas.push(`No se pudo obtener ${ruta} del commit ${nuspec.commit}: ${error.message}`);
        continue;
      }
      blob = gitBlob(bytes);
    } else if ((doc.url ?? '').startsWith(PAGINA_NUGET)) {
      const nombre = zip.nombres.find(n => n.toLowerCase() === String(doc.origen).toLowerCase());
      if (!nombre) {
        problemas.push(`El paquete nuevo ya no trae ${doc.origen}.`);
        continue;
      }
      bytes = zip.leer(nombre);
      url = `${PAGINA_NUGET}${componente}/${version}`;
    } else {
      problemas.push(`Procedencia que no se sabe repetir sola: ${doc.url}`);
      continue;
    }

    const hash = sha256(bytes);
    const archivo = conocidos.get(hash);
    if (!archivo) {
      problemas.push(`${doc.origen} cambió respecto a los textos conservados: hay que revisarlo.`);
      textosNuevos.push({ origen: doc.origen, bytes });
      continue;
    }
    ficha.documentos.push({ archivo, sha256: hash, origen: doc.origen, url, gitBlob: blob });
  }
  if (!ficha.documentos.length && !problemas.length) problemas.push('La ficha quedó sin documentos.');
  return { ficha, problemas, textosNuevos };
}

function resumenMarkdown(resultados) {
  const lineas = ['## Borrador de avisos NuGet de Comunidad', ''];
  if (!resultados.length) {
    lineas.push('No falta ninguna ficha: todas las versiones del grafo tienen sus avisos.');
    return lineas.join('\n') + '\n';
  }
  const listas = resultados.filter(r => !r.problemas.length);
  const manuales = resultados.filter(r => r.problemas.length);
  if (listas.length) {
    lineas.push('Estas fichas reutilizan textos ya conservados, byte a byte, y se pueden añadir con:', '');
    lineas.push('```powershell', 'node build/scripts/borrador-avisos-nuget.cjs --deps shells/desktop-tauri/api/Druse.Host.LocalApi.deps.json --aplicar', '```', '');
    for (const r of listas) lineas.push(`- \`${r.clave}\` (commit \`${r.ficha.commit ?? '—'}\`)`);
    lineas.push('');
  }
  if (manuales.length) {
    lineas.push('Estas necesitan revisión a mano:', '');
    for (const r of manuales) {
      lineas.push(`- \`${r.clave}\``);
      for (const p of r.problemas) lineas.push(`  - ${p}`);
    }
    lineas.push('');
  }
  lineas.push('Después hay que anotar la actualización en `docs/terceros/comunidad/README.md` y en `docs/revisiones/`, como en las anteriores.');
  return lineas.join('\n') + '\n';
}

function aplicar(indice, resultados, depsHash, fecha) {
  const listas = resultados.filter(r => !r.problemas.length);
  if (!listas.length) return 0;
  indice.paquetes.push(...listas.map(r => r.ficha));
  indice.generado = fecha;
  indice.depsSha256 = depsHash;
  indice.alcance = String(indice.alcance).replace(/\d+ fichas/, `${indice.paquetes.length} fichas`);
  indice.actualizaciones = [...(indice.actualizaciones ?? []), {
    fecha,
    paquetes: listas.map(r => r.clave),
    depsSha256: depsHash,
    alcance: 'Fichas preparadas por borrador-avisos-nuget.cjs: textos idénticos a los ya conservados, del commit declarado por cada nuspec. Revisión pendiente.',
  }];
  return listas.length;
}

function argumentos(argv) {
  const opciones = { deps: null, salida: path.join(RAIZ, 'artifacts', 'borrador-avisos'), aplicar: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--deps') opciones.deps = path.resolve(argv[++i]);
    else if (argv[i] === '--salida') opciones.salida = path.resolve(argv[++i]);
    else if (argv[i] === '--aplicar') opciones.aplicar = true;
    else throw new Error(`Argumento desconocido: ${argv[i]}`);
  }
  if (!opciones.deps) throw new Error('Falta --deps con el Druse.Host.LocalApi.deps.json de la API de Comunidad.');
  return opciones;
}

async function principal(argv, obtener = fetch) {
  const opciones = argumentos(argv);
  const depsBytes = fs.readFileSync(opciones.deps);
  const indice = JSON.parse(fs.readFileSync(INDICE, 'utf8'));
  const resultados = [];
  for (const clave of versionesSinFicha(indice, JSON.parse(depsBytes.toString('utf8')))) {
    try {
      resultados.push({ clave, ...(await prepararFicha(clave, indice, obtener)) });
    } catch (error) {
      resultados.push({ clave, ficha: null, problemas: [error.message], textosNuevos: [] });
    }
  }

  fs.mkdirSync(opciones.salida, { recursive: true });
  for (const r of resultados) {
    for (const t of r.textosNuevos) {
      const destino = path.join(opciones.salida, 'textos-nuevos', r.clave.replace('/', '-'), path.basename(t.origen));
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, t.bytes);
    }
  }
  const borrador = resultados.map(({ clave, ficha, problemas }) => ({ clave, aplicable: !problemas.length, problemas, ficha }));
  fs.writeFileSync(path.join(opciones.salida, 'borrador.json'), JSON.stringify(borrador, null, 2) + '\n');
  const resumen = resumenMarkdown(resultados);
  fs.writeFileSync(path.join(opciones.salida, 'resumen.md'), resumen);
  process.stdout.write(resumen);

  if (opciones.aplicar) {
    const fecha = new Date().toISOString().slice(0, 10);
    const n = aplicar(indice, resultados, sha256(depsBytes), fecha);
    if (n) fs.writeFileSync(INDICE, JSON.stringify(indice, null, 2) + '\n');
    process.stdout.write(`\nFichas añadidas al índice: ${n}.\n`);
  }
  return resultados;
}

module.exports = { leerZip, leerNuspec, gitBlob, versionesSinFicha, prepararFicha, resumenMarkdown, aplicar, principal };

if (require.main === module) {
  principal(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
