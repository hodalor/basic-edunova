const crypto = require('crypto');

const { Op } = require('sequelize');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');

const logger = require('../../config/logger');
const { redisClient } = require('../../config/redis');
const { models } = require('../../config/database');
const { getPermissionsForRole } = require('../../shared/constants/permissions');
const {
  comparePassword,
  hashPassword,
  safeRedisGet,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  blacklistToken,
  isLocked,
  recordFailedLogin,
  clearLoginLock,
  sendEmail,
  sendSMS,
  storeOtp,
  getOtpRecord,
  deleteOtpRecord,
  rotateRefreshToken,
  revokeRefreshToken,
} = require('../../shared/helpers/auth');
const {
  PLATFORM_CODE,
  ensurePlatformInstitution,
  findPlatformUserById,
  findPlatformUserByIdentity,
  resolvePlatformUsername,
  serializePlatformInstitution,
} = require('../../shared/services/platform-user.service');
const {
  findSchoolByCode,
  findSchoolUser,
  findSchoolUserById,
} = require('../../shared/services/mongo-directory');

const normalizePermissionList = (value) =>
  Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((item) => String(item || '').trim())
        .filter(Boolean)
    )
  );

const getCustomPermissionsForUser = ({ institution, userId }) =>
  normalizePermissionList(institution?.settings?.access_control?.finance_approval_grants?.[userId]);

const buildProfile = async (user) => {
  if (user.role === 'super_admin') {
    const platformInstitution = user.institution || (await ensurePlatformInstitution());

    return {
      id: user.id,
      institution_id: user.institution_id,
      email: user.email,
      username: resolvePlatformUsername(user),
      phone: null,
      role: user.role,
      first_name: user.first_name,
      last_name: user.last_name,
      profile_photo: user.profile_photo,
      email_verified: user.email_verified,
      phone_verified: true,
      last_login: user.last_login || null,
      institution: serializePlatformInstitution(platformInstitution),
      permissions: getPermissionsForRole(user.role),
    };
  }

  const institution = user.institution || (await models.Institution.findByPk(user.institution_id));
  const customPermissions = getCustomPermissionsForUser({ institution, userId: user.id });
  const linkedStudent =
    user.role === 'student' && models.Student
      ? await models.Student.findOne({
          where: { user_id: user.id },
          attributes: ['id', 'student_number'],
        }).catch(() => null)
      : null;

  return {
    id: user.id,
    student_id: linkedStudent?.id || null,
    student_number: linkedStudent?.student_number || null,
    institution_id: user.institution_id,
    email: user.email,
    phone: user.phone,
    role: user.role,
    first_name: user.first_name,
    last_name: user.last_name,
    profile_photo: user.profile_photo,
    email_verified: user.email_verified,
    phone_verified: user.phone_verified,
    last_login: user.last_login,
    institution,
    permissions: getPermissionsForRole(user.role).concat(customPermissions),
  };
};

const resolveInstitutionId = async ({ institution_id, institution_code }) => {
  const normalizedCode = String(institution_code || '').trim().toUpperCase();

  if (normalizedCode === PLATFORM_CODE) {
    const platformInstitution = await ensurePlatformInstitution();
    return platformInstitution.id;
  }

  if (institution_id) {
    return institution_id;
  }

  if (!models.Institution?.findOne) {
    const school = await findSchoolByCode(normalizedCode);
    if (!school) {
      throw Object.assign(new Error('Institution not found.'), { status: 404 });
    }
    return school.id;
  }

  const institution = await models.Institution.findOne({
    where: { code: normalizedCode },
  });
  if (!institution) {
    throw Object.assign(new Error('Institution not found.'), { status: 404 });
  }

  return institution.id;
};

