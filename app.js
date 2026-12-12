const DB_NAME = "dawami-attendance";
const DB_VERSION = 1;
const PIN_ROUNDS = 120000;
const MAX_STAFF_PIN_LENGTH = 8;
const NUMBER_LOCALE = "en-US";
const ARABIC_TEXT_LOCALE = "ar-IQ-u-nu-latn";
const BACKUP_FORMAT = "DAWAMI-DB";
const BACKUP_VERSION = 1;
const BACKUP_KDF_ITERATIONS = 310000;
const BACKUP_CHUNK_BYTES = 192 * 1024;
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const ACTIVATION_PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEM++rsjpTaJTiJnIHeDIJuAHNwDSY2qdm74W5USZAuteP/FuUdcA9Y0x35BC69z2weVZxonumin171E18bOu7MQ==";

const elements = {
  clock: document.querySelector("#clock"),
  today: document.querySelector("#today"),
  connection: document.querySelector(".connection"),
  connectionText: document.querySelector("#connectionText"),
  pinDisplay: document.querySelector("#pinDisplay"),
  keypad: document.querySelector("#keypad"),
  feedback: document.querySelector("#feedback"),
  confirmation: document.querySelector("#staffConfirmation"),
  staffName: document.querySelector("#staffName"),
  staffStatus: document.querySelector("#staffStatus"),
  photoPreview: document.querySelector("#photoPreview"),
  recordButton: document.querySelector("#recordButton"),
  cameraDialog: document.querySelector("#cameraDialog"),
  cameraVideo: document.querySelector("#cameraVideo"),
  cameraError: document.querySelector("#cameraError"),
  capturePhotoButton: document.querySelector("#capturePhotoButton"),
  photoDialog: document.querySelector("#photoDialog"),
  photoTitle: document.querySelector("#photoTitle"),
  attendancePhoto: document.querySelector("#attendancePhoto"),
  successDialog: document.querySelector("#successDialog"),
  successMessage: document.querySelector("#successMessage"),
  closeSuccessButton: document.querySelector("#closeSuccessButton"),
  activationDialog: document.querySelector("#activationDialog"),
  activationForm: document.querySelector("#activationForm"),
  activationError: document.querySelector("#activationError"),
  setupDialog: document.querySelector("#setupDialog"),
  setupForm: document.querySelector("#setupForm"),
  setupError: document.querySelector("#setupError"),
  adminDialog: document.querySelector("#adminDialog"),
  adminUnlockForm: document.querySelector("#adminUnlockForm"),
  adminError: document.querySelector("#adminError"),
  adminGate: document.querySelector("#adminUnlockForm"),
  adminPanel: document.querySelector("#adminPanel"),
  addStaffForm: document.querySelector("#addStaffForm"),
  staffFormError: document.querySelector("#staffFormError"),
  staffList: document.querySelector("#staffList"),
  staffCount: document.querySelector("#staffCount"),
  reportFrom: document.querySelector("#reportFrom"),
  reportTo: document.querySelector("#reportTo"),
  reportEmployee: document.querySelector("#reportEmployee"),
  reportSummary: document.querySelector("#reportSummary"),
  reportRows: document.querySelector("#reportRows"),
  payrollRows: document.querySelector("#payrollRows"),
  editDialog: document.querySelector("#editDialog"),
  editForm: document.querySelector("#editStaffForm"),
  editError: document.querySelector("#editError"),
  deleteDialog: document.querySelector("#deleteStaffDialog"),
  deleteForm: document.querySelector("#deleteStaffForm"),
  deleteMessage: document.querySelector("#deleteStaffMessage"),
  deleteError: document.querySelector("#deleteStaffError"),
  appearanceForm: document.querySelector("#appearanceForm"),
  appearanceError: document.querySelector("#appearanceError"),
  themeColor: document.querySelector("#themeColor"),
  businessLogoFile: document.querySelector("#businessLogoFile"),
  businessLogoPreview: document.querySelector("#businessLogoPreview"),
  changeAdminPinForm: document.querySelector("#changeAdminPinForm"),
  changeAdminPinError: document.querySelector("#changeAdminPinError"),
  backupForm: document.querySelector("#backupForm"),
  backupError: document.querySelector("#backupError"),
  restoreForm: document.querySelector("#restoreForm"),
  restoreError: document.querySelector("#restoreError")
};

let database;
let enteredPin = "";
let selectedStaff = null;
let cameraStream = null;
let capturedPhoto = null;
let photoPreviewUrl = null;
let attendancePhotoUrl = null;
let failedAttempts = 0;
let lockUntil = 0;
let busy = false;
let businessLogoUrl = null;
let businessLogoPreviewUrl = null;
let selectedBusinessLogo = null;
let pendingBackupBytes = null;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const staff = db.createObjectStore("staff", { keyPath: "id", autoIncrement: true });
      staff.createIndex("active", "active");
      const events = db.createObjectStore("events", { keyPath: "id", autoIncrement: true });
      events.createIndex("staffId", "staffId");
      events.createIndex("timestamp", "timestamp");
      db.createObjectStore("settings", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذّر فتح قاعدة البيانات على هذا الجهاز."));
    request.onblocked = () => reject(new Error("أغلق النسخ الأخرى من التطبيق ثم أعد المحاولة."));
  });
}

function storeRequest(storeName, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const request = action(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذّر حفظ البيانات."));
    transaction.onabort = () => reject(transaction.error || new Error("تم إلغاء حفظ البيانات."));
  });
}

function getSetting(key) {
  return storeRequest("settings", "readonly", store => store.get(key));
}

function getAll(storeName) {
  return storeRequest(storeName, "readonly", store => store.getAll());
}

function saveRecord(storeName, record) {
  return storeRequest(storeName, "readwrite", store => store.put(record));
}

function addRecord(storeName, record) {
  return storeRequest(storeName, "readwrite", store => store.add(record));
}

function deleteRecord(storeName, key) {
  return storeRequest(storeName, "readwrite", store => store.delete(key));
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && localDateKey(date) === value;
}

function localDateFromTimestamp(timestamp) {
  return localDateKey(new Date(timestamp));
}

function formatTime(timestamp) {
  return new Intl.DateTimeFormat(ARABIC_TEXT_LOCALE, { hour: "2-digit", minute: "2-digit" }).format(new Date(timestamp));
}

