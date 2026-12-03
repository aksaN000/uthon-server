import { ObjectId } from "mongodb";
import { z } from "zod";
import { DISTRICTS, DIVISIONS } from "./data/districts.js";
import { HttpError } from "./middleware/errors.js";
import { EVENT_TYPES, TRAVEL_MODES } from "./types.js";

const futureDate = z.coerce
  .date({ message: "Please choose a valid event date" })
  .refine((date) => date.getTime() > Date.now(), "Event date must be in the future");

const locationSchema = z
  .object({
    division: z.enum(DIVISIONS, { message: "Please choose a division" }),
    district: z.string({ message: "Please choose a district" }),
    area: z.string().trim().min(2, "Please enter the area").max(80, "Area name is too long"),
    meetingPoint: z.string().trim().max(200, "Meeting point is too long").default(""),
    lat: z.coerce.number().min(20.5, "Pin must be inside Bangladesh").max(26.7, "Pin must be inside Bangladesh"),
    lng: z.coerce.number().min(88, "Pin must be inside Bangladesh").max(92.7, "Pin must be inside Bangladesh"),
  })
  .refine(
    (loc) => DISTRICTS.some((d) => d.name === loc.district && d.division === loc.division),
    { message: "District does not belong to the chosen division", path: ["district"] },
  );

export const eventSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(100, "Title is too long"),
  description: z
    .string()
    .trim()
    .min(30, "Description must be at least 30 characters")
    .max(2000, "Description is too long"),
  type: z.enum(EVENT_TYPES, { message: "Please choose an event type" }),
  customType: z.string().trim().max(40, "Event type name is too long").nullish(),
  thumbnail: z.url({ message: "Thumbnail must be a valid image URL" }),
  location: locationSchema,
  eventDate: futureDate,
  durationHours: z.coerce
    .number({ message: "Please enter the duration" })
    .min(0.5, "Duration must be at least 30 minutes")
    .max(12, "Duration cannot be more than 12 hours"),
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(5000, "Capacity is too large")
    .nullish(),
  itemsToBring: z.array(z.string().trim().min(1).max(60)).max(10, "Add at most 10 items").optional(),
});

export const eventUpdateSchema = eventSchema.partial();

export const listQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  type: z.enum(EVENT_TYPES).optional(),
  division: z.enum(DIVISIONS).optional(),
  district: z.string().trim().max(50).optional(),
  sort: z.enum(["soonest", "latest", "newest"]).default("soonest"),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const subscribeSchema = z.object({
  email: z
    .string({ message: "Please enter your email address" })
    .trim()
    .toLowerCase()
    .max(254, "That email address is too long")
    .pipe(z.email({ message: "Please enter a valid email address" })),
  district: z
    .string()
    .nullish()
    .refine((name) => !name || DISTRICTS.some((d) => d.name === name), "Please choose a district from the list"),
});

export const pastQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  type: z.enum(EVENT_TYPES).optional(),
  division: z.enum(DIVISIONS).optional(),
  sort: z.enum(["recent", "oldest"]).default("recent"),
  limit: z.coerce.number().int().min(1).max(120).default(24),
});

export const joinSchema = z.object({
  travel: z.enum(TRAVEL_MODES, { message: "Tell us how you will get there" }),
  leaveAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Tell us what time you will leave"),
});

export const reportSchema = z
  .object({
    itemsDistributed: z
      .array(z.object({ item: z.string().trim().min(1).max(60), quantity: z.coerce.number().int().min(0).max(1000000) }))
      .max(20),
    peopleReached: z.coerce.number().int().min(0, "People reached cannot be negative").max(1000000),
    notes: z.string().trim().max(2000).default(""),
    photos: z.array(z.url({ message: "Photo links must be valid URLs" })).max(6).default([]),
    photoConsent: z.boolean().default(false),
  })
  .refine((report) => report.photos.length === 0 || report.photoConsent, {
    message: "Please confirm you have consent for the photos (faces blurred or permission given)",
    path: ["photoConsent"],
  });

export function toObjectId(id: string, what = "Event") {
  if (!ObjectId.isValid(id)) throw new HttpError(404, `${what} not found`);
  return new ObjectId(id);
}

export function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function resolveCustomType(type: string, customType: string | null | undefined) {
  if (type !== "Other") return null;
  const name = customType?.trim() ?? "";
  if (name.length < 3) throw new HttpError(400, "Please name the type of event (at least 3 characters)");
  return name;
}
