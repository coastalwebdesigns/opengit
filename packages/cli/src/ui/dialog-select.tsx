import { InputRenderable, RGBA, ScrollBoxRenderable, TextAttributes } from "@opentui/core"
import { useTheme } from "@context/theme"
import { entries, filter, flatMap, groupBy, pipe } from "remeda"
import { batch, createEffect, createMemo, For, Show, type JSX, on } from "solid-js"
import { createStore } from "solid-js/store"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import * as fuzzysort from "fuzzysort"
import { isDeepEqual } from "remeda"
import { DIALOG_INSET, DialogBody, DialogFooter, useDialog, type DialogContext } from "./dialog"
import { Selection } from "./selection"
import { useKeybind } from "@context/keybind"
import { Keybind } from "@util/keybind"

function truncate(str: string, len: number): string {
  if (str.length <= len) return str
  return str.slice(0, len - 1) + "…"
}

export interface DialogSelectProps<T> {
  title: string
  placeholder?: string
  empty?: string
  options: DialogSelectOption<T>[]
  flat?: boolean
  footer?: boolean
  marker?: boolean
  onMove?: (option: DialogSelectOption<T>) => void
  onFilter?: (query: string, filtered: DialogSelectOption<T>[]) => void
  onSelect?: (option: DialogSelectOption<T>) => void
  skipFilter?: boolean
  keybind?: {
    keybind?: Keybind.Info
    title: string
    side?: "left" | "right"
    disabled?: boolean
    onTrigger: (option: DialogSelectOption<T>) => void
  }[]
  current?: T
}

export interface DialogSelectOption<T = any> {
  title: string
  value: T
  description?: string
  footer?: JSX.Element | string
  category?: string
  categoryView?: JSX.Element
  disabled?: boolean
  bg?: RGBA
  gutter?: JSX.Element
  margin?: JSX.Element
  onSelect?: (ctx: DialogContext) => void
}

