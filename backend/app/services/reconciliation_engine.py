"""Deterministic Payment Intent Firewall transaction reconciliation rules.

Strictly separated from probabilistic AI inference. Uses exact integer-paise
arithmetic (via Decimal) to prevent floating-point discrepancies, never treats
absence of detected discrepancies as proof of guaranteed safety, and owns the
canonical SAFE / CAUTION / HOLD payment verdict.
"""

import re
import unicodedata
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from app.schemas.trust import (
    AssessmentState,
    ExtractedFinancialIntent,
    IntendedAction,
    IntendedDirection,
    MismatchItem,
    ProposedFlowType,
    VerdictLabel,
)

_UPI_ID_REGEX = re.compile(r"^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$")
_COMMON_PERSONAL_HANDLES = {"okaxis", "okicici", "oksbi", "okhdfcbank", "ybl", "ibl", "axl", "apl"}

# Word-boundary institutional terms (no short ambiguous tokens like bare 'ed').
_INSTITUTIONAL_PHRASES = (
    "paytm",
    "support",
    "helpdesk",
    "customer care",
    "care",
    "bank",
    "rbi",
    "npci",
    "sebi",
    "trai",
    "bescom",
    "electricity",
    "refund",
    "customs",
    "kyc",
    "courier",
    "amazon",
    "flipkart",
    "police",
    "inspector",
    "cbi",
    "enforcement directorate",
    "cyber cell",
    "cybercrime",
    "income tax",
    "court",
    "government",
    "gov",
    "official",
    "officer",
)
_AUTHORITY_CLAIM_RE = re.compile(
    r"\b(?:police|inspector|cbi|enforcement directorate|cyber cell|cybercrime|court|magistrate|judge|"
    r"customs|rbi|sebi|trai|npci|income tax|government|ministry|official|officer|narcotics|"
    r"bank|paytm|support|helpdesk|customer care)\b",
    re.IGNORECASE,
)
_COERCIVE_THREAT_RE = re.compile(
    r"\b(?:digital arrest|arrest|arrested|warrant|money laundering|legal action|jail|fir|police case|"
    r"account (?:will be |is )?(?:frozen|freeze|blocked|suspended)|freeze your account|"
    r"blocked tonight|suspended tonight|suspend your|power disconnection|electricity cut)\b",
    re.IGNORECASE,
)
_DIGITAL_ARREST_RE = re.compile(
    r"\b(?:digital arrest|cyber arrest|virtual arrest|skype arrest|video call arrest)\b",
    re.IGNORECASE,
)
_VERIFICATION_TRANSFER_RE = re.compile(
    r"\b(?:verification (?:transfer|payment|fee|account|deposit|charge)|safe account|"
    r"clearance (?:fee|transfer|payment)|transfer (?:funds|money) to verify|"
    r"send .*? to verify|deposit .*? to verify|security account)\b",
    re.IGNORECASE,
)
_INVESTMENT_PROMISE_RE = re.compile(
    r"\b(?:(?:guaranteed|assured|risk[- ]?free|zero[- ]?risk|no[- ]?risk|sure[- ]?shot|"
    r"fixed\s+(?:daily|weekly|monthly|hourly)|instant|quick)\s+"
    r"(?:returns?|profits?|income|earnings?|gains?|roi|payouts?)"
    r"|(?:double|triple|multiply|\d+x)\s+(?:your\s+)?(?:money|funds?|amount|investment|capital)"
    r"|(?:unlock|release|withdraw|claim)\s+(?:your\s+)?(?:profits?|returns?|earnings?|winnings?|trading\s+(?:balance|funds?))"
    r"|(?:withdrawal|release|unlock|clearance|vip\s+(?:upgrade|membership|tier)|processing|tax)\s+"
    r"(?:fee|charge|deposit)\b[^.!?;]{0,40}\b(?:profits?|returns?|trading|withdraw(?:al)?|earnings?|crypto|investment)"
    r"|(?:profits?|returns?|trading|earnings?|withdrawal)\b[^.!?;]{0,40}\b"
    r"(?:unlock|release|withdrawal|tax|processing|upgrade)\s+(?:fee|charge|deposit)"
    r"|vip\s+trading|trading\s+group|investment\s+group|stock\s+tips\s+group|"
    r"crypto\s+(?:trading|signal|mining)\s+group|forex\s+(?:trading|signal)\s+group|"
    r"telegram\s+(?:trading|investment|tips)|whatsapp\s+(?:trading|investment|tips)|"
    r"investment\s+mentor|prepaid\s+task|merchant\s+task|task\s+scam|"
    r"\d{1,3}\s*%\s*(?:daily|weekly|monthly|hourly|guaranteed|assured|fixed|instant)?\s*"
    r"(?:returns?|profits?|gains?|roi|payouts?))\b",
    re.IGNORECASE,
)
_ACTIVE_PAYMENT_DEMAND_RE = re.compile(
    r"\b(?:transfer|send|pay|deposit|remit|approve|bhejo|bhejna|bhej do|pay karo|inr|rs\.?)\b|₹",
    re.IGNORECASE,
)
_SECRECY_OR_CALL_PRESSURE_RE = re.compile(
    r"\b(?:don'?t tell anyone|do not tell anyone|keep (?:this |it )?secret|tell nobody|"
    r"kisi ko mat batana|stay on (?:the )?call|do not disconnect|don'?t disconnect|"
    r"anydesk|teamviewer|rustdesk|quicksupport|screen share|screenshare|screen sharing|screensharing)\b",
    re.IGNORECASE,
)
_EDUCATIONAL_CONTEXT_RE = re.compile(
    r"\b(?:read(?:ing)? (?:an? )?article|explaining how|explained how|educational|scam awareness|"
    r"how .* scams? work|for learning|example of|news about|documentary about)\b",
    re.IGNORECASE,
)
_BANK_POLICY_NEGATION_RE = re.compile(
    r"\b(?:never ask(?:s|ed)?|will never ask|does not ask|do not ask|would never ask)\b",
    re.IGNORECASE,
)
_DIRECT_DEMAND_IN_EDUCATIONAL_RE = re.compile(
    r"\b(?:demanding|is demanding|asked me to|told me to|caller said|must pay|send immediately|"
    r"transfer immediately|pay now|approve now|avoid arrest)\b",
    re.IGNORECASE,
)

