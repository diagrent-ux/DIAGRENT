import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Missing " + name);
  return value;
};
const TABLES = [
  "admin_mfa_recovery_attempts", "admin_mfa_recovery_codes", "availability_blocks", "dn_records",
  "gdpr_requests", "global_rental_time_blocks", "lessor_settings", "pickup_locations", "product_categories",
  "products", "profiles", "rental_contracts", "rental_coupon_redemptions", "rental_coupons",
  "rental_customer_details", "rental_documents", "rental_email_log", "rental_email_settings",
  "rental_email_templates", "rental_extension_links", "rental_extension_requests", "rental_inquiries",
  "rental_invoices", "rental_order_number_counters", "rental_protocols", "rental_receipts",
  "rental_retention_claims", "rental_weekly_hours", "request_rate_limits", "retention_reports",
  "service_inquiries", "service_retention_claims", "services", "site_events", "test_diagrent",
] as const;
const BUCKETS = ["product-images", "product-manuals", "service-attachments", "rental-documents"] as const;
type Bucket = typeof BUCKETS[number];
type StorageFile = { path: string; size: number };

function validSnapshotId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(value);
}
function base(snapshotId: string) {
  return "snapshots/" + snapshotId;
}
function encode(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value));
}
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function readJson(db: any, path: string): Promise<any> {
  const { data, error } = await db.storage.from("diagrent-backups").download(path);
  if (error || !data) throw new Error("Cannot read backup object " + path + ": " + (error?.message ?? "empty"));
  return JSON.parse(await data.text());
}
async function writeBytes(db: any, path: string, bytes: Uint8Array, contentType = "application/json") {
  const { error } = await db.storage.from("diagrent-backups").upload(path, bytes, {
    contentType,
    upsert: true,
  });
  if (error) throw new Error("Cannot write backup object " + path + ": " + error.message);
  const { data, error: downloadError } = await db.storage.from("diagrent-backups").download(path);
  if (downloadError || !data) throw new Error("Cannot verify backup object " + path + ": " + (downloadError?.message ?? "empty"));
  const copied = new Uint8Array(await data.arrayBuffer());
  const sourceHash = await sha256(bytes);
  const copiedHash = await sha256(copied);
  if (sourceHash !== copiedHash || copied.length !== bytes.length) {
    throw new Error("Backup integrity check failed for " + path);
  }
  return { size_bytes: bytes.length, sha256: sourceHash };
}
async function listFiles(db: any, bucket: string, path = ""): Promise<StorageFile[]> {
  const found: StorageFile[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await db.storage.from(bucket).list(path, {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error("Storage list " + bucket + ": " + error.message);
    const items = data ?? [];
    for (const item of items) {
      const full = path ? path + "/" + item.name : item.name;
      if (item.id === null) {
        found.push(...await listFiles(db, bucket, full));
      } else {
        found.push({ path: full, size: Number(item.metadata?.size ?? 0) });
      }
    }
    if (items.length < 100) break;
    offset += 100;
  }
  return found;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    if (req.headers.get("authorization") !== "Bearer " + env("DIAGRENT_BACKUP_SECRET")) {
      return json({ error: "Unauthorized" }, 401);
    }
    const body = await req.json();
    const mode = body?.mode;
    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false },
    });

    if (mode === "init") {
      const snapshotId = validSnapshotId(body.snapshot_id)
        ? body.snapshot_id
        : new Date().toISOString().replace(/[:.]/g, "-");
      const tableCounts: Record<string, number> = {};
      for (const table of TABLES) {
        const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
        if (error) throw new Error("Count " + table + ": " + error.message);
        tableCounts[table] = count ?? 0;
      }
      const storage: Record<string, StorageFile[]> = {};
      for (const bucket of BUCKETS) storage[bucket] = await listFiles(db, bucket);
      const plan = {
        application: "DIAGRENT",
        format_version: 3,
        snapshot_id: snapshotId,
        created_at: new Date().toISOString(),
        tables: tableCounts,
        storage,
        totals: {
          tables: TABLES.length,
          rows: Object.values(tableCounts).reduce((sum, count) => sum + count, 0),
          storage_buckets: BUCKETS.length,
          storage_files: Object.values(storage).reduce((sum, files) => sum + files.length, 0),
          storage_bytes: Object.values(storage).flat().reduce((sum, file) => sum + file.size, 0),
        },
      };
      const path = base(snapshotId) + "/plan.json";
      const check = await writeBytes(db, path, encode(plan));
      return json({ success: true, mode, snapshot_id: snapshotId, plan, plan_integrity: check });
    }

    if (!validSnapshotId(body?.snapshot_id)) return json({ error: "Valid snapshot_id is required" }, 400);
    const snapshotId = body.snapshot_id;
    const prefix = base(snapshotId);
    const plan = await readJson(db, prefix + "/plan.json");

    if (mode === "table") {
      const table = body.table;
      const offset = Number(body.offset ?? 0);
      const limit = Number(body.limit ?? 500);
      if (!TABLES.includes(table) || !Number.isInteger(offset) || offset < 0 ||
          !Number.isInteger(limit) || limit < 1 || limit > 500) {
        return json({ error: "Invalid table, offset, or limit" }, 400);
      }
      const total = Number(plan.tables[table] ?? 0);
      if (offset >= total && total !== 0) return json({ error: "Offset outside table range" }, 400);
      if (offset > 0 && total === 0) return json({ error: "Empty table only has offset zero" }, 400);
      const { data, error } = await db.from(table).select("*").range(offset, offset + limit - 1);
      if (error) throw new Error("Export " + table + " at " + offset + ": " + error.message);
      const rows = data ?? [];
      const expected = Math.min(limit, Math.max(total - offset, 0));
      if (rows.length !== expected) throw new Error("Row count mismatch for " + table + ": expected " + expected + ", got " + rows.length);
      const payload = { table, offset, total_rows: total, row_count: rows.length, rows };
      const path = prefix + "/database/" + table + "/" + String(offset).padStart(8, "0") + ".json";
      const integrity = await writeBytes(db, path, encode(payload));
      return json({ success: true, mode, snapshot_id: snapshotId, table, offset, row_count: rows.length, total_rows: total, path, integrity });
    }

    if (mode === "storage") {
      const bucket = body.bucket as Bucket;
      const offset = Number(body.offset ?? 0);
      const limit = Number(body.limit ?? 5);
      if (!BUCKETS.includes(bucket) || !Number.isInteger(offset) || offset < 0 ||
          !Number.isInteger(limit) || limit < 1 || limit > 10) {
        return json({ error: "Invalid bucket, offset, or limit" }, 400);
      }
      const files: StorageFile[] = plan.storage[bucket] ?? [];
      const selected = files.slice(offset, offset + limit);
      const completed = [];
      for (let index = 0; index < selected.length; index++) {
        const file = selected[index];
        const { data, error } = await db.storage.from(bucket).download(file.path);
        if (error || !data) throw new Error("Download " + bucket + "/" + file.path + ": " + (error?.message ?? "empty"));
        const bytes = new Uint8Array(await data.arrayBuffer());
        const target = prefix + "/storage/" + bucket + "/" + file.path;
        const integrity = await writeBytes(db, target, bytes, "application/octet-stream");
        const manifest = {
          bucket,
          path: file.path,
          size_bytes: bytes.length,
          sha256: integrity.sha256,
          verified: true,
        };
        const manifestPath = prefix + "/manifest/storage/" + bucket + "/" +
          String(offset + index).padStart(8, "0") + ".json";
        await writeBytes(db, manifestPath, encode(manifest));
        completed.push({ path: file.path, size_bytes: bytes.length, sha256: integrity.sha256 });
      }
      return json({ success: true, mode, snapshot_id: snapshotId, bucket, offset, completed, processed: completed.length, total: files.length });
    }

    if (mode === "delete_storage") {
      if (body.bucket !== "rental-documents") {
        return json({ error: "Only rental-documents may be cleared by this operation" }, 400);
      }
      const files: StorageFile[] = plan.storage["rental-documents"] ?? [];
      const offset = Number(body.offset ?? 0);
      const limit = Number(body.limit ?? 10);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 20) {
        return json({ error: "Invalid offset or limit" }, 400);
      }
      const selected = files.slice(offset, offset + limit);
      const { error } = await db.storage.from("rental-documents").remove(selected.map((file) => file.path));
      if (error) throw new Error("Remove rental document objects: " + error.message);
      return json({ success: true, mode, snapshot_id: snapshotId, bucket: "rental-documents", removed: selected.length, offset });
    }

    if (mode === "finalize") {
      const databaseFiles = await listFiles(db, "diagrent-backups", prefix + "/database");
      const manifestFiles = await listFiles(db, "diagrent-backups", prefix + "/manifest/storage");
      const expectedChunks = Object.entries(plan.tables).reduce((sum, [table, count]) =>
        sum + Math.max(1, Math.ceil(Number(count) / 500)), 0);
      const expectedStorage = Number(plan.totals.storage_files);
      const problems: string[] = [];
      if (databaseFiles.length !== expectedChunks) {
        problems.push("database chunks expected " + expectedChunks + ", found " + databaseFiles.length);
      }
      if (manifestFiles.length !== expectedStorage) {
        problems.push("storage manifests expected " + expectedStorage + ", found " + manifestFiles.length);
      }
      const actualStorageFiles = await listFiles(db, "diagrent-backups", prefix + "/storage");
      if (actualStorageFiles.length !== expectedStorage) {
        problems.push("storage objects expected " + expectedStorage + ", found " + actualStorageFiles.length);
      }
      const tableVerification: Record<string, number> = {};
      for (const [table, rawCount] of Object.entries(plan.tables)) {
        const total = Number(rawCount);
        const chunks = Math.max(1, Math.ceil(total / 500));
        let seen = 0;
        for (let part = 0; part < chunks; part++) {
          const offset = part * 500;
          const path = prefix + "/database/" + table + "/" + String(offset).padStart(8, "0") + ".json";
          const payload = await readJson(db, path);
          if (payload.table !== table || payload.offset !== offset) throw new Error("Invalid chunk metadata: " + path);
          seen += Number(payload.row_count);
        }
        tableVerification[table] = seen;
        if (seen !== total) problems.push(table + " expected " + total + " rows, found " + seen);
      }
      const manifestTotals: Record<string, number> = {};
      for (const bucket of BUCKETS) {
        const matching = manifestFiles.filter((file) => file.path.includes("/" + bucket + "/"));
        manifestTotals[bucket] = matching.length;
        if (matching.length !== (plan.storage[bucket] ?? []).length) {
          problems.push(bucket + " manifest count does not match the plan");
        }
      }
      if (problems.length) return json({ success: false, mode, snapshot_id: snapshotId, problems, tableVerification, manifestTotals }, 409);
      const verified = {
        application: "DIAGRENT",
        format_version: 3,
        snapshot_id: snapshotId,
        completed_at: new Date().toISOString(),
        verified: true,
        plan_totals: plan.totals,
        table_rows_verified: tableVerification,
        storage_files_verified: manifestTotals,
        note: "Every database chunk was re-downloaded and row-count checked. Every Storage file was copied and SHA-256 verified against its source during transfer.",
      };
      const path = prefix + "/VERIFIED.json";
      const integrity = await writeBytes(db, path, encode(verified));
      return json({ success: true, mode, snapshot_id: snapshotId, verified, integrity, path });
    }

    return json({ error: "Unknown mode. Use init, table, storage, or finalize." }, 400);
  } catch (error) {
    console.error("backup-snapshot", error);
    return json({ error: error instanceof Error ? error.message : "Backup failed" }, 500);
  }
});