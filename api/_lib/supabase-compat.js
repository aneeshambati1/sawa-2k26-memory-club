import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createRemoteJWKSet, jwtVerify } from "jose";

const connectionString = String(process.env.DATABASE_URL || "").trim();
const useMockDb = !connectionString;
const hasS3Config = Boolean(
  process.env.AWS_ENDPOINT_URL_S3 &&
  process.env.AWS_ACCESS_KEY_ID &&
  process.env.AWS_SECRET_ACCESS_KEY,
);
const useMockStorage = !hasS3Config;

if (useMockDb && !globalThis.__unviMockWarned) {
  globalThis.__unviMockWarned = true;
  console.warn("[AI Studio] DATABASE_URL not configured — using in-memory database and storage stubs.");
}

let poolInstance = null;

function getPool() {
  if (!connectionString) {
    const error = new Error("DATABASE_URL is not configured for this deployment.");
    error.code = "DB_CONFIG_MISSING";
    throw error;
  }
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 8_000,
      allowExitOnIdle: true,
    });
    poolInstance.on("error", (error) => console.error("[UNVI] Neon pool error", error.message));
  }
  return poolInstance;
}

const pool = {
  query(...args) {
    return getPool().query(...args);
  },
};

const bucketDefault = process.env.NEON_STORAGE_BUCKET || "memory-media";
const s3 = useMockStorage
  ? null
  : new S3Client({
      region: process.env.AWS_REGION || "us-east-2",
      endpoint: process.env.AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    });

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;

const RELATIONS = {
  "media.participants": ["media", "participant_id", "participants", "id"],
  "participants.media": ["participants", "id", "media", "participant_id"],
  "media_reports.media": ["media_reports", "media_id", "media", "id"],
  "group_photo_members.media": ["group_photo_members", "media_id", "media", "id"],
  "staff_messages.participants": ["staff_messages", "staff_participant_id", "participants", "id"],
  "storage_usage.participants": ["storage_usage", "participant_id", "participants", "id"],
};

function ident(value) {
  const parts = String(value).split(".");
  if (!parts.every((part) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part))) {
    throw new Error("Invalid SQL identifier.");
  }
  return parts.map((part) => '"' + part.replace(/"/g, '""') + '"').join(".");
}

function splitTopLevel(input) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      out.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = input.slice(start).trim();
  if (last) out.push(last);
  return out.filter(Boolean);
}

function parseFields(input) {
  return splitTopLevel(input || "*").map((item) => {
    const open = item.indexOf("(");
    if (open < 0) {
      const bits = item.split(":");
      return { kind: "column", name: bits[bits.length - 1].trim(), alias: bits.length > 1 ? bits[0].trim() : bits[0].trim() };
    }
    const close = item.lastIndexOf(")");
    if (close < open) throw new Error("Invalid select relation.");
    const head = item.slice(0, open).trim();
    const inner = head.includes("!inner");
    const noModifier = head.replace(/!inner/g, "");
    const parts = noModifier.split(":");
    const relation = parts[parts.length - 1].trim();
    const alias = parts.length > 1 ? parts[0].trim() : relation;
    return { kind: "relation", relation, alias, inner, fields: parseFields(item.slice(open + 1, close)) };
  });
}

function relationFk(parent, child) {
  const fk = RELATIONS[parent + "." + child];
  if (!fk) throw new Error("Unsupported relation " + parent + "." + child);
  return fk;
}

