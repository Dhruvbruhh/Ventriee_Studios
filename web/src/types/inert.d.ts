// KokonutUI components use the `inert` HTML attribute (React 19 ships it;
// React 18 types don't). Declare it so they typecheck.
import 'react'

declare module 'react' {
  interface HTMLAttributes<T> {
    inert?: boolean
  }
}