function formatHours(milliseconds) {
  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${new Intl.NumberFormat(NUMBER_LOCALE).format(hours)} س ${new Intl.NumberFormat(NUMBER_LOCALE).format(minutes)} د`;
}

function formatDate(date) {
  return new Intl.DateTimeFormat(ARABIC_TEXT_LOCALE, { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(date);
}

function updateClock() {
  const now = new Date();
  elements.clock.textContent = new Intl.DateTimeFormat(ARABIC_TEXT_LOCALE, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
  elements.today.textContent = formatDate(now);
}

function applyThemeColor(color) {
  if (!/^#[\da-f]{6}$/i.test(color)) return;
  const [red, green, blue] = color.slice(1).match(/.{2}/g).map(channel => Number.parseInt(channel, 16));
  const luminance = [red, green, blue].map(channel => {
    const linear = channel / 255;
    return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const darkColor = [red, green, blue].map(channel => Math.round(channel * 0.7));
  const softColor = [red, green, blue].map(channel => Math.round(255 - (255 - channel) * 0.12));
  const root = document.documentElement;
  root.style.setProperty("--green", color);
  root.style.setProperty("--green-dark", `rgb(${darkColor.join(", ")})`);
  root.style.setProperty("--green-soft", `rgb(${softColor.join(", ")})`);
  root.style.setProperty("--on-green", luminance > 0.2 ? "#1d2b24" : "#fff");
  root.style.setProperty("--on-green-muted", luminance > 0.2 ? "#1d2b24" : "#e1ece5");
  document.querySelector('meta[name="theme-color"]').content = color;
  elements.themeColor.value = color;
}

function renderBusinessLogo(blob = null) {
  if (businessLogoUrl) URL.revokeObjectURL(businessLogoUrl);
  businessLogoUrl = blob instanceof Blob ? URL.createObjectURL(blob) : null;
  const source = businessLogoUrl || "icon-192.png";
  document.querySelector(".brand-mark").src = source;
  const favicon = document.querySelector('link[rel="icon"]');
  favicon.href = source;
  if (businessLogoUrl) {
    elements.businessLogoPreview.src = source;
    elements.businessLogoPreview.hidden = false;
  } else {
    elements.businessLogoPreview.removeAttribute("src");
    elements.businessLogoPreview.hidden = true;
  }
}

async function applyAppearanceSettings() {
  const [theme, logo] = await Promise.all([getSetting("themeColor"), getSetting("businessLogo")]);
  applyThemeColor(theme?.value || "#164f3c");
  renderBusinessLogo(logo?.blob || null);
}

function updateConnectionStatus() {
  const packagedOffline = location.hostname === "appassets.androidplatform.net";
  const online = !packagedOffline && navigator.onLine;
  elements.connection.classList.toggle("is-offline", !online);
  elements.connectionText.textContent = packagedOffline || !online ? "يعمل دون اتصال" : "الجهاز متصل";
}

function toBase64(bytes) {
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let offset = 0; offset < data.length; offset += 0x8000) {
    binary += String.fromCharCode(...data.subarray(offset, Math.min(offset + 0x8000, data.length)));
  }
  return btoa(binary);
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

function fromBase64Url(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return fromBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
}

async function verifyActivationCode(code) {
  const parts = code.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "DW1" || !/^[A-Za-z0-9_-]{16}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{86}$/.test(parts[2])) {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "spki",
    fromBase64(ACTIVATION_PUBLIC_KEY),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"]
  );
  const signature = fromBase64Url(parts[2]);
  return signature.length === 64 && crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    signature,
    new TextEncoder().encode(`DAWAMI1:${parts[1]}`)
  );
}

async function hashPin(pin, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: PIN_ROUNDS, hash: "SHA-256" }, keyMaterial, 256);
  return { salt: toBase64(salt), hash: toBase64(bits) };
}

async function matchesPin(pin, record) {
  const result = await hashPin(pin, fromBase64(record.salt));
  const left = fromBase64(result.hash);
  const right = fromBase64(record.hash);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function showSuccess(message) {
  if (!message) return;
  elements.successMessage.textContent = message;
  if (!elements.successDialog.open) elements.successDialog.showModal();
  elements.closeSuccessButton.focus();
}

function setFeedback(message, type = "") {
  elements.feedback.textContent = message;
  elements.feedback.className = `feedback ${type}`.trim();
  if (type === "success") showSuccess(message);
}

function resetCheckin() {
  stopCameraStream();
  clearCapturedPhoto();
  enteredPin = "";
  selectedStaff = null;
  elements.confirmation.hidden = true;
  elements.pinDisplay.innerHTML = '<span class="pin-placeholder">••••</span>';
}

function stopCameraStream() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }
  elements.cameraVideo.srcObject = null;
  elements.capturePhotoButton.disabled = true;
}

function clearCapturedPhoto() {
  capturedPhoto = null;
  elements.photoPreview.hidden = true;
  elements.photoPreview.removeAttribute("src");
  if (photoPreviewUrl) {
    URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl = null;
  }
}

function cameraErrorMessage(error) {
  if (error.name === "NotAllowedError" || error.name === "SecurityError") {
    return "يلزم السماح للتطبيق باستخدام الكاميرا لالتقاط صورة الحضور.";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return "لم يتم العثور على كاميرا في هذا الجهاز.";
  }
  return "تعذّر تشغيل الكاميرا. تحقق من إذن الكاميرا ثم حاول مرة أخرى.";
}

async function startCameraCapture() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("الكاميرا غير متاحة. افتح التطبيق على جهاز يدعم الكاميرا.");
  }
  elements.cameraError.textContent = "";
  elements.capturePhotoButton.disabled = true;
  elements.cameraDialog.showModal();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user" }
    });
    if (!elements.cameraDialog.open) {
      stopCameraStream();
      return;
    }
    elements.cameraVideo.srcObject = cameraStream;
    await elements.cameraVideo.play();
    if (elements.cameraVideo.videoWidth > 0) elements.capturePhotoButton.disabled = false;
  } catch (error) {
    stopCameraStream();
    if (elements.cameraDialog.open) elements.cameraDialog.close();
    throw new Error(cameraErrorMessage(error));
  }
}

async function captureSelfie() {
  const video = elements.cameraVideo;
  if (!cameraStream || video.videoWidth === 0 || video.videoHeight === 0) {
    elements.cameraError.textContent = "انتظر حتى تظهر صورة الكاميرا ثم حاول مرة أخرى.";
    return;
  }

  elements.capturePhotoButton.disabled = true;
  try {
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذّر تجهيز صورة الكاميرا.");
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    capturedPhoto = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("تعذّر حفظ الصورة.")), "image/jpeg", 0.72);
    });
    if (capturedPhoto.size === 0 || capturedPhoto.size > 2_000_000) {
      throw new Error("تعذّر تجهيز الصورة بالحجم المطلوب. حاول مرة أخرى.");
    }
    photoPreviewUrl = URL.createObjectURL(capturedPhoto);
    elements.photoPreview.src = photoPreviewUrl;
    elements.photoPreview.hidden = false;
    stopCameraStream();
    elements.cameraDialog.close();
    elements.confirmation.hidden = false;
    elements.confirmation.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    capturedPhoto = null;
    elements.cameraError.textContent = error.message || "تعذّر حفظ الصورة.";
    elements.capturePhotoButton.disabled = false;
  }
}

function renderPinDisplay() {
  const dots = "●".repeat(enteredPin.length);
  elements.pinDisplay.textContent = dots || "••••";
}

async function lookupStaffByPin(pin) {
  const staff = await getAll("staff");
  for (const person of staff) {
    if (person.active && await matchesPin(pin, person)) return person;
  }
  return null;
}

async function getStaffEvents(staffId) {
  return storeRequest("events", "readonly", store => store.index("staffId").getAll(staffId));
}

function lastEvent(events) {
  return events.reduce((latest, event) => !latest || event.timestamp > latest.timestamp ? event : latest, null);
}

async function checkEnteredPin() {
  if (busy) return;
  if (Date.now() < lockUntil) {
    const seconds = Math.ceil((lockUntil - Date.now()) / 1000);
    setFeedback(`انتظر ${new Intl.NumberFormat(NUMBER_LOCALE).format(seconds)} ثانية ثم أعد المحاولة.`);
    return;
  }
  if (enteredPin.length < 4) {
    setFeedback("أدخل رمز الموظف المكوّن من 4 أرقام على الأقل.");
    return;
  }

  busy = true;
  setFeedback("");
  try {
    const staff = await lookupStaffByPin(enteredPin);
    resetCheckin();
    if (!staff) {
      failedAttempts += 1;
      if (failedAttempts >= 5) {
        lockUntil = Date.now() + 30000;
        failedAttempts = 0;
        setFeedback("رمز غير صحيح. تم إيقاف المحاولات لمدة 30 ثانية.");
      } else {
        setFeedback("الرمز غير صحيح أو الموظف غير مفعّل.");
      }
      return;
    }

    failedAttempts = 0;
    selectedStaff = staff;
    enteredPin = "";
    renderPinDisplay();
    const events = await getStaffEvents(staff.id);
    const isCheckedIn = lastEvent(events)?.type === "in";
    elements.staffName.textContent = staff.name;
    elements.staffStatus.textContent = isCheckedIn ? "أنت مسجّل حضوراً حالياً." : "لم تسجّل حضورك بعد.";
    elements.recordButton.textContent = isCheckedIn ? "تسجيل الانصراف" : "تسجيل الحضور";
    elements.recordButton.dataset.type = isCheckedIn ? "out" : "in";
    await startCameraCapture();
  } catch (error) {
    resetCheckin();
    setFeedback(error.message || "تعذّر التحقق من الرمز.");
  } finally {
    busy = false;
  }
}

async function recordAttendance() {
  if (!selectedStaff || !capturedPhoto || busy) return;
  busy = true;
  elements.recordButton.disabled = true;
  try {
    const events = await getStaffEvents(selectedStaff.id);
    const type = lastEvent(events)?.type === "in" ? "out" : "in";
    await addRecord("events", { staffId: selectedStaff.id, type, timestamp: Date.now(), photo: capturedPhoto });
    const name = selectedStaff.name;
    const label = type === "in" ? "الحضور" : "الانصراف";
    resetCheckin();
    setFeedback(`تم تسجيل ${label} ${name} بنجاح.`, "success");
  } catch (error) {
    setFeedback(error.message || "تعذّر حفظ حركة الحضور.");
  } finally {
    busy = false;
    elements.recordButton.disabled = false;
  }
}

async function setupAdmin(event) {
  event.preventDefault();
  const data = new FormData(elements.setupForm);
  const pin = String(data.get("adminPin") || "");
  const confirmPin = String(data.get("confirmPin") || "");
  if (pin.length < 6 || pin.length > 8 || !/^\d+$/.test(pin)) {
    elements.setupError.textContent = "رمز الإدارة يجب أن يتكون من 6 إلى 8 أرقام.";
    return;
  }
  if (pin !== confirmPin) {
    elements.setupError.textContent = "الرمزان غير متطابقين.";
    return;
  }
  try {
    const credentials = await hashPin(pin);
    await saveRecord("settings", { key: "adminPin", ...credentials, createdAt: Date.now() });
    elements.setupDialog.close();
    elements.setupForm.reset();
    showSuccess("تم إنشاء رمز الإدارة بنجاح.");
  } catch (error) {
    elements.setupError.textContent = error.message || "تعذّر حفظ رمز الإدارة.";
  }
}

async function activateApp(event) {
  event.preventDefault();
  elements.activationError.textContent = "";
  const submitButton = elements.activationForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const serial = String(new FormData(elements.activationForm).get("serial") || "").trim();
    if (!await verifyActivationCode(serial)) {
      elements.activationError.textContent = "رقم التسلسل غير صالح. تحقق من الرمز ثم حاول مرة أخرى.";
      return;
    }
    await saveRecord("settings", { key: "activationCode", code: serial, activatedAt: Date.now() });
    elements.activationDialog.close();
    elements.activationForm.reset();
    if (!await getSetting("adminPin")) {
      elements.setupDialog.showModal();
    } else {
      showSuccess("تم تفعيل التطبيق بنجاح.");
    }
  } catch (error) {
    elements.activationError.textContent = error.message || "تعذّر التحقق من رقم التسلسل.";
  } finally {
    submitButton.disabled = false;
  }
}

function activateAdminSection(sectionName) {
  const pages = [...document.querySelectorAll("[data-admin-page]")];
  if (!pages.some(page => page.dataset.adminPage === sectionName)) return;

  for (const page of pages) {
    page.hidden = page.dataset.adminPage !== sectionName;
  }
  for (const button of document.querySelectorAll("[data-admin-section]")) {
    if (button.dataset.adminSection === sectionName) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  }
}

async function unlockAdmin(event) {
  event.preventDefault();
  elements.adminError.textContent = "";
  const pin = String(new FormData(elements.adminUnlockForm).get("adminPin") || "");
  try {
    const credentials = await getSetting("adminPin");
    if (!credentials || !await matchesPin(pin, credentials)) {
      elements.adminError.textContent = "رمز الإدارة غير صحيح.";
      elements.adminUnlockForm.reset();
      return;
    }
    elements.adminGate.hidden = true;
    elements.adminPanel.hidden = false;
    activateAdminSection("employees");
    elements.adminUnlockForm.reset();
    await Promise.all([renderStaff(), renderReport()]);
  } catch (error) {
    elements.adminError.textContent = error.message || "تعذّر فتح لوحة الإدارة.";
  }
}

async function isPinInUse(pin, exceptStaffId = null) {
  const staff = await getAll("staff");
  for (const person of staff) {
    if (person.id !== exceptStaffId && await matchesPin(pin, person)) return true;
  }
  return false;
}

async function addStaff(event) {
  event.preventDefault();
  elements.staffFormError.textContent = "";
  const data = new FormData(elements.addStaffForm);
  const name = String(data.get("name") || "").trim();
  const pin = String(data.get("pin") || "");
  const shiftStart = String(data.get("shiftStart") || "");
  const shiftEnd = String(data.get("shiftEnd") || "");
  const startDate = String(data.get("startDate") || "");
  const hourlyRate = Number(data.get("hourlyRate"));
  if (!name) {
    elements.staffFormError.textContent = "أدخل اسم الموظف.";
    return;
  }
  if (!isValidShift(shiftStart, shiftEnd)) {
    elements.staffFormError.textContent = "أدخل وقت بداية ونهاية صحيحين، ولا تجعل الوقتين متطابقين.";
    return;
  }
  if (!isValidDateKey(startDate)) {
    elements.staffFormError.textContent = "أدخل تاريخ بدء عمل صحيحاً.";
    return;
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
    elements.staffFormError.textContent = "أدخل أجراً صحيحاً أكبر من صفر لكل ساعة.";
    return;
  }
  if (!/^\d{4,8}$/.test(pin)) {
    elements.staffFormError.textContent = "رمز الموظف يجب أن يتكون من 4 إلى 8 أرقام.";
    return;
  }
  try {
    if (await isPinInUse(pin)) {
      elements.staffFormError.textContent = "هذا الرمز مستخدم لموظف آخر. اختر رمزاً مختلفاً.";
      return;
    }
    const credentials = await hashPin(pin);
    await addRecord("staff", { name, active: true, shiftStart, shiftEnd, startDate, hourlyRate, ...credentials, createdAt: Date.now() });
    elements.addStaffForm.reset();
    await Promise.all([renderStaff(), renderReport()]);
    showSuccess(`تمت إضافة الموظف ${name} بنجاح.`);
  } catch (error) {
    elements.staffFormError.textContent = error.message || "تعذّرت إضافة الموظف.";
  }
}

function makeButton(label, className, action, staffId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.dataset.action = action;
  button.dataset.staffId = String(staffId);
  return button;
}

function renderEmployeeFilter(staff) {
  const selectedId = elements.reportEmployee.value;
  const options = [new Option("كل الموظفين", "")];
  for (const person of staff) {
    const state = person.deleted ? " (محذوف)" : person.active ? "" : " (موقوف)";
    const option = new Option(`${person.name}${state}`, String(person.id));
    options.push(option);
  }
  elements.reportEmployee.replaceChildren(...options);
  if (staff.some(person => String(person.id) === selectedId)) {
    elements.reportEmployee.value = selectedId;
  }
}

function mergeHistoricalStaff(staff, events) {
  const peopleById = new Map(staff.map(person => [person.id, person]));
  for (const event of events) {
    if (peopleById.has(event.staffId)) continue;
    const snapshot = event.staffSnapshot || {};
    peopleById.set(event.staffId, {
      id: event.staffId,
      name: snapshot.name || event.staffNameSnapshot || "موظف سابق",
      active: false,
      deleted: true,
      shiftStart: snapshot.shiftStart || event.shiftStartSnapshot || "",
      shiftEnd: snapshot.shiftEnd || event.shiftEndSnapshot || "",
      startDate: snapshot.startDate || event.startDateSnapshot || "",
      hourlyRate: snapshot.hourlyRate ?? event.hourlyRateSnapshot ?? null
    });
  }
  return [...peopleById.values()];
}

async function renderStaff() {
  const [storedStaff, events] = await Promise.all([getAll("staff"), getAll("events")]);
  const staff = storedStaff.sort((a, b) => a.name.localeCompare(b.name, "ar"));
  renderEmployeeFilter(mergeHistoricalStaff(staff, events));
  elements.staffCount.textContent = new Intl.NumberFormat(NUMBER_LOCALE).format(staff.filter(person => person.active).length);
  elements.staffList.replaceChildren();

  if (staff.length === 0) {
    const message = document.createElement("p");
    message.className = "form-hint";
    message.textContent = "لم تتم إضافة موظفين بعد.";
    elements.staffList.append(message);
    return;
  }

  for (const person of staff) {
    const row = document.createElement("div");
    row.className = "staff-row";
    const info = document.createElement("div");
    info.className = "staff-row-info";
    const name = document.createElement("strong");
    name.textContent = person.name;
    const state = document.createElement("small");
    const shift = person.shiftStart && person.shiftEnd ? formatShift(person) : "لم تحدد المناوبة";
    state.textContent = `${person.active ? "موظف مفعّل" : "موظف موقوف"} · ${shift}`;
    info.append(name, state);

    const actions = document.createElement("div");
    actions.className = "staff-row-actions";
    actions.append(
      makeButton("تعديل", "small-button", "edit", person.id),
      makeButton(person.active ? "إيقاف" : "تفعيل", `small-button ${person.active ? "is-disabled" : ""}`, "toggle", person.id),
      makeButton("حذف", "small-button danger-text", "delete", person.id)
    );
    row.append(info, actions);
    elements.staffList.append(row);
  }
}

function shiftMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function isValidShift(start, end) {
  const startMinutes = shiftMinutes(start);
  const endMinutes = shiftMinutes(end);
  return startMinutes !== null && endMinutes !== null && startMinutes !== endMinutes;
}

function formatShift(person) {
  if (!isValidShift(person.shiftStart, person.shiftEnd)) return "لم تحدد المناوبة";
  const overnight = shiftMinutes(person.shiftEnd) < shiftMinutes(person.shiftStart);
  return `${person.shiftStart}–${person.shiftEnd}${overnight ? " (+1)" : ""}`;
}

function shiftStartDate(timestamp, person) {
  const date = new Date(timestamp);
  const timeOfDay = date.getHours() * 60 + date.getMinutes();
  const startMinutes = shiftMinutes(person.shiftStart);
  const endMinutes = shiftMinutes(person.shiftEnd);
  if (endMinutes < startMinutes && timeOfDay < endMinutes) date.setDate(date.getDate() - 1);
  date.setHours(0, 0, 0, 0);
  date.setHours(Math.floor(startMinutes / 60), startMinutes % 60);
  return date;
}

function calculateHoursForRange(events, staffId, fromDate, toDate, employmentStartDate = "") {
  let rangeStart = new Date(`${fromDate}T00:00:00`).getTime();
  const rangeEndDate = new Date(`${toDate}T00:00:00`);
  rangeEndDate.setDate(rangeEndDate.getDate() + 1);
  const rangeEnd = rangeEndDate.getTime();
  if (employmentStartDate) {
    rangeStart = Math.max(rangeStart, new Date(`${employmentStartDate}T00:00:00`).getTime());
  }
  const employmentStart = employmentStartDate ? new Date(`${employmentStartDate}T00:00:00`).getTime() : 0;
  const staffEvents = events.filter(event => event.staffId === staffId && event.timestamp >= employmentStart)
    .sort((a, b) => a.timestamp - b.timestamp);
  let startedAt = null;
  let total = 0;
  for (const event of staffEvents) {
    if (event.type === "in") {
      if (startedAt === null) startedAt = event.timestamp;
    } else if (startedAt !== null) {
      total += Math.max(0, Math.min(event.timestamp, rangeEnd) - Math.max(startedAt, rangeStart));
      startedAt = null;
    }
  }
  if (startedAt !== null) {
    total += Math.max(0, Math.min(Date.now(), rangeEnd) - Math.max(startedAt, rangeStart));
  }
  return total;
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "IQD",
    maximumFractionDigits: 0
  }).format(amount);
}

function calculateSalary(person, milliseconds) {
  const hourlyRate = Number(person.hourlyRate);
  return Number.isFinite(hourlyRate) && hourlyRate > 0
    ? (milliseconds / 3600000) * hourlyRate
    : null;
}

function buildShiftAnalysis(events, staffById) {
  const eventsByStaff = new Map();
  for (const event of events) {
    if (!eventsByStaff.has(event.staffId)) eventsByStaff.set(event.staffId, []);
    eventsByStaff.get(event.staffId).push(event);
  }

  const analysis = new Map();
  for (const [staffId, staffEvents] of eventsByStaff) {
    const person = staffById.get(staffId);
    if (!person) continue;
    const hasShift = isValidShift(person.shiftStart, person.shiftEnd);
    const startMinutes = hasShift ? shiftMinutes(person.shiftStart) : null;
    const endMinutes = hasShift ? shiftMinutes(person.shiftEnd) : null;
    const overnight = hasShift && endMinutes < startMinutes;
    let activeShiftStart = null;

    for (const event of staffEvents.sort((a, b) => a.timestamp - b.timestamp)) {
      const details = {
        schedule: hasShift ? formatShift(person) : "لم تحدد المناوبة",
        variance: hasShift ? "في الموعد" : "—",
        lateMinutes: null,
        earlyMinutes: null
      };
      if (event.type === "in") {
        activeShiftStart = event;
        if (hasShift) {
          const expectedStart = shiftStartDate(event.timestamp, person).getTime();
          const lateMilliseconds = event.timestamp - expectedStart;
          details.lateMinutes = Math.max(0, Math.ceil(lateMilliseconds / 60000));
          if (details.lateMinutes > 0) {
            details.variance = `متأخر ${new Intl.NumberFormat(NUMBER_LOCALE).format(details.lateMinutes)} د`;
          }
        }
      } else if (activeShiftStart) {
        if (hasShift) {
          const expectedEnd = shiftStartDate(activeShiftStart.timestamp, person);
          if (overnight) expectedEnd.setDate(expectedEnd.getDate() + 1);
          expectedEnd.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
          const earlyMilliseconds = expectedEnd.getTime() - event.timestamp;
          details.earlyMinutes = Math.max(0, Math.ceil(earlyMilliseconds / 60000));
          if (details.earlyMinutes > 0) {
            details.variance = `مغادرة مبكرة ${new Intl.NumberFormat(NUMBER_LOCALE).format(details.earlyMinutes)} د`;
          }
        }
        activeShiftStart = null;
      } else if (event.type === "out") {
        details.variance = hasShift ? "لا يوجد حضور مطابق" : "—";
      }
      analysis.set(event.id, details);
    }
  }
  return analysis;
}

function eventDateTime(timestamp) {
  return new Intl.DateTimeFormat(ARABIC_TEXT_LOCALE, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}

function setReportError(message) {
  elements.reportSummary.textContent = message;
  elements.reportSummary.classList.add("export-error");
}

function updateExportButtonState() {
  const hasEmployee = elements.reportEmployee.value !== "";
  document.querySelector("#exportSelectedButton").disabled = !hasEmployee;
}

function filterEventsForReport(events, fromDate, toDate, employeeId, staffById) {
  return events.filter(event => {
    const date = localDateFromTimestamp(event.timestamp);
    const person = staffById.get(event.staffId);
    return date >= fromDate
      && date <= toDate
      && (!person?.startDate || date >= person.startDate)
      && (employeeId === "" || event.staffId === Number(employeeId));
  });
}

async function renderReport() {
  const today = localDateKey(new Date());
  if (!elements.reportFrom.value) elements.reportFrom.value = today;
  if (!elements.reportTo.value) elements.reportTo.value = today;
  const fromDate = elements.reportFrom.value;
  const toDate = elements.reportTo.value;
  const [storedStaff, events] = await Promise.all([getAll("staff"), getAll("events")]);
  const staff = mergeHistoricalStaff(storedStaff, events);
  renderEmployeeFilter(staff);
  updateExportButtonState();
  elements.reportRows.replaceChildren();
  elements.payrollRows.replaceChildren();

  if (fromDate > toDate) {
    setReportError("تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية.");
    return;
  }

  const employeeId = elements.reportEmployee.value;
  const staffById = new Map(staff.map(person => [person.id, person]));
  const rangeEvents = filterEventsForReport(events, fromDate, toDate, employeeId, staffById)
    .sort((a, b) => b.timestamp - a.timestamp);
  const selectedStaff = staff.filter(person => employeeId === "" || person.id === Number(employeeId));
  const totals = selectedStaff.map(person => ({
    person,
    total: calculateHoursForRange(events, person.id, fromDate, toDate, person.startDate)
  }));
  const totalMilliseconds = totals.reduce((sum, item) => sum + item.total, 0);
  const staffWithHours = totals.filter(item => item.total > 0).length;
  const payrollTotal = totals.reduce((sum, item) => sum + (calculateSalary(item.person, item.total) || 0), 0);
  const salaryConfiguredCount = totals.filter(item => calculateSalary(item.person, item.total) !== null).length;
  const analysis = buildShiftAnalysis(events, staffById);

  elements.reportSummary.classList.remove("export-error");
  elements.reportSummary.textContent = `إجمالي الساعات: ${formatHours(totalMilliseconds)} · ${new Intl.NumberFormat(NUMBER_LOCALE).format(staffWithHours)} موظف · الراتب التقديري: ${formatCurrency(payrollTotal)} (${new Intl.NumberFormat(NUMBER_LOCALE).format(salaryConfiguredCount)} موظف بأجر محدد) · ${fromDate} إلى ${toDate}`;
  for (const { person, total } of totals) {
    const row = document.createElement("tr");
    const salary = calculateSalary(person, total);
    const values = [
      person.name,
      person.startDate || "—",
      salary === null ? "—" : formatCurrency(Number(person.hourlyRate)),
      formatHours(total),
      salary === null ? "حدد الأجر" : formatCurrency(salary)
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    elements.payrollRows.append(row);
  }
  if (rangeEvents.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.textContent = "لا توجد حركات مسجلة ضمن الفترة المحددة.";
    row.append(cell);
    elements.reportRows.append(row);
    return;
  }

  const hoursByStaff = new Map(totals.map(item => [item.person.id, item.total]));
  for (const event of rangeEvents) {
    const row = document.createElement("tr");
    const person = staffById.get(event.staffId);
    const details = analysis.get(event.id);
    const values = [
      person?.name || "موظف سابق",
      event.type === "in" ? "حضور" : "انصراف",
      eventDateTime(event.timestamp),
      formatHours(hoursByStaff.get(event.staffId) || 0),
      details?.schedule || "لم تحدد المناوبة",
      details?.variance || "—"
    ];
    values.forEach((value, index) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      if (index === 1) cell.className = event.type === "in" ? "event-in" : "event-out";
      row.append(cell);
    });
    const photoCell = document.createElement("td");
    if (event.photo instanceof Blob) {
      const photoButton = document.createElement("button");
      photoButton.type = "button";
      photoButton.className = "small-button";
      photoButton.textContent = "عرض الصورة";
      photoButton.dataset.photoEventId = String(event.id);
      photoCell.append(photoButton);
    } else {
      photoCell.textContent = "—";
    }
    row.append(photoCell);
    elements.reportRows.append(row);
  }
}

async function showAttendancePhoto(eventId) {
  try {
    const event = await storeRequest("events", "readonly", store => store.get(eventId));
    if (!(event?.photo instanceof Blob)) {
      elements.reportSummary.textContent = "لا توجد صورة محفوظة لهذه الحركة.";
      return;
    }
    if (attendancePhotoUrl) URL.revokeObjectURL(attendancePhotoUrl);
    attendancePhotoUrl = URL.createObjectURL(event.photo);
    elements.photoTitle.textContent = event.type === "in" ? "صورة تسجيل الحضور" : "صورة تسجيل الانصراف";
    elements.attendancePhoto.src = attendancePhotoUrl;
    elements.photoDialog.showModal();
  } catch (error) {
    elements.reportSummary.textContent = error.message || "تعذّر فتح صورة الحضور.";
  }
}

function deleteStaffPreservingHistory(person) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(["staff", "events"], "readwrite");
    const staffStore = transaction.objectStore("staff");
    const eventStore = transaction.objectStore("events");
    const eventsRequest = eventStore.index("staffId").getAll(person.id);
    staffStore.delete(person.id);
    eventsRequest.onsuccess = () => {
      for (const attendanceEvent of eventsRequest.result) {
        attendanceEvent.staffSnapshot = {
          name: person.name,
          shiftStart: person.shiftStart || "",
          shiftEnd: person.shiftEnd || "",
          startDate: person.startDate || "",
          hourlyRate: person.hourlyRate ?? null
        };
        eventStore.put(attendanceEvent);
      }
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("تعذّر حذف الموظف مع الاحتفاظ بسجلاته."));
    transaction.onerror = () => reject(transaction.error || new Error("تعذّر حذف الموظف."));
  });
}

async function handleStaffListClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const id = Number(button.dataset.staffId);
  const staff = await getAll("staff");
  const person = staff.find(item => item.id === id);
  if (!person) return;

  if (button.dataset.action === "toggle") {
    person.active = !person.active;
    await saveRecord("staff", person);
    await renderStaff();
    showSuccess(person.active ? `تم تفعيل الموظف ${person.name}.` : `تم إيقاف الموظف ${person.name}.`);
    return;
  }

  if (button.dataset.action === "delete") {
    elements.deleteForm.reset();
    elements.deleteForm.elements.staffId.value = String(person.id);
    elements.deleteMessage.textContent = `سيُحذف ${person.name} من قائمة الموظفين. ستبقى حركات الحضور وصورها محفوظة في التقارير، بعد تأكيد رمز الإدارة.`;
    elements.deleteError.textContent = "";
    elements.deleteDialog.showModal();
    return;
  }

  elements.editForm.elements.staffId.value = String(person.id);
  elements.editForm.elements.name.value = person.name;
  elements.editForm.elements.pin.value = "";
  elements.editForm.elements.shiftStart.value = person.shiftStart || "";
  elements.editForm.elements.shiftEnd.value = person.shiftEnd || "";
  elements.editForm.elements.startDate.value = person.startDate || "";
  elements.editForm.elements.hourlyRate.value = person.hourlyRate || "";
  elements.editError.textContent = "";
  elements.editDialog.showModal();
}

async function confirmDeleteStaff(event) {
  event.preventDefault();
  elements.deleteError.textContent = "";
  const formData = new FormData(elements.deleteForm);
  const staffId = Number(formData.get("staffId"));
  const adminPin = String(formData.get("adminPin") || "");
  try {
    const [credentials, staff] = await Promise.all([getSetting("adminPin"), getAll("staff")]);
    if (!credentials || !await matchesPin(adminPin, credentials)) {
      elements.deleteError.textContent = "رمز الإدارة غير صحيح.";
      elements.deleteForm.elements.adminPin.value = "";
      return;
    }
    const person = staff.find(item => item.id === staffId);
    if (!person) throw new Error("لم يتم العثور على الموظف.");
    await deleteStaffPreservingHistory(person);
    elements.deleteDialog.close();
    await Promise.all([renderStaff(), renderReport()]);
    showSuccess(`تم حذف الموظف ${person.name} مع الاحتفاظ بسجلاته.`);
  } catch (error) {
    elements.deleteError.textContent = error.message || "تعذّر حذف الموظف.";
  }
}

async function editStaff(event) {
  event.preventDefault();
  elements.editError.textContent = "";
  const data = new FormData(elements.editForm);
  const id = Number(data.get("staffId"));
  const name = String(data.get("name") || "").trim();
  const pin = String(data.get("pin") || "");
  const shiftStart = String(data.get("shiftStart") || "");
  const shiftEnd = String(data.get("shiftEnd") || "");
  const startDate = String(data.get("startDate") || "");
  const hourlyRate = Number(data.get("hourlyRate"));
  if (!name) {
    elements.editError.textContent = "أدخل اسم الموظف.";
    return;
  }
  if (!isValidShift(shiftStart, shiftEnd)) {
    elements.editError.textContent = "أدخل وقت بداية ونهاية صحيحين، ولا تجعل الوقتين متطابقين.";
    return;
  }
  if (!isValidDateKey(startDate)) {
    elements.editError.textContent = "أدخل تاريخ بدء عمل صحيحاً.";
    return;
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
    elements.editError.textContent = "أدخل أجراً صحيحاً أكبر من صفر لكل ساعة.";
    return;
  }
  if (pin && !/^\d{4,8}$/.test(pin)) {
    elements.editError.textContent = "رمز الموظف يجب أن يتكون من 4 إلى 8 أرقام.";
    return;
  }
  try {
    const staff = await getAll("staff");
    const person = staff.find(item => item.id === id);
    if (!person) throw new Error("لم يتم العثور على الموظف.");
    if (pin && await isPinInUse(pin, id)) {
      elements.editError.textContent = "هذا الرمز مستخدم لموظف آخر. اختر رمزاً مختلفاً.";
      return;
    }
    person.name = name;
    person.shiftStart = shiftStart;
    person.shiftEnd = shiftEnd;
    person.startDate = startDate;
    person.hourlyRate = hourlyRate;
    if (pin) Object.assign(person, await hashPin(pin));
    await saveRecord("staff", person);
    elements.editDialog.close();
    await Promise.all([renderStaff(), renderReport()]);
    showSuccess(`تم حفظ تعديلات الموظف ${name} بنجاح.`);
  } catch (error) {
    elements.editError.textContent = error.message || "تعذّر حفظ التعديلات.";
  }
}

async function saveAppearance(event) {
  event.preventDefault();
  elements.appearanceError.textContent = "";
  const color = elements.themeColor.value;
  if (!/^#[\da-f]{6}$/i.test(color)) {
    elements.appearanceError.textContent = "اختر لوناً صحيحاً.";
    return;
  }
  const logo = selectedBusinessLogo || elements.businessLogoFile.files[0] || null;
  if (logo && (!["image/png", "image/jpeg", "image/webp"].includes(logo.type) || logo.size > 5_000_000)) {
    elements.appearanceError.textContent = "اختر صورة PNG أو JPG أو WebP بحجم لا يتجاوز 5 ميغابايت.";
    return;
  }
  try {
    await saveRecord("settings", { key: "themeColor", value: color });
    if (logo) await saveRecord("settings", { key: "businessLogo", blob: logo });
    await applyAppearanceSettings();
    selectedBusinessLogo = null;
    if (businessLogoPreviewUrl) URL.revokeObjectURL(businessLogoPreviewUrl);
    businessLogoPreviewUrl = null;
    elements.appearanceError.textContent = "تم حفظ تخصيص التطبيق.";
    showSuccess("تم حفظ المظهر والشعار بنجاح.");
  } catch (error) {
    elements.appearanceError.textContent = error.message || "تعذّر حفظ تخصيص التطبيق.";
  }
}

async function removeBusinessLogo() {
  elements.appearanceError.textContent = "";
  try {
    await deleteRecord("settings", "businessLogo");
    elements.businessLogoFile.value = "";
    selectedBusinessLogo = null;
    if (businessLogoPreviewUrl) URL.revokeObjectURL(businessLogoPreviewUrl);
    businessLogoPreviewUrl = null;
    await applyAppearanceSettings();
    elements.appearanceError.textContent = "تمت إزالة شعار النشاط.";
    showSuccess("تمت إزالة شعار النشاط.");
  } catch (error) {
    elements.appearanceError.textContent = error.message || "تعذّرت إزالة الشعار.";
  }
}

async function changeAdminPin(event) {
  event.preventDefault();
  elements.changeAdminPinError.textContent = "";
  const formData = new FormData(elements.changeAdminPinForm);
  const oldPin = String(formData.get("oldPin") || "");
  const newPin = String(formData.get("newPin") || "");
  const confirmPin = String(formData.get("confirmPin") || "");
  if (!/^\d{6,8}$/.test(newPin)) {
    elements.changeAdminPinError.textContent = "يجب أن يتكون رمز الإدارة الجديد من 6 إلى 8 أرقام.";
    return;
  }
  if (newPin !== confirmPin) {
    elements.changeAdminPinError.textContent = "الرمزان الجديدان غير متطابقين.";
    return;
  }
  try {
    const currentPin = await getSetting("adminPin");
    if (!currentPin || !await matchesPin(oldPin, currentPin)) {
      elements.changeAdminPinError.textContent = "رمز الإدارة الحالي غير صحيح.";
      elements.changeAdminPinForm.elements.oldPin.value = "";
      return;
    }
    const credentials = await hashPin(newPin);
    await saveRecord("settings", { key: "adminPin", ...credentials, changedAt: Date.now() });
    elements.changeAdminPinForm.reset();
    elements.changeAdminPinError.textContent = "تم تغيير رمز الإدارة.";
    showSuccess("تم تغيير رمز الإدارة بنجاح.");
  } catch (error) {
    elements.changeAdminPinError.textContent = error.message || "تعذّر تغيير رمز الإدارة.";
  }
}

async function serializeBackupValue(value) {
  if (value instanceof Blob) {
    return {
      __dawamiBlob: true,
      type: value.type,
      data: toBase64(await value.arrayBuffer())
    };
  }
  if (Array.isArray(value)) return Promise.all(value.map(serializeBackupValue));
  if (value && typeof value === "object") {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [
      key,
      await serializeBackupValue(item)
    ]));
    return Object.fromEntries(entries);
  }
  return value;
}

function restoreBackupValue(value) {
  if (Array.isArray(value)) return value.map(restoreBackupValue);
  if (value && typeof value === "object") {
    if (value.__dawamiBlob === true && typeof value.data === "string" && typeof value.type === "string") {
      return new Blob([fromBase64(value.data)], { type: value.type });
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restoreBackupValue(item)]));
  }
  return value;
}

function bytesToBase64Chunks(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += BACKUP_CHUNK_BYTES) {
    chunks.push(bytes.subarray(offset, Math.min(offset + BACKUP_CHUNK_BYTES, bytes.length)));
  }
  return chunks;
}

async function deriveBackupKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function createEncryptedBackup(password) {
  const [staff, events, settings] = await Promise.all([
    getAll("staff"),
    getAll("events"),
    getAll("settings")
  ]);
  const photoBytes = events.reduce((sum, item) => sum + (item.photo instanceof Blob ? item.photo.size : 0), 0);
  if (photoBytes > 50 * 1024 * 1024) {
    throw new Error("حجم صور الحضور كبير جداً لنسخة احتياطية واحدة. صدّر السجلات أو احذف صوراً غير مطلوبة ثم حاول مرة أخرى.");
  }
  const snapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: Date.now(),
    stores: {
      staff: await Promise.all(staff.map(serializeBackupValue)),
      events: await Promise.all(events.map(serializeBackupValue)),
      settings: await Promise.all(settings.map(serializeBackupValue))
    }
  };
  const plaintext = new TextEncoder().encode(JSON.stringify(snapshot));
  if (plaintext.byteLength > 70 * 1024 * 1024) {
    throw new Error("حجم قاعدة البيانات يتجاوز الحد المسموح للنسخة الاحتياطية.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(password, salt, BACKUP_KDF_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  const envelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf: "PBKDF2-SHA-256",
    iterations: BACKUP_KDF_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext)
  };
  const result = new TextEncoder().encode(JSON.stringify(envelope));
  if (result.byteLength > MAX_BACKUP_BYTES) {
    throw new Error("حجم ملف النسخة الاحتياطية يتجاوز 100 ميغابايت.");
  }
  return result;
}

async function decryptBackup(bytes, password) {
  let envelope;
  try {
    envelope = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("ملف النسخة الاحتياطية غير صالح أو تالف.");
  }
  if (envelope?.format !== BACKUP_FORMAT
      || envelope.version !== BACKUP_VERSION
      || envelope.kdf !== "PBKDF2-SHA-256"
      || !Number.isInteger(envelope.iterations)
      || envelope.iterations < 100000
      || envelope.iterations > 600000
      || typeof envelope.salt !== "string"
      || typeof envelope.iv !== "string"
      || typeof envelope.ciphertext !== "string") {
    throw new Error("تنسيق النسخة الاحتياطية غير مدعوم.");
  }
  let plaintext;
  try {
    const key = await deriveBackupKey(password, fromBase64(envelope.salt), envelope.iterations);
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(envelope.iv) },
      key,
      fromBase64(envelope.ciphertext)
    );
  } catch {
    throw new Error("كلمة مرور النسخة غير صحيحة أو الملف تالف.");
  }
  let snapshot;
  try {
    snapshot = JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error("بيانات النسخة الاحتياطية غير مكتملة.");
  }
  return validateBackupSnapshot(snapshot);
}

async function validateBackupSnapshot(snapshot) {
  const stores = snapshot?.stores;
  if (snapshot?.format !== BACKUP_FORMAT
      || snapshot.version !== BACKUP_VERSION
      || !Array.isArray(stores?.staff)
      || !Array.isArray(stores?.events)
      || !Array.isArray(stores?.settings)) {
    throw new Error("ملف النسخة لا يحتوي قاعدة بيانات دوامي صالحة.");
  }
  const data = {
    staff: stores.staff.map(restoreBackupValue),
    events: stores.events.map(restoreBackupValue),
    settings: stores.settings.map(restoreBackupValue)
  };
  const settingMap = new Map(data.settings.map(item => [item.key, item]));
  const adminPin = settingMap.get("adminPin");
  const activation = settingMap.get("activationCode");
  if (!adminPin?.salt || !adminPin?.hash || !activation?.code || !await verifyActivationCode(activation.code)) {
    throw new Error("النسخة لا تتضمن تفعيل التطبيق أو بيانات إدارة صالحة.");
  }
  const staffIds = new Set();
  for (const person of data.staff) {
    if (!Number.isSafeInteger(person.id) || person.id < 1
        || staffIds.has(person.id)
        || typeof person.name !== "string"
        || typeof person.salt !== "string"
        || typeof person.hash !== "string") {
      throw new Error("بيانات الموظفين في النسخة غير صالحة.");
    }
    staffIds.add(person.id);
  }
  const eventIds = new Set();
  for (const item of data.events) {
    if (!Number.isSafeInteger(item.id) || item.id < 1
        || eventIds.has(item.id)
        || !Number.isSafeInteger(item.staffId)
        || !["in", "out"].includes(item.type)
        || !Number.isFinite(item.timestamp)
        || (item.photo != null && !(item.photo instanceof Blob))) {
      throw new Error("سجلات الحضور في النسخة غير صالحة.");
    }
    eventIds.add(item.id);
  }
  const settingKeys = new Set();
  for (const item of data.settings) {
    if (typeof item.key !== "string" || !item.key || settingKeys.has(item.key)) {
      throw new Error("إعدادات النسخة الاحتياطية غير صالحة.");
    }
    settingKeys.add(item.key);
  }
  return data;
}

function replaceDatabaseContents(data) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(["staff", "events", "settings"], "readwrite");
    for (const storeName of ["staff", "events", "settings"]) {
      const store = transaction.objectStore(storeName);
      store.clear();
      for (const record of data[storeName]) store.put(record);
    }
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("تعذّر استعادة قاعدة البيانات. لم يتم تغيير البيانات الحالية."));
    transaction.onerror = () => reject(transaction.error || new Error("تعذّرت استعادة قاعدة البيانات."));
  });
}

function setBackupStatus(message, isError = false, isRestore = false) {
  const target = isRestore ? elements.restoreError : elements.backupError;
  target.textContent = message;
  target.classList.toggle("is-success", !isError && Boolean(message));
}

function backupFileName() {
  return `dawami-backup-${localDateKey(new Date())}.db`;
}

async function beginBackup(event) {
  event.preventDefault();
  setBackupStatus("");
  const data = new FormData(elements.backupForm);
  const password = String(data.get("password") || "");
  const confirmPassword = String(data.get("confirmPassword") || "");
  if (password.length < 8) {
    setBackupStatus("استخدم كلمة مرور من 8 أحرف على الأقل.", true);
    return;
  }
  if (password !== confirmPassword) {
    setBackupStatus("كلمتا المرور غير متطابقتين.", true);
    return;
  }
  const button = document.querySelector("#createBackupButton");
  button.disabled = true;
  setBackupStatus("جارٍ تجهيز قاعدة البيانات وتشفيرها...");
  try {
    pendingBackupBytes = await createEncryptedBackup(password);
    const chunks = bytesToBase64Chunks(pendingBackupBytes);
    if (window.AndroidOfflineShell?.beginBackupSave) {
      window.AndroidOfflineShell.beginBackupSave(backupFileName(), chunks.length);
      setBackupStatus("اختر Google Drive أو مكاناً آمناً لحفظ الملف.");
      return;
    }
    const url = URL.createObjectURL(new Blob([pendingBackupBytes], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    pendingBackupBytes = null;
    elements.backupForm.reset();
    setBackupStatus("تم إنشاء ملف قاعدة البيانات المشفّر.");
    showSuccess("تم إنشاء ملف النسخة الاحتياطية المشفّر وبدء تنزيله.");
  } catch (error) {
    pendingBackupBytes = null;
    setBackupStatus(error.message || "تعذّر إنشاء النسخة الاحتياطية.", true);
  } finally {
    button.disabled = false;
  }
}

async function restoreEncryptedBackup(bytes, password) {
  const backupData = await decryptBackup(bytes, password);
  await replaceDatabaseContents(backupData);
  elements.backupForm.reset();
  elements.restoreForm.reset();
  elements.changeAdminPinForm.reset();
  elements.appearanceForm.reset();
  elements.backupError.textContent = "";
  elements.restoreError.textContent = "";
  elements.changeAdminPinError.textContent = "";
  elements.appearanceError.textContent = "";
  selectedBusinessLogo = null;
  if (businessLogoPreviewUrl) URL.revokeObjectURL(businessLogoPreviewUrl);
  businessLogoPreviewUrl = null;
  await applyAppearanceSettings();
  await Promise.all([renderStaff(), renderReport()]);
  elements.adminDialog.close();
  setFeedback("تمت استعادة قاعدة البيانات. استخدم رمز الإدارة الموجود في النسخة الاحتياطية عند الدخول مجدداً.", "success");
}

async function restoreFromFile(event) {
  event.preventDefault();
  setBackupStatus("", false, true);
  const formData = new FormData(elements.restoreForm);
  const file = formData.get("backupFile");
  const password = String(formData.get("password") || "");
  const adminPin = String(formData.get("adminPin") || "");
  try {
    const credentials = await getSetting("adminPin");
    if (!credentials || !await matchesPin(adminPin, credentials)) {
      setBackupStatus("رمز الإدارة الحالي غير صحيح.", true, true);
      return;
    }
    if (window.AndroidOfflineShell?.selectBackup) {
      window.pendingDawamiRestoreCredentials = { password };
      setBackupStatus("اختر ملف النسخة الاحتياطية من الجهاز أو Google Drive.", false, true);
      window.AndroidOfflineShell.selectBackup();
      return;
    }
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_BACKUP_BYTES) {
      throw new Error("اختر ملف نسخة احتياطية صالحاً لا يتجاوز 100 ميغابايت.");
    }
    await restoreEncryptedBackup(new Uint8Array(await file.arrayBuffer()), password);
  } catch (error) {
    setBackupStatus(error.message || "تعذّرت استعادة النسخة الاحتياطية.", true, true);
  }
}

async function restoreFromNativeFile(size) {
  const password = window.pendingDawamiRestoreCredentials?.password;
  if (!password || !Number.isSafeInteger(size) || size < 1 || size > MAX_BACKUP_BYTES) {
    setBackupStatus("حجم ملف النسخة غير صالح أو لم يتم تأكيد كلمة المرور.", true, true);
    window.AndroidOfflineShell.finishRestoreRead();
    return;
  }
  setBackupStatus("جارٍ قراءة ملف قاعدة البيانات وفك تشفيره...", false, true);
  try {
    const parts = [];
    const count = Math.ceil(size / BACKUP_CHUNK_BYTES);
    for (let index = 0; index < count; index += 1) {
      const part = window.AndroidOfflineShell.readBackupChunk(index);
      if (!part) throw new Error("تعذّرت قراءة ملف النسخة الاحتياطية.");
      parts.push(fromBase64(part));
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    await restoreEncryptedBackup(bytes, password);
  } catch (error) {
    setBackupStatus(error.message || "تعذّرت استعادة النسخة الاحتياطية.", true, true);
  } finally {
    window.AndroidOfflineShell.finishRestoreRead();
    window.pendingDawamiRestoreCredentials = null;
  }
}

window.onBackupSaveReady = async () => {
  if (!pendingBackupBytes || !window.AndroidOfflineShell?.writeBackupChunk) {
    setBackupStatus("بيانات النسخة غير جاهزة للحفظ.", true);
    return;
  }
  try {
    const chunks = bytesToBase64Chunks(pendingBackupBytes);
    for (const [index, chunk] of chunks.entries()) {
      const accepted = window.AndroidOfflineShell.writeBackupChunk(
        index,
        chunks.length,
        toBase64(chunk),
        index === chunks.length - 1
      );
      if (!accepted) throw new Error("تعذّر حفظ جزء من ملف النسخة.");
    }
  } catch (error) {
    pendingBackupBytes = null;
    setBackupStatus(error.message || "تعذّر حفظ النسخة الاحتياطية.", true);
  }
};

window.onBackupSaveResult = (success, message) => {
  pendingBackupBytes = null;
  elements.backupForm.reset();
  setBackupStatus(message, !success);
  if (success) showSuccess(message || "تم حفظ النسخة الاحتياطية بنجاح.");
};

window.onRestoreBackupFileReady = size => restoreFromNativeFile(size);
window.onBackupFileError = message => {
  setBackupStatus(message || "تعذّرت قراءة ملف النسخة.", true, true);
  window.pendingDawamiRestoreCredentials = null;
};
window.onBackupOperationCancelled = () => {
  const isRestore = Boolean(window.pendingDawamiRestoreCredentials);
  pendingBackupBytes = null;
  window.pendingDawamiRestoreCredentials = null;
  setBackupStatus("تم إلغاء اختيار ملف النسخة.", false, isRestore);
};

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

window.onNativeExportResult = (success, message) => {
  elements.reportSummary.textContent = message;
  elements.reportSummary.classList.toggle("export-error", !success);
  if (success) showSuccess(message);
};

window.onNativeBatchExportResult = (savedCount, failedCount, totalCount) => {
  const success = failedCount === 0;
  elements.reportSummary.textContent = success
    ? `تم حفظ ${new Intl.NumberFormat(NUMBER_LOCALE).format(savedCount)} ملف CSV في مجلد التنزيلات.`
    : `تم حفظ ${new Intl.NumberFormat(NUMBER_LOCALE).format(savedCount)} من ${new Intl.NumberFormat(NUMBER_LOCALE).format(totalCount)} ملفاً، وتعذّر حفظ ${new Intl.NumberFormat(NUMBER_LOCALE).format(failedCount)}.`;
  elements.reportSummary.classList.toggle("export-error", !success);
  if (success) showSuccess(elements.reportSummary.textContent);
};

elements.closeSuccessButton.addEventListener("click", () => elements.successDialog.close());

function createEmployeeCsv(person, events, shiftAnalysis, fromDate, toDate, totalMilliseconds) {
  const salary = calculateSalary(person, totalMilliseconds);
  const rows = [
    ["الموظف", person.name],
    ["من تاريخ", fromDate],
    ["إلى تاريخ", toDate],
    ["تاريخ بدء العمل", person.startDate || ""],
    ["الأجر لكل ساعة IQD", person.hourlyRate ?? ""],
    ["ساعات العمل المحتسبة", formatHours(totalMilliseconds)],
    ["الراتب التقديري IQD", salary === null ? "" : Math.round(salary)],
    [],
    [
    "الموظف",
    "الحركة",
    "التاريخ",
    "الوقت",
    "المناوبة",
    "التأخير بالدقائق",
    "المغادرة المبكرة بالدقائق"
    ]
  ];
  for (const event of events) {
    const details = shiftAnalysis.get(event.id);
    rows.push([
      person.name,
      event.type === "in" ? "حضور" : "انصراف",
      localDateFromTimestamp(event.timestamp),
      formatTime(event.timestamp),
      details?.schedule || "لم تحدد المناوبة",
      event.type === "in" ? details?.lateMinutes ?? "" : "",
      event.type === "out" ? details?.earlyMinutes ?? "" : ""
    ]);
  }
  const csv = `\uFEFF${rows.map(row => row.map(csvCell).join(",")).join("\r\n")}`;
  const safeName = person.name.replace(/[^\p{L}\p{N} _-]/gu, "_").trim().slice(0, 60) || `employee-${person.id}`;
  return {
    fileName: `attendance-${safeName}-${person.id}-${fromDate}-to-${toDate}.csv`,
    csv
  };
}

function downloadCsvFiles(files) {
  for (const [index, file] of files.entries()) {
    window.setTimeout(() => {
      const blob = new Blob([file.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, index * 250);
  }
}

async function exportCsvFiles(exportAllEmployees) {
  try {
    const [staff, events] = await Promise.all([getAll("staff"), getAll("events")]);
    const fromDate = elements.reportFrom.value;
    const toDate = elements.reportTo.value;
    if (!fromDate || !toDate || fromDate > toDate) {
      setReportError("اختر فترة صحيحة قبل التصدير.");
      return;
    }

    const selectedId = elements.reportEmployee.value;
    if (!exportAllEmployees && selectedId === "") {
      setReportError("اختر موظفاً واحداً لتصدير سجله.");
      return;
    }

    const reportableStaff = mergeHistoricalStaff(staff, events);
    const targetStaff = exportAllEmployees
      ? reportableStaff.sort((a, b) => a.name.localeCompare(b.name, "ar"))
      : reportableStaff.filter(person => String(person.id) === selectedId);
    if (targetStaff.length === 0) {
      setReportError("لا يوجد موظفون للتصدير.");
      return;
    }

    const staffById = new Map(reportableStaff.map(person => [person.id, person]));
    const filteredEvents = filterEventsForReport(events, fromDate, toDate, "", staffById);
    const shiftAnalysis = buildShiftAnalysis(events, staffById);
    const files = targetStaff.map(person => {
      const employeeEvents = filteredEvents.filter(event => event.staffId === person.id)
        .sort((a, b) => a.timestamp - b.timestamp);
      const hours = calculateHoursForRange(events, person.id, fromDate, toDate, person.startDate);
      return createEmployeeCsv(person, employeeEvents, shiftAnalysis, fromDate, toDate, hours);
    });

    elements.reportSummary.classList.remove("export-error");
    if (window.AndroidOfflineShell?.saveCsvBatch) {
      elements.reportSummary.textContent = "جارٍ حفظ ملفات CSV منفصلة في مجلد التنزيلات...";
      window.AndroidOfflineShell.saveCsvBatch(JSON.stringify(files));
      return;
    }
    downloadCsvFiles(files);
    elements.reportSummary.textContent = `بدأ تنزيل ${new Intl.NumberFormat(NUMBER_LOCALE).format(files.length)} ملف CSV منفصل. اسمح بالتنزيلات المتعددة إذا طلب المتصفح ذلك.`;
    showSuccess(elements.reportSummary.textContent);
  } catch (error) {
    elements.reportSummary.textContent = error.message || "تعذّر تصدير السجلات.";
    elements.reportSummary.classList.add("export-error");
  }
}

async function initialize() {
  try {
    database = await openDatabase();
    await applyAppearanceSettings();
    elements.addStaffForm.elements.startDate.value = localDateKey(new Date());
    const activation = await getSetting("activationCode");
    if (!activation || !await verifyActivationCode(activation.code)) {
      elements.activationDialog.showModal();
      return;
    }
    const adminPin = await getSetting("adminPin");
    if (!adminPin) elements.setupDialog.showModal();
  } catch (error) {
    setFeedback(error.message || "تعذّر تشغيل التطبيق. تأكد من استخدام متصفح يدعم التخزين المحلي.");
    document.querySelector("#adminButton").disabled = true;
    elements.keypad.setAttribute("aria-disabled", "true");
  }

  if ("serviceWorker" in navigator && location.hostname !== "appassets.androidplatform.net") {
    navigator.serviceWorker.register("./sw.js").catch(error => {
      console.error("تعذّر تسجيل التطبيق للعمل دون اتصال:", error);
    });
  }
}

elements.keypad.addEventListener("click", event => {
  const button = event.target.closest("[data-key]");
  if (!button || elements.confirmation.hidden === false) return;
  const key = button.dataset.key;
  if (key === "clear") enteredPin = "";
  else if (key === "backspace") enteredPin = enteredPin.slice(0, -1);
  else if (/^\d$/.test(key) && enteredPin.length < MAX_STAFF_PIN_LENGTH) enteredPin += key;
  renderPinDisplay();
  if (key !== "clear" && key !== "backspace") setFeedback("");
});

elements.cameraVideo.addEventListener("loadedmetadata", () => {
  if (cameraStream && elements.cameraVideo.videoWidth > 0) elements.capturePhotoButton.disabled = false;
});
elements.capturePhotoButton.addEventListener("click", captureSelfie);
function cancelCameraCapture() {
  if (elements.cameraDialog.open) elements.cameraDialog.close();
  resetCheckin();
  setFeedback("تم إلغاء التسجيل. لم تُحفظ حركة الحضور.");
}
document.querySelector("#cancelCameraButton").addEventListener("click", cancelCameraCapture);
elements.cameraDialog.addEventListener("cancel", event => {
  event.preventDefault();
  cancelCameraCapture();
});
document.querySelector("#verifyPinButton").addEventListener("click", checkEnteredPin);
document.querySelector("#cancelButton").addEventListener("click", () => {
  resetCheckin();
  setFeedback("");
});
elements.recordButton.addEventListener("click", recordAttendance);
elements.activationForm.addEventListener("submit", activateApp);
elements.setupForm.addEventListener("submit", setupAdmin);
document.querySelector("#adminButton").addEventListener("click", async () => {
  elements.adminError.textContent = "";
  elements.adminGate.hidden = false;
  elements.adminPanel.hidden = true;
  elements.adminDialog.showModal();
});
elements.adminUnlockForm.addEventListener("submit", unlockAdmin);
document.querySelector(".admin-nav").addEventListener("click", event => {
  const button = event.target.closest("[data-admin-section]");
  if (button) activateAdminSection(button.dataset.adminSection);
});
document.querySelector("#closeAdmin").addEventListener("click", () => elements.adminDialog.close());
elements.adminDialog.addEventListener("close", () => {
  elements.adminGate.hidden = false;
  elements.adminPanel.hidden = true;
  elements.adminError.textContent = "";
});
elements.addStaffForm.addEventListener("submit", addStaff);
elements.staffList.addEventListener("click", event => {
  handleStaffListClick(event).catch(error => {
    elements.staffFormError.textContent = error.message || "تعذّر تحديث الموظف.";
  });
});
for (const filter of [elements.reportFrom, elements.reportTo, elements.reportEmployee]) {
  filter.addEventListener("change", () => {
    renderReport().catch(error => {
      elements.reportSummary.textContent = error.message || "تعذّر تحميل التقرير.";
    });
  });
}
document.querySelector("#exportSelectedButton").addEventListener("click", () => {
  exportCsvFiles(false).catch(error => {
    elements.reportSummary.textContent = error.message || "تعذّر تصدير سجل الموظف.";
    elements.reportSummary.classList.add("export-error");
  });
});
document.querySelector("#exportAllButton").addEventListener("click", () => {
  exportCsvFiles(true).catch(error => {
    elements.reportSummary.textContent = error.message || "تعذّر تصدير سجلات الموظفين.";
    elements.reportSummary.classList.add("export-error");
  });
});
elements.reportRows.addEventListener("click", event => {
  const button = event.target.closest("[data-photo-event-id]");
  if (!button) return;
  showAttendancePhoto(Number(button.dataset.photoEventId)).catch(error => {
    elements.reportSummary.textContent = error.message || "تعذّر فتح صورة الحضور.";
  });
});
elements.editForm.addEventListener("submit", editStaff);
document.querySelector("#closeEdit").addEventListener("click", () => elements.editDialog.close());
elements.deleteForm.addEventListener("submit", confirmDeleteStaff);
document.querySelector("#closeDeleteStaff").addEventListener("click", () => elements.deleteDialog.close());
elements.deleteDialog.addEventListener("close", () => elements.deleteForm.reset());
elements.appearanceForm.addEventListener("submit", saveAppearance);
document.querySelector("#removeBusinessLogo").addEventListener("click", removeBusinessLogo);
elements.businessLogoFile.addEventListener("change", () => {
  elements.appearanceError.textContent = "";
  selectedBusinessLogo = elements.businessLogoFile.files[0] || null;
  if (!selectedBusinessLogo) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(selectedBusinessLogo.type)
      || selectedBusinessLogo.size > 5_000_000) {
    elements.appearanceError.textContent = "اختر صورة PNG أو JPG أو WebP بحجم لا يتجاوز 5 ميغابايت.";
    selectedBusinessLogo = null;
    elements.businessLogoFile.value = "";
    return;
  }
  if (businessLogoPreviewUrl) URL.revokeObjectURL(businessLogoPreviewUrl);
  businessLogoPreviewUrl = URL.createObjectURL(selectedBusinessLogo);
  elements.businessLogoPreview.src = businessLogoPreviewUrl;
  elements.businessLogoPreview.hidden = false;
});
elements.themeColor.addEventListener("input", () => applyThemeColor(elements.themeColor.value));
elements.changeAdminPinForm.addEventListener("submit", changeAdminPin);
elements.backupForm.addEventListener("submit", beginBackup);
elements.restoreForm.addEventListener("submit", restoreFromFile);
document.querySelector("#closePhoto").addEventListener("click", () => elements.photoDialog.close());
elements.photoDialog.addEventListener("close", () => {
  if (attendancePhotoUrl) {
    URL.revokeObjectURL(attendancePhotoUrl);
    attendancePhotoUrl = null;
  }
  elements.attendancePhoto.removeAttribute("src");
});
window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);

updateClock();
updateConnectionStatus();
window.setInterval(updateClock, 1000);
initialize();
