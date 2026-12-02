const mongoose = require("mongoose");
const User = require("../models/User");
const { verifyAccessToken } = require("../utils/tokens");
const { cacheGetJson, cacheSetJson, cacheDelete } = require("../utils/redisStore");

const AUTH_USER_CACHE_TTL_SECONDS = 45;

function authUserCacheKey(userId) {
  return `auth:user:${String(userId)}`;
}

function hydrateCachedUser(raw) {
  if (!raw || !raw._id) return null;
  const userObj = {
    ...raw,
    _id: mongoose.Types.ObjectId.isValid(raw._id) ? new mongoose.Types.ObjectId(raw._id) : raw._id,
    organizationId:
      raw.organizationId && mongoose.Types.ObjectId.isValid(raw.organizationId)
        ? new mongoose.Types.ObjectId(raw.organizationId)
        : raw.organizationId || null,
    toSafeProfile() {
      return {
        id: this._id,
        name: this.name,
        email: this.email,
        role: this.role || "reviewer",
        organization: this.organization || "Personal Workspace",
        organizationId: this.organizationId || null,
        emailVerified: Boolean(this.emailVerified),
        lastLoginAt: this.lastLoginAt || null,
        createdAt: this.createdAt || null,
      };
    },
  };
  return userObj;
}

async function invalidateAuthUserCache(userId) {
  if (!userId) return;
  await cacheDelete(authUserCacheKey(userId)).catch(() => {});
}

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      code: "TOKEN_MISSING",
      message: "Authentication required. Please sign in.",
    });
  }

  try {
    const token = authHeader.slice(7).trim();
    const decoded = verifyAccessToken(token);

    let user = null;
    const cached = await cacheGetJson(authUserCacheKey(decoded.userId)).catch(() => null);
    if (cached && cached._id) {
      user = hydrateCachedUser(cached);
    } else {
      const dbUser = await User.findById(decoded.userId).select("-password").lean();
      if (dbUser) {
        await cacheSetJson(authUserCacheKey(decoded.userId), dbUser, AUTH_USER_CACHE_TTL_SECONDS).catch(() => {});
        user = hydrateCachedUser(dbUser);
      }
    }

    if (!user) {
      return res.status(401).json({
        code: "USER_NOT_FOUND",
        message: "Account no longer exists or session is invalid.",
      });
    }

    // Instant token revocation check via monotonic tokenVersion.
    const expectedVersion = user.tokenVersion || 0;
    const tokenVersion = decoded.tv ?? 0;
    if (tokenVersion !== expectedVersion) {
      return res.status(401).json({
        code: "TOKEN_REVOKED",
        message: "Your session was revoked. Please sign in again.",
      });
    }

    req.user = user;
    req.auth = {
      userId: user._id.toString(),
      role: user.role || "reviewer",
      jti: decoded.jti || null,
      tokenVersion,
    };
    next();
  } catch (error) {
    const isExpired = error?.name === "TokenExpiredError";
    return res.status(401).json({
      code: isExpired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
      message: isExpired
        ? "Session access token expired. Refreshing session..."
        : "Not authorized, token invalid or malformed.",
    });
  }
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
    });
  }
  const userRole = req.user.role || "reviewer";
  if (!allowedRoles.includes(userRole)) {
    return res.status(403).json({
      code: "FORBIDDEN_ROLE",
      message: `Access restricted. Required role: ${allowedRoles.join(" or ")}.`,
    });
  }
  next();
};

module.exports = { protect, requireRole, invalidateAuthUserCache };
