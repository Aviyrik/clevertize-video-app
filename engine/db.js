// Server-side persistent storage for users, sessions, businesses, and projects
// Supports PostgreSQL (via process.env.DATABASE_URL) with automatic table creation,
// and gracefully falls back to atomic local JSON files when DATABASE_URL is not set.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  normalizeCreativeGuardrails,
} = require('./guardrails');
const {
  reconcileApproval,
  normalizeUnderstandingSettings,
} = require('./understandingSpine');
const briefInputsUtil = require('./briefInputs');
const {
  normalizeEventContext,
  hasActiveEventContext,
} = require('./eventContext');
const {
  createDefaultOnboardingState,
  normalizeOnboardingState,
  mergeOnboardingState,
} = require('../src/utils/onboarding');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

// ----------------------------------------------------
// POSTGRESQL POOL & TABLE INITIALIZATION
// ----------------------------------------------------

let pgPool = null;
let tablesInitialized = false;

function isPostgresConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

// The connection is encrypted either way. With the database's own certificate in DATABASE_CA_CERT (Supabase: Database
// settings, SSL configuration), the server also checks that it is talking to that database and nobody in between.
function sslSettings() {
  const ca = String(process.env.DATABASE_CA_CERT || '').replace(/\\n/g, '\n').trim();
  return ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
}

// A connection held for several queries. If it is cut meanwhile, the query fails and so does that one request; without
// a listener here, Node would stop the whole server. A failed connection is thrown away, not used again.
async function withClient(pool, fn) {
  const client = await pool.connect();
  let broken = null;
  const onError = (err) => {
    broken = err;
    console.error('[pg-pool] the connection was lost during a request:', err.message);
  };
  client.on('error', onError);
  try {
    return await fn(client);
  } catch (err) {
    broken = broken || (err && /timeout|terminated|ECONN|EPIPE/i.test(`${err.code} ${err.message}`) ? err : null);
    throw err;
  } finally {
    client.release(broken || undefined);
    client.removeListener('error', onError);
  }
}

function getPgPool() {
  if (!isPostgresConfigured()) return null;
  if (!pgPool) {
    const { Pool } = require('pg');
    const dbUrl = process.env.DATABASE_URL.trim();
    const isLocalhost = /localhost|127\.0\.0\.1/.test(dbUrl);
    pgPool = new Pool({
      connectionString: dbUrl,
      ssl: isLocalhost ? false : sslSettings(),
      // a database that stops answering gives an error after a while, instead of leaving the page loading
      connectionTimeoutMillis: 10 * 1000,
      query_timeout: 30 * 1000,
      idleTimeoutMillis: 30 * 1000,
      keepAlive: true,
    });
    pgPool.on('error', (err) => {
      console.error('[pg-pool] Unexpected error on idle PostgreSQL client:', err.message);
    });
  }
  return pgPool;
}

