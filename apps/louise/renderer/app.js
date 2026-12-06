(function () {
  "use strict";

  const MODES = {
    0: { hz: 211, cadence: 0, extrap: false },
    1: { hz: 250, cadence: 250, extrap: true },
    2: { hz: 500, cadence: 500, extrap: true },
    3: { hz: 1000, cadence: 1000, extrap: true },
    5: { hz: 250, cadence: 250, extrap: false },
    6: { hz: 500, cadence: 500, extrap: false },
    7: { hz: 1000, cadence: 1000, extrap: false }
  };
  const CADENCES = [
    { id: 0, title: "Native", suffix: "passthrough", interval: "~4.7 ms", desc: "Stock gate; about 211 Hz." },
    { id: 250, title: "250 Hz", interval: "~4.0 ms", desc: "Steady rate with headroom." },
    { id: 500, title: "500 Hz", interval: "~2.0 ms", desc: "Balanced report density." },
    { id: 1000, title: "1000 Hz", interval: "~1.0 ms", desc: "Fastest request; confirm after selection." }
  ];
  const EMPTY = {
    link: "unknown", compat: "unknown", device: null, bootloaderPid: 0, firmware: null,
    requested: null, confirmed: null, observed: null, lastError: null, busy: false,
    prefs: { lastMode: 0, showAdvanced: false, windowBounds: null }
  };
  let sequence = 0;

  const spec = (mode) => MODES[mode] || null;
  const modeForCadence = (cadence, extrap) => {
    if (cadence === 0) return 0;
    return cadence === 250 ? (extrap ? 1 : 5) : cadence === 500 ? (extrap ? 2 : 6) : (extrap ? 3 : 7);
  };
  const cadenceOf = (mode) => (spec(mode) ? spec(mode).cadence : null);
  const formatHz = (hz) => {
    if (typeof hz !== "number" || !Number.isFinite(hz)) return "—";
    return Math.abs(hz - Math.round(hz)) < 0.05 ? String(Math.round(hz)) : hz.toFixed(1);
  };
  const formatWindow = (ms) => {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "—";
    if (ms < 1000) return `${Math.round(ms)} ms`;
    return `${Number.isInteger(ms / 1000) ? (ms / 1000).toFixed(0) : (ms / 1000).toFixed(1)} s`;
  };
  const requestName = (mode) => (mode === 0 ? "native passthrough" : `${spec(mode).hz} Hz`);
  const hex4 = (value) => (typeof value === "number" ? value.toString(16).toUpperCase().padStart(4, "0") : "—");
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

  function normalize(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const requested = s.requested && spec(s.requested.mode) ? { mode: s.requested.mode } : null;
    const confirmed = s.confirmed && spec(s.confirmed.mode) && typeof s.confirmed.hz === "number"
      ? { mode: s.confirmed.mode, hz: s.confirmed.hz, windowMs: Number(s.confirmed.windowMs) || 0 } : null;
    const observed = s.observed && typeof s.observed === "object"
      ? { atMs: Number(s.observed.atMs) || 0, count: Number(s.observed.count) || 0,
          hz: typeof s.observed.hz === "number" ? s.observed.hz : null } : null;
    return {
      link: ["absent", "runtime", "bootloader", "unknown"].includes(s.link) ? s.link : "unknown",
      compat: ["compatible", "stock-firmware", "unsupported", "unknown"].includes(s.compat) ? s.compat : "unknown",
      device: s.device && typeof s.device === "object" ? s.device : null,
      bootloaderPid: Number(s.bootloaderPid) || 0,
      firmware: typeof s.firmware === "string" ? s.firmware : null,
      requested, confirmed, observed,
      lastError: s.lastError && typeof s.lastError === "object"
        ? { code: String(s.lastError.code || "error"), message: String(s.lastError.message || "") } : null,
      busy: Boolean(s.busy),
      prefs: { ...EMPTY.prefs, ...(s.prefs && typeof s.prefs === "object" ? s.prefs : {}) }
    };
  }

  function classify(s) {
    const none = { requested: "—", measured: "—", note: "not available", action: "No measurement is available." };
    const base = { canRequest: false, selectedMode: null, showAction: false, footer: { ...none }, tone: "neutral" };
    if (s.link === "absent") {
      return { ...base, view: "absent", confirmation: "absent", chip: "No device", tone: "neutral",
        status: "No tablet detected.", link: "No link", cadenceNote: "No device", showAction: true,
        footer: { ...none, note: "no device", action: "No device to measure." } };
    }
    const bootloader = s.link === "bootloader" ||
      (s.device ? s.device.productId === 0xFFF1 : s.bootloaderPid === 0xFFF1);
    if (bootloader) {
      return { ...base, view: "bootloader", confirmation: "bootloader", chip: "Bootloader", tone: "amber",
        status: "Bootloader mode — the tablet is not running its firmware. Disconnect and reconnect to return to normal.",
        link: "USB · Bootloader", cadenceNote: "Locked", footer: { ...none, note: "no runtime firmware" } };
    }
    if (s.link === "unknown") {
      return { ...base, view: "unknown", confirmation: "unknown", chip: "Unknown", tone: "neutral",
        status: "Waiting for the host to report device state.", link: "No link", cadenceNote: "Locked",
        footer: { ...none, note: "no link" } };
    }
    if (s.compat === "stock-firmware") {
      return { ...base, view: "stock", confirmation: "stock", chip: "Stock firmware", tone: "neutral",
        status: "Stock firmware. Runtime mode selection is not available on this build.",
        link: "USB · Stock firmware", cadenceNote: "Unavailable",
        footer: { ...none, note: "firmware does not implement 0xB9" } };
    }
    if (s.compat === "unsupported") {
      return { ...base, view: "unsupported", confirmation: "unsupported", chip: "Unsupported", tone: "neutral",
        status: "This device build is not supported.", link: "USB · Unsupported", cadenceNote: "Locked",
        footer: { ...none, note: "not supported" } };
    }
    if (s.compat !== "compatible") {
      return { ...base, view: "unknown", confirmation: "unknown", chip: "Checking", tone: "neutral",
        status: "Waiting for a compatibility result.", link: "USB · Unknown", cadenceNote: "Locked",
        footer: { ...none, note: "compatibility unknown" } };
    }

    const mode = s.requested ? s.requested.mode : null;
    const requestValue = mode == null ? "—" : `${mode === 0 ? "Native" : `${spec(mode).hz} Hz`} · mode ${mode}`;
    const measuredValue = s.confirmed ? `${formatHz(s.confirmed.hz)} Hz · mode ${s.confirmed.mode}` : "—";
    const footer = { requested: requestValue, measured: measuredValue, note: "no measurement", action: "" };

    if (s.busy) {
      return { ...base, view: "compatible", confirmation: "busy", chip: "In flight", tone: "amber",
        status: `Requesting ${mode == null ? "a mode change" : requestName(mode)}. Waiting for the device to settle.`,
        link: "USB · Runtime", cadenceNote: "In flight", selectedMode: mode,
        footer: { ...footer, note: "request in flight" } };
    }
    if (s.requested && s.confirmed && s.confirmed.mode !== s.requested.mode) {
      const sameCadence = cadenceOf(s.confirmed.mode) === cadenceOf(s.requested.mode);
      const measured = sameCadence
        ? `extrapolation ${spec(s.confirmed.mode).extrap ? "on" : "off"} (mode ${s.confirmed.mode})`
        : `${formatHz(s.confirmed.hz)} Hz (mode ${s.confirmed.mode})`;
      const asked = sameCadence
        ? `extrapolation ${spec(s.requested.mode).extrap ? "on" : "off"} (mode ${s.requested.mode})`
        : `${spec(s.requested.mode).hz} Hz (mode ${s.requested.mode})`;
      return { ...base, view: "compatible", confirmation: "conflict", chip: "Conflict", tone: "red",
        status: `Conflict: device is running a different mode than requested — ${measured} measured, ${asked} requested.`,
        link: "USB · Runtime", cadenceNote: "Conflict", canRequest: true, selectedMode: mode,
        footer: { ...footer, note: "different mode" } };
    }
    if (s.requested && s.confirmed) {
      const label = s.confirmed.mode === 0
        ? `native passthrough measured at ${formatHz(s.confirmed.hz)} Hz`
        : `${formatHz(s.confirmed.hz)} Hz measured`;
      return { ...base, view: "compatible", confirmation: "confirmed", chip: "Rate confirmed", tone: "green",
        status: `Confirmed: ${label} over ${formatWindow(s.confirmed.windowMs)}.`,
        link: "USB · Runtime", cadenceNote: "Rate confirmed", canRequest: true, selectedMode: mode,
        footer: { ...footer, note: `${formatWindow(s.confirmed.windowMs)} window` } };
    }
    if (s.requested) {
      const hasReports = Boolean(s.observed && s.observed.count > 0);
      return { ...base, view: "compatible", confirmation: hasReports ? "requested" : "no-traffic",
        chip: hasReports ? "Unconfirmed" : "No traffic", tone: "amber",
        status: hasReports ? `Requested ${requestName(mode)}. Waiting for reports to measure.`
          : `Requested ${requestName(mode)}. No reports to measure — move the pen to confirm.`,
        link: "USB · Runtime", cadenceNote: hasReports ? "Requested" : "No traffic",
        canRequest: true, selectedMode: mode,
        footer: { ...footer, note: hasReports ? "awaiting window" : `${s.observed ? s.observed.count : 0} reports` } };
    }
    if (s.confirmed) {
      return { ...base, view: "compatible", confirmation: "measured", chip: "Measured", tone: "neutral",
        status: `Measured ${formatHz(s.confirmed.hz)} Hz over ${formatWindow(s.confirmed.windowMs)}. No cadence request is recorded.`,
        link: "USB · Runtime", cadenceNote: "Select", canRequest: true, selectedMode: null,
        footer: { ...footer, note: "no request recorded" } };
    }
    return { ...base, view: "compatible", confirmation: "idle", chip: "Connected", tone: "neutral",
      status: "Connected. No cadence requested this session.", link: "USB · Runtime", cadenceNote: "Select",
      canRequest: true, selectedMode: null, footer: { ...footer, note: "no request" } };
  }

  function deviceMarkup(s, result) {
    if (result.view === "absent") {
      return '<div class="device-empty"><strong>No tablet detected</strong><span>Connect the Deco MW by USB.</span></div>';
    }
    const d = s.device;
    const vid = d ? hex4(d.vendorId) : (result.view === "bootloader" ? "28BD" : "—");
    const pid = d ? hex4(d.productId) : (result.view === "bootloader" ? "FFF1" : "—");
    const firmware = s.firmware || "—";
    const maker = d && d.manufacturer ? d.manufacturer : "—";
    const product = d && d.product ? d.product : "—";
    return `<dl class="device-facts">
      <div class="fact"><dt>Manufacturer</dt><dd title="${esc(maker)}">${esc(maker)}</dd></div>
      <div class="fact"><dt>Product</dt><dd title="${esc(product)}">${esc(product)}</dd></div>
      <div class="fact"><dt>VID:PID</dt><dd class="mono">${vid}:${pid}</dd></div>
      <div class="fact"><dt>Firmware</dt><dd class="mono" title="${esc(firmware)}">${esc(firmware)}</dd></div>
    </dl>`;
  }

  function shell(uid) {
    const rows = CADENCES.map((row) => `<label class="cadence-option" data-cadence="${row.id}">
      <input type="radio" name="cadence-${uid}" value="${row.id}" data-field="cadence-input">
      <span class="radio-ui" aria-hidden="true"></span>
      <span class="cadence-copy">
        <span class="cadence-main"><span class="cadence-rate">${row.title}</span>${row.suffix ? `<span class="cadence-suffix">${row.suffix}</span>` : ""}</span>
        <span class="cadence-desc">${row.desc}</span>
      </span>
      <span class="cadence-interval">${row.interval}</span>
    </label>`).join("");
    return `<div class="window" data-view="unknown" data-confirmation="unknown" data-tone="neutral">
      <header class="header">
        <div class="brand-row">
          <h1>Louise Tablet Control</h1>
          <span class="state-chip"><span class="status-dot" aria-hidden="true"></span><span data-field="chip">Unknown</span></span>
        </div>
        <p class="status-line" data-field="status" role="status" aria-live="polite" aria-atomic="true">Waiting for the host.</p>
      </header>
      <section class="panel device-panel" aria-labelledby="device-title-${uid}">
        <div class="section-head"><h2 class="panel-title" id="device-title-${uid}">Device</h2><span class="panel-meta" data-field="link">No link</span></div>
        <div data-field="device"></div>
      </section>
      <section class="cadence-panel" aria-labelledby="cadence-title-${uid}">
        <div class="cadence-head">
          <div><h2 id="cadence-title-${uid}">Cadence</h2><p class="cadence-sub" id="cadence-help-${uid}">Request the tablet's report rate.</p></div>
          <span class="cadence-note" data-field="cadence-note">Locked</span>
        </div>
        <fieldset class="cadence-set" data-field="cadence-set" aria-describedby="cadence-help-${uid}" disabled>
          <legend class="sr-only">Requested cadence</legend>${rows}
        </fieldset>
      </section>
      <section class="extrapolation" aria-labelledby="extrap-title-${uid}">
        <div class="extrap-copy">
          <div class="extrap-line"><h2 class="extrap-title" id="extrap-title-${uid}">Extrapolation</h2><span class="requested-tag" id="extrap-requested-${uid}">requested</span></div>
          <p class="extrap-note" id="extrap-note-${uid}">Cannot be verified from the host — it changes values, not timing.</p>
        </div>
        <label class="switch" data-field="switch" title="Request extrapolation">
          <input type="checkbox" data-field="extrap-input" aria-labelledby="extrap-title-${uid}" aria-describedby="extrap-requested-${uid} extrap-note-${uid}" disabled>
          <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
        </label>
      </section>
      <footer class="footer" data-field="footer">
        <div class="measure-strip" data-field="measure">
          <div class="measure-cell"><span class="measure-label">Requested</span><span class="measure-value" data-field="requested-value">—</span></div>
          <div class="measure-cell measured"><span class="measure-label">Measured</span><span class="measure-value" data-field="measured-value">—</span></div>
          <span class="measure-note" data-field="measure-note">no measurement</span>
        </div>
        <div class="footer-action" data-field="action" hidden>
          <button type="button" class="button-primary" data-action="reconnect">Reconnect</button>
          <span class="footer-note" data-field="action-note"></span>
        </div>
        <p class="last-error" data-field="error" hidden><span class="error-code" data-field="error-code"></span><span data-field="error-message"></span></p>
      </footer>
    </div>`;
  }

  function fields(root) {
    const out = {};
    root.querySelectorAll("[data-field]").forEach((node) => { out[node.dataset.field] = node; });
    return out;
  }

  function setText(node, value) {
    if (node && node.textContent !== String(value)) node.textContent = String(value);
  }

  function setStatus(node, value) {
    if (!node || node.textContent === value) return;
    node.textContent = value;
    node.style.transition = "none";
    node.style.opacity = "0.35";
    requestAnimationFrame(() => {
      node.style.transition = "";
      node.style.opacity = "1";
    });
  }

  function update(root, state) {
    const result = classify(state);
    const env = root._louise;
    env.state = state;
    env.result = result;
    const e = env.els;
    const win = env.window;
    win.dataset.view = result.view;
    win.dataset.confirmation = result.confirmation;
    win.dataset.tone = result.tone;
    setText(e.chip, result.chip);
    setStatus(e.status, result.status);
    setText(e.link, result.link);
    e.device.innerHTML = deviceMarkup(state, result);
    setText(e["cadence-note"], result.cadenceNote);
    e["cadence-set"].disabled = !result.canRequest;
    e["cadence-set"].querySelectorAll('input[type="radio"]').forEach((input) => {
      const cadence = Number(input.value);
      const checked = result.selectedMode != null && cadenceOf(result.selectedMode) === cadence;
      input.checked = checked;
      input.closest(".cadence-option").classList.toggle("is-selected", checked);
    });
    const selected = spec(result.selectedMode);
    const extrapDisabled = !result.canRequest || !selected || result.selectedMode === 0;
    e["extrap-input"].disabled = extrapDisabled;
    e["extrap-input"].checked = Boolean(selected && selected.extrap);
    e.switch.classList.toggle("is-disabled", extrapDisabled);
    e.footer.dataset.tone = result.tone;
    e.measure.hidden = result.showAction;
    e.action.hidden = !result.showAction;
    setText(e["requested-value"], result.footer.requested);
    setText(e["measured-value"], result.footer.measured);
    setText(e["measure-note"], result.footer.note);
    setText(e["action-note"], result.footer.action);
    if (state.lastError) {
      e.error.hidden = false;
      setText(e["error-code"], state.lastError.code);
      setText(e["error-message"], state.lastError.message);
      e["error-message"].title = state.lastError.message;
    } else {
      e.error.hidden = true;
      setText(e["error-code"], "");
      setText(e["error-message"], "");
      e["error-message"].removeAttribute("title");
    }
  }

  function post(intent) {
    const bridge = window.chrome && window.chrome.webview;
    if (!bridge || typeof bridge.postMessage !== "function") return;
    bridge.postMessage(JSON.stringify(intent));
  }

  function mount(root) {
    const uid = `l${++sequence}`;
    root.classList.add("louise-app");
    root.innerHTML = shell(uid);
    root._louise = { window: root.querySelector(".window"), els: fields(root), state: normalize(EMPTY) };
    root.addEventListener("change", (event) => {
      const target = event.target;
      if (target.matches('[data-field="cadence-input"]') && !target.disabled) {
        post({ type: "setMode", mode: modeForCadence(Number(target.value), root._louise.els["extrap-input"].checked) });
      } else if (target.matches('[data-field="extrap-input"]') && !target.disabled) {
        post({ type: "setExtrapolation", on: target.checked });
      }
    });
    root.addEventListener("click", (event) => {
      if (event.target.closest('[data-action="reconnect"]')) post({ type: "reconnect" });
    });
  }

  function render(root, rawState) {
    if (!root._louise) mount(root);
    update(root, normalize(rawState));
  }

  function readMessage(event) {
    let data = event && event.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { return null; }
    }
    if (data && data.state && typeof data.state === "object" && !data.link) data = data.state;
    return data && typeof data === "object" && ("link" in data || "compat" in data) ? data : null;
  }

  function demo() {
    return {
      link: "runtime", compat: "compatible",
      device: { path: "hid#vid_28bd&pid_0936", vendorId: 0x28bd, productId: 0x0936, product: "Deco MW", manufacturer: "XP-PEN" },
      bootloaderPid: 0, firmware: "rc-e8443d821d31",
      requested: { mode: 3 }, confirmed: null, observed: { atMs: 0, count: 0, hz: null },
      lastError: null, busy: false, prefs: { lastMode: 3, showAdvanced: false, windowBounds: null }
    };
  }

  function connect(root) {
    const bridge = window.chrome && window.chrome.webview;
    if (!bridge || typeof bridge.addEventListener !== "function") {
      render(root, window.__LOUISE_STUB__ || demo());
      return;
    }
    bridge.addEventListener("message", (event) => {
      const message = readMessage(event);
      if (message) render(root, message);
    });
    render(root, EMPTY);
  }

  window.LouiseRenderer = Object.freeze({ render, classify: (state) => classify(normalize(state)), modeForCadence });
  const app = document.querySelector("[data-louise-app]");
  if (app) connect(app);
})();
