// GET /api/me — any signed-in user with a profiles row (ADR 0010, docs/03 §3.5).
// Returns {id, email, role, aal}: id and email from the verified token, role from public.profiles
// (read with the caller's own token, so RLS applies), aal from the verified token so the browser can
// send a console user to TOTP. The browser never reads Supabase tables; this is its only source of role.
// No aal2 requirement here (mfa_required is a console-route code only).
import type { Config } from "@netlify/functions";
import { requireUser } from "../lib/auth";
import { json, methodNotAllowed, NO_STORE } from "../lib/http";

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(["GET"]);
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const { id, email, role, aal } = auth.user;
  return json(200, { id, email, role, aal }, { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/me",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
