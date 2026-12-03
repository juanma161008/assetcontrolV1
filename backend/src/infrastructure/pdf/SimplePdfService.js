import fs from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { buildMaintenanceOrderHtml } from "./maintenanceOrderHtml.js";
import resolveChromiumPath from "./resolveChromiumPath.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let logoM5DataUrl = null;
function getLogoM5DataUrl() {
  if (!logoM5DataUrl) {
    const buffer = fs.readFileSync(path.join(__dirname, "assets", "logom5.png"));
    logoM5DataUrl = `data:image/png;base64,${buffer.toString("base64")}`;
  }
  return logoM5DataUrl;
}

function mapDocumentoData(datos, orden) {
  return {
    numeroOrden: datos.numero,
    mantenimientoConsecutivo: datos.mantenimiento_id,
    activo: {
      id: datos.activo_id,
      activo: datos.activo,
      nombre: datos.activo_nombre,
      serial: datos.serial,
      equipo: datos.equipo,
      categoria_activo: datos.categoria_activo,
      campos_especificos: datos.campos_especificos || {},
      marca: datos.marca,
      modelo: datos.modelo,
      procesador: datos.procesador,
      ram: datos.ram,
      tiporam: datos.tiporam,
      tipodisco: datos.tipodisco,
      hdd: datos.hdd,
      os: datos.os,
      areaprincipal: datos.areaprincipal,
      areasecundaria: datos.areasecundaria,
      sede: datos.sede || datos.entidad_nombre,
      estado: datos.activo_estado
    },
    mantenimiento: {
      id: datos.mantenimiento_id,
      tipo: datos.mantenimiento_tipo,
      estado: orden?.estado,
      tecnico: datos.tecnico_nombre,
      fecha: datos.mantenimiento_fecha,
      cambio_partes: datos.cambio_partes,
      descripcion: datos.mantenimiento_descripcion
    },
    factura: {
      numeroFactura: datos.numero,
      numeroOrden: datos.numero,
      fecha: datos.orden_fecha,
      usuarioNombre: datos.firmante_nombre || "",
      usuarioArea: datos.firmante_area || "",
      usuarioCargo: datos.firmante_cargo || "",
      usuarioFirma: datos.usuario_firma || "",
      estadoOrden: orden?.estado,
      interventorNombre: datos.interventor_nombre || "",
      interventorFirma: datos.interventor_firma || "",
      comentarioInterventor: datos.comentario_interventor || ""
    }
  };
}

async function launchBrowser() {
  const executablePath = resolveChromiumPath();
  const profileRoot = path.resolve(__dirname, "../../../../tmp/puppeteer-profiles");
  await mkdir(profileRoot, { recursive: true });
  const userDataDir = await mkdtemp(path.join(profileRoot, "pdf-"));

  try {
    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
      userDataDir,
      timeout: 60000,
      protocolTimeout: 540000,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-extensions",
        "--password-store=basic",
        "--no-first-run",
        "--no-default-browser-check"
      ],
      // Set PUPPETEER_DUMPIO=true temporarily to capture Chromium startup
      // output in the backend log when diagnosing a machine-specific failure.
      dumpio: process.env.PUPPETEER_DUMPIO === "true"
    });
    return { browser, userDataDir };
  } catch (error) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    error.message = `No se pudo iniciar el navegador para generar el PDF (${executablePath}): ${error.message}. Perfil temporal: ${userDataDir}. Si persiste, define PUPPETEER_DUMPIO=true para registrar el stderr completo.`;
    throw error;
  }
}

async function closeBrowserSession(session) {
  try {
    await session.browser.close();
  } finally {
    await rm(session.userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function renderHtmlToPdf(html) {
  const session = await launchBrowser();

  try {
    const page = await session.browser.newPage();
    await page.setContent(html, { waitUntil: "load", timeout: 0 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images || []).map((image) => image.decode().catch(() => {}))
      );
    });
    return await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
      pageRanges: ""
    });
  } finally {
    await closeBrowserSession(session);
  }
}

// Ancho de una hoja A4 a 96dpi, para que la captura conserve las proporciones
// del mismo documento que se ve en pantalla y se imprime en el PDF.
const A4_WIDTH_PX = 794;

async function renderHtmlToPng(html) {
  const session = await launchBrowser();

  try {
    const page = await session.browser.newPage();
    await page.setViewport({ width: A4_WIDTH_PX, height: 1123, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "networkidle0" });
    return await page.screenshot({ type: "png", fullPage: true });
  } finally {
    await closeBrowserSession(session);
  }
}

// Version en lote: abre un solo navegador y reutiliza una pestaña para varias
// ordenes, en vez de lanzar/cerrar Chromium por cada una (lo que vuelve
// impracticable un informe con decenas de ordenes). Entrega JPEG en vez de PNG
// porque aqui la imagen es evidencia dentro de un PDF mas grande, no el
// archivo final que descarga el usuario, y pesa varias veces menos.
async function renderHtmlListToJpeg(htmls) {
  const session = await launchBrowser();

  try {
    const resultados = new Array(htmls.length).fill(null);
    const workerCount = Math.min(6, htmls.length);
    let nextIndex = 0;

    await Promise.all(Array.from({ length: workerCount }, async () => {
      const page = await session.browser.newPage();
      await page.setViewport({ width: A4_WIDTH_PX, height: 1123, deviceScaleFactor: 1 });

      try {
        while (nextIndex < htmls.length) {
          const index = nextIndex;
          nextIndex += 1;
          try {
            await page.setContent(htmls[index], { waitUntil: "load", timeout: 90000 });
            await page.evaluate(() => Promise.all(
              Array.from(document.images || []).map((image) => image.decode().catch(() => {}))
            ));
            resultados[index] = await page.screenshot({ type: "jpeg", quality: 68, fullPage: true });
          } catch {
            // Una evidencia dañada no debe impedir que se genere el informe completo.
          }
        }
      } finally {
        await page.close();
      }
    }));

    return resultados;
  } finally {
    await closeBrowserSession(session);
  }
}

