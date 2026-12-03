import { Router } from "express";
import type { Filter, Sort } from "mongodb";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { confirmWindow, promoteWaitlist, releaseUnconfirmed } from "../services/seats.js";
import type { EventDoc } from "../types.js";
import { escapeRegex, eventSchema, eventUpdateSchema, listQuerySchema, toObjectId } from "../validation.js";
import type { z } from "zod";

const router = Router();

const SORTS: Record<string, Sort> = {
  soonest: { eventDate: 1 },
  latest: { eventDate: -1 },
  newest: { createdAt: -1 },
};

export const PUBLIC_EVENT = { "location.meetingPoint": 0, "organizer.email": 0 } as const;

export function publicEvent(event: EventDoc) {
  const { meetingPoint: _meetingPoint, ...location } = event.location;
  const { email: _email, ...organizer } = event.organizer;
  return { ...event, location, organizer };
}

function buildLocation(location: z.infer<typeof eventSchema>["location"]): EventDoc["location"] {
  return {
    division: location.division,
    district: location.district,
    area: location.area,
    meetingPoint: location.meetingPoint,
    geo: { type: "Point", coordinates: [location.lng, location.lat] },
  };
}

router.get("/", async (req, res) => {
  const query = listQuerySchema.parse(req.query);
  const filter: Filter<EventDoc> = { eventDate: { $gte: new Date() } };

  if (query.type) filter.type = query.type;
  if (query.division) filter["location.division"] = query.division;
  if (query.district) filter["location.district"] = query.district;
  if (query.search) {
    const pattern = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$or = [{ title: pattern }, { "location.area": pattern }, { "location.district": pattern }];
  }

  const { events } = await collections();
  let cursor = events.find(filter, { projection: PUBLIC_EVENT }).sort(SORTS[query.sort]);
  if (query.limit) cursor = cursor.limit(query.limit);
  res.json(await cursor.toArray());
});

router.get("/upcoming", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 6, 1), 24);
  const { events } = await collections();
  const result = await events
    .find({ eventDate: { $gte: new Date() } }, { projection: PUBLIC_EVENT })
    .sort({ eventDate: 1 })
    .limit(limit)
    .toArray();
  res.json(result);
});

router.get("/mine", verifyToken, async (req, res) => {
  const { events } = await collections();
  const result = await events.find({ "organizer.id": req.user!.id }).sort({ eventDate: -1 }).toArray();
  res.json(result);
});

router.get("/:id", async (req, res) => {
  const { events } = await collections();
  const event = await events.findOne({ _id: toObjectId(String(req.params.id)) });
  if (!event) throw new HttpError(404, "Event not found");

  await releaseUnconfirmed(event);
  const fresh = (await events.findOne({ _id: event._id }))!;
  res.json(publicEvent(fresh));
});

router.get("/:id/me", verifyToken, async (req, res) => {
  const { events, participants } = await collections();
  const event = await events.findOne({ _id: toObjectId(String(req.params.id)) });
  if (!event) throw new HttpError(404, "Event not found");

  const isOrganizer = event.organizer.id === req.user!.id;
  const participant = await participants.findOne({ eventId: event._id, "user.id": req.user!.id });

  let waitlistPosition: number | null = null;
  if (participant?.status === "waitlisted") {
    waitlistPosition =
      (await participants.countDocuments({
        eventId: event._id,
        status: "waitlisted",
        joinedAt: { $lt: participant.joinedAt },
      })) + 1;
  }

  const canSeeMeetingPoint = isOrganizer || participant?.status === "going";

  res.json({
    isOrganizer,
    participant: participant ? { ...participant, waitlistPosition } : null,
    meetingPoint: canSeeMeetingPoint ? event.location.meetingPoint : null,
    confirmWindow: confirmWindow(event),
  });
});

router.post("/", verifyToken, async (req, res) => {
  const data = eventSchema.parse(req.body);
  const now = new Date();
  const doc: EventDoc = {
    ...data,
    location: buildLocation(data.location),
    capacity: data.capacity ?? null,
    organizer: req.user!,
    counts: { going: 0, waitlisted: 0, attended: 0 },
    report: null,
    createdAt: now,
    updatedAt: now,
  };

  const { events } = await collections();
  const result = await events.insertOne(doc);
  res.status(201).json({ ...doc, _id: result.insertedId });
});

export async function findOwnEvent(id: string, userId: string) {
  const { events } = await collections();
  const event = await events.findOne({ _id: toObjectId(id) });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.organizer.id !== userId) {
    throw new HttpError(403, "Only the organiser of this event can do that");
  }
  return event;
}

router.patch("/:id", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  const data = eventUpdateSchema.parse(req.body);

  if (data.capacity != null && data.capacity < event.counts.going) {
    throw new HttpError(400, `Capacity cannot be less than the ${event.counts.going} volunteers already going`);
  }

  const { location, ...rest } = data;
  const changes: Partial<EventDoc> = { ...rest, updatedAt: new Date() };
  if (location) changes.location = buildLocation(location);
  if (data.capacity === null) changes.capacity = null;

  const { events } = await collections();
  await events.updateOne({ _id: event._id }, { $set: changes });
  await promoteWaitlist(event._id!);
  res.json(await events.findOne({ _id: event._id }));
});

router.delete("/:id", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  const { events, participants } = await collections();
  await events.deleteOne({ _id: event._id });
  await participants.deleteMany({ eventId: event._id });
  res.json({ message: "Event deleted" });
});

export default router;
