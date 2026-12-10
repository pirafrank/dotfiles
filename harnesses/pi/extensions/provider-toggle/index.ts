import { join } from "node:path";
import { AgentSession, getAgentDir, getSelectListTheme, type ExtensionAPI, type ExtensionCommandContext, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Container, SelectList, Text } from "@earendil-works/pi-tui";
import { readDisabledProviders, saveProviderToggle, type SavedScope } from "./store.ts";

type Scope = Parameters<AgentSession["setScopedModels"]>[0];
type Model = Scope[number]["model"];
type Catalog = {
  models: { deleteProvider(provider: string): void };
  recomposeProvider(provider: string): unknown;
  updateModelSnapshot(): void;
};

const bindingKey = Symbol.for("pi-harness.provider-toggle.sessions");
const prototype = AgentSession.prototype as AgentSession & {
  [bindingKey]?: WeakMap<object, AgentSession>;
};

// Pi exposes a read-only scope to extensions. Capture the TUI session at bind time
// so the command can use the same scope setter as /scoped-models.
const sessions = prototype[bindingKey] ??= new WeakMap<object, AgentSession>();
const bindExtensions = prototype.bindExtensions;
if (!Object.hasOwn(bindExtensions, bindingKey)) {
  prototype.bindExtensions = function (bindings) {
    if (bindings.mode === "tui") sessions.set(this.sessionManager, this);
    return bindExtensions.call(this, bindings);
  };
  Object.defineProperty(prototype.bindExtensions, bindingKey, { value: true });
}

function providerFilter(runtime: ModelRuntime, disabled: Set<string>) {
  // Filter where Pi composes the catalogue so refreshes and extension provider
  // registrations respect the toggle. Pi retains the original definitions and credentials.
  const catalog = runtime as unknown as Catalog;
  if (typeof catalog.recomposeProvider !== "function" || typeof catalog.updateModelSnapshot !== "function" ||
      typeof catalog.models?.deleteProvider !== "function") return;
  const recompose = catalog.recomposeProvider;
  catalog.recomposeProvider = function (provider) {
    if (!disabled.has(provider)) return recompose.call(this, provider);
    this.models.deleteProvider(provider);
  };
  return {
    update(provider: string) {
      catalog.recomposeProvider(provider);
      catalog.updateModelSnapshot();
    },
    close() {
      delete (catalog as Partial<Catalog>).recomposeProvider;
      for (const provider of disabled) recompose.call(catalog, provider);
      catalog.updateModelSnapshot();
    },
  };
}

function modelKey(model: Model) {
  return `${model.provider}\0${model.id}`;
}

function sameScope(left: readonly Scope[number][], right: Scope) {
  return left.length === right.length && left.every(({ model, thinkingLevel }, index) =>
    modelKey(model) === modelKey(right[index].model) &&
    thinkingLevel === right[index].thinkingLevel);
}

function restoreScope(session: AgentSession, saved: ReadonlyMap<string, SavedScope>): Scope {
  const configured = session.scopedModels;
  if (!configured.length && [...saved.values()].every((scope) => scope === null)) return [];

  // Pi uses an empty scope to mean all available models. Materialize that scope
  // only when a saved provider has an explicit subset to restore.
  const runtime = session.modelRuntime;
  const available = runtime.getAvailableSnapshot();
  const restored = configured.length
    ? [...configured.filter(({ model }) => !saved.has(model.provider)),
      ...available.filter(({ provider }) => saved.get(provider) === null).map((model) => ({ model }))]
    : available.filter(({ provider }) => !saved.has(provider) || saved.get(provider) === null).map((model) => ({ model }));
  const entries = [...saved].flatMap(([provider, scope]) =>
    (scope ?? []).map((entry) => ({ ...entry, provider })));
  entries.sort((left, right) => left.position - right.position);
  for (const { provider, id, position, thinkingLevel } of entries) {
    const model = runtime.getModel(provider, id);
    if (model) restored.splice(position, 0, { model, thinkingLevel });
  }
  return restored;
}

function fallbackModel(scope: Scope, available: readonly Model[], excluded: ReadonlySet<string>) {
  const remaining = available.filter((model) => !excluded.has(model.provider));
  const byKey = new Map(remaining.map((model) => [modelKey(model), model]));
  const scoped = scope.find(({ model }) => byKey.has(modelKey(model)));
  return (scoped && byKey.get(modelKey(scoped.model))) ?? remaining[0];
}

