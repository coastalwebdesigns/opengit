import { createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { TextareaRenderable, TextAttributes } from "@opentui/core"
import { useTheme } from "@context/theme"
import { useKeyboard } from "@opentui/solid"
import { useKeybind } from "@context/keybind"
import { Spinner } from "@components/spinner"
import { useApplication } from "@context/application"
import { useWorkspace } from "@context/workspace"
import { Opencode } from "@lib/opencode"
import { Git } from "@lib/git"
import { useToast } from "@context/toast"
import { DIALOG_INSET, DialogBody, DialogFooter } from "@ui/dialog"

interface CommitDialogProps {
  onConfirm: () => void
}

const PROMPT = `Write the commit message for the staged diff as one line: type(scope): summary

First work out what someone using this software, or calling this code, would notice: what was wrong or missing before, and what happens now. Test names and comments in the diff often say it outright. The summary states that, not how the code was edited.

Summary
- Start with an imperative verb, then the specific behavior, then the condition it applies under if there is one (when, while, after, on).
- Name the real thing: the setting, command, screen, platform or error, in the words the product uses. Someone who has never read this code must understand it, so leave out internal names unless callers use them.
- If the summary would fit a different diff equally well, it is too vague. "improve error handling", "update config" and "handle edge cases" always are.
- When there are several changes, describe the one that matters most. Leave out supporting tests, docs and renames.
- State only what the diff shows. Do not guess at motives or results.
- Aim for under 72 characters. Go up to 90 only to keep a detail that makes it specific.

Type
- fix: existing behavior was wrong. feat: something new is possible. refactor: behavior is unchanged. Also perf, docs, test, build, ci, chore.

Scope
- One lowercase word for the area that changed. Use one of the existing scopes when any fits. Otherwise name the feature or screen, not a package that holds most of the code, such as cli, app or src.

Examples
- vague: fix: handle session move
  good: fix(core): keep session automations in sync when a session moves
- vague: feat: update timeout logic
  good: feat(core): cap execute foreground timeout at 10 minutes`

export default function CommitDialog({ onConfirm }: CommitDialogProps) {
  const app = useApplication()
  const workspace = useWorkspace()
  const theme = useTheme().theme
  const keybind = useKeybind()
  const toast = useToast()

  let input: TextareaRenderable
  let disposed = false
  let controller: AbortController | undefined

  const files = createMemo(() => workspace.files.filter((file) => Git.isFileStaged(file.status)))
  const [commitMessage, setCommitMessage] = createSignal<string>("")
  const [generatingMessage, setGeneratingMessage] = createSignal(false)
  const [loading, setLoading] = createSignal(false)

  async function submit() {
    if (loading() || generatingMessage()) return
    if (files().length === 0) return
    if (commitMessage().trim() === "") return

    setLoading(true)
    const ok = await workspace.commit(commitMessage())
    setLoading(false)
    if (!ok) return

    onConfirm()
  }

  async function generateWithAi() {
    if (generatingMessage() || loading()) return
    if (files().length === 0) return
    const model = app.config.aiModel
    if (!model) return

    setGeneratingMessage(true)
    controller = new AbortController()
    if (input && !input.isDestroyed) {
      input.focusable = false
      input.blur()
    }

    try {
      const [diff, scopes] = await Promise.all([Git.getDiffStaged(), Git.getScopes()])
      if (disposed) return

      const prompt = [
        PROMPT,
        ...(scopes.length > 0 ? [`Existing scopes: ${scopes.join(", ")}`] : []),
        `<diff>\n${diff}\n</diff>`,
        "Reply with the commit message line only.",
      ].join("\n\n")
      const res = await Opencode.prompt(prompt, model, controller.signal)
      if (disposed) return

      const message = res.trim().split("\n")[0]
      if (message && input && !input.isDestroyed) {
        input.setText(message)
        input.cursorOffset = message.length
        setCommitMessage(message)
      }
    } catch (error) {
      // Closing the dialog aborts generation; that is not a failure.
      if (disposed) return
      console.error("Failed to generate commit message", {
        model: `${model.providerID}/${model.modelID}`,
        error,
        cause: error instanceof Error ? error.cause : undefined,
      })
      toast.show({ message: Opencode.message(error), variant: "error" })
    } finally {
      setGeneratingMessage(false)
      setTimeout(() => {
        if (!input || input.isDestroyed) return
        input.focusable = true
        input.focus()
      }, 0)
    }
  }

  onMount(() => {
    // Startup checks can race an OpenCode service restart; retry so AI is not hidden all session.
    if (!app.config.aiEnabled) void app.refreshAi()
  })

  onCleanup(() => {
    disposed = true
    controller?.abort()
  })

  useKeyboard((key) => {
    if (
      files().length > 0 &&
      !generatingMessage() &&
      !loading() &&
      app.config.aiEnabled &&
      keybind.match("trigger_generic_action", key)
    ) {
      generateWithAi()
      return
    }

    if (key.name === "return" && !key.shift) {
      key.preventDefault()
      key.stopPropagation()
      submit()
    }
  })

  return (
    <DialogBody>
      <box
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        gap={1}
        paddingLeft={DIALOG_INSET}
        paddingRight={DIALOG_INSET}
        marginBottom={1}
      >
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          Commit files
        </text>
        <text fg={theme.textMuted}>esc</text>
      </box>
      <box paddingLeft={DIALOG_INSET} paddingRight={DIALOG_INSET} marginBottom={1} flexDirection="column" gap={1}>
        <Show when={files().length === 0}>
          <text fg={theme.textMuted}>No files to be committed</text>
        </Show>
        <Show when={files().length > 0}>
          <textarea
            focused={!generatingMessage()}
            placeholder="commit message..."
            textColor={generatingMessage() ? theme.textMuted : theme.text}
            focusedTextColor={generatingMessage() ? theme.textMuted : theme.text}
            showCursor={!generatingMessage()}
            minHeight={1}
            maxHeight={6}
            onContentChange={() => {
              if (generatingMessage()) return
              const value = input.plainText
              setCommitMessage(value)
            }}
            ref={(r: TextareaRenderable) => {
              input = r
              setTimeout(() => {
                if (!input) return
                if (input.isDestroyed) return
                input.focus()
                input.cursorColor = theme.text
              }, 0)
            }}
            cursorColor={theme.primary}
            focusedBackgroundColor={theme.backgroundPanel}
          />
          <Show when={app.config.aiEnabled}>
            <box flexDirection="row" gap={1}>
              <Show
                when={generatingMessage()}
                fallback={<text fg={theme.text}>{keybind.print("trigger_generic_action")}</text>}
              >
                <Spinner />
              </Show>
              <text fg={theme.textMuted}>
                {generatingMessage() ? "generating message with ai" : "generate message with ai"}
              </text>
            </box>
          </Show>
        </Show>
      </box>
      <DialogFooter>
        <Show when={files().length > 0}>
          <box width="100%" flexDirection="row" alignItems="center" gap={1}>
            <box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
              <Show when={app.config.aiEnabled && app.config.aiModel}>
                <text fg={theme.textMuted} wrapMode="none">
                  {`${app.config.aiModel?.providerID}/${app.config.aiModel?.modelID}`}
                </text>
              </Show>
            </box>
            <box flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
              <Show when={loading()}>
                <Spinner />
              </Show>
              <text fg={generatingMessage() || loading() ? theme.textMuted : theme.text}>enter</text>
              <text fg={theme.textMuted}>confirm</text>
            </box>
          </box>
        </Show>
      </DialogFooter>
    </DialogBody>
  )
}
