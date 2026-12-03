import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import JSZip from "jszip";
import httpClient from "../../services/httpClient";
import { getCurrentUser, isAuthenticated } from "../../services/authService";
import { hasPermission } from "../../utils/permissions";
import FirmaDigital from "../../components/shared/FirmaDigital";
import PaginationControls, { usePaginatedItems } from "../../components/common/PaginationControls";
import { buildMaintenanceOrderHtml } from "../../utils/emailDocuments";
import { imageToDataUrl } from "../../utils/imageToDataUrl";
import { renderHtmlToPdfBlob, renderHtmlToPngBlob } from "../../utils/htmlToPdf";
import useSilentAutoRefresh from "../../hooks/useSilentAutoRefresh";
import logoM5 from "../../assets/logos/logom5.png";
import "../../styles/OrdenesPage.css";

const DIGIT_GROUP_REGEX = /\d+/g;
const createHtmlPreviewUrl = (html = "") => {
  const content = String(html || "").trim();
  if (!content) return "";
  return globalThis.URL.createObjectURL(new Blob([content], { type: "text/html;charset=utf-8" }));
};
const getLastDigitGroup = (value = "") => {
  const source = String(value || "").trim();
  if (!source) return "";

  const regex = new RegExp(DIGIT_GROUP_REGEX);
  let match = regex.exec(source);
  let lastMatch = "";

  while (match) {
    lastMatch = match[0];
    match = regex.exec(source);
  }

  return lastMatch;
};

const flattenSearchValue = (value) => {
  if (value === null || value === undefined) {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map(flattenSearchValue).join(" ");
  }
  if (typeof value === "object") {
    return Object.values(value).map(flattenSearchValue).join(" ");
  }
  return String(value);
};

const buildSearchIndex = (orden = {}) => flattenSearchValue(orden).toLowerCase();

const ESTADO_BADGE_CLASSES = {
  "firmada": "ordenes-estado-firmada",
  "pendiente interventor": "ordenes-estado-pendiente-interventor",
  "aprobada": "ordenes-estado-aprobada",
  "rechazada por interventor": "ordenes-estado-rechazada"
};

const getEstadoBadgeClass = (estado = "") => {
  const key = String(estado || "").trim().toLowerCase();
  return ESTADO_BADGE_CLASSES[key] || "";
};

const TIPO_MANTENIMIENTO_OPTIONS = [
  { value: "preventivo", label: "Preventivo" },
  { value: "correctivo", label: "Correctivo" },
  { value: "predictivo", label: "Predictivo" },
  { value: "calibracion", label: "Calibración" }
];

const normalizeTipoValue = (value = "") =>
  String(value || "")
    .normalize("NFD")
    .replace(new RegExp("[\\u0300-\\u036f]", "g"), "")
    .toLowerCase()
    .trim();

const getOrdenFechaParts = (orden = {}) => {
  const fecha = orden?.fecha ? new Date(orden.fecha) : null;
  if (!fecha || Number.isNaN(fecha.getTime())) return { mes: null, dia: null, periodo: "" };
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth() + 1;
  return { mes, dia: fecha.getUTCDate(), periodo: `${anio}-${String(mes).padStart(2, "0")}` };
};

const escapeCsvValue = (value) => {
  const raw = String(value ?? "");
  const mustQuote = raw.includes(",") || raw.includes("\"") || raw.includes("\n");
  if (!mustQuote) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
};

const extraerConsecutivoOrden = (value) => {
  const source = String(value || "").trim();
  if (!source) return null;
  if (/^\d+$/.test(source)) return Number(source);

  const lastGroup = getLastDigitGroup(source);
  if (!lastGroup) return null;

  const num = Number(lastGroup);
  return Number.isInteger(num) && num > 0 ? num : null;
};

const reducirFirma = (dataURL) =>
  new Promise((resolve, reject) => {
    if (!dataURL) {
      resolve("");
      return;
    }

    if (dataURL.includes("image/jpeg")) {
      resolve(dataURL);
      return;
    }

    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        canvas.width = 220;
        canvas.height = 90;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = reject;
    img.src = dataURL;
  });

