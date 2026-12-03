import { Router } from "express";
import type { Filter } from "mongodb";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { newCertificateCode } from "../services/certificates.js";
import type { EventDoc } from "../types.js";
import { ended, PUBLIC_EVENT } from "./events.js";

const router = Router();

router.get("/stats", async (_req, res) => {
  const { events, participants } = await collections();
  const [totalEvents, upcomingEvents, volunteers, districts, hours] = await Promise.all([
    events.countDocuments(),
    events.countDocuments({ eventDate: { $gte: new Date() } }),
    participants.distinct("user.id", { status: { $in: ["going", "released"] } }),
    events.distinct("location.district"),
    participants
      .aggregate<{ total: number }>([
        { $match: { attended: true } },
        { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
        { $unwind: "$event" },
        { $group: { _id: null, total: { $sum: "$event.durationHours" } } },
      ])
      .toArray(),
  ]);

  res.json({
    totalEvents,
    upcomingEvents,
    volunteers: volunteers.length,
    districtsReached: districts.length,
    verifiedHours: hours[0]?.total ?? 0,
  });
});

router.get("/organizers/:id", async (req, res) => {
  const { events } = await collections();
  const list = await events
    .find({ "organizer.id": String(req.params.id) }, { projection: PUBLIC_EVENT })
    .sort({ eventDate: -1 })
    .toArray();
  if (list.length === 0) throw new HttpError(404, "Organiser not found");

  const now = Date.now();
  const past = list.filter((e) => e.eventDate.getTime() + e.durationHours * 3600e3 <= now);
  const going = past.reduce((sum, e) => sum + e.counts.going, 0);
  const attended = past.reduce((sum, e) => sum + e.counts.attended, 0);
  const firstEvent = list.reduce((min, e) => (e.createdAt < min ? e.createdAt : min), list[0].createdAt);

  res.json({
    organizer: list[0].organizer,
    memberSince: firstEvent,
    stats: {
      eventsHeld: past.length,
      upcoming: list.length - past.length,
      volunteersHosted: attended,
      attendanceRate: going > 0 ? Math.round((attended / going) * 100) : null,
      reportRate: past.length > 0 ? Math.round((past.filter((e) => e.report).length / past.length) * 100) : null,
      districts: [...new Set(list.map((e) => e.location.district))],
    },
    events: list,
  });
});

type ImpactStats = { eventsAttended: number; eventsOrganised: number; verifiedHours: number; hoursByType: Record<string, number> };

const BADGES = [
  { id: "first-event", label: "First event", test: (s: ImpactStats) => s.eventsAttended + s.eventsOrganised >= 1 },
  { id: "five-events", label: "5 events", test: (s: ImpactStats) => s.eventsAttended + s.eventsOrganised >= 5 },
  { id: "ten-hours", label: "10 verified hours", test: (s: ImpactStats) => s.verifiedHours >= 10 },
  { id: "twenty-five-hours", label: "25 verified hours", test: (s: ImpactStats) => s.verifiedHours >= 25 },
  { id: "three-causes", label: "3 different causes", test: (s: ImpactStats) => Object.keys(s.hoursByType).length >= 3 },
];

type Role = "volunteer" | "organiser";

function organisedAndProven(): Filter<EventDoc> {
  return { ...ended(), "counts.attended": { $gte: 1 } };
}

const causeOf = (event: EventDoc) => (event.type === "Other" && event.customType ? event.customType : event.type);

async function organiserCertificates(userId: string) {
  const { events } = await collections();
  const organised = await events.find({ "organizer.id": userId, ...organisedAndProven() }).sort({ eventDate: -1 }).toArray();
  for (const event of organised) {
    if (event.organizerCertificate) continue;
    const code = newCertificateCode();
    const result = await events.updateOne({ _id: event._id, organizerCertificate: null }, { $set: { organizerCertificate: code } });
    event.organizerCertificate = result.modifiedCount === 1 ? code : (await events.findOne({ _id: event._id }))?.organizerCertificate;
  }
  return organised.filter((event) => event.organizerCertificate);
}

router.get("/me/impact", verifyToken, async (req, res) => {
  const { participants } = await collections();
  const attended = await participants
    .aggregate<{ certificateCode: string; checkedInAt: Date; event: EventDoc }>([
      { $match: { "user.id": req.user!.id, attended: true } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
    ])
    .toArray();
  const organised = await organiserCertificates(req.user!.id);

  const services: { role: Role; code: string; event: EventDoc }[] = [
    ...attended.map((a) => ({ role: "volunteer" as const, code: a.certificateCode, event: a.event })),
    ...organised.map((event) => ({ role: "organiser" as const, code: event.organizerCertificate!, event })),
  ].sort((a, b) => b.event.eventDate.getTime() - a.event.eventDate.getTime());

  const stats: ImpactStats = { eventsAttended: attended.length, eventsOrganised: organised.length, verifiedHours: 0, hoursByType: {} };
  for (const { event } of services) {
    stats.verifiedHours += event.durationHours;
    stats.hoursByType[causeOf(event)] = (stats.hoursByType[causeOf(event)] ?? 0) + event.durationHours;
  }

  res.json({
    ...stats,
    districts: [...new Set(services.map((s) => s.event.location.district))],
    badges: BADGES.map(({ id, label, test }) => ({ id, label, earned: test(stats) })),
    certificates: services.map(({ role, code, event }) => ({
      code,
      role,
      eventId: event._id,
      title: event.title,
      type: event.type,
      customType: event.customType ?? null,
      district: event.location.district,
      eventDate: event.eventDate,
      hours: event.durationHours,
    })),
  });
});

function certificateEvent(event: EventDoc) {
  return {
    id: event._id,
    title: event.title,
    type: event.type,
    customType: event.customType ?? null,
    eventDate: event.eventDate,
    hours: event.durationHours,
    district: event.location.district,
    area: event.location.area,
    organizer: event.organizer.name,
    organizerId: event.organizer.id,
  };
}

router.get("/certificates/:code", async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  const { events, participants } = await collections();
  const [found] = await participants
    .aggregate<{ user: { name: string }; checkedInAt: Date; certificateCode: string; event: EventDoc }>([
      { $match: { certificateCode: code, attended: true } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
    ])
    .toArray();

  if (found) {
    res.json({
      code: found.certificateCode,
      role: "volunteer",
      volunteer: found.user.name,
      checkedInAt: found.checkedInAt,
      volunteersCheckedIn: null,
      event: certificateEvent(found.event),
    });
    return;
  }

  const organised = await events.findOne({ organizerCertificate: code, ...organisedAndProven() });
  if (!organised) throw new HttpError(404, "No certificate matches this code");
  res.json({
    code,
    role: "organiser",
    volunteer: organised.organizer.name,
    checkedInAt: null,
    volunteersCheckedIn: organised.counts.attended,
    event: certificateEvent(organised),
  });
});

export default router;
