/* Desktop-only UI: licence gate, multi-user login, reports folder, updates.
 * No-op on GitHub Pages (no window.fotDesktop). */
(function (root) {
  'use strict';
  if (!root.fotDesktop || !root.fotDesktop.isDesktop) return;

  const $ = (id) => document.getElementById(id);
  let infoCache = null;
  let unlocked = false;

  function setMsg(t) {
    const el = $('desktopFolderMsg');
    if (el) el.textContent = t || '';
  }

  function overlay(html) {
    let el = $('fotDesktopOverlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fotDesktopOverlay';
      el.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.92);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
      document.body.appendChild(el);
    }
    el.innerHTML = '<div style="background:#fff;max-width:480px;width:100%;border-radius:12px;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.35);color:#0f172a;">' + html + '</div>';
    el.style.display = 'flex';
    return el;
  }

  function hideOverlay() {
    const el = $('fotDesktopOverlay');
    if (el) el.style.display = 'none';
  }

  const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  /* Update 2.0 - subscription gate. Without a valid key for THIS computer the calculator stays locked
   * (no view-only bypass). Saved reports stay reachable through "Open my saved reports". */
  function showLicenceGate(status, opts = {}) {
    const info = infoCache || {};
    const code = info.machineCode || '';
    const sup = info.supplier || {};
    const expired = status && status.expired;
    const renewing = !!opts.renew;
    const title = renewing ? 'Enter renewal key' : expired ? 'Subscription expired' : (status && status.reason && status.reason !== 'missing') ? 'Licence key not valid' : 'Activate FOT Calculator';
    const why = !renewing && status && status.reason && status.reason !== 'missing' ? `<p style="color:#b91c1c;font-size:13px;margin:0 0 10px;">${escH(status.reasonText || '')}</p>` : '';
    overlay(`
      <h2 style="margin:0 0 8px;font-size:18px;">${title}</h2>
      ${why}
      <p style="font-size:13px;color:#475569;margin:0 0 10px;">
        ${expired && !renewing ? 'Your subscription has ended, so new tests and reports are locked. Your saved reports are safe in your Reports folder.<br>' : ''}
        To get ${renewing || expired ? 'a renewal' : 'your'} key, send <strong>your name</strong> and this <strong>Computer code</strong>
        to ${escH(sup.name || 'the supplier')}${sup.contact ? ' (' + escH(sup.contact) + ')' : ''}:
      </p>
      <div style="display:flex;gap:8px;align-items:center;margin:0 0 12px;">
        <code id="licCode" style="font-size:22px;font-weight:800;letter-spacing:2px;background:#eff6ff;color:#1e3a8a;padding:8px 12px;border-radius:8px;">${escH(code)}</code>
        <button type="button" class="secondary" id="licCopyCode">Copy</button>
      </div>
      <label style="font-size:13px;font-weight:600;">Licence key</label>
      <textarea id="licKeyInput" rows="3" style="width:100%;font-family:monospace;font-size:12px;" placeholder="FOT2...."></textarea>
      <p id="licErr" style="color:#b91c1c;font-size:12px;min-height:1.2em;"></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="primary" id="licActivateBtn">Activate</button>
        ${renewing ? '<button type="button" class="secondary" id="licCancel">Cancel</button>'
          : '<button type="button" class="secondary" id="licOpenReports">Open my saved reports</button>'}
      </div>
      <p style="font-size:11px;color:#64748b;margin:10px 0 0;">One key works on one computer only. FOT Calculator v${escH(info.version || '')}</p>
    `);
    $('licCopyCode').onclick = async () => { await root.fotDesktop.copyText(code); $('licCopyCode').textContent = 'Copied'; };
    $('licActivateBtn').onclick = async () => {
      const r = await root.fotDesktop.activateLicence($('licKeyInput').value);
      if (!r.ok) { $('licErr').textContent = r.reasonText || ('Key not accepted: ' + (r.reason || 'unknown')); return; }
      hideOverlay();
      if (renewing) { infoCache = await root.fotDesktop.getInfo(); applyLicenceToPage(); await refreshFolderLabel(); setMsg('Renewed: valid until ' + (infoCache.licence.expires || '') + '.'); return; }
      await bootAfterLicence();
    };
    const openRep = $('licOpenReports');
    if (openRep) openRep.onclick = () => root.fotDesktop.openSavedReports();
    const cancel = $('licCancel');
    if (cancel) cancel.onclick = () => hideOverlay();
  }

  /** True (and shows the gate) when the subscription is not active - guards PDF download. */
  function licenceBlocksUse() {
    const lic = (infoCache && infoCache.licence) || {};
    if (lic.ok) return false;
    showLicenceGate(lic);
    return true;
  }

  /** Report header defaults to the licensed doctor; show days left near the end of the subscription. */
  function applyLicenceToPage() {
    const lic = (infoCache && infoCache.licence) || {};
    if (lic.licensee && typeof root.setDefaultHeader === 'function') root.setDefaultHeader(lic.licensee);
    let bar = $('fotLicBar');
    if (lic.ok && lic.warn) {
      if (!bar) {
        bar = document.createElement('div'); bar.id = 'fotLicBar';
        bar.style.cssText = 'background:#fff7ed;color:#9a3412;border-bottom:1px solid #fdba74;padding:8px 14px;font-size:13px;font-weight:600;';
        document.body.insertBefore(bar, document.body.firstChild);
      }
      bar.innerHTML = `Subscription ends in ${lic.daysLeft} day(s) — last day ${escH(lic.expires)}. Send your Computer code <code>${escH(infoCache.machineCode)}</code> for renewal. <button type="button" class="secondary" id="fotLicRenewBar" style="padding:4px 10px;font-size:12px;">Enter renewal key</button>`;
      $('fotLicRenewBar').onclick = () => showLicenceGate(lic, { renew: true });
    } else if (bar) bar.remove();
  }

  function showAdminSetup() {
    overlay(`
      <h2 style="margin:0 0 8px;font-size:18px;">Create owner (admin) account</h2>
      <p style="font-size:13px;color:#475569;">First run on this computer. Reports are separated per login; passwords are hashed (not recoverable). Reports themselves are <strong>not encrypted</strong> so an admin password reset cannot lock you out of patient files.</p>
      <label>Username</label><input id="admUser" style="width:100%;margin-bottom:8px;">
      <label>Display name</label><input id="admName" style="width:100%;margin-bottom:8px;" placeholder="Dr …">
      <label>Password</label><input id="admPass" type="password" style="width:100%;margin-bottom:8px;">
      <p id="admErr" style="color:#b91c1c;font-size:12px;"></p>
      <button type="button" class="primary" id="admGo">Create &amp; sign in</button>
    `);
    $('admGo').onclick = async () => {
      try {
        const r = await root.fotDesktop.setupAdmin({
          username: $('admUser').value,
          password: $('admPass').value,
          displayName: $('admName').value
        });
        if (!r.ok) { $('admErr').textContent = r.reason || 'Failed'; return; }
        hideOverlay();
        await afterLogin();
      } catch (e) { $('admErr').textContent = e.message || String(e); }
    };
  }

  function showLogin() {
    overlay(`
      <h2 style="margin:0 0 8px;font-size:18px;">Sign in — FOT Calculator</h2>
      <label>Username</label><input id="loginUser" style="width:100%;margin-bottom:8px;" autocomplete="username">
      <label>Password</label><input id="loginPass" type="password" style="width:100%;margin-bottom:8px;" autocomplete="current-password">
      <p id="loginErr" style="color:#b91c1c;font-size:12px;"></p>
      <button type="button" class="primary" id="loginGo">Sign in</button>
    `);
    $('loginGo').onclick = async () => {
      const r = await root.fotDesktop.login({ username: $('loginUser').value, password: $('loginPass').value });
      if (!r.ok) { $('loginErr').textContent = r.reason === 'bad_password' ? 'Wrong password' : 'Unknown user'; return; }
      hideOverlay();
      await afterLogin();
    };
    $('loginPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('loginGo').click(); });
  }

  function lockSessionScope() {
    if (root.FOTSTORE && root.FOTSTORE.setScope) {
      root.FOTSTORE.setScope('__locked__');
      root.FOTSTORE.replaceAll({});
    }
    const cmpOut = $('compareOut');
    if (cmpOut) cmpOut.innerHTML = '';
    if (typeof root.refreshCompareSelect === 'function') root.refreshCompareSelect();
    if (typeof root.renderSavedTestsPanel === 'function') root.renderSavedTestsPanel();
  }

  async function bootAfterLicence() {
    lockSessionScope();
    infoCache = await root.fotDesktop.getInfo();
    if (infoCache.needsAdminSetup) showAdminSetup();
    else if (!infoCache.session) showLogin();
    else await afterLogin();
  }

  async function afterLogin() {
    unlocked = true;
    hideOverlay();
    injectUi();
    hideBrowserDriveSync();
    infoCache = await root.fotDesktop.getInfo();
    if (root.FOTSTORE && root.FOTSTORE.setScope && infoCache.session && infoCache.session.username) {
      const uname = infoCache.session.username;
      if (infoCache.session.role === 'admin' && root.FOTSTORE.migrateLegacyScope) {
        root.FOTSTORE.migrateLegacyScope(uname);
      }
      root.FOTSTORE.setScope(uname);
    }
    await refreshFolderLabel();
    applyLicenceToPage();
    if (infoCache.licence && !infoCache.licence.ok) { showLicenceGate(infoCache.licence); return; }
    if (infoCache.reportsFolder || infoCache.session) {
      try { await refreshFromFolder(); } catch (e) { /* ignore */ }
    }
    document.addEventListener('click', () => root.fotDesktop.touchSession());
    document.addEventListener('keydown', () => root.fotDesktop.touchSession());
    root.fotDesktop.onSessionLocked(() => {
      unlocked = false;
      lockSessionScope();
      showLogin();
    });
  }
  // Subscription lapsed while the app was open (main process re-checks every 30 min).
  if (root.fotDesktop.onLicenceLocked) root.fotDesktop.onLicenceLocked(async () => {
    unlocked = false;
    lockSessionScope();
    infoCache = await root.fotDesktop.getInfo();
    showLicenceGate(infoCache.licence || {});
  });

  function hideBrowserDriveSync() {
    const wrap = $('driveSyncWrap');
    if (wrap) wrap.style.display = 'none';
  }

  async function refreshFolderLabel() {
    const info = await root.fotDesktop.getInfo();
    infoCache = info;
    const label = $('desktopFolderPath');
    if (label) label.textContent = info.reportsFolder || '(not set)';
    const prop = $('desktopProposedPath');
    if (prop) {
      prop.textContent = info.reportsFolderProposed || '';
      const wrap = $('desktopProposeWrap');
      if (wrap) wrap.style.display = info.reportsFolder ? 'none' : 'block';
    }
    const about = $('desktopAboutLic');
    if (about) {
      about.textContent = info.licence && info.licence.licensee
        ? `Licensed to ${info.licence.licensee} — valid until ${info.licence.expires} · Computer code ${info.machineCode}`
        : 'No active licence';
    }
    const who = $('desktopWho');
    if (who && info.session) who.textContent = `Signed in: ${info.session.displayName || info.session.username} (${info.session.role})`;
    return info;
  }

  async function refreshFromFolder() {
    if (!root.FOTSTORE || !root.FOTFOLDER) return;
    const listed = await root.fotDesktop.listReports();
    const merged = root.FOTFOLDER.mergeFolderIntoLocal(root.FOTSTORE.loadAll(), listed.records || []);
    root.FOTSTORE.replaceAll(merged.data);
    const skipNote = listed.skipped && listed.skipped.length
      ? ` (${listed.skipped.length} skipped — not synced / not a test JSON)` : '';
    setMsg(`Loaded ${listed.records.length} report(s)${skipNote}. Conflicts kept: ${merged.conflictCount}.`);
    if (typeof root.refreshCompareSelect === 'function') root.refreshCompareSelect();
    if (typeof root.renderSavedTestsPanel === 'function') root.renderSavedTestsPanel();
  }

  async function persistToFolder(record, pdfBase64) {
    const info = infoCache || await root.fotDesktop.getInfo();
    if (info.licence && !info.licence.canCreate) {
      setMsg('Licence expired/missing — cannot save new tests. Old reports remain available.');
      return null;
    }
    if (!info.reportsFolder) {
      try {
        await root.fotDesktop.acceptProposedFolder();
        await refreshFolderLabel();
      } catch (e) {
        setMsg('Could not create Reports folder: ' + (e.message || e));
        return null;
      }
    }
    try {
      const result = await root.fotDesktop.writeTest({
        id: record.id,
        patientId: record.ptId || record.ptName,
        ptId: record.ptId,
        ptName: record.ptName,
        testDate: record.testDate,
        record,
        pdfBase64: pdfBase64 || null
      });
      setMsg('Saved to Reports folder: ' + (result.base || '') + '.json' + (result.pdfPath ? ' + .pdf' : ''));
      return result;
    } catch (e) {
      setMsg('Folder save failed: ' + (e.message || e));
      return null;
    }
  }

  function injectUi() {
    hideBrowserDriveSync();
    if ($('desktopReportsCard')) {
      refreshFolderLabel();
      return;
    }
    const saveMsg = $('saveMsg');
    if (!saveMsg) return;
    const card = document.createElement('div');
    card.id = 'desktopReportsCard';
    card.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;';
    card.innerHTML = `
      <p id="desktopWho" class="muted" style="margin:0 0 6px;"></p>
      <p id="desktopAboutLic" class="muted" style="margin:0 0 4px;"></p>
      <button type="button" class="secondary" id="desktopRenew" style="margin:0 0 10px;padding:6px 12px;font-size:13px;">Enter renewal key</button>
      <label style="display:block;margin-bottom:6px;"><strong>Reports folder</strong> (per-user subfolder; Google Drive if available, else Documents\\FOT Calculator\\Reports)</label>
      <p class="muted" style="margin:0 0 6px;">Path: <code id="desktopFolderPath">(loading…)</code></p>
      <div id="desktopProposeWrap" style="display:none;margin-bottom:8px;">
        <p class="muted">Suggested: <code id="desktopProposedPath"></code></p>
        <button type="button" class="primary" id="desktopAcceptProposed">Use suggested folder</button>
      </div>
      <div class="actions">
        <button type="button" class="secondary" id="desktopBrowseFolder">Browse…</button>
        <button type="button" class="secondary" id="desktopRefreshFolder">Refresh from folder</button>
        <button type="button" class="secondary" id="desktopOpenFolder">Open folder</button>
        <button type="button" class="secondary" id="desktopOpenRoot">Open FOT Calculator folder</button>
      </div>
      <h3 style="font-size:13px;margin:14px 0 6px;color:var(--accent,#1e3a8a);">Updates</h3>
      <div class="actions">
        <button type="button" class="secondary" id="desktopCheckUpd">Check for updates</button>
        <button type="button" class="secondary" id="desktopInstallFile">Install from file</button>
        <button type="button" class="secondary" id="desktopShareUpd">Share update folder</button>
      </div>
      <div id="desktopUpdPanel" class="muted" style="margin-top:8px;"></div>
      <div id="desktopAdminPanel" style="display:none;margin-top:12px;">
        <h3 style="font-size:13px;margin:0 0 6px;color:var(--accent,#1e3a8a);">Users (admin)</h3>
        <div class="actions">
          <input id="newUserName" placeholder="username" style="max-width:120px;">
          <input id="newUserPass" type="password" placeholder="password" style="max-width:120px;">
          <button type="button" class="secondary" id="desktopAddUser">Add user</button>
        </div>
        <ul id="desktopUserList" style="font-size:13px;"></ul>
      </div>
      <p id="desktopFolderMsg" class="muted" style="margin-top:6px;"></p>
      <button type="button" class="secondary" id="desktopLogout" style="margin-top:8px;">Sign out</button>
    `;
    saveMsg.parentNode.insertBefore(card, saveMsg);
    $('desktopRenew')?.addEventListener('click', () => showLicenceGate((infoCache && infoCache.licence) || {}, { renew: true }));
    $('desktopAcceptProposed')?.addEventListener('click', async () => {
      await root.fotDesktop.acceptProposedFolder();
      await refreshFolderLabel();
      await refreshFromFolder();
    });
    $('desktopBrowseFolder')?.addEventListener('click', async () => {
      const r = await root.fotDesktop.pickReportsFolder();
      if (!r.canceled) { await refreshFolderLabel(); await refreshFromFolder(); }
    });
    $('desktopRefreshFolder')?.addEventListener('click', () => refreshFromFolder());
    $('desktopOpenFolder')?.addEventListener('click', () => root.fotDesktop.openReportsFolder());
    $('desktopOpenRoot')?.addEventListener('click', () => root.fotDesktop.openFotRoot());
    $('desktopLogout')?.addEventListener('click', async () => {
      await root.fotDesktop.logout();
      unlocked = false;
      lockSessionScope();
      showLogin();
    });
    $('desktopCheckUpd')?.addEventListener('click', checkUpdatesUi);
    $('desktopInstallFile')?.addEventListener('click', async () => {
      const r = await root.fotDesktop.installFromFile();
      if (r.canceled) return;
      const panel = $('desktopUpdPanel');
      panel.innerHTML = `Copied to <code>${escH(r.path)}</code>. <button type="button" class="primary" id="updInstallNow">Install now</button>`;
      $('updInstallNow').onclick = () => root.fotDesktop.installUpdate(r.path);
    });
    $('desktopShareUpd')?.addEventListener('click', () => root.fotDesktop.shareUpdate());
    $('desktopAddUser')?.addEventListener('click', async () => {
      try {
        await root.fotDesktop.addUser({ username: $('newUserName').value, password: $('newUserPass').value });
        $('newUserName').value = ''; $('newUserPass').value = '';
        await renderUsers();
      } catch (e) { setMsg(e.message || String(e)); }
    });
    const h = Array.from(document.querySelectorAll('h2')).find(x => /Saved tests/i.test(x.textContent || ''));
    if (h) h.innerHTML = '1c. Saved tests &amp; Reports folder';
    renderUsers();
  }

  async function renderUsers() {
    const info = await root.fotDesktop.getInfo();
    const panel = $('desktopAdminPanel');
    if (!panel) return;
    if (!info.session || info.session.role !== 'admin') { panel.style.display = 'none'; return; }
    panel.style.display = 'block';
    const list = await root.fotDesktop.listUsers();
    const ul = $('desktopUserList');
    ul.innerHTML = '';
    list.forEach(u => {
      const li = document.createElement('li');
      li.textContent = `${u.displayName || u.username} (@${u.username}) — ${u.role} `;
      if (u.username !== info.session.username) {
        const rm = document.createElement('button');
        rm.type = 'button'; rm.className = 'secondary'; rm.textContent = 'Remove';
        rm.onclick = async () => { await root.fotDesktop.removeUser(u.username); renderUsers(); };
        const rp = document.createElement('button');
        rp.type = 'button'; rp.className = 'secondary'; rp.textContent = 'Reset pw';
        rp.onclick = async () => {
          const np = prompt('New password for ' + u.username);
          if (!np) return;
          const r = await root.fotDesktop.resetPassword({ username: u.username, newPassword: np });
          alert(r.note || 'Password reset');
        };
        li.appendChild(rm); li.appendChild(rp);
      }
      ul.appendChild(li);
    });
  }

  async function checkUpdatesUi() {
    const panel = $('desktopUpdPanel');
    panel.textContent = 'Checking GitHub releases…';
    try {
      const r = await root.fotDesktop.checkUpdates();
      if (!r.latest) { panel.textContent = 'No desktop releases found.'; return; }
      if (!r.updateAvailable) {
        panel.innerHTML = `You are on v${escH(r.current)}. Latest is v${escH(r.latest.version)} — up to date.`;
        return;
      }
      panel.innerHTML = `
        <p><strong>Update available:</strong> v${escH(r.current)} → <strong>v${escH(r.latest.version)}</strong></p>
        <pre style="white-space:pre-wrap;font-size:11px;max-height:120px;overflow:auto;background:#f8fafc;padding:8px;border-radius:6px;">${escH(r.latest.body || '')}</pre>
        <button type="button" class="primary" id="updDownload">Download to Updates folder</button>
      `;
      $('updDownload').onclick = async () => {
        panel.textContent = 'Downloading…';
        try {
          const d = await root.fotDesktop.downloadUpdate({
            version: r.latest.version
          });
          panel.innerHTML = `Downloaded to <code>${escH(d.path)}</code> (SHA-256 verified).<br>
            <button type="button" class="primary" id="updInstallNow">Install now</button>
            <button type="button" class="secondary" id="updShare">Share update folder</button>`;
          $('updInstallNow').onclick = () => root.fotDesktop.installUpdate(d.path);
          $('updShare').onclick = () => root.fotDesktop.shareUpdate();
        } catch (e) {
          panel.textContent = 'Download failed: ' + (e.message || e);
        }
      };
    } catch (e) {
      panel.textContent = 'Update check failed: ' + (e.message || e);
    }
  }

  async function init() {
    hideBrowserDriveSync();
    infoCache = await root.fotDesktop.getInfo();
    const lic = infoCache.licence || {};
    if (!lic.ok) { showLicenceGate(lic); return; }   // 2.0: any invalid/expired/missing key = locked
    await bootAfterLicence();
  }

  root.FOTDESKTOP_UI = { init, persistToFolder, refreshFromFolder, hideBrowserDriveSync, licenceBlocksUse };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  } else {
    setTimeout(init, 0);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
