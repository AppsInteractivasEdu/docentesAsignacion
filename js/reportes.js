/*
 * Generación de reportes Excel (ExcelJS) – compartido por la aplicación web y el script de generación.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.Reportes = factory(root.Engine);
})(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';
  const EST = Engine.EST;

  const AZUL = 'FF1F3864', AZUL_CLARO = 'FFDCE6F2', BLANCO = 'FFFFFFFF', GRIS = 'FFF2F2F2';
  const FILL_ESTADO = {};
  FILL_ESTADO[EST.PROP] = 'FFDDEBF7';
  FILL_ESTADO[EST.APROB] = 'FFE2EFDA';
  FILL_ESTADO[EST.PEND] = 'FFFCE4D6';
  FILL_ESTADO[EST.SINP] = 'FFEDEDED';
  FILL_ESTADO[EST.VALID] = 'FFFFF2CC';
  FILL_ESTADO[EST.VALDOC] = 'FFFFF2CC';
  FILL_ESTADO[EST.DIR] = 'FFF8CBAD';
  const FILL_REQ = { A: 'FFE2EFDA', C: 'FFE2EFDA', F: 'FFFFF2CC', I: 'FFFFF2CC', N: 'FFFCE4D6' };

  const COLS_ASIG = [
    { h: 'Programa académico', k: 'programa', w: 26 },
    { h: 'Componente académico', k: 'componente', w: 20 },
    { h: 'Código de asignatura', k: 'codigo', w: 14 },
    { h: 'Nombre de la asignatura', k: 'asignatura', w: 32 },
    { h: 'Docente asignado', k: 'docente', w: 26 },
    { h: 'Perfil del docente', k: 'perfilDocente', w: 60 },
    { h: 'Perfil requerido por la asignatura', k: 'perfilRequerido', w: 70 },
    { h: 'Correspondencia con el perfil', k: 'correspondencia', w: 45 },
    { h: 'Estado de asignación', k: 'estado', w: 20 },
    { h: 'Observaciones y justificación', k: 'observaciones', w: 80 },
    { h: 'Plan de estudios', k: 'plan', w: 16 },
    { h: 'Semestre', k: 'semestre', w: 9 },
    { h: 'Créditos', k: 'creditos', w: 9 },
    { h: 'Horas estimadas', k: 'horas', w: 10 },
    { h: 'Puntaje de pertinencia (0-100)', k: 'puntaje', w: 12 },
    { h: 'Alternativas (orden de pertinencia)', k: 'alternativas', w: 40 },
    { h: 'Perfil asociado (documento)', k: 'perfilAsociado', w: 34 },
    { h: 'Asignación manual', k: 'manual', w: 10 },
    { h: 'Docente 2026-II (antecedente)', k: 'docente2026', w: 28 },
    { h: 'Tipo de asignación', k: 'tipoAsignacion', w: 16 },
    { h: 'Carga total proyectada 2027-I (h)', k: 'cargaTotal', w: 14 },
    { h: 'Docentes para revisión del Director', k: 'revisionDirector', w: 44 },
    // Solo aparecen en lo que se exporta desde la Asignación 2027-I (un archivo por grupo ofertado).
    { h: 'Grupo', k: 'grupoTxt', w: 14, opc: true },
    { h: 'Acuerdo académico', k: 'acuerdo', w: 34, opc: true },
  ];

  function fmtFecha(d) {
    d = d ? new Date(d) : new Date();
    const p = n => String(n).padStart(2, '0');
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function hoja(wb, nombre, titulo, subtitulo, cols, filas, opts) {
    opts = opts || {};
    cols = cols.filter(c => !c.opc || filas.some(f => f[c.k] !== undefined && f[c.k] !== ''));
    const ws = wb.addWorksheet(nombre.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4, xSplit: opts.xSplit || 0 }], properties: { defaultRowHeight: 15 } });
    ws.columns = cols.map(c => ({ key: c.k, width: c.w }));
    ws.mergeCells(1, 1, 1, Math.min(cols.length, 8));
    ws.getCell(1, 1).value = titulo;
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: AZUL } };
    ws.mergeCells(2, 1, 2, Math.min(cols.length, 8));
    ws.getCell(2, 1).value = subtitulo;
    ws.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF595959' } };
    const hr = ws.getRow(4);
    cols.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = c.h;
      cell.font = { bold: true, color: { argb: BLANCO } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FF8EA9DB' } } };
    });
    hr.height = 34;
    filas.forEach((f, idx) => {
      const row = ws.getRow(5 + idx);
      cols.forEach((c, i) => {
        const v = typeof c.k === 'function' ? c.k(f) : f[c.k];
        const cell = row.getCell(i + 1);
        cell.value = v == null ? '' : v;
        if (c.fmt && typeof v === 'number') cell.numFmt = c.fmt;
        cell.alignment = { vertical: 'top', wrapText: true };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFBFBFBF' } } };
      });
      if (opts.estadoCol) {
        const cell = row.getCell(opts.estadoCol);
        const fill = FILL_ESTADO[cell.value];
        if (fill) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; cell.font = { bold: true }; }
      }
      if (opts.onRow) opts.onRow(row, f);
    });
    if (filas.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filas.length, column: cols.length } };
    else ws.getCell(5, 1).value = 'Sin registros.';
    ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
    return ws;
  }

  function subtitulo(ctx, extra) {
    return 'Generado: ' + fmtFecha(ctx.fecha) + ' · Departamento de Pedagogía y Didáctica · Propuesta sujeta a revisión y aprobación académica' + (extra ? ' · ' + extra : '');
  }

  function hojaAsignacion(wb, ctx, nombre, titulo, filas) {
    return hoja(wb, nombre, titulo, subtitulo(ctx, filas.length + ' asignaturas'), COLS_ASIG, filas, { estadoCol: 9, xSplit: 4 });
  }

  function filasMatriz(ctx, filtro) {
    const out = [];
    const profPorId = new Map(ctx.ds.profesores.map(p => [p.id, p]));
    const perfilPorId = new Map(ctx.ds.perfiles.map(p => [p.id, p]));
    ctx.ds.cursos.filter(filtro || (() => true)).forEach(c => {
      const r = ctx.an.resultados.get(c.id);
      const base = { programa: c.programa, plan: c.plan, componente: c.componente, asignatura: c.asignatura, estado: r.estado };
      if (!c.perfilId) { out.push(Object.assign({}, base, { rol: '—', docente: 'Perfil no disponible' })); return; }
      const perfil = perfilPorId.get(c.perfilId);
      const lista = [];
      if (r.docenteId) lista.push({ rol: r.manual ? 'Asignado (manual)' : 'Propuesto', id: r.docenteId });
      r.alternativas.forEach((a, i) => lista.push({ rol: 'Alternativa ' + (i + 1), id: a.id }));
      if (!lista.length) { out.push(Object.assign({}, base, { rol: '—', docente: 'Por designar', pre: r.observaciones[0] || '' })); return; }
      lista.forEach(x => {
        const p = profPorId.get(x.id);
        if (!p) {
          if (x.id === r.docenteId && r.docenteNombre) out.push(Object.assign({}, base, { rol: x.rol, docente: r.docenteNombre + (r.esContinuidad ? ' (caso especial de continuidad, sin ficha en la base)' : ' (elegido por el Director, sin ficha en la base)'), puntaje: '', nivel: '', carga: ctx.an.carga.get(x.id) || 0 }));
          return;
        }
        const ev = Engine.evaluar(perfil, p, ctx.an.config);
        const L = q => q ? (Engine.R[q.s] + ' — ' + q.det) : '';
        out.push(Object.assign({}, base, {
          rol: x.rol, docente: p.nombre, puntaje: ev.score, nivel: Engine.nivelCorrespondencia(ev),
          pre: L(ev.pre), pos: L(ev.pos), exp: L(ev.exp), esp: L(ev.expEsp), inv: L(ev.inv), comp: L(ev.comp), bdc: L(ev.bdc),
          otros: (ev.otros || []).map(o => o.nombre + ': ' + Engine.R[o.s]).join('; '),
          carga: ctx.an.carga.get(x.id) || 0, _ev: ev,
        }));
      });
    });
    return out;
  }

  const COLS_MATRIZ = [
    { h: 'Programa académico', k: 'programa', w: 26 }, { h: 'Plan', k: 'plan', w: 14 }, { h: 'Componente', k: 'componente', w: 18 },
    { h: 'Asignatura', k: 'asignatura', w: 30 }, { h: 'Rol', k: 'rol', w: 14 }, { h: 'Docente', k: 'docente', w: 26 },
    { h: 'Puntaje', k: 'puntaje', w: 9 }, { h: 'Nivel de correspondencia', k: 'nivel', w: 18 },
    { h: 'Formación de pregrado', k: 'pre', w: 45 }, { h: 'Formación posgradual', k: 'pos', w: 45 }, { h: 'Experiencia docente', k: 'exp', w: 38 },
    { h: 'Experiencia específica', k: 'esp', w: 38 }, { h: 'Experiencia investigativa', k: 'inv', w: 38 }, { h: 'Competencias', k: 'comp', w: 30 },
    { h: 'Hoja de vida (BDC)', k: 'bdc', w: 26 }, { h: 'Otros requisitos', k: 'otros', w: 26 }, { h: 'Carga asignada (h)', k: 'carga', w: 10 },
    { h: 'Estado de la asignatura', k: 'estado', w: 20 },
  ];
  function pintarMatriz(row, f) {
    if (!f._ev) return;
    const m = { 9: f._ev.pre, 10: f._ev.pos, 11: f._ev.exp, 12: f._ev.expEsp, 13: f._ev.inv, 14: f._ev.comp, 15: f._ev.bdc };
    Object.keys(m).forEach(k => { const q = m[k]; if (q && FILL_REQ[q.s]) row.getCell(+k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_REQ[q.s] } }; });
    if (/^Propuesto|^Asignado/.test(f.rol)) row.getCell(5).font = { bold: true };
  }
  function hojaMatriz(wb, ctx, filtro) {
    const filas = filasMatriz(ctx, filtro);
    const ws = hoja(wb, 'Matriz de correspondencia', 'Matriz de correspondencia perfil requerido – perfil del docente',
      subtitulo(ctx, 'Verde: acreditado · Amarillo: afinidad por validar / información insuficiente · Naranja: no acreditado'), COLS_MATRIZ, filas, { estadoCol: 18, onRow: pintarMatriz, xSplit: 6 });
    return ws;
  }

  const COLS_INV = [
    { h: 'Programa académico', k: 'programa', w: 30 }, { h: 'Plan de estudios', k: 'plan', w: 16 }, { h: 'Componente académico', k: 'componente', w: 24 },
    { h: 'Componente en el plan oficial', k: 'componenteOficial', w: 30 }, { h: 'Código', k: c => c.codigo || 'Sin código en el plan', w: 14 },
    { h: 'Asignatura', k: 'asignatura', w: 40 }, { h: 'Semestre', k: 'semestre', w: 9 }, { h: 'Créditos', k: 'creditos', w: 9 },
    { h: 'Prerrequisitos', k: 'prerrequisitos', w: 30 }, { h: 'Perfil docente', k: c => c.perfilId ? (c.perfilMatch === 'exacta' ? 'Disponible' : 'Disponible por equivalencia') : 'No disponible', w: 18 },
    { h: 'Revisión de clasificación / observaciones', k: c => [c.revisionClasificacion, c.perfilNota].filter(Boolean).join(' '), w: 60 },
  ];
  function hojaInventario(wb, ctx, cursos) {
    return hoja(wb, 'Inventario asignaturas', 'Inventario de asignaturas – componentes Pedagógico, Didáctica de las Disciplinas y PPI',
      subtitulo(ctx, cursos.length + ' asignaturas'), COLS_INV, cursos, { xSplit: 1 });
  }

  function hojaResumen(wb, ctx) {
    const st = ctx.stats;
    const ws = wb.addWorksheet('Resumen', { properties: { defaultRowHeight: 16 } });
    ws.columns = [{ width: 46 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 16 }, { width: 12 }];
    ws.getCell('A1').value = 'Resumen general de asignación docente – Licenciaturas';
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: AZUL } };
    ws.getCell('A2').value = subtitulo(ctx);
    ws.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF595959' } };
    const kpis = [
      ['Número total de programas analizados', st.programas],
      ['Total de asignaturas identificadas (3 componentes)', st.total],
      ['Asignaturas – Componente Pedagógico', st.porComp[Engine.COMP.PED]],
      ['Asignaturas – Didáctica de las Disciplinas', st.porComp[Engine.COMP.DID]],
      ['Asignaturas – Práctica Pedagógica Investigativa', st.porComp[Engine.COMP.PPI]],
      ['Asignaturas con docente propuesto (propuesta, aprobada o en validación)', st.conDocente],
      ['Asignaturas en estado "Asignación propuesta"', st.porEstado[EST.PROP]],
      ['Asignaturas en estado "Asignación aprobada"', st.porEstado[EST.APROB]],
      ['Asignaturas pendientes de validación', st.porEstado[EST.VALID]],
      ['Asignaturas pendientes de validación documental', st.porEstado[EST.VALDOC]],
      ['Asignaturas pendientes de autorización del Director', st.porEstado[EST.DIR]],
      ['Asignaturas pendientes por designar', st.pendientes],
      ['Asignaturas sin perfil docente disponible', st.sinPerfil],
      ['Porcentaje de asignaturas con asignación aprobada', st.pctAprobadas / 100],
      ['Docentes con carga asignada', st.docentes],
      ['Tope de carga por docente (horas)', ctx.an.config.maxHoras],
      ['Horas estimadas por crédito', ctx.an.config.horasPorCredito],
    ];
    ws.getCell('A4').value = 'Indicador'; ws.getCell('B4').value = 'Valor';
    ['A4', 'B4'].forEach(a => { ws.getCell(a).font = { bold: true, color: { argb: BLANCO } }; ws.getCell(a).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } }; });
    kpis.forEach((k, i) => {
      ws.getCell(5 + i, 1).value = k[0];
      const c = ws.getCell(5 + i, 2);
      c.value = k[1];
      if (/Porcentaje/.test(k[0])) c.numFmt = '0.0%';
      c.font = { bold: true };
      if (i % 2) { ws.getCell(5 + i, 1).fill = ws.getCell(5 + i, 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS } }; }
    });
    let r0 = 5 + kpis.length + 2;
    ws.getCell(r0, 1).value = 'Distribución por programa';
    ws.getCell(r0, 1).font = { bold: true, size: 12, color: { argb: AZUL } };
    const enc = ['Programa', 'Total', 'Pedagógico', 'Didáctica', 'PPI', EST.PROP, EST.APROB, EST.VALID, EST.PEND, EST.SINP, EST.VALDOC, EST.DIR, '% aprobada'];
    enc.forEach((h, i) => { const c = ws.getCell(r0 + 1, i + 1); c.value = h; c.font = { bold: true, color: { argb: BLANCO } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } }; c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; });
    ws.getRow(r0 + 1).height = 32;
    st.porPrograma.forEach((p, i) => {
      const vals = [p.programa, p.total, p[Engine.COMP.PED], p[Engine.COMP.DID], p[Engine.COMP.PPI], p[EST.PROP], p[EST.APROB], p[EST.VALID], p[EST.PEND], p[EST.SINP], p[EST.VALDOC], p[EST.DIR], p.total ? p[EST.APROB] / p.total : 0];
      vals.forEach((v, j) => { const c = ws.getCell(r0 + 2 + i, j + 1); c.value = v; if (j === 12) c.numFmt = '0.0%'; });
    });
    const rt = r0 + 2 + st.porPrograma.length;
    ws.getCell(rt, 1).value = 'Total';
    for (let j = 2; j <= 12; j++) {
      const col = String.fromCharCode(64 + j);
      ws.getCell(rt, j).value = { formula: 'SUM(' + col + (r0 + 2) + ':' + col + (rt - 1) + ')' };
    }
    ws.getCell(rt, 13).value = { formula: 'IF(B' + rt + '=0,0,G' + rt + '/B' + rt + ')' }; ws.getCell(rt, 13).numFmt = '0.0%';
    for (let j = 1; j <= 13; j++) { ws.getCell(rt, j).font = { bold: true }; ws.getCell(rt, j).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_CLARO } }; }
    ws.getCell(rt + 2, 1).value = 'Nota: todas las asignaciones tienen carácter de propuesta y están sujetas a revisión y aprobación académica. La valoración distingue requisitos acreditados, no acreditados e información insuficiente.';
    ws.getCell(rt + 2, 1).font = { italic: true, size: 9 };
    return ws;
  }

  function hojaCarga(wb, ctx) {
    const profPorId = new Map(ctx.ds.profesores.map(p => [p.id, p]));
    const cursoPorId = new Map(ctx.ds.cursos.map(c => [c.id, c]));
    const filas = [...ctx.an.asignados.entries()].map(([id, cs]) => {
      const p = profPorId.get(id);
      const r0 = !p && cs[0] ? ctx.an.resultados.get(cs[0]) : null;
      return {
        docente: p ? p.nombre : ((r0 && r0.docenteNombre) || id), horas: ctx.an.carga.get(id) || 0, n: cs.length,
        asignaturas: cs.map(cid => { const c = cursoPorId.get(cid); return c.asignatura + ' – ' + c.programa.replace('Licenciatura en ', 'Lic. ') + ' (' + ctx.an.resultados.get(cid).horas + ' h)'; }).join('\n'),
        estado: p ? p.estadoBDC : '', resumen: p ? Engine.resumenProfesor(p) : '',
      };
    }).sort((a, b) => b.horas - a.horas || a.docente.localeCompare(b.docente, 'es'));
    return hoja(wb, 'Carga docente', 'Carga asignada por docente (tope ' + ctx.an.config.maxHoras + ' h)', subtitulo(ctx, filas.length + ' docentes'),
      [{ h: 'Docente', k: 'docente', w: 30 }, { h: 'Horas asignadas', k: 'horas', w: 10 }, { h: 'N.º asignaturas', k: 'n', w: 10 },
        { h: 'Asignaturas', k: 'asignaturas', w: 70 }, { h: 'Estado BDC', k: 'estado', w: 20 }, { h: 'Perfil del docente', k: 'resumen', w: 80 }], filas,
      { onRow: (row, f) => { if (f.horas > ctx.an.config.maxHoras) row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE4D6' } }; } });
  }

  function hojaPendientes(wb, ctx, filas) {
    const pend = filas.filter(f => f.docente === 'Por designar' || f.estado === EST.PEND || f.estado === EST.SINP);
    return hoja(wb, 'Pendientes por designar', 'Asignaturas sin docente asignado (pendientes por designar y sin perfil)', subtitulo(ctx, pend.length + ' asignaturas'),
      [COLS_ASIG[0], COLS_ASIG[1], COLS_ASIG[2], COLS_ASIG[3], COLS_ASIG[10], { h: 'Créditos', k: 'creditos', w: 9 }, { h: 'Horas estimadas', k: 'horas', w: 10 },
        { h: 'Estado de asignación', k: 'estado', w: 20 }, { h: 'Razón / observaciones', k: 'observaciones', w: 90 }, { h: 'Candidatos para revisión', k: 'alternativas', w: 40 }],
      pend, { estadoCol: 8, xSplit: 4 });
  }

  /* ---------------- Fase 7: comparativo 2026-II vs 2027-I, no asignados y autorizaciones PPI ---------------- */
  const TIPO_TXT = { 'continuidad': 'Continuidad', 'progresión': 'Progresión', 'nueva': 'Nueva', 'pendiente': 'Pendiente' };
  const CORR_TXT = { A: 'Cumple', F: 'No cumple (afinidad, otra disciplina)', C: 'No cumple (vía alterna, otra disciplina)', N: 'No cumple', I: 'No verificable' };

  function filasComparativo(ctx, programa) {
    const aut = (ctx.fase7 && ctx.fase7.autorizaciones) || [];
    return ctx.filas.filter(f => !programa || f.programa === programa).map(f => {
      const x = f.f7 || {};
      const prev = x.prev26 || [];
      const origen = x.origen;
      const esPPI = f.componente === Engine.COMP.PPI;
      const a = esPPI && f.docenteId ? aut.find(e => e.docenteId === f.docenteId && Engine.progN(e.programa) === Engine.progN(f.programa) && e.nivelNum === Engine.nivelPPI(f.asignatura)) : null;
      return {
        programa: f.programa, componente: f.componente,
        asig26: origen ? origen.asignatura : (prev.length ? f.asignatura : ''),
        doc26: origen ? origen.nombre : prev.join('; '),
        asig27: f.asignatura, doc27: f.docente,
        perfil: f.perfilRequerido, corr: f.correspondencia,
        tipo: TIPO_TXT[x.tipo] || '', carga: x.cargaTotal != null ? x.cargaTotal : '', estado: f.estado, obs: f.observaciones,
        pregrado: esPPI ? (x.pregrado || '') : '', corrDisc: esPPI && x.preS ? CORR_TXT[x.preS] : '',
        nOrig: x.nivelOrigen ? Engine.ROMANO(x.nivelOrigen) : '', nDest: esPPI && Engine.nivelPPI(f.asignatura) ? Engine.ROMANO(Engine.nivelPPI(f.asignatura)) : '',
        excep: a ? 'Sí' : (esPPI ? 'No' : ''), just: a ? a.justificacion : '', decision: a ? a.director + ' — ' + a.decision : '', fechaDec: a ? a.fecha : '',
      };
    });
  }
  function hojaComparativo(wb, ctx, programa) {
    const filas = filasComparativo(ctx, programa);
    return hoja(wb, 'COMPARATIVO 2026-II vs 2027-I', 'Comparativo 2026-II vs 2027-I' + (programa ? ' – ' + programa : ''), subtitulo(ctx, filas.length + ' asignaturas'),
      [{ h: 'Programa', k: 'programa', w: 26 }, { h: 'Componente', k: 'componente', w: 18 }, { h: 'Asignatura 2026-II', k: 'asig26', w: 30 }, { h: 'Profesor 2026-II', k: 'doc26', w: 28 },
        { h: 'Asignatura propuesta 2027-I', k: 'asig27', w: 32 }, { h: 'Profesor propuesto 2027-I', k: 'doc27', w: 28 }, { h: 'Perfil requerido', k: 'perfil', w: 60 }, { h: 'Cumplimiento', k: 'corr', w: 45 },
        { h: 'Tipo de asignación', k: 'tipo', w: 14 }, { h: 'Carga total proyectada (h)', k: 'carga', w: 12 }, { h: 'Estado', k: 'estado', w: 22 }, { h: 'Observaciones', k: 'obs', w: 80 },
        { h: 'PPI: pregrado del profesor', k: 'pregrado', w: 34 }, { h: 'PPI: correspondencia disciplinar', k: 'corrDisc', w: 26 }, { h: 'PPI: nivel de origen', k: 'nOrig', w: 10 }, { h: 'PPI: nivel de destino', k: 'nDest', w: 10 },
        { h: 'PPI: autorización excepcional', k: 'excep', w: 12 }, { h: 'PPI: justificación', k: 'just', w: 40 }, { h: 'PPI: decisión del Director', k: 'decision', w: 32 }, { h: 'PPI: fecha de la decisión', k: 'fechaDec', w: 14 }],
      filas, { estadoCol: 11, xSplit: 3, onRow: (row, f) => { if (f.carga !== '' && f.carga > ctx.an.config.maxHoras) row.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE4D6' } }; } });
  }
  function hojaNoAsignados(wb, ctx, programa) {
    const na = ((ctx.fase7 && ctx.fase7.noAsignados) || []).filter(x => !programa || x.programa === programa);
    return hoja(wb, 'NO ASIGNADOS 2026-II', 'Profesores de 2026-II sin propuesta de continuidad o progresión en 2027-I' + (programa ? ' – ' + programa : ''), subtitulo(ctx, na.length + ' casos'),
      [{ h: 'Programa', k: 'programa', w: 30 }, { h: 'Componente', k: 'componente', w: 18 }, { h: 'Profesor 2026-II', k: 'docente', w: 30 }, { h: 'Asignatura 2026-II', k: 'asig26', w: 34 },
        { h: 'Asignatura evaluada 2027-I', k: 'asig27', w: 34 }, { h: 'Causa', k: 'causa', w: 28 }, { h: 'Detalle verificable', k: 'detalle', w: 90 }], na);
  }
  function hojaAutorizaciones(wb, ctx, programa) {
    const au = ((ctx.fase7 && ctx.fase7.autorizaciones) || []).filter(x => !programa || x.programa === programa);
    return hoja(wb, 'AUTORIZACIONES PPI', 'Autorizaciones excepcionales de PPI (decisión del Director del Departamento)' + (programa ? ' – ' + programa : ''), subtitulo(ctx, au.length + ' registros'),
      [{ h: 'Fecha de la decisión', k: 'fecha', w: 14 }, { h: 'Profesor', k: 'docente', w: 30 }, { h: 'Título de pregrado', k: 'titulo', w: 36 }, { h: 'Programa de destino', k: 'programa', w: 34 }, { h: 'Nivel de PPI', k: 'nivel', w: 10 },
        { h: 'Justificación académica', k: 'justificacion', w: 60 }, { h: 'Director', k: 'director', w: 28 }, { h: 'Decisión', k: 'decision', w: 12 }, { h: 'Registrado por', k: 'registradoPor', w: 18 }], au);
  }
  function hojasFase7(wb, ctx, programa) {
    if (!ctx.fase7 || !ctx.fase7.activo) return;
    hojaComparativo(wb, ctx, programa);
    hojaNoAsignados(wb, ctx, programa);
    if (((ctx.fase7.autorizaciones) || []).filter(x => !programa || x.programa === programa).length) hojaAutorizaciones(wb, ctx, programa);
  }

  function hojaValidacion(wb, ctx, filas) {
    const v = filas.filter(f => f.estado === EST.VALID);
    return hoja(wb, 'Pendientes de validación', 'Asignaturas con docente pendiente de validación', subtitulo(ctx, v.length + ' asignaturas'), COLS_ASIG, v, { estadoCol: 9, xSplit: 4 });
  }

  function hojaCalidad(wb, ctx) {
    return hoja(wb, 'Control de calidad', 'Validación y control de calidad (fase 6)', subtitulo(ctx),
      [{ h: 'Verificación', k: 'nombre', w: 70 }, { h: 'Resultado', k: 'estado', w: 14 }, { h: 'Detalle', k: 'detalle', w: 100 }], ctx.qa,
      { onRow: (row, f) => { row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f.estado === 'Cumple' ? 'FFE2EFDA' : 'FFFFF2CC' } }; } });
  }

  function hojaRegistro(wb, ctx) {
    const log = (ctx.log || []).slice().reverse();
    return hoja(wb, 'Registro de cambios', 'Trazabilidad de modificaciones', subtitulo(ctx, log.length + ' eventos'),
      [{ h: 'Fecha', k: e => fmtFecha(e.fecha), w: 17 }, { h: 'Usuario', k: 'usuario', w: 18 }, { h: 'Acción', k: 'accion', w: 22 }, { h: 'Programa', k: 'programa', w: 26 },
        { h: 'Asignatura', k: 'asignatura', w: 30 }, { h: 'Valor anterior', k: 'antes', w: 28 }, { h: 'Valor nuevo', k: 'despues', w: 28 }, { h: 'Motivo / detalle', k: 'motivo', w: 60 }], log);
  }

  function nuevoLibro(ExcelJS, titulo) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'App Asignación Docente – Departamento de Pedagogía y Didáctica';
    wb.title = titulo;
    wb.created = new Date();
    return wb;
  }

  const ordenar = (a, b) => a.programa.localeCompare(b.programa, 'es') || Engine.COMP_ORDEN.indexOf(a.componente) - Engine.COMP_ORDEN.indexOf(b.componente) || (a.plan || '').localeCompare(b.plan || '', 'es') * -1;

  function libroPrograma(ExcelJS, ctx, programa) {
    const wb = nuevoLibro(ExcelJS, 'Asignación docente – ' + programa);
    const filas = ctx.filas.filter(f => f.programa === programa);
    hojaAsignacion(wb, ctx, 'Asignación', 'Propuesta de asignación docente – ' + programa, filas);
    hojaMatriz(wb, ctx, c => c.programa === programa);
    hojaInventario(wb, ctx, ctx.ds.cursos.filter(c => c.programa === programa));
    hojaPendientes(wb, ctx, filas);
    hojasFase7(wb, ctx, programa);
    return wb;
  }

  function libroConsolidado(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Asignación docente – Consolidado');
    hojaAsignacion(wb, ctx, 'Consolidado', 'Propuesta de asignación docente – Consolidado de programas', ctx.filas);
    hojaResumen(wb, ctx);
    hojaPendientes(wb, ctx, ctx.filas);
    hojaValidacion(wb, ctx, ctx.filas);
    porPrograma(ctx.filas, (nombre, programa, filas) => hojaAsignacion(wb, ctx, nombre, 'Propuesta de asignación docente – ' + programa, filas));
    hojaCarga(wb, ctx);
    hojasFase7(wb, ctx, null);
    hojaMatriz(wb, ctx);
    hojaInventario(wb, ctx, ctx.ds.cursos);
    hojaCalidad(wb, ctx);
    hojaRegistro(wb, ctx);
    return wb;
  }

  /** Recorre los programas en orden alfabético con un nombre de hoja único para cada uno. */
  function porPrograma(filas, fn) {
    const usados = new Set();
    [...new Set(filas.map(f => f.programa))].sort((a, b) => a.localeCompare(b, 'es')).forEach(p => {
      let n = Engine.abreviarPrograma(p);
      while (usados.has(n)) n = n.slice(0, 28) + '_' + usados.size;
      usados.add(n);
      fn(n, p, filas.filter(f => f.programa === p));
    });
  }

  /* ---------------- Consolidado específico ---------------- */
  // Columnas y anchos de la hoja «Consolidado» del modelo entregado por el Director (13 dic 2026).
  // Las hojas de cada licenciatura llevan exactamente las mismas.
  const COLS_ESPECIFICO = [
    ['programa', 26], ['componente', 20], ['codigo', 14], ['asignatura', 32], ['docente', 29.3], ['perfilDocente', 60], ['estado', 20], ['plan', 16],
    ['semestre', 9], ['creditos', 12.2], ['horas', 10], ['puntaje', 15.3], ['docente2026', 28], ['tipoAsignacion', 16], ['cargaTotal', 19.4], ['grupoTxt', 14],
  ].map(([k, w]) => Object.assign({}, COLS_ASIG.find(c => c.k === k), { w }))
    .concat({ h: 'Experiencia Universitaria', k: 'expUniv', w: 19.6, fmt: '0.0 "años"' });

  // Anotaciones manuales de la hoja «Doc. Asig. >8h» del modelo (columna C).
  const MARCAS_MAS_8H = {
    'edgardo alfonso escorcia caballero': 'P', 'eric alberto hernandez sastoque': 'P', 'elizabeth carolina cordoba pinedo': 'O',
    'alex gutierrez moreno': 'P', 'hermes de jesus henriquez algarin': 'P',
  };
  const TOPE_HOJA_8H = 8;

  /** Valores únicos como los agrupa una tabla dinámica de Excel (sin distinguir mayúsculas). */
  function unicos(valores) {
    const m = new Map();
    valores.forEach(v => { const k = String(v).toLowerCase(); if (!m.has(k)) m.set(k, String(v)); });
    return [...m.values()];
  }
  const indiceDe = lista => { const m = new Map(lista.map((v, i) => [v.toLowerCase(), i])); return v => m.get(String(v).toLowerCase()); };

  function encabezadoPivote(ws, titulo) {
    ws.getCell('A3').value = 'Etiquetas de fila';
    ws.getCell('B3').value = titulo;
  }

  /** «Hoja1»: cuántas asignaciones tiene cada programa, por asignatura (tabla dinámica sobre «Consolidado»). */
  function hojaConteo(ws, wsDatos, filas) {
    ws.columns = [{ width: 71.45 }, { width: 24.9 }];
    encabezadoPivote(ws, 'Cuenta de Docente asignado');
    const nCols = wsDatos.getRow(4).actualCellCount;
    const cabeceras = [];
    for (let i = 1; i <= nCols; i++) cabeceras.push(String(wsDatos.getCell(4, i).value));
    const iProg = cabeceras.indexOf('Programa académico'), iAsig = cabeceras.indexOf('Nombre de la asignatura'), iDoc = cabeceras.indexOf('Docente asignado');
    const es = (a, b) => a.localeCompare(b, 'es');
    const programas = unicos(filas.map(f => f.programa)).sort(es), asignaturas = unicos(filas.map(f => f.asignatura)).sort(es);
    const filasPivote = [];
    let r = 4;
    const escribir = (texto, n, sangria) => {
      ws.getCell(r, 1).value = texto; ws.getCell(r, 1).alignment = { horizontal: 'left', indent: sangria };
      ws.getCell(r, 2).value = n; r++;
    };
    programas.forEach((p, ip) => {
      const delProg = filas.filter(f => f.programa.toLowerCase() === p.toLowerCase());
      escribir(p, delProg.length, 0);
      filasPivote.push({ r: 0, x: ip });
      asignaturas.forEach((a, ia) => {
        const n = delProg.filter(f => f.asignatura.toLowerCase() === a.toLowerCase()).length;
        if (!n) return;
        escribir(a, n, 1);
        filasPivote.push({ r: 1, x: ia });
      });
    });
    escribir('Total general', filas.length, 0);
    const ultimaCol = wsDatos.getColumn(nCols).letter;
    return {
      hoja: ws.name, nombre: 'TablaDinámica1', ref: 'A3:B' + (r - 1),
      origen: { hoja: wsDatos.name, ref: 'A4:' + ultimaCol + (4 + filas.length) },
      campos: cabeceras, ejes: [{ campo: iProg, items: programas }, { campo: iAsig, items: asignaturas }],
      dato: { campo: iDoc, nombre: 'Cuenta de Docente asignado', cuenta: true }, filas: filasPivote,
    };
  }

  /** «Doc. Asig. >8h»: docentes con más de 8 horas, de mayor a menor (tabla dinámica sobre «Carga docente»). */
  function hojaMas8h(ws, wsCarga) {
    ws.columns = [{ width: 36.8 }, { width: 22.2 }];
    const cabeceras = [];
    for (let i = 1; i <= 6; i++) cabeceras.push(String(wsCarga.getCell(4, i).value));
    const porNombre = new Map();
    let ultima = 4;
    for (let r = 5; r <= wsCarga.rowCount; r++) {
      const nombre = String(wsCarga.getCell(r, 1).value || ''), horas = wsCarga.getCell(r, 2).value;
      if (!nombre || typeof horas !== 'number') continue;
      ultima = r;
      const k = nombre.toLowerCase(), x = porNombre.get(k) || { nombre, horas: 0 };
      x.horas += horas; porNombre.set(k, x);
    }
    const todos = [...porNombre.values()];
    const sobre = todos.filter(x => x.horas > TOPE_HOJA_8H).sort((a, b) => b.horas - a.horas);
    encabezadoPivote(ws, 'Suma de Horas asignadas');
    if (!sobre.length) { ws.getCell('A4').value = 'Sin docentes con más de ' + TOPE_HOJA_8H + ' horas.'; return null; }
    sobre.forEach((x, i) => {
      ws.getCell(4 + i, 1).value = x.nombre; ws.getCell(4 + i, 1).alignment = { horizontal: 'left' };
      ws.getCell(4 + i, 2).value = x.horas;
      const marca = MARCAS_MAS_8H[sinTil(x.nombre)];
      if (marca) ws.getCell(4 + i, 3).value = marca;
    });
    const fin = 4 + sobre.length;
    ws.getCell(fin, 1).value = 'Total general'; ws.getCell(fin, 1).alignment = { horizontal: 'left' };
    ws.getCell(fin, 2).value = Math.round(sobre.reduce((s, x) => s + x.horas, 0) * 10) / 10;
    // Primero los que se muestran, en el orden de la tabla; los demás quedan filtrados (ocultos).
    const items = sobre.map(x => x.nombre).concat(todos.filter(x => x.horas <= TOPE_HOJA_8H).map(x => x.nombre));
    return {
      hoja: ws.name, nombre: 'TablaDinámica2', ref: 'A3:B' + fin,
      origen: { hoja: wsCarga.name, ref: 'A4:F' + ultima },
      // Orden fijo (sin «ordenar por valor»): así Excel no reordena los empates al recalcular y las marcas no se corren.
      campos: cabeceras, ejes: [{ campo: 0, items, visibles: sobre.length }],
      dato: { campo: 1, nombre: 'Suma de Horas asignadas' }, filas: sobre.map((x, i) => ({ r: 0, x: i })),
    };
  }

  function libroEspecifico(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Asignación docente – Consolidado específico');
    const profPorId = new Map(ctx.ds.profesores.map(p => [p.id, p]));
    const filas = ctx.filas.map(f => {
      const p = f.docenteId ? profPorId.get(f.docenteId) : null;
      const univ = p && p.exp ? p.exp.docenciaUniv : null;
      return Object.assign({}, f, { expUniv: univ != null ? Math.round(univ * 10) / 10 : (f.docenteId ? 'Sin dato en la BDC' : '') });
    });
    const especifica = (nombre, titulo, lista) => hoja(wb, nombre, titulo, subtitulo(ctx, lista.length + ' asignaturas'), COLS_ESPECIFICO, lista, { estadoCol: 7, xSplit: 4 });

    const wsConteo = wb.addWorksheet('Hoja1');
    const wsCons = especifica('Consolidado', 'Propuesta de asignación docente – Consolidado de programas', filas);
    hojaResumen(wb, ctx);
    hojaPendientes(wb, ctx, ctx.filas);
    hojaValidacion(wb, ctx, ctx.filas);
    porPrograma(filas, (nombre, programa, lista) => especifica(nombre, 'Propuesta de asignación docente – ' + programa, lista));
    const ws8h = wb.addWorksheet('Doc. Asig. >8h');
    const wsCarga = hojaCarga(wb, ctx);
    wb.tablasDinamicas = [filas.length ? hojaConteo(wsConteo, wsCons, filas) : null, hojaMas8h(ws8h, wsCarga)].filter(Boolean);
    wb.views = [{ x: 0, y: 0, width: 28800, height: 15000, visibility: 'visible', activeTab: 1, firstSheet: 0 }];
    return wb;
  }

  /*
   * ExcelJS no sabe crear tablas dinámicas: se agregan al archivo ya generado (un .xlsx es un ZIP de XML).
   * Las celdas ya van escritas; la tabla solo guarda su definición y Excel la recalcula al abrir.
   */
  const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const XML_CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function xmlCache(t) {
    const campos = t.campos.map((nombre, i) => {
      const eje = t.ejes.find(e => e.campo === i);
      const items = eje ? '<sharedItems count="' + eje.items.length + '">' + eje.items.map(v => '<s v="' + xml(v) + '"/>').join('') + '</sharedItems>' : '<sharedItems/>';
      return '<cacheField name="' + xml(nombre) + '" numFmtId="0">' + items + '</cacheField>';
    }).join('');
    return XML_CAB + '<pivotCacheDefinition ' + NS + ' xmlns:r="' + NS_REL + '" saveData="0" refreshOnLoad="1" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3">' +
      '<cacheSource type="worksheet"><worksheetSource ref="' + t.origen.ref + '" sheet="' + xml(t.origen.hoja) + '"/></cacheSource>' +
      '<cacheFields count="' + t.campos.length + '">' + campos + '</cacheFields></pivotCacheDefinition>';
  }

  function xmlPivote(t, cacheId) {
    const campos = t.campos.map((nombre, i) => {
      const eje = t.ejes.find(e => e.campo === i), dato = t.dato.campo === i ? ' dataField="1"' : '';
      if (!eje) return '<pivotField' + dato + ' showAll="0"/>';
      const visibles = eje.visibles == null ? eje.items.length : eje.visibles;
      const items = eje.items.map((v, j) => '<item' + (j >= visibles ? ' h="1"' : '') + ' x="' + j + '"/>').join('') + '<item t="default"/>';
      return '<pivotField axis="axisRow"' + dato + ' showAll="0"><items count="' + (eje.items.length + 1) + '">' + items + '</items></pivotField>';
    }).join('');
    const x = v => v ? '<x v="' + v + '"/>' : '<x/>';
    const filas = t.filas.map(f => '<i' + (f.r ? ' r="' + f.r + '"' : '') + '>' + x(f.x) + '</i>').join('') + '<i t="grand"><x/></i>';
    return XML_CAB + '<pivotTableDefinition ' + NS + ' name="' + xml(t.nombre) + '" cacheId="' + cacheId + '" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="0" dataCaption="Valores" updatedVersion="6" minRefreshableVersion="3" useAutoFormatting="1" itemPrintTitles="1" createdVersion="6" indent="0" outline="1" outlineData="1" multipleFieldFilters="0">' +
      '<location ref="' + t.ref + '" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>' +
      '<pivotFields count="' + t.campos.length + '">' + campos + '</pivotFields>' +
      '<rowFields count="' + t.ejes.length + '">' + t.ejes.map(e => '<field x="' + e.campo + '"/>').join('') + '</rowFields>' +
      '<rowItems count="' + (t.filas.length + 1) + '">' + filas + '</rowItems><colItems count="1"><i/></colItems>' +
      '<dataFields count="1"><dataField name="' + xml(t.dato.nombre) + '" fld="' + t.dato.campo + '"' + (t.dato.cuenta ? ' subtotal="count"' : '') + ' baseField="0" baseItem="0"/></dataFields>' +
      '<pivotTableStyleInfo name="PivotStyleLight16" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/></pivotTableDefinition>';
  }

  /** Devuelve el archivo (ArrayBuffer/Buffer) con las tablas dinámicas descritas en `tablas`. */
  async function insertarTablasDinamicas(JSZip, buffer, tablas) {
    if (!tablas || !tablas.length) return buffer;
    const zip = await JSZip.loadAsync(buffer);
    const leer = ruta => zip.file(ruta).async('string');
    const atributo = (etiqueta, n) => { const m = etiqueta.match(new RegExp('\\s' + n + '="([^"]*)"')); return m ? m[1] : ''; };
    let libro = await leer('xl/workbook.xml'), relsLibro = await leer('xl/_rels/workbook.xml.rels'), tipos = await leer('[Content_Types].xml');
    const relaciones = relsLibro.match(/<Relationship [^>]*>/g) || [];
    const hojas = libro.match(/<sheet [^>]*>/g) || [];
    const rel = (id, tipo, destino) => '<Relationship Id="' + id + '" Type="' + NS_REL + '/' + tipo + '" Target="' + destino + '"/>';
    const override = (parte, tipo) => '<Override PartName="/' + parte + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' + tipo + '+xml"/>';
    let caches = '';
    for (let i = 0; i < tablas.length; i++) {
      const t = tablas[i], n = i + 1, cacheId = 10 + i, rid = 'rIdPivot' + n;
      const hojaXml = hojas.find(h => atributo(h, 'name') === xml(t.hoja));
      const destino = hojaXml && atributo(relaciones.find(r => atributo(r, 'Id') === atributo(hojaXml, 'r:id')) || '', 'Target');
      if (!destino) throw new Error('No se encontró la hoja «' + t.hoja + '» al crear la tabla dinámica.');
      const archivo = destino.split('/').pop();
      zip.file('xl/pivotCache/pivotCacheDefinition' + n + '.xml', xmlCache(t));
      zip.file('xl/pivotTables/pivotTable' + n + '.xml', xmlPivote(t, cacheId));
      zip.file('xl/pivotTables/_rels/pivotTable' + n + '.xml.rels', XML_CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        rel('rId1', 'pivotCacheDefinition', '../pivotCache/pivotCacheDefinition' + n + '.xml') + '</Relationships>');
      const rutaRels = 'xl/worksheets/_rels/' + archivo + '.rels';
      let relsHoja = zip.file(rutaRels) ? await leer(rutaRels) : XML_CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
      relsHoja = relsHoja.replace('</Relationships>', rel(rid, 'pivotTable', '../pivotTables/pivotTable' + n + '.xml') + '</Relationships>');
      zip.file(rutaRels, relsHoja);
      relsLibro = relsLibro.replace('</Relationships>', rel(rid, 'pivotCacheDefinition', 'pivotCache/pivotCacheDefinition' + n + '.xml') + '</Relationships>');
      caches += '<pivotCache cacheId="' + cacheId + '" r:id="' + rid + '"/>';
      tipos = tipos.replace('</Types>', override('xl/pivotCache/pivotCacheDefinition' + n + '.xml', 'pivotCacheDefinition') + override('xl/pivotTables/pivotTable' + n + '.xml', 'pivotTable') + '</Types>');
    }
    // <pivotCaches> va después de calcPr (o de los nombres definidos, o de las hojas), según el orden del formato.
    const tras = [/<calcPr[^>]*\/>/, /<\/calcPr>/, /<\/definedNames>/, /<definedNames\/>/, /<\/sheets>/].find(re => re.test(libro));
    libro = libro.replace(tras, m => m + '<pivotCaches>' + caches + '</pivotCaches>');
    zip.file('xl/workbook.xml', libro);
    zip.file('xl/_rels/workbook.xml.rels', relsLibro);
    zip.file('[Content_Types].xml', tipos);
    return zip.generateAsync({ type: typeof window === 'undefined' ? 'nodebuffer' : 'arraybuffer', compression: 'DEFLATE' });
  }

  function libroPendientes(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Asignaturas sin docente asignado');
    hojaPendientes(wb, ctx, ctx.filas);
    hojaValidacion(wb, ctx, ctx.filas);
    return wb;
  }

  function libroInventario(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Inventario de asignaturas');
    hojaInventario(wb, ctx, ctx.ds.cursos);
    const programas = [...new Set(ctx.ds.cursos.map(c => c.programa))].sort((a, b) => a.localeCompare(b, 'es'));
    const filas = [];
    programas.forEach(p => ['Plan de transición', 'Plan anterior'].forEach(pl => {
      const cs = ctx.ds.cursos.filter(c => c.programa === p && c.plan === pl);
      if (!cs.length) return;
      const o = { programa: p, plan: pl, total: cs.length };
      Engine.COMP_ORDEN.forEach(k => o[k] = cs.filter(c => c.componente === k).length);
      o.sinPerfil = cs.filter(c => !c.perfilId).length;
      o.revision = cs.filter(c => c.revisionClasificacion).length;
      filas.push(o);
    }));
    hoja(wb, 'Resumen por programa', 'Asignaturas por programa, plan y componente', subtitulo(ctx),
      [{ h: 'Programa', k: 'programa', w: 40 }, { h: 'Plan', k: 'plan', w: 18 }, { h: 'Total', k: 'total', w: 9 }, { h: 'Pedagógico', k: Engine.COMP.PED, w: 12 },
        { h: 'Didáctica de las Disciplinas', k: Engine.COMP.DID, w: 14 }, { h: 'PPI', k: Engine.COMP.PPI, w: 9 }, { h: 'Sin perfil', k: 'sinPerfil', w: 10 }, { h: 'Clasificación por revisar', k: 'revision', w: 14 }], filas);
    const perf = ctx.ds.perfiles.map(p => ({
      programa: p.programa, componente: p.componenteDoc || '', titulo: p.titulo, archivo: p.archivo,
      usos: ctx.ds.cursos.filter(c => c.perfilId === p.id).length, alertas: p.alertas.join(' '),
    }));
    hoja(wb, 'Perfiles extraídos', 'Perfiles docentes extraídos de los documentos Word', subtitulo(ctx, perf.length + ' perfiles'),
      [{ h: 'Programa', k: 'programa', w: 36 }, { h: 'Componente (documento)', k: 'componente', w: 24 }, { h: 'Asignatura (título en el documento)', k: 'titulo', w: 50 },
        { h: 'Archivo', k: 'archivo', w: 40 }, { h: 'Asignaturas vinculadas', k: 'usos', w: 12 }, { h: 'Alertas', k: 'alertas', w: 60 }], perf,
      { onRow: (row, f) => { if (!f.usos) row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } }; } });
    return wb;
  }

  function libroComparativo(ExcelJS, ctx, programa) {
    const wb = nuevoLibro(ExcelJS, 'Comparativo 2026-II vs 2027-I' + (programa ? ' – ' + programa : ''));
    hojaComparativo(wb, ctx, programa);
    hojaNoAsignados(wb, ctx, programa);
    if (((ctx.fase7 && ctx.fase7.autorizaciones) || []).filter(x => !programa || x.programa === programa).length) hojaAutorizaciones(wb, ctx, programa);
    return wb;
  }
  function libroAutorizaciones(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Autorizaciones PPI');
    hojaAutorizaciones(wb, ctx, null);
    return wb;
  }

  function libroMatriz(ExcelJS, ctx) {
    const wb = nuevoLibro(ExcelJS, 'Matriz de correspondencia');
    hojaMatriz(wb, ctx);
    return wb;
  }

  function contexto(ds, an, extra) {
    extra = extra || {};
    return {
      ds, an, filas: Engine.filasReporte(ds, an).sort(ordenar), stats: Engine.estadisticas(ds, an),
      qa: Engine.controlCalidad(ds, an, extra.meta || {}), log: extra.log || [], fecha: extra.fecha || Date.now(), fase7: extra.fase7 || null,
    };
  }

  /**
   * Formato de necesidades 2027-I (componentes del Departamento): mismo diseño del archivo
   * «FORMATO_DE_NECESIDADES_2027-I_COMPONENTES_DPD.xlsx». Una hoja por programa; dentro de cada una,
   * un bloque por acuerdo académico (plan anterior primero) con las columnas
   * Nombre del programa · Asignatura · Número de créditos · Componente · Núm de estudiantes · Núm de grupos.
   * Se llena con la oferta que definieron los directores (colección `ofertas2027I`): una fila por cada
   * GRUPO ofertado (grupos = 1 y los estudiantes de ese grupo). Las asignaturas sin ofertar o sin
   * definir no aparecen. Solo asignaturas del Departamento (mismo criterio que el aplicativo de Perfiles).
   */
  const sinTil = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function esDPD(o) {
    const c = sinTil(o.componente);
    if (c.includes('didactica') || c.includes('practica pedagogica') || c === 'pedagogico' || c === 'componente pedagogico') return true;
    return sinTil(o.nombrePrograma) === 'licenciatura en educacion infantil' && sinTil(o.asignatura) === 'didactica de la lengua materna';
  }
  const HOJAS_NECESIDADES = [
    ['campesina', 'Lic Ed_Campesina_Rural'], ['ciencias naturales', 'Lic Ciencias Naturales_EA'], ['matematicas', 'Lic en Matemáticas'],
    ['literatura', 'Lic Literatura'], ['lenguas extranjeras', 'Lic Lenguas_Extranjeras'], ['tecnologia', 'Lic Tecnología'],
    ['infantil', 'Lic Ed_Infantil'], ['quimica', 'Lic Química'], ['artes', 'Lic en Artes'], ['etnoeducacion', 'Lic Etnoeducación'],
  ];
  function nombreHojaNecesidades(programa) {
    const n = sinTil(programa), h = HOJAS_NECESIDADES.find(x => n.includes(x[0]));
    let nom = h ? h[1] : 'Lic ' + String(programa).replace(/^Licenciatura (en )?/i, '');
    if (/distancia/.test(n)) nom = (nom + ' Distancia').slice(0, 31);
    return nom.slice(0, 31);
  }
  function libroNecesidades(ExcelJS, ofertas, docentes, horas, horasPorCredito) {
    const wb = nuevoLibro(ExcelJS, 'Formato de necesidades 2027-I – Componentes del Departamento');
    const filas = (ofertas || []).filter(o => Number(o.grupos) >= 1 && esDPD(o));
    // El mismo programa puede venir escrito distinto entre acuerdos (p. ej. «Licenciatura en artes» / «… Artes»): una sola hoja.
    const progs = [...new Set(filas.map(o => sinTil(o.nombrePrograma)))].sort((a, b) => a.localeCompare(b, 'es'));
    const ENC = ['Nombre del programa', 'Asignatura', 'Número de créditos', 'Componente', 'Núm de estudiantes', 'Núm de grupos', 'Docente', 'Créditos', 'Horas'];
    const ANCHOS = [52, 62, 12, 36, 14, 12, 38, 11, 11];
    // docentes: Map «ofertaId|grupo» → nombre(s) del docente propuesto/aprobado (varios si el grupo se reparte).
    // horas: Map «ofertaId|grupo» → horas de la asignatura en ese grupo (número, o varios separados por « / » si cada docente carga distinto).
    const hxc = Number(horasPorCredito) || 1;
    const borde = { style: 'thin', color: { argb: 'FFBFBFBF' } };
    const usados = new Set();
    let total = 0;
    progs.forEach(p => {
      const delProg = filas.filter(o => sinTil(o.nombrePrograma) === p);
      let nom = nombreHojaNecesidades(delProg[0].nombrePrograma), i = 2;
      while (usados.has(nom)) nom = nom.slice(0, 28) + ' ' + (i++);
      usados.add(nom);
      const ws = wb.addWorksheet(nom);
      ws.columns = ANCHOS.map(w => ({ width: w }));
      let r = 1;
      const acuerdos = [];
      delProg.forEach(o => { if (!acuerdos.some(a => a.acuerdo === o.acuerdo && a.plan === o.plan)) acuerdos.push({ acuerdo: o.acuerdo, plan: o.plan }); });
      acuerdos.sort((a, b) => (a.plan === b.plan ? 0 : a.plan === 'Plan anterior' ? -1 : 1));
      acuerdos.forEach((a, ai) => {
        if (ai > 0) r += 2; // dos filas en blanco entre acuerdos, como en el formato
        ws.mergeCells(r, 1, r, ENC.length);
        const t = ws.getCell(r, 1);
        t.value = a.acuerdo || a.plan;
        t.font = { bold: true, size: 12 }; t.alignment = { horizontal: 'center', vertical: 'middle' };
        t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_CLARO } };
        r++;
        ENC.forEach((h, c) => {
          const cell = ws.getCell(r, c + 1);
          cell.value = h; cell.font = { bold: true, color: { argb: BLANCO } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        });
        r++;
        delProg.filter(o => o.acuerdo === a.acuerdo && o.plan === a.plan)
          .sort((x, y) => (x.orden || 0) - (y.orden || 0))
          .forEach(o => {
            const n = Math.min(15, Math.floor(Number(o.grupos)));
            for (let g = 1; g <= n; g++) {
              const est = o.estudiantes && o.estudiantes[g - 1] != null && o.estudiantes[g - 1] !== '' ? Number(o.estudiantes[g - 1]) : '';
              const doc = (docentes && docentes.get(o.id + '|' + g)) || '';
              const cred = Number(o.creditos) || '';
              const hrs = horas && horas.has(o.id + '|' + g) ? horas.get(o.id + '|' + g) : (cred !== '' ? Math.round(cred * hxc * 10) / 10 : '');
              [o.nombrePrograma, o.asignatura, cred, o.componente, est, 1, doc, cred, hrs].forEach((v, c) => {
                const cell = ws.getCell(r, c + 1);
                cell.value = v; cell.border = c >= 6 ? { top: borde, bottom: borde, left: borde, right: borde } : { bottom: borde };
                cell.alignment = { vertical: 'middle', wrapText: c < 4 || c === 6, horizontal: c >= 2 && c !== 3 && c !== 6 ? 'center' : 'left' };
              });
              r++; total++;
            }
          });
      });
      ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
    });
    if (!progs.length) { const ws = wb.addWorksheet('Sin oferta'); ws.getCell(1, 1).value = 'Todavía no hay asignaturas con grupos ofertados.'; }
    wb._totalFilasNecesidades = total;
    return wb;
  }

  function nombreArchivo(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[()]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^Licenciatura_en_/i, 'Lic_').replace(/_+$/, '');
  }

  return { contexto, libroPrograma, libroConsolidado, libroEspecifico, insertarTablasDinamicas, libroPendientes, libroInventario, libroMatriz, libroComparativo, libroAutorizaciones, libroNecesidades, nombreArchivo, fmtFecha, COLS_ASIG };
});
