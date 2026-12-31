const { OAuth2Client } = require("google-auth-library");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const env = require("../../config/env");
const ApiError = require("../../utils/apiError");
const { findOrCreateUser } = require("../user/user.service");
const { getRedisClient, isRedisConnected } = require("../../config/redis.client");

const googleClient = new OAuth2Client();

const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60;
const REFRESH_TOKEN_PREFIX = "refresh_token:";

const createAccessToken = (user) => {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      type: "access",
    },
    env.jwtSecret,
    {
      expiresIn: env.jwtExpiresIn,
    }
  );
};

const createRefreshToken = (user) => {
  const token = crypto.randomBytes(64).toString("hex");
  const payload = jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      type: "refresh",
      jti: token,
    },
    env.jwtSecret,
    {
      expiresIn: "30d",
    }
  );

  if (env.redis.enabled && isRedisConnected()) {
    const redis = getRedisClient();
    if (redis) {
      redis.setEx(`${REFRESH_TOKEN_PREFIX}${token}`, REFRESH_TOKEN_TTL, user._id.toString()).catch(() => {});
    }
  }

  return { token: payload, jti: token };
};

const verifyRefreshToken = async (refreshToken) => {
  try {
    const decoded = jwt.verify(refreshToken, env.jwtSecret);

    if (decoded.type !== "refresh") {
      throw new ApiError(401, "Invalid token type");
    }

    if (env.redis.enabled && isRedisConnected()) {
      const redis = getRedisClient();
      if (redis) {
        const storedUserId = await redis.get(`${REFRESH_TOKEN_PREFIX}${decoded.jti}`);
        if (!storedUserId || storedUserId !== decoded.sub) {
          throw new ApiError(401, "Token revoked");
        }
      }
    }

    return decoded;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(401, "Invalid or expired refresh token");
  }
};

const revokeRefreshToken = async (refreshToken) => {
  try {
    const decoded = jwt.verify(refreshToken, env.jwtSecret);
    if (decoded?.type === "refresh" && decoded?.jti && env.redis.enabled && isRedisConnected()) {
      const redis = getRedisClient();
      if (redis) {
        await redis.del(`${REFRESH_TOKEN_PREFIX}${decoded.jti}`);
      }
    }
  } catch {}
};

const verifyGoogleIdToken = async (idToken) => {
  // In production, never accept hardcoded demo tokens
  // Demo token handling is only allowed when explicitly configured for development
  const isDemoToken = idToken === "demo-token" || idToken?.startsWith("demo-");

  if (isDemoToken) {
    if (env.nodeEnv !== "production" && (!env.googleClientId || env.googleClientIds.length === 0)) {
      // Only return demo profile in non-production when Google OAuth is NOT configured
      return {
        email: "alex.demo@linkup.chat",
        name: "Alex Demo",
        avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
      };
    }
    // Reject demo tokens in production or when Google OAuth is configured
    throw new ApiError(401, "Invalid Google identity token");
  }

  let ticket;

  try {
    ticket = await googleClient.verifyIdToken({
      idToken,
      audience: env.googleClientIds,
    });
  } catch (error) {
    if (!env.googleClientId || env.googleClientIds.length === 0) {
      // Google OAuth is not configured - treat as unauthenticated
      throw new ApiError(401, "Google authentication not configured. Please use a valid Google OAuth token.");
    }
    throw new ApiError(401, "Failed to verify Google identity");
  }

  const payload = ticket.getPayload();

  if (!payload || !payload.email || !payload.name) {
    throw new ApiError(401, "Invalid Google account payload");
  }

  if (!payload.email_verified) {
    throw new ApiError(401, "Google email is not verified");
  }

  return {
    email: payload.email,
    name: payload.name,
    avatar: payload.picture || null,
  };
};

const loginWithGoogleProfile = async (idToken) => {
  const profile = await verifyGoogleIdToken(idToken);
  const user = await findOrCreateUser(profile);
  const accessToken = createAccessToken(user);
  const refreshToken = createRefreshToken(user);

  return {
    user,
    accessToken,
    refreshToken: refreshToken.token,
  };
};

const refreshAccessToken = async (refreshToken) => {
  const decoded = await verifyRefreshToken(refreshToken);
  const User = require("../user/user.model");
  const user = await User.findById(decoded.sub).lean();

  if (!user || user.accountStatus !== "active") {
    throw new ApiError(401, "User not found or inactive");
  }

  const accessToken = createAccessToken(user);
  return { accessToken };
};

module.exports = {
  loginWithGoogleProfile,
  verifyGoogleIdToken,
  createAccessToken,
  refreshAccessToken,
  revokeRefreshToken,
};
