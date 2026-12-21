// Per-DSH-session ArcGIS workspaces. Each session gets its own views, active
// view, paint.js and outputs; Portal/print configuration stays shared at the
// plugin root.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_DIR_NAME } from '../shared.js';
import { ViewerWorkspace } from './workspace.js';

const SESSIONS_DIR = 'sessions';

export function normalizeSessionId(sessionId) {
  return String(sessionId || '').trim();
}

export function sessionScopeKey(sessionId) {
  const raw = normalizeSessionId(sessionId);
  if (!raw) return 'default';
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'session';
  if (clean !== raw || raw.length > 64) {
    const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10);
    return `${clean}_${hash}`;
  }
  return clean;
}

export class WorkspaceScopes {
  constructor({ hostWorkspace = process.cwd(), dirName = WORKSPACE_DIR_NAME } = {}) {
    this.hostWorkspace = path.resolve(hostWorkspace);
    this.baseDir = path.join(this.hostWorkspace, dirName);
    this.scopes = new Map();
    this.legacyChecked = false;
  }

  defaultWorkspace() {
    return this.scope('');
  }

  // The pre-isolation workspace stored views directly under the plugin root.
  // Claim it once for the first real DSH session that opens the viewer so
  // existing work is preserved; all other sessions start isolated.
  claimLegacyWorkspace(targetDir) {
    if (this.legacyChecked) return;
    this.legacyChecked = true;
    const marker = path.join(this.baseDir, '.legacy-session-claimed');
    const legacyViews = path.join(this.baseDir, 'views');
    const legacyState = path.join(this.baseDir, 'state.json');
    try {
      if (fs.existsSync(marker)) return;
      if (!fs.existsSync(legacyViews)) return;
      fs.mkdirSync(targetDir, { recursive: true });
      if (!fs.existsSync(path.join(targetDir, 'views'))) {
        fs.renameSync(legacyViews, path.join(targetDir, 'views'));
      } else {
        fs.rmSync(legacyViews, { recursive: true, force: true });
      }
      if (fs.existsSync(legacyState)) {
        fs.renameSync(legacyState, path.join(targetDir, 'state.json'));
      }
      if (fs.existsSync(`${legacyState}.bak`)) {
        fs.rmSync(`${legacyState}.bak`, { force: true });
      }
      fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
    } catch (err) {
      console.warn('[dsh-arcgis] could not migrate legacy workspace:', err?.message || err);
    }
  }

  scope(sessionId) {
    const raw = normalizeSessionId(sessionId);
    const key = sessionScopeKey(raw);
    let workspace = this.scopes.get(key);
    if (workspace) return workspace;
    const rootDir =
      key === 'default'
        ? this.baseDir
        : path.join(this.baseDir, SESSIONS_DIR, key);
    if (key !== 'default') this.claimLegacyWorkspace(rootDir);
    workspace = new ViewerWorkspace({ rootDir });
    this.scopes.set(key, workspace);
    return workspace;
  }
}
