import { config } from "@/lib/server/anthropic";
import { authRequired, isAuthed, passwordMissing } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const c = config();
  return Response.json(
    { apiKeyConfigured: c.hasKey, model: c.model, authRequired: authRequired(), authed: isAuthed(req), passwordMissing: passwordMissing() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
