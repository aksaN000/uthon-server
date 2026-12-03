import { ObjectId } from "mongodb";
import { z } from "zod";
import { HttpError } from "./middleware/errors.js";
import { EVENT_TYPES } from "./types.js";

const futureDate = z.coerce
  .date({ message: "Please choose a valid event date" })
  .refine((date) => date.getTime() > Date.now(), "Event date must be in the future");

export const eventSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(100, "Title is too long"),
  description: z
    .string()
    .trim()
    .min(30, "Description must be at least 30 characters")
    .max(2000, "Description is too long"),
  type: z.enum(EVENT_TYPES, { message: "Please choose an event type" }),
  thumbnail: z.url({ message: "Thumbnail must be a valid image URL" }),
  location: z.object({
    area: z.string().trim().min(2, "Please enter the area").max(80),
    city: z.string().trim().min(2, "Please enter the city").max(50),
  }),
  eventDate: futureDate,
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(10000, "Capacity is too large")
    .nullish(),
});

export const eventUpdateSchema = eventSchema.partial();

export const listQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  type: z.enum(EVENT_TYPES).optional(),
  city: z.string().trim().max(50).optional(),
  sort: z.enum(["soonest", "latest", "newest"]).default("soonest"),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export function toObjectId(id: string) {
  if (!ObjectId.isValid(id)) throw new HttpError(404, "Event not found");
  return new ObjectId(id);
}

export function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