// Renderiza la orden con Puppeteer usando la misma plantilla HTML que ve el usuario
// (logo, tarjetas, firmas como imagen), en vez de un texto plano, para que el PDF del
// respaldo automatico y el de descarga individual sean el documento real de la orden.
export default class SimplePdfService {
  constructor(ordenRepo) {
    this.ordenRepo = ordenRepo;
  }

  async obtenerHtml(orden = {}) {
    const datos = await this.ordenRepo.findDocumentData(orden.id);
    if (!datos) {
      throw new Error(`No se encontro informacion del documento para la orden ${orden?.numero || orden?.id}`);
    }

    return buildMaintenanceOrderHtml({
      ...mapDocumentoData(datos, orden),
      logos: { logoM5: getLogoM5DataUrl() }
    });
  }

  async obtenerHtmlsLote(ordenes = []) {
    const ordenesValidas = (Array.isArray(ordenes) ? ordenes : []).filter((orden) => orden?.id);
    const htmlsPorOrden = new Map();
    if (!ordenesValidas.length) return htmlsPorOrden;

    if (typeof this.ordenRepo.findDocumentDataByIds === "function") {
      const filas = await this.ordenRepo.findDocumentDataByIds(ordenesValidas.map((orden) => orden.id));
      const datosPorOrden = new Map();
      (Array.isArray(filas) ? filas : []).forEach((fila) => {
        const key = String(fila.orden_id);
        if (!datosPorOrden.has(key)) datosPorOrden.set(key, fila);
      });

      for (const orden of ordenesValidas) {
        const datos = datosPorOrden.get(String(orden.id));
        if (!datos) continue;
        htmlsPorOrden.set(orden.id, buildMaintenanceOrderHtml({
          ...mapDocumentoData(datos, orden),
          logos: { logoM5: getLogoM5DataUrl() }
        }));
      }
      return htmlsPorOrden;
    }

    for (const orden of ordenesValidas) {
      try {
        htmlsPorOrden.set(orden.id, await this.obtenerHtml(orden));
      } catch {
        // Se omite el documento que no se pudo reconstruir.
      }
    }
    return htmlsPorOrden;
  }

  async generar(orden = {}) {
    const html = await this.obtenerHtml(orden);
    return renderHtmlToPdf(html);
  }

  async generarPng(orden = {}) {
    const html = await this.obtenerHtml(orden);
    return renderHtmlToPng(html);
  }

  // Genera una imagen JPEG de evidencia por cada orden, reutilizando un solo
  // navegador. Devuelve un Map ordenId -> data URL, saltandose (sin
  // interrumpir el resto) las ordenes cuyo documento no se pudo reconstruir.
  async generarEvidenciasLote(ordenes = []) {
    const validas = [];
    const htmls = [];

    if (typeof this.ordenRepo.findDocumentDataByIds === "function") {
      const ordenesValidas = (Array.isArray(ordenes) ? ordenes : []).filter((orden) => orden?.id);
      const datosPorOrden = new Map();
      try {
        const filas = await this.ordenRepo.findDocumentDataByIds(ordenesValidas.map((orden) => orden.id));
        (Array.isArray(filas) ? filas : []).forEach((fila) => {
          const key = String(fila.orden_id);
          if (!datosPorOrden.has(key)) datosPorOrden.set(key, fila);
        });
      } catch {
        // Fallback below retains evidence for repositories without batch support.
      }

      for (const orden of ordenesValidas) {
        const datos = datosPorOrden.get(String(orden.id));
        if (!datos) continue;
        try {
          htmls.push(buildMaintenanceOrderHtml({
            ...mapDocumentoData(datos, orden),
            logos: { logoM5: getLogoM5DataUrl() }
          }));
          validas.push(orden);
        } catch {
          // Se omite esa orden puntual; el informe sigue con las demás.
        }
      }
      datosPorOrden.clear();
    }

    if (!htmls.length) for (const orden of ordenes) {
      try {
        const html = await this.obtenerHtml(orden);
        validas.push(orden);
        htmls.push(html);
      } catch {
        // Se omite esa orden puntual; el informe sigue con las demas.
      }
    }

    if (htmls.length === 0) {
      return new Map();
    }

    const buffers = await renderHtmlListToJpeg(htmls);
    const mapa = new Map();
    validas.forEach((orden, index) => {
      const buffer = buffers[index];
      if (buffer) {
        mapa.set(orden.id, `data:image/jpeg;base64,${buffer.toString("base64")}`);
      }
      buffers[index] = null;
    });

    return mapa;
  }

  // Renderiza un documento HTML cualquiera (ej. el informe tecnico completo)
  // a PDF, reutilizando el mismo Chromium que usan generar()/generarPng().
  async generarPdfDesdeHtml(html) {
    return renderHtmlToPdf(html);
  }
}
