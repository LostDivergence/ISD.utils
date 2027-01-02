const Database = require("better-sqlite3");
const fs = require("node:fs");
const path = require("node:path");

const directory = path.join(process.cwd(), "data");
fs.mkdirSync(directory, { recursive: true });
const db = new Database(path.join(directory, "isd.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS guild_config (
    guild_id TEXT PRIMARY KEY,
    suggestions_channel_id TEXT,
    infraction_role_id TEXT,
    promotion_role_id TEXT,
    infraction_channel_id TEXT,
    promotion_channel_id TEXT,
    record_role_id TEXT,
    top_suggestions_channel_id TEXT,
    top_suggestions_enabled INTEGER NOT NULL DEFAULT 0,
    appeal_role_id TEXT,
    appeal_category_id TEXT
  );
  CREATE TABLE IF NOT EXISTS suggestions (
    message_id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    promoted_at TEXT,
    promoted_message_id TEXT
  );
  CREATE TABLE IF NOT EXISTS suggestion_votes (
    message_id TEXT NOT NULL REFERENCES suggestions(message_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (message_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS appeals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    channel_id TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'denied')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_appeals_user_created ON appeals(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_appeals_channel_status ON appeals(channel_id, status);
  CREATE TABLE IF NOT EXISTS appeal_decisions (
    appeal_id INTEGER PRIMARY KEY, moderator_id TEXT NOT NULL, outcome TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    target_user_id TEXT NOT NULL,
    issuer_user_id TEXT NOT NULL,
    record_type TEXT NOT NULL CHECK (record_type IN ('infraction', 'promotion')),
    category TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const migrations = {
  infraction_role_id: "TEXT",
  promotion_role_id: "TEXT",
  infraction_channel_id: "TEXT",
  promotion_channel_id: "TEXT",
  record_role_id: "TEXT",
  top_suggestions_channel_id: "TEXT",
  top_suggestions_enabled: "INTEGER NOT NULL DEFAULT 0",
  appeal_role_id: "TEXT",
  appeal_category_id: "TEXT",
  deployment_channel_id: "TEXT",
  deployment_permission_role_id: "TEXT",
  deployment_ping_role_id: "TEXT"
};
const columns = new Set(db.prepare("PRAGMA table_info(guild_config)").all().map(c => c.name));
for (const [name, type] of Object.entries(migrations)) {
  if (!columns.has(name)) db.exec(`ALTER TABLE guild_config ADD COLUMN ${name} ${type}`);
}
const suggestionColumns = new Set(db.prepare("PRAGMA table_info(suggestions)").all().map(c => c.name));
if (!suggestionColumns.has("promoted_at")) db.exec("ALTER TABLE suggestions ADD COLUMN promoted_at TEXT");
if (!suggestionColumns.has("promoted_message_id")) db.exec("ALTER TABLE suggestions ADD COLUMN promoted_message_id TEXT");

const recordColumns = new Set(db.prepare("PRAGMA table_info(records)").all().map(c => c.name));
for (const [name, type] of Object.entries({ cancelled_at: "TEXT", cancelled_by: "TEXT", cancel_reason: "TEXT" })) {
  if (!recordColumns.has(name)) db.exec(`ALTER TABLE records ADD COLUMN ${name} ${type}`);
}
if (!columns.has("welcome_channel_id")) db.exec("ALTER TABLE guild_config ADD COLUMN welcome_channel_id TEXT");

db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    server TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    planned_start INTEGER NOT NULL,
    required_role_id TEXT,
    status TEXT NOT NULL DEFAULT 'Active',
    participant_ids TEXT NOT NULL DEFAULT '[]',
    thread_id TEXT,
    announcement_channel_id TEXT,
    announcement_message_id TEXT,
    ended_at INTEGER,
    ended_by TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_deployments_guild_status ON deployments(guild_id, status);
`);

const configGetters = {
  welcomeChannel: "welcome_channel_id",
  suggestionsChannel: "suggestions_channel_id",
  infractionRole: "infraction_role_id",
  promotionRole: "promotion_role_id",
  infractionChannel: "infraction_channel_id",
  promotionChannel: "promotion_channel_id",
  recordRole: "record_role_id",
  topSuggestionsChannel: "top_suggestions_channel_id",
  topSuggestionsEnabled: "top_suggestions_enabled",
  appealRole: "appeal_role_id",
  appealCategory: "appeal_category_id",
  deploymentChannel: "deployment_channel_id",
  deploymentPermissionRole: "deployment_permission_role_id",
  deploymentPingRole: "deployment_ping_role_id"
};
const statements = {};
for (const [key, column] of Object.entries(configGetters)) {
  statements[`get_${key}`] = db.prepare(`SELECT ${column} AS value FROM guild_config WHERE guild_id = ?`);
  statements[`set_${key}`] = db.prepare(`INSERT INTO guild_config (guild_id, ${column}) VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET ${column} = excluded.${column}`);
}

const q = {
  insertSuggestion: db.prepare(`INSERT OR IGNORE INTO suggestions
    (message_id, guild_id, channel_id, author_id, content) VALUES (?, ?, ?, ?, ?)`),
  updateSuggestion: db.prepare("UPDATE suggestions SET content = ? WHERE message_id = ?"),
  removeSuggestion: db.prepare("DELETE FROM suggestions WHERE message_id = ?"),
  markPromoted: db.prepare("UPDATE suggestions SET promoted_at = CURRENT_TIMESTAMP, promoted_message_id = ? WHERE message_id = ? AND promoted_at IS NULL"),
  getSuggestion: db.prepare(`SELECT s.message_id, s.guild_id, s.channel_id, s.author_id, s.content, s.promoted_at, s.promoted_message_id,
    COALESCE(SUM(CASE WHEN v.vote = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
    COALESCE(SUM(CASE WHEN v.vote = -1 THEN 1 ELSE 0 END), 0) AS downvotes
    FROM suggestions s LEFT JOIN suggestion_votes v ON v.message_id = s.message_id
    WHERE s.message_id = ? GROUP BY s.message_id`),
  vote: db.prepare(`INSERT INTO suggestion_votes (message_id, user_id, vote) VALUES (?, ?, ?)
    ON CONFLICT(message_id, user_id) DO UPDATE SET vote = excluded.vote, updated_at = CURRENT_TIMESTAMP`),
  unvote: db.prepare("DELETE FROM suggestion_votes WHERE message_id = ? AND user_id = ? AND vote = ?"),
  addRecord: db.prepare(`INSERT INTO records (guild_id, target_user_id, issuer_user_id, record_type, category, reason)
    VALUES (?, ?, ?, ?, ?, ?)`),
  getRecords: db.prepare(`SELECT id, target_user_id, issuer_user_id, record_type, category, reason, created_at
    FROM records WHERE guild_id = ? AND target_user_id = ? AND cancelled_at IS NULL
      AND datetime(created_at) >= datetime('now', '-14 days')
    ORDER BY datetime(created_at) DESC LIMIT 25`),
  cleanupRecords: db.prepare("DELETE FROM records WHERE datetime(created_at) < datetime('now', '-20 days')"),
  addAppeal: db.prepare("INSERT INTO appeals (guild_id, user_id, channel_id, reason) VALUES (?, ?, ?, ?)"),
  getLatestAppeal: db.prepare("SELECT id, created_at FROM appeals WHERE guild_id = ? AND user_id = ? ORDER BY datetime(created_at) DESC LIMIT 1"),
  getActiveAppealByUser: db.prepare("SELECT * FROM appeals WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1"),
  getAppealByChannel: db.prepare("SELECT * FROM appeals WHERE channel_id = ? AND status = 'open' LIMIT 1"),
  closeAppeal: db.prepare("UPDATE appeals SET status = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'open'")
};

function getConfig(key, guildId) {
  const value = statements[`get_${key}`].get(guildId)?.value;
  return key === "topSuggestionsEnabled" ? Boolean(value) : value ?? null;
}
function setConfig(key, guildId, value) {
  return statements[`set_${key}`].run(guildId, value);
}

module.exports = {
  getWelcomeChannel: id => getConfig("welcomeChannel", id),
  setWelcomeChannel: (g, c) => setConfig("welcomeChannel", g, c),
  cancelRecord: (g, id, moderator, reason) => db.prepare("UPDATE records SET cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ? WHERE guild_id = ? AND id = ? AND cancelled_at IS NULL").run(moderator, reason, g, id),
  closeAppealWithDecision: db.transaction((id, status, moderator) => {
    const result = q.closeAppeal.run(status, id);
    if (result.changes) db.prepare("INSERT INTO appeal_decisions (appeal_id, moderator_id, outcome) VALUES (?, ?, ?)").run(id, moderator, status);
    return result.changes;
  }),
  getSuggestionsChannel: id => getConfig("suggestionsChannel", id),
  setSuggestionsChannel: (g, c) => setConfig("suggestionsChannel", g, c),
  getInfractionRole: id => getConfig("infractionRole", id),
  setInfractionRole: (g, r) => setConfig("infractionRole", g, r),
  getPromotionRole: id => getConfig("promotionRole", id),
  setPromotionRole: (g, r) => setConfig("promotionRole", g, r),
  getInfractionChannel: id => getConfig("infractionChannel", id),
  setInfractionChannel: (g, c) => setConfig("infractionChannel", g, c),
  getPromotionChannel: id => getConfig("promotionChannel", id),
  setPromotionChannel: (g, c) => setConfig("promotionChannel", g, c),
  getRecordRole: id => getConfig("recordRole", id),
  setRecordRole: (g, r) => setConfig("recordRole", g, r),
  getTopSuggestionsChannel: id => getConfig("topSuggestionsChannel", id),
  setTopSuggestionsChannel: (g, c) => setConfig("topSuggestionsChannel", g, c),
  getTopSuggestionsEnabled: id => getConfig("topSuggestionsEnabled", id),
  getAppealRole: id => getConfig("appealRole", id),
  setAppealRole: (g, r) => setConfig("appealRole", g, r),
  getAppealCategory: id => getConfig("appealCategory", id),
  setAppealCategory: (g, c) => setConfig("appealCategory", g, c),
  addAppeal: (g, u, c, reason) => Number(q.addAppeal.run(g, u, c, reason).lastInsertRowid),
  getLatestAppeal: (g, u) => q.getLatestAppeal.get(g, u) ?? null,
  getActiveAppealByUser: u => q.getActiveAppealByUser.get(u) ?? null,
  getAppealByChannel: c => q.getAppealByChannel.get(c) ?? null,
  closeAppeal: (id, status) => q.closeAppeal.run(status, id),
  setTopSuggestionsEnabled: (g, enabled) => setConfig("topSuggestionsEnabled", g, enabled ? 1 : 0),
  saveSuggestion: m => q.insertSuggestion.run(m.id, m.guildId, m.channelId, m.author.id, m.content),
  updateSuggestion: (id, content) => q.updateSuggestion.run(content, id),
  removeSuggestion: id => q.removeSuggestion.run(id),
  getSuggestion: id => q.getSuggestion.get(id),
  markPromoted: (id, postedId) => q.markPromoted.run(postedId, id),
  vote: (message, user, value) => q.vote.run(message, user, value),
  unvote: (message, user, value) => q.unvote.run(message, user, value),
  addRecord: record => q.addRecord.run(record.guildId, record.targetId, record.issuerId,
    record.recordType, record.category, record.reason),
  getRecords: (guild, target) => q.getRecords.all(guild, target),
  cleanupRecords: () => q.cleanupRecords.run(),
  getDeploymentChannel: id => getConfig("deploymentChannel", id),
  setDeploymentChannel: (g, c) => setConfig("deploymentChannel", g, c),
  getDeploymentPermissionRole: id => getConfig("deploymentPermissionRole", id),
  setDeploymentPermissionRole: (g, r) => setConfig("deploymentPermissionRole", g, r),
  getDeploymentPingRole: id => getConfig("deploymentPingRole", id),
  setDeploymentPingRole: (g, r) => setConfig("deploymentPingRole", g, r),
  resetDeploymentConfig: g => db.prepare("UPDATE guild_config SET deployment_channel_id = NULL, deployment_permission_role_id = NULL, deployment_ping_role_id = NULL WHERE guild_id = ?").run(g),
  createDeployment: d => db.prepare("INSERT INTO deployments (id, guild_id, operation, server, creator_id, planned_start, required_role_id, announcement_channel_id) VALUES (@id, @guildId, @operation, @server, @creatorId, @plannedStart, @requiredRoleId, @channelId)").run(d),
  getDeployment: id => db.prepare("SELECT * FROM deployments WHERE id = ?").get(id),
  setDeploymentMessage: (id, threadId, messageId) => db.prepare("UPDATE deployments SET thread_id = ?, announcement_message_id = ? WHERE id = ?").run(threadId, messageId, id),
  updateDeploymentParticipants: (id, ids) => db.prepare("UPDATE deployments SET participant_ids = ? WHERE id = ? AND status = 'Active'").run(JSON.stringify(ids), id),
  endDeployment: (id, endedBy, endedAt) => db.prepare("UPDATE deployments SET status = 'Ended', ended_by = ?, ended_at = ? WHERE id = ? AND status = 'Active'").run(endedBy, endedAt, id)
};
