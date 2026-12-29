/**
 * AskBoard Arena — Firebase Core, Silent Anonymous Security Auth,
 * Permanent Student Auth & High-Scale Presence
 * Flat Root File: firebase.js
 *
 * IMPORTANT: Neeche firebaseConfig me apni Firebase project keys paste karein.
 */

(function () {
  'use strict';

  // =========================================================================
  // APNA FIREBASE CONFIG YAHAN PASTE KAREIN (Firebase Console -> Project Settings)
  // =========================================================================
  const firebaseConfig = {
    apiKey: "AIzaSyCi-LTZicRXJ-KrEnzELf3dG4A1YCz9cQY",
    authDomain: "askboard-arena.firebaseapp.com",
    databaseURL: "https://askboard-arena-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "askboard-arena",
    storageBucket: "askboard-arena.firebasestorage.app",
    messagingSenderId: "161513387260",
    appId: "1:161513387260:web:4d1f39418607b44e5cd379"
  };

  const PATHS = {
    config: "askboard/config",
    students: "askboard/students",
    presence: "askboard/presence",
    stats: "askboard/stats",
    questions: "askboard/questions",
    subjects: "askboard/subjects",
    chapters: "askboard/chapters",
    banners: "askboard/banners",
    courseAds: "askboard/courseAds",
    dailyScores: "askboard/dailyScores",
    liveSession: "askboard/liveSession",
    liveAnswers: "askboard/liveAnswers",
    liveScores: "askboard/liveScores",
    liveDoubts: "askboard/liveDoubts",
    liveLikesCount: "askboard/liveLikesCount",
    battles: "askboard/battles"
  };

  const DEFAULT_CONFIG = {
    // Branding & Theme
    appName: "AskBoard Arena",
    tagline: "Inter Board 2027 • Live OMR & 1v1 Battle",
    logoUrl: "",
    accentColor: "#00f0ff",
    defaultTheme: "dark", // "dark" | "light"
    showThemeToggle: true,
    showOnlineCount: true,

    // Student Feature ON/OFF Switches (All Live Admin Controlled)
    showBannerSlider: true,
    showLiveOmr: true,
    showBattle1v1: true,
    showToppersTab: true,
    showExamCountdown: true,
    showDailyStreak: true,
    showPerformanceCard: true,
    showInviteCard: true,
    showDoubtBox: true,
    showFooter: true,
    adsEnabled: true,

    // Auto Daily VVI 30/50 Challenge Settings (Zero Admin Daily Work)
    dailyChallengeEnabled: true,
    dailyTitle: "🎯 Daily VVI 30 Challenge",
    dailySubtitle: "Har roz auto-fresh VVI objective test — apna Bihar rank check karein!",
    dailyQCount: 30,       // 10 | 20 | 30 | 50
    dailyTimeMins: 20,     // minutes
    dailySubject: "All",   // "All" or exact subject name
    dailyBonusXP: 50,      // completion bonus XP (+4 XP per correct)
    dailyOneAttempt: true, // true = 1 scored attempt per IST day

    // Custom Student Texts & Exam Countdown
    omrCardTitle: "Live OMR Arena",
    omrCardDesc: "Live Class dekho aur seedha neeche Board OMR bharo.",
    battleCardTitle: "1v1 Board Battle",
    battleCardDesc: "Subject & Chapter chuno, Dost ya Bot se VVI battle khelo.",
    examTitle: "⏳ Inter Board Exam 2027",
    examSubtitle: "1 Feb 2027 • Target 450+ Marks",
    examDate: "2027-02-01",
    dailyStreakXP: 20,
    inviteShareText: "",

    // Coaching Social Channels Quick Bar
    showSocialBar: false,
    ytChannelUrl: "",
    tgChannelUrl: "",
    waGroupUrl: "",

    // Custom Footer
    footerPrefix: "Designed & Developed with 💖 by",
    footerBrandName: "Sabir Ansari",
    footerBrandUrl: "https://instagram.com/sabiransari07",

    // Notice & Popup Promo
    noticeActive: true,
    noticeText: "🔥 Inter Board 2027 Live OMR Test, Daily VVI 30/50 Challenge & 1v1 Battle — Sabhi students time se join karein!",
    promoActive: false,
    promoTitle: "🔥 लक्ष्य बैच 2027",
    promoSubtitle: "Live Class + VVI Notes PDF + Full Inter Board Preparation",
    promoPrice: "₹1499",
    promoOldPrice: "₹2999",
    promoImageUrl: "",
    promoBtnText: "Batch Join Karein",
    promoLink: "",

    // Maintenance Mode
    maintenanceMode: false,
    maintenanceTitle: "🛠️ App Update Chal Raha Hai",
    maintenanceMsg: "Naye VVI Questions aur features update ho rahe hain. Kripya 5 minute baad wapas aayein!",

    // Security PINs
    teacherPin: "2027",
    adminPin: "7860"
  };

  const PROFILE_KEY = "ab_student_profile_v2";
  const SOUND_KEY = "ab_sound_enabled";

  let db = null;
  let auth = null;
  let isConfigured = false;
  let serverTimestamp = null;

  // Silent Anonymous Auth Status
  let authStatus = {
    state: "idle", // "idle" | "signed_in" | "disabled_in_console" | "unavailable" | "error"
    uid: "",
    message: "Checking silent auth..."
  };

  let resolveAuthReady;
  const authReady = new Promise((resolve) => {
    resolveAuthReady = resolve;
  });

  try {
    const hasValidKey =
      firebaseConfig.apiKey &&
      !String(firebaseConfig.apiKey).includes("YOUR_") &&
      firebaseConfig.databaseURL &&
      !String(firebaseConfig.databaseURL).includes("YOUR_");

    if (typeof firebase !== "undefined" && hasValidKey) {
      if (!firebase.apps.length) {
        firebase.initializeApp(firebaseConfig);
      }
      db = firebase.database();
      serverTimestamp = firebase.database.ServerValue.TIMESTAMP;
      isConfigured = true;

      // Silent Firebase Anonymous Auth (Fixes Firebase Insecure Rules Warning!)
      if (typeof firebase.auth === "function") {
        auth = firebase.auth();
        auth.onAuthStateChanged((user) => {
          if (user) {
            authStatus = {
              state: "signed_in",
              uid: user.uid,
              message: "🟢 Silent Firebase Security Active"
            };
            window.dispatchEvent(new CustomEvent("ab-auth-status", { detail: authStatus }));
            resolveAuthReady(authStatus);
          }
        });

        auth
          .signInAnonymously()
          .then((cred) => {
            authStatus = {
              state: "signed_in",
              uid: (cred && cred.user && cred.user.uid) || "",
              message: "🟢 Silent Firebase Security Active"
            };
            window.dispatchEvent(new CustomEvent("ab-auth-status", { detail: authStatus }));
            resolveAuthReady(authStatus);
          })
          .catch((err) => {
            const code = (err && err.code) || "";
            if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation") {
              authStatus = {
                state: "disabled_in_console",
                uid: "",
                message: "⚠️ Firebase Console -> Authentication -> Anonymous ko ON karein"
              };
            } else {
              authStatus = {
                state: "error",
                uid: "",
                message: `⚠️ Auth fallback (${code || "offline"})`
              };
            }
            console.info("[AskBoard Security]", authStatus.message);
            window.dispatchEvent(new CustomEvent("ab-auth-status", { detail: authStatus }));
            resolveAuthReady(authStatus);
          });
      } else {
        authStatus = { state: "unavailable", uid: "", message: "Auth SDK not loaded" };
        resolveAuthReady(authStatus);
      }
    } else {
      authStatus = { state: "unavailable", uid: "", message: "Firebase Config missing" };
      resolveAuthReady(authStatus);
      console.warn("[AskBoard] firebaseConfig me apna apiKey/databaseURL paste karein.");
    }
  } catch (err) {
    console.error("[AskBoard] Firebase init error:", err);
    authStatus = { state: "error", uid: "", message: "Firebase init error" };
    resolveAuthReady(authStatus);
  }

  // =========================================================================
  // UI & DATE HELPERS
  // =========================================================================
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Exact IST (India Standard Time UTC+5:30) Date Key: YYYY-MM-DD
  function getISTDateKey(offsetDays = 0) {
    const nowUtcMs = Date.now() + offsetDays * 86400000;
    const istDate = new Date(nowUtcMs + 330 * 60000);
    const y = istDate.getUTCFullYear();
    const m = String(istDate.getUTCMonth() + 1).padStart(2, "0");
    const d = String(istDate.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatTimeAgo(ts) {
    const diff = Math.max(0, Date.now() - (Number(ts) || Date.now()));
    const sec = Math.floor(diff / 1000);
    if (sec < 10) return "Just now";
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
  }

  function getTier(xp) {
    const val = Number(xp) || 0;
    if (val >= 2500) return { name: "Bihar Topper", icon: "👑", color: "#fbbf24" };
    if (val >= 1200) return { name: "Platinum", icon: "💎", color: "#38bdf8" };
    if (val >= 500) return { name: "Gold", icon: "🥇", color: "#f59e0b" };
    if (val >= 150) return { name: "Silver", icon: "🥈", color: "#cbd5e1" };
    return { name: "Bronze", icon: "🥉", color: "#d97706" };
  }

  function toast(msg, type = "info", duration = 2600) {
    let container = document.getElementById("ab-toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "ab-toast-container";
      document.body.appendChild(container);
    }
    const el = document.createElement("div");
    el.className = `ab-toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  // =========================================================================
  // WEB AUDIO SOUND EFFECTS
  // =========================================================================
  let audioCtx = null;

  function isSoundEnabled() {
    return localStorage.getItem(SOUND_KEY) !== "0";
  }

  function playTone(freq, dur, type = "sine", vol = 0.08, delay = 0) {
    if (!isSoundEnabled()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const t0 = audioCtx.currentTime + delay;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + dur);
    } catch (e) {}
  }

  const sfx = {
    isEnabled: isSoundEnabled,
    toggle() {
      const next = !isSoundEnabled();
      localStorage.setItem(SOUND_KEY, next ? "1" : "0");
      if (next) playTone(660, 0.08, "triangle", 0.07);
      return next;
    },
    click() { playTone(540, 0.05, "triangle", 0.05); },
    tick() { playTone(880, 0.04, "square", 0.04); },
    notify() {
      playTone(587, 0.09, "sine", 0.08, 0);
      playTone(880, 0.14, "sine", 0.08, 0.09);
    },
    correct() {
      playTone(523, 0.09, "triangle", 0.08, 0);
      playTone(659, 0.09, "triangle", 0.08, 0.08);
      playTone(784, 0.16, "triangle", 0.09, 0.16);
    },
    wrong() {
      playTone(220, 0.14, "sawtooth", 0.07, 0);
      playTone(170, 0.2, "sawtooth", 0.07, 0.12);
    },
    win() {
      playTone(523, 0.1, "triangle", 0.09, 0);
      playTone(659, 0.1, "triangle", 0.09, 0.09);
      playTone(784, 0.12, "triangle", 0.09, 0.18);
      playTone(1046, 0.25, "triangle", 0.1, 0.28);
    }
  };

  // =========================================================================
  // PERMANENT USERNAME + 4-DIGIT PIN STUDENT AUTH & PRESENCE
  // =========================================================================
  function normalizeUsername(raw) {
    return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
  }

  function getStudentProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveStudentProfileLocal(profile) {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) {}
  }

  function getStudentId() {
    const p = getStudentProfile();
    return p && p.username ? `u_${p.username}` : "";
  }

  let activePresenceUid = "";

  async function syncStudentPresence() {
    const p = getStudentProfile();
    const uid = getStudentId();
    if (!p || !uid) return null;
    if (!db || !isConfigured) return uid;

    await authReady;
    try {
      const snap = await db.ref(`${PATHS.students}/${uid}`).once("value");
      if (!snap.exists()) {
        localStorage.removeItem(PROFILE_KEY);
        return null;
      }

      if (activePresenceUid !== uid) {
        activePresenceUid = uid;
        const presRef = db.ref(`${PATHS.presence}/${uid}`);
        const stuOnlineRef = db.ref(`${PATHS.students}/${uid}/online`);

        db.ref(".info/connected").on("value", (connSnap) => {
          if (connSnap.val() === true && getStudentId() === uid) {
            presRef.onDisconnect().remove();
            presRef.set(true);
            stuOnlineRef.onDisconnect().set(false);
            stuOnlineRef.set(true);
            db.ref(`${PATHS.students}/${uid}/lastSeen`).set(serverTimestamp);
          }
        });
      }
      return uid;
    } catch (err) {
      console.error("[AskBoard] Presence sync error:", err);
      return uid;
    }
  }

  async function registerStudent({ username, pin, name, district, stream, phone }) {
    const cleanUser = normalizeUsername(username);
    const cleanPin = String(pin || "").replace(/\D/g, "");
    const cleanName = String(name || "").trim();
    const cleanDist = String(district || "").trim() || "Bihar";
    const cleanStream = String(stream || "Science (PCM)").trim();
    const cleanPhone = String(phone || "").replace(/\D/g, "").slice(0, 12);

    if (cleanUser.length < 3) return { ok: false, error: "Username kam se kam 3 aksharon ka hona chahiye." };
    if (cleanPin.length !== 4) return { ok: false, error: "4-Digit numeric PIN daalna zaroori hai (e.g. 1234)." };
    if (cleanName.length < 2) return { ok: false, error: "Apna poora naam likhein." };
    if (!db || !isConfigured) return { ok: false, error: "Firebase configured nahi hai! firebase.js me apna config paste karein." };

    await authReady;
    const uid = `u_${cleanUser}`;
    const stuRef = db.ref(`${PATHS.students}/${uid}`);

    try {
      const existing = await stuRef.once("value");
      if (existing.exists()) {
        return { ok: false, error: `Username "@${cleanUser}" pehle se liya ja chuka hai! Dusra username chunein ya Login karein.` };
      }

      const now = Date.now();
      const record = {
        id: uid,
        username: cleanUser,
        pin: cleanPin,
        name: cleanName,
        district: cleanDist,
        stream: cleanStream,
        phone: cleanPhone,
        xp: 0,
        omrCorrect: 0,
        omrTotal: 0,
        battleWins: 0,
        online: true,
        createdAt: now,
        lastSeen: now
      };

      await stuRef.set(record);
      db.ref(`${PATHS.stats}/totalStudents`).transaction((cur) => (Number(cur) || 0) + 1).catch(() => {});

      const localProfile = { id: uid, username: cleanUser, name: cleanName, district: cleanDist, stream: cleanStream, phone: cleanPhone };
      saveStudentProfileLocal(localProfile);
      await syncStudentPresence();

      return { ok: true, profile: localProfile, stats: record };
    } catch (err) {
      console.error("[AskBoard] Register error:", err);
      return { ok: false, error: "Account create nahi ho paya. Firebase Rules ya Internet check karein." };
    }
  }

  async function loginStudent(username, pin) {
    const cleanUser = normalizeUsername(username);
    const cleanPin = String(pin || "").replace(/\D/g, "");
    if (cleanUser.length < 3) return { ok: false, error: "Sahi Username daalein." };
    if (cleanPin.length !== 4) return { ok: false, error: "4-Digit PIN daalein." };
    if (!db || !isConfigured) return { ok: false, error: "Firebase configured nahi hai!" };

    await authReady;
    const uid = `u_${cleanUser}`;
    try {
      const snap = await db.ref(`${PATHS.students}/${uid}`).once("value");
      if (!snap.exists()) return { ok: false, error: `Username "@${cleanUser}" nahi mila! Naya account banayein.` };

      const data = snap.val();
      if (String(data.pin || "") !== cleanPin) return { ok: false, error: "❌ Galat 4-Digit PIN! Dobara check karein." };

      const localProfile = {
        id: uid,
        username: cleanUser,
        name: data.name || cleanUser,
        district: data.district || "Bihar",
        stream: data.stream || "Science (PCM)",
        phone: data.phone || ""
      };
      saveStudentProfileLocal(localProfile);
      await syncStudentPresence();

      return { ok: true, profile: localProfile, stats: data };
    } catch (err) {
      console.error("[AskBoard] Login error:", err);
      return { ok: false, error: "Login error! Network check karein." };
    }
  }

  async function updateStudentProfile({ name, district, stream, phone, newPin }) {
    const current = getStudentProfile();
    const uid = getStudentId();
    if (!current || !uid || !db || !isConfigured) return { ok: false, error: "Login required." };

    const cleanName = String(name || "").trim();
    const cleanDist = String(district || "").trim() || "Bihar";
    const cleanStream = String(stream || "Science (PCM)").trim();
    const cleanPhone = String(phone || "").replace(/\D/g, "").slice(0, 12);
    const cleanPin = String(newPin || "").replace(/\D/g, "");

    if (cleanName.length < 2) return { ok: false, error: "Poora naam likhna zaroori hai." };
    if (cleanPin && cleanPin.length !== 4) return { ok: false, error: "Naya PIN exactly 4 digits ka hona chahiye." };

    await authReady;
    const patch = { name: cleanName, district: cleanDist, stream: cleanStream, phone: cleanPhone, updatedAt: Date.now() };
    if (cleanPin) patch.pin = cleanPin;

    try {
      await db.ref(`${PATHS.students}/${uid}`).update(patch);
      const updated = Object.assign({}, current, { name: cleanName, district: cleanDist, stream: cleanStream, phone: cleanPhone });
      saveStudentProfileLocal(updated);
      return { ok: true, profile: updated };
    } catch (err) {
      return { ok: false, error: "Profile update nahi ho paya." };
    }
  }

  async function logoutStudent() {
    const uid = getStudentId();
    if (uid && db && isConfigured) {
      try {
        await Promise.all([
          db.ref(`${PATHS.presence}/${uid}`).remove(),
          db.ref(`${PATHS.students}/${uid}/online`).set(false)
        ]);
      } catch (e) {}
    }
    activePresenceUid = "";
    localStorage.removeItem(PROFILE_KEY);
  }

  async function addStudentXP(xpDelta, extraCounters = {}) {
    const uid = getStudentId();
    if (!uid || !db || !isConfigured) return;
    await authReady;
    try {
      await db.ref(`${PATHS.students}/${uid}`).transaction((cur) => {
        if (!cur) return cur;
        cur.xp = (Number(cur.xp) || 0) + (Number(xpDelta) || 0);
        if (extraCounters.omrCorrect) cur.omrCorrect = (Number(cur.omrCorrect) || 0) + Number(extraCounters.omrCorrect);
        if (extraCounters.omrTotal) cur.omrTotal = (Number(cur.omrTotal) || 0) + Number(extraCounters.omrTotal);
        if (extraCounters.battleWins) cur.battleWins = (Number(cur.battleWins) || 0) + Number(extraCounters.battleWins);
        cur.lastSeen = Date.now();
        return cur;
      });
    } catch (err) {
      console.error("[AskBoard] XP update error:", err);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!isConfigured) toast("⚠️ firebase.js me apna Firebase Config paste karein!", "warn", 5000);
  });

  window.AB = window.AB || {};
  Object.assign(window.AB, {
    db,
    auth,
    authReady,
    getAuthStatus: () => authStatus,
    isConfigured,
    serverTimestamp,
    PATHS,
    DEFAULT_CONFIG,
    sfx,
    toast,
    escapeHtml,
    getISTDateKey,
    formatTimeAgo,
    getTier,
    normalizeUsername,
    getStudentProfile,
    getStudentId,
    registerStudent,
    loginStudent,
    updateStudentProfile,
    logoutStudent,
    syncStudentPresence,
    addStudentXP
  });
})();
