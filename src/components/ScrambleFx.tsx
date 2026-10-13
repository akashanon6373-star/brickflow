"use client";

import { useEffect } from "react";

/** Buttons, menu links and anything marked data-scramble get the effect. */
const TARGETS = ".btn, header nav a, nav[aria-label='Chapters'] a, [data-scramble]";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DURATION_MS = 520;
const FRAME_MS = 38;

/**
 * Hover effect: the label briefly turns into random letters, then settles back into the real text from left to right.
 * It works by event delegation, so no button needs to opt in.
 */
export function ScrambleFx() {
  useEffect(() => {
    // Only for devices that really hover, and never for people who asked for less motion.
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const running = new WeakSet<Element>();

    const scramble = (element: Element) => {
      if (running.has(element)) return;
      const nodes: { node: Text; original: string; written: string }[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        if (/[a-z]/i.test(text.data)) nodes.push({ node: text, original: text.data, written: text.data });
      }
      if (nodes.length === 0) return;
      running.add(element);

      const total = nodes.reduce((sum, entry) => sum + entry.original.length, 0);
      const started = performance.now();
      let last = 0;

      const step = (now: number) => {
        const progress = Math.min(1, (now - started) / DURATION_MS);
        if (now - last >= FRAME_MS || progress === 1) {
          last = now;
          let offset = 0;
          for (const entry of nodes) {
            // If something else (such as a re-render) changed the text, leave that node alone from now on.
            if (entry.node.data !== entry.written) {
              offset += entry.original.length;
              continue;
            }
            let next = "";
            for (let i = 0; i < entry.original.length; i++) {
              const char = entry.original[i];
              const settled = (offset + i) / total < progress;
              next += settled || !/[a-z]/i.test(char) ? char : LETTERS[Math.floor(Math.random() * LETTERS.length)];
            }
            offset += entry.original.length;
            entry.node.data = entry.written = next;
          }
        }
        if (progress < 1) requestAnimationFrame(step);
        else running.delete(element);
      };
      requestAnimationFrame(step);
    };

    const onOver = (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest?.(TARGETS);
      if (!target) return;
      // Ignore moves between children of the same control.
      const from = event.relatedTarget as Node | null;
      if (from && target.contains(from)) return;
      scramble(target);
    };

    document.addEventListener("mouseover", onOver);
    return () => document.removeEventListener("mouseover", onOver);
  }, []);

  return null;
}