async function ensurePgTables() {
  const pool = getPgPool();
  if (!pool || tablesInitialized) return;

  await withClient(pool, async (client) => { try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(255) PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        name VARCHAR(255),
        avatar TEXT,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        email_verified BOOLEAN DEFAULT FALSE,
        email_verified_at TIMESTAMPTZ,
        onboarding_state JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_state JSONB DEFAULT '{}'::jsonb;
      UPDATE users SET email_verified = FALSE WHERE email_verified IS NULL;

      CREATE TABLE IF NOT EXISTS sessions (
        token VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS businesses (
        id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
        business_name TEXT NOT NULL,
        business_type TEXT,
        town TEXT,
        target_audience TEXT,
        website_url TEXT,
        logo TEXT,
        product_images JSONB DEFAULT '[]'::jsonb,
        brand_tone TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS projects (
        id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
        business_id VARCHAR(255),
        title TEXT NOT NULL,
        business_name TEXT,
        business_type TEXT,
        town TEXT,
        brief TEXT,
        entry_point TEXT,
        current_stage TEXT,
        completed_stages JSONB DEFAULT '[]'::jsonb,
        explicit_choices JSONB DEFAULT '{}'::jsonb,
        creative_dna JSONB DEFAULT '{}'::jsonb,
        scenes JSONB DEFAULT '[]'::jsonb,
        character1 TEXT,
        character2 TEXT,
        setting TEXT,
        quality_gate_passed BOOLEAN DEFAULT FALSE,
        status TEXT,
        video_url TEXT,
        creative_guardrails JSONB DEFAULT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE projects ADD COLUMN IF NOT EXISTS creative_guardrails JSONB DEFAULT NULL;

      CREATE TABLE IF NOT EXISTS email_verification_tokens (
        id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'email_verification_tokens' AND column_name = 'user_id' AND is_nullable = 'YES'
        ) THEN
          DELETE FROM email_verification_tokens WHERE user_id IS NULL;
          ALTER TABLE email_verification_tokens ALTER COLUMN user_id SET NOT NULL;
        END IF;
      END $$;

      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
      CREATE INDEX IF NOT EXISTS idx_businesses_user ON businesses(user_id);
      CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
      CREATE INDEX IF NOT EXISTS idx_evt_user_id ON email_verification_tokens(user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_token_hash ON email_verification_tokens(token_hash);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_user_pending ON email_verification_tokens(user_id) WHERE used_at IS NULL;

      CREATE TABLE IF NOT EXISTS video_runs (
        run_id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(64) DEFAULT 'PENDING',
        video_url TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_video_runs_user ON video_runs(user_id);

      -- Password reset: same scheme as email verification (only a SHA-256 of the token is stored)
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_prt_user_id ON password_reset_tokens(user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_prt_token_hash ON password_reset_tokens(token_hash);

      -- Enable Row Level Security (RLS) on all tables to secure Supabase Data API
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
      ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
      ALTER TABLE video_runs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE email_verification_tokens ENABLE ROW LEVEL SECURITY;
      ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;

      -- Revoke public PostgREST API access from anon/authenticated roles if running on Supabase
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          REVOKE ALL ON TABLE users, sessions, businesses, projects, video_runs, email_verification_tokens, password_reset_tokens FROM anon;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          REVOKE ALL ON TABLE users, sessions, businesses, projects, video_runs, email_verification_tokens, password_reset_tokens FROM authenticated;
        END IF;
      END $$;
    `);
    tablesInitialized = true;
    console.log('[db] PostgreSQL database and tables verified successfully.');
  } catch (err) {
    console.error('[db] Failed to initialize PostgreSQL tables:', err.message);
    throw err;
  } });
}

// ----------------------------------------------------
// FILE-BASED STORAGE HELPERS (FALLBACK)
// ----------------------------------------------------

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getFilePath(filename) {
  ensureDataDir();
  return path.join(DATA_DIR, filename);
}

function readJsonFile(filename, defaultValue) {
  const filePath = getFilePath(filename);
  try {
    if (!fs.existsSync(filePath)) {
      return defaultValue;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[db] Error reading ${filename}, returning default:`, err.message);
    return defaultValue;
  }
}

function writeJsonFile(filename, data) {
  const filePath = getFilePath(filename);
  ensureDataDir();
  const content = JSON.stringify(data, null, 2);
  const tempPath = `${filePath}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  try {
    fs.writeFileSync(tempPath, content, 'utf8');
    try {
      fs.renameSync(tempPath, filePath);
    } catch (renameErr) {
      if (renameErr.code === 'EPERM' || renameErr.code === 'EBUSY') {
        fs.writeFileSync(filePath, content, 'utf8');
        try { fs.unlinkSync(tempPath); } catch {}
      } else {
        throw renameErr;
      }
    }
  } catch {
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

// ----------------------------------------------------
// PASSWORD HASHING
// ----------------------------------------------------

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  const testHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(testHash, 'hex'), Buffer.from(hash, 'hex'));
}

// Helper to map DB row to business object
function mapBusinessRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    businessName: row.business_name,
    name: row.business_name,
    businessType: row.business_type,
    category: row.business_type,
    town: row.town,
    targetAudience: row.target_audience,
    websiteUrl: row.website_url,
    logo: row.logo,
    productImages: typeof row.product_images === 'string' ? JSON.parse(row.product_images) : (row.product_images || []),
    brandTone: row.brand_tone,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

// Helper to map DB row to project object
function mapProjectRow(row) {
  if (!row) return null;
  const cDNA = typeof row.creative_dna === 'string' ? JSON.parse(row.creative_dna) : (row.creative_dna || {});
  const rawGuardrails = row.creative_guardrails
    ? (typeof row.creative_guardrails === 'string' ? JSON.parse(row.creative_guardrails) : row.creative_guardrails)
    : (cDNA.creativeGuardrails || null);
  return {
    id: row.id,
    userId: row.user_id,
    businessId: row.business_id,
    title: row.title,
    businessName: row.business_name,
    businessType: row.business_type,
    town: row.town,
    brief: row.brief,
    entryPoint: row.entry_point,
    currentStage: row.current_stage,
    completedStages: typeof row.completed_stages === 'string' ? JSON.parse(row.completed_stages) : (row.completed_stages || []),
    explicitChoices: typeof row.explicit_choices === 'string' ? JSON.parse(row.explicit_choices) : (row.explicit_choices || {}),
    creativeDNA: cDNA,
    shotSpec: row.shot_spec || cDNA.shotSpec || null,
    stages: cDNA.stages || null,
    aiUnderstanding: cDNA.aiUnderstanding || null,
    creativeGuardrails: rawGuardrails || null,
    eventContext: cDNA.eventContext && hasActiveEventContext(cDNA.eventContext) ? cDNA.eventContext : null,
    scenes: typeof row.scenes === 'string' ? JSON.parse(row.scenes) : (row.scenes || []),
    character1: row.character1 || '',
    character2: row.character2 || '',
    setting: row.setting || '',
    qualityGatePassed: Boolean(row.quality_gate_passed),
    status: row.status,
    videoUrl: row.video_url,
    // our stored copy (engine/videoStorage.js); only present once projects.video_storage_key exists
    videoStorageKey: row.video_storage_key || null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

// ----------------------------------------------------
// USER & AUTH METHODS
// ----------------------------------------------------

async function findUserByEmail(email) {
  if (!email) return null;
  const cleanEmail = String(email).trim().toLowerCase();

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT id, email, name, avatar, password_hash, salt, email_verified, email_verified_at, onboarding_state, created_at FROM users WHERE LOWER(email) = $1',
      [cleanEmail]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      avatar: r.avatar || null,
      passwordHash: r.password_hash,
      salt: r.salt,
      emailVerified: Boolean(r.email_verified),
      emailVerifiedAt: r.email_verified_at ? (r.email_verified_at instanceof Date ? r.email_verified_at.toISOString() : r.email_verified_at) : null,
      onboardingState: normalizeOnboardingState(r.onboarding_state),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const users = readJsonFile('users.json', []);
  const u = users.find((x) => x.email.toLowerCase() === cleanEmail);
  if (!u) return null;
  return {
    ...u,
    avatar: u.avatar || null,
    emailVerified: Boolean(u.emailVerified),
    emailVerifiedAt: u.emailVerifiedAt || null,
    onboardingState: normalizeOnboardingState(u.onboardingState),
  };
}

async function findUserById(userId) {
  if (!userId) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT id, email, name, avatar, password_hash, salt, email_verified, email_verified_at, onboarding_state, created_at FROM users WHERE id = $1',
      [userId]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      avatar: r.avatar || null,
      passwordHash: r.password_hash,
      salt: r.salt,
      emailVerified: Boolean(r.email_verified),
      emailVerifiedAt: r.email_verified_at ? (r.email_verified_at instanceof Date ? r.email_verified_at.toISOString() : r.email_verified_at) : null,
      onboardingState: normalizeOnboardingState(r.onboarding_state),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const users = readJsonFile('users.json', []);
  const u = users.find((x) => x.id === userId);
  if (!u) return null;
  return {
    ...u,
    avatar: u.avatar || null,
    emailVerified: Boolean(u.emailVerified),
    emailVerifiedAt: u.emailVerifiedAt || null,
    onboardingState: normalizeOnboardingState(u.onboardingState),
  };
}

async function createUser({ email, password, name = '', avatar = null }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password || String(password).length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const existing = await findUserByEmail(cleanEmail);
  if (existing) {
    throw new Error('An account with this email already exists.');
  }

  const { hash, salt } = hashPassword(String(password));
  const id = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const userName = String(name || cleanEmail.split('@')[0]).trim();
  const createdAt = new Date().toISOString();
  const initialOnboarding = createDefaultOnboardingState();

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query(
      'INSERT INTO users (id, email, name, avatar, password_hash, salt, email_verified, email_verified_at, onboarding_state, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
      [id, cleanEmail, userName, avatar || null, hash, salt, false, null, JSON.stringify(initialOnboarding), createdAt]
    );
    return { id, email: cleanEmail, name: userName, avatar: avatar || null, emailVerified: false, emailVerifiedAt: null, onboardingState: initialOnboarding, createdAt };
  }

  const user = {
    id,
    email: cleanEmail,
    name: userName,
    avatar: avatar || null,
    passwordHash: hash,
    salt,
    emailVerified: false,
    emailVerifiedAt: null,
    onboardingState: initialOnboarding,
    createdAt,
  };

  const users = readJsonFile('users.json', []);
  users.push(user);
  writeJsonFile('users.json', users);

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar || null,
    emailVerified: false,
    emailVerifiedAt: null,
    onboardingState: initialOnboarding,
    createdAt: user.createdAt,
  };
}

// An account made by "Continue with Google" has no password: its password_hash and salt are empty strings (the
// columns stay NOT NULL — no schema change). It signs in with Google, or sets a password through "Forgot password".
const hasPassword = (u) => Boolean(u && u.passwordHash && u.salt);
// One answer whatever was wrong, so nobody can use this page to find out who has an account
const WRONG_LOGIN = 'That email and password don\'t match. If you signed up with Google, use "Continue with Google".';
const NOBODY = hashPassword(crypto.randomBytes(16).toString('hex')); // checked when there is no such account, so the answer takes as long

async function authenticateUser({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const user = await findUserByEmail(cleanEmail);
  const known = hasPassword(user) ? user : null;
  const isValid = verifyPassword(String(password || ''), known ? known.passwordHash : NOBODY.hash, known ? known.salt : NOBODY.salt);
  if (!known || !isValid) throw Object.assign(new Error(WRONG_LOGIN), { code: 'WRONG_LOGIN' });

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar || null,
    emailVerified: Boolean(user.emailVerified),
    emailVerifiedAt: user.emailVerifiedAt || null,
    onboardingState: normalizeOnboardingState(user.onboardingState),
    createdAt: user.createdAt,
  };
}

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  avatar: u.avatar || null,
  emailVerified: Boolean(u.emailVerified),
  emailVerifiedAt: u.emailVerifiedAt || null,
  onboardingState: normalizeOnboardingState(u.onboardingState),
  createdAt: u.createdAt,
});

/**
 * "Continue with Google": the account for a Google identity, found or made. The rule (Google has verified the email):
 *  - An account with that email (any case) already exists and its email was verified → sign in to it. Nothing about
 *    it changes: its password, projects, businesses and videos stay as they are. (outcome 'signed_in')
 *  - It exists but its email was never verified → it is the same account (same id, so all its data stays), now marked
 *    verified. Its password is removed and its sessions signed out, because nobody had proved that password belongs to
 *    the inbox's owner — Google just proved the inbox (this stops an account pre-registered with someone else's email
 *    from being taken over). The owner can set a password again with "Forgot password". (outcome 'linked', or
 *    'linked_password_removed' when there was a password)
 *  - No account has that email → a new one: verified, with no password. (outcome 'created')
 * The email is the link: signing in again finds the same account, so there is never a second one for one email.
 */
async function signInWithGoogle({ email, name = '', avatar = null }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Google did not share a valid email address.');

  const existing = await findUserByEmail(cleanEmail);
  if (existing) {
    if (existing.emailVerified) return { user: publicUser(existing), outcome: 'signed_in' };
    const removePassword = hasPassword(existing);
    const verifiedAt = await markVerifiedByGoogle(existing.id, { removePassword });
    return {
      user: publicUser({ ...existing, emailVerified: true, emailVerifiedAt: existing.emailVerifiedAt || verifiedAt }),
      outcome: removePassword ? 'linked_password_removed' : 'linked',
    };
  }

  const id = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const userName = String(name || cleanEmail.split('@')[0]).trim();
  const now = new Date().toISOString();
  const onboarding = createDefaultOnboardingState();
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    try {
      await pool.query(
        'INSERT INTO users (id, email, name, avatar, password_hash, salt, email_verified, email_verified_at, onboarding_state, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
        [id, cleanEmail, userName, avatar || null, '', '', true, now, JSON.stringify(onboarding), now]
      );
    } catch (err) {
      // two first sign-ins at once: the other one made the account (email is UNIQUE) — use it
      if (err.code === '23505') return signInWithGoogle({ email: cleanEmail, name, avatar });
      throw err;
    }
    return { user: publicUser({ id, email: cleanEmail, name: userName, avatar, emailVerified: true, emailVerifiedAt: now, onboardingState: onboarding, createdAt: now }), outcome: 'created' };
  }

  // file store: check and write with no await in between, so one process can't make two accounts for one email
  const users = readJsonFile('users.json', []);
  const raced = users.find((u) => String(u.email).toLowerCase() === cleanEmail);
  if (raced) return signInWithGoogle({ email: cleanEmail, name, avatar });
  const user = { id, email: cleanEmail, name: userName, avatar: avatar || null, passwordHash: '', salt: '', emailVerified: true, emailVerifiedAt: now, onboardingState: onboarding, createdAt: now };
  users.push(user);
  writeJsonFile('users.json', users);
  return { user: publicUser(user), outcome: 'created' };
}

// Google proved this account's email: mark it verified; optionally remove an unproven password and its sessions
async function markVerifiedByGoogle(userId, { removePassword = false } = {}) {
  const now = new Date().toISOString();
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query(
      `UPDATE users SET email_verified = TRUE, email_verified_at = COALESCE(email_verified_at, $2)${removePassword ? ", password_hash = '', salt = ''" : ''} WHERE id = $1`,
      [userId, now]
    );
    if (removePassword) await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    return now;
  }
  const users = readJsonFile('users.json', []);
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return now;
  users[idx] = { ...users[idx], emailVerified: true, emailVerifiedAt: users[idx].emailVerifiedAt || now, ...(removePassword ? { passwordHash: '', salt: '' } : {}) };
  writeJsonFile('users.json', users);
  if (removePassword) writeJsonFile('sessions.json', readJsonFile('sessions.json', []).filter((s) => s.userId !== userId));
  return now;
}

/** Whether this account has a password (accounts made with Google don't, until they set one). */
async function userHasPassword(userId) {
  return hasPassword(await findUserById(userId));
}

async function deleteUser(userId) {
  if (!userId) return false;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    // Tables have ON DELETE CASCADE so foreign keys are automatically deleted
    const res = await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    return (res.rowCount || 0) > 0;
  }

  // Atomic JSON file-store cascading delete
  const sessions = readJsonFile('sessions.json', []);
  writeJsonFile('sessions.json', sessions.filter((s) => s.userId !== userId));

  const businesses = readJsonFile('businesses.json', []);
  writeJsonFile('businesses.json', businesses.filter((b) => b.userId !== userId));

  const projects = readJsonFile('projects.json', []);
  writeJsonFile('projects.json', projects.filter((p) => p.userId !== userId));

  const runs = readJsonFile('video_runs.json', []);
  writeJsonFile('video_runs.json', runs.filter((r) => r.userId !== userId));

  const tokens = readJsonFile('email_verification_tokens.json', []);
  writeJsonFile('email_verification_tokens.json', tokens.filter((t) => t.userId !== userId));
  const resetTokens = readJsonFile('password_reset_tokens.json', []);
  writeJsonFile('password_reset_tokens.json', resetTokens.filter((t) => t.userId !== userId));
  if (readJsonFile('account_blocks.json', []).length) writeJsonFile('account_blocks.json', readJsonFile('account_blocks.json', []).filter((b) => b.userId !== userId));
  const ledger = readJsonFile('credit_ledger.json', null);
  if (Array.isArray(ledger)) writeJsonFile('credit_ledger.json', ledger.filter((c) => c.userId !== userId));
  // feedback submissions hold the user's name and email: they go with the account (Postgres: ON DELETE CASCADE)
  const feedbackList = readJsonFile('feedback.json', null);
  if (Array.isArray(feedbackList)) writeJsonFile('feedback.json', feedbackList.filter((f) => f.userId !== userId));

  const users = readJsonFile('users.json', []);
  const filteredUsers = users.filter((u) => u.id !== userId);
  const changed = filteredUsers.length !== users.length;
  if (changed) {
    writeJsonFile('users.json', filteredUsers);
  }
  return changed;
}

async function updateUserProfile(userId, { name, avatar }) {
  if (!userId) throw new Error('User ID is required.');

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query(
      `UPDATE users SET
         name = CASE WHEN $2::text IS NOT NULL THEN $2 ELSE name END,
         avatar = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE avatar END
       WHERE id = $1`,
      [userId, name !== undefined ? name : null, avatar !== undefined ? avatar : null]
    );
    return findUserById(userId);
  }

  const users = readJsonFile('users.json', []);
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) throw new Error('User not found.');
  if (name !== undefined) users[idx].name = name;
  if (avatar !== undefined) users[idx].avatar = avatar;
  writeJsonFile('users.json', users);
  const u = users[idx];
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    avatar: u.avatar || null,
    onboardingState: normalizeOnboardingState(u.onboardingState),
    createdAt: u.createdAt,
  };
}

async function updateUserOnboarding(userId, onboardingPatch) {
  if (!userId) throw new Error('User ID is required.');
  const existing = await findUserById(userId);
  if (!existing) throw new Error('User not found.');
  const merged = mergeOnboardingState(existing.onboardingState, onboardingPatch);

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query(
      `UPDATE users SET onboarding_state = $2::jsonb WHERE id = $1`,
      [userId, JSON.stringify(merged)]
    );
    const refreshed = await findUserById(userId);
    return refreshed ? refreshed.onboardingState : merged;
  }

  const users = readJsonFile('users.json', []);
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) throw new Error('User not found.');
  users[idx].onboardingState = merged;
  writeJsonFile('users.json', users);
  return merged;
}

// ----------------------------------------------------
// SESSION METHODS
// ----------------------------------------------------

// Only a fingerprint of a session token is stored, so a copy of the database can't be used to sign in as anyone.
// Sessions made before this were stored as they are: they keep working and are changed the first time they are used.
const TOKEN_SHAPE = /^[a-f0-9]{64}$/;
const storedToken = (token) => `h:${crypto.createHash('sha256').update(String(token)).digest('hex')}`;

async function createSession(userId) {
  if (await isAccountBlocked(userId)) {
    throw Object.assign(new Error('This account has been blocked. Please contact support if you think this is a mistake.'), { status: 403, code: 'ACCOUNT_BLOCKED' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
    await pool.query(
      'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
      [storedToken(token), userId, now.toISOString(), expiresAt.toISOString()]
    );
    return token;
  }

  const session = {
    token: storedToken(token),
    userId,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  const sessions = readJsonFile('sessions.json', []);
  const nowDate = now.toISOString();
  const active = sessions.filter((s) => s.expiresAt > nowDate);
  active.push(session);
  writeJsonFile('sessions.json', active);

  return token;
}

async function getUserBySessionToken(token) {
  if (!TOKEN_SHAPE.test(String(token || ''))) return null;
  const stored = storedToken(token);

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `SELECT u.id, u.email, u.name, u.avatar, u.email_verified, u.email_verified_at, u.onboarding_state, u.created_at, s.token AS stored_token
       FROM sessions s
       JOIN users u ON s.user_id = u.id
       WHERE s.token IN ($1, $2) AND s.expires_at > NOW()`,
      [stored, token]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    if (r.stored_token !== stored) await pool.query('UPDATE sessions SET token = $1 WHERE token = $2', [stored, token]).catch(() => {});
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      avatar: r.avatar || null,
      emailVerified: Boolean(r.email_verified),
      emailVerifiedAt: r.email_verified_at ? (r.email_verified_at instanceof Date ? r.email_verified_at.toISOString() : r.email_verified_at) : null,
      onboardingState: normalizeOnboardingState(r.onboarding_state),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const sessions = readJsonFile('sessions.json', []);
  const now = new Date().toISOString();
  const session = sessions.find((s) => (s.token === stored || s.token === token) && s.expiresAt > now);
  if (!session) return null;

  const user = await findUserById(session.userId);
  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar || null,
    emailVerified: Boolean(user.emailVerified),
    emailVerifiedAt: user.emailVerifiedAt || null,
    onboardingState: normalizeOnboardingState(user.onboardingState),
    createdAt: user.createdAt,
  };
}

async function deleteSession(token) {
  if (!token) return;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('DELETE FROM sessions WHERE token IN ($1, $2)', [storedToken(token), token]);
    return;
  }

  const sessions = readJsonFile('sessions.json', []);
  const filtered = sessions.filter((s) => s.token !== token && s.token !== storedToken(token));
  writeJsonFile('sessions.json', filtered);
}

// ----------------------------------------------------
// BUSINESS METHODS
// ----------------------------------------------------

async function getBusinessesForUser(userId) {
  if (!userId) return [];

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT * FROM businesses WHERE user_id = $1 ORDER BY updated_at DESC',
      [userId]
    );
    return res.rows.map(mapBusinessRow);
  }

  const businesses = readJsonFile('businesses.json', []);
  return businesses
    .filter((b) => b.userId === userId)
    .map((b) => ({
      ...b,
      businessName: b.businessName || b.name,
      name: b.name || b.businessName,
      businessType: b.businessType || b.category || 'Retail Store',
      category: b.category || b.businessType || 'Retail Store',
    }));
}

async function getBusinessById(businessId, userId) {
  if (!businessId || !userId) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT * FROM businesses WHERE id = $1 AND user_id = $2',
      [businessId, userId]
    );
    return res.rows.length ? mapBusinessRow(res.rows[0]) : null;
  }

  const businesses = readJsonFile('businesses.json', []);
  const found = businesses.find((b) => b.id === businessId && b.userId === userId);
  if (!found) return null;
  return {
    ...found,
    businessName: found.businessName || found.name,
    name: found.name || found.businessName,
    businessType: found.businessType || found.category || 'Retail Store',
    category: found.category || found.businessType || 'Retail Store',
  };
}

async function saveBusiness(businessData, userId) {
  if (!userId) throw new Error('Authentication required to save business.');
  const bData = businessData || {};
  const id = bData.id;
  const businessName = bData.businessName || bData.name;
  const businessType = bData.businessType || bData.category || 'Retail Store';
  const town = bData.town;
  const targetAudience = bData.targetAudience;
  const websiteUrl = bData.websiteUrl;
  const logo = bData.logo || bData.brandLogo;
  const productImages = bData.productImages;
  const brandTone = bData.brandTone;

  if (!businessName || !String(businessName).trim()) {
    throw new Error('Business name is required.');
  }

  const now = new Date().toISOString();
  const businessId = id || `biz_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const bName = String(businessName).trim();
  const bType = String(businessType || 'Retail Store').trim();
  const bTown = String(town || '').trim();
  const bAudience = String(targetAudience || '').trim();
  const bUrl = String(websiteUrl || '').trim();
  const bLogo = logo || null;
  const bImages = Array.isArray(productImages) ? productImages : [];
  const bTone = String(brandTone || 'Relatable & Trustworthy').trim();

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    if (id) {
      const ownerCheck = await pool.query('SELECT user_id FROM businesses WHERE id = $1', [id]);
      if (ownerCheck.rows.length && ownerCheck.rows[0].user_id !== userId) {
        throw Object.assign(new Error('Business ID belongs to another user.'), { status: 403 });
      }
    }
    const res = await pool.query(
      `INSERT INTO businesses (
        id, user_id, business_name, business_type, town, target_audience, website_url, logo, product_images, brand_tone, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
      ON CONFLICT (id) DO UPDATE SET
        business_name = EXCLUDED.business_name,
        business_type = EXCLUDED.business_type,
        town = EXCLUDED.town,
        target_audience = EXCLUDED.target_audience,
        website_url = EXCLUDED.website_url,
        logo = EXCLUDED.logo,
        product_images = EXCLUDED.product_images,
        brand_tone = EXCLUDED.brand_tone,
        updated_at = EXCLUDED.updated_at
      WHERE businesses.user_id = EXCLUDED.user_id
      RETURNING *`,
      [businessId, userId, bName, bType, bTown, bAudience, bUrl, bLogo, JSON.stringify(bImages), bTone, now]
    );
    return mapBusinessRow(res.rows[0]);
  }

  const businesses = readJsonFile('businesses.json', []);
  let existingIndex = -1;
  if (id) {
    existingIndex = businesses.findIndex((b) => b.id === id && b.userId === userId);
    if (
      existingIndex < 0 &&
      businesses.some((b) => b.id === id && b.userId !== userId)
    ) {
      throw Object.assign(new Error('Business ID belongs to another user.'), { status: 403 });
    }
  }

  const record = {
    id: existingIndex >= 0 ? businesses[existingIndex].id : businessId,
    userId,
    businessName: bName,
    name: bName,
    businessType: bType,
    category: bType,
    town: bTown,
    targetAudience: bAudience,
    websiteUrl: bUrl,
    logo: bLogo,
    productImages: bImages,
    brandTone: bTone,
    createdAt: existingIndex >= 0 ? businesses[existingIndex].createdAt : now,
    updatedAt: now,
  };

  if (existingIndex >= 0) {
    businesses[existingIndex] = record;
  } else {
    businesses.push(record);
  }

  writeJsonFile('businesses.json', businesses);
  return record;
}

// ----------------------------------------------------
// PROJECT METHODS (Scripts, Briefs, Progress)
// ----------------------------------------------------

async function getProjectsForUser(userId) {
  if (!userId) return [];

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT * FROM projects WHERE user_id = $1 ORDER BY updated_at DESC',
      [userId]
    );
    return res.rows.map(mapProjectRow);
  }

  const projects = readJsonFile('projects.json', []);
  return projects
    .filter((p) => p.userId === userId)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
}

async function getProjectById(projectId, userId) {
  if (!projectId || !userId) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT * FROM projects WHERE id = $1 AND user_id = $2',
      [projectId, userId]
    );
    return res.rows.length ? mapProjectRow(res.rows[0]) : null;
  }

  const projects = readJsonFile('projects.json', []);
  return projects.find((p) => p.id === projectId && p.userId === userId) || null;
}

async function projectExists(projectId) {
  if (!projectId) return false;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query('SELECT 1 FROM projects WHERE id = $1 LIMIT 1', [projectId]);
    return res.rows.length > 0;
  }
  const projects = readJsonFile('projects.json', []);
  return projects.some((p) => p.id === projectId || (p.idempotencyKey && p.idempotencyKey === projectId));
}