const login = async ({ email, identity, password, institution_id, institution_code, otp_code }) => {
  const rawIdentity = String(email || identity || '').trim();
  const loginIdentity = rawIdentity.toLowerCase();
  const isPlatformLogin = String(institution_code || '').trim().toUpperCase() === PLATFORM_CODE;

  if (isPlatformLogin) {
    const superAdmin = await findPlatformUserByIdentity(loginIdentity);
    if (!superAdmin || !superAdmin.is_active) {
      throw Object.assign(new Error('Invalid super admin credentials.'), { status: 401 });
    }
    const valid = await comparePassword(password, superAdmin.password_hash);
    if (!valid) {
      throw Object.assign(new Error('Invalid super admin credentials.'), { status: 401 });
    }

    await superAdmin.update({ last_login: new Date() });

    const access_token = signAccessToken(superAdmin);
    const refresh_token = await signRefreshToken(superAdmin);

    return {
      user: await buildProfile(superAdmin),
      institution: serializePlatformInstitution(superAdmin.institution),
      permissions: getPermissionsForRole(superAdmin.role),
      tokens: {
        access_token,
        refresh_token,
        expires_in: 15 * 60,
      },
    };
  }

  const institutionId = await resolveInstitutionId({ institution_id, institution_code });
  const lock = await isLocked(loginIdentity, institutionId);
  if (lock.locked) {
    throw Object.assign(new Error(`Account locked. Try again in ${lock.retryIn} seconds.`), { status: 429 });
  }

  let user = null;
  if (!models.User?.findOne) {
    user = await findSchoolUser({ institutionId, identity: loginIdentity, rawIdentity });
  } else {
    user = await models.User.findOne({
      where: {
        institution_id: institutionId,
        [Op.or]: [
          { email: email || loginIdentity },
          ...(email ? [] : [{ phone: loginIdentity }]),
        ],
      },
      include: [{ model: models.Institution, as: 'institution' }],
    });
  }

  if (!user && !email && models.Student) {
    const identityVariants = Array.from(
      new Set([rawIdentity, rawIdentity.toUpperCase(), rawIdentity.toLowerCase()].filter(Boolean))
    );
    const linkedStudent = await models.Student.findOne({
      where: {
        institution_id: institutionId,
        [Op.or]: [
          { student_number: { [Op.in]: identityVariants } },
          { admission_number: { [Op.in]: identityVariants } },
        ],
      },
      include: [
        {
          model: models.User,
          as: 'user',
          required: true,
          include: [{ model: models.Institution, as: 'institution' }],
        },
      ],
    }).catch(() => null);
    user = linkedStudent?.user || null;
  }

  if (!user) {
    await recordFailedLogin(loginIdentity, institutionId);
    throw Object.assign(new Error('Invalid login details. Use email, phone, or student number with the correct password.'), { status: 401 });
  }

  const valid = await comparePassword(password, user.password_hash);
  if (!valid) {
    await recordFailedLogin(loginIdentity, institutionId);
    logger.warn('Failed login attempt', { identity: loginIdentity, institution_id: institutionId, user_id: user.id });
    throw Object.assign(new Error('Invalid login details. Use email, phone, or student number with the correct password.'), { status: 401 });
  }

  if (user['2fa_enabled']) {
    if (!otp_code) {
      throw Object.assign(new Error('Two-factor authentication code is required.'), { status: 400 });
    }

    const verified = speakeasy.totp.verify({
      secret: user['2fa_secret'],
      encoding: 'base32',
      token: otp_code,
      window: 1,
    });

    if (!verified) {
      throw Object.assign(new Error('Invalid two-factor authentication code.'), { status: 401 });
    }
  }

  await clearLoginLock(loginIdentity, institutionId);
  await user.update({ last_login: new Date() });

  const profile = await buildProfile(user);
  const access_token = signAccessToken(user, profile.permissions);
  const refresh_token = await signRefreshToken(user);

  logger.info('User logged in', { user_id: user.id, institution_id: user.institution_id });

  return {
    user: profile,
    institution: user.institution,
    permissions: profile.permissions,
    tokens: {
      access_token,
      refresh_token,
      expires_in: 15 * 60,
    },
  };
};