_HIGH_CONFIDENCE_MANIPULATION_KEYWORDS = (
    "anydesk",
    "teamviewer",
    "rustdesk",
    "quicksupport",
    "screen share",
    "screenshare",
    "screen sharing",
    "screensharing",
    "otp",
    "mpin",
    "blocked",
    "suspend",
    "lottery",
)
_CREDENTIAL_DISCLOSURE_RE = re.compile(
    r"\b(?:tell|share|send|give|forward|reveal|read out|dictate|message|bata(?:o|na)?|bhej(?:o|na)?)\b"
    r"[^.!?;]{0,30}\b(?:upi\s*pin|atm\s*pin|mpin|pin|otp|cvv|cvc|password|passcode)\b",
    re.IGNORECASE,
)
_PAY_TO_RECEIVE_PIN_RE = re.compile(
    r"(?:\b(?:enter|type|input|put|approve|dal(?:o|na)?|daal(?:o|na)?)\b[^.!?;]{0,30}"
    r"\b(?:upi\s*pin|mpin|pin)\b[^.!?;]{0,36}"
    r"\b(?:to receive|receive|refund|cashback|credit|prize|reward|get money|paise pane)\b)"
    r"|(?:\b(?:receive|refund|cashback|credit|prize|reward)\b[^.!?;]{0,36}"
    r"\b(?:upi\s*pin|mpin|pin)\b)",
    re.IGNORECASE,
)
_CONTEXTUAL_CAUTION_KEYWORDS = (
    "urgent",
    "urgently",
    "immediately",
    "cashback",
)
_CORE_ROLE_WORDS = frozenset(
    {
        "buyer",
        "seller",
        "customer",
        "friend",
        "merchant",
        "agent",
        "vendor",
        "client",
        "person",
        "recipient",
        "sender",
        "receiver",
        "someone",
        "unknown",
        "user",
        "counterparty",
        "advisor",
    }
)
_GENERIC_ROLE_TOKENS = _CORE_ROLE_WORDS | frozenset(
    {
        "online",
        "marketplace",
        "classifieds",
        "delivery",
        "investment",
        "platform",
        "unfamiliar",
        "random",
        "stranger",
        "shop",
        "store",
        "website",
        "app",
        "buying",
        "selling",
        "from",
        "for",
        "the",
        "and",
        "my",
        "an",
        "on",
        "in",
        "of",
        "who",
        "is",
        "laptop",
        "phone",
        "bike",
        "cycle",
        "sofa",
        "table",
        "item",
        "product",
        "order",
        "sale",
        "payment",
    }
)
_LOCAL_NEGATION_TOKENS = frozenset(
    {
        "no",
        "not",
        "never",
        "without",
        "dont",
        "don't",
        "doesnt",
        "doesn't",
        "won't",
        "wont",
        "cannot",
        "neither",
        "nor",
        "nahi",
        "nahin",
        "mat",
    }
)
_CLAUSE_BOUNDARY_RE = re.compile(r"[,;:.!?|\n]+|\b(?:but|however|instead|just|sirf|lekin|par)\b", re.IGNORECASE)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?;।])\s+|\n+")

SAFETY_DISCLAIMER = (
    "Simulation & deterministic check only — no real money moves. "
    "No discrepancy detected does not mean a payment is verified or safe, and matching details "
    "do not prove that a recipient or investment is genuine — SAFE only means no material issue "
    "was identified in available checks, not guaranteed safety or verified beneficiary ownership. "
    "Confirm recipients independently before approving any payment."
)


