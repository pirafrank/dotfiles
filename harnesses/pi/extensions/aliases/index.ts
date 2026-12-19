import { readFileSync } from "node:fs";
import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { aliasInvocation, parseAliases, wrapAliasSubmit } from "./aliases.mjs";

type AliasedEditor = { onSubmit?: (text: string) => void };

export default function registerAliases(pi: ExtensionAPI) {
  const aliases = parseAliases(JSON.parse(readFileSync(new URL("./aliases.json", import.meta.url), "utf8")));

  // Latest alias-wrapped editor, so registered alias commands can forward through
  // the same submit path the interactive editor uses. Built-in commands only run
  // there, so programmatic invocations must re-enter it.
  let editor: AliasedEditor | undefined;

  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    const previousFactory = ctx.ui.getEditorComponent();
    ctx.ui.setEditorComponent((tui, theme, keybindings) => {
      const base = previousFactory
        ? previousFactory(tui, theme, keybindings)
        : new CustomEditor(tui, theme, keybindings);
      const wrapped = wrapAliasSubmit(base, aliases);
      editor = wrapped;
      return wrapped;
    });
  });

  // Register each alias so it is listed among Pi's `/` commands. Typed input is
  // still rewritten by the editor wrapper above before dispatch; the handler only
  // covers invocations that skip the editor (e.g. RPC prompts).
  for (const [alias, command] of aliases) {
    pi.registerCommand(alias, {
      description: `Alias for /${command}`,
      handler: async (args, ctx) => {
        const submit = editor?.onSubmit;
        if (!submit) {
          ctx.ui.notify(`Alias /${alias} requires the interactive editor; use /${command} instead`, "warning");
          return;
        }
        submit(aliasInvocation(command, args));
      },
    });
  }
}
