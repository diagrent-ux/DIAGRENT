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

async function listAllFiles(bucket: any, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await bucket.list(prefix, {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = prefix ? prefix + "/" + entry.name : entry.name;
      if (entry.id === null) files.push(...await listAllFiles(bucket, path));
      else files.push(path);
    }
    if (entries.length < 100) break;
    offset += entries.length;
  }
  return files;
}

async function runTestRentalRetention(supabase: any) {
  const cutoffIso = new Date().toISOString();
  const bucket = supabase.storage.from("rental-documents");
  const { data: candidates, error: candidateError } = await supabase
    .from("rental_inquiries")
    .select("id")
    .eq("is_test", true)
    .not("test_expires_at", "is", null)
    .lte("test_expires_at", cutoffIso)
    .order("test_expires_at", { ascending: true })
    .limit(50);
  if (candidateError) throw candidateError;

  let scanned = 0;
  let deleted = 0;
  let skippedClaimed = 0;
  const failures: Array<{ inquiry_id: string; error: string }> = [];

  for (const inquiry of candidates) {
    scanned++;
    try {
      const { data: claimToken, error: claimError } = await supabase.rpc(
        "claim_expired_test_rental",
        { p_inquiry_id: inquiry.id },
      );
      if (claimError) throw claimError;
      if (!claimToken) {
        skippedClaimed++;
        continue;
      }

      const [documentRows, receiptRows, storageFiles] = await Promise.all([
        supabase.from("rental_documents").select("storage_path").eq("inquiry_id", inquiry.id),
        supabase.from("rental_receipts").select("storage_path").eq("inquiry_id", inquiry.id),
        listAllFiles(bucket, inquiry.id),
      ]);
      if (documentRows.error) throw documentRows.error;
      if (receiptRows.error) throw receiptRows.error;

      const recordedPaths = [
        ...(documentRows.data ?? []).map((row: any) => row.storage_path)
          .filter((path: unknown): path is string => typeof path === "string" && path.length > 0),
        ...(receiptRows.data ?? []).map((row: any) => row.storage_path)
          .filter((path: unknown): path is string => typeof path === "string" && path.length > 0),
        ...storageFiles,
      ];
      const paths: string[] = [...new Set<string>(recordedPaths)];

      const renewClaim = async () => {
        const { data, error } = await supabase.rpc(
          "renew_test_rental_claim",
          { p_inquiry_id: inquiry.id, p_claim_token: claimToken },
        );
        if (error) throw error;
        if (!data) throw new Error("Test retention claim expired; cleanup stopped safely.");
      };

      await renewClaim();
      for (let i = 0; i < paths.length; i += 100) {
        await renewClaim();
        const { error } = await bucket.remove(paths.slice(i, i + 100));
        if (error) throw error;
      }
      await renewClaim();

      const { data: removed, error: cleanupError } = await supabase.rpc(
        "delete_claimed_test_rental_inquiry",
        { p_inquiry_id: inquiry.id, p_claim_token: claimToken },
      );
      if (cleanupError) throw cleanupError;
      if (!removed) throw new Error("Test inquiry eligibility or retention claim changed; database records were preserved.");
      deleted++;
    } catch (error) {
      failures.push({
        inquiry_id: inquiry.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    success: failures.length === 0,
    mode: "tests_only",
    retention_hours: 24,
    scanned,
    deleted,
    skipped_active_claims: skippedClaimed,
    failed_records: failures.length,
    failures,
    executed_at: new Date().toISOString(),
  };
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

    const requestBody = await req.json().catch(() => ({}));
    if (requestBody?.mode === "tests_only") {
      const result = await runTestRentalRetention(supabase);
      return json(result, result.success ? 200 : 207);
    }

    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
    const cutoffIso = cutoff.toISOString();
    const bucket = supabase.storage.from("rental-documents");

    let scanned = 0;
    let deleted = 0;
    let skippedClaimed = 0;
    const failures: Array<{ inquiry_id: string; error: string }> = [];
    const candidates: Array<{ id: string }> = [];
    let offset = 0;

    // Candidate discovery is advisory. Eligibility is checked again atomically
    // by claim_expired_rental_inquiry before any Storage object is touched.
    while (true) {
      const { data: inquiries, error } = await supabase
        .from("rental_inquiries")
        .select("id")
        .or(`and(status.eq.completed,end_at.lt.${cutoffIso}),and(status.eq.rejected,closed_at.lt.${cutoffIso}),and(status.eq.cancelled,closed_at.lt.${cutoffIso})`)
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
        // Acquire a DB claim before reading or deleting Storage objects.
        // An active claim prevents edits to status/end_at/closed_at.
        const { data: claimToken, error: claimError } = await supabase.rpc(
          "claim_expired_rental_inquiry",
          { p_inquiry_id: inquiry.id, p_cutoff: cutoffIso },
        );
        if (claimError) throw claimError;
        if (!claimToken) {
          skippedClaimed++;
          continue;
        }

        const [documentRows, storageFiles] = await Promise.all([
          supabase.from("rental_documents").select("storage_path").eq("inquiry_id", inquiry.id),
          listAllFiles(bucket, inquiry.id),
        ]);
        if (documentRows.error) throw documentRows.error;

        const rentalPaths = [
          ...(documentRows.data ?? []).map((row: any) => row.storage_path)
            .filter((path: unknown): path is string => typeof path === "string" && path.length > 0),
          ...storageFiles,
        ];
        const paths: string[] = [...new Set<string>(rentalPaths)];

        // Refresh the lease after listing and before each Storage batch.
        // If a lease expired during listing, stop before deleting any object.
        const renewClaim = async () => {
          const { data, error } = await supabase.rpc(
            "renew_rental_retention_claim",
            { p_inquiry_id: inquiry.id, p_claim_token: claimToken },
          );
          if (error) throw error;
          if (!data) throw new Error("Retention claim expired; Storage cleanup was stopped safely.");
        };

        await renewClaim();
        // Keep the claim if Storage deletion or final DB cleanup fails.
        // The next run can reclaim it after its lease expires and retry.
        for (let i = 0; i < paths.length; i += 100) {
          await renewClaim();
          const { error: storageError } = await bucket.remove(paths.slice(i, i + 100));
          if (storageError) throw storageError;
        }
        await renewClaim();

        const { data: removed, error: cleanupError } = await supabase.rpc(
          "delete_claimed_expired_rental_inquiry",
          {
            p_inquiry_id: inquiry.id,
            p_claim_token: claimToken,
            p_cutoff: cutoffIso,
          },
        );
        if (cleanupError) throw cleanupError;
        if (!removed) {
          throw new Error("Retention claim expired or eligibility changed; database records were preserved and the claim will be retried.");
        }

        deleted++;
      } catch (error) {
        failures.push({
          inquiry_id: inquiry.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    // Service inquiries have a separate 12-month retention period.
    // A DB claim locks status, closed_at and attachment_paths before any file is removed.
    let deletedServiceInquiries = 0;
    let skippedServiceClaims = 0;
    const serviceCutoff = new Date();
    serviceCutoff.setUTCMonth(serviceCutoff.getUTCMonth() - 12);
    const serviceCandidates: Array<{ id: string }> = [];
    let serviceOffset = 0;

    while (true) {
      const { data: services, error } = await supabase
        .from("service_inquiries")
        .select("id")
        .eq("is_test", false)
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
        const { data: claimToken, error: claimError } = await supabase.rpc(
          "claim_expired_service_inquiry",
          { p_inquiry_id: service.id, p_cutoff: serviceCutoff.toISOString() },
        );
        if (claimError) throw claimError;
        if (!claimToken) {
          skippedServiceClaims++;
          continue;
        }

        const { data: current, error: readError } = await supabase
          .from("service_inquiries")
          .select("attachment_paths")
          .eq("id", service.id)
          .maybeSingle();
        if (readError) throw readError;
        if (!current) throw new Error("Claimed service inquiry no longer exists.");

        const paths: string[] = (current.attachment_paths ?? []).filter((path: unknown): path is string => typeof path === 'string' && path.length > 0);
        const renewServiceClaim = async () => {
          const { data, error } = await supabase.rpc(
            "renew_service_retention_claim",
            { p_inquiry_id: service.id, p_claim_token: claimToken },
          );
          if (error) throw error;
          if (!data) throw new Error("Service retention claim expired; Storage cleanup was stopped safely.");
        };

        await renewServiceClaim();
        for (let i = 0; i < paths.length; i += 100) {
          await renewServiceClaim();
          const { error } = await serviceBucket.remove(paths.slice(i, i + 100));
          if (error) throw error;
        }
        await renewServiceClaim();

        const { data: removed, error: cleanupError } = await supabase.rpc(
          "delete_claimed_expired_service_inquiry",
          {
            p_inquiry_id: service.id,
            p_claim_token: claimToken,
            p_cutoff: serviceCutoff.toISOString(),
          },
        );
        if (cleanupError) throw cleanupError;
        if (!removed) throw new Error("Service retention claim expired or eligibility changed; database record was preserved.");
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
      date_basis: "completed rentals: end_at; rejected/cancelled inquiries: closed_at",
      scanned_inquiries: scanned,
      deleted_inquiries: deleted,
      skipped_active_claims: skippedClaimed,
      deleted_service_inquiries: deletedServiceInquiries,
      skipped_service_claims: skippedServiceClaims,
      failed_inquiries: failures.length,
      failures,
      executed_at: new Date().toISOString(),
    }, failures.length ? 207 : 200);
  } catch (error) {
    console.error("rapid-endpoint:", error);
    return json({ error: error instanceof Error ? error.message : "Retention cleanup failed" }, 500);
  }
});
