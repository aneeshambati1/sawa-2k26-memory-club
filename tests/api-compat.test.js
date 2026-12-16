import test from "node:test";
import assert from "node:assert/strict";

import {
  buildRpcQuery,
  normalizeDatabaseConnectionString,
  parseOrFilter,
} from "../api/_lib/supabase-compat.js";

test("media_gallery_ranked is queried as a set-returning function", () => {
  const query = buildRpcQuery("media_gallery_ranked", {
    p_purposes: ["gallery_photo", "gallery_video"],
    p_campus: null,
    p_offset: 0,
    p_limit: 25,
  });

  assert.equal(query.returnsSet, true);
  assert.match(query.sql, /^SELECT \* FROM public\."media_gallery_ranked"\(/);
  assert.deepEqual(query.params, [
    ["gallery_photo", "gallery_video"],
    null,
    0,
    25,
  ]);
});

test("media_like_counts keeps its table-returning RPC shape", () => {
  const query = buildRpcQuery("media_like_counts", { p_media_ids: ["media-1"] });

  assert.equal(query.returnsSet, true);
  assert.match(query.sql, /^SELECT \* FROM public\."media_like_counts"\(/);
  assert.deepEqual(query.params, [["media-1"]]);
});

test("scalar RPCs keep their single-value response shape", () => {
  const query = buildRpcQuery("allow_action_attempt", {
    p_rate_key: "test-key",
    p_max: 10,
  });

  assert.equal(query.returnsSet, false);
  assert.match(query.sql, /^SELECT public\."allow_action_attempt"\(/);
  assert.match(query.sql, / AS value$/);
  assert.deepEqual(query.params, ["test-key", 10]);
});

test("RPC identifiers reject unsafe names before SQL is created", () => {
  assert.throws(() => buildRpcQuery('media_gallery_ranked; DROP TABLE media', {}));
});

test("legacy PostgreSQL SSL aliases are made explicit without weakening verification", () => {
  assert.equal(
    normalizeDatabaseConnectionString("postgresql://user:pass@db.example/app?sslmode=require"),
    "postgresql://user:pass@db.example/app?sslmode=verify-full",
  );
  assert.equal(
    normalizeDatabaseConnectionString("postgresql://user:pass@db.example/app?sslmode=verify-full"),
    "postgresql://user:pass@db.example/app?sslmode=verify-full",
  );
  assert.equal(
    normalizeDatabaseConnectionString("postgresql://user:pass@db.example/app"),
    "postgresql://user:pass@db.example/app",
  );
});


test("admin OR search parses parameterized ILIKE alternatives", () => {
  assert.deepEqual(
    parseOrFilter("full_name.ilike.%aneesh%,participant_code.ilike.%aneesh%"),
    [
      { column: "full_name", op: "ILIKE", value: "%aneesh%" },
      { column: "participant_code", op: "ILIKE", value: "%aneesh%" },
    ],
  );
});

test("OR search rejects unsupported operators and malformed terms", () => {
  assert.throws(() => parseOrFilter("full_name.eq.aneesh"));
  assert.throws(() => parseOrFilter("full_name.ilike.%a%,"));
  assert.throws(() => parseOrFilter('full_name.ilike.%a%; DROP TABLE participants'));
});
