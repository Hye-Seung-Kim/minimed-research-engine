import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

export async function createStore({
  uri = process.env.MONGODB_URI,
  directory = process.env.MINIMED_DATA_DIR || ".minimed",
} = {}) {
  if (uri) {
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || "minimed_growth_engine");
    const collection = db.collection("documents");
    await collection.createIndex({ bucket: 1, id: 1 }, { unique: true });
    return {
      mode: "MongoDB",
      async get(bucket, id) {
        const r = await collection.findOne({ bucket, id });
        return r?.value || null;
      },
      async put(bucket, id, value) {
        await collection.updateOne(
          { bucket, id },
          { $set: { value } },
          { upsert: true },
        );
      },
      async list(bucket) {
        return (
          await collection
            .find({ bucket })
            .project({ _id: 0, value: 1 })
            .toArray()
        ).map((x) => x.value);
      },
      async remove(bucket, id) {
        await collection.deleteOne({ bucket, id });
      },
      async close() {
        await client.close();
      },
    };
  }
  const { DatabaseSync } = await import("node:sqlite");
  await mkdir(directory, { recursive: true });
  const db = new DatabaseSync(resolve(directory, "minimed.sqlite"));
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS documents (bucket TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(bucket,id))",
  );
  return {
    mode: "SQLite · local",
    async get(bucket, id) {
      const r = db
        .prepare("SELECT value FROM documents WHERE bucket=? AND id=?")
        .get(bucket, id);
      return r ? JSON.parse(r.value) : null;
    },
    async put(bucket, id, value) {
      db.prepare(
        "INSERT INTO documents VALUES(?,?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value",
      ).run(bucket, id, JSON.stringify(value));
    },
    async list(bucket) {
      return db
        .prepare("SELECT value FROM documents WHERE bucket=?")
        .all(bucket)
        .map((r) => JSON.parse(r.value));
    },
    async remove(bucket, id) {
      db.prepare("DELETE FROM documents WHERE bucket=? AND id=?").run(
        bucket,
        id,
      );
    },
    async close() {
      db.close();
    },
  };
}