// Keep the stored approval honest on every save: an approval made from different inputs than the project now holds
// becomes "outdated", and one marked outdated whose inputs match again (a revert, or a save that misread them)
// is approved again. Only what the user edits is compared (see explainUnderstandingOutdated).
function invalidateStaleUnderstanding(aiUnder, normalizedGuardrails, currentBrief = null, currentSettings = null, currentEventContext = undefined, currentInputs = undefined) {
  if (!aiUnder || typeof aiUnder !== 'object') return aiUnder;
  if (!['approved', 'auto_approved', 'outdated'].includes(aiUnder.approval_status)) return aiUnder;
  // a save without a brief (some drafts keep it under specialty/offer) says nothing about the brief
  const brief = currentBrief && String(currentBrief).trim() ? String(currentBrief).trim() : (aiUnder.source_brief || '');
  return reconcileApproval(aiUnder, brief, normalizedGuardrails, currentSettings, currentEventContext, currentInputs);
}

// The Brief Spine v2 fields a draft was saved with. A draft from before they existed doesn't carry them, and says
// nothing about them (undefined), rather than "all blank".
function draftBriefInputs(cDNA) {
  const ctx = cDNA && cDNA.draft && cDNA.draft.guided && cDNA.draft.guided.context;
  if (!ctx || typeof ctx !== 'object' || !Object.prototype.hasOwnProperty.call(ctx, 'videoObjective')) return undefined;
  return briefInputsUtil.pickBriefInputs(ctx);
}

function extractProjectSettingsForSave(projectData, cDNA, existingSettings = null) {
  const explicit = (projectData && projectData.productionSettings) || (cDNA && cDNA.productionSettings);
  const guidedCtx = cDNA && cDNA.draft && cDNA.draft.guided && cDNA.draft.guided.context;
  if (explicit && typeof explicit === 'object') {
    return normalizeUnderstandingSettings(explicit);
  }
  if (guidedCtx && typeof guidedCtx === 'object') {
    const settings = normalizeUnderstandingSettings(guidedCtx);
    // A draft leaves videoLogo out while the video uses the business-profile logo, which isn't in the draft:
    // "no logo" here would only mean "not in this payload", so keep what was known.
    if (guidedCtx.videoLogo === undefined && guidedCtx.hasLogo === undefined && existingSettings && typeof existingSettings === 'object') {
      settings.hasLogo = normalizeUnderstandingSettings(existingSettings).hasLogo;
    }
    return settings;
  }
  if (existingSettings && typeof existingSettings === 'object') {
    const merged = {
      ...existingSettings,
      ...(projectData && projectData.language ? { language: projectData.language } : {}),
      ...(projectData && projectData.creativeStyle ? { creativeStyle: projectData.creativeStyle } : {}),
    };
    return normalizeUnderstandingSettings(merged);
  }
  return null;
}

// brief.json (Brief Spine) is built on the server after Checkpoint 1 and the studio never holds a copy, so a save
// that carries the understanding without it (a draft autosave) keeps the stored one. Its brief_basis says which
// polished brief it was built from; the creative stages check that before using it.
function keepServerBrief(incoming, existing) {
  if (!incoming || typeof incoming !== 'object' || incoming.brief_json) return incoming;
  if (!existing || typeof existing !== 'object' || !existing.brief_json) return incoming;
  return { ...incoming, brief_json: existing.brief_json, brief_basis: existing.brief_basis };
}