@dataclass(frozen=True)
class ReconciliationOutcome:
    """Deterministic reconciliation output."""

    mismatch_detected: bool
    mismatches: list[MismatchItem]
    overall_verdict: str
    assessment_state: AssessmentState
    safety_disclaimer: str
    verdict_label: VerdictLabel | None = None


def to_verdict_label(assessment_state: str | None) -> VerdictLabel | None:
    """Canonical mapping from internal assessment_state to user-facing SAFE / CAUTION / HOLD."""
    if assessment_state == "significant_discrepancy":
        return "HOLD"
    if assessment_state in {"verification_recommended", "insufficient_information"}:
        return "CAUTION"
    if assessment_state == "no_discrepancy_detected":
        return "SAFE"
    return None


def to_paise(amount: float | Decimal | None) -> int | None:
    """Convert INR amount into exact integer minor units (paise) using Decimal rounding."""
    if amount is None:
        return None
    dec = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int(dec * 100)


def format_paise_inr(paise: int) -> str:
    """Format integer paise cleanly as INR string without float artifacts."""
    whole, frac = divmod(abs(paise), 100)
    sign = "-" if paise < 0 else ""
    return f"{sign}INR {whole:,}.{frac:02d}"


_HONORIFIC_TOKENS = frozenset({"mr", "mrs", "ms", "miss", "dr", "shri", "smt", "prof"})
_UPI_HANDLE_RE = re.compile(r"^[a-z0-9._-]{2,}@[a-z0-9.-]{2,}$")


def _normalize_tokens(value: str | None) -> set[str]:
    if not value:
        return set()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", value.lower())
    return {tok for tok in cleaned.split() if len(tok) >= 2}


def _normalize_name_tokens(value: str | None) -> list[str]:
    """Extract ordered alphanumeric name tokens preserving single-letter initials."""
    if not value:
        return []
    cleaned = re.sub(r"[^a-z0-9\s]", " ", value.lower())
    return [tok for tok in cleaned.split() if tok and tok not in _HONORIFIC_TOKENS]


def _normalize_upi_handle(value: str | None) -> str | None:
    if not value:
        return None
    candidate = value.strip().lower()
    if _UPI_HANDLE_RE.match(candidate):
        return candidate
    return None


def _tokens_match(a: str, b: str) -> bool:
    if a == b:
        return True
    if len(a) == 1 and len(b) >= 2 and b.startswith(a):
        return True
    if len(b) == 1 and len(a) >= 2 and a.startswith(b):
        return True
    return False


def _match_name_tokens(
    intended: list[str],
    proposed: list[str],
) -> tuple[list[str], list[str], list[tuple[str, str]]]:
    """Greedily align exact tokens first, then single-letter initials, returning unmatched lists."""
    used_i: set[int] = set()
    used_p: set[int] = set()
    pairs: list[tuple[str, str]] = []

    # Pass 1: exact token matches (order-independent)
    for i, ti in enumerate(intended):
        for j, tp in enumerate(proposed):
            if j in used_p:
                continue
            if ti == tp:
                used_i.add(i)
                used_p.add(j)
                pairs.append((ti, tp))
                break

    # Pass 2: single-letter initial matches (e.g. "r" <-> "rahul")
    for i, ti in enumerate(intended):
        if i in used_i:
            continue
        for j, tp in enumerate(proposed):
            if j in used_p:
                continue
            if _tokens_match(ti, tp):
                used_i.add(i)
                used_p.add(j)
                pairs.append((ti, tp))
                break

    unmatched_i = [intended[i] for i in range(len(intended)) if i not in used_i]
    unmatched_p = [proposed[j] for j in range(len(proposed)) if j not in used_p]
    return unmatched_i, unmatched_p, pairs


def _is_generic_role_label(intended_recipient: str | None) -> bool:
    """Return True for role-only or platform-qualified generic descriptions lacking a person's name."""
    if not intended_recipient:
        return False
    raw_tokens = [tok.lower() for tok in re.findall(r"[a-zA-Z0-9]+", intended_recipient) if len(tok) >= 2]
    if not raw_tokens:
        return False
    if set(raw_tokens).issubset(_GENERIC_ROLE_TOKENS):
        return True
    # Handle platform-qualified generic labels such as "<Platform> buyer" or "<Platform> Marketplace seller"
    # WITHOUT stripping a genuine person name placed after the role (e.g. "OLX buyer Rahul Sharma").
    last_tok = raw_tokens[-1]
    if last_tok in _CORE_ROLE_WORDS and len(raw_tokens) <= 4:
        # Must not contain two distinct non-generic name-like words before the role.
        non_generic_prefix = [tok for tok in raw_tokens[:-1] if tok not in _GENERIC_ROLE_TOKENS]
        if len(non_generic_prefix) <= 1:
            return True
    return False


def _has_institutional_phrase(value: str | None) -> bool:
    if not value:
        return False
    lowered = value.lower()
    return any(re.search(rf"\b{re.escape(phrase)}\b", lowered) for phrase in _INSTITUTIONAL_PHRASES)


