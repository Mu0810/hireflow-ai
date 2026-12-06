import { UserRole } from "@prisma/client";
import { prisma } from "../config/db";
import { hashPassword, verifyPassword } from "../utils/password";
import { sendEmail } from "../utils/email";
import { verificationEmailHtml, passwordResetEmailHtml } from "../templates/emails";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../utils/tokens";
import { RegisterInput, LoginInput } from "@hireflow/shared";
import { env } from "../config/env";
import { ConflictError, ForbiddenError, UnauthorizedError } from "../utils/errors";

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function registerUser(input: RegisterInput) {
  if (!env.PUBLIC_REGISTRATION_ENABLED) {
    throw new ForbiddenError("Public registration is disabled");
  }

  const existing = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existing) {
    throw new ConflictError("Email already registered");
  }

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      role: UserRole.CANDIDATE,
      passwordHash,
    },
  });

  const verificationToken = await prisma.verificationToken.create({
    data: {
      email: user.email,
      expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
    },
  });

  if (env.NODE_ENV === "production") {
    await sendEmail({
      to: user.email,
      subject: "Verify your HireFlow AI account",
      html: verificationEmailHtml(verificationToken.token),
    });
  } else if (env.NODE_ENV === "development") {
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
    await prisma.verificationToken.delete({
      where: { token: verificationToken.token },
    });
  }

  return { userId: user.id, email: user.email };
}

export async function verifyEmail(token: string) {
  const record = await prisma.verificationToken.findUnique({
    where: { token },
  });

  if (!record || record.expiresAt < new Date()) {
    throw new UnauthorizedError("Invalid or expired token");
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { email: record.email },
      data: { emailVerified: true },
    }),
    prisma.verificationToken.delete({
      where: { token },
    }),
  ]);

  return { success: true };
}

export async function loginUser(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user || !user.passwordHash) {
    throw new UnauthorizedError("Invalid credentials");
  }

  if (!user.emailVerified) {
    throw new UnauthorizedError("Please verify your email before logging in");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError("Invalid credentials");
  }

  const tokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  const accessToken = generateAccessToken(tokenPayload);
  const refreshToken = generateRefreshToken(tokenPayload);

  await prisma.session.create({
    data: {
      userId: user.id,
      refreshToken,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      avatarUrl: user.avatarUrl,
      emailVerified: user.emailVerified,
    },
    accessToken,
    refreshToken,
  };
}

export async function refreshAccessToken(refreshToken: string) {
  const session = await prisma.session.findUnique({
    where: { refreshToken },
    include: { user: true },
  });

  if (!session || session.expiresAt < new Date()) {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }

  const payload = verifyRefreshToken(refreshToken);
  if (payload.userId !== session.userId || !session.user.emailVerified) {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }

  const accessToken = generateAccessToken({
    userId: session.user.id,
    email: session.user.email,
    role: session.user.role,
  });

  return { accessToken };
}

export async function logoutUser(refreshToken: string) {
  // Logout is idempotent. A repeated request or an already-expired session
  // should still leave the browser logged out instead of surfacing a 500.
  await prisma.session.deleteMany({
    where: { refreshToken },
  });
  return { success: true };
}

export async function forgotPassword(email: string) {
  // Preserve the same response shape when reset delivery is unavailable, but do
  // not create a token that can only leak into server logs.
  if (!env.PASSWORD_RESET_ENABLED) {
    return { success: true };
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    return { success: true };
  }

  const existing = await prisma.passwordReset.findFirst({
    where: { email },
  });

  if (existing) {
    await prisma.passwordReset.delete({ where: { id: existing.id } });
  }

  const resetToken = await prisma.passwordReset.create({
    data: {
      email,
      expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
    },
  });

  await sendEmail({
    to: email,
    subject: "Reset your HireFlow AI password",
    html: passwordResetEmailHtml(resetToken.token),
  });

  return { success: true };
}

export async function resetPassword(token: string, password: string) {
  const record = await prisma.passwordReset.findUnique({
    where: { token },
  });

  if (!record || record.expiresAt < new Date()) {
    throw new UnauthorizedError("Invalid or expired token");
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction([
    prisma.user.update({
      where: { email: record.email },
      data: { passwordHash },
    }),
    prisma.passwordReset.delete({ where: { token } }),
    // Password changes revoke every refresh session for the account.
    prisma.session.deleteMany({ where: { user: { email: record.email } } }),
  ]);

  return { success: true };
}