async function saveProject(projectData, userId) {
  if (!userId) throw new Error('Authentication required to save project.');
  const {
    id,
    businessId,
    title,
    businessName,
    businessType,
    town,
    brief,
    entryPoint,
    currentStage,
    completedStages,
    explicitChoices,
    creativeDNA,
    scenes,
    character1,
    character2,
    setting,
    qualityGatePassed,
    status,
    videoUrl,
    shotSpec,
    stages,
    aiUnderstanding,
    creativeGuardrails: incomingGuardrails,
    eventContext: incomingEventContext,
  } = projectData || {};

  const now = new Date().toISOString();
  const targetId = id || (projectData && projectData.idempotencyKey) || null;
  const projectId = targetId || `proj_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const projTitle = title || (brief ? brief.slice(0, 40) + '…' : `${businessName || 'Brand'} Ad Script`);
  const cStages = Array.isArray(completedStages) ? completedStages : [];
  const eChoices = explicitChoices || {};
  const cDNA = Object.assign({}, creativeDNA || {});
  if (shotSpec) cDNA.shotSpec = shotSpec;
  if (stages) cDNA.stages = stages;
  let aiUnder =
    aiUnderstanding ||
    (stages && stages.aiUnderstanding) ||
    (creativeDNA && creativeDNA.aiUnderstanding) ||
    (cDNA && cDNA.draft && cDNA.draft.guided && cDNA.draft.guided.aiUnderstanding) ||
    null;
  const hasExplicitGuardrails = Boolean(
    projectData && (
      Object.prototype.hasOwnProperty.call(projectData, 'creativeGuardrails') ||
      (cDNA && Object.prototype.hasOwnProperty.call(cDNA, 'creativeGuardrails')) ||
      (stages && Object.prototype.hasOwnProperty.call(stages, 'creativeGuardrails'))
    )
  );
  const rawIncomingGuardrails = incomingGuardrails !== undefined
    ? incomingGuardrails
    : (stages && stages.creativeGuardrails !== undefined
      ? stages.creativeGuardrails
      : (cDNA && cDNA.creativeGuardrails !== undefined ? cDNA.creativeGuardrails : undefined));

  const hasExplicitEventContext = Boolean(
    projectData && (
      Object.prototype.hasOwnProperty.call(projectData, 'eventContext') ||
      (cDNA && Object.prototype.hasOwnProperty.call(cDNA, 'eventContext')) ||
      (stages && Object.prototype.hasOwnProperty.call(stages, 'eventContext')) ||
      (cDNA && cDNA.draft && cDNA.draft.guided && Object.prototype.hasOwnProperty.call(cDNA.draft.guided, 'eventContext'))
    )
  );
  const rawIncomingEventContext = incomingEventContext !== undefined
    ? incomingEventContext
    : (stages && stages.eventContext !== undefined
      ? stages.eventContext
      : (cDNA && cDNA.eventContext !== undefined
        ? cDNA.eventContext
        : (cDNA && cDNA.draft && cDNA.draft.guided && cDNA.draft.guided.eventContext !== undefined
          ? cDNA.draft.guided.eventContext
          : undefined)));

  const scList = Array.isArray(scenes) ? scenes : [];
  const pStatus = status || (scList.length >= 4 ? 'script_ready' : 'in_progress');

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    let existingPgGuardrails = null;
    let existingPgUnderstanding = null;
    if (targetId) {
      const ownerCheck = await pool.query('SELECT user_id, creative_guardrails, creative_dna FROM projects WHERE id = $1', [targetId]);
      if (ownerCheck.rows.length) {
        if (ownerCheck.rows[0].user_id !== userId) {
          throw Object.assign(new Error('Project ID belongs to another user.'), { status: 403 });
        }
        const rowDNA = typeof ownerCheck.rows[0].creative_dna === 'string'
          ? JSON.parse(ownerCheck.rows[0].creative_dna)
          : (ownerCheck.rows[0].creative_dna || {});
        existingPgGuardrails = ownerCheck.rows[0].creative_guardrails || rowDNA.creativeGuardrails || null;
        existingPgUnderstanding = rowDNA.aiUnderstanding || null;
      }
    }
    const resolvedGuardrails = hasExplicitGuardrails
      ? normalizeCreativeGuardrails(rawIncomingGuardrails, existingPgGuardrails)
      : (existingPgGuardrails ? normalizeCreativeGuardrails(existingPgGuardrails) : null);

    if (resolvedGuardrails) {
      cDNA.creativeGuardrails = resolvedGuardrails;
    }
    const existingPgEvent = cDNA.eventContext || null;
    const resolvedPgEvent = hasExplicitEventContext
      ? (rawIncomingEventContext === null ? null : normalizeEventContext(rawIncomingEventContext, existingPgEvent))
      : (existingPgEvent ? normalizeEventContext(existingPgEvent) : null);
    const activePgEvent = resolvedPgEvent && hasActiveEventContext(resolvedPgEvent) ? resolvedPgEvent : null;
    if (activePgEvent) {
      cDNA.eventContext = activePgEvent;
    } else if (hasExplicitEventContext) {
      delete cDNA.eventContext;
    }
    const existingPgSettings = cDNA.productionSettings || existingPgUnderstanding?.source_settings || null;
    const resolvedPgSettings = extractProjectSettingsForSave(projectData, cDNA, existingPgSettings);
    if (resolvedPgSettings) {
      cDNA.productionSettings = resolvedPgSettings;
    }
    aiUnder = invalidateStaleUnderstanding(
      keepServerBrief(aiUnder, existingPgUnderstanding) || existingPgUnderstanding,
      resolvedGuardrails,
      brief ? String(brief).trim() : null,
      resolvedPgSettings,
      activePgEvent,
      draftBriefInputs(cDNA)
    );
    if (aiUnder) {
      cDNA.aiUnderstanding = aiUnder;
    }

    const res = await pool.query(
      `INSERT INTO projects (
        id, user_id, business_id, title, business_name, business_type, town, brief,
        entry_point, current_stage, completed_stages, explicit_choices, creative_dna,
        scenes, character1, character2, setting, quality_gate_passed, status, video_url,
        creative_guardrails, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $22
      )
      ON CONFLICT (id) DO UPDATE SET
        business_id = EXCLUDED.business_id,
        title = EXCLUDED.title,
        business_name = EXCLUDED.business_name,
        business_type = EXCLUDED.business_type,
        town = EXCLUDED.town,
        brief = EXCLUDED.brief,
        entry_point = EXCLUDED.entry_point,
        current_stage = EXCLUDED.current_stage,
        completed_stages = EXCLUDED.completed_stages,
        explicit_choices = EXCLUDED.explicit_choices,
        creative_dna = EXCLUDED.creative_dna,
        scenes = EXCLUDED.scenes,
        character1 = EXCLUDED.character1,
        character2 = EXCLUDED.character2,
        setting = EXCLUDED.setting,
        quality_gate_passed = EXCLUDED.quality_gate_passed,
        -- a save without a video (e.g. a late draft autosave) never takes a finished video away
        status = CASE WHEN EXCLUDED.video_url IS NULL AND projects.video_url IS NOT NULL THEN projects.status ELSE EXCLUDED.status END,
        video_url = COALESCE(EXCLUDED.video_url, projects.video_url),
        creative_guardrails = COALESCE(EXCLUDED.creative_guardrails, projects.creative_guardrails),
        updated_at = EXCLUDED.updated_at
      WHERE projects.user_id = EXCLUDED.user_id
      RETURNING *`,
      [
        projectId,
        userId,
        businessId || null,
        String(projTitle).trim(),
        String(businessName || '').trim(),
        String(businessType || 'Retail Store').trim(),
        String(town || '').trim(),
        String(brief || '').trim(),
        entryPoint || 'brief',
        currentStage || 'business',
        JSON.stringify(cStages),
        JSON.stringify(eChoices),
        JSON.stringify(cDNA),
        JSON.stringify(scList),
        character1 || '',
        character2 || '',
        setting || '',
        Boolean(qualityGatePassed),
        pStatus,
        videoUrl || null,
        resolvedGuardrails ? JSON.stringify(resolvedGuardrails) : null,
        now,
      ]
    );
    return mapProjectRow(res.rows[0]);
  }

  const projects = readJsonFile('projects.json', []);
  let existingIndex = -1;
  if (targetId) {
    existingIndex = projects.findIndex(
      (p) => (p.id === targetId || (p.idempotencyKey && p.idempotencyKey === targetId)) && p.userId === userId
    );
    // Security check: if ID belongs to another user, prevent overwrite/hijacking
    if (
      existingIndex < 0 &&
      projects.some(
        (p) => (p.id === targetId || (p.idempotencyKey && p.idempotencyKey === targetId)) && p.userId !== userId
      )
    ) {
      throw Object.assign(new Error('Project ID belongs to another user.'), { status: 403 });
    }
  }

  const existingRecord = existingIndex >= 0 ? projects[existingIndex] : null;
  const existingFileGuardrails = existingRecord ? (existingRecord.creativeGuardrails || existingRecord.creativeDNA?.creativeGuardrails || null) : null;
  const resolvedGuardrails = hasExplicitGuardrails
    ? normalizeCreativeGuardrails(rawIncomingGuardrails, existingFileGuardrails)
    : (existingFileGuardrails ? normalizeCreativeGuardrails(existingFileGuardrails) : null);

  if (resolvedGuardrails) {
    cDNA.creativeGuardrails = resolvedGuardrails;
  }
  const existingFileEvent = existingRecord ? (existingRecord.eventContext || existingRecord.creativeDNA?.eventContext || null) : null;
  const resolvedFileEvent = hasExplicitEventContext
    ? (rawIncomingEventContext === null ? null : normalizeEventContext(rawIncomingEventContext, existingFileEvent))
    : (existingFileEvent ? normalizeEventContext(existingFileEvent) : null);
  const activeFileEvent = resolvedFileEvent && hasActiveEventContext(resolvedFileEvent) ? resolvedFileEvent : null;
  if (activeFileEvent) {
    cDNA.eventContext = activeFileEvent;
  } else if (hasExplicitEventContext) {
    delete cDNA.eventContext;
  }
  const existingFileSettings = existingRecord?.creativeDNA?.productionSettings || existingRecord?.aiUnderstanding?.source_settings || null;
  const resolvedFileSettings = extractProjectSettingsForSave(projectData, cDNA, existingFileSettings);
  if (resolvedFileSettings) {
    cDNA.productionSettings = resolvedFileSettings;
  }
  aiUnder = invalidateStaleUnderstanding(
    keepServerBrief(aiUnder, existingRecord && (existingRecord.aiUnderstanding || (existingRecord.creativeDNA && existingRecord.creativeDNA.aiUnderstanding))) ||
      (existingRecord && existingRecord.aiUnderstanding) || null,
    resolvedGuardrails,
    brief ? String(brief).trim() : null,
    resolvedFileSettings,
    activeFileEvent,
    draftBriefInputs(cDNA)
  );
  if (aiUnder) {
    cDNA.aiUnderstanding = aiUnder;
  }

  const record = {
    id: existingIndex >= 0 ? projects[existingIndex].id : projectId,
    idempotencyKey: (projectData && projectData.idempotencyKey) || (existingIndex >= 0 ? projects[existingIndex].idempotencyKey : undefined),
    userId,
    businessId: businessId || null,
    title: String(projTitle).trim(),
    businessName: String(businessName || '').trim(),
    businessType: String(businessType || 'Retail Store').trim(),
    town: String(town || '').trim(),
    brief: String(brief || '').trim(),
    entryPoint: entryPoint || 'brief',
    currentStage: currentStage || 'business',
    completedStages: cStages,
    explicitChoices: eChoices,
    creativeDNA: cDNA,
    shotSpec: shotSpec || cDNA.shotSpec || (existingIndex >= 0 ? projects[existingIndex].shotSpec : null),
    stages: stages || cDNA.stages || (existingIndex >= 0 ? projects[existingIndex].stages : null),
    aiUnderstanding: aiUnder || null,
    creativeGuardrails: resolvedGuardrails || null,
    eventContext: activeFileEvent || null,
    scenes: scList,
    character1: character1 || '',
    character2: character2 || '',
    setting: setting || '',
    qualityGatePassed: Boolean(qualityGatePassed),
    // a save without a video (e.g. a late draft autosave) never takes a finished video away
    status: !videoUrl && existingIndex >= 0 && projects[existingIndex].videoUrl ? projects[existingIndex].status : pStatus,
    videoUrl: videoUrl || (existingIndex >= 0 ? projects[existingIndex].videoUrl : null) || null,
    createdAt: existingIndex >= 0 ? projects[existingIndex].createdAt : now,
    updatedAt: now,
  };
  // Our stored copy is set only by setProjectVideoStorage after an upload, never from a save request; it is
  // dropped when the project's video changes (the copy would be of the old one).
  const prevRecord = existingIndex >= 0 ? projects[existingIndex] : null;
  if (prevRecord && prevRecord.videoStorageKey && prevRecord.videoUrl === record.videoUrl) {
    record.videoStorageKey = prevRecord.videoStorageKey;
    record.videoStoredAt = prevRecord.videoStoredAt || null;
    record.videoStorageBytes = prevRecord.videoStorageBytes || null;
  }

  if (existingIndex >= 0) {
    projects[existingIndex] = record;
  } else {
    projects.push(record);
  }

  writeJsonFile('projects.json', projects);
  return record;
}

async function deleteProject(projectId, userId) {
  if (!projectId || !userId) return false;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'DELETE FROM projects WHERE id = $1 AND user_id = $2',
      [projectId, userId]
    );
    return (res.rowCount || 0) > 0;
  }

  const projects = readJsonFile('projects.json', []);
  const filtered = projects.filter((p) => !(p.id === projectId && p.userId === userId));
  const changed = filtered.length !== projects.length;
  if (changed) {
    writeJsonFile('projects.json', filtered);
  }
  return changed;
}

async function deleteProjects(projectIds, userId) {
  if (!Array.isArray(projectIds) || !userId) {
    return { deletedIds: [], notDeletedIds: Array.isArray(projectIds) ? projectIds : [] };
  }
  const cleanIds = Array.from(
    new Set(projectIds.map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) return { deletedIds: [], notDeletedIds: [] };

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'DELETE FROM projects WHERE user_id = $1 AND id = ANY($2::text[]) RETURNING id',
      [userId, cleanIds]
    );
    const deletedSet = new Set((res.rows || []).map((r) => r.id));
    return {
      deletedIds: cleanIds.filter((id) => deletedSet.has(id)),
      notDeletedIds: cleanIds.filter((id) => !deletedSet.has(id)),
    };
  }

  const projects = readJsonFile('projects.json', []);
  const ownedMatchSet = new Set(
    projects.filter((p) => p.userId === userId && cleanIds.includes(p.id)).map((p) => p.id)
  );
  if (ownedMatchSet.size > 0) {
    const remaining = projects.filter((p) => !(p.userId === userId && ownedMatchSet.has(p.id)));
    writeJsonFile('projects.json', remaining);
  }
  return {
    deletedIds: cleanIds.filter((id) => ownedMatchSet.has(id)),
    notDeletedIds: cleanIds.filter((id) => !ownedMatchSet.has(id)),
  };
}

async function saveVideoRun(runId, userId, initialData = {}) {
  if (!runId || !userId) throw new Error('runId and userId are required to persist video run');
  const now = new Date().toISOString();
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query(
      `INSERT INTO video_runs (run_id, user_id, status, video_url, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (run_id) DO UPDATE SET
         status = EXCLUDED.status,
         video_url = COALESCE(EXCLUDED.video_url, video_runs.video_url),
         updated_at = EXCLUDED.updated_at`,
      [runId, userId, initialData.status || 'PENDING', initialData.videoUrl || null, now]
    );
    return { runId, userId, status: initialData.status || 'PENDING', videoUrl: initialData.videoUrl || null, createdAt: now, updatedAt: now };
  }

  const runs = readJsonFile('video_runs.json', []);
  const existingIdx = runs.findIndex((r) => r.runId === runId);
  const record = {
    runId,
    userId,
    status: initialData.status || 'PENDING',
    videoUrl: initialData.videoUrl || null,
    createdAt: existingIdx >= 0 ? runs[existingIdx].createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    runs[existingIdx] = record;
  } else {
    runs.push(record);
  }
  writeJsonFile('video_runs.json', runs);
  return record;
}

/** Videos started since a moment (ISO time), leaving out renders that failed: this user's, or everyone's (null). */
async function countVideoRunsSince(userId, sinceISO) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      "SELECT COUNT(*)::int AS n FROM video_runs WHERE ($1::varchar IS NULL OR user_id = $1) AND created_at >= $2 AND status IS DISTINCT FROM 'FAILED'",
      [userId, sinceISO]
    );
    return res.rows[0].n;
  }
  return readJsonFile('video_runs.json', []).filter((r) => (userId === null || r.userId === userId) && r.createdAt >= sinceISO && r.status !== 'FAILED').length;
}

async function getVideoRun(runId) {
  if (!runId) return null;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT run_id AS "runId", user_id AS "userId", status, video_url AS "videoUrl", created_at AS "createdAt", updated_at AS "updatedAt" FROM video_runs WHERE run_id = $1 LIMIT 1',
      [runId]
    );
    return res.rows.length ? res.rows[0] : null;
  }
  const runs = readJsonFile('video_runs.json', []);
  return runs.find((r) => r.runId === runId) || null;
}

async function userOwnsVideoRun(userId, runId) {
  if (!userId || !runId) return false;
  const run = await getVideoRun(runId);
  return Boolean(run && run.userId === userId);
}

async function updateVideoRun(runId, updateData = {}) {
  if (!runId) return null;
  const now = new Date().toISOString();
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `UPDATE video_runs
       SET status = COALESCE($2, status),
           video_url = COALESCE($3, video_url),
           updated_at = $4
       WHERE run_id = $1
       RETURNING run_id AS "runId", user_id AS "userId", status, video_url AS "videoUrl", created_at AS "createdAt", updated_at AS "updatedAt"`,
      [runId, updateData.status || null, updateData.videoUrl || null, now]
    );
    return res.rows.length ? res.rows[0] : null;
  }
  const runs = readJsonFile('video_runs.json', []);
  const idx = runs.findIndex((r) => r.runId === runId);
  if (idx < 0) return null;
  runs[idx] = {
    ...runs[idx],
    status: updateData.status !== undefined ? updateData.status : runs[idx].status,
    videoUrl: updateData.videoUrl !== undefined ? updateData.videoUrl : runs[idx].videoUrl,
    updatedAt: now,
  };
  writeJsonFile('video_runs.json', runs);
  return runs[idx];
}

async function userOwnsVideoUrl(userId, videoUrl) {
  if (!userId || !videoUrl) return false;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `SELECT 1 FROM projects WHERE user_id = $1 AND video_url = $2
       UNION
       SELECT 1 FROM video_runs WHERE user_id = $1 AND video_url = $2
       LIMIT 1`,
      [userId, videoUrl]
    );
    return (res.rowCount || 0) > 0;
  }
  const projects = readJsonFile('projects.json', []);
  if (projects.some((p) => p.userId === userId && p.videoUrl === videoUrl)) return true;
  const runs = readJsonFile('video_runs.json', []);
  return runs.some((r) => r.userId === userId && r.videoUrl === videoUrl);
}

/** A render link this user's own video run produced (video_runs only: a project row can be written by its owner). */
async function userRenderedVideoUrl(userId, videoUrl) {
  if (!userId || !videoUrl) return false;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query('SELECT 1 FROM video_runs WHERE user_id = $1 AND video_url = $2 LIMIT 1', [userId, videoUrl]);
    return (res.rowCount || 0) > 0;
  }
  return readJsonFile('video_runs.json', []).some((r) => r.userId === userId && r.videoUrl === videoUrl);
}

// projects.video_storage_key is added by hand once approved (it is the teammate's live database): until then the
// stored copy is still made, but Postgres doesn't record it and the app plays the render link as before.
let pgStorageColumn = null;
async function pgHasVideoStorageColumn(pool) {
  if (pgStorageColumn !== null) return pgStorageColumn;
  const res = await pool.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'projects' AND column_name = 'video_storage_key' LIMIT 1"
  );
  pgStorageColumn = (res.rowCount || 0) > 0;
  if (!pgStorageColumn) console.warn('[video storage] projects.video_storage_key does not exist yet: stored copies are made but not recorded');
  return pgStorageColumn;
}

/** Record where this project's video copy went. Server-side only: called after a successful upload. */
async function setProjectVideoStorage(projectId, userId, { key, bytes = null } = {}) {
  if (!projectId || !userId || !key) return false;
  const now = new Date().toISOString();
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    if (!(await pgHasVideoStorageColumn(pool))) return false;
    const res = await pool.query('UPDATE projects SET video_storage_key = $3 WHERE id = $1 AND user_id = $2', [projectId, userId, key]);
    return (res.rowCount || 0) > 0;
  }
  const projects = readJsonFile('projects.json', []);
  const idx = projects.findIndex((p) => p.id === projectId && p.userId === userId);
  if (idx < 0) return false;
  projects[idx] = { ...projects[idx], videoStorageKey: key, videoStoredAt: now, videoStorageBytes: bytes };
  writeJsonFile('projects.json', projects);
  return true;
}

// ---------- Feedback submissions ----------
// Every submission is stored, whether or not its email goes out. On Postgres they go to feedback_submissions once
// that table exists. It is NOT created automatically (database changes are approved first): FEEDBACK_TABLE_SQL is
// the proposed DDL. Until it exists — and on the file store, or if a Postgres write fails — they go to
// feedback.json in the data folder, so a report is never lost.
const FEEDBACK_TABLE_SQL = `CREATE TABLE IF NOT EXISTS feedback_submissions (
  id VARCHAR(255) PRIMARY KEY,
  user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT,
  user_email TEXT,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  context JSONB DEFAULT '{}'::jsonb,
  attachments JSONB DEFAULT '[]'::jsonb,
  email_status TEXT,
  email_id TEXT,
  email_error TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback_submissions(user_id);
ALTER TABLE feedback_submissions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE feedback_submissions FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE feedback_submissions FROM authenticated; END IF;
END $$;`;

let pgFeedbackTable = null;
async function pgHasFeedbackTable(pool) {
  if (pgFeedbackTable === true) return true;
  const res = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_name = 'feedback_submissions' LIMIT 1");
  pgFeedbackTable = (res.rowCount || 0) > 0;
  if (!pgFeedbackTable) console.warn('[feedback] Postgres has no feedback_submissions table yet: submissions are saved to feedback.json in the data folder (see FEEDBACK_TABLE_SQL in engine/db.js)');
  return pgFeedbackTable;
}

function saveFeedbackToFile(record) {
  const list = readJsonFile('feedback.json', []);
  list.push(record);
  writeJsonFile('feedback.json', list);
  return { stored: 'file' };
}

/** Store one feedback submission. Returns { stored: 'postgres' | 'file' }; throws only if neither could be written. */
async function saveFeedback(record) {
  const now = new Date().toISOString();
  const rec = { emailStatus: 'pending', emailId: null, emailError: null, createdAt: now, updatedAt: now, ...record };
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePgTables();
      if (await pgHasFeedbackTable(pool)) {
        await pool.query(
          `INSERT INTO feedback_submissions (id, user_id, user_name, user_email, category, message, context, attachments, email_status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
          [rec.id, rec.userId || null, rec.userName || null, rec.userEmail || null, rec.category, rec.message, JSON.stringify(rec.context || {}), JSON.stringify(rec.attachments || []), rec.emailStatus, now]
        );
        return { stored: 'postgres' };
      }
    } catch (err) {
      console.error('[feedback] could not save to Postgres, saving to the data folder instead:', err.message);
    }
  }
  return saveFeedbackToFile(rec);
}

