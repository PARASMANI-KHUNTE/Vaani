const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const env = require("../../config/env");
const authMiddleware = require("../../middlewares/authMiddleware");
const { loginWithGoogleProfile } = require("./auth.service.js");

const getCallbackUri = (req) =>
  process.env.GOOGLE_CALLBACK_URL ||
  `${req.protocol}://${req.get("host")}/auth/google/callback`;

// Google OAuth PKCE start - redirects to Google consent screen
router.get("/google/start", (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(500).json({ error: "GOOGLE_CLIENT_ID is not configured on the server" });
  }

  // Generate PKCE codes (RFC 7636 requires base64url encoding without padding)
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  // Store verifier in session for callback verification
  req.session.oauth = {
    codeVerifier,
    state: crypto.randomBytes(16).toString("hex"),
  };

  const redirectUri = getCallbackUri(req);

  // Build Google consent screen URL
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "select_account");
  authUrl.searchParams.set("state", req.session.oauth.state);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  res.redirect(authUrl.toString());
});

// Google OAuth callback - receives authorization code from Google
router.get("/google/callback", async (req, res, next) => {
  try {
    const { code, state } = req.query;
    const { state: sessionState, codeVerifier } = req.session.oauth || {};

    if (!code || !state || !sessionState || state !== sessionState) {
      return res.status(400).json({ error: "Invalid OAuth state" });
    }

    // Clear one-time PKCE state from session
    delete req.session.oauth;

    // Exchange authorization code for tokens
    const redirectUri = getCallbackUri(req);
    const tokenParams = new URLSearchParams({
      code: String(code),
      client_id: process.env.GOOGLE_CLIENT_ID,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    if (process.env.GOOGLE_CLIENT_SECRET) {
      tokenParams.set("client_secret", process.env.GOOGLE_CLIENT_SECRET);
    }

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: tokenParams,
    });

    const tokens = await tokenResponse.json();

    if (!tokens.id_token) {
      return res.status(400).json({ error: "No ID token received from Google" });
    }

    // Verify ID token and create user session server-side
    const authResult = await loginWithGoogleProfile(tokens.id_token);

    // Redirect back to web client with issued tokens (use hash fragment so tokens aren't sent in Referer/logs)
    const clientUrl = (env.clientUrl || "http://localhost:5173").replace(/\/+$/, "");
    const hashParams = new URLSearchParams({ token: authResult.accessToken });
    if (authResult.refreshToken) {
      hashParams.set("refreshToken", authResult.refreshToken);
    }

    return res.redirect(`${clientUrl}/auth/callback#${hashParams.toString()}`);
  } catch (error) {
    return next(error);
  }
});

// Return authenticated user profile for web session bootstrap
router.get("/me", authMiddleware, (req, res) => {
  return res.json({
    success: true,
    user: req.user,
  });
});

module.exports = router;