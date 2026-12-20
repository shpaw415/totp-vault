// UI stress-test harness (happy-dom) for the TOTP Vault dashboard page.
// Self-contained: spawns its OWN server instance on a scratch port with a
// scratch data dir (TOTP_VAULT_DATA_DIR) and a scratch settings file
// (TOTP_VAULT_CONFIG), so the "cleanup before/after" phases can never touch
// the real vault or the real plugin settings. Optional: UI_PORT pins the
// scratch port.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Window } from "happy-dom";

const PORT = Number(process.env.UI_PORT ?? 4793);
const BASE = `http://127.0.0.1:${PORT}`;
const SANDBOX = `/tmp/opencode/totp-uitest-${Date.now()}`;
mkdirSync(SANDBOX, { recursive: true });
const TEST_KEY = randomBytes(32).toString("hex");
writeFileSync(`${SANDBOX}/config.json`, JSON.stringify({ settings: { master_key: TEST_KEY } }));

const srv = Bun.spawn(["bun", "run", new URL("../src/server/server.ts", import.meta.url).pathname], {
  env: {
    ...process.env,
    OPEN_BOT_PAGE_PORT: String(PORT),
    OPEN_BOT_PAGE_TOKEN: "uitest-token",
    TOTP_VAULT_DATA_DIR: `${SANDBOX}/data`,
    TOTP_VAULT_CONFIG: `${SANDBOX}/config.json`,
  },
  stdout: "ignore",
  stderr: "pipe",
});
let passed = 0;
let failed = 0;
const fails: string[] = [];
function check(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed++;
    console.log(`  OK  ${name}`);
  } else {
    failed++;
    fails.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
process.on("exit", () => {
  srv.kill();
  rmSync(SANDBOX, { recursive: true, force: true });
});
// wait for the scratch server to answer
{
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      const r = await fetch(`${BASE}/api/state`, { headers: { "x-open-bot-page-token": "uitest-token" } });
      if (r.ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) {
      console.error("scratch server did not come up:", await new Response(srv.stderr).text());
      process.exit(1);
    }
    await sleep(300);
  }
}

// The app script is inlined in the frozen (bundled) HTML. A local-install
// dev server (import("./index.html") branch) serves it from the bun dev
// loader at /_bun/client/*.js instead — fetch it when nothing is inlined.
async function appScriptOf(html: string): Promise<string> {
  const inline = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .sort((a, b) => b.length - a.length)[0];
  if (inline.includes("api/state")) return inline;
  const src = html.match(/<script[^>]*src="([^"]+)"[^>]*>/)?.[1];
  if (!src) throw new Error("no app script found in the served HTML");
  const res = await fetch(`${BASE}/${src.replace(/^\.?\//, "")}`);
  if (!res.ok) throw new Error(`dev app script ${src} -> ${res.status}`);
  return await res.text();
}

async function freshWindow(setup?: (w: any) => void): Promise<{ win: any; doc: any }> {
  const html2 = await (await fetch(`${BASE}/`)).text();
  const w: any = new Window({ url: `${BASE}/` });
  const d = w.document;
  d.write(html2);
  Object.defineProperty(w.navigator, "language", { value: "fr-CA", configurable: true });
  if (setup) setup(w);
  const rf = w.fetch.bind(w);
  // v0.4.1: the server is strictly token-gated (fail closed) — the page's own
  // fetches must carry the header even in happy-dom.
  const withToken = (init?: any): any => ({ ...init, headers: { ...(init?.headers ?? {}), "x-open-bot-page-token": "uitest-token" } });
  w.fetch = (input: any, init?: any) => rf(typeof input === "string" && input.startsWith("api/") ? `${BASE}/${input}` : input, withToken(init));
  const script = await appScriptOf(html2);
  new Function("window", "with(window){ " + script + " }")(w);
  await sleep(1500);
  return { win: w, doc: d };
}

