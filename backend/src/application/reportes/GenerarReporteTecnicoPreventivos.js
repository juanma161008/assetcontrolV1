import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReporteTecnicoHtml } from "../../infrastructure/pdf/reporteTecnicoHtml.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let logoM5DataUrl = null;
function getLogoM5DataUrl() {
  if (!logoM5DataUrl) {
    const buffer = fs.readFileSync(
      path.join(__dirname, "..", "..", "infrastructure", "pdf", "assets", "logom5.png")
    );
    logoM5DataUrl = `data:image/png;base64,${buffer.toString("base64")}`;
  }
  return logoM5DataUrl;
}

const MESES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

// Los tipos de equipo se guardan libres (texto) en activos.equipo; aqui se
// traducen a la etiqueta que usa este informe. Lo que no este en el mapa se
// muestra tal cual quedo guardado.
const ETIQUETAS_EQUIPO = {
  "all in one": "AIO (Todo en Uno)",
  "desktop": "CPU (Equipo de Escritorio)",
  "laptop": "Laptop (Portátil)",
  "ergotron": "Ergotron (Brazo Articulado)",
  "escaner": "Escáner",
  "impresora": "Impresora",
  "styleview": "Styleview (Carro Móvil)",
  "rack": "Rack (Gabinete de Red)"
};

