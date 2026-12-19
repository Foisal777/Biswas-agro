"use client";

import { useEffect } from "react";
import { translateBnToEn } from "@/lib/i18n-dict-bn-en";

const BN_CHAR_RE = /[\u0980-\u09FF]/;
const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "CODE",
  "PRE",
  "TEXTAREA",
]);
const TRANSLATED_ATTRS = ["placeholder", "aria-label", "title", "alt"] as const;

function shouldSkipElement(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur.hasAttribute("data-no-translate")) return true;
    if (
      cur.classList &&
      (cur.classList.contains("loc-bn") || cur.classList.contains("loc-en"))
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Lazy-mounted DOM translation bridge active ONLY when `locale === "en"`.
 *
 * - Translates every visible Bangla text node and safe attribute (`placeholder`,
 *   `aria-label`, `title`, `alt`) across every route, modal, drawer, toast, and
 *   dynamic Supabase row (including hero slides, FAQs, descriptions, badges,
 *   combo items, farm sources, blog posts, account/checkout/seller/admin pages).
 * - Saves exact originals in WeakMaps and restores them cleanly on unmount
 *   (when the user switches back to Bangla).
 * - Never touches editable input `.value`, `<script>`, `<style>`, `.loc-bn`,
 *   `.loc-en`, or `[data-no-translate]` (language switcher buttons stay readable).
 */
export function EnglishBridge() {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const origText = new WeakMap<Text, string>();
    const origAttrs = new WeakMap<Element, Map<string, string>>();
    const touchedText = new Set<Text>();
    const touchedAttrs = new Set<Element>();
    const origTitle = document.title;

    let mutating = false;

    const applyTextNode = (node: Text) => {
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent)) return;
      const val = node.nodeValue;
      if (!val || !BN_CHAR_RE.test(val)) return;

      const translated = translateBnToEn(val);
      if (translated === val) return;

      if (!origText.has(node)) {
        origText.set(node, val);
        touchedText.add(node);
      }
      mutating = true;
      try {
        node.nodeValue = translated;
      } finally {
        mutating = false;
      }
    };

    const applyAttributes = (el: Element) => {
      if (shouldSkipElement(el)) return;
      for (const attr of TRANSLATED_ATTRS) {
        const val = el.getAttribute(attr);
        if (!val || !BN_CHAR_RE.test(val)) continue;
        const translated = translateBnToEn(val);
        if (translated === val) continue;

        let map = origAttrs.get(el);
        if (!map) {
          map = new Map<string, string>();
          origAttrs.set(el, map);
          touchedAttrs.add(el);
        }
        if (!map.has(attr)) {
          map.set(attr, val);
        }
        mutating = true;
        try {
          el.setAttribute(attr, translated);
        } finally {
          mutating = false;
        }
      }
    };

    const walkSubtree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        applyTextNode(root as Text);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) {
        return;
      }
      if (root.nodeType === Node.ELEMENT_NODE) {
        const el = root as Element;
        if (shouldSkipElement(el)) return;
        applyAttributes(el);
      }
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
      );
      let current: Node | null = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.TEXT_NODE) {
          applyTextNode(current as Text);
        } else if (current.nodeType === Node.ELEMENT_NODE) {
          applyAttributes(current as Element);
        }
        current = walker.nextNode();
      }
    };

    // Translate initial document & title
    const translateTitle = () => {
      if (BN_CHAR_RE.test(document.title)) {
        const next = translateBnToEn(document.title);
        if (next !== document.title) {
          document.title = next;
        }
      }
    };
    translateTitle();
    walkSubtree(document.body);

    const observer = new MutationObserver((mutations) => {
      if (mutating) return;
      for (const m of mutations) {
        if (m.type === "characterData" && m.target.nodeType === Node.TEXT_NODE) {
          const node = m.target as Text;
          if (BN_CHAR_RE.test(node.nodeValue ?? "")) {
            origText.delete(node);
            applyTextNode(node);
          }
        } else if (m.type === "attributes" && m.target.nodeType === Node.ELEMENT_NODE) {
          const el = m.target as Element;
          const attr = m.attributeName;
          if (attr && (TRANSLATED_ATTRS as readonly string[]).includes(attr)) {
            const val = el.getAttribute(attr);
            if (val && BN_CHAR_RE.test(val)) {
              const map = origAttrs.get(el);
              if (map) map.delete(attr);
              applyAttributes(el);
            }
          }
        } else if (m.type === "childList") {
          for (const added of m.addedNodes) {
            walkSubtree(added);
          }
        }
      }
      translateTitle();
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRS],
    });

    const titleEl = document.querySelector("title");
    const headObserver = titleEl ? new MutationObserver(translateTitle) : null;
    if (headObserver && titleEl) {
      headObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
    }

    return () => {
      observer.disconnect();
      headObserver?.disconnect();
      mutating = true;
      try {
        touchedText.forEach((node) => {
          const prev = origText.get(node);
          if (prev !== undefined) node.nodeValue = prev;
        });
        touchedAttrs.forEach((el) => {
          const map = origAttrs.get(el);
          if (!map) return;
          map.forEach((prev, attr) => {
            el.setAttribute(attr, prev);
          });
        });
        if (document.title !== origTitle) {
          document.title = origTitle;
        }
      } finally {
        mutating = false;
      }
    };
  }, []);

  return null;
}
