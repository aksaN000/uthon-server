import { Router } from "express";
import { MongoServerError } from "mongodb";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { confirmWindow, promoteWaitlist, releaseUnconfirmed, takeSeat } from "../services/seats.js";
import { joinSchema, toObjectId } from "../validation.js";

const router = Router();

async function loadUpcomingEvent(id: string) {
  const { events } = await collections();
  const event = await events.findOne({ _id: toObjectId(id) });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.eventDate.getTime() <= Date.now()) throw new HttpError(400, "This event has already started");
  await releaseUnconfirmed(event);
  return event;
}

router.post("/events/:id/join", verifyToken, async (req, res) => {
  const user = req.user!;
  const plan = joinSchema.parse(req.body);
  const event = await loadUpcomingEvent(String(req.params.id));
  if (event.organizer.id === user.id) throw new HttpError(400, "You are the organiser of this event");

  const { events, participants } = await collections();
  const existing = await participants.findOne({ eventId: event._id, "user.id": user.id });
  if (existing && (existing.status === "going" || existing.status === "waitlisted")) {
    throw new HttpError(409, "You have already joined this event");
  }

  const gotSeat = await takeSeat(event._id!);
  const now = new Date();
  const status = gotSeat ? "going" : "waitlisted";
  const fields = { status, plan, statusAt: now, confirmedAt: null, joinedAt: now, user } as const;

  try {
    if (existing) {
      await participants.updateOne({ _id: existing._id }, { $set: fields });
    } else {
      await participants.insertOne({
        eventId: event._id!,
        ...fields,
        checkedInAt: null,
        attended: false,
        certificateCode: null,
      });
    }
  } catch (error) {
    if (gotSeat) await events.updateOne({ _id: event._id }, { $inc: { "counts.going": -1 } });
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new HttpError(409, "You have already joined this event");
    }
    throw error;
  }

  if (!gotSeat) await events.updateOne({ _id: event._id }, { $inc: { "counts.waitlisted": 1 } });

  res.status(201).json({
    status,
    message: gotSeat ? "You are going! See you there." : "The event is full, so you are on the waitlist",
  });
});

router.delete("/events/:id/join", verifyToken, async (req, res) => {
  const eventId = toObjectId(String(req.params.id));
  const { events, participants } = await collections();
  const event = await events.findOne({ _id: eventId }, { projection: { eventDate: 1 } });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.eventDate.getTime() <= Date.now()) {
    throw new HttpError(400, "This event has already started, so you can no longer leave it");
  }

  const previous = await participants.findOneAndUpdate(
    { eventId, "user.id": req.user!.id, status: { $in: ["going", "waitlisted"] } },
    { $set: { status: "cancelled", statusAt: new Date() } },
  );
  if (!previous) throw new HttpError(404, "You are not on this event's list");

  if (previous.status === "going") {
    await events.updateOne({ _id: eventId }, { $inc: { "counts.going": -1 } });
    await promoteWaitlist(eventId);
  } else {
    await events.updateOne({ _id: eventId }, { $inc: { "counts.waitlisted": -1 } });
  }

  res.json({ message: "You have left the event and your spot went to the next person" });
});

router.post("/events/:id/confirm", verifyToken, async (req, res) => {
  const event = await loadUpcomingEvent(String(req.params.id));
  const { opensAt } = confirmWindow(event);
  if (Date.now() < opensAt.getTime()) {
    throw new HttpError(400, "You can confirm from 48 hours before the event");
  }

  const { participants } = await collections();
  const result = await participants.updateOne(
    { eventId: event._id, "user.id": req.user!.id, status: "going" },
    { $set: { confirmedAt: new Date() } },
  );
  if (result.matchedCount === 0) throw new HttpError(404, "You do not have a confirmed spot at this event");

  res.json({ message: "Thanks for confirming. See you there!" });
});

router.get("/joined", verifyToken, async (req, res) => {
  const { events, participants } = await collections();
  const mine = await participants
    .find({ "user.id": req.user!.id, status: { $ne: "cancelled" } })
    .project<{ eventId: import("mongodb").ObjectId }>({ eventId: 1 })
    .toArray();

  const upcoming = await events
    .find({ _id: { $in: mine.map((m) => m.eventId) }, eventDate: { $gte: new Date() } })
    .toArray();
  await Promise.all(upcoming.map((event) => releaseUnconfirmed(event)));

  const joined = await participants
    .aggregate([
      { $match: { "user.id": req.user!.id, status: { $ne: "cancelled" } } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
      { $sort: { "event.eventDate": 1 } },
      {
        $project: {
          _id: 1,
          status: 1,
          plan: 1,
          confirmedAt: 1,
          attended: 1,
          certificateCode: 1,
          joinedAt: 1,
          event: {
            _id: 1,
            title: 1,
            type: 1,
            customType: 1,
            thumbnail: 1,
            location: 1,
            eventDate: 1,
            durationHours: 1,
            capacity: 1,
            itemsToBring: 1,
            counts: 1,
            organizer: { id: 1, name: 1, image: 1 },
          },
        },
      },
    ])
    .toArray();

  res.json(
    joined.map((item) => {
      const showMeetingPoint = item.status === "going";
      const { meetingPoint, ...location } = item.event.location;
      return { ...item, event: { ...item.event, location: showMeetingPoint ? { ...location, meetingPoint } : location } };
    }),
  );
});

export default router;