async function api(path: string, opts?: RequestInit): Promise<any> {
  const r = await fetch(`${BASE}${path}`, { ...opts, headers: { "x-open-bot-page-token": "uitest-token", ...(opts?.headers ?? {}) } });
  return r.json();
}

// ---------- cleanup before ----------
{
  const st = await api("/api/state");
  for (const a of st.accounts ?? []) await api(`/api/accounts/${a.id}`, { method: "DELETE" });
  const after = await api("/api/state");
  check("pre-run cleanup", (after.accounts ?? []).length === 0);
}

// ---------- build a QR png for the upload test ----------
const SECRET = "JBSWY3DPEHPK3PXP";
const QR_PNG = Bun.spawnSync(["qrencode", "-o", "-", "-s", "6", `otpauth://totp/Stress:uitest?secret=${SECRET}&issuer=Stress`]).stdout;

// ---------- load the page in happy-dom ----------
const html = await (await fetch(`${BASE}/`)).text();
const win = new Window({ url: `${BASE}/` });
const doc = win.document;
doc.write(html);
Object.defineProperty(win.navigator, "language", { value: "fr-CA", configurable: true });
const realFetch = win.fetch.bind(win);
const withToken = (init?: any): any => ({ ...init, headers: { ...(init?.headers ?? {}), "x-open-bot-page-token": "uitest-token" } });
(win as any).fetch = (input: any, init?: any) => {
  const url = typeof input === "string" && input.startsWith("api/") ? `${BASE}/${input}` : input;
  return realFetch(url, withToken(init));
};
(win as any).confirm = () => true;
(win as any).prompt = () => "uitest-renamed"; // legacy path only — v0.2.5+ uses the in-page askDlg
(win as any).clipboard = { writeText: async () => {} };

const appScript = await appScriptOf(html);
try {
  new Function("window", "with(window){ " + appScript + " }")(win);
} catch (e) {
  check("app script evaluates", false, String(e));
}
await sleep(1200);

const $ = (id: string) => doc.getElementById(id);
const toast = () => ($("toast") as any)?.textContent ?? "";

// ---------- case 1: empty state ----------
check("empty state shown", doc.getElementById("list")!.textContent!.includes("Aucun compte"));

// ---------- case 2: URI import through the dialog ----------
$("addBtn")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(50);
const dialogOpen = ($("addDlg") as any).open === true;
check("add dialog opens", dialogOpen);
// × close button in the dialog header
$("addClose")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(100);
check("× button closes the dialog", ($("addDlg") as any).open === false);
$("addBtn")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(100);
doc.querySelector('[data-tab="uri"]')!.dispatchEvent(new win.Event("click", { bubbles: true }));
($("uriText") as any).value = `otpauth://totp/Stress:uitest?secret=${SECRET}&issuer=Stress`;
$("uriImport")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(900);
let st = await api("/api/state");
check("URI import adds account", st.accounts.length === 1 && st.accounts[0].issuer === "Stress", JSON.stringify(st.accounts?.map((a: any) => a.issuer)));
check("code is live", /^\d{6}$/.test(st.accounts[0]?.code ?? ""));
check("import result shown", $("impResult")!.textContent!.includes("Importés :"));

// ---------- case 3: repeat run (duplicate) ----------
($("uriText") as any).value = `otpauth://totp/Stress:uitest?secret=${SECRET}&issuer=Stress`;
$("uriImport")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(700);
st = await api("/api/state");
check("duplicate import skipped, no corruption", st.accounts.length === 1);
check("duplicate reported", $("impResult")!.textContent!.includes("déjà présents :"));

// ---------- case 4: QR upload through the dialog ----------
try {
  const dt = new (win as any).DataTransfer();
  dt.items.add(new (win as any).File([QR_PNG], "qr.png", { type: "image/png" }));
  const input = $("qrFile") as any;
  input.files = dt.files;
  input.dispatchEvent(new win.Event("change", { bubbles: true }));
  await sleep(1500);
  st = await api("/api/state");
  const dup = $("impResult")!.textContent!.includes("déjà présents :");
  check("QR upload through dialog handled", st.accounts.length === 1 && dup, `accounts=${st.accounts.length} result=${$("impResult")!.textContent!.slice(0, 80)}`);
} catch (e) {
  check("QR upload through dialog handled", false, String(e).slice(0, 120));
}

