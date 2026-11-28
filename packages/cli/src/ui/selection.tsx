import { RGBA } from "@opentui/core"
import type { ParentProps } from "solid-js"
import { useTheme } from "@context/theme"
import { DIALOG_INSET } from "./dialog"

/**
 * A list row: a 1-cell gutter that shows the selection bar, then the content on the selection background.
 * The default padding puts content at DIALOG_INSET from the edge. A custom `background` colors the bar too.
 */
export function Selection(
  props: ParentProps<{ active: boolean; background?: RGBA; paddingLeft?: number; paddingRight?: number }>,
) {
  const theme = useTheme().theme
  return (
    <box flexDirection="row" width="100%" minWidth={0}>
      <text width={1} flexShrink={0} fg={props.background ?? theme.selectionBar}>
        {props.active ? "┃" : " "}
      </text>
      <box
        flexDirection="row"
        flexGrow={1}
        minWidth={0}
        paddingLeft={props.paddingLeft ?? DIALOG_INSET - 1}
        paddingRight={props.paddingRight ?? DIALOG_INSET}
        gap={1}
        backgroundColor={props.active ? (props.background ?? theme.selectionBackground) : RGBA.fromInts(0, 0, 0, 0)}
      >
        {props.children}
      </box>
    </box>
  )
}
