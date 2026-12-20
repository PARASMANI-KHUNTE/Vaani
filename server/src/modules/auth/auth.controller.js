const asyncHandler = require("../../utils/asyncHandler");
const { sendSuccess } = require("../../utils/apiResponse");
const ApiError = require("../../utils/apiError");
const { loginWithGoogleProfile, refreshAccessToken, revokeRefreshToken, createAccessToken } = require("./auth.service");
const { issueMobileAuthCode, redeemMobileAuthCode } = require("./mobileAuthCodeStore");

const login = asyncHandler(async (req, res) => {
  const session = await loginWithGoogleProfile(req.body.idToken);

  return sendSuccess(res, 200, "Login successful", session);
});

const refreshToken = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    throw new ApiError(400, "Refresh token is required");
  }

  const result = await refreshAccessToken(refreshToken);

  return sendSuccess(res, 200, "Token refreshed successfully", result);
});

const logout = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;

  if (refreshToken) {
    await revokeRefreshToken(refreshToken);
  }

  return sendSuccess(res, 200, "Logged out successfully");
});

const me = asyncHandler(async (req, res) => {
  return sendSuccess(res, 200, "Authenticated user fetched", {
    user: req.user,
  });
});

const issueMobileCode = asyncHandler(async (req, res) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new ApiError(401, "Authorization token is required");
  }

  const accessToken = authHeader.split(" ")[1];
  const userId = req.user._id.toString();
  const payload = issueMobileAuthCode(accessToken, userId);

  return sendSuccess(res, 200, "Mobile auth code created", payload);
});

const redeemMobileCode = asyncHandler(async (req, res) => {
  try {
    const accessToken = await redeemMobileAuthCode(req.body.code, req.user._id.toString());

    if (!accessToken) {
      throw new ApiError(400, "Invalid or expired mobile auth code");
    }

    // Create a fresh access token from the user model to ensure email and name are populated
    const user = req.user;
    const freshAccessToken = createAccessToken(user);

    return sendSuccess(res, 200, "Mobile auth code redeemed", {
      accessToken: freshAccessToken,
    });
  } catch (error) {
    if (error.message === "Too many failed attempts. Please try later.") {
      throw new ApiError(429, "Too many failed attempts. Please try again after 15 minutes");
    }
    if (error.message === "Too many mobile auth code requests. Please try again later.") {
      throw new ApiError(429, "Too many mobile auth code requests. Please try again after 15 minutes");
    }
    throw error;
  }
});

module.exports = {
  login,
  refreshToken,
  logout,
  me,
  issueMobileCode,
  redeemMobileCode,
};