function sqlSelection(table, fields) {
  const joins = [];
  let joinNo = 0;
  function walk(currentTable, alias, fieldList) {
    const selected = [];
    for (const field of fieldList) {
      if (field.kind === "column") {
        if (field.name === "*") selected.push(alias + ".*");
        else selected.push(alias + "." + ident(field.name) + " AS " + ident(field.alias));
        continue;
      }
      const child = field.relation;
      const childAlias = "rel" + (++joinNo);
      const [fromTable, fromCol, toTable, toCol] = relationFk(currentTable, child);
      if (fromTable !== currentTable || toTable !== child) throw new Error("Relation metadata mismatch.");
      joins.push((field.inner ? " INNER JOIN " : " LEFT JOIN ") + ident(child) + " " + childAlias +
        " ON " + childAlias + "." + ident(toCol) + " = " + alias + "." + ident(fromCol));
      const nested = walk(child, childAlias, field.fields);
      const jsonPairs = nested.map((part) => part.jsonPair).filter(Boolean);
      const expression = jsonPairs.length
        ? "CASE WHEN " + childAlias + "." + ident("id") + " IS NULL THEN NULL ELSE jsonb_build_object(" + jsonPairs.join(", ") + ") END"
        : "CASE WHEN " + childAlias + "." + ident("id") + " IS NULL THEN NULL ELSE to_jsonb(" + childAlias + ") END";
      selected.push(expression + " AS " + ident(field.alias));
    }
    return selected.map((sql) => ({ sql, jsonPair: "'" + sql.split(" AS ").pop().replace(/"/g, "") + "', " + sql.split(" AS ")[0] }));
  }
  const items = walk(table, "t0", fields).map((x) => x.sql);
  return { columns: items.length ? items.join(", ") : "t0.*", joins: joins.join(" ") };
}

function qualifyColumn(column, table, relationAliases) {
  const bits = String(column).split(".");
  if (bits.length === 1) return "t0." + ident(bits[0]);
  const relation = bits[0];
  const alias = relationAliases[relation];
  if (!alias) throw new Error("Filter refers to an unselected relation: " + relation);
  return alias + "." + ident(bits.slice(1).join("."));
}

/* ---------- IN-MEMORY MOCK DATABASE (active when DATABASE_URL is absent) ---------- */
function getMockDb() {
  if (!globalThis.__unviMockDb) {
    globalThis.__unviMockDb = {
      seq: 260000,
      tables: {
        participants: [],
        media: [],
        media_likes: [],
        media_reports: [],
        group_photo_members: [],
        staff_messages: [],
        consent_events: [],
        deletion_requests: [],
        storage_usage: [],
        upload_intents: [],
        upload_settings: [
          {
            id: 1,
            max_photo_bytes: 52428800,
            max_video_bytes: 209715200,
            max_files_per_batch: 5,
            max_video_seconds: 180,
            participant_quota_bytes: 1073741824,
            allowed_photo_types: ["image/jpeg", "image/png", "image/webp"],
            allowed_video_types: ["video/mp4", "video/webm", "video/quicktime"],
          },
        ],
        admin_roles: [],
        admin_audit_log: [],
      },
    };
  }
  return globalThis.__unviMockDb;
}

function getMockStorage() {
  if (!globalThis.__unviMockStorage) {
    globalThis.__unviMockStorage = new Map();
  }
  return globalThis.__unviMockStorage;
}

function getTable(name) {
  const db = getMockDb();
  if (!db.tables[name]) db.tables[name] = [];
  return db.tables[name];
}

function maybeParseJsonb(table, key, value) {
  if (table === "media" && key === "photo_credits" && typeof value === "string") {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}

function normalizeRowDefaults(table, row) {
  const nowIso = new Date().toISOString();
  const next = { ...row };
  for (const [k, v] of Object.entries(next)) {
    next[k] = maybeParseJsonb(table, k, v);
  }
  if (table !== "upload_settings" && table !== "storage_usage" && next.id === undefined) {
    next.id = randomUUID();
  }
  if (table === "participants") {
    if (next.status === undefined) next.status = "active";
    if (next.public_directory_id === undefined) next.public_directory_id = randomUUID();
    if (next.created_at === undefined) next.created_at = nowIso;
  } else if (table === "media") {
    if (next.created_at === undefined) next.created_at = nowIso;
    if (next.removed_at === undefined) next.removed_at = null;
    if (next.moderation_status === undefined) next.moderation_status = "pending";
    if (next.rejection_reason === undefined) next.rejection_reason = null;
    if (next.photo_credits === undefined) next.photo_credits = [];
  } else if (table === "upload_intents") {
    if (next.created_at === undefined) next.created_at = nowIso;
    if (next.consumed_at === undefined) next.consumed_at = null;
    if (next.expires_at === undefined) next.expires_at = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  } else if (table === "staff_messages") {
    if (next.status === undefined) next.status = "pending";
    if (next.created_at === undefined) next.created_at = nowIso;
  } else if (table === "deletion_requests") {
    if (next.status === undefined) next.status = "pending";
    if (next.requested_at === undefined) next.requested_at = nowIso;
  } else if (table === "media_reports") {
    if (next.status === undefined) next.status = "open";
    if (next.created_at === undefined) next.created_at = nowIso;
  } else if (table === "group_photo_members") {
    if (next.created_at === undefined) next.created_at = nowIso;
    if (next.approved_at === undefined) next.approved_at = null;
  } else if (table === "storage_usage") {
    if (next.bytes_used === undefined) next.bytes_used = 0;
    if (next.file_count === undefined) next.file_count = 0;
    if (next.updated_at === undefined) next.updated_at = nowIso;
  } else if (next.created_at === undefined && table !== "upload_settings") {
    next.created_at = nowIso;
  }
  return next;
}

function compareValues(a, b) {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function matchesFilter(rowValue, op, target) {
  switch (op) {
    case "=": return rowValue === target;
    case "<>": return rowValue !== target;
    case "IS": return target === null ? rowValue == null : rowValue === target;
    case "IS NOT": return target === null ? rowValue != null : rowValue !== target;
    case "IN": return Array.isArray(target) && target.includes(rowValue);
    case ">": return rowValue != null && compareValues(rowValue, target) > 0;
    case ">=": return rowValue != null && compareValues(rowValue, target) >= 0;
    case "<": return rowValue != null && compareValues(rowValue, target) < 0;
    case "<=": return rowValue != null && compareValues(rowValue, target) <= 0;
    default: return true;
  }
}

function buildJoinedRecords(table, fields) {
  const baseRows = getTable(table).map((row) => ({ __base: row, __rels: {} }));
  const relationFields = fields.filter((f) => f.kind === "relation");
  let records = baseRows;

  for (const rel of relationFields) {
    const [, fromCol, toTable, toCol] = relationFk(table, rel.relation);
    const childTableRows = getTable(toTable);
    const nextRecords = [];
    for (const rec of records) {
      const keyVal = rec.__base[fromCol];
      const matches = keyVal == null ? [] : childTableRows.filter((c) => c[toCol] === keyVal);
      if (!matches.length) {
        if (!rel.inner) {
          nextRecords.push({
            __base: rec.__base,
            __rels: { ...rec.__rels, [rel.relation]: null, [rel.alias]: null },
          });
        }
        continue;
      }
      for (const match of matches) {
        nextRecords.push({
          __base: rec.__base,
          __rels: { ...rec.__rels, [rel.relation]: match, [rel.alias]: match },
        });
      }
    }
    records = nextRecords;
  }
  return records;
}

function readColumnValue(record, column) {
  const bits = String(column).split(".");
  if (bits.length === 1) return record.__base[bits[0]];
  const relRow = record.__rels[bits[0]];
  if (!relRow) return undefined;
  return relRow[bits.slice(1).join(".")];
}

function projectRow(table, row, fields, relRowsMap) {
  const out = {};
  for (const field of fields) {
    if (field.kind === "column") {
      if (field.name === "*") Object.assign(out, row);
      else out[field.alias] = row[field.name] ?? null;
    } else {
      const relRow = relRowsMap ? relRowsMap[field.alias] : null;
      if (!relRow) {
        out[field.alias] = null;
        continue;
      }
      const nestedRelFields = field.fields.filter((f) => f.kind === "relation");
      let nestedMap = null;
      if (nestedRelFields.length) {
        nestedMap = {};
        for (const nf of nestedRelFields) {
          const [, fromCol, toTable, toCol] = relationFk(field.relation, nf.relation);
          const match = getTable(toTable).find((c) => c[toCol] === relRow[fromCol]) || null;
          nestedMap[nf.alias] = match;
        }
      }
      out[field.alias] = projectRow(field.relation, relRow, field.fields, nestedMap);
    }
  }
  return out;
}

class MockQueryBuilder {
  constructor(table) {
    this.table = table;
    this.operation = "select";
    this.selection = "*";
    this.filters = [];
    this.orders = [];
    this.limitValue = null;
    this.offsetValue = 0;
    this.returning = false;
    this.singleMode = null;
    this.countMode = null;
    this.head = false;
    this.values = null;
    this.updateValues = null;
    this.conflict = null;
    this.ignoreDuplicates = false;
  }
  select(columns = "*", options = {}) {
    this.selection = columns || "*";
    this.returning = this.operation !== "select";
    if (options && options.count) this.countMode = options.count;
    this.head = options?.head === true;
    return this;
  }
  insert(values) { this.operation = "insert"; this.values = Array.isArray(values) ? values : [values]; return this; }
  update(values) { this.operation = "update"; this.updateValues = values || {}; return this; }
  upsert(values, options = {}) {
    this.operation = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.conflict = options.onConflict || null;
    this.ignoreDuplicates = options.ignoreDuplicates === true;
    return this;
  }
  delete() { this.operation = "delete"; return this; }
  eq(column, value) { this.filters.push({ column, op: value === null ? "IS" : "=", value }); return this; }
  neq(column, value) { this.filters.push({ column, op: value === null ? "IS NOT" : "<>", value }); return this; }
  is(column, value) { this.filters.push({ column, op: value === null ? "IS" : "IS NOT", value }); return this; }
  in(column, values) { this.filters.push({ column, op: "IN", value: values || [] }); return this; }
  gt(column, value) { this.filters.push({ column, op: ">", value }); return this; }
  gte(column, value) { this.filters.push({ column, op: ">=", value }); return this; }
  lt(column, value) { this.filters.push({ column, op: "<", value }); return this; }
  lte(column, value) { this.filters.push({ column, op: "<=", value }); return this; }
  order(column, options = {}) { this.orders.push({ column, ascending: options.ascending !== false }); return this; }
  limit(value) { this.limitValue = Math.max(0, Number(value) || 0); return this; }
  range(from, to) { this.offsetValue = Math.max(0, Number(from) || 0); this.limitValue = Math.max(0, Number(to) - this.offsetValue + 1); return this; }
  single() { this.singleMode = "single"; return this; }
  maybeSingle() { this.singleMode = "maybe"; return this; }
  then(resolve, reject) { return this.execute().then(resolve, reject); }
  catch(reject) { return this.execute().catch(reject); }
  finally(callback) { return this.execute().finally(callback); }

  async execute() {
    try {
      if (this.operation === "select") return this.execSelect();
      if (this.operation === "insert" || this.operation === "upsert") return this.execInsert();
      if (this.operation === "update") return this.execUpdate();
      if (this.operation === "delete") return this.execDelete();
      return { data: null, error: { message: "Unsupported database operation.", code: "DB_ERROR" }, count: null };
    } catch (error) {
      return { data: null, error: { message: error.message || "Database request failed.", code: error.code || "DB_ERROR", details: null }, count: null };
    }
  }

  execSelect() {
    const fields = parseFields(this.selection);
    let records = buildJoinedRecords(this.table, fields);
    records = records.filter((rec) =>
      this.filters.every((f) => matchesFilter(readColumnValue(rec, f.column), f.op, f.value)),
    );
    if (this.orders.length) {
      records.sort((a, b) => {
        for (const o of this.orders) {
          const cmp = compareValues(readColumnValue(a, o.column), readColumnValue(b, o.column));
          if (cmp !== 0) return o.ascending ? cmp : -cmp;
        }
        return 0;
      });
    }
    const count = this.countMode === "exact" ? records.length : null;
    if (this.head) return { data: null, error: null, count };

    const start = this.offsetValue || 0;
    const sliced = this.limitValue !== null ? records.slice(start, start + this.limitValue) : records.slice(start);
    const rows = sliced.map((rec) => projectRow(this.table, rec.__base, fields, rec.__rels));
    if (this.singleMode === "single") {
      if (rows.length !== 1) return { data: null, error: { message: "Expected exactly one row.", code: "PGRST116" }, count };
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === "maybe") {
      if (rows.length > 1) return { data: null, error: { message: "Expected at most one row.", code: "PGRST116" }, count };
      return { data: rows[0] || null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  execInsert() {
    const table = getTable(this.table);
    const results = [];
    const conflictCols = this.operation === "upsert"
      ? (this.conflict || "id").split(",").map((c) => c.trim()).filter(Boolean)
      : [];

    for (const raw of this.values || []) {
      if (this.operation === "upsert" && conflictCols.length) {
        const existing = table.find((r) => conflictCols.every((c) => r[c] === raw[c]));
        if (existing) {
          if (!this.ignoreDuplicates) {
            for (const [k, v] of Object.entries(raw)) {
              existing[k] = maybeParseJsonb(this.table, k, v);
            }
          }
          results.push({ ...existing });
          continue;
        }
      }
      if (this.table === "participants" && raw.participant_code) {
        const dup = table.find((r) => r.participant_code === raw.participant_code);
        if (dup) {
          return { data: null, error: { message: "Duplicate participant code.", code: "23505" }, count: null };
        }
      }
      const inserted = normalizeRowDefaults(this.table, raw);
      table.push(inserted);
      results.push({ ...inserted });
    }

    const fields = parseFields(this.selection);
    const projected = this.returning
      ? results.map((r) => projectRow(this.table, r, fields, null))
      : results;
    if (this.singleMode === "single" || this.singleMode === "maybe") {
      return { data: projected[0] || null, error: null, count: projected.length };
    }
    return { data: projected, error: null, count: projected.length };
  }

  execUpdate() {
    const table = getTable(this.table);
    const updated = [];
    for (const row of table) {
      const rec = { __base: row, __rels: {} };
      if (!this.filters.every((f) => matchesFilter(readColumnValue(rec, f.column), f.op, f.value))) continue;
      for (const [k, v] of Object.entries(this.updateValues || {})) {
        row[k] = maybeParseJsonb(this.table, k, v);
      }
      updated.push({ ...row });
    }
    const fields = parseFields(this.selection);
    const projected = this.returning ? updated.map((r) => projectRow(this.table, r, fields, null)) : null;
    if (this.singleMode) return { data: updated[0] || null, error: null, count: updated.length };
    return { data: projected, error: null, count: updated.length };
  }

  execDelete() {
    const table = getTable(this.table);
    const removed = [];
    for (let i = table.length - 1; i >= 0; i -= 1) {
      const rec = { __base: table[i], __rels: {} };
      if (!this.filters.every((f) => matchesFilter(readColumnValue(rec, f.column), f.op, f.value))) continue;
      removed.unshift({ ...table[i] });
      table.splice(i, 1);
    }
    return { data: this.returning ? removed : null, error: null, count: removed.length };
  }
}

/* ---------- REAL POSTGRES QUERY BUILDER (active when DATABASE_URL is set) ---------- */
class QueryBuilder {
  constructor(table) {
    this.table = table;
    this.operation = "select";
    this.selection = "*";
    this.filters = [];
    this.orders = [];
    this.limitValue = null;
    this.offsetValue = 0;
    this.returning = false;
    this.singleMode = null;
    this.countMode = null;
    this.head = false;
    this.values = null;
    this.updateValues = null;
    this.conflict = null;
  }
  select(columns = "*", options = {}) {
    this.selection = columns || "*";
    this.returning = this.operation !== "select";
    if (options && options.count) this.countMode = options.count;
    this.head = options?.head === true;
    return this;
  }
  insert(values) { this.operation = "insert"; this.values = Array.isArray(values) ? values : [values]; return this; }
  update(values) { this.operation = "update"; this.updateValues = values || {}; return this; }
  upsert(values, options = {}) { this.operation = "upsert"; this.values = Array.isArray(values) ? values : [values]; this.conflict = options.onConflict || null; return this; }
  delete() { this.operation = "delete"; return this; }
  eq(column, value) { this.filters.push({ column, op: value === null ? "IS" : "=", value }); return this; }
  neq(column, value) { this.filters.push({ column, op: value === null ? "IS NOT" : "<>", value }); return this; }
  is(column, value) { this.filters.push({ column, op: value === null ? "IS" : "IS NOT", value }); return this; }
  in(column, values) { this.filters.push({ column, op: "IN", value: values || [] }); return this; }
  gt(column, value) { this.filters.push({ column, op: ">", value }); return this; }
  gte(column, value) { this.filters.push({ column, op: ">=", value }); return this; }
  lt(column, value) { this.filters.push({ column, op: "<", value }); return this; }
  lte(column, value) { this.filters.push({ column, op: "<=", value }); return this; }
  order(column, options = {}) { this.orders.push({ column, ascending: options.ascending !== false }); return this; }
  limit(value) { this.limitValue = Math.max(0, Number(value) || 0); return this; }
  range(from, to) { this.offsetValue = Math.max(0, Number(from) || 0); this.limitValue = Math.max(0, Number(to) - this.offsetValue + 1); return this; }
  single() { this.singleMode = "single"; return this; }
  maybeSingle() { this.singleMode = "maybe"; return this; }
  then(resolve, reject) { return this.execute().then(resolve, reject); }
  catch(reject) { return this.execute().catch(reject); }
  finally(callback) { return this.execute().finally(callback); }
  async execute() {
    try {
      if (this.operation === "select") return await this.executeSelect();
      if (this.operation === "insert" || this.operation === "upsert") return await this.executeInsert();
      if (this.operation === "update") return await this.executeUpdate();
      if (this.operation === "delete") return await this.executeDelete();
      throw new Error("Unsupported database operation.");
    } catch (error) {
      return { data: null, error: { message: error.message || "Database request failed.", code: error.code || "DB_ERROR", details: error.detail || null }, count: null };
    }
  }
  relationSql(fields) {
    const built = sqlSelection(this.table, fields);
    const aliases = {};
    const re = /(LEFT|INNER) JOIN "([a-zA-Z0-9_]+)" (rel[0-9]+) ON/g;
    let match;
    while ((match = re.exec(built.joins))) aliases[match[2]] = match[3];
    return { ...built, aliases };
  }
  whereSql(values, aliases, startAt = 1) {
    const clauses = [];
    const params = [];
    for (const filter of values) {
      const col = qualifyColumn(filter.column, this.table, aliases);
      if (filter.op === "IS" || filter.op === "IS NOT") {
        clauses.push(col + (filter.value === null ? " " + filter.op + " NULL" : " " + filter.op + " $" + (startAt + params.length)));
        if (filter.value !== null) params.push(filter.value);
      } else if (filter.op === "IN") {
        const list = Array.isArray(filter.value) ? filter.value : [];
        if (!list.length) clauses.push("FALSE");
        else { clauses.push(col + " = ANY($" + (startAt + params.length) + ")"); params.push(list); }
      } else {
        clauses.push(col + " " + filter.op + " $" + (startAt + params.length));
        params.push(filter.value);
      }
    }
    return { sql: clauses.length ? " WHERE " + clauses.join(" AND ") : "", params };
  }
  async executeSelect() {
    const fields = parseFields(this.selection);
    const built = this.relationSql(fields);
    const where = this.whereSql(this.filters, built.aliases, 1);
    const order = this.orders.length ? " ORDER BY " + this.orders.map((o) => qualifyColumn(o.column, this.table, built.aliases) + (o.ascending ? " ASC" : " DESC")).join(", ") : "";
    let count = null;
    if (this.countMode === "exact") {
      const c = await pool.query("SELECT count(*)::int AS count FROM " + ident(this.table) + " t0 " + built.joins + where.sql, where.params);
      count = c.rows[0]?.count ?? 0;
      if (this.head) return { data: null, error: null, count };
    }
    let sql = "SELECT " + built.columns + " FROM " + ident(this.table) + " t0 " + built.joins + where.sql + order;
    const params = [...where.params];
    if (this.limitValue !== null) { params.push(this.limitValue); sql += " LIMIT $" + params.length; }
    if (this.offsetValue) { params.push(this.offsetValue); sql += " OFFSET $" + params.length; }
    const result = await pool.query(sql, params);
    const rows = result.rows;
    if (this.singleMode === "single") {
      if (rows.length !== 1) return { data: null, error: { message: "Expected exactly one row.", code: "PGRST116" }, count };
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === "maybe") {
      if (rows.length > 1) return { data: null, error: { message: "Expected at most one row.", code: "PGRST116" }, count };
      return { data: rows[0] || null, error: null, count };
    }
    return { data: rows, error: null, count };
  }
  async executeInsert() {
    if (!this.values?.length) return { data: [], error: null, count: 0 };
    const columns = [...new Set(this.values.flatMap((row) => Object.keys(row || {})))];
    if (!columns.length) throw new Error("No insert values supplied.");
    const params = [];
    const valueSql = this.values.map((row) => "(" + columns.map((column) => {
      params.push(row[column] === undefined ? null : row[column]);
      return "$" + params.length;
    }).join(", ") + ")").join(", ");
    let conflict = "";
    if (this.operation === "upsert") {
      const target = (this.conflict || "id").split(",").map((x) => ident(x.trim())).join(", ");
      const updateCols = columns.filter((column) => !this.conflict?.split(",").includes(column));
      conflict = updateCols.length
        ? " ON CONFLICT (" + target + ") DO UPDATE SET " + updateCols.map((column) => ident(column) + " = EXCLUDED." + ident(column)).join(", ")
        : " ON CONFLICT (" + target + ") DO NOTHING";
    }
    const returning = this.returning ? " RETURNING " + (this.selection === "*" ? "*" : this.selection.split(",").map((x) => ident(x.trim())).join(", ")) : " RETURNING *";
    const result = await pool.query("INSERT INTO " + ident(this.table) + " (" + columns.map(ident).join(", ") + ") VALUES " + valueSql + conflict + returning, params);
    const rows = result.rows;
    if (this.singleMode === "single" || this.singleMode === "maybe") return { data: rows[0] || null, error: null, count: rows.length };
    return { data: rows, error: null, count: rows.length };
  }
  async executeUpdate() {
    const entries = Object.entries(this.updateValues || {});
    if (!entries.length) throw new Error("No update values supplied.");
    const params = entries.map(([, value]) => value);
    const setSql = entries.map(([key], index) => ident(key) + " = $" + (index + 1)).join(", ");
    const where = this.whereSql(this.filters, {}, params.length + 1);
    const result = await pool.query("UPDATE " + ident(this.table) + " t0 SET " + setSql + where.sql + (this.returning ? " RETURNING " + (this.selection || "*") : " RETURNING *"), [...params, ...where.params]);
    if (this.singleMode) return { data: result.rows[0] || null, error: null, count: result.rowCount };
    return { data: this.returning ? result.rows : null, error: null, count: result.rowCount };
  }
  async executeDelete() {
    const where = this.whereSql(this.filters, {}, 1);
    const result = await pool.query("DELETE FROM " + ident(this.table) + " t0" + where.sql + " RETURNING *", where.params);
    return { data: this.returning ? result.rows : null, error: null, count: result.rowCount };
  }
}

async function mockRpc(name, args = {}) {
  const db = getMockDb();
  if (name === "allow_action_attempt" || name === "allow_registration_attempt") {
    return { data: true, error: null };
  }
  if (name === "purge_old_rate_limits") {
    return { data: null, error: null };
  }
  if (name === "next_registration_code") {
    db.seq += 1;
    return { data: `UNVI-${db.seq}`, error: null };
  }
  if (name === "get_public_stats") {
    const active = getTable("participants").filter((p) => p.status === "active");
    const campuses = {};
    let students = 0;
    let staff = 0;
    for (const p of active) {
      if (p.participant_type === "Student") students += 1;
      if (p.participant_type === "Staff") staff += 1;
      if (p.campus) campuses[p.campus] = (campuses[p.campus] || 0) + 1;
    }
    return { data: { students, staff, total: active.length, campuses }, error: null };
  }
  if (name === "media_like_counts") {
    const ids = Array.isArray(args.p_media_ids) ? args.p_media_ids : [];
    const counts = new Map(ids.map((id) => [id, 0]));
    for (const like of getTable("media_likes")) {
      if (counts.has(like.media_id)) counts.set(like.media_id, counts.get(like.media_id) + 1);
    }
    return {
      data: ids.map((id) => ({ media_id: id, like_count: counts.get(id) || 0 })),
      error: null,
    };
  }
  if (name === "media_gallery_ranked") {
    const purposes = Array.isArray(args.p_purposes) ? args.p_purposes : [];
    const campus = args.p_campus || null;
    const cohort = args.p_cohort || null;
    const offset = Math.max(0, Number(args.p_offset) || 0);
    const limit = Math.min(61, Math.max(1, Number(args.p_limit) || 24));
    const participants = getTable("participants");
    const likes = getTable("media_likes");
    const likeCounts = new Map();
    for (const l of likes) likeCounts.set(l.media_id, (likeCounts.get(l.media_id) || 0) + 1);

    const rows = getTable("media")
      .filter((m) => {
        if (m.moderation_status !== "approved" || m.removed_at != null) return false;
        if (!purposes.includes(m.purpose)) return false;
        if (campus && m.campus !== campus) return false;
        if (cohort && m.cohort !== cohort) return false;
        if (m.participant_id) {
          const owner = participants.find((p) => p.id === m.participant_id);
          if (!owner || owner.status !== "active") return false;
          if (!(owner.consent_common_gallery === true || owner.consent_gallery === true)) return false;
        }
        return true;
      })
      .map((m) => ({
        id: m.id,
        storage_path: m.storage_path,
        bucket: m.bucket || bucketDefault,
        caption: m.caption ?? null,
        campus: m.campus ?? null,
        cohort: m.cohort ?? null,
        created_at: m.created_at,
        media_type: m.media_type,
        mime_type: m.mime_type,
        participant_id: m.participant_id ?? null,
        photo_credits: m.photo_credits ?? [],
        like_count: likeCounts.get(m.id) || 0,
      }))
      .sort((a, b) => {
        if (b.like_count !== a.like_count) return b.like_count - a.like_count;
        const c = compareValues(b.created_at, a.created_at);
        if (c !== 0) return c;
        return compareValues(b.id, a.id);
      });
    return { data: rows.slice(offset, offset + limit), error: null };
  }
  return { data: null, error: null };
}

async function rpc(name, args = {}) {
  if (useMockDb) return mockRpc(name, args);
  try {
    const safeName = ident(name);
    const entries = Object.entries(args || {});
    const params = entries.map(([, value]) => value);
    const named = entries.length ? "(" + entries.map(([key], i) => ident(key) + " => $" + (i + 1)).join(", ") + ")" : "()";
    const setReturning = name === "media_like_counts" || name === "media_gallery_ranked";
    const result = await pool.query(setReturning
      ? "SELECT * FROM public." + safeName + named
      : "SELECT public." + safeName + named + " AS value", params);
    if (setReturning) return { data: result.rows, error: null };
    return { data: result.rows[0]?.value ?? null, error: null };
  } catch (error) {
    return {
      data: null,
      error: {
        message: error.message || "Database request failed.",
        code: error.code || "DB_ERROR",
        details: error.detail || null,
      },
    };
  }
}

function authClient() {
  return {
    async getUser(token) {
      try {
        if (useMockDb || !token || !jwks) {
          throw new Error("Authentication verification is not configured.");
        }
        const verified = await jwtVerify(token, jwks);
        const id = String(verified.payload.sub || "");
        if (!id) throw new Error("Session has no user identifier.");
        const result = await pool.query('SELECT id, email, name, "emailVerified" AS email_confirmed_at FROM neon_auth."user" WHERE id = $1::uuid LIMIT 1', [id]);
        const row = result.rows[0];
        if (!row) throw new Error("User account not found.");
        return { data: { user: { id: row.id, email: row.email, user_metadata: { full_name: row.name }, email_confirmed_at: row.email_confirmed_at ? new Date().toISOString() : null } }, error: null };
      } catch (error) {
        return { data: { user: null }, error: { message: error.message || "Invalid or expired session." } };
      }
    },
    admin: {
      async getUserById(id) {
        if (useMockDb) return { data: { user: null }, error: { message: "User not found." } };
        try {
          const result = await pool.query('SELECT id, email, name FROM neon_auth."user" WHERE id = $1::uuid LIMIT 1', [id]);
          const row = result.rows[0];
          return { data: { user: row ? { id: row.id, email: row.email, user_metadata: { full_name: row.name } } : null }, error: row ? null : { message: "User not found." } };
        } catch (error) {
          return { data: { user: null }, error: { message: error.message } };
        }
      },
    },
  };
}

function mockStorageKey(bucket, path) {
  return `${bucket || bucketDefault}::${path}`;
}

function mockStorageClient(bucket) {
  const store = getMockStorage();
  const buildFileUrl = (path) =>
    `/api/_storage/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}`;
  const buildUploadUrl = (path, contentType) =>
    `/api/_storage/upload?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}&contentType=${encodeURIComponent(contentType || "application/octet-stream")}`;

  return {
    async upload(path, body, options = {}) {
      const buf = body instanceof Uint8Array
        ? Buffer.from(body)
        : body instanceof ArrayBuffer
          ? Buffer.from(new Uint8Array(body))
          : Buffer.from(body);
      store.set(mockStorageKey(bucket, path), {
        body: buf,
        sizeBytes: buf.length,
        contentType: options.contentType || "application/octet-stream",
      });
      return { data: { path }, error: null };
    },
    async remove(paths) {
      for (const path of paths || []) store.delete(mockStorageKey(bucket, path));
      return { data: (paths || []).map((path) => ({ name: path })), error: null };
    },
    async createSignedUrl(path) {
      const url = buildFileUrl(path);
      return { data: { signedUrl: url, signedURL: url }, error: null };
    },
    async createSignedUrls(paths) {
      return {
        data: (paths || []).map((path) => ({ path, signedURL: buildFileUrl(path) })),
        error: null,
      };
    },
    async createSignedUploadUrl(path, contentType) {
      const url = buildUploadUrl(path, contentType);
      return { data: { signedUrl: url, signedURL: url, path, token: "" }, error: null };
    },
    async headObject(path) {
      const entry = store.get(mockStorageKey(bucket, path));
      if (!entry) return { data: null, error: { message: "Object not found.", code: "NotFound" } };
      return { data: { sizeBytes: entry.sizeBytes, contentType: entry.contentType }, error: null };
    },
  };
}

function storageClient(bucket) {
  if (useMockStorage) return mockStorageClient(bucket);
  return {
    async upload(path, body, options = {}) {
      try {
        const bytes = body instanceof Uint8Array ? body : body instanceof ArrayBuffer ? new Uint8Array(body) : Buffer.from(body);
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: path, Body: Buffer.from(bytes), ContentType: options.contentType || "application/octet-stream" }));
        return { data: { path }, error: null };
      } catch (error) { return { data: null, error: { message: error.message } }; }
    },
    async remove(paths) {
      try {
        for (const path of paths || []) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: path }));
        return { data: (paths || []).map((path) => ({ name: path })), error: null };
      } catch (error) { return { data: null, error: { message: error.message } }; }
    },
    async createSignedUrl(path, expiresIn = 900) {
      try {
        const signedURL = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: path }), { expiresIn: Math.min(3600, Math.max(60, expiresIn)) });
        return { data: { signedUrl: signedURL, signedURL }, error: null };
      } catch (error) { return { data: null, error: { message: error.message } }; }
    },
    async createSignedUrls(paths, expiresIn = 900) {
      try {
        const rows = await Promise.all((paths || []).map(async (path) => ({
          path,
          signedURL: await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: path }), { expiresIn: Math.min(3600, Math.max(60, expiresIn)) }),
        })));
        return { data: rows, error: null };
      } catch (error) { return { data: null, error: { message: error.message } }; }
    },
    async createSignedUploadUrl(path, contentType, expiresIn = 600) {
      try {
        const signedURL = await getSignedUrl(s3, new PutObjectCommand({
          Bucket: bucket, Key: path, ContentType: contentType
        }), { expiresIn: Math.min(900, Math.max(60, expiresIn)) });
        return { data: { signedUrl: signedURL, signedURL, path, token: "" }, error: null };
      } catch (error) { return { data: null, error: { message: error.message } }; }
    },
    async headObject(path) {
      try {
        const result = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: path }));
        return { data: { sizeBytes: Number(result.ContentLength || 0), contentType: result.ContentType || "" }, error: null };
      } catch (error) { return { data: null, error: { message: error.message, code: error.name } }; }
    },
  };
}

export function createClient() {
  return {
    from(table) { return useMockDb ? new MockQueryBuilder(table) : new QueryBuilder(table); },
    rpc,
    auth: authClient(),
    storage: { from(bucket = bucketDefault) { return storageClient(bucket); } },
  };
}
