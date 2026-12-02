// Client presentation only. Saved records, authorization and receipts remain server-owned.
import { escapeHtml as esc, documentRequestState } from "./portal-model.mjs";

export function documentContext(model, requirementId) {
  const requirement = model.requirements.find((r) => r.id === requirementId);
  if (!requirement)
    throw Error("This document request is no longer available.");
  const applications = model.applications.filter((a) =>
    requirement.applicationIds.includes(a.id),
  );
  const providers = [...new Set(applications.map((a) => a.provider))];
  const payers = [...new Set(applications.map((a) => a.payer))];
  return {
    requirement,
    scope: [providers.join(", "), payers.join(", "), requirement.title]
      .filter(Boolean)
      .join(" · "),
  };
}

export function includedDocument(requirementId) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(requirementId))
    throw Error("This document request is unavailable.");
  // Stable fictional bytes let response-loss recovery resume the exact same version.
  return {
    name: `synthetic-demo-${requirementId}.txt`,
    type: "text/plain",
    text: `SYNTHETIC included document preview for ${requirementId}`,
  };
}

export function validateDemoTextFile(file, bytes) {
  if (!/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(file?.name ?? ""))
    throw Error("Use a demo filename like synthetic-example.txt.");
  if (
    !(bytes instanceof ArrayBuffer) ||
    bytes.byteLength < 1 ||
    bytes.byteLength > 20000
  )
    throw Error("Choose a plain-text demo file under 20 KB.");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("Save the demo file as UTF-8 plain text.");
  }
  if (!text.startsWith("SYNTHETIC") || text !== text.trim())
    throw Error(
      "Demo text must start with SYNTHETIC and have no extra space or newline at the beginning or end.",
    );
  return text;
}

export function prepareClientUpload(
  form,
  requirementId,
  {
    pendingMetadata,
    now = () => new Date().toISOString(),
    FileType = File,
    TransferType = DataTransfer,
  } = {},
) {
  const fileInput = form.querySelector("[name=file]"),
    sample = form.querySelector("[name=sample]");
  if (sample?.checked) {
    const document = includedDocument(requirementId),
      transfer = new TransferType();
    transfer.items.add(
      new FileType([document.text], document.name, { type: document.type }),
    );
    fileInput.files = transfer.files;
  }
  if (!fileInput.files[0])
    throw Error("Choose the included sample or another demo text file.");
  const received = form.querySelector("[name=receivedAt]");
  if (!received) throw Error("This document form needs to be reopened.");
  received.value = pendingMetadata?.receivedAt ?? now();
}

export function documentHistory(requirement, formatDate) {
  const labels = {
    pending: "Received · awaiting review",
    approved: "Reviewed",
    returned: "Updated copy requested",
  };
  return `<details class="c6-sheet-detail portal-document-history"><summary>Versions & receipt history <span aria-hidden="true">›</span></summary>${
    [...requirement.versions]
      .reverse()
      .map(
        (v) =>
          `<article><strong>Version ${v.number} · ${esc(labels[v.status] ?? v.status)}</strong><p>Received ${esc(formatDate(v.receivedAt))}</p></article>`,
      )
      .join("") || "<p>No document version has been received yet.</p>"
  }<p class="c6-footnote">Each receipt and review stays with its exact version.</p></details>`;
}

