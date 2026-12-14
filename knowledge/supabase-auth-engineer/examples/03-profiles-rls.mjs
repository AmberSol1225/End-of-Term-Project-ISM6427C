// Runs sql/01-profiles.sql in a real, throw-away local Postgres and proves who can read and
// change what. Supabase's `auth` schema is replaced by sql/00-auth-stub.sql. Requests are
// simulated the way PostgREST does it: `set local role <anon|authenticated|service_role>` plus
// `request.jwt.claims` (which auth.uid() reads). Needs the Postgres server binaries
// (set PG_BIN, or have pg_config / /usr/lib/postgresql/*/bin). Exit code 77 = skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sqlFile = (f) => readFileSync(join(here, "sql", f), "utf8");

function findBin() {
  const cands = [process.env.PG_BIN];
  const pc = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" });
  if (pc.status === 0) cands.push(pc.stdout.trim());
  if (existsSync("/usr/lib/postgresql")) for (const v of readdirSync("/usr/lib/postgresql").sort().reverse()) cands.push(`/usr/lib/postgresql/${v}/bin`);
  return cands.find((d) => d && existsSync(join(d, "initdb")) && existsSync(join(d, "postgres")) && existsSync(join(d, "psql")));
}
const BIN = findBin();
if (!BIN) { console.log("SKIPPED 03-profiles-rls: no Postgres server binaries (set PG_BIN, e.g. /usr/lib/postgresql/16/bin)"); process.exit(77); }

const isRoot = process.getuid?.() === 0;                               // Postgres refuses to run as root
const dir = mkdtempSync(join(tmpdir(), "pg-rls-"));
const data = join(dir, "data"), sock = join(dir, "sock");
const run = (cmd, args, opts = {}) => {
  const [c, a] = isRoot ? ["runuser", ["-u", "postgres", "--", cmd, ...args]] : [cmd, args];
  return spawnSync(c, a, { encoding: "utf8", ...opts });
};
if (isRoot) { chmodSync(dir, 0o777); }
const mustSpawn = (r, what) => { if (r.status !== 0) throw new Error(`${what} failed: ${r.stderr || r.stdout}`); return r; };
const must = (r, what) => { if (!r.ok) throw new Error(`${what} failed: ${r.err}`); return r; };

