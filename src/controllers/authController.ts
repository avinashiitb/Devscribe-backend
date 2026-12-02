import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { AuthRequest } from "../middleware/auth.js";

const JWT_SECRET = process.env.JWT_SECRET || "devscribe_super_secret_jwt_key";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://shbmxwgscrgedivnsebe.supabase.co";
const SUPABASE_KEY =
  process.env.SUPABASE_KEY || "sb_publishable_QwLrYErysoYwAKV7zJ7ujQ_8OB9EcvA";

const supabaseExchangeSchema = z.object({
  accessToken: z.string().min(10),
});

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const signup = async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = signupSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid input",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { email, password, name } = parseResult.data;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
      },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        createdAt: true,
      },
    });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
      expiresIn: JWT_EXPIRES_IN,
    } as jwt.SignOptions);

    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: {
        user,
        token,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid input",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { email, password } = parseResult.data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
      return;
    }

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
      expiresIn: JWT_EXPIRES_IN,
    } as jwt.SignOptions);

    res.status(200).json({
      success: true,
      message: "Logged in successfully",
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          avatarUrl: user.avatarUrl,
        },
        token,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        createdAt: true,
      },
    });

    if (!user) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }

    res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Single Sign-On (SSO) exchange for Official DevScribe Cloud:
 * Verifies a Supabase access_token directly with Supabase Auth, upserts the
 * corresponding local User row, and returns a signed DevScribe Cloud JWT.
 */
export const supabaseExchange = async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = supabaseExchangeSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Valid Supabase accessToken is required.",
      });
      return;
    }

    const { accessToken } = parseResult.data;

    // 1. Validate the Supabase JWT directly against Supabase Auth
    const supaRes = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_KEY,
      },
    });

    if (!supaRes.ok) {
      res.status(401).json({
        success: false,
        message: "Invalid or expired Supabase session token.",
      });
      return;
    }

    const supaUser: any = await supaRes.json();
    const email: string | undefined = supaUser?.email;

    if (!email) {
      res.status(400).json({
        success: false,
        message: "Supabase account is missing an email address.",
      });
      return;
    }

    const meta = supaUser.user_metadata || {};
    const displayName =
      meta.full_name ||
      meta.name ||
      [meta.first_name || meta.given_name, meta.last_name || meta.family_name]
        .filter(Boolean)
        .join(" ") ||
      email.split("@")[0];
    const avatarUrl = meta.avatar_url || meta.picture || null;

    // 2. Upsert User in Cloud DB by email (preserves Supabase user ID on first create)
    let user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          name: displayName || user.name,
          avatarUrl: avatarUrl ?? user.avatarUrl,
        },
      });
    } else {
      // SSO accounts get an unguessable random password hash
      const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
      user = await prisma.user.create({
        data: {
          id: supaUser.id || undefined,
          email,
          name: displayName,
          avatarUrl,
          passwordHash: randomPasswordHash,
        },
      });
    }

    // 3. Issue standard DevScribe Cloud JWT (works for all REST + Socket.IO endpoints)
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
      expiresIn: JWT_EXPIRES_IN,
    } as jwt.SignOptions);

    res.status(200).json({
      success: true,
      message: "Cloud session established via Supabase SSO",
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          avatarUrl: user.avatarUrl,
        },
        token,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
