import {
  Component,
  lazy,
  Suspense,
  useState,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react"
import { useText } from "./api"

// React.lazy keeps rejected imports. Cache only successful loads across retries.
export function lazyPanel<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  fallback: ReactNode,
) {
  let loaded: ComponentType<P> | undefined
  return function LazyPanel(props: P) {
    const [View] = useState(
      () =>
        loaded ??
        lazy(async () => {
          const module = await load()
          loaded = module.default
          return module
        }),
    )
    return (
      <Suspense fallback={fallback}>
        <View {...props} />
      </Suspense>
    )
  }
}

function PanelError({ retry }: { retry: () => void }) {
  const t = useText()
  return (
    <div className="center" role="alert">
      {t("Couldn’t open this view.", "无法打开此页面。")}
      <button onClick={retry}>{t("Retry", "重试")}</button>
    </div>
  )
}

// Keep navigation, playback and unsaved edits outside a failed panel.
export class RecordingPanel extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Recording panel failed", error, info.componentStack)
  }

  render() {
    return this.state.failed ? (
      <PanelError retry={() => this.setState({ failed: false })} />
    ) : (
      this.props.children
    )
  }
}
