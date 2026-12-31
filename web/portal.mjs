// Single browser controller for client, staff, supervisor, and admin screens.
// It renders via the model/view modules below and calls the same-origin /api routes.
import {
  rememberSupportDraft,
  supportSubmission,
  reconcileConfirmedSupportDraft,
} from "./support-draft.mjs";
import {
  progressSheet,
  updateSheet,
  requestsPage,
  historyPage,
  notificationsPopover,
  updatesSheet,
  supportPage,
  documentStatusSheet,
  documentStatus,
} from "./client-surfaces.mjs";
import { createClientPillMenu } from "./client-menu.mjs";
import { createSessionScope } from "./session-scope.mjs";
import { createClientCache } from "./client-cache.mjs";
import {
  clientUploadDialog,
  clientCommandPresentation,
  includedDocument,
  prepareClientUpload,
  validateDemoTextFile,
  clientActionProblem,
} from "./client-dialogs.mjs";
import {
  internalRoute,
  internalHash,
  internalScreen,
  internalModel,
} from "./internal-model.mjs";
import {
  renderInternalWorkspace,
  internalReviewContext,
  internalUnavailable,
  internalReceiptRecovery,
  staffDocumentReviewContext,
} from "./internal-workspace.mjs";
import { createInternalRecovery } from "./internal-recovery.mjs";
import {
  escapeHtml as esc,
  portalModel,
  route,
  screenFor,
  requestedDocumentAction,
  documentRequestState,
  milestoneApplications,
  milestoneLabels,
  authorizedRoute,
  routeHash,
} from "./portal-model.mjs";
import { bindUploadIntent } from "./upload-intent.mjs";
import { buildCommand, fieldsFor } from "./command-contract.mjs";
import { clientDataModel, clientDocumentPhase } from "./client-data-model.mjs";
import { commandAcknowledged, classifyRecovery } from "./acknowledgements.mjs";
import { createDocumentFeedbackObserver } from "./feedback.mjs";
const app = document.querySelector("#app"),
  dialog = document.querySelector("#action-dialog"),
  toast = document.querySelector("#toast"),
  requestProgress = document.querySelector("#portal-request-progress");
const state = {
  session: null,
  workspace: null,
  model: null,
  viewModel: null,
  health: null,
  clientData: null,
  clientDataKey: null,
  clientDataRefreshTimer: null,
  clientDataRead: null,
  pending: null,
  busy: false,
  generation: 0,
  sessionEpoch: 0,
  feedback: null,
  menu: false,
  notificationsOpen: false,
  error: "",
  refreshError: "",
  presentationOwner: null,
  pendingRead: null,
  signingIn: null,
  supportDraft: null,
  clientReplyDraft: null,
  clientSupportRequestDraft: null,
  clientProviderDraft: null,
  providerPage: 0,
  providerListScroll: null,
  payerPage: 0,
  providerSearch: "",
  payerSearch: "",
  providerNeedsDocumentsOnly: false,
  localDocumentFilter: "all",
  localDocumentSearch: "",
  localDocumentPage: 0,
  activityPage: 0,
  activityFilter: "all",
  activitySearch: "",
  expandedProviderWorkId: null,
  applicationPages: { all: 0, sent: 0, confirmed: 0, effective: 0 },
  internalQueueSearch: "",
  internalQueuePage: 0,
  internalQueueFilter: "needs_action",
  internalQueuePageSize: 5,
  internalPracticeSearch: "",
  internalPracticePage: 0,
  internalProviderSearch: "",
  internalProviderPage: 0,
  internalProviderDirectoryPageSize: 5,
  internalDirectoryPageSize: 5,
  internalReportingSearch: "",
  internalReportingPage: 0,
  internalReportingFilter: "all",
  internalReportingPageSize: 5,
  practiceIntake: null,
  practiceIntakeOptions: null,
  practiceDetails: null,
};
const clientCache = createClientCache();
const sessionChannel =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel("phorzen-session-invalidation")
    : null;
const sessionScope = createSessionScope({
  storage: {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  },
  channel: sessionChannel,
  nonce: () => crypto.randomUUID(),
  onInvalidate: invalidateSharedSession,
});
if (sessionChannel) sessionChannel.onmessage = sessionScope.receive;
window.addEventListener("storage", sessionScope.storageChanged);
let bootstrapRead = null,
  expiryTimer = null,
  readEpoch = 0;
const paths = {
  home: "M3 10 12 3l9 7v10h-6v-7H9v7H3Z",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  docs: "M14 2H5v20h14V7ZM14 2v6h5M8 12h8M8 16h6",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  message: "M4 4h16v13H8l-4 3V4ZM8 9h8M8 13h5",
  menu: "M4 6h16M4 12h16M4 18h16",
  check: "m5 12 4 4L19 6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  close: "m6 6 12 12M6 18 18 6",
  help: "M12 17h.01M9 8a3 3 0 0 1 6 1c0 2-3 2-3 4",
  history: "M3 4v6h6M3 10a9 9 0 1 1 1 8M12 7v5l3 2",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.7 2.94-.08-.02a1.7 1.7 0 0 0-1.7.5l-.06.06h-3.4l-.04-.08a1.7 1.7 0 0 0-1.48-.9h-.08l-1.7-2.94.06-.06A1.7 1.7 0 0 0 9.96 15l-.08-.04v-3.4l.08-.04a1.7 1.7 0 0 0 .5-1.7l-.02-.08 1.7-2.94.08.02a1.7 1.7 0 0 0 1.7-.5l.06-.06h3.4l.04.08a1.7 1.7 0 0 0 1.48.9h.08l1.7 2.94-.06.06a1.7 1.7 0 0 0-.34 1.88l.08.04v3.4Z",
  logout: "M10 17l5-5-5-5M15 12H3m9-8h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7",
};
// These keys are persisted as document checklist names on final save.
const intakeDocumentOptions = [
  {
    id: "practice-w9",
    scope: "Practice",
    title: "W-9 or tax ID confirmation",
    detail: "Confirms the practice legal name and tax details.",
    condition: "Commonly requested",
  },
  {
    id: "practice-registration",
    scope: "Practice",
    title: "Practice license or business registration",
    detail: "Include facility or local registration when applicable.",
    condition: "If applicable",
  },
  {
    id: "practice-insurance",
    scope: "Practice",
    title: "Practice malpractice insurance certificate",
    detail: "Current professional liability coverage for the organization.",
    condition: "Commonly requested",
  },
  {
    id: "provider-license",
    scope: "Each provider",
    title: "Current state professional license",
    detail: "A copy for each state where the provider will practice.",
    condition: "Commonly requested",
  },
  {
    id: "provider-cv",
    scope: "Each provider",
    title: "Curriculum vitae or work history",
    detail: "Include current and previous practice locations.",
    condition: "Commonly requested",
  },
  {
    id: "provider-education",
    scope: "Each provider",
    title: "Medical or professional school degree",
    detail: "Diploma or certificate from the provider's school.",
    condition: "If requested",
  },
  {
    id: "provider-training",
    scope: "Each provider",
    title: "Internship, residency, or fellowship certificate",
    detail: "Include completed training relevant to the specialty.",
    condition: "If applicable",
  },
  {
    id: "provider-board",
    scope: "Each provider",
    title: "Board certification",
    detail: "Current certificate for the provider's specialty.",
    condition: "If applicable",
  },
  {
    id: "provider-malpractice",
    scope: "Each provider",
    title: "Provider malpractice insurance face sheet",
    detail: "Use when the provider has an individual policy or the payer asks.",
    condition: "If applicable",
  },
  {
    id: "provider-dea",
    scope: "Each provider",
    title: "DEA certificate",
    detail: "For providers who prescribe controlled substances.",
    condition: "If applicable",
  },
  {
    id: "provider-cds",
    scope: "Each provider",
    title: "State controlled-substance certificate",
    detail: "Include only where the state or payer requires it.",
    condition: "If applicable",
  },
  {
    id: "provider-hospital",
    scope: "Each provider",
    title: "Hospital privileges or affiliation letter",
    detail: "Use only when required by the payer or provider's role.",
    condition: "If requested",
  },
  {
    id: "provider-release",
    scope: "Each provider",
    title: "Signed authorization and attestation form",
    detail: "Use the form required by the payer or credentialing service.",
    condition: "If requested",
  },
];
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] ?? paths.docs}"/></svg>`;
const button = (label, action, id = "", cls = "c6-primary", ariaLabel = "") =>
  `<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}"${ariaLabel ? ` aria-label="${esc(ariaLabel)}"` : ""}>${label}</button>`;
const link = (label, page, id = "", cls = "c6-text-link", filter) =>
  `<a class="${cls}" href="${routeHash({ page, id, filter })}">${label}</a>`;