def _normalize_for_grounding(value: str) -> str:
    nfkc = unicodedata.normalize("NFKC", value).casefold()
    return re.sub(r"\s+", " ", nfkc).strip()


def ground_evidence_quotes(
    quotes: list[str] | None,
    source_text: str | None,
) -> tuple[list[str], list[str]]:
    """Verify AI-extracted quotes against minimized source text using conservative normalization."""
    if not quotes:
        return [], []
    if not source_text or not source_text.strip():
        # Visual-only/missing source text cannot be programmatically verified here.
        return [], [q for q in quotes if q and q.strip()]

    norm_source = _normalize_for_grounding(source_text)
    grounded: list[str] = []
    ungrounded: list[str] = []
    for raw_q in quotes:
        cleaned = (raw_q or "").strip()
        if not cleaned:
            continue
        norm_q = _normalize_for_grounding(cleaned)
        if len(norm_q) >= 4 and norm_q in norm_source:
            grounded.append(cleaned)
        else:
            ungrounded.append(cleaned)
    return grounded, ungrounded


def _extract_active_evidence_text(text: str) -> str:
    """Exclude purely educational/bank-warning sentences without dropping active reported demands."""
    active_segments: list[str] = []
    for segment in _SENTENCE_SPLIT_RE.split(text):
        seg = segment.strip()
        if not seg:
            continue
        is_educational = bool(_EDUCATIONAL_CONTEXT_RE.search(seg))
        has_active_demand = bool(_DIRECT_DEMAND_IN_EDUCATIONAL_RE.search(seg))
        if is_educational and not has_active_demand:
            continue
        if _BANK_POLICY_NEGATION_RE.search(seg) and not has_active_demand:
            continue
        active_segments.append(seg)
    return " ".join(active_segments)


def _is_locally_negated_match(text: str, start_idx: int) -> bool:
    prefix = text[max(0, start_idx - 40) : start_idx]
    clause_tail = _CLAUSE_BOUNDARY_RE.split(prefix)[-1]
    prior_tokens = [tok.lower() for tok in re.findall(r"[a-zA-Z']+", clause_tail)][-3:]
    return any(tok in _LOCAL_NEGATION_TOKENS for tok in prior_tokens)


def _find_unnegated_keywords(text: str, keywords: tuple[str, ...]) -> list[str]:
    """Match keywords on word boundaries, skipping only locally negated occurrences in the same clause."""
    matched: list[str] = []
    for kw in keywords:
        pattern = re.compile(rf"\b{re.escape(kw)}\b", re.IGNORECASE)
        for match in pattern.finditer(text):
            if _is_locally_negated_match(text, match.start()):
                continue
            matched.append(kw)
            break
    return matched


def _has_unnegated_regex(text: str, pattern: re.Pattern[str]) -> bool:
    for match in pattern.finditer(text):
        if not _is_locally_negated_match(text, match.start()):
            return True
    return False


