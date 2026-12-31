const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const path = require("path");
const env = require("./config/env");
const { sendSuccess } = require("./utils/apiResponse");
const ApiError = require("./utils/apiError");
const logger = require("./utils/logger");
const { getConnection } = require("./config/database");
const { isRedisConnected } = require("./config/redis.client");
const { errorHandler, notFoundHandler } = require("./middlewares/errorHandler");
const authRoutes = require("./modules/auth/auth.routes");
const chatRoutes = require("./modules/chat/chat.routes");
const messageRoutes = require("./modules/message/message.routes");
const userRoutes = require("./modules/user/user.routes");

const allowedOrigins = [...env.clientUrls, ...env.mobileOrigins].filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    // Allow requests with no origin (like mobile apps or server-to-server)
    if (!origin) return callback(null, true);
    if (allowedOrigins.indexOf(origin) === -1) {
      return callback(new ApiError(403, "Not allowed by CORS"));
    }
    callback(null, true);
  },
  credentials: true,
};

const app = express();

app.set("trust proxy", env.nodeEnv === "production" ? 1 : false);

app.use((req, res, next) => {
  req.setTimeout(30000, () => {
    logger.warn("Request timeout", { path: req.path, method: req.method, ip: req.ip });
    if (!res.headersSent) {
      res.status(408).json({
        success: false,
        message: "Request timeout",
      });
    }
  });
  next();
});

app.use(cors(corsOptions));
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: false,
  })
);
app.use(morgan(env.nodeEnv === "production" ? "combined" : "dev"));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

const session = require("express-session");

app.use(
  session({
    secret: process.env.JWT_SECRET || "default-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  })
);

const monitoringHtmlPath = path.join(__dirname, "public", "monitoring.html");
const webDistPath = path.resolve(__dirname, "../../web/dist");

// `index: false` keeps the SPA from swallowing `/` (and other API routes) so
// JSON clients are not served index.html.
app.use(express.static(webDistPath, { index: false }));

app.get("/monitoring", (_req, res) => {
  return res
    .status(200)
    .type("html")
    .sendFile(monitoringHtmlPath);
});
const getHealthSnapshot = () => {
  const mongoState = getConnection()?.readyState ?? 0;
  const mongoConnected = mongoState === 1;
  const redisEnabled = Boolean(env.redis.enabled);
  const isUpstash = Boolean(env.redis.upstashUrl);
  const isLocal = env.redis.useLocal && Boolean(env.redis.url);

  return {
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    env: env.nodeEnv,
    mongo: {
      connected: mongoConnected,
      readyState: mongoState,
    },
    redis: {
      enabled: redisEnabled,
      connected: redisEnabled ? isRedisConnected() : false,
      mode: isUpstash ? "upstash" : isLocal ? "local" : "disabled",
    },
  };
};

app.get("/", (req, res) => {
  const accept = (req.get("accept") || "").toLowerCase();
  if (accept.includes("text/html")) {
    return res.sendFile(path.join(webDistPath, "index.html"));
  }

  return sendSuccess(res, 200, "OK", {
    service: "linkup-chat",
    endpoints: {
      health: "/health",
      readiness: "/readyz",
      monitoring: "/monitoring",
    },
    ...getHealthSnapshot(),
  });
});

app.get("/health", (_req, res) => {
  return sendSuccess(res, 200, "Server is healthy", getHealthSnapshot());
});

app.get("/monitoring/health", (_req, res) => {
  return sendSuccess(res, 200, "Server is healthy", getHealthSnapshot());
});

app.post("/monitoring/send", (req, res, next) => {
  try {
    const { level, message, meta, type } = req.body ?? {};

    if (!message || typeof message !== "string") {
      throw new ApiError(400, "message is required");
    }

    const normalizedLevel = typeof level === "string" ? level.toLowerCase() : "info";
    const logFn = logger[normalizedLevel] || logger.info;

    logFn(message, {
      type: typeof type === "string" ? type : "client",
      ip: req.ip,
      userAgent: req.get("user-agent"),
      ...(meta && typeof meta === "object" && !Array.isArray(meta) ? meta : {}),
    });

    return sendSuccess(res, 200, "Monitoring event received", {
      received: true,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return next(error);
  }
});
const getReadiness = () => {
  const snapshot = getHealthSnapshot();
  // Redis is optional: the app falls back to an in-memory store, so a missing
  // Redis instance degrades the service but must not keep it out of rotation.
  const ready = snapshot.mongo.connected;
  const degraded = snapshot.redis.enabled && !snapshot.redis.connected;
  const status = ready ? 200 : 503;

  return {
    snapshot: { ...snapshot, degraded },
    ready,
    degraded,
    status,
  };
};

app.get("/readyz", (_req, res) => {
  const { snapshot, ready, degraded, status } = getReadiness();

  return res.status(status).json({
    success: ready,
    status,
    message: ready
      ? degraded
        ? "Ready (degraded: Redis unavailable, using in-memory fallback)"
        : "Ready"
      : "Not ready",
    data: snapshot,
  });
});

app.get("/monitoring/ready", (_req, res) => {
  const { snapshot, ready, degraded, status } = getReadiness();

  return res.status(status).json({
    success: ready,
    status,
    message: ready
      ? degraded
        ? "Ready (degraded: Redis unavailable, using in-memory fallback)"
        : "Ready"
      : "Not ready",
    data: snapshot,
  });
});

app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/chats", chatRoutes);
app.use("/messages", messageRoutes);

// Fallback for SPA HTML client-side navigation
app.use((req, res, next) => {
  if (req.method === "GET") {
    const isApiRoute =
      req.path.startsWith("/auth") ||
      req.path.startsWith("/users") ||
      req.path.startsWith("/chats") ||
      req.path.startsWith("/messages") ||
      req.path.startsWith("/api");

    if (!isApiRoute) {
      return res.sendFile(path.join(webDistPath, "index.html"));
    }
  }
  next();
});

// Database offline / network error graceful handling middleware
app.use((err, req, res, next) => {
  if (
    err.name === "MongooseError" ||
    err.name === "MongoNetworkError" ||
    err.name === "MongoServerSelectionError" ||
    err.message?.includes("buffering timed out") ||
    err.message?.includes("not connected")
  ) {
    logger.warn("[AI Studio] Database offline — returning fallback response", { error: err.message });
    if (req.method === "GET") {
      return res.json({ success: true, data: req.path.endsWith("s") || req.path.endsWith("s/") ? [] : {} });
    }
    return res.status(503).json({ success: false, error: "Service temporarily unavailable (database offline)" });
  }
  next(err);
});

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;