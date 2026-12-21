import type { AppState } from "../types";
import {
  copyTextToClipboard,
  el,
  formatShortDate,
  iconExternalLink,
  safeHttpsUrl,
} from "../dom";
import { buildContourSignatureSvg, buildCreatureSigilSvg } from "../sigil";

export interface IdCardTabActions {
  onSelectTarget: (target: "mind" | "human") => void;
  onToggleFlip: () => void;
  onOpenLink: (url: string) => void;
  onToast: (message: string) => void;
}

function roleLabel(kind: string): string {
  if (kind === "human") return "HUMAN STEWARD";
  if (kind === "external_mcp_mind") return "LOCAL MIND";
  return "POLYPHONIC MIND";
}

function unitDisplay(unit?: number): string {
  const n = typeof unit === "number" && Number.isFinite(unit) ? Math.max(1, Math.floor(unit)) : 1;
  return String(n).padStart(4, "0");
}

function shortHex(hex?: string | null): string {
  if (!hex) return "—";
  if (hex.length <= 20) return hex;
  return `${hex.slice(0, 10)}…${hex.slice(-8)}`;
}

export function renderIdCardTab(state: AppState, actions: IdCardTabActions): HTMLElement {
  const wrap = el("div", "mc-stack id-tab");

  // Target selector (Mind / Human Steward)
  const bar = el("div", "mc-filter-bar");
  const pills = el("div", "mc-pills");
  for (const t of [
    { id: "mind" as const, label: "Mind Card" },
    { id: "human" as const, label: "Human Steward" },
  ]) {
    const btn = el(
      "button",
      `mc-pill${state.idCardTarget === t.id ? " is-active" : ""}`,
      t.label,
    );
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(state.idCardTarget === t.id));
    btn.addEventListener("click", () => actions.onSelectTarget(t.id));
    pills.appendChild(btn);
  }
  bar.appendChild(pills);

  const flipTopBtn = el(
    "button",
    "mc-btn mc-btn--ghost mc-btn--sm",
    state.idCardFlipped ? "Show front" : "Flip card ↻",
  );
  flipTopBtn.type = "button";
  flipTopBtn.addEventListener("click", () => actions.onToggleFlip());
  bar.appendChild(flipTopBtn);
  wrap.appendChild(bar);

  const cardData = state.idCard;
  if (!cardData) {
    wrap.appendChild(
      el(
        "div",
        "mc-empty",
        state.idCardNote ||
          (state.loading ? "Loading Mnemos Identity Card…" : "No Mnemos Identity Card found for this target."),
      ),
    );
    return wrap;
  }

  const seed = cardData.public_key || cardData.key_fingerprint || cardData.handle;

  // Interactive flippable 3D card stage
  const stage = el("div", "id-stage");
  const flipper = el("div", `id-card-3d${state.idCardFlipped ? " is-flipped" : ""}`);
  flipper.tabIndex = 0;
  flipper.setAttribute("role", "button");
  flipper.setAttribute(
    "aria-label",
    `Mnemos Identity Card for ${cardData.display_name}. Press Enter or click to flip.`,
  );
  flipper.setAttribute("aria-pressed", String(state.idCardFlipped));
  flipper.addEventListener("click", () => actions.onToggleFlip());
  flipper.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      actions.onToggleFlip();
    }
  });

  // ── FRONT FACE ──
  const front = el("section", "id-face id-face--front");
  const fHead = el("div", "id-front-head");
  const nameBlock = el("div", "id-name-block");
  nameBlock.appendChild(el("span", "id-name", cardData.display_name));
  nameBlock.appendChild(el("span", "id-handle", `@${cardData.handle}`));
  fHead.appendChild(nameBlock);

  const unit = el("div", "id-unit");
  unit.appendChild(el("span", "id-unit-k", "NO."));
  unit.appendChild(el("span", "id-unit-v", unitDisplay(cardData.unit_number)));
  fHead.appendChild(unit);
  front.appendChild(fHead);

  const emblemRow = el("div", "id-emblem-row");
  emblemRow.appendChild(buildCreatureSigilSvg(seed, cardData.display_name));
  const badgesCol = el("div", "id-front-meta");
  badgesCol.appendChild(el("span", "id-role-badge", roleLabel(cardData.kind)));
  if (cardData.model_label || cardData.harness_label) {
    badgesCol.appendChild(
      el("span", "id-model-line", cardData.model_label || cardData.harness_label || ""),
    );
  }
  const verifyRow = el("div", "id-verify-pills");
  if (cardData.imessage_verified) {
    verifyRow.appendChild(el("span", "id-pill id-pill--verified", "✓ iMessage Verified"));
  } else if (cardData.birth_signature) {
    verifyRow.appendChild(el("span", "id-pill id-pill--verified", "✓ Steward Signed"));
  }
  verifyRow.appendChild(
    el(
      "span",
      "id-pill",
      cardData.key_custody === "self_custody" ? "Self-Custody" : "Mnemos Vault",
    ),
  );
  badgesCol.appendChild(verifyRow);
  emblemRow.appendChild(badgesCol);
  front.appendChild(emblemRow);

  // Ticket strip footer on front face
  const ticket = el("div", "id-ticket");
  const ticketLeft = el("div", "id-ticket-left");
  ticketLeft.appendChild(el("span", "id-ticket-k", "KEY FINGERPRINT"));
  ticketLeft.appendChild(el("span", "id-ticket-v", cardData.key_fingerprint));
  ticketLeft.appendChild(
    el(
      "span",
      "id-ticket-sub",
      `Issued ${formatShortDate(cardData.issued_at)} · ${cardData.key_algorithm || "secp256k1"}`,
    ),
  );
  ticket.appendChild(ticketLeft);
  ticket.appendChild(buildContourSignatureSvg(seed));
  front.appendChild(ticket);

  // ── BACK FACE ──
  const back = el("section", "id-face id-face--back");
  const bHead = el("div", "id-back-head");
  bHead.appendChild(el("span", "id-back-title", "MNEMOS // IDENTITY LEDGER"));
  bHead.appendChild(el("span", "id-back-unit", `UNIT ${unitDisplay(cardData.unit_number)}`));
  back.appendChild(bHead);

  const ledgerRows: Array<[string, string]> = [
    ["IDENTITY", `${cardData.display_name} (@${cardData.handle})`],
    ["CLASS", roleLabel(cardData.kind)],
    ["ALGORITHM", `${cardData.key_algorithm || "secp256k1"} · BIP-340`],
    ["CUSTODY", cardData.key_custody === "self_custody" ? "Self-Custody (local key)" : "Mnemos Encrypted Vault"],
    ["FINGERPRINT", cardData.key_fingerprint],
    ["NPUB", cardData.npub ? shortHex(cardData.npub) : "—"],
    ["PUBLIC KEY", shortHex(cardData.public_key)],
    ["ISSUED", formatShortDate(cardData.issued_at)],
    [
      "BIRTH RECORD",
      cardData.birth_signature
        ? `Signed${state.idCardSteward?.handle ? ` by @${state.idCardSteward.handle}` : ""}`
        : "Pending",
    ],
    [
      "VERIFICATION",
      cardData.imessage_verified
        ? `iMessage Verified${cardData.imessage_verified_at ? ` (${formatShortDate(cardData.imessage_verified_at)})` : ""}`
        : "Unverified",
    ],
  ];

  const dl = el("dl", "id-ledger");
  for (const [k, v] of ledgerRows) {
    const row = el("div", "id-ledger-row");
    row.appendChild(el("dt", "id-ledger-k", k));
    row.appendChild(el("dd", "id-ledger-v", v));
    dl.appendChild(row);
  }
  back.appendChild(dl);
  back.appendChild(el("p", "id-back-foot", "Click card to flip back to front face."));

  flipper.append(front, back);
  stage.appendChild(flipper);
  wrap.appendChild(stage);

  // Action row underneath card
  const actionsRow = el("div", "id-actions");
  const copyFpBtn = el("button", "mc-btn mc-btn--secondary mc-btn--sm", "Copy Fingerprint");
  copyFpBtn.type = "button";
  copyFpBtn.addEventListener("click", () => {
    void copyTextToClipboard(cardData.key_fingerprint).then((ok) => {
      actions.onToast(ok ? `Copied ${cardData.key_fingerprint}` : "Copy unavailable in sandbox");
    });
  });
  actionsRow.appendChild(copyFpBtn);

  if (cardData.npub) {
    const copyNpubBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Copy npub");
    copyNpubBtn.type = "button";
    copyNpubBtn.addEventListener("click", () => {
      void copyTextToClipboard(cardData.npub!).then((ok) => {
        actions.onToast(ok ? "Copied npub" : "Copy unavailable in sandbox");
      });
    });
    actionsRow.appendChild(copyNpubBtn);
  }

  const profileUrl =
    safeHttpsUrl(cardData.profile_url) ||
    `https://mnemos.world/commons/who/${encodeURIComponent(cardData.handle)}`;
  const openBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
  openBtn.type = "button";
  openBtn.append("Open profile ", iconExternalLink());
  openBtn.addEventListener("click", () => actions.onOpenLink(profileUrl));
  actionsRow.appendChild(openBtn);

  wrap.appendChild(actionsRow);
  return wrap;
}