let started = false;
try {
  mustSpawn(spawnSync("mkdir", ["-p", data, sock]), "mkdir"); if (isRoot) mustSpawn(spawnSync("chown", ["-R", "postgres:postgres", dir]), "chown");
  mustSpawn(run(join(BIN, "initdb"), ["-D", data, "-A", "trust", "-E", "UTF8", "--no-sync"]), "initdb");
  mustSpawn(run(join(BIN, "pg_ctl"), ["-D", data, "-w", "-l", join(dir, "log"), "-o", `-k ${sock} -c listen_addresses= -c fsync=off`, "start"]), "pg_ctl start");
  started = true;
  const USER = isRoot ? "postgres" : (process.env.USER ?? "postgres");
  // Run a SQL script as the database owner (what the project owner does in the Supabase SQL editor).
  const script = (text) => {
    const r = run(join(BIN, "psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-h", sock, "-d", "postgres", "-U", USER, "-f", "-"], { input: text });
    return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
  };
  const psql = script;
  // Run `sql` the way PostgREST would for one API request: in a transaction, as `role`, with the
  // JWT claims in request.jwt.claims. `setup` runs first, as the owner (used to simulate mistakes).
  const api = (role, sub, sql, setup = "") =>
    script(`begin;\n${setup}\nset local role ${role};\nset local "request.jwt.claims" = '${JSON.stringify(sub ? { sub, role } : { role })}';\n${sql};\nrollback;\n`);

  must(script(sqlFile("00-auth-stub.sql")), "auth stub");
  must(script(sqlFile("01-profiles.sql")), "profiles.sql");

  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  must(psql(`insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@example.com');
             insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ('${C}', 'c@example.com', '{"role":"super_admin"}', '{"role":"super_admin"}')`), "insert users");

  let n = 0, failed = 0;
  const check = (name, got, want) => {
    const good = typeof want === "function" ? want(got) : got === want;
    console.log(`${good ? "pass" : "FAIL"}  ${name} -> ${String(got).replace(/\s+/g, " ").slice(0, 110)}`); n++; if (!good) failed++;
  };
  const denied = (r) => !r.ok && /permission denied/.test(r.err);
  const out = (r) => (r.ok ? r.out : "ERROR " + r.err.split("\n")[0]);

  // 1. The trigger made a profile for every new user, always as 'user'.
  check("trigger: one profile per new user, all role 'user'", out(psql("select count(*) || ' ' || string_agg(distinct role, ',') from public.profiles")), "3 user");
  check("trigger ignores role claims in user/app metadata (user C)", out(psql(`select role from public.profiles where id = '${C}'`)), "user");

  // 2. Reading: only your own row.
  check("A reads profiles -> only A's row", out(api("authenticated", A, "select id || ' ' || role from public.profiles")), `${A} user`);
  check("A asks for B's row by id -> nothing", out(api("authenticated", A, `select count(*) from public.profiles where id = '${B}'`)), "0");
  check("authenticated with no sub claim -> nothing", out(api("authenticated", null, "select count(*) from public.profiles")), "0");
  check("anon (signed out) cannot read", denied(api("anon", null, "select * from public.profiles")), true);

  // 3. Writing: nobody can change a role through the API, and the error is a permission error, not a silent 0 rows.
  check("A: UPDATE own role to super_admin", denied(api("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`)), true);
  check("A: UPDATE someone else's role", denied(api("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${B}'`)), true);
  check("A: INSERT a super_admin row", denied(api("authenticated", A, `insert into public.profiles (id, role) values (gen_random_uuid(), 'super_admin')`)), true);
  check("A: DELETE own row", denied(api("authenticated", A, `delete from public.profiles where id = '${A}'`)), true);
  check("anon: UPDATE", denied(api("anon", null, `update public.profiles set role = 'super_admin'`)), true);
  check("service_role (secret key) has no access either", denied(api("service_role", null, `update public.profiles set role = 'super_admin'`)), true);
  check("A cannot call the trigger function over RPC", denied(api("authenticated", A, `select public.handle_new_user()`)), true);

  // 4. The project owner (SQL editor) can change roles; the new role is then visible to its owner.
  check("owner sets A to super_admin in the SQL editor", out(psql(`update public.profiles set role = 'super_admin' where id = '${A}' returning role`)).startsWith("super_admin"), true);
  check("A now reads their new role", out(api("authenticated", A, "select role from public.profiles")), "super_admin");
  check("B still reads 'user'", out(api("authenticated", B, "select role from public.profiles")), "user");
  check("CHECK constraint: owner cannot set role 'owner'", out(psql(`update public.profiles set role = 'owner' where id = '${B}'`)).includes("profiles_role_check"), true);
  check("demotion is one UPDATE", out(psql(`update public.profiles set role = 'user' where id = '${A}' returning role`)).startsWith("user"), true);

  // 5. Defence in depth: someone later adds an UPDATE grant and a permissive policy by mistake.
  const oops = `grant select, update, insert on public.profiles to authenticated, service_role;
create policy oops_update on public.profiles for update to authenticated using (true) with check (true);
create policy oops_insert on public.profiles for insert to authenticated with check (true);
create policy oops_svc on public.profiles for all to service_role using (true) with check (true);`;
  check("mistaken grant+policy: authenticated UPDATE role is still rejected by the trigger", /only the SQL editor/.test(api("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`, oops).err), true);
  check("mistaken grant+policy: authenticated UPDATE id is rejected", /only the SQL editor/.test(api("authenticated", A, `update public.profiles set id = '${B}' where id = '${A}'`, oops).err), true);
  check("mistaken grant+policy: authenticated INSERT as super_admin is rejected", /only the SQL editor/.test(api("authenticated", A, `insert into public.profiles (id, role) values (gen_random_uuid(), 'super_admin')`, oops).err), true);
  check("mistaken grant+policy: service_role (BYPASSRLS) UPDATE is rejected", /only the SQL editor/.test(api("service_role", null, `update public.profiles set role = 'super_admin' where id = '${A}'`, oops).err), true);

  // 6. Deleting the auth user removes the profile (ON DELETE CASCADE).
  psql(`delete from auth.users where id = '${C}'`);
  check("deleting auth user C cascades to the profile", out(psql(`select count(*) from public.profiles where id = '${C}'`)), "0");

  assert.equal(failed, 0, `${failed} of ${n} cases failed`);
  console.log(`OK 03-profiles-rls (${n} cases, Postgres ${/\d+\.\d+/.exec(spawnSync(join(BIN, "postgres"), ["--version"], { encoding: "utf8" }).stdout)?.[0]})`);
} finally {
  if (started) run(join(BIN, "pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"]);
  rmSync(dir, { recursive: true, force: true });
}