// ---------- case 5: search filter ----------
await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: `otpauth://totp/Filter:target?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Filter` }) });
await sleep(7000); // one full 5s poll cycle + slack
const cards = () => doc.querySelectorAll("#list .card").length;
check("two accounts render", cards() === 2, `cards=${cards()}`);
($("search") as any).value = "target";
$("search")!.dispatchEvent(new win.Event("input", { bubbles: true }));
check("search filters to 1", cards() === 1, `cards=${cards()}`);
($("search") as any).value = "zzzz";
$("search")!.dispatchEvent(new win.Event("input", { bubbles: true }));
check("search no match empties list", cards() === 0);
($("search") as any).value = "";
$("search")!.dispatchEvent(new win.Event("input", { bubbles: true }));

// ---------- case 6: copy code ----------
const copyBtn = doc.querySelector('[data-copy]')!;
copyBtn.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(400);
check("copy gives feedback (toast)", toast().length > 0, `toast="${toast()}"`);

// ---------- case 7: reveal secret ----------
(doc.querySelector("[data-reveal]") as HTMLElement)!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(500);
check("reveal shows the otpauth uri", $("secretUri")!.textContent!.startsWith("otpauth://totp/"));
check("reveal shows the base32 secret", $("secretB32")!.textContent!.length >= 16);
($("secretClose") as any).click();
await sleep(100);

// ---------- case 8: rename (v0.2.5+ real path: the in-page askDlg prompt) ----------
(doc.querySelector("[data-rename]") as HTMLElement)!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(300);
const askInput = $("askInput") as any;
check("rename dialog shows prefilled input", !askInput.hidden && askInput.value.length > 0, `hidden=${askInput.hidden} value="${askInput.value}"`);
askInput.value = "uitest-renamed";
($("askOk") as HTMLElement).click();
await sleep(900);
st = await api("/api/state");
check("rename applied", st.accounts.some((a: any) => a.label === "uitest-renamed"), JSON.stringify(st.accounts.map((a: any) => a.label)));

// ---------- case 9: hostile inputs ----------
// garbage URI through the dialog
(doc.querySelector('[data-tab="uri"]') as HTMLElement)!.dispatchEvent(new win.Event("click", { bubbles: true }));
($("uriText") as any).value = "https://example.com/not-otpauth";
$("uriImport")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(700);
check("garbage URI rejected with error", $("impResult")!.textContent!.includes("✗"));
// empty URI
($("uriText") as any).value = "";
$("uriImport")!.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(700);
check("empty URI rejected", $("impResult")!.textContent!.includes("✗"));
// invalid base32
const bad = await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: "otpauth://totp/Bad?secret=!!!not-base32!!!" }) });
check("invalid base32 rejected", !!bad.failed?.length);
// xss label + unicode + very long label
const xss = await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: `otpauth://totp/Xss:<img src=x onerror=alert(1)>?secret=${SECRET}&issuer=Ünïcodé-🔐` }) });
check("unicode/xss import accepted", !!xss.added?.length, JSON.stringify(xss).slice(0, 120));
const long = await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: `otpauth://totp/Long:${"x".repeat(200)}?secret=GEZDGNBVGY3TQOJQ&issuer=Long` }) });
check("200-char label accepted", !!long.added?.length);
st = await api("/api/state");
check("state stays valid JSON with all test accounts", Array.isArray(st.accounts) && st.accounts.length >= 4);
// direct-API imports land on the page at its own refresh cadence: verify rendering
// in a FRESH window (equivalent to a tab reload — the real user path).
const fresh1 = await freshWindow();
{
  const listHtml = fresh1.doc.getElementById("list")!.innerHTML;
  check("xss label escaped in fresh window (no <img> injected)", !listHtml.includes("<img"), "");
  check("unicode label renders in fresh window", listHtml.includes("Ünïcodé"));
}