const clientUi = { button, link, icon, date, stats };
const clientMenu = createClientPillMenu({
  icon,
  esc,
  isCurrent: presentationCurrent,
  practiceName: () => state.viewModel?.practice.name ?? "Your practice",
  page: () => route(location.hash).page,
  navigate: (page) => navigateClient(routeHash({ page })),
  syncDock: syncClientDock,
});
function syncClientDock(nav) {
  if (!nav?.isConnected) return;
  const page = route(location.hash).page,
    routeIndex = ["home", "providers", "documents"].indexOf(
      page === "provider" || page === "application" || page === "applications"
        ? "providers"
        : page,
    ),
    index =
      nav.dataset.menuOpen === "true"
        ? 3
        : Math.max(0, routeIndex < 0 ? 3 : routeIndex);
  const links = nav.querySelectorAll(".nav-link");
  nav.querySelector(".menu-action")?.setAttribute(
    "aria-label",
    nav.dataset.menuOpen === "true" ? "Close workspace menu" : "Open workspace menu",
  );
  links.forEach((link, i) => {
    link.classList.toggle("selected", i === index);
    if (i === routeIndex) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const indicator = nav.querySelector(".dock-selection");
  const active = links[index];
  if (indicator && active) {
    indicator.style.width = active.offsetWidth + "px";
    indicator.style.transform = `translateX(${active.offsetLeft - indicator.offsetLeft}px)`;
  }
  nav.classList.add("dock-mounted");
}
function navigateClient(hash) {
  if (!presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  if (location.hash === hash) return;
  if (
    document.body.dataset.page === "providers" &&
    hash.startsWith("#/client/provider/")
  )
    state.providerListScroll = window.scrollY;
  history.pushState({ portal: 1 }, "", hash);
  state.notificationsOpen = false;
  dialog.close();
  window.scrollTo({ top: 0, behavior: "instant" });
  return load({ navigation: true });
}

const pendingKey = (actorId = state.session?.actor.id) =>
  `phorzen-synthetic-pending:${actorId ?? ""}`;
function pendingSave(
  actorId = state.session?.actor.id,
  pending = state.pending,
  expectedKey = pending?.command.key,
) {
  try {
    if (!actorId || (pending && pending.command.actorId !== actorId))
      return false;
    const storageKey = pendingKey(actorId),
      prior = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
    if (prior && prior.command?.key !== expectedKey) return false;
    if (pending) sessionStorage.setItem(storageKey, JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}
function notice(text) {
  toast.textContent = text;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 4800);
}
const dateFormats = new Map();
function date(value) {
  if (!value) return "Not recorded";
  const zone =
    state.session?.actor.role === "client"
      ? state.model?.practice.timeZone
      : "Asia/Karachi";
  try {
    const key = zone ?? "UTC";
    if (!dateFormats.has(key))
      dateFormats.set(
        key,
        new Intl.DateTimeFormat("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: key,
        }),
      );
    return dateFormats.get(key).format(new Date(value));
  } catch {
    return "Date unavailable";
  }
}
let activeRequests = 0;
let requestProgressTimer;

function mountRequestProgress() {
  const parent = dialog.open ? dialog : document.body;
  if (requestProgress.parentElement !== parent) parent.append(requestProgress);
}

function startRequestProgress() {
  if (++activeRequests === 1 && requestProgress.hidden) {
    requestProgressTimer = setTimeout(() => {
      mountRequestProgress();
      requestProgress.hidden = false;
    }, 160);
  }
  return () => {
    if (--activeRequests !== 0) return;
    clearTimeout(requestProgressTimer);
    // Keep the indicator visible across consecutive requests in the same action.
    requestAnimationFrame(() => {
      if (activeRequests === 0) requestProgress.hidden = true;
    });
  };
}

async function api(path, { background = false, ...options } = {}) {
  const finish = background ? null : startRequestProgress();
  try {
    return await requestJson(path, options);
  } finally {
    finish?.();
  }
}

async function requestJson(path, { method = "GET", data } = {}) {
  method = method.toUpperCase();
  const authPath = path.split(/[?#]/, 1)[0],
    authMutation =
      method === "POST" &&
      ["/api/auth/sign-in", "/api/auth/sign-out"].includes(authPath);
  if (authMutation) {
    state.supportDraft = null;
    state.clientReplyDraft = null;
    state.clientSupportRequestDraft = null;
  }
  const requestOwner = {
    session: state.session,
    epoch: state.sessionEpoch,
    generation: state.generation,
    scope: authMutation ? sessionScope.replace() : sessionScope.capture(),
  };
  const assertScope = () => {
    // Auth responses can already have changed the shared HttpOnly cookie. They must
    // settle below even when their original private UI owner is no longer current.
    if (authMutation) return;
    if (
      state.sessionEpoch !== requestOwner.epoch ||
      !sessionScope.isCurrent(requestOwner.scope)
    ) {
      if (
        state.session === requestOwner.session &&
        state.sessionEpoch === requestOwner.epoch
      )
        invalidateSharedSession();
      throw Object.assign(
        Error("Your session changed in another tab. Please sign in again."),
        { status: 401, code: "SESSION_CONTEXT_CHANGED" },
      );
    }
  };
  let settlement;
  const settleAuth = () => {
    if (!authMutation || settlement) return;
    const eligible =
      state.sessionEpoch === requestOwner.epoch &&
      state.generation === requestOwner.generation &&
      sessionScope.isCurrent(requestOwner.scope);
    const scope = sessionScope.replace();
    settlement = { eligible, scope };
    if (authPath === "/api/auth/sign-out" || !eligible) {
      if (authPath === "/api/auth/sign-out") state.pending = null;
      invalidateSharedSession();
    }
  };
  const perform = async () => {
    let response, body;
    try {
      response = await fetch(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        ...(data !== undefined
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(data),
            }
          : {}),
      });
    } catch (error) {
      settleAuth();
      assertScope();
      throw error;
    }
    // The browser applies Set-Cookie at headers, before JSON can finish or fail.
    settleAuth();
    assertScope();
    try {
      body = await response.json();
    } catch {
      assertScope();
      throw Object.assign(Error("The response could not be confirmed."), {
        code: "UNCONFIRMED_RESPONSE",
      });
    }
    assertScope();
    if (
      !response.ok ||
      !body ||
      typeof body !== "object" ||
      body.ok === false
    ) {
      const error = Object.assign(
        Error(
          body?.code === "TENANT_SCOPE_DENIED"
            ? "This practice is no longer available to this account."
            : response.status === 401
              ? "Please sign in again."
              : requestOwner.session?.actor.role === "client" &&
                  (path.startsWith("/api/storage/") || path === "/api/command")
                ? clientActionProblem(body?.code)
                : (body?.code ?? "The action could not be confirmed."),
        ),
        { code: body?.code, status: response.status, field: body?.field },
      );
      if (
        !authMutation &&
        response.status === 401 &&
        requestOwner.session?.actor.role === "client" &&
        state.session === requestOwner.session &&
        state.sessionEpoch === requestOwner.epoch
      ) {
        sessionScope.replace();
        expireClient(error.message);
      }
      throw error;
    }
    return body;
  };
  if (!authMutation) return perform();
  let body, error;
  try {
    body = await perform();
  } catch (failure) {
    error = failure;
  } finally {
    settleAuth();
  }
  // Body completion is ordinary UI data ownership, not another cookie mutation.
  // Never re-announce an old body after a later legitimate sign-in has completed.
  const current =
    settlement.eligible &&
    state.sessionEpoch === requestOwner.epoch &&
    state.generation === requestOwner.generation &&
    sessionScope.isCurrent(settlement.scope);
  return { authMutation: true, body, error, current, scope: settlement.scope };
}
async function health() {
  try {
    const r = await fetch("/api/health", {
      credentials: "same-origin",
      cache: "no-store",
    });
    state.health = await r.json();
  } catch {
    state.health = { ready: false, dependencies: { portal: "unavailable" } };
  } finally {
    const form = document.querySelector("#sign-in");
    if (form) {
      form.querySelector("button[type=submit]").disabled =
        !state.health?.ready || state.signingIn;
      const panel = document.querySelector(".integration-health");
      if (panel) panel.innerHTML = loginHealth();
    }
  }
}
function invalidateSharedSession() {
  state.supportDraft = null;
  state.clientReplyDraft = null;
  state.clientSupportRequestDraft = null;
  state.sessionEpoch++;
  state.generation++;
  state.pendingRead = null;
  state.signingIn = null;
  // Preserve an existing private-entry form. A cold connection screen must instead
  // become a usable sign-in screen, never remain on a cancelled initialization.
  const form = document.querySelector("#sign-in");
  if (!state.session && form) {
    clearClient();
    form.querySelector("button[type=submit]").disabled = !state.health?.ready;
    return;
  }
  expireClient("Your session changed in another tab. Please sign in again.");
}
function expireClient(message = "Please sign in again.") {
  state.generation++;
  dialog.close();
  login(message);
  app.querySelector("#main")?.focus();
}
function clearClient() {
  clientMenu.dispose();
  state.clientProviderDraft = null;
  state.clientReplyDraft = null;
  state.clientSupportRequestDraft = null;
  state.notificationsOpen = false;
  readEpoch++;
  state.presentationOwner = null;
  state.clientData = null;
  state.clientDataKey = null;
  state.viewModel = null;
  clearInterval(state.clientDataRefreshTimer);
  state.clientDataRefreshTimer = null;
  state.refreshError = "";
  state.providerPage = 0;
  state.providerListScroll = null;
  state.payerPage = 0;
  state.providerSearch = "";
  state.payerSearch = "";
  state.providerNeedsDocumentsOnly = false;
  state.localDocumentFilter = "all";
  state.localDocumentSearch = "";
  state.localDocumentPage = 0;
  state.activityPage = 0;
  state.activityFilter = "all";
  state.activitySearch = "";
  state.expandedProviderWorkId = null;
  state.applicationPages = { all: 0, sent: 0, confirmed: 0, effective: 0 };
  clientCache.clear();
  clearTimeout(expiryTimer);
  expiryTimer = null;
  bootstrapRead = null;
}
function loginHealth() {
  return state.health?.ready
    ? ""
    : "Sign-in is temporarily unavailable. Please try again later.";
}
function login(message = "") {
  state.supportDraft = null;
  clearClient();
  state.pendingRead = null;
  state.session = null;
  if (document.body?.dataset) {
    document.body.dataset.interface = "client";
    document.body.dataset.role = "client";
  }
  state.workspace = null;
  state.model = null;
  state.feedback?.dispose();
  state.feedback = null;
  document.querySelector("body > .mobile-nav")?.remove();
  app.innerHTML = `
    <main id="main" class="portal-login-page" tabindex="-1">
      <section class="integration-login" aria-labelledby="portal-login-title">
        <header class="portal-login-header">
          <img class="portal-login-logo" src="/assets/phorzen-logo.png" alt="Phorzen">
          <h1 id="portal-login-title">Sign in to your portal</h1>
        </header>
        <div class="portal-login-content">
          ${message ? `<p class="integration-error" role="alert">${esc(message)}</p>` : ""}
          <form id="sign-in" class="portal-form">
            <div class="portal-login-field">
              <label for="email">Email address</label>
              <input id="email" name="email" type="email" autocomplete="username" maxlength="320" aria-describedby="email-error" required>
              <small id="email-error" class="portal-field-error"></small>
            </div>
            <div class="portal-login-field">
              <label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="current-password" maxlength="512" aria-describedby="password-error" required>
              <small id="password-error" class="portal-field-error"></small>
            </div>
            <button class="c6-primary" type="submit" ${state.health?.ready ? "" : "disabled"}>Sign in ${icon("arrow")}</button>
            <p id="sign-in-error" role="alert"></p>
          </form>
          <p class="c6-footnote">For help with your sign-in email or password, contact your portal administrator.</p>
          <div class="integration-health" role="status">${loginHealth()}</div>
        </div>
      </section>
    </main>`;
}
function clientUnavailable(error) {
  document.querySelector("body > .mobile-nav")?.remove();
  app.innerHTML = `<main id="main" tabindex="-1"><section class="integration-record portal-loading" role="alert"><h1>${error.status === 403 ? "Page unavailable" : "Information temporarily unavailable"}</h1><p>${error.status === 403 ? "This account can’t access this page. Return to Overview, or contact your portal administrator if you need access." : "We couldn’t retrieve the latest information. Please try again in a moment."}</p>${error.status === 403 ? "" : button("Try again", "reload")}${link("Return to overview", "home")}</section>${recovery()}</main>`;
}
function gauge(checks) {
  const ticks = Array.from({ length: 61 }, (_, i) => {
    const a = Math.PI + (Math.PI * i) / 60,
      outer = 133,
      inner = i % 5 === 0 ? 111 : 118;
    const x = (r) => (160 + Math.cos(a) * r).toFixed(2),
      y = (r) => (157 + Math.sin(a) * r).toFixed(2);
    return `<line x1="${x(inner)}" y1="${y(inner)}" x2="${x(outer)}" y2="${y(outer)}"/>`;
  }).join("");
  return `<div class="r8-gauge r9-gauge" role="progressbar" aria-label="Verified document preparation" aria-valuemin="0" aria-valuemax="${checks.total}" aria-valuenow="${checks.approved}" aria-valuetext="${checks.approved} of ${checks.total} document checks verified; not payer approval"><svg viewBox="0 0 320 180" aria-hidden="true"><defs><mask id="r9-gauge-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="320" height="180"><path d="M37 157 A123 123 0 0 1 283 157" pathLength="100" stroke="white" stroke-width="40" fill="none" stroke-dasharray="${checks.percent} 100"/></mask></defs><g class="r9-gauge-ticks">${ticks}</g><g class="r9-gauge-active" mask="url(#r9-gauge-mask)">${ticks}</g></svg><div class="r8-gauge-value r9-gauge-value" aria-hidden="true"><strong>${checks.percent}<span>%</span></strong><span>document preparation</span></div></div>`;
}
function stats(m, interactive = true) {
  return `<div class="r12-milestone-rail" aria-label="Separate enrollment milestones">${[
    ["sent", "Sent"],
    ["confirmed", "Confirmed"],
    ["effective", "In network"],
  ]
    .map(([key, label]) => {
      const body = `<span class="r12-milestone-icon">${icon(key === "effective" ? "check" : "docs")}</span><span class="r12-milestone-label">${label}</span><strong>${m.milestones[key]}</strong><progress value="${m.milestones[key]}" max="${Math.max(1, m.milestones.total)}" aria-label="${m.milestones[key]} of ${m.milestones.total} ${label}"></progress>`;
      return interactive
        ? `<a class="r12-milestone" href="#/client/applications?milestone=${key}">${body}</a>`
        : `<div class="r12-milestone">${body}</div>`;
    })
    .join("")}</div>`;
}
function providerScope(m, p) {
  const ids = new Set(p.applications.map((a) => a.id)),
    requirements = m.requirements.filter((r) =>
      r.applicationIds.some((id) => ids.has(id)),
    ),
    approved = requirements.filter(
      (r) => r.status === "approved" && r.approvedVersionId,
    ).length;
  const milestones = {
    ...Object.fromEntries(
      Object.keys(milestoneLabels).map((k) => [
        k,
        milestoneApplications(p.applications, k).length,
      ]),
    ),
    total: p.applications.length,
  };
  const history = m.history.filter((e) =>
    e.displayContext?.applicationIds?.some((id) => ids.has(id)),
  );
  const records = history.map((e) => ({
    at: e.at,
    recordedAt: e.recordedAt,
    summary: e.summary,
    reference: e.reference,
    payer: e.displayContext.payers.join(", "),
  }));
  records.push(
    ...p.applications
      .filter(
        (a) =>
          !history.some((e) => e.displayContext.applicationIds.includes(a.id)),
      )
      .flatMap((a) => [
        ...(a.lifecycle?.followups ?? []).map((f) => ({
          at: f.occurredAt,
          summary: f.summary,
          reference: f.reference,
          payer: a.payer,
        })),
        ...(a.lifecycle?.submission
          ? [
              {
                at: a.lifecycle.submission.occurredAt,
                summary: "Application sent",
                payer: a.payer,
              },
            ]
          : []),
        ...(a.lifecycle?.outcomes ?? []).map((o) => ({
          at: o.occurredAt,
          summary: o.summary,
          reference: o.reference,
          payer: a.payer,
        })),
      ]),
  );
  for (const r of requirements.filter(
    (r) => !history.some((e) => e.displayContext.requirementId === r.id),
  ))
    for (const v of r.versions)
      records.push({
        at: v.receivedAt,
        summary: `${r.title} · version ${v.number} received`,
      });
  const seen = new Set();
  for (let i = records.length - 1; i >= 0; i--) {
    const key = JSON.stringify(records[i]);
    if (seen.has(key)) records.splice(i, 1);
    else seen.add(key);
  }
  records.reverse();
  records.sort(
    (a, b) =>
      (b.at ?? "").localeCompare(a.at ?? "") ||
      (b.recordedAt ?? b.at ?? "").localeCompare(a.recordedAt ?? a.at ?? ""),
  );
  return {
    requirements,
    checks: {
      approved,
      total: requirements.length,
      percent: requirements.length
        ? Math.round((100 * approved) / requirements.length)
        : 0,
    },
    milestones,
    records,
    need: requirements.find((r) => documentRequestState(m, r).needsClient),
  };
}
function preparation(checks, compact = false) {
  return `<div class="c6-checkbar r11-checkbar"><div><span>File preparation</span><strong>${checks.percent}%</strong></div><progress max="${Math.max(1, checks.total)}" value="${checks.approved}" aria-label="${checks.approved} of ${checks.total} document checks verified; not payer approval"></progress>${compact ? "" : `<details><summary>What this progress includes</summary><p>${checks.approved} of ${checks.total} exact document requirements verified. Receipt awaiting review is separate from approval. Payer outcomes remain separate.</p></details>`}</div>`;
}
const pageSize = 5;
function pageControls(action, label, page, count, filter = "") {
  const pages = Math.ceil(count / pageSize);
  if (pages <= 1) return "";
  const first = page * pageSize + 1,
    last = Math.min(first + pageSize - 1, count);
  return `<nav class="portal-pagination" aria-label="${label} pages"><button type="button" data-action="${action}" data-filter="${esc(filter)}" data-id="previous" ${page === 0 ? "disabled" : ""}>Previous</button><span>Showing ${first}–${last} of ${count}</span><button type="button" data-action="${action}" data-filter="${esc(filter)}" data-id="next" ${page >= pages - 1 ? "disabled" : ""}>Next</button></nav>`;
}
function clientApplicationsPage(m, filter) {
  const key = filter ?? "all",
    matching = milestoneApplications(m.applications, filter),
    maxPage = Math.max(0, Math.ceil(matching.length / pageSize) - 1),
    page = Math.min(state.applicationPages[key] ?? 0, maxPage),
    visible = matching.slice(page * pageSize, (page + 1) * pageSize);
  state.applicationPages[key] = page;
  return `<header class="c6-page-title">${link("← Providers", "providers")}<h1>${filter ? esc(milestoneLabels[filter]) + " enrollments" : "Payer enrollments"}</h1><p>${matching.length} ${matching.length === 1 ? "enrollment" : "enrollments"}</p></header>${applicationRows(visible, filter, m)}${pageControls("client-application-page", filter ? milestoneLabels[filter] : "Payer enrollment", page, matching.length, key)}`;
}
function filteredProviders(m) {
  const query = state.providerSearch.trim().toLocaleLowerCase();
  return m.providers.filter(
    (p) =>
      (!state.providerNeedsDocumentsOnly || !!providerScope(m, p).need) &&
      (!query ||
        [p.name, p.type, ...p.applications.flatMap((a) => [a.payer, a.state])]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query)),
  );
}
function filteredApplications(m) {
  const query = state.payerSearch.trim().toLocaleLowerCase();
  return query
    ? m.applications.filter((a) =>
        [a.payer, a.provider, a.state, a.status]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query),
      )
    : m.applications;
}
function searchInput(key, label, placeholder, value) {
  return `<label class="portal-list-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input type="search" data-list-search="${key}" aria-label="${label}" placeholder="${placeholder}" value="${esc(value)}" autocomplete="off"></label>`;
}
function providerFilter(m) {
  const needs = m.providers.filter((p) => providerScope(m, p).need).length;
  return `<label class="portal-provider-filter"><span>Filter providers</span><select data-provider-filter aria-label="Filter providers"><option value="all" ${state.providerNeedsDocumentsOnly ? "" : "selected"}>All providers (${m.providers.length})</option><option value="needs-documents" ${state.providerNeedsDocumentsOnly ? "selected" : ""}>Needs documents (${needs})</option></select></label>`;
}
function clientSummary(m) {
  const needs = m.providers.filter((p) => providerScope(m, p).need).length;
  return `<section class="portal-overview-summary" aria-label="Practice summary"><button type="button" data-summary-target="providers" aria-label="Go to provider list"><span>Providers</span><strong>${m.providers.length}</strong><small>In your practice</small></button><button type="button" data-summary-target="payers" aria-label="Go to payer enrollments"><span>Payer enrollments</span><strong>${m.applications.length}</strong><small>Tracked separately</small></button><button type="button" data-summary-target="needs-documents" class="${needs ? "has-attention" : ""}" aria-label="Show providers needing documents"><span>Providers needing documents</span><strong>${needs}</strong><small>${needs ? "Need your documents" : "None currently needed"}</small></button></section>`;
}
function providerCard(m, provider) {
  const scope = providerScope(m, provider);
  const initials = provider.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
  const regions = [
    ...new Set(provider.applications.map((application) => application.state)),
  ].join(", ");
  const payers = [
    ...new Set(provider.applications.map((application) => application.payer)),
  ].join(", ");
  const latestRecord = scope.records[0];
  const count = provider.applications.length;
  const details = [
    provider.type === "clinic" ? "Clinic" : "",
    regions,
    `${count} payer enrollment${count === 1 ? "" : "s"}`,
  ].filter(Boolean);

  const content = `
    <div class="r8-payer-top">
      <span class="portal-avatar" aria-hidden="true">${esc(initials)}</span>
      <span>
        <h3>${esc(provider.name)}</h3>
        <small>${esc(details.join(" · "))}</small>
      </span>
      <span class="r12-card-chevron">${icon("arrow")}</span>
    </div>
    ${payers ? `<p class="portal-provider-payers">${esc(payers)}</p>` : ""}
    ${preparation(scope.checks, true)}
    ${stats(scope, false)}
    <p class="r8-last-movement">
      ${scope.need ? `${esc(scope.need.title)} needed` : "Each payer’s outcome is tracked separately."}
    </p>
    <div class="portal-card-update">
      <span class="r13-section-label">Recorded update</span>
      <p>${latestRecord ? esc(latestRecord.summary) : "No completed payer update recorded yet."}</p>
      ${latestRecord?.at ? `<time>${esc(date(latestRecord.at))}</time>` : ""}
    </div>`;

  return link(
    content,
    "provider",
    provider.id,
    "portal-provider-card r8-payer-card r12-standard-card r13-report-card r11-provider-card",
  );
}

function cards(m) {
  const allProviders = filteredProviders(m),
    allApplications = filteredApplications(m),
    providerPages = Math.max(1, Math.ceil(allProviders.length / pageSize)),
    payerPages = Math.max(1, Math.ceil(allApplications.length / pageSize));
  state.providerPage = Math.min(state.providerPage, providerPages - 1);
  state.payerPage = Math.min(state.payerPage, payerPages - 1);
  const providers = allProviders.slice(
      state.providerPage * pageSize,
      (state.providerPage + 1) * pageSize,
    ),
    applications = allApplications.slice(
      state.payerPage * pageSize,
      (state.payerPage + 1) * pageSize,
    );
  const providerFiltered =
      state.providerSearch.trim() || state.providerNeedsDocumentsOnly,
    providerCount = providerFiltered
      ? `${allProviders.length} of ${m.providers.length} providers`
      : `${m.providers.length} provider${m.providers.length === 1 ? "" : "s"}`;
  const payerCount = state.payerSearch.trim()
      ? `${allApplications.length} of ${m.applications.length}`
      : `${m.applications.length}`,
    addProviderButton =
      route(location.hash).page === "providers"
        ? `<button type="button" class="c6-primary portal-add-provider-button" data-action="add-client-provider"><span aria-hidden="true">+</span> Add provider</button>`
        : "";
  return `<section id="provider-list" class="r8-provider-section r15-material-section"><div class="r15-material-backdrop r15-material-ribbon" aria-hidden="true"></div><div class="c6-section-heading portal-provider-heading"><div><h2>Your providers</h2><span>${providerCount}</span></div>${addProviderButton}</div><div class="portal-list-tools">${searchInput("providers", "Search providers", "Provider, payer or state", state.providerSearch)}${providerFilter(m)}</div><div class="portal-provider-grid" role="region" aria-label="Provider progress">${
    providers.map((provider) => providerCard(m, provider)).join("") ||
    (providerFiltered
      ? `<div class="c6-empty"><p>No providers match this search and filter.</p>${button("Clear search and filter", "reset-provider-filters", "", "c6-text-link")}</div>`
      : '<p class="portal-search-empty">No providers have been added yet.</p>')
  }</div>${pageControls("client-provider-page", "Provider", state.providerPage, allProviders.length)}</section><section id="payer-list" class="r8-payers r15-material-section"><div class="r15-material-backdrop r15-material-fins" aria-hidden="true"></div><div class="c6-section-heading"><h2>Payer enrollments</h2><span>${payerCount}</span></div>${searchInput("payers", "Search payer enrollments", "Search by payer, provider, or state", state.payerSearch)}${applications.length ? applicationRows(applications, undefined, m) : state.payerSearch.trim() ? '<p class=\"portal-search-empty\">No payer enrollments match your search.</p>' : "<p>No payer enrollments are available.</p>"}${applications.length ? pageControls("client-payer-page", "Payer enrollment", state.payerPage, allApplications.length) : ""}</section>`;
}
function portalResponseNeeded(request) {
  const status = String(request.status ?? "").trim().toLowerCase().replaceAll("_", " ");
  return !request.resolvedAt && ["pending", "action required", "requested"].includes(status);
}
function homeActionItems(m, pendingCodeRequests) {
  const items = [];
  const documentsNeeded =
    m.documentProgress?.needsAction ??
    m.requirements.filter(
      (request) => documentRequestState(m, request).needsClient,
    ).length;
  if (documentsNeeded) {
    const title = `${documentsNeeded} document${documentsNeeded === 1 ? " needs" : "s need"} your attention`;
    items.push(
      m.databaseRecords
        ? button(
            title + icon("arrow"),
            "local-doc-summary",
            "action",
            "portal-home-action",
          )
        : link(title + icon("arrow"), "documents", "", "portal-home-action"),
    );
  }

  for (const request of m.portalCredentials ?? []) {
    if (!portalResponseNeeded(request)) continue;
    const title = (request.hasResponse ? "Update " : "Provide ") + esc(request.fieldName);
    items.push(
      request.providerId
        ? link(
            title + icon("arrow"),
            "provider",
            request.providerId,
            "portal-home-action",
          )
        : button(
            title + icon("arrow"),
            "focus-home-access",
            request.id,
            "portal-home-action",
          ),
    );
  }

  for (const request of pendingCodeRequests) {
    const title = `${request.codeSubmittedAt ? "Provide a new verification code" : "Provide verification code"} for ${esc(request.portal)}`;
    items.push(
      request.providerId
        ? link(
            title + icon("arrow"),
            "provider",
            request.providerId,
            "portal-home-action",
          )
        : button(
            title + icon("arrow"),
            "focus-home-access",
            request.id,
            "portal-home-action",
          ),
    );
  }

  for (const thread of m.threads ?? []) {
    if (thread.status === "waiting-on-client")
      items.push(
        link(
          "Reply to " + esc(thread.subject) + icon("arrow"),
          "support",
          thread.id,
          "portal-home-action",
        ),
      );
  }

  return items.length
    ? `<section class="portal-home-actions" aria-labelledby="portal-home-actions-title">
    <h2 id="portal-home-actions-title">Needs your action</h2>
    <ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>
  </section>`
    : "";
}

function home(m) {
  const task = requestedDocumentAction(m),
    latest = m.latest,
    progress = m.documentProgress;
  const nextTitle = task
    ? (m.requirements.find((r) => r.id === task.requirementId)?.title ??
      "Requested document")
    : progress?.needsAction
      ? `${progress.needsAction} document${progress.needsAction === 1 ? " needs" : "s need"} your attention`
      : progress?.awaitingReview
        ? `${progress.awaitingReview} document${progress.awaitingReview === 1 ? "" : "s"} awaiting review`
        : "Your team is handling the next step";
  const needsAttention = Boolean(task || progress?.needsAction);
  const underReview = !needsAttention && Boolean(progress?.awaitingReview);
  const category = needsAttention
    ? "Action required"
    : underReview
      ? "Document review"
      : "Your next step";
  const nextAction = task
    ? button("Review document request " + icon("arrow"), "action", task.id)
    : progress?.needsAction
      ? button(
          "Review required documents " + icon("arrow"),
          "local-doc-summary",
          "action",
          "c6-primary",
        )
      : underReview
        ? button(
            "View review status " + icon("arrow"),
            "local-doc-summary",
            "review",
            "c6-primary",
          )
        : link("View your applications " + icon("arrow"), "applications");
  const note = progress
    ? `${progress.approved} approved · ${progress.needsAction} need documents · ${progress.awaitingReview} awaiting review`
    : task
      ? "Use the included demo copy for this request. Your team reviews it next."
      : m.requirements.some((r) => documentRequestState(m, r).pending)
        ? "Your document is received and awaiting review."
        : "Recorded payer updates will appear here.";
  const pendingCodeRequests = (m.codeRequests ?? []).filter(portalResponseNeeded);
  const practiceCredentialRequests = (m.portalCredentials ?? []).filter(
    (request) => !request.providerId,
  );
  const practiceCodeRequests = pendingCodeRequests.filter(
    (request) => !request.providerId,
  );
  // Keep progress, payer outcomes, and the user's next action distinct.
  return `
    ${homeActionItems(m, pendingCodeRequests)}
    <div class="r11-hero-surface r12-infused portal-hero">
      <section class="r12-first-screen" aria-label="Practice enrollment progress">
        <div class="r12-main-reading">
          <div class="r12-dominant-gauge">
            ${latest ? button(`<span class="r15-update-check">${icon("check")}</span><span>${esc(latest.summary)}</span>`, "latest", latest.id, "r15-latest-line") : '<p class="r15-latest-line r15-no-update">No recorded update yet</p>'}
            <h1 class="sr-only">Your enrollment progress</h1>
            ${gauge(m.checks)}
            <p class="r9-gauge-caption"><strong>${m.checks.approved} of ${m.checks.total}</strong> document checks verified</p>
          </div>
          <div class="r13-progress-tools">
            ${button("About this progress " + icon("help"), "progress", "", "c6-text-link")}
            ${button("Updates " + icon("history"), "updates", "", "c6-text-link")}
          </div>
        </div>
        <div class="r12-hero-stages">
          <p class="r12-scope-caption">${m.applications.length} payer enrollments · each outcome stays separate</p>
          ${stats(m)}
        </div>
      </section>
      <section class="r12-instant-actions" aria-label="Current action">
        ${
          needsAttention || underReview
            ? `
          <div class="r11-current-task portal-next-step${needsAttention ? " is-action" : ""}">
            <div class="portal-next-step-heading">
              <span class="portal-next-step-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  ${needsAttention ? '<path d="M10.3 4.8a2 2 0 0 1 3.4 0l7.3 12.6a2 2 0 0 1-1.7 3H4.7a2 2 0 0 1-1.7-3zM12 9v4m0 3.5v.1"/>' : '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.8"/>'}
                </svg>
              </span>
              <div>
                <p class="portal-next-step-category">${category}</p>
                <h2>${esc(nextTitle)}</h2>
              </div>
            </div>
            <p class="portal-next-step-detail">${underReview ? "Your team is reviewing your uploads. You’re all set for now." : esc(note)}</p>
            ${nextAction}
          </div>`
            : `
          <div class="r11-current-task">
            <p class="c6-state-label">${category}</p>
            <h2>${esc(nextTitle)}</h2>
            ${nextAction}
            <p class="c6-footnote">${esc(note)}</p>
          </div>`
        }
      </section>
    </div>
    <section id="portal-home-access" class="portal-home-access" tabindex="-1" aria-label="Portal access requests">
      <header class="portal-home-access-heading"><p class="c6-overline">Account tasks</p><h2>Portal access</h2><p>Requests from your credentialing team appear here.</p></header>
      <div class="portal-home-access-grid">
        <article class="portal-home-access-card"><div class="portal-home-access-title"><span class="portal-home-access-icon" aria-hidden="true">ID</span><div><h3>Portal credentials</h3><p>Secure details requested for your practice.</p></div></div><div class="portal-access-list">${practiceCredentialRequests.length ? practiceCredentialRequests.map(portalCredentialCard).join("") : '<p class="portal-home-access-empty">No credential requests right now.</p>'}</div></article>
        <article class="portal-home-access-card${pendingCodeRequests.length ? " portal-home-code-pending" : ""}"><div class="portal-home-access-title"><span class="portal-home-access-icon" aria-hidden="true">${icon("message")}</span><div><h3>${pendingCodeRequests.length ? "Verification code needed" : "Verification codes"}</h3><p>${pendingCodeRequests.length ? "Your team is waiting for a sign-in code." : "One-time code requests will appear here."}</p></div></div><div class="portal-access-list">${pendingCodeRequests.length ? pendingCodeRequests.map((request) => (request.providerId ? `<a class="portal-home-code-link" href="#/client/provider/${encodeURIComponent(request.providerId)}">${esc(request.portal)} · ${esc(request.provider)} ${icon("arrow")}</a>` : codeRequestCard(request))).join("") : practiceCodeRequests.length ? practiceCodeRequests.map(codeRequestCard).join("") : '<p class="portal-home-access-empty">No verification code requests right now.</p>'}</div></article>
      </div>
    </section>
    ${clientSummary(m)}
    ${cards(m)}`;
}
function profileSettingsPage(m) {
  const profile = state.clientData?.practice ?? m.practice;
  return `<div class="c6-page-title profile-settings-title"><a class="c6-text-link" href="#/client/home">${icon("arrow")} Back to overview</a><p class="c6-overline">Account</p><h1>Settings &amp; Profile</h1><p>Manage your contact and practice information.</p></div><section class="c6-profile-settings-card"><form id="profile-settings-form" class="portal-form"><label for="profile-email">Email address</label><input id="profile-email" name="email" type="email" value="${esc(profile.email ?? "")}" readonly aria-describedby="profile-email-note"><small id="profile-email-note">Your sign-in email cannot be changed here.</small><label for="profile-full-name">Full name <span>Required</span></label><input id="profile-full-name" name="fullName" maxlength="120" autocomplete="name" value="${esc(profile.clientName ?? m.actor.name)}" aria-describedby="profile-full-name-error" required><small id="profile-full-name-error" class="portal-field-error"></small><label for="profile-company-name">Practice / company name <span>Required</span></label><input id="profile-company-name" name="companyName" maxlength="160" autocomplete="organization" value="${esc(profile.name ?? "")}" aria-describedby="profile-company-name-error" required><small id="profile-company-name-error" class="portal-field-error"></small><div class="profile-settings-grid"><div><label for="profile-npi">NPI number</label><input id="profile-npi" aria-describedby="profile-npi-note profile-npi-error" name="npi" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" value="${esc(profile.npi ?? "")}" placeholder="10-digit NPI"><small id="profile-npi-note">Enter a 10-digit NPI, or leave blank.</small><small id="profile-npi-error" class="portal-field-error"></small></div><div><label for="profile-tax-id">Tax ID</label><input id="profile-tax-id" name="taxId" maxlength="32" value="${esc(profile.taxId ?? "")}" placeholder="Practice Tax ID" aria-describedby="profile-tax-id-error"><small id="profile-tax-id-error" class="portal-field-error"></small></div></div><div class="profile-settings-security"><span class="profile-settings-security-icon">${icon("settings")}</span><div><strong>Account security</strong><p>Contact your portal administrator for help changing your password or sign-in email.</p></div></div><p class="profile-settings-feedback" id="profile-settings-feedback" role="status" aria-live="polite"></p><button class="c6-primary" type="submit">Save changes ${icon("arrow")}</button></form></section><section class="c6-profile-settings-card c6-notification-preferences"><div><h2>Notification Preferences</h2><p>Choose which optional updates you’re interested in. Your choices are saved to your profile.</p></div><a class="c6-primary" href="#/client/settings/notifications">Manage ${icon("arrow")}</a></section>`;
}
function notificationPreferencesPage(m) {
  const profile = state.clientData?.practice ?? m.practice,
    preferences = profile.notificationPreferences ?? {},
    option = (key, title, description) =>
      `<label class="notification-pref-row"><span><strong>${title}</strong><small>${description}</small></span><input class="notification-pref-switch" type="checkbox" name="${key}" ${preferences[key] === true ? "checked" : ""}></label>`;
  return `<div class="c6-page-title profile-settings-title"><a class="c6-text-link" href="#/client/settings">${icon("arrow")} Back to Settings</a><p class="c6-overline">Account</p><h1>Notification Preferences</h1><p>Your preferences are saved to your profile. Email and browser push delivery are unavailable.</p></div><section class="c6-profile-settings-card notification-preferences-card"><p class="notification-pref-note">These choices cover optional updates. View in-app alerts in Notifications and track document requests and reviews in Documents.</p><form id="notification-preferences-form" class="portal-form">${option("weeklyProgressDigest", "Weekly Progress Digest", "A weekly summary of credentialing progress and outstanding tasks.")}${option("marketingUpdates", "Marketing & Updates", "News about Phorzen features and company updates.")}${option("surveysFeedback", "Surveys & Feedback", "Occasional requests to share feedback about your experience.")}<p class="profile-settings-feedback" id="profile-settings-feedback" role="status" aria-live="polite"></p><button class="c6-primary" type="submit">Save Preferences</button></form></section>`;
}
function payerNextStep(application, m) {
  const related = m.requirements.filter((request) =>
    request.applicationIds.includes(application.id),
  );
  if (related.some((request) => documentRequestState(m, request).needsClient))
    return "Review the requested documents.";
  if (application.paused) return "Your team will update you when work resumes.";
  const status = String(application.status ?? "").toLowerCase();
  if (
    application.networkParticipation === "non_par" ||
    ["denied", "rejected", "closed"].includes(status)
  )
    return "Contact your credentialing team with questions about this outcome.";
  if (
    application.lifecycle?.effective?.state === "active" ||
    status === "in network"
  )
    return "No action needed. Participation is active.";
  if (
    application.lifecycle?.effective?.state === "verified-future" ||
    status === "confirmed"
  )
    return application.lifecycle?.effective?.effectiveAt
      ? "Wait for participation to take effect."
      : "Your team will verify when participation takes effect.";
  if (application.lifecycle?.submission || status === "sent")
    return "Your team is waiting for the payer’s response.";
  if (["pending", "not started", "in progress"].includes(status))
    return "Your team is preparing this enrollment.";
  return "Check enrollment details for the latest instructions.";
}

function payerProgress(application, m) {
  const updates = [
    application.updatedAt,
    application.lifecycle?.submission?.occurredAt,
    ...(application.lifecycle?.followups ?? []).map(
      (event) => event.occurredAt,
    ),
    ...(application.lifecycle?.outcomes ?? []).map(
      (event) => event.occurredAt,
    ),
    ...m.history
      .filter(
        (event) =>
          event.displayContext?.category === "enrollment" &&
          event.displayContext.applicationIds?.includes(application.id),
      )
      .map((event) => event.at),
  ];
  const latest = updates
    .filter((value) => value && Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const effectiveAt = application.lifecycle?.effective?.effectiveAt;
  return `<dl class="portal-payer-progress">
    <div><dt>Next step</dt><dd>${esc(payerNextStep(application, m))}</dd></div>
    <div><dt>Last update</dt><dd>${latest ? `<time datetime="${esc(latest)}">${esc(date(latest))}</time>` : "No update recorded"}</dd></div>
    <div><dt>Effective date</dt><dd>${effectiveAt ? `<time datetime="${esc(effectiveAt)}">${esc(date(effectiveAt))}</time>` : "Not recorded"}</dd></div>
  </dl>`;
}

function applicationRows(applications, filter, m) {
  const rows = applications.map((application) => {
    const checkpoints = [
      { label: "Sent", recorded: !!application.lifecycle?.submission },
      {
        label: "Confirmed",
        recorded: ["verified-future", "active"].includes(
          application.lifecycle?.effective?.state,
        ),
      },
      {
        label: "In network",
        recorded: application.lifecycle?.effective?.state === "active",
      },
    ];
    const checkpointMarkup = checkpoints
      .map(
        ({ label, recorded }) => `
          <span class="${recorded ? "is-recorded" : ""}">
            ${icon(recorded ? "check" : "docs")}${label}
            <small>${recorded ? "Recorded" : "Not recorded"}</small>
          </span>`,
      )
      .join("");
    const content = `
      <div class="r8-payer-top">
        <span class="portal-payer-symbol" aria-hidden="true">${esc(application.payer.slice(0, 1))}</span>
        <span>
          <h3>${esc(application.payer)}</h3>
          <small>${esc(application.provider)} · ${esc(application.state)}</small>
        </span>
        <span class="r12-card-chevron">${icon("arrow")}</span>
      </div>
      <div class="portal-card-stage">
        <span class="r13-section-label">Current stage</span>
        <strong>${esc(application.status)}</strong>
      </div>
      ${payerProgress(application, m)}
      <div class="portal-checkpoints">${checkpointMarkup}</div>`;

    return link(
      content,
      "application",
      application.id,
      "r13-report-card integration-record portal-enrollment-card",
      filter,
    );
  });

  return `
    <div class="integration-list portal-payer-list">
      ${rows.join("") || '<div class="c6-empty"><p>No applications in this scope.</p></div>'}
    </div>`;
}
function documents(m) {
  if (!m.databaseRecords) return requestsPage(m, clientUi);

  const all = state.clientData?.documents ?? [];
  const statuses = {
    action: {
      label: "Needs action",
      tone: "needed",
      detail: "Upload or update requested",
    },
    review: {
      label: "Awaiting review",
      tone: "review",
      detail: "Your team is reviewing the file",
    },
    approved: {
      label: "Approved",
      tone: "approved",
      detail: "Verified by your team",
    },
    received: { label: "Received", tone: "received" },
    all: {
      label: "All documents",
      tone: "received",
      detail: "View every status",
    },
  };
  const filter = state.localDocumentFilter;
  const search = state.localDocumentSearch.trim().toLocaleLowerCase();
  const categories = all.map((doc) => ({
    doc,
    status: clientDocumentPhase(doc),
  }));
  const filtered = categories
    .filter(({ doc, status }) => {
      const words = `${doc.name} ${doc.provider ?? ""} ${doc.status ?? ""} ${statuses[status]?.label ?? ""}`;
      return (
        (filter === "all" || filter === status) &&
        (!search || words.toLocaleLowerCase().includes(search))
      );
    })
    .sort((a, b) =>
      String(b.doc.updatedAt ?? "").localeCompare(
        String(a.doc.updatedAt ?? ""),
      ),
    );

  const pageSize = 10;
  const pages = Math.ceil(filtered.length / pageSize);
  const page = Math.min(state.localDocumentPage, Math.max(0, pages - 1));
  const start = page * pageSize;
  state.localDocumentPage = page;
  const range = filtered.length
    ? `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length} documents`
    : "0 documents";

  const cards = ["action", "review", "approved", "all"]
    .map((key) => {
      const { label, detail, tone } = statuses[key];
      const count =
        key === "all"
          ? all.length
          : categories.filter(({ status }) => status === key).length;
      return `<button type="button" class="local-doc-summary-card is-${tone}" data-action="local-doc-summary" data-filter="${key}" aria-pressed="${filter === key}" aria-controls="local-doc-history">
      <span class="local-doc-summary-label">${label}</span>
      <strong>${count}</strong><small>${detail}</small>
    </button>`;
    })
    .join("");

  const rows = filtered
    .slice(start, start + pageSize)
    .map(({ doc, status }) => {
      const appearance = statuses[status] ?? {
        label: doc.status || "No status",
        tone: "received",
      };
      const fileUnavailable = doc.hasFile && doc.fileAvailable === false;
      const needsProvider = status === "action" && !doc.providerId;
      const upload =
        status === "action" && doc.providerId
          ? `<button type="button" class="c6-primary" data-action="local-add-document" data-id="${esc(doc.providerId)}" data-document-id="${esc(doc.id)}">Upload document ${icon("arrow")}</button>`
          : "";
      const help = needsProvider
        ? button(
            "Get help with this document",
            "local-document-help",
            doc.id,
            "c6-primary",
          )
        : "";
      const saved =
        doc.hasFile && !fileUnavailable
          ? `<a class="${upload || help ? "c6-text-link" : "c6-primary"}" href="/api/client-data/documents/${encodeURIComponent(doc.id)}" target="_blank" rel="noopener noreferrer">View saved file <span class="sr-only">(opens in a new tab or downloads)</span></a>`
          : "";
      const replace =
        doc.hasFile && doc.required && ["approved", "review"].includes(status)
          ? `<button type="button" class="${fileUnavailable ? "c6-primary" : "c6-text-link"}" data-action="local-replace-document" data-id="${esc(doc.providerId)}" data-document-id="${esc(doc.id)}">Replace document</button>`
          : "";
      const reupload =
        fileUnavailable &&
        !doc.required &&
        doc.providerId
          ? `<button type="button" class="c6-primary" data-action="local-add-document" data-id="${esc(doc.providerId)}">Upload a new copy</button>`
          : "";
      return `<article class="local-doc-row local-doc-record is-${appearance.tone}">
      <div class="local-doc-row-head">
        <strong>${esc(doc.name)}</strong>
        <span class="local-doc-status is-${appearance.tone}">${esc(appearance.label)}</span>
      </div>
      <p>${esc(doc.provider ?? "Practice-wide")} · ${doc.required ? "Required" : "Optional"}${fileUnavailable ? "" : doc.hasFile ? " · File saved" : " · No file attached"}</p>
      ${fileUnavailable ? '<p class="local-doc-unavailable">Saved file unavailable</p>' : ""}
      ${status === "action" && doc.note ? `<p>${esc(doc.note)}</p>` : ""}
      ${doc.comment ? `<p class="local-doc-note">Upload comment: ${esc(doc.comment)}</p>` : ""}
      ${doc.updatedAt ? `<small>Updated ${esc(date(doc.updatedAt))}</small>` : ""}
      ${needsProvider ? '<p class="c6-footnote">Ask your practice team to link this request to a provider so you can upload the file.</p>' : ""}
      ${upload || help || saved || replace || reupload ? `<div class="local-doc-file-actions">${upload}${help}${saved}${replace}${reupload}</div>` : ""}
    </article>`;
    })
    .join("");

  const pagination =
    pages > 1
      ? `<nav class="portal-pagination local-doc-pagination" aria-label="Document pages">
      <button type="button" data-action="local-doc-history-page" data-id="previous" ${page === 0 ? "disabled" : ""}>Previous</button>
      <span>Page ${page + 1} of ${pages}</span>
      <button type="button" data-action="local-doc-history-page" data-id="next" ${page === pages - 1 ? "disabled" : ""}>Next</button>
    </nav>`
      : "";

  return `<div class="c6-page-title">
    <p class="c6-overline">Your file</p><h1>Documents</h1>
    <p>Required documents, saved files, and review status for ${esc(m.practice.name)}.</p>
  </div>
  <section class="local-doc-summary" aria-label="Filter documents by status">${cards}</section>
  <div class="local-doc-progress">
    <div><span>Document checks verified</span><strong>${m.checks.approved} of ${m.checks.total}</strong></div>
    <progress value="${m.checks.approved}" max="${Math.max(1, m.checks.total)}" aria-label="${m.checks.approved} of ${m.checks.total} document checks verified"></progress>
  </div>
  <section id="local-doc-history" class="local-doc-history">
    <div class="c6-section-heading">
      <div><h2>Document history</h2><span>Most recently updated first</span></div>
      ${button("Upload another document", "local-add-document", "", "c6-text-link")}
    </div>
    <div class="portal-list-tools">
      ${searchInput("documents", "Search documents", "Document or provider", state.localDocumentSearch).replace('data-list-search="documents"', "data-local-doc-search")}
      <label class="portal-provider-filter"><span>Filter status</span>
        <select data-local-doc-filter aria-label="Filter documents by status">
          ${["all", "action", "review", "approved", "received"].map((key) => `<option value="${key}" ${filter === key ? "selected" : ""}>${statuses[key].label}</option>`).join("")}
        </select>
      </label>
    </div>
    <p class="local-doc-result-range" role="status">${range}</p>
    ${rows ? `<div class="local-doc-records">${rows}</div>` : '<div class="c6-empty"><p>No documents match this search and filter.</p></div>'}
    ${pagination}
  </section>`;
}
function historyView(m) {
  return historyPage(m, clientUi, {
    page: state.activityPage,
    filter: state.activityFilter,
    search: state.activitySearch,
  });
}
function bindActivityControls() {
  for (const controls of app.querySelectorAll(
    ".activity-filters, .activity-pagination, [data-activity-reset]",
  ))
    controls.addEventListener("click", (event) => {
      const filterButton = event.target.closest?.("[data-activity-filter]"),
        pageButton = event.target.closest?.("[data-activity-page]:enabled"),
        resetButton = event.target.closest?.("[data-activity-reset]");
      if (!filterButton && !pageButton && !resetButton) return;
      event.preventDefault();
      if (!presentationCurrent()) {
        invalidateSharedSession();
        return;
      }
      if (resetButton) {
        state.activitySearch = "";
        state.activityFilter = "all";
        state.activityPage = 0;
      } else if (filterButton) {
        state.activityFilter = filterButton.dataset.activityFilter;
        state.activityPage = 0;
      } else {
        state.activityPage = Number(pageButton.dataset.activityPage);
      }
      render();
      const selector = resetButton
        ? "[data-activity-search]"
        : filterButton
          ? '[data-activity-filter][aria-pressed="true"]'
          : "#client-activity-results";
      app.querySelector(selector)?.focus();
    });
}

function practicePayerDirectory(providers, selected) {
  if (!providers?.length || !selected.payerId) return "";
  const order = ["In network", "Confirmed", "Sent", "In progress", "Pending"];
  const statusFor = (row) => {
    if (row.networkParticipation === "in_network") return "In network";
    const status = String(row.status ?? "").trim();
    return (
      order.find((label) => label.toLowerCase() === status.toLowerCase()) ??
      (status || "Status unavailable")
    );
  };
  const rank = (label) =>
    order.includes(label) ? order.indexOf(label) : order.length;
  const groups = new Map();
  for (const provider of providers) {
    const enrollments = provider.enrollments.filter(
      (row) => row.payerId === selected.payerId,
    );
    if (!enrollments.length) continue;
    const statuses = enrollments.map(statusFor);
    const group =
      order.find((label) => statuses.includes(label)) ?? statuses[0];
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ name: provider.name, enrollments });
  }
  const sections = [...groups].sort(
    ([a], [b]) => rank(a) - rank(b) || a.localeCompare(b),
  );
  const count = sections.reduce((total, [, cards]) => total + cards.length, 0);
  return `<section class="portal-practice-payers" aria-labelledby="practice-payers-heading">
    <header><h2 id="practice-payers-heading">Providers with this payer</h2>
    <p>${count} ${count === 1 ? "provider" : "providers"} linked to ${esc(selected.payer)}</p></header>
    ${sections
      .map(
        ([status, providers]) => `<section class="portal-payer-card-group">
      <h3><span>${esc(status)}</span><small>${providers.length}</small></h3>
      <div class="portal-practice-payer-grid">
        ${providers
          .map(
            ({
              name,
              enrollments,
            }) => `<article class="portal-practice-payer-card${enrollments.some((row) => row.id === selected.id) ? " is-current" : ""}">
          <h4>${esc(name)}</h4>
          ${enrollments
            .map((row) => {
              const detail = [row.plan, row.state]
                .filter(Boolean)
                .map(esc)
                .join(" · ");
              const summary = `<span>${detail || "Enrollment details"}${enrollments.length > 1 ? `<small>${esc(statusFor(row))}</small>` : ""}</span>`;
              return row.id === selected.id
                ? `<p class="portal-practice-payer-row" aria-current="true">${summary}<small>Viewing now</small></p>`
                : link(
                    summary + icon("arrow"),
                    "application",
                    row.id,
                    "portal-practice-payer-row",
                  );
            })
            .join("")}
        </article>`,
          )
          .join("")}
      </div>
    </section>`,
      )
      .join("")}
  </section>`;
}

