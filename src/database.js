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
    suggestions_channel_id TEXT
  );
  CREATE TABLE IF NOT EXISTS suggestions (
    message_id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS suggestion_votes (
    message_id TEXT NOT NULL REFERENCES suggestions(message_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (message_id, user_id)
  );
`);

const q = {
  getChannel: db.prepare("SELECT suggestions_channel_id FROM guild_config WHERE guild_id = ?"),
  setChannel: db.prepare(`INSERT INTO guild_config (guild_id, suggestions_channel_id) VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET suggestions_channel_id = excluded.suggestions_channel_id`),
  insert: db.prepare(`INSERT OR IGNORE INTO suggestions
    (message_id, guild_id, channel_id, author_id, content) VALUES (?, ?, ?, ?, ?)`),
  update: db.prepare("UPDATE suggestions SET content = ? WHERE message_id = ?"),
  remove: db.prepare("DELETE FROM suggestions WHERE message_id = ?"),
  vote: db.prepare(`INSERT INTO suggestion_votes (message_id, user_id, vote) VALUES (?, ?, ?)
    ON CONFLICT(message_id, user_id) DO UPDATE SET vote = excluded.vote, updated_at = CURRENT_TIMESTAMP`),
  unvote: db.prepare("DELETE FROM suggestion_votes WHERE message_id = ? AND user_id = ?"),
  top: db.prepare(`SELECT s.message_id, s.channel_id, s.author_id, s.content,
    COALESCE(SUM(CASE WHEN v.vote = 1 THEN 1 ELSE 0 END), 0) AS upvotes,
    COALESCE(SUM(CASE WHEN v.vote = -1 THEN 1 ELSE 0 END), 0) AS downvotes
    FROM suggestions s LEFT JOIN suggestion_votes v ON v.message_id = s.message_id
    WHERE s.guild_id = ? GROUP BY s.message_id
    ORDER BY (upvotes - downvotes) DESC, upvotes DESC, s.created_at DESC LIMIT ?`)
};

module.exports = {
  getChannel: id => q.getChannel.get(id)?.suggestions_channel_id ?? null,
  setChannel: (guild, channel) => q.setChannel.run(guild, channel),
  save: m => q.insert.run(m.id, m.guildId, m.channelId, m.author.id, m.content),
  update: (id, content) => q.update.run(content, id),
  remove: id => q.remove.run(id),
  vote: (message, user, value) => q.vote.run(message, user, value),
  unvote: (message, user) => q.unvote.run(message, user),
  top: (guild, limit = 10) => q.top.all(guild, limit)
};
