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

  const renderFirma = (firma) => firma
    ? `<img class="firma-imagen" src="${escapeHtml(firma)}" alt="Firma registrada" />`
    : '<div class="firma-vacia">Sin firma registrada</div>';

  const renderItem = (item, esPrimero = false) => {
    const campos = item.camposEspecificos && typeof item.camposEspecificos === "object"
      ? item.camposEspecificos
      : {};
    const detallesAire = [
      ["Capacidad", campos.capacidad_btu || campos.btu],
      ["Refrigerante", campos.refrigerante || campos.tipo_refrigerante],
      ["Voltaje", campos.voltaje],
      ["Sistema", campos.tipo_aire],
      ["Ubicación", campos.ubicacion || item.area],
      ["Observaciones del activo", campos.observaciones]
    ].filter(([, valor]) => valor);
    return `
      <article class="orden-documento${esPrimero ? " primera-orden" : ""}${item.esPuntoRed ? " orden-punto-red" : ""}">
        <header class="orden-encabezado">
          <div><div class="empresa">Microcinco S.A.S.</div><h2>Orden de mantenimiento</h2></div>
          <div class="orden-numero"><b>${escapeHtml(item.ordenNumero || "-")}</b><br>${escapeHtml(item.ordenAprobada ? "APROBADA" : "")}</div>
        </header>
        ${item.esPuntoRed ? '<div class="punto-red-etiqueta">PUNTO DE RED</div>' : ""}
        <div class="orden-subtitulo">${escapeHtml(item.entidad || "-")} · ${escapeHtml(formatDate(item.ordenFecha || item.fecha))}</div>
        <section class="orden-seccion"><h3>Datos del activo</h3><div class="orden-grid">
          <div><b>Activo:</b> ${escapeHtml(item.activoCodigo || item.activoNombre || "-")}</div>
          <div><b>Nombre:</b> ${escapeHtml(item.activoNombre || "-")}</div>
          <div><b>Equipo:</b> ${escapeHtml(item.equipoLabel || "-")}</div>
          <div><b>Serial:</b> ${escapeHtml(item.serial || "-")}</div>
          <div><b>Marca / modelo:</b> ${escapeHtml(item.marca || "-")} / ${escapeHtml(item.modelo || "-")}</div>
          <div><b>Área principal:</b> ${escapeHtml(item.area || "-")}</div>
          <div><b>Área secundaria:</b> ${escapeHtml(item.areaSecundaria || "-")}</div>
          <div><b>Entidad:</b> ${escapeHtml(item.entidad || "-")}</div>
          ${detallesAire.map(([label, value]) => `<div><b>${escapeHtml(label)}:</b> ${escapeHtml(value)}</div>`).join("")}
        </div></section>
        <section class="orden-seccion"><h3>Intervención técnica</h3><div class="orden-grid">
          <div><b>Tipo:</b> ${escapeHtml(item.tipo || "-")}</div>
          <div><b>N.º mantenimiento:</b> ${escapeHtml(item.numeroMantenimiento || "-")}</div>
          <div><b>Fecha:</b> ${escapeHtml(formatDate(item.fecha))}</div>
          <div><b>Técnico:</b> ${escapeHtml(item.tecnico || "-")}</div>
          <div class="ancho-completo"><b>Cambio de partes:</b> ${escapeHtml(item.cambioPartes || "-")}</div>
          <div class="ancho-completo"><b>Descripción / observaciones:</b><br>${escapeHtml(item.descripcion || "Se realiza el mantenimiento correspondiente.")}</div>
        </div></section>
        <section class="orden-seccion"><h3>Firmas y autorización</h3><div class="firmas-grid">
          <div class="firma-card"><b>Usuario habitual</b><div>${escapeHtml(item.firmanteNombre || "-")}</div><div>${escapeHtml(item.firmanteArea || "-")} ${escapeHtml(item.firmanteCargo || "")}</div>${renderFirma(item.usuarioFirma)}</div>
          <div class="firma-card"><b>Interventor</b><div>${escapeHtml(item.interventorNombre || "-")}</div>${renderFirma(item.interventorFirma)}${item.comentarioInterventor ? `<div><b>Comentario:</b> ${escapeHtml(item.comentarioInterventor)}</div>` : ""}</div>
        </div></section>
      </article>
    `;
  };

  const renderGrupo = (grupo, esPrimerGrupo = false) => `
    <section class="equipo-grupo">
      <h2>${escapeHtml(grupo.equipoLabel)}</h2>
      <p class="equipo-resumen">En este periodo se realizaron ${grupo.items.length} solicitud${grupo.items.length === 1 ? "" : "es"} para este dispositivo, las cuales se atendieron de la siguiente forma:</p>
      ${grupo.items.map((item, index) => renderItem(
        { ...item, equipoLabel: grupo.equipoLabel },
        esPrimerGrupo && index === 0
      )).join("")}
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
      ${entidad.grupos.map((grupo, index) => renderGrupo(grupo, index === 0)).join("")}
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
      .orden-documento { break-before: page; page-break-before: always; break-after: page; page-break-after: always; border: 1px solid #d9e3f5; border-radius: 10px; padding: 14px; margin: 14px 0; background: #fff; break-inside: avoid-page; page-break-inside: avoid; }
      .orden-documento.primera-orden { break-before: auto; page-break-before: auto; }
      .orden-documento.orden-punto-red { border: 2px solid #0b3d91; background: #edf5ff; }
      .orden-encabezado { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #021F59; padding-bottom: 8px; }
      .orden-encabezado h2 { margin: 2px 0 0; color: #021F59; font-size: 18px; }
      .orden-encabezado .empresa { color: #475569; font-size: 10px; font-weight: 700; }
      .orden-numero { text-align: right; color: #021F59; font-size: 13px; }
      .orden-numero b { font-size: 17px; }
      .orden-subtitulo { margin: 8px 0; color: #475569; }
      .orden-seccion { margin-top: 10px; border: 1px solid #d9e3f5; border-radius: 8px; overflow: hidden; break-inside: avoid; }
      .orden-seccion h3 { margin: 0; padding: 7px 10px; font-size: 12px; color: #fff; background: #021F59; }
      .orden-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 9px; }
      .orden-grid > div { padding: 6px; border: 1px solid #e2e8f0; border-radius: 6px; background: #f8fbff; overflow-wrap: anywhere; }
      .orden-grid .ancho-completo { grid-column: 1 / -1; }
      .firmas-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 9px; }
      .firma-card { padding: 8px; border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fbff; overflow-wrap: anywhere; }
      .firma-card > div { margin-top: 4px; }
      .firma-imagen { display: block; max-width: 180px; max-height: 60px; margin-top: 6px; object-fit: contain; }
      .firma-vacia { color: #64748b; margin-top: 6px; font-style: italic; }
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
