const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const env = require("../../config/env");
const { loginWithGoogleProfile, verifyGoogleIdToken } = "./auth.service.js";

// Google OAuth PKCE start - redirects to Google consent screen
router.get("/google/start", (req, res) => {
  // Generate PKCE codes
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge =
    crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64")
      .replace(/=/g, "");

  // Store verifier in session for callback verification
  req.session.oauth = {
    codeVerifier,
    state: crypto.randomBytes(16).toString("hex"),
  };

  const redirectUri = `${process.env.CLIENT_URL || "http://localhost:3000"}/auth/google/callback`;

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
router.get("/google/callback", async (req, res) => {
  const { code, state } = req.query;
  const { state: sessionState, codeVerifier } = req.session.oauth || {};

  if (!code || !state || !sessionState || state !== sessionState) {
    return res.status(400).json({ error: "Invalid OAuth state" });
  }

  // Exchange authorization code for tokens
  const redirectUri = `${process.env.CLIENT_URL || "http://localhost:3000"}/auth/google/callback`;

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokens = await tokenResponse.json();

  if (!tokens.id_token) {
    return res.status(400).json({ error: "No ID token received from Google" });
  }

  // Verify ID token server-side (this is the key security mechanism)
  const payload = await verifyGoogleIdToken(tokens.id_token);

  // Create user session via loginWithGoogleProfile
  const authResult = await loginWithGoogleProfile(tokens.id_token);

  // Return success with auth token
  res.json({
    success: true,
    token: authResult.accessToken,
    user: authResult.user,
  });
});

module.exports = router;