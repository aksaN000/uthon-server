import { Router } from "express";
import { MongoServerError } from "mongodb";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { toObjectId } from "../validation.js";

const router = Router();

router.get("/events/:id/join", verifyToken, async (req, res) => {
  const { participants } = await collections();
  const found = await participants.findOne({
    eventId: toObjectId(String(req.params.id)),
    "user.email": req.user!.email,
  });
  res.json({ joined: Boolean(found) });
});

router.post("/events/:id/join", verifyToken, async (req, res) => {
  const user = req.user!;
  const eventId = toObjectId(String(req.params.id));
  const { events, participants } = await collections();

  const event = await events.findOne({ _id: eventId });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.eventDate.getTime() <= Date.now()) throw new HttpError(400, "This event has already taken place");
  if (event.organizer.email === user.email) throw new HttpError(400, "You are the organiser of this event");

  try {
    await participants.insertOne({ eventId, user, joinedAt: new Date() });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new HttpError(409, "You have already joined this event");
    }
    throw error;
  }

  const seatTaken = await events.updateOne(
    {
      _id: eventId,
      $or: [{ capacity: null }, { $expr: { $lt: ["$participantsCount", "$capacity"] } }],
    },
    { $inc: { participantsCount: 1 } },
  );

  if (seatTaken.modifiedCount === 0) {
    await participants.deleteOne({ eventId, "user.email": user.email });
    throw new HttpError(400, "Sorry, this event is already full");
  }

  res.status(201).json({ message: "You have joined the event" });
});

router.delete("/events/:id/join", verifyToken, async (req, res) => {
  const eventId = toObjectId(String(req.params.id));
  const { events, participants } = await collections();

  const removed = await participants.deleteOne({ eventId, "user.email": req.user!.email });
  if (removed.deletedCount === 0) throw new HttpError(404, "You have not joined this event");

  await events.updateOne({ _id: eventId, participantsCount: { $gt: 0 } }, { $inc: { participantsCount: -1 } });
  res.json({ message: "You have left the event" });
});

router.get("/joined", verifyToken, async (req, res) => {
  const { participants } = await collections();
  const joined = await participants
    .aggregate([
      { $match: { "user.email": req.user!.email } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
      { $sort: { "event.eventDate": 1 } },
      { $replaceRoot: { newRoot: { $mergeObjects: ["$event", { joinedAt: "$joinedAt" }] } } },
    ])
    .toArray();
  res.json(joined);
});

export default router;
