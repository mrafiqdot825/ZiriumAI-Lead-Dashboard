/**
 * One-off CLI script to create or update an invited user and password.
 * Usage:
 *   DATABASE_URL=... npx tsx scripts/seed-admin.ts --email admin@example.com --name "Admin" --role admin --password "..."
 */
import { Pool } from "pg";
import { hashPassword } from "../lib/auth/password";
import { USER_ROLES, type UserRole } from "../lib/auth/types";

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = argv[i + 1];
      if (val && !val.startsWith("--")) {
        out[key] = val;
        i += 1;
      }
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = args.email?.trim().toLowerCase();
  const name = args.name?.trim();
  const role = (args.role?.trim() ?? "admin") as UserRole;
  const password = args.password;

  if (!email || !name || !password) {
    console.error(
      "Usage: npx tsx scripts/seed-admin.ts --email <email> --name <name> --role <admin|manager|marketing> --password <min-8-chars>",
    );
    process.exit(1);
  }
  if (!USER_ROLES.includes(role)) {
    console.error(`Invalid role "${role}". Expected one of: ${USER_ROLES.join(", ")}`);
    process.exit(1);
  }

  const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("Set DATABASE_URL (or DIRECT_DATABASE_URL) before running this script.");
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const pool = new Pool({ connectionString });

  try {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const userRes = await client.query<{ id: string | number }>(
        `insert into app_user (email, name, role, active)
         values ($1, $2, $3, true)
         on conflict (email) do update
           set name = excluded.name,
               role = excluded.role,
               active = true
         returning id`,
        [email, name, role],
      );
      const userId = Number(userRes.rows[0].id);

      await client.query(
        `insert into user_credential (user_id, password_hash, updated_at)
         values ($1, $2, now())
         on conflict (user_id) do update
           set password_hash = excluded.password_hash,
               updated_at = now()`,
        [userId, passwordHash],
      );
      await client.query("commit");
      console.log(`Seeded user #${userId} (${email}, role=${role}).`);
    } catch (err) {
      await client.query("rollback");
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