function application(m, id, filter) {
  const a = m.applications.find((a) => a.id === id);
  if (!a)
    return "<h1>Application unavailable</h1><p>This enrollment is outside the current authorized scope.</p>";
  const requirements = m.requirements.filter((r) =>
      r.applicationIds.includes(a.id),
    ),
    life = a.lifecycle ?? {},
    effective = life.effective ?? {};
  const approved = requirements.filter((r) => r.approvedVersionId).length,
    stages = [
      ["Documents reviewed", `${approved} of ${requirements.length}`],
      [
        "Application sent",
        life.submission?.occurredAt
          ? date(life.submission.occurredAt)
          : life.submission
            ? "Sent · date not recorded"
            : "Not yet sent",
      ],
      [
        "Participation confirmed",
        ["verified-future", "active"].includes(effective.state)
          ? "Confirmed"
          : "Not confirmed",
      ],
      [
        "In network",
        effective.state === "active"
          ? "Active"
          : a.networkParticipation === "non_par"
            ? "Not participating"
            : effective.state === "verified-future" && effective.effectiveAt
              ? "Future effective date"
              : "Not active",
      ],
    ];
  return `<div class="portal-application-report" data-enrollment-id="${esc(a.id)}"><header class="portal-detail-head">${link("← Payer enrollments", "applications", "", "c6-text-link", filter)}<p class="portal-demo-label">Demo workspace · Fictional practice · No live payer connection</p><h1>${esc(a.payer)}</h1><p>${esc(a.provider)} · ${esc(a.state)}</p></header><section aria-label="Enrollment summary"><div class="portal-card-stage"><span class="r13-section-label">Current stage</span><strong>${esc(a.status)}</strong></div>${payerProgress(a, m)}</section>${practicePayerDirectory(m.practicePayerDirectory, a)}<div class="portal-detail-grid"><section class="integration-record"><h2>Enrollment milestones</h2><p>${a.paused ? "Future work is paused for this application." : a.readiness.ready ? "Current prerequisite evidence is reviewed. Any open correction requests still need attention below. Payer outcomes remain separate." : "The next step is to complete these document checks."}</p>${!a.paused && !a.readiness.ready ? `<ul>${a.readiness.blockers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}<ul class="portal-stage-list">${stages.map(([label, value]) => `<li><span>${esc(label)}</span><strong>${esc(value)}</strong></li>`).join("")}</ul>${effective.writtenProofPending ? "<p>Written confirmation is still requested. A phone confirmation does not create a received document.</p>" : ""}${m.actions
    .filter((x) => x.applicationId === id)
    .map((x) => button(esc(x.label), "action", x.id, "c6-text-link"))
    .join(
      " ",
    )}</section><section class="integration-record"><h2>Document checklist</h2>${
    requirements
      .map(
        (r) =>
          `<div class="portal-document-item"><h3>${esc(r.title)}</h3><p class="portal-record-meta">${esc(documentStatus(m, r))}${r.approvedVersionId && documentRequestState(m, r).needsClient ? " · Earlier approved evidence remains on file" : ""}</p>${r.versions.map((v) => `<div class="portal-document-version"><p class="portal-record-meta">Version ${v.number} · ${esc(date(v.receivedAt))}</p><div class="portal-document-actions">${button("View " + esc(v.fileName), "download", v.id, "c6-text-link")}</div></div>`).join("")}<div class="portal-document-actions portal-document-next-actions">${m.actions
            .filter(
              (x) => x.requirementId === r.id && x.kind.startsWith("document."),
            )
            .map((x) =>
              button(
                esc(x.label.replace(/synthetic /g, "")),
                "action",
                x.id,
                "c6-text-link",
              ),
            )
            .join("")}</div></div>`,
      )
      .join("") ||
    "<p>No document requests are recorded for this enrollment.</p>"
  }${link("All document requests", "documents")}</section><section class="integration-record"><h2>Completed payer follow-ups</h2>${(life.followups ?? []).map((f) => `<article><p class="portal-record-meta">${esc(date(f.occurredAt))} · ${esc(f.channel)}</p><h3>${esc(f.summary)}</h3>${f.reference ? `<p class="portal-record-meta">Demo reference: ${esc(f.reference)}</p>` : ""}</article>`).join("") || "<p>No completed follow-up is recorded yet. Your team will add the next verified update here.</p>"}</section><section class="integration-record"><h2>Decisions and outstanding requests</h2>${(life.outcomes ?? []).map((o) => `<article><h3>${esc(o.status)}${o.isCurrent ? " · Current" : ""}</h3><p>${esc(o.summary)}</p><p class="portal-record-meta">${esc(date(o.occurredAt))}${o.reference ? " · " + esc(o.reference) : ""}</p></article>`).join("") || "<p>No final payer decision is recorded.</p>"}${(life.blockers ?? []).map((b) => `<p><strong>${esc(b.title)}</strong> · ${esc(b.status)}${b.blocking ? " · Blocks " + esc(b.stage) : ""}</p>`).join("")}${link("Ask your team a question", "support")}</section></div></div>`;
}
// Keep unfinished provider inputs in memory while this client is signed in.
function rememberProviderDraft(form) {
  if (!form || state.session?.actor.role !== "client" || !presentationCurrent())
    return;
  const data = new FormData(form);
  state.clientProviderDraft = {
    entries: [...data],
    licenseRows: form.querySelectorAll("[data-license-row]").length,
  };
}

function restoreProviderDraft(form) {
  const draft = state.clientProviderDraft;
  if (!draft || !form) return;
  const firstLicense = form.querySelector("[data-license-row]");
  for (let row = 1; row < draft.licenseRows; row++)
    firstLicense.after(firstLicense.cloneNode(true));

  const values = new Map();
  for (const [name, value] of draft.entries) {
    if (!values.has(name)) values.set(name, []);
    values.get(name).push(value);
  }
  for (const control of form.elements) {
    if (!control.name) continue;
    const saved = values.get(control.name);
    if (control.type === "checkbox")
      control.checked = saved?.includes(control.value) ?? false;
    else if (saved?.length) control.value = saved.shift();
  }
}

function clientProviderForm(m) {
  const catalog = state.clientData?.catalog ?? {},
    options = (rows, label, value = (row) => row.name) =>
      `<option value="">Select ${label.toLowerCase()}...</option>${rows
        .map(
          (row) =>
            `<option value="${esc(value(row))}">${esc(row.name)}</option>`,
        )
        .join("")}`,
    payerPlans = (catalog.availablePayers ?? []).flatMap((payer) =>
      (payer.plans ?? []).map((plan) => ({ ...plan, payer })),
    );
  return `<form id="client-provider-form" class="portal-form">
    <input type="hidden" name="providerId" value="${crypto.randomUUID()}">
    <p class="c6-sheet-context">Add a provider to ${esc(m.practice.name)}. Full legal name and specialty are required.</p>
    <label for="new-provider-name">Full legal name (required)</label><input id="new-provider-name" name="fullName" maxlength="160" autocomplete="name" required>
    <div class="client-provider-form-grid">
      <div><label for="new-provider-npi">Individual NPI (Type 1)</label><input id="new-provider-npi" name="npi" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" title="Enter exactly 10 digits" placeholder="10-digit NPI"></div>
      <div><label for="new-provider-specialty">Specialty (required)</label><select id="new-provider-specialty" name="specialty" required>${options(catalog.specialties ?? [], "Specialty")}</select></div>
      <div><label for="new-provider-email">Email</label><input id="new-provider-email" name="email" type="email" maxlength="254"></div>
      <div><label for="new-provider-phone">Phone</label><input id="new-provider-phone" name="phone" type="tel" maxlength="40"></div>
      <div><label for="new-provider-tax-id">Tax ID</label><input id="new-provider-tax-id" name="taxId" maxlength="32"></div>
      <div><label for="new-provider-dob">Date of birth</label><input id="new-provider-dob" name="dateOfBirth" type="date"></div>
      <div><label for="new-provider-license">Primary license number</label><input id="new-provider-license" name="licenseNumber" maxlength="80"></div>
    </div>
    <fieldset class="client-provider-license-fieldset"><legend>State licenses</legend>
      <div class="client-provider-license-row" data-license-row>
        <label>State<select name="licenseState">${options(catalog.states ?? [], "State", (row) => row.id)}</select></label>
        <label>License type<select name="licenseType">${options(catalog.licenses ?? [], "License type")}</select></label>
        <label>License number<input name="stateLicenseNumber" maxlength="80"></label>
        <label>Expiry date<input name="expiryDate" type="date"></label>
      </div>
      <button type="button" class="c6-text-link" data-action="add-provider-license">+ Add another state license</button>
      <p class="c6-footnote">Each saved license is linked to this provider and state.</p>
    </fieldset>
    <fieldset class="client-provider-license-fieldset"><legend>Payer plans</legend>
      <p>Select the existing plans this provider should be tracked with. Enrollment starts as Pending.</p>
      ${payerPlans.length ? `<div class="client-provider-plan-list">${payerPlans.map((plan) => `<label><input type="checkbox" name="planId" value="${esc(plan.id)}"><span><strong>${esc(plan.payer.name)}</strong><small>${esc(plan.name)}${plan.state ? ` · ${esc(plan.state)}` : ""}</small></span></label>`).join("")}</div>` : "<p>No payer plans are available in this practice yet.</p>"}
    </fieldset>
    <p id="client-provider-error" role="alert"></p><button class="c6-primary" type="submit">Save provider ${icon("arrow")}</button>
  </form>`;
}
function portalCredentialCard(request) {
  const complete = ["approved", "resolved"].includes(
    String(request.status ?? "").toLowerCase(),
  );
  return `<article class="portal-access-row"><div><h3>${esc(request.fieldName)}</h3><p>${esc(request.status ?? "Action Required")}${request.hasResponse ? " · Saved securely" : " · Requested"}</p></div>${complete ? '<p class="portal-access-complete">No further response is needed.</p>' : `<form class="portal-access-form" data-portal-credential-form data-request-id="${esc(request.id)}"><label for="portal-credential-${esc(request.id)}">${request.hasResponse ? "Re-enter value" : "Enter requested value"}</label><input id="portal-credential-${esc(request.id)}" name="value" type="password" autocomplete="off" minlength="12" maxlength="2000" pattern="SYNTHETIC-[A-Za-z0-9._-]+" placeholder="SYNTHETIC-test-value" required><small>Local test only. Use a fictional value starting with SYNTHETIC-.</small><button class="c6-primary" type="submit">${request.hasResponse ? "Update securely" : "Submit securely"}</button><p role="alert" data-access-error></p></form>`}</article>`;
}
function codeRequestCard(request) {
  return `<article class="portal-access-row"><div><h3>${esc(request.portal)} verification</h3><p>${esc(request.status)}${request.note ? ` · ${esc(request.note)}` : ""}</p>${request.codeSubmittedAt ? `<small>Latest test code submitted ${esc(date(request.codeSubmittedAt))}</small>` : ""}</div>${request.resolvedAt ? '<p class="portal-access-complete">Completed</p>' : `<form class="portal-access-form" data-code-attempt-form data-request-id="${esc(request.id)}"><label for="portal-code-${esc(request.id)}">Verification code</label><input id="portal-code-${esc(request.id)}" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="000000" placeholder="000000" required><small>Local synthetic test code: 000000. Nothing is sent to the external portal.</small><button class="c6-primary" type="submit">Send to credentialing team</button><p role="alert" data-access-error></p></form>`}</article>`;
}
function providerAccessSections(m, providerRecord) {
  const credentials = (m.portalCredentials ?? []).filter(
      (request) => request.providerId === providerRecord.id,
    ),
    codeRequests = (m.codeRequests ?? []).filter(
      (request) => request.providerId === providerRecord.id,
    );
  const credentialCards = credentials.length
    ? credentials.map(portalCredentialCard).join("")
    : "<p>No portal credential requests are recorded for this provider.</p>";
  const codeCards = codeRequests.length
    ? codeRequests.map(codeRequestCard).join("")
    : "<p>No verification code has been requested for this provider.</p>";
  return `<section class="integration-record portal-access-section"><h2>Portal credentials</h2><p>Secure information requested by your credentialing team for this provider.</p><div class="portal-access-list">${credentialCards}</div></section><section class="integration-record portal-access-section"><h2>2FA code requests</h2><p>Provide a verification code only when your team requests it.</p><div class="portal-access-list">${codeCards}</div></section>`;
}
function recordedWork(records, providerId) {
  const initialCount = 7;
  const renderRecord = (record) =>
    `<article><time>${esc(date(record.at))}${record.payer ? " · " + esc(record.payer) : ""}</time><p>${esc(record.summary)}</p>${record.reference ? `<div class="portal-reference"><span>Demo reference</span><strong>${esc(record.reference)}</strong></div>` : ""}</article>`;
  const remaining = records.slice(initialCount);
  return `<section class="portal-provider-work">
    <h2>Recorded work</h2>
    <div class="portal-timeline">${records.slice(0, initialCount).map(renderRecord).join("") || "<p>No completed work is recorded yet.</p>"}</div>
    ${
      remaining.length
        ? `<details class="portal-provider-work-more" data-provider-work="${esc(providerId)}" ${state.expandedProviderWorkId === providerId ? "open" : ""}>
      <summary><span>See more</span><span>See less</span></summary>
      <div class="portal-timeline">${remaining.map(renderRecord).join("")}</div>
    </details>`
        : ""
    }
  </section>`;
}

function provider(m, id) {
  const p = m.providers.find((p) => p.id === id);
  if (!p)
    return "<h1>Provider unavailable</h1><p>This provider is outside the current authorized scope.</p>";
  const scope = providerScope(m, p),
    needs = scope.requirements.filter(
      (r) => documentRequestState(m, r).needsClient,
    ),
    pending = scope.requirements.filter(
      (r) => documentRequestState(m, r).pending,
    );
  return `<div class="portal-provider-report"><header class="portal-detail-head">${link("← Your providers", "providers")}<p class="portal-demo-label">Provider record · ${esc(m.practice.name)}</p><h1>${esc(p.name)}</h1><p>${[...new Set(p.applications.map((a) => a.state).filter(Boolean))].map(esc).join(", ")}${p.applications.some((a) => a.state) ? " · " : ""}${p.applications.length} ${p.applications.length === 1 ? "payer enrollment" : "payer enrollments"}</p></header><section class="integration-record portal-provider-information"><h2>Provider information</h2><dl class="portal-provider-details"><div><dt>Specialty</dt><dd>${esc(p.specialty ?? "Not listed")}</dd></div><div><dt>NPI</dt><dd>${esc(p.npi ?? "Not listed")}</dd></div><div><dt>Tax ID</dt><dd>${p.taxId ? `••••${esc(p.taxId.slice(-4))}` : "Not listed"}</dd></div><div><dt>Email</dt><dd>${esc(p.email ?? "Not listed")}</dd></div><div><dt>Phone</dt><dd>${esc(p.phone ?? "Not listed")}</dd></div><div><dt>Date of birth</dt><dd>${esc(p.dateOfBirth ?? "Not listed")}</dd></div><div><dt>Primary license</dt><dd>${esc(p.licenseNumber ?? "Not listed")}</dd></div></dl></section>${providerAccessSections(m, p)}<section class="integration-record"><h2>State licenses</h2>${p.licenses?.length ? p.licenses.map((license) => `<article><strong>${esc(license.state_name ?? "State unavailable")}</strong><p>${esc(license.license_type ?? "License")}: ${esc(license.license_number ?? "Not listed")}</p><small>${license.license_expiry ? `Expires ${esc(license.license_expiry)}` : esc(license.status ?? "Status unavailable")}</small></article>`).join("") : "<p>No state licenses are recorded.</p>"}</section><section class="portal-provider-summary" aria-label="Selected provider progress">${preparation(scope.checks)}${stats(scope, false)}</section><section class="portal-provider-current"><h2>${needs.length ? "Needs your input" : pending.length ? "Awaiting document review" : "Current status"}</h2>${needs
    .map(
      (r) =>
        `<article class="portal-current-record"><span>${p.applications
          .filter((a) => r.applicationIds.includes(a.id))
          .map((a) => esc(a.payer))
          .join(
            " · ",
          )}</span><h3>${esc(r.title)} is needed.</h3><p>Requested for ${esc(p.name)}. Other enrollments continue.</p>${m.actions
          .filter(
            (a) => a.kind === "document.upload" && a.requirementId === r.id,
          )
          .map((a) =>
            button(
              "Review this document request " + icon("arrow"),
              "action",
              a.id,
            ),
          )
          .join("")}</article>`,
    )
    .join(
      "",
    )}${!needs.length ? `<p>${pending.length ? "Your document is received and awaiting review. No re-upload is needed." : "No client document is currently requested. Each payer’s outcome appears below."}</p>` : ""}</section>${recordedWork(scope.records, p.id)}<section class="r8-payers"><div class="c6-section-heading"><h2>Payer enrollments</h2><span>${p.applications.length} · ${esc(p.name)}</span></div>${applicationRows(p.applications, undefined, m)}</section></div>`;
}
function support(m) {
  const threadId = route(location.hash).id;
  const d = state.supportDraft,
    localDraft = state.clientReplyDraft,
    requestDraft = state.clientSupportRequestDraft,
    localDraftIsCurrent =
      localDraft?.actorId === m.actor.id &&
      localDraft.practiceId === m.practice.id &&
      localDraft.epoch === state.sessionEpoch,
    requestDraftIsCurrent =
      requestDraft?.actorId === m.actor.id &&
      requestDraft.practiceId === m.practice.id &&
      requestDraft.epoch === state.sessionEpoch;
  return supportPage(
    m,
    clientUi,
    m.databaseRecords && localDraftIsCurrent
      ? localDraft
      : d &&
          d.actorId === m.actor.id &&
          d.practiceId === m.practice.id &&
          d.epoch === state.sessionEpoch
        ? d.values
        : {},
    m.databaseRecords && requestDraftIsCurrent
      ? { ...requestDraft.values, ticketId: requestDraft.ticketId }
      : {},
    threadId,
  );
}
function currentSupportOwner() {
  return {
    actorId: state.session?.actor.id,
    practiceId: state.clientData?.practice?.id ?? state.model?.practice.id,
    epoch: state.sessionEpoch,
  };
}
function rememberInlineSupport(form, edited = false) {
  if (
    !form?.classList.contains("portal-inline-support") ||
    state.session?.actor.role !== "client" ||
    !presentationCurrent()
  )
    return;
  if (form.matches("[data-client-support-reply]")) {
    state.clientReplyDraft = {
      ...currentSupportOwner(),
      ticketId: form.dataset.ticketId,
      comment: String(new FormData(form).get("comment") ?? ""),
    };
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  state.supportDraft = rememberSupportDraft(
    state.supportDraft,
    currentSupportOwner(),
    values,
    crypto.randomUUID(),
    { edited },
  );
}
function rememberSupportRequest(form) {
  if (
    form?.id !== "local-create-support-form" ||
    state.session?.actor.role !== "client" ||
    !presentationCurrent()
  )
    return;
  state.clientSupportRequestDraft = {
    ...currentSupportOwner(),
    values: Object.fromEntries(new FormData(form)),
    ticketId: form.dataset.ticketId,
  };
}
function bindInlineSupportSubmission(pending, form) {
  if (
    !form.classList.contains("portal-inline-support") ||
    state.session?.actor.role !== "client" ||
    !presentationCurrent()
  )
    return;
  const binding = supportSubmission(
    state.supportDraft,
    pending,
    currentSupportOwner(),
  );
  if (binding) pending.supportSubmission = binding;
}
function reconcileInlineSupport(pending) {
  if (state.session?.actor.role === "client" && presentationCurrent())
    state.supportDraft = reconcileConfirmedSupportDraft(
      state.supportDraft,
      pending,
      currentSupportOwner(),
    );
}
function tasks(m) {
  return `<h1>Current work</h1><p>${esc(m.practice.name)}</p>${
    m.tasks
      .filter((t) => t.status === "open")
      .map(
        (t) =>
          `<article class="integration-record"><h2>${esc(t.title)}</h2>${m.actions
            .filter((a) => a.taskId === t.id)
            .map((a) =>
              button(
                esc(a.label.replace(/synthetic /g, "")),
                "action",
                a.id,
                "c6-text-link",
              ),
            )
            .join(" ")}</article>`,
      )
      .join("") || "<p>No open work in the current scope.</p>"
  }${m.actions
    .filter((a) => a.kind === "application.submit")
    .map((a) =>
      button("Record actual submission", "action", a.id, "c6-text-link"),
    )
    .join(" ")}`;
}
function recovery() {
  return state.pending
    ? `<section class="integration-recovery" role="status"><strong>Save confirmation is pending</strong><p>${state.session?.actor.role === "client" ? "Your original change is kept. Check whether it was saved before trying again." : "Your operation key is retained. Check the saved action before retrying."}</p>${button("Check saved action", "recover", "", "c6-text-link")}${state.pending.recoveryState === "unknown" ? button("Retry unchanged action", "retry", "", "c6-text-link") + (state.pending.kind === "upload" ? button("Resume same file upload", "resume-upload", "", "c6-text-link") : "") : ""}${state.pending.kind === "upload" && state.pending.intentId ? button("Replace incomplete upload", "replace-upload", "", "c6-text-link") : ""}</section>`
    : "";
}
function nav(page) {
  const role = state.session.actor.role,
    items =
      role === "client"
        ? [
            ["home", "Overview", "home"],
            ["providers", "Providers", "users"],
            ["documents", "Documents", "docs"],
            ["menu", "Menu", "menu"],
          ]
        : [
            ["tasks", "Work", "home"],
            ["documents", "Documents", "docs"],
            ["applications", "Applications", "users"],
            ["menu", "Menu", "menu"],
          ];
  let selected = items.findIndex((x) => x[0] === page);
  if (page === "provider") selected = role === "client" ? 1 : 2;
  if (page === "application" || page === "applications")
    selected = role === "client" ? 1 : 2;
  if (selected < 0) selected = 3;
  return `<nav class="mobile-nav" aria-label="Portal navigation"><span class="dock-selection" aria-hidden="true"></span>${items.map(([id, label, glyph], i) => (id === "menu" && role === "client" ? `<button type="button" class="nav-link menu-action" data-action="quick-actions" aria-label="Open workspace menu"><span class="dock-icon">${icon(glyph)}</span><span>${label}</span></button>` : `<a class="nav-link ${selected === i ? "selected" : ""}" href="#/client/${id}" ${selected === i ? 'aria-current="page"' : ""}><span class="dock-icon">${icon(glyph)}</span><span>${label}</span></a>`)).join("")}</nav>`;
}
function render() {
  let m = state.model;
  if (!m) return;
  if (!presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  if (m.actor.role !== "client") {
    const r = internalRoute(location.hash, m.actor.role);
    document.body.dataset.interface = "internal";
    document.body.dataset.role = m.actor.role;
    document.body.dataset.page = r.page;
    document.body.dataset.authRole = m.actor.role;
    document.querySelector("body > .mobile-nav")?.remove();
    dialog.classList?.add("internal-dialog");
    app.innerHTML = renderInternalWorkspace({
      workspace: state.workspace,
      route: r,
      pending: state.pending,
      error: state.error,
      recoveryHTML: recovery(),
      local:
        state.health?.providerMode === "offline-fixture" ||
        state.workspace.environment.local,
      list: {
        search: state.internalQueueSearch,
        page: state.internalQueuePage,
        filter: state.internalQueueFilter,
        pageSize: state.internalQueuePageSize,
        practiceSearch: state.internalPracticeSearch,
        practicePage: state.internalPracticePage,
        providerSearch: state.internalProviderSearch,
        providerPage: state.internalProviderPage,
        directoryPageSize: state.internalDirectoryPageSize,
        providerDirectoryPageSize: state.internalProviderDirectoryPageSize,
        reportingSearch: state.internalReportingSearch,
        reportingPage: state.internalReportingPage,
        reportingFilter: state.internalReportingFilter,
        reportingPageSize: state.internalReportingPageSize,
      },
      practiceDetails: state.practiceDetails,
    });
    const activeTab = app.querySelector(".internal-sidebar nav a.selected");
    const tabs = activeTab?.parentElement;
    if (tabs && tabs.scrollWidth > tabs.clientWidth) {
      tabs.scrollLeft =
        activeTab.getBoundingClientRect().left -
        tabs.getBoundingClientRect().left -
        (tabs.clientWidth - activeTab.offsetWidth) / 2;
    }
    return;
  }
  if (state.clientDataKey !== clientDataRequest().path) return;
  m = clientDataModel(m, state.clientData);
  state.viewModel = m;
  document.body.dataset.interface = "client";
  document.body.dataset.role = "client";
  dialog.classList?.remove("internal-dialog");
  const r = route(location.hash);
  document.body.dataset.page = r.page === "home" ? "home" : r.page;
  document.body.dataset.authRole = m.actor.role;
  const content =
    r.page === "home"
      ? m.actor.role === "client"
        ? home(m)
        : tasks(m)
      : r.page === "documents"
        ? documents(m)
        : r.page === "activity"
          ? historyView(m)
          : r.page === "support"
            ? support(m)
            : r.page === "application"
              ? application(m, r.id, r.filter)
              : r.page === "provider"
                ? provider(m, r.id)
                : r.page === "providers"
                  ? `<div class="c6-page-title"><p class="c6-overline">Your practice</p><h1>Providers</h1><p>Provider and payer enrollment progress.</p></div>${clientSummary(m)}<h2 class="sr-only">Provider and payer records</h2>${cards(m)}`
                  : r.page === "applications"
                    ? clientApplicationsPage(m, r.filter)
                    : r.page === "tasks"
                      ? tasks(m)
                      : r.page === "settings"
                        ? r.id === "notifications"
                          ? notificationPreferencesPage(m)
                          : profileSettingsPage(m)
                        : r.page === "configuration"
                          ? `<h1>Practice responsibility</h1><p>Whole-practice reassignment preserves historical credit.</p>${button("Reassign the whole practice", "reassign")}`
                          : `<h1>Your workspace</h1><div class="integration-nav-menu">${link("Recorded updates", "activity")}${link("Support", "support")}${m.actor.role === "admin" ? link("Practice responsibility", "configuration") : ""}</div>`;
  const unreadNotifications = (m.history ?? []).filter(
      (event) =>
        event.displayContext?.category === "notification" &&
        event.displayContext?.read !== true,
    ).length,
    notificationPopover = notificationsPopover(m, {
      ...clientUi,
      open: state.notificationsOpen,
    }).html,
    profileInitials = String(m.actor.name ?? "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? "")
      .join("")
      .toUpperCase();
  document.querySelector("body > .mobile-nav")?.remove();
  app.innerHTML = `<header class="integration-status c6-brand-header"><div class="c6-notification-control"><button type="button" class="c6-header-notifications" data-action="notifications" aria-label="Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}" aria-controls="c6-notification-popover" aria-expanded="${state.notificationsOpen}"><span class="c6-notification-bell">${icon("bell")}${unreadNotifications ? `<span class="c6-notification-count">${unreadNotifications > 99 ? "99+" : unreadNotifications}</span>` : ""}</span></button>${notificationPopover}</div><a class="c6-brand-logo" href="#/client/home" aria-label="Phorzen client portal home"><img src="/assets/phorzen-logo.png" alt="Phorzen"></a><div class="c6-profile-control"><button type="button" class="c6-profile-trigger" data-action="profile-menu" aria-label="Open profile menu" aria-controls="c6-profile-menu" aria-expanded="false">${esc(profileInitials)}</button><div class="c6-profile-menu" id="c6-profile-menu" hidden><p>Hi, ${esc(m.actor.name)}</p><a href="#/client/settings">${icon("settings")}<span>Settings &amp; Profile</span></a><button type="button" data-action="signout">${icon("logout")}<span>Sign Out</span></button></div></div></header><div class="c6-shell"><main id="main" tabindex="-1">${state.error ? `<p class="integration-error" role="alert">${esc(state.error)}</p>` : ""}${state.refreshError ? `<p class="integration-error" data-refresh-error role="alert">${esc(state.refreshError)} ${button("Try again", "reload", "", "c6-text-link")}` : ""}${recovery()}${content}</main></div>${nav(r.page)}`;
  bindActivityControls();
  const n = app.querySelector(".mobile-nav");
  app.after(n);
  const entries = [...n.querySelectorAll(".nav-link")],
    i = Math.max(
      0,
      entries.findIndex((x) => x.classList.contains("selected")),
    ),
    selection = n.querySelector(".dock-selection");
  requestAnimationFrame(() => {
    const w = (n.clientWidth - 23) / 4;
    selection.style.width = w + "px";
    selection.style.transform = `translateX(${i * (w + 3)}px)`;
    n.classList.add("dock-mounted");
  });
  clientMenu.mount();
}
function clientContext() {
  return {
    epoch: state.sessionEpoch,
    actorId: state.session?.actor.id,
    practiceId: state.session?.practiceId,
  };
}
function clientDataRequest() {
  const current = route(location.hash),
    section =
      current.page === "activity"
        ? "activity"
        : current.page === "support"
          ? "support"
          : current.page === "documents"
            ? "documents"
            : current.page === "provider"
              ? "provider"
              : current.page === "application"
                ? "application"
                : ["providers", "applications"].includes(current.page)
                  ? "providers"
                  : "overview";
  const query = new URLSearchParams({ section });
  if (["provider", "application"].includes(section) && current.id)
    query.set("id", current.id);
  return { section, path: `/api/client-data?${query}` };
}
function captureRead() {
  return Object.freeze({
    epoch: state.sessionEpoch,
    scope: sessionScope.capture(),
  });
}
function ownsRead(owner) {
  return (
    !!owner &&
    owner.epoch === state.sessionEpoch &&
    sessionScope.isCurrent(owner.scope)
  );
}
function claimPresentation(owner, session) {
  if (!ownsRead(owner))
    throw Object.assign(Error("Your session changed. Please sign in again."), {
      status: 401,
      code: "SESSION_CONTEXT_CHANGED",
    });
  state.presentationOwner = Object.freeze({
    ...owner,
    actorId: session.actor.id,
    role: session.actor.role,
    practiceId: session.practiceId,
  });
}
function presentationCurrent() {
  const owner = state.presentationOwner,
    session = state.session;
  return (
    !!session &&
    ownsRead(owner) &&
    owner.actorId === session.actor.id &&
    owner.role === session.actor.role &&
    owner.practiceId === session.practiceId
  );
}
function installClient(bootstrap, startedAt) {
  if (!presentationCurrent()) {
    invalidateSharedSession();
    return false;
  }
  const until = clientCache.install(bootstrap, {
    epoch: state.sessionEpoch,
    startedAt,
  });
  clearTimeout(expiryTimer);
  const epoch = state.sessionEpoch,
    actor = bootstrap.actor.id;
  expiryTimer = setTimeout(
    () => {
      if (state.sessionEpoch === epoch && state.session?.actor.id === actor) {
        state.generation++;
        dialog.close();
        login("Your private session has expired. Please sign in again.");
      }
    },
    Math.max(0, until.expiresAt - Date.now()),
  );
  return true;
}
function displayClient({ navigation = false } = {}) {
  if (!presentationCurrent()) {
    invalidateSharedSession();
    return null;
  }
  // Never render the legacy in-memory client fixture when no database section
  // is available; client records must come from the configured data adapter.
  if (
    state.health?.clientData !== true ||
    !state.clientData ||
    state.clientDataKey !== clientDataRequest().path
  )
    return null;
  const r = authorizedRoute(location.hash, "client"),
    hash = routeHash(r);
  if (location.hash !== hash) history.replaceState({ portal: 1 }, "", hash);
  const cached = clientCache.get(screenFor(r.page, "client"), clientContext());
  if (!cached) return null;
  state.workspace = cached.workspace;
  state.model = portalModel(cached.workspace);
  render();
  if (navigation) {
    document.querySelector("#main")?.focus({ preventScroll: true });
    if (r.page === "providers" && state.providerListScroll !== null) {
      window.scrollTo({ top: state.providerListScroll, behavior: "instant" });
      state.providerListScroll = null;
    }
  }
  return cached;
}
function observeClient() {
  const session = state.session;
  if (!session || session.actor.role !== "client") return;
  if (!state.feedback || state.feedback.actor !== session.actor.id) {
    state.feedback?.dispose();
    const epoch = state.sessionEpoch,
      observer = createDocumentFeedbackObserver({
        actorId: session.actor.id,
        practiceId: session.practiceId,
        storage: localStorage,
        readPage: ({ after }) =>
          api(
            `/api/document-interactions?${new URLSearchParams({ practiceId: session.practiceId, ...(after ? { after } : {}) })}`,
            { background: true },
          ),
        handle: (e) => {
          notice(
            e.type === "DocumentReceived"
              ? "Document received · Awaiting review"
              : "Document approved by the team",
          );
          document
            .querySelector(".r12-first-screen")
            ?.classList.add("r15-earned-update");
        },
        isCurrent: () =>
          state.sessionEpoch === epoch &&
          state.session?.actor.id === session.actor.id,
      });
    observer.actor = session.actor.id;
    state.feedback = observer;
  }
  // This independent feedback feed never delays screen navigation.
  state.feedback.synchronize().catch(() => {});
}
async function refreshClientData({
  latest = false,
  background = false,
  failureMessage = "The latest database section could not be read. Showing the last successful section; try again.",
} = {}) {
  if (
    !state.health?.clientData ||
    state.session?.actor.role !== "client" ||
    !presentationCurrent()
  )
    return;
  if (state.clientDataRead) {
    if (!latest) return state.clientDataRead;
    await state.clientDataRead;
    return refreshClientData({ latest, background, failureMessage });
  }
  const session = state.session,
    owner = captureRead(),
    request = clientDataRequest();
  const run = (async () => {
    try {
      const data = await api(request.path, { background });
      if (
        !ownsRead(owner) ||
        state.session !== session ||
        clientDataRequest().path !== request.path
      )
        return;
      if (
        !data ||
        !Array.isArray(data.providers) ||
        !Array.isArray(data.enrollments)
      )
        throw Error("Client data response is invalid.");
      const keepSettingsDraft = hasUnsavedClientSettings(),
        // A cached thread can refresh between focusing the reply and typing.
        keepSupportReplyDraft =
          hasUnsavedSupportReply() ||
          (!latest &&
            document.activeElement?.matches("[data-client-support-reply] textarea")),
        keepSupportRequestDraft = hasUnsavedSupportRequest();
      state.clientData = data;
      state.clientDataKey = request.path;
      state.refreshError = "";
      // Background refreshes must not redraw a settings form while it has edits.
      if (
        presentationCurrent() &&
        !keepSettingsDraft &&
        !keepSupportReplyDraft &&
        !keepSupportRequestDraft
      )
        render();
      return true;
    } catch (error) {
      if (
        !ownsRead(owner) ||
        state.session !== session ||
        clientDataRequest().path !== request.path
      )
        return;
      if ([401, 403].includes(error.status)) {
        invalidateSharedSession();
        return;
      }
      state.refreshError = failureMessage;
      if (presentationCurrent()) render();
      return false;
    } finally {
      if (state.clientDataRead === run) state.clientDataRead = null;
    }
  })();
  state.clientDataRead = run;
  return run;
}
function hasUnsavedClientSettings() {
  const profile = state.clientData?.practice ?? {};
  const profileForm = document.querySelector("#profile-settings-form");
  if (profileForm) {
    if (profileForm.querySelector("[aria-busy=true]")) return true;
    return [
      ["fullName", profile.clientName],
      ["companyName", profile.name],
      ["npi", profile.npi],
      ["taxId", profile.taxId],
    ].some(([name, saved]) => {
      const field = profileForm.elements.namedItem(name);
      return field && field.value.trim() !== String(saved ?? "").trim();
    });
  }
  const preferencesForm = document.querySelector(
    "#notification-preferences-form",
  );
  if (!preferencesForm) return false;
  if (preferencesForm.querySelector("[aria-busy=true]")) return true;
  const savedPreferences = profile.notificationPreferences ?? {};
  return ["weeklyProgressDigest", "marketingUpdates", "surveysFeedback"].some(
    (name) =>
      preferencesForm.elements.namedItem(name)?.checked !==
      (savedPreferences[name] === true),
  );
}
function hasUnsavedSupportReply() {
  const draft = state.clientReplyDraft,
    owner = currentSupportOwner();
  return !!(
    draft?.comment?.trim() &&
    draft.actorId === owner.actorId &&
    draft.practiceId === owner.practiceId &&
    draft.epoch === owner.epoch
  );
}
function hasUnsavedSupportRequest() {
  const draft = state.clientSupportRequestDraft,
    owner = currentSupportOwner(),
    values = draft?.values;
  return !!(
    (values?.subject?.trim() || values?.description?.trim()) &&
    draft.actorId === owner.actorId &&
    draft.practiceId === owner.practiceId &&
    draft.epoch === owner.epoch
  );
}
async function refreshClient({ background = false } = {}) {
  if (!presentationCurrent()) {
    if (ownsRead(state.pendingRead)) return;
    invalidateSharedSession();
    return;
  }
  if (bootstrapRead) return bootstrapRead;
  const session = state.session,
    owner = captureRead(),
    readVersion = readEpoch,
    startedAt = Date.now();
  const owns = () =>
    state.session === session && ownsRead(owner) && readEpoch === readVersion;
  const abandon = () => {
    if (
      state.session === session &&
      owner.epoch === state.sessionEpoch &&
      readEpoch === readVersion
    )
      invalidateSharedSession();
  };
  const run = (async () => {
    try {
      if (state.health?.clientData !== true)
        throw Object.assign(Error("Client data source is unavailable."), {
          status: 503,
        });
      const bootstrap = await api("/api/bootstrap", { background });
      if (!owns()) {
        abandon();
        return;
      }
      if (
        bootstrap.actor?.id !== session.actor.id ||
        bootstrap.actor?.role !== "client" ||
        bootstrap.practiceId !== session.practiceId
      )
        throw Object.assign(
          Error("Your session changed. Please sign in again."),
          { status: 401 },
        );
      if (state.health?.clientData) {
        const request = clientDataRequest(),
          data = await api(request.path, { background });
        if (!owns() || clientDataRequest().path !== request.path) return;
        if (
          !data ||
          !Array.isArray(data.providers) ||
          !Array.isArray(data.enrollments)
        )
          throw Error("Client data response is invalid.");
        state.clientData = data;
        state.clientDataKey = request.path;
      }
      const previous = JSON.stringify(state.workspace);
      claimPresentation(owner, session);
      if (!installClient(bootstrap, startedAt)) return;
      state.refreshError = "";
      const r = authorizedRoute(location.hash, "client"),
        next = clientCache.get(screenFor(r.page, "client"), clientContext());
      if (
        next &&
        !dialog.open &&
        !document.activeElement?.closest?.(".portal-inline-support") &&
        !state.pending &&
        !state.busy &&
        JSON.stringify(next.workspace) !== previous
      )
        displayClient();
      document.querySelector("[data-refresh-error]")?.remove();
    } catch (error) {
      if (!owns()) {
        abandon();
        return;
      }
      if ([401, 403].includes(error.status)) {
        sessionScope.replace();
        state.generation++;
        dialog.close();
        login(error.message);
      } else {
        state.refreshError =
          "The latest update could not be checked. Showing the last authorized snapshot; try again.";
        const status = document.querySelector(".integration-status");
        if (status && !document.querySelector("[data-refresh-error]"))
          status.insertAdjacentHTML(
            "afterend",
            `<p class="integration-error" data-refresh-error role="alert">${esc(state.refreshError)} ${button("Try again", "reload", "", "c6-text-link")}</p>`,
          );
      }
    }
  })();
  bootstrapRead = run;
  try {
    await run;
  } finally {
    if (bootstrapRead === run) bootstrapRead = null;
  }
}
function showPageLoading(message, { keepShell = false } = {}) {
  const status = `<div class="portal-page-loading" role="status"><span class="portal-page-spinner" aria-hidden="true"></span><span>${esc(message)}</span></div>`;
  const main = keepShell ? app.querySelector("#main") : null;
  if (main) {
    main.setAttribute("aria-busy", "true");
    main.innerHTML = status;
  } else {
    app.innerHTML = `<main id="main" tabindex="-1" aria-busy="true">${status}</main>`;
  }
}

async function load({
  navigation = false,
  bootstrap,
  bootstrapScope,
  startedAt = Date.now(),
} = {}) {
  const routeKey = navigation ? location.hash : null;
  if (navigation && state.navigationHash === routeKey) return;
  state.navigationHash = routeKey;
  if (state.session && !presentationCurrent() && !ownsRead(state.pendingRead)) {
    invalidateSharedSession();
    return;
  }
  const ticket = ++state.generation,
    owner = captureRead();
  state.pendingRead = { ...owner, ticket };
  if (!navigation) state.error = "";
  const owns = () => ticket === state.generation && ownsRead(owner);
  try {
    if (bootstrap && (!bootstrapScope || bootstrapScope !== owner.scope)) {
      invalidateSharedSession();
      return;
    }
    if (
      navigation &&
      state.session?.actor.role === "client" &&
      presentationCurrent()
    ) {
      const cached = displayClient({ navigation: true });
      if (cached) {
        if (state.health?.clientData) void refreshClientData();
        if (!cached.fresh) void refreshClient();
        return;
      }
      dialog.close();
      state.notificationsOpen = false;
      for (const popover of app.querySelectorAll(
        "#c6-notification-popover, #c6-profile-menu",
      ))
        popover.hidden = true;
      for (const trigger of app.querySelectorAll(
        '[data-action="notifications"], [data-action="profile-menu"]',
      ))
        trigger.setAttribute("aria-expanded", "false");
      showPageLoading("Loading page…", { keepShell: true });
    } else if (navigation && state.session && presentationCurrent()) {
      document.querySelector("body > .mobile-nav")?.remove();
      showPageLoading("Loading the operations workspace…");
    }
    // A private response must retain its captured scope through actor assignment,
    // cache installation and the final render. Cold/null-session reads have no exemption.
    if (!navigation) {
      clearClient();
      if (state.model) {
        state.workspace = null;
        state.model = null;
        document.querySelector("body > .mobile-nav")?.remove();
        showPageLoading("Checking your workspace…");
      }
    }
    const current = bootstrap ?? (await api("/api/bootstrap"));
    if (!owns()) {
      if (ticket === state.generation) invalidateSharedSession();
      return;
    }
    if (current.actor?.role === "client") {
      if (state.health?.clientData !== true)
        throw Object.assign(Error("Client database is unavailable."), {
          status: 503,
          code: "CLIENT_DATA_UNAVAILABLE",
        });
      const request = clientDataRequest(),
        data = await api(request.path);
      if (!owns()) return;
      if (
        !data ||
        !Array.isArray(data.providers) ||
        !Array.isArray(data.enrollments)
      )
        throw Error("Client data response is invalid.");
      state.clientData = data;
      state.clientDataKey = request.path;
      state.refreshError = "";
    }
    if (
      state.session &&
      (state.session.actor.id !== current.actor?.id ||
        state.session.actor.role !== current.actor?.role)
    ) {
      sessionScope.replace();
      invalidateSharedSession();
      return;
    }
    const session = {
      actor: current.actor,
      practiceId: current.practiceId,
      mode: current.mode,
    };
    claimPresentation(owner, session);
    state.session = session;
    try {
      state.pending = JSON.parse(
        sessionStorage.getItem(pendingKey()) ?? "null",
      );
    } catch {
      state.pending = null;
    }
    if (session.actor.role === "client") {
      if (!installClient(current, startedAt)) return;
      if (!displayClient({ navigation }))
        throw Object.assign(
          Error("Your private session has expired. Please sign in again."),
          { status: 401 },
        );
      if (state.health?.clientData) {
        clearInterval(state.clientDataRefreshTimer);
        state.clientDataRefreshTimer = setInterval(() => {
          void refreshClientData({ background: true });
        }, 15000);
      }
      observeClient();
      return;
    }
    clearClient();
    const r = internalRoute(location.hash, session.actor.role),
      hash = internalHash(r);
    if (location.hash !== hash) history.replaceState({ portal: 1 }, "", hash);
    // Let the local database select the first authorized assignment for an unscoped route.
    const practiceId =
        r.practiceId ??
        (state.health?.clientDataMode === "local-postgres"
          ? undefined
          : session.practiceId),
      screen = internalScreen(r);
    state.workspace = null;
    state.model = null;
    state.feedback?.dispose();
    state.feedback = null;
    document.querySelector("body > .mobile-nav")?.remove();
    showPageLoading("Loading the operations workspace…");
    const workspace = await api(
      `/api/workspace?${new URLSearchParams({ practiceId, screen, page: r.page })}`,
    );
    if (!owns()) {
      if (ticket === state.generation) invalidateSharedSession();
      return;
    }
    state.session = { ...session, practiceId: workspace.data.practice.id };
    claimPresentation(owner, state.session);
    state.practiceDetails = null;
    if (r.page === "practices" && r.view === "details") {
      if (session.actor.role !== "admin")
        throw Error("Only an administrator can view these practice details.");
      const details = await api(
        `/api/staff-directory?${new URLSearchParams({ practiceId: workspace.data.practice.id })}`,
      );
      if (!owns()) return;
      if (details?.practice?.id !== workspace.data.practice.id)
        throw Error("Practice details could not be confirmed.");
      // The authorized workspace already includes this practice's provider rows.
      // Reuse those rows if the directory query returns an empty provider list.
      if (!details.providers?.length) {
        const workspaceProviders =
          workspace.data.staffWorkspace?.providers ?? [];
        if (workspaceProviders.length)
          details.providers = workspaceProviders.map((provider) => ({
            ...provider,
            full_name: provider.full_name ?? provider.fullName ?? "Provider",
          }));
      }
      state.practiceDetails = details;
    }
    const canonical = internalHash({
      ...r,
      practiceId: workspace.data.practice.id,
    });
    if (location.hash !== canonical)
      history.replaceState({ portal: 1 }, "", canonical);
    state.workspace = workspace;
    state.model = portalModel(workspace);
    render();
    if (navigation)
      document.querySelector("#main")?.focus({ preventScroll: true });
  } catch (error) {
    if (!owns()) {
      if (ticket === state.generation) invalidateSharedSession();
      return;
    }
    // A transient client-data/bootstrap read must not erase a still-authorized
    // client snapshot. Keep the current screen usable and let the client retry.
    if (
      state.session?.actor.role === "client" &&
      error.status !== 401 &&
      error.status !== 403 &&
      presentationCurrent() &&
      state.clientDataKey === clientDataRequest().path &&
      state.workspace &&
      state.model
    ) {
      state.refreshError =
        "Could not refresh this database section. Showing the last successful section; try again.";
      render();
      return;
    }
    clearClient();
    state.model = null;
    state.workspace = null;
    state.feedback?.dispose();
    state.feedback = null;
    if (error.status !== 401 && state.session) {
      try {
        claimPresentation(owner, state.session);
      } catch {
        invalidateSharedSession();
        return;
      }
    }
    if (
      state.session?.actor.role !== "client" &&
      state.session?.actor.role &&
      error.status !== 401
    ) {
      document.body.dataset.interface = "internal";
      document.body.dataset.role = state.session.actor.role;
      app.innerHTML = internalUnavailable(
        state.session,
        error.message,
        internalReceiptRecovery(state.pending),
      );
    } else if (state.session?.actor.role === "client" && error.status !== 401)
      clientUnavailable(error);
    else {
      await initialHealth;
      if (owns()) login(error.message);
      else if (ticket === state.generation) invalidateSharedSession();
    }
  } finally {
    if (state.pendingRead?.ticket === ticket) state.pendingRead = null;
    if (ticket === state.generation) state.navigationHash = null;
  }
}
let dialogOpener = null;
function open(title, html) {
  const client = state.session?.actor.role === "client";
  const intakeChooser = title === "Add New Client";
  if (!dialog.open) dialogOpener = document.activeElement;
  dialog.classList.toggle("portal-client-dialog", client);
  dialog.classList.toggle("internal-intake-dialog", intakeChooser);
  dialog.classList.toggle(
    "internal-delete-dialog",
    title === "Delete practice" || title === "Delete provider",
  );
  dialog.classList.toggle(
    "internal-practice-detail-dialog",
    title === "Practice details",
  );
  dialog.innerHTML = client
    ? `<header class="dialog-header"><div><h2 id="dialog-title">${esc(title)}</h2></div><button type="button" class="icon-button" data-action="close" aria-label="Close">${icon("close")}</button></header><div class="dialog-body">${html}</div>`
    : `<button type="button" class="internal-dialog-close" data-action="close" aria-label="Close popup" title="Close">${icon("close")}</button>${intakeChooser ? html : `<h2 id="dialog-title">${esc(title)}</h2>${html}<div class="integration-button-row">${button("Close", "close", "", "c6-text-link")}</div>`}`;
  if (!dialog.open) dialog.showModal();
  mountRequestProgress();
}
dialog.addEventListener("close", () => {
  mountRequestProgress();
  if (
    dialogOpener?.matches?.(
      '[data-action="add-practice"], [data-action="edit-practice"]',
    )
  )
    dialogOpener.disabled = false;
  if (dialogOpener?.isConnected && presentationCurrent()) dialogOpener.focus();
  if (dialog.classList.contains("internal-intake-dialog")) {
    state.practiceIntake = null;
    state.practiceIntakeOptions = null;
  }
  dialog.classList.remove("internal-delete-dialog");
  dialog.classList.remove("internal-intake-dialog");
  dialogOpener = null;
});
const intakeSelect = (name, label, rows, valueKey, labelKey, value = "", placeholder = `Select ${label.toLowerCase()}`) =>
  `<label>${esc(label)}<select name="${esc(name)}" required>
    <option value="">${esc(placeholder)}...</option>
    ${rows
      .map(
        (row) =>
          `<option value="${esc(row[valueKey])}" ${String(row[valueKey]) === String(value) ? "selected" : ""}>${esc(row[labelKey])}</option>`,
      )
      .join("")}
  </select></label>`;
function practiceIntakeFrame(step, content) {
  const steps = [1, 2, 3, 4]
    .map(
      (number) =>
        `<span class="${number === step ? "is-current" : number < step ? "is-complete" : ""}" ${number === step ? 'aria-current="step"' : ""}>${number < step ? "✓" : number}</span>`,
    )
    .join("");
  return `<div class="internal-intake-picker">
    <button type="button" class="internal-dialog-close" data-action="close" aria-label="Close practice setup" title="Close">${icon("close")}</button>
    <button type="button" class="internal-intake-back" data-action="close">← Back to Clients</button>
    <h2 id="dialog-title">Add New Client</h2>
    <p class="internal-intake-intro">Provision a new practice and set up their credentialing workflow.</p>
    <div class="internal-intake-stepper" aria-label="Step ${step} of 4">${steps}</div>
    ${content}
  </div>`;
}
function renderPracticeIntakeWizard() {
  const draft = state.practiceIntake,
    data = state.practiceIntakeOptions;
  if (!draft || !data || !dialog.open) return;
  dialog.classList.add("internal-intake-dialog");
  const states = data.states ?? [],
    specialties = [
      ...new Map(
        (data.specialtyLicenses ?? []).map((row) => [
          row.specialty_id,
          { id: row.specialty_id, name: row.specialty_name },
        ]),
      ).values(),
    ];
  const form =
    draft.step === 1
      ? renderPracticeProfileStep(draft.practice, data, states)
      : draft.step === 2
        ? renderProviderCredentialsStep(
            draft.providers,
            data,
            states,
            specialties,
          )
        : draft.step === 3
          ? renderPayerMatrixStep(draft, data, states)
          : renderDocumentRequirementsStep(draft);
  const previous =
    draft.step > 1
      ? '<button type="button" class="internal-intake-back-step" data-action="intake-step-back">Back</button>'
      : "";
  const nextLabel =
    draft.step === 1
      ? "Next: Providers Profile"
      : draft.step === 2
        ? "Next: Payer Matrix"
        : draft.step === 3
          ? "Next: Document Requirements"
          : "Create Practice";
  dialog.innerHTML = practiceIntakeFrame(
    draft.step,
    `<section class="internal-intake-panel">${form}${draft.step === 4 ? renderPracticeIntakeReview(draft, data) : ""}<p class="internal-intake-error" data-intake-error role="alert" hidden></p><footer class="internal-intake-footer">${previous}<button type="button" class="internal-intake-next" data-action="intake-step-next">${nextLabel} <span aria-hidden="true">›</span></button></footer></section>`,
  );
  mountRequestProgress();
}
function renderPracticeProfileStep(practice, data, states) {
  const group = practice.credentialingType === "group";
  const npiType = group ? 2 : 1;
  return `<form id="practice-intake-form" class="internal-intake-form">
    <h3><svg class="internal-intake-heading-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M2 21h20M9 7h2m2 0h2M9 11h2m2 0h2M10 21v-5h4v5"/></svg>Practice Profile Setup</h3>
    <div class="internal-intake-form-grid">
      ${intakeSelect("assignedStaffId", "Assigned Credentialing Specialist", data.staff ?? [], "id", "name", practice.assignedStaffId, "Select staff")}
      <label>Practice / Company Name<input name="companyName" maxlength="160" value="${esc(practice.companyName)}" required></label>
      <label>Practice Admin Email Address<input name="email" type="email" placeholder="clinic-demo-02@synthetic.invalid" pattern="[a-z0-9][a-z0-9._+\\-]{0,63}@synthetic\\.invalid" title="Use a unique email ending in @synthetic.invalid." maxlength="81" value="${esc(practice.email)}" required></label>
      <label>Practice Contact Name<input name="contactName" maxlength="120" value="${esc(practice.contactName)}" required></label>
      <label>Practice Tax ID<input name="taxId" maxlength="32" placeholder="XX-XXXXXXX" value="${esc(practice.taxId)}"></label>
    </div>
    <div class="internal-intake-profile-options">
      <label>Credentialing Type<select name="credentialingType" required>
        <option value="individual" ${practice.credentialingType === "individual" ? "selected" : ""}>Individual (NPI Type 1)</option>
        <option value="group" ${group ? "selected" : ""}>Clinic / Organization (NPI Type 2)</option>
      </select></label>
      <label>Practice NPI (Type ${npiType})<input name="npi" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" placeholder="10-digit NPI Type ${npiType}" value="${esc(practice.npi)}" required></label>
      ${intakeSelect("primaryStateId", "Primary State", states, "id", "name", practice.primaryStateId)}
    </div>
  </form>`;
}
function renderProviderCredentialsStep(providers, data, states, specialties) {
  const rows = providers
    .map((provider, providerIndex) => {
      const licenses = provider.licenses
        .map((license, licenseIndex) => {
          const licenseTypes = [
            ...new Map(
              (data.specialtyLicenses ?? [])
                .filter(
                  (row) =>
                    row.specialty_id === license.specialtyId && row.license_id,
                )
                .map((row) => [
                  row.license_id,
                  { id: row.license_id, name: row.license_name },
                ]),
            ).values(),
          ];
          return `<div class="internal-intake-license-row">
            ${intakeSelect(`provider-${providerIndex}-license-${licenseIndex}-state`, "State", states, "id", "name", license.stateId)}
            ${intakeSelect(`provider-${providerIndex}-license-${licenseIndex}-specialty`, "Specialty", specialties, "id", "name", license.specialtyId)}
            ${intakeSelect(`provider-${providerIndex}-license-${licenseIndex}-type`, "License type", licenseTypes, "id", "name", license.licenseId)}
            <label>License Number<input name="provider-${providerIndex}-license-${licenseIndex}-number" value="${esc(license.licenseNumber)}" maxlength="80" placeholder="License number" required></label>
            ${provider.licenses.length > 1 ? `<button type="button" class="internal-intake-remove" data-action="intake-remove-license" data-id="${providerIndex}:${licenseIndex}" aria-label="Remove license">×</button>` : ""}
          </div>`;
        })
        .join("");
      return `<section class="internal-intake-provider">
        <div class="internal-intake-provider-head"><h4>Provider #${providerIndex + 1} Profile</h4>${providers.length > 1 ? `<button type="button" class="internal-intake-remove" data-action="intake-remove-provider" data-id="${providerIndex}">Remove provider</button>` : ""}</div>
        <div class="internal-intake-form-grid internal-intake-provider-fields">
          <label>Provider Full Name<input name="provider-${providerIndex}-name" value="${esc(provider.fullName)}" maxlength="160" required></label>
          <label>Individual NPI (Type 1)<input name="provider-${providerIndex}-npi" value="${esc(provider.npi)}" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" placeholder="10-digit NPI" required></label>
          ${intakeSelect(`provider-${providerIndex}-specialty`, "Specialty", specialties, "id", "name", provider.specialtyId)}
          <label>Provider Contact Email<input name="provider-${providerIndex}-email" value="${esc(provider.email)}" type="email"></label>
        </div>
        <div class="internal-intake-license-heading"><strong>State Licenses</strong><span>License types follow the selected specialty.</span></div>
        ${licenses}
        <button type="button" class="internal-intake-add-link" data-action="intake-add-license" data-id="${providerIndex}">+ Add State License</button>
      </section>`;
    })
    .join("");
  return `<form id="practice-intake-form" class="internal-intake-form">
    <header class="internal-intake-step-heading"><h3><svg class="internal-intake-heading-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 8v6m-3-3h6"/></svg>Provider Credentials</h3><p>Enter detailed license, specialty, and Type 1 NPI information for each provider.</p></header>
    <div class="internal-intake-providers">${rows}</div>
    <button type="button" class="internal-intake-add-link" data-action="intake-add-provider">+ Add Provider</button>
  </form>`;
}
function renderPayerMatrixStep(draft, data, states) {
  const groups = draft.providers
    .map((provider, providerIndex) => {
      const matches = (data.payerMatrix ?? []).filter((plan) =>
        provider.licenses.some(
          (license) =>
            license.specialtyId === plan.specialty_id &&
            license.licenseId === plan.license_id &&
            license.stateId === plan.state_id,
        ),
      );
      const plans = matches
        .map((plan) => {
          const key = `${providerIndex}:${plan.requirement_id}`;
          return `<label class="internal-intake-plan"><input type="checkbox" name="selectedPlans" value="${esc(key)}" ${draft.selectedPlans.includes(key) ? "checked" : ""}><span><strong>${esc(plan.payer_name)}</strong><small>${esc(plan.plan_name)} · ${esc(plan.state_name || "State")}</small></span></label>`;
        })
        .join("");
      return `<section class="internal-intake-plan-group"><h4>${esc(provider.fullName || `Provider #${providerIndex + 1}`)}</h4>${plans || `<p class="internal-intake-no-plans">No plans are mapped for this provider's exact specialty, license type, and state combination.</p>`}</section>`;
    })
    .join("");
  const customPlan = draft.showCustomPlan
    ? `<div class="internal-intake-custom-plan"><label>Payer name<input name="customPayer" maxlength="160" value="${esc(draft.customPayer)}" required></label><label>Plan name<input name="customPlan" maxlength="160" value="${esc(draft.customPlan)}" required></label>${intakeSelect("customStateId", "State", states, "id", "name", draft.customStateId)}<button type="button" class="internal-intake-add-link" data-action="intake-add-custom-plan">Add this plan</button></div>`
    : "";
  const customPlans = draft.customPlans
    .map(
      (plan, index) =>
        `<li>${esc(plan.payerName)} · ${esc(plan.planName)} · ${esc(plan.stateName)} <button type="button" data-action="intake-remove-custom-plan" data-id="${index}" aria-label="Remove custom plan">×</button></li>`,
    )
    .join("");
  return `<form id="practice-intake-form" class="internal-intake-form">
    <header class="internal-intake-step-heading"><h3><svg class="internal-intake-heading-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></svg>State-Specific Payers Selection</h3><p>Assign state-specific plans to each provider based on the credentialing matrix.</p></header>
    <div class="internal-intake-plan-heading"><strong>Relevant Plans (Specialty + License + State Match)</strong><button type="button" class="internal-intake-add-link" data-action="intake-toggle-custom">+ Add Custom Plan</button></div>
    ${groups}${customPlan}${customPlans ? `<ul class="internal-intake-custom-list">${customPlans}</ul>` : ""}
  </form>`;
}
function renderDocumentRequirementsStep(draft) {
  const selected = draft.documentRequirements ?? [],
    cards = (scope) =>
      intakeDocumentOptions
        .filter((document) => document.scope === scope)
        .map(
          (
            document,
          ) => `<label class="internal-intake-document-option ${selected.includes(document.id) ? "is-selected" : ""}">
            <input type="checkbox" name="documentRequirements" value="${document.id}" ${selected.includes(document.id) ? "checked" : ""}>
            <span class="internal-intake-document-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${paths.docs}"/></svg></span>
            <span class="internal-intake-document-copy"><strong>${esc(document.title)}</strong><small>${esc(document.detail)}</small></span>
            <span class="internal-intake-document-condition">${esc(document.condition)}</span>
          </label>`,
        )
        .join(""),
    summary = renderIntakeDocumentSummary(selected);
  return `<form id="practice-intake-form" class="internal-intake-form">
    <header class="internal-intake-step-heading"><h3><svg class="internal-intake-heading-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths.docs}"/></svg>Document Requirements</h3><p>Choose the documents the practice and providers should prepare.</p></header>
    <p class="internal-intake-document-note">Requirements vary by payer, state, and specialty. Choose the items that apply; conditional documents are marked.</p>
    <section class="internal-intake-document-group"><div class="internal-intake-document-heading"><h4>Practice documents</h4><span>One copy for the practice</span></div><div class="internal-intake-document-grid">${cards("Practice")}</div></section>
    <section class="internal-intake-document-group"><div class="internal-intake-document-heading"><h4>Provider documents</h4><span>Applies to each provider</span></div><div class="internal-intake-document-grid">${cards("Each provider")}</div></section>
    <p class="internal-intake-error" data-intake-documents-error role="alert" hidden></p>
    <section class="internal-intake-document-summary" aria-live="polite"><div><strong>Selected for this intake</strong><span data-document-count>${selected.length} selected</span></div><ul data-document-summary>${summary}</ul></section>
  </form>`;
}
function renderPracticeIntakeReview(draft, options) {
  const matrix = new Map((options.payerMatrix ?? []).map((plan) => [plan.requirement_id, plan]));
  const matchedPlans = draft.selectedPlans.map((key) => {
    const [index, id] = key.split(":");
    const plan = matrix.get(id);
    return plan && draft.providers[index]
      ? `${draft.providers[index].fullName} · ${plan.payer_name} · ${plan.plan_name}`
      : "";
  }).filter(Boolean);
  const plans = [...matchedPlans, ...draft.customPlans.map((plan) => `${plan.payerName} · ${plan.planName} · ${plan.stateName} (custom)`)];
  const list = (items) => `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
  return `<section class="internal-intake-review" aria-label="Review before saving">
    <h3>Review before saving</h3>
    <p><strong>${esc(draft.practice.companyName)}</strong> · ${esc(draft.practice.email)}</p>
    <h4>Providers</h4>${list(draft.providers.map((provider) => provider.fullName))}
    <h4>Payer plans</h4>${plans.length ? list(plans) : "<p>No payer plans selected.</p>"}
    <p class="internal-intake-save-note">The selected document checklist above will be saved with this practice.</p>
  </section>`;
}
function renderIntakeDocumentSummary(selectedIds) {
  const selected = intakeDocumentOptions.filter((document) =>
    selectedIds.includes(document.id),
  );
  if (!selected.length)
    return '<li class="is-empty">Select documents above to add them to this checklist.</li>';
  return selected
    .map(
      (document) =>
        `<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths.docs}"/></svg><span>${esc(document.title)}</span><small>${esc(document.scope)}</small></li>`,
    )
    .join("");
}
function updateIntakeDocumentSummary() {
  const draft = state.practiceIntake,
    count = dialog.querySelector("[data-document-count]"),
    summary = dialog.querySelector("[data-document-summary]");
  if (!draft || !count || !summary) return;
  const selected = draft.documentRequirements ?? [];
  count.textContent = `${selected.length} selected`;
  summary.innerHTML = renderIntakeDocumentSummary(selected);
  if (selected.length) dialog.querySelector("[data-intake-documents-error]").hidden = true;
}
function setIntakeFieldError(field, message) {
  const label = field.closest("label");
  if (!label) return;
  const id = `intake-error-${field.name}`;
  let feedback = label.querySelector(".internal-intake-field-error");
  if (!message && !feedback) return;
  if (!feedback) {
    feedback = document.createElement("small");
    feedback.id = id;
    feedback.className = "internal-intake-field-error";
    label.append(feedback);
  }
  feedback.textContent = message;
  feedback.hidden = !message;
  if (message) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", id);
  } else {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  }
}
dialog.addEventListener("invalid", (event) => {
  const field = event.target;
  if (field.form?.id === "practice-intake-form")
    setIntakeFieldError(field, field.validity.patternMismatch ? (field.title || "Enter a 10-digit NPI.") : field.validationMessage);
}, true);
dialog.addEventListener("input", (event) => {
  if (event.target.form?.id === "practice-intake-form")
    setIntakeFieldError(event.target, "");
});
function capturePracticeIntake() {
  const draft = state.practiceIntake,
    form = dialog.querySelector("#practice-intake-form");
  if (!draft || !form) return;
  const values = new FormData(form),
    value = (name) => String(values.get(name) ?? "");
  if (draft.step === 1) {
    Object.assign(draft.practice, {
      assignedStaffId: value("assignedStaffId"),
      companyName: value("companyName"),
      email: value("email"),
      contactName: value("contactName"),
      taxId: value("taxId"),
      credentialingType: value("credentialingType"),
      npi: value("npi"),
      primaryStateId: value("primaryStateId"),
    });
  } else if (draft.step === 2) {
    draft.providers = draft.providers.map((provider, providerIndex) => ({
      fullName: value(`provider-${providerIndex}-name`),
      npi: value(`provider-${providerIndex}-npi`),
      specialtyId: value(`provider-${providerIndex}-specialty`),
      email: value(`provider-${providerIndex}-email`),
      licenses: provider.licenses.map((license, licenseIndex) => ({
        stateId: value(
          `provider-${providerIndex}-license-${licenseIndex}-state`,
        ),
        specialtyId: value(
          `provider-${providerIndex}-license-${licenseIndex}-specialty`,
        ),
        licenseId: value(
          `provider-${providerIndex}-license-${licenseIndex}-type`,
        ),
        licenseNumber: value(
          `provider-${providerIndex}-license-${licenseIndex}-number`,
        ),
      })),
    }));
  } else if (draft.step === 3) {
    draft.selectedPlans = [
      ...form.querySelectorAll('input[name="selectedPlans"]:checked'),
    ].map((input) => input.value);
    draft.customPayer = value("customPayer");
    draft.customPlan = value("customPlan");
    draft.customStateId = value("customStateId");
  } else if (draft.step === 4) {
    draft.documentRequirements = [
      ...form.querySelectorAll('input[name="documentRequirements"]:checked'),
    ].map((input) => input.value);
  }
}
function describeFields(fields, draft = {}) {
  return fields
    .map((f) => {
      const value = draft[f.name] ?? f.value ?? "";
      if (f.hidden)
        return `<input type="hidden" name="${esc(f.name)}" value="${esc(value)}">`;
      return `<label for="field-${esc(f.name)}">${esc(f.label)}</label>${
        f.choices
          ? `<select id="field-${esc(f.name)}" name="${esc(f.name)}" ${f.required ? "required" : ""}>${f.choices
              .map((o) => {
                const v = typeof o === "string" ? o : o.value,
                  label = typeof o === "string" ? o : o.label;
                return `<option value="${esc(v)}" ${String(value) === v ? "selected" : ""}>${esc(label)}</option>`;
              })
              .join("")}</select>`
          : f.multiline
            ? `<textarea id="field-${esc(f.name)}" name="${esc(f.name)}" ${f.required ? "required" : ""} maxlength="${f.max ?? 2000}">${esc(value)}</textarea>`
            : `<input id="field-${esc(f.name)}" name="${esc(f.name)}" value="${esc(value)}" ${f.required ? "required" : ""} maxlength="${f.max ?? 300}">`
      }`;
    })
    .join("");
}
function localId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(9)}`;
}
function showLocalDocumentForm(
  providerId = "",
  requirementId = "",
  replaceExisting = false,
) {
  const providers = state.clientData?.providers ?? [],
    requested = state.clientData?.documents?.find(
      (d) => d.id === requirementId,
    ),
    recordId = requested?.id ?? localId("b6000000");
  open(
    replaceExisting
      ? "Replace required document"
      : requested
        ? "Upload the required document"
        : "Upload a document",
    `<form id="local-document-form" class="portal-form"><input type="hidden" name="recordId" value="${esc(recordId)}"><input type="hidden" name="requirementId" value="${esc(requested?.id ?? "")}"><input type="hidden" name="replace" value="${replaceExisting ? "true" : "false"}">${requested ? `<p class="c6-sheet-context">${esc(requested.name)} · ${replaceExisting ? "The new file replaces the saved copy and returns this same record to review." : "This upload updates the required record and keeps its provider relation."}</p><input type="hidden" name="providerId" value="${esc(requested.providerId)}"><p class="c6-footnote">Provider: ${esc(requested.provider ?? "Clinic provider")}</p>` : `<label for="local-doc-provider">Provider</label><select id="local-doc-provider" name="providerId" required>${providers.map((p) => `<option value="${esc(p.id)}" ${p.id === providerId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>`}<label for="local-doc-file">Document file</label><p id="local-doc-file-help">Synthetic UTF-8 .txt files only, up to 20 KB.</p><input id="local-doc-file" name="file" type="file" aria-describedby="local-doc-file-help" accept="text/plain,.txt" required><details class="c6-sheet-detail"><summary>Add a comment (optional)</summary><label for="local-doc-comment">Comment</label><textarea id="local-doc-comment" name="comment" maxlength="1000" rows="3"></textarea></details><progress id="local-upload-progress" max="3" value="0" aria-label="Upload and refresh progress"></progress><p id="local-upload-stage" class="local-upload-stage" role="status" aria-live="polite"></p><p id="local-form-error" role="alert"></p><button type="submit" class="c6-primary"><span data-local-upload-label>${replaceExisting ? "Replace and send for review" : requested ? "Upload and update required record" : "Upload document"}</span></button></form>`,
  );
}
function practiceInputMessage(field) {
  return (
    {
      companyName: "Enter a practice name (up to 160 characters).",
      contactName: "Enter a practice contact name (up to 120 characters).",
      email:
        "Use a unique synthetic email such as clinic-demo-02@synthetic.invalid.",
      assignedStaffId:
        "Choose an employee for Assigned Credentialing Specialist.",
      primaryStateId: "Choose the practice's Primary State.",
      credentialingType: "Choose Individual or Clinic / Organization.",
      npi: "Enter a 10-digit Practice NPI matching the selected credentialing type.",
      taxId: "Practice Tax ID must be 32 characters or fewer.",
      providers: "Add at least one provider (maximum 50).",
      selectedPlans: "Review the selected payer plans and try again.",
      customPlans: "Review the custom payer plans and try again.",
      documentRequirements: "Choose at least one document requirement.",
    }[field] ?? "Check the practice setup fields and try again."
  );
}
function localActionMessage(error) {
  return (
    {
      LOCAL_DOCUMENT_INVALID:
        "Choose a synthetic .txt file starting with SYNTHETIC, under 20 KB, with no leading or trailing spaces.",
      LOCAL_DOCUMENT_NOT_REPLACEABLE:
        "This document can no longer be replaced in its current state. Refresh Documents and try again.",
      LOCAL_RELATION_INVALID: "Choose a provider from this clinic.",
      LOCAL_UPLOAD_STORE_UNAVAILABLE: "The local file folder is unavailable.",
      LOCAL_IDEMPOTENCY_CONFLICT:
        "This upload ID already belongs to a different file. Choose the file again.",
      LOCAL_DATABASE_WRITE_DENIED:
        "The upload could not be saved. Please try again or contact support.",
      CLIENT_DATA_ACCESS_DENIED:
        "Your signed-in account cannot access this clinic data. Check its Supabase table policies.",
      CLIENT_STORAGE_ACCESS_DENIED:
        "The private file policy denied this upload. Check the signed-in user storage policies.",
      CLIENT_DATA_UNAVAILABLE:
        "The clinic database could not be reached. Try again.",
      CLIENT_STORAGE_UNAVAILABLE:
        "The private file could not be saved. Try again.",
      PRIVATE_UPLOAD_CLEANUP_UNCONFIRMED:
        "The file save needs attention. Refresh the page before retrying.",
    }[error.code] ?? error.message
  );
}
function actionForm(action) {
  if (!action) {
    notice("This action is no longer available. Refresh the current work.");
    return;
  }
  if (state.pending) {
    notice("Check the pending action before starting another save.");
    return;
  }
  if (
    action.kind === "document.upload" ||
    action.kind === "document.external-upload"
  ) {
    if (state.session?.actor.role === "client") {
      const sheet = clientUploadDialog(state.model, action, date);
      open(sheet.title, sheet.html);
      return;
    }
    open(
      action.kind === "document.upload"
        ? "Add requested document"
        : "Add document received externally",
      `<p class="integration-file">Accepted format: UTF-8 .txt file, up to 20 KB.</p><form id="upload-form" class="portal-form" data-action-id="${esc(action.id)}"><label for="document-file">Document</label><input id="document-file" name="file" type="file" accept="text/plain,.txt" required><label for="received-at">Actual receipt time (UTC)</label><input id="received-at" name="receivedAt" value="${new Date().toISOString()}" required><p id="form-error" role="alert"></p><button class="c6-primary" type="submit">Upload this version</button></form>`,
    );
    return;
  }
  const fields = fieldsFor(action, state.workspace.data);
  if (state.session?.actor.role === "client") {
    const copy = clientCommandPresentation(action, fields),
      thread = state.model.threads.find(
        (t) => t.id === (action.threadId ?? action.targetId),
      );
    open(
      copy.title,
      `<p class="c6-sheet-context">${esc(thread?.subject ?? state.model.practice.name)}</p><p>${esc(copy.intro)}</p><form id="command-form" class="portal-form" data-action-id="${esc(action.id)}">${describeFields(copy.fields)}<p id="form-error" role="alert"></p><button class="c6-primary" type="submit">${esc(copy.submit)} ${icon("arrow")}</button><p class="c6-footnote">Demo conversation only. Nothing is emailed or sent outside this workspace.</p></form>`,
    );
    return;
  }
  const isAdminDocumentRequest =
    state.session?.actor.role === "admin" && action.kind === "document.request";
  const requestedDocument = isAdminDocumentRequest
    ? state.model.requirements.find((item) => item.id === action.requirementId)
    : null;
  open(
    action.label,
    `${isAdminDocumentRequest ? `<p class="c6-sheet-context"><strong>Request for ${esc(state.model.practice.name)}</strong>${requestedDocument ? ` · ${esc(requestedDocument.title)}` : ""}</p><p>This request will appear in this clinic’s Documents.</p>` : ""}${internalReviewContext(action, state.workspace)}<form id="command-form" class="portal-form" data-action-id="${esc(action.id)}">${describeFields(fields)}<p id="form-error" role="alert"></p><button class="c6-primary" type="submit">${isAdminDocumentRequest ? "Request document" : "Save action"}</button></form>`,
  );
}
const recoverInternal = createInternalRecovery({
  state,
  api,
  pendingSave,
  onConfirmed: async () => {
    dialog.close();
    notice("Saved action confirmed.");
    if (!state.model)
      history.replaceState(
        { portal: 1 },
        "",
        internalHash({ page: "dashboard" }),
      );
    await load();
  },
  onUnconfirmed: async (status) => {
    state.error =
      status === "unknown"
        ? "No saved receipt found. Keep the original operation; retry only from its authorized practice."
        : "Confirmation remains uncertain. The original operation is retained.";
    if (state.model) render();
    else
      app.innerHTML = internalUnavailable(
        state.session,
        state.error,
        internalReceiptRecovery(state.pending),
      );
  },
});
async function postPending() {
  let p = state.pending;
  if (!p) return;
  const owner = {
    session: state.session,
    actorId: p.command.actorId,
    practiceId: p.practiceId,
    generation: state.generation,
    epoch: state.sessionEpoch,
    pending: p,
    snapshot: JSON.stringify(p),
  };
  const owns = () =>
    state.session === owner.session &&
    state.session?.actor.id === owner.actorId &&
    (state.session?.practiceId ?? state.model?.practice.id) ===
      owner.practiceId &&
    state.generation === owner.generation &&
    state.sessionEpoch === owner.epoch &&
    state.pending === owner.pending &&
    JSON.stringify(state.pending) === owner.snapshot;
  if (!owns()) return;
  try {
    if (p.kind === "upload" && !p.intentId) {
      const intent = await api("/api/storage/intents", {
        method: "POST",
        data: p.metadata,
      });
      if (!owns()) return;
      p = bindUploadIntent(p, intent);
      state.pending = p;
      owner.pending = p;
      owner.snapshot = JSON.stringify(p);
      if (pendingSave(owner.actorId, p, p.command.key) === false)
        throw Error("The recovered upload intent could not be retained.");
      if (intent.state === "pending") {
        p.recoveryState = "unknown";
        owner.snapshot = JSON.stringify(p);
        pendingSave(owner.actorId, p, p.command.key);
        throw Error(
          "The original intent is recovered. Resume the same file to upload its bytes.",
        );
      }
    }
    const result = await api(
      p.kind === "upload" ? "/api/storage/finalize" : "/api/command",
      {
        method: "POST",
        data: p.kind === "upload" ? { intentId: p.intentId } : p.command,
      },
    );
    if (!owns()) return;
    if (!commandAcknowledged(p, result))
      throw Error(
        "Save confirmation is incomplete. The pending operation is retained.",
      );
    if (pendingSave(owner.actorId, null, p.command.key) === false)
      throw Error(
        "The saved operation could not be reconciled with browser storage.",
      );
    if (p.supportSubmission) reconcileInlineSupport(p);
    state.pending = null;
    dialog.close();
    notice("Saved and confirmed.");
    await load();
  } catch (error) {
    if (!owns()) return;
    throw error;
  }
}
async function checkRecovery() {
  const p = state.pending;
  if (!p) return;
  const owner = {
    session: state.session,
    actorId: p.command.actorId,
    practiceId: p.practiceId,
    generation: state.generation,
    epoch: state.sessionEpoch,
    pending: p,
    snapshot: JSON.stringify(p),
  };
  const owns = () =>
    state.session === owner.session &&
    state.session?.actor.id === owner.actorId &&
    (state.session?.practiceId ?? state.model?.practice.id) ===
      owner.practiceId &&
    state.generation === owner.generation &&
    state.sessionEpoch === owner.epoch &&
    state.pending === owner.pending &&
    JSON.stringify(state.pending) === owner.snapshot;
  if (!owns()) return;
  try {
    const result = await api(
      `/api/recovery?${new URLSearchParams({ key: p.command.key })}`,
    );
    if (!owns()) return;
    const classification = classifyRecovery(p, result);
    if (classification === "confirmed") {
      if (pendingSave(owner.actorId, null, p.command.key) === false)
        throw Error(
          "The recovered operation could not be reconciled with browser storage.",
        );
      if (p.supportSubmission) reconcileInlineSupport(p);
      state.pending = null;
      dialog.close();
      notice("Saved action confirmed.");
      await load();
    } else {
      p.recoveryState = classification;
      owner.snapshot = JSON.stringify(p);
      pendingSave(owner.actorId, p, p.command.key);
      state.error =
        classification === "unknown"
          ? "No saved receipt found. Retry the unchanged operation."
          : "Confirmation remains uncertain. Your original operation is retained.";
      render();
    }
  } catch (error) {
    if (!owns()) return;
    throw error;
  }
}
async function abandonPendingUpload() {
  const p = state.pending;
  if (
    p?.kind !== "upload" ||
    !p.intentId ||
    !state.session ||
    !presentationCurrent()
  )
    return;
  const owner = {
    session: state.session,
    actorId: p.command.actorId,
    practiceId: p.practiceId,
    generation: state.generation,
    epoch: state.sessionEpoch,
    pending: p,
    snapshot: JSON.stringify(p),
  };
  const owns = () =>
    state.session === owner.session &&
    state.session?.actor.id === owner.actorId &&
    (state.session?.practiceId ?? state.model?.practice.id) ===
      owner.practiceId &&
    state.generation === owner.generation &&
    state.sessionEpoch === owner.epoch &&
    state.pending === owner.pending &&
    JSON.stringify(state.pending) === owner.snapshot;
  try {
    const result = await api("/api/storage/abandon", {
      method: "POST",
      data: { intentId: p.intentId },
    });
    if (!owns()) return;
    if (
      result?.ok !== true ||
      result.state !== "abandoned" ||
      result.documentReceived !== false
    )
      throw Error("The unfinished upload was not confirmed as cleared.");
    if (pendingSave(owner.actorId, null, p.command.key) === false)
      throw Error(
        "The cleared upload could not be reconciled with browser storage.",
      );
    state.pending = null;
    state.error = "";
    dialog.close();
    await load();
    const action = state.model?.actions.find(
      (a) =>
        a.kind === "document.upload" &&
        a.requirementId === p.command.requirementId,
    );
    if (action) actionForm(action);
    else
      notice(
        "The old upload was cleared. Refresh the current document request before starting another.",
      );
  } catch (error) {
    if (!owns()) return;
    if (error.code === "UPLOAD_ALREADY_FINALIZED") {
      await checkRecovery();
      return;
    }
    state.error =
      error.code === "STORAGE_DELETE_UNCONFIRMED"
        ? "The private demo file could not be cleared yet. Check the saved action and retry this cleanup."
        : error.message;
    render();
  }
}
async function submit(form) {
  const owner = {
    session: state.session,
    actorId: state.session?.actor.id,
    practiceId: state.model?.practice.id,
    generation: state.generation,
    epoch: state.sessionEpoch,
    pending: state.pending,
    snapshot: JSON.stringify(state.pending),
  };
  const owns = () =>
    state.session === owner.session &&
    state.session?.actor.id === owner.actorId &&
    (state.session?.practiceId ?? state.model?.practice.id) ===
      owner.practiceId &&
    state.generation === owner.generation &&
    state.sessionEpoch === owner.epoch &&
    state.pending === owner.pending &&
    JSON.stringify(state.pending) === owner.snapshot;
  if (!owns()) return;
  const error = form.querySelector("#form-error");
  const submitButton = form.querySelector("button[type=submit]"),
    submitLabel = submitButton?.textContent;
  if (submitButton) {
    submitButton.disabled = true;
    if (["edit-practice-form", "edit-provider-form"].includes(form.id) ||
        (form.id === "reassign-form" && owner.session?.actor.role === "admin"))
      submitButton.textContent = "Saving…";
  }
  try {
    const action =
        state.model.actions.find((a) => a.id === form.dataset.actionId) ??
        (state.pending?.kind === "upload" &&
        state.pending.actionId === form.dataset.actionId
          ? {
              id: state.pending.actionId,
              requirementId: state.pending.command.requirementId,
            }
          : null),
      values = Object.fromEntries(new FormData(form));
    if (form.id === "add-practice-form") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can add a practice.");
      const result = await api("/api/staff-data/practices", {
        method: "POST",
        data: {
          companyName: values.companyName,
          contactName: values.contactName,
          email: values.email,
          assignedStaffId: values.assignedStaffId,
        },
      });
      if (!owns()) return;
      if (result?.ok !== true || !result.practiceId)
        throw Error("The practice could not be confirmed as saved.");
      state.error = "";
      dialog.close();
      await load();
      notice("Practice added and assigned to the selected employee.");
      return;
    }
    if (form.id === "edit-practice-form") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can edit a practice.");
      const practiceId = form.dataset.practiceId;
      const result = await api(
        `/api/staff-data/practices/${encodeURIComponent(practiceId)}`,
        {
          method: "PUT",
          data: {
            companyName: values.companyName,
            contactName: values.contactName,
            email: values.email,
            assignedStaffId: values.assignedStaffId,
            taxId: values.taxId,
            npiType2: values.npiType2,
          },
        },
      );
      if (!owns()) return;
      if (result?.ok !== true || result.practiceId !== practiceId)
        throw Error("The practice update could not be confirmed.");
      state.error = "";
      dialog.close();
      await load();
      notice("Practice details and employee assignment updated.");
      return;
    }
    if (form.id === "edit-provider-form") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can edit a provider.");
      const providerId = form.dataset.providerId,
        practiceId = form.dataset.practiceId;
      const result = await api(
        `/api/staff-data/providers/${encodeURIComponent(providerId)}`,
        {
          method: "PUT",
          data: {
            practiceId,
            fullName: values.fullName,
            npi: values.npi,
            email: values.email,
          },
        },
      );
      if (!owns()) return;
      if (result?.ok !== true || result.providerId !== providerId)
        throw Error("The provider update could not be confirmed.");
      dialog.close();
      await load();
      notice("Provider details updated.");
      return;
    }
    if (form.id !== "reassign-form" && !action)
      throw Error("This action is no longer available.");
    if (form.id === "upload-form") {
      const file = form.querySelector("[name=file]").files[0];
      if (!file) throw Error("Choose a valid .txt file.");
      const bytes = await file.arrayBuffer();
      if (!owns()) return;
      validateDemoTextFile(file, bytes);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      if (!owns()) return;
      const hash = [...new Uint8Array(digest)]
          .map((x) => x.toString(16).padStart(2, "0"))
          .join(""),
        key =
          state.pending?.kind === "upload"
            ? state.pending.command.key
            : crypto.randomUUID();
      const metadata =
        state.pending?.kind === "upload"
          ? state.pending.metadata
          : {
              key,
              requirementId: action.requirementId,
              synthetic: true,
              bytes: bytes.byteLength,
              digest: hash,
              contentType: "text/plain",
              fileName: file.name,
              receivedAt: values.receivedAt,
            };
      if (
        metadata.digest !== hash ||
        metadata.bytes !== bytes.byteLength ||
        metadata.fileName !== file.name
      )
        throw Error(
          "Resume requires the same unchanged file; the original operation is retained.",
        );
      if (
        state.pending &&
        (state.pending.kind !== "upload" ||
          state.pending.practiceId !== owner.practiceId ||
          state.pending.command.actorId !== owner.actorId ||
          state.pending.command.requirementId !== action.requirementId)
      )
        throw Error("The pending operation belongs to another context.");
      state.pending = state.pending ?? {
        kind: "upload",
        actionId: action.id,
        metadata,
        practiceId: owner.practiceId,
        acknowledgementVersion: 1,
        command: {
          actorId: owner.actorId,
          key,
          type: "upload",
          requirementId: action.requirementId,
        },
      };
      owner.pending = state.pending;
      owner.snapshot = JSON.stringify(state.pending);
      if (pendingSave(owner.actorId, state.pending, key) === false)
        throw Error(
          "The upload operation could not be retained. Retry when browser session storage is available.",
        );
      const intent = await api("/api/storage/intents", {
        method: "POST",
        data: metadata,
      });
      if (!owns()) return;
      state.pending = bindUploadIntent(state.pending, intent);
      owner.pending = state.pending;
      owner.snapshot = JSON.stringify(state.pending);
      if (pendingSave(owner.actorId, state.pending, key) === false)
        throw Error("The upload intent could not be retained.");
      if (intent.upload?.url) {
        const destination = new URL(intent.upload.url);
        if (
          destination.origin !== location.origin &&
          destination.origin !== state.health.storageOrigin
        )
          throw Error(
            "Upload destination is outside the verified staging target.",
          );
        const mediated = intent.upload.mode === "application-mediated";
        if (
          mediated &&
          (destination.origin !== location.origin ||
            destination.pathname !== `/api/storage/upload/${intent.intentId}` ||
            destination.search ||
            destination.hash)
        )
          throw Error("The mediated upload target could not be confirmed.");
        const finish = startRequestProgress();
        let saved;
        try {
          saved = await fetch(intent.upload.url, {
            method: "PUT",
            body: bytes,
            headers: {
              "Content-Type": "text/plain",
              ...(mediated ? intent.upload.headers : {}),
            },
            credentials: mediated ? "same-origin" : "omit",
            redirect: "error",
          });
        } finally {
          finish();
        }
        if (!owns()) return;
        if (!saved.ok)
          throw Error(
            "The upload did not confirm. Keep this file and check the saved action.",
          );
      }
    } else {
      if (
        form.id === "reassign-form" &&
        state.workspace?.data?.staffWorkspace
      ) {
        const isAdmin = owner.session?.actor.role === "admin";
        const selectedStaff = form.elements.namedItem("newOwnerId").selectedOptions[0]?.textContent;
        const scope = isAdmin ? captureRead() : null;
        const allocationRoute = location.hash;
        const result = await api("/api/staff-data/reassign", {
          method: "POST",
          data: {
            practiceId: owner.practiceId,
            newStaffId: values.newOwnerId,
            reason: values.reason,
          },
        });
        if (!owns()) return;
        if (result?.ok !== true || result.practiceId !== owner.practiceId ||
            (isAdmin && result.staffId !== values.newOwnerId))
          throw Error("The responsibility transfer could not be confirmed.");
        state.error = "";
        dialog.close();
        await load();
        if (isAdmin) {
          if (!ownsRead(scope) || !presentationCurrent() || location.hash !== allocationRoute) return;
          const count = (value, name) => Number.isInteger(value) && value >= 0 ? `${value} ${name}` : "";
          const transfers = [
            count(result.workItemsChanged, "work items"),
            count(result.ticketsChanged, "Support conversations"),
          ].filter(Boolean);
          const message = [`Practice assigned to ${selectedStaff}.`, transfers.length ? `Transferred ${transfers.join(" and ")}.` : ""].filter(Boolean).join(" ");
          const refreshedOwner = state.workspace?.authorizedPracticeChoices?.find((practice) => practice.id === owner.practiceId);
          const feedback = app.querySelector("[data-admin-reassignment-result]");
          if (feedback && refreshedOwner?.ownerId === result.staffId) {
            feedback.textContent = message;
            feedback.hidden = false;
          } else {
            notice(message);
          }
          return;
        }
        notice("Practice responsibility and unfinished work were reassigned.");
        return;
      }
      const command =
        form.id === "reassign-form"
          ? {
              actorId: owner.actorId,
              key: crypto.randomUUID(),
              type: "practice.reassign",
              practiceId: owner.practiceId,
              newOwnerId: values.newOwnerId,
              reason: values.reason,
            }
          : buildCommand(action, values, {
              actorId: owner.actorId,
              key: crypto.randomUUID(),
            });
      state.pending = {
        kind: "command",
        practiceId: owner.practiceId,
        acknowledgementVersion: 1,
        command,
      };
      if (form.classList?.contains("portal-inline-support"))
        bindInlineSupportSubmission(state.pending, form);
      owner.pending = state.pending;
      owner.snapshot = JSON.stringify(state.pending);
    }
    if (
      pendingSave(owner.actorId, state.pending, state.pending.command.key) ===
      false
    )
      throw Error("The operation could not be retained.");
    await postPending();
  } catch (e) {
    if (!owns()) return;
    if (error) error.textContent = e.message;
    state.error = e.message;
    if (state.model) render();
  } finally {
    if (owns() && form.isConnected && submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = submitLabel;
    }
  }
}
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target;
    if (
      !["client-provider-form", "local-create-support-form"].includes(form.id)
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!presentationCurrent() || state.session?.actor.role !== "client") {
      notice("Your sign-in has expired. Please sign in again.");
      return;
    }
    const submit = form.querySelector("button[type=submit]"),
      error = form.querySelector('[role="alert"]');
    if (submit?.disabled) return;
    if (error) error.textContent = "";
    if (submit) {
      submit.disabled = true;
      submit.setAttribute("aria-busy", "true");
      submit.dataset.originalLabel = submit.textContent;
      submit.textContent =
        form.id === "client-provider-form"
          ? "Saving provider…"
          : "Sending request…";
    }
    try {
      const values = Object.fromEntries(new FormData(form));
      if (form.id === "client-provider-form") {
        rememberProviderDraft(form);
        const licenseRows = [
            ...form.querySelectorAll("[data-license-row]"),
          ].map((row) => ({
            stateId: row.querySelector('[name="licenseState"]').value,
            licenseType: row.querySelector('[name="licenseType"]').value,
            licenseNumber: row
              .querySelector('[name="stateLicenseNumber"]')
              .value.trim(),
            expiryDate: row.querySelector('[name="expiryDate"]').value,
          })),
          licenses = licenseRows.filter(
            (row) =>
              row.stateId ||
              row.licenseType ||
              row.licenseNumber ||
              row.expiryDate,
          );
        const incomplete = licenseRows.findIndex(
          (row) =>
            (row.stateId ||
              row.licenseType ||
              row.licenseNumber ||
              row.expiryDate) &&
            (!row.stateId || !row.licenseType || !row.licenseNumber),
        );
        if (incomplete !== -1) {
          const row = licenseRows[incomplete];
          const missing = !row.stateId
            ? "licenseState"
            : !row.licenseType
              ? "licenseType"
              : "stateLicenseNumber";
          const field = form
            .querySelectorAll("[data-license-row]")
            [incomplete].querySelector(`[name="${missing}"]`);
          field.setCustomValidity(
            "Complete this license field or clear the license row.",
          );
          field.reportValidity();
          field.setCustomValidity("");
          throw Error(
            "Complete the highlighted state license field before saving.",
          );
        }
        const planLookup = new Map(
          (state.clientData?.catalog?.availablePayers ?? []).flatMap((payer) =>
            (payer.plans ?? []).map((plan) => [
              plan.id,
              { payerId: payer.id, planId: plan.id, stateId: plan.stateId },
            ]),
          ),
        );
        const enrollments = [
          ...form.querySelectorAll('[name="planId"]:checked'),
        ].map((checkbox) => planLookup.get(checkbox.value));
        if (enrollments.some((row) => !row))
          throw Error(
            "Refresh the provider page and choose a current payer plan.",
          );
        await api("/api/client-data/providers", {
          method: "POST",
          data: {
            providerId: values.providerId,
            fullName: values.fullName,
            npi: values.npi || undefined,
            specialty: values.specialty,
            email: values.email || undefined,
            phone: values.phone || undefined,
            taxId: values.taxId || undefined,
            dateOfBirth: values.dateOfBirth || undefined,
            licenseNumber: values.licenseNumber || undefined,
            licenses,
            enrollments,
          },
        });
      } else {
        const ticketId = form.dataset.ticketId || crypto.randomUUID();
        form.dataset.ticketId = ticketId;
        rememberSupportRequest(form);
        await api("/api/client-data/support", {
          method: "POST",
          data: {
            ticketId,
            category: values.category,
            subject: values.subject,
            description: values.description,
          },
        });
      }
      if (!presentationCurrent() || !form.isConnected) return;
      if (form.id === "client-provider-form") {
        state.clientProviderDraft = null;
        notice("Provider added to your practice.");
        await navigateClient(
          routeHash({ page: "provider", id: values.providerId }),
        );
        return;
      }
      state.clientSupportRequestDraft = null;
      notice("Support request sent.");
      await navigateClient(
        routeHash({ page: "support", id: form.dataset.ticketId }),
      );
    } catch (failure) {
      if (error)
        error.textContent =
          failure.code === "CLIENT_PROVIDER_DUPLICATE_LICENSE"
            ? "Remove the duplicate state license before saving."
            : failure.code === "CLIENT_PROVIDER_DUPLICATE_PLAN"
              ? "Select each payer plan only once."
              : failure.code === "LOCAL_RELATION_INVALID"
                ? "Choose a specialty, state, and license type from the available list."
                : failure.code === "LOCAL_DATABASE_WRITE_DENIED"
                  ? "This change could not be saved. Please contact your practice team."
                  : failure.message;
    } finally {
      if (submit?.isConnected) {
        submit.disabled = false;
        submit.removeAttribute("aria-busy");
        if (submit.dataset.originalLabel)
          submit.textContent = submit.dataset.originalLabel;
      }
    }
  },
  true,
);
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target;
    if (form.id !== "local-document-form") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!presentationCurrent() || !state.clientData) {
      notice("Your client session is no longer current. Sign in again.");
      return;
    }
    const submit = form.querySelector("button[type=submit]"),
      submitLabel =
        submit?.querySelector("[data-local-upload-label]")?.textContent ??
        submit?.textContent,
      label = submit?.querySelector("[data-local-upload-label]"),
      error = form.querySelector("#local-form-error");
    // Keep progress centered over the open dialog while the request is running.
    const uploadOverlay = document.createElement("div");
    uploadOverlay.className = "local-upload-overlay";
    uploadOverlay.setAttribute("role", "status");
    uploadOverlay.setAttribute("aria-live", "polite");
    uploadOverlay.innerHTML = `<div class="local-upload-overlay-card"><span class="portal-page-spinner" aria-hidden="true"></span><strong>Saving your document</strong><p data-upload-overlay-message>Checking the selected file…</p><progress max="3" value="1" aria-label="Upload progress"></progress></div>`;
    const uploadMessage = uploadOverlay.querySelector(
      "[data-upload-overlay-message]",
    );
    form.closest("dialog")?.append(uploadOverlay);
    if (submit) {
      submit.disabled = true;
      submit.setAttribute("aria-busy", "true");
    }
    form.setAttribute("aria-busy", "true");
    try {
      const stage = form.querySelector("#local-upload-stage"),
        progress = form.querySelector("#local-upload-progress"),
        file = form.querySelector("[name=file]")?.files?.[0];
      if (stage) stage.classList.add("is-busy");
      if (stage)
        stage.textContent = "Step 1 of 3 · Checking the selected file…";
      if (progress) progress.value = 1;
      if (!file)
        throw Object.assign(Error("Choose a valid .txt file."), {
          code: "LOCAL_DOCUMENT_INVALID",
        });
      const bytes = await file.arrayBuffer();
      validateDemoTextFile(file, bytes);
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const values = Object.fromEntries(new FormData(form)),
        owner = captureRead(),
        session = state.session,
        sectionPath = clientDataRequest().path;
      const stillHere = () =>
        ownsRead(owner) &&
        state.session === session &&
        clientDataRequest().path === sectionPath;
      if (stage)
        stage.textContent = "Step 2 of 3 · Uploading file and saving document…";
      if (uploadMessage)
        uploadMessage.textContent = "Uploading the file and saving its record…";
      uploadOverlay.querySelector("progress").value = 2;
      if (label) label.textContent = "Saving document…";
      await api("/api/client-data/documents", {
        method: "POST",
        data: {
          recordId: values.recordId,
          requirementId: values.requirementId || undefined,
          name: file.name,
          providerId: values.providerId,
          comment: values.comment,
          content,
          replace: values.replace === "true",
        },
      });
      if (!stillHere()) return;
      if (stage) stage.textContent = "Step 3 of 3 · Refreshing documents…";
      if (uploadMessage)
        uploadMessage.textContent =
          "Document saved. Refreshing your documents…";
      const refreshed = await refreshClientData({
        latest: true,
        failureMessage:
          "Your document was saved, but this page could not refresh. Select Try again to load the saved file.",
      });
      if (!stillHere()) return;
      if (progress && refreshed) progress.value = 3;
      if (form.isConnected) dialog.close();
      if (refreshed === false) {
        notice("Document saved. The page could not refresh. Select Try again.");
        return;
      }
      notice(
        values.replace === "true"
          ? "Replacement saved. This required document is awaiting review again."
          : values.requirementId
            ? "Required document saved and moved to awaiting review."
            : "Document and provider details saved.",
      );
    } catch (failure) {
      const message =
        failure.code === "LOCAL_DOCUMENT_NOT_REQUESTED"
          ? "This required request is no longer open. Refresh the page and try again."
          : localActionMessage(failure);
      if (error) error.textContent = message;
      if (form.querySelector("#local-upload-stage")) {
        form.querySelector("#local-upload-stage").classList.remove("is-busy");
        form.querySelector("#local-upload-stage").textContent =
          "Upload not saved. Review the error and try again.";
      } else notice(message);
    } finally {
      if (submit?.isConnected) {
        submit.disabled = false;
        submit.removeAttribute("aria-busy");
        if (label) label.textContent = submitLabel;
        else submit.textContent = submitLabel;
      }
      form.removeAttribute("aria-busy");
      uploadOverlay.remove();
      form.querySelector("#local-upload-stage")?.classList.remove("is-busy");
    }
  },
  true,
);
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target;
    if (!form.matches("[data-client-support-reply]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!presentationCurrent() || !state.clientData) {
      notice("Your client session is no longer current. Sign in again.");
      return;
    }
    const reply = form.querySelector("[name=comment]"),
      submit = form.querySelector("button[type=submit]"),
      submitLabel = submit?.textContent,
      error = form.querySelector("[data-support-reply-error]");
    if (!reply || submit?.disabled) return;
    if (error) error.textContent = "";
    reply.readOnly = true;
    if (submit) {
      submit.disabled = true;
      submit.setAttribute("aria-busy", "true");
      submit.textContent = "Saving reply…";
    }
    try {
      const comment = reply.value.trim();
      if (!comment)
        throw Object.assign(Error("Write a message before saving."), {
          code: "LOCAL_INPUT_INVALID",
        });
      const draft = state.clientReplyDraft;
      const messageId =
        (draft?.ticketId === form.dataset.ticketId && draft.comment === comment
          ? draft.messageId
          : null) ?? crypto.randomUUID();
      state.clientReplyDraft = {
        ...currentSupportOwner(),
        ticketId: form.dataset.ticketId,
        comment,
        messageId,
      };
      const result = await api(
        `/api/client-data/support/${encodeURIComponent(form.dataset.ticketId)}`,
        { method: "POST", data: { messageId, comment } },
      );
      if (!presentationCurrent() || !form.isConnected) return;
      if (state.clientReplyDraft?.ticketId === form.dataset.ticketId)
        state.clientReplyDraft = null;
      reply.value = "";
      const refreshed = await refreshClientData({
        latest: true,
        failureMessage:
          "Your reply was saved. Try again to refresh the conversation.",
      });
      if (!presentationCurrent()) return;
      notice(
        refreshed === false
          ? "Reply saved. Refresh to see it in the conversation."
          : result.replayed
            ? "This reply was already saved."
            : "Reply sent.",
      );
    } catch (failure) {
      const message =
        failure.code === "LOCAL_DATABASE_WRITE_DENIED"
          ? "Your reply could not be saved. Please try again or contact support."
          : failure.code === "LOCAL_SUPPORT_TICKET_NOT_FOUND"
            ? "This support conversation is no longer available. Refresh the page."
            : failure.code === "SUPPORT_CONVERSATION_CLOSED"
              ? "This conversation is closed. Your unsent reply is still here."
              : failure.message;
      if (error) error.textContent = message;
      else notice(message);
    } finally {
      reply.readOnly = false;
      if (submit?.isConnected) {
        submit.disabled = false;
        submit.removeAttribute("aria-busy");
        if (submitLabel) submit.textContent = submitLabel;
      }
    }
  },
  true,
);
const staffReplyAttempts = new WeakMap();
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target;
    if (form.id !== "staff-support-reply") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!presentationCurrent() || state.session?.actor.role === "client") {
      notice("Your staff session is no longer current. Sign in again.");
      return;
    }
    const button = form.querySelector("button[type=submit]"),
      error = form.querySelector(".internal-reply-error"),
      input = form.querySelector("[name=message]"),
      message = input?.value.trim();
    if (!button || button.disabled) return;
    if (!message) {
      if (error) error.textContent = "Write a reply before sending.";
      return;
    }
    const prior = staffReplyAttempts.get(form);
    const attempt =
      prior?.message === message
        ? prior
        : { messageId: crypto.randomUUID(), message };
    staffReplyAttempts.set(form, attempt);
    const owner = captureRead();
    const threadRoute = location.hash;
    if (error) error.textContent = "";
    input.readOnly = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "Sending…";
    try {
      const result = await api(
        `/api/staff-data/support/${encodeURIComponent(form.dataset.ticketId)}`,
        { method: "POST", data: attempt },
      );
      if (!ownsRead(owner) || !presentationCurrent() || !form.isConnected)
        return;
      staffReplyAttempts.delete(form);
      input.value = "";
      await load();
      if (!ownsRead(owner) || !presentationCurrent() || location.hash !== threadRoute)
        return;
      notice(
        result.replayed
          ? "This reply was already saved."
          : "Reply saved to the conversation.",
      );
    } catch (failure) {
      if (error && ownsRead(owner) && form.isConnected)
        error.textContent =
          failure.code === "SUPPORT_CONVERSATION_CLOSED"
            ? "This conversation is closed."
            : failure.code === "STAFF_DATABASE_ACCESS_DENIED"
              ? "Your reply could not be saved. Please try again or contact support."
              : "The reply could not be confirmed. Your draft is still here. Try sending again.";
    } finally {
      if (form.isConnected) {
        input.readOnly = false;
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.textContent = "Send reply";
      }
    }
  },
  true,
);
document.addEventListener(
  "click",
  async (event) => {
    const target = event.target.closest?.('[data-action^="local-"]');
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!presentationCurrent() || !state.clientData) {
      notice("Your client session is no longer current. Sign in again.");
      return;
    }
    const action = target.dataset.action,
      id = target.dataset.id;
    const finish =
      action === "local-document-download" ? startRequestProgress() : null;
    try {
      if (action === "local-add-document")
        showLocalDocumentForm(id, target.dataset.documentId ?? "");
      else if (action === "local-replace-document")
        showLocalDocumentForm(id, target.dataset.documentId ?? "", true);
      else if (action === "local-document-help") {
        const documentRequest = state.clientData.documents?.find(
          (doc) => doc.id === id,
        );
        if (
          !documentRequest ||
          documentRequest.providerId ||
          clientDocumentPhase(documentRequest) !== "action"
        )
          throw Error(
            "This document request has changed. Refresh Documents and try again.",
          );
        const hasDraft = hasUnsavedSupportRequest();
        if (!hasDraft)
          state.clientSupportRequestDraft = {
            ...currentSupportOwner(),
            values: {
              category: "documents",
              subject: `Link a provider for ${documentRequest.name}`.slice(
                0,
                160,
              ),
              description: `Please link the document request “${documentRequest.name}” to the correct provider so I can upload the file.\n\nDocument request ID: ${documentRequest.id}`,
            },
          };
        await navigateClient("#/client/support");
        const subject = app.querySelector("#new-support-subject");
        if (!subject) return;
        subject.focus();
        if (hasDraft)
          notice(
            "Your existing support draft is still here. Finish it before starting another request.",
          );
      } else if (action === "local-doc-summary") {
        const filter = target.dataset.filter ?? id;
        state.localDocumentFilter = [
          "all",
          "action",
          "review",
          "approved",
        ].includes(filter)
          ? filter
          : "all";
        state.localDocumentSearch = "";
        state.localDocumentPage = 0;
        if (route(location.hash).page !== "documents") {
          navigateClient("#/client/documents");
          return;
        }
        render();
        requestAnimationFrame(() => {
          const selected = app.querySelector(
            '.local-doc-summary-card[aria-pressed="true"]',
          );
          selected?.focus({ preventScroll: true });
          document.getElementById("local-doc-history")?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
      } else if (action === "local-doc-history-page") {
        state.localDocumentPage = Math.max(
          0,
          state.localDocumentPage + (id === "next" ? 1 : -1),
        );
        render();
      } else if (action === "local-document-download") {
        const session = state.session,
          owner = captureRead(),
          response = await fetch(
            `/api/client-data/documents/${encodeURIComponent(id)}`,
            { credentials: "same-origin", cache: "no-store" },
          );
        if (!ownsRead(owner) || state.session !== session) return;
        if (!response.ok)
          throw Object.assign(
            Error("The saved synthetic file could not be opened."),
            { code: "LOCAL_RECORD_NOT_FOUND" },
          );
        const content = await response.text();
        if (!ownsRead(owner) || state.session !== session) return;
        open(
          "Saved synthetic document",
          `<p class="c6-sheet-context">Saved synthetic file · no external delivery</p><pre class="portal-demo-preview">${esc(content)}</pre>`,
        );
      }
    } catch (error) {
      notice(localActionMessage(error));
    } finally {
      finish?.();
    }
  },
  true,
);
document.addEventListener("submit", async (event) => {
  const accessForm = event.target;
  if (
    !accessForm?.matches?.(
      "[data-portal-credential-form], [data-code-attempt-form]",
    )
  )
    return;
  event.preventDefault();
  if (state.session?.actor.role !== "client" || !presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  if (!accessForm.reportValidity()) return;
  const credential = accessForm.hasAttribute("data-portal-credential-form"),
    requestId = accessForm.dataset.requestId,
    owner = captureRead(),
    session = state.session,
    button = accessForm.querySelector('button[type="submit"]'),
    feedback = accessForm.querySelector("[data-access-error]"),
    values = Object.fromEntries(new FormData(accessForm));
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = credential ? "Saving securely…" : "Sending…";
  feedback.textContent = "";
  try {
    const result = await api(
      credential
        ? `/api/client-data/information-requests/${encodeURIComponent(requestId)}`
        : `/api/client-data/code-requests/${encodeURIComponent(requestId)}/attempts`,
      {
        method: "POST",
        data: credential ? { value: values.value } : { code: values.code },
      },
    );
    if (!ownsRead(owner) || state.session !== session) return;
    if (result?.ok !== true || result.requestId !== requestId)
      throw Error("The submission could not be confirmed.");
    await refreshClientData({ latest: true });
    notice(
      credential
        ? "Portal information saved securely for the credentialing team."
        : "Verification code submitted to the credentialing team.",
    );
  } catch (error) {
    if (!ownsRead(owner) || state.session !== session) return;
    feedback.textContent =
      error.code === "LOCAL_SYNTHETIC_VALUE_REQUIRED"
        ? "Use a fictional test value that starts with SYNTHETIC-."
        : error.code === "LOCAL_SYNTHETIC_CODE_REQUIRED"
          ? "For local testing, enter the synthetic code 000000."
          : error.code === "LOCAL_PORTAL_REQUEST_NOT_FOUND" ||
              error.code === "LOCAL_CODE_REQUEST_NOT_FOUND"
            ? "This request is no longer available. Refresh the provider page."
            : error.message;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = credential
      ? "Submit securely"
      : "Send to credentialing team";
  }
});

const profileFieldErrors = {
  fullName: "Enter your full name using up to 120 characters.",
  companyName: "Enter your practice or company name using up to 160 characters.",
  npi: "Enter a 10-digit NPI, or leave it blank.",
  taxId: "Enter a Tax ID using up to 32 characters.",
};
function showFieldError(field, message) {
  if (!field?.id) return false;
  const feedback = field.form?.querySelector(`#${field.id}-error`);
  if (!feedback?.classList.contains("portal-field-error")) return false;
  feedback.textContent = message;
  if (message) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
  return true;
}
document.addEventListener("invalid", (event) => {
  const field = event.target;
  if (field.form?.id === "profile-settings-form") {
    showFieldError(field, profileFieldErrors[field.name] ?? field.validationMessage);
  } else if (field.form?.id === "sign-in") {
    showFieldError(field, field.name === "email"
      ? "Enter a valid email address."
      : "Enter your password.");
  }
}, true);
document.addEventListener("input", (event) => {
  const field = event.target;
  if (["profile-settings-form", "sign-in"].includes(field.form?.id))
    showFieldError(field, "");
  if (field.form?.id === "profile-settings-form")
    field.form.querySelector("#profile-settings-feedback").textContent = "";
});
document.addEventListener("submit", async (event) => {
  const profileForm = event.target;
  const isNotificationPreferences =
    profileForm?.id === "notification-preferences-form";
  if (profileForm?.id !== "profile-settings-form" && !isNotificationPreferences)
    return;
  event.preventDefault();
  if (state.session?.actor.role !== "client" || !presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  if (!profileForm.reportValidity()) return;
  const owner = captureRead(),
    session = state.session,
    generation = state.generation,
    expectedProfileId = state.clientData?.practice?.id,
    button = profileForm.querySelector("button[type=submit]"),
    feedback = profileForm.querySelector("#profile-settings-feedback"),
    values = Object.fromEntries(new FormData(profileForm));
  const originalButtonMarkup = button.innerHTML;
  const clean = (value) => String(value ?? "").trim();
  if (!isNotificationPreferences) {
    for (const name of ["fullName", "companyName"]) {
      if (clean(values[name])) continue;
      const field = profileForm.elements.namedItem(name);
      showFieldError(field, profileFieldErrors[name]);
      field.focus();
      return;
    }
  }
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = isNotificationPreferences
    ? "Saving preferences…"
    : "Saving changes…";
  feedback.classList.remove("is-error");
  feedback.textContent = "";
  try {
    const notificationPreferences = isNotificationPreferences
      ? Object.fromEntries(
          ["weeklyProgressDigest", "marketingUpdates", "surveysFeedback"].map(
            (key) => [key, profileForm.elements.namedItem(key).checked],
          ),
        )
      : null;
    const result = await api("/api/client-data/profile", {
      method: isNotificationPreferences ? "PATCH" : "PUT",
      data: isNotificationPreferences
        ? { notificationPreferences }
        : {
            fullName: values.fullName,
            companyName: values.companyName,
            npi: values.npi,
            taxId: values.taxId,
          },
    });
    if (!ownsRead(owner) || state.session !== session) return;
    // The session actor ID and database profile ID are different identifiers.
    // Confirm the save against the profile already loaded for this client.
    if (
      result?.ok !== true ||
      !expectedProfileId ||
      result.practice?.id !== expectedProfileId ||
      (notificationPreferences &&
        Object.entries(notificationPreferences).some(
          ([key, value]) =>
            result.practice.notificationPreferences?.[key] !== value,
        )) ||
      (!isNotificationPreferences &&
        (clean(result.practice?.clientName) !== clean(values.fullName) ||
          clean(result.practice?.name) !== clean(values.companyName) ||
          clean(result.practice?.npi) !== clean(values.npi) ||
          clean(result.practice?.taxId) !== clean(values.taxId)))
    )
      throw Object.assign(Error("The profile save could not be confirmed."), {
        code: "PROFILE_SAVE_UNCONFIRMED",
      });
    if (state.clientData?.practice?.id === expectedProfileId)
      state.clientData = { ...state.clientData, practice: result.practice };
    if (state.generation !== generation) return;
    if (isNotificationPreferences) {
      render();
      const savedFeedback = app.querySelector("#profile-settings-feedback");
      if (savedFeedback)
        savedFeedback.textContent = "Notification preferences saved.";
    } else if (profileForm.isConnected) {
      feedback.textContent = "Profile changes saved.";
    }
  } catch (error) {
    if (
      !ownsRead(owner) ||
      state.session !== session ||
      state.generation !== generation
    )
      return;
    const currentFeedback = app.querySelector("#profile-settings-feedback");
    if (!currentFeedback) return;
    if (!isNotificationPreferences && error.code === "LOCAL_INPUT_INVALID") {
      const field = profileForm.elements.namedItem(error.field ?? "");
      const message = Object.hasOwn(profileFieldErrors, error.field)
        ? profileFieldErrors[error.field]
        : "";
      if (message && showFieldError(field, message)) {
        field.focus();
        return;
      }
    }
    currentFeedback.classList.add("is-error");
    currentFeedback.textContent =
      error.code === "LOCAL_DATABASE_WRITE_DENIED"
        ? "Profile edits are not enabled for this account yet. Ask your administrator to enable them."
        : error.code === "LOCAL_INPUT_INVALID"
          ? "Check the profile fields and try again."
          : error.message;
  } finally {
    if (profileForm.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.innerHTML = originalButtonMarkup;
    }
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (
    ![
      "sign-in",
      "upload-form",
      "command-form",
      "reassign-form",
      "add-practice-form",
      "edit-practice-form",
      "edit-provider-form",
      "admin-portal-credential-request",
      "admin-code-request",
    ].includes(form.id)
  )
    return;
  event.preventDefault();
  if (form.id === "sign-in") {
    const button = form.querySelector("button"),
      error = form.querySelector("#sign-in-error"),
      epoch = ++state.sessionEpoch,
      ticket = ++state.generation;
    button.disabled = true;
    error.textContent = "";
    state.signingIn = epoch;
    clearClient();
    const startedAt = Date.now();
    let completion;
    try {
      completion = await api("/api/auth/sign-in", {
        method: "POST",
        data: Object.fromEntries(new FormData(form)),
      });
      if (
        !completion.current ||
        state.sessionEpoch !== epoch ||
        state.generation !== ticket
      )
        return;
      if (completion.error) throw completion.error;
      form.reset();
      await load({
        bootstrap: completion.body,
        bootstrapScope: completion.scope,
        startedAt,
      });
    } catch (e) {
      if (
        state.sessionEpoch === epoch &&
        state.generation === ticket &&
        sessionScope.isCurrent(completion?.scope) &&
        form.isConnected
      )
        error.textContent =
          e.code === "ACTIVE_PROFILE_REQUIRED"
            ? "Ask your portal administrator to connect this account to your portal profile."
            : e.status === 401
              ? "We couldn’t sign you in. Check your email and password and try again."
              : "Sign-in is temporarily unavailable. Try again in a moment.";
    } finally {
      if (state.signingIn === epoch) {
        state.signingIn = null;
        if (form.isConnected) button.disabled = !state.health?.ready;
      }
    }
    return;
  }
  if (state.session && !presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  if (state.pending && form.id !== "upload-form") {
    notice("Check the retained action before starting another save.");
    return;
  }
  if (
    form.id === "admin-portal-credential-request" ||
    form.id === "admin-code-request"
  ) {
    if (state.session?.actor.role !== "admin") {
      notice("Only an administrator can create portal requests.");
      return;
    }
    const button = form.querySelector('button[type="submit"]'),
      feedback = form.querySelector(".internal-request-feedback"),
      session = state.session,
      requestOwner = captureRead(),
      values = Object.fromEntries(new FormData(form)),
      isCredential = form.id === "admin-portal-credential-request",
      clinic = form.elements.namedItem("clientId").selectedOptions[0]?.textContent,
      provider = values.providerId
        ? form.elements.namedItem("providerId").selectedOptions[0]?.textContent
        : "";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "Saving request…";
    feedback.textContent = "";
    try {
      const result = await api("/api/staff-data/portal-requests", {
        method: "POST",
        data: {
          ...values,
          kind: isCredential ? "credential" : "code",
          providerId: values.providerId || null,
        },
      });
      if (state.session !== session) return;
      if (result?.ok !== true || !result.requestId)
        throw Error("The request could not be confirmed as saved.");
      form.reset();
      await load();
      if (ownsRead(requestOwner) && presentationCurrent())
        notice(`${isCredential ? "Credential" : "Verification code"} request saved for ${[clinic, provider].filter(Boolean).join(" · ")}.`);
    } catch (error) {
      if (state.session === session && feedback?.isConnected)
        feedback.textContent = error.message;
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.textContent = isCredential
          ? "Send request"
          : "Send code request";
      }
    }
    return;
  }
  if (form.id === "upload-form" && state.session?.actor.role === "client") {
    try {
      const requirementId =
        state.model.actions.find((a) => a.id === form.dataset.actionId)
          ?.requirementId ?? state.pending?.command.requirementId;
      prepareClientUpload(form, requirementId, {
        pendingMetadata:
          state.pending?.kind === "upload" ? state.pending.metadata : undefined,
      });
    } catch (error) {
      form.querySelector("#form-error").textContent = error.message;
      return;
    }
  }
  rememberInlineSupport(form);
  await submit(form);
});
document.addEventListener("click", (event) => {
  const notificationControl = document.querySelector(
    ".c6-notification-control",
  );
  if (
    state.notificationsOpen &&
    notificationControl &&
    !notificationControl.contains(event.target)
  ) {
    state.notificationsOpen = false;
    const popover = notificationControl.querySelector(
        "#c6-notification-popover",
      ),
      trigger = notificationControl.querySelector(".c6-header-notifications");
    if (popover) popover.hidden = true;
    trigger?.setAttribute("aria-expanded", "false");
  }
  const control = document.querySelector(".c6-profile-control");
  if (control && !control.contains(event.target)) {
    const menu = control.querySelector(".c6-profile-menu"),
      trigger = control.querySelector(".c6-profile-trigger");
    menu.hidden = true;
    trigger?.setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (state.notificationsOpen) {
    state.notificationsOpen = false;
    const popover = document.querySelector("#c6-notification-popover");
    if (popover) popover.hidden = true;
    document
      .querySelector(".c6-header-notifications")
      ?.setAttribute("aria-expanded", "false");
  }
  const control = document.querySelector(".c6-profile-control"),
    menu = control?.querySelector(".c6-profile-menu");
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  control
    .querySelector(".c6-profile-trigger")
    ?.setAttribute("aria-expanded", "false");
});
document.addEventListener("click", async (event) => {
  const b = event.target.closest("[data-action]");
  if (!b) return;
  if (state.session && !presentationCurrent()) {
    invalidateSharedSession();
    return;
  }
  const session = state.session,
    generation = state.generation,
    epoch = state.sessionEpoch,
    practiceId = state.model?.practice.id,
    key = state.pending?.command.key,
    buttonMarkup = b.innerHTML;
  const owns = () => {
    if (
      state.session === session &&
      state.sessionEpoch === epoch &&
      !presentationCurrent()
    ) {
      invalidateSharedSession();
      return false;
    }
    return (
      state.session === session &&
      state.generation === generation &&
      state.sessionEpoch === epoch &&
      state.model?.practice.id === practiceId &&
      state.pending?.command.key === key
    );
  };
  const action = b.dataset.action;
  const finish = [
    "review-preview",
    "staff-document-preview",
    "download",
  ].includes(action)
    ? startRequestProgress()
    : null;
  try {
    const id = b.dataset.id,
      practiceId = b.dataset.practiceId;
    if (action === "portal-request-review") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can review portal requests.");
      b.disabled = true;
      b.textContent = "Saving…";
      const result = await api(
        `/api/staff-data/portal-requests/${encodeURIComponent(id)}`,
        {
          method: "PUT",
          data: {
            kind: b.dataset.kind,
            decision: b.dataset.decision,
            note:
              b.dataset.decision === "request-correction"
                ? "Please submit an updated value."
                : "",
          },
        },
      );
      if (!owns()) return;
      if (result?.ok !== true || result.requestId !== id)
        throw Error("The review could not be confirmed as saved.");
      await load();
      notice(
        b.dataset.decision === "approve"
          ? "Client submission approved."
          : "Correction requested from the client.",
      );
    } else if (action === "close" || action === "cancel-delete-practice")
      dialog.close();
    else if (action === "add-provider-license") {
      const form = b.closest("form"),
        firstRow = form?.querySelector("[data-license-row]");
      if (!form || !firstRow) return;
      const row = firstRow.cloneNode(true);
      row.querySelectorAll("input").forEach((input) => {
        input.value = "";
      });
      row.querySelectorAll("select").forEach((select) => {
        select.selectedIndex = 0;
      });
      firstRow.parentElement.insertBefore(row, b);
      row.querySelector("select")?.focus();
    } else if (action === "cancel-delete-provider") dialog.close();
    else if (action === "view-practice") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can view these practice details.");
      b.disabled = true;
      b.textContent = "Loading…";
      history.pushState(
        { portal: 1 },
        "",
        internalHash({
          page: "practices",
          practiceId: id,
          view: "details",
        }),
      );
      await load({ navigation: true });
    } else if (action === "edit-provider") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can edit a provider.");
      const provider = state.practiceDetails?.providers?.find(
        (row) => row.id === id,
      );
      if (!provider || state.practiceDetails.practice.id !== practiceId)
        throw Error("This provider is no longer available.");
      open(
        "Edit provider",
        `<form id="edit-provider-form" class="portal-form" data-provider-id="${esc(id)}" data-practice-id="${esc(practiceId)}">
        <p class="c6-sheet-context">Update provider contact and NPI information. Specialty and state license records stay linked.</p>
        <label for="edit-provider-name">Provider name</label><input id="edit-provider-name" name="fullName" maxlength="160" value="${esc(provider.full_name)}" required>
        <label for="edit-provider-npi">Individual NPI (Type 1)</label><input id="edit-provider-npi" name="npi" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" value="${esc(provider.npi || "")}" required>
        <label for="edit-provider-email">Contact email</label><input id="edit-provider-email" name="email" type="email" maxlength="254" value="${esc(provider.email || "")}">
        <p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Save changes</button>
      </form>`,
      );
    } else if (action === "delete-provider") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can delete a provider.");
      const provider = state.practiceDetails?.providers?.find(
        (row) => row.id === id,
      );
      if (!provider || state.practiceDetails.practice.id !== practiceId)
        throw Error("This provider is no longer available.");
      open(
        "Delete provider",
        `<section class="internal-delete-confirmation">
        <span class="internal-delete-mark" aria-hidden="true">!</span>
        <p class="internal-delete-title">Delete <strong>${esc(provider.full_name)}</strong>?</p>
        <p class="internal-delete-warning"><strong>This permanently deletes this provider and their linked data:</strong> state licenses, payer enrollments, documents and saved files, assigned work, and related history. This cannot be undone.</p>
        <label class="internal-delete-acknowledgement"><input type="checkbox" data-confirm-provider-delete><span>I understand this provider's linked records will be deleted.</span></label>
        <div class="internal-delete-actions"><button type="button" class="internal-delete-cancel" data-action="cancel-delete-provider">Keep provider</button><button type="button" class="internal-delete-submit" data-action="confirm-delete-provider" data-id="${esc(id)}" data-practice-id="${esc(practiceId)}" disabled>Delete provider</button></div>
      </section>`,
      );
    } else if (action === "confirm-delete-provider") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can delete a provider.");
      if (
        !state.practiceDetails ||
        state.practiceDetails.practice.id !== practiceId
      )
        throw Error(
          "This practice detail view has expired. Refresh and try again.",
        );
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
      b.textContent = "Deleting provider…";
      const result = await api(
        `/api/staff-data/providers/${encodeURIComponent(id)}?${new URLSearchParams({ practiceId })}`,
        { method: "DELETE" },
      );
      if (!owns()) return;
      if (result?.ok !== true || result.providerId !== id)
        throw Error("The provider deletion could not be confirmed.");
      state.error = "";
      dialog.close();
      await load();
      notice(
        result.fileCleanupPending
          ? "Provider data was deleted, but one saved local file could not be removed."
          : "Provider and linked records deleted.",
      );
    } else if (action === "add-practice") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can add a practice.");
      // Show intake modes first; add the wizard steps after review.
      open(
        "Add New Client",
        `<div class="internal-intake-picker">
          <button type="button" class="internal-intake-back" data-action="close">← Back to Clients</button>
          <h2 id="dialog-title">Add New Client</h2>
          <p class="internal-intake-intro">Provision a new practice and set up their credentialing workflow.</p>
          <div class="internal-intake-options">
            <button type="button" class="internal-intake-option" data-action="start-practice-intake">
              <span class="internal-intake-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/></svg></span>
              <h3>Manual Intake Wizard</h3>
              <p>Step-by-step setup to enter practice credentials, providers, licenses, and payer plans.</p>
            </button>
            <article class="internal-intake-option">
              <span class="internal-intake-icon internal-intake-json" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 3h8l5 5v13H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM16 3v6h5M11 13l-2 2 2 2M15 13l2 2-2 2"/></svg></span>
              <h3>JSON Payload Upload</h3>
              <p>Upload a pre-compiled JSON profile file to instantly register the entire practice.</p>
            </article>
          </div>
        </div>`,
      );
    } else if (action === "start-practice-intake") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can add a practice.");
      b.disabled = true;
      try {
        const options = await api("/api/staff-directory?intake=1");
        if (!owns() || !dialog.open || !b.isConnected) return;
        if (!Array.isArray(options?.staff) || !options.staff.length)
          throw Error("Add an employee before starting a new client intake.");
        state.practiceIntakeOptions = options;
        state.practiceIntake = {
          step: 1,
          practice: {
            assignedStaffId: "",
            companyName: "",
            email: "",
            contactName: "",
            taxId: "",
            credentialingType: "individual",
            npi: "",
            primaryStateId: "",
          },
          providers: [
            {
              fullName: "",
              npi: "",
              specialtyId: "",
              email: "",
              licenses: [
                {
                  stateId: "",
                  specialtyId: "",
                  licenseId: "",
                  licenseNumber: "",
                },
              ],
            },
          ],
          selectedPlans: [],
          customPlans: [],
          documentRequirements: [],
          customPayer: "",
          customPlan: "",
          customStateId: "",
          showCustomPlan: false,
        };
        renderPracticeIntakeWizard();
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    } else if (
      [
        "intake-step-next",
        "intake-step-back",
        "intake-add-provider",
        "intake-remove-provider",
        "intake-add-license",
        "intake-remove-license",
        "intake-toggle-custom",
        "intake-add-custom-plan",
        "intake-remove-custom-plan",
      ].includes(action)
    ) {
      const draft = state.practiceIntake;
      if (!draft) throw Error("Start the manual intake again.");
      const form = dialog.querySelector("#practice-intake-form");
      if (dialog.querySelector('[data-action="intake-step-next"][aria-busy="true"]')) return;
      if (action === "intake-step-next") {
        const feedback = dialog.querySelector("[data-intake-error]");
        feedback.hidden = true;
        if (draft.step === 4) {
          capturePracticeIntake();
          if (!draft.documentRequirements.length) {
            const error = form.querySelector("[data-intake-documents-error]");
            error.textContent = "Select at least one document for the intake checklist.";
            error.hidden = false;
            error.scrollIntoView({ block: "nearest" });
            return;
          }
          if (state.session?.actor.role !== "admin")
            throw Error("Only an administrator can add a practice.");
          b.disabled = true;
          b.setAttribute("aria-busy", "true");
          b.textContent = "Saving Practice…";
          try {
            const result = await api("/api/staff-data/practices", {
              method: "POST",
              data: {
                ...draft.practice,
                providers: draft.providers,
                selectedPlans: draft.selectedPlans,
                customPlans: draft.customPlans,
                documentRequirements: draft.documentRequirements,
              },
            });
            if (!owns()) return;
            if (result?.ok !== true || !result.practiceId)
              throw Error(
                "The practice intake could not be confirmed as saved.",
              );
            state.practiceIntake = null;
            state.practiceIntakeOptions = null;
            state.error = "";
            dialog.close();
            await load();
            notice(
              `Practice added with ${result.providerCount} providers and ${result.enrollmentCount} payer enrollments.`,
            );
          } catch (failure) {
            if (!owns() || !feedback.isConnected) return;
            feedback.textContent = failure.code === "PRACTICE_INPUT_INVALID"
              ? practiceInputMessage(failure.field)
              : failure.code === "PRACTICE_EMAIL_ALREADY_EXISTS"
                ? "This email already belongs to a practice. Go back to Practice Profile and enter a unique email."
                : failure.message;
            feedback.hidden = false;
          } finally {
            if (b.isConnected) {
              b.disabled = false;
              b.removeAttribute("aria-busy");
              b.innerHTML = buttonMarkup;
            }
          }
          return;
        }
        if (!form?.reportValidity()) return;
        const blank = [...form.querySelectorAll('input[required]:not([type="checkbox"])')].find((field) => !field.value.trim());
        if (blank) {
          setIntakeFieldError(blank, "Enter a value for this field.");
          blank.focus();
          return;
        }
        if (draft.step === 3 && draft.showCustomPlan) {
          feedback.textContent = "Add the custom plan before continuing, or close the custom plan fields.";
          feedback.hidden = false;
          return;
        }
        capturePracticeIntake();
        if (draft.step === 1) {
          const primaryState = draft.practice.primaryStateId;
          for (const provider of draft.providers)
            if (!provider.licenses[0].stateId)
              provider.licenses[0].stateId = primaryState;
        }
        draft.step++;
      } else if (action === "intake-step-back") {
        capturePracticeIntake();
        draft.step = Math.max(1, draft.step - 1);
      } else if (action === "intake-add-provider") {
        capturePracticeIntake();
        draft.providers.push({
          fullName: "",
          npi: "",
          specialtyId: "",
          email: "",
          licenses: [
            {
              stateId: draft.practice.primaryStateId,
              specialtyId: "",
              licenseId: "",
              licenseNumber: "",
            },
          ],
        });
      } else if (action === "intake-remove-provider") {
        capturePracticeIntake();
        if (draft.providers.length > 1) {
          const removed = Number(id);
          draft.providers.splice(removed, 1);
          draft.selectedPlans = draft.selectedPlans.flatMap((key) => {
            const [index, requirementId] = key.split(":");
            const providerIndex = Number(index);
            return providerIndex === removed ? [] : [`${providerIndex > removed ? providerIndex - 1 : providerIndex}:${requirementId}`];
          });
        }
      } else if (action === "intake-add-license") {
        capturePracticeIntake();
        draft.providers[Number(id)]?.licenses.push({
          stateId: draft.practice.primaryStateId,
          specialtyId: "",
          licenseId: "",
          licenseNumber: "",
        });
      } else if (action === "intake-remove-license") {
        capturePracticeIntake();
        const [providerIndex, licenseIndex] = id.split(":").map(Number),
          licenses = draft.providers[providerIndex]?.licenses;
        if (licenses?.length > 1) licenses.splice(licenseIndex, 1);
      } else if (action === "intake-toggle-custom") {
        capturePracticeIntake();
        draft.showCustomPlan = !draft.showCustomPlan;
      } else if (action === "intake-add-custom-plan") {
        capturePracticeIntake();
        const formData = new FormData(form),
          payerName = String(formData.get("customPayer") ?? "").trim(),
          planName = String(formData.get("customPlan") ?? "").trim(),
          stateId = String(formData.get("customStateId") ?? ""),
          selectedState = state.practiceIntakeOptions.states.find(
            (row) => row.id === stateId,
          );
        if (!payerName || !planName || !selectedState) {
          const field = form.elements.namedItem(!payerName ? "customPayer" : !planName ? "customPlan" : "customStateId");
          setIntakeFieldError(field, "Complete this field before adding the plan.");
          field.focus();
          return;
        }
        draft.customPlans.push({
          payerName,
          planName,
          stateId,
          stateName: selectedState.name,
        });
        draft.customPayer = "";
        draft.customPlan = "";
        draft.customStateId = "";
        draft.showCustomPlan = false;
      } else if (action === "intake-remove-custom-plan") {
        capturePracticeIntake();
        draft.customPlans.splice(Number(id), 1);
      }
      renderPracticeIntakeWizard();
      if (action === "intake-step-next" || action === "intake-step-back")
        dialog.scrollTop = 0;
    } else if (action === "edit-practice") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can edit a practice.");
      if (state.pending) {
        notice("Check the retained action before editing a practice.");
        return;
      }
      b.disabled = true;
      b.textContent = "Loading…";
      const directory = await api(
        `/api/staff-directory?${new URLSearchParams({ practiceId: id })}`,
      );
      if (!owns()) return;
      // The internal page model is not the practice directory model; read the
      // editable profile from the authorized directory response instead.
      const practice = directory?.practice;
      if (!practice || practice.id !== id)
        throw Error("This practice is no longer available.");
      const staff = Array.isArray(directory?.staff) ? directory.staff : [];
      if (!staff.length)
        throw Error("No synthetic employee is available to assign.");
      open(
        "Edit practice",
        `<form id="edit-practice-form" class="portal-form" data-practice-id="${esc(id)}">
          <p class="c6-sheet-context">Update the profile details and its accountable employee.</p>
          <label for="edit-practice-company-name">Practice / company name</label>
          <input id="edit-practice-company-name" name="companyName" maxlength="160" autocomplete="organization" value="${esc(practice.companyName)}" required>
          <label for="edit-practice-contact-name">Contact person</label>
          <input id="edit-practice-contact-name" name="contactName" maxlength="120" autocomplete="name" value="${esc(practice.contactName)}" required>
          <label for="edit-practice-email">Synthetic client email</label>
          <input id="edit-practice-email" name="email" type="email" maxlength="254" pattern="[a-zA-Z0-9][a-zA-Z0-9._+\\-]{0,63}@synthetic\\.invalid" value="${esc(practice.email)}" required>
          <small class="c6-footnote">Use a unique email ending in @synthetic.invalid.</small>
          <label for="edit-practice-tax-id">Practice Tax ID</label>
          <input id="edit-practice-tax-id" name="taxId" maxlength="32" value="${esc(practice.taxId)}">
          <label for="edit-practice-npi">Practice NPI (Type 2)</label>
          <input id="edit-practice-npi" name="npiType2" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" value="${esc(practice.npiType2)}">
          <label for="edit-practice-assigned-staff">Assign employee</label>
          <select id="edit-practice-assigned-staff" name="assignedStaffId" required>
            ${staff.map((employee) => `<option value="${esc(employee.id)}" ${employee.id === practice.assignedStaffId ? "selected" : ""}>${esc(employee.name)}</option>`).join("")}
          </select>
          <p id="form-error" role="alert"></p>
          <button type="submit" class="c6-primary">Save changes</button>
        </form>`,
      );
      b.innerHTML = buttonMarkup;
      b.disabled = false;
    } else if (action === "delete-practice") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can delete a practice.");
      if (state.pending) {
        notice("Check the retained action before deleting a practice.");
        return;
      }
      const practices = state.workspace?.authorizedPracticeChoices;
      const practice = Array.isArray(practices)
        ? practices.find((row) => row.id === id)
        : undefined;
      if (!practice) throw Error("This practice is no longer available.");
      open(
        "Delete practice",
        `<section class="internal-delete-confirmation">
          <span class="internal-delete-mark" aria-hidden="true">!</span>
          <p class="internal-delete-title">Delete <strong>${esc(practice.name)}</strong>?</p>
          <p class="internal-delete-warning"><strong>This permanently deletes the practice and its linked data:</strong> providers and licenses, payer enrollments, documents and saved files, assigned work, and practice history. This cannot be undone.</p>
          <label class="internal-delete-acknowledgement"><input type="checkbox" data-confirm-practice-delete><span>I understand that all data linked to this practice will be deleted.</span></label>
          <div class="internal-delete-actions">
            <button type="button" class="internal-delete-cancel" data-action="cancel-delete-practice">Keep practice</button>
            <button type="button" class="internal-delete-submit" data-action="confirm-delete-practice" data-id="${esc(id)}" disabled>Delete practice</button>
          </div>
        </section>`,
      );
    } else if (action === "confirm-delete-practice") {
      if (state.session?.actor.role !== "admin")
        throw Error("Only an administrator can delete a practice.");
      if (state.pending) {
        notice("Check the retained action before deleting a practice.");
        return;
      }
      const practices = state.workspace?.authorizedPracticeChoices;
      const practice = Array.isArray(practices)
        ? practices.find((row) => row.id === id)
        : undefined;
      if (!practice) throw Error("This practice is no longer available.");
      b.disabled = true;
      b.textContent = "Deleting…";
      const result = await api(
        `/api/staff-data/practices/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (!owns()) return;
      if (result?.ok !== true || result.practiceId !== id)
        throw Error("The practice deletion could not be confirmed.");
      state.error = "";
      dialog.close();
      const nextPractice = practices.find((row) => row.id !== id);
      if (state.model.practice.id === id) {
        const current = internalRoute(location.hash, state.session.actor.role);
        history.replaceState(
          { portal: 1 },
          "",
          internalHash(
            nextPractice
              ? { ...current, page: "practices", practiceId: nextPractice.id }
              : { page: "dashboard" },
          ),
        );
      }
      await load();
      notice(
        result.fileCleanupPending
          ? "Practice data was deleted, but a saved local file could not be removed."
          : "Practice and all linked data were deleted.",
      );
    } else if (action === "reload") await load();
    else if (action === "request-staff-document" || action === "confirm-staff-document-request") {
      if (!state.workspace || !state.session || state.session.actor.role === "client")
        return;
      const workspace = internalModel(state.workspace);
      const row = workspace.rows.find((item) =>
        item.documentId === id && item.actions.some((entry) => entry.kind === "staff.document.request"),
      );
      if (!row) throw Error("Refresh the tracker and check this document’s current status.");
      if (action === "request-staff-document") {
        open(
          "Request document",
          `<p class="c6-sheet-context"><strong>${esc(workspace.practice.name)}</strong> · ${esc(row.title)}</p><p>Send this clinic an in-app notification to upload the document.</p><p data-document-request-error role="alert"></p><button type="button" class="c6-primary" data-action="confirm-staff-document-request" data-id="${esc(id)}" data-practice-id="${esc(workspace.practice.id)}">Send request</button>`,
        );
        return;
      }
      if (b.disabled || b.dataset.practiceId !== workspace.practice.id) return;
      const error = dialog.querySelector("[data-document-request-error]");
      if (error) error.textContent = "";
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
      b.textContent = "Sending…";
      const result = await api(
        `/api/staff-data/documents/${encodeURIComponent(id)}/request`,
        { method: "POST", data: { practiceId: workspace.practice.id } },
      );
      if (!owns() || !b.isConnected) return;
      dialog.close();
      notice(result.replayed ? "This clinic was already notified about this document." : "Document request sent to the clinic.");
    } else if (action === "approve-document") {
      if (!state.session || state.session.actor.role === "client" || !id)
        throw Error("This review is not available for this account.");
      const workspace = internalModel(state.workspace);
      const row = workspace.rows.find(
        (item) =>
          item.documentId === id &&
          item.actions.some((review) => review.kind === "document.approve"),
      );
      if (!row)
        throw Error(
          "This document is no longer available for review. Refresh Documents and try again.",
        );
      open(
        "Review document",
        staffDocumentReviewContext(row, crypto.randomUUID(), workspace.practice.name),
      );
    } else if (action === "confirm-document-approval") {
      const review = b.closest("[data-review-id]"),
        error = review?.querySelector("[data-staff-review-error]");
      if (
        !review ||
        !state.session ||
        state.session.actor.role === "client" ||
        !id ||
        b.disabled
      )
        return;
      if (error) error.hidden = true;
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
      b.textContent = "Approving…";
      const result = await api(
        `/api/staff-data/documents/${encodeURIComponent(id)}`,
        {
          method: "POST",
          data: { reviewId: review.dataset.reviewId, decision: "approve" },
        },
      );
      if (!owns() || !b.isConnected) return;
      dialog.close();
      const approvedRoute = location.hash;
      await load();
      if (!presentationCurrent() || approvedRoute !== location.hash) return;
      if (result.status !== "Approved") {
        notice("The review was already recorded. Check the current document status.");
        return;
      }
      const next = state.workspace
        ? internalModel(state.workspace).rows.find(
            (row) =>
              row.documentId !== id &&
              row.actions.some((review) => review.kind === "document.approve"),
          )
        : null;
      const message = result.replayed
        ? "This document was already approved."
        : "Document approved. The client can now see its approved status.";
      if (next) {
        open(
          "Review saved",
          `<p role="status">${message}</p><button type="button" class="internal-primary" data-action="approve-document" data-id="${esc(next.documentId)}">Review next document</button>`,
        );
      } else notice(message);
    } else if (action === "clear-action-filters") {
      const role = state.session?.actor.role;
      if (!["staff", "supervisor"].includes(role)) return;
      const current = internalRoute(location.hash, role);
      if (current.page !== "actions") return;
      state.internalQueueSearch = "";
      state.internalQueuePage = 0;
      state.internalQueueFilter = "all";
      history.replaceState(
        { portal: 1 },
        "",
        internalHash({ page: "actions", practiceId: current.practiceId }),
      );
      render();
      app.querySelector("[data-internal-search]")?.focus();
    } else if (action === "internal-page") {
      state.internalQueuePage = Math.max(
        0,
        state.internalQueuePage + (id === "next" ? 1 : -1),
      );
      render();
    } else if (action === "practice-page") {
      state.internalPracticePage = Math.max(
        0,
        state.internalPracticePage + (id === "next" ? 1 : -1),
      );
      render();
    } else if (action === "internal-provider-page") {
      state.internalProviderPage = Math.max(
        0,
        state.internalProviderPage + (id === "next" ? 1 : -1),
      );
      render();
    } else if (action === "reporting-page") {
      state.internalReportingPage = Math.max(
        0,
        state.internalReportingPage + (id === "next" ? 1 : -1),
      );
      render();
    } else if (action === "clear-supervisor-reporting-filters") {
      if (state.session?.actor.role !== "supervisor") return;
      state.internalReportingFilter = "all";
      state.internalReportingSearch = "";
      state.internalReportingPage = 0;
      render();
      app.querySelector("[data-reporting-search]")?.focus();
    } else if (action === "reporting-filter") {
      state.internalReportingFilter = id;
      state.internalReportingPage = 0;
      render();
      requestAnimationFrame(() =>
        document
          .getElementById("reporting-records")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } else if (action === "scroll-to-section") {
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (action === "reset-provider-filters") {
      state.providerSearch = "";
      state.providerNeedsDocumentsOnly = false;
      state.providerPage = 0;
      render();
      app.querySelector('[data-list-search="providers"]')?.focus();
    } else if (action === "client-provider-page") {
      const m = state.viewModel ?? state.model,
        providers = filteredProviders(m);
      state.providerPage = Math.max(
        0,
        Math.min(
          Math.ceil(providers.length / pageSize) - 1,
          state.providerPage + (id === "next" ? 1 : -1),
        ),
      );
      render();
    } else if (action === "client-payer-page") {
      const m = state.viewModel ?? state.model,
        applications = filteredApplications(m);
      state.payerPage = Math.max(
        0,
        Math.min(
          Math.ceil(applications.length / pageSize) - 1,
          state.payerPage + (id === "next" ? 1 : -1),
        ),
      );
      render();
    } else if (action === "client-application-page") {
      const key = b.dataset.filter || "all",
        filter = key === "all" ? undefined : key,
        applications = milestoneApplications(
          (state.viewModel ?? state.model).applications,
          filter,
        ),
        maxPage = Math.max(0, Math.ceil(applications.length / pageSize) - 1);
      state.applicationPages[key] = Math.max(
        0,
        Math.min(
          maxPage,
          (state.applicationPages[key] ?? 0) + (id === "next" ? 1 : -1),
        ),
      );
      render();
    } else if (action === "action")
      actionForm(state.model.actions.find((x) => x.id === id));
    else if (action === "recover")
      await (state.session?.actor.role === "client"
        ? checkRecovery()
        : recoverInternal());
    else if (action === "retry") await postPending();
    else if (action === "replace-upload")
      open(
        "Replace this unfinished upload?",
        `<p>The app will first check the saved receipt. If it has not been received, the incomplete private demo file will be removed and you can start a new upload.</p><button type="button" class="c6-primary" data-action="confirm-replace-upload">Check and replace upload</button>`,
      );
    else if (action === "confirm-replace-upload") await abandonPendingUpload();
    else if (action === "quick-actions") clientMenu.toggle();
    else if (action === "profile-menu") {
      const menu = b
          .closest(".c6-profile-control")
          ?.querySelector(".c6-profile-menu"),
        opening = !!menu?.hidden;
      if (menu) menu.hidden = !opening;
      b.setAttribute("aria-expanded", String(opening));
      if (opening) {
        state.notificationsOpen = false;
        const notificationButton = app.querySelector(
            '[data-action="notifications"]',
          ),
          notificationPopover = app.querySelector("#c6-notification-popover");
        if (notificationPopover) notificationPopover.hidden = true;
        notificationButton?.setAttribute("aria-expanded", "false");
      }
    } else if (action === "notifications") {
      state.notificationsOpen = !state.notificationsOpen;
      if (state.notificationsOpen) {
        const profileMenu = app.querySelector("#c6-profile-menu");
        if (profileMenu) profileMenu.hidden = true;
        app
          .querySelector('[data-action="profile-menu"]')
          ?.setAttribute("aria-expanded", "false");
      }
      render();
    } else if (action === "focus-home-access") {
      (
        document.getElementById(`portal-credential-${id}`) ??
        document.getElementById(`portal-code-${id}`) ??
        app.querySelector("#portal-home-access")
      )?.focus();
    } else if (action === "add-client-provider") {
      if (state.session?.actor.role !== "client" || !state.clientData)
        throw Error("Provider setup is unavailable for this account.");
      open("Add provider", clientProviderForm(state.viewModel ?? state.model));
      restoreProviderDraft(dialog.querySelector("#client-provider-form"));
    } else if (action === "start-support-request") {
      app.querySelector("#new-support-subject")?.focus();
    } else if (action === "view-notification") {
      const notification = state.viewModel?.history?.find(
        (entry) =>
          entry.displayContext?.category === "notification" &&
          entry.displayContext.notificationId === id,
      );
      if (!notification)
        throw Error("This notification is no longer available.");
      open(
        notification.summary,
        `<p class="c6-sheet-context">${esc(date(notification.at))}</p>${
          notification.clientDetails
            ? `<p>${esc(notification.clientDetails)}</p>`
            : ""
        }`,
      );
    } else if (
      action === "mark-notification-read" ||
      action === "mark-all-notifications-read"
    ) {
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
      const originalText = b.textContent;
      b.textContent = "Saving…";
      try {
        await api(
          action === "mark-all-notifications-read"
            ? "/api/client-data/notifications/read-all"
            : `/api/client-data/notifications/${encodeURIComponent(id)}/read`,
          { method: "POST", data: {} },
        );
        if (!owns()) return;
        await refreshClientData({ latest: true });
        if (!owns()) return;
        state.notificationsOpen = true;
        render();
      } finally {
        if (b.isConnected) {
          b.disabled = false;
          b.removeAttribute("aria-busy");
          b.textContent = originalText;
        }
      }
    } else if (action === "updates") {
      const sheet = updatesSheet(state.model, clientUi);
      open(sheet.title, sheet.html);
    } else if (action === "document-status") {
      const requirement = state.model.requirements.find((r) => r.id === id);
      if (!requirement) throw Error("This document is no longer available.");
      const sheet = documentStatusSheet(state.model, requirement, clientUi);
      open(sheet.title, sheet.html);
    } else if (action === "progress") {
      const sheet = progressSheet(state.model, clientUi);
      open(sheet.title, sheet.html);
    } else if (action === "resume-upload" && state.pending?.kind === "upload") {
      const p = state.pending;
      if (state.session?.actor.role === "client") {
        const sample = includedDocument(p.command.requirementId),
          included = p.metadata.fileName === sample.name;
        open(
          "Finish adding your document.",
          `<p>Your original document receipt is still being checked. Resume the same copy; a second version won’t be created.</p><form id="upload-form" class="portal-form portal-client-upload" data-action-id="${esc(p.actionId)}">${included ? '<label class="c6-checkbox"><input type="checkbox" name="sample"><span>Use the same included sample.</span></label>' : ""}${included ? '<details class="c6-sheet-detail portal-demo-file"><summary>Use the original demo text file <span aria-hidden="true">›</span></summary>' : ""}<label for="document-file">Choose the original demo text file</label><input id="document-file" name="file" type="file" accept="text/plain,.txt">${included ? "</details>" : ""}<p class="c6-footnote">${esc(p.metadata.fileName)} · The original receipt time and unchanged file are retained.</p><input type="hidden" name="receivedAt"><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Resume document receipt ${icon("arrow")}</button>${p.intentId ? button("Use a different demo file", "replace-upload", "", "c6-text-link") : ""}</form>`,
        );
        return;
      }
      open(
        "Resume the same synthetic file",
        `<form id="upload-form" class="portal-form" data-action-id="${esc(p.actionId)}"><p>Choose ${esc(p.metadata.fileName)} with the same bytes. Its original key and receipt time are retained.</p><label for="document-file">Original synthetic file</label><input id="document-file" name="file" type="file" accept="text/plain,.txt" required><input type="hidden" name="receivedAt" value="${esc(p.metadata.receivedAt)}"><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Resume this upload</button>${p.intentId ? button("Use a different demo file", "replace-upload", "", "c6-text-link") : ""}</form>`,
      );
    } else if (action === "latest") {
      const e = state.model.history.find((x) => x.id === id);
      if (!e) throw Error("This update is no longer available.");
      const sheet = updateSheet(state.model, e, clientUi);
      open(sheet.title, sheet.html);
    } else if (action === "review-preview") {
      const frame = b.closest("[data-review-version]"),
        preview = frame?.querySelector("[data-review-preview]");
      if (!preview || frame.dataset.reviewVersion !== id) return;
      preview.hidden = false;
      preview.textContent = "Loading the authorized saved version…";
      const r = await fetch(
        `/api/storage/download?${new URLSearchParams({ versionId: id })}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      if (!owns() || !b.isConnected) return;
      if (!r.ok) {
        preview.textContent =
          "Preview unavailable. Your review draft is retained.";
        throw Error("The saved version could not be loaded.");
      }
      const text = await r.text();
      if (!owns() || !b.isConnected || frame.dataset.reviewVersion !== id)
        return;
      preview.textContent = text;
    } else if (action === "staff-document-preview") {
      if (state.session?.actor.role === "client" || !state.session)
        throw Error("Sign in as assigned staff to view this upload.");
      const row = b.closest("[data-work-id]"),
        preview = row?.querySelector("[data-staff-document-preview]"),
        error = row?.querySelector("[data-staff-review-error]");
      if (!preview)
        throw Error("This document is no longer in the current workspace.");
      if (error) error.hidden = true;
      if (!preview.hidden) {
        preview.hidden = true;
        b.textContent = "View uploaded file";
        return;
      }
      b.disabled = true;
      b.textContent = "Loading file…";
      try {
        const response = await fetch(
          `/api/staff-data/documents/${encodeURIComponent(id)}`,
          { credentials: "same-origin", cache: "no-store", redirect: "error" },
        );
        if (!owns() || !b.isConnected) return;
        if (
          !response.ok ||
          response.headers.get("content-type")?.split(";")[0] !== "text/plain"
        )
          throw Error("The assigned practice file could not be opened.");
        const content = await response.text();
        if (!owns() || !b.isConnected) return;
        preview.textContent = content;
        preview.hidden = false;
        b.textContent = "Hide uploaded file";
      } finally {
        if (b.isConnected) {
          b.disabled = false;
          if (b.textContent === "Loading file…")
            b.textContent = "View uploaded file";
        }
      }
    } else if (action === "download") {
      const r = await fetch(
        `/api/storage/download?${new URLSearchParams({ versionId: id })}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      if (!owns()) return;
      if (!r.ok) {
        if (r.status === 401) expireClient();
        throw Error(
          state.session?.actor.role === "client"
            ? "Your saved copy could not be opened. Try again later; the recorded version is unchanged."
            : "This version has no verified private object in this staging adapter.",
        );
      }
      const text = await r.text();
      if (!owns()) return;
      if (state.session?.actor.role === "client") {
        const requirement = state.model.requirements.find((r) =>
            r.versions.some((v) => v.id === id),
          ),
          version = requirement?.versions.find((v) => v.id === id);
        open(
          "Your saved copy.",
          `<p class="c6-sheet-context">${esc(requirement?.title ?? "Document")} · Version ${esc(version?.number ?? "")}</p><div class="c6-sheet-file"><div class="c6-paper" aria-hidden="true"><strong>DOC</strong><span></span><span></span><i>Demo sample</i></div><div><strong>${esc(version?.fileName ?? "Saved demo document")}</strong><p>Received ${esc(date(version?.receivedAt))}</p><small>Fictional text preview · Private saved version</small></div></div><p>This copy has a saved receipt. Its review status stays separate.</p><details class="c6-sheet-detail"><summary>View demo text <span aria-hidden="true">›</span></summary><pre class="portal-demo-preview">${esc(text)}</pre></details>`,
        );
      } else
        open(
          "Saved synthetic document",
          `<pre class="integration-file">${esc(text)}</pre>`,
        );
    } else if (action === "signout") {
      state.sessionEpoch++;
      state.generation++;
      clearClient();
      state.workspace = null;
      state.model = null;
      app.innerHTML = "";
      await api("/api/auth/sign-out", { method: "POST", data: {} });
    } else if (action === "reassign") {
      if (
        state.session?.actor.role === "supervisor" &&
        !internalModel(state.workspace).navigation.some((item) => item.page === "configuration")
      )
        throw Error("Practice responsibility is unavailable for this clinic.");
      if (state.pending) {
        notice("Check the retained action before reassigning responsibility.");
        return;
      }
      const d = await api(
        `/api/staff-directory?${new URLSearchParams({ practiceId: state.model.practice.id })}`,
      );
      if (!owns()) return;
      const adminAllocation = state.session.actor.role === "admin";
      const currentPractice = state.workspace?.authorizedPracticeChoices?.find(
        (practice) => practice.id === state.model.practice.id,
      );
      const currentOwner = currentPractice?.ownerName ||
        d.staff.find((staff) => staff.id === d.practice?.assignedStaffId)?.name ||
        (d.practice ? "Unassigned" : "Not shown in this workspace");
      open(
        "Reassign whole practice",
        `<form id="reassign-form" class="portal-form">${adminAllocation ? `<dl class="staff-review-details"><div><dt>Clinic</dt><dd>${esc(state.model.practice.name)}</dd></div><div><dt>Current owner</dt><dd>${esc(currentOwner)}</dd></div></dl>` : ""}<label for="new-owner">New accountable staff</label><select id="new-owner" name="newOwnerId"${adminAllocation ? " required" : ""}>${adminAllocation ? '<option value="">Select the new owner</option>' : ""}${d.staff.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select><label for="reason">Reason</label><textarea id="reason" name="reason" required${adminAllocation ? ' maxlength="500"' : ""}></textarea><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Transfer unfinished responsibility</button></form>`,
      );
    }
  } catch (e) {
    if (!owns()) return;
    if (b.isConnected) {
      b.removeAttribute("aria-busy");
      b.disabled = false;
      b.innerHTML = buttonMarkup;
    }
    if (action === "confirm-staff-document-request" && b.isConnected) {
      const error = dialog.querySelector("[data-document-request-error]");
      if (error) {
        error.textContent =
          e.code === "STAFF_DOCUMENT_NOT_REQUESTABLE" || e.code === "STAFF_DOCUMENT_NOT_FOUND"
            ? "This document is no longer available to request. Refresh and check its status."
            : "The request could not be sent. Try again or contact your administrator.";
        return;
      }
    }
    const reviewError = b
      .closest("[data-review-id]")
      ?.querySelector("[data-staff-review-error]");
    if (reviewError) {
      reviewError.textContent =
        e.code === "STAFF_DOCUMENT_NOT_REVIEWABLE"
          ? "This document changed before the review was saved. Refresh and check its current status."
          : e.message;
      reviewError.hidden = false;
      return;
    }
    notice(
      e.code === "PRACTICE_INPUT_INVALID"
        ? practiceInputMessage(e.field)
        : e.code === "STAFF_DOCUMENT_NOT_REVIEWABLE"
          ? "This document changed before the review was saved. Refresh and check its current status."
          : e.code === "STAFF_DATABASE_ACCESS_DENIED"
            ? "You do not have permission to review this document."
            : e.code === "PRACTICE_HAS_LINKED_RECORDS"
              ? "Some linked records prevented deletion. Nothing was deleted; refresh and try again."
              : e.code === "PRACTICE_DELETE_CONFLICT"
                ? "A linked record prevented deletion. Nothing was deleted."
                : e.code === "PRACTICE_DELETED_FILE_CLEANUP_PENDING"
                  ? "Practice data was deleted, but a saved local file still needs cleanup."
                  : e.code === "PRACTICE_EMAIL_ALREADY_EXISTS"
                    ? "That synthetic email is already used by another practice."
                    : e.code === "PROVIDER_NOT_FOUND"
                      ? "This provider no longer belongs to the selected practice. Refresh and try again."
                      : e.code === "PROVIDER_DELETE_CONFLICT"
                        ? "A linked record prevented provider deletion. Nothing was deleted."
                        : e.message,
    );
    if (state.pending && state.model) {
      state.error = e.message;
      render();
    }
  } finally {
    finish?.();
  }
});
document.addEventListener("keydown", (event) => {
  const track = event.target;
  if (
    !track.matches?.(".r8-carousel-track") ||
    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
  )
    return;
  event.preventDefault();
  const step = track.clientWidth * 0.85,
    left =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? track.scrollWidth
          : event.key === "ArrowLeft"
            ? track.scrollLeft - step
            : track.scrollLeft + step;
  track.scrollTo({ left, behavior: "instant" });
});
document.addEventListener("click", (event) => {
  const a = event.target.closest('a[href^="#/client/"],a[href^="#/internal/"]');
  if (!a) return;
  event.preventDefault();
  if (state.session?.actor.role === "client") {
    if (!clientMenu.settle(() => navigateClient(a.hash))) navigateClient(a.hash);
    return;
  }
  if (location.hash === a.hash) return;
  if (
    state.session?.actor.role === "supervisor" &&
    a.matches("[data-supervisor-work-filter]")
  )
    state.internalQueuePage = 0;
  if (
    state.session?.actor.role === "staff" &&
    document.body.dataset.page === "dashboard" &&
    internalRoute(a.hash, "staff").page === "documents"
  ) {
    state.internalQueueSearch = "";
    state.internalQueuePage = 0;
  }
  if (
    state.session?.actor.role === "staff" &&
    a.closest(".internal-work-priorities, .internal-toolbar")
  )
    state.internalQueuePage = 0;
  history.pushState({ portal: 1 }, "", a.hash);
  state.notificationsOpen = false;
  dialog.close();
  window.scrollTo({ top: 0, behavior: "instant" });
  load({ navigation: true });
});
window.addEventListener("popstate", (event) => {
  if (clientMenu.handlesPopstate(event)) return;
  dialog.close();
  window.scrollTo({ top: 0, behavior: "instant" });
  load({ navigation: true });
});
// Retain the expanded timeline when fresh data redraws the provider page.
app.addEventListener(
  "toggle",
  (event) => {
    const details = event.target;
    if (!details.isConnected || !details.matches("details[data-provider-work]"))
      return;
    state.expandedProviderWorkId = details.open
      ? details.dataset.providerWork
      : null;
  },
  true,
);

window.addEventListener("hashchange", () => load({ navigation: true }));
const initialHealth = health();
window.addEventListener("focus", () => {
  if (state.session?.actor.role === "client")
    void refreshClient({ background: true });
});
if (!location.hash) history.replaceState({ portal: 1 }, "", "#/client/home");
await load();

// Refresh dependent selects when intake choices change.
document.addEventListener("change", (event) => {
  const requestChoice = event.target.closest?.(
    '.internal-request-form select:is([name="clientId"], [name="providerId"])',
  );
  if (requestChoice && state.session?.actor.role === "admin") {
    const form = requestChoice.form;
    const client = form.elements.namedItem("clientId");
    const provider = form.elements.namedItem("providerId");
    if (requestChoice === client) {
      const options = form.querySelector("template[data-request-providers]").content.querySelectorAll("option");
      const matching = [...options].filter((option) => option.dataset.clientId === client.value);
      provider.replaceChildren(
        new Option(client.value ? "Practice-level request" : "Select a practice first", ""),
        ...matching.map((option) => option.cloneNode(true)),
      );
      provider.disabled = !client.value;
    }
    form.querySelector("[data-portal-request-scope]").textContent = !client.value
      ? "Select a practice to choose the request scope."
      : provider.value
        ? `Provider-level request for ${provider.selectedOptions[0].textContent}.`
        : `Practice-level request for ${client.selectedOptions[0].textContent}.`;
  }
  const practiceSelect = event.target.closest?.("[data-practice-context]");
  if (practiceSelect) {
    const route = internalRoute(location.hash, state.session?.actor.role);
    const practices = state.workspace?.authorizedPracticeChoices ?? [];
    if (!practices.some((practice) => practice.id === practiceSelect.value))
      return;
    const openDetails =
      route.page === "practices" && state.session?.actor.role === "admin";
    if (route.practiceId === practiceSelect.value && !openDetails) return;
    if (state.session?.actor.role === "supervisor" && route.page === "dashboard")
      state.internalQueuePage = 0;
    history.pushState(
      { portal: 1 },
      "",
      internalHash({
        ...route,
        practiceId: practiceSelect.value,
        id: undefined,
        segment: undefined,
        status: undefined,
        priority: undefined,
        requirementId: undefined,
        view: openDetails ? "details" : route.view,
      }),
    );
    dialog.close();
    window.scrollTo({ top: 0, behavior: "instant" });
    void load({ navigation: true });
    return;
  }
  if (event.target.matches?.("[data-confirm-practice-delete]")) {
    const button = dialog.querySelector(
      '[data-action="confirm-delete-practice"]',
    );
    if (button) button.disabled = !event.target.checked;
    return;
  }
  if (event.target.matches?.("[data-confirm-provider-delete]")) {
    const button = dialog.querySelector(
      '[data-action="confirm-delete-provider"]',
    );
    if (button) button.disabled = !event.target.checked;
    return;
  }
  const control = event.target,
    form = control.closest?.("#practice-intake-form");
  if (form && control.name === "documentRequirements") {
    capturePracticeIntake();
    updateIntakeDocumentSummary();
    return;
  }
  if (
    !form ||
    (!["credentialingType"].includes(control.name) &&
      !control.name.endsWith("-specialty"))
  )
    return;
  capturePracticeIntake();
  if (control.name !== "credentialingType") {
    const providerMatch = control.name.match(/^provider-(\d+)-specialty$/);
    if (providerMatch) {
      const provider = state.practiceIntake.providers[Number(providerMatch[1])];
      for (const license of provider?.licenses ?? [])
        if (!license.specialtyId) license.specialtyId = provider.specialtyId;
    }
  }
  renderPracticeIntakeWizard();
});

// A file choice and the included sample are alternative inputs to the same guarded upload.
document.addEventListener("change", (event) => {
  const form = event.target.closest?.("#upload-form");
  if (!form || state.session?.actor.role !== "client") return;
  const sample = form.querySelector("[name=sample]"),
    file = form.querySelector("[name=file]");
  if (event.target === file && file.files.length && sample)
    sample.checked = false;
  if (event.target === sample && file) file.value = "";
});

document.addEventListener("input", (event) => {
  const activitySearch = event.target.closest?.("[data-activity-search]");
  if (activitySearch) {
    const value = activitySearch.value,
      cursor = activitySearch.selectionStart ?? value.length;
    state.activitySearch = value;
    state.activityPage = 0;
    render();
    const next = app.querySelector("[data-activity-search]");
    if (next) {
      next.focus();
      try {
        next.setSelectionRange(cursor, cursor);
      } catch {}
    }
    return;
  }
  const localSearch = event.target.closest?.("[data-local-doc-search]");
  if (localSearch) {
    const value = localSearch.value,
      cursor = localSearch.selectionStart ?? value.length;
    state.localDocumentSearch = value;
    state.localDocumentPage = 0;
    render();
    const next = app.querySelector("[data-local-doc-search]");
    if (next) {
      next.focus();
      try {
        next.setSelectionRange(cursor, cursor);
      } catch {}
    }
    return;
  }
  const input = event.target.closest?.("[data-list-search]");
  if (input) {
    const key = input.dataset.listSearch,
      value = input.value,
      cursor = input.selectionStart ?? value.length;
    if (key === "providers") {
      state.providerSearch = value;
      state.providerPage = 0;
    } else if (key === "payers") {
      state.payerSearch = value;
      state.payerPage = 0;
    } else return;
    render();
    const next = app.querySelector('[data-list-search="' + key + '"]');
    if (next) {
      next.focus();
      try {
        next.setSelectionRange(cursor, cursor);
      } catch {}
    }
    return;
  }
  const providerForm = event.target.closest?.("#client-provider-form");
  if (providerForm) {
    rememberProviderDraft(providerForm);
    return;
  }
  const requestForm = event.target.closest?.("#local-create-support-form");
  if (requestForm) {
    rememberSupportRequest(requestForm);
    return;
  }
  rememberInlineSupport(event.target.closest?.(".portal-inline-support"), true);
});
document.addEventListener("change", (event) => {
  const form = event.target.closest?.("#local-create-support-form");
  if (form) rememberSupportRequest(form);
  rememberProviderDraft(event.target.closest?.("#client-provider-form"));
});
function filterInternalSupport(event) {
  if (
    !["staff", "supervisor"].includes(state.session?.actor.role) ||
    !event.target.matches?.("[data-staff-support-search], [data-staff-support-status]") ||
    !presentationCurrent()
  )
    return;
  const search = app.querySelector("[data-staff-support-search]").value.trim().toLowerCase();
  const status = app.querySelector("[data-staff-support-status]").value;
  let hasMatch = false;
  for (const row of app.querySelectorAll("#staff-support-inbox [data-support-status]")) {
    const subject = row.querySelector("strong").textContent.toLowerCase();
    row.hidden = !subject.includes(search) || (status !== "" && row.dataset.supportStatus !== status);
    if (!row.hidden) hasMatch = true;
  }
  app.querySelector("[data-staff-support-empty]").hidden = hasMatch;
}
document.addEventListener("input", filterInternalSupport);
document.addEventListener("change", filterInternalSupport);
function updateSupervisorStaffTable(event) {
  if (
    state.session?.actor.role !== "supervisor" ||
    !event.target.matches?.("[data-supervisor-staff-search], [data-supervisor-staff-sort]") ||
    !presentationCurrent()
  )
    return;
  const panel = event.target.closest("[data-supervisor-staff-table]");
  const body = panel.querySelector("tbody");
  const search = panel.querySelector("[data-supervisor-staff-search]").value.trim().toLowerCase();
  const sortByOverdue = panel.querySelector("[data-supervisor-staff-sort]")?.value === "overdue";
  const rows = [...body.querySelectorAll("[data-staff-name]")];
  rows.sort((a, b) =>
    (sortByOverdue ? Number(b.dataset.overdue) - Number(a.dataset.overdue) : 0) ||
    a.dataset.staffName.localeCompare(b.dataset.staffName),
  );
  for (const row of rows)
    row.hidden = !row.dataset.staffName.toLowerCase().includes(search);
  body.append(...rows);
  panel.querySelector("[data-supervisor-staff-empty]").hidden = rows.some((row) => !row.hidden);
}
document.addEventListener("input", updateSupervisorStaffTable);
document.addEventListener("change", updateSupervisorStaffTable);
document.addEventListener("input", (event) => {
  const input = event.target.closest?.("[data-internal-search]");
  if (!input || state.session?.actor.role === "client") return;
  const value = input.value,
    cursor = input.selectionStart ?? value.length;
  state.internalQueueSearch = value;
  state.internalQueuePage = 0;
  render();
  const next = app.querySelector("[data-internal-search]");
  if (next) {
    next.focus();
    try {
      next.setSelectionRange(cursor, cursor);
    } catch {}
  }
});
document.addEventListener("input", (event) => {
  const input = event.target.closest?.(
    "[data-practice-search],[data-provider-search]",
  );
  if (!input || state.session?.actor.role === "client") return;
  const value = input.value,
    cursor = input.selectionStart ?? value.length;
  const practiceSearch = input.matches("[data-practice-search]");
  if (practiceSearch) {
    state.internalPracticeSearch = value;
    state.internalPracticePage = 0;
  } else {
    state.internalProviderSearch = value;
    state.internalProviderPage = 0;
  }
  render();
  const next = app.querySelector(
    practiceSearch
      ? "[data-practice-search]"
      : "[data-provider-search]",
  );
  if (next) {
    next.focus();
    try {
      next.setSelectionRange(cursor, cursor);
    } catch {}
  }
});
document.addEventListener("input", (event) => {
  const input = event.target.closest?.("[data-reporting-search]");
  if (!input || state.session?.actor.role === "client") return;
  const value = input.value,
    cursor = input.selectionStart ?? value.length;
  state.internalReportingSearch = value;
  state.internalReportingPage = 0;
  render();
  const next = app.querySelector("[data-reporting-search]");
  if (next) {
    next.focus();
    try {
      next.setSelectionRange(cursor, cursor);
    } catch {}
  }
});
// Keep the selected queue status in the route so every queue page filters the same rows it displays.
document.addEventListener("change", (event) => {
  const select = event.target.closest?.("[data-internal-filter]");
  if (!select || state.session?.actor.role === "client") return;
  const r = internalRoute(location.hash, state.session.actor.role),
    status = select.value;
  state.internalQueuePage = 0;
  state.internalQueueFilter = status;
  history.replaceState(
    { portal: 1 },
    "",
    internalHash({ ...r, status: status === "all" ? undefined : status }),
  );
  render();
});
document.addEventListener("change", (event) => {
  const select = event.target.closest?.("[data-internal-page-size]");
  if (!select || state.session?.actor.role === "client") return;
  state.internalQueuePageSize = select.value === "10" ? 10 : 5;
  state.internalQueuePage = 0;
  render();
  app.querySelector("[data-internal-page-size]")?.focus();
});
document.addEventListener("change", (event) => {
  const select = event.target.closest?.("[data-directory-page-size]");
  if (!select || state.session?.actor.role === "client") return;
  const pageSize = select.value === "10" ? 10 : 5;
  const individualSize = ["staff", "supervisor", "admin"].includes(state.session?.actor.role);
  if (individualSize && select.dataset.directoryPageSize === "providers") {
    state.internalProviderDirectoryPageSize = pageSize;
    state.internalProviderPage = 0;
  } else {
    state.internalDirectoryPageSize = pageSize;
    state.internalPracticePage = 0;
    if (!individualSize) state.internalProviderPage = 0;
  }
  render();
  app.querySelector("[data-directory-page-size]")?.focus();
});
document.addEventListener("change", (event) => {
  const filter = event.target.closest?.("[data-reporting-filter]");
  if (filter && state.session?.actor.role !== "client") {
    state.internalReportingFilter = filter.value;
    state.internalReportingPage = 0;
    render();
    app.querySelector("[data-reporting-filter]")?.focus();
    return;
  }
  const size = event.target.closest?.("[data-reporting-page-size]");
  if (!size || state.session?.actor.role === "client") return;
  state.internalReportingPageSize = size.value === "10" ? 10 : 5;
  state.internalReportingPage = 0;
  render();
  app.querySelector("[data-reporting-page-size]")?.focus();
});
document.addEventListener("change", (event) => {
  const localFilter = event.target.closest?.("[data-local-doc-filter]");
  if (localFilter) {
    state.localDocumentFilter = localFilter.value;
    state.localDocumentPage = 0;
    render();
    app.querySelector("[data-local-doc-filter]")?.focus();
    return;
  }
  const filter = event.target.closest?.("[data-provider-filter]");
  if (!filter) return;
  state.providerNeedsDocumentsOnly = filter.value === "needs-documents";
  state.providerPage = 0;
  render();
  app.querySelector("[data-provider-filter]")?.focus();
});
document.addEventListener("click", (event) => {
  const tile = event.target.closest?.("[data-summary-target]");
  if (!tile || !state.model || !presentationCurrent()) return;
  const target = tile.dataset.summaryTarget;
  if (target === "providers") {
    state.providerNeedsDocumentsOnly = false;
    state.providerSearch = "";
    state.providerPage = 0;
  } else if (target === "needs-documents") {
    state.providerNeedsDocumentsOnly = true;
    state.providerSearch = "";
    state.providerPage = 0;
  }
  render();
  const section = target === "payers" ? "payer-list" : "provider-list";
  requestAnimationFrame(() =>
    document
      .getElementById(section)
      ?.scrollIntoView({ behavior: "smooth", block: "start" }),
  );
});
