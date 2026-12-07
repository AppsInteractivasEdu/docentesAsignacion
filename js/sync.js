/*
 * Sincronización de las decisiones y del historial con Firestore (proyecto `perfiles-de-programas`).
 *
 * Las decisiones manuales (docente elegido, «por designar», homologaciones, aprobaciones) viven en la
 * colección `asignacionDecisiones` (un documento por curso o grupo) y el registro de cambios en
 * `asignacionHistorial` (solo se agrega). Así todos los equipos ven lo mismo. Reutiliza la sesión de
 * Firebase que ya abre js/oferta.js; si no hay sesión o la cuenta no tiene permiso, la aplicación sigue
 * funcionando con el almacenamiento del navegador, como antes.
 *
 * Reglas de seguridad: ver `asignacionDecisiones` y `asignacionHistorial` en firestore.rules.
 */
(function (root) {
  'use strict';

  const COL_DEC = 'asignacionDecisiones', COL_HIS = 'asignacionHistorial';
  let remoto = {};            // id -> JSON de lo que hay en Firestore
  let baja = null, conectado = false, primeraRecibida = false, habilitado = false;
  let alCambiar = null, alEstado = null;
  const limpio = o => JSON.parse(JSON.stringify(o));
  // JSON con claves ordenadas: Firestore no conserva el orden de los campos, así que se compara así.
  const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)) ? Object.keys(x).sort().reduce((a, y) => (a[y] = x[y], a), {}) : x);
  const ctx = () => (root.Oferta && root.Oferta.contexto && root.Oferta.contexto()) || null;
  const aMapa = snap => { const m = {}; snap.docs.forEach(d => { const x = d.data(); delete x._en; m[d.id] = x; }); return m; };
  const estado = e => { if (alEstado) alEstado(Object.assign({ conectado, habilitado, remotas: Object.keys(remoto).length }, e || {})); };

  /** Empieza a seguir `asignacionDecisiones` en tiempo real. alCambiar(mapa, esPrimera) se llama con lo que hay en Firestore. */
  function conectar(cb, st) {
    desconectar();
    alCambiar = cb; alEstado = st || null;
    const c = ctx(); if (!c) { estado({ modo: 'sin-sesion' }); return false; }
    baja = c.fs.onSnapshot(c.fs.collection(c.db, COL_DEC), snap => {
      const m = aMapa(snap);
      const propio = snap.metadata.hasPendingWrites;
      remoto = {}; Object.keys(m).forEach(k => { remoto[k] = canon(m[k]); });
      conectado = true;
      const primera = !primeraRecibida; primeraRecibida = true;
      estado({ modo: 'conectado' });
      if (!propio && alCambiar) alCambiar(m, primera);
    }, err => {
      conectado = false;
      estado({ modo: err && err.code === 'permission-denied' ? 'sin-permiso' : 'sin-conexion', error: String(err && err.message || err) });
    });
    return true;
  }
  function desconectar() { if (baja) { try { baja(); } catch (e) { /* ya cerrado */ } baja = null; } conectado = false; primeraRecibida = false; habilitado = false; remoto = {}; }

  /** Permite (o no) escribir en Firestore. Se activa al adoptar lo remoto o al subir las decisiones locales. */
  function habilitar(v) { habilitado = !!v; estado(); }

  /** Sube a Firestore solo lo que cambió respecto de lo último recibido (altas, cambios y bajas). */
  async function empujar(overrides) {
    const c = ctx();
    if (!c || !conectado || !habilitado) return false;
    const nuevo = {}; Object.keys(overrides || {}).forEach(k => { nuevo[k] = limpio(overrides[k]); });
    const ops = [];
    Object.keys(nuevo).forEach(k => { if (remoto[k] !== canon(nuevo[k])) ops.push(['set', k]); });
    Object.keys(remoto).forEach(k => { if (!(k in nuevo)) ops.push(['del', k]); });
    for (let i = 0; i < ops.length; i += 400) {
      const lote = c.fs.writeBatch(c.db);
      ops.slice(i, i + 400).forEach(([t, k]) => {
        const ref = c.fs.doc(c.db, COL_DEC, k);
        if (t === 'set') lote.set(ref, Object.assign({}, nuevo[k], { _en: c.fs.serverTimestamp() })); else lote.delete(ref);
      });
      await lote.commit();
    }
    ops.forEach(([t, k]) => { if (t === 'set') remoto[k] = canon(nuevo[k]); else delete remoto[k]; });
    return ops.length;
  }

  /** Agrega una entrada al historial compartido (no bloquea ni falla si no hay conexión). */
  async function agregarHistorial(ev) {
    const c = ctx();
    if (!c || !conectado || !habilitado) return false;
    try { await c.fs.addDoc(c.fs.collection(c.db, COL_HIS), Object.assign(limpio(ev), { _en: c.fs.serverTimestamp() })); return true; }
    catch (e) { console.warn('Historial compartido: no se pudo guardar.', e); return false; }
  }

  /** Lee las últimas entradas del historial compartido (más recientes primero). */
  async function leerHistorial(n) {
    const c = ctx(); if (!c) return [];
    try {
      const q = c.fs.query(c.fs.collection(c.db, COL_HIS), c.fs.orderBy('fecha', 'desc'), c.fs.limit(n || 300));
      const s = await c.fs.getDocs(q);
      return s.docs.map(d => { const x = d.data(); delete x._en; return x; });
    } catch (e) { console.warn('Historial compartido: no se pudo leer.', e); return []; }
  }

  root.Sync = { conectar, desconectar, habilitar, empujar, agregarHistorial, leerHistorial, activo: () => conectado && habilitado, conectado: () => conectado, COL_DEC, COL_HIS };
})(typeof self !== 'undefined' ? self : this);
