import { Router } from "express";
import { collections } from "../db.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import type { EventDoc } from "../types.js";
import { PUBLIC_EVENT } from "./events.js";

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

const BADGES = [
  { id: "first-event", label: "First event", test: (s: ImpactStats) => s.eventsAttended >= 1 },
  { id: "five-events", label: "5 events", test: (s: ImpactStats) => s.eventsAttended >= 5 },
  { id: "ten-hours", label: "10 verified hours", test: (s: ImpactStats) => s.verifiedHours >= 10 },
  { id: "twenty-five-hours", label: "25 verified hours", test: (s: ImpactStats) => s.verifiedHours >= 25 },
  { id: "three-causes", label: "3 different causes", test: (s: ImpactStats) => Object.keys(s.hoursByType).length >= 3 },
];

type ImpactStats = { eventsAttended: number; verifiedHours: number; hoursByType: Record<string, number> };

router.get("/me/impact", verifyToken, async (req, res) => {
  const { participants } = await collections();
  const attended = await participants
    .aggregate<{ certificateCode: string; checkedInAt: Date; event: EventDoc }>([
      { $match: { "user.id": req.user!.id, attended: true } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
      { $sort: { "event.eventDate": -1 } },
    ])
    .toArray();

  const stats: ImpactStats = { eventsAttended: attended.length, verifiedHours: 0, hoursByType: {} };
  for (const item of attended) {
    stats.verifiedHours += item.event.durationHours;
    const cause = item.event.type === "Other" && item.event.customType ? item.event.customType : item.event.type;
    stats.hoursByType[cause] = (stats.hoursByType[cause] ?? 0) + item.event.durationHours;
  }

  res.json({
    ...stats,
    districts: [...new Set(attended.map((a) => a.event.location.district))],
    badges: BADGES.map(({ id, label, test }) => ({ id, label, earned: test(stats) })),
    certificates: attended.map((a) => ({
      code: a.certificateCode,
      eventId: a.event._id,
      title: a.event.title,
      type: a.event.type,
      customType: a.event.customType ?? null,
      district: a.event.location.district,
      eventDate: a.event.eventDate,
      hours: a.event.durationHours,
    })),
  });
});

router.get("/certificates/:code", async (req, res) => {
  const { participants } = await collections();
  const [found] = await participants
    .aggregate<{ user: { name: string }; checkedInAt: Date; certificateCode: string; event: EventDoc }>([
      { $match: { certificateCode: String(req.params.code).toUpperCase(), attended: true } },
      { $lookup: { from: "events", localField: "eventId", foreignField: "_id", as: "event" } },
      { $unwind: "$event" },
    ])
    .toArray();
  if (!found) throw new HttpError(404, "No certificate matches this code");

  res.json({
    code: found.certificateCode,
    volunteer: found.user.name,
    checkedInAt: found.checkedInAt,
    event: {
      id: found.event._id,
      title: found.event.title,
      type: found.event.type,
      customType: found.event.customType ?? null,
      eventDate: found.event.eventDate,
      hours: found.event.durationHours,
      district: found.event.location.district,
      area: found.event.location.area,
      organizer: found.event.organizer.name,
      organizerId: found.event.organizer.id,
    },
  });
});

export default router;
