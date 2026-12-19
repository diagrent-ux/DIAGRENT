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

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("RETENTION_CRON_SECRET") ?? "";
  const suppliedSecret = req.headers.get("x-retention-secret") ?? "";
  if (!expectedSecret || !safeEqual(suppliedSecret, expectedSecret)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  let stage = "initialization";
  let inquiryId: string | null = null;
  let claimToken: string | null = null;
  let storagePath: string | null = null;
  let uploaded = false;

  try {
    stage = "select_test_product";
    const { data: product, error: productError } = await supabase
      .from("products")
      .select("id")
      .limit(1)
      .maybeSingle();
    if (productError) throw productError;
    if (!product?.id) throw new Error("No product available for an isolated retention test.");

    stage = "insert_test_inquiry";
    const oldDate = new Date();
    oldDate.setUTCFullYear(oldDate.getUTCFullYear() - 6);
    const startIso = oldDate.toISOString();
    const endDate = new Date(oldDate);
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const endIso = endDate.toISOString();

    const { data: inquiry, error: insertError } = await supabase
      .from("rental_inquiries")
      .insert({
        product_id: product.id,
        first_name: "DIAGRENT RETENTION TEST",
        last_name: "AUTOMATED",
        phone: "000000000",
        email: "retention-test@diagrent.invalid",
        start_at: startIso,
        end_at: endIso,
        created_at: startIso,
        rental_days: 1,
        daily_price: 1,
        total_price: 1,
        deposit: 0,
        status: "completed",
        closed_at: endIso,
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    inquiryId = inquiry.id;
    const storageFileName = "retention-integration-test.pdf";
    storagePath = `${inquiryId}/${storageFileName}`;

    stage = "upload_test_storage_object";
    const bucket = supabase.storage.from("rental-documents");
    const { error: uploadError } = await bucket.upload(
      storagePath,
      new Blob(["%PDF-1.1\n1 0 obj<< /Type /Catalog >>endobj\n%%EOF"], {
        type: "application/pdf",
      }),
      { contentType: "application/pdf", upsert: false },
    );
    if (uploadError) throw uploadError;
    uploaded = true;

    stage = "acquire_claim";
    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
    const cutoffIso = cutoff.toISOString();

    const { data: token, error: claimError } = await supabase.rpc(
      "claim_expired_rental_inquiry",
      { p_inquiry_id: inquiryId, p_cutoff: cutoffIso },
    );
    if (claimError) throw claimError;
    if (!token) throw new Error("Could not acquire claim for the isolated test inquiry.");
    claimToken = token;

    stage = "verify_storage_listing";
    const { data: listed, error: listError } = await bucket.list(inquiryId, {
      limit: 100,
      sortBy: { column: "name", order: "asc" },
    });
    if (listError) throw listError;
    const listedNames = (listed ?? []).map((entry) => entry.name);
    const found = listedNames.includes(storageFileName);
    if (!found) {
      throw new Error(`Storage listing did not return ${storageFileName}. Returned entries: ${JSON.stringify(listedNames)}`);
    }

    stage = "renew_claim";
    const { data: renewed, error: renewError } = await supabase.rpc(
      "renew_rental_retention_claim",
      { p_inquiry_id: inquiryId, p_claim_token: claimToken },
    );
    if (renewError) throw renewError;
    if (!renewed) throw new Error("Could not renew the test claim.");

    stage = "remove_storage_object";
    const { error: removeError } = await bucket.remove([storagePath]);
    if (removeError) throw removeError;
    uploaded = false;

    stage = "verify_storage_removal";
    const { data: remaining, error: verifyStorageError } = await bucket.list(inquiryId, {
      limit: 100,
    });
    if (verifyStorageError) throw verifyStorageError;
    if ((remaining ?? []).some((entry) => entry.name === storageFileName)) {
      throw new Error("Test object is still present in Storage after removal.");
    }

    stage = "final_database_cleanup";
    const { data: removed, error: cleanupError } = await supabase.rpc(
      "delete_claimed_expired_rental_inquiry",
      {
        p_inquiry_id: inquiryId,
        p_claim_token: claimToken,
        p_cutoff: cutoffIso,
      },
    );
    if (cleanupError) throw cleanupError;
    if (!removed) throw new Error("Final atomic database cleanup did not remove the test inquiry.");

    stage = "verify_database_removal";
    const { data: stillThere, error: verifyDbError } = await supabase
      .from("rental_inquiries")
      .select("id")
      .eq("id", inquiryId)
      .maybeSingle();
    if (verifyDbError) throw verifyDbError;
    if (stillThere) throw new Error("Test inquiry still exists after final cleanup.");

    return json({
      success: true,
      test: "isolated_storage_retention",
      inquiry_id: inquiryId,
      storage_object_uploaded: true,
      storage_object_listed: true,
      claim_acquired: true,
      claim_renewed: true,
      storage_object_removed: true,
      database_inquiry_removed: true,
      customer_data_touched: false,
      executed_at: new Date().toISOString(),
    });
  } catch (error) {
    // Best-effort cleanup is restricted to this function's own synthetic test row and object.
    if (uploaded && storagePath) {
      await supabase.storage.from("rental-documents").remove([storagePath]);
    }
    if (inquiryId && claimToken) {
      const cutoff = new Date();
      cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
      await supabase.rpc("delete_claimed_expired_rental_inquiry", {
        p_inquiry_id: inquiryId,
        p_claim_token: claimToken,
        p_cutoff: cutoff.toISOString(),
      });
    } else if (inquiryId) {
      await supabase.from("rental_inquiries").delete().eq("id", inquiryId);
    }
    const errorDetails = error && typeof error === "object"
      ? Object.fromEntries(Object.entries(error as Record<string, unknown>).map(([key, value]) => [key, value instanceof Error ? value.message : value]))
      : null;
    return json({
      success: false,
      test: "isolated_storage_retention",
      stage,
      inquiry_id: inquiryId,
      error: error instanceof Error ? error.message : (errorDetails ?? String(error)),
      cleanup_attempted: true,
      executed_at: new Date().toISOString(),
    }, 500);
  }
});