const refresh = async ({ refresh_token }) => {
  try {
    let payload;
    try {
      payload = verifyRefreshToken(refresh_token);
    } catch (jwtError) {
      const normalized = jwtError instanceof Error ? jwtError : new Error(String(jwtError));
      normalized.status = 401;
      if (!normalized.message || normalized.message.startsWith('jwt')) {
        normalized.message = 'Invalid or expired refresh token.';
      }
      throw normalized;
    }
    // #region debug-point A:refresh-entry
    (() => {
      const fs = require('fs');
      const p = '.dbg/login-refresh-500.env';
      let u = 'http://127.0.0.1:7777/event';
      let s = 'login-refresh-500';
      try {
        const e = fs.readFileSync(p, 'utf8');
        u = e.match(/DEBUG_SERVER_URL=(.+)/)?.[1] || u;
        s = e.match(/DEBUG_SESSION_ID=(.+)/)?.[1] || s;
      } catch (_error) {
        // Ignore missing local debug config.
      }
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: s,
          runId: 'pre-fix',
          hypothesisId: 'A',
          location: 'backend/src/modules/auth/auth.service.js:refresh-entry',
          msg: '[DEBUG] refresh entry',
          data: { sub: payload.sub, role: payload.role, institution_id: payload.institution_id, jti: payload.jti },
          ts: Date.now(),
        }),
      }).catch(() => {});
    })();
    // #endregion
    const session = await safeRedisGet(`auth:refresh:${payload.jti}`);
    // #region debug-point B:refresh-session
    (() => {
      const fs = require('fs');
      const p = '.dbg/login-refresh-500.env';
      let u = 'http://127.0.0.1:7777/event';
      let s = 'login-refresh-500';
      try {
        const e = fs.readFileSync(p, 'utf8');
        u = e.match(/DEBUG_SERVER_URL=(.+)/)?.[1] || u;
        s = e.match(/DEBUG_SESSION_ID=(.+)/)?.[1] || s;
      } catch (_error) {
        // Ignore missing local debug config.
      }
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: s,
          runId: 'pre-fix',
          hypothesisId: 'B',
          location: 'backend/src/modules/auth/auth.service.js:refresh-session',
          msg: '[DEBUG] refresh session lookup',
          data: { jti: payload.jti, hasSession: Boolean(session), sessionPreview: session ? String(session).slice(0, 160) : null },
          ts: Date.now(),
        }),
      }).catch(() => {});
    })();
    // #endregion
    if (!session) {
      throw Object.assign(new Error('Refresh token session not found.'), { status: 401 });
    }

    const user =
      payload.role === 'super_admin'
        ? await findPlatformUserById(payload.sub)
        : models.User?.findByPk
          ? await models.User.findByPk(payload.sub, {
              include: [{ model: models.Institution, as: 'institution' }],
            })
          : await findSchoolUserById(payload.sub);
    // #region debug-point C:refresh-user
    (() => {
      const fs = require('fs');
      const p = '.dbg/login-refresh-500.env';
      let u = 'http://127.0.0.1:7777/event';
      let s = 'login-refresh-500';
      try {
        const e = fs.readFileSync(p, 'utf8');
        u = e.match(/DEBUG_SERVER_URL=(.+)/)?.[1] || u;
        s = e.match(/DEBUG_SESSION_ID=(.+)/)?.[1] || s;
      } catch (_error) {
        // Ignore missing local debug config.
      }
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: s,
          runId: 'pre-fix',
          hypothesisId: 'C',
          location: 'backend/src/modules/auth/auth.service.js:refresh-user',
          msg: '[DEBUG] refresh user lookup',
          data: {
            role: payload.role,
            requestedUserId: payload.sub,
            foundUser: Boolean(user),
            foundInstitutionId: user?.institution_id || null,
            isActive: user?.is_active ?? null,
            hasInstitutionRelation: Boolean(user?.institution),
          },
          ts: Date.now(),
        }),
      }).catch(() => {});
    })();
    // #endregion
    if (!user || !user.is_active) {
      throw Object.assign(new Error('User account is inactive.'), { status: 401 });
    }

    const profile = await buildProfile(user);
    const access_token = signAccessToken(user, profile.permissions);
    const rotated_refresh_token = await rotateRefreshToken(refresh_token, user);
    // #region debug-point D:refresh-success
    (() => {
      const fs = require('fs');
      const p = '.dbg/login-refresh-500.env';
      let u = 'http://127.0.0.1:7777/event';
      let s = 'login-refresh-500';
      try {
        const e = fs.readFileSync(p, 'utf8');
        u = e.match(/DEBUG_SERVER_URL=(.+)/)?.[1] || u;
        s = e.match(/DEBUG_SESSION_ID=(.+)/)?.[1] || s;
      } catch (_error) {
        // Ignore missing local debug config.
      }
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: s,
          runId: 'pre-fix',
          hypothesisId: 'D',
          location: 'backend/src/modules/auth/auth.service.js:refresh-success',
          msg: '[DEBUG] refresh success',
          data: { userId: user.id, role: user.role, profileInstitutionId: profile?.institution?.id || null },
          ts: Date.now(),
        }),
      }).catch(() => {});
    })();
    // #endregion

    logger.info('Refresh token rotated', { user_id: user.id });

    return {
      user: profile,
      permissions: profile.permissions,
      tokens: {
        access_token,
        refresh_token: rotated_refresh_token,
        expires_in: 15 * 60,
      },
    };
  } catch (error) {
    // #region debug-point E:refresh-error
    (() => {
      const fs = require('fs');
      const p = '.dbg/login-refresh-500.env';
      let u = 'http://127.0.0.1:7777/event';
      let s = 'login-refresh-500';
      try {
        const e = fs.readFileSync(p, 'utf8');
        u = e.match(/DEBUG_SERVER_URL=(.+)/)?.[1] || u;
        s = e.match(/DEBUG_SESSION_ID=(.+)/)?.[1] || s;
      } catch (_error) {
        // Ignore missing local debug config.
      }
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: s,
          runId: 'pre-fix',
          hypothesisId: 'E',
          location: 'backend/src/modules/auth/auth.service.js:refresh-error',
          msg: '[DEBUG] refresh error',
          data: { message: error?.message || null, status: error?.status || null, stack: error?.stack ? String(error.stack).split('\n').slice(0, 5).join(' | ') : null },
          ts: Date.now(),
        }),
      }).catch(() => {});
    })();
    // #endregion
    throw error;
  }
};

