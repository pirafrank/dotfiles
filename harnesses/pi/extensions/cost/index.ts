import { getSelectListTheme, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Container, fuzzyFilter, Input, Key, matchesKey, SelectList, Text, type SelectItem } from "@earendil-works/pi-tui";
import {
  aggregateEntries,
  aggregateSessionsDir,
  COST_SUBCOMMANDS,
  formatCostReport,
  formatCostUsageHelp,
  formatProviderSummary,
  parseCostArgs,
  resolveSessionsDir,
} from "../../lib/cost.mjs";

type FuzzySelectOptions = {
  title: string;
  items: SelectItem[];
  placeholder?: string;
  maxVisible?: number;
};

async function fuzzySelect(ctx: ExtensionCommandContext, options: FuzzySelectOptions): Promise<string | null> {
  const maxVisible = options.maxVisible ?? 10;
  return ctx.ui.custom<string | null>((tui, theme, _keybindings, done) => {
    const input = new Input({
      prompt: "> ",
      placeholder: options.placeholder ?? "Type to filter...",
    });
    input.focused = true;

    let currentList = buildList(options.items);
    const listContainer = new Container();
    listContainer.addChild(currentList);

    const hint = new Text(theme.fg("muted", "Type to fuzzy filter · ↑/↓ or Ctrl+N/P · Enter to select · Esc to cancel"), 1, 0);

    function buildList(items: SelectItem[]) {
      const list = new SelectList(items, maxVisible, getSelectListTheme());
      list.onSelect = (item) => done(item.value);
      list.onCancel = () => done(null);
      return list;
    }

    function applyFilter() {
      const query = input.getValue();
      const filtered = fuzzyFilter(
        options.items,
        query,
        (item) => `${item.label} ${item.description ?? ""}`,
      );
      listContainer.clear();
      currentList = buildList(filtered);
      listContainer.addChild(currentList);
    }

    const panel = new Container();
    panel.addChild(new Text(theme.fg("accent", options.title), 1, 0));
    panel.addChild(input);
    panel.addChild(listContainer);
    panel.addChild(hint);

    return Object.assign(panel, {
      capturesViewportInput: true,
      handleInput(data: string) {
        if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) {
          done(null);
          return;
        }
        if (matchesKey(data, Key.enter) || matchesKey(data, Key.return)) {
          const selected = currentList.getSelectedItem();
          if (selected) done(selected.value);
          return;
        }
        if (matchesKey(data, Key.up) || matchesKey(data, Key.ctrl("p"))) {
          currentList.handleInput("\x1b[A");
          tui.requestRender();
          return;
        }
        if (matchesKey(data, Key.down) || matchesKey(data, Key.ctrl("n"))) {
          currentList.handleInput("\x1b[B");
          tui.requestRender();
          return;
        }
        if (matchesKey(data, Key.pageUp) || matchesKey(data, Key.pageDown)) {
          currentList.handleInput(data);
          tui.requestRender();
          return;
        }
        input.handleInput(data);
        applyFilter();
        tui.requestRender();
      },
    });
  });
}

async function loadStats(
  ctx: ExtensionCommandContext,
  scope: string,
  filterOptions: { sinceMs: number | null; provider: string | null; label: string },
) {
  return scope === "session"
    ? aggregateEntries(ctx.sessionManager.getEntries(), filterOptions)
    : aggregateSessionsDir(resolveSessionsDir(), filterOptions);
}

async function pickAndShowProvider(
  ctx: ExtensionCommandContext,
  scope: string,
  filterOptions: { sinceMs: number | null; label: string },
) {
  const baseStats = await loadStats(ctx, scope, {
    sinceMs: filterOptions.sinceMs,
    provider: null,
    label: filterOptions.label,
  });

  if (baseStats.byProvider.length === 0) {
    ctx.ui.notify(`No providers with usage found (${filterOptions.label}).`, "info");
    return;
  }

  const providerItems: SelectItem[] = baseStats.byProvider.map((item) => ({
    value: item.key,
    label: item.key,
    description: formatProviderSummary(item),
  }));

  const selectedProvider = await fuzzySelect(ctx, {
    title: `Cost — pick provider (${filterOptions.label})`,
    items: providerItems,
    placeholder: "Filter providers...",
  });
  if (!selectedProvider) return;

  const providerLabel = `${filterOptions.label}, provider: ${selectedProvider}`;
  const providerStats = await loadStats(ctx, scope, {
    sinceMs: filterOptions.sinceMs,
    provider: selectedProvider,
    label: providerLabel,
  });
  ctx.ui.notify(formatCostReport(providerStats, {
    sinceMs: filterOptions.sinceMs,
    provider: selectedProvider,
    label: providerLabel,
  }), "info");
}

export default function registerCostExtension(pi: ExtensionAPI) {
  pi.registerCommand("cost", {
    description: "Show token usage and cost across sessions (or current session) by provider and model",
    getArgumentCompletions(prefix) {
      const trimmed = prefix.trimStart();
      if (trimmed.includes(" ")) return null;
      const matches = fuzzyFilter(COST_SUBCOMMANDS, trimmed, (item) => `${item.label} ${item.description}`);
      return matches.length
        ? matches.map((item) => ({ value: item.value, label: item.label, description: item.description }))
        : null;
    },
    handler: async (args, ctx) => {
      let parsed = parseCostArgs(args);

      if (!parsed.explicit && ctx.hasUI) {
        const chosen = await fuzzySelect(ctx, {
          title: "Cost",
          items: COST_SUBCOMMANDS,
          placeholder: "Filter subcommands...",
        });
        if (!chosen) return;
        parsed = parseCostArgs(chosen);
      }

      if (parsed.scope === "help") {
        ctx.ui.notify(formatCostUsageHelp(), "info");
        return;
      }

      if (parsed.scope === "error") {
        ctx.ui.notify(parsed.error ?? "Invalid /cost arguments. Run /cost help for usage.", "error");
        return;
      }

      if (parsed.pickProvider) {
        if (!ctx.hasUI) {
          ctx.ui.notify("Interactive provider picker requires a terminal UI. Pass a provider name: /cost <provider>.", "warning");
          return;
        }
        await pickAndShowProvider(ctx, parsed.scope, {
          sinceMs: parsed.sinceMs,
          label: parsed.label,
        });
        return;
      }

      const filterOptions = {
        sinceMs: parsed.sinceMs,
        provider: parsed.provider,
        label: parsed.label,
      };

      const stats = await loadStats(ctx, parsed.scope, filterOptions);
      ctx.ui.notify(formatCostReport(stats, filterOptions), "info");
    },
  });
}
