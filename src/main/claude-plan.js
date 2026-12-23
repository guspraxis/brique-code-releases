// Which Claude subscription Claude Code is signed in with, read from Claude Code's own config (~/.claude.json, written
// by `claude auth login`; `claude auth status` says the same: subscriptionType "max", planTier "max_20x"). Nothing is
// sent anywhere and no secret is read: only the account's plan words.
// Pro's limit (every 5 hours and every week, shared with the Claude app) is about 20 times smaller than Max 20x's
// (claude.com/pricing): Comptes IA then shows the settings that make it last (accounts.js).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// 'pro' | 'max5' | 'max20' | 'max' | 'team' | 'enterprise' | null (signed out, an API key, or words not known).
function planOf(account) {
  if (!account || typeof account !== 'object') return null;
  const words = ['organizationType', 'organizationRateLimitTier', 'userRateLimitTier', 'planDisplayName', 'subscriptionType', 'planTier']
    .map((k) => account[k]).filter((v) => typeof v === 'string').join(' ').toLowerCase();
  if (!words) return null;
  if (/max/.test(words)) return /20x/.test(words) ? 'max20' : /5x/.test(words) ? 'max5' : 'max';
  if (/enterprise/.test(words)) return 'enterprise';
  if (/team/.test(words)) return 'team';
  if (/(^|[^a-z])pro([^a-z]|$)/.test(words)) return 'pro';
  return null;
}

// ~/.claude.json can weigh several MB (Claude Code keeps every folder's history there): read once a minute at most.
let cache = { at: 0, home: null, plan: null };
function claudePlan(home = os.homedir(), now = Date.now()) {
  // UI tests: a plan without a real account (« aucun » = unknown).
  if (process.env.BRIQUE_FAKE_CLAUDE_PLAN) return process.env.BRIQUE_FAKE_CLAUDE_PLAN === 'aucun' ? null : process.env.BRIQUE_FAKE_CLAUDE_PLAN;
  if (cache.home === home && now - cache.at < 60000) return cache.plan;
  let plan = null;
  try { plan = planOf(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).oauthAccount); } catch { plan = null; }
  cache = { at: now, home, plan };
  return plan;
}

module.exports = { claudePlan, planOf };
