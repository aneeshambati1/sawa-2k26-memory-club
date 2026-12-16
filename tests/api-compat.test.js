import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  buildRpcQuery,
  normalizeDatabaseConnectionString,
  parseOrFilter,
  parseNotFilter,
  buildUpsertConflictSql,
  // no-op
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
  assert.throws(() => parseOrFilter("full_name.ilike.%a%,id.eq.1"));
  assert.throws(() => parseOrFilter("full_name.ilike.%a%,email.ilike.%a%"));
});


test("gallery ranking migration scopes portraits to Common Gallery consent", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/014_gallery_consent_scoping.sql", import.meta.url),
    "utf8",
  );

  assert.match(migration, /m\.purpose IN \('portrait', 'staff_portrait'\) AND p\.consent_common_gallery IS TRUE/);
  assert.match(migration, /m\.purpose IN \('gallery_photo', 'gallery_video'\)[\s\S]*p\.consent_common_gallery IS TRUE OR p\.consent_gallery IS TRUE/);
  assert.match(migration, /ORDER BY count\(l\.id\) DESC, m\.created_at DESC/);
});


test("admin removed-media count uses a supported IS NOT NULL filter", () => {
  assert.deepEqual(parseNotFilter("removed_at", "is", null), {
    column: "removed_at",
    op: "IS NOT",
    value: null,
  });
});

test("NOT filters reject unsupported operators and non-null values", () => {
  assert.throws(() => parseNotFilter("removed_at", "eq", null));
  assert.throws(() => parseNotFilter("removed_at", "is", "null"));
});


test("upsert ignoreDuplicates generates DO NOTHING even with other fields", () => {
  assert.equal(
    buildUpsertConflictSql("media_id,reporter_key", ["media_id", "reporter_key", "reason", "details"], true),
    ' ON CONFLICT ("media_id", "reporter_key") DO NOTHING',
  );
});

test("ordinary upserts still update non-conflict columns", () => {
  assert.equal(
    buildUpsertConflictSql("user_id", ["user_id", "role", "created_by"], false),
    ' ON CONFLICT ("user_id") DO UPDATE SET "role" = EXCLUDED."role", "created_by" = EXCLUDED."created_by"',
  );
});


test("participant credential lookup accepts the original recovery token", async () => {
  const { findParticipantByTokenHash } = await import("../api/_lib/participant-auth.js");
  const participant = { participant_code: "UNVI-260001", manage_token_hash: "recovery-hash" };
  const calls = [];
  const db = {
    from: (table) => {
      assert.equal(table, "participants");
      const predicates = {};
      const query = {
        select: () => query,
        eq: (column, value) => { predicates[column] = value; return query; },
        maybeSingle: async () => {
          calls.push({ ...predicates });
          return { data: predicates.manage_token_hash === "recovery-hash" ? participant : null };
        },
      };
      return query;
    },
  };

  assert.equal(await findParticipantByTokenHash(db, "UNVI-260001", "recovery-hash"), participant);
  assert.equal(calls.length, 1);
});

test("participant credential lookup accepts a PIN-issued session token", async () => {
  const { findParticipantByTokenHash } = await import("../api/_lib/participant-auth.js");
  const participant = { participant_code: "UNVI-260001", manage_session_token_hash: "session-hash" };
  const calls = [];
  const db = {
    from: (table) => {
      assert.equal(table, "participants");
      const predicates = {};
      const query = {
        select: () => query,
        eq: (column, value) => { predicates[column] = value; return query; },
        maybeSingle: async () => {
          calls.push({ ...predicates });
          return { data: predicates.manage_session_token_hash === "session-hash" ? participant : null };
        },
      };
      return query;
    },
  };

  assert.equal(await findParticipantByTokenHash(db, "UNVI-260001", "session-hash"), participant);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].manage_session_token_hash, "session-hash");
});


test("participant storage quota counts every new upload against the shared cap", async () => {
  const { wouldExceedQuota } = await import("../api/_lib/upload-limits.js");
  assert.equal(wouldExceedQuota(900, 200, 1000), true);
  assert.equal(wouldExceedQuota(700, 200, 1000), false);
});

test("replacing a portrait frees the prior portrait bytes before quota check", async () => {
  const { wouldExceedQuota } = await import("../api/_lib/upload-limits.js");
  assert.equal(wouldExceedQuota(950, 200, 1000, 300), false);
  assert.equal(wouldExceedQuota(950, 400, 1000, 300), true);
});


test("participant gallery upload requires either documented gallery-sharing consent", async () => {
  const { canUploadParticipantGallery } = await import("../api/_lib/participant-consent.js");
  assert.equal(canUploadParticipantGallery({ consent_gallery: true, consent_common_gallery: false }), true);
  assert.equal(canUploadParticipantGallery({ consent_gallery: false, consent_common_gallery: true }), true);
  assert.equal(canUploadParticipantGallery({ consent_gallery: false, consent_common_gallery: false }), false);
  const { canPublishParticipantPortrait } = await import("../api/_lib/participant-consent.js");
  assert.equal(canPublishParticipantPortrait({ consent_gallery: true, consent_common_gallery: false }), false);
  assert.equal(canPublishParticipantPortrait({ consent_common_gallery: true }), true);
});


