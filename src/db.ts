import { MongoClient, type Db } from "mongodb";
import type { EventDoc, ParticipantDoc, SubscriberDoc } from "./types.js";

let clientPromise: Promise<MongoClient> | null = null;
let indexesReady: Promise<unknown> | null = null;

function getClient() {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    clientPromise = new MongoClient(uri).connect().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

function ensureIndexes(db: Db) {
  const events = db.collection("events");
  const participants = db.collection("participants");
  return Promise.all([
    events.createIndex({ eventDate: 1 }),
    events.createIndex({ "organizer.id": 1 }),
    events.createIndex({ "location.geo": "2dsphere" }),
    events.createIndex(
      { organizerCertificate: 1 },
      { unique: true, partialFilterExpression: { organizerCertificate: { $type: "string" } } },
    ),
    participants.createIndex({ eventId: 1, "user.id": 1 }, { unique: true }),
    participants.createIndex({ "user.id": 1 }),
    db.collection("subscribers").createIndex({ email: 1 }, { unique: true }),
    participants.createIndex(
      { certificateCode: 1 },
      { unique: true, partialFilterExpression: { certificateCode: { $type: "string" } } },
    ),
  ]);
}

export async function getDb(): Promise<Db> {
  const client = await getClient();
  const db = client.db(process.env.DB_NAME ?? "uthon");
  indexesReady ??= ensureIndexes(db).catch((error) => {
    indexesReady = null;
    throw error;
  });
  await indexesReady;
  return db;
}

export async function collections() {
  const db = await getDb();
  return {
    events: db.collection<EventDoc>("events"),
    participants: db.collection<ParticipantDoc>("participants"),
    subscribers: db.collection<SubscriberDoc>("subscribers"),
  };
}

export async function closeDb() {
  if (clientPromise) await (await clientPromise).close();
}