/** Record what happened to a stored submission's email: { emailStatus, emailId, emailError }. Best-effort. */
async function updateFeedbackEmail(id, { emailStatus, emailId = null, emailError = null } = {}, where = null) {
  const now = new Date().toISOString();
  const pool = getPgPool();
  if (pool && where !== 'file') {
    try {
      if (await pgHasFeedbackTable(pool)) {
        const res = await pool.query('UPDATE feedback_submissions SET email_status = $2, email_id = $3, email_error = $4, updated_at = $5 WHERE id = $1', [id, emailStatus, emailId, emailError, now]);
        if ((res.rowCount || 0) > 0) return true;
      }
    } catch (err) {
      console.error('[feedback] could not record the email status in Postgres:', err.message);
    }
  }
  const list = readJsonFile('feedback.json', []);
  const idx = list.findIndex((f) => f.id === id);
  if (idx === -1) return false;
  list[idx] = { ...list[idx], emailStatus, emailId, emailError, updatedAt: now };
  writeJsonFile('feedback.json', list);
  return true;
}

/** One stored submission (Postgres first, then the data folder). */
async function getFeedbackById(id) {
  const pool = getPgPool();
  if (pool) {
    try {
      if (await pgHasFeedbackTable(pool)) {
        const res = await pool.query('SELECT * FROM feedback_submissions WHERE id = $1', [id]);
        const r = res.rows[0];
        if (r) {
          return {
            id: r.id, userId: r.user_id, userName: r.user_name, userEmail: r.user_email, category: r.category, message: r.message,
            context: r.context || {}, attachments: r.attachments || [], emailStatus: r.email_status, emailId: r.email_id,
            emailError: r.email_error, createdAt: r.created_at, updatedAt: r.updated_at,
          };
        }
      }
    } catch (err) {
      console.error('[feedback] could not read from Postgres:', err.message);
    }
  }
  return readJsonFile('feedback.json', []).find((f) => f.id === id) || null;
}

async function isVideoUrlRegistered(videoUrl) {
  if (!videoUrl) return false;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `SELECT 1 FROM projects WHERE video_url = $1
       UNION
       SELECT 1 FROM video_runs WHERE video_url = $1
       LIMIT 1`,
      [videoUrl]
    );
    return (res.rowCount || 0) > 0;
  }
  const projects = readJsonFile('projects.json', []);
  if (projects.some((p) => p.videoUrl === videoUrl)) return true;
  const runs = readJsonFile('video_runs.json', []);
  return runs.some((r) => r.videoUrl === videoUrl);
}

// ----------------------------------------------------
// EMAIL VERIFICATION TOKEN & STATUS METHODS
// ----------------------------------------------------

function hashVerificationToken(token) {
  if (!token || typeof token !== 'string') return null;
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

async function createEmailVerificationToken(userId, options = {}) {
  if (!userId) throw new Error('userId is required');
  const user = await findUserById(userId);
  if (!user) throw new Error('User not found');

  const expiresInMinutes = options.expiresInMinutes !== undefined
    ? Number(options.expiresInMinutes)
    : (options.expiresInHours !== undefined ? Number(options.expiresInHours) * 60 : 30);

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashVerificationToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInMinutes * 60 * 1000);
  const id = `evt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    // Invalidate any existing unused token for this user to guarantee only one outstanding token
    await pool.query(
      'UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [userId]
    );
    await pool.query(
      'INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, userId, tokenHash, expiresAt.toISOString(), now.toISOString()]
    );
    return {
      id,
      userId,
      rawToken,
      tokenHash,
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString(),
    };
  }

  // JSON fallback
  const tokens = readJsonFile('email_verification_tokens.json', []);
  const nowDate = now.toISOString();
  for (const t of tokens) {
    if (t.userId === userId && !t.usedAt) {
      t.usedAt = nowDate;
    }
  }
  const tokenRecord = {
    id,
    userId,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    usedAt: null,
    createdAt: nowDate,
  };
  tokens.push(tokenRecord);
  writeJsonFile('email_verification_tokens.json', tokens);

  return {
    id,
    userId,
    rawToken,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: nowDate,
  };
}

async function getVerificationTokenByHash(tokenHash) {
  if (!tokenHash) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT id, user_id, token_hash, expires_at, used_at, created_at FROM email_verification_tokens WHERE token_hash = $1',
      [tokenHash]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : r.expires_at,
      usedAt: r.used_at ? (r.used_at instanceof Date ? r.used_at.toISOString() : r.used_at) : null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const tokens = readJsonFile('email_verification_tokens.json', []);
  const t = tokens.find((x) => x.tokenHash === tokenHash);
  if (!t) return null;
  return { ...t };
}

async function getActiveVerificationTokenForUser(userId) {
  if (!userId) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `SELECT id, user_id, token_hash, expires_at, used_at, created_at
       FROM email_verification_tokens
       WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : r.expires_at,
      usedAt: null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const tokens = readJsonFile('email_verification_tokens.json', []);
  const now = new Date().toISOString();
  const active = tokens.filter(
    (x) => x.userId === userId && !x.usedAt && x.expiresAt > now
  );
  if (!active.length) return null;
  return { ...active[active.length - 1] };
}

async function getLatestVerificationTokenForUser(userId) {
  if (!userId) return null;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `SELECT id, user_id, token_hash, expires_at, used_at, created_at
       FROM email_verification_tokens
       WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : r.expires_at,
      usedAt: r.used_at ? (r.used_at instanceof Date ? r.used_at.toISOString() : r.used_at) : null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  const tokens = readJsonFile('email_verification_tokens.json', []);
  const userTokens = tokens.filter((x) => x.userId === userId);
  if (!userTokens.length) return null;
  return { ...userTokens[userTokens.length - 1] };
}

async function markEmailAsVerified(arg1, arg2) {
  let userId = null;
  let tokenInput = null;

  if (typeof arg1 === 'object' && arg1 !== null) {
    userId = arg1.userId || null;
    tokenInput = arg1.tokenHash || arg1.rawToken || arg1.token || null;
  } else if (arguments.length >= 2) {
    userId = arg1 || null;
    tokenInput = arg2;
  } else if (typeof arg1 === 'string') {
    tokenInput = arg1;
  }

  if (!tokenInput || typeof tokenInput !== 'string' || !tokenInput.trim()) {
    throw new Error('Verification token is required');
  }

  const trimmedToken = tokenInput.trim();
  const hashedCandidate = hashVerificationToken(trimmedToken);
  const now = new Date();

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();

    // Atomic consumption & verification CTE:
    // Guarantees token existence, non-expired, unused, user match (if provided), and atomic consumption.
    // In PostgreSQL, row locking prevents any race conditions or token reuse across concurrent requests.
    const res = await pool.query(
      `WITH consumed_token AS (
         UPDATE email_verification_tokens
         SET used_at = NOW()
         WHERE (token_hash = $1 OR token_hash = $2)
           AND ($3::text IS NULL OR user_id = $3)
           AND used_at IS NULL
           AND expires_at > NOW()
         RETURNING user_id, token_hash
       )
       UPDATE users u
       SET email_verified = TRUE, email_verified_at = NOW()
       FROM consumed_token ct
       WHERE u.id = ct.user_id
       RETURNING u.id, u.email, u.name, u.avatar, u.email_verified, u.email_verified_at, u.onboarding_state, u.created_at`,
      [trimmedToken, hashedCandidate, userId]
    );

    if (res.rows.length > 0) {
      const r = res.rows[0];
      return {
        id: r.id,
        email: r.email,
        name: r.name,
        avatar: r.avatar || null,
        emailVerified: Boolean(r.email_verified),
        emailVerifiedAt: r.email_verified_at instanceof Date ? r.email_verified_at.toISOString() : r.email_verified_at,
        onboardingState: normalizeOnboardingState(r.onboarding_state),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
      };
    }

    // CTE returned 0 rows -> diagnose specific failure reason
    const check = await pool.query(
      'SELECT id, user_id, token_hash, expires_at, used_at FROM email_verification_tokens WHERE token_hash = $1 OR token_hash = $2 LIMIT 1',
      [trimmedToken, hashedCandidate]
    );

    if (!check.rows.length) {
      throw new Error('Verification token not found');
    }

    const tok = check.rows[0];
    if (userId && tok.user_id !== userId) {
      throw new Error('Verification token does not match user');
    }
    if (tok.used_at) {
      throw new Error('Verification token has already been used');
    }
    if (new Date(tok.expires_at) <= new Date()) {
      throw new Error('Verification token has expired');
    }

    throw new Error('Verification token could not be consumed');
  }

  // JSON fallback implementation
  const tokens = readJsonFile('email_verification_tokens.json', []);
  const tok = tokens.find(
    (x) => x.tokenHash === trimmedToken || (hashedCandidate && x.tokenHash === hashedCandidate)
  );

  if (!tok) {
    throw new Error('Verification token not found');
  }
  if (userId && tok.userId !== userId) {
    throw new Error('Verification token does not match user');
  }
  if (tok.usedAt) {
    throw new Error('Verification token has already been used');
  }
  if (new Date(tok.expiresAt) <= now) {
    throw new Error('Verification token has expired');
  }

  // Atomically mark token as used and user as verified
  tok.usedAt = now.toISOString();
  writeJsonFile('email_verification_tokens.json', tokens);

  const users = readJsonFile('users.json', []);
  const u = users.find((x) => x.id === tok.userId);
  if (!u) {
    throw new Error('User not found');
  }

  u.emailVerified = true;
  u.emailVerifiedAt = now.toISOString();
  writeJsonFile('users.json', users);

  return {
    id: u.id,
    email: u.email,
    name: u.name,
    avatar: u.avatar || null,
    emailVerified: true,
    emailVerifiedAt: u.emailVerifiedAt,
    onboardingState: normalizeOnboardingState(u.onboardingState),
    createdAt: u.createdAt,
  };
}

// ----------------------------------------------------
// PASSWORD RESET TOKENS
// Same scheme as email verification: a random token is emailed, only its SHA-256 is stored, it expires
// (30 minutes by default), it works once, and issuing a new one invalidates any earlier unused one.
// ----------------------------------------------------

const MIN_PASSWORD_LENGTH = 6; // same rule as createUser

function mapResetTokenRow(r) {
  return {
    id: r.id,
    userId: r.user_id,
    tokenHash: r.token_hash,
    expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : r.expires_at,
    usedAt: r.used_at ? (r.used_at instanceof Date ? r.used_at.toISOString() : r.used_at) : null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
  };
}

async function createPasswordResetToken(userId, options = {}) {
  if (!userId) throw new Error('userId is required');
  const user = await findUserById(userId);
  if (!user) throw new Error('User not found');

  const expiresInMinutes = options.expiresInMinutes !== undefined ? Number(options.expiresInMinutes) : 30;
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashVerificationToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInMinutes * 60 * 1000);
  const id = `prt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [userId]);
    await pool.query(
      'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, userId, tokenHash, expiresAt.toISOString(), now.toISOString()]
    );
    return { id, userId, rawToken, expiresAt: expiresAt.toISOString(), createdAt: now.toISOString() };
  }

  const tokens = readJsonFile('password_reset_tokens.json', []);
  const nowIso = now.toISOString();
  for (const t of tokens) {
    if (t.userId === userId && !t.usedAt) t.usedAt = nowIso;
  }
  tokens.push({ id, userId, tokenHash, expiresAt: expiresAt.toISOString(), usedAt: null, createdAt: nowIso });
  writeJsonFile('password_reset_tokens.json', tokens);
  return { id, userId, rawToken, expiresAt: expiresAt.toISOString(), createdAt: nowIso };
}

