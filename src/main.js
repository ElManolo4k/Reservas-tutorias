// src/main.js
import "./style.css";

/* ============================================================
   RESERVAS SALAS DE CÓMPUTO — SPA (Vite + Vanilla)
   Vistas: Tablero / Reservar / Reporte
   Extras: CSV (UTF-8 con BOM), contador libres/reservadas,
           semáforo sala full, bloqueo fin de semana
   ============================================================ */

function isValidWeekday(fechaStr) {
  if (!fechaStr) return true;

  const d = new Date(fechaStr);
  const day = d.getDay();

  // lunes (1) a jueves (4)
  return day >= 1 && day <= 4;
}
const $ = (sel) => document.querySelector(sel);
const LS_KEY = "reservas_salas_computo_v1";
const todayISO = () => new Date().toISOString().slice(0, 10);

/* =========================
   1) Catálogos del sistema
   ========================= */
const bloques = [
  { id: "06-08", label: "06:00–08:00" },
  { id: "08-10", label: "08:00–10:00" },
  { id: "10-12", label: "10:00–12:00" },
  { id: "14-16", label: "14:00–16:00" },
  { id: "16-18", label: "16:00–18:00" },
  { id: "18-20", label: "18:00–20:00" },
];

const sedes = [
  { id: "CH", nombre: "Centro Historico",
    edificios: [
      {id: "ECH", nombre: "Edifico Centro Historico",
        salas: ["Sala Ciencias Basicas", "Sala TIC", "Sala Ingles", "Sala Contabilidad", "Sala Derecho"]
      }
    ]
  },
  { id: "CAV", nombre: "Campus Avenida Universitaria",
    edificios: [
      {id: "GB", nombre: "Giordano Bruno",
        salas:["Sala Arquitectura", "Sala Diseño", "Sala Lenguaje", "Sala Big Data", "Sala Electronica"]
      },
      { id: "SD", nombre: "Santo Domingo",
        salas:["Sala de Sistemas", "Sala Realidad Aumentada", "Sala Hidraulica", "Laboratorio Fisica", "Sala Mecanica"]
      }
    ]
  }
]

/* =====================================
   2) Estado global + persistencia (LS)
   ===================================== */
const state = load() ?? {
  ui: {
  fecha: todayISO(),
  sede: "CH",
  edificio: "GB",
  q: "",
  sort: "SALA",
},
  // reservas[fecha][edificio][sala][bloqueId] = objetoReserva | null
  reservas: {},
  // draft = lo que se edita en la vista Reservar
  draft: { sala: "", bloqueId: "", reservadoPor: "", curso: "", motivo: "", contacto: "" },
};

