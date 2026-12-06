import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}
interface State {
  failed: boolean
}

/**
 * The 3D view needs WebGL. Without it the whole page must not disappear: a
 * learner on a locked-down or old machine still gets the editor and the Tag
 * panel, plus a plain explanation of what is missing.
 */
export class SceneBoundary extends Component<Props, State> {
  override state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('3D view failed to start:', error, info.componentStack)
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="scene-fallback">
          <h2>3D view unavailable</h2>
          <p>This browser could not start WebGL, so the Cell cannot be drawn. The editor and the Tag panel still work.</p>
        </div>
      )
    }
    return this.props.children
  }
}