// ---------- case 10: HOTP next ----------
await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: "otpauth://hotp/Hotp:acct?secret=JBSWY3DPEHPK3PXP&issuer=Hotp&counter=3" }) });
const fresh2 = await freshWindow();
const hotpBtn = fresh2.doc.querySelector("[data-next]") as HTMLElement;
check("hotp next button rendered", !!hotpBtn);
const before = (await api("/api/state")).accounts.find((a: any) => a.issuer === "Hotp");
// happy-dom long-lived windows can swallow synthetic clicks: each attempt uses a
// FRESH window (the deterministic path) until the server counter moves.
let afterHotp: any = before;
let lastToast = "";
for (let i = 0; i < 4 && afterHotp?.counter === before?.counter; i++) {
  const f = await freshWindow();
  const btn = f.doc.querySelector("[data-next]") as HTMLElement;
  btn?.click();
  await sleep(900);
  afterHotp = (await api("/api/state")).accounts.find((a: any) => a.issuer === "Hotp");
  lastToast = f.doc.getElementById("toast")?.textContent ?? "";
}
check("hotp counter advanced", afterHotp?.counter === (before?.counter ?? 0) + 1, `${before?.counter} -> ${afterHotp?.counter} toast="${lastToast}"`);
const oathtoolPath = Bun.which("oathtool");
if (oathtoolPath) {
  const oathtool = Bun.spawnSync(["oathtool", "-c", String(afterHotp.counter), "-b", "JBSWY3DPEHPK3PXP"]).stdout.toString().trim();
  check("hotp code matches oathtool", afterHotp?.code === oathtool, `${afterHotp?.code} vs ${oathtool}`);
} else {
  console.log("  SKIP hotp code matches oathtool (oathtool not installed)");
}

// ---------- case 11: delete (v0.2.5+ real path: the in-page askDlg confirm) ----------
st = await api("/api/state");
const countBefore = st.accounts.length;
const delId = st.accounts.find((a: any) => a.issuer === "Stress").id;
const delBtn = doc.querySelector(`[data-del="${delId}"]`) as HTMLElement;
delBtn.dispatchEvent(new win.Event("click", { bubbles: true }));
await sleep(300);
($("askOk") as HTMLElement).click();
await sleep(900);
st = await api("/api/state");
check("delete removes the account", st.accounts.length === countBefore - 1 && !st.accounts.some((a: any) => a.id === delId));

// ---------- case 12: second window = fresh reload ----------
{
  const f = await freshWindow();
  const w2cards = f.doc.querySelectorAll("#list .card").length;
  const w2state = await api("/api/state");
  check("fresh window renders same accounts (reload path)", w2cards === w2state.accounts.length, `cards=${w2cards} accounts=${w2state.accounts.length}`);
  check("second window has no zombie state", JSON.stringify(w2state).length > 10);
}

// ---------- case 13: camera tab — unsupported fallback (happy-dom has no camera/BarcodeDetector) ----------
{
  (doc.querySelector('[data-tab="camera"]') as HTMLElement)!.dispatchEvent(new win.Event("click", { bubbles: true }));
  await sleep(200);
  check("camera tab visible", ($("tab-camera") as any).hidden === false);
  check("camera unsupported fallback shown", ($("camStatus")!.textContent || "").includes("Image QR"), `status="${$("camStatus")!.textContent}"`);
  (doc.querySelector('[data-tab="qr"]') as HTMLElement)!.dispatchEvent(new win.Event("click", { bubbles: true }));
  await sleep(100);
  check("leaving the tab hides the camera panel", ($("tab-camera") as any).hidden === true);
}