async function getLatestPasswordResetTokenForUser(userId) {
  if (!userId) return null;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT id, user_id, token_hash, expires_at, used_at, created_at FROM password_reset_tokens WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [userId]
    );
    return res.rows.length ? mapResetTokenRow(res.rows[0]) : null;
  }
  const tokens = readJsonFile('password_reset_tokens.json', []).filter((t) => t.userId === userId);
  return tokens.length ? { ...tokens[tokens.length - 1] } : null;
}

// Look a raw token up by its hash only (a stored hash is never accepted as a token)
async function findPasswordResetToken(rawToken) {
  const tokenHash = hashVerificationToken(String(rawToken || ''));
  if (!tokenHash) return null;
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'SELECT id, user_id, token_hash, expires_at, used_at, created_at FROM password_reset_tokens WHERE token_hash = $1',
      [tokenHash]
    );
    return res.rows.length ? mapResetTokenRow(res.rows[0]) : null;
  }
  const t = readJsonFile('password_reset_tokens.json', []).find((x) => x.tokenHash === tokenHash);
  return t ? { ...t } : null;
}

// 'valid' | 'expired' | 'used' | 'invalid', so the reset screen can show the right state up front
async function checkPasswordResetToken(rawToken) {
  const tok = await findPasswordResetToken(rawToken);
  if (!tok) return 'invalid';
  if (tok.usedAt) return 'used';
  if (new Date(tok.expiresAt) <= new Date()) return 'expired';
  return 'valid';
}

// Use a reset token: set the new password and consume the token atomically (it works exactly once),
// mark the email verified (the link proves the user owns the inbox) and sign the user out everywhere.
// Throws an Error whose .code is TOKEN_INVALID | TOKEN_EXPIRED | TOKEN_ALREADY_USED | WEAK_PASSWORD.
async function resetPasswordWithToken(rawToken, newPassword) {
  const fail = (code, message) => Object.assign(new Error(message), { code });
  if (!newPassword || String(newPassword).length < MIN_PASSWORD_LENGTH) {
    throw fail('WEAK_PASSWORD', `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const tokenHash = hashVerificationToken(String(rawToken || ''));
  if (!tokenHash) throw fail('TOKEN_INVALID', 'This password reset link is invalid.');
  const { hash, salt } = hashPassword(String(newPassword));

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      `WITH consumed_token AS (
         UPDATE password_reset_tokens
         SET used_at = NOW()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING user_id
       )
       UPDATE users u
       SET password_hash = $2, salt = $3, email_verified = TRUE, email_verified_at = COALESCE(u.email_verified_at, NOW())
       FROM consumed_token ct
       WHERE u.id = ct.user_id
       RETURNING u.id, u.email, u.name, u.avatar, u.email_verified, u.email_verified_at, u.onboarding_state, u.created_at`,
      [tokenHash, hash, salt]
    );
    if (!res.rows.length) {
      const state = await checkPasswordResetToken(rawToken);
      if (state === 'expired') throw fail('TOKEN_EXPIRED', 'This password reset link has expired.');
      if (state === 'used') throw fail('TOKEN_ALREADY_USED', 'This password reset link has already been used.');
      throw fail('TOKEN_INVALID', 'This password reset link is invalid.');
    }
    const r = res.rows[0];
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [r.id]);
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      avatar: r.avatar || null,
      emailVerified: Boolean(r.email_verified),
      emailVerifiedAt: r.email_verified_at instanceof Date ? r.email_verified_at.toISOString() : r.email_verified_at,
      onboardingState: normalizeOnboardingState(r.onboarding_state),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    };
  }

  // JSON fallback: read, check and write with no await in between, so one process can't double-use a token
  const tokens = readJsonFile('password_reset_tokens.json', []);
  const tok = tokens.find((x) => x.tokenHash === tokenHash);
  if (!tok) throw fail('TOKEN_INVALID', 'This password reset link is invalid.');
  if (tok.usedAt) throw fail('TOKEN_ALREADY_USED', 'This password reset link has already been used.');
  if (new Date(tok.expiresAt) <= new Date()) throw fail('TOKEN_EXPIRED', 'This password reset link has expired.');
  const users = readJsonFile('users.json', []);
  const idx = users.findIndex((u) => u.id === tok.userId);
  if (idx < 0) throw fail('TOKEN_INVALID', 'This password reset link is invalid.');
  const nowIso = new Date().toISOString();
  tok.usedAt = nowIso;
  users[idx] = { ...users[idx], passwordHash: hash, salt, emailVerified: true, emailVerifiedAt: users[idx].emailVerifiedAt || nowIso };
  writeJsonFile('password_reset_tokens.json', tokens);
  writeJsonFile('users.json', users);
  writeJsonFile('sessions.json', readJsonFile('sessions.json', []).filter((x) => x.userId !== tok.userId));
  const u = users[idx];
  return { id: u.id, email: u.email, name: u.name, avatar: u.avatar || null, emailVerified: true, emailVerifiedAt: u.emailVerifiedAt, onboardingState: normalizeOnboardingState(u.onboardingState), createdAt: u.createdAt };
}

// Signed-in password change: the current password must match. Every other session for the user is
// signed out; the session making the change (keepSessionToken) stays signed in.
// Throws an Error whose .code is USER_NOT_FOUND | WRONG_PASSWORD | WEAK_PASSWORD | SAME_PASSWORD.
async function changePassword(userId, currentPassword, newPassword, keepSessionToken = null) {
  const fail = (code, message) => Object.assign(new Error(message), { code });
  const user = await findUserById(userId);
  if (!user) throw fail('USER_NOT_FOUND', 'Account not found.');
  // an account made with Google has no current password to check: it sets one through the emailed reset link
  if (!hasPassword(user)) {
    throw fail('NO_PASSWORD', 'Your account signs in with Google and has no password yet. To add one, log out and choose "Forgot password?" — we\'ll email you a link to set it.');
  }
  if (!currentPassword || !user.passwordHash || !user.salt
      || !verifyPassword(String(currentPassword), user.passwordHash, user.salt)) {
    throw fail('WRONG_PASSWORD', 'Your current password is incorrect.');
  }
  if (!newPassword || String(newPassword).length < MIN_PASSWORD_LENGTH) {
    throw fail('WEAK_PASSWORD', `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (String(newPassword) === String(currentPassword)) {
    throw fail('SAME_PASSWORD', 'Choose a password different from your current one.');
  }
  const { hash, salt } = hashPassword(String(newPassword));

  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('UPDATE users SET password_hash = $1, salt = $2 WHERE id = $3', [hash, salt, userId]);
    await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token NOT IN ($2, $3)', [userId, keepSessionToken || '', storedToken(keepSessionToken || '')]);
    return true;
  }

  const users = readJsonFile('users.json', []);
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) throw fail('USER_NOT_FOUND', 'Account not found.');
  users[idx] = { ...users[idx], passwordHash: hash, salt };
  writeJsonFile('users.json', users);
  writeJsonFile(
    'sessions.json',
    readJsonFile('sessions.json', []).filter((s) => s.userId !== userId || (keepSessionToken && [keepSessionToken, storedToken(keepSessionToken)].includes(s.token)))
  );
  return true;
}