export default function OrdenesPage({ selectedEntidadId, selectedEntidadNombre }) {
  const [ordenes, setOrdenes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [searchGlobal, setSearchGlobal] = useState("");
  const [searchEntidad, setSearchEntidad] = useState("");
  const [searchActivo, setSearchActivo] = useState("");
  const [filtroMes, setFiltroMes] = useState("");
  const [filtroDia, setFiltroDia] = useState("");
  const [filtroTipoMantenimiento, setFiltroTipoMantenimiento] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroEquipo, setFiltroEquipo] = useState("");
  const [filtroCreador, setFiltroCreador] = useState("");
  const [searchArea, setSearchArea] = useState("");
  const [downloadingId, setDownloadingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [selectedOrden, setSelectedOrden] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [selectedOrdenIds, setSelectedOrdenIds] = useState([]);
  const [ordenesParaFirmar, setOrdenesParaFirmar] = useState([]);
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [tempSignature, setTempSignature] = useState("");
  const [signingOrderIds, setSigningOrderIds] = useState([]);
  const [signatureMode, setSignatureMode] = useState("firmar");
  const [sendingInterventorId, setSendingInterventorId] = useState(null);
  const [rejectingInterventorId, setRejectingInterventorId] = useState(null);
  const [isZipping, setIsZipping] = useState(false);
  const [isZippingPng, setIsZippingPng] = useState(false);
  const [reportEntidades, setReportEntidades] = useState([]);
  const [reportEntidadIds, setReportEntidadIds] = useState([]);
  const [reportPeriodo, setReportPeriodo] = useState(() => new Date().toISOString().slice(0, 7));
  const [reportDirigidoA, setReportDirigidoA] = useState("");
  const [reportCiudad, setReportCiudad] = useState("");
  const [reportTipoInforme, setReportTipoInforme] = useState("general|preventivo");
  const [generandoReporteTecnico, setGenerandoReporteTecnico] = useState(false);
  const deferredSearchGlobal = useDeferredValue(searchGlobal);
  const deferredSearchEntidad = useDeferredValue(searchEntidad);
  const deferredSearchActivo = useDeferredValue(searchActivo);
  const deferredSearchArea = useDeferredValue(searchArea);

  const currentUser = getCurrentUser();
  const isAdmin = hasPermission(currentUser, "ADMIN_TOTAL");
  const canGenerarReporteTecnico = hasPermission(currentUser, "GENERAR_REPORTE_TECNICO");
  // Chequeo directo (sin el atajo de ADMIN_TOTAL de hasPermission): esta bandera separa
  // la pantalla/acciones del interventor de las del tecnico/admin, asi que un admin sin
  // el permiso explicito de interventor no debe ver "Firmar autorizacion" ni "Rechazar".
  const isInterventor = Array.isArray(currentUser?.permisos) && (currentUser.permisos.includes("FIRMAR_ORDEN_INTERVENTOR") || currentUser.permisos.includes("FIRMAR_ORDEN_INTERVENTOR_AIRE"));
  const canSignOrders = useMemo(
    () =>
      hasPermission(currentUser, "GENERAR_ORDEN") ||
      hasPermission(currentUser, "FIRMAR_ORDEN") ||
      hasPermission(currentUser, "CREAR_MANTENIMIENTO"),
    [currentUser]
  );

  const fetchOrdenesData = async () => {
    const response = await httpClient.get("/api/ordenes");
    const data = response.data.data || response.data || [];
    return Array.isArray(data) ? data : [];
  };

  const fetchOrdenes = async () => {
    if (!isAuthenticated()) {
      setLoading(false);
      return;
    }

    try {
      const data = await fetchOrdenesData();
      setOrdenes(data);
    } catch (err) {
      if (err?.response?.status !== 401) {
        setError(err?.response?.data?.message || "Error al cargar órdenes");
      }
      setOrdenes([]);
    } finally {
      setLoading(false);
    }
  };

  // Refresco en segundo plano: no muestra el spinner ni toca los mensajes de error/exito,
  // para que la lista se mantenga al dia entre dispositivos sin interrumpir al usuario.
  const refreshOrdenesSilently = async () => {
    if (!isAuthenticated()) return;
    try {
      const data = await fetchOrdenesData();
      setOrdenes(data);
    } catch {
      // Silencioso: un fallo de refresco en segundo plano no debe interrumpir al usuario.
    }
  };

  useEffect(() => {
    fetchOrdenes();
  }, []);

  useEffect(() => {
    if (!canGenerarReporteTecnico) return;
    let cancelado = false;

    httpClient.get("/api/entidades")
      .then((response) => {
        if (cancelado) return;
        const data = response.data?.data || response.data || [];
        setReportEntidades(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelado) setReportEntidades([]);
      });

    return () => {
      cancelado = true;
    };
  }, [canGenerarReporteTecnico]);

  useEffect(() => {
    if (["Todos los equipos|todos", "general|todos"].includes(reportTipoInforme)) return;
    if (Number.isInteger(Number(selectedEntidadId)) && Number(selectedEntidadId) > 0) {
      setReportEntidadIds([String(selectedEntidadId)]);
    }
  }, [selectedEntidadId, reportTipoInforme]);

  useEffect(() => {
    if (!["Todos los equipos|todos", "general|todos"].includes(reportTipoInforme) || reportEntidades.length === 0) return;
    setReportEntidadIds(reportEntidades.map((entidad) => String(entidad.id)));
  }, [reportTipoInforme, reportEntidades]);

  const hayAccionEnCurso =
    showSignatureModal ||
    signingOrderIds.length > 0 ||
    Boolean(sendingInterventorId) ||
    Boolean(rejectingInterventorId);

  useSilentAutoRefresh(refreshOrdenesSilently, { enabled: !hayAccionEnCurso });

  useEffect(() => {
    if (showSignatureModal) {
      document.body.classList.add("modal-open");
    } else {
      document.body.classList.remove("modal-open");
    }

    return () => {
      document.body.classList.remove("modal-open");
    };
  }, [showSignatureModal]);

  const formatFecha = (fecha) => {
    if (!fecha) return "-";
    const date = new Date(fecha);
    if (Number.isNaN(date.getTime())) return fecha;
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  };

  const ordenesVisibles = useMemo(() => {
    if (isAdmin || isInterventor) {
      return ordenes;
    }
    if (!currentUser.id) {
      return ordenes;
    }
    return ordenes.filter((orden) => Number(orden.creado_por) === Number(currentUser.id));
  }, [ordenes, currentUser.id, isAdmin, isInterventor]);

  const entidadActivaNombre = String(selectedEntidadNombre ?? "").trim().toLowerCase();
  const entidadActivaIdNum = Number(selectedEntidadId);

  const ordenesPorEntidadActiva = useMemo(() => {
    const source = Array.isArray(ordenesVisibles) ? ordenesVisibles : [];
    const tieneEntidadActiva =
      Boolean(entidadActivaNombre) ||
      (Number.isInteger(entidadActivaIdNum) && entidadActivaIdNum > 0);

    if (!tieneEntidadActiva) {
      return source;
    }

    return source.filter((orden) => {
      const entidadesIds = (Array.isArray(orden.entidades_ids) ? orden.entidades_ids : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0);

      if (Number.isInteger(entidadActivaIdNum) && entidadActivaIdNum > 0 && entidadesIds.length > 0) {
        return entidadesIds.includes(entidadActivaIdNum);
      }

      if (entidadActivaNombre) {
        return String(orden.entidades || "").toLowerCase().includes(entidadActivaNombre);
      }

      return false;
    });
  }, [ordenesVisibles, entidadActivaNombre, entidadActivaIdNum]);

  const searchTerms = useMemo(
    () => ({
      globalTerm: deferredSearchGlobal.trim().toLowerCase(),
      entidadTerm: deferredSearchEntidad.trim().toLowerCase(),
      activoTerm: deferredSearchActivo.trim().toLowerCase(),
      areaTerm: deferredSearchArea.trim().toLowerCase()
    }),
    [deferredSearchGlobal, deferredSearchEntidad, deferredSearchActivo, deferredSearchArea]
  );

  const ordenesIndex = useMemo(() => {
    return ordenesPorEntidadActiva.map((orden) => {
      const { dia, periodo } = getOrdenFechaParts(orden);
      return {
        orden,
        searchIndex: buildSearchIndex(orden),
        entidades: String(orden.entidades || "").toLowerCase(),
        activos: String(orden.activos || "").toLowerCase(),
        reportes: String(orden.reportes || "").toLowerCase(),
        ordenNumero: String(orden.numero || "").toLowerCase(),
        tiposMantenimiento: normalizeTipoValue(orden.tipos_mantenimiento || ""),
        estado: String(orden.estado || "").trim(),
        equipo: String(orden.categoria_activo || "").trim(),
        creador: String(orden.creador_nombre || "").trim(),
        areas: `${orden.areas_principales || ""} ${orden.areas_secundarias || ""} ${orden.ubicaciones || ""}`.toLowerCase(),
        dia,
        periodo
      };
    });
  }, [ordenesPorEntidadActiva]);

  const opcionesFiltroOrden = useMemo(() => ({
    estados: [...new Set(ordenesIndex.map((item) => item.estado).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
    equipos: [...new Set(ordenesIndex.map((item) => item.equipo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
    creadores: [...new Set(ordenesIndex.map((item) => item.creador).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"))
  }), [ordenesIndex]);

  const filteredOrdenes = useMemo(() => {
    const { globalTerm, entidadTerm, activoTerm, areaTerm } = searchTerms;
    const periodoSeleccionado = filtroMes;
    const diaSeleccionado = filtroDia ? Number(filtroDia) : null;
    const tipoSeleccionado = filtroTipoMantenimiento ? normalizeTipoValue(filtroTipoMantenimiento) : "";

    return ordenesIndex
      .filter((item) => {
        if (globalTerm && !item.searchIndex.includes(globalTerm)) {
          return false;
        }
        if (entidadTerm && !item.entidades.includes(entidadTerm)) {
          return false;
        }
        if (activoTerm) {
          const activoSearch = `${item.ordenNumero} ${item.activos} ${item.reportes}`;
          if (!activoSearch.includes(activoTerm)) {
            return false;
          }
        }
        if (areaTerm && !item.areas.includes(areaTerm)) {
          return false;
        }
        if (periodoSeleccionado && item.periodo !== periodoSeleccionado) {
          return false;
        }
        if (diaSeleccionado && item.dia !== diaSeleccionado) {
          return false;
        }
        if (tipoSeleccionado && !item.tiposMantenimiento.includes(tipoSeleccionado)) {
          return false;
        }
        if (filtroEstado && item.estado !== filtroEstado) return false;
        if (filtroEquipo && item.equipo !== filtroEquipo) return false;
        if (filtroCreador && item.creador !== filtroCreador) return false;

        return true;
      })
      .map((item) => item.orden);
  }, [ordenesIndex, searchTerms, filtroMes, filtroDia, filtroTipoMantenimiento, filtroEstado, filtroEquipo, filtroCreador]);

  const ordenesPaginationResetKey = JSON.stringify([
    deferredSearchGlobal,
    deferredSearchEntidad,
    deferredSearchActivo,
    deferredSearchArea,
    filtroMes,
    filtroDia,
    filtroTipoMantenimiento,
    filtroEstado,
    filtroEquipo,
    filtroCreador,
    selectedEntidadId,
    selectedEntidadNombre
  ]);
  const paginatedOrdenes = usePaginatedItems(filteredOrdenes, 25, ordenesPaginationResetKey);

  const selectedOrdenSet = useMemo(
    () => new Set(selectedOrdenIds.map(Number)),
    [selectedOrdenIds]
  );

  const selectedOrdenes = useMemo(() => {
    if (selectedOrdenSet.size === 0) return [];
    const source = Array.isArray(ordenes) ? ordenes : [];
    return source.filter((item) => selectedOrdenSet.has(Number(item.id)));
  }, [ordenes, selectedOrdenSet]);

  const selectedOrdenesFirmables = useMemo(
    () => selectedOrdenes.filter((item) => !item.firmada),
    [selectedOrdenes]
  );

  const selectedOrdenesInterventorFirmables = useMemo(
    () => selectedOrdenes.filter((item) => item.estado === "Pendiente Interventor"),
    [selectedOrdenes]
  );

  const isOrdenSeleccionable = (orden) => {
    if (canSignOrders && !orden?.firmada) return true;
    if (isInterventor && orden?.estado === "Pendiente Interventor") return true;
    return false;
  };

  const visibleOrdenIds = useMemo(
    () =>
      filteredOrdenes
        .filter((item) => isOrdenSeleccionable(item))
        .map((item) => Number(item.id))
        .filter((id) => Number.isInteger(id) && id > 0),
    [filteredOrdenes, canSignOrders, isInterventor]
  );

  const allVisibleOrdenesSelected =
    visibleOrdenIds.length > 0 &&
    visibleOrdenIds.every((id) => selectedOrdenSet.has(id));

  const signingOrderSet = useMemo(
    () => new Set(signingOrderIds.map(Number)),
    [signingOrderIds]
  );

  const consecutivoPorOrdenId = useMemo(() => {
    const source = Array.isArray(ordenesPorEntidadActiva) ? [...ordenesPorEntidadActiva] : [];
    source.sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

    const map = {};
    const usados = new Set();

    source.forEach((orden) => {
      const idKey = String(orden.id || "");
      if (!idKey) return;
      const extraido = extraerConsecutivoOrden(orden.numero);
      if (Number.isInteger(extraido) && extraido > 0 && !usados.has(extraido)) {
        map[idKey] = extraido;
        usados.add(extraido);
      }
    });

    let siguiente = 1;
    source.forEach((orden) => {
      const idKey = String(orden.id || "");
      if (!idKey || map[idKey]) return;
      while (usados.has(siguiente)) {
        siguiente += 1;
      }
      map[idKey] = siguiente;
      usados.add(siguiente);
    });

    return map;
  }, [ordenesPorEntidadActiva]);

  const obtenerConsecutivoOrden = (ordenId) => {
    const consecutivo = consecutivoPorOrdenId[String(ordenId || "")];
    return Number.isInteger(consecutivo) ? consecutivo : "-";
  };

  const abrirDocumentoOrden = (documentHtml, numeroOrden, modo = "pdf") => {
    const html = String(documentHtml || "").trim();
    if (!html) return false;

    const previewUrl = createHtmlPreviewUrl(html);
    const viewer = previewUrl ? globalThis.open(previewUrl, "_blank", "width=1200,height=900") : null;
    if (!viewer) {
      if (previewUrl) {
        globalThis.URL.revokeObjectURL(previewUrl);
      }
      setError("No se pudo abrir la vista de impresion. Habilita ventanas emergentes.");
      return true;
    }

    globalThis.setTimeout(() => {
      try {
        viewer.focus();
        viewer.print();
      } catch {
        // Ignorar errores del visor del navegador al imprimir.
      }
    }, 450);

    globalThis.setTimeout(() => {
      globalThis.URL.revokeObjectURL(previewUrl);
    }, 60000);

    if (modo === "print") {
      setSuccess(`Vista lista para imprimir la orden ${numeroOrden}.`);
    } else {
      setSuccess(`Vista lista para guardar PDF de la orden ${numeroOrden}.`);
    }
    return true;
  };

  // Reconstruye el documento desde el servidor (activo, mantenimiento, firmas) para que
  // tecnico, admin e interventor puedan descargarlo/imprimirlo igual sin importar quien
  // genero la orden ni desde que dispositivo. Si el servidor falla (p. ej. sin conexion),
  // se usa como ultimo recurso el respaldo local del dispositivo que la genero.
  const construirHtmlOrden = async (orden) => {
    const ordenId = orden.id;
    if (!ordenId) return null;

    let datos = null;

    try {
      const response = await httpClient.get(`/api/ordenes/${ordenId}/documento`);
      datos = response.data.data || response.data || null;
    } catch {
      datos = null;
    }

    if (!datos) {
      const respaldo = localStorage.getItem(`orden_pdf_${ordenId}`);
      if (!respaldo) return null;
      try {
        const parsed = JSON.parse(respaldo);
        datos = {
          numeroOrden: parsed.numero || orden.numero || `MT-${ordenId}`,
          mantenimientoConsecutivo: parsed.mantenimientoConsecutivo || parsed.mantenimiento?.id || null,
          activo: parsed.activo || {},
          mantenimiento: parsed.mantenimiento || {},
          factura: parsed.factura || {}
        };
      } catch {
        return null;
      }
    }

    try {
      const numeroOrden = String(datos.numeroOrden || orden.numero || `MT-${ordenId}`).trim();
      let logoM5DataUrl = logoM5;
      try {
        logoM5DataUrl = await imageToDataUrl(logoM5);
      } catch {
        // Si falla la conversion, se usa la ruta original del logo.
      }
      const html = buildMaintenanceOrderHtml({
        activo: datos.activo || {},
        mantenimiento: datos.mantenimiento || {},
        factura: datos.factura || {},
        numeroOrden,
        mantenimientoConsecutivo: datos.mantenimientoConsecutivo,
        logos: {
          logoM5: logoM5DataUrl
        }
      });

      return { html, numeroOrden };
    } catch {
      return null;
    }
  };

  const abrirDocumentoOrdenDesdeRespaldo = async (orden, modo = "pdf") => {
    const resultado = await construirHtmlOrden(orden);
    if (!resultado) return false;
    return abrirDocumentoOrden(resultado.html, resultado.numeroOrden, modo);
  };

  const descargarOrden = async (orden) => {
    const ordenId = orden.id;
    const numeroOrden = orden.numero;
    if (!ordenId) {
      return;
    }

    setError("");
    setSuccess("");
    setDownloadingId(ordenId);

    try {
      if (await abrirDocumentoOrdenDesdeRespaldo(orden, "pdf")) {
        return;
      }

      const response = await httpClient.get(`/api/ordenes/${ordenId}/pdf`, {
        responseType: "blob"
      });
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = globalThis.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Orden-${numeroOrden || ordenId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);
      setSuccess(`PDF descargado para la orden ${numeroOrden || ordenId}`);
    } catch {
      const respaldo = localStorage.getItem(`orden_pdf_${ordenId}`);
      if (!respaldo) {
        setError(`No se pudo descargar PDF de la orden ${numeroOrden || ordenId}.`);
        return;
      }

      try {
        const parsed = JSON.parse(respaldo);
        const lines = [
          "RESUMEN DE ORDEN",
          "",
          `Orden: ${parsed.numero || numeroOrden || ordenId}`,
          `Activo: ${parsed.activo.activo || parsed.activo.nombre || "-"}`,
          `Técnico: ${parsed.mantenimiento.tecnico || "-"}`,
          `Tipo: ${parsed.mantenimiento.tipo || "-"}`,
          `Observaciones: ${parsed.mantenimiento.descripcion || "-"}`,
          `Orden: ${parsed.factura.numeroOrden || parsed.factura.numeroFactura || "-"}`
        ].join("\n");

        const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
        const url = globalThis.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute("download", `Orden-${numeroOrden || ordenId}-respaldo.txt`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        globalThis.URL.revokeObjectURL(url);
      setSuccess(`No hubo PDF en el servidor. Se descargó un respaldo de la orden ${numeroOrden || ordenId}.`);
      } catch {
        setError(`No se pudo generar respaldo para la orden ${numeroOrden || ordenId}.`);
      }
    } finally {
      setDownloadingId(null);
    }
  };

  // Descarga la orden como una sola imagen PNG (mismo diseño que el PDF), generada
  // en el navegador a partir del mismo documento que usan las demas descargas.
  const descargarOrdenPng = async (orden) => {
    const ordenId = orden.id;
    const numeroOrden = orden.numero;
    if (!ordenId) return;

    setError("");
    setSuccess("");
    setDownloadingId(ordenId);

    try {
      const resultado = await construirHtmlOrden(orden);
      if (!resultado) {
        throw new Error("Sin datos de documento");
      }

      const pngBlob = await renderHtmlToPngBlob(resultado.html);
      const url = globalThis.URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Orden-${numeroOrden || ordenId}.png`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);
      setSuccess(`PNG descargado para la orden ${numeroOrden || ordenId}`);
    } catch {
      setError(`No se pudo generar el PNG de la orden ${numeroOrden || ordenId}.`);
    } finally {
      setDownloadingId(null);
    }
  };

  const imprimirOrden = async (orden) => {
    const ordenId = orden.id;
    const numeroOrden = orden.numero || ordenId;
    if (!ordenId) return;

    setError("");
    setSuccess("");
    setDownloadingId(ordenId);

    try {
      if (await abrirDocumentoOrdenDesdeRespaldo(orden, "print")) {
        return;
      }

      const response = await httpClient.get(`/api/ordenes/${ordenId}/pdf`, {
        responseType: "blob"
      });
      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = globalThis.URL.createObjectURL(blob);
      const viewer = globalThis.open(url, "_blank");
      if (!viewer) {
        setError("No se pudo abrir la vista de impresion. Habilita ventanas emergentes.");
        globalThis.URL.revokeObjectURL(url);
        return;
      }
      setSuccess(`PDF abierto para imprimir la orden ${numeroOrden}.`);
      globalThis.setTimeout(() => {
        try {
          viewer.focus();
          viewer.print();
        } catch {
          // Ignorar errores de impresion del visor integrado.
        } finally {
          globalThis.URL.revokeObjectURL(url);
        }
      }, 700);
    } catch {
      setError(`No se pudo imprimir la orden ${numeroOrden}.`);
    } finally {
      setDownloadingId(null);
    }
  };

  const eliminarOrden = async (ordenId) => {
    if (!ordenId || !isAdmin) {
      return;
    }

    const confirmed = globalThis.confirm("Esta accion eliminara la orden. Deseas continuar");
    if (!confirmed) {
      return;
    }

    setError("");
    setSuccess("");
    setDeletingId(ordenId);

    try {
      await httpClient.delete(`/api/ordenes/${ordenId}`);
      setSuccess(`Orden ${ordenId} eliminada correctamente`);
      await fetchOrdenes();
    } catch (err) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "Error al eliminar la orden");
    } finally {
      setDeletingId(null);
    }
  };

  const openSignatureModal = (orden) => {
    if (!orden?.id || orden?.firmada || !canSignOrders) {
      return;
    }

    setError("");
    setSuccess("");
    setSignatureMode("firmar");
    const selectedFirmable = selectedOrdenesFirmables.length > 0 ? selectedOrdenesFirmables : [orden];
    const uniqueTargets = Array.from(
      new Map(
        selectedFirmable
          .filter((item) => item?.id && !item?.firmada)
          .map((item) => [String(item.id), item])
      ).values()
    );
    setOrdenesParaFirmar(uniqueTargets.length > 0 ? uniqueTargets : [orden]);
    setTempSignature("");
    setShowSignatureModal(true);
  };

  const closeSignatureModal = () => {
    if (signingOrderIds.length > 0) {
      return;
    }

    setShowSignatureModal(false);
    setOrdenesParaFirmar([]);
    setTempSignature("");
  };

  const firmarOrdenSeleccionada = async () => {
    const ordenesObjetivo = Array.from(
      new Map(
        (Array.isArray(ordenesParaFirmar) ? ordenesParaFirmar : [])
          .filter((item) => item?.id && !item?.firmada)
          .map((item) => [String(item.id), item])
      ).values()
    );

    if (ordenesObjetivo.length === 0 || !tempSignature || signingOrderIds.length > 0) {
      return;
    }

    const targetIds = ordenesObjetivo
      .map((item) => Number(item.id))
      .filter((id) => Number.isInteger(id) && id > 0);

    setError("");
    setSuccess("");
    setSigningOrderIds(targetIds);

    try {
      const firmaReducida = await reducirFirma(tempSignature);
      const firmaBase64 = firmaReducida || tempSignature;
      const resultados = [];

      for (const ordenActual of ordenesObjetivo) {
        const ordenId = Number(ordenActual.id);
        const numeroOrden = ordenActual.numero || `#${ordenId}`;
        try {
          await httpClient.post(`/api/ordenes/${ordenId}/firmar`, {
            firmaBase64
          });
          resultados.push({
            ok: true,
            id: ordenId,
            numero: numeroOrden
          });
        } catch (err) {
          resultados.push({
            ok: false,
            id: ordenId,
            numero: numeroOrden,
            message: err?.response?.data?.message || err?.response?.data?.error || "No se pudo firmar la orden"
          });
        }
      }

      const signedIds = resultados.filter((item) => item.ok).map((item) => Number(item.id));
      const failed = resultados.filter((item) => !item.ok);

      if (signedIds.length > 0) {
        setOrdenes((prev) =>
          Array.isArray(prev)
            ? prev.map((item) =>
                signedIds.includes(Number(item.id))
                  ? { ...item, firmada: true, estado: "Firmada" }
                  : item
              )
            : prev
        );
        setSelectedOrden((prev) =>
          prev && signedIds.includes(Number(prev.id))
            ? { ...prev, firmada: true, estado: "Firmada" }
            : prev
        );
        setSelectedOrdenIds((prev) =>
          prev.filter((id) => !signedIds.includes(Number(id)))
        );
      }

      setShowSignatureModal(false);
      setOrdenesParaFirmar([]);
      setTempSignature("");

      if (failed.length === 0) {
        if (resultados.length === 1) {
          setSuccess(`Orden ${resultados[0].numero} firmada correctamente`);
        } else {
          setSuccess(`${resultados.length} órdenes firmadas correctamente`);
        }
      } else {
        const resumenFallos = failed
          .slice(0, 3)
          .map((item) => `Orden ${item.numero}: ${item.message}`)
          .join(" | ");
        if (signedIds.length > 0) {
          setSuccess(`${signedIds.length} órdenes firmadas correctamente`);
        }
        setError(
          signedIds.length > 0
            ? `Firmado parcial: ${signedIds.length}/${resultados.length}. ${resumenFallos}`
            : `No se pudo firmar ninguna orden. ${resumenFallos}`
        );
      }

      await fetchOrdenes();
    } catch (err) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "No se pudo firmar la orden");
    } finally {
      setSigningOrderIds([]);
    }
  };

  const openInterventorSignatureModal = (orden) => {
    if (!orden?.id) return;

    setError("");
    setSuccess("");
    setSignatureMode("interventor");
    const selectedFirmables =
      selectedOrdenesInterventorFirmables.length > 0 ? selectedOrdenesInterventorFirmables : [orden];
    const uniqueTargets = Array.from(
      new Map(
        selectedFirmables
          .filter((item) => item?.id && item?.estado === "Pendiente Interventor")
          .map((item) => [String(item.id), item])
      ).values()
    );
    setOrdenesParaFirmar(uniqueTargets.length > 0 ? uniqueTargets : [orden]);
    setTempSignature("");
    setShowSignatureModal(true);
  };

  const firmarComoInterventor = async () => {
    const ordenesObjetivo = Array.from(
      new Map(
        (Array.isArray(ordenesParaFirmar) ? ordenesParaFirmar : [])
          .filter((item) => item?.id && item?.estado === "Pendiente Interventor")
          .map((item) => [String(item.id), item])
      ).values()
    );

    if (ordenesObjetivo.length === 0 || !tempSignature || signingOrderIds.length > 0) {
      return;
    }

    const targetIds = ordenesObjetivo
      .map((item) => Number(item.id))
      .filter((id) => Number.isInteger(id) && id > 0);

    setError("");
    setSuccess("");
    setSigningOrderIds(targetIds);

    try {
      const firmaReducida = await reducirFirma(tempSignature);
      const firmaBase64 = firmaReducida || tempSignature;
      const resultados = [];

      for (const ordenActual of ordenesObjetivo) {
        const ordenId = Number(ordenActual.id);
        const numeroOrden = ordenActual.numero || `#${ordenId}`;
        try {
          await httpClient.post(`/api/ordenes/${ordenId}/firmar-interventor`, { firmaBase64 });
          resultados.push({ ok: true, id: ordenId, numero: numeroOrden });
        } catch (err) {
          resultados.push({
            ok: false,
            id: ordenId,
            numero: numeroOrden,
            message: err?.response?.data?.message || err?.response?.data?.error || "No se pudo firmar la orden"
          });
        }
      }

      const signedIds = resultados.filter((item) => item.ok).map((item) => Number(item.id));
      const failed = resultados.filter((item) => !item.ok);

      if (signedIds.length > 0) {
        setOrdenes((prev) =>
          Array.isArray(prev)
            ? prev.map((item) => (signedIds.includes(Number(item.id)) ? { ...item, estado: "Aprobada" } : item))
            : prev
        );
        setSelectedOrden((prev) =>
          prev && signedIds.includes(Number(prev.id)) ? { ...prev, estado: "Aprobada" } : prev
        );
        setSelectedOrdenIds((prev) => prev.filter((id) => !signedIds.includes(Number(id))));
      }

      setShowSignatureModal(false);
      setOrdenesParaFirmar([]);
      setTempSignature("");

      if (failed.length === 0) {
        setSuccess(
          resultados.length === 1
            ? `Orden ${resultados[0].numero} aprobada correctamente`
            : `${resultados.length} órdenes aprobadas correctamente`
        );
      } else {
        const resumenFallos = failed
          .slice(0, 3)
          .map((item) => `Orden ${item.numero}: ${item.message}`)
          .join(" | ");
        if (signedIds.length > 0) {
          setSuccess(`${signedIds.length} órdenes aprobadas correctamente`);
        }
        setError(
          signedIds.length > 0
            ? `Aprobado parcial: ${signedIds.length}/${resultados.length}. ${resumenFallos}`
            : `No se pudo aprobar ninguna orden. ${resumenFallos}`
        );
      }

      await fetchOrdenes();
    } catch (err) {
      setError(
        err?.response?.data?.message || err?.response?.data?.error || "No se pudo firmar la orden como interventor"
      );
    } finally {
      setSigningOrderIds([]);
    }
  };

  const enviarAInterventor = async (orden) => {
    if (!orden?.id || sendingInterventorId) return;

    const confirmado = globalThis.confirm(
      `¿Enviar la orden ${orden.numero || `#${orden.id}`} al interventor de la entidad para su autorización?`
    );
    if (!confirmado) return;

    setError("");
    setSuccess("");
    setSendingInterventorId(orden.id);

    try {
      await httpClient.post(`/api/ordenes/${orden.id}/enviar-interventor`);
      setOrdenes((prev) =>
        Array.isArray(prev)
          ? prev.map((item) =>
              Number(item.id) === Number(orden.id) ? { ...item, estado: "Pendiente Interventor" } : item
            )
          : prev
      );
      setSelectedOrden((prev) =>
        prev && Number(prev.id) === Number(orden.id) ? { ...prev, estado: "Pendiente Interventor" } : prev
      );
      setSuccess(`Orden ${orden.numero || `#${orden.id}`} enviada al interventor`);
      await fetchOrdenes();
    } catch (err) {
      setError(
        err?.response?.data?.message || err?.response?.data?.error || "No se pudo enviar la orden al interventor"
      );
    } finally {
      setSendingInterventorId(null);
    }
  };

  const rechazarComoInterventor = async (orden) => {
    if (!orden?.id || rejectingInterventorId) return;

    const comentario = globalThis.prompt("Motivo del rechazo (obligatorio):", "");
    if (comentario === null) return;

    const comentarioLimpio = String(comentario || "").trim();
    if (!comentarioLimpio) {
      setError("El comentario de rechazo es obligatorio.");
      return;
    }

    setError("");
    setSuccess("");
    setRejectingInterventorId(orden.id);

    try {
      await httpClient.post(`/api/ordenes/${orden.id}/rechazar-interventor`, { comentario: comentarioLimpio });
      setOrdenes((prev) =>
        Array.isArray(prev)
          ? prev.map((item) =>
              Number(item.id) === Number(orden.id)
                ? { ...item, estado: "Rechazada por Interventor", comentario_interventor: comentarioLimpio }
                : item
            )
          : prev
      );
      setSuccess(`Orden ${orden.numero || `#${orden.id}`} rechazada`);
      await fetchOrdenes();
    } catch (err) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "No se pudo rechazar la orden");
    } finally {
      setRejectingInterventorId(null);
    }
  };

  const toggleOrdenSelection = (ordenId, event) => {
    if (event?.stopPropagation) event.stopPropagation();
    if (!canSignOrders && !isInterventor) return;

    const normalizedId = Number(ordenId);
    if (!Number.isInteger(normalizedId) || normalizedId <= 0) return;

    setSelectedOrdenIds((prev) => {
      const exists = prev.some((id) => Number(id) === normalizedId);
      if (exists) {
        return prev.filter((id) => Number(id) !== normalizedId);
      }
      return [...prev, normalizedId];
    });
  };

  const toggleSelectAllVisibleOrdenes = () => {
    if (!canSignOrders && !isInterventor) return;

    const visibleSelectableIds = filteredOrdenes
      .filter((item) => isOrdenSeleccionable(item))
      .map((item) => Number(item.id))
      .filter((id) => Number.isInteger(id) && id > 0);

    setSelectedOrdenIds((prev) => {
      const prevSet = new Set(prev.map(Number));
      const shouldSelectAll = visibleSelectableIds.some((id) => !prevSet.has(id));

      if (shouldSelectAll) {
        visibleSelectableIds.forEach((id) => prevSet.add(id));
        return Array.from(prevSet);
      }

      return prev.filter((id) => !visibleSelectableIds.includes(Number(id)));
    });
  };

  const stats = useMemo(() => {
    const source = Array.isArray(filteredOrdenes) ? filteredOrdenes : [];
    return {
      total: source.length,
      firmadas: source.filter((item) => item.firmada).length,
      pendientes: source.filter((item) => !item.firmada).length
    };
  }, [filteredOrdenes]);

  const exportOrdenesCsv = () => {
    const rows = Array.isArray(filteredOrdenes) ? filteredOrdenes : [];
    if (rows.length === 0) {
      setError("No hay órdenes para exportar.");
      setSuccess("");
      return;
    }

    setError("");
    setSuccess("");

    const headers = [
      "Consecutivo",
      "ID",
      "Número",
      "Estado",
      "Firmada",
      "Fecha",
      "Activos",
      "Entidades",
      "Creador",
      "Mantenimientos"
    ];

    const csvRows = [headers.map(escapeCsvValue).join(",")];
    rows.forEach((orden) => {
      const line = [
        obtenerConsecutivoOrden(orden.id),
        orden.id ?? "",
        orden.numero || "",
        orden.estado || "",
        orden.firmada ? "SI" : "NO",
        formatFecha(orden.fecha),
        orden.activos || "",
        orden.entidades || "",
        orden.creador_nombre || orden.creado_por || "",
        orden.total_mantenimientos ?? 0
      ];
      csvRows.push(line.map(escapeCsvValue).join(","));
    });

    const csvContent = `\uFEFF${csvRows.join("\n")}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = globalThis.URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute("download", `ordenes_${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    globalThis.URL.revokeObjectURL(url);
    setSuccess(`Exportadas ${rows.length} órdenes a CSV.`);
  };

  // Descarga un .zip con el PDF de cada orden firmada (o de las seleccionadas, si hay
  // alguna marcada), respetando los filtros aplicados. Disponible para tecnico, admin
  // e interventor por igual: cada PDF se genera en el servidor para esa orden.
  const descargarZipFirmadas = async () => {
    if (isZipping) return;

    const origen = selectedOrdenIds.length > 0
      ? filteredOrdenes.filter((item) => selectedOrdenSet.has(Number(item.id)) && item.firmada)
      : filteredOrdenes.filter((item) => item.firmada);

    if (!origen.length) {
      setError("No hay órdenes firmadas para exportar con el filtro actual.");
      setSuccess("");
      return;
    }

    setError("");
    setSuccess("");
    setIsZipping(true);

    try {
      const zip = new JSZip();
      const fallidas = [];
      let generadas = 0;

      for (const orden of origen) {
        try {
          const resultado = await construirHtmlOrden(orden);
          if (!resultado) {
            throw new Error("Sin datos de documento");
          }
          const pdfBlob = await renderHtmlToPdfBlob(resultado.html);
          const nombreArchivo = `Orden-${orden.numero || orden.id}.pdf`.replace(/[^a-zA-Z0-9-_.]/g, "-");
          zip.file(nombreArchivo, pdfBlob);
          generadas += 1;
        } catch {
          fallidas.push(orden.numero || `#${orden.id}`);
        }
      }

      if (generadas === 0) {
        setError("No se pudo generar ningún PDF para el ZIP.");
        return;
      }

      const blob = await zip.generateAsync({ type: "blob" });
      const url = globalThis.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute("download", `ordenes-firmadas-${dateStamp}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);

      setSuccess(
        fallidas.length > 0
          ? `ZIP generado con ${generadas} orden(es). No se pudieron incluir: ${fallidas.slice(0, 3).join(", ")}${fallidas.length > 3 ? "…" : ""}.`
          : `ZIP generado con ${generadas} orden(es) firmada(s).`
      );
    } catch {
      setError("No se pudo generar el ZIP de órdenes.");
    } finally {
      setIsZipping(false);
    }
  };

  // Igual que descargarZipFirmadas, pero cada orden queda como imagen PNG en
  // vez de PDF dentro del ZIP.
  const descargarZipFirmadasPng = async () => {
    if (isZippingPng) return;

    const origen = selectedOrdenIds.length > 0
      ? filteredOrdenes.filter((item) => selectedOrdenSet.has(Number(item.id)) && item.firmada)
      : filteredOrdenes.filter((item) => item.firmada);

    if (!origen.length) {
      setError("No hay órdenes firmadas para exportar con el filtro actual.");
      setSuccess("");
      return;
    }

    setError("");
    setSuccess("");
    setIsZippingPng(true);

    try {
      const zip = new JSZip();
      const fallidas = [];
      let generadas = 0;

      for (const orden of origen) {
        try {
          const resultado = await construirHtmlOrden(orden);
          if (!resultado) {
            throw new Error("Sin datos de documento");
          }
          const pngBlob = await renderHtmlToPngBlob(resultado.html);
          const nombreArchivo = `Orden-${orden.numero || orden.id}.png`.replace(/[^a-zA-Z0-9-_.]/g, "-");
          zip.file(nombreArchivo, pngBlob);
          generadas += 1;
        } catch {
          fallidas.push(orden.numero || `#${orden.id}`);
        }
      }

      if (generadas === 0) {
        setError("No se pudo generar ningún PNG para el ZIP.");
        return;
      }

      const blob = await zip.generateAsync({ type: "blob" });
      const url = globalThis.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute("download", `ordenes-firmadas-png-${dateStamp}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);

      setSuccess(
        fallidas.length > 0
          ? `ZIP generado con ${generadas} orden(es). No se pudieron incluir: ${fallidas.slice(0, 3).join(", ")}${fallidas.length > 3 ? "…" : ""}.`
          : `ZIP generado con ${generadas} orden(es) firmada(s).`
      );
    } catch {
      setError("No se pudo generar el ZIP de órdenes.");
    } finally {
      setIsZippingPng(false);
    }
  };

  // Informe tecnico de mantenimientos aprobados con las órdenes completas y sus firmas.
  const generarReporteTecnico = async () => {
    if (generandoReporteTecnico) return;

    if (!reportEntidadIds.length) {
      setError("Selecciona al menos una entidad para el informe técnico.");
      setSuccess("");
      return;
    }
    if (!reportPeriodo) {
      setError("Selecciona el mes del informe técnico.");
      setSuccess("");
      return;
    }
    if (!reportDirigidoA.trim()) {
      setError("Indica a quién va dirigido el informe.");
      setSuccess("");
      return;
    }
    if (!reportCiudad.trim()) {
      setError("Indica la ciudad del informe.");
      setSuccess("");
      return;
    }

    const [year, month] = reportPeriodo.split("-");
    const [categoriaSeleccionada, reportCategoria] = reportTipoInforme.split("|");
    const reportCategoriaActivo = categoriaSeleccionada === "general" ? "" : categoriaSeleccionada;

    setError("");
    setSuccess("");
    setGenerandoReporteTecnico(true);
    try {
      const response = await httpClient.get("/api/reportes/tecnico-preventivos", {
        params: {
          entidadIds: reportEntidadIds.join(","),
          year,
          month: Number(month),
          dirigidoA: reportDirigidoA.trim(),
          ciudad: reportCiudad.trim(),
          categoria: reportCategoria,
          categoriaActivo: reportCategoriaActivo
        },
        // El informe puede incluir cientos de órdenes y sus firmas.
        responseType: "blob",
        timeout: 600000
      });

      const disposition = response.headers?.["content-disposition"] || "";
      const match = disposition.match(/filename="?([^";]+)"?/);
      const nombreArchivo = match?.[1] || `Reporte-Tecnico-Preventivos-${reportPeriodo}.pdf`;

      const url = globalThis.URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", nombreArchivo);
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);
      setSuccess("Informe técnico generado y descargado.");
    } catch (err) {
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          setError(parsed?.message || parsed?.error || "No se pudo generar el informe técnico.");
        } catch {
          setError("No se pudo generar el informe técnico.");
        }
      } else {
        setError(err?.response?.data?.message || "No se pudo generar el informe técnico.");
      }
    } finally {
      setGenerandoReporteTecnico(false);
    }
  };

  const selectedOrdenBackup = useMemo(() => {
    if (!selectedOrden?.id) return null;
    try {
      const raw = localStorage.getItem(`orden_pdf_${selectedOrden.id}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [selectedOrden]);

  // Genera la vista previa del documento (mismo HTML que se usa para PDF/impresión)
  // cada vez que se abre el modal de detalle de una orden, y libera el objeto URL al cerrar.
  useEffect(() => {
    if (!selectedOrden?.id) {
      setPreviewUrl("");
      setPreviewError("");
      return undefined;
    }

    let cancelado = false;
    let objectUrl = "";

    setPreviewUrl("");
    setPreviewError("");
    setPreviewLoading(true);

    construirHtmlOrden(selectedOrden)
      .then((resultado) => {
        if (cancelado) return;
        if (!resultado?.html) {
          setPreviewError("No se pudo generar la vista previa del PDF de esta orden.");
          return;
        }
        objectUrl = createHtmlPreviewUrl(resultado.html);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelado) {
          setPreviewError("No se pudo generar la vista previa del PDF de esta orden.");
        }
      })
      .finally(() => {
        if (!cancelado) {
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelado = true;
      if (objectUrl) {
        globalThis.URL.revokeObjectURL(objectUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrden?.id]);

  if (loading) {
    return (
      <div className="page-content">
        <div className="loading">Cargando ordenes...</div>
      </div>
    );
  }

  return (
    <div className="ordenes-page">
      <div className="ordenes-page-hero">
        <div className="ordenes-page-brand">
          <div className="ordenes-page-logos" aria-hidden="true">
            <img src={logoM5} alt="" className="ordenes-page-logo ordenes-page-logo-m5" />
          </div>
          <div className="ordenes-page-copy">
            <h1>Órdenes de trabajo</h1>
            <p className="ordenes-subtitle">
              {isAdmin
                ? "Vista de administración: puedes ver y eliminar cualquier orden."
                : "Se muestran las órdenes generadas por tu usuario."}
            </p>
          </div>
        </div>
      </div>

      <div className="ordenes-stats">
        <div className="ordenes-stat">Total: {stats.total}</div>
        <div className="ordenes-stat ordenes-stat-ok">Firmadas: {stats.firmadas}</div>
        <div className="ordenes-stat ordenes-stat-pending">Pendientes: {stats.pendientes}</div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {canSignOrders && selectedOrdenesFirmables.length > 0 && (
        <div className="ordenes-bulk-actions">
          <button
            type="button"
            className="btn-action ordenes-bulk-sign-button"
            onClick={() => openSignatureModal(selectedOrdenesFirmables[0])}
            disabled={signingOrderIds.length > 0}
          >
            Firmar seleccionadas ({selectedOrdenesFirmables.length})
          </button>
        </div>
      )}

      {isInterventor && selectedOrdenesInterventorFirmables.length > 0 && (
        <div className="ordenes-bulk-actions">
          <button
            type="button"
            className="btn-action ordenes-bulk-sign-button"
            onClick={() => openInterventorSignatureModal(selectedOrdenesInterventorFirmables[0])}
            disabled={signingOrderIds.length > 0}
          >
            Firmar autorización seleccionadas ({selectedOrdenesInterventorFirmables.length})
          </button>
        </div>
      )}

      <div className="ordenes-filters">
        <input
          type="text"
          placeholder="Buscar general..."
          value={searchGlobal}
          onChange={(event) => setSearchGlobal(event.target.value)}
          className="search-input"
        />
        <input
          type="text"
          placeholder="Buscar por entidad..."
          value={searchEntidad}
          onChange={(event) => setSearchEntidad(event.target.value)}
          className="search-input"
        />
        <input
          type="text"
          placeholder="Buscar por activo / orden..."
          value={searchActivo}
          onChange={(event) => setSearchActivo(event.target.value)}
          className="search-input"
        />
        <input
          type="text"
          placeholder="Buscar por área o ubicación del aire..."
          value={searchArea}
          onChange={(event) => setSearchArea(event.target.value)}
          className="search-input"
        />
        <input
          type="month"
          value={filtroMes}
          onChange={(event) => setFiltroMes(event.target.value)}
          className="search-input"
          aria-label="Filtrar por mes y año"
          title="Filtrar por mes y año"
        />
        <select
          value={filtroDia}
          onChange={(event) => setFiltroDia(event.target.value)}
          className="search-input"
          aria-label="Filtrar por día"
        >
          <option value="">Todos los días</option>
          {Array.from({ length: 31 }, (_, index) => index + 1).map((dia) => (
            <option key={dia} value={dia}>{dia}</option>
          ))}
        </select>
        <select value={filtroEstado} onChange={(event) => setFiltroEstado(event.target.value)} className="search-input" aria-label="Filtrar por estado">
          <option value="">Todos los estados</option>
          {opcionesFiltroOrden.estados.map((estado) => <option key={estado} value={estado}>{estado}</option>)}
        </select>
        <select value={filtroEquipo} onChange={(event) => setFiltroEquipo(event.target.value)} className="search-input" aria-label="Filtrar por equipo">
          <option value="">Todos los equipos</option>
          {opcionesFiltroOrden.equipos.map((equipo) => <option key={equipo} value={equipo}>{equipo}</option>)}
        </select>
        <select value={filtroCreador} onChange={(event) => setFiltroCreador(event.target.value)} className="search-input" aria-label="Filtrar por creador">
          <option value="">Todos los creadores</option>
          {opcionesFiltroOrden.creadores.map((creador) => <option key={creador} value={creador}>{creador}</option>)}
        </select>
        <button type="button" className="btn-action" onClick={() => {
          setSearchGlobal(""); setSearchEntidad(""); setSearchActivo(""); setSearchArea("");
          setFiltroMes(""); setFiltroDia(""); setFiltroTipoMantenimiento("");
          setFiltroEstado(""); setFiltroEquipo(""); setFiltroCreador("");
        }}>Limpiar filtros</button>
        <select
          value={filtroTipoMantenimiento}
          onChange={(event) => setFiltroTipoMantenimiento(event.target.value)}
          className="search-input"
          aria-label="Filtrar por tipo de mantenimiento"
        >
          <option value="">Todos los tipos</option>
          {TIPO_MANTENIMIENTO_OPTIONS.map((opcion) => (
            <option key={opcion.value} value={opcion.value}>{opcion.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn-action ordenes-export-button"
          onClick={exportOrdenesCsv}
          disabled={filteredOrdenes.length === 0}
          title="Exportar órdenes filtradas a CSV"
        >
          Exportar CSV ({filteredOrdenes.length})
        </button>
        <button
          type="button"
          className="btn-action ordenes-export-button"
          onClick={descargarZipFirmadas}
          disabled={isZipping || filteredOrdenes.filter((item) => item.firmada).length === 0}
          title="Descargar ZIP con el PDF de las órdenes firmadas (o de las seleccionadas)"
        >
          {isZipping ? "Generando ZIP..." : "Descargar ZIP firmadas"}
        </button>
        <button
          type="button"
          className="btn-action ordenes-export-button"
          onClick={descargarZipFirmadasPng}
          disabled={isZippingPng || filteredOrdenes.filter((item) => item.firmada).length === 0}
          title="Descargar ZIP con el PNG de las órdenes firmadas (o de las seleccionadas)"
        >
          {isZippingPng ? "Generando ZIP..." : "Descargar ZIP firmadas (PNG)"}
        </button>
      </div>

      {canGenerarReporteTecnico && (
        <div className="ordenes-reporte-tecnico">
          <h3>Informe técnico gerencial de mantenimientos</h3>
          <p>
            Genera informes técnicos separados por tipo de mantenimiento. Puedes elegir el informe
            general existente o generar específicamente el preventivo o correctivo de aires
            acondicionados. Marca una o varias entidades para un informe consolidado. Al seleccionar “Todas las órdenes aprobadas” se incluyen automáticamente todas las entidades disponibles.
          </p>
          <div className="ordenes-reporte-tecnico-entidades">
            {reportEntidades.map((entidad) => {
              const idStr = String(entidad.id);
              const marcada = reportEntidadIds.includes(idStr);
              return (
                <label key={entidad.id} className="ordenes-reporte-tecnico-entidad-item">
                  <input
                    type="checkbox"
                    checked={marcada}
                    onChange={(event) => {
                      setReportEntidadIds((prev) =>
                        event.target.checked
                          ? [...prev, idStr]
                          : prev.filter((id) => id !== idStr)
                      );
                    }}
                  />
                  {entidad.nombre}
                </label>
              );
            })}
          </div>
          <div className="ordenes-reporte-tecnico-campos">
            <select
              className="search-input"
              value={reportTipoInforme}
              onChange={(event) => setReportTipoInforme(event.target.value)}
              aria-label="Tipo de informe técnico"
            >
              <option value="general|preventivo">Informe técnico general - Preventivos</option>
              <option value="general|correctivo">Informe técnico general - Correctivos</option>
              <option value="general|todos">Todas las órdenes aprobadas - Sin aires acondicionados</option>
              <option value="Todos los equipos|todos">Todas las órdenes aprobadas - Todos los equipos</option>
              <option value="Aires acondicionados|preventivo">Aires acondicionados - Preventivos</option>
              <option value="Aires acondicionados|correctivo">Aires acondicionados - Correctivos</option>
            </select>
            <input
              type="month"
              className="search-input"
              value={reportPeriodo}
              onChange={(event) => setReportPeriodo(event.target.value)}
            />
            <input
              type="text"
              className="search-input"
              placeholder="Dirigido a (ej: Municipio de Bello)"
              value={reportDirigidoA}
              onChange={(event) => setReportDirigidoA(event.target.value)}
            />
            <input
              type="text"
              className="search-input"
              placeholder="Ciudad (ej: Bello, Antioquia)"
              value={reportCiudad}
              onChange={(event) => setReportCiudad(event.target.value)}
            />
            <button
              type="button"
              className="btn-action"
              onClick={generarReporteTecnico}
              disabled={generandoReporteTecnico}
            >
              {generandoReporteTecnico ? "Generando informe..." : "Generar informe PDF"}
            </button>
          </div>
        </div>
      )}

      {filteredOrdenes.length === 0 ? (
        <div className="no-data">
          {ordenesPorEntidadActiva.length === 0 ? "No hay órdenes disponibles." : "No se encontraron resultados para los filtros aplicados."}
        </div>
      ) : (
        <div className="ordenes-table-wrap">
          <table className="ordenes-table">
          <thead>
            <tr>
              {(canSignOrders || isInterventor) && (
                <th className="ordenes-select-header">
                  <input
                    type="checkbox"
                    checked={allVisibleOrdenesSelected}
                    onChange={toggleSelectAllVisibleOrdenes}
                    disabled={visibleOrdenIds.length === 0}
                    aria-label="Seleccionar todas las órdenes visibles"
                  />
                </th>
              )}
              <th>Consecutivo</th>
              <th>ID</th>
              <th>Numero</th>
              <th>Estado</th>
              <th>Firmada</th>
              <th>Fecha</th>
              <th>Activos</th>
              <th>Entidades</th>
              <th>Creador</th>
              <th>Mants.</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {paginatedOrdenes.items.map((orden) => (
              <tr key={orden.id} className={selectedOrdenSet.has(Number(orden.id)) ? "ordenes-row-selected" : ""}>
                {(canSignOrders || isInterventor) && (
                  <td className="ordenes-select-cell">
                    <input
                      type="checkbox"
                      checked={selectedOrdenSet.has(Number(orden.id))}
                      onChange={(event) => toggleOrdenSelection(orden.id, event)}
                      disabled={!isOrdenSeleccionable(orden) || signingOrderSet.has(Number(orden.id))}
                      aria-label={`Seleccionar orden ${orden.numero || `#${orden.id}`}`}
                    />
                  </td>
                )}
                <td>{obtenerConsecutivoOrden(orden.id)}</td>
                <td>{orden.id}</td>
                <td>{orden.numero || "-"}</td>
                <td>
                  <span className={`ordenes-estado-badge ${getEstadoBadgeClass(orden.estado)}`}>
                    {orden.estado || "-"}
                  </span>
                </td>
                <td>{orden.firmada ? "SI" : "NO"}</td>
                <td>{formatFecha(orden.fecha)}</td>
                <td>{orden.activos || "-"}</td>
                <td>{orden.entidades || "-"}</td>
                <td>{orden.creador_nombre || orden.creado_por || "-"}</td>
                <td>{orden.total_mantenimientos ?? 0}</td>
                <td className="ordenes-actions-cell">
                  <button
                    className="btn-action"
                    onClick={() => setSelectedOrden(orden)}
                    title="Ver detalle"
                  >
                    Ver
                  </button>
                  {canSignOrders && !orden.firmada && (
                    <button
                      className="btn-action"
                      disabled={signingOrderIds.length > 0}
                      onClick={() => openSignatureModal(orden)}
                      title="Firmar orden"
                    >
                      Firmar
                    </button>
                  )}
                  {canSignOrders && (orden.estado === "Firmada" || orden.estado === "Rechazada por Interventor") && (
                    <button
                      className="btn-action"
                      disabled={sendingInterventorId === orden.id}
                      onClick={() => enviarAInterventor(orden)}
                      title="Enviar a interventor"
                    >
                      {sendingInterventorId === orden.id ? "..." : "Enviar a interventor"}
                    </button>
                  )}
                  {isInterventor && orden.estado === "Pendiente Interventor" && (
                    <>
                      <button
                        className="btn-action"
                        disabled={signingOrderIds.length > 0}
                        onClick={() => openInterventorSignatureModal(orden)}
                        title="Firmar autorización"
                      >
                        Firmar autorización
                      </button>
                      <button
                        className="btn-action"
                        disabled={rejectingInterventorId === orden.id}
                        onClick={() => rechazarComoInterventor(orden)}
                        title="Rechazar orden"
                      >
                        {rejectingInterventorId === orden.id ? "..." : "Rechazar"}
                      </button>
                    </>
                  )}
                  <button
                    className="btn-action"
                    onClick={() => descargarOrden(orden)}
                    disabled={downloadingId === orden.id}
                    title="Descargar PDF"
                  >
                    {downloadingId === orden.id ? "..." : "PDF"}
                  </button>
                  <button
                    className="btn-action"
                    onClick={() => descargarOrdenPng(orden)}
                    disabled={downloadingId === orden.id}
                    title="Descargar PNG"
                  >
                    {downloadingId === orden.id ? "..." : "PNG"}
                  </button>
                  <button
                    className="btn-action"
                    onClick={() => imprimirOrden(orden)}
                    disabled={downloadingId === orden.id}
                    title="Imprimir"
                  >
                    Imprimir
                  </button>
                  {isAdmin && (
                    <button
                      className="btn-action"
                      onClick={() => eliminarOrden(orden.id)}
                      disabled={deletingId === orden.id}
                      title="Eliminar orden"
                    >
                      {deletingId === orden.id ? "..." : "Eliminar"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          </table>
        </div>
      )}

      <PaginationControls
        totalItems={filteredOrdenes.length}
        page={paginatedOrdenes.page}
        pageSize={paginatedOrdenes.pageSize}
        pageCount={paginatedOrdenes.pageCount}
        onPageChange={paginatedOrdenes.setPage}
        onPageSizeChange={paginatedOrdenes.setPageSize}
        label="órdenes de trabajo"
      />

      {selectedOrden && (
        <dialog
          open
          className="ordenes-detail-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedOrden(null);
            }
          }}
          onCancel={(event) => {
            event.preventDefault();
            setSelectedOrden(null);
          }}
          aria-labelledby="orden-detail-title"
        >
          <div className="ordenes-detail-card" onClick={(event) => event.stopPropagation()}>
            <h3 id="orden-detail-title">Detalle de orden {selectedOrden.numero || `#${selectedOrden.id}`}</h3>
            <div className="ordenes-detail-preview">
              <h4>Vista previa del PDF</h4>
              {previewLoading && (
                <p className="ordenes-detail-preview-status">Generando vista previa...</p>
              )}
              {!previewLoading && previewError && (
                <p className="ordenes-detail-preview-status">{previewError}</p>
              )}
              {!previewLoading && !previewError && previewUrl && (
                <iframe
                  src={previewUrl}
                  title={`Vista previa PDF orden ${selectedOrden.numero || selectedOrden.id}`}
                  className="ordenes-detail-preview-frame"
                />
              )}
            </div>
            <div className="ordenes-detail-grid">
              <p><strong>Consecutivo:</strong> {obtenerConsecutivoOrden(selectedOrden.id)}</p>
              <p>
                <strong>Estado:</strong>{" "}
                <span className={`ordenes-estado-badge ${getEstadoBadgeClass(selectedOrden.estado)}`}>
                  {selectedOrden.estado || "-"}
                </span>
              </p>
              <p><strong>Firmada:</strong> {selectedOrden.firmada ? "SI" : "NO"}</p>
              <p><strong>Fecha:</strong> {formatFecha(selectedOrden.fecha)}</p>
              <p><strong>Activos:</strong> {selectedOrden.activos || "-"}</p>
              <p><strong>Entidades:</strong> {selectedOrden.entidades || "-"}</p>
              <p><strong>Creador:</strong> {selectedOrden.creador_nombre || selectedOrden.creado_por || "-"}</p>
              <p><strong>Mantenimientos:</strong> {selectedOrden.total_mantenimientos ?? 0}</p>
              {selectedOrden.interventor_nombre && (
                <p><strong>Interventor:</strong> {selectedOrden.interventor_nombre}</p>
              )}
              {selectedOrden.comentario_interventor && (
                <p><strong>Comentario del interventor:</strong> {selectedOrden.comentario_interventor}</p>
              )}
            </div>
            <div className="ordenes-detail-block">
              <h4>Cambio de partes</h4>
              <p>{selectedOrdenBackup?.mantenimiento?.cambio_partes || selectedOrdenBackup?.mantenimiento?.cambioPartes || "Sin dato registrado en la orden."}</p>
            </div>
            <div className="ordenes-detail-block">
              <h4>Observaciones</h4>
              <p>{selectedOrdenBackup?.mantenimiento?.descripcion || "Sin observaciones registradas."}</p>
            </div>
            <div className="ordenes-detail-actions">
              <button className="btn-action" onClick={() => descargarOrden(selectedOrden)}>
                Descargar PDF
              </button>
              <button className="btn-action" onClick={() => descargarOrdenPng(selectedOrden)}>
                Descargar PNG
              </button>
              <button className="btn-action" onClick={() => imprimirOrden(selectedOrden)}>
                Imprimir
              </button>
              {canSignOrders && !selectedOrden.firmada && (
                <button className="btn-action" onClick={() => openSignatureModal(selectedOrden)} disabled={signingOrderIds.length > 0}>
                  Firmar
                </button>
              )}
              {canSignOrders && (selectedOrden.estado === "Firmada" || selectedOrden.estado === "Rechazada por Interventor") && (
                <button
                  className="btn-action"
                  onClick={() => enviarAInterventor(selectedOrden)}
                  disabled={sendingInterventorId === selectedOrden.id}
                >
                  {sendingInterventorId === selectedOrden.id ? "..." : "Enviar a interventor"}
                </button>
              )}
              {isInterventor && selectedOrden.estado === "Pendiente Interventor" && (
                <>
                  <button
                    className="btn-action"
                    onClick={() => openInterventorSignatureModal(selectedOrden)}
                    disabled={signingOrderIds.length > 0}
                  >
                    Firmar autorización
                  </button>
                  <button
                    className="btn-action"
                    onClick={() => rechazarComoInterventor(selectedOrden)}
                    disabled={rejectingInterventorId === selectedOrden.id}
                  >
                    {rejectingInterventorId === selectedOrden.id ? "..." : "Rechazar"}
                  </button>
                </>
              )}
              <button className="btn-action" onClick={() => setSelectedOrden(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </dialog>
      )}

      {showSignatureModal && ordenesParaFirmar.length > 0 && (
        <div
          className="ordenes-sign-modal-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeSignatureModal();
            }
          }}
          role="button"
          tabIndex={0}
          aria-label="Cerrar modal de firma"
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              closeSignatureModal();
            }
          }}
        >
          <div className="ordenes-sign-modal-card" role="dialog" aria-modal="true" aria-labelledby="orden-sign-title">
            <div className="ordenes-sign-modal-header">
              <h2 id="orden-sign-title">
                {signatureMode === "interventor"
                  ? ordenesParaFirmar.length > 1
                    ? `Firmar autorización de ${ordenesParaFirmar.length} órdenes seleccionadas`
                    : `Firmar autorización de la orden ${ordenesParaFirmar[0].numero || `#${ordenesParaFirmar[0].id}`}`
                  : ordenesParaFirmar.length > 1
                    ? `Firmar ${ordenesParaFirmar.length} órdenes seleccionadas`
                    : `Firmar orden ${ordenesParaFirmar[0].numero || `#${ordenesParaFirmar[0].id}`}`}
              </h2>
              <button
                className="ordenes-sign-close-btn"
                onClick={closeSignatureModal}
                type="button"
                aria-label="Cerrar modal"
                disabled={signingOrderIds.length > 0}
              >
                ×
              </button>
            </div>
            <div className="ordenes-sign-modal-body">
              <p className="ordenes-sign-caption">
                {signatureMode === "interventor"
                  ? `Dibuja tu firma para autorizar como interventor de la entidad ${ordenesParaFirmar.length > 1 ? "las órdenes seleccionadas" : "esta orden"}.`
                  : `Dibuja tu firma para registrar la aprobación de ${ordenesParaFirmar.length > 1 ? "las órdenes seleccionadas" : "esta orden"}.`}
              </p>
              {ordenesParaFirmar.length > 1 && (
                <div className="ordenes-sign-summary">
                  {ordenesParaFirmar.slice(0, 4).map((orden) => (
                    <span key={`orden-sign-summary-${orden.id}`} className="ordenes-sign-chip">
                      {orden.numero || `#${orden.id}`}
                    </span>
                  ))}
                  {ordenesParaFirmar.length > 4 && (
                    <span className="ordenes-sign-chip">
                      +{ordenesParaFirmar.length - 4} más
                    </span>
                  )}
                </div>
              )}
              <FirmaDigital
                value={tempSignature}
                onChange={setTempSignature}
                disabled={signingOrderIds.length > 0}
                label="Dibuja tu firma"
              />
            </div>
            <div className="ordenes-sign-modal-footer">
              <button
                className="ordenes-sign-confirm-btn"
                onClick={signatureMode === "interventor" ? firmarComoInterventor : firmarOrdenSeleccionada}
                type="button"
                disabled={!tempSignature || signingOrderIds.length > 0}
              >
                {signingOrderIds.length > 0 ? "Firmando..." : "Confirmar firma"}
              </button>
              <button
                className="ordenes-sign-cancel-btn"
                onClick={closeSignatureModal}
                type="button"
                disabled={signingOrderIds.length > 0}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}




OrdenesPage.propTypes = {
  selectedEntidadId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  selectedEntidadNombre: PropTypes.string
};
