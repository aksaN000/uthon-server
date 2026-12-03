import { Router } from "express";
import type { Filter, Sort } from "mongodb";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import type { EventDoc } from "../types.js";
import { escapeRegex, eventSchema, eventUpdateSchema, listQuerySchema, toObjectId } from "../validation.js";

const router = Router();

const SORTS: Record<string, Sort> = {
  soonest: { eventDate: 1 },
  latest: { eventDate: -1 },
  newest: { createdAt: -1 },
};

router.get("/", async (req, res) => {
  const query = listQuerySchema.parse(req.query);
  const filter: Filter<EventDoc> = { eventDate: { $gte: new Date() } };

  if (query.type) filter.type = query.type;
  if (query.city) filter["location.city"] = { $regex: `^${escapeRegex(query.city)}$`, $options: "i" };
  if (query.search) {
    const pattern = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$or = [{ title: pattern }, { "location.area": pattern }, { "location.city": pattern }];
  }

  const { events } = await collections();
  let cursor = events.find(filter).sort(SORTS[query.sort]);
  if (query.limit) cursor = cursor.limit(query.limit);
  res.json(await cursor.toArray());
});

router.get("/upcoming", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 6, 1), 24);
  const { events } = await collections();
  const result = await events
    .find({ eventDate: { $gte: new Date() } })
    .sort({ eventDate: 1 })
    .limit(limit)
    .toArray();
  res.json(result);
});

router.get("/cities", async (_req, res) => {
  const { events } = await collections();
  const cities = await events.distinct("location.city", { eventDate: { $gte: new Date() } });
  res.json(cities.sort());
});

router.get("/mine", verifyToken, async (req, res) => {
  const { events } = await collections();
  const result = await events
    .find({ "organizer.email": req.user!.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.json(result);
});

router.get("/:id", async (req, res) => {
  const { events } = await collections();
  const event = await events.findOne({ _id: toObjectId(req.params.id) });
  if (!event) throw new HttpError(404, "Event not found");
  res.json(event);
});

router.post("/", verifyToken, async (req, res) => {
  const data = eventSchema.parse(req.body);
  const now = new Date();
  const doc: EventDoc = {
    ...data,
    capacity: data.capacity ?? null,
    organizer: req.user!,
    participantsCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const { events } = await collections();
  const result = await events.insertOne(doc);
  res.status(201).json({ ...doc, _id: result.insertedId });
});

async function findOwnEvent(id: string, email: string) {
  const { events } = await collections();
  const event = await events.findOne({ _id: toObjectId(id) });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.organizer.email !== email) {
    throw new HttpError(403, "You can only change events that you created");
  }
  return event;
}

router.patch("/:id", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.email);
  const data = eventUpdateSchema.parse(req.body);

  if (data.capacity != null && data.capacity < event.participantsCount) {
    throw new HttpError(400, `Capacity cannot be less than the ${event.participantsCount} people already joined`);
  }

  const { events } = await collections();
  const updated = await events.findOneAndUpdate(
    { _id: event._id },
    { $set: { ...data, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  res.json(updated);
});

router.delete("/:id", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.email);
  const { events, participants } = await collections();
  await events.deleteOne({ _id: event._id });
  await participants.deleteMany({ eventId: event._id });
  res.json({ message: "Event deleted" });
});

export default router;
