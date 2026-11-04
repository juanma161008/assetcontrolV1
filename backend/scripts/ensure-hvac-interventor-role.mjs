import pool from "../src/infrastructure/database/postgres.js";

const roleName = "Interventor Aires acondicionados";

try {
  const inserted = await pool.query(
    `INSERT INTO roles (nombre)
     SELECT $1::varchar
     WHERE NOT EXISTS (
       SELECT 1 FROM roles WHERE LOWER(TRIM(nombre)) = LOWER(TRIM($1::varchar))
     )
     RETURNING id, nombre`,
    [roleName]
  );

  const role = inserted.rows[0] || (await pool.query(
    `SELECT id, nombre FROM roles
     WHERE LOWER(TRIM(nombre)) = LOWER(TRIM($1::varchar))
     ORDER BY id
     LIMIT 1`,
    [roleName]
  )).rows[0];

  if (!role) throw new Error("No fue posible crear el rol HVAC en la base de datos.");
  process.stdout.write(`Rol disponible: ${role.nombre} (id ${role.id})\n`);
} catch (error) {
  process.stderr.write(`No se pudo asegurar el rol HVAC: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
