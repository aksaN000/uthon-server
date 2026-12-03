import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { clientUrl } from "../config.js";
import type { UserInfo } from "../types.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserInfo;
    }
  }
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL("/api/auth/jwks", clientUrl()));
  }
  return jwks;
}

export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Please log in to continue" });
    return;
  }

  try {
    const issuer = clientUrl();
    const { payload } = await jwtVerify(header.slice(7), getJwks(), { issuer, audience: issuer });

    if (typeof payload.email !== "string" || typeof payload.sub !== "string") {
      throw new Error("Token is missing user details");
    }

    req.user = {
      id: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : payload.email,
      image: typeof payload.image === "string" ? payload.image : null,
    };
    next();
  } catch {
    res.status(401).json({ message: "Your session has expired, please log in again" });
  }
}