export function clientUploadDialog(model, action, formatDate) {
  const { requirement: r, scope } = documentContext(
    model,
    action.requirementId,
  );
  const presentation = documentRequestState(model, r),
    optional = presentation.optional,
    replacing = presentation.phase === "needs-update";
  return {
    title: optional
      ? "Add another copy."
      : replacing
        ? "An updated copy."
        : "One document to add.",
    html: `<p class="c6-sheet-context">${esc(scope)}</p><p>${optional ? "This replacement is optional. The reviewed version stays recorded." : replacing ? "An updated copy is needed for this request." : "Use the included fictional sample to try this document request."} Other enrollments continue.</p><div class="c6-sheet-file"><div class="c6-paper" aria-hidden="true"><strong>DOC</strong><span></span><span></span><i>Demo sample</i></div><div><strong>${esc(r.title)}</strong><p>Included fictional sample</p><small>Demo text preview · No personal information</small></div></div><form id="upload-form" class="portal-form portal-client-upload" data-action-id="${esc(action.id)}"><label class="c6-checkbox"><input type="checkbox" name="sample"><span>Use the included sample for this request.</span></label><input type="hidden" name="receivedAt"><p id="form-error" role="alert"></p><button class="c6-primary" type="submit">Save document receipt <span aria-hidden="true">→</span></button><p class="c6-footnote">Your team reviews this version next. Receipt alone does not mean approval.</p><details class="c6-sheet-detail portal-demo-file"><summary>Use another demo text file <span aria-hidden="true">›</span></summary><p>Demo files only. Real documents and PDFs remain disabled.</p><label for="document-file">Choose a demo text file</label><input id="document-file" name="file" type="file" accept="text/plain,.txt"><p class="c6-footnote">Choose a UTF-8 .txt file with a name beginning synthetic-. Its text must start with SYNTHETIC and have no trailing spaces or blank lines. Up to 20 KB.</p></details></form>${documentHistory(r, formatDate)}`,
  };
}

export function clientCommandPresentation(action, fields) {
  const configurations = {
    "support.open": {
      title: "Talk to your team.",
      intro: "A question about your file? Start here.",
      submit: "Save demo message",
      labels: {
        subject: "What’s it about?",
        applicationId: "Which enrollment? (optional)",
        text: "Your message",
      },
    },
    "support.reply": {
      title: "Continue the conversation.",
      intro: "Your reply stays with this conversation.",
      submit: "Save demo reply",
      labels: { text: "Your reply" },
    },
    "support.resolve": {
      title: "Close this conversation?",
      intro: "Keep the conversation and its history. You can reopen it later.",
      submit: "Close conversation",
      labels: { reason: "What resolved your question?" },
    },
    "support.reopen": {
      title: "Need another hand?",
      intro: "Reopen this conversation with its existing history.",
      submit: "Reopen conversation",
      labels: {},
    },
  };
  const copy = Object.hasOwn(configurations, action.kind)
    ? configurations[action.kind]
    : null;
  if (!copy) throw Error("This client action has no reviewed presentation.");
  return {
    ...copy,
    fields: fields.map((f) => ({
      ...f,
      label: copy.labels[f.name] ?? f.label,
    })),
  };
}

export function clientActionProblem(code) {
  const messages = {
    SYNTHETIC_FILENAME_REQUIRED:
      "Use the included sample, or a demo .txt file whose name begins with synthetic-.",
    SYNTHETIC_BYTES_NOT_CANONICAL:
      "This file is not a supported demo sample. Use the included sample or check the demo text-file instructions.",
    SYNTHETIC_TEXT_UPLOAD_ONLY:
      "Only demo text files up to 20 KB can be added here. Real documents remain disabled.",
    SYNTHETIC_TEXT_FINALIZATION_ONLY:
      "Only demo text files up to 20 KB can be added here. Real documents remain disabled.",
    INVALID_RECEIPT_TIME:
      "The receipt time could not be confirmed. Keep this copy and check its saved status.",
    INVALID_TIME:
      "The receipt time could not be confirmed. Keep this copy and check its saved status.",
    OBJECT_NOT_VERIFIED:
      "The document is not confirmed yet. Keep the same copy and check its saved status.",
    IDEMPOTENCY_CONFLICT:
      "This saved attempt has different details. Keep the original copy and check its saved status.",
  };
  return Object.hasOwn(messages, code)
    ? messages[code]
    : "This change could not be confirmed. Check its saved status before trying again.";
}