// ----------------------------------------------------
// CREDITS (engine/credits.js holds the rules)
// ----------------------------------------------------
// The server makes these tables when it starts (server.js), adding what is missing and changing nothing that exists.
// Without them a render is refused rather than given away. (kind, ref) is unique, so no payment, free grant or refund
// can count twice.
const CREDITS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS credit_ledger (
  id VARCHAR(255) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(32) NOT NULL CHECK (kind IN ('signup', 'purchase', 'grant', 'promo', 'code_off', 'code_on', 'hold', 'refund')),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  ref VARCHAR(255) NOT NULL,
  run_id VARCHAR(255),
  note TEXT,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user ON credit_ledger(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_run ON credit_ledger(run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_ledger_open ON credit_ledger(created_at) WHERE kind = 'hold' AND settled_at IS NULL;
CREATE TABLE IF NOT EXISTS promo_codes (
  code VARCHAR(40) PRIMARY KEY,
  credits INTEGER NOT NULL CHECK (credits > 0),
  max_uses INTEGER NOT NULL CHECK (max_uses > 0),
  used INTEGER NOT NULL DEFAULT 0 CHECK (used <= max_uses),
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT,
  sent_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS promo_switched_off (
  user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code VARCHAR(40) NOT NULL,
  taken INTEGER NOT NULL CHECK (taken >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, code)
);
ALTER TABLE promo_switched_off ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS account_blocks (
  user_id VARCHAR(255) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT,
  blocked_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS app_settings (
  name VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS admin_users (
  email VARCHAR(255) PRIMARY KEY,
  added_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS admin_log (
  id VARCHAR(255) PRIMARY KEY,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_log_time ON admin_log(created_at);
ALTER TABLE admin_log ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS service_alerts (
  id VARCHAR(255) PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  message TEXT,
  users TEXT NOT NULL DEFAULT '',
  times INTEGER NOT NULL DEFAULT 1,
  first_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fixed_at TIMESTAMPTZ,
  fixed_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_alerts_open ON service_alerts(provider, kind) WHERE fixed_at IS NULL;
ALTER TABLE service_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_codes ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE credit_ledger, promo_codes, account_blocks, admin_log, admin_users, app_settings, promo_switched_off, service_alerts FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE credit_ledger, promo_codes, account_blocks, admin_log, admin_users, app_settings, promo_switched_off, service_alerts FROM authenticated; END IF;
END $$;`;

const LEDGER = 'credit_ledger.json';
const PROMO_CODES = 'promo_codes.json';
const newLedgerId = () => `crd_${crypto.randomBytes(12).toString('hex')}`;
const isoTime = (v) => (v instanceof Date ? v.toISOString() : v);

async function createCreditsTable() {
  const pool = getPgPool();
  if (!pool) return false; // the file store needs no setup
  await ensurePgTables();
  await pool.query(CREDITS_TABLE_SQL);
  return true;
}

// One user's credits change one at a time: the user's row is locked until the change is saved
async function withUserLocked(pool, userId, fn) {
  await ensurePgTables();
  return withClient(pool, async (client) => {
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    }
  });
}

/** Add credits. Returns false, adding nothing, when this (kind, ref) was already added. */
async function addCredits({ userId, kind, amount, ref, note = '' }) {
  if (!['signup', 'purchase', 'grant'].includes(kind) || !userId || !ref || !Number.isInteger(amount) || amount === 0) throw new Error('addCredits: invalid entry');
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query(
      'INSERT INTO credit_ledger (id, user_id, kind, amount, ref, note) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (kind, ref) DO NOTHING',
      [newLedgerId(), userId, kind, amount, ref, note]
    );
    return res.rowCount > 0;
  }
  const rows = readJsonFile(LEDGER, []);
  if (rows.some((r) => r.kind === kind && r.ref === ref)) return false;
  rows.push({ id: newLedgerId(), userId, kind, amount, ref, runId: null, note, settledAt: null, createdAt: new Date().toISOString() });
  writeJsonFile(LEDGER, rows);
  return true;
}

const PG_BALANCE = 'SELECT COALESCE(SUM(amount), 0)::int AS n FROM credit_ledger WHERE user_id = $1';
const fileBalance = (rows, userId) => rows.reduce((n, r) => (r.userId === userId ? n + r.amount : n), 0);

async function getCreditBalance(userId) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    return (await pool.query(PG_BALANCE, [userId])).rows[0].n;
  }
  return fileBalance(readJsonFile(LEDGER, []), userId);
}

/** The user's latest entries, newest first. */
async function getCreditHistory(userId, limit = 50) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query('SELECT kind, amount, note, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2', [userId, limit]);
    return res.rows.map((r) => ({ kind: r.kind, amount: r.amount, note: r.note || '', createdAt: isoTime(r.created_at) }));
  }
  return readJsonFile(LEDGER, []).filter((r) => r.userId === userId).reverse().slice(0, limit)
    .map(({ kind, amount, note, createdAt }) => ({ kind, amount, note, createdAt }));
}

/** Take `amount` if the user has it: { ok, balance }, the balance being what they had (not enough) or have left. */
async function holdCredits({ userId, amount, ref, note = '' }) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('holdCredits: invalid amount');
  const pool = getPgPool();
  if (pool) {
    return withUserLocked(pool, userId, async (client) => {
      const balance = (await client.query(PG_BALANCE, [userId])).rows[0].n;
      if (balance < amount) return { ok: false, balance };
      await client.query("INSERT INTO credit_ledger (id, user_id, kind, amount, ref, note) VALUES ($1, $2, 'hold', $3, $4, $5)", [newLedgerId(), userId, -amount, ref, note]);
      return { ok: true, balance: balance - amount };
    });
  }
  // file store: read, check and write with no await in between, so one process can't spend a credit twice
  const rows = readJsonFile(LEDGER, []);
  const balance = fileBalance(rows, userId);
  if (balance < amount) return { ok: false, balance };
  rows.push({ id: newLedgerId(), userId, kind: 'hold', amount: -amount, ref, runId: null, note, settledAt: null, createdAt: new Date().toISOString() });
  writeJsonFile(LEDGER, rows);
  return { ok: true, balance: balance - amount };
}

/** Remember which render a hold paid for. */
async function linkCreditHold(ref, runId) {
  const pool = getPgPool();
  if (pool) return (await pool.query("UPDATE credit_ledger SET run_id = $2 WHERE kind = 'hold' AND ref = $1", [ref, runId])).rowCount > 0;
  const rows = readJsonFile(LEDGER, []);
  const h = rows.find((r) => r.kind === 'hold' && r.ref === ref);
  if (!h) return false;
  h.runId = runId;
  writeJsonFile(LEDGER, rows);
  return true;
}

/** The video arrived: the hold is final and can no longer be refunded. */
async function settleCreditHold(runId) {
  const pool = getPgPool();
  if (pool) return (await pool.query("UPDATE credit_ledger SET settled_at = NOW() WHERE kind = 'hold' AND run_id = $1 AND settled_at IS NULL", [runId])).rowCount > 0;
  const rows = readJsonFile(LEDGER, []);
  const h = rows.find((r) => r.kind === 'hold' && r.runId === runId && !r.settledAt);
  if (!h) return false;
  h.settledAt = new Date().toISOString();
  writeJsonFile(LEDGER, rows);
  return true;
}

/** Give a hold back, found by its ref or its render. False when there is no open hold: refunded or delivered already. */
async function refundCreditHold({ ref = null, runId = null }, note = '') {
  if (!ref && !runId) return false;
  const pool = getPgPool();
  if (pool) {
    // one statement: whichever of a refund and a settle closes the hold first wins, and the other does nothing
    const res = await pool.query(
      `WITH closed AS (
         UPDATE credit_ledger SET settled_at = NOW()
         WHERE kind = 'hold' AND settled_at IS NULL AND (ref = $1 OR run_id = $2)
         RETURNING user_id, amount, ref, run_id
       )
       INSERT INTO credit_ledger (id, user_id, kind, amount, ref, run_id, note)
       SELECT $3, user_id, 'refund', -amount, ref, run_id, $4 FROM closed`,
      [ref, runId, newLedgerId(), note]
    );
    return res.rowCount > 0;
  }
  const rows = readJsonFile(LEDGER, []);
  const h = rows.find((r) => r.kind === 'hold' && !r.settledAt && (ref ? r.ref === ref : r.runId === runId));
  if (!h) return false;
  const now = new Date().toISOString();
  h.settledAt = now;
  rows.push({ id: newLedgerId(), userId: h.userId, kind: 'refund', amount: -h.amount, ref: h.ref, runId: h.runId, note, settledAt: null, createdAt: now });
  writeJsonFile(LEDGER, rows);
  return true;
}

/** Holds made before a moment that are neither delivered nor refunded, oldest first. */
async function getOpenCreditHolds(beforeISO, limit = 100) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query("SELECT ref, run_id, created_at FROM credit_ledger WHERE kind = 'hold' AND settled_at IS NULL AND created_at <= $1 ORDER BY created_at LIMIT $2", [beforeISO, limit]);
    return res.rows.map((r) => ({ ref: r.ref, runId: r.run_id, createdAt: isoTime(r.created_at) }));
  }
  return readJsonFile(LEDGER, []).filter((r) => r.kind === 'hold' && !r.settledAt && r.createdAt <= beforeISO).slice(0, limit)
    .map(({ ref, runId, createdAt }) => ({ ref, runId, createdAt }));
}

// ---------- promo codes ----------
// `used` is kept on the code itself, not counted from the ledger, so deleting an account doesn't free up a use.

async function createPromoCode({ code, credits, maxUses, expiresAt = null, note = '', sentTo = '' }) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query('INSERT INTO promo_codes (code, credits, max_uses, expires_at, note, sent_to) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (code) DO NOTHING', [code, credits, maxUses, expiresAt, note, sentTo]);
    return res.rowCount > 0;
  }
  const codes = readJsonFile(PROMO_CODES, []);
  if (codes.some((c) => c.code === code)) return false;
  codes.push({ code, credits, maxUses, used: 0, expiresAt, active: true, note, sentTo, createdAt: new Date().toISOString() });
  writeJsonFile(PROMO_CODES, codes);
  return true;
}

async function listPromoCodes() {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    return (await pool.query('SELECT * FROM promo_codes ORDER BY created_at')).rows
      .map((r) => ({ code: r.code, credits: r.credits, maxUses: r.max_uses, used: r.used, expiresAt: isoTime(r.expires_at), active: r.active, note: r.note || '', sentTo: r.sent_to || '' }));
  }
  return readJsonFile(PROMO_CODES, []);
}

async function setPromoCodeActive(code, active) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    return (await pool.query('UPDATE promo_codes SET active = $2 WHERE code = $1', [code, active])).rowCount > 0;
  }
  const codes = readJsonFile(PROMO_CODES, []);
  const c = codes.find((x) => x.code === code);
  if (!c) return false;
  c.active = active;
  writeJsonFile(PROMO_CODES, codes);
  return true;
}

// 'unknown' covers a stopped code too: a guesser learns nothing from it
function promoProblem(c, alreadyUsed) {
  if (!c || !c.active) return 'unknown';
  if (alreadyUsed) return 'already_used';
  if (c.expiresAt && Date.parse(c.expiresAt) <= Date.now()) return 'expired';
  if (c.used >= c.maxUses) return 'used_up';
  return null;
}

/** Use a code, once per user and never past its limit: { credits } or { problem }. */
async function redeemPromoCode(userId, code) {
  const ref = `${code}:${userId}`;
  const pool = getPgPool();
  if (pool) {
    return withUserLocked(pool, userId, async (client) => {
      const r = (await client.query('SELECT * FROM promo_codes WHERE code = $1 FOR UPDATE', [code])).rows[0];
      const c = r && { credits: r.credits, maxUses: r.max_uses, used: r.used, expiresAt: isoTime(r.expires_at), active: r.active };
      const before = (await client.query("SELECT 1 FROM credit_ledger WHERE kind = 'promo' AND ref = $1", [ref])).rowCount > 0;
      const problem = promoProblem(c, before);
      if (problem) return { problem };
      await client.query("INSERT INTO credit_ledger (id, user_id, kind, amount, ref, note) VALUES ($1, $2, 'promo', $3, $4, $5)", [newLedgerId(), userId, c.credits, ref, `Code ${code}`]);
      await client.query('UPDATE promo_codes SET used = used + 1 WHERE code = $1', [code]);
      return { credits: c.credits };
    });
  }
  const codes = readJsonFile(PROMO_CODES, []);
  const rows = readJsonFile(LEDGER, []);
  const c = codes.find((x) => x.code === code);
  const problem = promoProblem(c, rows.some((r) => r.kind === 'promo' && r.ref === ref));
  if (problem) return { problem };
  c.used += 1;
  rows.push({ id: newLedgerId(), userId, kind: 'promo', amount: c.credits, ref, runId: null, note: `Code ${code}`, settledAt: null, createdAt: new Date().toISOString() });
  writeJsonFile(PROMO_CODES, codes);
  writeJsonFile(LEDGER, rows);
  return { credits: c.credits };
}

// ---------- blocked accounts (engine/admin.js) ----------
// A block is a row here plus the account's sessions deleted; createSession() is the one door back in, and it is shut.
const ACCOUNT_BLOCKS = 'account_blocks.json';
let pgBlocksTable = false; // remembered once seen: the table is made by the soft-launch setup
async function pgHasBlocksTable(pool) {
  if (!pgBlocksTable) pgBlocksTable = Boolean((await pool.query("SELECT to_regclass('account_blocks') AS t")).rows[0].t);
  return pgBlocksTable;
}

async function isAccountBlocked(userId) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    return (await pgHasBlocksTable(pool)) && (await pool.query('SELECT 1 FROM account_blocks WHERE user_id = $1', [userId])).rowCount > 0;
  }
  return readJsonFile(ACCOUNT_BLOCKS, []).some((b) => b.userId === userId);
}

async function blockAccount(userId, { reason = '', by = '' } = {}) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('INSERT INTO account_blocks (user_id, reason, blocked_by) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, blocked_by = EXCLUDED.blocked_by', [userId, reason, by]);
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    return;
  }
  const blocks = readJsonFile(ACCOUNT_BLOCKS, []).filter((b) => b.userId !== userId);
  blocks.push({ userId, reason, blockedBy: by, createdAt: new Date().toISOString() });
  writeJsonFile(ACCOUNT_BLOCKS, blocks);
  writeJsonFile('sessions.json', readJsonFile('sessions.json', []).filter((s) => s.userId !== userId));
}

async function unblockAccount(userId) {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    await pool.query('DELETE FROM account_blocks WHERE user_id = $1', [userId]);
    return;
  }
  writeJsonFile(ACCOUNT_BLOCKS, readJsonFile(ACCOUNT_BLOCKS, []).filter((b) => b.userId !== userId));
}

// ---------- what the admin page reads ----------
// No briefs, scripts or videos: only who has an account and what it has used.

/** Have the soft-launch tables (credits, codes, blocks) been made? The file store needs none. */
async function hasSoftLaunchTables() {
  const pool = getPgPool();
  if (!pool) return true;
  await ensurePgTables();
  const r = (await pool.query("SELECT to_regclass('credit_ledger') AS a, to_regclass('promo_codes') AS b, to_regclass('account_blocks') AS c, to_regclass('admin_log') AS d, to_regclass('promo_switched_off') AS e, to_regclass('admin_users') AS f, to_regclass('app_settings') AS g")).rows[0];
  return Boolean(r.a && r.b && r.c && r.d && r.e && r.f && r.g);
}

/** Every account with its numbers, newest first. Read whole: the page is for a soft launch, not for millions. */
async function adminAccounts() {
  const pool = getPgPool();
  if (pool) {
    const extra = await hasSoftLaunchTables();
    const res = await pool.query(`
      SELECT u.id, u.email, u.name, u.email_verified, u.created_at, s.last_sign_in,
             COALESCE(b.n, 0)::int AS businesses, COALESCE(p.n, 0)::int AS projects,
             ${extra ? 'COALESCE(c.balance, 0)::int AS credits, k.created_at AS blocked_at, k.reason AS blocked_reason' : '0 AS credits, NULL AS blocked_at, NULL AS blocked_reason'}
      FROM users u
      LEFT JOIN (SELECT user_id, MAX(created_at) AS last_sign_in FROM sessions WHERE expires_at > NOW() GROUP BY user_id) s ON s.user_id = u.id
      LEFT JOIN (SELECT user_id, COUNT(*) AS n FROM businesses GROUP BY user_id) b ON b.user_id = u.id
      LEFT JOIN (SELECT user_id, COUNT(*) AS n FROM projects GROUP BY user_id) p ON p.user_id = u.id
      ${extra ? 'LEFT JOIN (SELECT user_id, SUM(amount) AS balance FROM credit_ledger GROUP BY user_id) c ON c.user_id = u.id LEFT JOIN account_blocks k ON k.user_id = u.id' : ''}
      ORDER BY u.created_at DESC`);
    return res.rows.map((r) => ({
      id: r.id, email: r.email, name: r.name || '', emailVerified: Boolean(r.email_verified), createdAt: isoTime(r.created_at), lastSignIn: isoTime(r.last_sign_in),
      businesses: r.businesses, projects: r.projects, credits: r.credits, blocked: r.blocked_at ? { at: isoTime(r.blocked_at), why: r.blocked_reason || '' } : null,
    }));
  }
  const now = new Date().toISOString();
  const sessions = readJsonFile('sessions.json', []).filter((s) => s.expiresAt > now);
  const businesses = readJsonFile('businesses.json', []);
  const projects = readJsonFile('projects.json', []);
  const ledger = readJsonFile(LEDGER, []);
  const blocks = readJsonFile(ACCOUNT_BLOCKS, []);
  return readJsonFile('users.json', []).map((u) => {
    const block = blocks.find((b) => b.userId === u.id);
    return {
      id: u.id, email: u.email, name: u.name || '', emailVerified: Boolean(u.emailVerified), createdAt: u.createdAt,
      lastSignIn: sessions.filter((s) => s.userId === u.id).map((s) => s.createdAt).sort().pop() || null,
      businesses: businesses.filter((b) => b.userId === u.id).length, projects: projects.filter((p) => p.userId === u.id).length,
      credits: fileBalance(ledger, u.id), blocked: block ? { at: block.createdAt, why: block.reason || '' } : null,
    };
  }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Every render: whose, when, and how it stands. */
async function adminVideoRuns() {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    const res = await pool.query('SELECT run_id, user_id, status, video_url IS NOT NULL AS has_video, created_at FROM video_runs ORDER BY created_at DESC');
    return res.rows.map((r) => ({ runId: r.run_id, userId: r.user_id, status: r.status || '', hasVideo: r.has_video, createdAt: isoTime(r.created_at) }));
  }
  return readJsonFile('video_runs.json', []).map((r) => ({ runId: r.runId, userId: r.userId, status: r.status || '', hasVideo: Boolean(r.videoUrl), createdAt: r.createdAt }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Who used which code: [{ code, userId, at, credits, off }]; off: switched off for that account. */
async function adminCodeUses() {
  const pool = getPgPool();
  const row = (r, off) => {
    const code = String(r.ref).slice(0, String(r.ref).lastIndexOf(':'));
    return { code, userId: r.userId, at: isoTime(r.createdAt), credits: r.amount, off: off.has(`${code}:${r.userId}`) };
  };
  if (pool) {
    const off = new Set((await pool.query('SELECT user_id, code FROM promo_switched_off')).rows.map((o) => `${o.code}:${o.user_id}`));
    return (await pool.query("SELECT ref, amount, user_id AS \"userId\", created_at AS \"createdAt\" FROM credit_ledger WHERE kind = 'promo' ORDER BY created_at")).rows.map((r) => row(r, off));
  }
  const off = new Set(readJsonFile(CODES_OFF, []).map((o) => `${o.code}:${o.userId}`));
  return readJsonFile(LEDGER, []).filter((r) => r.kind === 'promo').map((r) => row(r, off));
}

/** The latest feedback people sent, newest first, wherever it was stored. */
async function adminFeedback(limit = 100) {
  const pool = getPgPool();
  let rows = readJsonFile('feedback.json', []).map((f) => ({ id: f.id, email: f.userEmail || '', category: f.category, message: f.message, createdAt: f.createdAt }));
  if (pool && (await pgHasFeedbackTable(pool))) {
    const res = await pool.query('SELECT id, user_email, category, message, created_at FROM feedback_submissions ORDER BY created_at DESC LIMIT $1', [limit]);
    rows = rows.concat(res.rows.map((r) => ({ id: r.id, email: r.user_email || '', category: r.category, message: r.message, createdAt: isoTime(r.created_at) })));
  }
  return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, limit);
}

// Problems with the services behind the app, for the admin page. One open row per service and kind, counting up
// until it is fixed (by itself, when the service answers again, or by an admin).
const SERVICE_ALERTS = 'service_alerts.json';
const MAX_ALERT_USERS = 50;
const addUser = (users, email) => (!email || users.includes(email) || users.length >= MAX_ALERT_USERS ? users : [...users, email]);
const asAlert = (r) => ({ id: r.id, provider: r.provider, kind: r.kind, message: r.message || '', users: String(r.users || '').split(',').filter(Boolean), times: r.times, firstAt: isoTime(r.first_at), lastAt: isoTime(r.last_at), fixedAt: isoTime(r.fixed_at) || null, fixedBy: r.fixed_by || '' });

async function recordServiceAlert({ provider, kind, message = '', email = '' }) {
  const pool = getPgPool();
  const id = `alr_${crypto.randomBytes(12).toString('hex')}`;
  const now = new Date().toISOString();
  if (pool) {
    await pool.query(
      `INSERT INTO service_alerts (id, provider, kind, message, users) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (provider, kind) WHERE fixed_at IS NULL DO UPDATE SET times = service_alerts.times + 1, last_at = NOW(), message = EXCLUDED.message,
         users = CASE WHEN EXCLUDED.users = '' OR ',' || service_alerts.users || ',' LIKE '%,' || EXCLUDED.users || ',%' OR length(service_alerts.users) > 5000 THEN service_alerts.users
                      WHEN service_alerts.users = '' THEN EXCLUDED.users ELSE service_alerts.users || ',' || EXCLUDED.users END`,
      [id, provider, kind, message.slice(0, 1000), email]);
    return;
  }
  const rows = readJsonFile(SERVICE_ALERTS, []);
  const open = rows.find((r) => r.provider === provider && r.kind === kind && !r.fixed_at);
  if (open) Object.assign(open, { times: open.times + 1, last_at: now, message: message.slice(0, 1000), users: addUser(String(open.users).split(',').filter(Boolean), email).join(',') });
  else rows.push({ id, provider, kind, message: message.slice(0, 1000), users: email, times: 1, first_at: now, last_at: now, fixed_at: null, fixed_by: '' });
  writeJsonFile(SERVICE_ALERTS, rows);
}

/** Open problems first, then the latest fixed ones. */
async function listServiceAlerts(limit = 50) {
  const pool = getPgPool();
  const rows = pool
    ? (await pool.query('SELECT * FROM service_alerts ORDER BY (fixed_at IS NULL) DESC, last_at DESC LIMIT $1', [limit])).rows
    : readJsonFile(SERVICE_ALERTS, []).sort((a, b) => Number(Boolean(a.fixed_at)) - Number(Boolean(b.fixed_at)) || String(b.last_at).localeCompare(String(a.last_at))).slice(0, limit);
  return rows.map(asAlert);
}

/** Close one problem (id), or everything open for a service (provider). Returns how many were closed. */
async function fixServiceAlerts({ id = null, provider = null, by }) {
  const pool = getPgPool();
  if (pool) return (await pool.query('UPDATE service_alerts SET fixed_at = NOW(), fixed_by = $3 WHERE fixed_at IS NULL AND (id = $1 OR provider = $2)', [id, provider, by])).rowCount;
  const rows = readJsonFile(SERVICE_ALERTS, []);
  const open = rows.filter((r) => !r.fixed_at && (r.id === id || r.provider === provider));
  if (!open.length) return 0;
  open.forEach((r) => Object.assign(r, { fixed_at: new Date().toISOString(), fixed_by: by }));
  writeJsonFile(SERVICE_ALERTS, rows);
  return open.length;
}

/** Record what an admin did. Kept with the admin's email, so it outlives any account it mentions. */
async function addAdminLog({ by, action, target = '', detail = '' }) {
  const pool = getPgPool();
  if (pool) {
    await pool.query('INSERT INTO admin_log (id, admin_email, action, target, detail) VALUES ($1, $2, $3, $4, $5)', [`adm_${crypto.randomBytes(12).toString('hex')}`, by, action, target, detail]);
    return;
  }
  const rows = readJsonFile('admin_log.json', []);
  rows.push({ by, action, target, detail, at: new Date().toISOString() });
  writeJsonFile('admin_log.json', rows);
}

/** The latest admin actions, newest first. */
async function listAdminLog(limit = 200) {
  const pool = getPgPool();
  if (pool) {
    const res = await pool.query('SELECT admin_email, action, target, detail, created_at FROM admin_log ORDER BY created_at DESC LIMIT $1', [limit]);
    return res.rows.map((r) => ({ by: r.admin_email, action: r.action, target: r.target || '', detail: r.detail || '', at: isoTime(r.created_at) }));
  }
  return readJsonFile('admin_log.json', []).reverse().slice(0, limit);
}

// Switching a code off for one account takes back what is left of its credits, and never more than the account has;
// switching it on gives back exactly what was taken. A row in promo_switched_off means "off", and holds that amount.
const CODES_OFF = 'promo_switched_off.json';

/** Switch a code someone has used on or off for them: { changed, amount } or { problem: 'not_used' }. */
async function setCodeOnAccount(userId, code, on) {
  const ref = `${code}:${userId}`;
  const label = on ? `Code ${code} switched on` : `Code ${code} switched off`;
  const kind = on ? 'code_on' : 'code_off';
  const pool = getPgPool();
  if (pool) {
    return withUserLocked(pool, userId, async (client) => {
      const used = (await client.query("SELECT amount FROM credit_ledger WHERE kind = 'promo' AND ref = $1", [ref])).rows[0];
      if (!used) return { problem: 'not_used' };
      let amount;
      if (on) {
        const row = (await client.query('DELETE FROM promo_switched_off WHERE user_id = $1 AND code = $2 RETURNING taken', [userId, code])).rows[0];
        if (!row) return { changed: false, amount: 0 };
        amount = row.taken;
      } else {
        const balance = (await client.query(PG_BALANCE, [userId])).rows[0].n;
        amount = Math.min(used.amount, Math.max(0, balance));
        const added = await client.query('INSERT INTO promo_switched_off (user_id, code, taken) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, code, amount]);
        if (!added.rowCount) return { changed: false, amount: 0 };
      }
      if (amount) await client.query('INSERT INTO credit_ledger (id, user_id, kind, amount, ref, note) VALUES ($1, $2, $3, $4, $5, $6)', [newLedgerId(), userId, kind, on ? amount : -amount, `${ref}:${crypto.randomUUID()}`, label]);
      return { changed: true, amount };
    });
  }
  const rows = readJsonFile(LEDGER, []);
  const used = rows.find((r) => r.kind === 'promo' && r.ref === ref);
  if (!used) return { problem: 'not_used' };
  const off = readJsonFile(CODES_OFF, []);
  const row = off.find((o) => o.userId === userId && o.code === code);
  if (on ? !row : row) return { changed: false, amount: 0 };
  const amount = on ? row.taken : Math.min(used.amount, Math.max(0, fileBalance(rows, userId)));
  writeJsonFile(CODES_OFF, on ? off.filter((o) => o !== row) : [...off, { userId, code, taken: amount }]);
  if (amount) {
    rows.push({ id: newLedgerId(), userId, kind, amount: on ? amount : -amount, ref: `${ref}:${crypto.randomUUID()}`, runId: null, note: label, settledAt: null, createdAt: new Date().toISOString() });
    writeJsonFile(LEDGER, rows);
  }
  return { changed: true, amount };
}

/** Admins added on the admin page. The main admins are in ADMIN_EMAILS, not here. Empty before the setup. */
async function listAddedAdmins() {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    if (!(await pool.query("SELECT to_regclass('admin_users') AS t")).rows[0].t) return [];
    return (await pool.query('SELECT email, added_by, created_at FROM admin_users ORDER BY created_at')).rows.map((r) => ({ email: r.email, addedBy: r.added_by || '', at: isoTime(r.created_at) }));
  }
  return readJsonFile('admin_users.json', []);
}

/** False when that email was already added. */
async function addAdmin(email, addedBy) {
  const pool = getPgPool();
  if (pool) return (await pool.query('INSERT INTO admin_users (email, added_by) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [email, addedBy])).rowCount > 0;
  const list = readJsonFile('admin_users.json', []);
  if (list.some((a) => a.email === email)) return false;
  writeJsonFile('admin_users.json', [...list, { email, addedBy, at: new Date().toISOString() }]);
  return true;
}

async function removeAdmin(email) {
  const pool = getPgPool();
  if (pool) return (await pool.query('DELETE FROM admin_users WHERE email = $1', [email])).rowCount > 0;
  const list = readJsonFile('admin_users.json', []);
  writeJsonFile('admin_users.json', list.filter((a) => a.email !== email));
  return list.some((a) => a.email === email);
}

/** Settings saved on the admin page (engine/settings.js): { NAME: text }. Empty before the setup. */
async function getAppSettings() {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTables();
    if (!(await pool.query("SELECT to_regclass('app_settings') AS t")).rows[0].t) return {};
    return Object.fromEntries((await pool.query('SELECT name, value FROM app_settings')).rows.map((r) => [r.name, r.value]));
  }
  return readJsonFile('app_settings.json', {});
}

async function saveAppSettings(changes) {
  const entries = Object.entries(changes);
  if (!entries.length) return;
  const pool = getPgPool();
  if (pool) {
    // one statement, so the settings change together or not at all
    await pool.query('INSERT INTO app_settings (name, value) SELECT * FROM UNNEST($1::text[], $2::text[]) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()', [entries.map((e) => e[0]), entries.map((e) => e[1])]);
    return;
  }
  writeJsonFile('app_settings.json', { ...readJsonFile('app_settings.json', {}), ...changes });
}

module.exports = {
  isPostgresConfigured,
  ensurePgTables,
  getPgPool,
  findUserByEmail,
  findUserById,
  createUser,
  authenticateUser,
  signInWithGoogle,
  userHasPassword,
  deleteUser,
  createSession,
  getUserBySessionToken,
  deleteSession,
  getBusinessesForUser,
  getBusinessById,
  saveBusiness,
  getProjectsForUser,
  getProjectById,
  projectExists,
  saveProject,
  deleteProject,
  deleteProjects,
  updateUserProfile,
  updateUserOnboarding,
  userOwnsVideoUrl,
  userRenderedVideoUrl,
  setProjectVideoStorage,
  saveFeedback,
  updateFeedbackEmail,
  getFeedbackById,
  FEEDBACK_TABLE_SQL,
  isVideoUrlRegistered,
  saveVideoRun,
  countVideoRunsSince,
  CREDITS_TABLE_SQL,
  createCreditsTable,
  addCredits,
  getCreditBalance,
  getCreditHistory,
  holdCredits,
  linkCreditHold,
  settleCreditHold,
  refundCreditHold,
  getOpenCreditHolds,
  createPromoCode,
  listPromoCodes,
  setPromoCodeActive,
  redeemPromoCode,
  isAccountBlocked,
  blockAccount,
  unblockAccount,
  hasSoftLaunchTables,
  adminAccounts,
  adminVideoRuns,
  adminCodeUses,
  setCodeOnAccount,
  adminFeedback,
  recordServiceAlert,
  listServiceAlerts,
  fixServiceAlerts,
  addAdminLog,
  listAdminLog,
  listAddedAdmins,
  addAdmin,
  removeAdmin,
  getAppSettings,
  saveAppSettings,
  getVideoRun,
  userOwnsVideoRun,
  updateVideoRun,
  hashVerificationToken,
  createEmailVerificationToken,
  getVerificationTokenByHash,
  getActiveVerificationTokenForUser,
  getLatestVerificationTokenForUser,
  markEmailAsVerified,
  createPasswordResetToken,
  getLatestPasswordResetTokenForUser,
  checkPasswordResetToken,
  resetPasswordWithToken,
  changePassword,
};