test("participant credential lookup propagates database failures instead of returning invalid credentials", async () => {
  const { findParticipantByTokenHash } = await import("../api/_lib/participant-auth.js");
  const db = {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: null, error: { message: "connection reset" } }),
      };
      return query;
    },
  };
  await assert.rejects(
    () => findParticipantByTokenHash(db, "UNVI-260001", "session-hash"),
    /authentication is temporarily unavailable/i,
  );
});


test("upload cleanup removes objects by bucket and deletes abandoned intents", async () => {
  const { cleanupUploadedIntents } = await import("../api/_lib/upload-cleanup.js");
  const removals = [];
  const deletedIds = [];
  const db = {
    storage: { from: (bucket) => ({
      remove: async (paths) => { removals.push({ bucket, paths }); return { error: null }; },
    }) },
    from: (table) => {
      assert.equal(table, "upload_intents");
      const query = {
        delete: () => query,
        in: async (column, values) => {
          assert.equal(column, "id");
          deletedIds.push(...values);
          return { error: null };
        },
      };
      return query;
    },
  };
  const errors = await cleanupUploadedIntents(db, [
    { id: "1", bucket: "private-a", storage_path: "a.jpg" },
    { id: "2", bucket: "private-b", storage_path: "b.jpg" },
    { id: "3", bucket: "private-a", storage_path: "c.jpg", consumed_at: "already-done" },
  ], "private-default");
  assert.deepEqual(errors, []);
  assert.deepEqual(removals, [
    { bucket: "private-a", paths: ["a.jpg"] },
    { bucket: "private-b", paths: ["b.jpg"] },
  ]);
  assert.deepEqual(deletedIds, ["1", "2"]);
});


test("community-upload source uses shared cleanup for failed confirmations", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../api/community-upload.ts", import.meta.url), "utf8");
  assert.match(source, /cleanupUploadedIntents\(db, intents, BUCKET\)/);
  assert.match(source, /cleanupPreparedIntents\(\)/);
  assert.match(source, /Community upload intent consumption failed/);
});


test("expired upload sweeper preserves intents with committed media", async () => {
  const { cleanupExpiredUploadIntents } = await import("../api/_lib/upload-cleanup.js");
  const deletedIds = [];
  const tables = {
    upload_intents: [
      { id: "intent-linked", media_id: "media-linked", storage_path: "saved.jpg", bucket: "private" },
      { id: "intent-orphan", media_id: "media-orphan", storage_path: "orphan.jpg", bucket: "private" },
    ],
  };
  const db = {
    from: (table) => {
      let chosen = [];
      const query = {
        select: () => query,
        is: () => query,
        lte: () => query,
        limit: async () => ({ data: tables[table] || [], error: null }),
        in: async (column, values) => {
          if (table === "media") return { data: [{ id: "media-linked" }], error: null };
          deletedIds.push(...values);
          return { error: null };
        },
        delete: () => query,
      };
      return query;
    },
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
  };
  const result = await cleanupExpiredUploadIntents(db, "private");
  assert.deepEqual(result, []);
  assert.deepEqual(deletedIds, ["intent-orphan"]);
});


test("group photo public-gallery migration defaults existing photos to private", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/015_group_photo_public_consent.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /public_gallery_requested boolean NOT NULL DEFAULT false/);
  assert.match(migration, /public_gallery_approved_at timestamptz/);
});

test("group photo public listing requires every linked person to approve and retain group consent", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/015_group_photo_public_consent.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /m\.public_gallery_requested IS TRUE/);
  assert.match(migration, /bool_and\(gpm\.approval_status = 'approved'\)/);
  assert.match(migration, /bool_and\(gpm\.public_gallery_approved_at IS NOT NULL\)/);
  assert.match(migration, /bool_and\(gp\.status = 'active' AND gp\.consent_group IS TRUE\)/);
});

test("group-photo public consent is collected separately from tag approval", async () => {
  const groupApi = await readFile(new URL("../api/group-photos.ts", import.meta.url), "utf8");
  const browser = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(groupApi, /public_gallery_approved_at: publicGalleryConsent \? nowIso : null/);
  assert.match(groupApi, /public_gallery_requested: intent\.extra\?\.share_publicly === true/);
  assert.match(browser, /Approve & share publicly/);
  assert.match(browser, /Request public Community Gallery sharing/);
});


test("existing group-photo owners can request public sharing separately", async () => {
  const groupApi = await readFile(new URL("../api/group-photos.ts", import.meta.url), "utf8");
  const browser = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(groupApi, /action === "request_public"/);
  assert.match(groupApi, /public_gallery_approved_at: null/);
  assert.match(groupApi, /public_gallery_requested: true/);
  assert.match(browser, /Request public Community Gallery sharing/);
  assert.match(browser, /Approve public sharing/);
});
