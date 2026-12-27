/**
 * Validates an administrator session before an Edge Function uses the service role.
 * getUser(token) verifies the exact JWT with Supabase Auth; only then do we read
 * its signed AAL claim and require aal2.
 */
export type AdminAuthorization =
  | { ok: true; user: { id: string; email?: string | null }; claims: Record<string, unknown> }
  | { ok: false; status: 401 | 403 | 500; error: string };

export async function requireAdminAal2(authClient: any, adminClient: any, token: string): Promise<AdminAuthorization> {
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanToken) return { ok: false, status: 401, error: "Brak autoryzacji." };
  const { data: { user }, error: authError } = await authClient.auth.getUser(cleanToken);
  if (authError || !user?.id) return { ok: false, status: 401, error: "Nieprawidłowa sesja administratora." };
  let claims: Record<string, unknown>;
  try {
    const payloadPart = cleanToken.split(".")[1];
    if (!payloadPart) throw new Error("Missing JWT payload");
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return { ok: false, status: 401, error: "Nieprawidłowy token sesji." };
  }
  if (claims.sub !== user.id) return { ok: false, status: 401, error: "Niezgodna sesja administratora." };
  if (claims.aal !== "aal2") return { ok: false, status: 403, error: "Wymagane jest uwierzytelnienie dwuskładnikowe (MFA)." };
  const { data: profile, error: profileError } = await adminClient.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError) return { ok: false, status: 500, error: "Nie udało się zweryfikować roli administratora." };
  if (String(profile?.role ?? "").trim().toLowerCase() !== "admin") return { ok: false, status: 403, error: "Brak uprawnień administratora." };
  return { ok: true, user, claims };
}