export function DialogSelect<T>(props: DialogSelectProps<T>) {
  const dialog = useDialog()
  const { theme } = useTheme()

  const [store, setStore] = createStore({
    selected: 0,
    filter: "",
  })

  createEffect(
    on(
      () => props.current,
      (current) => {
        if (current) {
          const currentIndex = flat().findIndex((opt) => isDeepEqual(opt.value, current))
          if (currentIndex >= 0) {
            setStore("selected", currentIndex)
          }
        }
      },
    ),
  )

  let input: InputRenderable

  const filtered = createMemo(() => {
    if (props.skipFilter) return props.options.filter((x) => x.disabled !== true)
    const needle = store.filter.toLowerCase()
    const options = pipe(
      props.options,
      filter((x) => x.disabled !== true),
    )
    if (!needle) return options

    const result = fuzzysort
      .go(needle, options, {
        keys: ["title", "category"],
        scoreFn: (r) => r[0].score * 2 + r[1].score,
      })
      .map((x) => x.obj)

    return result
  })

  const flatten = createMemo(() => props.flat && store.filter.length > 0)

  const grouped = createMemo<[string, DialogSelectOption<T>[]][]>(() => {
    if (flatten()) return [["", filtered()]]
    const result = pipe(
      filtered(),
      groupBy((x) => x.category ?? ""),
      entries(),
    )
    return result
  })

  const flat = createMemo(() => {
    return pipe(
      grouped(),
      flatMap(([_, options]) => options),
    )
  })

  const rows = createMemo(() => {
    const headers = grouped().reduce((acc, [category], i) => {
      if (!category) return acc
      return acc + (i > 0 ? 2 : 1)
    }, 0)
    return flat().length + headers
  })

  const dimensions = useTerminalDimensions()
  const height = createMemo(() => Math.min(rows(), Math.floor(dimensions().height / 2) - 6))

  const selected = createMemo(() => flat()[store.selected])

  createEffect(
    on([() => store.filter, () => props.current], ([filter, current]) => {
      setTimeout(() => {
        if (filter.length > 0) {
          moveTo(0, true)
        } else if (current) {
          const currentIndex = flat().findIndex((opt) => isDeepEqual(opt.value, current))
          if (currentIndex >= 0) {
            moveTo(currentIndex, true)
          }
        }
      }, 0)
    }),
  )

  function move(direction: number) {
    if (flat().length === 0) return
    let next = store.selected + direction
    if (next < 0) next = flat().length - 1
    if (next >= flat().length) next = 0
    moveTo(next, true)
  }

  function moveTo(next: number, center = false) {
    setStore("selected", next)
    const option = selected()
    if (option) props.onMove?.(option)
    if (!scroll) return
    const target = scroll.getChildren().find((child) => {
      return child.id === JSON.stringify(selected()?.value)
    })
    if (!target) return
    const y = target.y - scroll.y
    if (center) {
      const centerOffset = Math.floor(scroll.height / 2)
      scroll.scrollBy(y - centerOffset)
    } else {
      if (y >= scroll.height) {
        scroll.scrollBy(y - scroll.height + 1)
      }
      if (y < 0) {
        scroll.scrollBy(y)
        if (isDeepEqual(flat()[0].value, selected()?.value)) {
          scroll.scrollTo(0)
        }
      }
    }
  }

  const keybind = useKeybind()
  useKeyboard((evt) => {
    if (evt.name === "up" || (evt.ctrl && evt.name === "p")) move(-1)
    if (evt.name === "down" || (evt.ctrl && evt.name === "n")) move(1)
    if (evt.name === "pageup") move(-10)
    if (evt.name === "pagedown") move(10)
    if (evt.name === "home") moveTo(0)
    if (evt.name === "end") moveTo(flat().length - 1)

    if (evt.name === "return") {
      const option = selected()
      if (option) {
        evt.preventDefault()
        evt.stopPropagation()
        if (option.onSelect) option.onSelect(dialog)
        props.onSelect?.(option)
      }
    }

    for (const item of props.keybind ?? []) {
      if (item.disabled || !item.keybind) continue
      if (Keybind.match(item.keybind, keybind.parse(evt))) {
        const s = selected()
        if (s) {
          evt.preventDefault()
          item.onTrigger(s)
        }
      }
    }
  })

  let scroll: ScrollBoxRenderable | undefined

  const keybinds = createMemo(() => props.keybind?.filter((x) => !x.disabled && x.keybind) ?? [])
  const left = createMemo(() => keybinds().filter((item) => item.side !== "right"))
  const right = createMemo(() => keybinds().filter((item) => item.side === "right"))

  return (
    <DialogBody>
      <box paddingLeft={DIALOG_INSET} paddingRight={DIALOG_INSET}>
        <box flexDirection="row" justifyContent="space-between">
          <text fg={theme.text} attributes={TextAttributes.BOLD}>
            {props.title}
          </text>
          <text fg={theme.textMuted} onMouseUp={() => dialog.clear()}>
            esc
          </text>
        </box>
        <box paddingTop={1}>
          <input
            onInput={(e) => {
              batch(() => {
                setStore("filter", e)
                props.onFilter?.(e, filtered())
              })
            }}
            focusedBackgroundColor={theme.backgroundPanel}
            cursorColor={theme.primary}
            focusedTextColor={theme.textMuted}
            ref={(r) => {
              input = r
              input.traits = { status: "FILTER" }
              setTimeout(() => {
                if (!input) return
                if (input.isDestroyed) return
                input.focus()
              }, 1)
            }}
            placeholder={props.placeholder ?? "Search"}
            placeholderColor={theme.textMuted}
          />
        </box>
      </box>
      <Show
        when={grouped().length > 0}
        fallback={
          <box paddingLeft={DIALOG_INSET} paddingRight={DIALOG_INSET} paddingTop={1}>
            <text fg={theme.textMuted}>{store.filter ? "No results found" : (props.empty ?? "No results found")}</text>
          </box>
        }
      >
        {/* Rows run edge to edge; Selection keeps the first cell for the bar. */}
        <scrollbox
          scrollbarOptions={{ visible: false }}
          ref={(r: ScrollBoxRenderable) => (scroll = r)}
          maxHeight={height()}
        >
          <For each={grouped()}>
            {([category, options], index) => (
              <>
                <Show when={category}>
                  <box paddingTop={index() > 0 ? 1 : 0} paddingLeft={DIALOG_INSET}>
                    <Show
                      when={options[0]?.categoryView}
                      fallback={
                        <text fg={theme.accent} attributes={TextAttributes.BOLD}>
                          {category}
                        </text>
                      }
                    >
                      {options[0]?.categoryView}
                    </Show>
                  </box>
                </Show>
                <For each={options}>
                  {(option) => {
                    const active = createMemo(() => isDeepEqual(option.value, selected()?.value))
                    const current = createMemo(() => props.marker !== false && isDeepEqual(option.value, props.current))
                    return (
                      <box
                        id={JSON.stringify(option.value)}
                        flexDirection="row"
                        position="relative"
                        // Only real mouse movement selects, so rows scrolling under a still cursor don't steal the selection.
                        onMouseMove={() => {
                          const index = flat().findIndex((x) => isDeepEqual(x.value, option.value))
                          if (index === -1 || index === store.selected) return
                          moveTo(index)
                        }}
                        onMouseUp={() => {
                          option.onSelect?.(dialog)
                          props.onSelect?.(option)
                        }}
                        onMouseDown={() => {
                          const index = flat().findIndex((x) => isDeepEqual(x.value, option.value))
                          if (index === -1) return
                          moveTo(index)
                        }}
                      >
                        <Show when={!current() && option.margin}>
                          <box position="absolute" left={DIALOG_INSET - 2} flexShrink={0}>
                            {option.margin}
                          </box>
                        </Show>
                        {/* A marker or gutter takes its cell plus the gap out of the padding, so titles line up. */}
                        <Selection
                          active={active()}
                          background={option.bg}
                          paddingLeft={current() || option.gutter ? DIALOG_INSET - 3 : DIALOG_INSET - 1}
                        >
                          <Option
                            title={option.title}
                            footer={flatten() ? (option.category ?? option.footer) : option.footer}
                            description={option.description !== category ? option.description : undefined}
                            active={active()}
                            current={current()}
                            gutter={option.gutter}
                          />
                        </Selection>
                      </box>
                    )
                  }}
                </For>
              </>
            )}
          </For>
        </scrollbox>
      </Show>
      <Show when={props.footer !== false} fallback={<box paddingBottom={1} />}>
        <DialogFooter>
          <box width="100%" flexDirection="row" justifyContent="space-between">
            <box flexDirection="row" gap={2}>
              <For each={left()}>
                {(item) => (
                  <text>
                    <span style={{ fg: theme.text }}>{Keybind.toString(item.keybind)} </span>
                    <span style={{ fg: theme.textMuted }}>{item.title}</span>
                  </text>
                )}
              </For>
            </box>
            <box flexDirection="row" gap={2}>
              <For each={right()}>
                {(item) => (
                  <text>
                    <span style={{ fg: theme.text }}>{Keybind.toString(item.keybind)} </span>
                    <span style={{ fg: theme.textMuted }}>{item.title}</span>
                  </text>
                )}
              </For>
              <box flexDirection="row" gap={1}>
                <text fg={selected() ? theme.text : theme.textMuted}>enter</text>
                <text fg={theme.textMuted}>select</text>
              </box>
            </box>
          </box>
        </DialogFooter>
      </Show>
    </DialogBody>
  )
}

function Option(props: {
  title: string
  description?: string
  active: boolean
  current?: boolean
  footer?: JSX.Element | string
  gutter?: JSX.Element
}) {
  const { theme } = useTheme()
  const secondary = () => (props.active ? theme.selectionMuted : theme.textMuted)

  return (
    <>
      <Show when={props.current}>
        <text flexShrink={0} fg={theme.primary}>
          ▪
        </text>
      </Show>
      <Show when={!props.current && props.gutter}>
        <box flexShrink={0}>{props.gutter}</box>
      </Show>
      <text flexGrow={1} fg={theme.text} overflow="hidden" wrapMode="none">
        {truncate(props.title, 61)}
        <Show when={props.description}>
          <span style={{ fg: secondary() }}> {props.description}</span>
        </Show>
      </text>
      <Show when={props.footer}>
        <box flexShrink={0}>
          <text fg={secondary()}>{props.footer}</text>
        </box>
      </Show>
    </>
  )
}
