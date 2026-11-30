// "Fetch recent scores" dialog: bookmarklet install, copy-and-paste of the raw API page, export file
import { $, esc, ITL } from "./util.js";
import { S } from "./state.js";
import { bookmarkletHref } from "./live.js";

const TOUCH = matchMedia("(hover: none) and (pointer: coarse)").matches;
const UA = navigator.userAgent;
const PLATFORM =
  /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1)
    ? "ios"
    : /Android/.test(UA)
      ? /Firefox/.test(UA)
        ? "android-firefox"
        : "android"
      : "desktop";
const BM_NAME = "itlgains";
// touch platforms: sub-steps after the copy button, then the step that runs the bookmark
const STEPS = {
  ios: {
    create: [
      "Bookmark this page (Share, then Add Bookmark).",
      "Open Bookmarks, tap Edit, tap the new bookmark and replace its address with the copied code.",
    ],
    run: `On <a href="${ITL}/" target="_blank" rel="noopener">itl2026.groovestats.com</a>, open Bookmarks and tap it.`,
  },
  android: {
    create: [
      `Bookmark this page (menu, then the star), then edit the bookmark: name it <code>${BM_NAME}</code> and replace its URL with the copied code.`,
    ],
    run: `On <a href="${ITL}/" target="_blank" rel="noopener">itl2026.groovestats.com</a>, type <code>${BM_NAME}</code> in the address bar and tap the bookmark in the suggestions. Opening it from the bookmarks list does not run it.`,
  },
};

// onEntrant(json) applies a pasted entrant response and resolves with a short summary or throws; returns the dialog's open()
export function liveDialog(onEntrant) {
  const dlg = $("liveDlg");
  dlg.classList.toggle("touch", TOUCH);
  // backdrop clicks target the dialog itself; both press and release must be outside its box, so a text selection dragged out does not close it
  const outside = ev => {
    const r = dlg.getBoundingClientRect();
    return ev.target === dlg && (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom);
  };
  let downOutside = false;
  dlg.addEventListener("pointerdown", ev => (downOutside = outside(ev)));
  dlg.addEventListener("click", ev => {
    if (downOutside && outside(ev)) dlg.close();
  });
  const steps = TOUCH && STEPS[PLATFORM];
  if (steps) {
    $("bmCreate").insertAdjacentHTML("beforeend", steps.create.map(s => `<li>${s}</li>`).join(""));
    $("bmRun").innerHTML = steps.run;
  }
  $("bmSteps").hidden = PLATFORM === "android-firefox";
  $("bmUnsupported").hidden = PLATFORM !== "android-firefox";

  const href = bookmarkletHref(location.origin + location.pathname);
  $("bm").href = href;
  $("bm").onclick = ev => {
    ev.preventDefault();
    $("bmMsg").textContent = "Drag the button to your bookmarks bar instead of clicking it here.";
  };
  $("bmCopy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(href);
      $("bmMsg").textContent = "Copied.";
    } catch {
      $("bmMsg").textContent = "Copying was blocked; long-press the button above and copy the link instead.";
    }
  };

  const msg = (text, kind = "") => {
    $("pasteMsg").className = "paste-msg " + kind;
    $("pasteMsg").innerHTML = text;
  };
  const use = async text => {
    text = text.trim();
    if (!text) return;
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return msg(
        "That isn't the ITL page's text. Select everything on the page (it starts with <code>{</code>) and copy again.",
        "err",
      );
    }
    if (json?.success === false)
      return msg(
        `ITL answered: ${esc(json.message || json.responseCode)}${json.responseCode === "LoginRequiredError" ? " Log in on itl2026.groovestats.com in that tab, reload the page and copy again." : ""}`,
        "err",
      );
    try {
      msg(`✓ ${esc(await onEntrant(json))}`, "ok");
    } catch (e) {
      msg(`Could not use this: ${esc(e.message)}.`, "err");
    }
  };
  $("pasteBox").addEventListener("input", ev => {
    const t = ev.target.value;
    ev.target.value = "";
    use(t);
  });
  // navigator.clipboard is missing on plain-http pages other than localhost
  $("pasteBtn").onclick = async () => {
    $("pasteBtn").classList.remove("ready");
    try {
      await use(await navigator.clipboard.readText());
    } catch {
      msg(
        `${window.isSecureContext ? "Reading the clipboard was blocked" : "This page can't read the clipboard (not HTTPS)"}; long-press the box and choose Paste.`,
        "err",
      );
      $("pasteBox").focus();
    }
  };
  $("apiOpen").onclick = () => {
    leftForItl = true;
  };
  let leftForItl = false;
  // back from the ITL tab: point at the Paste button
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !dlg.open || !leftForItl) return;
    leftForItl = false;
    $("pasteBtn").classList.add("ready");
    $("pasteBtn").focus();
  });

  return function open() {
    const id = S.cur?.id;
    if (id) {
      $("apiOpen").href = `${ITL}/api/entrant/${id}`;
      $("apiOpen").textContent = `Open ${S.cur.name}'s scores on ITL`;
      $("apiNote").textContent = "";
    } else {
      $("apiOpen").removeAttribute("href");
      $("apiOpen").textContent = "Open scores on ITL";
      $("apiNote").textContent = "Pick an entrant first.";
    }
    $("apiOpen").setAttribute("aria-disabled", String(!id));
    msg("");
    dlg.showModal();
  };
}
