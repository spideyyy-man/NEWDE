import { type RefObject, useLayoutEffect, useRef } from "react";

const GLIDE = { duration: 480, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

const motionAllowed = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Moves each `data-glide` element inside the root from where it last was to where it is now, also
 * when it changed parent. Offsets are used instead of rects because they ignore running animations.
 */
export function useGlide(root: RefObject<HTMLElement | null>) {
  const places = useRef<ReadonlyMap<string, { readonly x: number; readonly y: number }>>(new Map());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- compares the browser's layout before and after a render.
  useLayoutEffect(() => {
    const next = new Map<string, { x: number; y: number }>();
    for (const element of root.current?.querySelectorAll<HTMLElement>("[data-glide]") ?? []) {
      const key = element.dataset.glide!;
      const place = { x: element.offsetLeft, y: element.offsetTop };
      next.set(key, place);
      const before = places.current.get(key);
      if (!before || (before.x === place.x && before.y === place.y) || !motionAllowed()) continue;
      // It is already on the page, so it must not also play the arrival of a new element.
      element.style.animation = "none";
      element.animate(
        [
          { translate: `${before.x - place.x}px ${before.y - place.y}px`, zIndex: 1 },
          { translate: "0 0", zIndex: 1 },
        ],
        GLIDE,
      );
    }
    places.current = next;
  });
}

/** Fades the main area in when another chat takes its place, since the chat view itself is reused. */
export function useChatFade(chatKey: string | null) {
  const shown = useRef(chatKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts a browser animation once the other chat is drawn.
  useLayoutEffect(() => {
    if (shown.current === chatKey) return;
    const switched = shown.current !== null && chatKey !== null;
    shown.current = chatKey;
    if (!switched || !motionAllowed()) return;
    document
      .querySelector("[data-slot=sidebar-inset]")
      ?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
  }, [chatKey]);
}

let markTop: number | null = null;

/** Ref for the current-page mark: a new one slides from where the last one was. */
export function glideMark(mark: HTMLElement | null) {
  if (mark === null) return;
  const { top } = mark.getBoundingClientRect();
  if (markTop !== null && markTop !== top && motionAllowed()) {
    mark.animate([{ translate: `0 ${markTop - top}px` }, { translate: "0 0" }], GLIDE);
  }
  return () => {
    markTop = mark.getBoundingClientRect().top;
  };
}
