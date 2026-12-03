import { randomBytes } from "node:crypto";
import { Router } from "express";
import { jwtVerify, SignJWT } from "jose";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import type { EventDoc } from "../types.js";
import { reportSchema, toObjectId } from "../validation.js";
import { findOwnEvent } from "./events.js";

const router = Router();
const HOUR = 60 * 60 * 1000;
const TOKEN_SECONDS = 60;

function checkInSecret() {
  const secret = process.env.CHECKIN_SECRET;
  if (!secret) throw new Error("CHECKIN_SECRET is not set");
  return new TextEncoder().encode(secret);
}

function checkInOpen(event: EventDoc) {
  const start = event.eventDate.getTime();
  const now = Date.now();
  return now >= start - 2 * HOUR && now <= start + (event.durationHours + 3) * HOUR;
}

function newCertificateCode() {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return `UTH-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8)}`;
}

async function markAttended(eventId: EventDoc["_id"], participantFilter: object, attended: boolean) {
  const { events, participants } = await collections();
  const participant = await participants.findOneAndUpdate(
    { eventId, status: "going", attended: !attended, ...participantFilter },
    attended
      ? { $set: { attended: true, checkedInAt: new Date(), certificateCode: newCertificateCode() } }
      : { $set: { attended: false, checkedInAt: null, certificateCode: null } },
    { returnDocument: "after" },
  );
  if (participant) {
    await events.updateOne({ _id: eventId }, { $inc: { "counts.attended": attended ? 1 : -1 } });
  }
  return participant;
}

router.get("/events/:id/check-in-token", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  if (!checkInOpen(event)) {
    throw new HttpError(400, "Check-in opens 2 hours before the event and closes 3 hours after it ends");
  }

  const token = await new SignJWT({ eid: event._id!.toString() })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_SECONDS}s`)
    .sign(checkInSecret());

  res.json({ token, expiresIn: TOKEN_SECONDS, attended: event.counts.attended, going: event.counts.going });
});

router.post("/events/:id/check-in", verifyToken, async (req, res) => {
  const eventId = toObjectId(String(req.params.id));
  const token = typeof req.body?.token === "string" ? req.body.token : "";

  try {
    const { payload } = await jwtVerify(token, checkInSecret());
    if (payload.eid !== eventId.toString()) throw new Error("Wrong event");
  } catch {
    throw new HttpError(400, "This check-in code has expired. Please scan the QR code on the organiser's screen again");
  }

  const { events, participants } = await collections();
  const event = await events.findOne({ _id: eventId }, { projection: { "organizer.id": 1 } });
  if (!event) throw new HttpError(404, "Event not found");
  if (event.organizer.id === req.user!.id) {
    res.json({ organiser: true, message: "You're the organiser of this event" });
    return;
  }

  const participant = await participants.findOne({ eventId, "user.id": req.user!.id });
  if (!participant || participant.status !== "going") {
    const reasons: Record<string, string> = {
      waitlisted: "You are on the waitlist for this event, so you do not have a spot to check in with yet",
      cancelled: "You left this event, so you no longer have a spot to check in with",
      released: "Your spot was released because it was not confirmed in time, so you cannot check in",
    };
    throw new HttpError(
      403,
      participant
        ? reasons[participant.status] ?? "You do not have a spot at this event"
        : "You have not joined this event. Only volunteers who joined it can check in",
    );
  }
  if (participant.attended) {
    res.json({ message: "You are already checked in", certificateCode: participant.certificateCode });
    return;
  }

  const updated = await markAttended(eventId, { _id: participant._id }, true);
  res.json({ message: "You are checked in. Thank you for showing up!", certificateCode: updated?.certificateCode });
});

router.get("/events/:id/attendees", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  const { participants } = await collections();
  const list = await participants
    .find({ eventId: event._id }, { projection: { eventId: 0 } })
    .sort({ status: 1, joinedAt: 1 })
    .toArray();

  const started = event.eventDate.getTime() <= Date.now();
  const going = list.filter((p) => p.status === "going").length;
  const attended = list.filter((p) => p.attended).length;

  res.json({
    event: { _id: event._id, title: event.title, eventDate: event.eventDate, durationHours: event.durationHours, capacity: event.capacity },
    summary: {
      going,
      waitlisted: list.filter((p) => p.status === "waitlisted").length,
      cancelled: list.filter((p) => p.status === "cancelled" || p.status === "released").length,
      attended,
      noShowRate: started && going > 0 ? Math.round(((going - attended) / going) * 100) : null,
    },
    attendees: list,
  });
});

router.patch("/events/:id/attendees/:participantId", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  if (event.eventDate.getTime() - 2 * HOUR > Date.now()) {
    throw new HttpError(400, "You can mark attendance once the event is about to start");
  }

  const attended = req.body?.attended === true;
  const participantId = toObjectId(String(req.params.participantId), "Volunteer");
  const updated = await markAttended(event._id, { _id: participantId }, attended);
  if (!updated) throw new HttpError(400, "No change: check the volunteer's current status");

  res.json({ message: attended ? "Marked as present" : "Marked as absent" });
});

router.put("/events/:id/report", verifyToken, async (req, res) => {
  const event = await findOwnEvent(String(req.params.id), req.user!.id);
  if (event.eventDate.getTime() > Date.now()) {
    throw new HttpError(400, "You can post the impact report after the event starts");
  }

  const data = reportSchema.parse(req.body);
  const { events } = await collections();
  const report = { ...data, volunteersPresent: event.counts.attended, submittedAt: new Date() };
  await events.updateOne({ _id: event._id }, { $set: { report, updatedAt: new Date() } });
  res.json({ message: "Impact report published", report });
});

export default router;