export default function registerProviderToggle(pi: ExtensionAPI) {
  const directory = join(getAgentDir(), "provider-toggle-state");
  const disabled = new Set<string>();
  let filter: ReturnType<typeof providerFilter>;
  let fullScope: Scope = [];
  let appliedScope: Scope = [];

  function applyScope(session: AgentSession) {
    appliedScope = fullScope.filter(({ model }) => !disabled.has(model.provider));
    session.setScopedModels(appliedScope);
  }

  function readScope(session: AgentSession) {
    const liveScope = session.scopedModels;
    if (sameScope(liveScope, appliedScope)) return;
    // Keep saved entries for paused providers if /scoped-models edited the rest.
    const previousThinking = new Map(fullScope.map(({ model, thinkingLevel }) => [modelKey(model), thinkingLevel]));
    const enabled: readonly Scope[number][] = liveScope.length ? liveScope :
      session.modelRuntime.getAvailableSnapshot().map((model) => ({ model }));
    const merged: Scope = enabled.map(({ model, thinkingLevel }) => ({
      model,
      thinkingLevel: thinkingLevel ?? previousThinking.get(modelKey(model)),
    }));
    fullScope.forEach((entry, index) => {
      if (disabled.has(entry.model.provider)) merged.splice(index, 0, entry);
    });
    fullScope = merged;
  }

  pi.on("session_start", async (_, ctx) => {
    const session = sessions.get(ctx.sessionManager);
    if (!session) return;
    const saved = await readDisabledProviders(directory);
    if (!saved.size) return;
    const runtime = session.modelRuntime;
    filter = providerFilter(runtime, disabled);
    if (!filter) {
      ctx.ui.notify("This Pi version does not support provider toggles.", "error");
      return;
    }

    fullScope = restoreScope(session, saved);
    for (const provider of saved.keys()) disabled.add(provider);
    if (ctx.model && disabled.has(ctx.model.provider)) {
      const fallback = fallbackModel(fullScope, runtime.getAvailableSnapshot(), disabled);
      if (!fallback || !await pi.setModel(fallback)) {
        ctx.ui.notify("Use /providers to enable a provider with available models.", "warning");
      }
    }
    for (const provider of disabled) filter.update(provider);
    applyScope(session);
    await runtime.refresh({ allowNetwork: false, providers: [...disabled] });
  });

  pi.on("session_shutdown", async (event, ctx) => {
    const session = sessions.get(ctx.sessionManager);
    if (!filter || !session) return;
    readScope(session);
    session.setScopedModels(fullScope);
    const providers = [...disabled];
    filter.close();
    filter = undefined;
    disabled.clear();
    if (event.reason !== "quit" && providers.length) await session.modelRuntime.refresh({ allowNetwork: false, providers });
  });

  async function toggle(provider: string, session: AgentSession, ctx: ExtensionCommandContext) {
    const runtime = session.modelRuntime;
    const available = runtime.getAvailableSnapshot();
    const enabling = disabled.has(provider);
    if (!enabling && !available.some((model) => model.provider === provider)) {
      ctx.ui.notify(`No available provider named ${provider}.`, "warning");
      return;
    }

    if (!enabling && !available.some((model) => model.provider !== provider)) {
      ctx.ui.notify("Keep at least one provider with available models.", "warning");
      return;
    }
    await ctx.waitForIdle();
    if (!filter) {
      filter = providerFilter(runtime, disabled);
      if (!filter) {
        ctx.ui.notify("This Pi version does not support provider toggles.", "error");
        return;
      }
      fullScope = [...session.scopedModels];
    } else {
      readScope(session);
    }

    const activeFilter = filter;
    if (!enabling && ctx.model?.provider === provider) {
      const fallback = fallbackModel(fullScope, available, new Set([provider]));
      if (!fallback || !await pi.setModel(fallback)) {
        ctx.ui.notify("Select a model from another provider before disabling this one.", "warning");
        return;
      }
    }
    const scope = fullScope.length ? fullScope.flatMap(({ model, thinkingLevel }, position) =>
      model.provider === provider ? [{ id: model.id, position, thinkingLevel }] : []) : null;
    await saveProviderToggle(directory, provider, enabling ? undefined : scope);
    if (filter !== activeFilter) return;
    if (enabling) disabled.delete(provider);
    else disabled.add(provider);
    activeFilter.update(provider);
    applyScope(session);

    if (!disabled.size) {
      activeFilter.close();
      filter = undefined;
    }
    await runtime.refresh({ allowNetwork: false, providers: [provider] });
    ctx.ui.notify(`${provider} ${enabling ? "enabled" : "disabled"}.`, "info");
  }

  async function showProviders(session: AgentSession, ctx: ExtensionCommandContext) {
    const available = session.modelRuntime.getAvailableSnapshot();
    const providers = [...new Set([...available.map((model) => model.provider), ...disabled])].sort();
    if (!providers.length) {
      ctx.ui.notify("No providers with available models.", "warning");
      return;
    }

    const label = (id: string) => `${id} (${disabled.has(id) ? "disabled" : "enabled"})`;
    let pending: Promise<void> | undefined;
    await ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
      let closed = false;
      const list = new SelectList(providers.map((id) => ({ value: id, label: label(id) })), 10, getSelectListTheme());
      const hint = new Text(theme.fg("muted", "Enter to toggle · Esc to close"), 1, 0);
      list.onSelect = (item) => {
        if (pending) return;
        hint.setText(theme.fg("muted", `Updating ${item.value}… · Esc to close`));
        tui.requestRender();
        pending = toggle(item.value, session, ctx)
          .catch((error: unknown) => ctx.ui.notify(error instanceof Error ? error.message : String(error), "error"))
          .finally(() => {
            pending = undefined;
            if (closed) return;
            item.label = label(item.value);
            hint.setText(theme.fg("muted", "Enter to toggle · Esc to close"));
            tui.requestRender();
          });
      };
      list.onCancel = () => done();

      const panel = new Container();
      panel.addChild(new Text(theme.fg("accent", "Providers"), 1, 0));
      panel.addChild(list);
      panel.addChild(hint);
      return Object.assign(panel, {
        capturesViewportInput: true,
        handleInput: (data: string) => list.handleInput(data),
        dispose() { closed = true; },
      });
    });
    await pending;
  }

  let toggling = false;
  pi.registerCommand("providers", {
    description: "Toggle a provider and remember its scoped models",
    async handler(args, ctx) {
      if (toggling) {
        ctx.ui.notify("A provider toggle is already in progress.", "warning");
        return;
      }
      const session = sessions.get(ctx.sessionManager);
      if (!session) {
        ctx.ui.notify("Provider toggles require a Pi terminal session.", "warning");
        return;
      }
      toggling = true;
      try {
        const provider = args.trim();
        if (provider) await toggle(provider, session, ctx);
        else await showProviders(session, ctx);
      } finally {
        toggling = false;
      }
    },
  });
}
