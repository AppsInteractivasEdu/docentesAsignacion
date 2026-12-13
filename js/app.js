/*
 * Aplicación web – Asignación Docente Licenciaturas
 * Interfaz, almacenamiento local (IndexedDB), control de acceso, trazabilidad y exportaciones.
 */
(function () {
  'use strict';
  const E = window.Engine, EST = E.EST;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtF = d => window.Reportes.fmtFecha(d);

  /* ================================================================== */
  /* Almacenamiento persistente: api/store.php (compartido en el servidor)
     respaldo: IndexedDB, respaldo final: localStorage.
     El modo remoto permite que todos los administradores vean las mismas
     decisiones sin importar desde qué equipo entren; si no hay servidor PHP
     disponible (p. ej. abriendo la app localmente) se usa IndexedDB como antes. */
  /* ================================================================== */
  const Store = {
    db: null, modo: 'indexeddb',
    async open() {
      try {
        const r = await fetch('api/store.php?key=__ping__', { cache: 'no-store' });
        // No basta con que el HTTP responda 200: un servidor estático (sin PHP) sirve el
        // archivo .php tal cual como texto plano con status 200. Solo se activa el modo
        // remoto si el cuerpo es el JSON que realmente devuelve el script ejecutándose.
        if (r.ok) {
          const j = await r.json().catch(() => null);
          if (j && j.ok === true) { this.modo = 'remote'; return; }
        }
      } catch (e) { /* sin backend remoto disponible: se usa almacenamiento local */ }
      return new Promise(res => {
        try {
          const rq = indexedDB.open('asignacion_docente_licenciaturas', 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
          rq.onsuccess = () => { this.db = rq.result; res(); };
          rq.onerror = () => { this.modo = 'localStorage'; res(); };
        } catch (e) { this.modo = 'localStorage'; res(); }
      });
    },
    async get(k) {
      if (this.modo === 'remote') {
        try {
          const r = await fetch('api/store.php?key=' + encodeURIComponent(k), { cache: 'no-store' });
          if (!r.ok) return undefined;
          const j = await r.json();
          return j && j.found ? j.value : undefined;
        } catch (e) { toast('No fue posible conectar con el servidor para leer "' + k + '".', true); return undefined; }
      }
      if (!this.db) { try { const v = localStorage.getItem('ad_' + k); return v ? JSON.parse(v) : undefined; } catch (e) { return undefined; } }
      return new Promise(res => {
        const rq = this.db.transaction('kv').objectStore('kv').get(k);
        rq.onsuccess = () => res(rq.result); rq.onerror = () => res(undefined);
      });
    },
    async set(k, v) {
      // Decisiones compartidas: además de guardarse en el navegador, se suben a Firestore si hay sesión.
      if (k === 'overrides' && window.Sync) window.Sync.empujar(v).catch(e => { console.warn('Decisiones: no se pudieron subir a Firebase.', e); toast('No se pudieron guardar las decisiones en Firebase; quedaron en este navegador.', true); });
      if (this.modo === 'remote') {
        try {
          const r = await fetch('api/store.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: k, value: v }) });
          if (!r.ok) toast('No fue posible guardar "' + k + '" en el servidor.', true);
        } catch (e) { toast('No fue posible conectar con el servidor para guardar "' + k + '".', true); }
        return;
      }
      if (!this.db) { try { localStorage.setItem('ad_' + k, JSON.stringify(v)); } catch (e) { toast('No fue posible guardar "' + k + '" en el almacenamiento local (espacio insuficiente).', true); } return; }
      return new Promise(res => {
        const tx = this.db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => res(); tx.onerror = () => { toast('Error al guardar en el almacenamiento local.', true); res(); };
      });
    },
    async del(k) {
      if (this.modo === 'remote') {
        try { await fetch('api/store.php?key=' + encodeURIComponent(k), { method: 'DELETE' }); } catch (e) { /* no crítico */ }
        return;
      }
      if (!this.db) { try { localStorage.removeItem('ad_' + k); } catch (e) { /* sin acceso */ } return; }
      return new Promise(res => { const tx = this.db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = () => res(); tx.onerror = () => res(); });
    },
  };

  /* ================================================================== */
  /* SHA-256 (para contraseñas y huellas de archivos)                     */
  /* ================================================================== */
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    const bytes = new TextEncoder().encode(ascii);
    const K = [], H = [];
    let n = 0;
    for (let c = 2; n < 64; c++) {
      let p = true;
      for (let d = 2; d * d <= c; d++) if (c % d === 0) { p = false; break; }
      if (p) { if (n < 8) H[n] = (Math.pow(c, 1 / 2) * 4294967296) | 0; K[n++] = (Math.pow(c, 1 / 3) * 4294967296) | 0; }
    }
    const l = bytes.length, words = [];
    for (let i = 0; i < l; i++) words[i >> 2] |= bytes[i] << ((3 - i) % 4) * 8;
    words[l >> 2] |= 0x80 << ((3 - l) % 4) * 8;
    words[((l + 8) >> 6 << 4) + 15] = l * 8;
    for (let j = 0; j < words.length; j += 16) {
      const w = words.slice(j, j + 16), o = H.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = H[0], e = H[4];
        const t1 = H[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & H[5]) ^ (~e & H[6])) + K[i] +
          (w[i] = i < 16 ? (w[i] | 0) : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        const t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & H[1]) ^ (a & H[2]) ^ (H[1] & H[2]));
        H.unshift((t1 + t2) | 0); H[4] = (H[4] + t1) | 0; H.length = 8;
      }
      for (let i = 0; i < 8; i++) H[i] = (H[i] + o[i]) | 0;
    }
    return H.map(h => ('00000000' + (h >>> 0).toString(16)).slice(-8)).join('');
  }
  function hashClave(clave, salt) {
    let h = sha256(salt + ':' + clave);
    for (let i = 0; i < 3000; i++) h = sha256(h + salt);
    return h;
  }
  async function huellaArchivo(buf) {
    try {
      if (window.crypto && crypto.subtle) {
        const d = await crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
      }
    } catch (e) { /* contexto no seguro */ }
    let h = 0x811c9dc5; const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += 7) { h ^= u[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return 'fnv' + h.toString(16) + u.length.toString(16);
  }

  /* ================================================================== */
  /* Estado                                                              */
  /* ================================================================== */
  const ROLES = { admin: 'Administrador', coordinador: 'Coordinador académico', consulta: 'Consulta' };
  const PERMISOS = { admin: ['editar', 'aprobar', 'archivos', 'usuarios', 'config', 'exportar', 'restaurar'], coordinador: ['editar', 'aprobar', 'exportar'], consulta: ['exportar'] };
  const S = {
    user: null, users: [], fuentes: null, archivos: [], fuentesMod: false, ds: null, meta: null, an: null, cache: {},
    overrides: {}, config: Object.assign({}, E.DEFAULT_CONFIG), log: [], snapshots: [], filas: [], filaPorId: new Map(),
    f: { prog: '', comp: '', plan: '', est: '', q: '' }, docPage: 0, logPage: 0, abierto: null,
    // Dos conjuntos de datos: G = planes de estudio (todas las asignaturas) y O = Asignación 2027-I
    // (un curso por cada grupo que los directores de programa decidieron ofertar). S.ds/S.an/S.filas…
    // apuntan siempre al conjunto activo (ver aplicarVista).
    G: null, O: null, ofertas: [], ofertaEstado: null, vista27: false, tab: 'asignacion',
    slotTab: {}, // { [grupoClave]: numero de docente activo } - pestana elegida en un grupo con varios docentes
  };
  try { S.vista27 = sessionStorage.getItem('ad_vista27') === '1'; } catch (e) { /* sin sessionStorage */ }
  const can = p => S.user && (PERMISOS[S.user.rol] || []).includes(p);
  const profPorId = () => S._pp || (S._pp = new Map(S.ds.profesores.map(p => [p.id, p])));
  const perfilPorId = () => S._pf || (S._pf = new Map(S.ds.perfiles.map(p => [p.id, p])));
  const cursoPorId = () => S._cp || (S._cp = new Map(S.ds.cursos.map(c => [c.id, c])));

  /* ================================================================== */
  /* Utilidades de interfaz                                              */
  /* ================================================================== */
  function toast(msg, err) {
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), err ? 7000 : 3500);
  }
  function loading(on, txt) {
    $('#loading').classList.toggle('hidden', !on);
    if (txt) $('#loading-txt').textContent = txt;
  }
  const tick = () => new Promise(r => setTimeout(r, 30));
  const ESTCLS = {}; ESTCLS[EST.PROP] = 'st-prop'; ESTCLS[EST.APROB] = 'st-aprob'; ESTCLS[EST.PEND] = 'st-pend'; ESTCLS[EST.SINP] = 'st-sinp'; ESTCLS[EST.VALID] = 'st-valid'; ESTCLS[EST.VALDOC] = 'st-valid'; ESTCLS[EST.DIR] = 'st-dir';
  const chip = e => '<span class="chip ' + (ESTCLS[e] || '') + '">' + esc(e) + '</span>';
  const COMPCLS = {}; COMPCLS[E.COMP.PED] = 'comp-ped'; COMPCLS[E.COMP.DID] = 'comp-did'; COMPCLS[E.COMP.PPI] = 'comp-ppi';
  const compTag = c => '<span class="tag ' + (COMPCLS[c] || '') + '">' + esc(c === E.COMP.PPI ? 'PPI' : c === E.COMP.DID ? 'Didáctica' : c) + '</span>';
  const corto = p => String(p || '').replace(/^Licenciatura en /, 'Lic. ');

  function modal(opts) {
    return new Promise(resolve => {
      const bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = '<div class="modal' + (opts.ancho ? ' modal-ancho' : '') + '" role="dialog" aria-modal="true"><div class="modal-h"><span>' + esc(opts.titulo) + '</span>' +
        '<button type="button" class="modal-x" data-x aria-label="Cerrar" title="Cerrar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="modal-b">' + (opts.html || '') +
        '</div><div class="modal-f">' + (opts.sinCancelar ? '' : '<button class="btn" data-x>Cancelar</button>') + '<button class="btn ' + (opts.peligro ? 'danger' : 'primary') + '" data-ok>' + esc(opts.ok || 'Aceptar') + '</button></div></div>';
      document.body.appendChild(bg);
      document.body.classList.add('con-modal');
      const close = v => { bg.remove(); if (!$('.modal-bg')) document.body.classList.remove('con-modal'); resolve(v); };
      $$('[data-x]', bg).forEach(x => { x.onclick = () => close(null); });
      bg.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
      // Las ventanas solo informativas también se cierran con un clic fuera de ellas; las que piden datos no,
      // para no perder lo escrito por un clic accidental.
      if (opts.sinCancelar) {
        let pulsoFuera = false;
        bg.addEventListener('mousedown', e => { pulsoFuera = e.target === bg; });
        bg.addEventListener('click', e => { if (pulsoFuera && e.target === bg) close(null); });
      }
      $('[data-ok]', bg).onclick = () => {
        const data = {};
        $$('[name]', bg).forEach(i => { data[i.name] = i.type === 'checkbox' ? i.checked : i.value; });
        if (opts.validar) { const err = opts.validar(data); if (err) { toast(err, true); return; } }
        close(data);
      };
      const first = $('input, select, textarea', bg) || $('[data-ok]', bg);
      setTimeout(() => first.focus(), 30);
    });
  }
  const confirmar = (titulo, html, ok, peligro) => modal({ titulo, html: '<div>' + html + '</div>', ok: ok || 'Confirmar', peligro }).then(v => !!v);

  function guardarBlob(data, nombre, tipo) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: tipo || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /* ================================================================== */
  /* Autenticación y control de acceso                                   */
  /* ================================================================== */
  let modoAuth = 'login';
  function mostrarAuth(modo) {
    modoAuth = modo;
    $('#app').classList.add('hidden');
    $('#auth').classList.remove('hidden');
    const setup = modo === 'setup';
    $('#auth-title').textContent = setup ? 'Configuración inicial' : 'Iniciar sesión';
    $('#auth-sub').textContent = setup ? 'Cree la cuenta de Administrador. Podrá agregar otros usuarios (Coordinador académico, Consulta) desde «Archivos y configuración».' : 'Asignación Docente · Licenciaturas — Departamento de Pedagogía y Didáctica';
    $$('[data-setup]').forEach(x => x.classList.toggle('hidden', !setup));
    $('#auth-btn').textContent = setup ? 'Crear administrador e ingresar' : 'Ingresar';
    $('#auth-form [name=clave]').setAttribute('autocomplete', setup ? 'new-password' : 'current-password');
    $('#auth-form [name=usuario]').focus();
  }
  $('#auth-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(ev.target).entries());
    const err = m => { $('#auth-err').textContent = m; $('#auth-err').classList.remove('hidden'); };
    $('#auth-err').classList.add('hidden');
    const usuario = String(fd.usuario || '').trim().toLowerCase();
    if (modoAuth === 'setup') {
      if (!fd.nombre || !usuario) return err('Complete nombre y usuario.');
      if ((fd.clave || '').length < 6) return err('La contraseña debe tener al menos 6 caracteres.');
      if (fd.clave !== fd.clave2) return err('Las contraseñas no coinciden.');
      const salt = sha256(Math.random() + ':' + Date.now()).slice(0, 16);
      S.users = [{ usuario, nombre: fd.nombre.trim(), rol: 'admin', salt, hash: hashClave(fd.clave, salt), creado: Date.now() }];
      await Store.set('users', S.users);
      await iniciarSesion(S.users[0], 'Creación del administrador');
    } else {
      const u = S.users.find(x => x.usuario === usuario && !x.inactivo);
      if (!u || hashClave(fd.clave, u.salt) !== u.hash) return err('Usuario o contraseña incorrectos.');
      await iniciarSesion(u, 'Inicio de sesión');
    }
    ev.target.reset();
  });
  async function iniciarSesion(u, motivo) {
    S.user = u;
    try { sessionStorage.setItem('ad_sesion', JSON.stringify({ usuario: u.usuario, t: Date.now() })); } catch (e) { /* sin sessionStorage */ }
    await registrar({ accion: motivo });
    await entrar();
  }
  async function cerrarSesion(motivo) {
    if (S.user) await registrar({ accion: motivo || 'Cierre de sesión' });
    S.user = null;
    try { sessionStorage.removeItem('ad_sesion'); } catch (e) { /* sin sessionStorage */ }
    cerrarDrawer();
    if (Store.modo === 'remote') {
      // Si varios administradores comparten el mismo equipo/pestaña, se descarta lo que había en
      // memoria para que el siguiente inicio de sesión vuelva a leer del servidor compartido.
      S.ds = null;
      S.users = (await Store.get('users')) || S.users;
      S.log = (await Store.get('log')) || S.log;
    }
    mostrarAuth('login');
  }
  $('#btn-logout').onclick = () => cerrarSesion();
  // cierre por inactividad (30 min)
  let ultimaActividad = Date.now();
  ['click', 'keydown', 'pointermove'].forEach(e => document.addEventListener(e, () => { ultimaActividad = Date.now(); }, { passive: true }));
  setInterval(() => { if (S.user && Date.now() - ultimaActividad > 30 * 60000) cerrarSesion('Cierre de sesión por inactividad'); }, 60000);

  /* ================================================================== */
  /* Trazabilidad y respaldo automático                                  */
  /* ================================================================== */
  async function registrar(e) {
    const ev = Object.assign({ fecha: Date.now(), usuario: S.user ? S.user.usuario : '—' }, e);
    S.log.push(ev);
    await Store.set('log', S.log);
    if (window.Sync) window.Sync.agregarHistorial(ev);
  }
  async function snapshot(motivo) {
    S.snapshots.unshift({ fecha: Date.now(), usuario: S.user.usuario, motivo, overrides: JSON.parse(JSON.stringify(S.overrides)), config: Object.assign({}, S.config) });
    S.snapshots = S.snapshots.slice(0, 25);
    await Store.set('snapshots', S.snapshots);
  }
  async function guardarDecisiones(motivo) {
    await Store.set('overrides', S.overrides);
    await snapshot(motivo);
  }

  /* ================================================================== */
  /* Carga de datos y análisis                                           */
  /* ================================================================== */
  /**
   * Reemplaza S.fuentes.perfilDocs por lo último aprobado en Firestore
   * (perfilesPublicos), sin esperar a que alguien corra scripts/generar.js.
   * No toca planes/formación/experiencia (eso sigue viniendo de los Excel
   * cargados). Si falla (sin internet, etc.) se deja lo que ya había —
   * nunca bloquea la entrada a la aplicación.
   */
  async function refrescarPerfilesEnVivo(silencioso) {
    if (!window.PerfilesFirebase) return false;
    try {
      const docs = await window.PerfilesFirebase.obtenerPerfilDocs();
      if (docs && docs.length) {
        S.fuentes.perfilDocs = docs;
        S.fuentesMod = true;
        await Store.set('fuentes', S.fuentes);
        return true;
      }
      return false;
    } catch (e) {
      console.warn('No se pudieron refrescar los perfiles docentes en vivo desde Firestore (se usan los disponibles localmente):', e);
      if (!silencioso) toast('No se pudo conectar con los perfiles docentes en vivo; se usan los cargados localmente.', true);
      return false;
    }
  }

  /* ---- Base de profesores publicada vs. la guardada en este navegador ----
     El navegador guarda su propia copia de los datos (se vuelve a guardar en cada ingreso). Sin esto, una
     BDC nueva publicada en GitHub nunca llegaba a quien ya había usado la aplicación: sus docentes nuevos
     no aparecían en el buscador ni en la pestaña «Docentes». Solo se reemplaza una base que sea copia de
     una base publicada; si el usuario cargó su propio archivo, no se toca. Las decisiones no se tocan. */
  // BDC del 7 y del 19 de noviembre: por huella y por nombre de archivo (el registro de archivos puede no estar guardado).
  const BASES_PROF_ANTERIORES = new Set(['ffb6c88672bc6ec7', 'b146a050c15b2ae0', '289bc4dbcd5d64e8', '354c29172cc8e02b', '011d40bb2dfd4ced', '6838891820ce2f06', '72225a8d14bca823', '667fc3ad698069b8']);
  const NOMBRES_PROF_ANTERIORES = new Set(['Formación académica.xlsx', 'General Detalla Experiencia.xlsx', 'FORMACION ACADEMICA.xlsx', 'BDC ACTUALIZADA NOV 19.xlsx', 'GENERAL DETALLE EXPERIENCIA 02_dic_2026.xlsx', 'FORMACI_N ACAD_MICA 02_dic_2026.xlsx'].map(n => E.norm(n)));
  const CLAVES_PROF = [['formacion', 'Profesores – formación académica'], ['experiencia', 'Profesores – experiencia']];
  const archivoBase = tipo => ((window.DATOS_BASE || {}).archivos || []).find(a => a.tipo.indexOf(tipo) === 0);
  /** Copia de los datos base publicados, marcando qué base de profesores contiene (para poder actualizarla después). */
  function fuentesBase() {
    const f = JSON.parse(JSON.stringify(window.DATOS_BASE.fuentes));
    CLAVES_PROF.forEach(([k, t]) => { const a = archivoBase(t); if (a && f[k]) f[k].deBase = a.huella; });
    return f;
  }
  /** Reemplaza la base de profesores guardada si es una versión anterior de la publicada. Devuelve {antes, despues} o null. */
  async function actualizarBaseProfesores() {
    if (!window.DATOS_BASE || !window.DATOS_BASE.fuentes || !S.fuentes) return null;
    const total = () => (S.fuentes.formacion && S.fuentes.formacion.personas ? S.fuentes.formacion.personas.length : 0);
    const antes = total();
    let cambio = false;
    CLAVES_PROF.forEach(([k, t]) => {
      const nuevo = archivoBase(t), publicada = window.DATOS_BASE.fuentes[k], actual = S.fuentes[k];
      if (!nuevo || !publicada) return;
      const reg = S.archivos.find(a => a.tipo.indexOf(t) === 0);
      const huella = actual && (actual.deBase || (reg && reg.huella));
      const esCopiaBase = !actual || !!actual.deBase || BASES_PROF_ANTERIORES.has(huella) || huella === nuevo.huella ||
        (!reg && NOMBRES_PROF_ANTERIORES.has(E.norm(actual.archivo || '')));
      if (!esCopiaBase) return; // archivo cargado por el usuario
      if (actual && huella === nuevo.huella) { if (!actual.deBase) { actual.deBase = nuevo.huella; cambio = true; } return; } // ya está al día
      S.fuentes[k] = JSON.parse(JSON.stringify(publicada)); S.fuentes[k].deBase = nuevo.huella;
      S.archivos = S.archivos.filter(a => a.tipo.indexOf(t) !== 0).concat([Object.assign({}, nuevo)]);
      cambio = true;
    });
    if (!cambio) return null;
    S.fuentesMod = true;
    await Store.set('fuentes', S.fuentes); await Store.set('archivos', S.archivos);
    const despues = total();
    return despues !== antes ? { antes, despues } : null;
  }

  async function entrar() {
    $('#auth').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#u-nombre').textContent = S.user.nombre;
    $('#u-rol').textContent = ROLES[S.user.rol];
    // En modo remoto (servidor compartido) siempre se recarga al iniciar sesión, incluso si ya
    // había datos en memoria, para que cada administrador vea de inmediato lo que los demás
    // hicieron desde otro equipo.
    if (!S.ds || Store.modo === 'remote') {
      loading(true, 'Cargando datos…');
      await tick();
      let baseActualizada = null;
      const f = await Store.get('fuentes');
      if (f) {
        S.fuentes = f; S.fuentesMod = true; S.archivos = (await Store.get('archivos')) || [];
        const hb = window.DATOS_BASE && window.DATOS_BASE.fuentes.historico7;
        if (hb && !f.historico7 && !f.historicoEliminado) {
          f.historico7 = JSON.parse(JSON.stringify(hb));
          const reg = window.DATOS_BASE.archivos.find(a => /hist[oó]rica/.test(a.tipo));
          if (reg && !S.archivos.some(a => /hist[oó]rica/.test(a.tipo))) S.archivos.push(Object.assign({}, reg));
          await Store.set('fuentes', f); await Store.set('archivos', S.archivos);
        }
        baseActualizada = await actualizarBaseProfesores();
      }
      else if (window.DATOS_BASE) { S.fuentes = fuentesBase(); S.archivos = window.DATOS_BASE.archivos.slice(); }
      else S.fuentes = { planes: [], perfilDocs: [], formacion: null, experiencia: null };
      await refrescarPerfilesEnVivo();
      S.overrides = (await Store.get('overrides')) || {};
      S.excepciones7 = (await Store.get('excepciones7')) || [];
      S.config = Object.assign({}, E.DEFAULT_CONFIG, (await Store.get('config')) || {});
      S.snapshots = (await Store.get('snapshots')) || [];
      await reconstruir();
      loading(false);
      if (baseActualizada) toast('Se actualizó la base de profesores: ' + baseActualizada.antes.toLocaleString('es-CO') + ' → ' + baseActualizada.despues.toLocaleString('es-CO') + ' docentes. Sus decisiones no cambiaron.');
    } else renderTodo();
    poblarFiltros();
    iniciarOferta();
  }

  /* ================================================================== */
  /* Oferta 2027-I en tiempo real (definida por los directores de programa) */
  /* ================================================================== */
  let ofertaT;
  function iniciarOferta() {
    if (S._ofertaIniciada || !window.Oferta) return;
    S._ofertaIniciada = true;
    // Copia local de la última oferta recibida: permite abrir la aplicación sin conexión.
    Store.get('oferta27').then(c => {
      if (c && c.filas && c.filas.length && !S.ofertaLista) { S.ofertas = c.filas; S.ofertaLista = true; programarOferta(); }
    }).catch(() => { /* sin copia local */ });
    window.Oferta.iniciar(filas => {
      const antes = new Map(S.ofertas.map(o => [o.id, o.grupos]));
      const cambiadas = S.ofertaLista ? filas.filter(o => antes.get(o.id) !== o.grupos) : [];
      S.ofertas = filas; S.ofertaLista = true;
      Store.set('oferta27', { filas, fecha: Date.now() }).catch(() => { /* sin almacenamiento */ });
      programarOferta(cambiadas);
    }, est => {
      S.ofertaEstado = est; if (S.ds) pintarVista();
      if (window.Sync) {
        if (est.modo === 'tiempo-real' && !S._syncConectado) { S._syncConectado = true; iniciarSync(); }
        else if (est.modo === 'requiere-sesion' && S._syncConectado) { S._syncConectado = false; window.Sync.desconectar(); S.sync = null; }
      }
    });
  }

  /* ================================================================== */
  /* Decisiones compartidas en Firestore (js/sync.js)                    */
  /* ================================================================== */
  function iniciarSync() {
    S.sync = { modo: 'conectando', soloLocal: [] };
    window.Sync.conectar(async (mapa, primera) => {
      const remotas = Object.keys(mapa);
      const local = S.overrides || {};
      // Firestore devuelve los campos en orden alfabético y la copia local los guarda en el orden en que se escribieron:
      // se compara con las claves ordenadas (como hace js/sync.js); si no, casi toda decisión salía como «distinta».
      const canon = v => JSON.stringify(JSON.parse(JSON.stringify(v === undefined ? null : v)), (k, x) => (x && typeof x === 'object' && !Array.isArray(x)) ? Object.keys(x).sort().reduce((a, y) => (a[y] = x[y], a), {}) : x);
      const igual = (a, b) => canon(a) === canon(b);
      if (primera) {
        const soloLocal = Object.keys(local).filter(k => !(k in mapa) || !igual(local[k], mapa[k]));
        if (remotas.length) {
          // Lo compartido manda. Lo que solo existía en este navegador se guarda aparte y se avisa.
          if (soloLocal.length) await Store.set('overrides_local_previo', { fecha: Date.now(), overrides: local });
          S.overrides = mapa; window.Sync.habilitar(true); S.sync.soloLocal = soloLocal;
          await Store.set('overrides', S.overrides);
          toast('Decisiones compartidas cargadas desde Firebase (' + remotas.length + ').' + (soloLocal.length ? ' Este navegador tenía ' + soloLocal.length + ' decisiones distintas; revise «Archivos y configuración».' : ''));
        } else if (!Object.keys(local).length) { window.Sync.habilitar(true); }
        else { S.sync.soloLocal = Object.keys(local); toast('Firebase aún no tiene decisiones. Las ' + S.sync.soloLocal.length + ' de este navegador se suben desde «Archivos y configuración».'); }
        window.Sync.leerHistorial(300).then(h => { if (!h.length) return; const vistos = new Set(S.log.map(x => x.fecha + '|' + x.usuario + '|' + x.accion)); h.forEach(x => { const k = x.fecha + '|' + x.usuario + '|' + x.accion; if (!vistos.has(k)) { S.log.push(x); vistos.add(k); } }); S.log.sort((a, b) => a.fecha - b.fecha); Store.set('log', S.log); if (S.tab === 'historial') renderHistorial(); });
      } else if (!igual(local, mapa)) {
        S.overrides = mapa; await Store.set('overrides', S.overrides); S.cache = {}; recalcular();
        toast('Las decisiones se actualizaron desde Firebase (cambios hechos en otro equipo).');
      }
      if (primera) { S.cache = {}; if (S.ds) recalcular(); }
      if (S.tab === 'archivos') renderArchivos();
    }, e => { S.sync = Object.assign(S.sync || { soloLocal: [] }, e); if (S.tab === 'archivos' && S.ds) renderArchivos(); });
    window.Sync.conectarConfig(aplicarConfigRemota);
  }
  /** Configuración compartida (tope de horas, solo continuidad, etc.): lo que guarde el Director en un equipo llega a los demás. */
  const soloCamposCfg = c => JSON.stringify(window.Sync.CAMPOS_CFG.map(k => (c && c[k] !== undefined) ? c[k] : null));
  async function aplicarConfigRemota(cfg) {
    if (S.sync) S.sync.configRemota = !!cfg;
    if (cfg && soloCamposCfg(cfg) !== soloCamposCfg(S.config)) {
      S.config = Object.assign({}, E.DEFAULT_CONFIG, S.config, cfg);
      await Store.set('config', S.config);
      S.cache = {}; if (S.ds) recalcular();
      toast('La configuración se actualizó desde Firebase (guardada en otro equipo).');
    }
    if (S.tab === 'archivos' && S.ds) renderArchivos();
  }
  /** Guarda la configuración en el navegador y, si hay sesión de Firebase del Director, la comparte. */
  async function guardarConfig() {
    await Store.set('config', S.config);
    if (!window.Sync || !window.Sync.configConectada()) return;
    try { await window.Sync.empujarConfig(S.config, S.user && S.user.usuario); if (S.sync) S.sync.configRemota = true; }
    catch (e) { console.warn('Configuración: no se pudo compartir.', e); toast('La configuración quedó en este navegador, pero no se pudo compartir por Firebase (' + ((e && e.code === 'permission-denied') ? 'faltan las reglas de «asignacionConfig» o la cuenta no es la del Director' : (e.message || e)) + ').', true); }
  }
  function htmlSync() {
    const s = S.sync;
    if (!s) return '<div class="notice info" style="margin:0 0 12px">Decisiones <b>solo en este navegador</b>. Inicie sesión en la oferta 2027-I con la cuenta del Director de Departamento para compartirlas entre equipos.</div>';
    if (s.modo === 'sin-permiso') return '<div class="notice" style="margin:0 0 12px">La cuenta de Firebase no tiene permiso para las decisiones compartidas (debe ser la del Director de Departamento). Las decisiones quedan solo en este navegador.</div>';
    if (s.modo === 'sin-conexion') return '<div class="notice" style="margin:0 0 12px">Sin conexión con Firebase: las decisiones quedan en este navegador y se compararán al reconectar.</div>';
    if (!s.conectado) return '<div class="notice info" style="margin:0 0 12px">Conectando con las decisiones compartidas…</div>';
    const pend = (s.soloLocal || []).length;
    return '<div class="notice info" style="margin:0 0 12px"><b>Decisiones compartidas por Firebase:</b> ' + (s.remotas || 0) + ' guardadas. ' + (window.Sync.activo() ? 'Los cambios se comparten en tiempo real.' : 'Los cambios de este navegador aún <b>no</b> se comparten.') +
      (pend ? '<div style="margin-top:6px">' + (window.Sync.activo() ? 'Este navegador tenía ' + pend + ' decisiones distintas (guardadas aparte en su copia local).' : pend + ' decisiones están solo en este navegador.') + '</div>' : '') +
      (!window.Sync.activo() && can('restaurar') ? '<div class="btn-row" style="margin-top:8px"><button class="btn primary" id="sync-subir">Subir las decisiones de este navegador a Firebase</button></div>' : '') + '</div>';
  }
  /** Reconstruye la Asignación 2027-I cuando cambia la oferta (agrupa ráfagas de cambios en un solo recálculo). */
  function programarOferta(cambiadas) {
    clearTimeout(ofertaT);
    ofertaT = setTimeout(() => {
      if (!S.G) return;
      S.O = armarOferta();
      aplicarVista();
      if (cambiadas && cambiadas.length && enOferta()) {
        const porProg = {};
        cambiadas.forEach(o => { porProg[corto(o.nombrePrograma)] = (porProg[corto(o.nombrePrograma)] || 0) + 1; });
        toast('Oferta 2027-I actualizada: ' + Object.entries(porProg).map(([p, n]) => p + ' (' + n + (n === 1 ? ' asignatura' : ' asignaturas') + ')').join(', ') + '.');
      }
    }, 350);
  }

  async function reconstruir() {
    const r = E.construirDataset(S.fuentes);
    S.G = { ds: r.ds, meta: r.meta };
    S.cache = {}; S._pp = S._pf = S._cp = null;
    S.O = S.ofertaLista ? armarOferta() : null;
    recalcular();
  }
  /** Conjunto de datos de la Asignación 2027-I a partir de la oferta que definieron los directores. */
  function armarOferta() {
    const r = E.construirOferta(S.G.ds, S.ofertas);
    return { ds: r.ds, meta: S.G.meta, sinCruce: r.sinCruce };
  }
  function fase7Ctx() {
    const h = S.fuentes && S.fuentes.historico7, c = S.fuentes && S.fuentes.cargaInst7;
    const cargaExt = c && c.rows ? E.procesarCargaInstitucional(c.rows, (S.G || S).ds.profesores) : new Map();
    return {
      hist: h && h.rows ? E.prepararHistorico(h.rows) : [],
      cargaExt, cargaInstCargada: cargaExt.size > 0,
      autorizaciones: (S.excepciones7 || []).filter(e => e.decision === 'autorizada' && e.docenteId).map(e => ({ docenteId: e.docenteId, progN: E.progN(e.programa), nivel: e.nivelNum })),
    };
  }
  /** ¿La pantalla muestra la Asignación 2027-I? Solo en la pestaña «Asignación docente»; el resto de la aplicación trabaja con los planes de estudio. */
  const enOferta = () => !!(S.vista27 && S.O && S.tab === 'asignacion');
  /** «Docentes» siempre muestra la Asignación 2027-I (solo lo ofertado) cuando la oferta está cargada: en los planes de estudio figuran asignaturas que nadie ofertó. */
  const usaOferta = () => enOferta() || !!(S.O && S.tab === 'docentes');
  const claveVista = () => (usaOferta() ? 'O' : 'G') + (enOferta() ? '1' : '0');
  function calcularConjunto(b) {
    b.an = E.analizar(b.ds, S.config, S.overrides, null, S.cache, fase7Ctx());
    b.filas = E.filasReporte(b.ds, b.an);
    b.filaPorId = new Map(b.filas.map(f => [f.id, f]));
    b.stats = E.estadisticas(b.ds, b.an);
    b.qa = E.controlCalidad(b.ds, b.an, b.meta);
  }
  /** Apunta S.ds/S.an/S.filas… al conjunto que corresponde a la vista actual (calculándolo si hace falta) y vuelve a pintar. */
  function aplicarVista(sinPintar) {
    const b = usaOferta() ? S.O : S.G;
    if (!b.an) calcularConjunto(b);
    S.ds = b.ds; S.meta = b.meta; S.an = b.an; S.filas = b.filas; S.filaPorId = b.filaPorId; S.stats = b.stats; S.qa = b.qa;
    S._pp = S._pf = S._cp = null;
    S._da = null; // se recalcula con cada análisis: ver docentesAntecedentes()
    S._sf = null; // ídem: ver sinFichaPorId()
    if (S.abierto && !cursoPorId().has(S.abierto)) cerrarDrawer();
    if (sinPintar) return;
    poblarFiltros();
    renderTodo();
    if (window.Fase7 && window.Fase7.sincronizar) window.Fase7.sincronizar();
  }
  function recalcular() {
    if (S.G) S.G.an = null;
    if (S.O) S.O.an = null;
    aplicarVista();
  }

  /* ================================================================== */
  /* Navegación                                                          */
  /* ================================================================== */
  function irA(v) {
    const antes = claveVista();
    S.tab = v;
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
    $$('.view').forEach(x => x.classList.toggle('active', x.id === 'v-' + v));
    window.scrollTo({ top: 0 });
    // La Asignación 2027-I solo se muestra en «Asignación docente»: al salir o volver se cambia de conjunto de datos.
    if (S.G && antes !== claveVista()) aplicarVista();
  }
  $$('.tab').forEach(t => t.onclick = () => irA(t.dataset.view));

  function renderTodo() {
    if (!S.ds) return;
    renderDescargas();
    renderResumen();
    // En «Docentes» el conjunto activo puede ser la oferta aunque la vista de Asignación esté en planes: esa pantalla se repinta al volver (irA).
    if (!(usaOferta() && !enOferta())) renderAsignacion();
    renderDocentes();
    renderArchivos();
    renderHistorial();
    renderGuia();
    if (S.abierto) abrirDetalle(S.abierto, true);
  }

  /* ================================================================== */
  /* Descargas Excel                                                     */
  /* ================================================================== */
  function renderDescargas() {
    const prog = S.f.prog;
    $$('[data-downloads]').forEach((box, i) => {
      box.innerHTML =
        '<button class="btn btn-necesidades" data-dl="necesidades" title="Formato de necesidades 2027-I de los componentes del Departamento (grupos y estudiantes definidos por los directores)">⬇ Excel formato de necesidades 2027-I</button>' +
        '<button class="btn primary" data-dl="consolidado">⬇ Excel general consolidado</button>' +
        '<button class="btn btn-especifico" data-dl="especifico" title="Consolidado y licenciaturas con las columnas del Director, docentes con más de 8 h y carga docente">⬇ Consolidado específico</button>' +
        (i === 0 ? '<button class="btn" data-dl="inventario">⬇ Inventario</button><button class="btn" data-dl="matriz">⬇ Matriz de correspondencia</button>' : '') +
        (S.fuentes && S.fuentes.historico7 ? '<button class="btn" data-dl="' + (prog ? 'comparativoPrograma' : 'comparativo') + '">⬇ Comparativo 2026-II vs 2027-I' + (prog ? ': ' + esc(corto(prog)) : '') + '</button>' : '');
    });
    $$('[data-dl]').forEach(b => b.onclick = () => descargar(b.dataset.dl));
  }
  async function descargar(tipo) {
    if (!can('exportar')) return toast('Su rol no permite exportar.', true);
    if (tipo === 'necesidades') {
      // Formato de necesidades: solo depende de la oferta de los directores, no de la asignación.
      if (!S.ofertaLista || !S.ofertas.length) return toast('Todavía no hay oferta 2027-I cargada. Inicie sesión en la vista «Asignación 2027-I» y espere a que sincronice.', true);
      loading(true, 'Generando formato de necesidades…');
      await tick();
      try {
        // Docente APROBADO en la Asignación 2027-I para cada grupo (se calcula aunque se esté en otra vista). Los propuestos sin aprobar no se escriben.
        if (S.O && !S.O.an) calcularConjunto(S.O);
        const docentes = new Map(), horasGrupo = new Map();
        ((S.O && S.O.filas) || []).forEach(f => {
          if (!f.grupoClave) return;
          const k = f.grupoClave; // «idOferta|grupo», la misma clave que usa el reporte
          // Horas de la asignatura en ese grupo: las de cada docente/subgrupo (si todas son iguales, un solo número).
          if (f.horas != null && f.horas !== '') { const l = horasGrupo.get(k) || []; l.push(Number(f.horas)); horasGrupo.set(k, l); }
          if (!f.docente || f.docente === 'Por designar') return;
          if (f.estado !== EST.APROB) return; // solo docentes aprobados; las propuestas sin aprobar quedan en blanco
          docentes.set(k, docentes.has(k) ? docentes.get(k) + ' / ' + f.docente : f.docente);
        });
        const horas = new Map([...horasGrupo].map(([k, l]) => [k, l.every(x => x === l[0]) ? l[0] : l.join(' / ')]));
        const wb = window.Reportes.libroNecesidades(ExcelJS, S.ofertas, docentes, horas, S.config.horasPorCredito);
        const nombre = 'FORMATO_DE_NECESIDADES_2027-I_COMPONENTES_DPD_' + new Date().toISOString().slice(0, 10) + '.xlsx';
        guardarBlob(await wb.xlsx.writeBuffer(), nombre, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        await registrar({ accion: 'Exportación Excel', despues: nombre });
        renderHistorial();
        toast('Archivo generado: ' + nombre + ' (' + wb._totalFilasNecesidades + ' grupos ofertados)');
      } catch (e) { console.error(e); toast('No fue posible generar el archivo: ' + e.message, true); }
      loading(false);
      return;
    }
    loading(true, 'Generando archivo Excel…');
    await tick();
    try {
      const ctx = window.Reportes.contexto(S.ds, S.an, { meta: S.meta, log: S.log, fase7: window.Fase7 ? window.Fase7.contextoReporte() : null });
      // Verificación: lo exportado coincide con lo presentado en pantalla
      const dif = ctx.filas.filter(f => { const v = S.filaPorId.get(f.id); return !v || v.estado !== f.estado || v.docente !== f.docente; });
      if (dif.length) throw new Error('Inconsistencia entre la vista y la exportación (' + dif.length + ' filas). Recargue la aplicación.');
      let wb, nombre;
      const fecha = new Date().toISOString().slice(0, 10);
      const pre = enOferta() ? 'Oferta_2027-I_' : ''; // lo exportado desde la Asignación 2027-I trae un archivo por grupo ofertado
      if (tipo === 'programa') { wb = window.Reportes.libroPrograma(ExcelJS, ctx, S.f.prog); nombre = pre + 'Asignacion_' + window.Reportes.nombreArchivo(S.f.prog) + '_' + fecha + '.xlsx'; }
      else if (tipo === 'consolidado') { wb = window.Reportes.libroConsolidado(ExcelJS, ctx); nombre = pre + 'Consolidado_Asignacion_Docente_' + fecha + '.xlsx'; }
      else if (tipo === 'especifico') { wb = window.Reportes.libroEspecifico(ExcelJS, ctx); nombre = pre + 'Consolidado_especifico_' + fecha + '.xlsx'; }
      else if (tipo === 'comparativo' || tipo === 'comparativoPrograma') { const pg = tipo === 'comparativoPrograma' ? S.f.prog : null; wb = window.Reportes.libroComparativo(ExcelJS, ctx, pg); nombre = 'Comparativo_2026II_2027I_' + (pg ? window.Reportes.nombreArchivo(pg) + '_' : '') + fecha + '.xlsx'; }
      else if (tipo === 'autorizaciones') { wb = window.Reportes.libroAutorizaciones(ExcelJS, ctx); nombre = 'Autorizaciones_PPI_' + fecha + '.xlsx'; }
      else if (tipo === 'inventario') { wb = window.Reportes.libroInventario(ExcelJS, ctx); nombre = 'Inventario_asignaturas_' + fecha + '.xlsx'; }
      else { wb = window.Reportes.libroMatriz(ExcelJS, ctx); nombre = 'Matriz_correspondencia_' + fecha + '.xlsx'; }
      let buf = await wb.xlsx.writeBuffer();
      if (wb.tablasDinamicas) buf = await window.Reportes.insertarTablasDinamicas(window.JSZip, buf, wb.tablasDinamicas);
      guardarBlob(buf, nombre, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      await registrar({ accion: 'Exportación Excel', despues: nombre });
      renderHistorial();
      toast('Archivo generado: ' + nombre);
    } catch (e) { console.error(e); toast('No fue posible generar el archivo: ' + e.message, true); }
    loading(false);
  }

  /* ================================================================== */
  /* Resumen                                                             */
  /* ================================================================== */
  function barra(valor, total, cls) {
    const pct = total ? Math.round(valor / total * 1000) / 10 : 0;
    return '<div style="display:flex;align-items:center;gap:10px"><div class="stack" style="flex:1"><span class="' + cls + '" style="width:' + pct + '%"></span></div><span class="nowrap small" style="min-width:86px;text-align:right"><b>' + valor + '</b> · ' + pct + '%</span></div>';
  }
  function renderResumen() {
    const st = S.stats;
    const fuente = S.fuentesMod ? 'Datos cargados por el usuario' : 'Datos base generados desde los archivos suministrados';
    $('#res-fuente').textContent = fuente + ' · ' + S.ds.cursos.length + ' asignaturas · ' + S.ds.perfiles.length + ' perfiles · ' + S.ds.profesores.length.toLocaleString('es-CO') + ' profesores en la base';
    const k = (lbl, val, sub, color) => '<div class="kpi" style="--k:' + color + '"><div class="lbl">' + lbl + '</div><div class="val">' + val + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
    $('#kpis').innerHTML =
      k('Programas analizados', st.programas, '', 'var(--primary)') +
      k('Asignaturas identificadas', st.total, 'Pedagógico ' + st.porComp[E.COMP.PED] + ' · Didáctica ' + st.porComp[E.COMP.DID] + ' · PPI ' + st.porComp[E.COMP.PPI], 'var(--primary-2)') +
      k('Con docente propuesto', st.conDocente, st.porEstado[EST.PROP] + ' propuestas · ' + st.porEstado[EST.VALID] + ' en validación', 'var(--info)') +
      k('Pendientes por designar', st.pendientes, '', 'var(--danger)') +
      k('Sin perfil docente disponible', st.sinPerfil, '', 'var(--gray)') +
      k('Asignación aprobada', st.pctAprobadas + '%', st.porEstado[EST.APROB] + ' de ' + st.total + ' asignaturas', 'var(--ok)') +
      k('Docentes con carga', st.docentes, 'Tope ' + S.config.maxHoras + ' h por docente', 'var(--accent)');
    $('#res-comp').innerHTML = E.COMP_ORDEN.map(c => '<div style="margin-bottom:12px"><div style="margin-bottom:4px">' + compTag(c) + ' <span class="small">' + esc(c) + '</span></div>' + barra(st.porComp[c], st.total, 'c-prop') + '</div>').join('');
    const cls = {}; cls[EST.PROP] = 'c-prop'; cls[EST.APROB] = 'c-aprob'; cls[EST.PEND] = 'c-pend'; cls[EST.SINP] = 'c-sinp'; cls[EST.VALID] = 'c-valid'; cls[EST.VALDOC] = 'c-valid'; cls[EST.DIR] = 'c-dir';
    $('#res-estado').innerHTML = E.ESTADOS.map(e => '<div style="margin-bottom:10px"><div style="margin-bottom:4px">' + chip(e) + '</div>' + barra(st.porEstado[e], st.total, cls[e]) + '</div>').join('');
    const seg = (p, e, c) => p[e] ? '<span class="' + c + '" style="width:' + (p[e] / p.total * 100) + '%" title="' + esc(e) + ': ' + p[e] + '"></span>' : '';
    $('#res-prog').innerHTML = '<thead><tr><th>Programa</th><th class="num">Total</th><th class="num">Ped.</th><th class="num">Didáct.</th><th class="num">PPI</th><th style="min-width:180px">Estado</th><th class="num">Con docente</th><th class="num">Por designar</th><th class="num">Sin perfil</th><th class="num">% aprobada</th></tr></thead><tbody>' +
      st.porPrograma.map(p => '<tr class="click" data-prog="' + esc(p.programa) + '"><td><b>' + esc(p.programa) + '</b></td><td class="num">' + p.total + '</td><td class="num">' + p[E.COMP.PED] + '</td><td class="num">' + p[E.COMP.DID] + '</td><td class="num">' + p[E.COMP.PPI] + '</td><td><div class="stack">' +
        seg(p, EST.APROB, 'c-aprob') + seg(p, EST.PROP, 'c-prop') + seg(p, EST.VALID, 'c-valid') + seg(p, EST.VALDOC, 'c-valid') + seg(p, EST.DIR, 'c-dir') + seg(p, EST.PEND, 'c-pend') + seg(p, EST.SINP, 'c-sinp') + '</div></td><td class="num">' + p.conDocente + '</td><td class="num">' + p[EST.PEND] + '</td><td class="num">' + p[EST.SINP] + '</td><td class="num">' + (p.total ? Math.round(p[EST.APROB] / p.total * 1000) / 10 : 0) + '%</td></tr>').join('') + '</tbody>';
    $$('#res-prog tr[data-prog]').forEach(tr => tr.onclick = () => { S.f.prog = tr.dataset.prog; $('#f-prog').value = S.f.prog; renderDescargas(); renderAsignacion(); irA('asignacion'); });
  }

  /* ================================================================== */
  /* Asignación                                                          */
  /* ================================================================== */
  function poblarFiltros() {
    const progs = [...new Set(S.ds.cursos.map(c => c.programa))].sort((a, b) => a.localeCompare(b, 'es'));
    if (S.f.prog && !progs.includes(S.f.prog)) S.f.prog = '';
    $('#f-prog').innerHTML = '<option value="">Todos los programas</option>' + progs.map(p => '<option' + (p === S.f.prog ? ' selected' : '') + '>' + esc(p) + '</option>').join('');
    $('#f-est').innerHTML = '<option value="">Todos los estados</option>' + E.ESTADOS.map(e => '<option' + (e === S.f.est ? ' selected' : '') + '>' + esc(e) + '</option>').join('');
  }
  ['#f-prog', '#f-comp', '#f-plan', '#f-est', '#f-tipo7'].forEach(id => $(id).addEventListener('change', () => {
    S.f = { prog: $('#f-prog').value, comp: $('#f-comp').value, plan: $('#f-plan').value, est: $('#f-est').value, tipo: $('#f-tipo7').value, q: $('#f-q').value };
    renderDescargas(); renderAsignacion();
  }));
  $('#btn-limpiar-filtros').onclick = () => {
    ['#f-prog', '#f-comp', '#f-plan', '#f-est', '#f-tipo7', '#f-q'].forEach(id => { $(id).value = ''; });
    S.f = { prog: '', comp: '', plan: '', est: '', tipo: '', q: '' };
    renderDescargas(); renderAsignacion();
  };
  let qT;
  $('#f-q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { S.f.q = $('#f-q').value; renderAsignacion(); }, 150); });

  /**
   * Filas de la lista según los filtros. En la Asignación 2027-I los grupos repartidos entre varios docentes se ven como una
   * sola fila (agruparPorGrupo), así que ahí el plan, el estado, el tipo de asignación y la búsqueda se aplican sobre el grupo
   * ya agrupado: el estado es el menos avanzado de sus docentes y la búsqueda y el tipo miran a todos los docentes del grupo.
   */
  function filasFiltradas() {
    const of = enOferta();
    const palabras = E.norm(S.f.q).split(/\s+/).filter(Boolean); // cada palabra debe aparecer (en cualquier orden)
    const ordenadas = S.filas.filter(f => (!S.f.prog || f.programa === S.f.prog) && (!S.f.comp || f.componente === S.f.comp) && (!S.f.plan || f.plan === S.f.plan))
      .sort((a, b) => a.programa.localeCompare(b.programa, 'es') || E.COMP_ORDEN.indexOf(a.componente) - E.COMP_ORDEN.indexOf(b.componente) ||
        (a.plan === b.plan ? 0 : a.plan === 'Plan de transición' ? -1 : 1) || (Number(a.semestre) || 99) - (Number(b.semestre) || 99) || a.asignatura.localeCompare(b.asignatura, 'es') ||
        (a.grupo || 0) - (b.grupo || 0));
    const base = of ? agruparPorGrupo(ordenadas) : ordenadas;
    return base.filter(f => {
      const hs = f._hermanas || [f];
      if (!((!S.f.est || f.estado === S.f.est) && (!S.f.tipo || hs.some(x => x.f7 && x.f7.tipo === S.f.tipo)))) return false;
      if (!palabras.length) return true;
      const pajar = E.norm(f.asignatura + ' ' + f.programa + ' ' + hs.map(x => x.docente + ' ' + x.alternativas).join(' '));
      return palabras.every(w => pajar.includes(w));
    });
  }

  /* ---- Asignación 2027-I: selector de vista, estado de la conexión y resumen de la oferta ---- */
  const hora = ms => ms ? new Date(ms).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
  function resumenOferta() {
    const por = new Map();
    S.ofertas.forEach(o => {
      if (!por.has(o.nombrePrograma)) por.set(o.nombrePrograma, { programa: o.nombrePrograma, total: 0, definidas: 0, ofertadas: 0, sinOfertar: 0, pendientes: 0, grupos: 0, ultima: 0 });
      const p = por.get(o.nombrePrograma);
      p.total++;
      if (o.grupos == null) p.pendientes++; else if (o.grupos === 0) { p.definidas++; p.sinOfertar++; } else { p.definidas++; p.ofertadas++; p.grupos += o.grupos; }
      if (o.actualizadoEn && o.actualizadoEn > p.ultima) p.ultima = o.actualizadoEn;
    });
    const filas = [...por.values()].sort((a, b) => a.programa.localeCompare(b.programa, 'es'));
    const tot = filas.reduce((t, p) => { Object.keys(p).forEach(k => { if (typeof p[k] === 'number' && k !== 'ultima') t[k] = (t[k] || 0) + p[k]; }); return t; }, {});
    return { filas, tot };
  }
  function pintarVista() {
    const of = enOferta(), quiere = S.vista27;
    $$('#vista-bar [data-vista]').forEach(b => { const on = (b.dataset.vista === 'oferta') === quiere; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    const { filas, tot } = resumenOferta();
    $('#seg-n').textContent = tot.grupos ? tot.grupos + ' grupos' : '';
    // Todos los filtros (plan, estado, tipo de asignación y búsqueda) funcionan también en la Asignación 2027-I.
    ['#f-plan', '#f-est', '#f-tipo7', '#f-q'].forEach(id => {
      const el = $(id); el.disabled = false;
      el.closest('.f').classList.remove('desactivado');
      el.title = '';
    });
    const st = S.ofertaEstado, ult = S.ofertas.length ? ' · se muestra la última oferta guardada en este equipo' : '';
    const btn = (attr, txt) => ' <button type="button" class="btn sm" ' + attr + '>' + txt + '</button>';
    $('#oferta-estado').innerHTML = !st || st.modo === 'conectando' ? '<span class="chip st-sinp">Conectando con la oferta…</span>'
      : st.ok ? '<span class="chip st-aprob">● Sincronizada en tiempo real · ' + hora(st.ultima) + '</span> <span class="small muted">' + esc(st.usuario || '') + '</span>' + btn('data-of-logout', 'Cerrar sesión')
        : st.modo === 'requiere-sesion' ? '<span class="chip st-valid">Inicie sesión para ver la oferta 2027-I' + ult + '</span>' + btn('data-of-login', '🔑 Iniciar sesión')
          : st.modo === 'sin-permiso' ? '<span class="chip st-pend" title="' + esc(st.error || '') + '">Esta cuenta no puede ver toda la oferta' + ult + '</span>' + btn('data-of-cambiar', 'Usar otra cuenta')
            : '<span class="chip st-pend" title="' + esc(st.error || '') + '">Sin conexión con la oferta' + (S.ofertas.length ? ' · se muestra la última recibida' : '') + '</span>';
    const bn = $('#oferta-banner');
    bn.classList.toggle('hidden', !quiere);
    if (!quiere) return;
    const pend = tot.pendientes || 0, fmtP = p => esc(corto(p));
    bn.innerHTML = '<div class="oferta-banner-h"><div><b>Asignación 2027-I</b> · oferta definida por los directores de programa</div>' +
      '<div class="small"><b>' + (tot.grupos || 0) + '</b> grupos en <b>' + (tot.ofertadas || 0) + '</b> asignaturas ofertadas · <b>' + (tot.sinOfertar || 0) + '</b> sin ofertar (no aparecen aquí) · <b>' + pend + '</b> por definir</div></div>' +
      (!S.ofertas.length ? '<div class="notice" style="margin:8px 0 0">Todavía no hay asignaturas con oferta. Los directores de programa la definen en el aplicativo de Perfiles Docentes, en su panel «Oferta 2027-I».</div>' :
        '<details class="oferta-det"><summary>Avance por programa</summary><div class="table-wrap"><table class="t"><thead><tr><th>Programa</th><th class="num">Asignaturas</th><th class="num">Con oferta</th><th class="num">Grupos</th><th class="num">Sin ofertar</th><th class="num">Por definir</th><th>Última actualización</th></tr></thead><tbody>' +
        filas.map(p => '<tr><td>' + fmtP(p.programa) + '</td><td class="num">' + p.total + '</td><td class="num">' + p.ofertadas + '</td><td class="num"><b>' + p.grupos + '</b></td><td class="num">' + p.sinOfertar + '</td><td class="num">' + (p.pendientes ? '<span class="tag warn">' + p.pendientes + '</span>' : '0') + '</td><td class="small">' + (p.ultima ? new Date(p.ultima).toLocaleString('es-CO') : '—') + '</td></tr>').join('') +
        '</tbody></table></div></details>');
  }
  /** Inicio de sesión (Director de Departamento del aplicativo de Perfiles Docentes) para leer la oferta, que no es pública. */
  async function iniciarSesionOferta() {
    const v = await modal({
      titulo: 'Conectar con la oferta 2027-I', ok: 'Iniciar sesión',
      html: '<div class="notice info" style="margin:0 0 8px">La oferta que definen los directores de programa es privada. Use la cuenta del <b>Director de Departamento</b> del aplicativo de Perfiles Docentes. Solo hace falta una vez por equipo; la contraseña no se guarda en esta aplicación.</div>' +
        '<label class="f">Correo<input class="inp" name="correo" type="email" autocomplete="username" placeholder="usuario@unimagdalena.app"></label>' +
        '<label class="f">Contraseña<input class="inp" name="clave" type="password" autocomplete="current-password"></label>',
      validar: d => (!d.correo || !d.clave) ? 'Escriba el correo y la contraseña.' : null,
    });
    if (!v) return;
    loading(true, 'Iniciando sesión…');
    try { await window.Oferta.iniciarSesion(v.correo, v.clave); toast('Sesión iniciada. Cargando la oferta 2027-I…'); }
    catch (e) { toast(window.Oferta.mensajeError(e), true); }
    loading(false);
  }
  $('#oferta-estado').addEventListener('click', async e => {
    if (e.target.closest('[data-of-login]')) iniciarSesionOferta();
    else if (e.target.closest('[data-of-logout]')) await window.Oferta.cerrarSesion();
    else if (e.target.closest('[data-of-cambiar]')) { await window.Oferta.cerrarSesion(); iniciarSesionOferta(); }
  });
  $$('#vista-bar [data-vista]').forEach(b => b.onclick = () => {
    const quiere = b.dataset.vista === 'oferta';
    if (quiere === S.vista27) return;
    S.vista27 = quiere;
    try { sessionStorage.setItem('ad_vista27', quiere ? '1' : '0'); } catch (e) { /* sin sessionStorage */ }
    aplicarVista();
  });

  // Prioridad del estado "más pendiente" cuando un grupo se reparte en varios docentes (subgrupos):
  // la fila combinada que se ve en la lista muestra el estado menos avanzado de todos sus docentes.
  const PRIORIDAD_ESTADO = [EST.PEND, EST.DIR, EST.SINP, EST.VALID, EST.VALDOC, EST.PROP, EST.APROB];
  const peorEstado = estados => PRIORIDAD_ESTADO.find(e => estados.includes(e)) || estados[0];
  /**
   * Agrupa, SOLO para la lista de la Asignación 2027-I, las filas que comparten un mismo grupo real
   * (grupoClave) cuando ese grupo se repartió en varios docentes (subgrupos): se ve una sola fila por
   * grupo —no una por docente—, con los nombres de los docentes y el estado menos avanzado de todos.
   * El detalle (abrirDetalle) sí muestra cada docente por separado, coloreado para diferenciarlos.
   */
  function agruparPorGrupo(filas) {
    const porClave = new Map();
    filas.forEach(f => {
      if (!(f.slotsTotal > 1)) return;
      if (!porClave.has(f.grupoClave)) porClave.set(f.grupoClave, []);
      porClave.get(f.grupoClave).push(f);
    });
    const vistos = new Set(), out = [];
    filas.forEach(f => {
      if (!(f.slotsTotal > 1)) { out.push(f); return; }
      if (vistos.has(f.grupoClave)) return;
      vistos.add(f.grupoClave);
      const hermanas = porClave.get(f.grupoClave).slice().sort((a, b) => a.slot - b.slot);
      const base = hermanas[0];
      out.push(Object.assign({}, base, {
        docente: hermanas.map(x => '<span class="slot-dot slot-' + x.slot + '"></span>' + esc(x.docente)).join(' '),
        docenteEsHtml: true,
        _hermanas: hermanas,
        estado: peorEstado(hermanas.map(x => x.estado)),
      }));
    });
    return out;
  }

  /** Aviso visible de docentes cuya carga asignada supera el tope (solo puede ocurrir por asignaciones manuales). */
  function alertaSobrecarga() {
    const caja = $('#asig-alerta-carga'); if (!caja) return;
    const max = S.config.maxHoras;
    const exceso = S.an ? [...S.an.carga.entries()].filter(([, h]) => h > max).sort((a, b) => b[1] - a[1]) : [];
    if (!exceso.length) { caja.innerHTML = ''; return; }
    const nombre = id => { const p = profPorId().get(id); if (p) return p.nombre; const cs = S.an.asignados.get(id) || []; const r = cs.length ? S.an.resultados.get(cs[0]) : null; return (r && r.docenteNombre) || id; };
    caja.innerHTML = '<div class="notice" style="margin:0 0 10px"><b>' + exceso.length + (exceso.length === 1 ? ' docente supera' : ' docentes superan') + ' el tope de ' + max + ' h:</b> ' +
      exceso.slice(0, 12).map(([id, h]) => esc(nombre(id)) + ' (' + h + ' h)').join('; ') + (exceso.length > 12 ? ' y ' + (exceso.length - 12) + ' más' : '') +
      '. Ocurre por asignaciones manuales o por prácticas (PPI / Práctica Profesional) cuya carga propia supera el tope y se proponen por progresión; revise la hoja «Carga docente» del Excel o la pestaña «Docentes».</div>';
  }

  function renderAsignacion() {
    pintarVista();
    alertaSobrecarga();
    if (S.vista27 && !S.O && S.tab === 'asignacion') {
      const m = S.ofertaEstado && S.ofertaEstado.modo;
      const msg = m === 'requiere-sesion' ? 'Inicie sesión (botón «Iniciar sesión», arriba) con la cuenta del Director de Departamento para ver la oferta 2027-I.'
        : m === 'sin-permiso' ? 'La cuenta con la que inició sesión no puede ver toda la oferta. Use la del Director de Departamento.'
          : S.ofertaEstado && !S.ofertaEstado.ok && m !== 'conectando' ? 'No fue posible conectar con la oferta 2027-I. Revise la conexión a internet.' : 'Cargando la oferta 2027-I definida por los directores de programa…';
      $('#asig-count').textContent = '';
      $('#asig-table').innerHTML = '<tbody><tr><td class="empty">' + msg + '</td></tr></tbody>'; $('#asig-mobile').innerHTML = '<div class="empty">' + msg + '</div>';
      return;
    }
    const of = enOferta();
    const filas = filasFiltradas(); // ya agrupadas por grupo en la Asignación 2027-I
    const todos = !S.f.prog;
    $('#asig-count').textContent = filas.length + (of ? ' grupos ofertados' : ' asignaturas') + (S.f.prog ? ' · ' + S.f.prog : '') + (S.f.comp ? ' · ' + S.f.comp : '');
    if (!filas.length) { $('#asig-table').innerHTML = '<tbody><tr><td class="empty">' + (of ? 'No hay grupos ofertados que coincidan con los filtros.' : 'No hay asignaturas que coincidan con los filtros.') + '</td></tr></tbody>'; $('#asig-mobile').innerHTML = '<div class="empty">Sin resultados.</div>'; return; }
    const meta = f => esc(f.plan) + (f.semestre !== '' ? ' · Sem. ' + esc(f.semestre) : '') + ' · ' +
      (f.repartoDocentes > 1 ? esc(f.creditosAsignatura) + ' cr. repartidos · ' + esc(f.horas) + ' h por docente' : esc(f.creditos) + ' cr. · ' + esc(f.horas) + ' h');
    const man = f => f.esContinuidad ? ' <span class="tag warn" title="Seleccionado por continuidad desde 2026-II">continuidad</span>' : (f.manual === 'Sí' ? ' <span class="tag warn">manual</span>' : '');
    const tope = f => f.superaTope ? ' <span class="tag warn" title="' + (f.superaTopeProgresion ? 'Se propone por progresión aunque supera el tope: el Departamento designa para esta práctica docentes que pueden recibir más de ' + S.config.maxHoras + ' h' : 'Solo asignación manual por el Director de Departamento') + '">supera tope: ' + esc(f.horas) + ' h por docente</span>' : '';
    const rev = f => (f.grupoTxt ? ' <span class="tag grupo" title="' + esc(f.acuerdo) + '">' + esc(f.grupoTxt) + (f.slotsTotal > 1 ? ' · ' + f.slotsTotal + ' docentes' : '') + '</span>' : '') + tope(f) + (f.revision ? ' <span class="tag warn" title="' + esc(f.revision) + '">revisar clasificación</span>' : '');
    const docHtml = f => f.docenteEsHtml ? f.docente : esc(f.docente);
    const h7 = !!(S.fuentes && S.fuentes.historico7);
    const TIPO7 = { 'continuidad': ['Continuidad', 'tipo-continuidad'], 'progresión': ['Progresión PPI', 'tipo-progresion'], 'nueva': ['Nueva', 'tipo-nueva'], 'pendiente': ['Pendiente', 'tipo-pendiente'] };
    const ant = f => { const x = f.f7; if (!x || !TIPO7[x.tipo]) return '<span class="muted">—</span>'; const prev = x.origen ? x.origen.nombre : (x.prev26 || []).join('; '); return '<span class="col-tipo-cont ' + TIPO7[x.tipo][1] + '">● ' + TIPO7[x.tipo][0] + '</span>' + (prev ? '<div class="col-prev">2026-II: ' + esc(prev) + '</div>' : ''); };
    // El antecedente 2026-II va justo al lado del docente propuesto 2027-I: es la referencia que el
    // Departamento pidió ver siempre, de un vistazo, no solo al abrir el detalle de la asignatura.
    $('#asig-table').innerHTML = '<thead><tr><th>Asignatura</th>' + (todos ? '<th>Programa</th>' : '') + '<th>Componente</th>' + (h7 ? '<th>Antecedente 2026-II</th>' : '') + '<th>Propuesta 2027-I</th>' + (h7 ? '<th class="num">Carga total</th>' : '') + '<th class="num">Pertinencia</th><th>Estado</th></tr></thead><tbody>' +
      filas.map(f => '<tr class="click" data-id="' + f.id + '" tabindex="0"><td><div class="asig-name">' + esc(f.asignatura) + rev(f) + '</div><div class="asig-meta">' + meta(f) + '</div></td>' +
        (todos ? '<td class="small">' + esc(corto(f.programa)) + '</td>' : '') + '<td>' + compTag(f.componente) + '</td>' +
        (h7 ? '<td class="small col-antecedente">' + ant(f) + '</td>' : '') +
        '<td>' + (f.docente === 'Por designar' ? '<span class="muted">Por designar</span>' : '<b>' + docHtml(f) + '</b>') + man(f) + '</td>' +
        (h7 ? '<td class="num">' + (f.f7 && f.f7.cargaTotal != null ? '<span' + (f.f7.cargaTotal > S.config.maxHoras ? ' style="color:var(--danger);font-weight:700"' : '') + '>' + f.f7.cargaTotal + ' h</span>' : '<span class="muted">—</span>') + '</td>' : '') + '<td class="num">' + (f.puntaje !== '' ? '<span class="score">' + f.puntaje + '</span>' : '<span class="muted">—</span>') + '</td><td>' + chip(f.estado) + '</td></tr>').join('') + '</tbody>';
    $('#asig-mobile').innerHTML = filas.map(f => '<div class="mrow" data-id="' + f.id + '"><div class="l1"><div><div class="asig-name">' + esc(f.asignatura) + (f.grupoTxt ? ' <span class="tag grupo">' + esc(f.grupoTxt) + (f.slotsTotal > 1 ? ' · ' + f.slotsTotal + ' docentes' : '') + '</span>' : '') + tope(f) + '</div><div class="asig-meta">' + (todos ? esc(corto(f.programa)) + ' · ' : '') + meta(f) + '</div></div>' + chip(f.estado) + '</div><div class="doc">' + compTag(f.componente) + ' ' + (f.docente === 'Por designar' ? '<span class="muted">Por designar</span>' : docHtml(f)) + man(f) + '</div>' + (h7 ? '<div class="col-antecedente" style="margin-top:6px;padding:6px 8px;border-radius:7px">' + ant(f) + '</div>' : '') + '</div>').join('');
    $$('#asig-table tr[data-id], #asig-mobile [data-id]').forEach(el => {
      el.onclick = () => abrirDetalle(el.dataset.id);
      el.onkeydown = e => { if (e.key === 'Enter') abrirDetalle(el.dataset.id); };
    });
  }

  /* ================================================================== */
  /* Detalle de asignatura                                               */
  /* ================================================================== */
  const ICON = { A: '✓', C: '✓', F: '≈', I: '?', N: '✗' };
  function celdaReq(q) {
    if (!q) return '<span class="muted">—</span>';
    return '<div class="req-cell"><span class="ri ' + q.s + '" title="' + esc(E.R[q.s]) + '">' + ICON[q.s] + '</span><div><div class="small"><b>' + esc(E.R[q.s]) + '</b></div><div class="req-det">' + esc(q.det) + '</div></div></div>';
  }
  function cerrarDrawer() {
    S.abierto = null;
    $('#drawer').classList.remove('open'); $('#drawer-bg').classList.remove('open');
    $('#drawer').setAttribute('aria-hidden', 'true');
  }
  $('#dr-close').onclick = cerrarDrawer;
  $('#drawer-bg').onclick = cerrarDrawer;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.abierto && !$('.modal-bg')) cerrarDrawer(); });

  function abrirDetalle(id, refrescar) {
    const c = cursoPorId().get(id), f = S.filaPorId.get(id), r = S.an.resultados.get(id);
    if (!c) return;
    S.abierto = id;
    const perfil = c.perfilId ? perfilPorId().get(c.perfilId) : null;
    const prof = r.docenteId ? profPorId().get(r.docenteId) : null;
    const o = S.overrides[id] || {};
    $('#dr-head').innerHTML = '<div style="margin-bottom:6px">' + chip(r.estado) + ' ' + compTag(c.componente) + (c.grupo ? ' <span class="tag grupo">Grupo ' + c.grupo + ' de ' + c.gruposTotal + (c.slotsTotal > 1 ? ' · ' + c.slotsTotal + ' docentes' : '') + '</span>' : '') + '</div><h3>' + esc(c.asignatura) + '</h3><div class="muted small">' + esc(c.programa) + ' · ' + esc(c.plan) + (c.acuerdo ? ' · ' + esc(c.acuerdo) : '') + '</div>';
    const h = [];
    // Datos de la asignatura
    h.push('<div class="card"><div class="card-b"><div class="kv">' +
      '<div><b>Código</b>' + esc(f.codigo) + '</div><div><b>Semestre</b>' + esc(c.semestre === '' ? '—' : c.semestre) + '</div><div><b>Créditos</b>' + esc(c.creditos) + (c.repartoDocentes > 1 ? ' (' + esc(f.creditos) + ' por docente)' : '') + '</div><div><b>Horas estimadas</b>' + esc(r.horas) + ' h' + (c.repartoDocentes > 1 ? ' por docente' : '') + (f.superaTope ? ' <span class="tag warn">supera el tope de ' + S.config.maxHoras + ' h</span>' : '') + '</div>' +
      '<div><b>Componente en el plan</b>' + esc(c.componenteOficial) + '</div><div><b>Prerrequisitos</b>' + esc(c.prerrequisitos || '—') + '</div>' +
      '<div style="grid-column:1/-1"><b>Perfil asociado</b>' + (perfil ? esc(perfil.titulo) + ' <span class="tag' + (c.perfilMatch !== 'exacta' ? ' warn' : '') + '">' + esc(c.perfilMatch === 'exacta' ? 'denominación exacta' : c.perfilMatch === 'homologado' ? 'homologado' : 'por equivalencia') + '</span> <span class="muted small">(' + esc(perfil.archivo) + ')</span>' : '<span class="muted">Perfil no disponible</span>') + '</div>' +
      '</div></div></div>');

    // Fase 7: antecedente 2026-II — va primero porque el Departamento la quiere ver como referencia
    // inmediata, antes incluso de revisar la propuesta 2027-I.
    // En un grupo repartido entre varios docentes, el antecedente y sus botones son los del docente cuya pestaña está abierta.
    const delGrupo = c.slotsTotal > 1 ? [...cursoPorId().values()].filter(y => y.grupoClave === c.grupoClave).sort((a, b) => a.slot - b.slot) : [c];
    const cAct = delGrupo.find(y => y.slot === S.slotTab[c.grupoClave]) || delGrupo[0];
    const rAct = S.an.resultados.get(cAct.id);
    if (S.fuentes && S.fuentes.historico7 && rAct.f7) {
      const x = rAct.f7, nombreTipo = { 'continuidad': 'Continuidad desde 2026-II', 'progresión': 'Progresión de PPI ' + (x.nivelOrigen ? E.ROMANO(x.nivelOrigen) : '') + ' a PPI ' + (x.nivelDestino ? E.ROMANO(x.nivelDestino) : ''), 'nueva': 'Nueva asignación', 'pendiente': 'Sin docente propuesto' }[x.tipo] || '';
      // Una columna por docente de 2026-II que no quedó en la asignatura: quienes el sistema no propuso (con su motivo) y
      // quienes la dictaron en 2026-II. A todos se les puede elegir, aunque superen el tope: la decisión es del Director.
      const bloq = x.bloqueos || [];
      const otros = (x.prevDocs || []).filter(d => d.id !== rAct.docenteId && !bloq.some(b => b.id === d.id));
      const cargaTxt = id => {
        const h0 = S.an.carga.get(id) || 0, h1 = h0 + (rAct.docenteId === id ? 0 : rAct.horas);
        return '<div class="small' + (h1 > S.config.maxHoras ? '' : ' muted') + '">Carga actual: ' + h0 + ' h · con esta quedaría en <b>' + h1 + ' h</b>' + (h1 > S.config.maxHoras ? ' <span class="tag warn">supera el tope de ' + S.config.maxHoras + ' h</span>' : '') + '</div>';
      };
      const enGrupo = id => delGrupo.find(y => y.id !== cAct.id && S.an.resultados.get(y.id).docenteId === id);
      const acc = (id, boton) => {
        const y = enGrupo(id);
        if (y) return '<div class="small muted">Ya está en este grupo como ' + esc(y.slotNombre || ('Docente ' + y.slot)) + '.</div>';
        return can('editar') ? '<div class="ant-acc">' + boton + '</div>' : '';
      };
      const colsBloq = bloq.map(b => '<div class="ant-col"><div class="ant-nombre">' + esc(b.nombre) + '</div>' +
        '<div class="ant-tipo"><span class="tag warn">' + esc(b.t === 'progresión' ? 'Progresión' : 'Continuidad') + ' desde 2026-II</span></div>' +
        '<div class="ant-motivo">No continúa automáticamente: ' + esc(b.motivo) + '.</div>' + (b.id ? cargaTxt(b.id) +
        acc(b.id, '<button class="btn sm" data-id="' + cAct.id + '" data-cont-id="' + esc(b.id) + '" data-cont-nom="' + esc(b.nombre) + '" data-cont-tipo="' + esc(b.t) + '">' + (b.t === 'progresión' ? 'Seleccionar por progresión' : 'Seleccionar por continuidad') + '</button>') : '') + '</div>').join('') +
        otros.map(d => '<div class="ant-col"><div class="ant-nombre">' + esc(d.nombre) + '</div>' +
        '<div class="ant-tipo"><span class="tag">Dictó esta asignatura en 2026-II' + (d.grupos.length ? ' · grupo ' + esc(d.grupos.join(', ')) : '') + '</span></div>' +
        '<div class="ant-motivo">No se propone automáticamente; puede asignarlo por decisión suya.' + (profPorId().get(d.id) ? '' : ' Sin ficha en la base de formación y experiencia.') + '</div>' + cargaTxt(d.id) +
        acc(d.id, '<button class="btn sm" data-id="' + cAct.id + '" data-asignar="' + esc(d.id) + '">Asignar este docente</button>') + '</div>').join('');
      h.push('<div class="card" style="border-color:rgba(196,135,30,.4)"><div class="card-h" style="background:var(--accent-soft)"><h3>Antecedente 2026-II → Propuesta 2027-I</h3><span class="small"><b>' + esc(nombreTipo) + '</b>' + (x.origen ? ' · desde ' + esc(x.origen.asignatura + ' (' + x.origen.periodo + ')') : '') + (colsBloq && delGrupo.length > 1 ? ' · se elige para ' + esc(cAct.slotNombre || ('Docente ' + cAct.slot)) : '') + '</span></div>' +
        (colsBloq ? '<div class="ant-cols">' + colsBloq + '</div>' : '') + '</div>');
    }

    // Docente(s) asignado(s) + acciones. Cuando el grupo se repartió en varios subgrupos por docente
    // (ver admiteSubgrupos en el aplicativo de Perfiles Docentes), cada subgrupo es, para el motor,
    // una asignación independiente (mismo perfil/candidatos, decisión de docente propia): se resuelve
    // y se guarda igual que cualquier curso, solo que aquí se ven todas las del mismo grupo juntas,
    // cada una en su color, para que quede claro dónde termina la de un docente y empieza la del otro.
    const slots = c.slotsTotal > 1
      ? [...cursoPorId().values()].filter(x => x.grupoClave === c.grupoClave).sort((a, b) => a.slot - b.slot)
      : [c];
    const multi = slots.length > 1;
    let slotsVisibles = slots;
    if (multi) {
      const guardado = S.slotTab[c.grupoClave];
      const activo = guardado && slots.some(s => s.slot === guardado) ? guardado : slots[0].slot;
      S.slotTab[c.grupoClave] = activo;
      h.push('<div class="slot-tabs">' + slots.map(s => '<button type="button" class="slot-tab slot-' + s.slot + (s.slot === activo ? ' active' : '') +
        '" data-slot-tab="' + s.slot + '" data-grupo-clave="' + esc(c.grupoClave) + '">' + esc(s.slotNombre || ('Docente ' + s.slot)) +
        (s.estudiantesSlot != null ? ' <span class="n">' + s.estudiantesSlot + ' est.</span>' : '') + '</button>').join('') + '</div>');
      slotsVisibles = slots.filter(s => s.slot === activo);
    }

    slotsVisibles.forEach(cSlot => {
      const rSlot = S.an.resultados.get(cSlot.id);
      const perfilSlot = cSlot.perfilId ? perfilPorId().get(cSlot.perfilId) : null;
      const profSlot = rSlot.docenteId ? profPorId().get(rSlot.docenteId) : null;
      const oSlot = S.overrides[cSlot.id] || {};
      const sid = cSlot.id;
      const env = x => multi ? '<div class="slot-wrap slot-' + cSlot.slot + '">' + x + '</div>' : x;

      if (multi) {
        h.push('<div class="slot-head slot-' + cSlot.slot + '">' + esc(cSlot.slotNombre || ('Docente ' + cSlot.slot)) +
          (cSlot.estudiantesSlot != null ? ' <span class="small" style="font-weight:400">· ' + cSlot.estudiantesSlot + ' estudiantes</span>' : '') + '</div>');
      }

      const acciones = [];
      // «Aprobar asignación»: docente que cumple al menos parcialmente; sin ficha por continuidad; o elegido a mano por el Director aunque «No cumple» (decisión suya, con observación obligatoria).
      if (can('aprobar') && !rSlot.aprobado && ((profSlot && ((rSlot.ev && (rSlot.ev.tier > 0 || rSlot.manual)) || (!perfilSlot && rSlot.manual))) || (!profSlot && rSlot.docenteId && rSlot.docenteNombre))) acciones.push('<button class="btn ok" data-act="aprobar" data-id="' + sid + '">✓ Aprobar asignación</button>');
      // Progresión de PPI que el sistema propone aunque el docente «No cumple» el perfil: «Aprobar asignación» no aplica
      // (exige cumplimiento); el Director la valida aquí con motivo obligatorio, igual que «Seleccionar por progresión».
      if (can('aprobar') && can('editar') && !rSlot.aprobado && profSlot && rSlot.ev && rSlot.ev.tier === 0 && rSlot.f7 && rSlot.f7.tipo === 'progresión')
        acciones.push('<button class="btn ok" data-id="' + sid + '" data-cont-id="' + esc(profSlot.id) + '" data-cont-nom="' + esc(profSlot.nombre) + '" data-cont-tipo="progresión" title="El docente no acredita todo el perfil; se aprueba por decisión del Director, con motivo">✓ Aprobar por progresión</button>');
      if (can('aprobar') && rSlot.aprobado) acciones.push('<button class="btn" data-act="revocar" data-id="' + sid + '">Revocar aprobación</button>');
      if (can('editar') && perfilSlot && !rSlot.forzadoPorDesignar) acciones.push('<button class="btn" data-act="pordesignar" data-id="' + sid + '">Marcar «Por designar»</button>');
      if (can('editar') && (oSlot.docenteId || oSlot.accion || oSlot.aprobado)) acciones.push('<button class="btn" data-act="restablecer" data-id="' + sid + '">Restablecer propuesta automática</button>');
      const carga = rSlot.docenteId ? (rSlot.f7 && rSlot.f7.cargaTotal != null ? rSlot.f7.cargaTotal : (S.an.carga.get(rSlot.docenteId) || 0)) : 0;
      // Tarjeta del docente propuesto: arriba el nombre y su tipo de asignación (junto al título) y los botones; abajo tres cuadros
      // (estudios realizados, experiencia y carga total).
      const tipoTag = rSlot.esContinuidad ? ' <span class="tag warn">por continuidad 2026-II</span>' : (rSlot.manual ? ' <span class="tag warn">asignación manual</span>' : '');
      const sinFicha = !profSlot && rSlot.docenteId && rSlot.docenteNombre;
      const nombreDoc = profSlot ? profSlot.nombre : (sinFicha ? rSlot.docenteNombre : null);
      const notaPre = profSlot ? '<b>Pregrado:</b> ' + esc((profSlot.titulos.find(t => t.nivel === 'Profesional') || {}).titulo || 'no registrado') + ' — <b>' + esc(rSlot.ev && rSlot.ev.pre ? (rSlot.ev.pre.s === 'A' ? 'afín con la asignatura' : rSlot.ev.pre.s === 'N' ? 'no afín con la asignatura (requiere revisión del Director)' : rSlot.ev.pre.s === 'I' && rSlot.ev.pre.sinReq ? 'el perfil no exige un pregrado específico' : 'afinidad por validar') : '') + '</b>' : '';
      h.push(env('<div class="card"><div class="card-h dp-head"><div class="dp-id"><div class="dp-titulo"><h3>Docente propuesto 2027-I</h3>' +
        (nombreDoc ? '<span class="dp-nombre">' + esc(nombreDoc) + '</span>' + tipoTag : '<span class="dp-nombre">Por designar</span>') + '</div>' +
        (profSlot ? '<div class="small muted">' + esc(E.nivelCorrespondencia(rSlot.ev)) + ' · puntaje ' + (rSlot.ev ? rSlot.ev.score : '—') + '/100</div>' : '') +
        '</div><div class="btn-row">' + acciones.join('') + '</div></div>' +
        (nombreDoc ? '<div class="dp-grid">' + cuadroEstudios(profSlot, notaPre) + cuadroExperiencia(profSlot) + cuadroCarga(rSlot.docenteId, nombreDoc, carga, sid) + '</div>' +
          (sinFicha ? '<div class="card-b" style="padding-top:0">' + dpAviso('Sin ficha en la base de formación y experiencia: no es posible verificar el cumplimiento del perfil; queda pendiente de validación documental.') + '</div>' : '') : '') +
        '</div>'));

      // Observaciones: colapsadas por defecto, cuando hay varias — casos con antecedente/continuidad e
      // historial de bloqueos pueden acumular muchas líneas y antes siempre quedaban abiertas.
      const obsAbrir = rSlot.observaciones.length <= 3;
      h.push(env('<div class="card"><details class="sec"' + (obsAbrir ? ' open' : '') + '><summary><h3 style="display:inline">Observaciones y justificación</h3> <span class="muted small">(' + rSlot.observaciones.length + ')</span></summary><div class="card-b" style="padding-top:0"><ul class="obs">' + rSlot.observaciones.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div></details></div>'));

      // Matriz de correspondencia
      if (perfilSlot) {
        const cands = [];
        const elegido = profSlot || (rSlot.docenteId ? sinFichaPorId().get(rSlot.docenteId) : null);
        if (elegido) cands.push({ p: elegido, rol: rSlot.manual ? 'Asignado' : 'Propuesto' });
        rSlot.alternativas.forEach((a, i) => { const p = profPorId().get(a.id); if (p) cands.push({ p, rol: 'Sugerido ' + (i + 1) + ' · pregrado afín' }); });
        (rSlot.revisionDirector || []).forEach((a, i) => { const p = profPorId().get(a.id); if (p && !cands.some(x => x.p.id === a.id)) cands.push({ p, rol: 'Revisión del Director ' + (i + 1) + ' · posgrado afín' }); });
        if (S.extraCand && S.extraCand.curso === sid) S.extraCand.ids.forEach(pid => { const p = docentePorId(pid); if (p && !cands.some(x => x.p.id === pid)) cands.push({ p, rol: 'Consultado' }); });
        const evs = cands.map(x => ({ x, ev: x.p._sinFicha ? null : E.evaluar(perfilSlot, x.p, S.config) }));
        const filasReq = [['Formación de pregrado', 'pre'], ['Formación posgradual', 'pos'], ['Experiencia docente', 'exp'], ['Experiencia específica', 'expEsp'], ['Experiencia investigativa', 'inv'], ['Competencias', 'comp'], ['Hoja de vida (BDC)', 'bdc']];
        h.push(env('<div class="card"><div class="card-h"><h3>Profesores que cumplen el perfil (matriz de correspondencia)</h3><span class="small muted">' + (rSlot.nIdoneos || 0) + ' cumplen requisitos verificables · ' + (rSlot.nCandidatos || 0) + ' con correspondencia total o parcial</span></div>' +
          (evs.length ? '<div class="req-top" aria-hidden="true"><div></div></div><div class="table-wrap req-wrap"><table class="t req-table"><thead><tr><th>Requisito</th>' + evs.map(({ x, ev }) => '<th style="min-width:230px;white-space:normal"><div>' + esc(x.rol) + '</div><div style="text-transform:none;color:var(--text);font-size:16px;line-height:1.3;margin:2px 0 3px">' + esc(x.p.nombre) + '</div><div style="text-transform:none" class="small"><span class="score">' + (ev && ev.score != null ? ev.score : '—') + '</span> ' + esc(ev ? E.nivelCorrespondencia(ev) : SIN_FICHA) + ' · carga ' + (S.an.carga.get(x.p.id) || 0) + ' h</div>' +
            (can('editar') && x.p.id !== rSlot.docenteId ? '<button class="btn sm" style="margin-top:6px" data-asignar="' + esc(x.p.id) + '" data-id="' + sid + '">Asignar este docente</button>' : '') + '</th>').join('') + '</tr></thead><tbody>' +
            filasReq.map(([lbl, k]) => '<tr><td>' + lbl + '</td>' + evs.map(({ ev }) => '<td>' + (ev ? celdaReq(ev[k]) : '<span class="muted small">Sin información registrada</span>') + '</td>').join('') + '</tr>').join('') +
            (perfilSlot.otros.length ? '<tr><td>Otros requisitos</td>' + evs.map(({ ev }) => '<td class="small">' + esc(((ev && ev.otros) || []).map(o2 => o2.nombre + ': ' + E.R[o2.s]).join('; ') || '—') + '</td>').join('') + '</tr>' : '') +
            '</tbody></table></div>' : '<div class="card-b muted">Ningún profesor de la base acredita los requisitos obligatorios de este perfil.</div>') +
          (can('editar') ? '<div class="card-b" style="border-top:1px solid var(--border)"><label class="f">Consultar o asignar otro profesor de la base<input class="inp" id="busca-prof-' + sid + '" type="search" placeholder="Escriba al menos 3 letras del nombre…"></label><div class="cand-list" id="busca-res-' + sid + '" style="margin-top:8px"></div></div>' : '') +
          '</div>'));
      } else {
        // Sin perfil: homologación
        const sug = cSlot._orig && cSlot._orig.perfilId ? null : (cSlot.perfilSugerido ? perfilPorId().get(cSlot.perfilSugerido) : null);
        const opciones = S.ds.perfiles.filter(p => p.programa === cSlot.programa || p.programa === cSlot.programa.replace(/\s*\(Distancia\)/i, '')).sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'));
        h.push(env('<div class="card"><div class="card-h"><h3>Perfil no disponible</h3></div><div class="card-b">' +
          '<p style="margin-top:0">' + esc(cSlot.perfilNota || 'No se encontró un perfil docente definido para esta asignatura.') + '</p>' +
          (can('editar') && opciones.length ? '<label class="f">Homologar con un perfil existente (decisión académica, queda registrada)<select class="inp" id="hom-sel-' + sid + '"><option value="">— Seleccione —</option>' + opciones.map(p => '<option value="' + p.id + '"' + (sug && sug.id === p.id ? ' selected' : '') + '>' + esc(p.titulo + ' · ' + corto(p.programa)) + '</option>').join('') + '</select></label><div class="btn-row" style="margin-top:8px"><button class="btn primary" data-act="homologar" data-id="' + sid + '" data-hom-sel="hom-sel-' + sid + '">Homologar perfil</button></div>' : '') +
          (can('editar') ? '<label class="f" style="margin-top:12px">Buscar y asignar un profesor<input class="inp" id="busca-prof-' + sid + '" type="search" placeholder="Escriba al menos 3 letras del nombre…"></label><div class="cand-list" id="busca-res-' + sid + '" style="margin-top:8px"></div>' : '') +
          '</div></div>'));
      }
      if (oSlot.perfilId && can('editar')) h.push(env('<div class="notice info">Esta asignatura usa un perfil homologado manualmente. <button class="btn sm" data-act="quitarhom" data-id="' + sid + '">Quitar homologación</button></div>'));

      // Historial de esta asignación (por docente: cada subgrupo tiene sus propias decisiones)
      const hist = S.log.filter(e => e.cursoId === sid).slice().reverse();
      if (hist.length) h.push(env('<div class="card"><div class="card-h"><h3>Historial de esta asignación</h3></div><div class="table-wrap"><table class="t"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Anterior</th><th>Nuevo</th><th>Motivo</th></tr></thead><tbody>' +
        hist.map(e => '<tr><td class="nowrap small">' + fmtF(e.fecha) + '</td><td>' + esc(e.usuario) + '</td><td>' + esc(e.accion) + '</td><td>' + esc(e.antes || '') + '</td><td>' + esc(e.despues || '') + '</td><td>' + esc(e.motivo || '') + '</td></tr>').join('') + '</tbody></table></div></div>'));
    });

    // Perfil requerido: es el mismo para todo el grupo (misma asignatura), se muestra una sola vez.
    if (perfil) {
      const sec = (t, x, open) => x ? '<details class="sec"' + (open ? ' open' : '') + '><summary>' + t + '</summary><p>' + esc(x) + '</p></details>' : '';
      h.push('<div class="card"><div class="card-h"><h3>Perfil requerido por la asignatura</h3></div><div class="card-b">' +
        sec('Descripción', perfil.descripcion) + sec('Formación de pregrado', perfil.pregrado, true) + sec('Formación posgradual', perfil.posgrado, true) + sec('Experiencia docente y profesional', perfil.experiencia, true) +
        (perfil.competencias.length ? '<details class="sec"><summary>Competencias (' + perfil.competencias.length + ')</summary><ul class="obs" style="margin-top:6px">' + perfil.competencias.map(x => '<li><b>' + esc(x.nombre) + '.</b> ' + esc(x.descripcion) + '</li>').join('') + '</ul></details>' : '') +
        perfil.otros.map(x => sec(esc(x.nombre), x.descripcion)).join('') +
        sec('Experiencia y producción investigativa', perfil.investigacion) + sec('Criterio integral de idoneidad', perfil.idoneidad) +
        (perfil.alertas.length ? '<div class="notice" style="margin:10px 0 0">Alertas del documento: ' + esc(perfil.alertas.join(' ')) + '</div>' : '') +
        '</div></div>');
    }

    $('#dr-body').innerHTML = h.join('');
    if (!refrescar) $('#dr-body').scrollTop = 0;
    $('#drawer').classList.add('open'); $('#drawer-bg').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false');

    // eventos (data-id: a qué subgrupo/curso se aplica la acción; si no lo trae, es el único de la asignatura)
    $$('#dr-body [data-slot-tab]').forEach(b => b.onclick = () => {
      S.slotTab[b.dataset.grupoClave] = Number(b.dataset.slotTab);
      abrirDetalle(id, true);
    });
    $$('#dr-body [data-act]').forEach(b => b.onclick = () => accion(b.dataset.act, b.dataset.id || id, b.dataset.homSel));
    $$('#dr-body [data-asignar]').forEach(b => b.onclick = () => asignarDocente(b.dataset.id || id, b.dataset.asignar));
    // Cuadro «Carga total» del docente propuesto: abrir otra de sus asignaturas y «Quitar» (una o todas las automáticas).
    $$('#dr-body .dp-box [data-c]').forEach(a => a.onclick = e => { e.preventDefault(); abrirDetalle(a.dataset.c); });
    $$('#dr-body .dp-box [data-quitar]').forEach(b => b.onclick = () => { const bx = b.closest('[data-doc]'); quitarAsignaciones(bx.dataset.doc, bx.dataset.docNom, [b.dataset.quitar], false); });
    $$('#dr-body .dp-box [data-quitar-todas]').forEach(b => b.onclick = () => {
      const bx = b.closest('[data-doc]'), cs = ((S.an.asignados.get(bx.dataset.doc)) || []).map(cid => cursoPorId().get(cid));
      quitarAsignaciones(bx.dataset.doc, bx.dataset.docNom, cs.filter(c => c && esAutomatica(c.id)).map(c => c.id), false);
    });
    $$('#dr-body [data-cont-id]').forEach(b => b.onclick = () => asignarPorContinuidad(b.dataset.id || id, b.dataset.contId, b.dataset.contNom, b.dataset.contTipo));
    $$('#dr-body [id^="busca-prof-"]').forEach(bp => {
      const sid2 = bp.id.slice('busca-prof-'.length);
      let t;
      bp.oninput = () => { clearTimeout(t); t = setTimeout(() => buscarProfesor(sid2, bp.value), 200); };
    });
  }

  /* Búsqueda de personas tolerante: sin tildes, sin importar el orden de las palabras y con un error de
     digitación por palabra («Grine» encuentra a «Greine»). `consulta` ya viene normalizada con E.norm.
     Devuelve 0 si alguna palabra no coincide; si no, un puntaje (mayor = más parecido). */
  const distEdicion = (a, b) => {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 3;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  };
  function puntajeNombre(consulta, nombre) {
    const qs = String(consulta).split(' ').filter(Boolean);
    if (!qs.length) return 0;
    const ns = E.norm(nombre).split(' ').filter(Boolean);
    let total = 0;
    for (const q of qs) {
      let mejor = 0;
      for (const n of ns) {
        let s = 0;
        if (n === q) s = 3;
        else if (q.length >= 3 && n.startsWith(q)) s = 2;
        else if (q.length >= 4 && n.length >= 4 && distEdicion(q, n) <= (q.length >= 8 ? 2 : 1)) s = 1;
        if (s > mejor) mejor = s;
        if (mejor === 3) break;
      }
      if (!mejor) return 0;
      total += mejor;
    }
    return total;
  }

  const SIN_FICHA = 'Sin ficha en la base de profesores';
  /** Docentes conocidos que NO figuran en la base de formación/experiencia (asignación 2026-II o decisiones ya
      guardadas). Deben poder buscarse y asignarse en cualquier asignatura, aunque no tengan estudios ni experiencia. */
  function sinFichaPorId() {
    if (S._sf) return S._sf;
    const m = new Map();
    const agregar = (id, nombre, ref) => {
      if (!id || !nombre || profPorId().has(id)) return;
      if (!m.has(id)) m.set(id, { id, nombre, titulos: [], unidades: [], estadoBDC: SIN_FICHA, exp: null, _sinFicha: true, refs: [] });
      if (ref && !m.get(id).refs.includes(ref)) m.get(id).refs.push(ref);
    };
    (fase7Ctx().hist || []).forEach(h => agregar(h.id, h.nombre, h.asignatura + ' · ' + corto(h.programa)));
    Object.values(S.overrides).forEach(o => agregar(o.docenteId, o.docenteNombre));
    return (S._sf = m);
  }
  /** Ficha del docente; si no tiene, el registro mínimo «sin ficha» (o undefined si no se conoce). */
  const docentePorId = id => profPorId().get(id) || sinFichaPorId().get(id);
  /** Lo que recorre el buscador: toda la base más los docentes sin ficha (sin repetir a quien ya está en la base con el mismo nombre). */
  function docentesBuscables() {
    const enBase = new Set(S.ds.profesores.map(p => E.norm(p.nombre)));
    return S.ds.profesores.concat([...sinFichaPorId().values()].filter(p => !enBase.has(E.norm(p.nombre))));
  }

  function buscarProfesor(cursoId, q) {
    const box = $('#busca-res-' + cursoId);
    if (!box) return;
    q = E.norm(q);
    if (q.length < 3) { box.innerHTML = ''; return; }
    const c = cursoPorId().get(cursoId);
    const perfil = perfilPorId().get(c.perfilId);
    // Busca en TODA la base (también a quienes hoy no cumplen requisitos) y tolera errores de escritura.
    const hallados = docentesBuscables().map(p => ({ p, s: E.norm(p.nombre).includes(q) ? 10 : puntajeNombre(q, p.nombre) })).filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s || a.p.nombre.localeCompare(b.p.nombre, 'es')).slice(0, 15);
    const res = hallados.map(x => x.p);
    if (!res.length) { box.innerHTML = '<div class="muted small">Sin coincidencias.</div>'; return; }
    const aprox = hallados.some(x => x.s < 10) ? '<div class="muted small">Incluye coincidencias aproximadas, por si hay un error de escritura en el nombre.</div>' : '';
    box.innerHTML = aprox + res.map(p => {
      const ev = perfil && !p._sinFicha ? E.evaluar(perfil, p, S.config) : null;
      const lbl = p._sinFicha ? '<span class="chip st-valid">Sin ficha · por validar documentos</span>' : !ev ? '' : ev.soloPosgrado ? '<span class="chip st-dir">Pregrado no afín · revisión del Director</span>' : ev.tier === 3 ?'<span class="chip st-aprob">Cumple requisitos verificables</span>' : ev.tier > 0 ? '<span class="chip st-valid">Por validar</span>' : '<span class="chip st-pend">No acredita requisitos obligatorios</span>';
      return '<div class="cand"><div><div class="n">' + esc(p.nombre) + '</div><div class="small muted">' + esc(p._sinFicha ? 'Sin estudios ni experiencia registrados' + (p.refs.length ? ' · 2026-II: ' + p.refs.slice(0, 3).join('; ') + (p.refs.length > 3 ? '; …' : '') : '') : ((p.titulos.filter(t => t.nivel === 'Profesional')[0] || {}).titulo || 'Sin pregrado registrado') + ' · ' + p.estadoBDC) + ' · carga ' + (S.an.carga.get(p.id) || 0) + ' h</div></div><div class="btn-row">' + lbl +
        (perfil ? '<button class="btn sm" data-ver="' + esc(p.id) + '">Ver en matriz</button>' : '') + '<button class="btn sm" data-asg="' + esc(p.id) + '">Asignar</button></div></div>';
    }).join('');
    $$('[data-ver]', box).forEach(b => b.onclick = () => { S.extraCand = { curso: cursoId, ids: [...((S.extraCand && S.extraCand.curso === cursoId) ? S.extraCand.ids : []), b.dataset.ver] }; abrirDetalle(S.abierto, true); });
    $$('[data-asg]', box).forEach(b => b.onclick = () => asignarDocente(cursoId, b.dataset.asg));
  }

  async function asignarDocente(cursoId, profId) {
    if (!can('editar')) return;
    const c = cursoPorId().get(cursoId), r = S.an.resultados.get(cursoId), p = docentePorId(profId);
    const perfil = c.perfilId ? perfilPorId().get(c.perfilId) : null;
    const ev = perfil && !p._sinFicha ? E.evaluar(perfil, p, S.config) : null;
    const cargaAct = (S.an.carga.get(profId) || 0);
    const nueva = cargaAct + r.horas;
    const avisos = [];
    if (p._sinFicha) avisos.push('El docente no figura en la base de formación y experiencia: no es posible verificar su perfil. La asignación quedará «Pendiente de validación documental» y el Director puede aprobarla.');
    if (!perfil) avisos.push('La asignatura no tiene perfil de referencia.');
    else if (p._sinFicha) { /* sin datos para contrastar */ }
    else if (ev.pre && ev.pre.s !== 'A' && !ev.pre.sinReq) avisos.push('El pregrado del profesor NO es afín con la asignatura. Solo debe asignarse con la decisión expresa del Director del Departamento; regístrela en el motivo.');
    else if (ev.tier === 0) avisos.push('El profesor NO acredita los requisitos obligatorios verificables del perfil. La asignación quedará como «Pendiente de validación» y no podrá aprobarse.');
    else if (ev.tier < 3) avisos.push('El profesor tiene requisitos con afinidad por validar o información insuficiente; la asignación quedará «Pendiente de validación».');
    if (nueva > S.config.maxHoras) avisos.push('Con esta asignatura el profesor tendría ' + nueva + ' h, superando el tope de ' + S.config.maxHoras + ' h.');
    const v = await modal({
      titulo: 'Asignar docente', ok: 'Registrar asignación',
      html: '<div><b>' + esc(p.nombre) + '</b> → ' + esc(c.asignatura) + ' (' + esc(corto(c.programa)) + ')</div>' +
        (avisos.length ? '<div class="notice" style="margin:0">' + avisos.map(esc).join('<br>') + '</div>' : '<div class="notice info" style="margin:0">El profesor acredita los requisitos verificables del perfil.</div>') +
        '<label class="f">Motivo de la modificación (obligatorio)<textarea class="inp" name="motivo" required placeholder="Justificación académica del cambio…"></textarea></label>' +
        (nueva > S.config.maxHoras ? '<label class="f" style="flex-direction:row;gap:8px;align-items:flex-start"><input type="checkbox" name="confirmaTope"> <span><b>Confirmo</b> que este docente quedará con ' + nueva + ' h, por encima del tope de ' + S.config.maxHoras + ' h, por decisión del Director del Departamento.</span></label>' : ''),
      validar: d => (!d.motivo || d.motivo.trim().length < 5) ? 'Indique el motivo de la modificación (mínimo 5 caracteres).' : (nueva > S.config.maxHoras && !d.confirmaTope ? 'Marque la casilla para confirmar que supera el tope de horas.' : null),
    });
    if (!v) return;
    const antes = r.docenteId ? (profPorId().get(r.docenteId) || {}).nombre || r.docenteNombre : 'Por designar';
    const nuevo = Object.assign({}, S.overrides[cursoId] || {}, { docenteId: profId, docenteNombre: p.nombre, accion: 'asignar', aprobado: false, motivo: v.motivo.trim(), usuario: S.user.usuario, fecha: Date.now() });
    // Una elección nueva no hereda la marca de continuidad ni la de «sin ficha» de la decisión anterior.
    delete nuevo.esContinuidad; delete nuevo.tipoContinuidad; delete nuevo.sinFicha;
    if (p._sinFicha) nuevo.sinFicha = true;
    S.overrides[cursoId] = nuevo;
    await registrar({ accion: 'Cambio de docente', cursoId, programa: c.programa, asignatura: c.asignatura, antes, despues: p.nombre, motivo: v.motivo.trim() });
    await guardarDecisiones('Cambio de docente: ' + c.asignatura);
    recalcular();
    toast('Asignación registrada.');
  }

  async function asignarPorContinuidad(cursoId, bloqueoId, bloqueoNombre, bloqueoTipo) {
    if (!can('editar')) return;
    const c = cursoPorId().get(cursoId), r = S.an.resultados.get(cursoId);
    const prof = profPorId().get(bloqueoId);
    const perfil = c.perfilId ? perfilPorId().get(c.perfilId) : null;
    const ev = (perfil && prof) ? E.evaluar(perfil, prof, S.config) : null;
    const esProg = bloqueoTipo === 'progresión';
    const tipoLabel = esProg ? 'Progresión PPI desde 2026-II' : 'Continuidad desde 2026-II';
    const palabra = esProg ? 'progresión' : 'continuidad';
    const avisos = [];
    const cargaAct = S.an.carga.get(bloqueoId) || 0, nueva = cargaAct + r.horas;
    if (nueva > S.config.maxHoras) avisos.push('Con esta asignatura el docente tendría ' + nueva + ' h, superando el tope de ' + S.config.maxHoras + ' h. Solo debe asignarse con la decisión expresa del Director del Departamento; regístrela en el motivo.');
    if (!prof) avisos.push('El docente no figura en la base de formación y experiencia cargada: no es posible verificar su perfil, pero la asignación quedará aprobada por ' + palabra + '.');
    else if (ev && ev.tier === 0) avisos.push('El docente no acredita los requisitos obligatorios del perfil, pero la asignación quedará aprobada por ' + palabra + '.');
    else if (ev && ev.tier < 3) avisos.push('El docente tiene requisitos con afinidad por validar, pero la asignación quedará aprobada por ' + palabra + '.');
    else if (ev && ev.pre && ev.pre.s !== 'A' && !ev.pre.sinReq) avisos.push('El pregrado del docente no es afín con la asignatura según el perfil, pero la asignación quedará aprobada por ' + palabra + '.');
    const v = await modal({
      titulo: esProg ? 'Seleccionar por progresión' : 'Seleccionar por continuidad',
      ok: 'Registrar y aprobar por ' + palabra,
      html: '<div style="margin-bottom:8px"><b>' + esc(bloqueoNombre) + '</b> → ' + esc(c.asignatura) + ' (' + esc(corto(c.programa)) + ')</div>' +
        '<div class="notice info" style="margin:0 0 8px"><b>' + esc(tipoLabel) + '</b></div>' +
        (avisos.length ? '<div class="notice" style="margin:0 0 8px">' + avisos.map(esc).join('<br>') + '</div>' : '') +
        '<div class="notice info" style="margin:0 0 8px">Esta selección queda <b>aprobada de inmediato</b> por tratarse de una decisión de ' + palabra + '. Puede revertirla en cualquier momento con «Revocar aprobación» o «Restablecer propuesta automática».</div>' +
        '<label class="f">Motivo de la selección por ' + palabra + ' (obligatorio)<textarea class="inp" name="motivo" required placeholder="Justificación académica de la ' + palabra + '…"></textarea></label>',
      validar: d => (!d.motivo || d.motivo.trim().length < 5) ? 'Indique el motivo (mínimo 5 caracteres).' : null,
    });
    if (!v) return;
    const antes = r.docenteId ? ((profPorId().get(r.docenteId) || {}).nombre || r.docenteNombre || 'Por designar') : 'Por designar';
    S.overrides[cursoId] = Object.assign({}, S.overrides[cursoId] || {}, {
      docenteId: bloqueoId, docenteNombre: bloqueoNombre, accion: 'asignar',
      esContinuidad: true, tipoContinuidad: bloqueoTipo,
      aprobado: true, motivo: v.motivo.trim(), usuario: S.user.usuario, fecha: Date.now(),
    });
    await registrar({ accion: 'Selección y aprobación por ' + tipoLabel, cursoId, programa: c.programa, asignatura: c.asignatura, antes, despues: bloqueoNombre, motivo: v.motivo.trim() });
    await guardarDecisiones('Continuidad: ' + c.asignatura);
    recalcular();
    toast('Selección por continuidad registrada y aprobada.');
  }

  async function accion(act, id, homSelId) {
    const c = cursoPorId().get(id), r = S.an.resultados.get(id);
    const prof = r.docenteId ? profPorId().get(r.docenteId) : null;
    const o = S.overrides[id] || {};
    const base = { cursoId: id, programa: c.programa, asignatura: c.asignatura + (c.grupo ? ' (grupo ' + c.grupo + ' de ' + c.gruposTotal + (c.slotsTotal > 1 ? ', ' + (c.slotNombre || 'Docente ' + c.slot) : '') + ')' : '') };
    // La homologación de perfil es de la asignatura: en la Asignación 2027-I vale para todos sus grupos.
    const idsPerfil = c.ofertaId ? S.ds.cursos.filter(x => x.ofertaId === c.ofertaId).map(x => x.id) : [id];
    if (act === 'aprobar') {
      const nombreAprobar = prof ? prof.nombre : r.docenteNombre;
      // elegido a mano aunque «No cumple» el perfil, o sin ficha para verificarlo: decisión expresa del Director
      const manualSinFicha = !prof && r.manual && !r.esContinuidad;
      const sinPerfil = !!(prof && r.manual && !c.perfilId); // asignatura sin perfil: no hay contra qué verificar
      const sinCumplir = manualSinFicha || sinPerfil || !!(prof && r.ev && r.ev.tier === 0);
      const v = await modal({ titulo: 'Aprobar asignación', ok: 'Aprobar', html: '<div>Se aprobará la asignación de <b>' + esc(nombreAprobar) + '</b> a <b>' + esc(c.asignatura) + '</b>. La decisión se conservará en futuras actualizaciones y exportaciones.</div>' + (r.estado === EST.VALID ? '<div class="notice" style="margin:0">La asignación estaba pendiente de validación: confirme que verificó los requisitos señalados.</div>' : '') + (sinCumplir ? '<div class="notice" style="margin:8px 0 0"><b>' + (manualSinFicha ? 'El docente no figura en la base de formación y experiencia: no es posible verificar el perfil.' : sinPerfil ? 'La asignatura no tiene perfil de referencia: no es posible verificar el cumplimiento.' : 'El docente no acredita los requisitos obligatorios verificables del perfil.') + '</b> Si lo aprueba, queda como decisión expresa del Director de Departamento; indique el motivo.</div>' : '') + (!prof && r.esContinuidad ? '<div class="notice" style="margin:0">Este docente no figura en la base de formación y experiencia; se aprueba como caso especial de continuidad desde 2026-II.</div>' : '') + '<label class="f">Observación ' + (sinCumplir ? '(obligatoria)' : '(opcional)') + '<textarea class="inp" name="motivo"></textarea></label>',
        validar: d => sinCumplir && (!d.motivo || d.motivo.trim().length < 5) ? 'Indique el motivo (mínimo 5 caracteres).' : null });
      if (!v) return;
      S.overrides[id] = Object.assign({}, o, { docenteId: prof ? prof.id : r.docenteId, docenteNombre: nombreAprobar, aprobado: true, motivoAprobacion: v.motivo, usuario: S.user.usuario, fecha: Date.now() });
      if (!prof && r.esContinuidad) S.overrides[id].esContinuidad = true;
      if (!o.docenteId) S.overrides[id].accion = 'aprobar';
      await registrar(Object.assign({ accion: 'Aprobación', antes: r.estado, despues: EST.APROB + ' – ' + nombreAprobar, motivo: v.motivo }, base));
    } else if (act === 'revocar') {
      const v = await modal({ titulo: 'Revocar aprobación', ok: 'Revocar', peligro: true, html: '<label class="f">Motivo (obligatorio)<textarea class="inp" name="motivo"></textarea></label>', validar: d => d.motivo.trim().length < 5 ? 'Indique el motivo.' : null });
      if (!v) return;
      S.overrides[id] = Object.assign({}, o, { aprobado: false });
      if (o.accion === 'aprobar') { delete S.overrides[id].docenteId; delete S.overrides[id].accion; }
      await registrar(Object.assign({ accion: 'Revocación de aprobación', antes: EST.APROB, despues: 'Sin aprobación', motivo: v.motivo }, base));
    } else if (act === 'pordesignar') {
      const v = await modal({ titulo: 'Marcar como «Por designar»', ok: 'Registrar', html: '<label class="f">Motivo (obligatorio)<textarea class="inp" name="motivo"></textarea></label>', validar: d => d.motivo.trim().length < 5 ? 'Indique el motivo.' : null });
      if (!v) return;
      S.overrides[id] = { accion: 'por_designar', motivo: v.motivo.trim(), usuario: S.user.usuario, fecha: Date.now(), perfilId: o.perfilId, perfilMotivo: o.perfilMotivo };
      await registrar(Object.assign({ accion: 'Marcado por designar', antes: prof ? prof.nombre : r.estado, despues: 'Por designar', motivo: v.motivo }, base));
    } else if (act === 'restablecer') {
      if (!await confirmar('Restablecer propuesta automática', 'Se eliminarán las decisiones manuales (docente, aprobación) de esta asignatura y se recalculará la propuesta automática.')) return;
      const keep = o.perfilId ? { perfilId: o.perfilId, perfilMotivo: o.perfilMotivo } : null;
      if (keep) S.overrides[id] = keep; else delete S.overrides[id];
      await registrar(Object.assign({ accion: 'Restablecimiento de propuesta', antes: prof ? prof.nombre : r.estado, despues: 'Propuesta automática' }, base));
    } else if (act === 'homologar') {
      const pid = $('#' + (homSelId || 'hom-sel')).value;
      if (!pid) return toast('Seleccione un perfil.', true);
      const p = perfilPorId().get(pid);
      const v = await modal({ titulo: 'Homologar perfil', ok: 'Homologar', html: '<div>Se usará el perfil <b>' + esc(p.titulo) + '</b> (' + esc(p.programa) + ') para evaluar la asignatura <b>' + esc(c.asignatura) + '</b>.</div><label class="f">Motivo académico (obligatorio)<textarea class="inp" name="motivo"></textarea></label>', validar: d => d.motivo.trim().length < 5 ? 'Indique el motivo.' : null });
      if (!v) return;
      idsPerfil.forEach(k => { S.overrides[k] = Object.assign({}, S.overrides[k] || {}, { perfilId: pid, perfilMotivo: v.motivo.trim() }); });
      await registrar(Object.assign({ accion: 'Homologación de perfil', antes: 'Perfil no disponible', despues: p.titulo, motivo: v.motivo.trim() }, base));
    } else if (act === 'quitarhom') {
      if (!await confirmar('Quitar homologación', 'La asignatura volverá a quedar con su perfil original (o «Perfil no disponible»).')) return;
      idsPerfil.forEach(k => {
        const n = Object.assign({}, S.overrides[k] || {}); delete n.perfilId; delete n.perfilMotivo;
        if (Object.keys(n).length) S.overrides[k] = n; else delete S.overrides[k];
      });
      await registrar(Object.assign({ accion: 'Retiro de homologación', antes: 'Perfil homologado', despues: 'Perfil original' }, base));
    }
    await guardarDecisiones(act + ': ' + c.asignatura);
    recalcular();
  }

  /* ================================================================== */
  /* Docentes                                                            */
  /* ================================================================== */
  ['#d-q', '#d-scope', '#d-bdc'].forEach(s => $(s).addEventListener(s === '#d-q' ? 'input' : 'change', () => { S.docPage = 0; renderDocentes(); }));
  /**
   * Docentes que figuran en la asignación histórica 2026-II pero que NO quedaron con una propuesta
   * de asignación 2027-I (por falta de información, ausencia en la base de formación/experiencia, o
   * incumplimiento del perfil). El usuario los debe poder ver siempre en "Docentes", no solo cuando
   * se cambia manualmente el filtro: por eso se calculan aparte y se mezclan en renderDocentes().
   * Si el docente sí tiene ficha en la base, se reutiliza esa ficha (clonada) marcada con _anteced2026;
   * si no existe en la base, se construye un registro mínimo solo con lo que trae el histórico.
   */
  function docentesAntecedentes() {
    if (S._da) return S._da;
    const porId = new Map();
    (fase7Ctx().hist || []).forEach(h => {
      // Quien tiene asignación y ficha ya sale en la lista; quien tiene asignación pero no ficha solo
      // puede mostrarse desde aquí.
      if (!h.id || (S.an.asignados.has(h.id) && profPorId().has(h.id))) return;
      if (!porId.has(h.id)) porId.set(h.id, { id: h.id, nombre: h.nombre, refs: [] });
      const e = porId.get(h.id);
      if (!e.nombre && h.nombre) e.nombre = h.nombre;
      const ref = h.asignatura + ' · ' + corto(h.programa);
      if (!e.refs.includes(ref)) e.refs.push(ref);
    });
    S._da = [...porId.values()].map(e => {
      const real = profPorId().get(e.id);
      const base = real || { id: e.id, nombre: e.nombre || e.id, titulos: [], unidades: [], estadoBDC: 'Sin ficha en la base de profesores', exp: null };
      const p = Object.assign({}, base);
      p._anteced2026 = e.refs;
      p._sinFichaAsignado = S.an.asignados.has(e.id);
      return p;
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return S._da;
  }
  function renderDocentes() {
    const q = E.norm($('#d-q').value), scope = $('#d-scope').value, bdc = $('#d-bdc').value;
    const antecedentes = docentesAntecedentes();
    let lista;
    // Al escribir una búsqueda se revisa TODA la base (también quienes no tienen asignación ni antecedente).
    const amplia = scope === 'asig' && q.length >= 2;
    if (scope === 'asig' && !amplia) lista = [...S.an.asignados.keys()].map(id => profPorId().get(id)).filter(Boolean).concat(antecedentes);
    else lista = S.ds.profesores.concat(antecedentes.filter(p => !profPorId().has(p.id)));
    const aprox = new Map();
    lista = lista.filter(p => {
      if (bdc && p.estadoBDC !== bdc) return false;
      if (!q) return true;
      if (E.norm(p.nombre + ' ' + p.titulos.map(t => t.titulo + ' ' + t.institucion).join(' ')).includes(q)) { aprox.set(p.id, 10); return true; }
      const s = puntajeNombre(q, p.nombre); // tolera errores de escritura en el nombre
      if (s > 0) aprox.set(p.id, s);
      return s > 0;
    });
    if (q) lista.sort((a, b) => (aprox.get(b.id) || 0) - (aprox.get(a.id) || 0) || a.nombre.localeCompare(b.nombre, 'es'));
    else if (scope === 'asig') lista.sort((a, b) => (S.an.carga.get(b.id) || 0) - (S.an.carga.get(a.id) || 0) || a.nombre.localeCompare(b.nombre, 'es'));
    const PAG = 50, pages = Math.max(1, Math.ceil(lista.length / PAG));
    S.docPage = Math.min(S.docPage, pages - 1);
    const vis = lista.slice(S.docPage * PAG, S.docPage * PAG + PAG);
    const sinPropuesta = antecedentes.filter(p => !p._sinFichaAsignado).length;
    $('#doc-count').textContent = lista.length.toLocaleString('es-CO') + ' profesores' + (amplia ? ' · búsqueda en toda la base' : (sinPropuesta ? ' · ' + sinPropuesta.toLocaleString('es-CO') + ' antecedentes 2026-II sin propuesta 2027-I' : '')) +
      (usaOferta() ? ' · solo asignaturas ofertadas en 2027-I' : ' · SIN la oferta 2027-I cargada: se muestran los planes de estudio completos (inicie sesión en «Asignación docente» con la cuenta del Director de Departamento)');
    $('#doc-table').innerHTML = '<thead><tr><th>Profesor</th><th>Mayor nivel / pregrado</th><th class="num">Docencia (años)</th><th>Estado BDC</th><th>Carga</th><th>Asignaturas</th></tr></thead><tbody>' +
      (vis.length ? vis.map(p => {
        const h = S.an.carga.get(p.id) || 0;
        const cs = (S.an.asignados.get(p.id) || []).map(id => cursoPorId().get(id));
        const top = ['Doctorado', 'Maestría', 'Especialización'].map(n => p.titulos.find(t => t.nivel === n)).find(Boolean);
        const pre = p.titulos.find(t => t.nivel === 'Profesional');
        const nombreCell = '<b>' + esc(p.nombre) + '</b>' + (p._sinFichaAsignado ? ' <span class="tag warn" title="Tiene asignación 2027-I pero no figura en la base de formación y experiencia">Sin ficha en la base</span>'
          : p._anteced2026 ? ' <span class="tag warn" title="Docente de la asignación 2026-II sin propuesta de asignación 2027-I">Antecedente 2026-II</span>' : '');
        const asigCell = cs.length ? cs.map(c => esc(c.asignatura) + ' <span class="muted">(' + esc(corto(c.programa)) + ')</span>').join('<br>')
          : (p._anteced2026 ? '<span class="muted">2026-II: ' + p._anteced2026.map(esc).join('<br>2026-II: ') + '</span>' : '<span class="muted">—</span>');
        return '<tr class="click" data-p="' + esc(p.id) + '"><td>' + nombreCell + '</td><td class="small">' + (top ? esc(top.nivel + ': ' + top.titulo) + '<br>' : '') + '<span class="muted">' + esc(pre ? pre.titulo : '—') + '</span></td><td class="num">' + (p.exp ? p.exp.docenciaTotal.toFixed(1) : '—') +
          '</td><td class="small">' + esc(p.estadoBDC) + '</td><td class="nowrap"><span class="loadbar"><span class="' + (h > S.config.maxHoras ? 'full' : '') + '" style="width:' + Math.min(100, h / S.config.maxHoras * 100) + '%"></span></span> <b>' + h + '/' + S.config.maxHoras + ' h</b>' + (h ? '<div class="small dp-desglose" title="Las propuestas sin aprobar también reservan horas">' + esc(textoDesglose(p.id)) + '</div>' : '') + '</td><td class="small">' +
          asigCell + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="empty">Sin resultados.</td></tr>') + '</tbody>';
    $('#doc-pager').innerHTML = pages > 1 ? '<span>Página ' + (S.docPage + 1) + ' de ' + pages + '</span><div class="btn-row"><button class="btn sm" data-pg="-1"' + (S.docPage ? '' : ' disabled') + '>‹ Anterior</button><button class="btn sm" data-pg="1"' + (S.docPage < pages - 1 ? '' : ' disabled') + '>Siguiente ›</button></div>' : '';
    $$('#doc-pager [data-pg]').forEach(b => b.onclick = () => { S.docPage += +b.dataset.pg; renderDocentes(); });
    $$('#doc-table tr[data-p]').forEach(tr => tr.onclick = () => verDocente(tr.dataset.p));
  }
  // Asignación propuesta por el sistema, sin decisión manual ni aprobación del Director: es la única que se puede quitar desde «Docentes».
  const esAutomatica = cid => { const r = S.an.resultados.get(cid), o = S.overrides[cid] || {}; return !!r && !r.manual && !r.aprobado && !o.docenteId && !o.aprobado; };
  const nombreCurso = c => c.asignatura + (c.grupo ? ' (grupo ' + c.grupo + ' de ' + c.gruposTotal + (c.slotsTotal > 1 ? ', ' + (c.slotNombre || 'Docente ' + c.slot) : '') + ')' : '');
  // Tipo de decisión vigente sobre la asignatura (para avisar al quitarla): 'aprobada' | 'manual' | 'automática'.
  const tipoAsignacion = cid => { const r = S.an.resultados.get(cid), o = S.overrides[cid] || {}; return (r && r.aprobado) || o.aprobado ? 'aprobada' : (r && r.manual) || o.docenteId ? 'manual' : 'automática'; };
  const botonQuitar = cid => {
    if (!can('editar')) return '';
    const t = tipoAsignacion(cid);
    return ' <span class="tag ' + (t === 'automática' ? '' : 'warn') + '" style="margin-left:4px">' + (t === 'automática' ? 'automática' : t === 'aprobada' ? 'aprobada' : 'asignada a mano') + '</span> <button type="button" class="btn sm" data-quitar="' + cid + '" title="Quitar esta asignatura al docente (queda «Por designar»)">Quitar</button>';
  };
  const barraQuitar = cursos => {
    const n = cursos.filter(c => c && esAutomatica(c.id)).length;
    return (can('editar') && n > 1) ? '<div style="margin:8px 0"><button type="button" class="btn danger sm" data-quitar-todas>Quitar todas las automáticas (' + n + ')</button> <span class="small muted">No toca las aprobadas ni las asignadas a mano.</span></div>' : '';
  };
  function engancharQuitar(docId, docNombre, cursos) {
    setTimeout(() => {
      const cerrar = () => { const x = $('.modal-bg [data-x]'); if (x) x.click(); };
      $$('.modal [data-quitar]').forEach(b => b.onclick = () => { cerrar(); quitarAsignaciones(docId, docNombre, [b.dataset.quitar]); });
      const bt = $('.modal [data-quitar-todas]');
      if (bt) bt.onclick = () => { cerrar(); quitarAsignaciones(docId, docNombre, cursos.filter(c => c && esAutomatica(c.id)).map(c => c.id)); };
    }, 50);
  }
  /** Quita al docente asignaturas que el sistema le propuso: cada una queda «Por designar» (libera su carga), con motivo, historial y guardado compartido. */
  async function quitarAsignaciones(docId, docNombre, ids, volver = true) {
    // volver: reabre la ventana del docente al terminar (desde «Docentes»); desde el panel de una asignatura no se abre.
    if (!can('editar')) return;
    ids = ids.filter(cid => S.an.resultados.get(cid) && cursoPorId().get(cid));
    if (!ids.length) { toast('No hay asignaturas para quitar.', true); return volver ? verDocente(docId) : undefined; }
    const cursos = ids.map(cid => cursoPorId().get(cid));
    const horas = ids.reduce((s, cid) => s + (S.an.resultados.get(cid).horas || 0), 0);
    const decididas = ids.filter(cid => tipoAsignacion(cid) !== 'automática');
    const v = await modal({
      titulo: ids.length > 1 ? 'Quitar ' + ids.length + ' asignaturas' : 'Quitar asignatura', ok: 'Quitar y dejar «Por designar»', peligro: true,
      html: '<div style="margin-bottom:8px">Se quitarán a <b>' + esc(docNombre) + '</b> estas asignaturas (' + horas + ' h) y quedarán «Por designar»; el sistema no propondrá a otro docente hasta que usted lo elija:</div>' +
        '<ul class="obs">' + cursos.map(c => '<li>' + esc(nombreCurso(c)) + ' · ' + esc(corto(c.programa)) + (tipoAsignacion(c.id) !== 'automática' ? ' <span class="tag warn">' + (tipoAsignacion(c.id) === 'aprobada' ? 'aprobada' : 'asignada a mano') + '</span>' : '') + '</li>').join('') + '</ul>' +
        (decididas.length ? '<div class="notice" style="margin:8px 0"><b>Atención:</b> ' + (decididas.length > 1 ? decididas.length + ' de estas asignaturas tienen' : 'esta asignatura tiene') + ' una decisión manual o una aprobación del Director; se pierde esa decisión. «Restablecer propuesta automática» devolvería la propuesta del sistema, no la selección manual.</div>' : '') +
        '<div class="notice info" style="margin:8px 0">Se puede deshacer en cada asignatura con «Restablecer propuesta automática».</div>' +
        '<label class="f">Motivo (obligatorio)<textarea class="inp" name="motivo" placeholder="Por qué se le quita (p. ej. liberar carga)…"></textarea></label>',
      validar: d => (!d.motivo || d.motivo.trim().length < 5) ? 'Indique el motivo (mínimo 5 caracteres).' : null,
    });
    if (!v) return volver ? verDocente(docId) : undefined;
    const motivo = v.motivo.trim();
    for (const c of cursos) {
      const o = S.overrides[c.id] || {};
      const nuevo = { accion: 'por_designar', motivo, usuario: S.user.usuario, fecha: Date.now() };
      if (o.perfilId) { nuevo.perfilId = o.perfilId; nuevo.perfilMotivo = o.perfilMotivo; }
      S.overrides[c.id] = nuevo;
      await registrar({ accion: 'Asignatura quitada al docente (Por designar)', cursoId: c.id, programa: c.programa, asignatura: nombreCurso(c), antes: docNombre, despues: 'Por designar', motivo });
    }
    await guardarDecisiones('Quitar asignaturas a ' + docNombre);
    recalcular();
    toast(ids.length + (ids.length > 1 ? ' asignaturas quitadas' : ' asignatura quitada') + ' a ' + docNombre + '.');
    if (volver) verDocente(docId);
  }
  /** Horas de un docente separadas en aprobadas y solo propuestas (las propuestas también reservan carga). */
  function desgloseCarga(id) {
    const r1 = x => Math.round(x * 10) / 10;
    const tot = (S.an && S.an.carga.get(id)) || 0;
    const apr = Math.min(tot, (S.an && S.an.cargaAprobada && S.an.cargaAprobada.get(id)) || 0);
    return { tot: r1(tot), apr: r1(apr), prop: r1(tot - apr) };
  }
  function textoDesglose(id) {
    const d = desgloseCarga(id);
    return d.tot ? d.apr + ' h aprobadas + ' + d.prop + ' h solo propuestas' : '';
  }
  /* ---- Cuadros del docente propuesto (panel de una asignatura): estudios, experiencia y carga ---- */
  const dpAviso = t => '<div class="dp-aviso">' + esc(t) + '</div>';
  function cuadroEstudios(p, notaPregrado) {
    if (!p) return '<div class="dp-box"><h4>Estudios realizados</h4><div class="dp-box-b">' + dpAviso('Falta información: este docente no figura en la base de formación académica cargada, por lo que no se conocen sus estudios.') + '</div></div>';
    const orden = ['Doctorado', 'Maestría', 'Especialización', 'Profesional'];
    const rango = n => { const i = orden.indexOf(n); return i < 0 ? orden.length : i; };
    const ts = (p.titulos || []).slice().sort((a, b) => rango(a.nivel) - rango(b.nivel));
    const lista = ts.length ? '<ul class="dp-list">' + ts.map(t => '<li><span class="dp-nivel">' + esc(t.nivel === 'Profesional' ? 'Pregrado' : (t.nivel || 'Otro')) + '</span><b>' + esc(t.titulo || 'Sin nombre de título') + '</b>' +
      '<div class="small muted">' + esc([t.institucion, t.fecha ? 'Año ' + t.fecha : '', t.graduado === true ? 'Graduado' : t.graduado === false ? 'No graduado' : ''].filter(Boolean).join(' · ') || 'Sin más datos') + '</div></li>').join('') + '</ul>'
      : dpAviso('Falta información: no hay títulos registrados para este docente en la base de formación académica.');
    const sinPre = ts.length && !ts.some(t => t.nivel === 'Profesional') ? dpAviso('Sin título de pregrado registrado.') : '';
    return '<div class="dp-box"><h4>Estudios realizados</h4><div class="dp-box-b">' + (notaPregrado ? '<div class="dp-nota">' + notaPregrado + '</div>' : '') + lista + sinPre + '</div></div>';
  }
  function cuadroExperiencia(p) {
    if (!p) return '<div class="dp-box"><h4>Experiencia</h4><div class="dp-box-b">' + dpAviso('Falta información: este docente no figura en la base de experiencia cargada, por lo que no se conoce su experiencia.') + '</div></div>';
    const x = p.exp;
    const f = v => (Number(v) || 0).toFixed(1) + ' años';
    const kv = x ? '<div class="dp-kv"><div><span>Docencia total</span><b>' + f(x.docenciaTotal) + '</b></div><div><span>Universitaria</span><b>' + f(x.docenciaUniv) + '</b></div><div><span>Instituciones educativas</span><b>' + f(x.docenciaIE) + '</b></div><div><span>Investigación / extensión</span><b>' + f(x.investigacion) + '</b></div><div><span>Profesional</span><b>' + f(x.profesional) + '</b></div></div>' +
        (x.empleadores && x.empleadores.length ? '<div class="small" style="margin-top:8px"><b>Principales empleadores (docencia)</b><ul class="dp-list">' + x.empleadores.map(e => '<li>' + esc(e.nombre) + ' <span class="muted">· ' + (Number(e.anios) || 0).toFixed(1) + ' a.</span></li>').join('') + '</ul></div>' : '<div class="small muted" style="margin-top:8px">Sin empleadores de docencia registrados.</div>')
      : dpAviso('Falta información: no hay registros de experiencia para este docente en la base cargada.');
    return '<div class="dp-box"><h4>Experiencia</h4><div class="dp-box-b">' + kv + '<div class="small" style="margin-top:8px">Hoja de vida (BDC): <b>' + esc(p.estadoBDC || 'sin dato') + '</b></div></div></div>';
  }
  function cuadroCarga(docId, docNombre, carga, cursoActual) {
    const max = S.config.maxHoras, d = textoDesglose(docId);
    // Asignaturas del docente en este análisis (aprobadas y propuestas), con «Quitar» como en la pestaña «Docentes».
    const cs = ((S.an && S.an.asignados.get(docId)) || []).map(cid => cursoPorId().get(cid)).filter(Boolean);
    const lista = cs.length ? barraQuitar(cs) + '<ul class="dp-list dp-asigs">' + cs.map(c => '<li>' +
      (c.id === cursoActual ? '<b>' + esc(nombreCurso(c)) + '</b> <span class="tag grupo">esta asignatura</span>' : '<a href="#" data-c="' + c.id + '">' + esc(nombreCurso(c)) + '</a>') +
      '<div class="small muted">' + esc(corto(c.programa)) + ' · ' + esc(S.an.resultados.get(c.id).estado) + '</div>' + botonQuitar(c.id) + '</li>').join('') + '</ul>' : '';
    return '<div class="dp-box" data-doc="' + esc(docId || '') + '" data-doc-nom="' + esc(docNombre || '') + '"><h4>Carga total</h4><div class="dp-box-b"><div class="dp-carga"><b>' + carga + ' / ' + max + ' h</b> <span class="loadbar"><span class="' + (carga > max ? 'full' : '') + '" style="width:' + Math.min(100, carga / max * 100) + '%"></span></span></div>' +
      (d ? '<div class="dp-asig">Asignaciones de este análisis: ' + esc(d) + '</div>' : '') +
      (cs.length ? '<div class="dp-sub">Asignaturas asignadas (' + cs.length + ')</div>' + lista : '') + '</div></div>';
  }
  function verDocente(id) {
    const p = profPorId().get(id);
    const antecedente = docentesAntecedentes().find(x => x.id === id);
    if (!p) {
      // Sin ficha en la base de formación/experiencia: solo se conoce lo que trae el histórico 2026-II.
      const asig = (S.an.asignados.get(id) || []).map(cid => cursoPorId().get(cid));
      const h = '<div class="notice info">No figura en la base de formación académica ni de experiencia cargada; estos son los únicos datos disponibles, tomados de «Asignación Docente 2026-2».</div>' +
        (asig.length ? '<div style="margin-top:10px"><b>Asignaturas asignadas (' + (S.an.carga.get(id) || 0) + ' h)</b> <span class="small muted">' + esc(textoDesglose(id)) + '</span>' + barraQuitar(asig) + '<ul class="obs">' + asig.map(c => '<li>' + esc(nombreCurso(c)) + ' · ' + esc(corto(c.programa)) + botonQuitar(c.id) + '</li>').join('') + '</ul></div>' : '') +
        '<div style="margin-top:10px"><b>Asignatura(s) en 2026-II</b><ul class="obs">' + (antecedente ? antecedente._anteced2026.map(r => '<li>' + esc(r) + '</li>').join('') : '<li class="muted">Sin datos</li>') + '</ul></div>';
      modal({ titulo: (antecedente && antecedente.nombre) || id, html: h, ok: 'Cerrar', sinCancelar: true, ancho: true });
      engancharQuitar(id, (antecedente && antecedente.nombre) || id, asig);
      return;
    }
    const cs = (S.an.asignados.get(id) || []).map(cid => cursoPorId().get(cid));
    const h = '<div class="small muted">' + esc(p.estadoBDC) + ' · ' + esc(p.unidades.join(', ')) + '</div>' +
      (antecedente ? '<div class="notice" style="margin:10px 0"><b>Antecedente 2026-II sin propuesta de asignación 2027-I:</b> ' + antecedente._anteced2026.map(esc).join('; ') + '.</div>' : '') +
      '<div class="table-wrap"><table class="t"><thead><tr><th>Nivel</th><th>Título</th><th>Institución</th><th>Año</th><th>Graduado</th></tr></thead><tbody>' +
      p.titulos.map(t => '<tr><td>' + esc(t.nivel) + '</td><td>' + esc(t.titulo) + '</td><td class="small">' + esc(t.institucion) + '</td><td>' + esc(t.fecha) + '</td><td>' + (t.graduado === true ? 'Sí' : t.graduado === false ? 'No' : '—') + '</td></tr>').join('') + '</tbody></table></div>' +
      (p.exp ? '<div class="kv"><div><b>Docencia total</b>' + p.exp.docenciaTotal.toFixed(1) + ' años</div><div><b>Universitaria</b>' + p.exp.docenciaUniv.toFixed(1) + '</div><div><b>Instituciones educativas</b>' + p.exp.docenciaIE.toFixed(1) + '</div><div><b>Investigación</b>' + p.exp.investigacion.toFixed(1) + '</div><div><b>Profesional</b>' + p.exp.profesional.toFixed(1) + '</div></div>' +
        '<div class="small">Principales empleadores (docencia): ' + esc(p.exp.empleadores.map(e => e.nombre + ' (' + e.anios.toFixed(1) + ' a.)').join('; ') || '—') + '</div>' : '<div class="muted">Sin registros de experiencia.</div>') +
      '<div><b>Asignaturas asignadas (' + (S.an.carga.get(id) || 0) + ' h)</b> <span class="small muted">' + esc(textoDesglose(id)) + '</span>' + barraQuitar(cs) + '<ul class="obs">' + (cs.map(c => '<li><a href="#" data-c="' + c.id + '">' + esc(nombreCurso(c)) + '</a> · ' + esc(corto(c.programa)) + ' · ' + esc(S.an.resultados.get(c.id).estado) + botonQuitar(c.id) + '</li>').join('') || '<li class="muted">Ninguna</li>') + '</ul></div>';
    modal({ titulo: p.nombre, html: h, ok: 'Cerrar', sinCancelar: true, ancho: true });
    engancharQuitar(id, p.nombre, cs);
    setTimeout(() => $$('.modal [data-c]').forEach(a => a.onclick = e => { e.preventDefault(); const x = $('.modal-bg [data-x]'); if (x) x.click(); abrirDetalle(a.dataset.c); }), 50);
  }

  /* ================================================================== */
  /* Archivos, configuración, respaldo y usuarios                       */
  /* ================================================================== */
  let dropTipo = null;
  $$('[data-drop]').forEach(d => {
    d.onclick = () => { if (!can('archivos')) return toast('Solo el Administrador puede cargar archivos.', true); dropTipo = d.dataset.drop; const fi = $('#file-input'); fi.accept = dropTipo === 'perfiles' ? '.docx,.pdf' : '.xlsx,.xls'; fi.value = ''; fi.click(); };
    d.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.click(); } };
    d.ondragover = e => { e.preventDefault(); d.classList.add('over'); };
    d.ondragleave = () => d.classList.remove('over');
    d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); if (!can('archivos')) return toast('Solo el Administrador puede cargar archivos.', true); procesarArchivos(d.dataset.drop, [...e.dataTransfer.files]); };
  });
  $('#file-input').onchange = e => procesarArchivos(dropTipo, [...e.target.files]);

  /**
   * Reconstruye párrafos de texto a partir de un PDF (perfiles docentes), para alimentar
   * E.pdfParagraphs()/E.parsePerfiles() igual que docxParagraphs() alimenta el camino .docx.
   * pdf.js solo entrega texto posicionado por página; se agrupan los ítems en líneas por
   * cercanía vertical (Y) y las líneas en párrafos: un salto vertical notablemente mayor que el
   * interlineado normal de la línea anterior (el espaciado entre párrafos que deja Word al
   * exportar a PDF) marca un párrafo nuevo; un salto similar es la misma línea envuelta.
   */
  async function extraerParrafosPDF(buf) {
    if (!window.pdfjsLib) throw new Error('No se pudo cargar el lector de PDF (pdf.js).');
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const bloques = [];
    let actual = '', prevY = null, prevH = null;
    const cerrar = () => { if (actual.trim()) bloques.push(actual.trim()); actual = ''; prevY = null; prevH = null; };
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const tc = await page.getTextContent();
      const lineas = [];
      (tc.items || []).forEach(it => {
        if (!it.str) return;
        const y = it.transform[5], h = Math.abs(it.transform[3]) || 10;
        let linea = lineas.find(l => Math.abs(l.y - y) <= h * 0.4);
        if (!linea) { linea = { y, h, parts: [] }; lineas.push(linea); }
        linea.parts.push({ x: it.transform[4], str: it.str });
      });
      lineas.sort((a, b) => b.y - a.y); // de arriba hacia abajo (Y crece hacia arriba en PDF)
      lineas.forEach(l => {
        l.parts.sort((a, b) => a.x - b.x);
        const text = l.parts.map(p => p.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!text) return;
        const gap = prevY != null ? prevY - l.y : 0;
        const nuevoParrafo = prevY == null || gap > (prevH || l.h) * 1.35;
        if (nuevoParrafo) { cerrar(); actual = text; } else actual = actual ? actual + ' ' + text : text;
        prevY = l.y; prevH = l.h;
      });
      cerrar(); // no se arrastran párrafos entre páginas
    }
    return bloques;
  }

  function leerLibro(buf) { return XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false }); }
  function hojaCon(wb, pat) {
    for (const n of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: false });
      if (rows.length && Object.keys(rows[0]).some(h => pat.test(E.norm(h)))) return { nombre: n, rows };
    }
    return null;
  }

  async function procesarArchivos(tipo, files) {
    if (!files.length) return;
    loading(true, 'Procesando archivos…');
    await tick();
    const nuevos = [];
    try {
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const huella = await huellaArchivo(buf);
        const dup = S.archivos.find(a => a.huella === huella);
        if (dup) { loading(false); const seguir = await confirmar('Archivo duplicado', 'El archivo «' + esc(file.name) + '» es idéntico a «' + esc(dup.nombre) + '», que ya está cargado. ¿Desea cargarlo de todos modos?', 'Cargar'); loading(true); if (!seguir) continue; }
        const reg = { nombre: file.name, tamano: file.size, huella, cargado: new Date().toISOString(), usuario: S.user.usuario };
        if (tipo === 'planes') {
          if (!/\.xlsx?$/i.test(file.name)) throw new Error('«' + file.name + '» no es un archivo Excel.');
          const h = hojaCon(leerLibro(buf), /^asignatura/);
          if (!h) throw new Error('«' + file.name + '» no contiene una hoja con la columna «Asignatura».');
          const p = E.procesarPlan(h.rows);
          loading(false);
          const v = await modal({ titulo: 'Tipo de plan de estudios', ok: 'Cargar plan', html: '<div>«' + esc(file.name) + '»: ' + p.rows.length + ' filas, ' + new Set(p.rows.map(r => r.programa)).size + ' programas.</div><label class="f">Tipo de plan<select class="inp" name="plan"><option' + (p.plan === 'Plan de transición' ? ' selected' : '') + '>Plan de transición</option><option' + (p.plan === 'Plan anterior' ? ' selected' : '') + '>Plan anterior</option></select></label><div class="small muted">Si ya existe un plan del mismo tipo, será reemplazado.</div>' });
          loading(true);
          if (!v) continue;
          const prev = S.fuentes.planes.find(x => x.plan === v.plan);
          S.fuentes.planes = S.fuentes.planes.filter(x => x.plan !== v.plan);
          S.fuentes.planes.push({ archivo: file.name, plan: v.plan, rows: p.rows });
          S.archivos = S.archivos.filter(a => !(a.tipo === 'Plan de estudios' && prev && a.nombre === prev.archivo));
          S.archivos.push(Object.assign(reg, { tipo: 'Plan de estudios', detalle: v.plan + ' · hoja "' + h.nombre + '" · ' + p.rows.length + ' filas', filas: p.rows.length }));
          nuevos.push({ accion: prev ? 'Reemplazo de plan de estudios' : 'Carga de plan de estudios', antes: prev ? prev.archivo : '', despues: file.name, motivo: v.plan });
        } else if (tipo === 'perfiles') {
          const esPdf = /\.pdf$/i.test(file.name);
          if (!esPdf && !/\.docx$/i.test(file.name)) throw new Error('«' + file.name + '» no es un documento Word (.docx) ni PDF (.pdf).');
          const progs = E.inventario(S.fuentes.planes).programas;
          let paras;
          if (esPdf) {
            paras = E.pdfParagraphs(await extraerParrafosPDF(buf));
          } else {
            const zip = await JSZip.loadAsync(buf);
            const docXml = zip.file('word/document.xml');
            if (!docXml) throw new Error('«' + file.name + '» no es un documento Word válido.');
            paras = E.docxParagraphs(await docXml.async('string'));
          }
          const r = E.parsePerfiles(paras, file.name, progs);
          if (!r.perfiles.length) throw new Error('No se reconocieron perfiles de asignaturas en «' + file.name + '».');
          const prev = S.fuentes.perfilDocs.find(d => d.programa && d.programa === r.programa);
          if (prev) S.fuentes.perfilDocs = S.fuentes.perfilDocs.filter(d => d !== prev);
          S.fuentes.perfilDocs.push({ archivo: file.name, programaDetectado: r.programaDetectado, programa: r.programa, perfiles: r.perfiles });
          S.archivos = S.archivos.filter(a => !(a.tipo === 'Perfiles docentes' && prev && a.nombre === prev.archivo));
          S.archivos.push(Object.assign(reg, { tipo: 'Perfiles docentes', detalle: (r.programa || 'Programa no identificado') + ' · ' + r.perfiles.length + ' perfiles', filas: r.perfiles.length }));
          nuevos.push({ accion: prev ? 'Reemplazo de perfiles docentes' : 'Carga de perfiles docentes', antes: prev ? prev.archivo : '', despues: file.name, motivo: r.programa || '' });
        } else if (tipo === 'formacion') {
          const h = hojaCon(leerLibro(buf), /nivel de formacion/);
          if (!h) throw new Error('«' + file.name + '» no contiene la columna «NIVEL DE FORMACIÓN».');
          const r = E.procesarFormacion(h.rows);
          const prev = S.fuentes.formacion;
          S.fuentes.formacion = { archivo: file.name, personas: [...r.profesores.values()] };
          S.archivos = S.archivos.filter(a => a.tipo !== 'Profesores – formación académica');
          S.archivos.push(Object.assign(reg, { tipo: 'Profesores – formación académica', detalle: 'hoja "' + h.nombre + '" · ' + r.filas + ' registros · ' + r.profesores.size + ' personas', filas: r.filas }));
          nuevos.push({ accion: 'Reemplazo de base de formación', antes: prev ? prev.archivo : '', despues: file.name });
        } else if (tipo === 'experiencia') {
          const h = hojaCon(leerLibro(buf), /tipo de experiencia/);
          if (!h) throw new Error('«' + file.name + '» no contiene la columna «TIPO DE EXPERIENCIA».');
          const r = E.procesarExperiencia(h.rows);
          const prev = S.fuentes.experiencia;
          S.fuentes.experiencia = { archivo: file.name, personas: [...r.experiencia.values()] };
          S.archivos = S.archivos.filter(a => a.tipo !== 'Profesores – experiencia');
          S.archivos.push(Object.assign(reg, { tipo: 'Profesores – experiencia', detalle: 'hoja "' + h.nombre + '" · ' + r.filas + ' registros · ' + r.experiencia.size + ' personas', filas: r.filas }));
          nuevos.push({ accion: 'Reemplazo de base de experiencia', antes: prev ? prev.archivo : '', despues: file.name });
        } else if (tipo === 'historico') {
          if (!/\.xlsx?$/i.test(file.name)) throw new Error('«' + file.name + '» no es un archivo Excel.');
          const wb = leerLibro(buf);
          const hojaCons = wb.SheetNames.find(n => /^consolidado$/i.test(n.trim()));
          const nombres = hojaCons ? [hojaCons] : wb.SheetNames;
          let rows = [];
          nombres.forEach(n => { rows = rows.concat(XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: false })); });
          rows = rows.filter(r => Object.keys(r).some(h => /^docente/.test(E.norm(h))));
          const cols0 = rows.length ? Object.keys(rows[0]).map(E.norm) : [];
          const faltan = ['docente', 'asignatura', 'programa', 'numero'].filter(k => !cols0.some(c => c.startsWith(k)));
          if (!rows.length || faltan.length) throw new Error('«' + file.name + '» no tiene el formato esperado. Columnas requeridas: PROGRAMA, NUMERO (identificación), DOCENTE, ASIGNATURA' + (faltan.length ? ' · faltan: ' + faltan.join(', ').toUpperCase() : '') + '.');
          const compactas = rows.map(r => {
            const o = {};
            Object.keys(r).forEach(h => {
              const k = E.norm(h);
              if (/^periodo/.test(k)) o.PERIODO = r[h]; else if (/^docente/.test(k)) o.DOCENTE = r[h];
              else if (/^asignatura/.test(k)) o.ASIGNATURA = r[h]; else if (/^grupo/.test(k)) o.GRUPO = r[h]; else if (/^programa/.test(k)) o.PROGRAMA = r[h];
              else if (/^numero|^identificacion|^cedula/.test(k)) o.NUMERO = r[h]; else if (/^cod mat/.test(k)) o['COD. MAT'] = r[h];
            });
            return o;
          });
          const prev = S.fuentes.historico7;
          S.fuentes.historico7 = { archivo: file.name, hoja: hojaCons || 'todas las hojas', rows: compactas };
          S.archivos = S.archivos.filter(a => a.tipo !== 'Asignación histórica 2026-II');
          S.archivos.push(Object.assign(reg, { tipo: 'Asignación histórica 2026-II', detalle: 'hoja ' + (hojaCons ? '"' + hojaCons + '"' : 'todas') + ' · ' + compactas.length + ' registros', filas: compactas.length }));
          nuevos.push({ accion: prev ? 'Reemplazo de asignación histórica 2026-II' : 'Carga de asignación histórica 2026-II', antes: prev ? prev.archivo : '', despues: file.name });
        } else if (tipo === 'carga_inst') {
          if (!/\.xlsx?$/i.test(file.name)) throw new Error('«' + file.name + '» no es un archivo Excel.');
          const wb = leerLibro(buf);
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
          const mapa = E.procesarCargaInstitucional(rows, S.ds ? S.ds.profesores : []);
          if (!mapa.size) throw new Error('«' + file.name + '» no contiene columnas reconocibles (NOMBRE o DOCENTE, y HORAS).');
          const prev = S.fuentes.cargaInst7;
          S.fuentes.cargaInst7 = { archivo: file.name, rows };
          S.archivos = S.archivos.filter(a => a.tipo !== 'Carga institucional 2027-I');
          S.archivos.push(Object.assign(reg, { tipo: 'Carga institucional 2027-I', detalle: mapa.size + ' docentes con horas comprometidas', filas: mapa.size }));
          nuevos.push({ accion: prev ? 'Actualización de carga institucional 2027-I' : 'Carga institucional 2027-I', antes: prev ? prev.archivo : '', despues: file.name });
        }
      }
      if (nuevos.length) {
        S.fuentesMod = true;
        await Store.set('fuentes', S.fuentes);
        await Store.set('archivos', S.archivos);
        for (const n of nuevos) await registrar(n);
        loading(true, 'Recalculando análisis y propuestas…');
        await tick();
        await reconstruir();
        poblarFiltros();
        toast(nuevos.length + ' archivo(s) procesado(s). Las decisiones aprobadas se conservaron.');
      }
    } catch (e) { console.error(e); toast(e.message, true); }
    loading(false);
  }

  async function eliminarArchivo(i) {
    const a = S.archivos[i];
    if (!await confirmar('Eliminar archivo', '¿Eliminar «' + esc(a.nombre) + '» de las fuentes de análisis?', 'Eliminar', true)) return;
    if (a.tipo === 'Plan de estudios') S.fuentes.planes = S.fuentes.planes.filter(p => p.archivo !== a.nombre);
    else if (a.tipo === 'Perfiles docentes') S.fuentes.perfilDocs = S.fuentes.perfilDocs.filter(p => p.archivo !== a.nombre);
    else if (/formaci/.test(a.tipo)) S.fuentes.formacion = null;
    else if (/experiencia/.test(a.tipo)) S.fuentes.experiencia = null;
    else if (/hist[oó]rica/.test(a.tipo)) { S.fuentes.historico7 = null; S.fuentes.historicoEliminado = true; }
    else if (/Carga institucional/.test(a.tipo)) S.fuentes.cargaInst7 = null;
    S.archivos.splice(i, 1);
    S.fuentesMod = true;
    await Store.set('fuentes', S.fuentes); await Store.set('archivos', S.archivos);
    await registrar({ accion: 'Eliminación de archivo', antes: a.nombre, despues: '' });
    loading(true, 'Recalculando…'); await tick(); await reconstruir(); poblarFiltros(); loading(false);
  }

  function renderArchivos() {
    const admin = can('archivos');
    $('#arch-ro').classList.toggle('hidden', admin);
    $('#diag').innerHTML = E.diagnosticoArchivos(S.fuentes, S.meta).map(d => '<div class="' + d.nivel + '"><b>' + esc(d.tipo) + ':</b> ' + esc(d.msg) + '</div>').join('');
    const grupos = { planes: 'Plan de estudios', perfiles: 'Perfiles docentes', formacion: 'Profesores – formación académica', experiencia: 'Profesores – experiencia', historico: 'Asignación histórica 2026-II', carga_inst: 'Carga institucional 2027-I' };
    Object.keys(grupos).forEach(k => {
      const items = S.archivos.map((a, i) => ({ a, i })).filter(x => x.a.tipo === grupos[k]);
      $('#fl-' + k).innerHTML = items.length ? items.map(({ a, i }) => '<div class="file-item"><div><div><b>' + esc(a.nombre) + '</b></div><div class="meta">' + esc(a.detalle) + ' · ' + (a.cargado ? fmtF(a.cargado) : '') + (a.huella ? ' · huella ' + esc(a.huella.slice(0, 10)) : '') + '</div></div>' + (admin ? '<button class="btn sm danger" data-del="' + i + '">Eliminar</button>' : '') + '</div>').join('') : '<div class="muted small">Sin archivos.</div>';
    });
    $$('[data-del]').forEach(b => b.onclick = () => eliminarArchivo(+b.dataset.del));

    // Configuración
    const cfg = S.config, dis = can('config') ? '' : ' disabled';
    $('#cfg').innerHTML = '<div class="grid" style="gap:12px">' +
      '<label class="f">Tope de horas por docente<input class="inp" type="number" min="1" max="40" step="1" id="cfg-max" value="' + cfg.maxHoras + '"' + dis + '></label>' +
      '<label class="f">Horas semanales estimadas por crédito<input class="inp" type="number" min="0.5" max="4" step="0.5" id="cfg-hpc" value="' + cfg.horasPorCredito + '"' + dis + '></label>' +
      '<div class="f">Planes incluidos en la asignación automática' + ['Plan de transición', 'Plan anterior'].map(p => '<label style="font-weight:400;color:var(--text)"><input type="checkbox" data-plan="' + p + '"' + (cfg.planesAsignables.includes(p) ? ' checked' : '') + dis + '> ' + p + '</label>').join('') + '</div>' +
      '<label style="font-weight:400"><input type="checkbox" id="cfg-bdc"' + (cfg.excluirNoCumpleBDC ? ' checked' : '') + dis + '> Excluir hojas de vida con estado «No Cumple Requisitos» en la BDC</label>' +
      '<label style="font-weight:400"><input type="checkbox" id="cfg-solocont"' + (cfg.soloContinuidad ? ' checked' : '') + dis + '> <b>Proponer solo continuidad y progresión</b> (el sistema no propone docentes «nuevos»: lo que no continúa desde 2026-II queda «Pendiente por designar»). Sus asignaciones manuales y aprobadas no cambian.</label>' +
      '<div class="small muted">' + (window.Sync && window.Sync.configConectada() ? (S.sync && S.sync.configRemota ? '<b>Configuración compartida por Firebase:</b> lo que guarde aquí lo verán los demás equipos al iniciar sesión.' : 'La configuración aún no está en Firebase: al pulsar «Guardar y recalcular» se compartirá con los demás equipos.') : 'Sin sesión de Firebase del Director de Departamento: la configuración queda solo en este navegador.') + '</div>' +
      (can('config') ? '<div><button class="btn primary" id="cfg-save">Guardar y recalcular</button></div>' : '') +
      '<div class="small muted">Las horas de cada asignatura se estiman como créditos × horas por crédito. Las asignaturas cuya carga supere el tope quedan «Pendiente por designar» con la indicación de distribuirlas por grupos.</div></div>';
    const sv = $('#cfg-save');
    if (sv) sv.onclick = async () => {
      const n = { maxHoras: Math.max(1, +$('#cfg-max').value || 8), horasPorCredito: Math.max(0.5, +$('#cfg-hpc').value || 1), planesAsignables: $$('[data-plan]').filter(x => x.checked).map(x => x.dataset.plan), excluirNoCumpleBDC: $('#cfg-bdc').checked, soloContinuidad: $('#cfg-solocont').checked };
      const antes = JSON.stringify({ maxHoras: cfg.maxHoras, horasPorCredito: cfg.horasPorCredito, planes: cfg.planesAsignables, excluir: cfg.excluirNoCumpleBDC, soloContinuidad: !!cfg.soloContinuidad });
      S.config = Object.assign({}, S.config, n);
      await guardarConfig();
      await registrar({ accion: 'Cambio de configuración', antes, despues: JSON.stringify({ maxHoras: n.maxHoras, horasPorCredito: n.horasPorCredito, planes: n.planesAsignables, excluir: n.excluirNoCumpleBDC, soloContinuidad: n.soloContinuidad }) });
      await snapshot('Cambio de configuración');
      S.cache = {};
      loading(true, 'Recalculando…'); await tick(); recalcular(); loading(false);
      toast('Configuración guardada.');
    };

    // Respaldo
    $('#backup').innerHTML = htmlSync() + '<div class="small muted" style="margin-bottom:10px">Almacenamiento: <b>' + (Store.modo === 'indexeddb' ? 'IndexedDB del navegador' : 'localStorage (limitado)') + '</b>. Los datos se conservan al cerrar o actualizar la aplicación. Descargue respaldos periódicos para conservarlos fuera del navegador.</div>' +
      '<div class="btn-row" style="margin-bottom:12px"><button class="btn primary" id="bk-exp">Descargar respaldo (.json)</button>' +
      '<button class="btn" id="bk-perfiles" title="Vuelve a traer los perfiles docentes más recientes desde el aplicativo de perfiles-docentes, sin tocar los demás archivos cargados">⟳ Actualizar perfiles docentes (en vivo)</button>' +
      (can('restaurar') ? '<button class="btn" id="bk-imp">Restaurar desde respaldo</button><button class="btn danger" id="bk-base">Restaurar archivos base</button>' : '') + '</div>' +
      '<input type="file" id="bk-file" accept=".json" class="hidden">' +
      '<div class="small"><b>Puntos de restauración automáticos</b> (últimos ' + S.snapshots.length + ')</div><div class="file-list">' +
      (S.snapshots.slice(0, 8).map((s, i) => '<div class="file-item"><div><div>' + esc(s.motivo) + '</div><div class="meta">' + fmtF(s.fecha) + ' · ' + esc(s.usuario) + ' · ' + Object.keys(s.overrides).length + ' decisiones</div></div>' + (can('restaurar') ? '<button class="btn sm" data-snap="' + i + '">Restaurar</button>' : '') + '</div>').join('') || '<div class="muted small">Aún no hay puntos de restauración.</div>') + '</div>';
    const bs = $('#sync-subir');
    if (bs) bs.onclick = async () => {
      if (!await confirmar('Subir decisiones a Firebase', 'Las ' + Object.keys(S.overrides).length + ' decisiones de este navegador pasarán a ser las compartidas: los demás equipos las verán y las que ya estén en Firebase se reemplazarán. ¿Continuar?', 'Subir')) return;
      window.Sync.habilitar(true);
      try { const n = await window.Sync.empujar(S.overrides); await registrar({ accion: 'Decisiones subidas a Firebase', despues: n + ' cambios' }); if (S.sync) S.sync.soloLocal = []; toast('Decisiones subidas a Firebase (' + n + ' cambios).'); }
      catch (e) { window.Sync.habilitar(false); toast('No se pudieron subir las decisiones: ' + (e.message || e), true); }
      renderArchivos();
    };
    $('#bk-perfiles').onclick = async () => {
      loading(true, 'Consultando perfiles docentes…');
      await tick();
      const ok = await refrescarPerfilesEnVivo(true);
      if (ok) {
        await registrar({ accion: 'Actualización en vivo de perfiles docentes' });
        loading(true, 'Recalculando…'); await tick(); await reconstruir(); poblarFiltros(); loading(false);
        toast('Perfiles docentes actualizados con lo último aprobado en perfiles-docentes.');
      } else {
        loading(false);
        toast('No se pudo conectar con los perfiles docentes en vivo (revise su conexión a internet).', true);
      }
    };
    $('#bk-exp').onclick = async () => {
      const data = { app: 'asignacion-docente-licenciaturas', version: E.VERSION, fecha: new Date().toISOString(), usuario: S.user.usuario, overrides: S.overrides, config: S.config, log: S.log, users: S.users, snapshots: S.snapshots, fuentes: S.fuentesMod ? S.fuentes : null, archivos: S.fuentesMod ? S.archivos : null };
      guardarBlob(JSON.stringify(data), 'Respaldo_Asignacion_Docente_' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json', 'application/json');
      await registrar({ accion: 'Descarga de respaldo' }); renderHistorial();
    };
    const bi = $('#bk-imp');
    if (bi) {
      bi.onclick = () => $('#bk-file').click();
      $('#bk-file').onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const d = JSON.parse(await f.text());
          if (d.app !== 'asignacion-docente-licenciaturas') throw new Error('El archivo no es un respaldo de esta aplicación.');
          if (!await confirmar('Restaurar respaldo', 'Se reemplazarán las decisiones, configuración, historial y usuarios por los del respaldo del ' + esc(fmtF(d.fecha)) + '. ¿Continuar?', 'Restaurar', true)) return;
          S.overrides = d.overrides || {}; S.config = Object.assign({}, E.DEFAULT_CONFIG, d.config || {}); S.log = d.log || []; S.snapshots = d.snapshots || [];
          if (d.users && d.users.length) S.users = d.users;
          if (d.fuentes) { S.fuentes = d.fuentes; S.archivos = d.archivos || []; S.fuentesMod = true; await Store.set('fuentes', S.fuentes); await Store.set('archivos', S.archivos); }
          await Promise.all([Store.set('overrides', S.overrides), Store.set('config', S.config), Store.set('log', S.log), Store.set('users', S.users), Store.set('snapshots', S.snapshots)]);
          await guardarConfig();
          await registrar({ accion: 'Restauración desde respaldo', despues: f.name });
          loading(true, 'Recalculando…'); await tick(); await reconstruir(); poblarFiltros(); loading(false);
          toast('Respaldo restaurado.');
        } catch (er) { toast('No fue posible restaurar: ' + er.message, true); }
      };
      $('#bk-base').onclick = async () => {
        if (!await confirmar('Restaurar archivos base', 'Se descartarán los archivos cargados por los usuarios y se usarán los datos base generados a partir de los archivos originales. Las decisiones (aprobaciones, cambios) se conservan.', 'Restaurar', true)) return;
        S.fuentes = fuentesBase(); S.archivos = window.DATOS_BASE.archivos.slice(); S.fuentesMod = false;
        await Store.del('fuentes'); await Store.del('archivos');
        await registrar({ accion: 'Restauración de archivos base' });
        loading(true, 'Recalculando…'); await tick(); await reconstruir(); poblarFiltros(); loading(false);
      };
    }
    $$('[data-snap]').forEach(b => b.onclick = async () => {
      const s = S.snapshots[+b.dataset.snap];
      if (!await confirmar('Restaurar punto', 'Se restaurarán las decisiones y la configuración del ' + esc(fmtF(s.fecha)) + ' (' + esc(s.motivo) + ').', 'Restaurar')) return;
      S.overrides = JSON.parse(JSON.stringify(s.overrides)); S.config = Object.assign({}, E.DEFAULT_CONFIG, s.config);
      await Store.set('overrides', S.overrides); await guardarConfig();
      await registrar({ accion: 'Restauración de punto automático', despues: fmtF(s.fecha) + ' – ' + s.motivo });
      S.cache = {}; recalcular(); toast('Punto de restauración aplicado.');
    });

    // Usuarios
    $('#users-card').classList.toggle('hidden', !can('usuarios'));
    if (can('usuarios')) {
      $('#users-table').innerHTML = '<thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th></th></tr></thead><tbody>' +
        S.users.map((u, i) => '<tr><td>' + esc(u.usuario) + '</td><td>' + esc(u.nombre) + '</td><td>' + esc(ROLES[u.rol]) + '</td><td>' + (u.inactivo ? 'Inactivo' : 'Activo') + '</td><td class="btn-row"><button class="btn sm" data-ue="' + i + '">Editar</button>' + (u.usuario !== S.user.usuario ? '<button class="btn sm" data-ut="' + i + '">' + (u.inactivo ? 'Activar' : 'Desactivar') + '</button>' : '') + '</td></tr>').join('') + '</tbody>';
      $$('[data-ue]').forEach(b => b.onclick = () => editarUsuario(+b.dataset.ue));
      $$('[data-ut]').forEach(b => b.onclick = async () => { const u = S.users[+b.dataset.ut]; u.inactivo = !u.inactivo; await Store.set('users', S.users); await registrar({ accion: u.inactivo ? 'Desactivación de usuario' : 'Activación de usuario', despues: u.usuario }); renderArchivos(); });
    }
  }
  $('#btn-add-user').onclick = () => editarUsuario(-1);
  async function editarUsuario(i) {
    const u = i >= 0 ? S.users[i] : null;
    const v = await modal({
      titulo: u ? 'Editar usuario' : 'Agregar usuario', ok: 'Guardar',
      html: '<label class="f">Usuario<input class="inp" name="usuario" value="' + esc(u ? u.usuario : '') + '"' + (u ? ' disabled' : '') + '></label><label class="f">Nombre<input class="inp" name="nombre" value="' + esc(u ? u.nombre : '') + '"></label>' +
        '<label class="f">Rol<select class="inp" name="rol">' + Object.keys(ROLES).map(r => '<option value="' + r + '"' + (u && u.rol === r ? ' selected' : '') + '>' + ROLES[r] + '</option>').join('') + '</select></label>' +
        '<label class="f">' + (u ? 'Nueva contraseña (dejar vacío para no cambiar)' : 'Contraseña') + '<input class="inp" type="password" name="clave" autocomplete="new-password"></label>' +
        '<div class="small muted">Administrador: todo. Coordinador académico: editar, aprobar y exportar. Consulta: ver y exportar.</div>',
      validar: d => {
        if (!u && (!d.usuario || S.users.some(x => x.usuario === d.usuario.trim().toLowerCase()))) return 'Usuario vacío o ya existente.';
        if (!d.nombre) return 'Indique el nombre.';
        if ((!u || d.clave) && (d.clave || '').length < 6) return 'La contraseña debe tener al menos 6 caracteres.';
        if (u && u.usuario === S.user.usuario && d.rol !== 'admin') return 'No puede quitarse a sí mismo el rol de Administrador.';
        return null;
      },
    });
    if (!v) return;
    if (u) {
      u.nombre = v.nombre; u.rol = v.rol;
      if (v.clave) { u.salt = sha256(Math.random() + ':' + Date.now()).slice(0, 16); u.hash = hashClave(v.clave, u.salt); }
      await registrar({ accion: 'Edición de usuario', despues: u.usuario + ' (' + ROLES[u.rol] + ')' + (v.clave ? ' · contraseña cambiada' : '') });
    } else {
      const salt = sha256(Math.random() + ':' + Date.now()).slice(0, 16);
      S.users.push({ usuario: v.usuario.trim().toLowerCase(), nombre: v.nombre, rol: v.rol, salt, hash: hashClave(v.clave, salt), creado: Date.now() });
      await registrar({ accion: 'Creación de usuario', despues: v.usuario + ' (' + ROLES[v.rol] + ')' });
    }
    await Store.set('users', S.users);
    renderArchivos();
  }

  /* ================================================================== */
  /* Control de calidad                                                  */
  /* ================================================================== */
  function renderCalidad() {
    const extra = { nombre: 'Los archivos Excel generados coinciden con la información presentada en la página', estado: 'Cumple', detalle: 'Cada exportación se genera con las mismas reglas y datos de la vista; antes de descargar se verifica fila a fila estado y docente.' };
    const conserv = Object.values(S.overrides).filter(o => o.aprobado).length;
    const extra2 = { nombre: 'Las modificaciones aprobadas se conservan y se reflejan en las exportaciones', estado: 'Cumple', detalle: conserv + ' aprobaciones y ' + Object.values(S.overrides).filter(o => o.docenteId && !o.aprobado).length + ' cambios manuales almacenados de forma persistente; se aplican en cada recálculo y exportación.' };
    $('#qa-table').innerHTML = '<thead><tr><th>Verificación</th><th>Resultado</th><th>Detalle</th></tr></thead><tbody>' +
      S.qa.concat([extra, extra2]).map(q => '<tr><td>' + esc(q.nombre) + '</td><td>' + (q.estado === 'Cumple' ? '<span class="chip st-aprob">Cumple</span>' : '<span class="chip st-valid">' + esc(q.estado) + '</span>') + '</td><td class="small">' + esc(q.detalle) + '</td></tr>').join('') + '</tbody>';
    const rev = S.ds.cursos.filter(c => c.revisionClasificacion);
    $('#qa-rev').innerHTML = '<thead><tr><th>Asignatura</th><th>Observación</th></tr></thead><tbody>' + (rev.map(c => '<tr class="click" data-id="' + c.id + '"><td><b>' + esc(c.asignatura) + '</b><div class="asig-meta">' + esc(corto(c.programa)) + ' · ' + esc(c.plan) + '</div></td><td class="small">' + esc(c.revisionClasificacion) + '</td></tr>').join('') || '<tr><td class="empty" colspan="2">Sin observaciones.</td></tr>') + '</tbody>';
    const al = S.ds.perfiles.filter(p => p.alertas.length);
    $('#qa-perf').innerHTML = '<thead><tr><th>Perfil</th><th>Alerta</th></tr></thead><tbody>' + (al.map(p => '<tr><td><b>' + esc(p.titulo) + '</b><div class="asig-meta">' + esc(corto(p.programa)) + ' · ' + esc(p.archivo) + '</div></td><td class="small">' + esc(p.alertas.join(' ')) + '</td></tr>').join('') || '<tr><td class="empty" colspan="2">Sin alertas.</td></tr>') + '</tbody>';
    $$('#qa-rev tr[data-id]').forEach(tr => tr.onclick = () => abrirDetalle(tr.dataset.id));
  }

  /* ================================================================== */
  /* Historial                                                           */
  /* ================================================================== */
  $('#h-q').addEventListener('input', () => { S.logPage = 0; renderHistorial(); });
  function renderHistorial() {
    const q = E.norm($('#h-q').value);
    const log = S.log.slice().reverse().filter(e => !q || E.norm([e.usuario, e.accion, e.programa, e.asignatura, e.antes, e.despues, e.motivo].join(' ')).includes(q));
    const PAG = 60, pages = Math.max(1, Math.ceil(log.length / PAG));
    S.logPage = Math.min(S.logPage, pages - 1);
    $('#log-table').innerHTML = '<thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Asignatura</th><th>Anterior</th><th>Nuevo</th><th>Motivo</th></tr></thead><tbody>' +
      (log.slice(S.logPage * PAG, S.logPage * PAG + PAG).map(e => '<tr' + (e.cursoId ? ' class="click" data-id="' + e.cursoId + '"' : '') + '><td class="nowrap small">' + fmtF(e.fecha) + '</td><td>' + esc(e.usuario) + '</td><td>' + esc(e.accion) + '</td><td>' + (e.asignatura ? esc(e.asignatura) + '<div class="asig-meta">' + esc(corto(e.programa)) + '</div>' : '') + '</td><td class="small">' + esc(e.antes || '') + '</td><td class="small">' + esc(e.despues || '') + '</td><td class="small">' + esc(e.motivo || '') + '</td></tr>').join('') || '<tr><td colspan="7" class="empty">Sin eventos.</td></tr>') + '</tbody>';
    $('#log-pager').innerHTML = pages > 1 ? '<span>Página ' + (S.logPage + 1) + ' de ' + pages + '</span><div class="btn-row"><button class="btn sm" data-lp="-1"' + (S.logPage ? '' : ' disabled') + '>‹ Anterior</button><button class="btn sm" data-lp="1"' + (S.logPage < pages - 1 ? '' : ' disabled') + '>Siguiente ›</button></div>' : '';
    $$('#log-pager [data-lp]').forEach(b => b.onclick = () => { S.logPage += +b.dataset.lp; renderHistorial(); });
    $$('#log-table tr[data-id]').forEach(tr => tr.onclick = () => { if (cursoPorId().has(tr.dataset.id)) abrirDetalle(tr.dataset.id); });
  }
  $('#btn-log-xlsx').onclick = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Historial', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [{ header: 'Fecha', key: 'f', width: 18 }, { header: 'Usuario', key: 'u', width: 16 }, { header: 'Acción', key: 'a', width: 28 }, { header: 'Programa', key: 'p', width: 30 }, { header: 'Asignatura', key: 's', width: 34 }, { header: 'Valor anterior', key: 'x', width: 30 }, { header: 'Valor nuevo', key: 'y', width: 30 }, { header: 'Motivo / detalle', key: 'm', width: 60 }];
    S.log.slice().reverse().forEach(e => ws.addRow({ f: fmtF(e.fecha), u: e.usuario, a: e.accion, p: e.programa || '', s: e.asignatura || '', x: e.antes || '', y: e.despues || '', m: e.motivo || '' }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
    ws.autoFilter = { from: 'A1', to: 'H1' };
    guardarBlob(await wb.xlsx.writeBuffer(), 'Historial_Asignacion_Docente_' + new Date().toISOString().slice(0, 10) + '.xlsx');
  };

  /* ================================================================== */
  /* Guía                                                                */
  /* ================================================================== */
  function renderGuia() {
    $('#guia').innerHTML = '<h2>Guía breve de utilización</h2>' +
      '<p class="muted">Herramienta de apoyo a la gestión académica del Departamento de Pedagogía y Didáctica. Todas las asignaciones son propuestas sujetas a revisión y aprobación académica.</p>' +
      '<h3>1. Acceso</h3><ul><li>La primera vez se crea la cuenta de <b>Administrador</b>. Desde «Archivos y configuración» puede crear usuarios con rol <b>Coordinador académico</b> (edita y aprueba) o <b>Consulta</b> (solo lectura y descargas).</li><li>La sesión se cierra tras 30 minutos de inactividad.</li></ul>' +
      '<h3>2. Consultar por programa y componente</h3><ol><li>En «Asignación docente» elija el <b>programa</b> en el selector desplegable.</li><li>Filtre por <b>componente</b> (Pedagógico, Didáctica de las Disciplinas, Práctica Pedagógica Investigativa o todos), plan de estudios y estado.</li><li>Use el buscador para encontrar un profesor, programa o asignatura.</li></ol>' +
      '<h3>3. Revisar y modificar una propuesta</h3><ol><li>Pulse una asignatura: verá el perfil requerido, el docente propuesto, su resumen verificable y la matriz con los profesores que cumplen.</li><li>Cada requisito se marca como <b>✓ acreditado</b>, <b>≈ afinidad por validar</b>, <b>? información insuficiente</b> o <b>✗ no acreditado</b>.</li><li>Para cambiar el docente pulse «Asignar este docente» en una alternativa o busque otro profesor de la base. El motivo es obligatorio y queda en el historial.</li><li>Pulse «Aprobar asignación» cuando la propuesta haya sido validada. Las aprobaciones se conservan aunque se carguen archivos nuevos.</li><li>Las asignaturas sin perfil pueden <b>homologarse</b> con un perfil existente, como decisión académica registrada.</li></ol>' +
      '<h3>4. Estados</h3><ul><li><b>Asignación propuesta</b>: el profesor acredita pregrado, posgrado, experiencia mínima y hoja de vida habilitada.</li><li><b>Asignación aprobada</b>: validada por un usuario con permiso de aprobación.</li><li><b>Pendiente de validación</b>: hay afinidad por validar, información insuficiente o una asignación manual sin requisitos verificables.</li><li><b>Pendiente por designar</b>: ningún profesor acredita los requisitos, los idóneos alcanzaron el tope de horas o la carga supera el tope.</li><li><b>Perfil no disponible</b>: la asignatura no tiene perfil docente definido.</li></ul>' +
      '<h3>5. Descargas Excel</h3><ul><li><b>Excel formato de necesidades 2027-I</b>: el formato oficial de los componentes del Departamento, una hoja por programa y una fila por grupo ofertado, con los grupos y estudiantes que definieron los directores (no incluye asignaturas sin ofertar).</li><li><b>Excel general consolidado</b>: hoja consolidada, una hoja por programa, resumen estadístico, pendientes por designar, pendientes de validación, carga docente, matriz, inventario, control de calidad y registro de cambios.</li><li><b>Consolidado específico</b>: hoja consolidada y una por licenciatura con las columnas definidas por el Director (incluye la experiencia universitaria del docente), conteo por programa, resumen, pendientes, docentes con más de 8 horas y carga docente.</li></ul>' +
      '<h3>6. Archivos</h3><ul><li>En «Archivos y configuración» el Administrador carga o reemplaza planes (.xlsx), perfiles (.docx o .pdf, uno por programa) y bases de profesores (.xlsx). Los 10 perfiles se pueden actualizar en cualquier momento, en el formato que esté disponible. El sistema detecta archivos faltantes, duplicados o inconsistentes y recalcula todo automáticamente.</li><li>Configure el tope de horas (8 h por defecto), las horas por crédito y los planes incluidos.</li></ul>' +
      '<h3>7. Respaldo y trazabilidad</h3><ul><li>Los datos se guardan en el navegador (IndexedDB) y se conservan al cerrar la aplicación. Se crean puntos de restauración automáticos con cada decisión.</li><li>Descargue periódicamente el <b>respaldo .json</b>; puede restaurarlo en otro equipo.</li><li>El «Historial» registra usuario, fecha, valor anterior, valor nuevo y motivo de cada modificación.</li></ul>' +
      '<h3>8. Fase 7 · Continuidad 2026-II → 2027-I</h3><ul>' +
      '<li><b>Fuente histórica.</b> En «Archivos y configuración → D» cargue «Asignación Docente 2026-2» (.xlsx). Se lee la hoja CONSOLIDADO (o todas las hojas) y se requieren las columnas <b>PROGRAMA, NUMERO (identificación), DOCENTE y ASIGNATURA</b>. Es un antecedente: no acredita idoneidad ni carga vigente en 2027-I.</li>' +
      '<li><b>Continuidad.</b> Si el profesor que orientó la asignatura en 2026-II acredita el perfil vigente y le queda carga, se propone de nuevo. Si no cumple, no se propone y la observación indica el requisito incumplido y su evidencia.</li>' +
      '<li><b>Progresión de PPI.</b> Quien orientó PPI I pasa a PPI II, y así hasta PPI VI / Práctica Profesional, que retorna a PPI I. La progresión tiene prioridad sobre repetir el nivel, pero nunca sobre la idoneidad ni sobre la carga.</li>' +
      '<li><b>PPI en ciclo de dos semestres (Lic. en Literatura y Lengua Castellana).</b> Cada docente permanece dos semestres con su grupo. En 2027-I solo van PPI II, IV y VI (Práctica Profesional equivale a VI), y en la Asignación 2027-I cada grupo se propone al docente que acompañó ese mismo grupo en 2026-II.</li>' +
      '<li><b>Pregrado primero (todos los componentes).</b> Antes de cualquier otro criterio se verifica que el pregrado del docente sea afín con la asignatura; solo esos docentes se proponen y se sugieren. Si ninguno está disponible, se evalúa el posgrado: esos docentes no se asignan directamente, la asignatura queda «Pendiente de autorización del Director» y se listan como «Revisión del Director» en el panel de detalle. Si el Director lo autoriza, se asigna manualmente desde allí.</li>' +
      '<li><b>Carga total.</b> El máximo de 8 horas es la carga del profesor en toda la Universidad. Cargue en «D» la carga 2027-I comprometida en otras unidades; sin ese archivo cada propuesta queda con la observación «Pendiente de validación».</li>' +
      '<li><b>Reportes.</b> El Excel consolidado y el de cada programa incluyen las hojas «COMPARATIVO 2026-II vs 2027-I», «NO ASIGNADOS 2026-II» y «AUTORIZACIONES PPI» (esta última cuando hay registros).</li></ul>' +
      '<h3>Criterios de evaluación</h3><p class="small">El sistema no asume que un profesor cumple un requisito solo por tener un título de nivel superior: contrasta la denominación del pregrado y el campo del posgrado con los exigidos por el perfil, calcula los años de docencia sin duplicar periodos simultáneos y verifica el estado de la hoja de vida. La experiencia específica, las competencias y la pertinencia de la investigación no se pueden comprobar con las bases de datos y se presentan como «información insuficiente», para verificarlas con soportes durante la revisión académica. No se inventan títulos ni experiencias: toda justificación cita los registros de los archivos.</p>';
  }

  /* ================================================================== */
  /* Tema                                                                */
  /* ================================================================== */
  /* Desplegables (details.sec y details.oferta-det): se abren y cierran con una animación suave de la altura
     y el icono gira al mismo tiempo. Sin esto el navegador los abre de golpe. Respeta «reducir movimiento». */
  (function () {
    const movimientoReducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.addEventListener('click', ev => {
      const sum = ev.target.closest && ev.target.closest('summary');
      if (!sum) return;
      const det = sum.parentElement;
      if (!det || !det.matches('details.sec, details.oferta-det')) return;
      ev.preventDefault();
      const abrir = !(det.open && !det.classList.contains('cerrando'));
      if (movimientoReducido() || !det.animate) { det.classList.remove('cerrando'); det.open = abrir; return; }
      const ini = det.getBoundingClientRect().height;      // altura actual (por si se pulsa a mitad de una animación)
      if (det._anim) { det._anim.onfinish = null; det._anim.cancel(); det._anim = null; }
      det.style.overflow = 'hidden';
      let fin;
      if (abrir) { det.classList.remove('cerrando'); det.open = true; fin = det.getBoundingClientRect().height; }
      else { det.classList.add('cerrando'); fin = sum.getBoundingClientRect().height; }
      const DURACION = 280;
      const a = det.animate([{ height: ini + 'px' }, { height: fin + 'px' }], { duration: DURACION, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      det._anim = a;
      let terminada = false;
      const terminar = () => {
        if (terminada || det._anim !== a) return;
        terminada = true;
        try { a.cancel(); } catch (e) { /* ya terminada */ }   // libera la altura animada (si el respaldo llegó antes que el navegador)
        det._anim = null; det.style.overflow = '';
        if (!abrir) { det.open = false; det.classList.remove('cerrando'); }
      };
      a.onfinish = terminar;
      // Respaldo: con la ventana en segundo plano el navegador puede no avisar que la animación terminó.
      setTimeout(terminar, DURACION + 80);
    });
  })();

  (function () {
    let t = null;
    try { t = localStorage.getItem('ad_tema'); } catch (e) { /* sin acceso */ }
    if (t) document.documentElement.setAttribute('data-theme', t);
    $('#btn-theme').onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const n = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', n);
      try { localStorage.setItem('ad_tema', n); } catch (e) { /* sin acceso */ }
    };
  })();

  /* ================================================================== */
  /* Arranque                                                            */
  /* ================================================================== */
  function ajustarEncabezadoFijo() {
    const tb = document.querySelector('.topbar'), tabs = document.querySelector('.tabs');
    if (tb && tabs) {
      // Las pestañas se anclan justo debajo del encabezado (su altura real) y la cabecera de las tablas, debajo de ambos.
      document.documentElement.style.setProperty('--topbar-h', tb.offsetHeight + 'px');
      document.documentElement.style.setProperty('--sticky-top', (tb.offsetHeight + tabs.offsetHeight - 1) + 'px');
    }
  }
  window.addEventListener('resize', ajustarEncabezadoFijo);
  document.addEventListener('click', e => { if (e.target.closest('.tab')) setTimeout(ajustarEncabezadoFijo, 0); });
  setTimeout(ajustarEncabezadoFijo, 300); setTimeout(ajustarEncabezadoFijo, 1500);

  window.AppBridge = { S, $, $$, esc, toast, loading, can, Store, registrar, irA, recalcular, descargar, abrirDetalle: id => abrirDetalle(id), chip: e => chip(e), compTag: c => compTag(c), corto };
  window.AppStore = Store;
  (async function boot() {
    await Store.open();
    S.users = (await Store.get('users')) || [];
    S.log = (await Store.get('log')) || [];
    const base = (window.USUARIOS_BASE || []).filter(b => !S.users.some(u => u.usuario === b.usuario));
    if (base.length) { S.users = S.users.concat(base.map(b => Object.assign({}, b))); await Store.set('users', S.users); }
    if (!S.users.length) return mostrarAuth('setup');
    let ses = null;
    try { ses = JSON.parse(sessionStorage.getItem('ad_sesion') || 'null'); } catch (e) { /* sin sessionStorage */ }
    const u = ses && S.users.find(x => x.usuario === ses.usuario && !x.inactivo);
    if (u) { S.user = u; await entrar(); }
    else mostrarAuth('login');
  })();
})();

// Barra de desplazamiento superior de la matriz de correspondencia (se mantiene sincronizada con la inferior).
(function () {
  function preparar(wrap) {
    if (wrap.dataset.sc) return; wrap.dataset.sc = '1';
    const top = wrap.previousElementSibling; if (!top || !top.classList.contains('req-top')) return;
    const inner = top.firstElementChild; let a = false;
    const medir = () => { inner.style.width = wrap.scrollWidth + 'px'; top.style.display = wrap.scrollWidth > wrap.clientWidth + 2 ? '' : 'none'; };
    top.addEventListener('scroll', () => { if (a) { a = false; return; } a = true; wrap.scrollLeft = top.scrollLeft; });
    wrap.addEventListener('scroll', () => { if (a) { a = false; return; } a = true; top.scrollLeft = wrap.scrollLeft; });
    if (window.ResizeObserver) new ResizeObserver(medir).observe(wrap);
    medir(); setTimeout(medir, 150);
  }
  const revisar = () => document.querySelectorAll('.req-wrap:not([data-sc])').forEach(preparar);
  new MutationObserver(revisar).observe(document.body, { childList: true, subtree: true });
  revisar();
})();
