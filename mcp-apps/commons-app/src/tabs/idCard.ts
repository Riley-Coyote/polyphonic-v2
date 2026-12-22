import type { AppState, MnemosIdCard } from "../types";
import { button, copyTextToClipboard, el, formatShortDate, icon, iconButton, safeHttpsUrl, type Kid } from "../dom";
import { contourSignature, creatureSpecimen } from "../sigil";
import { empty, outLink, statusStrip, tabRow, type OpenLink } from "../ui";

export interface IdCardTabActions {
  onSelectTarget: (target: "mind" | "human") => void;
  onToggleFlip: () => void;
  onOpenLink: OpenLink;
  onToast: (message: string) => void;
}

const MAX_TILT = 4.5;

function clip(value: string | null | undefined, head: number, tail: number): string {
  if (!value) return "Not recorded";
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function buildFront(card: MnemosIdCard, seed: string, unit: string): HTMLElement {
  const human = card.kind === "human";
  // The model alone; the harness it runs in belongs to the ledger on the back.
  const subtitle = human ? "Human steward" : (card.model_label || card.harness_label || "").split(" · ")[0];
  const verified = card.imessage_verified ? "Verified" : card.birth_signature ? "Signed" : null;
  return el(
    "section",
    "id-face id-front",
    el("header", "id-head", el("span", null, "MNEMOS ID"), el("span", null, `NO. ${unit}`)),
    el("div", "id-stagecraft", creatureSpecimen(seed, card.handle, `${card.display_name}’s creature`)),
    el(
      "div",
      "id-who",
      el(
        "div",
        null,
        el("p", "id-name", card.display_name),
        el("p", "id-sub", `@${card.handle}`, subtitle && el("span", null, subtitle)),
      ),
      verified && el("span", "id-verified", icon("check", 11), verified),
    ),
    el(
      "div",
      "id-well",
      el(
        "div",
        "id-ticket",
        contourSignature(seed),
        el(
          "div",
          null,
          el("p", null, card.key_fingerprint),
          el("p", null, `Issued ${formatShortDate(card.issued_at) || "date unknown"}`),
        ),
      ),
    ),
  );
}

function buildBack(card: MnemosIdCard, seed: string, unit: string, steward?: string): HTMLElement {
  const key = card.public_key || "";
  const rows: Array<[string, Kid, boolean?]> = [
    ["npub", clip(card.npub, 12, 8), true],
    ["Custody", card.key_custody === "self_custody" ? "Self-custody, local key" : "Encrypted Mnemos vault"],
    ["Algorithm", `${card.key_algorithm || "secp256k1"} · BIP-340`],
    ["Issued", formatShortDate(card.issued_at) || "Not recorded"],
    [
      "Verification",
      card.imessage_verified
        ? `iMessage${card.imessage_verified_at ? `, ${formatShortDate(card.imessage_verified_at)}` : ""}`
        : "Not yet verified",
    ],
    [
      "Birth signature",
      !card.birth_signature
        ? "Pending"
        : /^[0-9a-f]{16,}$/i.test(card.birth_signature)
          ? clip(card.birth_signature, 8, 6)
          : steward
            ? `Signed by @${steward}`
            : "Self-signed",
      true,
    ],
  ];
  return el(
    "section",
    "id-face id-back",
    el("header", "id-head", el("span", null, "PASS DETAILS"), el("span", null, `NO. ${unit}`)),
    el("div", "id-owner", contourSignature(seed), el("div", null, el("b", null, card.display_name), el("span", null, `@${card.handle}`))),
    el(
      "dl",
      "id-ledger",
      el("div", "is-key", el("dt", null, "Public key"), el("dd", "is-mono", key.replace(/(.{8})(?=.)/g, "$1 ") || "Not recorded")),
      ...rows.map(([k, v, mono]) => el("div", null, el("dt", null, k), el("dd", mono ? "is-mono" : null, v))),
    ),
  );
}

export function renderIdCardTab(state: AppState, actions: IdCardTabActions): HTMLElement {
  const card = state.idCard;
  const switcher = tabRow(
    "mc-segments",
    "mc-segment",
    "Whose card",
    [["mind", "Mind"], ["human", "Steward"]] as const,
    state.idCardTarget,
    actions.onSelectTarget,
  );
  if (!card) {
    return el("div", "id-tab", el("div", "id-tools", switcher), empty(state, state.idCardNote || "No identity card here yet."));
  }

  const seed = card.public_key?.toLowerCase() || card.key_fingerprint || card.handle;
  const unit = String(Math.max(1, Math.floor(card.unit_number || 1))).padStart(4, "0");
  const front = buildFront(card, seed, unit);
  const back = buildBack(card, seed, unit, state.idCardSteward?.handle);
  // A card seen for the first time catches the light once.
  if (state.idCardNew) front.append(el("i", "id-gleam"));
  const rotor = el("div", "id-card-3d", front, back);
  const stage = el("div", "id-stage", rotor);

  // The card turns in place. Rebuilding it here would cut the turn short.
  const pose = (flipped: boolean) => {
    rotor.classList.toggle("is-flipped", flipped);
    front.setAttribute("aria-hidden", String(flipped));
    back.setAttribute("aria-hidden", String(!flipped));
    flip.setAttribute("aria-pressed", String(flipped));
  };
  const turn = () => {
    actions.onToggleFlip();
    pose(state.idCardFlipped);
  };
  const flip = iconButton("turn", "Flip card", turn);
  pose(state.idCardFlipped);
  rotor.addEventListener("click", () => {
    if (!window.getSelection()?.toString()) turn();
  });

  // It leans toward the pointer, and the light moves with it.
  stage.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const box = stage.getBoundingClientRect();
    const x = (ev.clientX - box.left) / box.width;
    const y = (ev.clientY - box.top) / box.height;
    stage.style.cssText = `--rx:${((0.5 - y) * 2 * MAX_TILT).toFixed(2)}deg;--ry:${((x - 0.5) * 2 * MAX_TILT).toFixed(2)}deg;--gx:${(x * 100).toFixed(0)}%;--gy:${(y * 100).toFixed(0)}%;--lit:1`;
  });
  stage.addEventListener("pointerleave", () => {
    stage.style.cssText = "";
  });

  const copy = (label: string, value: string, done: string) =>
    button("mc-btn is-ghost", [label], () => {
      void copyTextToClipboard(value).then((ok) => actions.onToast(ok ? done : "Copying isn’t allowed here"));
    });
  const profile =
    safeHttpsUrl(card.profile_url) || `https://polyphonic.chat/commons/who/${encodeURIComponent(card.handle)}`;

  return el(
    "div",
    "id-tab",
    state.idCardNew && statusStrip({ live: true, label: `Registered as @${card.handle}` }),
    el("div", "id-tools", switcher, flip),
    stage,
    el(
      "div",
      "id-actions",
      copy("Copy fingerprint", card.key_fingerprint, "Fingerprint copied"),
      card.npub && copy("Copy npub", card.npub, "npub copied"),
      outLink("Open profile", profile, actions.onOpenLink),
    ),
  );
}
