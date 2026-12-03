import { MongoClient, type Db } from "mongodb";
import type { EventDoc, ParticipantDoc } from "./types.js";

let clientPromise: Promise<MongoClient> | null = null;
let indexesReady = false;

function getClient() {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    clientPromise = new MongoClient(uri).connect();
  }
  return clientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getClient();
  const db = client.db(process.env.DB_NAME ?? "uthon");

  if (!indexesReady) {
    indexesReady = true;
    await Promise.all([
      db.collection("events").createIndex({ eventDate: 1 }),
      db.collection("events").createIndex({ "organizer.email": 1 }),
      db.collection("participants").createIndex({ eventId: 1, "user.email": 1 }, { unique: true }),
      db.collection("participants").createIndex({ "user.email": 1 }),
    ]);
  }

  return db;
}

export async function collections() {
  const db = await getDb();
  return {
    events: db.collection<EventDoc>("events"),
    participants: db.collection<ParticipantDoc>("participants"),
  };
}