const logout = async ({ token, refresh_token }) => {
  if (token) {
    await blacklistToken(token);
  }
  if (refresh_token) {
    await revokeRefreshToken(refresh_token);
  }

  logger.info('User logged out');

  return { success: true };
};

const forgotPassword = async ({ email, institution_id, institution_code }) => {
  const institutionId = await resolveInstitutionId({ institution_id, institution_code });
  const user = await models.User.findOne({ where: { email, institution_id: institutionId } });
  if (!user) {
    return { success: true };
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const token = await storeOtp({
    purpose: 'reset-password',
    userId: user.id,
    value: otp,
    metadata: { institution_id: institutionId },
  });

  await sendEmail({
    to: user.email,
    subject: 'EDUOVA password reset OTP',
    html: `<p>Your OTP is <strong>${otp}</strong>. Token: <strong>${token}</strong></p>`,
  });
  await sendSMS({
    to: user.phone,
    body: `EDUOVA reset OTP: ${otp}`,
  });

  logger.info('Password reset OTP generated', { user_id: user.id });

  return {
    token,
    expires_in: 600,
  };
};

const resetPassword = async ({ token, otp, password }) => {
  const record = await getOtpRecord('reset-password', token);
  if (!record || record.value !== otp) {
    throw Object.assign(new Error('Invalid or expired reset token.'), { status: 400 });
  }

  const user = await models.User.findByPk(record.userId);
  if (!user) {
    throw Object.assign(new Error('User not found.'), { status: 404 });
  }

  await user.update({ password_hash: await hashPassword(password) });
  await deleteOtpRecord('reset-password', token);

  logger.info('Password reset completed', { user_id: user.id });

  return { success: true };
};

const changePassword = async ({ user, current_password, new_password }) => {
  const valid = await comparePassword(current_password, user.password_hash);
  if (!valid) {
    throw Object.assign(new Error('Current password is incorrect.'), { status: 400 });
  }

  await user.update({ password_hash: await hashPassword(new_password) });
  logger.info('Password changed', { user_id: user.id });

  return { success: true };
};

const me = async (user) => ({
  user: await buildProfile(user),
  permissions: getPermissionsForRole(user.role),
});

const issueEmailVerification = async (user) => {
  const token = crypto.randomUUID();
  await redisClient.set(`auth:verify-email:${token}`, user.id, 'EX', 24 * 60 * 60);
  await sendEmail({
    to: user.email,
    subject: 'Verify your EDUOVA email',
    html: `<p>Use this verification token: <strong>${token}</strong></p>`,
  });
  return token;
};

const verifyEmail = async ({ token }) => {
  const userId = await redisClient.get(`auth:verify-email:${token}`);
  if (!userId) {
    throw Object.assign(new Error('Invalid or expired email verification token.'), { status: 400 });
  }

  const user = await models.User.findByPk(userId);
  await user.update({ email_verified: true });
  await redisClient.del(`auth:verify-email:${token}`);

  logger.info('Email verified', { user_id: user.id });

  return { success: true };
};

const setupTwoFactor = async (user) => {
  const secret = speakeasy.generateSecret({ name: `EDUOVA (${user.email})` });
  await user.update({ '2fa_secret': secret.base32, '2fa_enabled': false });

  const qr_code = await QRCode.toDataURL(secret.otpauth_url);

  logger.info('2FA setup initiated', { user_id: user.id });

  return {
    secret: secret.base32,
    qr_code,
  };
};

const verifyTwoFactor = async ({ user, code }) => {
  const verified = speakeasy.totp.verify({
    secret: user['2fa_secret'],
    encoding: 'base32',
    token: code,
    window: 1,
  });

  if (!verified) {
    throw Object.assign(new Error('Invalid two-factor code.'), { status: 400 });
  }

  await user.update({ '2fa_enabled': true });
  logger.info('2FA enabled', { user_id: user.id });

  return { success: true };
};

module.exports = {
  login,
  refresh,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  me,
  issueEmailVerification,
  verifyEmail,
  setupTwoFactor,
  verifyTwoFactor,
};