def reconcile_transaction(
    *,
    intended_action: IntendedAction,
    intended_direction: IntendedDirection,
    intended_amount_inr: float | None,
    intended_recipient: str | None,
    intended_upi_id: str | None = None,
    proposed_flow_type: ProposedFlowType,
    proposed_amount_inr: float | None,
    proposed_recipient_name: str | None,
    proposed_upi_id: str | None,
    proposed_note: str | None,
    extracted_intent: ExtractedFinancialIntent | None = None,
    context_notes: str | None = None,
) -> ReconciliationOutcome:
    """Evaluate deterministic payment safety invariants comparing intent vs proposed UPI flow."""
    mismatches: list[MismatchItem] = []

    outgoing_flows = {"pay_intent", "collect_request", "qr_scan", "mandate"}
    incoming_actions = {"receive_payment", "receive_refund", "receive_prize"}
    is_incoming_vs_outgoing = (
        intended_direction == "incoming" or intended_action in incoming_actions
    ) and proposed_flow_type in outgoing_flows

    # 1. Payment direction mismatch (pay-to-receive via QR/link/merchant payment request)
    if is_incoming_vs_outgoing:
        mismatches.append(
            MismatchItem(
                rule_code="DIRECTION_MISMATCH",
                category="direction_mismatch",
                severity="high",
                title="Payment direction conflict (Expecting money IN vs sending money OUT)",
                explanation=(
                    f"You expected incoming money ({intended_action.replace('_', ' ')}), "
                    f"but this payment screen or link ({proposed_flow_type.replace('_', ' ')}) sends money OUT "
                    "of your account. Receiving a legitimate refund, sale payment, or reward never requires "
                    "approving an outgoing payment QR code, payment link, or UPI PIN prompt."
                ),
            )
        )

    # 2. Unexpected outgoing payment, payment-request, or auto-debit mandate during verification/refund/KYC
    if (proposed_flow_type in outgoing_flows and intended_action in {"kyc_update", "account_verification"}) or (
        proposed_flow_type in {"collect_request", "mandate"}
        and intended_action in {"receive_payment", "receive_refund", "receive_prize"}
    ):
        mismatches.append(
            MismatchItem(
                rule_code="COLLECT_TRAP_PATTERN",
                category="direction_mismatch",
                severity="high",
                title="Pay-to-receive or verification payment request",
                explanation=(
                    "Legitimate KYC checks, account verification, and incoming refunds never require "
                    "approving an outgoing QR scan, payment link, payment request, or auto-debit mandate."
                ),
            )
        )

    # 3. Exact integer-paise amount comparison (avoids float drift)
    intended_paise = to_paise(intended_amount_inr)
    proposed_paise = to_paise(proposed_amount_inr)
    if intended_paise is not None and proposed_paise is not None:
        diff_paise = abs(intended_paise - proposed_paise)
        if diff_paise > 0:
            ratio_severe = (
                intended_paise == 0
                or proposed_paise >= intended_paise * 2
                or (diff_paise * 10 > max(intended_paise, 100))
            )
            mismatches.append(
                MismatchItem(
                    rule_code="AMOUNT_INCONSISTENCY",
                    category="amount_inconsistency",
                    severity="high" if ratio_severe else "medium",
                    title="Proposed transaction amount differs from stated intent",
                    explanation=(
                        f"Intended amount is {format_paise_inr(intended_paise)}, while the proposed "
                        f"transaction requests {format_paise_inr(proposed_paise)} "
                        f"(difference {format_paise_inr(diff_paise)})."
                    ),
                )
            )

    # 4. Recipient identity checks (conservative matching; never trust shared first names or UPI usernames)
    intended_is_generic = _is_generic_role_label(intended_recipient)
    intended_name_tokens = _normalize_name_tokens(intended_recipient)
    proposed_name_tokens = _normalize_name_tokens(proposed_recipient_name)
    upi_domain = proposed_upi_id.split("@")[1].lower() if proposed_upi_id and "@" in proposed_upi_id else ""
    effective_intended_upi = intended_upi_id or (
        extracted_intent.stated_upi_id if extracted_intent is not None else None
    )
    intended_upi_norm = _normalize_upi_handle(effective_intended_upi)
    proposed_upi_norm = _normalize_upi_handle(proposed_upi_id)

    material_recipient_mismatch = False
    recipient_flag_emitted = False

    def _emit_generic_or_ambiguous(title: str, explanation: str) -> None:
        nonlocal recipient_flag_emitted
        recipient_flag_emitted = True
        mismatches.append(
            MismatchItem(
                rule_code="GENERIC_RECIPIENT_UNVERIFIED",
                category="missing_verification",
                severity="medium",
                title=title,
                explanation=explanation,
            )
        )

    def _emit_material_mismatch(explanation: str) -> None:
        nonlocal material_recipient_mismatch, recipient_flag_emitted
        material_recipient_mismatch = True
        recipient_flag_emitted = True
        mismatches.append(
            MismatchItem(
                rule_code="RECIPIENT_MISMATCH",
                category="recipient_inconsistency",
                severity="high",
                title="Proposed recipient does not match expected counterparty",
                explanation=explanation,
            )
        )

    # 4a. Explicit UPI ID conflict check (only when both explicit handles are provided)
    if intended_upi_norm and proposed_upi_norm and intended_upi_norm != proposed_upi_norm:
        if is_incoming_vs_outgoing:
            _emit_generic_or_ambiguous(
                "Counterparty UPI identity unverified or incompatible payment roles",
                (
                    f"Expected UPI handle '{effective_intended_upi}' differs from proposed handle "
                    f"'{proposed_upi_id}', and payment directions conflict (incoming payer vs outgoing payee). "
                    "Verify independently before acting."
                ),
            )
        else:
            _emit_material_mismatch(
                f"Expected explicit UPI ID '{effective_intended_upi}' does not match proposed "
                f"UPI ID '{proposed_upi_id}'. Verify recipient identity independently before paying."
            )

    # 4b. Display-name comparison (do NOT infer verified identity from UPI usernames)
    if not recipient_flag_emitted and intended_name_tokens:
        if intended_is_generic:
            if proposed_name_tokens or proposed_upi_norm:
                _emit_generic_or_ambiguous(
                    "Counterparty identity unverified or incompatible payment roles",
                    (
                        f"Expected counterparty '{intended_recipient}' is a generic or platform-qualified "
                        "role label rather than a verified legal identity. Verify counterparty identity "
                        "independently before acting."
                    ),
                )
        elif not proposed_name_tokens:
            if proposed_upi_norm and not (intended_upi_norm and intended_upi_norm == proposed_upi_norm):
                _emit_generic_or_ambiguous(
                    "Recipient display name missing for identity check",
                    (
                        f"Intended recipient is '{intended_recipient}', but no proposed recipient display "
                        f"name was supplied (UPI handle '{proposed_upi_id}' alone does not verify identity). "
                        "Verify the recipient independently before approving."
                    ),
                )
        else:
            # Compare full normalized names first (preserves exact matches like "Grocery Shop" / "Friend Amit").
            unmatched_i, unmatched_p, matched_pairs = _match_name_tokens(
                intended_name_tokens,
                proposed_name_tokens,
            )
            # Only strip leading/embedded role words if full comparison left unmatched intended role tokens
            # (e.g. "Seller Priya Singh" vs "Priya Singh").
            intended_core = [tok for tok in intended_name_tokens if tok not in _GENERIC_ROLE_TOKENS]
            if not intended_core:
                intended_core = intended_name_tokens
            if (unmatched_i or unmatched_p) and intended_core != intended_name_tokens:
                role_ui, role_up, role_pairs = _match_name_tokens(intended_core, proposed_name_tokens)
                if not role_ui and not role_up:
                    unmatched_i, unmatched_p, matched_pairs = role_ui, role_up, role_pairs
            has_shared_token = len(matched_pairs) > 0

            # Exact or order-independent / initial-equivalent full match -> no conflict
            if not unmatched_i and not unmatched_p:
                pass
            # Merchant name prefix/descriptor match (e.g., "Third Wave Coffee" vs "Third Wave Coffee Roasters")
            elif (
                intended_action == "pay_merchant"
                and not is_incoming_vs_outgoing
                and len(intended_core) >= 2
                and not unmatched_i
                and all(len(tok) >= 2 for tok in unmatched_p)
            ):
                pass
            # Incompatible incoming-payer vs outgoing-payee roles -> CAUTION, never fabricated RECIPIENT_MISMATCH
            elif is_incoming_vs_outgoing:
                _emit_generic_or_ambiguous(
                    "Counterparty identity unverified or incompatible payment roles",
                    (
                        f"Expected incoming payer '{intended_recipient}' cannot be compared as an "
                        f"outgoing payee ('{proposed_recipient_name or 'N/A'}') due to conflicting "
                        "payment direction. Verify counterparty identity independently before acting."
                    ),
                )
            # Material conflict: zero overlap OR both sides have distinct conflicting name tokens
            # (e.g., "Rahul Sharma" vs "Rahul Verma", or "R. Sharma" vs "S. Sharma")
            elif not has_shared_token or (unmatched_i and unmatched_p):
                reason = (
                    f"Intended recipient '{intended_recipient}' shares no matching identifier tokens "
                    f"with proposed recipient '{proposed_recipient_name or 'N/A'}' "
                    f"({proposed_upi_id or 'N/A'})."
                    if not has_shared_token
                    else (
                        f"Intended recipient '{intended_recipient}' conflicts with proposed recipient "
                        f"'{proposed_recipient_name or 'N/A'}' despite a partial name overlap "
                        f"(unmatched: {', '.join(unmatched_i)} vs {', '.join(unmatched_p)})."
                    )
                )
                _emit_material_mismatch(f"{reason} Verify recipient identity independently.")
            # Partial / incomplete identity (e.g., "Rahul" vs "Rahul Verma", or "Rahul Sharma" vs "Rahul")
            else:
                _emit_generic_or_ambiguous(
                    "Recipient identity is incomplete or ambiguous",
                    (
                        f"Intended recipient '{intended_recipient}' only partially matches proposed "
                        f"recipient '{proposed_recipient_name or 'N/A'}' and cannot be treated as a "
                        "confirmed match. Verify the full identity independently before paying."
                    ),
                )

    # 5. Ambiguous financial purpose
    if intended_action == "unknown" or (
        proposed_flow_type in outgoing_flows
        and (
            not proposed_note
            or len(proposed_note.strip()) < 3
            or proposed_note.strip().lower() in {"test", "ok", "na"}
        )
    ):
        mismatches.append(
            MismatchItem(
                rule_code="AMBIGUOUS_PURPOSE",
                category="ambiguous_purpose",
                severity="medium",
                title="Ambiguous or missing financial purpose",
                explanation=(
                    "The financial purpose of this payment is unspecified or generic. Clear transaction "
                    "purpose helps prevent social-engineering misdirection."
                ),
            )
        )

    # 6. Missing verification details / malformed UPI ID / incomplete intent or unknown flow
    missing_fields: list[str] = []
    if intended_direction == "unknown":
        missing_fields.append("intended direction")
    if intended_paise is None:
        missing_fields.append("intended amount")
    if not intended_recipient or not intended_recipient.strip():
        missing_fields.append("intended recipient")

    if proposed_flow_type == "unknown":
        missing_fields.append("proposed transaction type")

    if proposed_flow_type in outgoing_flows or proposed_flow_type == "unknown":
        if not proposed_recipient_name or not proposed_recipient_name.strip():
            missing_fields.append("recipient name")
        if not proposed_upi_id or not proposed_upi_id.strip():
            missing_fields.append("UPI ID")
        elif not _UPI_ID_REGEX.match(proposed_upi_id.strip()):
            mismatches.append(
                MismatchItem(
                    rule_code="MALFORMED_UPI_HANDLE",
                    category="missing_verification",
                    severity="medium",
                    title="Unusual or malformed UPI ID format",
                    explanation=(
                        f"Provided UPI ID '{proposed_upi_id}' does not match standard handle "
                        "formatting (`name@bank`)."
                    ),
                )
            )
        if proposed_paise is None:
            missing_fields.append("proposed amount")

    if missing_fields:
        mismatches.append(
            MismatchItem(
                rule_code="MISSING_VERIFICATION_FIELDS",
                category="missing_verification",
                severity="medium",
                title="Incomplete verification details",
                explanation=(f"Missing key transaction verification fields: {', '.join(missing_fields)}."),
            )
        )

    # 7. Active evidence-based manipulation & coercion rules (educational/negated clauses excluded)
    combined_notes = f"{proposed_note or ''}\n{context_notes or ''}".strip()
    active_text = _extract_active_evidence_text(combined_notes)
    active_with_recipient = f"{active_text} {intended_recipient or ''}".strip()

    has_authority_claim = bool(_AUTHORITY_CLAIM_RE.search(active_with_recipient))
    has_coercive_threat = bool(_COERCIVE_THREAT_RE.search(active_text))
    has_digital_arrest = bool(_DIGITAL_ARREST_RE.search(active_with_recipient))
    has_verification_transfer = _has_unnegated_regex(active_text, _VERIFICATION_TRANSFER_RE)
    has_investment_promise = _has_unnegated_regex(active_text, _INVESTMENT_PROMISE_RE)
    has_active_payment_demand = bool(_ACTIVE_PAYMENT_DEMAND_RE.search(active_text))
    has_secrecy_or_call = _has_unnegated_regex(active_text, _SECRECY_OR_CALL_PRESSURE_RE)

    has_credential_disclosure = _has_unnegated_regex(active_text, _CREDENTIAL_DISCLOSURE_RE)
    has_pay_to_receive_pin = _has_unnegated_regex(active_text, _PAY_TO_RECEIVE_PIN_RE)

    high_conf_keywords = _find_unnegated_keywords(active_text, _HIGH_CONFIDENCE_MANIPULATION_KEYWORDS)
    contextual_keywords = _find_unnegated_keywords(active_text, _CONTEXTUAL_CAUTION_KEYWORDS)

    manipulation_reasons: list[str] = []
    if has_credential_disclosure:
        manipulation_reasons.append("credential/PIN disclosure demand")
    if has_pay_to_receive_pin:
        manipulation_reasons.append("pay-to-receive UPI PIN instruction")
    if has_digital_arrest:
        manipulation_reasons.append("digital arrest coercion signal")
    if has_authority_claim and has_verification_transfer:
        manipulation_reasons.append("authority claim combined with verification transfer demand")
    if has_coercive_threat and (
        has_active_payment_demand
        or has_verification_transfer
        or proposed_flow_type in outgoing_flows
        or has_authority_claim
    ):
        manipulation_reasons.append("coercive arrest/legal/account-freeze threat with active payment context")
    if has_investment_promise and (
        has_active_payment_demand
        or has_verification_transfer
        or material_recipient_mismatch
        or upi_domain in _COMMON_PERSONAL_HANDLES
        or (proposed_flow_type in outgoing_flows and intended_action in {"peer_transfer", "unknown"})
    ):
        manipulation_reasons.append(
            "guaranteed/unrealistic investment return claim paired with payment demand or unverified recipient"
        )
    if has_secrecy_or_call and (has_active_payment_demand or has_authority_claim or has_coercive_threat):
        manipulation_reasons.append("secrecy, remote-access, or stay-on-call coercion with payment pressure")
    if high_conf_keywords:
        manipulation_reasons.append(f"high-risk keywords ({', '.join(high_conf_keywords[:3])})")

    # Grounded AI signal corroboration (uncorroborated AI flags or benign quotes cannot force HOLD).
    ai_unverified_signal = False
    if extracted_intent is not None:
        ai_flags: list[str] = []
        if extracted_intent.urgency_pressure_detected:
            ai_flags.append("urgency or time pressure")
        if extracted_intent.authority_impersonation_detected:
            ai_flags.append("authority or support impersonation")
        if extracted_intent.secrecy_or_screen_share_detected:
            ai_flags.append("secrecy or remote screen-sharing request")

        if ai_flags:
            grounded_quotes: list[str] = []
            if context_notes is not None and context_notes.strip():
                grounded_quotes, _ungrounded = ground_evidence_quotes(
                    extracted_intent.supporting_evidence_quotes, context_notes
                )
            risk_grounded = any(
                _AUTHORITY_CLAIM_RE.search(q)
                or _COERCIVE_THREAT_RE.search(q)
                or _DIGITAL_ARREST_RE.search(q)
                or _VERIFICATION_TRANSFER_RE.search(q)
                or _INVESTMENT_PROMISE_RE.search(q)
                or _SECRECY_OR_CALL_PRESSURE_RE.search(q)
                or _has_unnegated_regex(q, _CREDENTIAL_DISCLOSURE_RE)
                or _has_unnegated_regex(q, _PAY_TO_RECEIVE_PIN_RE)
                or bool(_find_unnegated_keywords(q, _HIGH_CONFIDENCE_MANIPULATION_KEYWORDS))
                for q in grounded_quotes
            )
            det_corroborated = bool(
                risk_grounded
                or has_authority_claim
                or has_coercive_threat
                or has_digital_arrest
                or has_verification_transfer
                or has_investment_promise
                or has_secrecy_or_call
                or high_conf_keywords
                or has_credential_disclosure
                or has_pay_to_receive_pin
            )
            if det_corroborated and (
                len(ai_flags) >= 2
                or extracted_intent.authority_impersonation_detected
                or extracted_intent.secrecy_or_screen_share_detected
            ):
                manipulation_reasons.extend(ai_flags)
            else:
                ai_unverified_signal = True
        elif (
            extracted_intent.risk_level == "high" or extracted_intent.assessment_state == "significant_discrepancy"
        ) and not manipulation_reasons:
            ai_unverified_signal = True

    has_prior_conflict = any(
        m.category in {"direction_mismatch", "amount_inconsistency", "recipient_inconsistency"} for m in mismatches
    )

    # Heuristic institutional-vs-personal handle check (corroborated -> high; standalone -> medium caution).
    institutional_claim = _has_institutional_phrase(intended_recipient)
    if institutional_claim and upi_domain in _COMMON_PERSONAL_HANDLES:
        corroborated = bool(has_prior_conflict or manipulation_reasons)
        mismatches.append(
            MismatchItem(
                rule_code="INSTITUTION_VS_PERSONAL_VPA",
                category="recipient_inconsistency" if corroborated else "missing_verification",
                severity="high" if corroborated else "medium",
                title="Institutional claim paired with common consumer-style UPI handle",
                explanation=(
                    f"Expected counterparty '{intended_recipient}' suggests an official institution "
                    f"or authority, while UPI handle '{proposed_upi_id}' uses a common handle "
                    f"(@{upi_domain}). This is a heuristic observation — not verified bank ownership."
                ),
            )
        )

    if contextual_keywords:
        if manipulation_reasons or has_prior_conflict:
            manipulation_reasons.append(f"pressure/offer keywords ({', '.join(contextual_keywords[:3])})")
        else:
            mismatches.append(
                MismatchItem(
                    rule_code="CONTEXTUAL_CAUTION_NOTE",
                    category="missing_verification",
                    severity="medium",
                    title="Urgency or offer language requires verification",
                    explanation=(
                        f"Detected contextual wording ({', '.join(contextual_keywords[:3])}). "
                        "This alone is not proof of manipulation — confirm the request independently."
                    ),
                )
            )

    if manipulation_reasons:
        mismatches.append(
            MismatchItem(
                rule_code="MANIPULATION_PRESSURE_SIGNAL",
                category="manipulation_signal",
                severity="high",
                title="Potential social-engineering manipulation signal",
                explanation=(
                    f"Detected manipulation risk factors: {'; '.join(dict.fromkeys(manipulation_reasons))}. "
                    "Pause and verify independently before acting."
                ),
            )
        )
    elif ai_unverified_signal:
        mismatches.append(
            MismatchItem(
                rule_code="AI_RISK_UNVERIFIED",
                category="missing_verification",
                severity="medium",
                title="AI flagged potential risk without independent deterministic corroboration",
                explanation=(
                    "The AI model suggested elevated risk, but available evidence did not independently "
                    "establish a deterministic rule conflict. Verify details before approving any payment."
                ),
            )
        )

    has_high_or_conflict = any(
        m.category
        in {"direction_mismatch", "amount_inconsistency", "recipient_inconsistency", "manipulation_signal"}
        for m in mismatches
    )
    has_missing = any(m.rule_code == "MISSING_VERIFICATION_FIELDS" for m in mismatches)
    has_any_issue = len(mismatches) > 0

    if has_high_or_conflict:
        verdict = "mismatch_detected"
        assessment_state: AssessmentState = "significant_discrepancy"
    elif has_missing or intended_action == "unknown" or proposed_flow_type == "unknown":
        verdict = "caution_incomplete"
        assessment_state = "insufficient_information"
    elif has_any_issue:
        verdict = "verification_required"
        assessment_state = "verification_recommended"
    else:
        verdict = "no_rule_conflict_detected"
        assessment_state = "no_discrepancy_detected"

    return ReconciliationOutcome(
        mismatch_detected=has_high_or_conflict,
        mismatches=mismatches,
        overall_verdict=verdict,
        assessment_state=assessment_state,
        safety_disclaimer=SAFETY_DISCLAIMER,
        verdict_label=to_verdict_label(assessment_state),
    )