function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function save() {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

function getSede() {
  return sedes.find((s) => s.id === state.ui.sede) ?? sedes[0];
}

function getEdificios() {
  return getSede().edificios;
}

function getEdificio() {
  return getEdificios().find((e) => e.id === state.ui.edificio) ?? getEdificios()[0];
}

/* =====================================
   3) Acceso seguro a la estructura
   ===================================== */
function ensureReservaPath(fecha, edificioId, sala, bloqueId) {
  if (!state.reservas[fecha]) state.reservas[fecha] = {};
  if (!state.reservas[fecha][edificioId]) state.reservas[fecha][edificioId] = {};
  if (!state.reservas[fecha][edificioId][sala]) state.reservas[fecha][edificioId][sala] = {};
  if (state.reservas[fecha][edificioId][sala][bloqueId] === undefined) {
    state.reservas[fecha][edificioId][sala][bloqueId] = null;
  }
}

function getReserva(fecha, edificioId, sala, bloqueId) {
  return (
    state.reservas?.[fecha]?.[edificioId]?.[sala]?.[bloqueId] ??
    null
  );
}

/* =========================
   4) Helpers UI
   ========================= */
function setActiveNav() {
  const hash = location.hash || "#/tablero";
  document.querySelectorAll(".nav a").forEach((a) => {
    a.classList.toggle("active", hash.startsWith(a.getAttribute("href")));
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/* ============================================================
   5) Reglas de disponibilidad (fin de semana)
   - Domingo: todo el día bloqueado
   - Sábado: desde 14:00 en adelante (no tenemos 12-14)
   ============================================================ */
function dayOfWeekISO(fechaISO) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  return new Date(y, m - 1, d).getDay(); // 0=Dom, 6=Sáb
}

function isBlockedBySchedule(fechaISO, bloqueId) {
  // ❌ Si no es lunes–jueves → todo bloqueado
  if (!isValidWeekday(fechaISO)) return true;

  return false;
}

/* ============================================================
   6) Contadores y semáforo
   ============================================================ */
function countFreeBusy(fecha, edificioId) {
  const ed = getEdificio();
  let libres = 0;
  let reservadas = 0;

  for (const sala of ed?.salas ?? []) {
    for (const b of bloques) {
      // Si el bloque está bloqueado, NO lo contamos como libre para reservas
      // (si quisieramos contarlo como "no disponible", lo dejamos fuera del conteo)
      if (isBlockedBySchedule(fecha, b.id)) continue;

      const r = getReserva(fecha, edificioId, sala, b.id);
      if (r) reservadas++;
      else libres++;
    }
  }
  return { libres, reservadas };
}

function isSalaFull(fecha, edificioId, sala) {
  // "FULL" significa: todos los bloques RESERVABLES están ocupados
  for (const b of bloques) {
    if (isBlockedBySchedule(fecha, b.id)) continue;
    const r = getReserva(fecha, edificioId, sala, b.id);
    if (!r) return false;
  }
  return true;
}

/* ============================================================
   7) Top controls (fecha + edificio + botones)
   ============================================================ */
function topControlsHTML() {
  const sede = getSede();
  const edificios = getEdificios();
  const ed = getEdificio();

  return `
    <div class="grid" style="margin:12px 0">

      <!-- FECHA -->
      <div>
        <div class="h2">Fecha</div>
        <input id="fechaSel" class="input" type="date"
               value="${state.ui.fecha}" />
      </div>

      <!-- SEDE -->
      <div>
        <div class="h2">Sede</div>
        <select id="sedeSel">
          ${sedes
            .map(
              (s) => `
                <option value="${s.id}"
                  ${s.id === state.ui.sede ? "selected" : ""}>
                  ${s.nombre}
                </option>
              `
            )
            .join("")}
        </select>
      </div>

      <!-- EDIFICIO -->
      <div>
        <div class="h2">Edificio</div>
        <select id="edSel">
          ${edificios
            .map(
              (e) => `
                <option value="${e.id}"
                  ${e.id === state.ui.edificio ? "selected" : ""}>
                  ${e.nombre}
                </option>
              `
            )
            .join("")}
        </select>
      </div>

    </div>
  `;
}

function wireTopControls() {

  // ===== VALIDACIÓN LUNES A JUEVES =====
  function isValidWeekday(fechaISO) {
    if (!fechaISO) return true;

    const [y, m, d] = fechaISO.split("-").map(Number);
    const dow = new Date(y, m - 1, d).getDay();

    // 1=Lunes ... 4=Jueves
    return dow >= 1 && dow <= 4;
  }


  // ===== FECHA =====
  const fechaSel = $("#fechaSel");

  if (fechaSel) {

    // valor inicial visible
    fechaSel.value = state.ui.fecha ?? todayISO();

    fechaSel.onchange = (e) => {

      const fecha = e.target.value || todayISO();

      if (!isValidWeekday(fecha)) {
        alert("Solo se permiten reservas de lunes a jueves.");

        // vuelve al valor anterior
        fechaSel.value = state.ui.fecha ?? todayISO();
        return;
      }

      state.ui.fecha = fecha;
      save();
      router();
    };
  }


  // ===== SEDE =====
  const sedeSel = $("#sedeSel");

  if (sedeSel) {

    // valor inicial visible
    sedeSel.value = state.ui.sede ?? "";

    sedeSel.onchange = (e) => {

      state.ui.sede = e.target.value;

      // edificio por defecto de esa sede
      const edificios = getEdificios();
      if (edificios.length) {
        state.ui.edificio = edificios[0].id;
      }

      save();
      router();
    };
  }


  // ===== EDIFICIO =====
  const edSel = $("#edSel");

  if (edSel) {

    // valor inicial visible
    edSel.value = state.ui.edificio ?? "";

    edSel.onchange = (e) => {
      state.ui.edificio = e.target.value;
      save();
      router();
    };
  }


  // ===== EXPORTAR CSV =====
  const exportBtn = $("#exportBtn");
  if (exportBtn) {
    exportBtn.onclick = exportCSVDay;
  }


  // ===== LIMPIAR DÍA =====
  const clearBtn = $("#clearDayBtn");

  if (clearBtn) {
    clearBtn.onclick = () => {

      const { fecha, edificio } = state.ui;

      if (state.reservas[fecha]?.[edificio]) {
        delete state.reservas[fecha][edificio];
        save();
        router();
      }
    };
  }

}

/* ============================================================
   8) Export CSV del día (solo reservas existentes)
   - Incluye BOM para que Excel lea UTF-8 correctamente
   ============================================================ */
function exportCSVDay() {
  const { fecha, edificio } = state.ui;
  const ed = getEdificio();

  const rows = [["fecha", "edificio", "sala", "bloque", "reservadoPor", "curso", "motivo", "contacto", "actualizado"]];

  for (const sala of ed?.salas ?? []) {
    for (const b of bloques) {
      const r = getReserva(fecha, edificio, sala, b.id);
      if (r) {
        rows.push([
          fecha,
          ed.nombre,
          sala,
          b.label,
          r.reservadoPor ?? "",
          r.curso ?? "",
          r.motivo ?? "",
          r.contacto ?? "",
          r.actualizado ?? r.creado ?? "",
        ]);
      }
    }
  }

  const csv = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\n");

  const csvWithBom = "\uFEFF" + csv; // BOM (UTF-8)
  const blob = new Blob([csvWithBom], { type: "text/csv;charset=utf-8" });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reservas_${fecha}_${edificio}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ============================================================
   9) VISTA: TABLERO
   - Bloques bloqueados => "No disponible" (sin click)
   - Contador libres/reservadas (solo en bloques reservables)
   - Semáforo sala FULL (solo en bloques reservables)
   ============================================================ */
function viewTablero() {
  const { fecha, edificio } = state.ui;
  const ed = getEdificio();

  const { libres, reservadas } = countFreeBusy(fecha, edificio);
  const totalReservable = libres + reservadas;

  $("#app").innerHTML = `
    <h1 class="h1">Tablero de Reservas</h1>
    <p class="small">Clic en una celda <strong>Libre</strong> para reservar, o en una <strong>Reservada</strong> para editar/eliminar.</p>

    <div class="row" style="margin:10px 0 6px">
      <span class="pill">Libres: <strong>${libres}</strong></span>
      <span class="pill">Reservadas: <strong>${reservadas}</strong></span>
      <span class="pill">Total reservable: <strong>${totalReservable}</strong></span>
    </div>

    ${topControlsHTML()}

    <div class="board">
      <table>
        <thead>
          <tr>
            <th style="min-width:220px">Sala</th>
            ${bloques.map((b) => `<th style="min-width:180px">${b.label}</th>`).join("")}
          </tr>
        </thead>

        <tbody>
          ${ed.salas
            .map((sala) => {
              const full = isSalaFull(fecha, edificio, sala);
              const rowStyle = full ? `style="outline:2px solid #fecaca; background:#fff7f7"` : "";

              return `
                <tr ${rowStyle}>
                  <td class="sala-col">
                    ${escapeHtml(sala)}
                    ${
                      full
                        ? `<div class="small" style="margin-top:4px;color:#991b1b;font-weight:800">⚠ No disponible</div>`
                        : ``
                    }
                  </td>

                  ${bloques
                    .map((b) => {
                      const blocked = isBlockedBySchedule(fecha, b.id);
                      const r = getReserva(fecha, edificio, sala, b.id);

                      // Bloqueado por regla
                      if (blocked) {
                        return `
                          <td>
                            <div class="slot blocked">
                              <div class="who">No disponible</div>
                              <div class="meta">Regla: fin de semana</div>
                            </div>
                          </td>
                        `;
                      }

                      // Libre
                      if (!r) {
                        return `
                          <td>
                            <div class="slot free" data-pick="${escapeHtml(sala)}|${b.id}">
                              <div class="who">Libre</div>
                              <div class="meta">Clic para reservar</div>
                            </div>
                          </td>
                        `;
                      }

                      // Reservada
                      return `
                        <td>
                          <div class="slot busy" data-pick="${escapeHtml(sala)}|${b.id}">
                            <div class="who">${escapeHtml(r.reservadoPor || "Reservado")}</div>
                            <div class="mini">
                              ${r.curso ? `<span class="tag">${escapeHtml(r.curso)}</span>` : ""}
                              ${r.motivo ? `<span class="tag">${escapeHtml(r.motivo)}</span>` : ""}
                            </div>
                            <div class="meta">${escapeHtml(r.actualizado || r.creado || "")}</div>
                          </div>
                        </td>
                      `;
                    })
                    .join("")}
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;

  wireTopControls();

  // Click en celda (solo las que tienen data-pick: libres o reservadas)
  document.querySelectorAll("[data-pick]").forEach((el) => {
    el.onclick = () => {
      const [sala, bloqueId] = el.getAttribute("data-pick").split("|");
      const r = getReserva(state.ui.fecha, state.ui.edificio, sala, bloqueId);

      state.draft = {
        sala,
        bloqueId,
        reservadoPor: r?.reservadoPor ?? "",
        curso: r?.curso ?? "",
        motivo: r?.motivo ?? "",
        contacto: r?.contacto ?? "",
      };
      save();
      location.hash = "#/reservar";
    };
  });
}

/* ============================================================
   10) VISTA: RESERVAR / EDITAR
   - Muestra aviso si el bloque está bloqueado
   - Bloquea guardado si es fin de semana en franja bloqueada
   ============================================================ */
function viewReservar() {

  const fecha = state.ui.fecha ?? todayISO();
  const edificio = state.ui.edificio;
  const ed = getEdificio();

  if (!state.draft.sala) {
    state.draft.sala = ed.salas[0];
    state.draft.bloqueId = bloques[0].id;
    save();
  }

  const reservasDia =
    state.reservas?.[fecha]?.[edificio] ?? {};
  const b = bloques.find((x) => x.id === state.draft.bloqueId);
  const reservaActual = getReserva(fecha, edificio, state.draft.sala, state.draft.bloqueId);
  const blocked = isBlockedBySchedule(fecha, state.draft.bloqueId);

  $("#app").innerHTML = `
    <h1 class="h1">Reservar / Editar</h1>
    <p class="small">Fecha: <strong>${fecha}</strong> · Edificio: <strong>${escapeHtml(ed.nombre)}</strong></p>

    ${blocked ? `
      <div class="pill danger" style="margin:8px 0">
        ⛔ Este bloque está bloqueado por regla de fin de semana.
      </div>
    ` : ``}

    ${topControlsHTML()}

    <div class="grid">
      <div>
        <div class="h2">Sala</div>
        <select id="salaSel">
          ${ed.salas
            .map((s) => `<option value="${escapeHtml(s)}" ${s === state.draft.sala ? "selected" : ""}>${escapeHtml(s)}</option>`)
            .join("")}
        </select>

        <div style="margin-top:10px">
          <div class="h2">Bloque</div>
          <select id="bloqueSel">
            ${bloques
              .map((x) => {
                const optBlocked = isBlockedBySchedule(fecha, x.id);
                const disabled = optBlocked ? "disabled" : "";
                const suffix = optBlocked ? " (No disponible)" : "";
                return `<option value="${x.id}" ${x.id === state.draft.bloqueId ? "selected" : ""} ${disabled}>${x.label}${suffix}</option>`;
              })
              .join("")}
          </select>
          <p class="small">Los bloques bloqueados aparecen deshabilitados.</p>
        </div>

        <div style="margin-top:10px">
          <div class="h2">Reservado por</div>
          <input id="whoInp" class="input" placeholder="Nombre del docente / responsable" value="${escapeHtml(state.draft.reservadoPor)}" />
        </div>

        <div style="margin-top:10px">
          <div class="h2">Espacio Academico</div>
          <input id="cursoInp" class="input" placeholder="Ej: FS-01 / Bases de Datos /..." value="${escapeHtml(state.draft.curso)}" />
        </div>

        <div style="margin-top:10px">
          <div class="h2">Observaciones</div>
          <input id="motivoInp" class="input" placeholder="Ej: Práctica, examen, taller..." value="${escapeHtml(state.draft.motivo)}" />
        </div>

        <div style="margin-top:10px">
          <div class="h2">Contacto (opcional)</div>
          <input id="contactoInp" class="input" placeholder="Correo o extensión" value="${escapeHtml(state.draft.contacto)}" />
        </div>

        <div class="row" style="margin-top:12px">
          <button class="btn primary" id="saveBtn" ${blocked ? "disabled" : ""}>
            ${reservaActual ? "Actualizar reserva" : "Crear reserva"}
          </button>
          <button class="btn" id="backBtn">Volver</button>
          ${reservaActual ? `<button class="btn danger" id="delBtn">Eliminar</button>` : ""}
        </div>

        <p id="msg" class="small"></p>
      </div>

      <div>
        <div class="h2">Vista previa</div>
        <div class="pill">Sala: <strong>${escapeHtml(state.draft.sala)}</strong></div>
        <div class="pill" style="margin-left:6px">Bloque: <strong>${escapeHtml(b?.label ?? "")}</strong></div>

        <div style="margin-top:10px" class="${reservaActual ? "slot busy" : "slot free"}">
          <div class="who">${escapeHtml(state.draft.reservadoPor || "Libre")}</div>
          <div class="mini">
            ${state.draft.curso ? `<span class="tag">${escapeHtml(state.draft.curso)}</span>` : ""}
            ${state.draft.motivo ? `<span class="tag">${escapeHtml(state.draft.motivo)}</span>` : ""}
          </div>
          <div class="meta">${blocked ? "Bloque no disponible por regla de calendario." : (reservaActual ? "Ya existe una reserva: puedes actualizar o eliminar." : "No hay reserva aún: puedes crearla.")}</div>
        </div>
      </div>
    </div>
  `;

  wireTopControls();

  $("#salaSel").onchange = (e) => {
    state.draft.sala = e.target.value;
    save();
    viewReservar();
  };

  $("#bloqueSel").onchange = (e) => {
    state.draft.bloqueId = e.target.value;
    save();
    viewReservar();
  };

  $("#backBtn").onclick = () => (location.hash = "#/tablero");

  $("#saveBtn").onclick = () => {
    // Doble seguridad (aunque el botón esté disabled)
    if (isBlockedBySchedule(fecha, state.draft.bloqueId)) {
    $("#msg").textContent =
      "⛔ No se puede reservar: domingo todo el día / sábado desde 14:00.";
    return;
  }

    const sala = state.draft.sala;
    const bloqueId = state.draft.bloqueId;

    const reservadoPor = $("#whoInp").value.trim();
    if (!reservadoPor) {
      $("#msg").textContent = "Escribe quién reserva (campo obligatorio).";
      return;
    }

    const r = {
      reservadoPor,
      curso: $("#cursoInp").value.trim(),
      motivo: $("#motivoInp").value.trim(),
      contacto: $("#contactoInp").value.trim(),
      creado: reservaActual?.creado ?? new Date().toLocaleString(),
      actualizado: new Date().toLocaleString(),
    };

    ensureReservaPath(fecha, edificio, sala, bloqueId);
    state.reservas[fecha][edificio][sala][bloqueId] = r;
    save();
    $("#msg").textContent = "Reserva guardada ✅";
  };

  const delBtn = $("#delBtn");
  if (delBtn) {
    delBtn.onclick = () => {
      ensureReservaPath(fecha, edificio, state.draft.sala, state.draft.bloqueId);
      state.reservas[fecha][edificio][state.draft.sala][state.draft.bloqueId] = null;
      save();
      location.hash = "#/tablero";
    };
  }
}

/* ============================================================
   11) VISTA: REPORTE
   - Lista de reservas del día (edificio seleccionado)
   - Búsqueda + orden + export
   ============================================================ */
function viewReporte() {
  const { fecha, edificio } = state.ui;
  const ed = getEdificio();

  state.ui.q = state.ui.q ?? "";
  state.ui.sort = state.ui.sort ?? "SALA";

  // lista plana
  const items = [];
  for (const sala of ed.salas) {
    for (const b of bloques) {
      const r = getReserva(fecha, edificio, sala, b.id);
      if (r) {
        items.push({
          sala,
          bloqueId: b.id,
          bloqueLabel: b.label,
          reservadoPor: r.reservadoPor ?? "",
          curso: r.curso ?? "",
          motivo: r.motivo ?? "",
          contacto: r.contacto ?? "",
          actualizado: r.actualizado ?? r.creado ?? "",
        });
      }
    }
  }

  // filtro
  const q = state.ui.q.trim().toLowerCase();
  const filtered = q
    ? items.filter((it) => {
        return (
          it.sala.toLowerCase().includes(q) ||
          it.reservadoPor.toLowerCase().includes(q) ||
          it.curso.toLowerCase().includes(q) ||
          it.motivo.toLowerCase().includes(q)
        );
      })
    : items;

  // orden
  const sorted = [...filtered].sort((a, b) => {
    if (state.ui.sort === "BLOQUE") {
      return a.bloqueId.localeCompare(b.bloqueId) || a.sala.localeCompare(b.sala);
    }
    return a.sala.localeCompare(b.sala) || a.bloqueId.localeCompare(b.bloqueId);
  });

  $("#app").innerHTML = `
    <h1 class="h1">Reporte</h1>
    <p class="small">Lista de reservas del día. Útil para coordinación y auditoría rápida.</p>

    ${topControlsHTML()}

    <div class="grid">
      <div>
        <div class="h2">Buscar</div>
        <input id="qInp" class="input" placeholder="Docente, curso, motivo o sala..." value="${escapeHtml(state.ui.q)}" />
        <p class="small">Ej: “DEV FS”, “Juan”, “Práctica”, “1E”.</p>
      </div>

      <div>
        <div class="h2">Ordenar</div>
        <select id="sortSel">
          <option value="SALA" ${state.ui.sort === "SALA" ? "selected" : ""}>Por sala</option>
          <option value="BLOQUE" ${state.ui.sort === "BLOQUE" ? "selected" : ""}>Por bloque</option>
        </select>

        <div class="row" style="margin-top:10px">
          <span class="pill">Reservas: <strong>${sorted.length}</strong></span>
          <button class="btn" id="exportBtn2">Exportar CSV (día)</button>
        </div>
      </div>
    </div>

    <table class="table" style="margin-top:12px">
      <thead>
        <tr>
          <th>Sala</th>
          <th>Bloque</th>
          <th>Reservado por</th>
          <th>Curso</th>
          <th>Motivo</th>
          <th>Acciones</th>
        </tr>
      </thead>

      <tbody>
        ${
          sorted.length === 0
            ? `<tr><td colspan="6">No hay reservas para este filtro.</td></tr>`
            : sorted
                .map(
                  (it) => `
            <tr>
              <td><strong>${escapeHtml(it.sala)}</strong></td>
              <td>${escapeHtml(it.bloqueLabel)}</td>
              <td>${escapeHtml(it.reservadoPor)}</td>
              <td>${escapeHtml(it.curso || "—")}</td>
              <td>${escapeHtml(it.motivo || "—")}</td>
              <td>
                <div class="row">
                  <button class="btn primary" data-edit="${encodeURIComponent(it.sala)}|${it.bloqueId}">Editar</button>
                  <button class="btn danger" data-del="${encodeURIComponent(it.sala)}|${it.bloqueId}">Eliminar</button>
                </div>
              </td>
            </tr>
          `
                )
                .join("")
        }
      </tbody>
    </table>
  `;

  wireTopControls();

  $("#qInp").oninput = (e) => {
    state.ui.q = e.target.value;
    save();
    viewReporte();
  };

  $("#sortSel").onchange = (e) => {
    state.ui.sort = e.target.value;
    save();
    viewReporte();
  };

  $("#exportBtn2").onclick = exportCSVDay;

  // editar
  document.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.onclick = () => {
      const [salaEnc, bloqueId] = btn.getAttribute("data-edit").split("|");
      const sala = decodeURIComponent(salaEnc);
      const r = getReserva(fecha, edificio, sala, bloqueId);

      state.draft = {
        sala,
        bloqueId,
        reservadoPor: r?.reservadoPor ?? "",
        curso: r?.curso ?? "",
        motivo: r?.motivo ?? "",
        contacto: r?.contacto ?? "",
      };
      save();
      location.hash = "#/reservar";
    };
  });

  // eliminar
  document.querySelectorAll("[data-del]").forEach((btn) => {
    btn.onclick = () => {
      const [salaEnc, bloqueId] = btn.getAttribute("data-del").split("|");
      const sala = decodeURIComponent(salaEnc);

      ensureReservaPath(fecha, edificio, sala, bloqueId);
      state.reservas[fecha][edificio][sala][bloqueId] = null;
      save();
      viewReporte();
    };
  });
}

/* ============================================================
   12) Router SPA
   ============================================================ */
function router() {
  setActiveNav();
  const hash = location.hash || "#/tablero";

  if (hash === "#/tablero") return viewTablero();
  if (hash === "#/reservar") return viewReservar();
  if (hash === "#/reporte") return viewReporte();

  $("#app").innerHTML = `<h1 class="h1">Ruta no encontrada</h1><p class="small">${escapeHtml(hash)}</p>`;
}

window.addEventListener("hashchange", router);
window.addEventListener("load", () => {
  if (!location.hash) location.hash = "#/tablero";

  const fechaInp = document.getElementById("fechaSel");
  if (fechaInp) {
    fechaInp.setAttribute("min", todayISO());
  }

  router();
});