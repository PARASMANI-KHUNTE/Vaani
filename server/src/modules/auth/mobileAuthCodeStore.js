const CODE_TTL_MS = 60 * 1000;
const mobileAuthCodes = new Map();
const failedCodeAttempts = new Map();
const failedUserAttempts = new Map();
const MAX_FAILED_ATTEMPTS = 3;
const BLOCK_DURATION_MS = 15 * 60 * 1000;
const USER_RATE_LIMIT_MAX = 5; // Max 5 code requests per user per window
const USER_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour window

const generateCode = () => {
  // Generate a cryptographically secure 6-digit code (100000 to 999999)
  const bytes = crypto.randomBytes(4); // 4 bytes = 32 bits
  const code = Math.floor(100000 + (bytes.readUInt32BE(0) % 900000))
    .toString()
    .padStart(6, "0");
  return code;
};

const clearExpiredCodes = () => {
  const now = Date.now();

  for (const [code, entry] of mobileAuthCodes.entries()) {
    if (entry.expiresAt <= now) {
      mobileAuthCodes.delete(code);
    }
  }
};

const checkRateLimit = (code) => {
  const now = Date.now();
  const attempts = failedCodeAttempts.get(code) || { count: 0, lastAttempt: 0 };

  if (attempts.count >= MAX_FAILED_ATTEMPTS) {
    if (now - attempts.lastAttempt < BLOCK_DURATION_MS) {
      return false; // Still blocked
    } else {
      // Block expired, reset attempts
      failedCodeAttempts.delete(code);
    }
  }

  return true;
};

const checkUserRateLimit = (userId) => {
  const now = Date.now();
  const attempts = failedUserAttempts.get(userId) || { count: 0, windowStart: now };

  if (now - attempts.windowStart > USER_RATE_LIMIT_WINDOW_MS) {
    attempts.count = 1;
    attempts.windowStart = now;
  } else {
    attempts.count++;
  }

  if (attempts.count >= USER_RATE_LIMIT_MAX) {
    if (now - attempts.lastAttempt < BLOCK_DURATION_MS) {
      return false; // Still blocked
    } else {
      // Block expired, reset attempts
      failedUserAttempts.delete(userId);
      return true;
    }
  }

  failedUserAttempts.set(userId, {
    count: attempts.count,
    windowStart: attempts.windowStart,
    lastAttempt: now,
  });

  return true;
};

const recordFailedAttempt = (code) => {
  const now = Date.now();
  const attempts = failedCodeAttempts.get(code) || { count: 0, lastAttempt: 0 };
  failedCodeAttempts.set(code, {
    count: attempts.count + 1,
    lastAttempt: now,
  });
};

const recordSuccessAttempt = (code) => {
  // Remove failed attempts on success
  failedCodeAttempts.delete(code);
};

const issueMobileAuthCode = (accessToken, userId) => {
  clearExpiredCodes();

  // Check user rate limit
  if (!checkUserRateLimit(userId)) {
    throw new Error("Too many mobile auth code requests. Please try again later.");
  }

  const code = generateCode();
  mobileAuthCodes.set(code, {
    accessToken,
    expiresAt: Date.now() + CODE_TTL_MS,
  });

  return {
    code,
    ttlMs: CODE_TTL_MS,
  };
};

const redeemMobileAuthCode = (code, userId) => {
  clearExpiredCodes();

  // Check rate limit
  if (!checkRateLimit(code)) {
    throw new Error("Too many failed attempts. Please try again later.");
  }

  // Check user rate limit
  if (!checkUserRateLimit(userId)) {
    throw new Error("Too many mobile auth code requests. Please try again later.");
  }

  const entry = mobileAuthCodes.get(code);
  if (!entry) {
    // Record failed attempt for non-existent code
    recordFailedAttempt(code);
    return null;
  }

  // Check if code is valid and not expired
  if (Date.now() > entry.expiresAt) {
    // Record failed attempt for expired code
    recordFailedAttempt(code);
    mobileAuthCodes.delete(code);
    return null;
  }

  // Success - clear failed attempts
  recordSuccessAttempt(code);

  mobileAuthCodes.delete(code);
  return entry.accessToken;
};

module.exports = {
  issueMobileAuthCode,
  redeemMobileAuthCode,
};
