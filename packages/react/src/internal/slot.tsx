import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";

function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") return ref(value);
  if (ref) ref.current = value;
}

/** Composes React 19 refs, including callback cleanup functions. */
export function composeRefs<T>(...refs: (Ref<T> | undefined)[]): Ref<T> {
  return (node) => {
    const cleanups = refs.map((ref) => setRef(ref, node));
    return () =>
      refs.forEach((ref, index) => {
        const cleanup = cleanups[index];
        if (typeof cleanup === "function") cleanup();
        else setRef(ref, null);
      });
  };
}

/** Child styles win; child handlers run first and may cancel primitive handlers. */
export function slotElement(
  children: ReactNode,
  inputProps: object,
  ref: Ref<HTMLElement>,
) {
  const props = inputProps as Record<string, unknown>;
  const child = Children.only(children);
  if (!isValidElement(child) || child.type === Fragment) {
    throw new Error(
      "asChild requires one element that accepts props and a ref",
    );
  }
  const childProps = child.props as Record<string, any>;
  const merged: Record<string, any> = { ...props, ...childProps };
  for (const name of Object.keys(props)) {
    if (
      /^on[A-Z]/.test(name) &&
      typeof props[name] === "function" &&
      typeof childProps[name] === "function"
    ) {
      merged[name] = (...args: any[]) => {
        childProps[name](...args);
        if (!args[0]?.defaultPrevented) (props[name] as Function)(...args);
      };
    }
  }
  if (props.className || childProps.className) {
    merged.className = [props.className, childProps.className]
      .filter(Boolean)
      .join(" ");
  }
  if (props.style || childProps.style)
    merged.style = { ...(props.style as object), ...childProps.style };
  merged.ref = childProps.ref ? composeRefs(ref, childProps.ref) : ref;
  return cloneElement(child as ReactElement<any>, merged);
}
