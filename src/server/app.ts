// TOTP Vault — dashboard page app (bundled by the control plane from index.html).
// Logic moved verbatim from the former inline script in server.ts: same ids,
// same i18n hooks (data-i18n / data-i18n-ph), same fetch paths (relative only).
// jsQR v1.4.0 (Apache-2.0, src/server/jsqr.LICENSE — license shipped in
// files[]) is bundled in so camera scanning works in every browser — native
// BarcodeDetector is preferred when present.
import jsQRModule from "./jsqr.umd.min.js";
(() => {
  // Surface any startup/runtime error in the page — a silent script failure
  // looks exactly like "the button doesn't work" on a phone where there is no
  // console. Registered FIRST so it catches boot-time exceptions too.
  const fatal = (msg: unknown): void => {
    const e = String(msg instanceof Error ? msg.message : msg);
    const n = document.getElementById("notice");
    if (n) n.innerHTML = '<div class="notice error">⚠️ ' + String(e).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)) + "</div>";
    try { console.error("[totp-vault]", e); } catch {}
  };
  window.addEventListener("error", (ev) => fatal(ev.message || ev.error || "script error"));
  window.addEventListener("unhandledrejection", (ev) => fatal(ev.reason ?? "unhandled rejection"));
  const LANG = (navigator.language || "en").toLowerCase().startsWith("fr") ? "fr" : "en";
  const I18N: Record<string, Record<string, string>> = {
    en: {
      title: "TOTP Vault", add: "+ Add", tour: "Tour", search: "Filter by issuer or account…",
      addTitle: "Add an account", tabQr: "QR image", tabCam: "Camera", tabUri: "URI", tabManual: "Manual",
      dropText: "Click or drop a screenshot of the QR code",
      qrHint: "Google Authenticator → Transfer accounts → Export accounts → select accounts → screenshot the QR (batch QRs welcome).",
      camHint: "Show the QR on your phone to the camera — each detected account imports automatically (batch QRs welcome).",
      camPrompt: "If your browser asks for camera access, accept it…",
      camScan: "Camera on — show the QR to the lens…",
      camStop: "Stop",
      camUnsupported: "Camera scanning is not available in this browser. Use the QR image tab instead.",
      camDenied: "Camera access refused — allow the camera for this dashboard, or use the QR image tab.",
      camNoCam: "No camera found on this device. Use the QR image tab instead.",
      camStartFail: "Camera unavailable",
      camBadQr: "QR read, but not an otpauth code",
      uriLabel: "otpauth:// or otpauth-migration:// URI", import: "Import", cancel: "Cancel",
      fSecret: "Secret (base32)", fLabel: "Account", fIssuer: "Issuer (optional)", fDigits: "Digits", fAlg: "Algorithm", fType: "Type",
      secretTitle: "Account secret", secretWarn: "Keep this secret safe — anyone with it can generate your codes.",
      copySecret: "Copy secret", close: "Close", copied: "Copied!",
      notConfigured: "Not set up yet: in a chat, just ask for one of your codes (or run 'totp list') — the master key is created automatically.",
      decryptError: "Could not decrypt the account store (the master key changed?). Import your accounts again.",
      empty: "No account yet", emptyHint: "Export from Google Authenticator and import the QR here.",
      confirmDelete: "Delete this account?", renamePrompt: "New account label:", ok: "OK",
      needSecretLabel: "secret + account required",
      imported: "Imported:", duplicates: "already present:", failed: "Failed:", nothing: "Nothing imported",
      next: "Next code", reveal: "Show secret", del: "Delete", copy: "Copy code", rename: "Rename",
    },
    fr: {
      title: "Coffre TOTP", add: "+ Ajouter", tour: "Visite", search: "Filtrer par service ou compte…",
      addTitle: "Ajouter un compte", tabQr: "Image QR", tabCam: "Caméra", tabUri: "URI", tabManual: "Manuel",
      dropText: "Clique ou dépose une capture du code QR",
      qrHint: "Google Authenticator → Transférer les comptes → Exporter les comptes → sélectionne les comptes → capture le QR (QR multiples bienvenus).",
      camHint: "Montre le QR de ton téléphone à la caméra — chaque compte détecté s'importe automatiquement (QR multiples bienvenus).",
      camPrompt: "Si ton navigateur demande l'accès à la caméra, accepte-la…",
      camScan: "Caméra active — montre le QR à l'objectif…",
      camStop: "Arrêter",
      camUnsupported: "Le scan caméra n'est pas disponible dans ce navigateur. Utilise plutôt l'onglet Image QR.",
      camDenied: "Accès caméra refusé — autorise la caméra pour ce tableau de bord, ou utilise l'onglet Image QR.",
      camNoCam: "Aucune caméra trouvée sur cet appareil. Utilise plutôt l'onglet Image QR.",
      camStartFail: "Caméra indisponible",
      camBadQr: "QR lu, mais ce n'est pas un code otpauth",
      uriLabel: "URI otpauth:// ou otpauth-migration://", import: "Importer", cancel: "Annuler",
      fSecret: "Secret (base32)", fLabel: "Compte", fIssuer: "Service (optionnel)", fDigits: "Chiffres", fAlg: "Algorithme", fType: "Type",
      secretTitle: "Secret du compte", secretWarn: "Garde ce secret précieusement — quiconque le possède peut générer tes codes.",
      copySecret: "Copier le secret", close: "Fermer", copied: "Copié !",
      notConfigured: "Pas encore configuré : dans une conversation, demande simplement un de tes codes (ou lance 'totp list') — la clé maîtresse est créée automatiquement.",
      decryptError: "Impossible de déchiffrer le coffre (clé maîtresse changée ?). Réimporte tes comptes.",
      empty: "Aucun compte pour l'instant", emptyHint: "Exporte depuis Google Authenticator et importe le QR ici.",
      confirmDelete: "Supprimer ce compte ?", renamePrompt: "Nouveau libellé du compte :", ok: "OK",
      needSecretLabel: "secret + compte requis",
      imported: "Importés :", duplicates: "déjà présents :", failed: "Échecs :", nothing: "Rien à importer",
      next: "Code suivant", reveal: "Voir le secret", del: "Supprimer", copy: "Copier le code", rename: "Renommer",
    },
  };
  const t = (k: string): string => I18N[LANG][k] ?? I18N.en[k] ?? k;
  const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
  // Inline SVG action icons (currentColor, sized by CSS). Emoji glyphs rendered
  // wildly differently per platform: tofu on desktop Chromium, giant color
  // emoji on Android, the trash sometimes missing entirely — v0.2.10.
  const ICONS: Record<string, string> = {
    next: '<path d="M5 4l10 8-10 8V4Z"/><path d="M19 5v14"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    rename: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    reveal: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    del: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  };
  const ico = (n: string): string => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[n] + "</svg>";
  document.documentElement.lang = LANG;
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n!)));
  document.querySelectorAll<HTMLInputElement>("[data-i18n-ph]").forEach((el) => (el.placeholder = t(el.dataset.i18nPh!)));

  // Theme is handled by the head script: ?theme=light|dark (dashboard toggle)
  // or browser preference. No in-page override.

  type Account = {
    id: string; issuer: string; label: string; type: string; algorithm: string;
    digits: number; period: number; counter: number; code: string; expiresAt: number | null;
  };
  const $ = (id: string): HTMLElement => document.getElementById(id)!;
  const list = $("list"), notice = $("notice"), search = $("search") as HTMLInputElement;
  let accounts: Account[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  function toast(msg: string): void {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout((el as HTMLElement & { _t?: ReturnType<typeof setTimeout> })._t);
    (el as HTMLElement & { _t?: ReturnType<typeof setTimeout> })._t = setTimeout(() => el.classList.remove("show"), 1600);
  }
  const fmt = (code: string, digits: number): string => digits === 8 ? code.slice(0,4) + " " + code.slice(4) : code.slice(0,3) + " " + code.slice(3);

  // showModal fallback: ancient mobile browsers without <dialog> support throw
  // on showModal() — degrade to a plain open dialog instead of a dead button.
  function openModal(d: HTMLDialogElement): void {
    try { d.showModal(); } catch { d.setAttribute("open", ""); }
  }

  // In-page confirm/prompt — window.confirm/prompt are silently blocked in the
  // dashboard's sandboxed iframe (no allow-modals), which made delete/rename no-ops.
  function ask(opts: { title: string; body?: string; input?: string }): Promise<string | null> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v: string | null): void => { if (settled) return; settled = true; dlg.close(); resolve(v); };
      $("askTitle").textContent = opts.title;
      $("askBody").textContent = opts.body || "";
      const inp = $("askInput") as HTMLInputElement;
      inp.hidden = opts.input === undefined;
      inp.value = opts.input || "";
      const dlg = $("askDlg") as HTMLDialogElement;
      $("askOk").onclick = () => done(inp.hidden ? "ok" : (inp.value.trim() || null));
      $("askCancel").onclick = () => done(null);
      dlg.onclose = () => done(null);
      openModal(dlg);
      if (!inp.hidden) inp.select();
    });
  }

  async function api(path: string, opts?: RequestInit): Promise<any> {
    const r = await fetch(path, opts);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.status);
    return d;
  }

  async function refresh(): Promise<void> {
    try {
      const d = await api("api/state");
      accounts = d.accounts || [];
      if (!d.configured) notice.innerHTML = '<div class="notice">' + esc(t("notConfigured")) + "</div>";
      else if (d.error) notice.innerHTML = '<div class="notice error">' + esc(t("decryptError")) + "</div>";
      else notice.innerHTML = "";
      render();
    } catch (e) {
      notice.innerHTML = '<div class="notice error">' + esc(String((e as Error).message || e)) + "</div>";
    } finally {
      // self-healing poll: a transient failure must never kill the loop
      if (timer) clearTimeout(timer);
      const next = accounts.filter(a => a.expiresAt).map(a => a.expiresAt! - Date.now()).sort((a, b) => a - b)[0];
      timer = setTimeout(refresh, Math.max(1000, Math.min(5000, (next ?? 5000) + 250)));
    }
  }

  function ring(secs: number, period: number): string {
    const r = 19, c = 2 * Math.PI * r;
    const frac = Math.max(0, Math.min(1, secs / period));
    return '<svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="' + r + '" fill="none" stroke="var(--ring)" stroke-width="4"/>' +
      '<circle cx="23" cy="23" r="' + r + '" fill="none" stroke="var(--ring-fg)" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - frac)) + '"/></svg>';
  }

  // DOM is rebuilt ONLY when the account set changes. The old version rebuilt
  // list.innerHTML every 500ms, which ate touch taps on mobile (node replaced
  // between touchstart and click) and broke scroll momentum. Between rebuilds
  // a light tick updates code text / secs / ring in place.
  type CardRefs = { code: HTMLElement; secs: HTMLElement; circle: SVGCircleElement };
  const cardRefs = new Map<string, CardRefs>();
  let builtKey: string | null = null;

  function buildCards(): void {
    const q = search.value.trim().toLowerCase();
    const shown = accounts.filter(a => !q || (a.issuer + " " + a.label).toLowerCase().includes(q));
    cardRefs.clear();
    if (!accounts.length) {
      list.innerHTML = '<div class="empty"><div class="big">🔐</div><div><b>' + esc(t("empty")) + "</b></div><div>" + esc(t("emptyHint")) + "</div></div>";
      return;
    }
    list.innerHTML = "";
    for (const a of shown) {
      const card = document.createElement("div");
      card.className = "card";
      card.dataset.card = a.id;
      const secs = a.expiresAt ? Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 1000)) : 0;
      card.innerHTML =
        '<div class="ringwrap">' + ring(secs, a.period) + '<div class="secs">' + (a.expiresAt ? secs + "s" : "·") + "</div></div>" +
        '<div class="code' + (a.type === "hotp" ? " hotp" : "") + '" data-copy="' + a.id + '">' + esc(fmt(a.code, a.digits)) + "</div>" +
        '<div class="who"><div class="issuer">' + esc(a.issuer || "—") + "</div>" +
        '<div class="label">' + esc(a.label) + "</div>" +
        '<div class="meta">' + esc(a.type.toUpperCase() + " · " + a.algorithm + " · " + a.digits + "d") + "</div></div>" +
        (a.type === "hotp" ? '<button class="iconbtn" data-next="' + a.id + '" title="' + esc(t("next")) + '">' + ico("next") + "</button>" : "") +
        '<button class="iconbtn" data-copy="' + a.id + '" title="' + esc(t("copy")) + '">' + ico("copy") + "</button>" +
        '<button class="iconbtn" data-rename="' + a.id + '" title="' + esc(t("rename")) + '">' + ico("rename") + "</button>" +
        '<button class="iconbtn" data-reveal="' + a.id + '" title="' + esc(t("reveal")) + '">' + ico("reveal") + "</button>" +
        '<button class="iconbtn del" data-del="' + a.id + '" title="' + esc(t("del")) + '">' + ico("del") + "</button>";
      list.appendChild(card);
      cardRefs.set(a.id, {
        code: card.querySelector(".code") as HTMLElement,
        secs: card.querySelector(".secs") as HTMLElement,
        circle: card.querySelectorAll("circle")[1] as SVGCircleElement,
      });
    }
  }

  function render(): void {
    const key = search.value.trim().toLowerCase() + "|" +
      accounts.map(a => [a.id, a.issuer, a.label, a.type, a.algorithm, a.digits, a.period].join("~")).join("|");
    if (builtKey !== key) { builtKey = key; buildCards(); }
    const c = 2 * Math.PI * 19;
    for (const a of accounts) {
      const r = cardRefs.get(a.id);
      if (!r) continue;
      r.code.textContent = fmt(a.code, a.digits);
      const secs = a.expiresAt ? Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 1000)) : 0;
      r.secs.textContent = a.expiresAt ? secs + "s" : "·";
      r.circle.setAttribute("stroke-dashoffset", String(c * (1 - Math.max(0, Math.min(1, secs / a.period)))));
    }
  }
  setInterval(render, 500);
  search.addEventListener("input", render);

  list.addEventListener("click", async (ev) => {
    const el = (ev.target as HTMLElement).closest("[data-copy],[data-del],[data-rename],[data-reveal],[data-next]") as HTMLElement | null;
    if (!el) return;
    const id = el.dataset.copy || el.dataset.del || el.dataset.rename || el.dataset.reveal || el.dataset.next;
    const acc = accounts.find(a => a.id === id);
    if (!acc) return;
    if (el.dataset.copy) {
      try { await navigator.clipboard.writeText(acc.code); toast(t("copied")); }
      catch { toast(acc.code); }
    } else if (el.dataset.del) {
      const name = (acc.issuer ? acc.issuer + " / " : "") + acc.label;
      if (await ask({ title: t("confirmDelete"), body: name }) === "ok") {
        try { await api("api/accounts/" + id, { method: "DELETE" }); refresh(); } catch (e) { toast((e as Error).message); }
      }
    } else if (el.dataset.rename) {
      const v = await ask({ title: t("renamePrompt"), input: acc.label });
      if (v && v.trim()) {
        try { await api("api/accounts/" + id + "/rename", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: v.trim() }) }); refresh(); } catch (e) { toast((e as Error).message); }
      }
    } else if (el.dataset.reveal) {
      try {
        const d = await api("api/accounts/" + id + "/secret");
        $("secretUri").textContent = d.uri;
        $("secretB32").textContent = d.secretB32;
        $("secretCopy").onclick = async () => { try { await navigator.clipboard.writeText(d.secretB32); toast(t("copied")); } catch {} };
        openModal($("secretDlg") as HTMLDialogElement);
      } catch (e) { toast((e as Error).message); }
    } else if (el.dataset.next) {
      try { await api("api/accounts/" + id + "/next", { method: "POST" }); refresh(); } catch (e) { toast((e as Error).message); }
    }
  });

  // ---- add dialog ----
  const addDlg = $("addDlg") as HTMLDialogElement, impResult = $("impResult");
  $("addBtn").onclick = () => { impResult.innerHTML = ""; openModal(addDlg); };
  $("addClose").setAttribute("aria-label", LANG === "fr" ? "Fermer" : "Close");
  $("addClose").onclick = () => addDlg.close();
  document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
      for (const tab of ["qr", "camera", "uri", "manual"]) ($("tab-" + tab) as HTMLElement).hidden = tab !== b.dataset.tab;
      // camera lifecycle: auto-start on tab open, stop on leaving or closing
      if (b.dataset.tab === "camera") startCam(); else stopCam();
    };
  });

  function showResult(s: { added?: { issuer: string; label: string }[]; duplicates?: { issuer: string; label: string }[]; failed?: { name: string; reason: string }[] }): void {
    const parts: string[] = [];
    if (s.added?.length) parts.push('<div class="ok">✓ ' + esc(t("imported")) + " " + s.added.map(x => esc((x.issuer ? x.issuer + " / " : "") + x.label)).join(", ") + "</div>");
    if (s.duplicates?.length) parts.push('<div class="dup">= ' + esc(t("duplicates")) + " " + s.duplicates.map(x => esc((x.issuer ? x.issuer + " / " : "") + x.label)).join(", ") + "</div>");
    if (s.failed?.length) parts.push('<div class="err">✗ ' + esc(t("failed")) + " " + s.failed.map(x => esc(x.name + " — " + x.reason)).join("; ") + "</div>");
    impResult.innerHTML = parts.join("") || '<div class="dup">' + esc(t("nothing")) + "</div>";
    if (s.added?.length) refresh();
  }

  const drop = $("drop"), qrFile = $("qrFile") as HTMLInputElement;
  drop.onclick = () => qrFile.click();
  drop.ondragover = (e) => { e.preventDefault(); };
  drop.ondrop = (e) => { e.preventDefault(); if ((e as DragEvent).dataTransfer!.files[0]) sendQr((e as DragEvent).dataTransfer!.files[0]); };
  qrFile.onchange = () => { if (qrFile.files![0]) sendQr(qrFile.files![0]); };
  async function sendQr(file: File): Promise<void> {
    drop.textContent = "⏳ …";
    try {
      const s = await api("api/import/qr", { method: "POST", body: await file.arrayBuffer() });
      showResult(s);
    } catch (e) {
      impResult.innerHTML = '<div class="err">✗ ' + esc((e as Error).message) + "</div>";
    }
    drop.innerHTML = '📷 <span data-i18n="dropText"></span>';
    drop.querySelector("[data-i18n]")!.textContent = t("dropText");
  }

  $("uriCancel").onclick = () => addDlg.close();

  // ---- camera QR scan (v0.3.0) ----
  // getUserMedia + BarcodeDetector go through the dashboard consent bridge in
  // the sandboxed frame: feature-check first, and ALWAYS render a fallback
  // notice on rejection. Frames never leave the browser — only the decoded
  // otpauth URI is POSTed to the existing api/import/uri route.
  const camVideo = $("camVideo") as HTMLVideoElement;
  const camStatus = $("camStatus");
  const camStopBtn = $("camStop") as HTMLButtonElement;
  let camStream: MediaStream | null = null;
  let camTimer: ReturnType<typeof setInterval> | null = null;
  const camSeen = new Set<string>();

  function camMediaOk(): boolean {
    try { return !!(navigator as any).mediaDevices?.getUserMedia; } catch { return false; }
  }
  // Decoder: native BarcodeDetector when available, otherwise the bundled
  // jsQR (also re-readable from window.jsQR) — camera scanning works in any
  // browser that offers getUserMedia.
  function camDecoder(): "bd" | "jsqr" | null {
    try { if (typeof (window as any).BarcodeDetector !== "undefined") return "bd"; } catch {}
    try {
      if (typeof (window as any).jsQR === "function" || typeof jsQRModule === "function") return "jsqr";
    } catch {}
    return null;
  }

  function stopCam(): void {
    if (camTimer) { clearInterval(camTimer); camTimer = null; }
    for (const track of camStream?.getTracks() ?? []) track.stop();
    camStream = null;
    try { camVideo.pause(); } catch {}
    camVideo.srcObject = null;
    camStopBtn.hidden = true;
  }

  async function handleScanned(v: string): Promise<void> {
    if (!v) return;
    if (!/^(otpauth|otpauth-migration):\/\//i.test(v)) { camStatus.textContent = t("camBadQr"); return; }
    if (camSeen.has(v)) return;
    camSeen.add(v);
    try { (navigator as any).vibrate?.(80); } catch {}
    try {
      showResult(await api("api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: v }) }));
      camStatus.textContent = t("camScan");
    } catch (e) { camStatus.textContent = (e as Error).message; }
  }

  async function scanOnce(detector: any): Promise<void> {
    let codes: any[] = [];
    try { codes = await detector.detect(camVideo); } catch { return; } // transient (page hidden) — keep scanning
    for (const code of codes) await handleScanned(String(code?.rawValue || ""));
  }

  function scanJsqr(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D | null): void {
    if (!ctx) return;
    const w = camVideo.videoWidth, h = camVideo.videoHeight;
    if (!w || !h) return;
    try {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.drawImage(camVideo, 0, 0, w, h);
      const frame = ctx.getImageData(0, 0, w, h);
      const decode = typeof (window as any).jsQR === "function" ? (window as any).jsQR : jsQRModule;
      const code = decode(frame.data, w, h, { inversionAttempts: "dontInvert" });
      handleScanned(code?.data ? String(code.data) : "");
    } catch {} // transient (frame not ready) — keep scanning
  }

  async function startCam(): Promise<void> {
    const dec = camDecoder();
    if (!camMediaOk() || !dec) { camStatus.textContent = t("camUnsupported"); return; }
    camStatus.textContent = t("camPrompt");
    try {
      camStream = await (navigator as any).mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      const name = (e as DOMException)?.name || "";
      camStatus.textContent =
        name === "NotFoundError" || name === "OverconstrainedError" ? t("camNoCam") :
        name === "NotAllowedError" || name === "SecurityError" ? t("camDenied") :
        t("camStartFail") + " (" + (name || "error") + ")";
      return;
    }
    camVideo.srcObject = camStream;
    try { await camVideo.play(); } catch {}
    camSeen.clear();
    camStatus.textContent = t("camScan");
    camStopBtn.hidden = false;
    let detector: any = null;
    if (dec === "bd") detector = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (camTimer) clearInterval(camTimer);
    camTimer = setInterval(() => {
      if (camVideo.readyState < 2) return;
      if (detector) scanOnce(detector); else scanJsqr(canvas, ctx);
    }, 250);
  }
  camStopBtn.onclick = () => stopCam();
  addDlg.addEventListener("close", stopCam);

  $("uriImport").onclick = async () => {
    try { showResult(await api("api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: ($("uriText") as HTMLTextAreaElement).value.trim() }) })); }
    catch (e) { impResult.innerHTML = '<div class="err">✗ ' + esc((e as Error).message) + "</div>"; }
  };

  $("mCancel").onclick = () => addDlg.close();
  $("mImport").onclick = async () => {
    const secret = ($("mSecret") as HTMLInputElement).value.replace(/\s+/g, "").toUpperCase();
    const label = ($("mLabel") as HTMLInputElement).value.trim();
    if (!secret || !label) { impResult.innerHTML = '<div class="err">✗ ' + esc(t("needSecretLabel")) + "</div>"; return; }
    const q = new URLSearchParams({ secret });
    if (($("mIssuer") as HTMLInputElement).value.trim()) q.set("issuer", ($("mIssuer") as HTMLInputElement).value.trim());
    q.set("algorithm", ($("mAlg") as HTMLSelectElement).value);
    q.set("digits", ($("mDigits") as HTMLSelectElement).value);
    const type = ($("mType") as HTMLSelectElement).value;
    const uri = "otpauth://" + type + "/" + encodeURIComponent(label) + "?" + q.toString();
    try { showResult(await api("api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri }) })); }
    catch (e) { impResult.innerHTML = '<div class="err">✗ ' + esc((e as Error).message) + "</div>"; }
  };

  $("secretClose").onclick = () => ($("secretDlg") as HTMLDialogElement).close();

  // ---- guided tour (bilingual en/fr, first-open; v0.4.0) ----
  // Safe demo only: the "totp-demo-card" callback injects ONE fictional card
  // so the tour targets exist even on a fresh vault; the cleanup restores the
  // previous DOM exactly and never clobbers cards that arrived meanwhile. No
  // write step, no real service call, nothing persisted.
  type ToursAPI = {
    simulate?: (name: string, cb: (ctx: { signal?: AbortSignal }) => (() => void) | void) => void;
    offer?: (id: string) => void;
  };
  const tours = (window as any).openbot?.tours as ToursAPI | undefined;
  const demoCard = (): string =>
    '<div class="card" data-demo="1">' +
    '<div class="ringwrap">' + ring(12, 30) + '<div class="secs">12s</div></div>' +
    '<div class="code">123 456</div>' +
    '<div class="who"><div class="issuer">' + (LANG === "fr" ? "Exemple" : "Example") + '</div><div class="label">demo@example.com</div><div class="meta">TOTP · SHA1 · 6d</div></div>' +
    '<button class="iconbtn" data-ob-tour="card.copy" title="' + esc(t("copy")) + '">' + ico("copy") + "</button>" +
    '<button class="iconbtn" title="' + esc(t("rename")) + '">' + ico("rename") + "</button>" +
    '<button class="iconbtn" title="' + esc(t("reveal")) + '">' + ico("reveal") + "</button>" +
    '<button class="iconbtn del" title="' + esc(t("del")) + '">' + ico("del") + "</button>" +
    "</div>";
  if (tours?.simulate) {
    tours.simulate("totp-demo-card", ({ signal }: { signal?: AbortSignal }) => {
      const emptyBox = list.querySelector(".empty");
      const prevEmpty = emptyBox ? (emptyBox as HTMLElement).outerHTML : null;
      if (emptyBox) emptyBox.remove();
      const holder = document.createElement("div");
      holder.innerHTML = demoCard();
      const node = holder.firstElementChild as HTMLElement;
      list.appendChild(node);
      const cleanup = (): void => {
        node.remove();
        if (prevEmpty && !list.querySelector(".card")) list.innerHTML = prevEmpty;
      };
      if (signal) {
        if (signal.aborted) cleanup();
        else signal.addEventListener("abort", cleanup);
      }
      return cleanup;
    });
  }
  const tourBtn = $("tourBtn");
  if (tours?.offer) tourBtn.onclick = () => { try { tours.offer!("totp-vault-tour"); } catch {} };
  else tourBtn.hidden = true;

  refresh();
})();
