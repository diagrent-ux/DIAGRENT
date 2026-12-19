import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function listAllFiles(
  bucket: any,
  prefix = "",
): Promise<string[]> {
  const files: string[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await bucket.list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = prefix ? prefix + "/" + entry.name : entry.name;
      if (entry.id === null) {
        files.push(...await listAllFiles(bucket, path));
      } else {
        files.push(path);
      }
    }
    if (entries.length < 100) break;
    offset += entries.length;
  }
  return files;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("RETENTION_CRON_SECRET") ?? "";
  const suppliedSecret = req.headers.get("x-retention-secret") ?? "";
  if (!expectedSecret || !safeEqual(suppliedSecret, expectedSecret)) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
    const cutoffIso = cutoff.toISOString();
    const bucket = supabase.storage.from("rental-documents");

    let scanned = 0;
    let deleted = 0;
    const failures: Array<{ inquiry_id: string; error: string }> = [];
    // Completed rentals use end_at; rejected inquiries use closed_at.
    // This also catches rejected inquiries whose linked documents caused the
    // daily 12-month cleanup to preserve the parent record.
    const candidates: Array<{ id: string; end_at: string | null; closed_at: string | null; status: string }> = [];
    let offset = 0;
    while (true) {
      const { data: inquiries, error } = await supabase
        .from("rental_inquiries")
        .select("id,end_at,closed_at,status")
        .or(`and(status.eq.completed,end_at.lt.${cutoffIso}),and(status.eq.rejected,closed_at.lt.${cutoffIso})`)
        .order("id", { ascending: true })
        .range(offset, offset + 499);
      if (error) throw error;
      const batch = inquiries ?? [];
      candidates.push(...batch);
      if (batch.length < 500) break;
      offset += batch.length;
    }

    for (const inquiry of candidates) {
        scanned++;
        try {
          const prefix = inquiry.id;
          const [documentRows, storageFiles] = await Promise.all([
            supabase.from("rental_documents").select("storage_path").eq("inquiry_id", inquiry.id),
            listAllFiles(bucket, prefix),
          ]);
          if (documentRows.error) throw documentRows.error;

          const paths = [...new Set([
            ...(documentRows.data ?? []).map((row) => row.storage_path).filter(Boolean),
            ...storageFiles,
          ])];

          // Storage API first. If it fails, leave all DB records intact for retry.
          for (let i = 0; i < paths.length; i += 100) {
            const { error: storageError } = await bucket.remove(paths.slice(i, i + 100));
            if (storageError) throw storageError;
          }

          const { error: docsError } = await supabase.from("rental_documents").delete().eq("inquiry_id", inquiry.id);
          if (docsError) throw docsError;
          const { error: contractsError } = await supabase.from("rental_contracts").delete().eq("inquiry_id", inquiry.id);
          if (contractsError) throw contractsError;
          const { error: protocolsError } = await supabase.from("rental_protocols").delete().eq("inquiry_id", inquiry.id);
          if (protocolsError) throw protocolsError;
          const { error: inquiryError } = await supabase.from("rental_inquiries").delete().eq("id", inquiry.id);
          if (inquiryError) throw inquiryError;

          deleted++;
        } catch (error) {
          failures.push({
            inquiry_id: inquiry.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
    }

    // Service inquiries have a separate 12-month retention period.
    // Their attachments are stored under random object names, so use the
    // exact paths recorded in attachment_paths rather than guessing prefixes.
    let deletedServiceInquiries = 0;
    const serviceCutoff = new Date();
    serviceCutoff.setUTCMonth(serviceCutoff.getUTCMonth() - 12);
    const serviceCandidates: Array<{ id: string; attachment_paths: string[] | null }> = [];
    let serviceOffset = 0;
    while (true) {
      const { data: services, error } = await supabase
        .from("service_inquiries")
        .select("id,attachment_paths")
        .in("status", ["rejected", "completed"])
        .lt("closed_at", serviceCutoff.toISOString())
        .not("closed_at", "is", null)
        .order("closed_at", { ascending: true })
        .range(serviceOffset, serviceOffset + 499);
      if (error) throw error;
      const batch = services ?? [];
      serviceCandidates.push(...batch);
      if (batch.length < 500) break;
      serviceOffset += batch.length;
    }

    const serviceBucket = supabase.storage.from("service-attachments");
    for (const service of serviceCandidates) {
      try {
        const paths = [...new Set((service.attachment_paths ?? []).filter(Boolean))];
        for (let i = 0; i < paths.length; i += 100) {
          const { error } = await serviceBucket.remove(paths.slice(i, i + 100));
          if (error) throw error;
        }
        const { error } = await supabase.from("service_inquiries").delete().eq("id", service.id);
        if (error) throw error;
        deletedServiceInquiries++;
      } catch (error) {
        failures.push({
          inquiry_id: service.id,
          error: "Service inquiry retention: " + (error instanceof Error ? error.message : String(error)),
        });
      }
    }

    return json({
      success: failures.length === 0,
      cutoff: cutoffIso,
      retention_years: 5,
      date_basis: "completed rentals: end_at; rejected inquiries: closed_at",
      scanned_inquiries: scanned,
      deleted_inquiries: deleted,
      deleted_service_inquiries: deletedServiceInquiries,
      failed_inquiries: failures.length,
      failures,
      executed_at: new Date().toISOString(),
    }, failures.length ? 207 : 200);
  } catch (error) {
    console.error("retention-cleanup:", error);
    return json({ error: error instanceof Error ? error.message : "Retention cleanup failed" }, 500);
  }
});
