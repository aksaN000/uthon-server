import { Router } from "express";
import { type Filter, ObjectId } from "mongodb";
import { z } from "zod";
import { DISTRICTS } from "../data/districts.js";
import { collections } from "../db.js";
import type { EventDoc } from "../types.js";
import { EVENT_TYPES } from "../types.js";
import { escapeRegex } from "../validation.js";
import { PUBLIC_EVENT } from "./events.js";

const router = Router();
const DAY = 24 * 60 * 60 * 1000;
const NEARBY_METERS = 5000;
const NEARBY_DAYS = 7;

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

async function upcomingCountsByDistrict(type?: string, until?: Date, customType?: string) {
  const { events } = await collections();
  const match: Filter<EventDoc> = { eventDate: { $gte: new Date(), ...(until ? { $lte: until } : {}) } };
  if (type) match.type = type as EventDoc["type"];
  if (type === "Other" && customType) match.customType = { $regex: `^${escapeRegex(customType)}$`, $options: "i" };

  const rows = await events
    .aggregate<{ _id: { district: string; type: string }; count: number }>([
      { $match: match },
      { $group: { _id: { district: "$location.district", type: "$type" }, count: { $sum: 1 } } },
    ])
    .toArray();

  const byDistrict = new Map<string, { count: number; byType: Record<string, number> }>();
  for (const row of rows) {
    const entry = byDistrict.get(row._id.district) ?? { count: 0, byType: {} };
    entry.count += row.count;
    entry.byType[row._id.type] = row.count;
    byDistrict.set(row._id.district, entry);
  }
  return byDistrict;
}

const nearbyQuery = z.object({
  lat: z.coerce.number().min(20).max(27),
  lng: z.coerce.number().min(87).max(93),
  type: z.enum(EVENT_TYPES),
  customType: z.string().trim().max(40).optional(),
  date: z.coerce.date(),
  exclude: z.string().optional(),
});

router.get("/events/nearby", async (req, res) => {
  const query = nearbyQuery.parse(req.query);
  const { events } = await collections();
  const from = new Date(Math.max(Date.now(), query.date.getTime() - NEARBY_DAYS * DAY));
  const to = new Date(query.date.getTime() + NEARBY_DAYS * DAY);

  const filter: Filter<EventDoc> = { type: query.type, eventDate: { $gte: from, $lte: to } };
  if (query.type === "Other" && query.customType) {
    filter.customType = { $regex: `^${escapeRegex(query.customType)}$`, $options: "i" };
  }
  if (query.exclude && /^[a-f\d]{24}$/i.test(query.exclude)) {
    filter._id = { $ne: new ObjectId(query.exclude) };
  }

  const nearby = await events
    .aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: [query.lng, query.lat] },
          distanceField: "distanceMeters",
          maxDistance: NEARBY_METERS,
          query: filter,
          spherical: true,
        },
      },
      { $project: { ...PUBLIC_EVENT, description: 0 } },
      { $limit: 5 },
    ])
    .toArray();

  const counts = await upcomingCountsByDistrict(query.type, undefined, query.customType);
  const suggestions = DISTRICTS.filter((d) => !counts.has(d.name))
    .map((d) => ({ ...d, distanceKm: Math.round(distanceKm(query.lat, query.lng, d.lat, d.lng)) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 3);

  res.json({ radiusKm: NEARBY_METERS / 1000, days: NEARBY_DAYS, nearby, suggestions });
});

const coverageQuery = z.object({
  type: z.enum(EVENT_TYPES).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
});

router.get("/coverage", async (req, res) => {
  const query = coverageQuery.parse(req.query);
  const until = query.days ? new Date(Date.now() + query.days * DAY) : undefined;
  const counts = await upcomingCountsByDistrict(query.type, until);

  const districts = DISTRICTS.map((d) => ({
    ...d,
    count: counts.get(d.name)?.count ?? 0,
    byType: counts.get(d.name)?.byType ?? {},
  }));
  const covered = districts.filter((d) => d.count > 0);
  const total = covered.reduce((sum, d) => sum + d.count, 0);
  const top3 = [...covered].sort((a, b) => b.count - a.count).slice(0, 3);

  res.json({
    districts,
    summary: {
      totalEvents: total,
      districtsCovered: covered.length,
      districtsUncovered: districts.length - covered.length,
      top3Share: total ? Math.round((top3.reduce((s, d) => s + d.count, 0) / total) * 100) : 0,
      top3: top3.map((d) => ({ name: d.name, count: d.count })),
    },
  });
});

export default router;