const tituloCase = (value = "") =>
  String(value || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const etiquetaEquipo = (equipo = "") => {
  const key = String(equipo || "").trim().toLowerCase();
  return ETIQUETAS_EQUIPO[key] || tituloCase(equipo) || "Sin clasificar";
};

const normalizarTipo = (tipo = "") =>
  String(tipo || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

// Predictivo se agrupa con preventivo; el informe Correctivo solo debe incluir
// registros realmente correctivos, no otros tipos como punto de red o cronograma.
const esPreventivoPuro = (tipo = "") =>
  ["preventivo", "predictivo"].includes(normalizarTipo(tipo));
const esCorrectivo = (tipo = "") => normalizarTipo(tipo) === "correctivo";

const CATEGORIAS = {
  todos: {
    filtro: () => true,
    label: "Todas las órdenes de mantenimiento aprobadas",
    labelSustantivo: "mantenimiento",
    nombreCorto: "Todas-Las-Ordenes"
  },
  preventivo: {
    filtro: (tipo) => esPreventivoPuro(tipo),
    label: "Mantenimientos Preventivos",
    labelSustantivo: "mantenimiento preventivo",
    nombreCorto: "Preventivo"
  },
  correctivo: {
    filtro: (tipo) => esCorrectivo(tipo),
    label: "Mantenimientos Correctivos",
    labelSustantivo: "mantenimiento correctivo",
    nombreCorto: "Correctivo"
  }
};

// Arma una frase tipo "5 de tipo Preventivo, 3 de tipo Correctivo y 1 de tipo
// Preventivo Punto De Red" a partir del conteo por tipo de mantenimiento, sin
// asumir de antemano cuales tipos existen (cualquier valor libre es valido).
const formatResumenTipos = (resumenTipos) => {
  const partes = Array.from(resumenTipos.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([tipo, count]) => `${count} de tipo ${tipo}`);

  if (partes.length <= 1) {
    return partes[0] || "";
  }

  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
};

export default class GenerarReporteTecnicoPreventivos {
  constructor(ordenRepo, pdfService) {
    this.ordenRepo = ordenRepo;
    this.pdfService = pdfService;
  }

  async execute({ entidadIds, year, month, dirigidoA, ciudad, categoria, categoriaActivo = "" }) {
    const idsNum = (Array.isArray(entidadIds) ? entidadIds : [entidadIds])
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);
    const yearNum = Number(year);
    const monthNum = Number(month);
    const categoriaConfig = CATEGORIAS[String(categoria || "").trim().toLowerCase()];

    if (!idsNum.length) {
      throw new Error("Selecciona al menos una entidad válida");
    }
    if (!Number.isInteger(yearNum) || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      throw new Error("Selecciona un periodo (mes y año) válido");
    }
    if (!categoriaConfig) {
      throw new Error("Selecciona la categoría del informe (preventivos o correctivos)");
    }
    const categoriaActivoNormalizada = String(categoriaActivo || "").trim();
    if (categoriaActivoNormalizada && !["Aires acondicionados", "Todos los equipos"].includes(categoriaActivoNormalizada)) {
      throw new Error("La categoría de activos seleccionada no es válida");
    }

    // mantenimientos.fecha es tipo DATE (sin hora). Si se pasan objetos Date de JS,
    // node-postgres los serializa usando la hora local del proceso (America/Bogota,
    // UTC-5) antes de que Postgres los recorte a solo fecha, y eso corre el limite
    // superior un dia hacia atras -- excluyendo por error el ultimo dia del mes.
    // Con strings 'YYYY-MM-DD' no hay conversion de huso horario de por medio.
    const pad2 = (value) => String(value).padStart(2, "0");
    const desde = `${yearNum}-${pad2(monthNum)}-01`;
    const hastaYear = monthNum === 12 ? yearNum + 1 : yearNum;
    const hastaMonth = monthNum === 12 ? 1 : monthNum + 1;
    const hasta = `${hastaYear}-${pad2(hastaMonth)}-01`;

    const todasLasFilas = await this.ordenRepo.findMantenimientosAprobadosPorPeriodo({
      entidadIds: idsNum,
      desde,
      hasta,
      categoriaActivo: categoriaActivoNormalizada || null
    });
    const filas = todasLasFilas.filter((fila) => categoriaConfig.filtro(fila.tipo));

    if (!filas.length) {
      throw new Error(
        `No hay órdenes aprobadas de ${categoriaConfig.labelSustantivo} para esas entidades y ese periodo.`
      );
    }

    // El informe debe incluir cada orden tal como se genera al descargarla,
    // incluyendo el membrete de Microcinco, los datos completos y las firmas.
    // Se reutiliza la plantilla individual para evitar una segunda versión
    // resumida del documento dentro del informe.
    const documentosPorOrden = await this.pdfService.obtenerHtmlsLote(
      filas.map((fila) => ({ id: fila.orden_id, numero: fila.orden_numero }))
    );
    if (filas.some((fila) => !documentosPorOrden.get(fila.orden_id))) {
      throw new Error("No se pudo reconstruir una o más órdenes aprobadas para incluirlas en el informe.");
    }
    const htmlOrdenReferencia = documentosPorOrden.values().next().value || "";
    const ordenHtmlStyles = (htmlOrdenReferencia.match(/<style[\s\S]*?<\/style>/gi) || []).join("\n");

    const porEntidad = new Map();
    for (const fila of filas) {
      const entidadKey = fila.entidad_id;
      if (!porEntidad.has(entidadKey)) {
        porEntidad.set(entidadKey, {
          entidadNombre: fila.entidad_nombre || "-",
          gruposPorEquipo: new Map(),
          resumenTipos: new Map()
        });
      }
      const entradaEntidad = porEntidad.get(entidadKey);
      const label = etiquetaEquipo(fila.equipo);
      if (!entradaEntidad.gruposPorEquipo.has(label)) {
        entradaEntidad.gruposPorEquipo.set(label, []);
      }
      entradaEntidad.gruposPorEquipo.get(label).push({
        ordenHtml: documentosPorOrden.get(fila.orden_id) || "",
        tipo: fila.tipo || "Mantenimiento",
        ordenNumero: fila.orden_numero,
        activoCodigo: fila.activo_codigo,
        esPuntoRed: String(fila.equipo || "").trim().toLowerCase() === "punto de red",
        area: tituloCase(fila.area_principal),
        entidad: fila.entidad_nombre,
        fecha: fila.fecha,
        descripcion: fila.descripcion,
        ordenAprobada: fila.orden_estado === "Aprobada",
        ordenFecha: fila.orden_fecha,
        tecnico: fila.tecnico_nombre,
        numeroMantenimiento: fila.mantenimiento_id,
        cambioPartes: fila.cambio_partes,
        activoNombre: fila.activo_nombre,
        serial: fila.activo_serial,
        marca: fila.activo_marca,
        modelo: fila.activo_modelo,
        areaSecundaria: fila.activo_area_secundaria,
        firmanteNombre: fila.firmante_nombre,
        firmanteArea: fila.firmante_area,
        firmanteCargo: fila.firmante_cargo,
        usuarioFirma: fila.usuario_firma,
        interventorNombre: fila.interventor_nombre,
        interventorFirma: fila.interventor_firma,
        comentarioInterventor: fila.comentario_interventor,
        camposEspecificos: fila.activo_campos_especificos || {}
      });

      const tipoKey = fila.tipo || "Mantenimiento";
      entradaEntidad.resumenTipos.set(tipoKey, (entradaEntidad.resumenTipos.get(tipoKey) || 0) + 1);
    }

    const entidades = Array.from(porEntidad.values()).map(({ entidadNombre, gruposPorEquipo, resumenTipos }) => ({
      entidadNombre,
      totalOrdenes: Array.from(resumenTipos.values()).reduce((sum, count) => sum + count, 0),
      resumenTexto: formatResumenTipos(resumenTipos),
      cantidadEquipos: gruposPorEquipo.size,
      grupos: Array.from(gruposPorEquipo.entries())
        .map(([equipoLabel, items]) => ({ equipoLabel, items }))
        .sort((a, b) => {
          const aEsPuntoRed = a.equipoLabel === "Punto de Red";
          const bEsPuntoRed = b.equipoLabel === "Punto de Red";
          if (aEsPuntoRed !== bEsPuntoRed) return aEsPuntoRed ? -1 : 1;
          return b.items.length - a.items.length;
        })
    }));

    const periodoTexto = `${MESES_ES[monthNum - 1]} de ${yearNum}`;

    const categoriaActivoLabel = categoriaActivoNormalizada === "Aires acondicionados"
      ? "Aires acondicionados"
      : categoria === "todos" && !categoriaActivoNormalizada
        ? "Equipos sin aires acondicionados"
        : "Todos los equipos";
    const nombreCorto = categoriaActivoLabel === "Aires acondicionados"
      ? `${categoriaConfig.nombreCorto}-Aires-Acondicionados`
      : categoria === "todos" && !categoriaActivoNormalizada
        ? "Todas-Las-Ordenes-Sin-Aires-Acondicionados"
        : `${categoriaConfig.nombreCorto}-Todos-los-equipos`;
    const html = buildReporteTecnicoHtml({
      dirigidoA,
      ciudad,
      periodoTexto,
      logoM5: getLogoM5DataUrl(),
      ordenHtmlStyles,
      categoriaLabel: `${categoriaConfig.label} - ${categoriaActivoLabel}`,
      nombreInforme: `Informe Técnico Microcinco - ${nombreCorto}`,
      entidades
    });

    const pdfBuffer = await this.pdfService.generarPdfDesdeHtml(html);
    return {
      pdfBuffer,
      totalOrdenes: filas.length,
      periodoTexto,
      nombreArchivo: `Informe-Tecnico-Microcinco-${nombreCorto}-${periodoTexto.replace(/\s+/g, "-")}.pdf`
    };
  }
}
