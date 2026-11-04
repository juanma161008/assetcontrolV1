function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("es-CO");
}

// Mismo diseno (colores, tarjetas) que maintenanceOrderHtml.js, para que este
// informe se vea como parte de la misma familia de documentos de la app.
// `entidades` es una lista porque un mismo informe puede consolidar varias
// entidades a la vez, cada una con su propio desglose por tipo de equipo.
export function buildReporteTecnicoHtml({
  dirigidoA = "",
  ciudad = "",
  periodoTexto = "",
  logoM5 = "",
  categoriaLabel = "Mantenimientos",
  nombreInforme = "Informe Técnico Microcinco",
  entidades = []
} = {}) {
  const totalGeneral = entidades.reduce((sum, entidad) => sum + (entidad.totalOrdenes || 0), 0);

  const renderItem = (item) => `
    <div class="orden-card${item.esPuntoRed ? " orden-punto-red" : ""}">
      <div class="orden-datos">
        ${item.esPuntoRed ? '<div class="punto-red-etiqueta">PUNTO DE RED INCLUIDO EN EL INFORME</div>' : ""}
        <div class="orden-titulo">Mantenimiento ${escapeHtml(item.tipo || "-")} Orden ${escapeHtml(item.ordenNumero || "-")} Activo ${escapeHtml(item.activoCodigo || "-")}</div>
        ${item.esPuntoRed ? `<div><b>Referencia del punto de red:</b> ${escapeHtml(item.activoCodigo || "-")}.</div>` : ""}
        <div><b>Entidad:</b> ${escapeHtml(item.area || "-")}.</div>
        <div><b>Reporte:</b> Mantenimiento ${escapeHtml(item.tipo || "-")}.</div>
        <div><b>Fecha:</b> ${escapeHtml(formatDate(item.fecha))}</div>
        <ul class="orden-obs">
          <li>${escapeHtml(item.descripcion || "Se realiza el mantenimiento correspondiente.")}</li>
        </ul>
      </div>
      ${item.evidenciaDataUrl
        ? `<div class="orden-evidencia"><img src="${escapeHtml(item.evidenciaDataUrl)}" alt="Evidencia orden ${escapeHtml(item.ordenNumero || "")}" /></div>`
        : ""}
    </div>
  `;

  const renderGrupo = (grupo) => `
    <section class="equipo-grupo">
      <h2>${escapeHtml(grupo.equipoLabel)}</h2>
      <p class="equipo-resumen">En este periodo se realizaron ${grupo.items.length} solicitud${grupo.items.length === 1 ? "" : "es"} para este dispositivo, las cuales se atendieron de la siguiente forma:</p>
      ${grupo.items.map(renderItem).join("")}
    </section>
  `;

  const renderEntidad = (entidad) => `
    <section class="entidad-bloque">
      <div class="entidad-titulo">${escapeHtml(entidad.entidadNombre || "-")}</div>
      <p class="entidad-resumen">
        Durante ${escapeHtml(periodoTexto)} se atendieron en <b>${escapeHtml(entidad.entidadNombre || "-")}</b>
        un total de <b>${entidad.totalOrdenes}</b> solicitud${entidad.totalOrdenes === 1 ? "" : "es"} de servicio con orden aprobada
        (${escapeHtml(entidad.resumenTexto)}), distribuidas en ${entidad.cantidadEquipos}
        tipo${entidad.cantidadEquipos === 1 ? "" : "s"} de equipo. A continuación se detalla cada intervención
        con su respectiva evidencia y la aprobación formal del interventor de la entidad.
      </p>
      <div class="seccion-general">DETALLE DE ${escapeHtml(categoriaLabel.toUpperCase())}</div>
      ${entidad.grupos.map(renderGrupo).join("")}
    </section>
  `;

  return `
<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(nombreInforme)}</title>
    <style>
      * { box-sizing: border-box; }
      @page { size: A4; margin: 14mm; }
      html, body { margin: 0; padding: 0; }
      body {
        font-family: Arial, sans-serif;
        color: #1f2937;
        font-size: 12px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .portada-cover {
        min-height: 240mm; display: flex; flex-direction: column; align-items: center;
        justify-content: center; text-align: center; page-break-after: always;
      }
      .portada-cover img { max-height: 90px; max-width: 220px; object-fit: contain; margin-bottom: 40px; }
      .portada-cover .dirigido { font-size: 15px; color: #334155; margin-bottom: 10px; }
      .portada-cover .nombre-documento { font-size: 24px; font-weight: 700; color: #021F59; margin-bottom: 14px; max-width: 480px; }
      .portada-cover .ciudad { font-size: 14px; color: #475569; }
      .resumen-inicial { border: 2px solid #021F59; border-radius: 10px; padding: 20px; margin-bottom: 18px; }
      .resumen-inicial h1 { margin: 0 0 2px; font-size: 15px; color: #334155; font-weight: 600; }
      .resumen-inicial .periodo { font-size: 14px; color: #475569; margin-top: 2px; }
      .resumen-inicial .entidades-incluidas { font-size: 12px; color: #475569; margin-top: 10px; }
      .resumen-inicial .intro { font-size: 12px; color: #334155; line-height: 1.6; margin-top: 14px; text-align: justify; }
      .entidad-bloque { margin-top: 10px; }
      .entidad-bloque + .entidad-bloque { margin-top: 26px; page-break-before: always; }
      .entidad-titulo { font-size: 16px; font-weight: 700; color: #021F59; border-bottom: 2px solid #021F59; padding-bottom: 4px; margin-bottom: 8px; }
      .entidad-resumen { font-size: 12px; color: #334155; line-height: 1.6; margin: 0 0 10px; text-align: justify; }
      .seccion-general { background: #021F59; color: #fff; padding: 8px 14px; border-radius: 8px; font-size: 14px; font-weight: 700; margin: 10px 0 10px; }
      .equipo-grupo { margin-bottom: 16px; }
      .equipo-grupo h2 { margin: 0 0 4px; padding: 8px 10px; font-size: 13px; background: #0b3d91; color: #fff; border-radius: 8px 8px 0 0; }
      .equipo-resumen { margin: 0 0 10px; padding: 6px 10px; font-size: 12px; color: #334155; background: #f1f5f9; border: 1px solid #d9e3f5; border-top: none; border-radius: 0 0 8px 8px; }
      .orden-card {
        display: flex; gap: 12px; align-items: flex-start;
        border: 1px solid #d9e3f5; border-radius: 8px; padding: 10px; margin-bottom: 8px; background: #f8fbff;
        break-inside: avoid-page; page-break-inside: avoid;
      }
      .orden-punto-red { border: 2px solid #0b3d91; background: #edf5ff; }
      .punto-red-etiqueta { display: inline-block; margin-bottom: 5px; padding: 3px 7px; border-radius: 5px; background: #0b3d91; color: #fff; font-size: 10px; font-weight: 700; }
      .orden-datos { flex: 1; min-width: 0; font-size: 12px; line-height: 1.5; }
      .orden-titulo { font-weight: 700; color: #021F59; margin-bottom: 3px; }
      .orden-obs { margin: 4px 0 0; padding-left: 16px; }
      .orden-evidencia { flex: 0 0 220px; }
      .orden-evidencia img { width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; display: block; }
      .cierre { margin-top: 22px; padding: 14px 16px; border: 1px solid #d9e3f5; border-radius: 10px; background: #f8fbff; font-size: 12px; color: #334155; line-height: 1.6; text-align: justify; break-inside: avoid-page; page-break-inside: avoid; }
      .cierre b { color: #021F59; }
    </style>
  </head>
  <body>
    <div class="portada-cover">
      ${logoM5 ? `<img src="${escapeHtml(logoM5)}" alt="Microcinco" />` : ""}
      <div class="dirigido"><b>Dirigido a:</b> ${escapeHtml(dirigidoA || "-")}</div>
      <div class="nombre-documento">${escapeHtml(nombreInforme)}</div>
      <div class="ciudad">${escapeHtml(ciudad || "-")}</div>
    </div>

    <div class="resumen-inicial">
      <h1>${entidades.length > 1 ? "Varias entidades" : escapeHtml(entidades[0]?.entidadNombre || "-")}</h1>
      <div class="periodo">${escapeHtml(periodoTexto)}</div>
      ${entidades.length > 1
        ? `<div class="entidades-incluidas"><b>Entidades incluidas:</b> ${entidades.map((e) => escapeHtml(e.entidadNombre || "-")).join(", ")}</div>`
        : ""}
      <p class="intro">
        Microcinco S.A.S. presenta a continuación el informe técnico gerencial de
        <b>${escapeHtml(categoriaLabel.toLowerCase())}</b> correspondiente a
        <b>${escapeHtml(periodoTexto)}</b>, con el resumen y la evidencia documental de las órdenes
        ejecutadas y formalmente aprobadas por el interventor de cada entidad durante el
        periodo. En total se atendieron <b>${totalGeneral}</b> solicitud${totalGeneral === 1 ? "" : "es"}
        de servicio${entidades.length > 1 ? ` en ${entidades.length} entidades` : ""}, cuyo detalle,
        clasificación por tipo de equipo y respaldo fotográfico se presentan a continuación.
      </p>
    </div>

    ${entidades.map(renderEntidad).join("")}

    <div class="cierre">
      Todas las órdenes de mantenimiento incluidas en este informe cuentan con la aprobación formal
      del interventor designado por cada entidad, lo que garantiza la trazabilidad, calidad y
      cumplimiento del servicio técnico prestado por Microcinco S.A.S. durante ${escapeHtml(periodoTexto)}.
    </div>
  </body>
</html>
  `.trim();
}
