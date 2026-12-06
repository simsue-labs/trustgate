#!/usr/bin/env python3
"""Render the demo video slides (1920x1080) from the real artefacts of the build."""
import json, os, textwrap
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
BG = (11, 15, 20)
PANEL = (18, 24, 33)
LINE = (31, 41, 55)
TEXT = (230, 237, 243)
MUTED = (139, 155, 176)
ACCENT = (76, 201, 166)
ACCENT2 = (122, 162, 247)
WARN = (247, 118, 142)

F = "/usr/share/fonts/truetype/liberation/"
def font(size, bold=False, mono=False):
    if mono:
        return ImageFont.truetype(F + ("LiberationMono-Bold.ttf" if bold else "LiberationMono-Regular.ttf"), size)
    return ImageFont.truetype(F + ("LiberationSans-Bold.ttf" if bold else "LiberationSans-Regular.ttf"), size)

OUT = "video/slides"
os.makedirs(OUT, exist_ok=True)

def new_slide(label=""):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    # subtle top glow
    for i in range(220):
        a = int(18 * (1 - i / 220))
        d.line([(0, i), (W, i)], fill=(11 + a // 3, 15 + a, 20 + a))
    d.text((80, 54), "TRUSTGATE", font=font(22, bold=True), fill=ACCENT)
    if label:
        f = font(20)
        w = d.textlength(label, font=f)
        d.text((W - 80 - w, 56), label, font=f, fill=MUTED)
    d.line([(80, 100), (W - 80, 100)], fill=LINE, width=2)
    return img, d

def footer(d, page, total):
    d.line([(80, H - 62), (W - 80, H - 62)], fill=LINE, width=1)
    d.text((80, H - 46), "github.com/simsue-labs/trustgate", font=font(18), fill=MUTED)
    d.text((W - 80 - 60, H - 46), f"{page}/{total}", font=font(18, mono=True), fill=MUTED)

def title(d, text, y=150, size=64, color=TEXT):
    d.text((80, y), text, font=font(size, bold=True), fill=color)

def sub(d, text, y, size=30, color=MUTED, width=110):
    lines = textwrap.wrap(text, width)
    for i, ln in enumerate(lines):
        d.text((80, y + i * int(size * 1.5)), ln, font=font(size), fill=color)
    return y + len(lines) * int(size * 1.5)

def panel(d, x, y, w, h, fill=PANEL):
    d.rounded_rectangle([x, y, x + w, y + h], radius=16, fill=fill, outline=LINE, width=2)

def mono_block(d, x, y, w, lines, size=21, fill=TEXT, title_text=None):
    lh = int(size * 1.55)
    h = len(lines) * lh + 44
    panel(d, x, y, w, h)
    yy = y + 22
    if title_text:
        d.text((x + 24, yy), title_text, font=font(18, bold=True), fill=ACCENT2)
        yy += lh
    for ln in lines:
        text = ln if isinstance(ln, str) else "  ".join(str(part) for part in ln)
        d.text((x + 24, yy), text, font=font(size, mono=True), fill=fill)
        yy += lh
    return y + h

def kv_list(d, x, y, rows, w, size=24):
    for k, v in rows:
        d.text((x, y), k, font=font(size - 4), fill=MUTED)
        lines = textwrap.wrap(str(v), int(w / (size * 0.62)))
        for i, ln in enumerate(lines):
            d.text((x + 230, y + i * int(size * 1.35)), ln, font=font(size - 3, mono=True), fill=TEXT)
        y += max(1, len(lines)) * int(size * 1.35) + 8
    return y

def chip(d, x, y, text, color=ACCENT):
    f = font(20, bold=True)
    w = d.textlength(text, font=f) + 34
    d.rounded_rectangle([x, y, x + w, y + 38], radius=19, fill=(14, 34, 30), outline=(31, 111, 92), width=2)
    d.text((x + 17, y + 8), text, font=f, fill=color)
    return x + w + 14

slides = []

# ---------------------------------------------------------------- 1 title
img, d = new_slide("Concordium Trusted Agents Hackathon")
d.text((80, 300), "TrustGate", font=font(120, bold=True), fill=TEXT)
d.text((86, 440), "accountable agent payments", font=font(54), fill=ACCENT)
sub(d, "An AI agent should not pay an address. It should pay an agent that a verified human stands behind - and be able to prove, afterwards, exactly what it did and why.", 560, 32, MUTED, 78)
x = 86
for t in ["Concordium testnet", "CIS-8004 registry", "x402 + CCD", "EU AI Act audit trail"]:
    x = chip(d, x, 745, t)
d.text((86, 830), "Built and settled on chain in this build: agent #1822, agent #1823, a 1 CCD sale, an anchored audit root.", font=font(24), fill=MUTED)
footer(d, 1, 13)
slides.append((img, 10))

# ---------------------------------------------------------------- 2 problem
img, d = new_slide("The gap")
title(d, "A service sees an address. Not an accountable party.")
y = 270
panel(d, 80, y, 840, 300)
d.text((110, y + 28), "What the chain shows", font=font(26, bold=True), fill=ACCENT2)
for i, ln in enumerate(["an account address", "a balance", "one transfer, with a memo"]):
    d.text((110, y + 90 + i * 52), "- " + ln, font=font(28), fill=TEXT)
panel(d, 960, y, 880, 300)
d.text((990, y + 28), "What it cannot tell you", font=font(26, bold=True), fill=WARN)
for i, ln in enumerate(["whether a verified human is accountable", "whether the agent is still Active", "whether the card it fetched is the anchored one"]):
    d.text((990, y + 90 + i * 52), "- " + ln, font=font(26), fill=TEXT)
y2 = 640
d.text((80, y2), "Both answers exist on Concordium. TrustGate turns them into something an agent can buy,", font=font(32), fill=TEXT)
d.text((80, y2 + 48), "and into a record that survives the operator.", font=font(32), fill=TEXT)
footer(d, 2, 13)
slides.append((img, 11))

# ---------------------------------------------------------------- 3 flow
img, d = new_slide("The exchange")
title(d, "Six steps, every one of them checkable", 140, 54)
steps = [
    ("1", "Buyer fetches the seller's Agent Card from agent_uri and hashes the bytes."),
    ("2", "The hash must equal the metadata_hash anchored in CIS-8004, and the badge block must verify - otherwise the buyer never sends money."),
    ("3", "The buyer requests the report and receives 402 with an x402 invoice: price, payTo, memo, network."),
    ("4", "Payment is a CCD transfer carrying the invoice memo. The seller re-reads the chain: amount, memo, outcome."),
    ("5", "The seller checks the buyer's badge before serving. Trust is two-sided."),
    ("6", "Every step lands in a hash-chained log; the head is anchored on chain as auditRoot metadata."),
]
y = 240
for n, txt in steps:
    d.ellipse([86, y, 122, y + 36], fill=(22, 32, 44), outline=LINE, width=2)
    d.text((98, y + 7), n, font=font(20, bold=True), fill=ACCENT2)
    for i, ln in enumerate(textwrap.wrap(txt, 92)):
        d.text((146, y + i * 38), ln, font=font(29), fill=TEXT)
    y += 36 + 38 * len(textwrap.wrap(txt, 92)) + 18
footer(d, 3, 13)
slides.append((img, 15))

# ---------------------------------------------------------------- 4 registration
agent = json.load(open("data/agent.json"))
buyer = json.load(open("data/buyer-agent.json"))
check = json.load(open("video/badge-check.json"))
img, d = new_slide("Live proof - registry")
title(d, "Two agents, registered and badged on testnet", 140, 52)
kv_list(d, 80, 260, [
    ("registry", "CIS-8004 contract <12802,0>  ccd:4221332d...:12802.0"),
    ("seller token", f"#{agent['tokenId']}   {agent['tokenAddress']}"),
    ("seller owner", agent["owner"]),
    ("buyer token", f"#{buyer['tokenId']}   {buyer['tokenAddress']}"),
    ("buyer owner", buyer["owner"]),
    ("register tx", agent["registerTx"][:48] + "..."),
    ("badge tx", agent["badgeTx"][:48] + "..."),
], 1760, 25)
x = 80
x = chip(d, x, 800, "badge_valid: true")
d.rounded_rectangle([x, 800, x + 260, 838], radius=19, fill=(14, 34, 30), outline=(31, 111, 92), width=2)
d.text((x + 17, 808), "issues: [ ]", font=font(20, bold=True), fill=ACCENT)
d.text((80, 880), "Verified by Concordium badge check, live: agent-registry-mcp.concordium.com/v1/badge-check/JyP9UTGNfNKr7EEBr4Wg5", font=font(20, mono=True), fill=MUTED)
footer(d, 4, 13)
slides.append((img, 12))

# ---------------------------------------------------------------- 5 badge json
img, d = new_slide("Live proof - badge")
title(d, "The registry's own verdict", 140, 52)
lines = [
    '"token_id": %s, "token_address": "%s",' % (check["token_id"], check["token_address"]),
    '"card_sha256": "%s",' % check["card_sha256"],
    '"on_chain": { "owner_account": "%s",' % check["on_chain"]["owner_account"],
    '             "status": "Active" },',
    '"checks": { "hash_matches_on_chain": true, "badge_present": true,',
    '            "owner_matches": true, "contracts_match": true, ... },',
    '"badge_valid": true, "issues": [], "network": "testnet"',
]
mono_block(d, 80, 240, 1760, lines, 23)
d.text((80, 560), "Hash match: the bytes served at agent_uri are the bytes the owner committed to on chain.", font=font(28), fill=MUTED)
d.text((80, 610), "Badge: the card resolves back to token #%d, to that owner account, to those contracts." % check["token_id"], font=font(28), fill=MUTED)
footer(d, 5, 13)
slides.append((img, 12))

# ---------------------------------------------------------------- 6 demo run
demo = open("../../demo.log").read().splitlines()
keep = [l for l in demo if l.strip() and not l.startswith("file://") and not l.strip().startswith("at ") and "Node.js" not in l]
keep = keep[:26]
img, d = new_slide("It works - end to end")
title(d, "node scripts/demo.mjs", 140, 52)
mono_block(d, 80, 230, 1760, keep, 19, fill=(200, 230, 220))
footer(d, 6, 13)
slides.append((img, 18))

# ---------------------------------------------------------------- 7 ccdscan
img, d = new_slide("Live proof - settlement")
title(d, "The payment is a public chain transaction", 140, 52)
shot = Image.open("video/ccdscan.png").convert("RGB")
shot = shot.resize((1400, int(1400 * shot.height / shot.width)))
img.paste(shot, (80, 240))
d.text((80, 240 + shot.height + 14), "1 CCD, memo = invoice id, Success. The seller verified this transaction itself; the buyer's word was never trusted.", font=font(24), fill=MUTED)
footer(d, 7, 13)
slides.append((img, 12))

# ---------------------------------------------------------------- 8 receipt
img, d = new_slide("Live proof - receipt")
title(d, "What the buyer gets back", 140, 52)
lines = [
    '"receipt": {',
    '  "invoiceId": "3319acc4e7bd54e667378084",',
    '  "txHash": "017abbdddc1c8e6aad281940d51dc949e2aea0507a08444863d5d819514119d3",',
    '  "paidBy": "3kJVozUNXtXwRTbKQiUam6NT9YF36firNVAS4dMy1vbgyhbXD9",',
    '  "amountMicroCcd": "1000000", "settlement": "ccd:testnet"',
    '},',
    '"report": { "trust": { "verified": true, "tokenId": 1823 } }',
]
mono_block(d, 80, 240, 1760, lines, 21)
d.text((80, 620), "The report itself is a paid, badge-checked due-diligence answer about an account:", font=font(28), fill=MUTED)
d.text((80, 668), "balance, payment history, distinct counterparties, and whether its owner is an accountable agent.", font=font(28), fill=MUTED)
footer(d, 8, 13)
slides.append((img, 12))

# ---------------------------------------------------------------- 9 audit
anchor = json.load(open("data/anchor.json"))
records = [json.loads(l) for l in open("data/audit.jsonl") if l.strip()]
img, d = new_slide("Live proof - audit")
title(d, "A log that breaks if it is edited", 140, 52)
rows = [(f"#{r['seq']}", f"{r['action']:<18} {r['hash'][:16]}...  prev {r['prevHash'][:10]}...") for r in records[-6:]]
mono_block(d, 80, 240, 1100, rows, 19)
panel(d, 1220, 240, 620, 330)
d.text((1250, 268), "chain head", font=font(22, bold=True), fill=ACCENT2)
d.text((1250, 306), anchor["root"][:32], font=font(19, mono=True), fill=TEXT)
d.text((1250, 334), anchor["root"][32:], font=font(19, mono=True), fill=TEXT)
d.text((1250, 392), "records", font=font(22, bold=True), fill=ACCENT2)
d.text((1250, 428), str(anchor["count"]), font=font(30, mono=True), fill=TEXT)
d.text((1250, 480), "anchored on chain", font=font(22, bold=True), fill=ACCENT2)
d.text((1250, 516), "key auditRoot", font=font(20, mono=True), fill=TEXT)
d.text((80, 660), "Each record hashes its own fields plus the previous hash. Editing one record invalidates every hash after it;", font=font(27), fill=MUTED)
d.text((80, 706), "removing one breaks the sequence. This is the record-keeping backbone EU AI Act Article 12 asks for.", font=font(27), fill=MUTED)
footer(d, 9, 13)
slides.append((img, 14))

# ---------------------------------------------------------------- 10 anchor readback
img, d = new_slide("Live proof - anchor")
title(d, "And the anchor is readable by anyone", 140, 52)
lines = [
    'get_metadata(token_id=1822, key="auditRoot")',
    '',
    '"value_text": "%s"' % anchor["root"],
    '',
    'anchor tx: %s' % anchor["txHash"],
]
mono_block(d, 80, 250, 1760, lines, 22)
d.text((80, 620), "A verifier recomputes the log head and compares it with this value. If they differ, the history was rewritten.", font=font(28), fill=MUTED)
d.text((80, 668), "No TrustGate server is needed for that check - only the registry and the log.", font=font(28), fill=MUTED)
footer(d, 10, 13)
slides.append((img, 12))

# ---------------------------------------------------------------- 11 depth
img, d = new_slide("Depth of integration")
title(d, "What this actually uses", 140, 52)
rows = [
    ("Concordium ID", "testnet identity issued by the Test IDP; the owner account is the accountable party"),
    ("CIS-8004 registry", "agent NFT minted, card hash anchored, badge attached, metadata used as an anchor store"),
    ("Verified badge", "both agents verified by card hash + badge block before any money moves"),
    ("x402 payments", "402 invoice, memo-bound CCD settlement, on-chain verification, replay-protected invoice"),
    ("Audit trail", "hash-chained log with its head written into the agent's on-chain metadata"),
    ("MCP server", "the whole flow exposed as tools for other agents to call"),
]
y = 250
for k, v in rows:
    d.text((80, y), k, font=font(26, bold=True), fill=ACCENT)
    yy = y
    for i, ln in enumerate(textwrap.wrap(v, 78)):
        d.text((400, yy + i * 34), ln, font=font(26), fill=TEXT)
    y += 34 * max(1, len(textwrap.wrap(v, 78))) + 26
footer(d, 11, 13)
slides.append((img, 14))

# ---------------------------------------------------------------- 12 mainnet
img, d = new_slide("Path to production")
title(d, "From testnet to real users", 140, 52)
for i, (k, v) in enumerate([
    ("1  Harden", "badge verdict cache, per-buyer spend caps, invoice bound to resource and account"),
    ("2  Mainnet", "company identity, mainnet registry <10082,0>, CIS-8 link to the operator's EVM address"),
    ("3  Users", "sponsored fees so an end user never holds CCD, hosted seller endpoint, scheduled anchoring"),
    ("4  Distribution", "paid diligence directory, MCP package, grants milestones evidenced by the audit log"),
]):
    d.text((80, 250 + i * 150), k, font=font(30, bold=True), fill=ACCENT2)
    for j, ln in enumerate(textwrap.wrap(v, 74)):
        d.text((80, 300 + i * 150 + j * 36), ln, font=font(27), fill=TEXT)
d.text((80, 880), "Full plan: docs/GO-LIVE.md", font=font(24, mono=True), fill=MUTED)
footer(d, 12, 13)
slides.append((img, 13))

# ---------------------------------------------------------------- 13 close
img, d = new_slide("Links")
title(d, "Everything is public", 140, 52)
kv_list(d, 80, 260, [
    ("code", "github.com/simsue-labs/trustgate"),
    ("dashboard", "simsue-labs.github.io/trustgate"),
    ("agent card", "simsue-labs.github.io/trustgate/.well-known/agent-card.json"),
    ("badge check", "agent-registry-mcp.concordium.com/v1/badge-check/JyP9UTGNfNKr7EEBr4Wg5"),
    ("payment tx", "testnet.ccdscan.io  ...017abbdd"),
    ("anchor tx", "testnet.ccdscan.io  ...310aa572"),
], 1760, 27)
d.text((80, 740), "TrustGate - testnet build, no real money, every claim on this video re-checkable.", font=font(30), fill=ACCENT)
footer(d, 13, 13)
slides.append((img, 9))

# ---------------------------------------------------------------- write
manifest = []
for i, (img, secs) in enumerate(slides, start=1):
    p = f"{OUT}/s{i:02d}.png"
    img.save(p)
    manifest.append((p, secs))
json.dump([{"path": p, "seconds": s} for p, s in manifest], open("video/manifest.json", "w"), indent=2)
print("slides:", len(manifest), "total seconds:", sum(s for _, s in manifest))