// ---------- case 14: camera scan happy path (mocked getUserMedia + BarcodeDetector) ----------
{
  const CAM_URI = `otpauth://totp/CamScan:device?secret=JBSWY3DPEHPK3PXP&issuer=CamScan`;
  const f = await freshWindow((w: any) => {
    // happy-dom's srcObject setter instanceof-checks: the fake stream must be
    // a real MediaStream from the window under test, not a plain object.
    const stream = new w.MediaStream();
    stream.getTracks = () => [{ stop: () => {} }];
    Object.defineProperty(w.navigator, "mediaDevices", { value: { getUserMedia: async () => stream }, configurable: true });
    (w as any).BarcodeDetector = class { async detect() { return [{ rawValue: CAM_URI }]; } };
    const v = w.document.getElementById("camVideo");
    if (v) Object.defineProperty(v, "readyState", { value: 2, configurable: true });
  });
  (f.doc.querySelector('[data-tab="camera"]') as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
  await sleep(1300);
  const stCam = await api("/api/state");
  check("camera scan imports account (mocked detector)", stCam.accounts.some((a: any) => a.issuer === "CamScan"), JSON.stringify(stCam.accounts?.map((a: any) => a.issuer)));
  check("camera status shows scanning", (f.doc.getElementById("camStatus")?.textContent || "").includes("Caméra active"), `status="${f.doc.getElementById("camStatus")?.textContent}"`);
  check("stop button revealed while camera on", (f.doc.getElementById("camStop") as any).hidden === false);
  (f.doc.getElementById("camStop") as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
  await sleep(100);
  check("stop button hides after stop", (f.doc.getElementById("camStop") as any).hidden === true);
  // duplicate QR in the same session must not re-import
  await sleep(600);
  const stCam2 = await api("/api/state");
  check("duplicate camera scan does not duplicate accounts", stCam2.accounts.filter((a: any) => a.issuer === "CamScan").length === 1);
}

// ---------- case 15: camera hostile inputs (garbage QR + denied camera) ----------
{
  const f = await freshWindow((w: any) => {
    const stream = new w.MediaStream();
    stream.getTracks = () => [{ stop: () => {} }];
    Object.defineProperty(w.navigator, "mediaDevices", { value: { getUserMedia: async () => stream }, configurable: true });
    (w as any).BarcodeDetector = class { async detect() { return [{ rawValue: "https://example.com/not-otpauth" }, { rawValue: "" }]; } };
    const v = w.document.getElementById("camVideo");
    if (v) Object.defineProperty(v, "readyState", { value: 2, configurable: true });
  });
  (f.doc.querySelector('[data-tab="camera"]') as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
  await sleep(900);
  check("non-otpauth QR rejected with notice", (f.doc.getElementById("camStatus")?.textContent || "").includes("otpauth"), `status="${f.doc.getElementById("camStatus")?.textContent}"`);
  const st15 = await api("/api/state");
  check("garbage QR imports nothing new", st15.accounts.filter((a: any) => a.issuer === "CamScan").length === 1);
}
{
  const f = await freshWindow((w: any) => {
    Object.defineProperty(w.navigator, "mediaDevices", {
      value: { getUserMedia: async () => { const e: any = new Error("denied"); e.name = "NotAllowedError"; throw e; } },
      configurable: true,
    });
  });
  (f.doc.querySelector('[data-tab="camera"]') as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
  await sleep(400);
  check("denied camera shows fallback notice", (f.doc.getElementById("camStatus")?.textContent || "").includes("caméra"), `status="${f.doc.getElementById("camStatus")?.textContent}"`);
}

// ---------- case 16: jsQR fallback scan (no BarcodeDetector, bundled decoder) ----------
{
  const CAM_URI = `otpauth://totp/JsQr:device?secret=JBSWY3DPEHPK3PXP&issuer=JsQr`;
  // REAL QR pixels: qrencode renders the QR, PIL converts it to raw RGBA, and
  // the stub canvas hands those pixels to the BUNDLED jsQR — a true end-to-end
  // decode through the vendored library (also proves the minified build works).
  let rgba: Buffer | null = null;
  let qw = 0, qh = 0;
  try {
    // Bun.spawnSync drops the `input` option on some versions — pass files,
    // never stdin.
    Bun.spawnSync(["qrencode", "-o", `${SANDBOX}/qr.png`, "-s", "4", CAM_URI]);
    const conv = Bun.spawnSync(
      ["python3", "-c", `from PIL import Image;im=Image.open('${SANDBOX}/qr.png').convert('RGBA');open('${SANDBOX}/qr.bin','wb').write(bytes(b for p in im.getdata() for b in p));print(im.size[0], im.size[1])`],
    );
    const [w, h] = conv.stdout.toString().trim().split(/\s+/).map(Number);
    if (w > 0 && h > 0) { qw = w; qh = h; rgba = readFileSync(`${SANDBOX}/qr.bin`); }
  } catch {}
  if (!rgba || !qw) {
    console.log("  SKIP jsQR fallback case (qrencode/PIL missing)");
  } else {
    const f = await freshWindow((w: any) => {
      const stream = new w.MediaStream();
      stream.getTracks = () => [{ stop: () => {} }];
      Object.defineProperty(w.navigator, "mediaDevices", { value: { getUserMedia: async () => stream }, configurable: true });
      const v = w.document.getElementById("camVideo");
      if (v) {
        Object.defineProperty(v, "readyState", { value: 2, configurable: true });
        Object.defineProperty(v, "videoWidth", { value: qw, configurable: true });
        Object.defineProperty(v, "videoHeight", { value: qh, configurable: true });
      }
      // stub 2d context serving the real QR pixels — BarcodeDetector is ABSENT
      // in happy-dom, so the frame goes through the bundled jsQR
      w.HTMLCanvasElement.prototype.getContext = function () {
        return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(rgba!), width: qw, height: qh }), canvas: this };
      };
    });
    (f.doc.querySelector('[data-tab="camera"]') as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
    await sleep(2000);
    const stQr = await api("/api/state");
    check("jsQR fallback imports account (real pixels, no BarcodeDetector)", stQr.accounts.some((a: any) => a.issuer === "JsQr"), JSON.stringify(stQr.accounts?.map((a: any) => a.issuer)));
    check("jsQR path shows scanning status", (f.doc.getElementById("camStatus")?.textContent || "").includes("Caméra active"), `status="${f.doc.getElementById("camStatus")?.textContent}"`);
    (f.doc.getElementById("camStop") as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
    await sleep(100);
    const stQr2 = await api("/api/state");
    check("jsQR scan imports exactly once", stQr2.accounts.filter((a: any) => a.issuer === "JsQr").length === 1);
  }
}

// ---------- case 17: guided tour (replay offer + safe demo card simulate) ----------
{
  const offered: string[] = [];
  const simulated: Record<string, (ctx: any) => any> = {};
  const f = await freshWindow((w: any) => {
    w.openbot = { tours: { simulate: (name: string, cb: any) => { simulated[name] = cb; }, offer: (id: string) => offered.push(id) } };
  });
  check("tour replay button visible when openbot.tours exists", !f.doc.getElementById("tourBtn")!.hidden);
  check(
    "data-ob-tour targets present (add/search/codes.list/help.tour)",
    !!f.doc.querySelector('[data-ob-tour="add"]') &&
      !!f.doc.querySelector('[data-ob-tour="search"]') &&
      !!f.doc.querySelector('[data-ob-tour="codes.list"]') &&
      !!f.doc.querySelector('[data-ob-tour="help.tour"]'),
  );
  (f.doc.getElementById("tourBtn") as HTMLElement)!.dispatchEvent(new f.win.Event("click", { bubbles: true }));
  await sleep(50);
  check("replay button offers the tour", offered.includes("totp-vault-tour"), JSON.stringify(offered));
  const cb = simulated["totp-demo-card"];
  check("simulate callback registered", typeof cb === "function");
  if (typeof cb === "function") {
    const signal = () => ({ aborted: false, addEventListener: () => {} }) as unknown as AbortSignal;
    // empty vault: the demo card REPLACES the empty state, cleanup restores it exactly
    const before = f.doc.getElementById("list")!.innerHTML;
    const cleanup = cb({ signal: signal() }) as () => void;
    const demo = f.doc.querySelector('[data-demo="1"]');
    check("demo card injected on empty vault", !!demo && !!f.doc.querySelector('[data-ob-tour="card.copy"]'));
    check("demo card is fictional (no secret, static example code)", !!(demo?.textContent || "").includes("123 456") && !(demo?.textContent || "").includes("JBSWY"));
    cleanup();
    check("cleanup restores the empty state exactly", f.doc.getElementById("list")!.innerHTML === before);
    // populated vault: the demo is APPENDED next to real cards, cleanup removes only the demo
    await api("/api/import/uri", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uri: `otpauth://totp/Tour:demo?secret=${SECRET}&issuer=Tour` }) });
    let realCards = 0;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      realCards = f.doc.querySelectorAll('#list .card:not([data-demo="1"])').length;
      if (realCards >= 1) break;
    }
    check("real card rendered before demo injection", realCards >= 1, String(realCards));
    const before2 = f.doc.getElementById("list")!.innerHTML;
    const cleanup2 = cb({ signal: signal() }) as () => void;
    check("demo appended next to real cards (exactly one demo)", f.doc.querySelectorAll('#list .card[data-demo="1"]').length === 1);
    cleanup2();
    check("cleanup removes only the demo card", f.doc.getElementById("list")!.innerHTML === before2);
    await api(`/api/accounts/${(await api("/api/state")).accounts[0].id}`, { method: "DELETE" });
  }
}

