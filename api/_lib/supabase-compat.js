import { Pool } from "pg";
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createRemoteJWKSet, jwtVerify } from "jose";

// pg-connection-string now warns that these legacy modes are aliases for
// verify-full. Normalize them explicitly to keep the current certificate-checking
// behavior while avoiding one warning per serverless function cold start.
export function normalizeDatabaseConnectionString(value) {
  const raw = String(value || "").trim();
  return raw.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=(&|#|$))/i, "$1verify-full");
}
const connectionString = normalizeDatabaseConnectionString(process.env.DATABASE_URL);
let poolInstance = null;

// Create the database pool on first query, not while a serverless module is
// loading. A missing preview/production variable should return a handled API
// error instead of making the entire function exit during cold start.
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
const s3 = new S3Client({
  region: process.env.AWS_REGION || "us-east-2",
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  // Neon Object Storage presigned PUTs must not sign a checksum for an empty body.
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY }
    : undefined,
});

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;

function ident(value) {
  const parts = String(value).split(".");
  if (!parts.every((part) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part))) {
    throw new Error("Invalid SQL identifier.");
  }
  return parts.map((part) => '"' + part.replace(/"/g, '""') + '"').join(".");
}

// Parse only the small, parameterized PostgREST OR subset used by the admin
// registration search. Values are always sent as query parameters, never SQL.
export function parseOrFilter(expression) {
  const terms = String(expression || "").split(",");
  if (!terms.length || terms.some((term) => !term.trim())) {
    throw new Error("Invalid OR filter.");
  }
  const allowedColumns = new Set(["full_name", "participant_code"]);
  return terms.map((term) => {
    const match = term.trim().match(/^([a-zA-Z_][a-zA-Z0-9_]*)\.ilike\.(.+)$/i);
    if (!match || !allowedColumns.has(match[1])) {
      throw new Error("Unsupported OR filter. Only registration name and participant-code search is supported.");
    }
    return { column: match[1], op: "ILIKE", value: match[2] };
  });
}
  
// The admin dashboard uses only .not(column, "is", null). Keep that
// supported shape explicit rather than accepting arbitrary PostgREST operators.
export function parseNotFilter(column, operator, value) {
  if (String(operator).toLowerCase() !== "is" || value !== null) {
    throw new Error("Unsupported NOT filter. Only not(column, is, null) is supported.");
  }
  // Validate/quote the identifier before it is stored in a query predicate.
  ident(column);
  return { column, op: "IS NOT", value: null };
}

export function buildUpsertConflictSql(conflict, columns, ignoreDuplicates = false) {
  const conflictColumns = (conflict || "id").split(",").map((column) => column.trim());
  const target = conflictColumns.map((column) => ident(column)).join(", ");
  const updateColumns = columns.filter((column) => !conflictColumns.includes(column));
  if (ignoreDuplicates || !updateColumns.length) {
    return " ON CONFLICT (" + target + ") DO NOTHING";
  }
  return " ON CONFLICT (" + target + ") DO UPDATE SET " +
    updateColumns.map((column) => ident(column) + " = EXCLUDED." + ident(column)).join(", ");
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
const RELATIONS = {
  "media.participants": ["media", "participant_id", "participants", "id"],
  "participants.media": ["participants", "id", "media", "participant_id"],
  "media_reports.media": ["media_reports", "media_id", "media", "id"],
  "group_photo_members.media": ["group_photo_members", "media_id", "media", "id"],
  "staff_messages.participants": ["staff_messages", "staff_participant_id", "participants", "id"],
  "storage_usage.participants": ["storage_usage", "participant_id", "participants", "id"],
};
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

class QueryBuilder {
  constructor(table) {
    this.table = table;
    this.operation = "select";
    this.selection = "*";
    this.filters = [];
    this.orGroups = [];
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
  or(expression) { this.orGroups.push(parseOrFilter(expression)); return this; }
  not(column, operator, value) { this.filters.push(parseNotFilter(column, operator, value)); return this; }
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
    for (const group of this.orGroups) {
      const terms = group.map((filter) => {
        const col = qualifyColumn(filter.column, this.table, aliases);
        const parameter = startAt + params.length;
        params.push(filter.value);
        return col + " ILIKE $" + parameter;
      });
      clauses.push("(" + terms.join(" OR ") + ")");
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
    let rows = result.rows;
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
      conflict = buildUpsertConflictSql(this.conflict, columns, this.ignoreDuplicates);
    }
    const returning = this.returning ? " RETURNING " + (this.selection === "*" ? "*" : this.selection.split(",").map((x) => ident(x.trim())).join(", ")) : " RETURNING *";
    const result = await pool.query("INSERT INTO " + ident(this.table) + " (" + columns.map(ident).join(", ") + ") VALUES " + valueSql + conflict + returning, params);
    let rows = result.rows;
    if (this.singleMode === "single") return { data: rows[0] || null, error: null, count: rows.length };
    if (this.singleMode === "maybe") return { data: rows[0] || null, error: null, count: rows.length };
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

// These PostgreSQL functions return SETOF/table rows. They must be invoked
// in FROM position; selecting them as a scalar returns a composite value that
// is not the array shape expected by the Supabase-compatible RPC contract.
const SET_RETURNING_RPC_NAMES = new Set([
  "media_like_counts",
  "media_gallery_ranked",
]);

export function buildRpcQuery(name, args = {}) {
  const safeName = ident(name);
  const entries = Object.entries(args || {});
  const params = entries.map(([, value]) => value);
  const named = entries.length
    ? "(" + entries.map(([key], index) => ident(key) + " => $" + (index + 1)).join(", ") + ")"
    : "()";
  const returnsSet = SET_RETURNING_RPC_NAMES.has(String(name));
  return {
    sql: returnsSet
      ? "SELECT * FROM public." + safeName + named
      : "SELECT public." + safeName + named + " AS value",
    params,
    returnsSet,
  };
}

async function rpc(name, args = {}) {
  try {
    const query = buildRpcQuery(name, args);
    const result = await pool.query(query.sql, query.params);
    if (query.returnsSet) return { data: result.rows, error: null };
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
        if (!token || !jwks) throw new Error("Authentication verification is not configured.");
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

function storageClient(bucket) {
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
    from(table) { return new QueryBuilder(table); },
    rpc,
    auth: authClient(),
    storage: { from(bucket = bucketDefault) { return storageClient(bucket); } },
  };
}
