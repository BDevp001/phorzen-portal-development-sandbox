const fields = ["actorId", "practiceId", "screen"];
const screens = new Set([
  "tasks",
  "documents",
  "applications",
  "activity",
  "support",
  "outbox",
  "configuration",
]);
const identifier = (value) =>
  typeof value === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value);
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
function partialRoute(route) {
  if (!record(route) || Object.keys(route).some((key) => !fields.includes(key)))
    throw Error("This portal route is unavailable.");
  const result = {
    actorId: route.actorId ?? "",
    practiceId: route.practiceId ?? "",
    screen: route.screen ?? "",
  };
  for (const field of fields)
    if (
      typeof result[field] !== "string" ||
      (result[field] !== "" &&
        !(field === "screen"
          ? screens.has(result[field])
          : identifier(result[field])))
    )
      throw Error("This portal route is unavailable.");
  return result;
}
export function readWorkspaceRoute(href, origin) {
  const url = new URL(href);
  if (
    url.origin !== origin ||
    url.pathname !== "/" ||
    [...url.searchParams.keys()].some((key) => !fields.includes(key)) ||
    fields.some((field) => url.searchParams.getAll(field).length > 1)
  )
    throw Error("This portal route is unavailable.");
  return partialRoute(
    Object.fromEntries(
      fields.map((field) => [field, url.searchParams.get(field) ?? ""]),
    ),
  );
}
export function routeFromWorkspace(workspace) {
  const route = partialRoute({
    actorId: workspace?.data?.actor?.id,
    practiceId: workspace?.data?.practice?.id,
    screen: workspace?.screen?.id,
  });
  if (fields.some((field) => !route[field]))
    throw Error("The authorized portal route could not be confirmed.");
  return route;
}
export function workspaceRouteURL(route) {
  const safe = partialRoute(route);
  if (fields.some((field) => !safe[field]))
    throw Error("A complete authorized portal route is required.");
  return `/?${new URLSearchParams(safe)}`;
}
/** Navigation writes only opaque context IDs. Every traversal reloads current
 * authorization. Native cross-document Back/Forward is never intercepted. */
export function createWorkspaceRouter({
  history,
  location,
  defaultActorId,
  load,
  apply,
  onTransition = () => {},
  onError = () => {},
  onSettled = () => {},
}) {
  if (!identifier(defaultActorId))
    throw Error("A known local identity is required.");
  const origin = location.origin;
  let generation = 0;
  const locationKey = () => `${location.pathname}${location.search}`;
  async function navigate(input, { mode = "push", focus = false } = {}) {
    const ticket = ++generation,
      base = locationKey();
    try {
      if (!["push", "replace", "traverse", "refresh"].includes(mode))
        throw Error("Unsupported local navigation mode.");
      const requested = partialRoute(input);
      requested.actorId ||= defaultActorId;
      onTransition(requested);
      const workspace = await load(requested);
      if (ticket !== generation || locationKey() !== base)
        return { state: "superseded" };
      const resolved = routeFromWorkspace(workspace);
      if (
        fields.some(
          (field) => requested[field] && requested[field] !== resolved[field],
        )
      )
        throw Error(
          "The portal response does not match the requested context.",
        );
      const url = workspaceRouteURL(resolved);
      if (mode === "push" && locationKey() !== url)
        history.pushState({ phorzenWorkspace: 1 }, "", url);
      else if (
        mode === "replace" ||
        (mode === "traverse" && locationKey() !== url)
      )
        history.replaceState({ phorzenWorkspace: 1 }, "", url);
      await apply(workspace, { focus });
      return {
        state: ticket === generation ? "applied" : "superseded",
        route: resolved,
      };
    } catch (error) {
      if (ticket !== generation) return { state: "superseded" };
      onError(error);
      throw error;
    } finally {
      if (ticket === generation) onSettled();
    }
  }
  function fromLocation(options = {}) {
    let requested;
    try {
      requested = readWorkspaceRoute(location.href, origin);
    } catch (error) {
      generation++;
      onError(error);
      onSettled();
      return Promise.reject(error);
    }
    return navigate(requested, options);
  }
  return { navigate, fromLocation };
}
