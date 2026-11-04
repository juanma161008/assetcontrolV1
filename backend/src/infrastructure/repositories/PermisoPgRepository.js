import pool from "../database/postgres.js";

const DEFAULT_PERMISSIONS = [
  "ADMIN_TOTAL",
  "CREAR_USUARIO",
  "VER_ACTIVOS",
  "CREAR_ACTIVO",
  "EDITAR_ACTIVO",
  "ELIMINAR_ACTIVO",
  "CREAR_MANTENIMIENTO",
  "EDITAR_MANTENIMIENTO",
  "ELIMINAR_MANTENIMIENTO",
  "GENERAR_ORDEN",
  "FIRMAR_ORDEN",
  "FIRMAR_ORDEN_INTERVENTOR",
  "FIRMAR_ORDEN_INTERVENTOR_AIRE",
  "GENERAR_REPORTE_TECNICO"
];

const INTERVENTOR_PERMISSION_NAME = "FIRMAR_ORDEN_INTERVENTOR";
const INTERVENTOR_ROLE_NAME = "Interventor";
const HVAC_INTERVENTOR_ROLE_NAME = "Interventor Aires acondicionados";
const HVAC_INTERVENTOR_PERMISSION_NAME = "FIRMAR_ORDEN_INTERVENTOR_AIRE";
const REPORTE_TECNICO_PERMISSION_NAME = "GENERAR_REPORTE_TECNICO";

export default class PermisoPgRepository {
  constructor() {
    this.userPermissionsTableReady = false;
    this.interventorPermissionReady = false;
    this.reporteTecnicoPermissionReady = false;
  }

  async ensureInterventorPermission() {
    if (this.interventorPermissionReady) {
      return;
    }

    if (process.env.NODE_ENV === "test") {
      this.interventorPermissionReady = true;
      return;
    }

    try {
      // El cast ::varchar es necesario: sin el, Postgres no logra deducir un
      // tipo consistente para $1 (aparece en un SELECT sin FROM y en un WHERE)
      // y el INSERT falla en tiempo de parseo -- error que este try/catch
      // dejaba pasar en silencio.
      await pool.query(
        `INSERT INTO permisos (nombre)
         SELECT $1::varchar
         WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE nombre = $1::varchar)`,
        [INTERVENTOR_PERMISSION_NAME]
      );

      await pool.query(
        `INSERT INTO rol_permisos (rol_id, permiso_id)
         SELECT r.id, p.id
         FROM roles r, permisos p
         WHERE r.nombre ILIKE $1 AND p.nombre = $2
           AND NOT EXISTS (
             SELECT 1 FROM rol_permisos rp WHERE rp.rol_id = r.id AND rp.permiso_id = p.id
           )`,
        [INTERVENTOR_ROLE_NAME, INTERVENTOR_PERMISSION_NAME]
      );
    } catch {
      // Las tablas de roles/permisos pueden no existir aun o la BD no permitir el insert.
    } finally {
      this.interventorPermissionReady = true;
    }
  }

  async ensureHvacInterventorPermission() {
    if (this.hvacInterventorPermissionReady) return;
    if (process.env.NODE_ENV === "test") {
      this.hvacInterventorPermissionReady = true;
      return;
    }

    try {
      await pool.query(
        `INSERT INTO permisos (nombre)
         SELECT $1::varchar
         WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE nombre = $1::varchar)`,
        [HVAC_INTERVENTOR_PERMISSION_NAME]
      );
      await pool.query(
        `INSERT INTO roles (nombre)
         SELECT $1::varchar
         WHERE NOT EXISTS (SELECT 1 FROM roles WHERE nombre ILIKE $1::varchar)`,
        [HVAC_INTERVENTOR_ROLE_NAME]
      );
      await pool.query(
        `INSERT INTO rol_permisos (rol_id, permiso_id)
         SELECT r.id, p.id
         FROM roles r, permisos p
         WHERE r.nombre ILIKE $1 AND p.nombre = $2
           AND NOT EXISTS (
             SELECT 1 FROM rol_permisos rp WHERE rp.rol_id = r.id AND rp.permiso_id = p.id
           )`,
        [HVAC_INTERVENTOR_ROLE_NAME, HVAC_INTERVENTOR_PERMISSION_NAME]
      );
    } catch {
      // El permiso queda disponible si existen las tablas de permisos y roles.
    } finally {
      this.hvacInterventorPermissionReady = true;
    }
  }

