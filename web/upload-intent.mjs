// Bind only a well-formed response to the retained operation. Never persist the
// signed capability or file bytes; recovery retains immutable metadata and IDs.
export function bindUploadIntent(pending, intent) {
  const id = (x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(x);
  if (
    pending?.kind !== "upload" ||
    (intent?.ok !== undefined && intent.ok !== true) ||
    !id(intent?.intentId) ||
    intent.error !== undefined ||
    (pending.intentId && pending.intentId !== intent.intentId)
  )
    throw Error("The saved upload intent could not be matched.");
  if (intent.state === "pending") {
    if (intent.upload?.mode === "application-mediated") {
      if (
        Object.keys(intent.upload.headers ?? {}).join(",") !==
          "X-Portal-Upload-Capability" ||
        !/^[a-f0-9]{64}$/.test(
          intent.upload.headers["X-Portal-Upload-Capability"],
        )
      )
        throw Error("The mediated upload response is incomplete.");
    } else if (
      intent.upload?.mode !== undefined ||
      intent.upload?.headers !== undefined
    )
      throw Error("The upload transport could not be confirmed.");
    if (
      typeof intent.upload?.url !== "string" ||
      intent.upload.expiresIn !== 120 ||
      intent.upload.overwrite !== false ||
      intent.documentReceived !== false
    )
      throw Error(
        "The upload intent response is incomplete. The original operation is retained.",
      );
  } else if (intent.state === "object-verified") {
    if (intent.documentReceived !== false || intent.upload)
      throw Error("The upload intent response is incomplete.");
  } else if (intent.state === "domain-finalized") {
    if (
      intent.documentReceived !== true ||
      intent.domainFinalization !== "complete" ||
      !id(intent.versionId) ||
      intent.upload
    )
      throw Error("The upload intent response is incomplete.");
  } else
    throw Error(
      "The upload intent response is incomplete. The original operation is retained.",
    );
  return { ...pending, intentId: intent.intentId };
}