// ---------- case 18: auth fail-closed (marketplace review v0.4.0 findings) ----------
{
  // scratch server with NO token configured — same scratch tree, port outside
  // the plugin range (4740-4759); killed on exit and in the finally below.
  const PORT2 = 4794;
  const srv2 = Bun.spawn(["bun", "run", new URL("../src/server/server.ts", import.meta.url).pathname], {
    env: {
      ...process.env,
      OPEN_BOT_PAGE_PORT: String(PORT2),
      OPEN_BOT_PAGE_TOKEN: "",
      TOTP_VAULT_DATA_DIR: `${SANDBOX}/data2`,
      TOTP_VAULT_CONFIG: `${SANDBOX}/config2.json`,
    },
    stdout: "ignore",
    stderr: "pipe",
  });
  process.on("exit", () => srv2.kill());
  try {
    const BASE2 = `http://127.0.0.1:${PORT2}`;
    const deadline = Date.now() + 15_000;
    for (;;) {
      try { if ((await fetch(`${BASE2}/healthz`)).ok) break; } catch {}
      if (Date.now() > deadline) { console.error("fail-closed scratch server did not come up"); break; }
      await sleep(300);
    }
    check("healthz stays open on a tokenless server", (await fetch(`${BASE2}/healthz`)).ok);
    check("unset token → fail closed (403)", (await fetch(`${BASE2}/api/state`)).status === 403);
    check("fixed dev-preview credential rejected", (await fetch(`${BASE2}/api/state`, { headers: { "x-open-bot-page-token": "dev-preview" } })).status === 403);
    check("missing header rejected even from loopback", (await fetch(`${BASE2}/api/state`)).status === 403);
    check("wrong token on the real server rejected", (await fetch(`${BASE}/api/state`, { headers: { "x-open-bot-page-token": "wrong-token" } })).status === 403);
    check("exact token still authorizes", (await fetch(`${BASE}/api/state`, { headers: { "x-open-bot-page-token": "uitest-token" } })).ok);
  } finally {
    srv2.kill();
  }
}

// ---------- cleanup after ----------
{
  const s = await api("/api/state");
  for (const a of s.accounts ?? []) await api(`/api/accounts/${a.id}`, { method: "DELETE" });
  const fin = await api("/api/state");
  check("post-run cleanup", (fin.accounts ?? []).length === 0);
}

console.log(`\n${passed} passed, ${failed} failed${fails.length ? ": " + fails.join(" | ") : ""}`);
process.exit(failed ? 1 : 0);
