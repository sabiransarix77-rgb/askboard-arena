/**
 * AskBoard Arena — Master Admin CMS Engine
 * Flat Root File: admin.js
 * Features:
 * - Auto Daily VVI 30/50 Challenge Manager (ON/OFF, 10/20/30/50 Qs, Timer, Subject, Bonus XP, Today's Top 10)
 * - Super Student-Side Website Customizer (14+ Feature ON/OFF Switches, Texts, Countdown, Streak XP, Social Bar, Footer, Maintenance Mode)
 * - Silent Firebase Security Status Monitor + 1-Click Copy Safe Rules (auth != null)
 * - Multi-Placement Course Ads Manager (Add / Edit / ON-OFF / Delete / Click Counter)
 * - Smart Auto-Repair JSON Bulk Importer + Dynamic Subject & Chapter Manager + CSV Export
 */

(function () {
  'use strict';

  const LETTERS = ["A", "B", "C", "D"];
  const SUBJECTS_PATH = "askboard/subjects";
  const CHAPTERS_PATH = "askboard/chapters";
  const COURSE_ADS_PATH = "askboard/courseAds";
  const DAILY_SCORES_PATH = "askboard/dailyScores";
  const DEFAULT_CHAPTER = "General";

  const PLACEMENT_LABELS = {
    home: "🏠 Home Dashboard",
    omr: "📝 Live OMR Tab",
    battle_lobby: "⚔️ Battle Lobby",
    battle_result: "🏆 Battle Result Screen",
    rank: "👑 Toppers Tab",
    screen: "📺 Smartboard Screen",
    all: "🌍 All Student Tabs"
  };

  const DEFAULT_SUBJECTS = [
    { id: "physics", name: "Physics", icon: "⚡", enabled: true, order: 1 },
    { id: "chemistry", name: "Chemistry", icon: "🧪", enabled: true, order: 2 },
    { id: "biology", name: "Biology", icon: "🧬", enabled: true, order: 3 },
    { id: "maths", name: "Maths", icon: "📐", enabled: true, order: 4 },
    { id: "hindi", name: "Hindi", icon: "📖", enabled: true, order: 5 },
    { id: "english", name: "English", icon: "🔤", enabled: true, order: 6 }
  ];

  const SAFE_FIREBASE_RULES_JSON = JSON.stringify(
    {
      rules: {
        ".read": "auth != null",
        ".write": "auth != null",
        askboard: {
          liveScores: { ".indexOn": ["score"] },
          students: { ".indexOn": ["xp", "online"] },
          liveDoubts: { ".indexOn": ["uid", "createdAt"] },
          courseAds: { ".indexOn": ["placement", "priority", "active"] },
          dailyScores: {
            $date: { ".indexOn": ["score"] }
          }
        }
      }
    },
    null,
    2
  );

  let configCache = {};
  let studentsCache = [];
  let bannersCache = [];
  let courseAdsCache = [];
  let subjectsCache = DEFAULT_SUBJECTS.slice();
  let subjectsSeeded = false;
  let chaptersCache = [];
  let questionsCache = [];
  let studentFilter = "all";

  function pathOf(key, fallback) {
    return (window.AB && window.AB.PATHS && window.AB.PATHS[key]) || fallback;
  }

  function normText(str) {
    return String(str || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function normChap(c) {
    const clean = String(c || "").trim();
    return clean || DEFAULT_CHAPTER;
  }

  function slugifySubject(name) {
    const base = String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    return base || "subj_" + Date.now();
  }

  function getTodayKey() {
    return window.AB && window.AB.getISTDateKey ? window.AB.getISTDateKey(0) : new Date().toISOString().slice(0, 10);
  }

  // =========================================================================
  // 1. IMAGE AUTO-COMPRESSOR
  // =========================================================================
  function compressImageFile(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("Valid image file select karein!"));
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          try {
            resolve(canvas.toDataURL("image/jpeg", quality || 0.78));
          } catch (e) {
            reject(e);
          }
        };
        img.onerror = () => reject(new Error("Image load nahi ho payi."));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error("File read error."));
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // 2. SILENT AUTH STATUS MONITOR (SECURITY TAB)
  // =========================================================================
  function renderAuthStatusUI(st) {
    const badge = document.getElementById("sec-auth-status-badge");
    const msg = document.getElementById("sec-auth-status-msg");
    if (!badge || !msg) return;

    const status = st || (window.AB && window.AB.getAuthStatus ? window.AB.getAuthStatus() : { state: "idle", message: "Checking..." });

    if (status.state === "signed_in") {
      badge.textContent = "🟢 Protected";
      badge.style.color = "#6ee7b7";
      badge.style.borderColor = "rgba(16,185,129,0.5)";
      msg.innerHTML = `✅ <strong>Silent Firebase Anonymous Auth Active!</strong> Har student background me automatically authenticate ho raha hai. Ab safe rules (<code>auth != null</code>) publish karte hi Firebase ka insecure-rules email band ho jayega.`;
    } else if (status.state === "disabled_in_console") {
      badge.textContent = "⚠️ Setup Pending";
      badge.style.color = "#fde68a";
      badge.style.borderColor = "rgba(245,158,11,0.5)";
      msg.innerHTML = `⚠️ Firebase Console me <strong>Authentication → Sign-in method → Anonymous</strong> abhi OFF hai. Use ON karke neeche diye gaye Safe Rules publish karein.`;
    } else {
      badge.textContent = "ℹ️ Local / Config";
      badge.style.color = "var(--text-sub)";
      msg.textContent = status.message || "Firebase config check karein.";
    }
  }

  // =========================================================================
  // 3. ADMIN PIN GATE & TABS
  // =========================================================================
  function initAdminPinGate() {
    const gate = document.getElementById("admin-pin-gate");
    const shell = document.getElementById("admin-app-shell");
    const form = document.getElementById("admin-pin-form");
    const input = document.getElementById("admin-pin-input");
    const lockBtn = document.getElementById("admin-lock-btn");

    if (!gate || !shell) return;

    const unlockUI = () => {
      sessionStorage.setItem("ab_admin_unlocked", "1");
      gate.classList.add("hidden");
      shell.classList.remove("hidden");
      renderAuthStatusUI();
      startAdminRealtimeListeners();
    };

    if (sessionStorage.getItem("ab_admin_unlocked") === "1") unlockUI();

    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const entered = String(input ? input.value : "").trim();
      if (!entered) {
        window.AB.toast("Admin PIN daalein!", "warn");
        return;
      }

      let validAdminPin = window.AB.DEFAULT_CONFIG.adminPin;
      if (window.AB.db && window.AB.isConfigured) {
        try {
          if (window.AB.authReady) await window.AB.authReady;
          const snap = await window.AB.db.ref(pathOf("config", "askboard/config")).once("value");
          const cfg = snap.val();
          if (cfg && cfg.adminPin) validAdminPin = String(cfg.adminPin);
        } catch (err) {}
      }

      if (entered === validAdminPin) {
        window.AB.sfx.correct();
        if (input) input.value = "";
        unlockUI();
        window.AB.toast("⚙️ Master Admin CMS Unlocked!", "success");
      } else {
        window.AB.sfx.wrong();
        window.AB.toast("❌ Galat Admin PIN!", "error");
        if (input) {
          input.value = "";
          input.focus();
        }
      }
    });

    lockBtn?.addEventListener("click", () => {
      window.AB.sfx.click();
      sessionStorage.removeItem("ab_admin_unlocked");
      window.location.reload();
    });
  }

  function initAdminTabs() {
    document.querySelectorAll(".p-tab-btn[data-ptab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        const tab = btn.getAttribute("data-ptab");
        document.querySelectorAll(".p-tab-btn[data-ptab]").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".admin-tab-section").forEach((sec) => {
          sec.classList.toggle("hidden", sec.id !== `atab-${tab}`);
        });
      });
    });
  }

  // =========================================================================
  // 4. TAB 1: STUDENT DIRECTORY & CSV EXPORT
  // =========================================================================
  function renderStudentDirectory() {
    const listEl = document.getElementById("stu-directory-list");
    const countBadge = document.getElementById("stu-count-badge");
    const kpiOnline = document.getElementById("kpi-online");
    const kpiStudents = document.getElementById("kpi-students");

    const onlineCount = studentsCache.filter((s) => s.online === true).length;
    if (kpiOnline) kpiOnline.textContent = onlineCount;
    if (kpiStudents) kpiStudents.textContent = studentsCache.length;

    if (window.AB.db && window.AB.isConfigured) {
      window.AB.db.ref(`${pathOf("stats", "askboard/stats")}/totalStudents`).set(studentsCache.length).catch(() => {});
    }

    const query = normText(document.getElementById("stu-search-input")?.value || "");
    const filtered = studentsCache.filter((s) => {
      if (studentFilter === "online" && !s.online) return false;
      if (studentFilter === "offline" && s.online) return false;
      if (studentFilter === "phone" && !String(s.phone || "").trim()) return false;
      if (query) {
        const hay = `${s.name || ""} ${s.username || ""} ${s.district || ""} ${s.phone || ""} ${s.stream || ""}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (countBadge) countBadge.textContent = `${filtered.length} / ${studentsCache.length}`;
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:18px;">Koi student nahi mila.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .slice(0, 120)
      .map((s) => {
        const tier = window.AB.getTier(s.xp || 0);
        const phoneStr = s.phone ? ` • 📞 ${window.AB.escapeHtml(s.phone)}` : "";
        const userTag = s.username ? ` <span style="color:var(--accent);font-weight:700;">@${window.AB.escapeHtml(s.username)}</span>` : "";

        return `
          <div class="student-row">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13px;font-weight:800;color:var(--text-main);display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <span>${s.online ? "🟢" : "⚪"} ${window.AB.escapeHtml(s.name || "Student")}</span>
                ${userTag}
              </div>
              <div style="font-size:11px;color:var(--text-sub);margin-top:2px;word-break:break-word;">
                📍 ${window.AB.escapeHtml(s.district || "Bihar")} • ${window.AB.escapeHtml(s.stream || "Science")}${phoneStr}
              </div>
              <div style="font-size:11px;color:var(--gold);font-weight:800;margin-top:2px;">
                ${s.xp || 0} XP (${tier.icon} ${tier.name}) • OMR: ${s.omrCorrect || 0}/${s.omrTotal || 0} • Wins: ${s.battleWins || 0}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              ${
                s.phone
                  ? `<a href="https://wa.me/91${encodeURIComponent(String(s.phone).replace(/\D/g, "").slice(-10))}" target="_blank" rel="noopener noreferrer" class="mini-btn" style="color:#6ee7b7;border-color:rgba(16,185,129,0.4);" title="WhatsApp">💬</a>`
                  : ""
              }
              <button type="button" class="mini-btn danger" data-del-student="${window.AB.escapeHtml(s.id)}">🗑️</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-del-student]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-student");
        const stu = studentsCache.find((x) => x.id === id);
        if (!confirm(`Kya aap "${stu ? stu.name : id}" ka account delete karna chahte hain?`)) return;
        try {
          await window.AB.db.ref(`${pathOf("students", "askboard/students")}/${id}`).remove();
          window.AB.sfx.click();
          window.AB.toast("🗑️ Student delete ho gaya.", "info");
        } catch (err) {
          window.AB.toast("Delete error!", "error");
        }
      });
    });
  }

  function exportStudentsCSV() {
    if (!studentsCache.length) {
      window.AB.toast("Export karne ke liye koi student data nahi hai!", "warn");
      return;
    }
    const headers = ["Name", "Username", "District", "Stream", "Phone", "XP", "OMR_Correct", "OMR_Total", "Battle_Wins", "Online"];
    const esc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = studentsCache.map((s) =>
      [s.name || "", s.username || "", s.district || "", s.stream || "", s.phone || "", s.xp || 0, s.omrCorrect || 0, s.omrTotal || 0, s.battleWins || 0, s.online ? "Yes" : "No"]
        .map(esc)
        .join(",")
    );
    const blob = new Blob(["\uFEFF" + [headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `AskBoard_Students_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    window.AB.sfx.correct();
    window.AB.toast(`📥 ${studentsCache.length} students ka CSV download ho gaya!`, "success");
  }

  // =========================================================================
  // 5. TAB 2: SUBJECTS, CHAPTERS & SMART AUTO-REPAIR BULK IMPORTER
  // =========================================================================
  async function ensureDefaultSubjectsInDB() {
    if (subjectsSeeded || !window.AB.db || !window.AB.isConfigured) return;
    subjectsSeeded = true;
    try {
      const snap = await window.AB.db.ref(SUBJECTS_PATH).once("value");
      if (!snap.exists() || !snap.val()) {
        const seedObj = {};
        DEFAULT_SUBJECTS.forEach((s) => {
          seedObj[s.id] = { name: s.name, icon: s.icon, enabled: true, order: s.order, createdAt: Date.now() };
        });
        await window.AB.db.ref(SUBJECTS_PATH).set(seedObj);
      }
    } catch (err) {}
  }

  function getQuestionCountForSubject(subjectName) {
    const key = normText(subjectName);
    return questionsCache.filter((q) => normText(q.subject) === key).length;
  }

  function getChaptersForSubject(subject) {
    const subjKey = normText(subject);
    const map = new Map();
    chaptersCache
      .filter((c) => normText(c.subject) === subjKey)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .forEach((c) => {
        const key = normText(c.name);
        if (!map.has(key)) map.set(key, { id: c.id, name: c.name, count: 0, savedInDb: true });
      });
    questionsCache.forEach((q) => {
      if (normText(q.subject) !== subjKey) return;
      const ch = normChap(q.chapter);
      const key = normText(ch);
      if (!map.has(key)) map.set(key, { id: null, name: ch, count: 0, savedInDb: false });
      map.get(key).count += 1;
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  }

  function syncAllSubjectDropdowns() {
    const list = subjectsCache.length ? subjectsCache : DEFAULT_SUBJECTS;
    document.querySelectorAll("select[data-dynamic-subjects]").forEach((sel) => {
      const prev = sel.value || list[0].name;
      sel.innerHTML = list.map((s) => `<option value="${window.AB.escapeHtml(s.name)}">${window.AB.escapeHtml(s.icon || "📘")} ${window.AB.escapeHtml(s.name)}</option>`).join("");
      sel.value = list.some((s) => s.name === prev) ? prev : list[0].name;
    });
    document.querySelectorAll("select[data-dynamic-subjects-all]").forEach((sel) => {
      const prev = sel.value || (sel.id === "cfg-daily-subject" ? configCache.dailySubject || "All" : "All");
      sel.innerHTML = `<option value="All">All Visible Subjects (Mix)</option>` + list.map((s) => `<option value="${window.AB.escapeHtml(s.name)}">${window.AB.escapeHtml(s.icon || "📘")} ${window.AB.escapeHtml(s.name)}</option>`).join("");
      sel.value = prev === "All" || list.some((s) => s.name === prev) ? prev : "All";
    });
  }

  function updateDailyEligiblePoolBadge() {
    const badge = document.getElementById("admin-daily-pool-badge");
    if (!badge) return;
    const enabledLower = new Set(subjectsCache.filter((s) => s.enabled !== false).map((s) => normText(s.name)));
    const targetSubj = document.getElementById("cfg-daily-subject")?.value || configCache.dailySubject || "All";
    const eligible = questionsCache.filter((q) => {
      const s = normText(q.subject);
      if (!enabledLower.has(s)) return false;
      if (targetSubj !== "All" && s !== normText(targetSubj)) return false;
      return true;
    }).length;
    badge.textContent = `${eligible} Qs Eligible`;
    badge.style.color = eligible >= 30 ? "#6ee7b7" : "#fde68a";
  }

  function renderSubjectManager() {
    const listEl = document.getElementById("sm-subjects-list");
    const badgeEl = document.getElementById("sm-visible-badge");
    if (!listEl) return;

    const list = subjectsCache.length ? subjectsCache : DEFAULT_SUBJECTS;
    const visibleCount = list.filter((s) => s.enabled !== false).length;
    if (badgeEl) {
      badgeEl.textContent = `${visibleCount} / ${list.length} Visible`;
      badgeEl.style.color = visibleCount > 0 ? "#6ee7b7" : "#fca5a5";
    }

    listEl.innerHTML = list
      .map((s) => {
        const isOn = s.enabled !== false;
        const qCount = getQuestionCountForSubject(s.name);
        const chCount = getChaptersForSubject(s.name).length;
        return `
          <div class="sm-subj-row ${isOn ? "" : "is-hidden"}">
            <div class="sm-subj-info">
              <div class="sm-subj-title">${window.AB.escapeHtml(s.icon || "📘")} ${window.AB.escapeHtml(s.name)}</div>
              <div class="sm-subj-meta">${qCount} Qs • ${chCount} Ch • <strong style="color:${isOn ? "#6ee7b7" : "#fca5a5"};">${isOn ? "👁️ Visible" : "🙈 Hidden"}</strong></div>
            </div>
            <div class="sm-subj-actions">
              <label class="toggle-switch">
                <input type="checkbox" data-toggle-subj="${window.AB.escapeHtml(s.id)}" ${isOn ? "checked" : ""}>
                <span class="toggle-slider"></span>
              </label>
              <button type="button" class="mini-btn danger" data-del-subj="${window.AB.escapeHtml(s.id)}">🗑️</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-toggle-subj]").forEach((chk) => {
      chk.addEventListener("change", async () => {
        const id = chk.getAttribute("data-toggle-subj");
        const target = subjectsCache.find((x) => x.id === id);
        if (!target) return;
        try {
          await window.AB.db.ref(`${SUBJECTS_PATH}/${id}`).update({ name: target.name, icon: target.icon || "📘", enabled: !!chk.checked, order: target.order || 99 });
          window.AB.sfx.click();
          window.AB.toast(chk.checked ? `👁️ "${target.name}" Visible!` : `🙈 "${target.name}" Hidden!`, "info", 1800);
        } catch (err) {}
      });
    });

    listEl.querySelectorAll("[data-del-subj]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-subj");
        const target = subjectsCache.find((x) => x.id === id);
        if (!target || subjectsCache.length <= 1) return;
        if (!confirm(`Subject "${target.name}" ko list se hatayein?`)) return;
        try {
          await window.AB.db.ref(`${SUBJECTS_PATH}/${id}`).remove();
          window.AB.sfx.click();
        } catch (err) {}
      });
    });

    updateDailyEligiblePoolBadge();
  }

  async function addNewSubject() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const nameInp = document.getElementById("sm-new-subject-name");
    const iconSel = document.getElementById("sm-subject-icon");
    const rawName = (nameInp ? nameInp.value : "").trim();
    if (rawName.length < 2) { window.AB.toast("Subject ka naam likhein!", "warn"); return; }
    if (subjectsCache.some((s) => normText(s.name) === normText(rawName))) { window.AB.toast(`"${rawName}" pehle se list me hai!`, "warn"); return; }
    const id = slugifySubject(rawName);
    const maxOrder = subjectsCache.reduce((m, s) => Math.max(m, Number(s.order) || 0), 0);
    try {
      await window.AB.db.ref(`${SUBJECTS_PATH}/${id}`).set({ name: rawName, icon: iconSel ? iconSel.value : "📘", enabled: true, order: maxOrder + 1, createdAt: Date.now() });
      if (nameInp) nameInp.value = "";
      window.AB.sfx.correct();
      window.AB.toast(`✅ Subject "${rawName}" add ho gaya!`, "success");
    } catch (err) {}
  }

  async function bulkToggleSubjects(mode) {
    if (!window.AB.db || !window.AB.isConfigured || !subjectsCache.length) return;
    const updates = {};
    subjectsCache.forEach((s) => {
      updates[`${s.id}/enabled`] = mode === "hideEmpty" ? getQuestionCountForSubject(s.name) > 0 : true;
    });
    try {
      await window.AB.db.ref(SUBJECTS_PATH).update(updates);
      window.AB.sfx.correct();
      window.AB.toast(mode === "hideEmpty" ? "🙈 Empty subjects hide ho gaye!" : "👁️ Sabhi subjects visible ho gaye!", "success");
    } catch (err) {}
  }

  function populateChapterSelect(selectId, subject, includeAllOption = false) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const prev = sel.value;

    if (includeAllOption && subject === "All") {
      sel.innerHTML = `<option value="All">All Chapters</option>`;
      sel.value = "All";
      return;
    }

    const list = getChaptersForSubject(subject);
    let html = includeAllOption ? `<option value="All">All Chapters (${list.length})</option>` : "";
    if (!includeAllOption && !list.some((c) => normText(c.name) === normText(DEFAULT_CHAPTER))) {
      html += `<option value="${DEFAULT_CHAPTER}">${DEFAULT_CHAPTER} (0 Qs)</option>`;
    }
    list.forEach((ch) => {
      html += `<option value="${window.AB.escapeHtml(ch.name)}">${window.AB.escapeHtml(ch.name)} (${ch.count} Qs)</option>`;
    });

    sel.innerHTML = html;
    if (Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
    else if (includeAllOption) sel.value = "All";
    else if (list.length) sel.value = list[0].name;
  }

  function refreshAllChapterSelects() {
    populateChapterSelect("qb-bulk-chapter", document.getElementById("qb-bulk-subject")?.value || "Physics", false);
    populateChapterSelect("qb-chapter", document.getElementById("qb-subject")?.value || "Physics", false);
    populateChapterSelect("qb-filter-chapter", document.getElementById("qb-filter-subject")?.value || "All", true);
    renderChapterManagerList();
  }

  function renderChapterManagerList() {
    const wrap = document.getElementById("cm-chapters-list");
    const subj = document.getElementById("cm-subject")?.value || "Physics";
    if (!wrap) return;
    const list = getChaptersForSubject(subj);
    if (!list.length) {
      wrap.innerHTML = `<div style="font-size:12px;color:var(--text-sub);padding:6px 2px;">${window.AB.escapeHtml(subj)} me abhi koi chapter nahi hai.</div>`;
      return;
    }

    wrap.innerHTML = list
      .map(
        (ch) => `
          <div class="sm-subj-row">
            <div class="sm-subj-info">
              <div class="sm-subj-title">📂 ${window.AB.escapeHtml(ch.name)}</div>
              <div class="sm-subj-meta">${ch.count} VVI Questions</div>
            </div>
            <div class="sm-subj-actions">
              <button type="button" class="mini-btn" data-use-chap="${window.AB.escapeHtml(ch.name)}" style="color:var(--accent);border-color:rgba(var(--accent-rgb),0.45);">🚀 Use</button>
              ${ch.savedInDb && ch.id ? `<button type="button" class="mini-btn danger" data-del-chap-meta="${window.AB.escapeHtml(ch.id)}" data-chap-name="${window.AB.escapeHtml(ch.name)}">🗑️</button>` : ""}
            </div>
          </div>
        `
      )
      .join("");

    wrap.querySelectorAll("[data-use-chap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chName = btn.getAttribute("data-use-chap");
        ["qb-bulk-subject", "qb-subject"].forEach((id) => { const el = document.getElementById(id); if (el) el.value = subj; });
        populateChapterSelect("qb-bulk-chapter", subj, false);
        populateChapterSelect("qb-chapter", subj, false);
        ["qb-bulk-chapter", "qb-chapter"].forEach((id) => { const el = document.getElementById(id); if (el) el.value = chName; });
        window.AB.sfx.click();
        window.AB.toast(`🎯 Target set: ${subj} → ${chName}!`, "success", 2200);
        document.getElementById("qb-bulk-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    wrap.querySelectorAll("[data-del-chap-meta]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-chap-meta");
        if (!confirm(`Chapter "${btn.getAttribute("data-chap-name")}" hatayein?`)) return;
        try { await window.AB.db.ref(`${CHAPTERS_PATH}/${id}`).remove(); window.AB.sfx.click(); } catch (err) {}
      });
    });
  }

  async function addNewChapter() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const subj = document.getElementById("cm-subject")?.value || "Physics";
    const inp = document.getElementById("cm-new-chapter-name");
    const name = (inp ? inp.value : "").trim();
    if (name.length < 2) { window.AB.toast("Chapter ka naam likhein!", "warn"); return; }
    if (getChaptersForSubject(subj).some((c) => normText(c.name) === normText(name))) { window.AB.toast(`"${name}" pehle se bana hai!`, "warn"); return; }
    try {
      await window.AB.db.ref(CHAPTERS_PATH).push({ subject: subj, name, createdAt: Date.now() });
      if (inp) inp.value = "";
      window.AB.sfx.correct();
      window.AB.toast(`📂 "${name}" (${subj}) add ho gaya!`, "success");
    } catch (err) {}
  }

  // SMART AUTO-REPAIR BULK IMPORTER
  function parseAnswerValue(raw) {
    if (typeof raw === "number" && raw >= 0 && raw <= 3) return raw;
    const s = String(raw || "").trim().toUpperCase();
    if (s === "0" || s === "A" || s === "(A)") return 0;
    if (s === "1" || s === "B" || s === "(B)") return 1;
    if (s === "2" || s === "C" || s === "(C)") return 2;
    if (s === "3" || s === "D" || s === "(D)") return 3;
    const m = s.match(/\b([A-D])\b|\(([A-D])\)/);
    return m ? LETTERS.indexOf(m[1] || m[2]) : -1;
  }

  function normalizeParsedQuestion(item, targetSubject, targetChapter) {
    if (!item || typeof item !== "object") return null;
    const qText = String(item.q || item.question || "").trim();
    const opts = Array.isArray(item.options) ? item.options.map((o) => String(o || "").trim()) : [];
    const ansIdx = parseAnswerValue(item.ans !== undefined ? item.ans : item.answer);
    if (qText && opts.length === 4 && opts.every(Boolean) && ansIdx >= 0 && ansIdx <= 3) {
      return { subject: targetSubject, chapter: targetChapter, q: qText, options: opts, ans: ansIdx };
    }
    return null;
  }

  function rescueSingleJsonObject(objText, targetSubject, targetChapter) {
    const cleaned = String(objText || "").replace(/,\s*([}\]])/g, "$1").replace(/[\u201C\u201D]/g, "'").trim();
    try {
      const norm = normalizeParsedQuestion(JSON.parse(cleaned), targetSubject, targetChapter);
      if (norm) return norm;
    } catch (e) {}
    try {
      const qMatch = cleaned.match(/"(?:q|question)"\s*:\s*"([\s\S]*?)"\s*,\s*"options"/i);
      const optMatch = cleaned.match(/"options"\s*:\s*(\[[\s\S]*?\])\s*,\s*"(?:ans|answer)"/i);
      const ansMatch = cleaned.match(/"(?:ans|answer)"\s*:\s*("?[0-3A-Da-d]"?)/i);
      if (qMatch && optMatch && ansMatch) {
        const qText = qMatch[1].replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
        let opts = null;
        try {
          opts = JSON.parse(optMatch[1].replace(/,\s*\]/g, "]"));
        } catch (err) {
          const rawOptMatches = optMatch[1].match(/"([^"]*)"/g);
          if (rawOptMatches && rawOptMatches.length === 4) opts = rawOptMatches.map((s) => s.slice(1, -1).trim());
        }
        return normalizeParsedQuestion({ q: qText, options: opts, ans: ansMatch[1].replace(/"/g, "") }, targetSubject, targetChapter);
      }
    } catch (e) {}
    return null;
  }

  function parseBulkQuestions(rawInput, targetSubject, targetChapter) {
    const raw = String(rawInput || "").trim();
    if (!raw) return [];
    let jsonCandidate = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
    const firstBracket = jsonCandidate.indexOf("[");
    const firstBrace = jsonCandidate.indexOf("{");

    if (firstBracket !== -1 || firstBrace !== -1) {
      let slice = firstBracket !== -1
        ? (jsonCandidate.lastIndexOf("]") > firstBracket ? jsonCandidate.slice(firstBracket, jsonCandidate.lastIndexOf("]") + 1) : jsonCandidate.slice(firstBracket))
        : "[" + jsonCandidate.slice(firstBrace) + "]";

      let repaired = slice.replace(/,\s*([}\]])/g, "$1").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
      if (repaired.startsWith("[") && !repaired.trim().endsWith("]")) {
        const lastCloseBrace = repaired.lastIndexOf("}");
        if (lastCloseBrace !== -1) repaired = repaired.slice(0, lastCloseBrace + 1) + "]";
      }

      try {
        const parsed = JSON.parse(repaired);
        if (Array.isArray(parsed)) {
          const valid = parsed.map((it) => normalizeParsedQuestion(it, targetSubject, targetChapter)).filter(Boolean);
          if (valid.length) return valid;
        }
      } catch (e) {}

      const objChunks = repaired.match(/\{[\s\S]*?\}(?=\s*,|\s*\]|\s*$)/g);
      if (objChunks && objChunks.length) {
        const rescued = objChunks.map((ch) => rescueSingleJsonObject(ch, targetSubject, targetChapter)).filter(Boolean);
        if (rescued.length) return rescued;
      }
    }

    const results = [];
    const blocks = raw.replace(/\r\n/g, "\n").split(/(?=(?:^|\n)\s*(?:Q\.?\s*)?\d{1,3}\s*[\.\)]\s+)/i).map((b) => b.trim()).filter(Boolean);
    blocks.forEach((block) => {
      const ansMatch = block.match(/(?:सही\s*उत्तर|उत्तर|Ans(?:wer)?|Correct)\s*(?:है)?\s*[:\-–—\.]*\s*\(?([A-Da-d])\)?/i);
      if (!ansMatch) return;
      const ansIdx = LETTERS.indexOf(ansMatch[1].toUpperCase());
      if (ansIdx < 0 || ansIdx > 3) return;
      const withoutAns = block.slice(0, ansMatch.index).trim();
      const optRegex = /(?:\(([A-Da-d])\)|(?:^|\s)([A-Da-d])[\.\)])\s*/g;
      const matches = [];
      let m;
      while ((m = optRegex.exec(withoutAns)) !== null) {
        matches.push({ letter: (m[1] || m[2]).toUpperCase(), index: m.index, end: m.index + m[0].length });
      }
      const aPos = matches.find((x) => x.letter === "A");
      const bPos = aPos && matches.find((x) => x.letter === "B" && x.index > aPos.index);
      const cPos = bPos && matches.find((x) => x.letter === "C" && x.index > bPos.index);
      const dPos = cPos && matches.find((x) => x.letter === "D" && x.index > cPos.index);
      if (!aPos || !bPos || !cPos || !dPos) return;
      const qText = withoutAns.slice(0, aPos.index).replace(/^(?:Q\.?\s*)?\d{1,3}\s*[\.\)]\s*/i, "").replace(/\s+/g, " ").trim();
      const opts = [
        withoutAns.slice(aPos.end, bPos.index).replace(/\s+/g, " ").trim(),
        withoutAns.slice(bPos.end, cPos.index).replace(/\s+/g, " ").trim(),
        withoutAns.slice(cPos.end, dPos.index).replace(/\s+/g, " ").trim(),
        withoutAns.slice(dPos.end).replace(/\s+/g, " ").trim()
      ];
      if (qText && opts.every(Boolean)) results.push({ subject: targetSubject, chapter: targetChapter, q: qText, options: opts, ans: ansIdx });
    });
    return results;
  }

  function findDuplicateCount(parsedItems, targetSubject, targetChapter) {
    const existingSet = new Set(
      questionsCache
        .filter((q) => normText(q.subject) === normText(targetSubject) && normText(normChap(q.chapter)) === normText(targetChapter))
        .map((q) => normText(q.q))
    );
    const uniqueNew = [];
    let skipped = 0;
    parsedItems.forEach((item) => {
      const key = normText(item.q);
      if (existingSet.has(key)) skipped++;
      else { existingSet.add(key); uniqueNew.push(item); }
    });
    return { uniqueNew, skipped };
  }

  function previewBulkImport() {
    const box = document.getElementById("qb-bulk-preview-box");
    const raw = document.getElementById("qb-bulk-input")?.value || "";
    const subj = document.getElementById("qb-bulk-subject")?.value || "Physics";
    const chap = normChap(document.getElementById("qb-bulk-chapter")?.value);

    const parsed = parseBulkQuestions(raw, subj, chap);
    if (!box) return;
    box.classList.remove("hidden");

    if (!parsed.length) {
      window.AB.sfx.wrong();
      box.innerHTML = `<div style="color:#fca5a5;font-weight:700;">❌ Koi valid objective question detect nahi hua!</div>`;
      return;
    }

    const { uniqueNew, skipped } = findDuplicateCount(parsed, subj, chap);
    window.AB.sfx.click();
    box.innerHTML = `
      <div style="font-weight:800;color:#6ee7b7;margin-bottom:6px;">
        ✅ ${uniqueNew.length} Naye Questions Ready → <strong>${window.AB.escapeHtml(subj)} (${window.AB.escapeHtml(chap)})</strong>
        ${skipped > 0 ? `<span style="color:#fde68a;"> • ${skipped} Duplicates Auto-Skip</span>` : ""}
      </div>
      ${uniqueNew.slice(0, 3).map((item, i) => `<div style="font-size:11.5px;color:var(--text-sub);margin-top:4px;padding-top:4px;border-top:1px solid var(--border-glass);"><strong>${i + 1}.</strong> ${window.AB.escapeHtml(item.q.slice(0, 95))} <span style="color:#6ee7b7;font-weight:800;">[Ans: ${LETTERS[item.ans]}]</span></div>`).join("")}
    `;
  }

  async function runBulkImport() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const raw = document.getElementById("qb-bulk-input")?.value || "";
    const subj = document.getElementById("qb-bulk-subject")?.value || "Physics";
    const chap = normChap(document.getElementById("qb-bulk-chapter")?.value);

    const parsed = parseBulkQuestions(raw, subj, chap);
    if (!parsed.length) { window.AB.sfx.wrong(); window.AB.toast("❌ Koi valid question detect nahi hua!", "error"); return; }
    const { uniqueNew, skipped } = findDuplicateCount(parsed, subj, chap);
    if (!uniqueNew.length) { window.AB.toast(`⚠️ Sabhi ${skipped} questions pehle se saved hain!`, "warn"); return; }

    const btn = document.getElementById("qb-bulk-import-btn");
    if (btn) { btn.disabled = true; btn.textContent = `Importing ${uniqueNew.length} Qs...`; }

    try {
      const qRef = window.AB.db.ref(pathOf("questions", "askboard/questions"));
      const batchUpdates = {};
      const now = Date.now();
      uniqueNew.forEach((item, idx) => {
        batchUpdates[qRef.push().key] = { subject: subj, chapter: chap, q: item.q, options: item.options, ans: item.ans, updatedAt: now + idx };
      });
      await qRef.update(batchUpdates);
      document.getElementById("qb-bulk-input").value = "";
      document.getElementById("qb-bulk-preview-box")?.classList.add("hidden");
      window.AB.sfx.win();
      window.AB.toast(`🚀 ${uniqueNew.length} Questions "${subj} → ${chap}" me import ho gaye!`, "success", 3200);
    } catch (err) {
      window.AB.toast("Import error!", "error");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "🚀 Import All Questions"; }
    }
  }

  function copyAIPrompt() {
    const subj = document.getElementById("qb-bulk-subject")?.value || "Physics";
    const chap = normChap(document.getElementById("qb-bulk-chapter")?.value);
    const promptText = `Convert ALL objective MCQ questions from this PDF/image into a single valid JSON array ONLY (no extra text).
Schema:
[
  {
    "subject": "${subj}",
    "chapter": "${chap}",
    "q": "Question text here (use single quotes '...' inside text, never double quotes)",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "ans": 0
  }
]
Rules: "ans" is 0 for A, 1 for B, 2 for C, 3 for D. Include ALL questions cleanly.`;
    navigator.clipboard?.writeText(promptText).then(() => {
      window.AB.sfx.correct();
      window.AB.toast(`📋 AI JSON Prompt (${subj} → ${chap}) copied!`, "success");
    });
  }

  function resetSingleForm() {
    document.getElementById("qb-edit-id").value = "";
    document.getElementById("qb-form-title").textContent = "➕ Single VVI Question Add";
    document.getElementById("qb-cancel-edit-btn")?.classList.add("hidden");
    document.getElementById("qb-save-btn").textContent = "➕ Add VVI Question";
    document.getElementById("qb-q").value = "";
    for (let i = 0; i < 4; i++) document.getElementById(`qb-opt-${i}`).value = "";
    document.getElementById("qb-ans").value = "0";
  }

  async function saveSingleQuestion() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const editId = document.getElementById("qb-edit-id")?.value.trim() || "";
    const subject = document.getElementById("qb-subject")?.value || "Physics";
    const chapter = normChap(document.getElementById("qb-chapter")?.value);
    const ans = Number(document.getElementById("qb-ans")?.value) || 0;
    const q = (document.getElementById("qb-q")?.value || "").trim();
    const options = [0, 1, 2, 3].map((i) => (document.getElementById(`qb-opt-${i}`)?.value || "").trim());

    if (!q || options.some((o) => !o)) { window.AB.sfx.wrong(); window.AB.toast("Question aur charo options bharna zaroori hai!", "warn"); return; }

    const payload = { subject, chapter, q, options, ans, updatedAt: Date.now() };
    try {
      const qRef = window.AB.db.ref(pathOf("questions", "askboard/questions"));
      if (editId) await qRef.child(editId).update(payload);
      else await qRef.push(payload);
      window.AB.sfx.correct();
      window.AB.toast(editId ? "✅ Question update ho gaya!" : "✅ Naya question add ho gaya!", "success");
      resetSingleForm();
    } catch (err) { window.AB.toast("Save error!", "error"); }
  }

  function renderQuestionBankList() {
    const listEl = document.getElementById("qb-list-wrap");
    const countBadge = document.getElementById("qb-count-badge");
    const kpiQ = document.getElementById("kpi-questions");
    const delSubjBtn = document.getElementById("qb-delete-subject-btn");
    const delChapBtn = document.getElementById("qb-delete-chapter-btn");

    if (kpiQ) kpiQ.textContent = questionsCache.length;
    updateDailyEligiblePoolBadge();

    const subj = document.getElementById("qb-filter-subject")?.value || "All";
    const chap = document.getElementById("qb-filter-chapter")?.value || "All";
    const query = normText(document.getElementById("qb-search-input")?.value || "");

    const filtered = questionsCache.filter((item) => {
      if (subj !== "All" && normText(item.subject) !== normText(subj)) return false;
      if (subj !== "All" && chap !== "All" && normText(normChap(item.chapter)) !== normText(chap)) return false;
      if (query && !`${item.q || ""} ${item.chapter || ""} ${(item.options || []).join(" ")}`.toLowerCase().includes(query)) return false;
      return true;
    });

    if (countBadge) countBadge.textContent = `${filtered.length} Qs`;
    delChapBtn?.classList.toggle("hidden", !(subj !== "All" && chap !== "All" && filtered.length > 0));
    delSubjBtn?.classList.toggle("hidden", !(subj !== "All" && chap === "All" && filtered.length > 0));
    if (delSubjBtn && subj !== "All") delSubjBtn.textContent = `🗑️ Delete ${subj}`;
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:18px;">Koi saved question nahi mila.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .slice(0, 120)
      .map((item, idx) => {
        const ansIdx = Number(item.ans) || 0;
        return `
          <div style="padding:10px 11px;border-radius:11px;background:var(--bg-elevated);border:1px solid var(--border-glass);margin-bottom:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
              <span style="font-size:11px;font-weight:800;color:var(--accent);">#${idx + 1} • ${window.AB.escapeHtml(item.subject || "VVI")} → ${window.AB.escapeHtml(normChap(item.chapter))}</span>
              <div style="display:flex;gap:5px;">
                <button type="button" class="mini-btn" data-edit-q="${window.AB.escapeHtml(item.id)}">✏️ Edit</button>
                <button type="button" class="mini-btn danger" data-del-q="${window.AB.escapeHtml(item.id)}">🗑️</button>
              </div>
            </div>
            <div style="font-size:12.5px;font-weight:700;color:var(--text-main);line-height:1.4;margin-bottom:5px;word-break:break-word;">${window.AB.escapeHtml(item.q)}</div>
            <div style="font-size:11.5px;color:#6ee7b7;font-weight:700;">✅ Ans (${LETTERS[ansIdx]}): ${window.AB.escapeHtml((item.options && item.options[ansIdx]) || "")}</div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-edit-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = questionsCache.find((q) => q.id === btn.getAttribute("data-edit-q"));
        if (!found) return;
        document.getElementById("qb-tab-single")?.click();
        document.getElementById("qb-edit-id").value = found.id;
        document.getElementById("qb-form-title").textContent = "✏️ Edit VVI Question";
        document.getElementById("qb-cancel-edit-btn")?.classList.remove("hidden");
        document.getElementById("qb-save-btn").textContent = "💾 Update Question";
        const subjSel = document.getElementById("qb-subject");
        if (subjSel && found.subject) subjSel.value = found.subject;
        populateChapterSelect("qb-chapter", found.subject || "Physics", false);
        const chapSel = document.getElementById("qb-chapter");
        if (chapSel) chapSel.value = normChap(found.chapter);
        document.getElementById("qb-ans").value = String(Number(found.ans) || 0);
        document.getElementById("qb-q").value = found.q || "";
        (found.options || []).forEach((opt, i) => { const inp = document.getElementById(`qb-opt-${i}`); if (inp) inp.value = opt || ""; });
        document.getElementById("qb-single-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    listEl.querySelectorAll("[data-del-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Is question ko delete karein?")) return;
        try { await window.AB.db.ref(`${pathOf("questions", "askboard/questions")}/${btn.getAttribute("data-del-q")}`).remove(); window.AB.sfx.click(); } catch (err) {}
      });
    });
  }

  async function deleteFilteredQuestions(scope) {
    const subj = document.getElementById("qb-filter-subject")?.value || "All";
    const chap = document.getElementById("qb-filter-chapter")?.value || "All";
    if (subj === "All") return;
    const toDelete = questionsCache.filter((q) => normText(q.subject) === normText(subj) && (scope !== "chapter" || normText(normChap(q.chapter)) === normText(chap)));
    if (!toDelete.length) return;
    if (!confirm(`⚠️ Sabhi ${toDelete.length} questions permanently delete karein?`)) return;
    const updates = {};
    toDelete.forEach((q) => { updates[q.id] = null; });
    try {
      await window.AB.db.ref(pathOf("questions", "askboard/questions")).update(updates);
      window.AB.sfx.click();
      window.AB.toast(`🗑️ ${toDelete.length} questions delete ho gaye.`, "info");
    } catch (err) {}
  }

  // =========================================================================
  // 6. TAB 3: DAILY VVI 30/50 TODAY TOP 10 MONITOR
  // =========================================================================
  function renderAdminDailyTop10(rawObj) {
    const el = document.getElementById("admin-daily-top10");
    if (!el) return;
    const sorted = Object.values(rawObj || {})
      .filter((s) => s && s.name)
      .sort((a, b) => (b.score || 0) - (a.score || 0) || (a.timeSec || 9999) - (b.timeSec || 9999));

    if (!sorted.length) {
      el.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:14px;">Aaj abhi tak kisi student ne Daily Challenge submit nahi kiya hai.</div>`;
      return;
    }

    el.innerHTML = sorted
      .slice(0, 10)
      .map((s, i) => {
        const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
        return `
          <div class="lb-row">
            <div class="lb-left">
              <div class="lb-rank">${medal}</div>
              <div style="min-width:0;">
                <div class="lb-name">${window.AB.escapeHtml(s.name)}</div>
                <div class="lb-sub">${window.AB.escapeHtml(s.district || "Bihar")} • ${s.correct}/${s.total} (${s.accuracy}%)</div>
              </div>
            </div>
            <div class="lb-score">${s.score} pts</div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // 7. TAB 4: MULTI-PLACEMENT COURSE ADS MANAGER
  // =========================================================================
  function resetCourseAdForm() {
    document.getElementById("ad-edit-id").value = "";
    document.getElementById("ad-form-title").textContent = "📣 Naya Course Ad Banayein";
    document.getElementById("ad-cancel-edit-btn")?.classList.add("hidden");
    document.getElementById("ad-save-btn").textContent = "🚀 Save & Publish Ad";
    document.getElementById("ad-title").value = "";
    document.getElementById("ad-subtitle").value = "";
    document.getElementById("ad-badge").value = "🔥 NEW BATCH 2027";
    document.getElementById("ad-price").value = "";
    document.getElementById("ad-old-price").value = "";
    document.getElementById("ad-btn-text").value = "Batch Join Karein →";
    document.getElementById("ad-link").value = "";
    document.getElementById("ad-placement").value = "home";
    document.getElementById("ad-theme").value = "gold";
    document.getElementById("ad-priority").value = "1";
    document.getElementById("ad-img-url").value = "";
    document.getElementById("ad-active").checked = true;
    document.getElementById("ad-img-preview")?.classList.add("hidden");
  }

  async function saveCourseAd() {
    if (!window.AB.db || !window.AB.isConfigured) { window.AB.toast("Firebase configured nahi hai!", "error"); return; }
    const editId = document.getElementById("ad-edit-id")?.value.trim() || "";
    const title = (document.getElementById("ad-title")?.value || "").trim();
    if (title.length < 3) { window.AB.sfx.wrong(); window.AB.toast("Course Ad ka Title likhna zaroori hai!", "warn"); return; }

    const payload = {
      title,
      subtitle: (document.getElementById("ad-subtitle")?.value || "").trim(),
      badge: (document.getElementById("ad-badge")?.value || "").trim() || "🔥 COURSE OFFER",
      price: (document.getElementById("ad-price")?.value || "").trim(),
      oldPrice: (document.getElementById("ad-old-price")?.value || "").trim(),
      btnText: (document.getElementById("ad-btn-text")?.value || "").trim() || "Join Now →",
      link: (document.getElementById("ad-link")?.value || "").trim(),
      placement: document.getElementById("ad-placement")?.value || "home",
      theme: document.getElementById("ad-theme")?.value || "gold",
      priority: Math.max(1, parseInt(document.getElementById("ad-priority")?.value || "1", 10) || 1),
      imageUrl: (document.getElementById("ad-img-url")?.value || "").trim(),
      active: !!document.getElementById("ad-active")?.checked,
      updatedAt: Date.now()
    };

    try {
      const ref = window.AB.db.ref(COURSE_ADS_PATH);
      if (editId) await ref.child(editId).update(payload);
      else { payload.clicks = 0; payload.createdAt = Date.now(); await ref.push(payload); }
      window.AB.sfx.correct();
      window.AB.toast(editId ? "✅ Course Ad update ho gaya!" : "📣 Naya Course Ad LIVE ho gaya!", "success");
      resetCourseAdForm();
    } catch (err) { window.AB.toast("Course Ad save error!", "error"); }
  }

  function renderCourseAdsAdmin() {
    const listEl = document.getElementById("ad-list-wrap");
    const countBadge = document.getElementById("ad-count-badge");
    const kpiAds = document.getElementById("kpi-ads");

    const activeCount = courseAdsCache.filter((a) => a.active !== false).length;
    if (kpiAds) kpiAds.textContent = `${activeCount}/${courseAdsCache.length}`;
    if (countBadge) countBadge.textContent = `${activeCount} Active / ${courseAdsCache.length} Total`;
    if (!listEl) return;

    if (!courseAdsCache.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:18px;">Abhi koi Course Ad nahi bana hai.</div>`;
      return;
    }

    listEl.innerHTML = courseAdsCache
      .map((ad) => {
        const isOn = ad.active !== false;
        const placeLabel = PLACEMENT_LABELS[ad.placement] || ad.placement || "Home";
        const priceInfo = ad.price ? ` • 💰 ${window.AB.escapeHtml(ad.price)}` : "";
        return `
          <div class="sm-subj-row ${isOn ? "" : "is-hidden"}" style="flex-direction:column;align-items:stretch;gap:8px;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <div style="min-width:0;flex:1;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px;">
                  <span class="badge" style="font-size:10px;padding:2px 7px;">${window.AB.escapeHtml(placeLabel)}</span>
                  <span style="font-size:10.5px;color:var(--gold);font-weight:800;">👆 ${Number(ad.clicks) || 0} Clicks</span>
                </div>
                <div class="sm-subj-title">${window.AB.escapeHtml(ad.title)}</div>
                <div class="sm-subj-meta">${window.AB.escapeHtml(ad.subtitle || "")}${priceInfo}</div>
              </div>
              <label class="toggle-switch"><input type="checkbox" data-toggle-ad="${window.AB.escapeHtml(ad.id)}" ${isOn ? "checked" : ""}><span class="toggle-slider"></span></label>
            </div>
            ${ad.imageUrl ? `<img src="${window.AB.escapeHtml(ad.imageUrl)}" alt="Ad" style="width:100%;max-height:110px;object-fit:cover;border-radius:9px;">` : ""}
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <span style="font-size:10.5px;color:var(--text-dim);">Theme: ${window.AB.escapeHtml(ad.theme || "gold")} • Order #${ad.priority || 1}</span>
              <div style="display:flex;gap:6px;">
                <button type="button" class="mini-btn" data-edit-ad="${window.AB.escapeHtml(ad.id)}">✏️ Edit</button>
                <button type="button" class="mini-btn danger" data-del-ad="${window.AB.escapeHtml(ad.id)}">🗑️ Delete</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-toggle-ad]").forEach((chk) => {
      chk.addEventListener("change", async () => {
        try {
          await window.AB.db.ref(`${COURSE_ADS_PATH}/${chk.getAttribute("data-toggle-ad")}`).update({ active: !!chk.checked });
          window.AB.sfx.click();
        } catch (err) {}
      });
    });

    listEl.querySelectorAll("[data-edit-ad]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ad = courseAdsCache.find((x) => x.id === btn.getAttribute("data-edit-ad"));
        if (!ad) return;
        window.AB.sfx.click();
        document.getElementById("ad-edit-id").value = ad.id;
        document.getElementById("ad-form-title").textContent = "✏️ Edit Course Ad";
        document.getElementById("ad-cancel-edit-btn")?.classList.remove("hidden");
        document.getElementById("ad-save-btn").textContent = "💾 Update Course Ad";
        document.getElementById("ad-title").value = ad.title || "";
        document.getElementById("ad-subtitle").value = ad.subtitle || "";
        document.getElementById("ad-badge").value = ad.badge || "";
        document.getElementById("ad-price").value = ad.price || "";
        document.getElementById("ad-old-price").value = ad.oldPrice || "";
        document.getElementById("ad-btn-text").value = ad.btnText || "";
        document.getElementById("ad-link").value = ad.link || "";
        document.getElementById("ad-placement").value = ad.placement || "home";
        document.getElementById("ad-theme").value = ad.theme || "gold";
        document.getElementById("ad-priority").value = String(ad.priority || 1);
        document.getElementById("ad-img-url").value = ad.imageUrl || "";
        document.getElementById("ad-active").checked = ad.active !== false;
        const prev = document.getElementById("ad-img-preview");
        if (prev) {
          if (ad.imageUrl) { prev.src = ad.imageUrl; prev.classList.remove("hidden"); }
          else prev.classList.add("hidden");
        }
        document.getElementById("ad-form-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    listEl.querySelectorAll("[data-del-ad]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Is Course Ad ko delete karein?")) return;
        try { await window.AB.db.ref(`${COURSE_ADS_PATH}/${btn.getAttribute("data-del-ad")}`).remove(); window.AB.sfx.click(); } catch (err) {}
      });
    });
  }

  // =========================================================================
  // 8. TAB 5 & 6: CONFIG SYNC (ALL CUSTOMIZER + DAILY VVI + BANNERS)
  // =========================================================================
  function fillConfigForms(cfg) {
    configCache = Object.assign({}, window.AB.DEFAULT_CONFIG, cfg || {});

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = val !== undefined && val !== null ? String(val) : "";
    };
    const setChk = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = !!val;
    };

    // Branding & Theme
    setVal("cfg-app-name", configCache.appName);
    setVal("cfg-tagline", configCache.tagline);
    setVal("cfg-logo-url", configCache.logoUrl);
    setVal("cfg-accent-color", configCache.accentColor || "#00f0ff");
    setVal("cfg-default-theme", configCache.defaultTheme || "dark");

    // 14 Feature ON/OFF Switches
    setChk("cfg-show-live-omr", configCache.showLiveOmr !== false);
    setChk("cfg-show-battle-1v1", configCache.showBattle1v1 !== false);
    setChk("cfg-show-toppers-tab", configCache.showToppersTab !== false);
    setChk("cfg-show-banner-slider", configCache.showBannerSlider !== false);
    setChk("cfg-show-exam-countdown", configCache.showExamCountdown !== false);
    setChk("cfg-show-daily-streak", configCache.showDailyStreak !== false);
    setChk("cfg-show-perf-card", configCache.showPerformanceCard !== false);
    setChk("cfg-show-invite-card", configCache.showInviteCard !== false);
    setChk("cfg-show-doubt-box", configCache.showDoubtBox !== false);
    setChk("cfg-show-online", configCache.showOnlineCount !== false);
    setChk("cfg-show-theme-toggle", configCache.showThemeToggle !== false);
    setChk("cfg-show-footer", configCache.showFooter !== false);
    setChk("cfg-ads-enabled", configCache.adsEnabled !== false);

    // Daily VVI 30/50 Challenge Settings
    setChk("cfg-daily-enabled", configCache.dailyChallengeEnabled !== false);
    setVal("cfg-daily-qcount", configCache.dailyQCount || 30);
    setVal("cfg-daily-mins", configCache.dailyTimeMins || 20);
    setVal("cfg-daily-subject", configCache.dailySubject || "All");
    setVal("cfg-daily-bonus-xp", configCache.dailyBonusXP !== undefined ? configCache.dailyBonusXP : 50);
    setVal("cfg-daily-title", configCache.dailyTitle);
    setVal("cfg-daily-subtitle", configCache.dailySubtitle);
    setChk("cfg-daily-one-attempt", configCache.dailyOneAttempt !== false);

    // Custom Student Texts & Countdown
    setVal("cfg-exam-title", configCache.examTitle);
    setVal("cfg-exam-subtitle", configCache.examSubtitle);
    setVal("cfg-exam-date", configCache.examDate || "2027-02-01");
    setVal("cfg-streak-xp", configCache.dailyStreakXP || 20);
    setVal("cfg-omr-title", configCache.omrCardTitle);
    setVal("cfg-omr-desc", configCache.omrCardDesc);
    setVal("cfg-battle-title", configCache.battleCardTitle);
    setVal("cfg-battle-desc", configCache.battleCardDesc);
    setVal("cfg-invite-text", configCache.inviteShareText);

    // Social Bar & Footer
    setChk("cfg-show-social-bar", !!configCache.showSocialBar);
    setVal("cfg-yt-url", configCache.ytChannelUrl);
    setVal("cfg-tg-url", configCache.tgChannelUrl);
    setVal("cfg-wa-url", configCache.waGroupUrl);
    setVal("cfg-footer-prefix", configCache.footerPrefix);
    setVal("cfg-footer-brand", configCache.footerBrandName);
    setVal("cfg-footer-url", configCache.footerBrandUrl);

    // Notice & Maintenance
    setChk("cfg-notice-active", configCache.noticeActive !== false);
    setVal("cfg-notice-text", configCache.noticeText);
    setChk("cfg-maint-mode", !!configCache.maintenanceMode);
    setVal("cfg-maint-title", configCache.maintenanceTitle);
    setVal("cfg-maint-msg", configCache.maintenanceMsg);

    // Promo Popup
    setChk("cfg-promo-active", !!configCache.promoActive);
    setVal("cfg-promo-title", configCache.promoTitle);
    setVal("cfg-promo-subtitle", configCache.promoSubtitle);
    setVal("cfg-promo-price", configCache.promoPrice);
    setVal("cfg-promo-old-price", configCache.promoOldPrice);
    setVal("cfg-promo-img", configCache.promoImageUrl);
    setVal("cfg-promo-btn-text", configCache.promoBtnText);
    setVal("cfg-promo-link", configCache.promoLink);

    const logoPrev = document.getElementById("cfg-logo-preview");
    if (logoPrev) {
      if (configCache.logoUrl) { logoPrev.src = configCache.logoUrl; logoPrev.classList.remove("hidden"); }
      else logoPrev.classList.add("hidden");
    }
    const promoPrev = document.getElementById("cfg-promo-preview");
    if (promoPrev) {
      if (configCache.promoImageUrl) { promoPrev.src = configCache.promoImageUrl; promoPrev.classList.remove("hidden"); }
      else promoPrev.classList.add("hidden");
    }

    updateDailyEligiblePoolBadge();
  }

  async function saveConfigPatch(patch, successMsg) {
    if (!window.AB.db || !window.AB.isConfigured) { window.AB.toast("Firebase configured nahi hai!", "error"); return; }
    try {
      await window.AB.db.ref(pathOf("config", "askboard/config")).update(patch);
      window.AB.sfx.correct();
      window.AB.toast(successMsg || "✅ Settings LIVE update ho gayi!", "success");
    } catch (err) {
      window.AB.toast("Save error!", "error");
    }
  }

  function renderBannersAdmin() {
    const grid = document.getElementById("ban-list-grid");
    if (!grid) return;
    if (!bannersCache.length) {
      grid.innerHTML = `<div style="text-align:center;color:var(--text-sub);font-size:12.5px;padding:18px;">Abhi koi slider banner nahi hai.</div>`;
      return;
    }

    grid.innerHTML = bannersCache
      .map(
        (b) => `
          <div style="border-radius:12px;overflow:hidden;background:var(--bg-elevated);border:1px solid var(--border-glass);margin-bottom:10px;">
            <img src="${window.AB.escapeHtml(b.imageUrl)}" alt="Banner" style="width:100%;aspect-ratio:16/7;object-fit:cover;display:block;">
            <div style="padding:9px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="min-width:0;">
                <div style="font-size:12.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${window.AB.escapeHtml(b.title || "Home Banner")}</div>
                <div style="font-size:10.5px;color:var(--text-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${window.AB.escapeHtml(b.link || "No link")}</div>
              </div>
              <button type="button" class="mini-btn danger" data-del-banner="${window.AB.escapeHtml(b.id)}">🗑️</button>
            </div>
          </div>
        `
      )
      .join("");

    grid.querySelectorAll("[data-del-banner]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Ye banner delete karein?")) return;
        try { await window.AB.db.ref(`${pathOf("banners", "askboard/banners")}/${btn.getAttribute("data-del-banner")}`).remove(); window.AB.sfx.click(); } catch (err) {}
      });
    });
  }

  async function addNewBanner() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    const url = (document.getElementById("ban-url")?.value || "").trim();
    const title = (document.getElementById("ban-title")?.value || "").trim();
    const link = (document.getElementById("ban-link")?.value || "").trim();
    if (!url) { window.AB.toast("Banner Image URL paste karein ya photo upload karein!", "warn"); return; }
    try {
      await window.AB.db.ref(pathOf("banners", "askboard/banners")).push({ imageUrl: url, title, link, createdAt: Date.now() });
      document.getElementById("ban-url").value = "";
      document.getElementById("ban-title").value = "";
      document.getElementById("ban-link").value = "";
      document.getElementById("ban-preview")?.classList.add("hidden");
      window.AB.sfx.correct();
      window.AB.toast("🖼️ Banner LIVE Slider me add ho gaya!", "success");
    } catch (err) {}
  }

  // =========================================================================
  // 9. START REALTIME LISTENERS (WAITS FOR SILENT AUTH)
  // =========================================================================
  async function startAdminRealtimeListeners() {
    if (!window.AB.db || !window.AB.isConfigured) return;
    if (window.AB.authReady) await window.AB.authReady;

    ensureDefaultSubjectsInDB();

    window.AB.db.ref(pathOf("config", "askboard/config")).on("value", (snap) => fillConfigForms(snap.val()));

    window.AB.db.ref(pathOf("students", "askboard/students")).on("value", (snap) => {
      const raw = snap.val() || {};
      studentsCache = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((s) => s && s.name)
        .sort((a, b) => (Number(b.xp) || 0) - (Number(a.xp) || 0));
      renderStudentDirectory();
    });

    window.AB.db.ref(SUBJECTS_PATH).on("value", (snap) => {
      const raw = snap.val();
      subjectsCache = raw && Object.keys(raw).length
        ? Object.entries(raw).map(([id, val]) => ({ id, ...val })).filter((s) => s && s.name).sort((a, b) => (a.order || 999) - (b.order || 999))
        : DEFAULT_SUBJECTS.slice();
      syncAllSubjectDropdowns();
      renderSubjectManager();
      refreshAllChapterSelects();
      renderQuestionBankList();
    });

    window.AB.db.ref(CHAPTERS_PATH).on("value", (snap) => {
      const raw = snap.val() || {};
      chaptersCache = Object.entries(raw).map(([id, val]) => ({ id, ...val })).filter((c) => c && c.subject && c.name);
      renderSubjectManager();
      refreshAllChapterSelects();
    });

    window.AB.db.ref(pathOf("questions", "askboard/questions")).on("value", (snap) => {
      const raw = snap.val() || {};
      questionsCache = Object.entries(raw).map(([id, val]) => ({ id, ...val })).filter((q) => q && q.q).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      renderSubjectManager();
      refreshAllChapterSelects();
      renderQuestionBankList();
    });

    window.AB.db.ref(COURSE_ADS_PATH).on("value", (snap) => {
      const raw = snap.val() || {};
      courseAdsCache = Object.entries(raw)
        .map(([id, val]) => ({ id, ...val }))
        .filter((a) => a && a.title)
        .sort((a, b) => (Number(a.priority) || 99) - (Number(b.priority) || 99) || (b.updatedAt || 0) - (a.updatedAt || 0));
      renderCourseAdsAdmin();
    });

    window.AB.db.ref(pathOf("banners", "askboard/banners")).on("value", (snap) => {
      const raw = snap.val() || {};
      bannersCache = Object.entries(raw).map(([id, val]) => ({ id, ...val })).filter((b) => b && b.imageUrl).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      renderBannersAdmin();
    });

    // Today's Daily VVI Top 10 Monitor
    const todayKey = getTodayKey();
    window.AB.db
      .ref(`${DAILY_SCORES_PATH}/${todayKey}`)
      .orderByChild("score")
      .limitToLast(10)
      .on("value", (snap) => renderAdminDailyTop10(snap.val()));
  }

  // =========================================================================
  // 10. BIND ALL ADMIN DOM EVENTS
  // =========================================================================
  function bindAdminEvents() {
    window.addEventListener("ab-auth-status", (e) => renderAuthStatusUI(e.detail));

    document.getElementById("stu-search-input")?.addEventListener("input", renderStudentDirectory);
    document.getElementById("stu-export-csv-btn")?.addEventListener("click", exportStudentsCSV);
    document.querySelectorAll(".stu-filter-pill[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        studentFilter = btn.getAttribute("data-filter") || "all";
        document.querySelectorAll(".stu-filter-pill[data-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        renderStudentDirectory();
      });
    });

    document.getElementById("sm-add-subject-btn")?.addEventListener("click", addNewSubject);
    document.getElementById("sm-hide-empty-btn")?.addEventListener("click", () => bulkToggleSubjects("hideEmpty"));
    document.getElementById("sm-show-all-btn")?.addEventListener("click", () => bulkToggleSubjects("showAll"));
    document.getElementById("cm-subject")?.addEventListener("change", renderChapterManagerList);
    document.getElementById("cm-add-chapter-btn")?.addEventListener("click", addNewChapter);

    const tabBulk = document.getElementById("qb-tab-bulk");
    const tabSingle = document.getElementById("qb-tab-single");
    const panelBulk = document.getElementById("qb-bulk-panel");
    const panelSingle = document.getElementById("qb-single-panel");

    tabBulk?.addEventListener("click", () => { window.AB.sfx.click(); tabBulk.classList.add("active"); tabSingle?.classList.remove("active"); panelBulk?.classList.remove("hidden"); panelSingle?.classList.add("hidden"); });
    tabSingle?.addEventListener("click", () => { window.AB.sfx.click(); tabSingle.classList.add("active"); tabBulk?.classList.remove("active"); panelSingle?.classList.remove("hidden"); panelBulk?.classList.add("hidden"); });

    document.getElementById("qb-bulk-subject")?.addEventListener("change", (e) => populateChapterSelect("qb-bulk-chapter", e.target.value, false));
    document.getElementById("qb-subject")?.addEventListener("change", (e) => populateChapterSelect("qb-chapter", e.target.value, false));
    document.getElementById("qb-copy-prompt-btn")?.addEventListener("click", copyAIPrompt);
    document.getElementById("qb-bulk-preview-btn")?.addEventListener("click", previewBulkImport);
    document.getElementById("qb-bulk-import-btn")?.addEventListener("click", runBulkImport);
    document.getElementById("qb-bulk-clear-btn")?.addEventListener("click", () => { window.AB.sfx.click(); document.getElementById("qb-bulk-input").value = ""; document.getElementById("qb-bulk-preview-box")?.classList.add("hidden"); });
    document.getElementById("qb-save-btn")?.addEventListener("click", saveSingleQuestion);
    document.getElementById("qb-cancel-edit-btn")?.addEventListener("click", () => { window.AB.sfx.click(); resetSingleForm(); });

    document.getElementById("qb-filter-subject")?.addEventListener("change", (e) => { populateChapterSelect("qb-filter-chapter", e.target.value, true); renderQuestionBankList(); });
    document.getElementById("qb-filter-chapter")?.addEventListener("change", renderQuestionBankList);
    document.getElementById("qb-search-input")?.addEventListener("input", renderQuestionBankList);
    document.getElementById("qb-delete-chapter-btn")?.addEventListener("click", () => deleteFilteredQuestions("chapter"));
    document.getElementById("qb-delete-subject-btn")?.addEventListener("click", () => deleteFilteredQuestions("subject"));

    // TAB 3: DAILY VVI 30/50 EVENTS
    document.getElementById("cfg-daily-subject")?.addEventListener("change", updateDailyEligiblePoolBadge);
    document.getElementById("cfg-daily-qcount")?.addEventListener("change", (e) => {
      const cnt = e.target.value;
      const titleInp = document.getElementById("cfg-daily-title");
      if (titleInp && /Daily VVI \d+ Challenge/i.test(titleInp.value)) {
        titleInp.value = `🎯 Daily VVI ${cnt} Challenge`;
      }
    });
    document.getElementById("cfg-save-daily-btn")?.addEventListener("click", () => {
      const qCnt = Number(document.getElementById("cfg-daily-qcount")?.value) || 30;
      saveConfigPatch(
        {
          dailyChallengeEnabled: !!document.getElementById("cfg-daily-enabled")?.checked,
          dailyQCount: qCnt,
          dailyTimeMins: Math.max(5, Number(document.getElementById("cfg-daily-mins")?.value) || 20),
          dailySubject: document.getElementById("cfg-daily-subject")?.value || "All",
          dailyBonusXP: Math.max(0, Number(document.getElementById("cfg-daily-bonus-xp")?.value) || 50),
          dailyTitle: (document.getElementById("cfg-daily-title")?.value || "").trim() || `🎯 Daily VVI ${qCnt} Challenge`,
          dailySubtitle: (document.getElementById("cfg-daily-subtitle")?.value || "").trim(),
          dailyOneAttempt: !!document.getElementById("cfg-daily-one-attempt")?.checked
        },
        "🎯 Daily VVI Challenge LIVE update ho gaya!"
      );
    });

    document.getElementById("admin-reset-daily-btn")?.addEventListener("click", async () => {
      const todayKey = getTodayKey();
      if (!confirm(`Kya aap aaj (${todayKey}) ke Daily Challenge leaderboard scores clear karna chahte hain?`)) return;
      try {
        await window.AB.db.ref(`${DAILY_SCORES_PATH}/${todayKey}`).remove();
        window.AB.sfx.click();
        window.AB.toast("🧹 Aaj ke Daily Challenge scores reset ho gaye!", "info");
      } catch (err) {
        window.AB.toast("Reset error!", "error");
      }
    });

    // TAB 4: COURSE ADS
    document.getElementById("cfg-ads-enabled")?.addEventListener("change", (e) => {
      saveConfigPatch({ adsEnabled: !!e.target.checked }, e.target.checked ? "📣 Sabhi Course Ads LIVE!" : "⏸ Sabhi Course Ads OFF.");
    });
    document.getElementById("ad-img-file")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file, 780, 0.76);
        document.getElementById("ad-img-url").value = dataUrl;
        const prev = document.getElementById("ad-img-preview");
        if (prev) { prev.src = dataUrl; prev.classList.remove("hidden"); }
      } catch (err) {}
    });
    document.getElementById("ad-img-clear")?.addEventListener("click", () => { document.getElementById("ad-img-url").value = ""; document.getElementById("ad-img-preview")?.classList.add("hidden"); });
    document.getElementById("ad-save-btn")?.addEventListener("click", saveCourseAd);
    document.getElementById("ad-cancel-edit-btn")?.addEventListener("click", () => { window.AB.sfx.click(); resetCourseAdForm(); });

    // TAB 5: FULL STUDENT WEBSITE CUSTOMIZER
    document.getElementById("cfg-features-all-on-btn")?.addEventListener("click", () => {
      window.AB.sfx.click();
      [
        "cfg-show-live-omr", "cfg-show-battle-1v1", "cfg-show-toppers-tab", "cfg-show-banner-slider",
        "cfg-show-exam-countdown", "cfg-show-daily-streak", "cfg-show-perf-card", "cfg-show-invite-card",
        "cfg-show-doubt-box", "cfg-show-online", "cfg-show-theme-toggle", "cfg-show-footer"
      ].forEach((id) => { const el = document.getElementById(id); if (el) el.checked = true; });
      window.AB.toast("✅ Sabhi switches ON mark kiye — ab neeche Save dabayein!", "info", 2200);
    });

    document.getElementById("cfg-save-features-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          showLiveOmr: !!document.getElementById("cfg-show-live-omr")?.checked,
          showBattle1v1: !!document.getElementById("cfg-show-battle-1v1")?.checked,
          showToppersTab: !!document.getElementById("cfg-show-toppers-tab")?.checked,
          showBannerSlider: !!document.getElementById("cfg-show-banner-slider")?.checked,
          showExamCountdown: !!document.getElementById("cfg-show-exam-countdown")?.checked,
          showDailyStreak: !!document.getElementById("cfg-show-daily-streak")?.checked,
          showPerformanceCard: !!document.getElementById("cfg-show-perf-card")?.checked,
          showInviteCard: !!document.getElementById("cfg-show-invite-card")?.checked,
          showDoubtBox: !!document.getElementById("cfg-show-doubt-box")?.checked,
          showOnlineCount: !!document.getElementById("cfg-show-online")?.checked,
          showThemeToggle: !!document.getElementById("cfg-show-theme-toggle")?.checked,
          showFooter: !!document.getElementById("cfg-show-footer")?.checked
        },
        "🎛️ Student Website ON/OFF Switches LIVE update ho gaye!"
      );
    });

    document.querySelectorAll(".swatch-btn[data-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AB.sfx.click();
        const picker = document.getElementById("cfg-accent-color");
        if (picker) picker.value = btn.getAttribute("data-color");
      });
    });

    document.getElementById("cfg-logo-file")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file, 220, 0.82);
        document.getElementById("cfg-logo-url").value = dataUrl;
        const prev = document.getElementById("cfg-logo-preview");
        if (prev) { prev.src = dataUrl; prev.classList.remove("hidden"); }
      } catch (err) {}
    });
    document.getElementById("cfg-logo-clear")?.addEventListener("click", () => { document.getElementById("cfg-logo-url").value = ""; document.getElementById("cfg-logo-preview")?.classList.add("hidden"); });

    document.getElementById("cfg-save-branding-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          appName: (document.getElementById("cfg-app-name")?.value || "").trim() || "AskBoard Arena",
          tagline: (document.getElementById("cfg-tagline")?.value || "").trim() || "Inter Board 2027 • Live OMR & 1v1 Battle",
          logoUrl: (document.getElementById("cfg-logo-url")?.value || "").trim(),
          accentColor: document.getElementById("cfg-accent-color")?.value || "#00f0ff",
          defaultTheme: document.getElementById("cfg-default-theme")?.value || "dark"
        },
        "🎨 Branding & Theme LIVE update ho gaya!"
      );
    });

    document.getElementById("cfg-save-texts-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          examTitle: (document.getElementById("cfg-exam-title")?.value || "").trim() || "⏳ Inter Board Exam 2027",
          examSubtitle: (document.getElementById("cfg-exam-subtitle")?.value || "").trim(),
          examDate: document.getElementById("cfg-exam-date")?.value || "2027-02-01",
          dailyStreakXP: Math.max(5, Math.min(500, Number(document.getElementById("cfg-streak-xp")?.value) || 20)),
          omrCardTitle: (document.getElementById("cfg-omr-title")?.value || "").trim() || "Live OMR Arena",
          omrCardDesc: (document.getElementById("cfg-omr-desc")?.value || "").trim(),
          battleCardTitle: (document.getElementById("cfg-battle-title")?.value || "").trim() || "1v1 Board Battle",
          battleCardDesc: (document.getElementById("cfg-battle-desc")?.value || "").trim(),
          inviteShareText: (document.getElementById("cfg-invite-text")?.value || "").trim()
        },
        "✏️ Student Texts & Countdown LIVE update ho gaye!"
      );
    });

    document.getElementById("cfg-save-social-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          showSocialBar: !!document.getElementById("cfg-show-social-bar")?.checked,
          ytChannelUrl: (document.getElementById("cfg-yt-url")?.value || "").trim(),
          tgChannelUrl: (document.getElementById("cfg-tg-url")?.value || "").trim(),
          waGroupUrl: (document.getElementById("cfg-wa-url")?.value || "").trim(),
          footerPrefix: (document.getElementById("cfg-footer-prefix")?.value || "").trim() || "Designed & Developed with 💖 by",
          footerBrandName: (document.getElementById("cfg-footer-brand")?.value || "").trim() || "Sabir Ansari",
          footerBrandUrl: (document.getElementById("cfg-footer-url")?.value || "").trim()
        },
        "🔗 Social Links & Footer LIVE update ho gaye!"
      );
    });

    document.getElementById("cfg-save-notice-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          noticeActive: !!document.getElementById("cfg-notice-active")?.checked,
          noticeText: (document.getElementById("cfg-notice-text")?.value || "").trim()
        },
        "📢 Notice Ticker LIVE update ho gaya!"
      );
    });

    document.getElementById("cfg-save-maint-btn")?.addEventListener("click", () => {
      const on = !!document.getElementById("cfg-maint-mode")?.checked;
      saveConfigPatch(
        {
          maintenanceMode: on,
          maintenanceTitle: (document.getElementById("cfg-maint-title")?.value || "").trim() || "🛠️ App Update Chal Raha Hai",
          maintenanceMsg: (document.getElementById("cfg-maint-msg")?.value || "").trim()
        },
        on ? "🚧 Maintenance Mode ON — Students ko update screen dikh rahi hai!" : "✅ Maintenance Mode OFF — Student App wapas LIVE hai!"
      );
    });

    // TAB 6: BANNERS & PROMO POPUP
    document.getElementById("ban-file")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file, 900, 0.78);
        document.getElementById("ban-url").value = dataUrl;
        const prev = document.getElementById("ban-preview");
        if (prev) { prev.src = dataUrl; prev.classList.remove("hidden"); }
      } catch (err) {}
    });
    document.getElementById("ban-add-btn")?.addEventListener("click", addNewBanner);

    document.getElementById("cfg-promo-file")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file, 720, 0.78);
        document.getElementById("cfg-promo-img").value = dataUrl;
        const prev = document.getElementById("cfg-promo-preview");
        if (prev) { prev.src = dataUrl; prev.classList.remove("hidden"); }
      } catch (err) {}
    });
    document.getElementById("cfg-save-promo-btn")?.addEventListener("click", () => {
      saveConfigPatch(
        {
          promoActive: !!document.getElementById("cfg-promo-active")?.checked,
          promoTitle: (document.getElementById("cfg-promo-title")?.value || "").trim(),
          promoSubtitle: (document.getElementById("cfg-promo-subtitle")?.value || "").trim(),
          promoPrice: (document.getElementById("cfg-promo-price")?.value || "").trim(),
          promoOldPrice: (document.getElementById("cfg-promo-old-price")?.value || "").trim(),
          promoImageUrl: (document.getElementById("cfg-promo-img")?.value || "").trim(),
          promoBtnText: (document.getElementById("cfg-promo-btn-text")?.value || "").trim() || "Batch Join Karein",
          promoLink: (document.getElementById("cfg-promo-link")?.value || "").trim()
        },
        "🎁 Popup Offer LIVE update ho gaya!"
      );
    });

    // TAB 7: SECURITY & SAFE RULES COPY
    document.getElementById("sec-copy-rules-btn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(SAFE_FIREBASE_RULES_JSON)
        .then(() => { window.AB.sfx.correct(); window.AB.toast("📋 Safe Firebase Rules copy ho gaye! Console me Publish karein.", "success", 3200); })
        .catch(() => window.AB.toast("firebase-rules.json file se copy karein.", "info"));
    });

    document.getElementById("sec-save-pins-btn")?.addEventListener("click", () => {
      const tPin = (document.getElementById("sec-teacher-pin")?.value || "").trim();
      const aPin = (document.getElementById("sec-admin-pin")?.value || "").trim();
      if (!tPin && !aPin) { window.AB.toast("Kam se kam ek naya PIN daalein!", "warn"); return; }
      if ((tPin && tPin.length < 4) || (aPin && aPin.length < 4)) { window.AB.sfx.wrong(); window.AB.toast("PIN kam se kam 4 digits ka hona chahiye!", "warn"); return; }
      const patch = {};
      if (tPin) patch.teacherPin = tPin;
      if (aPin) patch.adminPin = aPin;
      saveConfigPatch(patch, "🔐 Security PINs update ho gaye!").then(() => {
        document.getElementById("sec-teacher-pin").value = "";
        document.getElementById("sec-admin-pin").value = "";
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    syncAllSubjectDropdowns();
    initAdminTabs();
    bindAdminEvents();
    initAdminPinGate();
  });
})();