  // A diferencia de ensureInterventorPermission, este permiso NO se asigna a ningun
  // rol por defecto: solo debe quedar disponible en el catalogo para que el admin lo
  // active persona por persona desde Usuarios > Permisos.
  async ensureReporteTecnicoPermission() {
    if (this.reporteTecnicoPermissionReady) {
      return;
    }

    if (process.env.NODE_ENV === "test") {
      this.reporteTecnicoPermissionReady = true;
      return;
    }

    try {
      await pool.query(
        `INSERT INTO permisos (nombre)
         SELECT $1::varchar
         WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE nombre = $1::varchar)`,
        [REPORTE_TECNICO_PERMISSION_NAME]
      );
    } catch {
      // La tabla de permisos puede no existir aun o la BD no permitir el insert.
    } finally {
      this.reporteTecnicoPermissionReady = true;
    }
  }

  async ensureUserPermissionsTable() {
    if (this.userPermissionsTableReady) {
      return;
    }

    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS usuario_permisos (
          usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
          permisos TEXT[] NOT NULL DEFAULT '{}',
          actualizado_en TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
    } finally {
      // Evita reintentos de DDL constantes si la BD no los permite.
      this.userPermissionsTableReady = true;
    }
  }

  async getPermisosByRol(rolId) {
    await this.ensureInterventorPermission();
    await this.ensureHvacInterventorPermission();

    const res = await pool.query(
      `SELECT p.nombre FROM permisos p
       JOIN rol_permisos rp ON rp.permiso_id=p.id
       WHERE rp.rol_id=$1`,
      [rolId]
    );

    // Si no hay permisos asignados al rol, retornar permisos por defecto
    if (!res.rows || res.rows.length === 0) {
      return DEFAULT_PERMISSIONS;
    }

    return res.rows.map(r => r.nombre);
  }

  async getPermisosCatalogo() {
    await this.ensureInterventorPermission();
    await this.ensureHvacInterventorPermission();
    await this.ensureReporteTecnicoPermission();

    try {
      const res = await pool.query(
        "SELECT nombre FROM permisos ORDER BY nombre ASC"
      );
      if (Array.isArray(res.rows) && res.rows.length) {
        const permisos = new Set(res.rows.map((row) => String(row.nombre || "").trim()).filter(Boolean));
        DEFAULT_PERMISSIONS.forEach((permission) => permisos.add(permission));
        return Array.from(permisos).sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
      }
      return DEFAULT_PERMISSIONS;
    } catch {
      return DEFAULT_PERMISSIONS;
    }
  }

  async getPermisosByUsuario(usuarioId) {
    await this.ensureUserPermissionsTable();

    try {
      const res = await pool.query(
        "SELECT permisos FROM usuario_permisos WHERE usuario_id=$1",
        [usuarioId]
      );

      if (!res.rows.length) {
        return null;
      }

      const permisos = res.rows[0]?.permisos;
      return Array.isArray(permisos) ? permisos : [];
    } catch {
      return null;
    }
  }

  async setPermisosByUsuario(usuarioId, permisos = []) {
    await this.ensureUserPermissionsTable();

    const permisosNormalizados = Array.from(
      new Set(
        (Array.isArray(permisos) ? permisos : [])
          .map((permiso) => String(permiso || "").trim().toUpperCase())
          .filter(Boolean)
      )
    );

    await pool.query(
      `
        INSERT INTO usuario_permisos (usuario_id, permisos, actualizado_en)
        VALUES ($1, $2, NOW())
        ON CONFLICT (usuario_id)
        DO UPDATE SET
          permisos = EXCLUDED.permisos,
          actualizado_en = NOW()
      `,
      [usuarioId, permisosNormalizados]
    );

    return permisosNormalizados;
  }

  async clearPermisosByUsuario(usuarioId) {
    await this.ensureUserPermissionsTable();
    await pool.query("DELETE FROM usuario_permisos WHERE usuario_id=$1", [usuarioId]);
    return [];
  }
}
